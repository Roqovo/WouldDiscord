package xyz.would.discord

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

object WouldColors {
    val RedPrimary = Color(0xFFF23044)
    val RedDeep = Color(0xFFB91326)
    val DarkBackground = Color(0xFF141218)
    val SurfaceContainerLow = Color(0xFF1B1820)
    val SurfaceContainer = Color(0xFF211D26)
    val SurfaceContainerHigh = Color(0xFF2B2531)
    val TextPrimary = Color(0xFFF5EFF4)
    val TextMuted = Color(0xFFCAC4D0)
    val OutlineSubtle = Color(0x33FFFFFF)
    val SupporterCyan = Color(0xFF38D9FF)
    val SupporterPink = Color(0xFFFF4FB8)
}

private val ExpressiveShapes = Shapes(
    extraSmall = RoundedCornerShape(10.dp),
    small = RoundedCornerShape(14.dp),
    medium = RoundedCornerShape(20.dp),
    large = RoundedCornerShape(26.dp),
    extraLarge = RoundedCornerShape(32.dp),
)

@Composable
fun WouldExpressiveTheme(
    accentInt: Int = 0xFFF23044.toInt(),
    content: @Composable () -> Unit,
) {
    val primary = Color(accentInt)
    val scheme = darkColorScheme(
        primary = primary,
        onPrimary = Color.White,
        primaryContainer = WouldColors.RedDeep,
        onPrimaryContainer = Color(0xFFFFDAD9),
        secondary = Color(0xFFFF8A98),
        onSecondary = Color(0xFF44000E),
        secondaryContainer = Color(0xFF3C1620),
        onSecondaryContainer = Color(0xFFFFDAD9),
        tertiary = WouldColors.SupporterCyan,
        background = WouldColors.DarkBackground,
        onBackground = WouldColors.TextPrimary,
        surface = WouldColors.DarkBackground,
        onSurface = WouldColors.TextPrimary,
        surfaceVariant = WouldColors.SurfaceContainer,
        onSurfaceVariant = WouldColors.TextMuted,
        outline = WouldColors.OutlineSubtle,
    )

    MaterialTheme(
        colorScheme = scheme,
        shapes = ExpressiveShapes,
        content = content,
    )
}
