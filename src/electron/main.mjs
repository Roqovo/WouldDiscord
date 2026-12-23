import { app, BrowserWindow, ipcMain, nativeImage, session, shell } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
    APP_DATA_DIR,
    ensureZapretInstalled,
    findZapretBinDir,
    loadUserSettings,
    saveUserSettings
} from "../launcher/bootstrap.mjs";
import { isZapretAlive, startZapretWatcher } from "../launcher/launcher.mjs";
import { isDiscordHost, resolveHost } from "../network/doh-resolver.mjs";
import { isPrivateOrReservedIp } from "../network/ip-guard.mjs";
import { startTlsSplitProxy } from "../network/tls-split-proxy.mjs";
import { getZapretStrategy, ZAPRET_STRATEGIES } from "../network/zapret-strategies.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const PRELOAD_PATH = path.join(__dirname, "preload.cjs");
const THEMES_DIR = path.join(ROOT, "src", "themes");
const PLUGINS_DIR = path.join(ROOT, "src", "plugins");
const ICONS_DIR = path.join(ROOT, "assets", "icons");
const APP_ICON_DEFS = [
    { id: "would-red",     label: "Красная классика" },
    { id: "obsidian",      label: "Тёмный обсидиан" },
    { id: "crimson-gold",  label: "Кровавое золото" },
    { id: "cyber-neon",    label: "Неон Кибер" },
    { id: "minimal-light", label: "Светлая минимал" }
];
const USER_PLUGINS_FILE = path.join(APP_DATA_DIR, "user-plugins.json");

function resolveAppIconPath(iconId) {
    const clean = APP_ICON_DEFS.some((x) => x.id === iconId) ? iconId : "would-red";
    const pngPath = path.join(ICONS_DIR, `${clean}.png`);
    if (fs.existsSync(pngPath)) return pngPath;
    const icoPath = path.join(ROOT, "assets", "icon.ico");
    return fs.existsSync(icoPath) ? icoPath : null;
}

let mainWindow = null;
let proxyServer = null;
let voiceEngine = null;
let voiceStarting = false;
let appClosing = false;
let lastVoiceError = null;
let ownerUnlockedSession = false;
let failedPinAttempts = 0;
let pinLockoutUntil = 0;

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const SAFE_USER_KEY_RE = /^[A-Za-z0-9_.-]{1,64}$/;
const MAX_REMOTE_REGISTRY_BYTES = 512 * 1024;
const MAX_USER_PLUGINS = 64;
const MAX_USER_PLUGIN_BYTES = 256 * 1024;

function isTrustedDiscordUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || ""));
        return u.protocol === "https:" && isDiscordHost(u.hostname);
    } catch {
        return false;
    }
}

function parseExternalHttpUrl(rawUrl, allowHttp = true) {
    try {
        const u = new URL(String(rawUrl || "").trim());
        if (u.username || u.password) return null;
        if (u.protocol === "https:") return u.toString();
        if (allowHttp && u.protocol === "http:") return u.toString();
        return null;
    } catch {
        return null;
    }
}

function assertTrustedIpcSender(ev) {
    if (!mainWindow || mainWindow.isDestroyed()) {
        throw new Error("Главное окно недоступно");
    }
    const senderFrame = ev?.senderFrame;
    const expectedFrame = mainWindow.webContents.mainFrame;
    if (!senderFrame || !expectedFrame || senderFrame.routingId !== expectedFrame.routingId || senderFrame.processId !== expectedFrame.processId) {
        throw new Error("IPC запрещён вне главного фрейма");
    }
    if (!isTrustedDiscordUrl(senderFrame.url)) {
        throw new Error("IPC запрещён для недоверенного источника");
    }
}

function handleTrusted(channel, handler) {
    ipcMain.handle(channel, async (ev, ...args) => {
        assertTrustedIpcSender(ev);
        return handler(ev, ...args);
    });
}

