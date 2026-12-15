package xyz.would.discord;

import android.content.Context;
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
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

public final class DohResolver {
    private static final Pattern IPV4_RE = Pattern.compile("^\\d{1,3}(\\.\\d{1,3}){3}$");
    private static final String[] DOH_URLS = {
        "https://1.1.1.1/dns-query?name=%s&type=A",
        "https://8.8.8.8/resolve?name=%s&type=A"
    };

    private static final class CacheEntry {
        final String ip;
        final long expiresAtMs;
        CacheEntry(String ip, long expiresAtMs) {
            this.ip = ip;
            this.expiresAtMs = expiresAtMs;
        }
    }

    private final Set<String> discordDomains = new HashSet<>();
    private final ConcurrentHashMap<String, CacheEntry> cache = new ConcurrentHashMap<>();

    public DohResolver(Context context) {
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
        if (IPV4_RE.matcher(clean).matches() || clean.contains(":")) {
            return clean;
        }

        long now = System.currentTimeMillis();
        CacheEntry hit = cache.get(clean);
        if (hit != null && hit.expiresAtMs > now) {
            return hit.ip;
        }

        for (String template : DOH_URLS) {
            HttpURLConnection conn = null;
            try {
                String endpoint = String.format(Locale.ROOT, template, URLEncoder.encode(clean, "UTF-8"));
                conn = (HttpURLConnection) new URL(endpoint).openConnection();
                conn.setConnectTimeout(3500);
                conn.setReadTimeout(3500);
                conn.setRequestProperty("Accept", "application/dns-json");
                if (conn.getResponseCode() != 200) continue;

                StringBuilder sb = new StringBuilder();
                try (BufferedReader r = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = r.readLine()) != null) sb.append(line);
                }
                JSONObject json = new JSONObject(sb.toString());
                JSONArray answers = json.optJSONArray("Answer");
                if (answers == null) continue;
                for (int i = 0; i < answers.length(); i++) {
                    JSONObject item = answers.optJSONObject(i);
                    if (item == null || item.optInt("type") != 1) continue;
                    String ip = item.optString("data", "");
                    if (IPV4_RE.matcher(ip).matches()) {
                        long ttl = Math.min(Math.max(item.optLong("TTL", 60), 30), 300);
                        cache.put(clean, new CacheEntry(ip, now + ttl * 1000L));
                        return ip;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        }

        InetAddress[] addrs = InetAddress.getAllByName(clean);
        for (InetAddress addr : addrs) {
            if (addr instanceof Inet4Address) {
                String ip = addr.getHostAddress();
                cache.put(clean, new CacheEntry(ip, now + 60_000L));
                return ip;
            }
        }
        return InetAddress.getByName(clean).getHostAddress();
    }
}
