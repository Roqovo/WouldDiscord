package xyz.would.discord

import android.content.ComponentName
import android.content.Context
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.graphics.Color
import com.discord.R
import com.discord.api.user.DisplayNameStyles
import com.discord.app.AppActivity
import com.discord.app.AppScreenRouter
import com.discord.models.domain.ModelUserSettings
import com.discord.stores.StoreStream
import com.discord.utilities.theme.ClientTheme
import com.discord.utilities.theme.ThemeRuntime
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

enum class WouldThemePreset(
    val id: String,
    val title: String,
    val baseTheme: String,
    val primaryColor: Int,
    val secondaryColor: Int,
    val accentColor: Int,
) {
    WOULD_RED("would_red", "Would Red", ModelUserSettings.THEME_DARKER, 0xFFF23044.toInt(), 0xFFB91326.toInt(), 0xFFF23044.toInt()),
    OBSIDIAN("obsidian", "Obsidian", ModelUserSettings.THEME_MIDNIGHT, 0xFF2B2233.toInt(), 0xFF141218.toInt(), 0xFFE54865.toInt()),
    CRIMSON_GOLD("crimson_gold", "Crimson Gold", ModelUserSettings.THEME_DARKER, 0xFFB91326.toInt(), 0xFFFFD54A.toInt(), 0xFFFFD54A.toInt()),
    CYBER_NEON("cyber_neon", "Cyber Neon", ModelUserSettings.THEME_MIDNIGHT, 0xFF19E3FF.toInt(), 0xFFFF3C9E.toInt(), 0xFF19E3FF.toInt()),
    MINIMAL_LIGHT("minimal_light", "Minimal Light", ModelUserSettings.THEME_LIGHT, 0xFFF23044.toInt(), 0xFFFFB4BC.toInt(), 0xFFD91E36.toInt()),
    DEFAULT("default", "Стандартная Discord", ModelUserSettings.THEME_DARK, 0xFF5865F2.toInt(), 0xFF4752C4.toInt(), 0xFFF23044.toInt()),
}

enum class WouldIconVariant(
    val id: String,
    val title: String,
    val aliasClass: String,
    val previewRes: Int,
) {
    WOULD_RED("would_red", "Would Red", "xyz.would.discord.IconWouldRed", R.drawable.ic_would_icon_would_red),
    OBSIDIAN("obsidian", "Obsidian", "xyz.would.discord.IconObsidian", R.drawable.ic_would_icon_obsidian),
    CRIMSON_GOLD("crimson_gold", "Crimson Gold", "xyz.would.discord.IconCrimsonGold", R.drawable.ic_would_icon_crimson_gold),
    CYBER_NEON("cyber_neon", "Cyber Neon", "xyz.would.discord.IconCyberNeon", R.drawable.ic_would_icon_cyber_neon),
    MINIMAL_LIGHT("minimal_light", "Minimal Light", "xyz.would.discord.IconMinimalLight", R.drawable.ic_would_icon_minimal_light),
}

enum class AvatarShape(val id: String, val label: String) {
    CIRCLE("circle", "Круг"),
    SQUIRCLE("squircle", "Squircle"),
    FLOWER("flower", "Цветок"),
}

enum class AvatarFrame(val id: String, val label: String, val primaryColor: Int) {
    NONE("none", "Без рамки", Color.TRANSPARENT),
    NEON("neon", "Неон", 0xFF19E3FF.toInt()),
    GOLD("gold", "Золото", 0xFFFFD54A.toInt()),
    EMBER("ember", "Огонь", 0xFFFF6A3D.toInt()),
    GLASS("glass", "Стекло", 0xFFFFFFFF.toInt()),
    RAINBOW("rainbow", "Радуга", 0xFFFF3C9E.toInt()),
}

data class WouldBadgeDef(
    val id: String,
    val icon: String,
    val title: String,
    val description: String,
    val users: Set<String> = emptySet(),
)

