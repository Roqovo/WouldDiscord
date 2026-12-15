package xyz.would.discord;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;
import androidx.webkit.ProxyConfig;
import androidx.webkit.ProxyController;
import androidx.webkit.WebViewFeature;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;

public class MainActivity extends AppCompatActivity {
    // 2027-02-01T00:00:00Z (end of January 2027)
    private static final long EARLY_ADOPTER_DEADLINE_MS = 1801440000000L;
    private static final String DISCORD_URL = "https://discord.com/app";

    private WebView webView;
    private TlsSplitProxy proxy;
    private int proxyPort = 0;
    private ValueCallback<Uri[]> filePathCallback;

    private final ActivityResultLauncher<Intent> filePickerLauncher =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                if (filePathCallback == null) return;
                Uri[] uris = WebChromeClient.FileChooserParams.parseResult(result.getResultCode(), result.getData());
                filePathCallback.onReceiveValue(uris);
                filePathCallback = null;
            });

    private final ActivityResultLauncher<String[]> permissionLauncher =
            registerForActivityResult(new ActivityResultContracts.RequestMultiplePermissions(), ignored -> {});

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        ensureInstallMeta();
        requestAudioIfNeeded();

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF111513);
        setContentView(webView);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setSupportZoom(false);
        String ua = ws.getUserAgentString();
        if (ua != null) {
            ws.setUserAgentString(ua.replace("; wv)", ")").replace("; wv", ""));
        }

        webView.addJavascriptInterface(new NativeBridge(), "WouldNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
                if (host.contains("discord.com") || host.contains("discord.gg") || host.contains("discordapp.com")) {
                    return false;
                }
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url != null && url.contains("discord.com")) {
                    injectMods(view);
                }
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> request.grant(request.getResources()));
            }

            @Override
            public boolean onShowFileChooser(WebView vw, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (filePathCallback != null) filePathCallback.onReceiveValue(null);
                filePathCallback = cb;
                try {
                    filePickerLauncher.launch(params.createIntent());
                } catch (Exception e) {
                    filePathCallback = null;
                    return false;
                }
                return true;
            }
        });

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack();
                else finish();
            }
        });

        startProxyAndLoad();
    }

    private void requestAudioIfNeeded() {
        List<String> needed = new ArrayList<>();
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO);
        }
        if (!needed.isEmpty()) {
            permissionLauncher.launch(needed.toArray(new String[0]));
        }
    }

    private void startProxyAndLoad() {
        new Thread(() -> {
            try {
                DohResolver resolver = new DohResolver(getApplicationContext());
                proxy = new TlsSplitProxy(resolver);
                proxyPort = proxy.start();
            } catch (Exception ignored) {
                proxyPort = 0;
            }
            refreshRemoteBadgesInBackground();
            runOnUiThread(() -> {
                if (proxyPort > 0 && WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
                    ProxyConfig cfg = new ProxyConfig.Builder()
                            .addProxyRule("127.0.0.1:" + proxyPort)
                            .addDirect()
                            .bypassSimpleHostnames()
                            .build();
                    ProxyController.getInstance().setProxyOverride(
                            cfg,
                            ContextCompat.getMainExecutor(this),
                            () -> webView.loadUrl(DISCORD_URL)
                    );
                } else {
                    webView.loadUrl(DISCORD_URL);
                }
            });
        }, "WouldBoot").start();
    }

    private void injectMods(WebView view) {
        String themesCss = readThemesCss();
        String profileJs = readAsset("would/plugins/profileStyle.js");
        String settingsJs = readAsset("would/plugins/modSettings.js");

        String bridgeWrapper =
                "if (!window.WouldDiscord) {" +
                "  window.WouldDiscord = {" +
                "    version: '0.2.0'," +
                "    getProxyPort: () => Promise.resolve(Number(window.WouldNative.getProxyPort()) || null)," +
                "    getInstallMeta: () => Promise.resolve(JSON.parse(window.WouldNative.getInstallMeta()))," +
                "    getBadgeRegistry: () => Promise.resolve(JSON.parse(window.WouldNative.getBadgeRegistry()))," +
                "    refreshBadgeRegistry: () => new Promise((res) => {" +
                "      setTimeout(() => res(JSON.parse(window.WouldNative.refreshBadgeRegistry())), 0);" +
                "    })" +
                "  };" +
                "}" +
                "if (!document.getElementById('wd-themes-css')) {" +
                "  var s = document.createElement('style');" +
                "  s.id = 'wd-themes-css';" +
                "  s.textContent = " + JSONObject.quote(themesCss) + ";" +
                "  document.head.appendChild(s);" +
                "}";

        view.evaluateJavascript(bridgeWrapper, null);
        if (!profileJs.isEmpty()) view.evaluateJavascript(profileJs, null);
        if (!settingsJs.isEmpty()) view.evaluateJavascript(settingsJs, null);
    }

    private String readThemesCss() {
        String[] order = {"core.css", "material3.css", "liquidGlass.css", "fluent.css", "viceCity.css"};
        StringBuilder sb = new StringBuilder();
        for (String name : order) {
            String css = readAsset("would/themes/" + name);
            if (!css.isEmpty()) sb.append(css).append("\n\n");
        }
        return sb.toString();
    }

    private String readAsset(String assetPath) {
        try (InputStream is = getAssets().open(assetPath);
             BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line).append('\n');
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private File getMetaFile() {
        return new File(getFilesDir(), "install-meta.json");
    }

    private File getBadgeCacheFile() {
        return new File(getFilesDir(), "badges-cache.json");
    }

    private JSONObject ensureInstallMeta() {
        File f = getMetaFile();
        try {
            if (f.exists()) {
                return new JSONObject(readFileText(f));
            }
        } catch (Exception ignored) {
        }
        long now = System.currentTimeMillis();
        JSONObject meta = new JSONObject();
        try {
            SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
            fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
            meta.put("firstSeenAt", fmt.format(new Date(now)));
            meta.put("earlyAdopter", now < EARLY_ADOPTER_DEADLINE_MS);
            meta.put("deadline", "2027-01-31");
            writeFileText(f, meta.toString());
        } catch (Exception ignored) {
        }
        return meta;
    }

    private String getEffectiveBadgesJson() {
        File cache = getBadgeCacheFile();
        if (cache.exists()) {
            String txt = readFileText(cache);
            if (!txt.isEmpty()) return txt;
        }
        String bundled = readAsset("would/badges.json");
        return bundled.isEmpty() ? "{\"badges\":[],\"userStyles\":{}}" : bundled;
    }

    private void refreshRemoteBadgesInBackground() {
        try {
            JSONObject cur = new JSONObject(getEffectiveBadgesJson());
            String remoteUrl = cur.optString("remoteUrl", "").trim();
            if (!remoteUrl.startsWith("http")) return;

            HttpURLConnection conn = (HttpURLConnection) new URL(remoteUrl).openConnection();
            conn.setConnectTimeout(4500);
            conn.setReadTimeout(4500);
            if (conn.getResponseCode() == 200) {
                StringBuilder sb = new StringBuilder();
                try (BufferedReader r = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = r.readLine()) != null) sb.append(line).append('\n');
                }
                JSONObject parsed = new JSONObject(sb.toString());
                if (parsed.has("badges")) {
                    writeFileText(getBadgeCacheFile(), parsed.toString());
                }
            }
            conn.disconnect();
        } catch (Exception ignored) {
        }
    }

    private static String readFileText(File f) {
        try (FileInputStream fis = new FileInputStream(f);
             BufferedReader br = new BufferedReader(new InputStreamReader(fis, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line).append('\n');
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }

    private static void writeFileText(File f, String content) {
        try (FileOutputStream fos = new FileOutputStream(f)) {
            fos.write(content.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
        }
    }

    private final class NativeBridge {
        @JavascriptInterface
        public int getProxyPort() {
            return proxyPort;
        }

        @JavascriptInterface
        public String getInstallMeta() {
            return ensureInstallMeta().toString();
        }

        @JavascriptInterface
        public String getBadgeRegistry() {
            return getEffectiveBadgesJson();
        }

        @JavascriptInterface
        public String refreshBadgeRegistry() {
            refreshRemoteBadgesInBackground();
            return getEffectiveBadgesJson();
        }
    }

    @Override
    protected void onDestroy() {
        if (proxy != null) {
            proxy.stop();
            proxy = null;
        }
        super.onDestroy();
    }
}
