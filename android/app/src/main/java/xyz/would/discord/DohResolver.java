package xyz.would.discord;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionService;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

public final class DohResolver {
    private static final Pattern IPV4_RE = Pattern.compile("^\\d{1,3}(\\.\\d{1,3}){3}$");
    private static final String PREFS_NAME = "would_doh_cache";
    private static final int MAX_DOH_RESPONSE_BYTES = 64 * 1024;
    private static final long DOH_OVERALL_BUDGET_MS = 2200L;
    private static final String[] DOH_URLS = {
        "https://1.1.1.1/dns-query?name=%s&type=A",
        "https://1.0.0.1/dns-query?name=%s&type=A",
        "https://8.8.8.8/resolve?name=%s&type=A",
        "https://94.140.14.14/resolve?name=%s&type=A",
        "https://76.76.2.0/dns-query?name=%s&type=A"
    };
    private static final String[] CORE_WARMUP_HOSTS = {
        "discord.com",
        "gateway.discord.gg",
        "cdn.discordapp.com",
        "media.discordapp.net",
        "images-ext-1.discordapp.net",
        "discordapp.com"
    };

    private static final class CacheEntry {
        final String ip;
        final long expiresAtMs;

        CacheEntry(String ip, long expiresAtMs) {
            this.ip = ip;
            this.expiresAtMs = expiresAtMs;
        }
    }

    private final SharedPreferences prefs;
    private final Set<String> discordDomains = new HashSet<>();
    private final ConcurrentHashMap<String, CacheEntry> cache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CompletableFuture<String>> inFlight = new ConcurrentHashMap<>();
    private final ExecutorService dohPool = Executors.newCachedThreadPool();

    public DohResolver(Context context) {
        Context appCtx = context.getApplicationContext();
        this.prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        loadDiscordDomains(appCtx);
        loadPersistedCache();
        warmupCoreHosts();
    }

