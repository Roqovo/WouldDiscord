package io.github.dovecoteescapee.byedpi.core;

public final class ByeDpiProxy {
    static {
        System.loadLibrary("byedpi");
    }

    private volatile int fd = -1;
    private Thread worker;

    public synchronized boolean isRunning() {
        return fd >= 0;
    }

    public synchronized void start() {
        if (fd >= 0) return;
        String[] args = new String[] {
            "byedpi",
            "--ip", "127.0.0.1",
            "--port", "1080",
            "--split", "1",
            "--disorder", "1",
            "--tlsrec", "1+s",
            "--udp-fake", "3",
            "--drop-sack",
            "--auto=torst"
        };
        int sockFd = jniCreateSocketWithCommandLine(args);
        if (sockFd < 0) {
            throw new IllegalStateException("ByeDPI socket failed: " + sockFd);
        }
        this.fd = sockFd;
        worker = new Thread(() -> {
            try {
                jniStartProxy(sockFd);
            } catch (Throwable ignored) {
            } finally {
                fd = -1;
            }
        }, "WouldByeDpi");
        worker.setDaemon(true);
        worker.start();
    }

    public synchronized void stop() {
        int current = this.fd;
        if (current >= 0) {
            try {
                jniStopProxy(current);
            } catch (Throwable ignored) {
            }
            this.fd = -1;
        }
        if (worker != null) {
            worker.interrupt();
            worker = null;
        }
    }

    private native int jniCreateSocketWithCommandLine(String[] args);
    private native int jniStartProxy(int fd);
    private native int jniStopProxy(int fd);
}