data class WouldInstallMeta(
    val firstSeenAt: String,
    val earlyAdopter: Boolean,
    val deadline: String = "2027-01-31",
)

data class WouldProfileStyle(
    val enabled: Boolean = true,
    val bannerUrl: String = "",
    val bannerGradientEnabled: Boolean = true,
    val bannerColor1: Int = 0xFFF23044.toInt(),
    val bannerColor2: Int = 0xFF4A0E1B.toInt(),
    val cardThemeEnabled: Boolean = true,
    val cardColor1: Int = 0xFF3A0E19.toInt(),
    val cardColor2: Int = 0xFF141218.toInt(),
    val avatarShape: AvatarShape = AvatarShape.SQUIRCLE,
    val avatarFrame: AvatarFrame = AvatarFrame.NEON,
    val nickGradientEnabled: Boolean = true,
    val nickColor1: Int = 0xFFF23044.toInt(),
    val nickColor2: Int = 0xFFFF8A98.toInt(),
    val nickFontId: Int = DisplayNameStyles.FONT_DEFAULT,
    val showRegDate: Boolean = true,
    val hideVeteran: Boolean = false,
)

data class WouldUserScript(
    val id: String,
    val name: String,
    val description: String,
    val ruleType: String, // "replace", "prefix", "suffix", "reg_date"
    val pattern: String,
    val replacement: String,
    val enabled: Boolean = true,
    val builtIn: Boolean = false,
)

data class WouldSettingsState(
    val themePreset: WouldThemePreset = WouldThemePreset.WOULD_RED,
    val accentColor: Int = 0xFFF23044.toInt(),
    val iconVariant: WouldIconVariant = WouldIconVariant.WOULD_RED,
    val profile: WouldProfileStyle = WouldProfileStyle(),
    val badges: List<WouldBadgeDef> = emptyList(),
    val userStyles: Map<String, WouldProfileStyle> = emptyMap(),
    val supportUrl: String = "https://t.me/Would_support",
    val installMeta: WouldInstallMeta = WouldInstallMeta("", true),
    val scripts: List<WouldUserScript> = emptyList(),
)

object WouldPreferences {
    // 2027-02-01T00:00:00Z (конец января 2027)
    private const val EARLY_ADOPTER_DEADLINE_MS = 1801440000000L
    private const val PREFS_NAME = "would_discord"
    private const val KEY_THEME = "theme_preset"
    private const val KEY_ACCENT = "accent_color"
    private const val KEY_ICON = "icon_variant"
    private const val KEY_PROFILE = "profile_style_json"
    private const val KEY_SCRIPTS = "user_scripts_json"
    private const val META_FILE = "install-meta.json"
    private const val BADGES_CACHE_FILE = "badges-cache.json"

    @Volatile
    private var appContext: Context? = null
    @Volatile
    private var prefs: SharedPreferences? = null

    private val _state = MutableStateFlow(WouldSettingsState())
    val state: StateFlow<WouldSettingsState> = _state.asStateFlow()

    fun init(context: Context) {
        val ctx = context.applicationContext
        appContext = ctx
        prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val meta = ensureInstallMeta(ctx)
        val (badges, userStyles, supportUrl) = parseBadgesJson(loadEffectiveBadgesJson(ctx))
        val themePreset = WouldThemePreset.entries.firstOrNull {
            it.id == prefs?.getString(KEY_THEME, WouldThemePreset.WOULD_RED.id)
        } ?: WouldThemePreset.WOULD_RED
        val accent = prefs?.getInt(KEY_ACCENT, themePreset.accentColor) ?: themePreset.accentColor
        val icon = WouldIconVariant.entries.firstOrNull {
            it.id == prefs?.getString(KEY_ICON, WouldIconVariant.WOULD_RED.id)
        } ?: WouldIconVariant.WOULD_RED
        val profile = decodeProfileStyle(prefs?.getString(KEY_PROFILE, null))
        val scripts = loadScripts(prefs?.getString(KEY_SCRIPTS, null))

        _state.value = WouldSettingsState(
            themePreset = themePreset,
            accentColor = accent,
            iconVariant = icon,
            profile = profile,
            badges = badges,
            userStyles = userStyles,
            supportUrl = supportUrl,
            installMeta = meta,
            scripts = scripts,
        )

        Thread({
            runCatching { Thread.sleep(2500) }
            refreshRemoteBadges(ctx)
        }, "WouldBadgesSync").start()
    }

