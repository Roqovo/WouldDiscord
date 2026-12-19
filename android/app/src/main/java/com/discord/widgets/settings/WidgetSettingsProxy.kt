package com.discord.widgets.settings

import android.view.View
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.ViewCompositionStrategy
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.isVisible
import com.discord.R
import com.discord.app.AppFragment
import com.discord.databinding.WidgetSettingsProxyBinding
import com.discord.utilities.rest.ClientProxy
import com.discord.views.CheckedSetting
import com.google.android.material.snackbar.Snackbar
import kotlinx.coroutines.delay
import rx.functions.Action1
import xyz.would.discord.WouldColors
import xyz.would.discord.WouldExpressiveTheme
import xyz.would.discord.WouldNetworkController
import xyz.would.discord.WouldPreferences

/**
 * Manticord's proxy setting ([ClientProxy]). Reachable from the login screen as well as settings,
 * because a network that blocks Discord also blocks signing in.
 */
class WidgetSettingsProxy : AppFragment(R.layout.widget_settings_proxy) {
    private var selected: ClientProxy.Type? = null

    override fun onViewBound(view: View) {
        super.onViewBound(view)
        setActionBarTitle(R.string.proxy_settings)
        setActionBarDisplayHomeAsUpEnabled()
        SettingsNavigation.bindBack(this)
        val binding = WidgetSettingsProxyBinding.bind(view)

        binding.settingsProxyWouldBypass.apply {
            setViewCompositionStrategy(ViewCompositionStrategy.DisposeOnViewTreeLifecycleDestroyed)
            setContent {
                WouldBypassCard()
            }
        }

        val current = ClientProxy.current()
        selected = current?.type
        binding.settingsProxyHost.editText?.setText(current?.host)
        binding.settingsProxyPort.editText?.setText(current?.port?.toString())

        val options = listOf<Pair<CheckedSetting, ClientProxy.Type?>>(
            binding.settingsProxyOff to null,
            binding.settingsProxyHttp to ClientProxy.Type.HTTP,
            binding.settingsProxySocks to ClientProxy.Type.SOCKS,
        )
        fun render() {
            options.forEach { (row, type) -> row.setChecked(type == selected, false) }
            binding.settingsProxyAddress.isVisible = selected != null
        }
        options.forEach { (row, type) ->
            row.setOnCheckedListener(Action1 { checked -> if (checked) selected = type; render() })
        }
        render()

        binding.settingsProxySave.setOnClickListener {
            val config = selected?.let { type -> readConfig(binding, type) ?: return@setOnClickListener }
            ClientProxy.save(config)
            Snackbar.make(binding.root, R.string.user_settings_restart_app_mobile, Snackbar.LENGTH_INDEFINITE)
                .setAction(R.string.bundle_ready_restart) { restartApp(requireContext()) }
                .show()
        }
    }

    /** The typed address, or `null` after flagging whichever field is unusable. */
    private fun readConfig(binding: WidgetSettingsProxyBinding, type: ClientProxy.Type): ClientProxy.Config? {
        val host = binding.settingsProxyHost.editText?.text?.toString()?.trim().orEmpty()
        val port = binding.settingsProxyPort.editText?.text?.toString()?.toIntOrNull()
        binding.settingsProxyHost.error = if (host.isEmpty()) getString(R.string.proxy_invalid_host) else null
        binding.settingsProxyPort.error =
            if (port == null || port !in 1..ClientProxy.MAX_PORT) getString(R.string.proxy_invalid_port) else null
        if (host.isEmpty() || port == null || port !in 1..ClientProxy.MAX_PORT) return null
        return ClientProxy.Config(type, host, port)
    }

