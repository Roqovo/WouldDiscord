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
 * - [BypassMode.VPN]: per-app [WouldVpnService] (ByeDPI + hev-socks5-tunnel) covering TCP + Voice UDP
 * - [BypassMode.SOCKS]: in-process [ByeDpiProxy] on 127.0.0.1:1080 via [ClientProxy] (TCP only, no VPN icon)
 * - [BypassMode.DOH_ONLY]: [WouldDohDns] only
 * - [BypassMode.OFF]: direct system networking
 */
object WouldNetworkController {
    enum class BypassMode(val id: String, val label: String) {
        VPN("vpn", "Встроенный обход (VPN для чатов и звонков)"),
        SOCKS("socks", "Локальный прокси ByeDPI (без VPN, только чат/медиа)"),
        DOH_ONLY("doh_only", "Только DoH (1.1.1.1 / 8.8.8.8)"),
        OFF("off", "Отключён"),
    }

    private const val PREFS = "would_network"
    private const val KEY_MODE = "bypass_mode"
    private const val KEY_DOH = "doh_enabled"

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
                } else {
                    // Fallback until the user grants VPN consent on first Activity launch
                    startSocksFallback()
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
        runCatching { WouldVpnService.ensureStarted(context) }
    }

    fun getBypassMode(): BypassMode {
        val raw = prefs?.getString(KEY_MODE, BypassMode.VPN.id)
        return BypassMode.entries.firstOrNull { it.id == raw } ?: BypassMode.VPN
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

    fun isVpnActive(): Boolean = WouldVpnService.isRunning

    fun isSocksFallbackActive(): Boolean = localSocksProxy.isRunning()

    fun lastVpnError(): String? = WouldVpnService.lastError

    /**
     * Used by [ClientProxy] when no manual proxy is configured:
     * when VPN is running, connections go straight through the TUN interface (no SOCKS double-hop);
     * when SOCKS mode or pre-consent fallback is active, Java/OkHttp traffic uses local ByeDPI SOCKS5.
     */
    fun fallbackProxyOrNull(): ClientProxy.Config? {
        if (WouldVpnService.isRunning) return null
        if (!localSocksProxy.isRunning()) return null
        return ClientProxy.Config(ClientProxy.Type.SOCKS, "127.0.0.1", 1080)
    }

    private fun startSocksFallback() {
        runCatching { localSocksProxy.start(null) }
    }

    private fun stopSocksFallback() {
        runCatching { localSocksProxy.stop() }
    }
}
