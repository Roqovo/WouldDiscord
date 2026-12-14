import http from "node:http";
import net from "node:net";
import tls from "node:tls";
import { resolveHost } from "./doh-resolver.mjs";

const TARGETS = [
    { id: "api", label: "Discord API", host: "discord.com", path: "/api/v10/gateway", ws: false },
    { id: "gateway", label: "Gateway (Чат)", host: "gateway.discord.gg", path: "/?v=10&encoding=json", ws: true },
    { id: "cdn", label: "CDN (Картинки)", host: "cdn.discordapp.com", path: "/embed/avatars/0.png", ws: false }
];

function connectViaProxy(proxyPort, host, port, timeoutMs) {
    return new Promise((resolve, reject) => {
        const req = http.request({
            host: "127.0.0.1",
            port: proxyPort,
            method: "CONNECT",
            path: `${host}:${port}`,
            timeout: timeoutMs
        });
        req.on("connect", (res, socket) => {
            if (res.statusCode === 200) {
                resolve(socket);
            } else {
                socket.destroy();
                reject(new Error(`Proxy CONNECT returned ${res.statusCode}`));
            }
        });
        req.on("timeout", () => req.destroy(new Error("Proxy CONNECT timeout")));
        req.on("error", reject);
        req.end();
    });
}

async function probeTarget(target, proxyPort = null, timeoutMs = 4500) {
    const start = Date.now();
    let rawSocket;
    let tlsSocket;
    try {
        if (proxyPort) {
            rawSocket = await connectViaProxy(proxyPort, target.host, 443, timeoutMs);
        } else {
            const { ip } = await resolveHost(target.host, timeoutMs);
            rawSocket = await new Promise((resolve, reject) => {
                const sock = net.createConnection({ host: ip, port: 443 });
                const timer = setTimeout(() => sock.destroy(new Error("TCP timeout")), timeoutMs);
                sock.once("connect", () => {
                    clearTimeout(timer);
                    resolve(sock);
                });
                sock.once("error", (err) => {
                    clearTimeout(timer);
                    reject(err);
                });
            });
        }

        const statusCode = await new Promise((resolve, reject) => {
            tlsSocket = tls.connect({
                socket: rawSocket,
                servername: target.host,
                ALPNProtocols: ["http/1.1"]
            });
            const timer = setTimeout(() => tlsSocket.destroy(new Error("TLS/HTTP timeout")), timeoutMs);
            tlsSocket.once("secureConnect", () => {
                const headers = target.ws
                    ? [
                        `GET ${target.path} HTTP/1.1`,
                        `Host: ${target.host}`,
                        "Upgrade: websocket",
                        "Connection: Upgrade",
                        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
                        "Sec-WebSocket-Version: 13",
                        "User-Agent: WouldDiscord/1.0",
                        "\r\n"
                    ].join("\r\n")
                    : [
                        `GET ${target.path} HTTP/1.1`,
                        `Host: ${target.host}`,
                        "Connection: close",
                        "User-Agent: WouldDiscord/1.0",
                        "\r\n"
                    ].join("\r\n");
                tlsSocket.write(headers);
            });
            tlsSocket.once("data", (chunk) => {
                clearTimeout(timer);
                const firstLine = chunk.toString("latin1").split("\r\n")[0] || "";
                const match = firstLine.match(/^HTTP\/\d\.\d\s+(\d{3})/);
                resolve(match ? Number(match[1]) : 200);
                tlsSocket.destroy();
            });
            tlsSocket.once("error", (err) => {
                clearTimeout(timer);
                reject(err);
            });
        });

        return {
            id: target.id,
            label: target.label,
            host: target.host,
            ok: statusCode > 0 && statusCode < 500,
            statusCode,
            latencyMs: Date.now() - start
        };
    } catch (err) {
        return {
            id: target.id,
            label: target.label,
            host: target.host,
            ok: false,
            error: err.message,
            latencyMs: Date.now() - start
        };
    } finally {
        tlsSocket?.destroy();
        rawSocket?.destroy();
    }
}

/**
 * Probes Discord API, Gateway, and CDN either directly or via our local proxy.
 * @param {{ proxyPort?: number | null, timeoutMs?: number }} [options]
 */
export async function probeDiscordConnectivity(options = {}) {
    const proxyPort = options.proxyPort ?? null;
    const timeoutMs = options.timeoutMs ?? 4500;
    const results = await Promise.all(TARGETS.map((t) => probeTarget(t, proxyPort, timeoutMs)));
    return {
        allOk: results.every((r) => r.ok),
        viaProxy: Boolean(proxyPort),
        checkedAt: new Date().toISOString(),
        results
    };
}
