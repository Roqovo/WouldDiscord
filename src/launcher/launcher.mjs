import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { probeDiscordConnectivity } from "../network/prober.mjs";
import { startTlsSplitProxy } from "../network/tls-split-proxy.mjs";
import { getZapretStrategy, ZAPRET_STRATEGIES } from "../network/zapret-strategies.mjs";
import {
    APP_DATA_DIR,
    ensureZapretInstalled,
    findDiscordInstall,
    findZapretBinDir,
    loadUserSettings
} from "./bootstrap.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const DOMAINS_PATH = path.join(ROOT, "src", "network", "discord-domains.txt");
const PUBLIC_WORK_DIR = process.env.PUBLIC
    ? path.join(process.env.PUBLIC, "WouldDiscord")
    : APP_DATA_DIR;
const ZAPRET_RUN_FILE = path.join(PUBLIC_WORK_DIR, "zapret.run");
const ZAPRET_DEAD_FILE = path.join(PUBLIC_WORK_DIR, "zapret.dead");
const WINWS_OUT_LOG = path.join(PUBLIC_WORK_DIR, "winws.out.log");
const WINWS_ERR_LOG = path.join(PUBLIC_WORK_DIR, "winws.err.log");
const VOICE_TASK_NAME = "WouldDiscordVoice";

function tryRunVoiceTaskNoUac() {
    return new Promise((resolve) => {
        const proc = spawn("schtasks.exe", ["/Run", "/TN", VOICE_TASK_NAME], {
            windowsHide: true
        });
        proc.on("error", () => resolve(false));
        proc.on("exit", (code) => resolve(code === 0));
    });
}

async function waitForZapretAlive(timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (fs.existsSync(ZAPRET_DEAD_FILE)) {
            const codeText = fs.readFileSync(ZAPRET_DEAD_FILE, "utf8").trim();
            const logs = readWinwsLogs();
            throw new Error(`winws.exe завершился сразу (${codeText})${logs ? ": " + logs : ""}`);
        }
        if (await isZapretAlive()) {
            await new Promise((r) => setTimeout(r, 600));
            if (fs.existsSync(ZAPRET_DEAD_FILE)) {
                const codeText = fs.readFileSync(ZAPRET_DEAD_FILE, "utf8").trim();
                const logs = readWinwsLogs();
                throw new Error(`winws.exe упал при запуске (${codeText})${logs ? ": " + logs : ""}`);
            }
            if (await isZapretAlive()) {
                return true;
            }
        }
        await new Promise((r) => setTimeout(r, 250));
    }
    return false;
}

export function isZapretAlive() {
    return new Promise((resolve) => {
        if (process.platform !== "win32") return resolve(false);
        const proc = spawn("tasklist.exe", ["/FI", "IMAGENAME eq winws2.exe", "/NH"], {
            windowsHide: true
        });
        let out = "";
        proc.stdout.on("data", (d) => (out += d.toString()));
        proc.on("exit", () => resolve(/winws2\.exe/i.test(out)));
        proc.on("error", () => resolve(false));
    });
}

function readWinwsLogs() {
    const parts = [];
    for (const file of [WINWS_ERR_LOG, WINWS_OUT_LOG]) {
        try {
            if (fs.existsSync(file)) {
                const txt = fs.readFileSync(file, "utf8").trim();
                if (txt) parts.push(txt);
            }
        } catch {
            // ignore
        }
    }
    return parts.join(" | ");
}

function buildDohArgs(dohProvider) {
    const templates = {
        cloudflare: "https://1.1.1.1/dns-query{?dns}",
        google: "https://8.8.8.8/dns-query{?dns}",
        quad9: "https://9.9.9.9/dns-query{?dns}"
    };
    if (!dohProvider || dohProvider === "off" || !templates[dohProvider]) return [];
    return [
        "--enable-features=DnsOverHttps",
        `--dns-over-https-templates=${templates[dohProvider]}`
    ];
}

