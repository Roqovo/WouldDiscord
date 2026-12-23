import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { startAppServer } from "../src/launcher/app.mjs";
import { isDiscordHost, resolveHost } from "../src/network/doh-resolver.mjs";
import { isPrivateOrReservedIp } from "../src/network/ip-guard.mjs";
import { probeDiscordConnectivity } from "../src/network/prober.mjs";
import {
    findSniSplitOffset,
    splitTlsClientHelloRecord,
    startTlsSplitProxy
} from "../src/network/tls-split-proxy.mjs";
import { ZAPRET_STRATEGIES } from "../src/network/zapret-strategies.mjs";

function sendRawConnect(port, target) {
    return new Promise((resolve, reject) => {
        const sock = net.createConnection({ host: "127.0.0.1", port }, () => {
            sock.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
        });
        let data = "";
        sock.on("data", (chunk) => {
            data += chunk.toString("utf8");
            if (data.includes("\r\n\r\n")) {
                sock.destroy();
                resolve(data.split("\r\n")[0]);
            }
        });
        sock.on("end", () => resolve(data.split("\r\n")[0]));
        sock.on("error", reject);
    });
}

function sendHttpRequest(port, path, method, headers = {}) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port, path, method, headers }, (res) => {
            res.resume();
            res.on("end", () => resolve(res.statusCode));
        });
        req.on("error", reject);
        req.end();
    });
}

function buildSyntheticClientHello(hostname) {
    const nameBytes = Buffer.from(hostname, "ascii");
    const serverNameEntry = Buffer.concat([
        Buffer.from([0x00]), // host_name type
        Buffer.from([(nameBytes.length >> 8) & 0xff, nameBytes.length & 0xff]),
        nameBytes
    ]);
    const sniList = Buffer.concat([
        Buffer.from([(serverNameEntry.length >> 8) & 0xff, serverNameEntry.length & 0xff]),
        serverNameEntry
    ]);
    const sniExtension = Buffer.concat([
        Buffer.from([0x00, 0x00]), // SNI extension type
        Buffer.from([(sniList.length >> 8) & 0xff, sniList.length & 0xff]),
        sniList
    ]);
    const extensionsBlock = Buffer.concat([
        Buffer.from([(sniExtension.length >> 8) & 0xff, sniExtension.length & 0xff]),
        sniExtension
    ]);

    const body = Buffer.concat([
        Buffer.from([0x03, 0x03]), // TLS 1.2 legacy version
        Buffer.alloc(32, 0xaa), // random
        Buffer.from([0x00]), // session id len = 0
        Buffer.from([0x00, 0x02, 0x13, 0x01]), // cipher suites
        Buffer.from([0x01, 0x00]), // compression methods
        extensionsBlock
    ]);
    const handshake = Buffer.concat([
        Buffer.from([0x01, 0x00, (body.length >> 8) & 0xff, body.length & 0xff]),
        body
    ]);
    return Buffer.concat([
        Buffer.from([0x16, 0x03, 0x01, (handshake.length >> 8) & 0xff, handshake.length & 0xff]),
        handshake
    ]);
}