const OWNER_FILE = path.join(APP_DATA_DIR, "owner.json");
const INSTALL_META_FILE = path.join(APP_DATA_DIR, "install-meta.json");
const BUNDLED_BADGES_FILE = path.join(ROOT, "src", "shared", "badges.json");
const LOCAL_BADGES_OVERRIDE_FILE = path.join(APP_DATA_DIR, "badges-override.json");
const REMOTE_BADGES_CACHE_FILE = path.join(APP_DATA_DIR, "badges-cache.json");
// End of January 2027 (2027-01-31 23:59:59 UTC+3 ~ 2027-02-01 00:00:00 UTC)
const EARLY_ADOPTER_DEADLINE_MS = Date.UTC(2027, 1, 1, 0, 0, 0);

function ensureInstallMeta() {
    try {
        if (fs.existsSync(INSTALL_META_FILE)) {
            return JSON.parse(fs.readFileSync(INSTALL_META_FILE, "utf8"));
        }
    } catch {
        // Recreate below if corrupted
    }
    const now = Date.now();
    const meta = {
        firstSeenAt: new Date(now).toISOString(),
        earlyAdopter: now < EARLY_ADOPTER_DEADLINE_MS,
        deadline: "2027-01-31"
    };
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(INSTALL_META_FILE, JSON.stringify(meta, null, 2), "utf8");
    return meta;
}

function readJsonSafe(filePath) {
    try {
        if (fs.existsSync(filePath)) {
            return JSON.parse(fs.readFileSync(filePath, "utf8"));
        }
    } catch {
        // ignore invalid JSON
    }
    return null;
}

function sanitizeUserStyleRecord(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
        if (FORBIDDEN_KEYS.has(k)) continue;
        if (typeof v === "string") {
            out[k] = v.slice(0, 512);
        } else if (typeof v === "boolean" || typeof v === "number") {
            out[k] = v;
        }
    }
    return Object.keys(out).length ? out : null;
}

function sanitizeUserStylesMap(raw) {
    const clean = Object.create(null);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return {};
    }
    for (const [rawKey, rawVal] of Object.entries(raw)) {
        if (FORBIDDEN_KEYS.has(rawKey) || !SAFE_USER_KEY_RE.test(rawKey)) continue;
        const entry = sanitizeUserStyleRecord(rawVal);
        if (entry) clean[rawKey] = entry;
    }
    return { ...clean };
}

function sanitizeBadgeEntry(b) {
    if (!b || typeof b !== "object" || Array.isArray(b)) return null;
    const id = typeof b.id === "string" ? b.id.trim().slice(0, 64) : "";
    if (!id || FORBIDDEN_KEYS.has(id)) return null;
    const users = Array.isArray(b.users)
        ? Array.from(new Set(
            b.users
                .map((u) => String(u || "").trim().slice(0, 64))
                .filter((u) => u && !FORBIDDEN_KEYS.has(u))
        ))
        : [];
    const rawTitle = typeof b.title === "string" ? b.title : (typeof b.label === "string" ? b.label : "");
    return {
        id,
        icon: typeof b.icon === "string" ? b.icon.slice(0, 512) : "",
        title: rawTitle.slice(0, 64),
        description: typeof b.description === "string" ? b.description.slice(0, 160) : "",
        users
    };
}

function sanitizeBadgeRegistry(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return { remoteUrl: "", supportUrl: "", badges: [], userStyles: {} };
    }
    const remoteUrl = parseExternalHttpUrl(raw.remoteUrl, false) || "";
    const supportUrl = parseExternalHttpUrl(raw.supportUrl, false) || "";
    const badges = Array.isArray(raw.badges)
        ? raw.badges.map(sanitizeBadgeEntry).filter(Boolean).slice(0, 64)
        : [];
    return {
        remoteUrl,
        supportUrl,
        badges,
        userStyles: sanitizeUserStylesMap(raw.userStyles)
    };
}

