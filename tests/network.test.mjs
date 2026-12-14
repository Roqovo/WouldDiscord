import assert from "node:assert/strict";
import { startAppServer } from "../src/launcher/app.mjs";
import { isDiscordHost, resolveHost } from "../src/network/doh-resolver.mjs";
import { probeDiscordConnectivity } from "../src/network/prober.mjs";
import {
    findSniSplitOffset,
    splitTlsClientHelloRecord,
    startTlsSplitProxy
} from "../src/network/tls-split-proxy.mjs";
import { ZAPRET_STRATEGIES } from "../src/network/zapret-strategies.mjs";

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
        console.log("[PASS] Launcher UI server & API routes responded cleanly");
    } finally {
        await app.close();
    }
}

runTests().catch((err) => {
    console.error("[FAIL]", err);
    process.exit(1);
});
