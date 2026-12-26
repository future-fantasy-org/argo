package com.futurefantasy.argo.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable

private val colors = with(MusePalette) {
    lightColorScheme(
        primary = deepSea, onPrimary = surface, primaryContainer = soft, onPrimaryContainer = deepSea,
        secondary = secondary, secondaryContainer = soft, onSecondaryContainer = deepSea,
        background = paper, onBackground = ink, surface = surface, onSurface = ink,
        surfaceVariant = soft, onSurfaceVariant = secondary, surfaceContainer = surface,
        outline = muted, outlineVariant = line,
    )
}

@Composable
fun ArgoTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = colors, typography = Typography, content = content)
}