function mergeRegistries(base, overlay) {
    const cleanBase = sanitizeBadgeRegistry(base);
    if (!overlay || typeof overlay !== "object") return cleanBase;
    const cleanOverlay = sanitizeBadgeRegistry(overlay);
    const badgeMap = new Map();
    for (const b of cleanBase.badges) {
        badgeMap.set(b.id, { ...b, users: [...b.users] });
    }
    for (const b of cleanOverlay.badges) {
        const prev = badgeMap.get(b.id);
        const users = Array.from(new Set([...(prev?.users || []), ...b.users]));
        badgeMap.set(b.id, { ...(prev || {}), ...b, users });
    }
    return {
        remoteUrl: overlay.remoteUrl !== undefined ? cleanOverlay.remoteUrl : cleanBase.remoteUrl,
        supportUrl: overlay.supportUrl !== undefined ? cleanOverlay.supportUrl : cleanBase.supportUrl,
        badges: Array.from(badgeMap.values()),
        userStyles: { ...cleanBase.userStyles, ...cleanOverlay.userStyles }
    };
}

function getLocalBadgeRegistry() {
    const bundled = readJsonSafe(BUNDLED_BADGES_FILE) || { remoteUrl: "", supportUrl: "", badges: [], userStyles: {} };
    const cachedRemote = readJsonSafe(REMOTE_BADGES_CACHE_FILE);
    const localOverride = readJsonSafe(LOCAL_BADGES_OVERRIDE_FILE);
    let merged = mergeRegistries(bundled, cachedRemote);
    merged = mergeRegistries(merged, localOverride);
    return merged;
}

async function resolveSafePublicHttpsUrl(rawUrl) {
    const parsedStr = parseExternalHttpUrl(rawUrl, false);
    if (!parsedStr) return null;
    const u = new URL(parsedStr);
    const host = u.hostname.replace(/^\[|\]$/g, "");
    if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
        return null;
    }
    if (net.isIP(host)) {
        return isPrivateOrReservedIp(host) ? null : u.toString();
    }
    try {
        const { ip } = await resolveHost(host);
        if (!ip || isPrivateOrReservedIp(ip)) return null;
        return u.toString();
    } catch {
        return null;
    }
}

async function refreshRemoteBadgeRegistry() {
    const current = getLocalBadgeRegistry();
    const safeUrl = await resolveSafePublicHttpsUrl(current.remoteUrl);
    if (!safeUrl) {
        return current;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const res = await fetch(safeUrl, {
            headers: { "user-agent": "WouldDiscord/1.0" },
            redirect: "error",
            signal: controller.signal
        });
        if (!res.ok) return current;
        const contentLen = Number(res.headers.get("content-length") || 0);
        if (contentLen > MAX_REMOTE_REGISTRY_BYTES) return current;
        const text = await res.text();
        if (Buffer.byteLength(text, "utf8") > MAX_REMOTE_REGISTRY_BYTES) return current;
        const remote = sanitizeBadgeRegistry(JSON.parse(text));
        if (remote.badges.length > 0 || Object.keys(remote.userStyles).length > 0) {
            fs.mkdirSync(APP_DATA_DIR, { recursive: true });
            fs.writeFileSync(REMOTE_BADGES_CACHE_FILE, JSON.stringify(remote, null, 2), "utf8");
        }
    } catch {
        // Keep cached/local registry if offline or invalid response
    } finally {
        clearTimeout(timer);
    }
    return getLocalBadgeRegistry();
}

function hashPin(pin, salt) {
    return crypto.scryptSync(String(pin), salt, 32).toString("hex");
}

function readOwnerFile() {
    try {
        if (fs.existsSync(OWNER_FILE)) {
            return JSON.parse(fs.readFileSync(OWNER_FILE, "utf8"));
        }
    } catch {
        // ignore corrupt owner file
    }
    return null;
}

function getOwnerState(currentDiscordId) {
    const data = readOwnerFile();
    if (!data) {
        return { configured: false, unlocked: false, ownerId: null, idMatches: false };
    }
    const idMatches = Boolean(data.ownerId && currentDiscordId && String(data.ownerId) === String(currentDiscordId));
    return {
        configured: true,
        unlocked: ownerUnlockedSession,
        ownerId: ownerUnlockedSession ? (data.ownerId || null) : null,
        idMatches
    };
}

