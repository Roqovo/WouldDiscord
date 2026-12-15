package xyz.would.discord;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class TlsSplitProxy {
    private static final int MAX_HELLO_BYTES = 16384;
    private static final int MAX_PRE_SNI_RECORD = 800;
    private static final int PIPE_BUFFER = 32768;

    private final DohResolver resolver;
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private volatile boolean running;
    private ServerSocket serverSocket;

    public TlsSplitProxy(DohResolver resolver) {
        this.resolver = resolver;
    }

    public int start() throws IOException {
        serverSocket = new ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"));
        running = true;
        Thread acceptThread = new Thread(() -> {
            while (running && !serverSocket.isClosed()) {
                try {
                    Socket client = serverSocket.accept();
                    pool.execute(() -> handleClient(client));
                } catch (IOException ignored) {
                }
            }
        }, "WouldProxyAccept");
        acceptThread.setDaemon(true);
        acceptThread.start();
        return serverSocket.getLocalPort();
    }

    public void stop() {
        running = false;
        try {
            if (serverSocket != null) serverSocket.close();
        } catch (IOException ignored) {
        }
        pool.shutdownNow();
    }

    private void handleClient(Socket client) {
        Socket upstream = null;
        try {
            client.setTcpNoDelay(true);
            InputStream cin = client.getInputStream();
            OutputStream cout = client.getOutputStream();

            ByteArrayOutputStream reqBuf = new ByteArrayOutputStream();
            int prev3 = 0, prev2 = 0, prev1 = 0;
            int b;
            while ((b = cin.read()) != -1) {
                reqBuf.write(b);
                if (prev3 == '\r' && prev2 == '\n' && prev1 == '\r' && b == '\n') {
                    break;
                }
                prev3 = prev2;
                prev2 = prev1;
                prev1 = b;
                if (reqBuf.size() > 8192) return;
            }
            if (reqBuf.size() == 0) return;

            String headerText = reqBuf.toString(StandardCharsets.ISO_8859_1.name());
            String firstLine = headerText.split("\r\n", 2)[0];
            String[] parts = firstLine.split(" ");
            if (parts.length < 2 || !"CONNECT".equalsIgnoreCase(parts[0])) {
                cout.write("HTTP/1.1 405 Method Not Allowed\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                cout.flush();
                return;
            }

            String target = parts[1];
            int colon = target.lastIndexOf(':');
            String host = colon > 0 ? target.substring(0, colon) : target;
            int port = colon > 0 ? Integer.parseInt(target.substring(colon + 1)) : 443;

            String ip = resolver.resolve(host);
            upstream = new Socket();
            upstream.setTcpNoDelay(true);
            upstream.connect(new InetSocketAddress(ip, port), 4000);

            cout.write("HTTP/1.1 200 Connection Established\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            cout.flush();

            InputStream uin = upstream.getInputStream();
            OutputStream uout = upstream.getOutputStream();

            if (resolver.isDiscordHost(host)) {
                forwardFirstTlsRecordWithSplit(cin, uout);
            }

            Socket finalUpstream = upstream;
            Thread upToClient = new Thread(() -> pipe(uin, cout, client, finalUpstream), "ProxyU2C");
            upToClient.setDaemon(true);
            upToClient.start();

            pipe(cin, uout, client, upstream);
        } catch (Exception ignored) {
            closeQuietly(client);
            closeQuietly(upstream);
        }
    }

    private static int readFully(InputStream in, byte[] buf, int off, int len) throws IOException {
        int total = 0;
        while (total < len) {
            int n = in.read(buf, off + total, len - total);
            if (n < 0) break;
            total += n;
        }
        return total;
    }

    private static void forwardFirstTlsRecordWithSplit(InputStream cin, OutputStream uout) throws IOException {
        byte[] head = new byte[5];
        int read = readFully(cin, head, 0, 5);
        if (read <= 0) return;

        if (read < 5 || head[0] != 0x16 || head[1] != 0x03) {
            uout.write(head, 0, read);
            uout.flush();
            return;
        }

        int recordLen = ((head[3] & 0xFF) << 8) | (head[4] & 0xFF);
        if (recordLen < 8 || recordLen > MAX_HELLO_BYTES) {
            uout.write(head, 0, read);
            uout.flush();
            return;
        }

        byte[] payload = new byte[recordLen];
        int offset = readFully(cin, payload, 0, recordLen);
        if (offset < recordLen || payload[0] != 0x01) {
            uout.write(head, 0, read);
            uout.write(payload, 0, offset);
            uout.flush();
            return;
        }

        int sniMid = findSniSplitOffset(payload);
        // Send pre-SNI portion cleanly (<=800B records), flush + pause 1ms right at SNI midpoint, then send remainder
        int cursor = 0;
        while (cursor < sniMid) {
            int end = Math.min(sniMid, cursor + MAX_PRE_SNI_RECORD);
            uout.write(buildHandshakeRecord(head[1], head[2], payload, cursor, end - cursor));
            cursor = end;
        }
        uout.flush();
        try {
            Thread.sleep(1);
        } catch (InterruptedException ignored) {
        }
        if (sniMid < recordLen) {
            uout.write(buildHandshakeRecord(head[1], head[2], payload, sniMid, recordLen - sniMid));
            uout.flush();
        }
    }

    private static byte[] buildHandshakeRecord(byte verMajor, byte verMinor, byte[] payload, int off, int len) {
        byte[] out = new byte[5 + len];
        out[0] = 0x16;
        out[1] = verMajor;
        out[2] = verMinor;
        out[3] = (byte) ((len >> 8) & 0xFF);
        out[4] = (byte) (len & 0xFF);
        System.arraycopy(payload, off, out, 5, len);
        return out;
    }

    private static int findSniSplitOffset(byte[] p) {
        try {
            if (p.length < 44 || p[0] != 0x01) return Math.max(1, Math.min(4, p.length / 2));
            int pos = 4 + 2 + 32;
            if (pos >= p.length) return 4;
            int sidLen = p[pos] & 0xFF;
            pos += 1 + sidLen;
            if (pos + 2 > p.length) return 4;
            int csLen = ((p[pos] & 0xFF) << 8) | (p[pos + 1] & 0xFF);
            pos += 2 + csLen;
            if (pos + 1 > p.length) return 4;
            int cmLen = p[pos] & 0xFF;
            pos += 1 + cmLen;
            if (pos + 2 > p.length) return 4;
            int extTotal = ((p[pos] & 0xFF) << 8) | (p[pos + 1] & 0xFF);
            pos += 2;
            int extEnd = Math.min(pos + extTotal, p.length);
            while (pos + 4 <= extEnd) {
                int extType = ((p[pos] & 0xFF) << 8) | (p[pos + 1] & 0xFF);
                int extLen = ((p[pos + 2] & 0xFF) << 8) | (p[pos + 3] & 0xFF);
                if (extType == 0x0000 && extLen > 5 && pos + 4 + extLen <= extEnd) {
                    return pos + 4 + (extLen / 2);
                }
                pos += 4 + extLen;
            }
        } catch (Exception ignored) {
        }
        return Math.max(1, Math.min(4, p.length / 2));
    }

    private static void pipe(InputStream in, OutputStream out, Socket a, Socket b) {
        byte[] buf = new byte[PIPE_BUFFER];
        try {
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                out.flush();
            }
        } catch (IOException ignored) {
        } finally {
            closeQuietly(a);
            closeQuietly(b);
        }
    }

    private static void closeQuietly(Socket s) {
        if (s == null) return;
        try {
            s.close();
        } catch (IOException ignored) {
        }
    }
}