function isRunningElevated() {
    if (process.platform !== "win32") return false;
    try {
        // fs.accessSync on System32\config\SAM isn't reliable; check 'net session' synchronously?
        // Instead, we only elevate on demand when starting winws.exe without admin rights.
        return false;
    } catch {
        return false;
    }
}

function fileSha256(filePath) {
    return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function copyDirSync(srcDir, dstDir) {
    fs.mkdirSync(dstDir, { recursive: true });
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
        const src = path.join(srcDir, entry.name);
        const dst = path.join(dstDir, entry.name);
        if (entry.isDirectory()) {
            copyDirSync(src, dst);
            continue;
        }
        if (entry.isFile()) {
            if (fs.existsSync(dst) && fs.statSync(dst).size === fs.statSync(src).size) {
                const isBinary = /\.(exe|dll|sys)$/i.test(entry.name);
                if (!isBinary || fileSha256(dst) === fileSha256(src)) {
                    continue;
                }
            }
            fs.writeFileSync(dst, fs.readFileSync(src));
        }
    }
}

function syncAsciiRuntimeDir(sourceBinDir) {
    const targetBinDir = path.join(PUBLIC_WORK_DIR, "bin");
    copyDirSync(sourceBinDir, targetBinDir);
    if (fs.existsSync(DOMAINS_PATH)) {
        fs.writeFileSync(path.join(targetBinDir, "discord-domains.txt"), fs.readFileSync(DOMAINS_PATH));
    }
    return targetBinDir;
}

