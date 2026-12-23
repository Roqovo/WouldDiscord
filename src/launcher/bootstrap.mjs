import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

export const APP_DATA_DIR = path.join(
    process.env.LOCALAPPDATA || path.join(ROOT, ".cache"),
    "WouldDiscord"
);
export const MANAGED_BIN_DIR = path.join(APP_DATA_DIR, "bin");
export const LOCAL_BIN_DIR = path.join(ROOT, "bin");
export const USER_SETTINGS_PATH = path.join(APP_DATA_DIR, "settings.json");

const DISCORD_INSTALLER_URL =
    "https://discord.com/api/downloads/distributions/app/installers/latest?channel=stable&platform=win&arch=x64";
const FLOWSEAL_RAW_BASE =
    "https://raw.githubusercontent.com/Flowseal/zapret-discord-youtube/main";

const ZAPRET_CORE_FILES = ["winws2.exe", "WinDivert.dll", "WinDivert64.sys", "cygwin1.dll"];
const ZAPRET_LUA_FILES = ["blobs.lua", "zapret-lib.lua", "zapret-antidpi.lua"];
const ZAPRET_FAKE_FILES = [
    "ACTIVE_DISCORD_UDP.bin",
    "ACTIVE_GAME_UDP.bin",
    "quic_initial_4pda_to.bin",
    "quic_initial_5ka_ru.bin",
    "quic_initial_lemana_pro.bin",
    "quic_initial_rutube_ru.bin",
    "quic_initial_steam_chat_com.bin",
    "quic_initial_steamcommunity_com.bin",
    "quic_initial_steamstatic_com.bin",
    "quic_initial_tencent_com.bin",
    "quic_initial_www_google_com.bin",
    "quic_initial_www_google_com_2.bin",
    "quic_initial_www_google_com_3.bin",
    "stun.bin",
    "stun2.bin",
    "tls_clienthello_4pda_to.bin",
    "tls_clienthello_5ka_ru.bin",
    "tls_clienthello_awswaf_com.bin",
    "tls_clienthello_max_ru.bin",
    "tls_clienthello_sochi_park.bin",
    "tls_clienthello_steam_chat_com.bin",
    "tls_clienthello_steamstatic_com.bin",
    "tls_clienthello_teamspeak_com.bin",
    "tls_clienthello_www_google_com.bin",
    "tls_clienthello_www_google_com_2.bin",
    "tls_clienthello_www_google_com_3.bin",
    "tls_clienthello_www_sferum_ru.bin"
];

export function loadUserSettings() {
    const defaults = {
        mode: "auto", // "auto" | "builtin_tls" | "zapret"
        zapretStrategy: "flowseal_general",
        dohProvider: "cloudflare",
        discordChannel: "auto",
        autoLaunch: false
    };
    try {
        if (fs.existsSync(USER_SETTINGS_PATH)) {
            return { ...defaults, ...JSON.parse(fs.readFileSync(USER_SETTINGS_PATH, "utf8")) };
        }
    } catch {
        // Ignore corrupt settings and fall back to defaults
    }
    return defaults;
}

export function saveUserSettings(patch) {
    const merged = { ...loadUserSettings(), ...patch };
    fs.mkdirSync(APP_DATA_DIR, { recursive: true });
    fs.writeFileSync(USER_SETTINGS_PATH, JSON.stringify(merged, null, 2), "utf8");
    return merged;
}

export function findDiscordInstall(preferredChannel = "auto") {
    const localAppData = process.env.LOCALAPPDATA;
    if (!localAppData) return null;

    const channels =
        preferredChannel === "auto"
            ? ["Discord", "DiscordPTB", "DiscordCanary"]
            : [preferredChannel];

    for (const channel of channels) {
        const baseDir = path.join(localAppData, channel);
        if (!fs.existsSync(baseDir)) continue;

        const appDirs = fs
            .readdirSync(baseDir, { withFileTypes: true })
            .filter((d) => d.isDirectory() && d.name.startsWith("app-"))
            .map((d) => d.name)
            .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

        for (const appDir of appDirs) {
            const exePath = path.join(baseDir, appDir, `${channel}.exe`);
            if (fs.existsSync(exePath)) {
                return { channel, exePath, baseDir, appDir };
            }
        }
    }
    return null;
}