    private void loadDiscordDomains(Context context) {
        try (BufferedReader br = new BufferedReader(
                new InputStreamReader(context.getAssets().open("would/discord-domains.txt"), StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                String clean = line.trim().toLowerCase(Locale.ROOT);
                if (!clean.isEmpty() && !clean.startsWith("#")) {
                    discordDomains.add(clean);
                }
            }
        } catch (Exception ignored) {
        }
        if (discordDomains.isEmpty()) {
            discordDomains.addAll(Arrays.asList(
                "discord.com", "discord.gg", "discord.media", "discordapp.com",
                "discordapp.net", "discordcdn.com", "discord.app", "dis.gd"
            ));
        }
    }

    private void loadPersistedCache() {
        long now = System.currentTimeMillis();
        Map<String, ?> all = prefs.getAll();
        for (Map.Entry<String, ?> e : all.entrySet()) {
            Object v = e.getValue();
            if (!(v instanceof String)) continue;
            String[] parts = ((String) v).split("\\|", 2);
            if (parts.length != 2 || !IPV4_RE.matcher(parts[0]).matches()) continue;
            try {
                long exp = Long.parseLong(parts[1]);
                if (exp > now) {
                    cache.put(e.getKey(), new CacheEntry(parts[0], exp));
                }
            } catch (NumberFormatException ignored) {
            }
        }
    }

    private void persistEntry(String host, CacheEntry entry) {
        cache.put(host, entry);
        prefs.edit().putString(host, entry.ip + "|" + entry.expiresAtMs).apply();
    }

    private void warmupCoreHosts() {
        for (String host : CORE_WARMUP_HOSTS) {
            dohPool.execute(() -> {
                try {
                    resolve(host);
                } catch (Exception ignored) {
                }
            });
        }
    }

    public boolean isDiscordHost(String host) {
        if (host == null) return false;
        String clean = host.trim().toLowerCase(Locale.ROOT);
        if (clean.endsWith(".")) clean = clean.substring(0, clean.length() - 1);
        for (String domain : discordDomains) {
            if (clean.equals(domain) || clean.endsWith("." + domain)) {
                return true;
            }
        }
        return false;
    }

    public String resolve(String host) throws Exception {
        String clean = host.trim().toLowerCase(Locale.ROOT);
        if (clean.endsWith(".")) clean = clean.substring(0, clean.length() - 1);
        if (IPV4_RE.matcher(clean).matches() || clean.contains(":")) {
            return clean;
        }

        long now = System.currentTimeMillis();
        CacheEntry hit = cache.get(clean);
        if (hit != null && hit.expiresAtMs > now) {
            return hit.ip;
        }

        CompletableFuture<String> existing = inFlight.get(clean);
        if (existing != null) {
            return existing.get(4000, TimeUnit.MILLISECONDS);
        }

        CompletableFuture<String> created = new CompletableFuture<>();
        CompletableFuture<String> race = inFlight.putIfAbsent(clean, created);
        if (race != null) {
            return race.get(4000, TimeUnit.MILLISECONDS);
        }

        try {
            String ip = resolveUncached(clean, now);
            created.complete(ip);
            return ip;
        } catch (Exception err) {
            created.completeExceptionally(err);
            throw err;
        } finally {
            inFlight.remove(clean, created);
        }
    }

    private String resolveUncached(String clean, long now) throws Exception {
        // For non-Discord domains, fast system DNS saves DoH roundtrips unless poisoned
        if (!isDiscordHost(clean)) {
            String sysIp = trySystemIpv4(clean);
            if (sysIp != null) {
                cache.put(clean, new CacheEntry(sysIp, now + 300_000L));
                return sysIp;
            }
        }

        // Parallel DoH race: first valid answer wins without sequential timeout stalls
        CompletionService<CacheEntry> cs = new ExecutorCompletionService<>(dohPool);
        Future<?>[] futures = new Future<?>[DOH_URLS.length];
        for (int i = 0; i < DOH_URLS.length; i++) {
            final String template = DOH_URLS[i];
            futures[i] = cs.submit(() -> querySingleDoh(clean, template, now));
        }

        long deadline = System.currentTimeMillis() + DOH_OVERALL_BUDGET_MS;
        for (int i = 0; i < DOH_URLS.length; i++) {
            long remaining = deadline - System.currentTimeMillis();
            if (remaining <= 0) break;
            try {
                Future<CacheEntry> f = cs.poll(remaining, TimeUnit.MILLISECONDS);
                if (f == null) break;
                CacheEntry ans = f.get();
                if (ans != null) {
                    for (Future<?> other : futures) other.cancel(true);
                    persistEntry(clean, ans);
                    return ans.ip;
                }
            } catch (Exception ignored) {
            }
        }
        for (Future<?> other : futures) other.cancel(true);

        String fallbackIp = trySystemIpv4(clean);
        if (fallbackIp != null) {
            cache.put(clean, new CacheEntry(fallbackIp, now + 60_000L));
            return fallbackIp;
        }
        return InetAddress.getByName(clean).getHostAddress();
    }

    private static CacheEntry querySingleDoh(String clean, String template, long now) {
        HttpURLConnection conn = null;
        try {
            String endpoint = String.format(Locale.ROOT, template, URLEncoder.encode(clean, "UTF-8"));
            conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(1500);
            conn.setReadTimeout(1500);
            conn.setRequestProperty("Accept", "application/dns-json");
            if (conn.getResponseCode() != 200) return null;

            StringBuilder sb = new StringBuilder();
            int totalChars = 0;
            try (BufferedReader r = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = r.readLine()) != null) {
                    totalChars += line.length();
                    if (totalChars > MAX_DOH_RESPONSE_BYTES) return null;
                    sb.append(line);
                }
            }
            JSONObject json = new JSONObject(sb.toString());
            JSONArray answers = json.optJSONArray("Answer");
            if (answers == null) return null;
            for (int i = 0; i < answers.length(); i++) {
                JSONObject item = answers.optJSONObject(i);
                if (item == null || item.optInt("type") != 1) continue;
                String ip = item.optString("data", "");
                if (IPV4_RE.matcher(ip).matches() && !isPoisonedIp(ip)) {
                    long ttl = Math.max(Math.min(item.optLong("TTL", 300), 1800), 600);
                    return new CacheEntry(ip, now + ttl * 1000L);
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private static String trySystemIpv4(String clean) {
        try {
            InetAddress[] addrs = InetAddress.getAllByName(clean);
            for (InetAddress addr : addrs) {
                if (addr instanceof Inet4Address && !addr.isLoopbackAddress() && !addr.isAnyLocalAddress() && !addr.isSiteLocalAddress()) {
                    String ip = addr.getHostAddress();
                    if (!isPoisonedIp(ip)) return ip;
                }
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static boolean isPoisonedIp(String ip) {
        return WouldSecurity.INSTANCE.isPrivateOrReservedIp(ip);
    }
}