// Enable DoH in Chromium network stack according to user settings
const DOH_TEMPLATES = {
    cloudflare: "https://1.1.1.1/dns-query{?dns}",
    google: "https://8.8.8.8/dns-query{?dns}",
    quad9: "https://9.9.9.9/dns-query{?dns}"
};
const initialDohProvider = loadUserSettings().dohProvider || "cloudflare";
if (initialDohProvider !== "off") {
    const template = DOH_TEMPLATES[initialDohProvider] || DOH_TEMPLATES.cloudflare;
    app.commandLine.appendSwitch("enable-features", "DnsOverHttps");
    app.commandLine.appendSwitch("dns-over-https-templates", template);
}

const PLUGIN_LOAD_PRIORITY = ["profileStyle", "modSettings", "mobileLayout", "pluginManager"];

function readEnabledPluginsJs() {
    if (!fs.existsSync(PLUGINS_DIR)) return "";
    const dirs = fs
        .readdirSync(PLUGINS_DIR, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .sort((a, b) => {
            const ia = PLUGIN_LOAD_PRIORITY.indexOf(a.name);
            const ib = PLUGIN_LOAD_PRIORITY.indexOf(b.name);
            if (ia !== -1 || ib !== -1) {
                return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
            }
            return a.name.localeCompare(b.name);
        });
    const chunks = [];
    for (const dir of dirs) {
        const entry = path.join(PLUGINS_DIR, dir.name, "index.js");
        if (fs.existsSync(entry)) {
            chunks.push(`/* plugin: ${dir.name} */\n;(() => {\n${fs.readFileSync(entry, "utf8")}\n})();`);
        }
    }
    return chunks.join("\n\n");
}

function readEnabledThemesCss() {
    if (!fs.existsSync(THEMES_DIR)) return "";
    const files = fs
        .readdirSync(THEMES_DIR)
        .filter((f) => f.endsWith(".css"))
        .sort((a, b) => (a === "core.css" ? -1 : b === "core.css" ? 1 : a.localeCompare(b)));
    return files
        .map((f) => `/* ${f} */\n` + fs.readFileSync(path.join(THEMES_DIR, f), "utf8"))
        .join("\n\n");
}

function listModAssets() {
    const themes = fs.existsSync(THEMES_DIR)
        ? fs.readdirSync(THEMES_DIR).filter((f) => f.endsWith(".css"))
        : [];
    const plugins = fs.existsSync(PLUGINS_DIR)
        ? fs.readdirSync(PLUGINS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
        : [];
    return { themes, plugins };
}

async function applySessionProxy(directMode) {
    if (directMode) {
        await session.defaultSession.setProxy({ mode: "direct" });
        return;
    }
    if (!proxyServer) return;
    const proxyUrl = `127.0.0.1:${proxyServer.port}`;
    await session.defaultSession.setProxy({
        proxyRules: `http=${proxyUrl};https=${proxyUrl}`,
        proxyBypassRules: "localhost,127.0.0.1"
    });
}

async function createMainWindow() {
    proxyServer = await startTlsSplitProxy({ splitAllHttps: false });
    await applySessionProxy(false);

    const allowedPermissions = new Set(["media", "mediaKeySystem", "notifications", "clipboard-sanitized-write", "fullscreen"]);
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
        const reqUrl = details?.requestingUrl || wc?.getURL?.() || "";
        callback(allowedPermissions.has(permission) && isTrustedDiscordUrl(reqUrl));
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission, requestingOrigin) => {
        const checkUrl = requestingOrigin || wc?.getURL?.() || "";
        return allowedPermissions.has(permission) && isTrustedDiscordUrl(checkUrl);
    });

    const smokeTest = process.argv.includes("--smoke-test");

    const userSettings = loadUserSettings();
    const iconPath = resolveAppIconPath(userSettings.appIcon);
    mainWindow = new BrowserWindow({
        width: 1280,
        height: 800,
        minWidth: 940,
        minHeight: 600,
        show: !smokeTest,
        title: "Would Discord",
        icon: iconPath ? nativeImage.createFromPath(iconPath) : undefined,
        backgroundColor: "#141218",
        autoHideMenuBar: true,
        webPreferences: {
            preload: PRELOAD_PATH,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
        }
    });

    mainWindow.webContents.on("will-attach-webview", (ev) => {
        ev.preventDefault();
    });

    // Ensure Chromium WebRTC sends UDP directly instead of restricting to HTTP proxy
    try {
        mainWindow.webContents.setWebRTCIPHandlingPolicy("default_public_and_private_interfaces");
    } catch {
        // Ignore if unsupported
    }

    // Spoof standard desktop User-Agent so Discord serves full desktop web app cleanly
    const ua = mainWindow.webContents.getUserAgent().replace(/Electron\/[^\s]+\s?/g, "");
    mainWindow.webContents.setUserAgent(ua);

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        const safeExternal = parseExternalHttpUrl(url, true);
        if (safeExternal) {
            shell.openExternal(safeExternal);
        }
        return { action: "deny" };
    });

    mainWindow.webContents.on("will-navigate", (ev, navUrl) => {
        if (ev.frame && ev.frame !== mainWindow.webContents.mainFrame) return;
        if (!isTrustedDiscordUrl(navUrl)) {
            ev.preventDefault();
            const safeExternal = parseExternalHttpUrl(navUrl, false);
            if (safeExternal) shell.openExternal(safeExternal);
        }
    });

    mainWindow.webContents.on("will-redirect", (ev, navUrl) => {
        if (ev.frame && ev.frame !== mainWindow.webContents.mainFrame) return;
        if (!isTrustedDiscordUrl(navUrl)) {
            ev.preventDefault();
        }
    });

    mainWindow.webContents.on("did-finish-load", () => {
        const loadedUrl = mainWindow.webContents.getURL();
        if (isTrustedDiscordUrl(loadedUrl)) {
            const css = readEnabledThemesCss();
            if (css) {
                mainWindow.webContents.insertCSS(css).catch(() => {});
            }
            const js = readEnabledPluginsJs();
            if (js) {
                mainWindow.webContents.executeJavaScript(js, true).catch(() => {});
            }
        }
        if (smokeTest) {
            console.log("[Would Discord] Smoke test OK:", loadedUrl, "| title:", mainWindow.getTitle());
            app.quit();
        }
    });

    if (smokeTest) {
        mainWindow.webContents.on("did-fail-load", (_ev, code, desc, url) => {
            console.error("[Would Discord] Smoke test FAIL:", code, desc, url);
            app.exit(1);
        });
    }

    await mainWindow.loadURL("https://discord.com/app");
}

