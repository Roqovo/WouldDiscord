import http from "node:http";
import net from "node:net";
import { isDiscordHost, resolveHost } from "./doh-resolver.mjs";
import { isPrivateOrReservedIp } from "./ip-guard.mjs";

const MAX_CLIENT_HELLO_BUFFER = 16 * 1024;

function parseConnectTarget(rawTarget) {
    const authority = String(rawTarget || "").trim();
    if (!authority) return null;

    let host = "";
    let portStr = "";
    if (authority.startsWith("[")) {
        const endIdx = authority.indexOf("]");
        if (endIdx === -1) return null;
        host = authority.slice(1, endIdx).trim();
        const rest = authority.slice(endIdx + 1);
        if (rest && !rest.startsWith(":")) return null;
        portStr = rest ? rest.slice(1) : "443";
    } else {
        const lastColon = authority.lastIndexOf(":");
        if (lastColon === -1) {
            host = authority;
            portStr = "443";
        } else {
            host = authority.slice(0, lastColon).trim();
            portStr = authority.slice(lastColon + 1).trim();
        }
    }

    if (!host || !/^\d{1,5}$/.test(portStr)) return null;
    const port = Number(portStr);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return { host, port };
}

function isLocalHostname(hostname) {
    const lower = String(hostname || "").toLowerCase();
    return !lower || lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local");
}

/**
 * Finds a safe byte offset inside a TLS ClientHello handshake payload
 * right in the middle of the SNI extension (so DPI cannot read the full SNI).
 * @param {Buffer} payload
 * @returns {number}
 */
export function findSniSplitOffset(payload) {
    try {
        if (payload.length < 44 || payload[0] !== 0x01) {
            return Math.max(1, Math.min(4, Math.floor(payload.length / 2)));
        }
        let pos = 4 + 2 + 32; // type(1) + len(3) + version(2) + random(32)
        if (pos >= payload.length) return 4;

        const sidLen = payload[pos];
        pos += 1 + sidLen;
        if (pos + 2 > payload.length) return 4;

        const csLen = payload.readUInt16BE(pos);
        pos += 2 + csLen;
        if (pos + 1 > payload.length) return 4;

        const cmLen = payload[pos];
        pos += 1 + cmLen;
        if (pos + 2 > payload.length) return 4;

        const extTotalLen = payload.readUInt16BE(pos);
        pos += 2;
        const extEnd = Math.min(pos + extTotalLen, payload.length);

        while (pos + 4 <= extEnd) {
            const extType = payload.readUInt16BE(pos);
            const extLen = payload.readUInt16BE(pos + 2);
            if (extType === 0x0000 && extLen > 5 && pos + 4 + extLen <= extEnd) {
                // Split inside the SNI hostname itself
                return pos + 4 + Math.floor(extLen / 2);
            }
            pos += 4 + extLen;
        }
    } catch {
        // Fallback below
    }
    return Math.max(1, Math.min(4, Math.floor(payload.length / 2)));
}

/**
 * Splits a single TLS ClientHello record into two RFC-compliant TLS Handshake records.
 * @param {Buffer} recordBuf
 * @returns {{ part1: Buffer, part2: Buffer, rest: Buffer } | null}
 */
export function splitTlsClientHelloRecord(recordBuf) {
    if (recordBuf.length < 12) return null;
    if (recordBuf[0] !== 0x16 || recordBuf[1] !== 0x03) return null;

    const recordLen = recordBuf.readUInt16BE(3);
    if (recordLen < 8 || recordBuf.length < 5 + recordLen) return null;

    const payload = recordBuf.subarray(5, 5 + recordLen);
    if (payload[0] !== 0x01) return null;

    const splitAt = findSniSplitOffset(payload);
    if (splitAt <= 0 || splitAt >= payload.length) return null;

    const verMajor = recordBuf[1];
    const verMinor = recordBuf[2];

    const slice1 = payload.subarray(0, splitAt);
    const slice2 = payload.subarray(splitAt);

    const header1 = Buffer.from([0x16, verMajor, verMinor, (slice1.length >> 8) & 0xff, slice1.length & 0xff]);
    const header2 = Buffer.from([0x16, verMajor, verMinor, (slice2.length >> 8) & 0xff, slice2.length & 0xff]);

    return {
        part1: Buffer.concat([header1, slice1]),
        part2: Buffer.concat([header2, slice2]),
        rest: recordBuf.subarray(5 + recordLen)
    };
}