async function runTests() {
    // 1. Domain matching
    assert.equal(isDiscordHost("discord.com"), true);
    assert.equal(isDiscordHost("gateway.discord.gg"), true);
    assert.equal(isDiscordHost("us-east1.discord.media"), true);
    assert.equal(isDiscordHost("example.com"), false);
    console.log("[PASS] Domain matching");

    // 2. TLS ClientHello SNI offset and lossless record split
    const record = buildSyntheticClientHello("gateway.discord.gg");
    const origPayload = record.subarray(5);
    const splitOffset = findSniSplitOffset(origPayload);
    assert.ok(splitOffset > 40 && splitOffset < origPayload.length, `Unexpected split offset: ${splitOffset}`);

    const split = splitTlsClientHelloRecord(record);
    assert.ok(split, "Expected ClientHello to split");
    assert.equal(split.part1[0], 0x16);
    assert.equal(split.part2[0], 0x16);
    const reassembled = Buffer.concat([split.part1.subarray(5), split.part2.subarray(5)]);
    assert.deepEqual(reassembled, origPayload, "Reassembled handshake payload must match original");
    console.log("[PASS] TLS ClientHello SNI split is lossless and RFC-compliant");

    // 3. IP-based DoH resolution
    const doh = await resolveHost("discord.com");
    assert.ok(doh.ip && doh.ip.includes("."), `Invalid IP returned: ${JSON.stringify(doh)}`);
    console.log(`[PASS] DoH resolution for discord.com -> ${doh.ip} (${doh.source})`);

    // 4. Live TLS-Split proxy + Discord connectivity probe + toggle check
    const proxy = await startTlsSplitProxy({ splitAllHttps: false });
    try {
        assert.equal(proxy.isTlsSplitEnabled(), true);
        proxy.setTlsSplitEnabled(false);
        assert.equal(proxy.isTlsSplitEnabled(), false);
        proxy.setTlsSplitEnabled(true);
        const probe = await probeDiscordConnectivity({ proxyPort: proxy.port });
        assert.equal(probe.allOk, true, `Probe failed: ${JSON.stringify(probe)}`);
        const gw = probe.results.find((r) => r.id === "gateway");
        assert.equal(gw.statusCode, 101, `Expected WebSocket 101 Switching Protocols, got ${gw.statusCode}`);
        console.log("[PASS] Live TLS-Split proxy connected to API (200), Gateway (101 WS), CDN (200)");
    } finally {
        await proxy.close();
    }

    // 4b. Zapret strategy argument hygiene (no spaces or non-ASCII paths, full Discord UDP range)
    for (const s of ZAPRET_STRATEGIES) {
        const args = s.buildArgs();
        assert.ok(args.some((a) => a.includes("50000-65535")), `${s.id} must cover 50000-65535`);
        for (const a of args) {
            assert.equal(/[^\x20-\x7e]/.test(a), false, `Non-ASCII arg in ${s.id}: ${a}`);
            assert.equal(/\s/.test(a), false, `Whitespace in arg in ${s.id}: ${a}`);
        }
    }
    console.log("[PASS] Zapret strategies cover UDP 50000-65535 with safe ASCII args");

    // 5. Desktop App HTTP server + API endpoints
    const app = await startAppServer({ noUi: true });
    try {
        const htmlRes = await fetch(`${app.appUrl}/`);
        assert.equal(htmlRes.status, 200);
        const stateRes = await fetch(`${app.appUrl}/api/state`);
        assert.equal(stateRes.status, 200);
        const stateJson = await stateRes.json();
        assert.ok(Array.isArray(stateJson.strategies) && stateJson.strategies.length >= 3);

        const probeRes = await fetch(`${app.appUrl}/api/probe`, { method: "POST" });
        assert.equal(probeRes.status, 200);
        const probeJson = await probeRes.json();
        assert.ok(probeJson.direct || probeJson.viaTlsSplit);

        // 5b. Launcher HTTP CSRF / DNS rebinding / payload DoS protections
        const csrfOriginRes = await fetch(`${app.appUrl}/api/settings`, {
            method: "POST",
            headers: { "content-type": "application/json", origin: "https://evil.example" },
            body: JSON.stringify({ proxyMode: "auto" })
        });
        assert.equal(csrfOriginRes.status, 403);

        const csrfFetchSiteRes = await fetch(`${app.appUrl}/api/settings`, {
            method: "POST",
            headers: { "content-type": "application/json", "sec-fetch-site": "cross-site" },
            body: JSON.stringify({ proxyMode: "auto" })
        });
        assert.equal(csrfFetchSiteRes.status, 403);

        const appPort = Number(new URL(app.appUrl).port);
        const rebindStatus = await sendHttpRequest(appPort, "/api/state", "GET", { Host: "evil.example:9999" });
        assert.equal(rebindStatus, 403);

        const badRefererStatus = await sendHttpRequest(appPort, "/api/state", "GET", { Referer: "https://evil.example/page" });
        assert.equal(badRefererStatus, 403);

        const badUrlStatus = await sendHttpRequest(appPort, "http://[invalid", "GET");
        assert.ok(badUrlStatus === 400 || badUrlStatus === 403, `Expected 400/403 on malformed URL, got ${badUrlStatus}`);

        // Oversized JSON body must fail cleanly without crashing the server
        let bigBodyRejected = false;
        try {
            const bigRes = await fetch(`${app.appUrl}/api/settings`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ pad: "x".repeat(70 * 1024) })
            });
            bigBodyRejected = bigRes.status >= 400;
        } catch {
            bigBodyRejected = true; // req.destroy() closes socket cleanly
        }
        assert.equal(bigBodyRejected, true);

        // 5c. Settings round-trip preserves "mode" (and restores original mode)
        const prevMode = stateJson.settings.mode || "auto";
        const targetMode = prevMode === "builtin_tls" ? "auto" : "builtin_tls";
        try {
            const setRes = await fetch(`${app.appUrl}/api/settings`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ mode: targetMode })
            });
            assert.equal(setRes.status, 200);
            const setJson = await setRes.json();
            assert.equal(setJson.settings.mode, targetMode);

            // Invalid enum values must be ignored
            const badSetRes = await fetch(`${app.appUrl}/api/settings`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ mode: "invalid_mode", dohProvider: "evil_dns" })
            });
            assert.equal(badSetRes.status, 200);
            const badSetJson = await badSetRes.json();
            assert.equal(badSetJson.settings.mode, targetMode);
            assert.notEqual(badSetJson.settings.dohProvider, "evil_dns");
        } finally {
            await fetch(`${app.appUrl}/api/settings`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ mode: prevMode })
            });
        }

        console.log("[PASS] Launcher UI server, API routes & CSRF/DNS-rebinding guards responded cleanly");
    } finally {
        await app.close();
    }

    // 6. IP guard & CONNECT proxy SSRF protections
    assert.equal(isPrivateOrReservedIp("127.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("169.254.169.254"), true);
    assert.equal(isPrivateOrReservedIp("10.12.34.56"), true);
    assert.equal(isPrivateOrReservedIp("172.16.0.1"), true);
    assert.equal(isPrivateOrReservedIp("192.168.1.10"), true);
    assert.equal(isPrivateOrReservedIp("::1"), true);
    assert.equal(isPrivateOrReservedIp("::ffff:127.0.0.1"), true);
    assert.equal(isPrivateOrReservedIp("::ffff:7f00:1"), true);
    assert.equal(isPrivateOrReservedIp("fe80::1"), true);
    assert.equal(isPrivateOrReservedIp("1.1.1.1"), false);
    assert.equal(isPrivateOrReservedIp("162.159.136.232"), false);

    const secProxy = await startTlsSplitProxy({ splitAllHttps: false });
    try {
        const s1 = await sendRawConnect(secProxy.port, "127.0.0.1:80");
        assert.match(s1, /^HTTP\/1\.1 403 Forbidden/);
        const s2 = await sendRawConnect(secProxy.port, "169.254.169.254:80");
        assert.match(s2, /^HTTP\/1\.1 403 Forbidden/);
        const s3 = await sendRawConnect(secProxy.port, "[::1]:443");
        assert.match(s3, /^HTTP\/1\.1 403 Forbidden/);
        const s4 = await sendRawConnect(secProxy.port, "localhost:8080");
        assert.match(s4, /^HTTP\/1\.1 403 Forbidden/);
        const s5 = await sendRawConnect(secProxy.port, "discord.com:99999");
        assert.match(s5, /^HTTP\/1\.1 400 Bad Request/);
        const s6 = await sendRawConnect(secProxy.port, "0.0.0.0:443");
        assert.match(s6, /^HTTP\/1\.1 403 Forbidden/);
        const s7 = await sendRawConnect(secProxy.port, "[::ffff:127.0.0.1]:443");
        assert.match(s7, /^HTTP\/1\.1 403 Forbidden/);
        assert.equal(splitTlsClientHelloRecord(Buffer.from([0x16, 0x03, 0x01, 0x00, 0x02, 0x01])), null);
        console.log("[PASS] IP guard and CONNECT proxy SSRF/port validations blocked private targets");
    } finally {
        await secProxy.close();
    }
}

runTests().catch((err) => {
    console.error("[FAIL]", err);
    process.exit(1);
});