    fun updateProfile(transform: (WouldProfileStyle) -> WouldProfileStyle) {
        val candidate = transform(_state.value.profile)
        val safeBanner = if (candidate.bannerUrl.isBlank()) {
            ""
        } else {
            WouldSecurity.parseExternalHttpsUrl(candidate.bannerUrl, allowHttp = false).orEmpty()
        }
        val next = candidate.copy(bannerUrl = safeBanner)
        prefs?.edit()?.putString(KEY_PROFILE, encodeProfileStyle(next))?.apply()
        _state.value = _state.value.copy(profile = next)
    }

    fun setAccentColor(color: Int) {
        prefs?.edit()?.putInt(KEY_ACCENT, color)?.apply()
        _state.value = _state.value.copy(accentColor = color)
    }

    fun applyTheme(activity: AppActivity?, preset: WouldThemePreset, customAccent: Int = preset.accentColor) {
        prefs?.edit()
            ?.putString(KEY_THEME, preset.id)
            ?.putInt(KEY_ACCENT, customAccent)
            ?.apply()
        _state.value = _state.value.copy(themePreset = preset, accentColor = customAccent)
        if (activity == null) return

        runCatching {
            StoreStream.getUserSettingsSystem().setTheme(preset.baseTheme, false)
        }
        if (ThemeRuntime.isSupported) {
            if (preset == WouldThemePreset.DEFAULT) {
                runCatching { ThemeRuntime.setClientTheme(activity, null) }
            } else {
                val clientTheme = ClientTheme.Custom(
                    base = preset.baseTheme,
                    colors = listOf(customAccent, preset.secondaryColor),
                    gradientStops = listOf(0f, 100f),
                    angle = 135f,
                    baseMix = if (preset == WouldThemePreset.MINIMAL_LIGHT) 45 else 75,
                    synced = false,
                )
                runCatching { ThemeRuntime.setClientTheme(activity, clientTheme) }
            }
        }
        AppScreenRouter.recreate(activity)
    }

    fun setAppIcon(context: Context, variant: WouldIconVariant) {
        val pm = context.packageManager
        val pkg = context.packageName
        WouldIconVariant.entries.forEach { item ->
            val component = ComponentName(pkg, item.aliasClass)
            val flag = if (item == variant) {
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            } else {
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            }
            runCatching {
                pm.setComponentEnabledSetting(component, flag, PackageManager.DONT_KILL_APP)
            }
        }
        prefs?.edit()?.putString(KEY_ICON, variant.id)?.apply()
        _state.value = _state.value.copy(iconVariant = variant)
    }