function forwardWithTlsSplit(clientSocket, upstreamSocket, head) {
    let settled = false;
    let buffer = head && head.length > 0 ? Buffer.from(head) : Buffer.alloc(0);
    clientSocket.setNoDelay(true);
    upstreamSocket.setNoDelay(true);

    let clientHelloTimer = null;
    const clearHelloTimer = () => {
        if (clientHelloTimer) {
            clearTimeout(clientHelloTimer);
            clientHelloTimer = null;
        }
    };

    const pipeRest = (extra) => {
        if (settled) return;
        settled = true;
        clearHelloTimer();
        buffer = null;
        clientSocket.removeListener("data", onFirstData);
        if (extra && extra.length > 0 && !upstreamSocket.destroyed) {
            upstreamSocket.write(extra);
        }
        if (!clientSocket.destroyed && !upstreamSocket.destroyed) {
            clientSocket.pipe(upstreamSocket);
            upstreamSocket.pipe(clientSocket);
        }
    };

    const onFirstData = (chunk) => {
        if (settled) return;
        buffer = buffer.length > 0 ? Buffer.concat([buffer, chunk]) : chunk;

        // Non-TLS traffic (or empty/small): forward immediately
        if (buffer.length >= 2 && (buffer[0] !== 0x16 || buffer[1] !== 0x03)) {
            pipeRest(buffer);
            return;
        }

        if (buffer.length < 5) {
            return;
        }

        const expectedLen = 5 + buffer.readUInt16BE(3);
        if (expectedLen > MAX_CLIENT_HELLO_BUFFER) {
            pipeRest(buffer);
            return;
        }

        if (buffer.length < expectedLen) {
            return; // Wait for the rest of ClientHello record
        }

        const split = splitTlsClientHelloRecord(buffer);
        if (!split) {
            pipeRest(buffer);
            return;
        }

        settled = true;
        clearHelloTimer();
        buffer = null;
        clientSocket.removeListener("data", onFirstData);
        clientSocket.pause();

        upstreamSocket.write(split.part1, () => {
            setTimeout(() => {
                if (upstreamSocket.destroyed) return;
                upstreamSocket.write(split.part2, () => {
                    if (split.rest.length > 0 && !upstreamSocket.destroyed) {
                        upstreamSocket.write(split.rest);
                    }
                    if (!clientSocket.destroyed && !upstreamSocket.destroyed) {
                        clientSocket.pipe(upstreamSocket);
                        upstreamSocket.pipe(clientSocket);
                        clientSocket.resume();
                    }
                });
            }, 2);
        });
    };

    if (buffer.length > 0) {
        onFirstData(Buffer.alloc(0));
    }
    if (!settled) {
        clientHelloTimer = setTimeout(() => pipeRest(buffer), 10_000);
        clientSocket.once("close", clearHelloTimer);
        clientSocket.on("data", onFirstData);
    }
}

const MAX_ACTIVE_SOCKETS = 512;
const TUNNEL_IDLE_TIMEOUT_MS = 120_000;

/**
 * Starts a local HTTP CONNECT proxy with IP-based DoH + TLS SNI fragmentation
 * for Discord domains (zero external binaries, zero admin privileges).
 * @param {{ host?: string, port?: number, splitAllHttps?: boolean }} [options]
 */
export async function startTlsSplitProxy(options = {}) {
    const listenHost = options.host || "127.0.0.1";
    const listenPort = options.port ?? 0;
    const splitAllHttps = options.splitAllHttps ?? false;
    let tlsSplitEnabled = options.tlsSplitEnabled ?? true;
    const activeSockets = new Set();

    const server = http.createServer((req, res) => {
        res.writeHead(405, { "content-type": "text/plain" });
        res.end("Would Discord CONNECT proxy only");
    });

    server.on("connect", async (req, clientSocket, head) => {
        if (activeSockets.size >= MAX_ACTIVE_SOCKETS) {
            clientSocket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
            return;
        }
        activeSockets.add(clientSocket);
        clientSocket.setTimeout(TUNNEL_IDLE_TIMEOUT_MS, () => clientSocket.destroy());
        clientSocket.on("close", () => activeSockets.delete(clientSocket));

        const parsedTarget = parseConnectTarget(req.url);
        if (!parsedTarget) {
            clientSocket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
            return;
        }
        const { host: targetHost, port: targetPort } = parsedTarget;

        if (isLocalHostname(targetHost) || (net.isIP(targetHost) && isPrivateOrReservedIp(targetHost))) {
            clientSocket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
            return;
        }

        let upstreamSocket;
        try {
            const useDiscordBypass = splitAllHttps || isDiscordHost(targetHost);
            const { ip } = await resolveHost(targetHost);
            if (!ip || isPrivateOrReservedIp(ip)) {
                clientSocket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
                return;
            }

            upstreamSocket = net.createConnection({ host: ip, port: targetPort });
            activeSockets.add(upstreamSocket);
            upstreamSocket.setNoDelay(true);
            clientSocket.setNoDelay(true);

            upstreamSocket.on("close", () => {
                activeSockets.delete(upstreamSocket);
                if (!clientSocket.destroyed) clientSocket.destroy();
            });
            clientSocket.on("close", () => {
                if (upstreamSocket && !upstreamSocket.destroyed) upstreamSocket.destroy();
            });
            upstreamSocket.on("error", () => {
                if (!clientSocket.destroyed) clientSocket.destroy();
            });
            clientSocket.on("error", () => {
                if (upstreamSocket && !upstreamSocket.destroyed) upstreamSocket.destroy();
            });

            upstreamSocket.once("connect", () => {
                if (clientSocket.destroyed) {
                    upstreamSocket.destroy();
                    return;
                }
                clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
                if (tlsSplitEnabled && useDiscordBypass) {
                    forwardWithTlsSplit(clientSocket, upstreamSocket, head);
                } else {
                    if (head && head.length > 0) upstreamSocket.write(head);
                    clientSocket.pipe(upstreamSocket);
                    upstreamSocket.pipe(clientSocket);
                }
            });
        } catch {
            if (upstreamSocket && !upstreamSocket.destroyed) upstreamSocket.destroy();
            if (!clientSocket.destroyed) {
                clientSocket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
            }
        }
    });

    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(listenPort, listenHost, () => {
            server.removeListener("error", reject);
            resolve();
        });
    });

    const address = server.address();
    return {
        host: listenHost,
        port: typeof address === "object" && address ? address.port : listenPort,
        setTlsSplitEnabled(enabled) {
            tlsSplitEnabled = Boolean(enabled);
        },
        isTlsSplitEnabled() {
            return tlsSplitEnabled;
        },
        async close() {
            for (const sock of activeSockets) {
                sock.destroy();
            }
            activeSockets.clear();
            await new Promise((resolve) => server.close(resolve));
        }
    };
}
