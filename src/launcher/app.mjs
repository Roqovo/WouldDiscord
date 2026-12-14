import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ZAPRET_STRATEGIES } from "../network/zapret-strategies.mjs";
import {
    createDesktopShortcut,
    downloadAndInstallDiscord,
    ensureZapretInstalled,
    findDiscordInstall,
    findZapretBinDir,
    listInstalledPluginsAndThemes,
    loadUserSettings,
    saveUserSettings
} from "./bootstrap.mjs";
import { runAutoStrategyProbe, startDiscordSession } from "./launcher.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UI_PATH = path.join(__dirname, "ui.html");

const logClients = new Set();
let activeSession = null;
let uiOpen = false;

function broadcastLog(msg) {
    const line = String(msg);
    console.log(`[Would Discord] ${line}`);
    const payload = `data: ${JSON.stringify(line)}\n\n`;
    for (const res of logClients) {
        if (!res.writableEnded) res.write(payload);
    }
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let body = "";
        req.on("data", (chunk) => {
            body += chunk.toString();
            if (body.length > 64 * 1024) reject(new Error("Payload too large"));
        });
        req.on("end", () => {
            try {
                resolve(body ? JSON.parse(body) : {});
            } catch {
                reject(new Error("Invalid JSON"));
            }
        });
        req.on("error", reject);
    });
}

function sendJson(res, status, data) {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data));
}

function findEdgePath() {
    const candidates = [
        path.join(process.env["PROGRAMFILES(X86)"] || "C:\\Program Files (x86)", "Microsoft\\Edge\\Application\\msedge.exe"),
        path.join(process.env.PROGRAMFILES || "C:\\Program Files", "Microsoft\\Edge\\Application\\msedge.exe")
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
}

export async function startAppServer(options = {}) {
    const uiHtml = fs.readFileSync(UI_PATH, "utf8");

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url || "/", "http://127.0.0.1");

        if (req.method === "GET" && url.pathname === "/") {
            res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
            res.end(uiHtml);
            return;
        }

        if (req.method === "GET" && url.pathname === "/api/logs") {
            res.writeHead(200, {
                "content-type": "text/event-stream",
                "cache-control": "no-cache",
                connection: "keep-alive"
            });
            logClients.add(res);
            res.write(`data: ${JSON.stringify("Would Discord готов к работе.")}\n\n`);
            req.on("close", () => logClients.delete(res));
            return;
        }

        try {
            if (req.method === "GET" && url.pathname === "/api/state") {
                const settings = loadUserSettings();
                sendJson(res, 200, {
                    settings,
                    discord: findDiscordInstall(settings.discordChannel),
                    zapretReady: Boolean(findZapretBinDir()),
                    mods: listInstalledPluginsAndThemes(),
                    strategies: ZAPRET_STRATEGIES.map((s) => ({ id: s.id, name: s.name })),
                    running: Boolean(activeSession),
                    runningMode: activeSession?.mode || null
                });
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/settings") {
                const body = await readJsonBody(req);
                const updated = saveUserSettings(body);
                sendJson(res, 200, { ok: true, settings: updated });
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/probe") {
                const report = await runAutoStrategyProbe(broadcastLog);
                sendJson(res, 200, report);
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/launch") {
                if (activeSession) {
                    await activeSession.stop();
                    activeSession = null;
                }
                activeSession = await startDiscordSession({ onLog: broadcastLog });
                activeSession.process?.once("exit", async () => {
                    activeSession = null;
                    if (!uiOpen) {
                        for (const client of logClients) client.end();
                        logClients.clear();
                        server.close(() => process.exit(0));
                    }
                });
                sendJson(res, 200, { ok: true, mode: activeSession.mode });
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/stop") {
                if (activeSession) {
                    await activeSession.stop();
                    if (activeSession.process && !activeSession.process.killed) {
                        activeSession.process.kill();
                    }
                    activeSession = null;
                    broadcastLog("Сессия остановлена.");
                }
                sendJson(res, 200, { ok: true });
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/install-zapret") {
                const dir = await ensureZapretInstalled(broadcastLog);
                sendJson(res, 200, { ok: true, dir });
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/install-discord") {
                const info = await downloadAndInstallDiscord(broadcastLog);
                sendJson(res, 200, { ok: true, discord: info });
                return;
            }

            if (req.method === "POST" && url.pathname === "/api/shortcut") {
                const shortcutPath = await createDesktopShortcut();
                sendJson(res, 200, { ok: true, path: shortcutPath });
                return;
            }

            sendJson(res, 404, { error: "Not found" });
        } catch (err) {
            broadcastLog(`Ошибка: ${err.message}`);
            sendJson(res, 500, { error: err.message });
        }
    });

    const preferredPort = options.port ?? 3847;
    await new Promise((resolve, reject) => {
        const onError = (err) => {
            if (err.code === "EADDRINUSE" && preferredPort !== 0) {
                server.listen(0, "127.0.0.1", () => {
                    server.removeListener("error", onError);
                    resolve();
                });
                return;
            }
            reject(err);
        };
        server.once("error", onError);
        server.listen(preferredPort, "127.0.0.1", () => {
            server.removeListener("error", onError);
            resolve();
        });
    });

    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const appUrl = `http://127.0.0.1:${port}`;

    let uiProc = null;
    uiOpen = !options.noUi;
    if (!options.noUi) {
        const edge = findEdgePath();
        if (edge) {
            uiProc = spawn(edge, [`--app=${appUrl}`, "--window-size=900,720"], { stdio: "ignore" });
            uiProc.once("exit", async () => {
                uiOpen = false;
                // Keep bypass alive while Discord is running; exit cleanly once Discord closes
                if (!activeSession) {
                    for (const client of logClients) client.end();
                    logClients.clear();
                    server.close(() => process.exit(0));
                }
            });
        } else {
            spawn("cmd.exe", ["/c", "start", "", appUrl], { stdio: "ignore", windowsHide: true });
        }
    }

    return {
        port,
        appUrl,
        async close() {
            if (activeSession) {
                await activeSession.stop();
                activeSession = null;
            }
            for (const client of logClients) {
                client.end();
            }
            logClients.clear();
            if (uiProc && !uiProc.killed) uiProc.kill();
            await new Promise((resolve) => server.close(resolve));
        }
    };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const noUi = process.argv.includes("--no-ui");
    startAppServer({ noUi }).then(({ appUrl }) => {
        console.log(`[Would Discord] UI running at ${appUrl}`);
    });
}
