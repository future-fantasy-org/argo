package com.futurefantasy.argo.data

import java.net.InetAddress
import java.net.ServerSocket
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RuntimeHealthProbeTest {
    @Test
    fun probeRequiresSuccessfulStatusAndBooleanFlag() = runBlocking {
        assertTrue(probe("""{"mode":"native-cordis-plugin","ok":true,"capabilities":["read"]}"""))
        assertFalse(probe("""{"ok":true}""", status = 401))
        assertFalse(probe("""{"ok":false}"""))
        assertFalse(probe("""{"ok":"true"}"""))
        assertFalse(probe("""{"nested":{"ok":true}}"""))
        assertFalse(probe("""{"ok":true"""))
    }

    private suspend fun probe(body: String, status: Int = 200) = coroutineScope {
        ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { server ->
            server.soTimeout = 5_000
            val request = async(Dispatchers.IO) {
                server.accept().use { socket ->
                    socket.soTimeout = 5_000
                    val reader = socket.getInputStream().bufferedReader()
                    val firstLine = reader.readLine()
                    while (!reader.readLine().isNullOrEmpty()) Unit
                    socket.getOutputStream().bufferedWriter().use {
                        it.write("HTTP/1.1 $status Test\r\nConnection: close\r\n\r\n$body")
                    }
                    firstLine
                }
            }
            val result = probeRuntimeHealth("http://127.0.0.1:${server.localPort}")
            assertEquals("GET /v1/health HTTP/1.1", request.await())
            result
        }
    }
}
