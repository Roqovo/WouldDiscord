package xyz.would.discord

import android.content.Context
import okhttp3.Dns
import java.net.InetAddress

/**
 * OkHttp DNS backed by [DohResolver] (Cloudflare 1.1.1.1 / Google 8.8.8.8) with persistent cache
 * and safe fallback to system DNS when disabled or offline.
 */
object WouldDohDns : Dns {
    @Volatile
    private var resolver: DohResolver? = null

    fun init(context: Context) {
        if (resolver == null) {
            synchronized(this) {
                if (resolver == null) {
                    resolver = DohResolver(context.applicationContext)
                }
            }
        }
    }

    override fun lookup(hostname: String): List<InetAddress> {
        if (!WouldNetworkController.isDohEnabled()) {
            return Dns.SYSTEM.lookup(hostname)
        }
        val activeResolver = resolver
        if (activeResolver != null) {
            runCatching {
                val ip = activeResolver.resolve(hostname)
                if (!ip.isNullOrBlank() && !WouldSecurity.isPrivateOrReservedIp(ip)) {
                    return listOf(InetAddress.getByName(ip))
                }
            }
        }
        return Dns.SYSTEM.lookup(hostname)
    }
}
