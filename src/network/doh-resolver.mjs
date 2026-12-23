import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DOMAINS_PATH = path.join(__dirname, "discord-domains.txt");

const DOH_ENDPOINTS = [
    {
        name: "Cloudflare IP",
        buildUrl: (host) => `https://1.1.1.1/dns-query?name=${encodeURIComponent(host)}&type=A`,
        headers: { accept: "application/dns-json" }
    },
    {
        name: "Google IP",
        buildUrl: (host) => `https://8.8.8.8/resolve?name=${encodeURIComponent(host)}&type=A`,
        headers: { accept: "application/json" }
    }
];

const cache = new Map();
const inFlight = new Map();
let cachedDomains = null;

/**
 * Loads Discord domain suffixes from discord-domains.txt.
 * @returns {string[]}
 */
export function loadDiscordDomains() {
    if (cachedDomains) return cachedDomains;
    if (!fs.existsSync(DOMAINS_PATH)) return ["discord.com", "discord.gg", "discordapp.com", "discordapp.net", "discord.media"];
    cachedDomains = fs
        .readFileSync(DOMAINS_PATH, "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim().toLowerCase())
        .filter((line) => line && !line.startsWith("#"));
    return cachedDomains;
}

/**
 * Checks whether a hostname belongs to Discord services.
 * @param {string} hostname
 * @returns {boolean}
 */
export function isDiscordHost(hostname) {
    const clean = (hostname || "").toLowerCase().replace(/\.$/, "");
    if (!clean) return false;
    return loadDiscordDomains().some((domain) => clean === domain || clean.endsWith(`.${domain}`));
}

const MAX_CACHE_ENTRIES = 512;
function setCacheEntry(key, val) {
    if (cache.size >= MAX_CACHE_ENTRIES && !cache.has(key)) {
        const now = Date.now();
        for (const [k, v] of cache) {
            if (v.expiresAt <= now) cache.delete(k);
        }
        if (cache.size >= MAX_CACHE_ENTRIES) {
            const oldestKey = cache.keys().next().value;
            if (oldestKey !== undefined) cache.delete(oldestKey);
        }
    }
    cache.set(key, val);
}

/**
 * Resolves an IPv4 address using IP-based DoH (immune to ISP DNS poisoning)
 * with automatic fallback to system DNS.
 * @param {string} hostname
 * @param {number} [timeoutMs=3500]
 * @returns {Promise<{ ip: string, source: string }>}
 */
export async function resolveHost(hostname, timeoutMs = 3500) {
    const clean = hostname.trim().toLowerCase();
    if (net.isIP(clean)) {
        return { ip: clean, source: "literal" };
    }

    const now = Date.now();
    const hit = cache.get(clean);
    if (hit && hit.expiresAt > now) {
        return { ip: hit.ip, source: hit.source };
    }

    if (inFlight.has(clean)) {
        return inFlight.get(clean);
    }

    const promise = (async () => {
        for (const endpoint of DOH_ENDPOINTS) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const res = await fetch(endpoint.buildUrl(clean), {
                    headers: endpoint.headers,
                    signal: controller.signal
                });
                if (!res.ok) continue;
                const json = await res.json();
                const answers = Array.isArray(json?.Answer) ? json.Answer : [];
                const record = answers.find((a) => a.type === 1 && net.isIPv4(a.data));
                if (record) {
                    const ttlSec = Math.min(Math.max(Number(record.TTL) || 60, 30), 300);
                    setCacheEntry(clean, {
                        ip: record.data,
                        source: endpoint.name,
                        expiresAt: Date.now() + ttlSec * 1000
                    });
                    return { ip: record.data, source: endpoint.name };
                }
            } catch {
                // Try next DoH endpoint
            } finally {
                clearTimeout(timer);
            }
        }

        const sys = await dns.lookup(clean, { family: 4 });
        setCacheEntry(clean, { ip: sys.address, source: "system", expiresAt: Date.now() + 60_000 });
        return { ip: sys.address, source: "system" };
    })();

    inFlight.set(clean, promise);
    try {
        return await promise;
    } finally {
        inFlight.delete(clean);
    }
}
