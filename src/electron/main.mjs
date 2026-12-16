import { app, BrowserWindow, ipcMain, nativeImage, session, shell } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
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
let lastVoiceError = null;
let ownerUnlockedSession = false;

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

function mergeRegistries(base, overlay) {
    if (!overlay || typeof overlay !== "object") return base;
    const badgeMap = new Map();
    for (const b of base.badges || []) {
        if (b && b.id) badgeMap.set(b.id, { ...b, users: Array.isArray(b.users) ? [...b.users] : [] });
    }
    for (const b of overlay.badges || []) {
        if (!b || !b.id) continue;
        const prev = badgeMap.get(b.id);
        const users = Array.from(new Set([...(prev?.users || []), ...(Array.isArray(b.users) ? b.users : [])]));
        badgeMap.set(b.id, { ...(prev || {}), ...b, users });
    }
    return {
        remoteUrl: overlay.remoteUrl !== undefined ? overlay.remoteUrl : (base.remoteUrl || ""),
        supportUrl: overlay.supportUrl !== undefined ? overlay.supportUrl : (base.supportUrl || ""),
        badges: Array.from(badgeMap.values()),
        userStyles: { ...(base.userStyles || {}), ...(overlay.userStyles || {}) }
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

async function refreshRemoteBadgeRegistry() {
    const current = getLocalBadgeRegistry();
    const url = (current.remoteUrl || "").trim();
    if (!url || !/^https?:\/\//i.test(url)) {
        return current;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
        const res = await fetch(url, { headers: { "user-agent": "WouldDiscord/1.0" }, signal: controller.signal });
        if (!res.ok) return current;
        const remote = await res.json();
        if (remote && Array.isArray(remote.badges)) {
            fs.mkdirSync(APP_DATA_DIR, { recursive: true });
            fs.writeFileSync(REMOTE_BADGES_CACHE_FILE, JSON.stringify(remote, null, 2), "utf8");
        }
    } catch {
        // Keep cached/local registry if offline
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
        unlocked: ownerUnlockedSession || idMatches,
        ownerId: data.ownerId || null,
        idMatches
    };
}

// Enable DoH in Chromium network stack
app.commandLine.appendSwitch("enable-features", "DnsOverHttps");
app.commandLine.appendSwitch("dns-over-https-templates", "https://1.1.1.1/dns-query{?dns}");

function readEnabledPluginsJs() {
    if (!fs.existsSync(PLUGINS_DIR)) return "";
    const dirs = fs.readdirSync(PLUGINS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory());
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

    session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
        const allowed = ["media", "mediaKeySystem", "notifications", "clipboard-sanitized-write", "fullscreen"];
        callback(allowed.includes(permission));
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
            sandbox: false
        }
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
        if (url.startsWith("https://") || url.startsWith("http://")) {
            shell.openExternal(url);
        }
        return { action: "deny" };
    });

    mainWindow.webContents.on("did-finish-load", () => {
        const css = readEnabledThemesCss();
        if (css) {
            mainWindow.webContents.insertCSS(css).catch(() => {});
        }
        const js = readEnabledPluginsJs();
        if (js) {
            mainWindow.webContents.executeJavaScript(js, true).catch(() => {});
        }
        if (smokeTest) {
            console.log("[Would Discord] Smoke test OK:", mainWindow.webContents.getURL(), "| title:", mainWindow.getTitle());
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
        voiceEngine = await startZapretWatcher(binDir, chosenStrategy);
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

ipcMain.handle("would:get-mods", () => listModAssets());
ipcMain.handle("would:get-proxy-port", () => proxyServer?.port ?? null);
ipcMain.handle("would:get-voice-status", async () => getVoiceStatus());
ipcMain.handle("would:enable-voice", async (_ev, strategyId) => enableVoiceBypass(strategyId));
ipcMain.handle("would:disable-voice", async () => disableVoiceBypass());
ipcMain.handle("would:get-owner-state", (_ev, currentDiscordId) => getOwnerState(currentDiscordId));
ipcMain.handle("would:setup-owner", (_ev, { pin, discordId }) => {
    const cleanPin = String(pin || "").trim();
    if (cleanPin.length < 4) throw new Error("PIN должен быть не короче 4 символов");
    const salt = crypto.randomBytes(16).toString("hex");
    const record = {
        ownerId: discordId ? String(discordId) : null,
        salt,
        pinHash: hashPin(cleanPin, salt),
        createdAt: new Date().toISOString()
    };
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(OWNER_FILE, JSON.stringify(record, null, 2), "utf8");
    ownerUnlockedSession = true;
    return getOwnerState(discordId);
});
ipcMain.handle("would:unlock-owner", (_ev, { pin, discordId }) => {
    const data = readOwnerFile();
    if (!data) throw new Error("Владелец ещё не настроен");
    const candidate = hashPin(String(pin || "").trim(), data.salt);
    const ok = crypto.timingSafeEqual(Buffer.from(candidate, "hex"), Buffer.from(data.pinHash, "hex"));
    if (!ok) throw new Error("Неверный PIN-код");
    ownerUnlockedSession = true;
    return getOwnerState(discordId);
});
ipcMain.handle("would:lock-owner", () => {
    ownerUnlockedSession = false;
    return { unlocked: false };
});
ipcMain.handle("would:open-devtools", () => {
    if (!ownerUnlockedSession && !readOwnerFile()?.ownerId) return false;
    mainWindow?.webContents.openDevTools({ mode: "detach" });
    return true;
});
ipcMain.handle("would:get-install-meta", () => ensureInstallMeta());
ipcMain.handle("would:get-badge-registry", () => getLocalBadgeRegistry());
ipcMain.handle("would:refresh-badge-registry", async () => refreshRemoteBadgeRegistry());
ipcMain.handle("would:save-badge-registry", (_ev, nextRegistry) => {
    if (!ownerUnlockedSession && !readOwnerFile()?.ownerId) {
        throw new Error("Требуется разблокировка Панели владельца");
    }
    const clean = {
        remoteUrl: String(nextRegistry?.remoteUrl || "").trim(),
        supportUrl: String(nextRegistry?.supportUrl || "").trim(),
        badges: Array.isArray(nextRegistry?.badges) ? nextRegistry.badges : [],
        userStyles: nextRegistry?.userStyles && typeof nextRegistry.userStyles === "object" ? nextRegistry.userStyles : {}
    };
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_BADGES_OVERRIDE_FILE, JSON.stringify(clean, null, 2), "utf8");
    // When running outside app.asar (dev workspace), persist directly into src/shared/badges.json for builds
    if (!ROOT.toLowerCase().endsWith(".asar") && fs.existsSync(path.dirname(BUNDLED_BADGES_FILE))) {
        try {
            fs.writeFileSync(BUNDLED_BADGES_FILE, JSON.stringify(clean, null, 2), "utf8");
        } catch {
            // ignore if read-only
        }
    }
    return getLocalBadgeRegistry();
});

ipcMain.handle("would:get-app-icons", () => {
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

ipcMain.handle("would:set-app-icon", (_ev, iconId) => {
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

ipcMain.handle("would:get-user-plugins", () => {
    const list = readJsonSafe(USER_PLUGINS_FILE);
    return Array.isArray(list) ? list : [];
});

ipcMain.handle("would:save-user-plugins", (_ev, list) => {
    const clean = Array.isArray(list)
        ? list.filter((p) => p && typeof p.id === "string" && typeof p.name === "string" && typeof p.code === "string")
        : [];
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(USER_PLUGINS_FILE, JSON.stringify(clean, null, 2), "utf8");
    return clean;
});

ipcMain.handle("would:open-external", (_ev, rawUrl) => {
    try {
        const u = new URL(String(rawUrl || ""));
        if (u.protocol === "https:" || u.protocol === "http:") {
            shell.openExternal(u.toString());
            return true;
        }
    } catch {
        // ignore invalid url
    }
    return false;
});

app.whenReady().then(async () => {
    ensureInstallMeta();
    const settings = loadUserSettings();
    await createMainWindow();
    refreshRemoteBadgeRegistry().catch(() => {});
    if (settings.voiceBypassEnabled && !process.argv.includes("--smoke-test")) {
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
    if (voiceEngine) {
        await voiceEngine.stop().catch(() => {});
        voiceEngine = null;
        await new Promise((r) => setTimeout(r, 600));
    }
    if (proxyServer) {
        await proxyServer.close().catch(() => {});
        proxyServer = null;
    }
    if (process.platform !== "darwin") {
        app.quit();
    }
});
