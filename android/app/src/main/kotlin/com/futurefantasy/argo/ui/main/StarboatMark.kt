package com.futurefantasy.argo.ui.main

import androidx.compose.animation.core.EaseInOut
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.futurefantasy.argo.model.StarboatState
import com.futurefantasy.argo.ui.theme.MusePalette

// Same 120 × 120 coordinates and small-size stroke floors as iOS ArgoStarboatMark.
private object Boat {
    val sailWhite = Color(0xFFF8FAFC)
    val warmGold = Color(0xFFF8CF80)
    val amberDock = Color(0xFFF59E0B)

    private fun path(data: String) = PathParser().parsePathString(data).toPath()

    val wake = path("M14 96C30 99 52 99 76 96C88 94.6 98 95.5 106 97")
    val mainSail = path("M54 31C36 39 25 56 24 72C35 70 46 70 54 72Z")
    val jibSail = path("M59 38C72 46 82 58 86 71C77 70 67 70 59 71Z")
    val hull = path(
        "M18 75C32 76 70 76 98 70C101 69.2 103 71.5 100.5 74.5C92 85 78 90 56 90" +
            "C35 90 23 85 17 77.8C15.8 76.4 16.5 74.9 18 75Z",
    )
    val smile = path("M74.5 83.2Q77.2 85.4 80.2 82.6")
    val star = path("M56 11.7L58.6 17.9L64.8 20.5L58.6 23.1L56 29.3L53.4 23.1L47.2 20.5L53.4 17.9Z")
}

@Composable
internal fun StarboatMark(state: StarboatState, size: Dp) {
    val sailing = state == StarboatState.Working
    val showFace = size >= 38.dp
    // Keep idle surfaces still. Compose follows the system animation scale and only
    // moves the cached layer while sailing, without redrawing paths on each frame.
    val mark = Modifier.size(size)
    val modifier = if (sailing) {
        val floatOffset = rememberInfiniteTransition(label = "Starboat").animateFloat(
            initialValue = 1.2f,
            targetValue = -1.6f,
            animationSpec = infiniteRepeatable(tween(2600, easing = EaseInOut), RepeatMode.Reverse),
            label = "Sailing",
        )
        mark.graphicsLayer { translationY = floatOffset.value.dp.toPx() }
    } else mark

    Canvas(modifier) {
        val unit = this.size.minDimension / 120f
        if (unit <= 0f) return@Canvas
        fun width(nominal: Float, minDp: Float) = maxOf(nominal, minDp * density / unit)
        val ink = MusePalette.deepSea
        val water = MusePalette.cyan
        val outline = ink.copy(alpha = 0.88f)
        val seam = Stroke(width(2f, 1.1f), join = StrokeJoin.Round)

        scale(unit, pivot = Offset.Zero) {
            drawPath(
                Boat.wake,
                water.copy(alpha = if (sailing) 0.95f else 0.72f),
                style = Stroke(width(2.6f, 1.6f), cap = StrokeCap.Round),
            )
            drawCircle(water.copy(alpha = 0.55f), 1.7f, Offset(25.7f, 102.2f))
            drawLine(ink, Offset(56f, 27f), Offset(56f, 76f), width(3.2f, 1.8f), StrokeCap.Round)
            drawPath(Boat.mainSail, Boat.sailWhite)
            drawPath(Boat.mainSail, outline, style = seam)
            drawPath(Boat.jibSail, water)
            drawPath(Boat.jibSail, outline, style = seam)
            drawPath(Boat.hull, ink)
            if (showFace) {
                drawCircle(Boat.sailWhite, 1.7f, Offset(72f, 80.5f))
                drawCircle(Boat.sailWhite, 1.7f, Offset(81.5f, 79.5f))
                drawPath(Boat.smile, water, style = Stroke(width(1.5f, 1f), cap = StrokeCap.Round))
            }
            drawPath(Boat.star, Boat.warmGold)
            if (state == StarboatState.NeedsAttention) {
                val lantern = Offset(99f, 63f)
                drawCircle(Boat.amberDock.copy(alpha = 0.28f), 8f, lantern)
                drawCircle(Boat.amberDock, 4f, lantern)
            }
        }
    }
}
