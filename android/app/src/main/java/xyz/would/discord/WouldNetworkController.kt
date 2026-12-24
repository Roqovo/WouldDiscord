package xyz.would.discord

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.net.VpnService
import com.discord.utilities.rest.ClientProxy
import io.github.dovecoteescapee.byedpi.core.ByeDpiProxy
import io.github.dovecoteescapee.byedpi.services.VpnPermissionActivity
import io.github.dovecoteescapee.byedpi.services.WouldVpnService
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Manages built-in Russian DPI/DNS bypass for Would Discord:
 * - [BypassMode.TLS_SPLIT] (default): pure-userspace [WouldTlsSplitProxy] + [WouldDohDns] (exact PC bypass, zero VPN needed)
 * - [BypassMode.VPN]: per-app [WouldVpnService] (ByeDPI + hev-socks5-tunnel) covering TCP + Voice UDP
 * - [BypassMode.SOCKS]: opt-in in-process [ByeDpiProxy] on 127.0.0.1:1080 via [ClientProxy] (TCP only)
 * - [BypassMode.DOH_ONLY]: [WouldDohDns] only — direct connections
 * - [BypassMode.OFF]: direct system networking
 */
object WouldNetworkController {
    enum class BypassMode(val id: String, val label: String) {
        TLS_SPLIT("tls_split", "TLS-Split прокси + DoH (как на ПК, без VPN — рекомендуется)"),
        VPN("vpn", "Встроенный ByeDPI VPN (чаты + медиа + голос UDP)"),
        SOCKS("socks", "Локальный прокси ByeDPI (127.0.0.1:1080, только чат/медиа)"),
        DOH_ONLY("doh_only", "Только DoH (прямое соединение, без TLS-фрагментации)"),
        OFF("off", "Отключён"),
    }

    data class ProbeResult(
        val label: String,
        val host: String,
        val ok: Boolean,
        val statusCode: Int? = null,
        val latencyMs: Long = 0L,
        val error: String? = null,
    )

    private const val PREFS = "would_network"
    private const val KEY_MODE = "bypass_mode"
    private const val KEY_DOH = "doh_enabled"
    private const val KEY_STRATEGY = "byedpi_strategy_id"
    private const val KEY_CUSTOM_ARGS = "byedpi_custom_args"
    private const val KEY_SPLIT_MODE = "tls_split_mode"

    @Volatile
    private var appContext: Context? = null
    @Volatile
    private var prefs: SharedPreferences? = null

    private val tlsSplitProxy = WouldTlsSplitProxy()
    private val localSocksProxy = ByeDpiProxy()
    private val promptAttempted = AtomicBoolean(false)

    fun init(context: Context) {
        val ctx = context.applicationContext
        appContext = ctx
        prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        WouldDohDns.init(ctx)
        tlsSplitProxy.splitMode = getTlsSplitMode()

        when (getBypassMode()) {
            BypassMode.TLS_SPLIT -> startTlsSplitAsync()
            BypassMode.VPN -> {
                if (VpnService.prepare(ctx) == null) {
                    runCatching { WouldVpnService.ensureStarted(ctx) }
                }
            }
            BypassMode.SOCKS -> startSocksFallback()
            BypassMode.DOH_ONLY, BypassMode.OFF -> Unit
        }
    }

    fun onMainActivityCreated(activity: Activity) {
        if (getBypassMode() != BypassMode.VPN) return
        val prepareIntent = runCatching { VpnService.prepare(activity) }.getOrNull()
        if (prepareIntent == null) {
            onVpnPermissionGranted(activity)
        } else if (promptAttempted.compareAndSet(false, true)) {
            runCatching {
                activity.startActivity(Intent(activity, VpnPermissionActivity::class.java))
            }
        }
    }

    fun onVpnPermissionGranted(context: Context) {
        stopSocksFallback()
        stopTlsSplit()
        runCatching { WouldVpnService.ensureStarted(context) }
    }

    fun getBypassMode(): BypassMode {
        val raw = prefs?.getString(KEY_MODE, BypassMode.TLS_SPLIT.id)
        return BypassMode.entries.firstOrNull { it.id == raw } ?: BypassMode.TLS_SPLIT
    }