    @Composable
    private fun WouldBypassCard() {
        val context = LocalContext.current
        val prefsState by WouldPreferences.state.collectAsState()
        var mode by remember { mutableStateOf(WouldNetworkController.getBypassMode()) }
        var vpnActive by remember { mutableStateOf(WouldNetworkController.isVpnActive()) }
        var vpnStarting by remember { mutableStateOf(WouldNetworkController.isVpnStarting()) }
        var dohEnabled by remember { mutableStateOf(WouldNetworkController.isDohEnabled()) }
        var vpnError by remember { mutableStateOf(WouldNetworkController.lastVpnError()) }

        LaunchedEffect(Unit) {
            while (true) {
                mode = WouldNetworkController.getBypassMode()
                vpnActive = WouldNetworkController.isVpnActive()
                vpnStarting = WouldNetworkController.isVpnStarting()
                dohEnabled = WouldNetworkController.isDohEnabled()
                vpnError = WouldNetworkController.lastVpnError()
                delay(600L)
            }
        }

        WouldExpressiveTheme(accentInt = prefsState.accentColor) {
            Surface(
                shape = RoundedCornerShape(24.dp),
                color = WouldColors.SurfaceContainer,
                border = BorderStroke(
                    1.dp,
                    if (vpnActive) Color(0xFF3BA55C).copy(alpha = 0.65f) else WouldColors.RedPrimary.copy(alpha = 0.55f),
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape)
                                .background(
                                    if (vpnActive) Color(0xFF3BA55C).copy(alpha = 0.22f)
                                    else WouldColors.RedPrimary.copy(alpha = 0.2f),
                                ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(
                                imageVector = Icons.Rounded.Shield,
                                contentDescription = null,
                                tint = if (vpnActive) Color(0xFF57F287) else WouldColors.RedPrimary,
                                modifier = Modifier.size(20.dp),
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "Обход блокировок РФ (Would)",
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                color = WouldColors.TextPrimary,
                            )
                            Text(
                                text = when {
                                    vpnActive -> "ByeDPI VPN активен (чат, медиа, голос)"
                                    vpnStarting -> "Запуск ByeDPI VPN..."
                                    mode == WouldNetworkController.BypassMode.SOCKS -> "Локальный SOCKS (127.0.0.1:1080)"
                                    dohEnabled -> "DoH активен (без TLS/SNI обхода)"
                                    else -> "Отключён"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = if (vpnActive) Color(0xFF57F287) else WouldColors.TextMuted,
                            )
                        }
                    }

                    Text(
                        text = "Если вход долго не отвечает — включите встроенный ByeDPI VPN (сторонний VPN не нужен), затем вернитесь и нажмите «Войти».",
                        style = MaterialTheme.typography.bodySmall,
                        color = WouldColors.TextMuted,
                        lineHeight = 16.sp,
                    )

                    if (!vpnError.isNullOrBlank()) {
                        Text(
                            text = "Ошибка VPN: $vpnError",
                            style = MaterialTheme.typography.bodySmall,
                            color = WouldColors.RedPrimary,
                        )
                    }

                    Button(
                        onClick = {
                            if (vpnActive || vpnStarting) {
                                WouldNetworkController.setBypassMode(context, WouldNetworkController.BypassMode.DOH_ONLY)
                            } else {
                                WouldNetworkController.setBypassMode(context, WouldNetworkController.BypassMode.VPN)
                            }
                            mode = WouldNetworkController.getBypassMode()
                            vpnActive = WouldNetworkController.isVpnActive()
                            vpnStarting = WouldNetworkController.isVpnStarting()
                            vpnError = WouldNetworkController.lastVpnError()
                        },
                        shape = RoundedCornerShape(50),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = if (vpnActive || vpnStarting) WouldColors.SurfaceContainerHigh else WouldColors.RedPrimary,
                            contentColor = Color.White,
                        ),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text(
                            text = when {
                                vpnActive -> "Выключить ByeDPI VPN"
                                vpnStarting -> "Остановить запуск VPN"
                                else -> "Включить обход РФ (ByeDPI VPN)"
                            },
                            fontWeight = FontWeight.SemiBold,
                        )
                    }

                    Spacer(Modifier.height(2.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "DoH (1.1.1.1 / 8.8.8.8)",
                                style = MaterialTheme.typography.bodyMedium,
                                color = WouldColors.TextPrimary,
                                fontWeight = FontWeight.Medium,
                            )
                            Text(
                                text = "Обход подмены DNS провайдером",
                                style = MaterialTheme.typography.bodySmall,
                                color = WouldColors.TextMuted,
                            )
                        }
                        Switch(
                            checked = dohEnabled,
                            onCheckedChange = { checked ->
                                WouldNetworkController.setDohEnabled(checked)
                                dohEnabled = checked
                            },
                            colors = SwitchDefaults.colors(
                                checkedThumbColor = Color.White,
                                checkedTrackColor = WouldColors.RedPrimary,
                            ),
                        )
                    }
                }
            }
        }
    }
}