async function enableVoiceBypass(strategyId) {
    if (voiceStarting) {
        throw new Error("Обход голоса уже запускается, подождите...");
    }
    const settings = loadUserSettings();
    const chosenStrategy = getZapretStrategy(strategyId || settings.zapretStrategy).id;
    voiceStarting = true;
    lastVoiceError = null;
    try {
        if (voiceEngine) {
            await voiceEngine.stop().catch(() => {});
            voiceEngine = null;
            await new Promise((r) => setTimeout(r, 600));
        }
        const binDir = await ensureZapretInstalled();
        const started = await startZapretWatcher(binDir, chosenStrategy);
        if (appClosing) {
            await started.stop().catch(() => {});
            return getVoiceStatus();
        }
        voiceEngine = started;
        proxyServer?.setTlsSplitEnabled(!voiceEngine.managesTcp);
        // When winws2 handles TCP+UDP at kernel driver level, switch Electron to direct mode
        // so WebRTC ICE/UDP/TURN does not route through the local HTTP proxy.
        await applySessionProxy(Boolean(voiceEngine.managesTcp));
        saveUserSettings({ voiceBypassEnabled: true, zapretStrategy: chosenStrategy });
        return getVoiceStatus();
    } catch (err) {
        lastVoiceError = err?.message || String(err);
        proxyServer?.setTlsSplitEnabled(true);
        await applySessionProxy(false).catch(() => {});
        throw err;
    } finally {
        voiceStarting = false;
    }
}

async function disableVoiceBypass() {
    lastVoiceError = null;
    if (voiceEngine) {
        await voiceEngine.stop().catch(() => {});
        voiceEngine = null;
        await new Promise((r) => setTimeout(r, 600));
    }
    proxyServer?.setTlsSplitEnabled(true);
    await applySessionProxy(false).catch(() => {});
    saveUserSettings({ voiceBypassEnabled: false });
    return getVoiceStatus();
}

