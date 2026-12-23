package io.github.dovecoteescapee.byedpi.core;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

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
        start(null);
    }

    public synchronized void start(String protectSocketPath) {
        start(protectSocketPath, null);
    }

    public synchronized void start(String protectSocketPath, String[] strategyArgs) {
        if (fd >= 0) return;
        List<String> args = new ArrayList<>();
        args.add("byedpi");
        args.add("--ip");
        args.add("127.0.0.1");
        args.add("--port");
        args.add("1080");
        if (strategyArgs != null && strategyArgs.length > 0) {
            args.addAll(Arrays.asList(strategyArgs));
        } else {
            args.addAll(Arrays.asList(
                "--split", "1",
                "--disorder", "3+s",
                "--mod-http=h,d",
                "--auto=torst",
                "--tlsrec", "1+s",
                "--udp-fake", "3"
            ));
        }
        if (protectSocketPath != null && !protectSocketPath.isEmpty()) {
            args.add("--protect-path");
            args.add(protectSocketPath);
        }
        int sockFd = jniCreateSocketWithCommandLine(args.toArray(new String[0]));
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