    fun refreshRemoteBadges(context: Context? = appContext): Boolean {
        val ctx = context ?: return false
        return runCatching {
            val cur = JSONObject(loadEffectiveBadgesJson(ctx))
            val remoteUrlRaw = cur.optString("remoteUrl", "").trim()
            val safeUrl = WouldSecurity.validatePublicHttpsUrl(remoteUrlRaw)
            if (safeUrl == null) {
                val parsed = parseBadgesJson(cur.toString())
                _state.value = _state.value.copy(
                    badges = parsed.first,
                    userStyles = parsed.second,
                    supportUrl = parsed.third,
                )
                return false
            }
            val conn = (safeUrl.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 4000
                readTimeout = 4000
                setRequestProperty("User-Agent", "WouldDiscord-Android/1.0")
            }
            try {
                if (conn.responseCode == 200) {
                    val contentLen = conn.contentLengthLong
                    if (contentLen > WouldSecurity.MAX_REMOTE_REGISTRY_BYTES) return false
                    val bytes = conn.inputStream.use { input ->
                        val buffer = ByteArray(8192)
                        val out = java.io.ByteArrayOutputStream()
                        var total = 0
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            total += read
                            if (total > WouldSecurity.MAX_REMOTE_REGISTRY_BYTES) return false
                            out.write(buffer, 0, read)
                        }
                        out.toByteArray()
                    }
                    val json = JSONObject(String(bytes, Charsets.UTF_8))
                    if (json.has("badges")) {
                        val parsed = parseBadgesJson(json.toString())
                        if (parsed.first.isNotEmpty() || parsed.second.isNotEmpty()) {
                            File(ctx.filesDir, BADGES_CACHE_FILE).writeText(json.toString(), Charsets.UTF_8)
                            _state.value = _state.value.copy(
                                badges = parsed.first,
                                userStyles = parsed.second,
                                supportUrl = parsed.third,
                            )
                            return true
                        }
                    }
                }
            } finally {
                conn.disconnect()
            }
            false
        }.getOrDefault(false)
    }

    fun badgesForUser(userId: Long, isMe: Boolean): List<WouldBadgeDef> {
        val uid = userId.toString()
        val s = _state.value
        val result = mutableListOf<WouldBadgeDef>()
        s.badges.forEach { badge ->
            val assigned = uid in badge.users
            val veteranAuto = isMe && badge.id == "veteran_2027" && s.installMeta.earlyAdopter && !s.profile.hideVeteran
            if (assigned || veteranAuto) {
                result += badge
            }
        }
        if (isMe && s.installMeta.earlyAdopter && !s.profile.hideVeteran && result.none { it.id == "veteran_2027" }) {
            result += WouldBadgeDef(
                id = "veteran_2027",
                icon = "🏛️",
                title = "Старожил",
                description = "Скачал Would Discord до конца января 2027 года.",
            )
        }
        return result
    }

    fun isSupporter(userId: Long, isMe: Boolean): Boolean =
        badgesForUser(userId, isMe).any { it.id == "supporter" }

    fun effectiveProfileFor(userId: Long, isMe: Boolean): WouldProfileStyle {
        val s = _state.value
        val remoteStyle = s.userStyles[userId.toString()]
        if (!isMe) {
            return remoteStyle ?: WouldProfileStyle(
                enabled = false,
                bannerGradientEnabled = false,
                cardThemeEnabled = false,
                avatarShape = AvatarShape.CIRCLE,
                avatarFrame = AvatarFrame.NONE,
                nickGradientEnabled = false,
            )
        }
        if (!s.profile.enabled) {
            return remoteStyle ?: WouldProfileStyle(
                enabled = false,
                bannerGradientEnabled = false,
                cardThemeEnabled = false,
                avatarShape = AvatarShape.CIRCLE,
                avatarFrame = AvatarFrame.NONE,
                nickGradientEnabled = false,
            )
        }
        return s.profile
    }

    fun resolveDisplayNameStyles(userId: Long?, isMe: Boolean, original: DisplayNameStyles?): DisplayNameStyles? {
        if (userId == null) return original
        val style = effectiveProfileFor(userId, isMe)
        val supporter = isSupporter(userId, isMe)
        val wantCustom = style.enabled && (style.nickGradientEnabled || style.nickFontId != DisplayNameStyles.FONT_DEFAULT)
        if (!wantCustom && !supporter) return original

        val fontId = if (style.enabled && style.nickFontId != DisplayNameStyles.FONT_DEFAULT) {
            style.nickFontId
        } else {
            original?.fontId ?: DisplayNameStyles.FONT_DEFAULT
        }
        val colors = when {
            style.enabled && style.nickGradientEnabled -> listOf(
                style.nickColor1 and 0xFFFFFF,
                style.nickColor2 and 0xFFFFFF,
            )
            supporter -> listOf(0x38D9FF, 0xFF4FB8) // особый градиент поддержавшего 💎
            else -> original?.colors ?: emptyList()
        }
        val effectId = when {
            colors.size >= 2 -> DisplayNameStyles.EFFECT_GRADIENT
            original != null -> original.effectId
            else -> DisplayNameStyles.EFFECT_SOLID
        }
        return DisplayNameStyles(fontId = fontId, effectId = effectId, colors = colors)
    }

    fun toggleScript(id: String) {
        val next = _state.value.scripts.map {
            if (it.id == id) it.copy(enabled = !it.enabled) else it
        }
        saveScripts(next)
    }

    fun addOrUpdateScript(script: WouldUserScript) {
        val allowedType = if (script.ruleType in setOf("replace", "prefix", "suffix", "reg_date")) {
            script.ruleType
        } else {
            "replace"
        }
        val clean = script.copy(
            id = WouldSecurity.clampText(script.id, 64).ifEmpty { "usr_${System.currentTimeMillis()}" },
            name = WouldSecurity.clampText(script.name, 64),
            description = WouldSecurity.clampText(script.description, 160),
            ruleType = allowedType,
            pattern = script.pattern.take(512),
            replacement = script.replacement.take(1024),
        )
        if (clean.name.isEmpty()) return
        val existing = _state.value.scripts.toMutableList()
        val idx = existing.indexOfFirst { it.id == clean.id }
        if (idx >= 0) {
            existing[idx] = clean
        } else if (existing.size < WouldSecurity.MAX_SCRIPTS) {
            existing.add(0, clean)
        }
        saveScripts(existing)
    }

    fun deleteScript(id: String) {
        val next = _state.value.scripts.filterNot { it.id == id && !it.builtIn }
        saveScripts(next)
    }

    fun applyOutgoingTextScripts(text: String): String {
        var out = text
        _state.value.scripts.filter { it.enabled }.forEach { script ->
            when (script.ruleType) {
                "replace" -> if (script.pattern.isNotEmpty()) {
                    out = out.replace(script.pattern, script.replacement)
                }
                "prefix" -> if (script.replacement.isNotEmpty() && !out.startsWith(script.replacement)) {
                    out = "${script.replacement} $out"
                }
                "suffix" -> if (script.replacement.isNotEmpty() && !out.endsWith(script.replacement)) {
                    out = "$out ${script.replacement}"
                }
            }
        }
        return out
    }

    private fun saveScripts(list: List<WouldUserScript>) {
        val arr = JSONArray()
        list.forEach { s ->
            arr.put(
                JSONObject().apply {
                    put("id", s.id)
                    put("name", s.name)
                    put("description", s.description)
                    put("ruleType", s.ruleType)
                    put("pattern", s.pattern)
                    put("replacement", s.replacement)
                    put("enabled", s.enabled)
                    put("builtIn", s.builtIn)
                },
            )
        }
        prefs?.edit()?.putString(KEY_SCRIPTS, arr.toString())?.apply()
        _state.value = _state.value.copy(scripts = list)
    }

    private fun loadScripts(raw: String?): List<WouldUserScript> {
        val defaults = listOf(
            WouldUserScript(
                id = "wd_reg_date",
                name = "Дата регистрации (Snowflake)",
                description = "Показывает дату создания аккаунта в карточке профиля по ID.",
                ruleType = "reg_date",
                pattern = "",
                replacement = "",
                enabled = true,
                builtIn = true,
            ),
            WouldUserScript(
                id = "wd_shrug_macro",
                name = "Макрос /shrug → ¯\\_(ツ)_/¯",
                description = "Автоматически раскрывает /shrug при отправке сообщения.",
                ruleType = "replace",
                pattern = "/shrug",
                replacement = "¯\\_(ツ)_/¯",
                enabled = true,
                builtIn = true,
            ),
            WouldUserScript(
                id = "wd_fix_links",
                name = "Фикс превью X/Twitter (fxtwitter)",
                description = "Заменяет x.com/twitter.com на fxtwitter.com для красивых эмбедов.",
                ruleType = "replace",
                pattern = "https://x.com/",
                replacement = "https://fxtwitter.com/",
                enabled = false,
                builtIn = true,
            ),
        )
        if (raw.isNullOrBlank()) return defaults
        return runCatching {
            val arr = JSONArray(raw)
            val parsed = (0 until arr.length()).mapNotNull { i ->
                val o = arr.optJSONObject(i) ?: return@mapNotNull null
                WouldUserScript(
                    id = o.optString("id"),
                    name = o.optString("name"),
                    description = o.optString("description"),
                    ruleType = o.optString("ruleType", "replace"),
                    pattern = o.optString("pattern"),
                    replacement = o.optString("replacement"),
                    enabled = o.optBoolean("enabled", true),
                    builtIn = o.optBoolean("builtIn", false),
                )
            }
            val missingDefaults = defaults.filter { def -> parsed.none { it.id == def.id } }
            parsed + missingDefaults
        }.getOrDefault(defaults)
    }

    private fun ensureInstallMeta(ctx: Context): WouldInstallMeta {
        val file = File(ctx.filesDir, META_FILE)
        runCatching {
            if (file.isFile) {
                val obj = JSONObject(file.readText(Charsets.UTF_8))
                return WouldInstallMeta(
                    firstSeenAt = obj.optString("firstSeenAt"),
                    earlyAdopter = obj.optBoolean("earlyAdopter", true),
                    deadline = obj.optString("deadline", "2027-01-31"),
                )
            }
        }
        val now = System.currentTimeMillis()
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        val meta = WouldInstallMeta(
            firstSeenAt = fmt.format(Date(now)),
            earlyAdopter = now < EARLY_ADOPTER_DEADLINE_MS,
        )
        runCatching {
            val obj = JSONObject().apply {
                put("firstSeenAt", meta.firstSeenAt)
                put("earlyAdopter", meta.earlyAdopter)
                put("deadline", meta.deadline)
            }
            file.writeText(obj.toString(), Charsets.UTF_8)
        }
        return meta
    }

    private fun loadEffectiveBadgesJson(ctx: Context): String {
        val cache = File(ctx.filesDir, BADGES_CACHE_FILE)
        if (cache.isFile) {
            val txt = runCatching { cache.readText(Charsets.UTF_8) }.getOrNull()
            if (!txt.isNullOrBlank()) return txt
        }
        val bundled = runCatching {
            ctx.assets.open("would/badges.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
        }.getOrNull()
        return if (!bundled.isNullOrBlank()) bundled else "{\"badges\":[],\"userStyles\":{}}"
    }

    private fun parseBadgesJson(raw: String): Triple<List<WouldBadgeDef>, Map<String, WouldProfileStyle>, String> {
        return runCatching {
            val root = JSONObject(raw)
            val supportUrl = WouldSecurity.parseExternalHttpsUrl(
                root.optString("supportUrl", "https://t.me/Would_support"),
                allowHttp = false,
            ) ?: "https://t.me/Would_support"
            val badgesArr = root.optJSONArray("badges") ?: JSONArray()
            val badges = (0 until minOf(badgesArr.length(), WouldSecurity.MAX_BADGES)).mapNotNull { i ->
                val o = badgesArr.optJSONObject(i) ?: return@mapNotNull null
                val id = WouldSecurity.clampText(o.optString("id"), 64)
                if (!WouldSecurity.isSafeKey(id)) return@mapNotNull null
                val usersArr = o.optJSONArray("users") ?: JSONArray()
                val users = (0 until usersArr.length()).mapNotNull { j ->
                    val uid = WouldSecurity.clampText(usersArr.optString(j), 64)
                    uid.takeIf { WouldSecurity.isSafeKey(it) }
                }.toSet()
                WouldBadgeDef(
                    id = id,
                    icon = WouldSecurity.clampText(o.optString("icon", "⭐"), 32).ifEmpty { "⭐" },
                    title = WouldSecurity.clampText(o.optString("title", id), 64).ifEmpty { id },
                    description = WouldSecurity.clampText(o.optString("description", ""), 160),
                    users = users,
                )
            }
            val stylesObj = root.optJSONObject("userStyles") ?: JSONObject()
            val stylesMap = mutableMapOf<String, WouldProfileStyle>()
            stylesObj.keys().forEach { uid ->
                if (!WouldSecurity.isSafeKey(uid)) return@forEach
                val st = stylesObj.optJSONObject(uid) ?: return@forEach
                val shape = AvatarShape.entries.firstOrNull { it.id == st.optString("shape") } ?: AvatarShape.CIRCLE
                val frame = AvatarFrame.entries.firstOrNull { it.id == st.optString("frame") } ?: AvatarFrame.NONE
                stylesMap[uid] = WouldProfileStyle(
                    enabled = true,
                    bannerGradientEnabled = false,
                    cardThemeEnabled = false,
                    avatarShape = shape,
                    avatarFrame = frame,
                    nickGradientEnabled = false,
                )
            }
            Triple(badges, stylesMap, supportUrl)
        }.getOrDefault(Triple(emptyList(), emptyMap(), "https://t.me/Would_support"))
    }

    private fun encodeProfileStyle(p: WouldProfileStyle): String = JSONObject().apply {
        put("enabled", p.enabled)
        put("bannerUrl", p.bannerUrl)
        put("bannerGradientEnabled", p.bannerGradientEnabled)
        put("bannerColor1", p.bannerColor1)
        put("bannerColor2", p.bannerColor2)
        put("cardThemeEnabled", p.cardThemeEnabled)
        put("cardColor1", p.cardColor1)
        put("cardColor2", p.cardColor2)
        put("avatarShape", p.avatarShape.id)
        put("avatarFrame", p.avatarFrame.id)
        put("nickGradientEnabled", p.nickGradientEnabled)
        put("nickColor1", p.nickColor1)
        put("nickColor2", p.nickColor2)
        put("nickFontId", p.nickFontId)
        put("showRegDate", p.showRegDate)
        put("hideVeteran", p.hideVeteran)
    }.toString()

    private fun decodeProfileStyle(raw: String?): WouldProfileStyle {
        if (raw.isNullOrBlank()) return WouldProfileStyle()
        return runCatching {
            val o = JSONObject(raw)
            WouldProfileStyle(
                enabled = o.optBoolean("enabled", true),
                bannerUrl = o.optString("bannerUrl", ""),
                bannerGradientEnabled = o.optBoolean("bannerGradientEnabled", true),
                bannerColor1 = o.optInt("bannerColor1", 0xFFF23044.toInt()),
                bannerColor2 = o.optInt("bannerColor2", 0xFF4A0E1B.toInt()),
                cardThemeEnabled = o.optBoolean("cardThemeEnabled", true),
                cardColor1 = o.optInt("cardColor1", 0xFF3A0E19.toInt()),
                cardColor2 = o.optInt("cardColor2", 0xFF141218.toInt()),
                avatarShape = AvatarShape.entries.firstOrNull { it.id == o.optString("avatarShape") } ?: AvatarShape.SQUIRCLE,
                avatarFrame = AvatarFrame.entries.firstOrNull { it.id == o.optString("avatarFrame") } ?: AvatarFrame.NEON,
                nickGradientEnabled = o.optBoolean("nickGradientEnabled", true),
                nickColor1 = o.optInt("nickColor1", 0xFFF23044.toInt()),
                nickColor2 = o.optInt("nickColor2", 0xFFFF8A98.toInt()),
                nickFontId = o.optInt("nickFontId", DisplayNameStyles.FONT_DEFAULT),
                showRegDate = o.optBoolean("showRegDate", true),
                hideVeteran = o.optBoolean("hideVeteran", false),
            )
        }.getOrDefault(WouldProfileStyle())
    }
}
