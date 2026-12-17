import net from "node:net";

function stripIpv6ZoneAndBrackets(raw) {
    let s = String(raw || "").trim().toLowerCase();
    if (s.startsWith("[") && s.endsWith("]")) {
        s = s.slice(1, -1);
    }
    const zoneIdx = s.indexOf("%");
    if (zoneIdx !== -1) {
        s = s.slice(0, zoneIdx);
    }
    return s;
}

function isPrivateOrReservedIpv4(ip) {
    const parts = ip.split(".");
    if (parts.length !== 4) return true;
    const nums = parts.map((p) => Number(p));
    if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b, c] = nums;

    if (a === 0) return true;                               // 0.0.0.0/8 ("this" network)
    if (a === 10) return true;                              // 10.0.0.0/8 (RFC1918)
    if (a === 100 && b >= 64 && b <= 127) return true;      // 100.64.0.0/10 (CGNAT)
    if (a === 127) return true;                             // 127.0.0.0/8 (loopback)
    if (a === 169 && b === 254) return true;                // 169.254.0.0/16 (link-local / cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true;       // 172.16.0.0/12 (RFC1918)
    if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol / TEST-NET-1
    if (a === 192 && b === 168) return true;                // 192.168.0.0/16 (RFC1918)
    if (a === 198 && (b === 18 || b === 19)) return true;   // 198.18.0.0/15 (benchmarking)
    if (a === 198 && b === 51 && c === 100) return true;    // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true;     // TEST-NET-3
    if (a >= 224) return true;                              // Multicast / reserved / broadcast
    return false;
}

function expandIpv6Hextets(ip) {
    const halves = ip.split("::");
    if (halves.length > 2) return null;
    const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
    const right = halves.length === 2 && halves[1] ? halves[1].split(":").filter(Boolean) : [];
    const missing = 8 - (left.length + right.length);
    if (halves.length === 1 && missing !== 0) return null;
    if (halves.length === 2 && missing < 0) return null;
    const zeros = Array(Math.max(0, missing)).fill("0");
    const full = [...left, ...zeros, ...right];
    if (full.length !== 8) return null;
    const hextets = full.map((h) => Number.parseInt(h, 16));
    if (hextets.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
    return hextets;
}

export function isPrivateOrReservedIp(rawIp) {
    const ip = stripIpv6ZoneAndBrackets(rawIp);
    if (!ip) return true;

    if (net.isIPv4(ip)) {
        return isPrivateOrReservedIpv4(ip);
    }

    if (!net.isIPv6(ip)) {
        return true;
    }

    // Handle dotted IPv4-mapped / compatible IPv6 (e.g. ::ffff:127.0.0.1)
    const lastColon = ip.lastIndexOf(":");
    const tail = lastColon !== -1 ? ip.slice(lastColon + 1) : "";
    if (tail.includes(".") && net.isIPv4(tail)) {
        return isPrivateOrReservedIpv4(tail);
    }

    const hextets = expandIpv6Hextets(ip);
    if (!hextets) return true;

    const isAllZero = hextets.slice(0, 7).every((x) => x === 0);
    if (isAllZero && (hextets[7] === 0 || hextets[7] === 1)) return true; // :: and ::1

    // ::ffff:0:0/96 (IPv4-mapped IPv6 in pure hex form)
    if (
        hextets[0] === 0 && hextets[1] === 0 && hextets[2] === 0 &&
        hextets[3] === 0 && hextets[4] === 0 && hextets[5] === 0xffff
    ) {
        const ipv4 = `${hextets[6] >> 8}.${hextets[6] & 0xff}.${hextets[7] >> 8}.${hextets[7] & 0xff}`;
        return isPrivateOrReservedIpv4(ipv4);
    }

    const first = hextets[0];
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 Unique Local Address
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 Link-Local
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 Multicast
    if (first === 0x2001 && hextets[1] === 0x0db8) return true; // 2001:db8::/32 Documentation

    return false;
}
