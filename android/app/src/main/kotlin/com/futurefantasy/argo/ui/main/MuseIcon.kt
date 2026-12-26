package com.futurefantasy.argo.ui.main

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.unit.Dp

private const val DISC = "M12 1.5a10.5 10.5 0 1 1 0 21a10.5 10.5 0 1 1 0 -21Z"
private const val TICK = "M5.8 12.4L7.5 10.7L10.7 14L16.9 7.2L18.6 8.8L10.8 17.4Z"

/** 24-unit workbench symbols. A zero stroke width denotes a solid silhouette. */
internal enum class Glyph(val pathData: String, val strokeWidth: Float = 2f) {
    Menu("M2 5H22M2 12H22M2 19H22", 2.3f),
    Compose(
        "M12 4H5Q2.5 4 2.5 6.5V19Q2.5 21.5 5 21.5H17.5Q20 21.5 20 19V12" +
            "M9 11.6L18.7 1.9Q19.7 .9 20.7 1.9L22.1 3.3Q23.1 4.3 22.1 5.3L12.4 15L8 16Z " +
            "M17 3.6L20.4 7",
        1.8f,
    ),
    Down("M4 8L12 16L20 8", 3f),
    Up("M4 16L12 8L20 16", 3f),
    Right("M8 4L16 12L8 20", 2.8f),
    ArrowUpRight("M5 19L19 5M6 5H19V18", 2.6f),
    ArrowUp("M12 21V3M4 11L12 3L20 11", 2.6f),
    Plus("M12 2.5V21.5M2.5 12H21.5", 2.3f),
    Close(
        DISC + "M8.5 7L12 10.5L15.5 7L17 8.5L13.5 12L17 15.5L15.5 17L12 13.5" +
            "L8.5 17L7 15.5L10.5 12L7 8.5Z",
        0f,
    ),
    Document(
        "M14 2H6Q4 2 4 4V20Q4 22 6 22H18Q20 22 20 20V8L14 2V8H20M8 12H16M8 16H15",
    ),
    Compare(
        "M9 22H5Q3 22 3 20V4Q3 2 5 2H13L19 8V10M13 2V8H19M6.5 8H9M6.5 12H9" +
            "M15.5 11.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 1 1 0 -9ZM19 19L22 22",
        1.8f,
    ),
    Target(
        DISC + "M12 5.8a6.2 6.2 0 1 1 0 12.4a6.2 6.2 0 1 1 0 -12.4Z " +
            "M12 10.4a1.6 1.6 0 1 1 0 3.2a1.6 1.6 0 1 1 0 -3.2Z",
    ),
    Sparkles(
        "M14 4C14.9 10.5 16.5 12.1 23 13C16.5 13.9 14.9 15.5 14 22" +
            "C13.1 15.5 11.5 13.9 5 13C11.5 12.1 13.1 10.5 14 4Z " +
            "M5 1.5V8M1.75 4.75H8.25M4.5 17.5V22M2.25 19.75H6.75",
        1.8f,
    ),
    Check("M3 12L9.5 18.5L21 5.5", 2.8f),
    Approved(
        "M12 1L15 3L18.5 3.2L20 6.5L22.5 9L21.7 12L22.5 15L20 17.5L18.5 20.8L15 21" +
            "L12 23L9 21L5.5 20.8L4 17.5L1.5 15L2.3 12L1.5 9L4 6.5L5.5 3.2L9 3Z" + TICK,
        0f,
    ),
    Chat(
        "M9.5 2C4.8 2 1 5 1 9C1 11.2 2.2 13 4 14.3L3 18L7.4 15.8Q8.5 16 9.5 16" +
            "C14.2 16 18 13 18 9S14.2 2 9.5 2Z " +
            "M19.5 9.7C25 12 24 17 21 19L21.7 22.5L17.5 20.5Q12.5 21 10 17.5" +
            "Q18.5 17 19.5 9.7Z",
        0f,
    ),
    Search("M10 2a8 8 0 1 1 0 16a8 8 0 1 1 0 -16ZM16 16L22 22", 2.4f),
    Folder("M2 9V6Q2 4 4 4H9L12 7H20Q22 7 22 9V18Q22 20 20 20H4Q2 20 2 18V9H22"),
    Bolt("M14 1.5L4 14H11L10 22.5L20 10H13Z"),
    Grid(
        "M3 2.5H9Q10 2.5 10 3.5V9Q10 10 9 10H3Q2 10 2 9V3.5Q2 2.5 3 2.5Z " +
            "M15 2.5H21Q22 2.5 22 3.5V9Q22 10 21 10H15Q14 10 14 9V3.5Q14 2.5 15 2.5Z " +
            "M3 14H9Q10 14 10 15V20.5Q10 21.5 9 21.5H3Q2 21.5 2 20.5V15Q2 14 3 14Z " +
            "M15 14H21Q22 14 22 15V20.5Q22 21.5 21 21.5H15Q14 21.5 14 20.5V15Q14 14 15 14Z",
    ),
    Settings(
        "M10.5 2H13.5L14 4.3L16 5.1L18.1 3.9L20.1 5.9L18.9 8L19.7 10L22 10.5V13.5" +
            "L19.7 14L18.9 16L20.1 18.1L18.1 20.1L16 18.9L14 19.7L13.5 22H10.5" +
            "L10 19.7L8 18.9L5.9 20.1L3.9 18.1L5.1 16L4.3 14L2 13.5V10.5L4.3 10" +
            "L5.1 8L3.9 5.9L5.9 3.9L8 5.1L10 4.3ZM12 8.5a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0 -7Z",
        1.8f,
    ),
    Circle(DISC),
    CheckedCircle(DISC + TICK, 0f),
}

@Composable
internal fun MuseIcon(glyph: Glyph, size: Dp, color: Color) {
    val path = remember(glyph) {
        PathParser().parsePathString(glyph.pathData).toPath().apply {
            fillType = PathFillType.EvenOdd
        }
    }
    val style = remember(glyph) {
        if (glyph.strokeWidth == 0f) Fill
        else Stroke(glyph.strokeWidth, cap = StrokeCap.Round, join = StrokeJoin.Round)
    }
    Canvas(Modifier.size(size)) {
        scale(this.size.minDimension / 24f, pivot = Offset.Zero) {
            drawPath(path, color, style = style)
        }
    }
}