async function getVoiceStatus() {
    const settings = loadUserSettings();
    const strategy = getZapretStrategy(settings.zapretStrategy);
    const alive = await isZapretAlive();
    return {
        active: alive,
        starting: voiceStarting,
        lastError: lastVoiceError,
        enabledOnBoot: Boolean(settings.voiceBypassEnabled),
        installed: Boolean(findZapretBinDir()),
        strategyId: strategy.id,
        strategies: ZAPRET_STRATEGIES.map((s) => ({ id: s.id, name: s.name }))
    };
}

handleTrusted("would:get-mods", () => listModAssets());
handleTrusted("would:get-proxy-port", () => proxyServer?.port ?? null);
handleTrusted("would:get-voice-status", async () => getVoiceStatus());
handleTrusted("would:enable-voice", async (_ev, strategyId) => enableVoiceBypass(strategyId));
handleTrusted("would:disable-voice", async () => disableVoiceBypass());
handleTrusted("would:get-owner-state", (_ev, currentDiscordId) => getOwnerState(currentDiscordId));
handleTrusted("would:setup-owner", (_ev, payload) => {
    const existing = readOwnerFile();
    if (existing && !ownerUnlockedSession) {
        throw new Error("Владелец уже настроен. Сначала разблокируйте текущий PIN.");
    }
    const cleanPin = String(payload?.pin || "").trim();
    if (cleanPin.length < 4 || cleanPin.length > 64) {
        throw new Error("PIN должен быть от 4 до 64 символов");
    }
    const discordId = payload?.discordId ? String(payload.discordId).trim().slice(0, 64) : null;
    const salt = crypto.randomBytes(16).toString("hex");
    const record = {
        ownerId: discordId || null,
        salt,
        pinHash: hashPin(cleanPin, salt),
        createdAt: new Date().toISOString()
    };
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(OWNER_FILE, JSON.stringify(record, null, 2), "utf8");
    ownerUnlockedSession = true;
    failedPinAttempts = 0;
    pinLockoutUntil = 0;
    return getOwnerState(discordId);
});
handleTrusted("would:unlock-owner", (_ev, payload) => {
    const data = readOwnerFile();
    if (!data) throw new Error("Владелец ещё не настроен");
    const now = Date.now();
    if (now < pinLockoutUntil) {
        const waitSec = Math.ceil((pinLockoutUntil - now) / 1000);
        throw new Error(`Слишком много неверных попыток. Повторите через ${waitSec} с.`);
    }
    const candidate = hashPin(String(payload?.pin || "").trim(), data.salt);
    const candidateBuf = Buffer.from(candidate, "hex");
    const expectedBuf = Buffer.from(String(data.pinHash || ""), "hex");
    const ok = candidateBuf.length === expectedBuf.length && crypto.timingSafeEqual(candidateBuf, expectedBuf);
    if (!ok) {
        failedPinAttempts += 1;
        if (failedPinAttempts >= 5) {
            pinLockoutUntil = Date.now() + 15_000;
            failedPinAttempts = 0;
        }
        throw new Error("Неверный PIN-код");
    }
    failedPinAttempts = 0;
    pinLockoutUntil = 0;
    ownerUnlockedSession = true;
    return getOwnerState(payload?.discordId);
});
handleTrusted("would:lock-owner", () => {
    ownerUnlockedSession = false;
    return { unlocked: false };
});
handleTrusted("would:open-devtools", () => {
    if (!ownerUnlockedSession) return false;
    mainWindow?.webContents.openDevTools({ mode: "detach" });
    return true;
});
handleTrusted("would:get-install-meta", () => ensureInstallMeta());
handleTrusted("would:get-badge-registry", () => getLocalBadgeRegistry());
handleTrusted("would:refresh-badge-registry", async () => refreshRemoteBadgeRegistry());
handleTrusted("would:save-badge-registry", (_ev, nextRegistry) => {
    if (!ownerUnlockedSession) {
        throw new Error("Требуется разблокировка Панели владельца");
    }
    const clean = sanitizeBadgeRegistry(nextRegistry);
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_BADGES_OVERRIDE_FILE, JSON.stringify(clean, null, 2), "utf8");
    return getLocalBadgeRegistry();
});

