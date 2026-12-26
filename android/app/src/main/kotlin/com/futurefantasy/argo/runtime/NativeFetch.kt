package com.futurefantasy.argo.runtime

import java.net.HttpURLConnection
import java.net.URL

/**
 * Model-provider transport for the embedded runtime: native HTTP with no CORS, honouring the
 * app's network security config. The kernel requests non-streaming JSON completions.
 */
internal class NativeFetch {
    class Result(val status: Int, val headers: Map<String, String>, val body: String)

    fun execute(
        method: String,
        url: String,
        headers: Map<String, String>,
        body: String?,
        onConnect: (HttpURLConnection) -> Unit = {},
    ): Result {
        val connection = URL(url).openConnection() as HttpURLConnection
        onConnect(connection)
        try {
            connection.requestMethod = method.uppercase()
            connection.connectTimeout = CONNECT_TIMEOUT_MS
            connection.readTimeout = READ_TIMEOUT_MS
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            headers.forEach { (name, value) -> connection.setRequestProperty(name, value) }
            if (body != null) {
                connection.doOutput = true
                connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            val responseHeaders = connection.headerFields
                .filterKeys { it != null }
                .mapValues { (_, values) -> values.joinToString(", ") }
            return Result(status, responseHeaders, text)
        } finally {
            connection.disconnect()
        }
    }

    private companion object {
        const val CONNECT_TIMEOUT_MS = 15_000
        const val READ_TIMEOUT_MS = 120_000
    }
}
