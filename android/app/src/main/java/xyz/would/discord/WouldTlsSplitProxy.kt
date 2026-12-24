package xyz.would.discord

import android.util.Log
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.nio.charset.StandardCharsets
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Pure-userspace HTTP CONNECT proxy with DoH + TLS ClientHello SNI fragmentation.
 * Direct Android port of the desktop `tls-split-proxy.mjs` bypass:
 * - Zero Android VPN permission required
 * - Zero native binaries / raw sockets / protect-path
 * - Binds to 127.0.0.1:<ephemeral port> (never conflicts with port 1080)
 * - Blocks private/reserved IPs (anti-SSRF via [WouldSecurity])
 */
class WouldTlsSplitProxy {
    enum class SplitMode(val id: String, val label: String) {
        SNI_RECORD("sni_record", "TLS-Record SNI Split (как на ПК, 2мс)"),
        TRIPLE_SNI("triple_sni", "Тройной TLS-Record Split (жёсткий ТСПУ, 5мс)"),
        TCP_CHUNK("tcp_chunk", "TCP-фрагментация 1 байт + SNI (10мс)"),
    }

    companion object {
        private const val TAG = "WouldTlsSplit"
        private const val MAX_CLIENT_HELLO_BUFFER = 16 * 1024
        private const val MAX_REQUEST_HEAD = 8 * 1024
        private const val MAX_ACTIVE_TUNNELS = 256
        private const val CONNECT_TIMEOUT_MS = 6_000
        private const val HELLO_TIMEOUT_MS = 8_000
        private const val IDLE_TIMEOUT_MS = 120_000

        /**
         * Finds a safe byte offset inside a TLS ClientHello handshake payload
         * right in the middle of the SNI extension (so DPI cannot read the full SNI).
         */
        fun findSniSplitOffset(payload: ByteArray): Int {
            return try {
                if (payload.size < 44 || (payload[0].toInt() and 0xFF) != 0x01) {
                    return (payload.size / 2).coerceIn(1, 4)
                }
                var pos = 4 + 2 + 32 // type(1) + len(3) + version(2) + random(32)
                if (pos >= payload.size) return 4

                val sidLen = payload[pos].toInt() and 0xFF
                pos += 1 + sidLen
                if (pos + 2 > payload.size) return 4

                val csLen = readUInt16BE(payload, pos)
                pos += 2 + csLen
                if (pos + 1 > payload.size) return 4

                val cmLen = payload[pos].toInt() and 0xFF
                pos += 1 + cmLen
                if (pos + 2 > payload.size) return 4

                val extTotalLen = readUInt16BE(payload, pos)
                pos += 2
                val extEnd = (pos + extTotalLen).coerceAtMost(payload.size)

                while (pos + 4 <= extEnd) {
                    val extType = readUInt16BE(payload, pos)
                    val extLen = readUInt16BE(payload, pos + 2)
                    if (extType == 0x0000 && extLen > 5 && pos + 4 + extLen <= extEnd) {
                        return pos + 4 + (extLen / 2)
                    }
                    pos += 4 + extLen
                }
                (payload.size / 2).coerceIn(1, 4)
            } catch (_: Throwable) {
                (payload.size / 2).coerceIn(1, 4)
            }
        }

        private fun readUInt16BE(buf: ByteArray, offset: Int): Int =
            ((buf[offset].toInt() and 0xFF) shl 8) or (buf[offset + 1].toInt() and 0xFF)

        private fun buildTlsRecord(verMajor: Byte, verMinor: Byte, payload: ByteArray, from: Int, to: Int): ByteArray {
            val len = to - from
            val out = ByteArray(5 + len)
            out[0] = 0x16
            out[1] = verMajor
            out[2] = verMinor
            out[3] = ((len shr 8) and 0xFF).toByte()
            out[4] = (len and 0xFF).toByte()
            System.arraycopy(payload, from, out, 5, len)
            return out
        }

        private fun splitClientHelloRecords(recordBuf: ByteArray, triple: Boolean): List<ByteArray>? {
            if (recordBuf.size < 12) return null
            if ((recordBuf[0].toInt() and 0xFF) != 0x16 || (recordBuf[1].toInt() and 0xFF) != 0x03) return null
            val recordLen = readUInt16BE(recordBuf, 3)
            if (recordLen < 8 || recordBuf.size < 5 + recordLen) return null
            val payload = recordBuf.copyOfRange(5, 5 + recordLen)
            if ((payload[0].toInt() and 0xFF) != 0x01) return null

            val splitAt = findSniSplitOffset(payload)
            if (splitAt <= 1 || splitAt >= payload.size) return null

            val verMajor = recordBuf[1]
            val verMinor = recordBuf[2]
            val rest = if (recordBuf.size > 5 + recordLen) {
                recordBuf.copyOfRange(5 + recordLen, recordBuf.size)
            } else null

            val parts = ArrayList<ByteArray>(4)
            if (triple && splitAt > 4) {
                parts.add(buildTlsRecord(verMajor, verMinor, payload, 0, 1))
                parts.add(buildTlsRecord(verMajor, verMinor, payload, 1, splitAt))
                parts.add(buildTlsRecord(verMajor, verMinor, payload, splitAt, payload.size))
            } else {
                parts.add(buildTlsRecord(verMajor, verMinor, payload, 0, splitAt))
                parts.add(buildTlsRecord(verMajor, verMinor, payload, splitAt, payload.size))
            }
            if (rest != null && rest.isNotEmpty()) parts.add(rest)
            return parts
        }

        private fun isLocalHostname(hostname: String): Boolean {
            val lower = hostname.lowercase()
            return lower.isEmpty() || lower == "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local")
        }

