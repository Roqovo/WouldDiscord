package io.github.dovecoteescapee.byedpi.services;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.LocalServerSocket;
import android.net.LocalSocket;
import android.net.LocalSocketAddress;
import android.net.VpnService;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.system.Os;
import android.util.Log;

import java.io.File;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;

import io.github.dovecoteescapee.byedpi.core.ByeDpiProxy;
import io.github.dovecoteescapee.byedpi.core.TProxyService;
import xyz.would.discord.WouldNetworkController;

public final class WouldVpnService extends VpnService {
    private static final String TAG = "WouldVpn";
    public static final String ACTION_START = "xyz.would.discord.VPN_START";
    public static final String ACTION_STOP = "xyz.would.discord.VPN_STOP";
    public static final String ACTION_RESTART = "xyz.would.discord.VPN_RESTART";
    private static final String CHANNEL_ID = "would_vpn";
    private static final int NOTIF_ID = 7711;

    public static volatile boolean isRunning = false;
    public static volatile boolean isStarting = false;
    public static volatile String lastError = null;

    private final ByeDpiProxy proxy = new ByeDpiProxy();
    private ParcelFileDescriptor tunFd;
    private LocalServerSocket protectServer;
    private LocalSocket protectBoundSocket;
    private Thread protectThread;
    private Thread startThread;
    private File protectSocketFile;
    private volatile boolean started = false;
    private volatile boolean stopRequested = false;

