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
            let settled = false;
            let responseHead = "";
            const finish = (err, code) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                tlsSocket.destroy();
                if (err) reject(err);
                else resolve(code);
            };
            const timer = setTimeout(() => finish(new Error("TLS/HTTP timeout")), timeoutMs);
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
            tlsSocket.on("data", (chunk) => {
                responseHead += chunk.toString("latin1");
                const lineEnd = responseHead.indexOf("\r\n");
                if (lineEnd === -1 && responseHead.length < 256) return;
                const firstLine = (lineEnd === -1 ? responseHead : responseHead.slice(0, lineEnd)).trim();
                const match = firstLine.match(/^HTTP\/\d\.\d\s+(\d{3})/);
                if (!match) {
                    finish(new Error(`Invalid HTTP status line: ${firstLine.slice(0, 48)}`));
                    return;
                }
                finish(null, Number(match[1]));
            });
            tlsSocket.once("end", () => finish(new Error("TLS connection closed before HTTP response")));
            tlsSocket.once("close", () => finish(new Error("TLS socket closed before HTTP response")));
            tlsSocket.once("error", (err) => finish(err));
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
