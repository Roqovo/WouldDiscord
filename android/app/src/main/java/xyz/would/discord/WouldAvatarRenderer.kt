package xyz.would.discord

import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.SweepGradient
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

/**
 * Reusable vector paths and frame painter for Would Discord avatar shapes (Circle, Squircle,
 * Material 3 Expressive Flower) and avatar frames (Neon, Gold, Ember, Glass, Rainbow).
 */
object WouldAvatarRenderer {
    fun buildShapePath(shape: AvatarShape, width: Float, height: Float, inset: Float = 0f): Path {
        val path = Path()
        val w = (width - inset * 2f).coerceAtLeast(1f)
        val h = (height - inset * 2f).coerceAtLeast(1f)
        val cx = width / 2f
        val cy = height / 2f
        val r = min(w, h) / 2f

        when (shape) {
            AvatarShape.CIRCLE -> {
                path.addCircle(cx, cy, r, Path.Direction.CW)
            }
            AvatarShape.SQUIRCLE -> {
                val radius = r * 0.62f
                val rect = RectF(cx - r, cy - r, cx + r, cy + r)
                path.addRoundRect(rect, radius, radius, Path.Direction.CW)
            }
            AvatarShape.FLOWER -> {
                // Smooth 8-lobe Material 3 Expressive scalloped flower cookie
                val lobes = 8
                val steps = 160
                val base = r * 0.87f
                val amp = r * 0.13f
                for (i in 0..steps) {
                    val theta = (2.0 * PI * i) / steps
                    val rad = base + amp * cos(lobes * theta).toFloat()
                    val x = cx + rad * cos(theta).toFloat()
                    val y = cy + rad * sin(theta).toFloat()
                    if (i == 0) path.moveTo(x, y) else path.lineTo(x, y)
                }
                path.close()
            }
        }
        return path
    }

    fun drawFrame(canvas: Canvas, shape: AvatarShape, frame: AvatarFrame, width: Float, height: Float, density: Float) {
        if (frame == AvatarFrame.NONE || width <= 0f || height <= 0f) return
        val stroke = (if (min(width, height) < 48f * density) 2.2f else 3.2f) * density
        val path = buildShapePath(shape, width, height, inset = stroke / 2f)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
        }
        when (frame) {
            AvatarFrame.NONE -> return
            AvatarFrame.NEON -> {
                paint.color = 0x5519E3FF
                paint.strokeWidth = stroke * 2.1f
                canvas.drawPath(path, paint)
                paint.color = 0xFF19E3FF.toInt()
                paint.strokeWidth = stroke
                canvas.drawPath(path, paint)
            }
            AvatarFrame.GOLD -> {
                paint.color = 0x888A6D1D.toInt()
                paint.strokeWidth = stroke * 1.8f
                canvas.drawPath(path, paint)
                paint.color = 0xFFFFD54A.toInt()
                paint.strokeWidth = stroke
                canvas.drawPath(path, paint)
            }
            AvatarFrame.EMBER -> {
                paint.color = 0x66FF3D00
                paint.strokeWidth = stroke * 2.0f
                canvas.drawPath(path, paint)
                paint.color = 0xFFFF6A3D.toInt()
                paint.strokeWidth = stroke
                canvas.drawPath(path, paint)
            }
            AvatarFrame.GLASS -> {
                paint.color = Color.argb(175, 255, 255, 255)
                paint.strokeWidth = stroke * 0.9f
                canvas.drawPath(path, paint)
            }
            AvatarFrame.RAINBOW -> {
                paint.shader = SweepGradient(
                    width / 2f,
                    height / 2f,
                    intArrayOf(
                        0xFFF23044.toInt(),
                        0xFFFFD23C.toInt(),
                        0xFF3CFF7A.toInt(),
                        0xFF19E3FF.toInt(),
                        0xFF9E5CFF.toInt(),
                        0xFFF23044.toInt(),
                    ),
                    null,
                )
                canvas.drawPath(path, paint)
            }
        }
    }
}
