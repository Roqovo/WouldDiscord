package xyz.would.discord.xposed;

import android.app.Activity;
import android.app.Application;
import android.content.ComponentName;
import android.content.Intent;
import android.net.VpnService;
import android.os.Build;
import android.os.Bundle;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.atomic.AtomicBoolean;

import de.robv.android.xposed.IXposedHookLoadPackage;
import de.robv.android.xposed.XC_MethodHook;
import de.robv.android.xposed.XposedHelpers;
import de.robv.android.xposed.callbacks.XC_LoadPackage;

public final class WouldHook implements IXposedHookLoadPackage {
    private static final long EARLY_ADOPTER_DEADLINE_MS = 1801440000000L; // 2027-02-01T00:00:00Z
    private static final String VPN_SERVICE_CLS = "io.github.dovecoteescapee.byedpi.services.WouldVpnService";
    private static final String VPN_PERM_ACTIVITY_CLS = "io.github.dovecoteescapee.byedpi.services.VpnPermissionActivity";

    private static final AtomicBoolean vpnTriggered = new AtomicBoolean(false);
    private static final AtomicBoolean appBootstrapped = new AtomicBoolean(false);

    @Override
    public void handleLoadPackage(XC_LoadPackage.LoadPackageParam lpparam) {
        if (lpparam == null || !"com.discord".equals(lpparam.packageName)) return;
        if (!lpparam.packageName.equals(lpparam.processName)) return;

        XposedHelpers.findAndHookMethod(
            Application.class,
            "onCreate",
            new XC_MethodHook() {
                @Override
                protected void afterHookedMethod(MethodHookParam param) {
                    if (!appBootstrapped.compareAndSet(false, true)) return;
                    Application app = (Application) param.thisObject;
                    if (app != null) {
                        bootstrapWouldPreload(app);
                    }
                }
            }
        );

        XposedHelpers.findAndHookMethod(
            Activity.class,
            "onCreate",
            Bundle.class,
            new XC_MethodHook() {
                @Override
                protected void afterHookedMethod(MethodHookParam param) {
                    Activity act = (Activity) param.thisObject;
                    if (act == null) return;
                    String name = act.getClass().getName();
                    if (VPN_PERM_ACTIVITY_CLS.equals(name)) return;
                    if (!vpnTriggered.compareAndSet(false, true)) return;

                    act.getWindow().getDecorView().post(() -> ensureVpnStarted(act));
                }
            }
        );
    }

    private static void ensureVpnStarted(Activity act) {
        try {
            Intent prep = VpnService.prepare(act);
            if (prep == null) {
                Intent svc = new Intent();
                svc.setComponent(new ComponentName(act.getPackageName(), VPN_SERVICE_CLS));
                svc.setAction("xyz.would.discord.VPN_START");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    act.startForegroundService(svc);
                } else {
                    act.startService(svc);
                }
            } else {
                Intent perm = new Intent();
                perm.setComponent(new ComponentName(act.getPackageName(), VPN_PERM_ACTIVITY_CLS));
                perm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(perm);
            }
        } catch (Throwable ignored) {
        }
    }

    private static void bootstrapWouldPreload(Application app) {
        try {
            File filesDir = app.getFilesDir();
            File metaFile = new File(filesDir, "would-install-meta.json");
            JSONObject meta = null;
            if (metaFile.exists()) {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(new FileInputStream(metaFile), StandardCharsets.UTF_8))) {
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                    meta = new JSONObject(sb.toString());
                } catch (Throwable ignored) {
                }
            }
            if (meta == null) {
                long now = System.currentTimeMillis();
                meta = new JSONObject();
                SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
                fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
                meta.put("firstSeenAt", fmt.format(new Date(now)));
                meta.put("earlyAdopter", now < EARLY_ADOPTER_DEADLINE_MS);
                meta.put("deadline", "2027-01-31");
                try (FileOutputStream fos = new FileOutputStream(metaFile)) {
                    fos.write(meta.toString().getBytes(StandardCharsets.UTF_8));
                }
            }

            File preloadsDir = new File(filesDir, "pyoncord/preloads");
            if (!preloadsDir.exists()) preloadsDir.mkdirs();
            File preloadFile = new File(preloadsDir, "00-would-discord.js");
            String js = "/* Would Discord Native Preload (Hermes-safe) */\n" +
                "(function () {\n" +
                "  try {\n" +
                "    var meta = " + meta.toString() + ";\n" +
                "    globalThis.WouldDiscord = {\n" +
                "      version: '0.2.5',\n" +
                "      platform: 'android-native',\n" +
                "      installMeta: meta,\n" +
                "      badges: meta.earlyAdopter ? [{ id: 'veteran_2027', icon: '🏛️', title: 'Старожил' }] : []\n" +
                "    };\n" +
                "  } catch (e) {}\n" +
                "})();\n";
            try (FileOutputStream fos = new FileOutputStream(preloadFile)) {
                fos.write(js.getBytes(StandardCharsets.UTF_8));
            }
        } catch (Throwable ignored) {
        }
    }
}