    fun setBypassMode(context: Context, mode: BypassMode) {
        prefs?.edit()?.putString(KEY_MODE, mode.id)?.apply()
        when (mode) {
            BypassMode.TLS_SPLIT -> {
                if (WouldVpnService.isRunning) WouldVpnService.stopService(context)
                stopSocksFallback()
                startTlsSplitAsync()
            }
            BypassMode.VPN -> {
                stopTlsSplit()
                stopSocksFallback()
                if (VpnService.prepare(context) == null) {
                    WouldVpnService.ensureStarted(context)
                } else {
                    context.startActivity(
                        Intent(context, VpnPermissionActivity::class.java)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                }
            }
            BypassMode.SOCKS -> {
                if (WouldVpnService.isRunning) WouldVpnService.stopService(context)
                stopTlsSplit()
                startSocksFallback()
            }
            BypassMode.DOH_ONLY, BypassMode.OFF -> {
                if (WouldVpnService.isRunning) WouldVpnService.stopService(context)
                stopTlsSplit()
                stopSocksFallback()
            }
        }
    }

    fun getTlsSplitMode(): WouldTlsSplitProxy.SplitMode {
        val raw = prefs?.getString(KEY_SPLIT_MODE, WouldTlsSplitProxy.SplitMode.SNI_RECORD.id)
        return WouldTlsSplitProxy.SplitMode.entries.firstOrNull { it.id == raw }
            ?: WouldTlsSplitProxy.SplitMode.SNI_RECORD
    }

    fun setTlsSplitMode(mode: WouldTlsSplitProxy.SplitMode) {
        prefs?.edit()?.putString(KEY_SPLIT_MODE, mode.id)?.apply()
        tlsSplitProxy.splitMode = mode
    }

    fun isTlsSplitActive(): Boolean = tlsSplitProxy.isRunning()

    fun tlsSplitPort(): Int = tlsSplitProxy.port

    fun isDohEnabled(): Boolean = prefs?.getBoolean(KEY_DOH, true) ?: true

    fun setDohEnabled(enabled: Boolean) {
        prefs?.edit()?.putBoolean(KEY_DOH, enabled)?.apply()
    }

    fun getStrategyId(): String =
        prefs?.getString(KEY_STRATEGY, WouldBypassStrategies.DEFAULT_STRATEGY_ID)
            ?: WouldBypassStrategies.DEFAULT_STRATEGY_ID

    fun getCustomArgs(): String =
        prefs?.getString(KEY_CUSTOM_ARGS, "").orEmpty()

    fun activeStrategyArgs(): Array<String> =
        WouldBypassStrategies.resolveArgs(getStrategyId(), getCustomArgs()).toTypedArray()

    fun setStrategy(context: Context, strategyId: String) {
        val cleanId = WouldBypassStrategies.byId(strategyId).id
        prefs?.edit()?.putString(KEY_STRATEGY, cleanId)?.apply()
        restartBypass(context)
    }

    fun setCustomArgs(context: Context, rawArgs: String) {
        val sanitized = rawArgs.replace(Regex("[\\u0000-\\u001F\\u007F]"), " ").trim().take(512)
        prefs?.edit()?.putString(KEY_CUSTOM_ARGS, sanitized)?.apply()
        if (getStrategyId() == "custom") {
            restartBypass(context)
        }
    }

    fun restartBypass(context: Context) {
        when (getBypassMode()) {
            BypassMode.TLS_SPLIT -> {
                stopTlsSplit()
                startTlsSplitAsync()
            }
            BypassMode.VPN -> {
                stopSocksFallback()
                stopTlsSplit()
                if (VpnService.prepare(context) == null) {
                    if (WouldVpnService.isRunning || WouldVpnService.isStarting) {
                        runCatching { WouldVpnService.restartService(context) }
                    } else {
                        runCatching { WouldVpnService.ensureStarted(context) }
                    }
                }
            }
            BypassMode.SOCKS -> {
                if (WouldVpnService.isRunning) WouldVpnService.stopService(context)
                stopTlsSplit()
                stopSocksFallback()
                startSocksFallback()
            }
            BypassMode.DOH_ONLY, BypassMode.OFF -> Unit
        }
    }

    fun isVpnActive(): Boolean = WouldVpnService.isRunning

    fun isVpnStarting(): Boolean = WouldVpnService.isStarting

    fun isSocksFallbackActive(): Boolean = localSocksProxy.isRunning()

    fun lastVpnError(): String? = WouldVpnService.lastError ?: tlsSplitProxy.lastError

    /**
     * Used by [ClientProxy] when no manual proxy is configured:
     * - [BypassMode.TLS_SPLIT]: routes through pure-userspace [WouldTlsSplitProxy] (only if actually bound)
     * - [BypassMode.SOCKS]: routes through local ByeDPI SOCKS5 (only if actually running)
     * - Otherwise returns `null` (direct / VPN TUN).
     */
    fun fallbackProxyOrNull(): ClientProxy.Config? {
        if (WouldVpnService.isRunning) return null
        return when (getBypassMode()) {
            BypassMode.TLS_SPLIT -> {
                val p = tlsSplitProxy.port
                if (tlsSplitProxy.isRunning() && p in 1..ClientProxy.MAX_PORT) {
                    ClientProxy.Config(ClientProxy.Type.HTTP, "127.0.0.1", p)
                } else null
            }
            BypassMode.SOCKS -> {
                if (localSocksProxy.isRunning()) {
                    ClientProxy.Config(ClientProxy.Type.SOCKS, "127.0.0.1", 1080)
                } else null
            }
            BypassMode.VPN, BypassMode.DOH_ONLY, BypassMode.OFF -> null
        }
    }

    /**
     * Probes Discord API, Gateway, and CDN through the active bypass (mirrors desktop `prober.mjs`).
     * Must be called from a background thread.
     */
    fun probeDiscord(): List<ProbeResult> {
        val targets = listOf(
            Triple("Discord API", "discord.com", "https://discord.com/api/v10/gateway"),
            Triple("Gateway (Чат)", "gateway.discord.gg", "https://gateway.discord.gg/?v=10&encoding=json"),
            Triple("CDN (Картинки)", "cdn.discordapp.com", "https://cdn.discordapp.com/embed/avatars/0.png"),
        )
        val proxyCfg = fallbackProxyOrNull()
        val javaProxy = if (proxyCfg != null) {
            java.net.Proxy(
                proxyCfg.type.javaType,
                java.net.InetSocketAddress.createUnresolved(proxyCfg.host, proxyCfg.port),
            )
        } else {
            java.net.Proxy.NO_PROXY
        }
        val client = okhttp3.OkHttpClient.Builder()
            .proxy(javaProxy)
            .dns(WouldDohDns)
            .connectTimeout(5, java.util.concurrent.TimeUnit.SECONDS)
            .readTimeout(5, java.util.concurrent.TimeUnit.SECONDS)
            .followRedirects(false)
            .build()

        return targets.map { (label, host, url) ->
            val start = System.currentTimeMillis()
            runCatching {
                val req = okhttp3.Request.Builder()
                    .url(url)
                    .header("User-Agent", "WouldDiscord/1.0")
                    .build()
                client.newCall(req).execute().use { resp ->
                    val code = resp.code
                    ProbeResult(
                        label = label,
                        host = host,
                        ok = code in 100..499,
                        statusCode = code,
                        latencyMs = System.currentTimeMillis() - start,
                    )
                }
            }.getOrElse { err ->
                ProbeResult(
                    label = label,
                    host = host,
                    ok = false,
                    latencyMs = System.currentTimeMillis() - start,
                    error = err.message ?: err.javaClass.simpleName,
                )
            }
        }
    }

    private fun startTlsSplitAsync() {
        Thread({
            runCatching { tlsSplitProxy.start() }
        }, "WouldTlsSplitStart").apply {
            isDaemon = true
            start()
        }
    }

    private fun stopTlsSplit() {
        runCatching { tlsSplitProxy.stop() }
    }

    private fun startSocksFallback() {
        runCatching { localSocksProxy.start(null, activeStrategyArgs()) }
    }

    private fun stopSocksFallback() {
        runCatching { localSocksProxy.stop() }
    }
}
