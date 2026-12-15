package xyz.would.discord;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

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
    private LinearLayout statusOverlay;
    private TextView statusText;
    private Button retryBtn;
    private Button directBtn;

    private TlsSplitProxy proxy;
    private int proxyPort = 0;
    private boolean earlyBootInjected = false;
    private ValueCallback<Uri[]> filePathCallback;

    private String cachedThemesCss = "";
    private String cachedMobileJs = "";
    private String cachedProfileJs = "";
    private String cachedSettingsJs = "";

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
        preloadModAssets();
        requestAudioIfNeeded();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF111513);

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF111513);
        root.addView(webView, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        buildStatusOverlay(root);
        setContentView(root);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(webView, true);

        WebSettings ws = webView.getSettings();
        ws.setJavaScriptEnabled(true);
        ws.setDomStorageEnabled(true);
        ws.setDatabaseEnabled(true);
        ws.setCacheMode(WebSettings.LOAD_DEFAULT);
        ws.setUseWideViewPort(true);
        ws.setLoadWithOverviewMode(false);
        ws.setMediaPlaybackRequiresUserGesture(false);
        ws.setAllowFileAccess(false);
        ws.setSupportZoom(false);
        ws.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        String ua = ws.getUserAgentString();
        if (ua != null) {
            ws.setUserAgentString(
                    ua.replace("; wv)", ")").replace("; wv", "").replace("Version/4.0 ", "")
            );
        }

        webView.addJavascriptInterface(new NativeBridge(), "WouldNative");

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
                String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
                if (("https".equals(scheme) || "http".equals(scheme)) && (
                        host.contains("discord.com")
                                || host.contains("discord.gg")
                                || host.contains("discordapp.com")
                                || host.contains("discord.media")
                                || host.contains("hcaptcha.com")
                                || host.contains("cloudflare.com")
                                || host.contains("google.com")
                                || host.contains("gstatic.com"))) {
                    return false;
                }
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                super.onPageStarted(view, url, favicon);
                earlyBootInjected = false;
            }

            @Override
            public void onPageCommitVisible(WebView view, String url) {
                super.onPageCommitVisible(view, url);
                if (url != null && url.contains("discord.com")) {
                    earlyBootInjected = true;
                    injectEarlyBootstrap(view);
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                CookieManager.getInstance().flush();
                if (url != null && url.contains("discord.com")) {
                    injectMods(view);
                    hideStatusOverlay();
                }
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request != null && request.isForMainFrame()) {
                    String desc = error != null && error.getDescription() != null
                            ? error.getDescription().toString()
                            : "Ошибка загрузки";
                    showErrorState("Не удалось открыть Discord (" + desc + "). Прокси порт: " + proxyPort);
                }
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                showErrorState("Ошибка SSL: " + (error != null ? error.toString() : "unknown"));
            }
        });

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (statusOverlay.getVisibility() == View.VISIBLE && retryBtn.getVisibility() != View.VISIBLE) {
                    statusText.setText("Загрузка Discord: " + newProgress + "%");
                }
                if (!earlyBootInjected && newProgress >= 30 && view.getUrl() != null && view.getUrl().contains("discord.com")) {
                    earlyBootInjected = true;
                    injectEarlyBootstrap(view);
                }
                if (newProgress >= 75) {
                    hideStatusOverlay();
                }
            }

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

    private void preloadModAssets() {
        cachedThemesCss = readThemesCss();
        cachedMobileJs = readAsset("would/plugins/mobileLayout.js");
        cachedProfileJs = readAsset("would/plugins/profileStyle.js");
        cachedSettingsJs = readAsset("would/plugins/modSettings.js");
    }

    private void buildStatusOverlay(FrameLayout root) {
        statusOverlay = new LinearLayout(this);
        statusOverlay.setOrientation(LinearLayout.VERTICAL);
        statusOverlay.setGravity(Gravity.CENTER);
        statusOverlay.setBackgroundColor(0xFF111513);
        int pad = (int) (24 * getResources().getDisplayMetrics().density);
        statusOverlay.setPadding(pad, pad, pad, pad);

        TextView title = new TextView(this);
        title.setText("Would Discord");
        title.setTextColor(0xFF8DD1B0);
        title.setTextSize(22f);
        title.setGravity(Gravity.CENTER);
        statusOverlay.addView(title);

        statusText = new TextView(this);
        statusText.setText("Подготовка быстрого соединения...");
        statusText.setTextColor(0xFFEEF3F0);
        statusText.setTextSize(14f);
        statusText.setGravity(Gravity.CENTER);
        statusText.setPadding(0, pad / 2, 0, pad / 2);
        statusOverlay.addView(statusText);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);

        retryBtn = new Button(this);
        retryBtn.setText("Повторить");
        retryBtn.setVisibility(View.GONE);
        retryBtn.setOnClickListener(v -> {
            retryBtn.setVisibility(View.GONE);
            directBtn.setVisibility(View.GONE);
            statusText.setText("Перезапуск загрузки...");
            webView.loadUrl(DISCORD_URL);
        });
        btnRow.addView(retryBtn);

        directBtn = new Button(this);
        directBtn.setText("Без прокси");
        directBtn.setVisibility(View.GONE);
        directBtn.setOnClickListener(v -> {
            retryBtn.setVisibility(View.GONE);
            directBtn.setVisibility(View.GONE);
            statusText.setText("Загрузка напрямую...");
            if (WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
                ProxyController.getInstance().clearProxyOverride(
                        ContextCompat.getMainExecutor(this),
                        () -> webView.loadUrl(DISCORD_URL)
                );
            } else {
                webView.loadUrl(DISCORD_URL);
            }
        });
        btnRow.addView(directBtn);

        statusOverlay.addView(btnRow);
        root.addView(statusOverlay, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
    }

    private void hideStatusOverlay() {
        runOnUiThread(() -> statusOverlay.setVisibility(View.GONE));
    }

    private void showErrorState(String msg) {
        runOnUiThread(() -> {
            statusOverlay.setVisibility(View.VISIBLE);
            statusText.setText(msg);
            retryBtn.setVisibility(View.VISIBLE);
            directBtn.setVisibility(View.VISIBLE);
        });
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

            // Delay remote badge check so it never competes with initial Discord boot
            new Thread(() -> {
                try {
                    Thread.sleep(2000);
                } catch (InterruptedException ignored) {
                }
                refreshRemoteBadgesInBackground();
            }, "WouldBadgesSync").start();

            runOnUiThread(() -> {
                if (proxyPort > 0 && WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
                    try {
                        ProxyConfig cfg = new ProxyConfig.Builder()
                                .addProxyRule("http://127.0.0.1:" + proxyPort)
                                .addDirect()
                                .bypassSimpleHostnames()
                                .build();
                        ProxyController.getInstance().setProxyOverride(
                                cfg,
                                ContextCompat.getMainExecutor(this),
                                () -> {
                                    statusText.setText("Загрузка Discord...");
                                    webView.loadUrl(DISCORD_URL);
                                }
                        );
                        return;
                    } catch (Exception ignored) {
                    }
                }
                statusText.setText("Загрузка Discord...");
                webView.loadUrl(DISCORD_URL);
            });
        }, "WouldBoot").start();
    }

    private void injectEarlyBootstrap(WebView view) {
        String boot =
                "document.documentElement.dataset.wdPlatform = 'android';" +
                "document.documentElement.dataset.wouldDiscord = '1';" +
                "if (!window.WouldDiscord) {" +
                "  window.WouldDiscord = {" +
                "    version: '0.2.5'," +
                "    platform: 'android'," +
                "    getProxyPort: () => Promise.resolve(Number(window.WouldNative.getProxyPort()) || null)," +
                "    getInstallMeta: () => Promise.resolve(JSON.parse(window.WouldNative.getInstallMeta()))," +
                "    getBadgeRegistry: () => Promise.resolve(JSON.parse(window.WouldNative.getBadgeRegistry()))," +
                "    refreshBadgeRegistry: () => new Promise((res) => {" +
                "      setTimeout(() => res(JSON.parse(window.WouldNative.refreshBadgeRegistry())), 0);" +
                "    })" +
                "  };" +
                "}";
        view.evaluateJavascript(boot, null);
        if (!cachedMobileJs.isEmpty()) {
            view.evaluateJavascript("if (!window.__wdMobileLayout) {" + cachedMobileJs + "}", null);
        }
    }

    private void injectMods(WebView view) {
        injectEarlyBootstrap(view);

        String cssInject =
                "if (!document.getElementById('wd-themes-css')) {" +
                "  var s = document.createElement('style');" +
                "  s.id = 'wd-themes-css';" +
                "  s.textContent = " + JSONObject.quote(cachedThemesCss) + ";" +
                "  (document.head || document.documentElement).appendChild(s);" +
                "}";
        view.evaluateJavascript(cssInject, null);

        if (!cachedMobileJs.isEmpty()) view.evaluateJavascript(cachedMobileJs, null);
        if (!cachedProfileJs.isEmpty()) view.evaluateJavascript(cachedProfileJs, null);
        if (!cachedSettingsJs.isEmpty()) view.evaluateJavascript(cachedSettingsJs, null);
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
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(3000);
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
    protected void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        CookieManager.getInstance().flush();
        if (proxy != null) {
            proxy.stop();
            proxy = null;
        }
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }
}
