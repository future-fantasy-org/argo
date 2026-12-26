package com.futurefantasy.argo.data

import android.util.JsonReader
import android.util.JsonToken
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URISyntaxException
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Only the explicit settings probe uses the network. Chat data stays in the local store. */
internal suspend fun probeRuntimeHealth(endpoint: String): Boolean = withContext(Dispatchers.IO) {
    try {
        val url = runtimeHealthUrl(endpoint) ?: return@withContext false
        val connection = url.openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 5_000
            connection.readTimeout = 5_000
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.setRequestProperty("Accept", "application/json")
            connection.responseCode in 200..299 &&
                JsonReader(connection.inputStream.reader(Charsets.UTF_8)).use { it.readHealth() }
        } finally {
            connection.disconnect()
        }
    } catch (_: IOException) {
        false
    } catch (_: IllegalStateException) {
        // JsonReader can reject malformed JSON while skipping unknown fields.
        false
    } catch (_: SecurityException) {
        false
    }
}

internal fun runtimeBaseUrl(endpoint: String): String? {
    val base = try {
        URI(endpoint.trim())
    } catch (_: URISyntaxException) {
        return null
    }
    val host = base.host?.lowercase() ?: return null
    if (base.userInfo != null || base.query != null || base.fragment != null) return null
    if (base.port != -1 && base.port !in 1..65535) return null
    when (base.scheme?.lowercase()) {
        "https" -> Unit
        "http" -> if (host !in setOf("localhost", "127.0.0.1", "[::1]", "10.0.2.2")) return null
        else -> return null
    }
    return base.toASCIIString().trimEnd('/')
}

internal fun runtimeHealthUrl(endpoint: String): URL? =
    runtimeBaseUrl(endpoint)?.let { URL("$it/v1/health") }

private fun JsonReader.readHealth(): Boolean {
    if (peek() != JsonToken.BEGIN_OBJECT) return false
    beginObject()
    var ok: Boolean? = null
    while (hasNext()) {
        if (nextName() == "ok") {
            if (ok != null || peek() != JsonToken.BOOLEAN) return false
            ok = nextBoolean()
        } else {
            skipValue()
        }
    }
    endObject()
    return ok == true && peek() == JsonToken.END_DOCUMENT
}