export async function startZapretWatcher(binDir, strategyId, onLog) {
    const strategy = getZapretStrategy(strategyId);
    const runtimeBinDir = syncAsciiRuntimeDir(binDir);
    const winwsExe = path.join(runtimeBinDir, "winws2.exe");
    const args = strategy.buildArgs();

    fs.mkdirSync(PUBLIC_WORK_DIR, { recursive: true });
    for (const f of [ZAPRET_DEAD_FILE, WINWS_OUT_LOG, WINWS_ERR_LOG]) {
        try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch {}
    }
    fs.writeFileSync(ZAPRET_RUN_FILE, String(Date.now()), "utf8");

    const watcherScriptPath = path.join(PUBLIC_WORK_DIR, "winws-guard.ps1");
    const escapedExe = winwsExe.replace(/'/g, "''");
    const escapedDir = runtimeBinDir.replace(/'/g, "''");
    const escapedRun = ZAPRET_RUN_FILE.replace(/'/g, "''");
    const escapedDead = ZAPRET_DEAD_FILE.replace(/'/g, "''");
    const escapedOut = WINWS_OUT_LOG.replace(/'/g, "''");
    const escapedErr = WINWS_ERR_LOG.replace(/'/g, "''");
    const argString = args.join(" ").replace(/'/g, "''");

    const scriptContent = `
$ErrorActionPreference = "Stop"
try {
    Stop-Process -Name "winws","winws2" -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 350
    $p = Start-Process -FilePath '${escapedExe}' -WorkingDirectory '${escapedDir}' -ArgumentList '${argString}' -RedirectStandardOutput '${escapedOut}' -RedirectStandardError '${escapedErr}' -WindowStyle Hidden -PassThru
    while ((Test-Path '${escapedRun}') -and (-not $p.HasExited)) {
        Start-Sleep -Milliseconds 350
    }
    if ($p -and $p.HasExited) {
        Set-Content -Path '${escapedDead}' -Value ("EXIT:" + $p.ExitCode) -Encoding UTF8
    } elseif ($p -and (-not $p.HasExited)) {
        Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
    }
} catch {
    Set-Content -Path '${escapedDead}' -Value ("GUARD_ERR:" + $_.Exception.Message) -Encoding UTF8
}
`;
    // Write with UTF-8 BOM so PowerShell 5.1 always reads paths accurately
    fs.writeFileSync(watcherScriptPath, "\uFEFF" + scriptContent, "utf8");

    onLog?.(`Запуск обхода голоса (${strategy.name})...`);

    let alive = false;
    if (await tryRunVoiceTaskNoUac()) {
        alive = await waitForZapretAlive(2500);
    }

    if (!alive) {
        const escapedGuard = watcherScriptPath.replace(/'/g, "''");
        const escapedWorkDir = PUBLIC_WORK_DIR.replace(/'/g, "''");
        const setupTaskPath = path.join(PUBLIC_WORK_DIR, "setup-voice-task.ps1");
        const setupContent = `
$ErrorActionPreference = "SilentlyContinue"
$taskUser = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$workDir = '${escapedWorkDir}'
if (Test-Path $workDir) {
    & icacls.exe $workDir /inheritance:r /grant:r "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F" "$($taskUser):(OI)(CI)F" | Out-Null
    & icacls.exe "$workDir\\*" /reset /T /C /Q | Out-Null
}
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File \`"${escapedGuard}\`""
$principal = New-ScheduledTaskPrincipal -UserId $taskUser -LogonType Interactive -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName '${VOICE_TASK_NAME}' -Action $action -Principal $principal -Settings $settings -Force | Out-Null
$taskFile = Join-Path $env:SystemRoot "System32\\Tasks\\${VOICE_TASK_NAME}"
if (Test-Path $taskFile) {
    & icacls.exe $taskFile /grant "$($taskUser):(RX)" | Out-Null
}
Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile","-ExecutionPolicy","Bypass","-WindowStyle","Hidden","-File",'${escapedGuard}') -WindowStyle Hidden
Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
`;
        fs.writeFileSync(setupTaskPath, "\uFEFF" + setupContent, "utf8");

        const launcherPs = `$ErrorActionPreference = 'Stop'; Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File','${setupTaskPath.replace(/'/g, "''")}') -Verb RunAs -WindowStyle Hidden`;
        const encodedCmd = Buffer.from(launcherPs, "utf16le").toString("base64");

        await new Promise((resolve, reject) => {
            const proc = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encodedCmd], {
                windowsHide: true
            });
            let stderr = "";
            proc.stderr.on("data", (d) => (stderr += d.toString()));
            proc.on("exit", (code) => {
                if (code === 0) resolve();
                else reject(new Error(stderr.trim() || "Отменён запрос прав администратора (UAC)"));
            });
        });

        alive = await waitForZapretAlive(4500);
    }

    if (!alive) {
        const logs = readWinwsLogs();
        throw new Error(`winws.exe не запустился${logs ? ": " + logs : " (проверь права администратора или антивирус)"}`);
    }

    return {
        mode: "zapret",
        strategyId: strategy.id,
        managesTcp: Boolean(strategy.managesTcp),
        async stop() {
            try {
                if (fs.existsSync(ZAPRET_RUN_FILE)) fs.unlinkSync(ZAPRET_RUN_FILE);
            } catch {
                // ignore
            }
            const deadline = Date.now() + 3000;
            while (Date.now() < deadline && (await isZapretAlive())) {
                await new Promise((r) => setTimeout(r, 150));
            }
            await new Promise((r) => setTimeout(r, 200));
        }
    };
}

/**
 * Starts the best network engine (builtin TLS-split proxy or Zapret) and launches Discord.
 */
export async function startDiscordSession(options = {}) {
    const settings = { ...loadUserSettings(), ...options };
    const onLog = options.onLog || ((msg) => console.log(`[Would Discord] ${msg}`));
    const dryRun = Boolean(options.dryRun);

    const discord = findDiscordInstall(settings.discordChannel || "auto");
    const dohArgs = buildDohArgs(settings.dohProvider);

    let activeEngine = null;
    let proxyServer = null;
    let extraDiscordArgs = [...dohArgs];
    let resolvedMode = settings.mode || "auto";

    if (resolvedMode === "auto") {
        // Prefer zapret if already installed (gives Voice + Chat); otherwise start built-in zero-admin TLS+DoH proxy
        resolvedMode = findZapretBinDir() ? "zapret" : "builtin_tls";
        onLog(`Авторежим выбрал: ${resolvedMode === "zapret" ? "Полный (Чат + Голос)" : "Встроенный TLS+DoH (без прав админа)"}`);
    }

    if (dryRun) {
        onLog(`[dry-run] Discord: ${discord ? discord.exePath : "не установлен"}`);
        onLog(`[dry-run] Режим: ${resolvedMode} | DoH: ${settings.dohProvider}`);
        onLog(`[dry-run] DoH args: ${dohArgs.join(" ")}`);
        return { dryRun: true, discord, resolvedMode };
    }

    if (!discord) {
        throw new Error("Discord не установлен на этом ПК. Нажми «Установить Discord» в окне лаунчера.");
    }

    if (resolvedMode === "zapret") {
        try {
            const binDir = await ensureZapretInstalled(onLog);
            activeEngine = await startZapretWatcher(binDir, settings.zapretStrategy, onLog);
        } catch (err) {
            onLog(`Не удалось запустить Zapret (${err.message}). Переключаюсь на встроенный TLS+DoH движок...`);
            resolvedMode = "builtin_tls";
        }
    }

    if (resolvedMode === "builtin_tls") {
        proxyServer = await startTlsSplitProxy({ splitAllHttps: false });
        activeEngine = {
            mode: "builtin_tls",
            proxyPort: proxyServer.port,
            async stop() {
                await proxyServer.close();
            }
        };
        extraDiscordArgs.push(`--proxy-server=http://127.0.0.1:${proxyServer.port}`);
        onLog(`Встроенный DoH + TLS-Split прокси запущен на порту ${proxyServer.port}`);
    }

    onLog(`Запуск ${discord.channel}...`);
    if (process.platform === "win32") {
        // Ensure any existing tray instance restarts with our DoH/proxy flags
        await new Promise((resolve) => {
            const killer = spawn("taskkill.exe", ["/F", "/IM", `${discord.channel}.exe`], {
                stdio: "ignore",
                windowsHide: true
            });
            killer.on("exit", resolve);
            killer.on("error", resolve);
        });
    }
    const discordProc = spawn(discord.exePath, extraDiscordArgs, {
        stdio: "ignore",
        detached: false
    });

    const cleanup = async () => {
        if (activeEngine) {
            await activeEngine.stop();
            activeEngine = null;
        }
    };

    discordProc.once("error", (err) => {
        onLog(`Не удалось запустить Discord (${err.message}), выключаю сетевой движок...`);
        cleanup().catch(() => {});
    });

    discordProc.once("exit", () => {
        onLog("Discord закрыт, выключаю сетевой движок...");
        cleanup().catch(() => {});
    });

    return {
        mode: resolvedMode,
        discord,
        proxyPort: proxyServer?.port ?? null,
        process: discordProc,
        stop: cleanup
    };
}

/**
 * Automatically tests strategies using the built-in TLS proxy or Zapret.
 */
export async function runAutoStrategyProbe(onLog) {
    onLog?.("Проверка прямого подключения к серверам Discord...");
    const direct = await probeDiscordConnectivity();
    if (direct.allOk) {
        onLog?.("Прямое подключение работает!");
        return { recommendedMode: "builtin_tls", direct, viaTlsSplit: null };
    }

    onLog?.("Прямое подключение ограничено. Тестирую встроенный TLS+DoH движок...");
    const proxy = await startTlsSplitProxy({ splitAllHttps: false });
    try {
        const viaTlsSplit = await probeDiscordConnectivity({ proxyPort: proxy.port });
        onLog?.(
            viaTlsSplit.allOk
                ? "Встроенный TLS+DoH движок успешно открыл API, Gateway и CDN!"
                : "Встроенный движок частично ограничен — для полного доступа и голоса рекомендуется режим Zapret."
        );
        return {
            recommendedMode: viaTlsSplit.allOk ? "builtin_tls" : "zapret",
            direct,
            viaTlsSplit
        };
    } finally {
        await proxy.close();
    }
}

// CLI entrypoint for direct `--dry-run` or `--launch`
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const dryRun = process.argv.includes("--dry-run");
    const launch = process.argv.includes("--launch");
    if (dryRun || launch) {
        startDiscordSession({ dryRun }).catch((err) => {
            console.error(`[Would Discord] Ошибка: ${err.message}`);
            process.exit(1);
        });
    }
}
