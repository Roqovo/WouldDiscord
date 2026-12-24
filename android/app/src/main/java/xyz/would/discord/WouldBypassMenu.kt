package xyz.would.discord

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Shield
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Shared Material 3 Expressive bypass control panel used on BOTH:
 * - pre-login screen (`WidgetSettingsProxy`)
 * - in-app mod settings (`WidgetWouldSettings` -> "Сеть РФ")
 */
@Composable
fun WouldBypassMenuCard(
    outerPaddingHorizontalDp: Int = 0,
    outerPaddingVerticalDp: Int = 0,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val prefsState by WouldPreferences.state.collectAsState()

    var mode by remember { mutableStateOf(WouldNetworkController.getBypassMode()) }
    var splitMode by remember { mutableStateOf(WouldNetworkController.getTlsSplitMode()) }
    var strategyId by remember { mutableStateOf(WouldNetworkController.getStrategyId()) }
    var customArgsDraft by remember { mutableStateOf(WouldNetworkController.getCustomArgs()) }
    var dohEnabled by remember { mutableStateOf(WouldNetworkController.isDohEnabled()) }
    var tlsSplitActive by remember { mutableStateOf(WouldNetworkController.isTlsSplitActive()) }
    var vpnActive by remember { mutableStateOf(WouldNetworkController.isVpnActive()) }
    var vpnStarting by remember { mutableStateOf(WouldNetworkController.isVpnStarting()) }
    var socksActive by remember { mutableStateOf(WouldNetworkController.isSocksFallbackActive()) }
    var vpnError by remember { mutableStateOf(WouldNetworkController.lastVpnError()) }
    var probing by remember { mutableStateOf(false) }
    var probeResults by remember { mutableStateOf<List<WouldNetworkController.ProbeResult>>(emptyList()) }

    LaunchedEffect(Unit) {
        while (true) {
            mode = WouldNetworkController.getBypassMode()
            splitMode = WouldNetworkController.getTlsSplitMode()
            strategyId = WouldNetworkController.getStrategyId()
            dohEnabled = WouldNetworkController.isDohEnabled()
            tlsSplitActive = WouldNetworkController.isTlsSplitActive()
            vpnActive = WouldNetworkController.isVpnActive()
            vpnStarting = WouldNetworkController.isVpnStarting()
            socksActive = WouldNetworkController.isSocksFallbackActive()
            vpnError = WouldNetworkController.lastVpnError()
            delay(600L)
        }
    }

    val anyActive = tlsSplitActive || vpnActive || socksActive

    WouldExpressiveTheme(accentInt = prefsState.accentColor) {
        Surface(
            shape = RoundedCornerShape(24.dp),
            color = WouldColors.SurfaceContainer,
            border = BorderStroke(
                1.dp,
                if (anyActive) Color(0xFF3BA55C).copy(alpha = 0.65f)
                else WouldColors.RedPrimary.copy(alpha = 0.55f),
            ),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = outerPaddingHorizontalDp.dp, vertical = outerPaddingVerticalDp.dp),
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
                                if (anyActive) Color(0xFF3BA55C).copy(alpha = 0.22f)
                                else WouldColors.RedPrimary.copy(alpha = 0.2f),
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.Shield,
                            contentDescription = null,
                            tint = if (anyActive) Color(0xFF57F287) else WouldColors.RedPrimary,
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
                        val activeStrategy = WouldBypassStrategies.byId(strategyId)
                        Text(
                            text = when {
                                tlsSplitActive && mode == WouldNetworkController.BypassMode.TLS_SPLIT ->
                                    "TLS-Split активен (как на ПК, без VPN) · ${splitMode.label}"
                                vpnActive -> "VPN активен · ${activeStrategy.title}"
                                vpnStarting -> "Запуск ByeDPI VPN..."
                                socksActive -> "SOCKS5 127.0.0.1:1080 · ${activeStrategy.title}"
                                dohEnabled && mode == WouldNetworkController.BypassMode.DOH_ONLY -> "DoH активен (без TLS-фрагментации)"
                                else -> "Отключён"
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = if (anyActive) Color(0xFF57F287) else WouldColors.TextMuted,
                        )
                    }
                }

                if (!vpnError.isNullOrBlank()) {
                    Text(
                        text = "Ошибка: $vpnError",
                        style = MaterialTheme.typography.bodySmall,
                        color = WouldColors.RedPrimary,
                    )
                }

                // Live connectivity probe button (mirrors desktop prober.mjs)
                Button(
                    onClick = {
                        if (probing) return@Button
                        probing = true
                        scope.launch {
                            probeResults = withContext(Dispatchers.IO) {
                                WouldNetworkController.probeDiscord()
                            }
                            probing = false
                        }
                    },
                    shape = RoundedCornerShape(50),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = WouldColors.RedPrimary,
                        contentColor = Color.White,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        text = if (probing) "Проверка Discord..." else "Проверить соединение (API / Gateway / CDN)",
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                if (probeResults.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        probeResults.forEach { res ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(WouldColors.SurfaceContainerHigh)
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = if (res.ok) "● ${res.label}" else "● ${res.label}",
                                    color = if (res.ok) Color(0xFF57F287) else WouldColors.RedPrimary,
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.weight(1f),
                                )
                                Text(
                                    text = if (res.ok) "${res.statusCode} · ${res.latencyMs} мс" else (res.error ?: "Ошибка").take(36),
                                    color = WouldColors.TextMuted,
                                    fontSize = 11.sp,
                                )
                            }
                        }
                    }
                }

                HorizontalDivider(color = WouldColors.OutlineSubtle)
                Text(
                    text = "Режим обхода",
                    style = MaterialTheme.typography.labelLarge,
                    color = WouldColors.TextPrimary,
                    fontWeight = FontWeight.Bold,
                )

                WouldNetworkController.BypassMode.entries.forEach { item ->
                    val selected = item == mode
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = if (selected) WouldColors.RedPrimary.copy(alpha = 0.2f) else WouldColors.SurfaceContainerHigh,
                        border = BorderStroke(
                            width = if (selected) 1.5.dp else 1.dp,
                            color = if (selected) WouldColors.RedPrimary else WouldColors.OutlineSubtle,
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                mode = item
                                WouldNetworkController.setBypassMode(ctx, item)
                            },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = item.label,
                                color = WouldColors.TextPrimary,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                                fontSize = 12.sp,
                                modifier = Modifier.weight(1f),
                            )
                            if (selected) {
                                Icon(
                                    imageVector = Icons.Rounded.Check,
                                    contentDescription = null,
                                    tint = WouldColors.RedPrimary,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }
                    }
                }

                if (mode == WouldNetworkController.BypassMode.TLS_SPLIT) {
                    HorizontalDivider(color = WouldColors.OutlineSubtle)
                    Text(
                        text = "Метод TLS-Split (чистый userspace, как на ПК)",
                        style = MaterialTheme.typography.labelLarge,
                        color = WouldColors.TextPrimary,
                        fontWeight = FontWeight.Bold,
                    )
                    WouldTlsSplitProxy.SplitMode.entries.forEach { sm ->
                        val selected = sm == splitMode
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = if (selected) WouldColors.RedPrimary.copy(alpha = 0.2f) else WouldColors.SurfaceContainerHigh,
                            border = BorderStroke(
                                width = if (selected) 1.5.dp else 1.dp,
                                color = if (selected) WouldColors.RedPrimary else WouldColors.OutlineSubtle,
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    splitMode = sm
                                    WouldNetworkController.setTlsSplitMode(sm)
                                },
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Text(
                                    text = sm.label,
                                    color = WouldColors.TextPrimary,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                                    fontSize = 12.sp,
                                    modifier = Modifier.weight(1f),
                                )
                                if (selected) {
                                    Icon(
                                        imageVector = Icons.Rounded.Check,
                                        contentDescription = null,
                                        tint = WouldColors.RedPrimary,
                                        modifier = Modifier.size(18.dp),
                                    )
                                }
                            }
                        }
                    }
                }

                HorizontalDivider(color = WouldColors.OutlineSubtle)
                Text(
                    text = "Стратегия ByeDPI (если не работает — переключи и попробуй снова)",
                    style = MaterialTheme.typography.labelLarge,
                    color = WouldColors.TextPrimary,
                    fontWeight = FontWeight.Bold,
                )

                WouldBypassStrategies.ALL.forEach { strategy ->
                    val selected = strategy.id == strategyId
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = if (selected) WouldColors.RedPrimary.copy(alpha = 0.2f) else WouldColors.SurfaceContainerHigh,
                        border = BorderStroke(
                            width = if (selected) 1.5.dp else 1.dp,
                            color = if (selected) WouldColors.RedPrimary else WouldColors.OutlineSubtle,
                        ),
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable {
                                strategyId = strategy.id
                                WouldNetworkController.setStrategy(ctx, strategy.id)
                            },
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = strategy.title,
                                    color = WouldColors.TextPrimary,
                                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                    fontSize = 12.sp,
                                )
                                Text(
                                    text = strategy.subtitle,
                                    color = WouldColors.TextMuted,
                                    fontSize = 11.sp,
                                    lineHeight = 14.sp,
                                )
                            }
                            if (selected) {
                                Icon(
                                    imageVector = Icons.Rounded.Check,
                                    contentDescription = null,
                                    tint = WouldColors.RedPrimary,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        }
                    }
                }

                if (strategyId == "custom") {
                    OutlinedTextField(
                        value = customArgsDraft,
                        onValueChange = { customArgsDraft = it },
                        label = { Text("Флаги ByeDPI (например: --fake -1 --ttl 8 --disorder 1)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Button(
                        onClick = {
                            WouldNetworkController.setCustomArgs(ctx, customArgsDraft)
                        },
                        shape = RoundedCornerShape(50),
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        Text("Применить свои аргументы")
                    }
                }

                HorizontalDivider(color = WouldColors.OutlineSubtle)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "DoH (Cloudflare / Google / AdGuard / ControlD)",
                            style = MaterialTheme.typography.bodyMedium,
                            color = WouldColors.TextPrimary,
                            fontWeight = FontWeight.Medium,
                        )
                        Text(
                            text = "Защита от подмены DNS (5 резервных серверов)",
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

                Spacer(Modifier.height(2.dp))
                FilledTonalButton(
                    onClick = { WouldNetworkController.restartBypass(ctx) },
                    shape = RoundedCornerShape(50),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Icon(Icons.Rounded.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Перезапустить обход")
                }
            }
        }
    }
}
