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
 * - [BypassMode.DOH_ONLY] (default): [WouldDohDns] only — direct connections, no local 127.0.0.1 server
 * - [BypassMode.VPN]: per-app [WouldVpnService] (ByeDPI + hev-socks5-tunnel) covering TCP + Voice UDP
 * - [BypassMode.SOCKS]: opt-in in-process [ByeDpiProxy] on 127.0.0.1:1080 via [ClientProxy] (TCP only)
 * - [BypassMode.OFF]: direct system networking
 */
object WouldNetworkController {
    enum class BypassMode(val id: String, val label: String) {
        DOH_ONLY("doh_only", "Прямое соединение + DoH (1.1.1.1 / 8.8.8.8, без локалки)"),
        VPN("vpn", "Встроенный обход (VPN для чатов и звонков)"),
        SOCKS("socks", "Локальный прокси ByeDPI (127.0.0.1:1080, только чат/медиа)"),
        OFF("off", "Отключён"),
    }

    private const val PREFS = "would_network"
    private const val KEY_MODE = "bypass_mode"
    private const val KEY_DOH = "doh_enabled"
    private const val KEY_STRATEGY = "byedpi_strategy_id"
    private const val KEY_CUSTOM_ARGS = "byedpi_custom_args"

    @Volatile
    private var appContext: Context? = null
    @Volatile
    private var prefs: SharedPreferences? = null

    private val localSocksProxy = ByeDpiProxy()
    private val promptAttempted = AtomicBoolean(false)

    fun init(context: Context) {
        val ctx = context.applicationContext
        appContext = ctx
        prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        WouldDohDns.init(ctx)

        when (getBypassMode()) {
            BypassMode.VPN -> {
                if (VpnService.prepare(ctx) == null) {
                    runCatching { WouldVpnService.ensureStarted(ctx) }
                }
                // Do NOT auto-start local 127.0.0.1 SOCKS fallback: keep direct + DoH working.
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
        runCatching { WouldVpnService.ensureStarted(context) }
    }

    fun getBypassMode(): BypassMode {
        val raw = prefs?.getString(KEY_MODE, BypassMode.DOH_ONLY.id)
        return BypassMode.entries.firstOrNull { it.id == raw } ?: BypassMode.DOH_ONLY
    }

    fun setBypassMode(context: Context, mode: BypassMode) {
        prefs?.edit()?.putString(KEY_MODE, mode.id)?.apply()
        when (mode) {
            BypassMode.VPN -> {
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
                startSocksFallback()
            }
            BypassMode.DOH_ONLY, BypassMode.OFF -> {
                if (WouldVpnService.isRunning) WouldVpnService.stopService(context)
                stopSocksFallback()
            }
        }
    }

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
            BypassMode.VPN -> {
                stopSocksFallback()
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
                stopSocksFallback()
                startSocksFallback()
            }
            BypassMode.DOH_ONLY, BypassMode.OFF -> Unit
        }
    }

    fun isVpnActive(): Boolean = WouldVpnService.isRunning

    fun isVpnStarting(): Boolean = WouldVpnService.isStarting

    fun isSocksFallbackActive(): Boolean = localSocksProxy.isRunning()

    fun lastVpnError(): String? = WouldVpnService.lastError

    /**
     * Used by [ClientProxy] when no manual proxy is configured:
     * only routes through local ByeDPI SOCKS5 when the user explicitly selected [BypassMode.SOCKS]
     * and the proxy socket is actually running. Otherwise always returns `null` (no 127.0.0.1 error).
     */
    fun fallbackProxyOrNull(): ClientProxy.Config? {
        if (getBypassMode() != BypassMode.SOCKS) return null
        if (WouldVpnService.isRunning) return null
        if (!localSocksProxy.isRunning()) return null
        return ClientProxy.Config(ClientProxy.Type.SOCKS, "127.0.0.1", 1080)
    }

    private fun startSocksFallback() {
        runCatching { localSocksProxy.start(null, activeStrategyArgs()) }
    }

    private fun stopSocksFallback() {
        runCatching { localSocksProxy.stop() }
    }
}