        private fun parseConnectTarget(rawTarget: String): Pair<String, Int>? {
            val authority = rawTarget.trim()
            if (authority.isEmpty()) return null
            val host: String
            val portStr: String
            if (authority.startsWith("[")) {
                val endIdx = authority.indexOf(']')
                if (endIdx == -1) return null
                host = authority.substring(1, endIdx).trim()
                val rest = authority.substring(endIdx + 1)
                if (rest.isNotEmpty() && !rest.startsWith(":")) return null
                portStr = if (rest.isNotEmpty()) rest.substring(1) else "443"
            } else {
                val lastColon = authority.lastIndexOf(':')
                if (lastColon == -1) {
                    host = authority
                    portStr = "443"
                } else {
                    host = authority.substring(0, lastColon).trim()
                    portStr = authority.substring(lastColon + 1).trim()
                }
            }
            if (host.isEmpty()) return null
            val port = portStr.toIntOrNull() ?: return null
            if (port !in 1..65535) return null
            return host to port
        }
    }

    private val running = AtomicBoolean(false)
    private val activeTunnels = AtomicInteger(0)
    private val pool = Executors.newCachedThreadPool { r ->
        Thread(r, "WouldTlsSplitWorker").apply { isDaemon = true }
    }

    @Volatile
    private var serverSocket: ServerSocket? = null
    @Volatile
    private var acceptThread: Thread? = null
    @Volatile
    var port: Int = 0
        private set
    @Volatile
    var lastError: String? = null
        private set
    @Volatile
    var splitMode: SplitMode = SplitMode.SNI_RECORD

    fun isRunning(): Boolean {
        val srv = serverSocket ?: return false
        return running.get() && srv.isBound && !srv.isClosed && port > 0
    }

    @Synchronized
    fun start() {
        if (isRunning()) return
        lastError = null
        try {
            val srv = ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 64)
            }
            serverSocket = srv
            port = srv.localPort
            running.set(true)
            acceptThread = Thread({ acceptLoop(srv) }, "WouldTlsSplitAccept").apply {
                isDaemon = true
                start()
            }
            Log.i(TAG, "TLS-Split proxy started on 127.0.0.1:$port")
        } catch (t: Throwable) {
            lastError = t.message ?: t.javaClass.simpleName
            Log.e(TAG, "Failed to start TLS-Split proxy", t)
            stop()
        }
    }

    @Synchronized
    fun stop() {
        running.set(false)
        port = 0
        val srv = serverSocket
        serverSocket = null
        if (srv != null) {
            runCatching { srv.close() }
        }
        acceptThread?.interrupt()
        acceptThread = null
    }

    private fun acceptLoop(srv: ServerSocket) {
        while (running.get() && !srv.isClosed) {
            try {
                val client = srv.accept()
                if (activeTunnels.get() >= MAX_ACTIVE_TUNNELS) {
                    runCatching {
                        client.getOutputStream().write("HTTP/1.1 503 Service Unavailable\r\n\r\n".toByteArray(StandardCharsets.US_ASCII))
                        client.close()
                    }
                    continue
                }
                pool.execute { handleClient(client) }
            } catch (t: Throwable) {
                if (!running.get() || srv.isClosed) break
            }
        }
    }

    private fun handleClient(client: Socket) {
        activeTunnels.incrementAndGet()
        var upstream: Socket? = null
        try {
            client.tcpNoDelay = true
            client.soTimeout = HELLO_TIMEOUT_MS
            val clientIn = client.getInputStream()
            val clientOut = client.getOutputStream()

            val headerBytes = readHttpHeader(clientIn) ?: return
            val firstLineEnd = indexOfCrlf(headerBytes)
            val requestLine = if (firstLineEnd >= 0) {
                String(headerBytes, 0, firstLineEnd, StandardCharsets.US_ASCII)
            } else {
                String(headerBytes, StandardCharsets.US_ASCII)
            }
            val parts = requestLine.trim().split(Regex("\\s+"))
            if (parts.size < 2 || !parts[0].equals("CONNECT", ignoreCase = true)) {
                clientOut.write("HTTP/1.1 405 Method Not Allowed\r\n\r\n".toByteArray(StandardCharsets.US_ASCII))
                clientOut.flush()
                return
            }

            val parsed = parseConnectTarget(parts[1])
            if (parsed == null) {
                clientOut.write("HTTP/1.1 400 Bad Request\r\n\r\n".toByteArray(StandardCharsets.US_ASCII))
                clientOut.flush()
                return
            }
            val (targetHost, targetPort) = parsed
            if (isLocalHostname(targetHost) || WouldSecurity.isPrivateOrReservedIp(targetHost) && isIpLiteral(targetHost)) {
                clientOut.write("HTTP/1.1 403 Forbidden\r\n\r\n".toByteArray(StandardCharsets.US_ASCII))
                clientOut.flush()
                return
            }

            val resolvedIp = WouldDohDns.lookup(targetHost)
                .firstOrNull { !WouldSecurity.isPrivateOrReservedAddress(it) }
                ?.hostAddress
                ?: run {
                    clientOut.write("HTTP/1.1 502 Bad Gateway\r\n\r\n".toByteArray(StandardCharsets.US_ASCII))
                    clientOut.flush()
                    return
                }

            upstream = Socket().apply {
                tcpNoDelay = true
                connect(InetSocketAddress(resolvedIp, targetPort), CONNECT_TIMEOUT_MS)
                soTimeout = IDLE_TIMEOUT_MS
            }
            val upIn = upstream.getInputStream()
            val upOut = upstream.getOutputStream()

            clientOut.write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray(StandardCharsets.US_ASCII))
            clientOut.flush()

            // Read first TLS ClientHello record and fragment SNI just like desktop tls-split-proxy.mjs
            forwardFirstClientHelloWithSplit(clientIn, upOut, splitMode)

            client.soTimeout = IDLE_TIMEOUT_MS
            // Pump upstream -> client on worker thread; client -> upstream on current thread
            val reverseFuture = pool.submit {
                runCatching { copyStream(upIn, clientOut) }
                runCatching { client.shutdownOutput() }
            }
            runCatching { copyStream(clientIn, upOut) }
            runCatching { upstream.shutdownOutput() }
            runCatching { reverseFuture.get() }
        } catch (_: Throwable) {
            // Connection closed/failed cleanly
        } finally {
            runCatching { upstream?.close() }
            runCatching { client.close() }
            activeTunnels.decrementAndGet()
        }
    }

    private fun forwardFirstClientHelloWithSplit(clientIn: InputStream, upOut: OutputStream, mode: SplitMode) {
        val buf = ByteArrayOutputStream(1024)
        val tmp = ByteArray(1024)
        val firstRead = clientIn.read(tmp)
        if (firstRead <= 0) return
        buf.write(tmp, 0, firstRead)

        var data = buf.toByteArray()
        // Non-TLS traffic: forward immediately
        if (data.size >= 2 && ((data[0].toInt() and 0xFF) != 0x16 || (data[1].toInt() and 0xFF) != 0x03)) {
            upOut.write(data)
            upOut.flush()
            return
        }

        // Accumulate until full TLS ClientHello record arrives (up to MAX_CLIENT_HELLO_BUFFER)
        while (data.size < 5 && data.size < MAX_CLIENT_HELLO_BUFFER) {
            val r = clientIn.read(tmp)
            if (r <= 0) break
            buf.write(tmp, 0, r)
            data = buf.toByteArray()
        }
        if (data.size < 5) {
            upOut.write(data)
            upOut.flush()
            return
        }
        val expectedLen = 5 + readUInt16BE(data, 3)
        if (expectedLen > MAX_CLIENT_HELLO_BUFFER) {
            upOut.write(data)
            upOut.flush()
            return
        }
        while (data.size < expectedLen) {
            val r = clientIn.read(tmp)
            if (r <= 0) break
            buf.write(tmp, 0, r)
            data = buf.toByteArray()
        }

        when (mode) {
            SplitMode.SNI_RECORD -> {
                val parts = splitClientHelloRecords(data, triple = false)
                if (parts == null) {
                    upOut.write(data)
                    upOut.flush()
                } else {
                    writeWithDelay(upOut, parts, 2L)
                }
            }
            SplitMode.TRIPLE_SNI -> {
                val parts = splitClientHelloRecords(data, triple = true)
                if (parts == null) {
                    upOut.write(data)
                    upOut.flush()
                } else {
                    writeWithDelay(upOut, parts, 5L)
                }
            }
            SplitMode.TCP_CHUNK -> {
                if (data.size < 12) {
                    upOut.write(data)
                    upOut.flush()
                } else {
                    val splitAt = (5 + findSniSplitOffset(data.copyOfRange(5, data.size))).coerceIn(2, data.size - 1)
                    upOut.write(data, 0, 1)
                    upOut.flush()
                    runCatching { Thread.sleep(10L) }
                    upOut.write(data, 1, splitAt - 1)
                    upOut.flush()
                    runCatching { Thread.sleep(10L) }
                    upOut.write(data, splitAt, data.size - splitAt)
                    upOut.flush()
                }
            }
        }
    }

    private fun writeWithDelay(out: OutputStream, parts: List<ByteArray>, delayMs: Long) {
        for (i in parts.indices) {
            out.write(parts[i])
            out.flush()
            if (i < parts.lastIndex && delayMs > 0L) {
                runCatching { Thread.sleep(delayMs) }
            }
        }
    }

    private fun readHttpHeader(input: InputStream): ByteArray? {
        val out = ByteArrayOutputStream(256)
        var state = 0
        while (out.size() < MAX_REQUEST_HEAD) {
            val b = input.read()
            if (b < 0) return null
            out.write(b)
            state = when {
                state == 0 && b == '\r'.code -> 1
                state == 1 && b == '\n'.code -> 2
                state == 2 && b == '\r'.code -> 3
                state == 3 && b == '\n'.code -> return out.toByteArray()
                b == '\r'.code -> 1
                else -> 0
            }
        }
        return null
    }

    private fun indexOfCrlf(bytes: ByteArray): Int {
        for (i in 0 until bytes.size - 1) {
            if (bytes[i] == '\r'.code.toByte() && bytes[i + 1] == '\n'.code.toByte()) return i
        }
        return -1
    }

    private fun isIpLiteral(host: String): Boolean =
        Regex("^\\d{1,3}(\\.\\d{1,3}){3}$").matches(host) || host.contains(':')

    private fun copyStream(input: InputStream, output: OutputStream) {
        val buffer = ByteArray(16 * 1024)
        while (true) {
            val read = input.read(buffer)
            if (read <= 0) break
            output.write(buffer, 0, read)
            output.flush()
        }
    }
}
