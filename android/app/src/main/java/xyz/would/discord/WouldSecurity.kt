package xyz.would.discord

import java.net.Inet4Address
import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.net.URL

/**
 * Network, SSRF, and input-sanitization guards mirroring the desktop security hardening:
 * - Blocks private/loopback/link-local/CGNAT/reserved IPv4 & IPv6 targets (anti-SSRF)
 * - Enforces HTTPS-only external URLs without embedded credentials
 * - Clamps untrusted badge registry & user script payloads
 */
object WouldSecurity {
    private val IPV4_RE = Regex("^\\d{1,3}(\\.\\d{1,3}){3}$")
    private val SAFE_KEY_RE = Regex("^[A-Za-z0-9_.-]{1,64}$")
    private val FORBIDDEN_KEYS = setOf("__proto__", "constructor", "prototype")

    const val MAX_REMOTE_REGISTRY_BYTES = 512 * 1024
    const val MAX_BANNER_IMAGE_BYTES = 8 * 1024 * 1024
    const val MAX_BADGES = 64
    const val MAX_SCRIPTS = 64

    fun isSafeKey(raw: String?): Boolean {
        val clean = raw?.trim().orEmpty()
        return clean.isNotEmpty() && clean !in FORBIDDEN_KEYS && SAFE_KEY_RE.matches(clean)
    }

    fun clampText(raw: String?, maxLen: Int): String =
        (raw ?: "").trim().take(maxLen)

    fun parseExternalHttpsUrl(rawUrl: String?, allowHttp: Boolean = false): String? {
        val trimmed = rawUrl?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed.length > 1024) return null
        return runCatching {
            val uri = URI(trimmed)
            val scheme = uri.scheme?.lowercase() ?: return null
            if (scheme != "https" && !(allowHttp && scheme == "http")) return null
            if (!uri.userInfo.isNullOrEmpty()) return null
            val host = uri.host?.trim()?.removeSurrounding("[", "]")?.lowercase() ?: return null
            if (host.isEmpty() || host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) {
                return null
            }
            if (isIpLiteral(host) && isPrivateOrReservedIp(host)) return null
            uri.toASCIIString()
        }.getOrNull()
    }

    fun isPrivateOrReservedIp(rawIp: String?): Boolean {
        var ip = rawIp?.trim()?.lowercase().orEmpty()
        if (ip.startsWith("[") && ip.endsWith("]")) {
            ip = ip.substring(1, ip.length - 1)
        }
        val zoneIdx = ip.indexOf('%')
        if (zoneIdx != -1) ip = ip.substring(0, zoneIdx)
        if (ip.isEmpty()) return true

        if (IPV4_RE.matches(ip)) {
            return isPrivateOrReservedIpv4(ip)
        }

        return runCatching {
            val addr = InetAddress.getByName(ip)
            isPrivateOrReservedAddress(addr)
        }.getOrDefault(true)
    }

    fun isPrivateOrReservedAddress(addr: InetAddress): Boolean {
        if (addr.isAnyLocalAddress || addr.isLoopbackAddress || addr.isLinkLocalAddress ||
            addr.isSiteLocalAddress || addr.isMulticastAddress
        ) {
            return true
        }
        return when (addr) {
            is Inet4Address -> isPrivateOrReservedIpv4Bytes(addr.address)
            is Inet6Address -> {
                val b = addr.address
                // Check IPv4-mapped ::ffff:0:0/96
                val isV4Mapped = (0 until 10).all { b[it] == 0.toByte() } &&
                    b[10] == 0xff.toByte() && b[11] == 0xff.toByte()
                if (isV4Mapped) {
                    val v4 = byteArrayOf(b[12], b[13], b[14], b[15])
                    return isPrivateOrReservedIpv4Bytes(v4)
                }
                val first = ((b[0].toInt() and 0xFF) shl 8) or (b[1].toInt() and 0xFF)
                val second = ((b[2].toInt() and 0xFF) shl 8) or (b[3].toInt() and 0xFF)
                if ((first and 0xFE00) == 0xFC00) return true // fc00::/7 ULA
                if ((first and 0xFFC0) == 0xFE80) return true // fe80::/10 Link-Local
                if ((first and 0xFF00) == 0xFF00) return true // ff00::/8 Multicast
                if (first == 0x2001 && second == 0x0DB8) return true // 2001:db8::/32
                false
            }
            else -> true
        }
    }

    fun validatePublicHttpsUrl(rawUrl: String?): URL? {
        val safeStr = parseExternalHttpsUrl(rawUrl, allowHttp = false) ?: return null
        return runCatching {
            val url = URL(safeStr)
            val host = url.host.removeSurrounding("[", "]")
            val resolved = InetAddress.getAllByName(host)
            if (resolved.isEmpty() || resolved.any(::isPrivateOrReservedAddress)) return null
            url
        }.getOrNull()
    }

    private fun isIpLiteral(host: String): Boolean =
        IPV4_RE.matches(host) || host.contains(':')

    private fun isPrivateOrReservedIpv4(ip: String): Boolean {
        val parts = ip.split('.')
        if (parts.size != 4) return true
        val bytes = ByteArray(4)
        for (i in 0 until 4) {
            val v = parts[i].toIntOrNull() ?: return true
            if (v !in 0..255) return true
            bytes[i] = v.toByte()
        }
        return isPrivateOrReservedIpv4Bytes(bytes)
    }

    private fun isPrivateOrReservedIpv4Bytes(b: ByteArray): Boolean {
        if (b.size != 4) return true
        val a = b[0].toInt() and 0xFF
        val b2 = b[1].toInt() and 0xFF
        val c = b[2].toInt() and 0xFF
        if (a == 0) return true                                  // 0.0.0.0/8
        if (a == 10) return true                                 // 10.0.0.0/8
        if (a == 100 && b2 in 64..127) return true               // 100.64.0.0/10 (CGNAT)
        if (a == 127) return true                                // 127.0.0.0/8
        if (a == 169 && b2 == 254) return true                   // 169.254.0.0/16 (link-local / metadata)
        if (a == 172 && b2 in 16..31) return true                // 172.16.0.0/12
        if (a == 192 && b2 == 0 && (c == 0 || c == 2)) return true // IETF / TEST-NET-1
        if (a == 192 && b2 == 168) return true                   // 192.168.0.0/16
        if (a == 198 && (b2 == 18 || b2 == 19)) return true      // 198.18.0.0/15
        if (a == 198 && b2 == 51 && c == 100) return true        // TEST-NET-2
        if (a == 203 && b2 == 0 && c == 113) return true         // TEST-NET-3
        if (a >= 224) return true                                // Multicast / reserved / broadcast
        return false
    }
}