handleTrusted("would:get-app-icons", () => {
    const active = loadUserSettings().appIcon || "would-red";
    const icons = APP_ICON_DEFS.map((item) => {
        const p = path.join(ICONS_DIR, `${item.id}.png`);
        let dataUrl = "";
        try {
            if (fs.existsSync(p)) {
                dataUrl = `data:image/png;base64,${fs.readFileSync(p).toString("base64")}`;
            }
        } catch {
            // ignore missing icon
        }
        return { id: item.id, label: item.label, dataUrl };
    });
    return { active, icons };
});

handleTrusted("would:set-app-icon", (_ev, iconId) => {
    const valid = APP_ICON_DEFS.some((x) => x.id === iconId) ? iconId : "would-red";
    const iconPath = resolveAppIconPath(valid);
    if (iconPath && mainWindow) {
        try {
            mainWindow.setIcon(nativeImage.createFromPath(iconPath));
        } catch {
            // ignore platform icon quirks
        }
    }
    const cur = loadUserSettings();
    saveUserSettings({ ...cur, appIcon: valid });
    return { ok: true, active: valid };
});

handleTrusted("would:get-user-plugins", () => {
    const list = readJsonSafe(USER_PLUGINS_FILE);
    return Array.isArray(list) ? list : [];
});

handleTrusted("would:save-user-plugins", (_ev, list) => {
    const clean = Array.isArray(list)
        ? list
            .slice(0, MAX_USER_PLUGINS)
            .filter((p) => (
                p && typeof p === "object" && !Array.isArray(p) &&
                typeof p.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(p.id.trim()) && !FORBIDDEN_KEYS.has(p.id) &&
                typeof p.name === "string" &&
                typeof p.code === "string" &&
                Buffer.byteLength(p.code, "utf8") <= MAX_USER_PLUGIN_BYTES
            ))
            .map((p) => ({
                id: p.id.trim().slice(0, 64),
                name: p.name.trim().slice(0, 64) || "Plugin",
                description: typeof p.description === "string" ? p.description.slice(0, 200) : "",
                enabled: Boolean(p.enabled),
                code: p.code
            }))
        : [];
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(USER_PLUGINS_FILE, JSON.stringify(clean, null, 2), "utf8");
    return clean;
});

handleTrusted("would:open-external", (_ev, rawUrl) => {
    const safeExternal = parseExternalHttpUrl(rawUrl, true);
    if (safeExternal) {
        shell.openExternal(safeExternal);
        return true;
    }
    return false;
});

const isSmokeTestMode = process.argv.includes("--smoke-test");
const hasSingleInstanceLock = isSmokeTestMode ? true : app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
    app.quit();
} else {
    app.on("second-instance", () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.focus();
        }
    });

    app.on("web-contents-created", (_ev, wc) => {
        wc.on("will-attach-webview", (e) => e.preventDefault());
    });

    app.whenReady().then(async () => {
        ensureInstallMeta();
        const settings = loadUserSettings();
        await createMainWindow();
        refreshRemoteBadgeRegistry().catch(() => {});
        if (settings.voiceBypassEnabled && !isSmokeTestMode) {
            enableVoiceBypass(settings.zapretStrategy).catch(() => {
                proxyServer?.setTlsSplitEnabled(true);
            });
        }

        app.on("activate", () => {
            if (BrowserWindow.getAllWindows().length === 0) {
                createMainWindow().catch(console.error);
            }
        });
    });

    app.on("window-all-closed", async () => {
        appClosing = true;
        if (voiceEngine) {
            await voiceEngine.stop().catch(() => {});
            voiceEngine = null;
        }
        if (proxyServer) {
            await proxyServer.close().catch(() => {});
            proxyServer = null;
        }
        if (process.platform !== "darwin") {
            app.quit();
        }
    });
}