    public static void ensureStarted(Context ctx) {
        Intent i = new Intent(ctx, WouldVpnService.class);
        i.setAction(ACTION_START);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(i);
        } else {
            ctx.startService(i);
        }
    }

    public static void stopService(Context ctx) {
        Intent i = new Intent(ctx, WouldVpnService.class);
        i.setAction(ACTION_STOP);
        ctx.startService(i);
    }

    public static void restartService(Context ctx) {
        Intent i = new Intent(ctx, WouldVpnService.class);
        i.setAction(ACTION_RESTART);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ctx.startForegroundService(i);
        } else {
            ctx.startService(i);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "Would Discord (Без VPN)",
                    NotificationManager.IMPORTANCE_LOW
                );
                ch.setShowBadge(false);
                nm.createNotificationChannel(ch);
            }
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopTunnel();
            return START_NOT_STICKY;
        }
        if (ACTION_RESTART.equals(action)) {
            restartTunnel();
            return START_STICKY;
        }
        startTunnel();
        return START_STICKY;
    }

    private synchronized void restartTunnel() {
        stopRequested = true;
        started = false;
        isRunning = false;
        isStarting = false;
        if (startThread != null && startThread != Thread.currentThread()) {
            startThread.interrupt();
        }
        startThread = null;
        try {
            TProxyService.TProxyStopService();
        } catch (Throwable ignored) {
        }
        if (tunFd != null) {
            try {
                tunFd.close();
            } catch (Throwable ignored) {
            }
            tunFd = null;
        }
        proxy.stop();
        stopProtectServer();
        startTunnel();
    }

    private synchronized void startTunnel() {
        if (started || isStarting) return;
        stopRequested = false;
        isStarting = true;
        lastError = null;
        try {
            Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
            Intent launchIntent = getPackageManager().getLaunchIntentForPackage(getPackageName());
            PendingIntent contentIntent = launchIntent != null
                ? PendingIntent.getActivity(
                    this,
                    0,
                    launchIntent,
                    PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
                )
                : null;
            Notification.Builder builderNotif = nb
                .setContentTitle("Would Discord")
                .setContentText("Встроенный обход блокировок активен (ByeDPI)")
                .setSmallIcon(getApplicationInfo().icon)
                .setOngoing(true);
            if (contentIntent != null) {
                builderNotif.setContentIntent(contentIntent);
            }
            Notification notif = builderNotif.build();

            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIF_ID, notif);
            }
        } catch (Throwable t) {
            isStarting = false;
            lastError = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            Log.e(TAG, "startForeground failed", t);
            stopTunnel();
            return;
        }

        startThread = new Thread(this::startTunnelWorker, "WouldVpnStart");
        startThread.setDaemon(true);
        startThread.start();
    }

    private void startTunnelWorker() {
        try {
            String protectPath = startProtectServer();
            Log.i(TAG, "protect socket ready: " + protectPath + " (len=" + protectPath.length() + ")");
            if (stopRequested) return;

            String[] strategyArgs = WouldNetworkController.INSTANCE.activeStrategyArgs();
            Log.i(TAG, "Starting ByeDPI strategy (" + WouldNetworkController.INSTANCE.getStrategyId() + "): " + android.text.TextUtils.join(" ", strategyArgs));
            proxy.start(protectPath, strategyArgs);
            Log.i(TAG, "ByeDPI proxy started");
            try {
                Thread.sleep(200);
            } catch (InterruptedException ignored) {
                if (stopRequested) return;
            }
            if (!proxy.isRunning()) {
                throw new IllegalStateException("ByeDPI proxy exited immediately");
            }
            if (stopRequested) return;

            Builder builder = new Builder()
                .setSession("Would Discord")
                .addAddress("10.10.10.10", 32)
                .addRoute("0.0.0.0", 0)
                .addDnsServer("1.1.1.1")
                .addDnsServer("8.8.8.8")
                .addDnsServer("94.140.14.14")
                .setMtu(1500);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                builder.setMetered(false);
            }

            try {
                builder.addAllowedApplication(getPackageName());
            } catch (PackageManager.NameNotFoundException ignored) {
            }

            ParcelFileDescriptor established = builder.establish();
            if (established == null) {
                throw new IllegalStateException("VPN establish() returned null (нет разрешения VPN)");
            }
            synchronized (this) {
                if (stopRequested) {
                    try {
                        established.close();
                    } catch (Throwable ignored) {
                    }
                    return;
                }
                tunFd = established;
            }

            File cfg = new File(getCacheDir(), "would-tun2socks.yml");
            String yaml = "misc:\n" +
                "  task-stack-size: 81920\n" +
                "socks5:\n" +
                "  mtu: 1500\n" +
                "  address: 127.0.0.1\n" +
                "  port: 1080\n" +
                "  udp: udp\n";
            try (FileOutputStream fos = new FileOutputStream(cfg)) {
                fos.write(yaml.getBytes(StandardCharsets.UTF_8));
            }

            TProxyService.TProxyStartService(cfg.getAbsolutePath(), tunFd.getFd());
            synchronized (this) {
                if (stopRequested) return;
                started = true;
                isRunning = true;
                isStarting = false;
            }
            Log.i(TAG, "WouldVpnService tunnel started successfully");
        } catch (Throwable t) {
            String msg = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            lastError = msg;
            Log.e(TAG, "startTunnelWorker failed: " + msg, t);
            isStarting = false;
            stopTunnel();
        }
    }

    private String startProtectServer() throws Exception {
        stopProtectServer();
        protectSocketFile = new File(getCacheDir(), "byedpi_protect.sock");
        if (protectSocketFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            protectSocketFile.delete();
        }
        String path = protectSocketFile.getAbsolutePath();
        protectBoundSocket = new LocalSocket(LocalSocket.SOCKET_STREAM);
        protectBoundSocket.bind(new LocalSocketAddress(path, LocalSocketAddress.Namespace.FILESYSTEM));
        protectServer = new LocalServerSocket(protectBoundSocket.getFileDescriptor());

        protectThread = new Thread(() -> {
            LocalServerSocket srv = protectServer;
            while (srv != null && !Thread.currentThread().isInterrupted()) {
                LocalSocket conn = null;
                try {
                    conn = srv.accept();
                    // Read the 1-byte trigger so ancillary FDs are populated
                    //noinspection ResultOfMethodCallIgnored
                    conn.getInputStream().read();
                    FileDescriptor[] fds = conn.getAncillaryFileDescriptors();
                    if (fds != null) {
                        for (FileDescriptor fd : fds) {
                            if (fd == null) continue;
                            try {
                                int raw = extractRawFd(fd);
                                if (raw >= 0) {
                                    protect(raw);
                                }
                            } finally {
                                try {
                                    Os.close(fd);
                                } catch (Throwable ignored) {
                                }
                            }
                        }
                    }
                    conn.getOutputStream().write(0);
                    conn.getOutputStream().flush();
                } catch (Throwable ignored) {
                    if (protectServer == null) break;
                } finally {
                    if (conn != null) {
                        try {
                            conn.close();
                        } catch (Throwable ignored) {
                        }
                    }
                }
            }
        }, "WouldProtectServer");
        protectThread.setDaemon(true);
        protectThread.start();
        return path;
    }

    private static int extractRawFd(FileDescriptor fd) {
        try {
            return (int) FileDescriptor.class.getMethod("getInt$").invoke(fd);
        } catch (Throwable ignored) {
        }
        try {
            Field f = FileDescriptor.class.getDeclaredField("descriptor");
            f.setAccessible(true);
            return f.getInt(fd);
        } catch (Throwable ignored) {
            return -1;
        }
    }

    private void stopProtectServer() {
        LocalServerSocket srv = protectServer;
        protectServer = null;
        if (srv != null) {
            try {
                srv.close();
            } catch (Throwable ignored) {
            }
        }
        if (protectBoundSocket != null) {
            try {
                protectBoundSocket.close();
            } catch (Throwable ignored) {
            }
            protectBoundSocket = null;
        }
        if (protectThread != null) {
            protectThread.interrupt();
            protectThread = null;
        }
        if (protectSocketFile != null && protectSocketFile.exists()) {
            //noinspection ResultOfMethodCallIgnored
            protectSocketFile.delete();
        }
    }

    private synchronized void stopTunnel() {
        stopRequested = true;
        started = false;
        isRunning = false;
        isStarting = false;
        if (startThread != null && startThread != Thread.currentThread()) {
            startThread.interrupt();
        }
        startThread = null;
        try {
            TProxyService.TProxyStopService();
        } catch (Throwable ignored) {
        }
        if (tunFd != null) {
            try {
                tunFd.close();
            } catch (Throwable ignored) {
            }
            tunFd = null;
        }
        proxy.stop();
        stopProtectServer();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            @SuppressWarnings("deprecation")
            boolean ignored = true;
            stopForeground(true);
        }
        stopSelf();
    }

    @Override
    public void onRevoke() {
        stopTunnel();
        super.onRevoke();
    }

    @Override
    public void onDestroy() {
        stopTunnel();
        super.onDestroy();
    }
}