export function findZapretBinDir() {
    const requiredBin = [...ZAPRET_CORE_FILES, ...ZAPRET_FAKE_FILES];
    for (const dir of [LOCAL_BIN_DIR, MANAGED_BIN_DIR]) {
        const binOk = requiredBin.every((name) => fs.existsSync(path.join(dir, name)));
        const luaOk = ZAPRET_LUA_FILES.every((name) => fs.existsSync(path.join(dir, "lua", name)));
        if (binOk && luaOk) {
            return dir;
        }
    }
    return null;
}

export function listInstalledPluginsAndThemes() {
    const pluginsDir = path.join(ROOT, "src", "plugins");
    const themesDir = path.join(ROOT, "src", "themes");
    const plugins = fs.existsSync(pluginsDir)
        ? fs.readdirSync(pluginsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
        : [];
    const themes = fs.existsSync(themesDir)
        ? fs.readdirSync(themesDir, { withFileTypes: true }).filter((d) => d.isFile() && d.name.endsWith(".css")).map((d) => d.name)
        : [];
    return { plugins, themes };
}

function runPowerShell(script) {
    return new Promise((resolve, reject) => {
        const proc = spawn(
            "powershell.exe",
            ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
            { windowsHide: true }
        );
        let stdout = "";
        let stderr = "";
        proc.stdout.on("data", (d) => (stdout += d.toString()));
        proc.stderr.on("data", (d) => (stderr += d.toString()));
        proc.on("exit", (code) => {
            if (code === 0) resolve(stdout.trim());
            else reject(new Error(stderr.trim() || `PowerShell exited with code ${code}`));
        });
    });
}

async function downloadFile(url, destPath, onLog, timeoutMs = 15_000, maxBytes = 25 * 1024 * 1024) {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") {
        throw new Error(`Загрузка разрешена только по HTTPS: ${url}`);
    }
    onLog?.(`Скачивание: ${url}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const tmpPath = `${destPath}.part`;
    try {
        const res = await fetch(url, {
            headers: { "user-agent": "WouldDiscord/1.0" },
            redirect: "follow",
            signal: controller.signal
        });
        if (!res.ok) {
            throw new Error(`HTTP ${res.status} при скачивании ${url}`);
        }
        const finalUrl = res.url ? new URL(res.url) : parsed;
        if (finalUrl.protocol !== "https:") {
            throw new Error(`Небезопасный редирект при скачивании: ${res.url}`);
        }
        const contentLen = Number(res.headers.get("content-length") || 0);
        if (contentLen > maxBytes) {
            throw new Error(`Файл превышает допустимый размер (${maxBytes} Б)`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > maxBytes) {
            throw new Error(`Скачанный файл превышает допустимый размер (${maxBytes} Б)`);
        }
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        fs.writeFileSync(tmpPath, buf);
        fs.renameSync(tmpPath, destPath);
    } finally {
        clearTimeout(timer);
        try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    }
}

async function runWithConcurrency(items, limit, worker) {
    let idx = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (idx < items.length) {
            const current = items[idx++];
            await worker(current);
        }
    });
    await Promise.all(runners);
}

/**
 * Automatically downloads and extracts official zapret-win-bundle binaries
 * (winws.exe + WinDivert) into %LOCALAPPDATA%\WouldDiscord\bin without manual steps.
 */
export async function ensureZapretInstalled(onLog) {
    const existing = findZapretBinDir();
    if (existing) {
        onLog?.(`Движок полного обхода (чат + голос) уже установлен: ${existing}`);
        return existing;
    }

    onLog?.("Скачивание движка голоса (winws2.exe + WinDivert + Lua-профили)...");
    fs.mkdirSync(path.join(MANAGED_BIN_DIR, "lua"), { recursive: true });
    const downloads = [
        ...ZAPRET_CORE_FILES.map((name) => ({
            url: `${FLOWSEAL_RAW_BASE}/bin/${name}`,
            dest: path.join(MANAGED_BIN_DIR, name)
        })),
        ...ZAPRET_FAKE_FILES.map((name) => ({
            url: `${FLOWSEAL_RAW_BASE}/bin/${name}`,
            dest: path.join(MANAGED_BIN_DIR, name)
        })),
        ...ZAPRET_LUA_FILES.map((name) => ({
            url: `${FLOWSEAL_RAW_BASE}/lua/${name}`,
            dest: path.join(MANAGED_BIN_DIR, "lua", name)
        }))
    ];
    await runWithConcurrency(downloads, 6, (item) => downloadFile(item.url, item.dest, onLog, 15_000));

    const verified = findZapretBinDir();
    if (!verified) {
        throw new Error("Не удалось проверить winws2.exe / lua после скачивания");
    }
    onLog?.("Движок голоса успешно установлен!");
    return verified;
}

/**
 * Downloads official DiscordSetup.exe and starts installation if Discord is missing.
 */
export async function downloadAndInstallDiscord(onLog) {
    const existing = findDiscordInstall("auto");
    if (existing) {
        onLog?.(`Discord уже установлен: ${existing.exePath}`);
        return existing;
    }
    const installerPath = path.join(APP_DATA_DIR, "tmp", "DiscordSetup.exe");
    await downloadFile(DISCORD_INSTALLER_URL, installerPath, onLog, 120_000, 250 * 1024 * 1024);
    const fd = fs.openSync(installerPath, "r");
    const magic = Buffer.alloc(2);
    try {
        fs.readSync(fd, magic, 0, 2, 0);
    } finally {
        fs.closeSync(fd);
    }
    if (magic[0] !== 0x4d || magic[1] !== 0x5a) {
        try { fs.unlinkSync(installerPath); } catch {}
        throw new Error("Загруженный установщик Discord не является корректным PE-файлом");
    }
    if (process.platform === "win32") {
        const sigOut = await runPowerShell(
            `$s = Get-AuthenticodeSignature -LiteralPath '${installerPath.replace(/'/g, "''")}'; if ($s.Status -eq 'Valid' -and $s.SignerCertificate.Subject -match 'Discord') { 'OK' } else { throw ('Bad signature: ' + $s.Status) }`
        );
        if (sigOut !== "OK") {
            try { fs.unlinkSync(installerPath); } catch {}
            throw new Error("Подпись установщика Discord не прошла проверку");
        }
    }
    onLog?.("Запуск установщика Discord...");
    await new Promise((resolve, reject) => {
        const proc = spawn(installerPath, [], { stdio: "ignore", detached: false });
        proc.on("exit", (code) => {
            if (code === 0) resolve();
            else reject(new Error(`DiscordSetup завершился с кодом ${code}`));
        });
        proc.on("error", reject);
    });
    const installed = findDiscordInstall("auto");
    if (!installed) {
        throw new Error("Установка завершилась, но Discord не найден в %LOCALAPPDATA%");
    }
    return installed;
}

/**
 * Creates a clean Desktop shortcut ("Would Discord.lnk") for one-click launch.
 */
export async function createDesktopShortcut() {
    const targetCmd = path.join(ROOT, "WouldDiscord.cmd");
    const discord = findDiscordInstall("auto");
    const iconPath = discord?.exePath || "";
    const ps = `
$ws = New-Object -ComObject WScript.Shell
$desktop = [Environment]::GetFolderPath('Desktop')
$lnk = $ws.CreateShortcut((Join-Path $desktop 'Would Discord.lnk'))
$lnk.TargetPath = '${targetCmd.replace(/'/g, "''")}'
$lnk.WorkingDirectory = '${ROOT.replace(/'/g, "''")}'
$lnk.Description = 'Would Discord — запуск Discord без VPN'
${iconPath ? `$lnk.IconLocation = '${iconPath.replace(/'/g, "''")},0'` : ""}
$lnk.Save()
`;
    await runPowerShell(ps);
    return path.join(process.env.USERPROFILE || "", "Desktop", "Would Discord.lnk");
}
