package io.github.dovecoteescapee.byedpi.services;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.VpnService;
import android.os.Build;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

import io.github.dovecoteescapee.byedpi.core.ByeDpiProxy;
import io.github.dovecoteescapee.byedpi.core.TProxyService;

public final class WouldVpnService extends VpnService {
    public static final String ACTION_START = "xyz.would.discord.VPN_START";
    public static final String ACTION_STOP = "xyz.would.discord.VPN_STOP";
    private static final String CHANNEL_ID = "would_vpn";
    private static final int NOTIF_ID = 7711;

    private final ByeDpiProxy proxy = new ByeDpiProxy();
    private ParcelFileDescriptor tunFd;
    private volatile boolean started = false;

    public static void ensureStarted(Context ctx) {
        Intent i = new Intent(ctx, WouldVpnService.class);
        i.setAction(ACTION_START);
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
        startTunnel();
        return START_STICKY;
    }

    private synchronized void startTunnel() {
        if (started) return;
        try {
            Notification.Builder nb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(this, CHANNEL_ID)
                : new Notification.Builder(this);
            Notification notif = nb
                .setContentTitle("Would Discord")
                .setContentText("Встроенный обход блокировок активен")
                .setSmallIcon(getApplicationInfo().icon)
                .setOngoing(true)
                .build();

            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(NOTIF_ID, notif);
            }

            proxy.start();
            try {
                Thread.sleep(150);
            } catch (InterruptedException ignored) {
            }

            Builder builder = new Builder()
                .setSession("Would Discord")
                .addAddress("10.10.10.10", 32)
                .addRoute("0.0.0.0", 0)
                .addDnsServer("1.1.1.1")
                .addDnsServer("8.8.8.8")
                .setMtu(8500);

            try {
                builder.addAllowedApplication(getPackageName());
            } catch (PackageManager.NameNotFoundException ignored) {
            }

            tunFd = builder.establish();
            if (tunFd == null) {
                throw new IllegalStateException("VPN establish() returned null");
            }

            File cfg = new File(getCacheDir(), "would-tun2socks.yml");
            String yaml = "misc:\n" +
                "  task-stack-size: 81920\n" +
                "socks5:\n" +
                "  mtu: 8500\n" +
                "  address: 127.0.0.1\n" +
                "  port: 1080\n" +
                "  udp: udp\n";
            try (FileOutputStream fos = new FileOutputStream(cfg)) {
                fos.write(yaml.getBytes(StandardCharsets.UTF_8));
            }

            TProxyService.TProxyStartService(cfg.getAbsolutePath(), tunFd.getFd());
            started = true;
        } catch (Throwable t) {
            stopTunnel();
        }
    }

    private synchronized void stopTunnel() {
        started = false;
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
        stopForeground(true);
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
