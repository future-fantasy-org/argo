package com.futurefantasy.argo.data

import com.google.gson.JsonParser
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.UUID
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class RemoteNodeTest {
    @Test
    fun requiresCompleteFramesAndConsistentSequenceNumbers() {
        val reader = NodeEventReader()
        assertNull(reader.feed("id: 9"))
        assertNull(reader.feed("""data: {"seq":8}"""))
        assertNull(reader.feed(""))
        assertNull(reader.feed("data: malformed"))
        assertNull(reader.feed(""))
        assertNull(reader.feed("id: 10"))
        assertNull(reader.feed("""data: {"seq":10,"type":"approval_request","""))
        assertNull(reader.feed("""data: "payload":{"action":"写入"}}"""))
        val event = reader.feed("")!!
        assertEquals(10L, event["seq"].asLong)
        assertEquals("写入", event["payload"].asJsonObject["action"].asString)
    }

    @Test
    fun unwrapsGatewayNotificationsAndRejectsOtherMethods() {
        val reader = NodeEventReader()
        val payload = """{"seq":11,"type":"approval_request","payload":{"approvalId":"first"}}"""
        for (method in listOf("unrelated", "argo.event")) {
            reader.feed("id: 11")
            reader.feed("""data: {"jsonrpc":"2.0","method":"$method","params":$payload}""")
            val received = reader.feed("")
            if (method == "argo.event") assertEquals("first", received!!["payload"].asJsonObject["approvalId"].asString)
            else assertNull(received)
        }
    }

    @Test
    fun failedAuthenticationNeverOverwritesCredentialsOrForwardsThemToAnotherEndpoint() = runBlocking {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        val token = UUID.randomUUID().toString()
        val base = "http://127.0.0.1:${server.address.port}/gateway"
        var saved = emptyMap<String, String>()
        val node = RemoteNode({ saved[it] }, { url, value -> saved = saved + (url to value) }, {}, "")
        server.createContext("/gateway/v1/rpc") { exchange ->
            exchange.use {
                if (exchange.requestHeaders.getFirst("Authorization") != "Bearer $token") {
                    exchange.sendResponseHeaders(401, -1)
                } else {
                    val id = JsonParser.parseString(exchange.requestBody.bufferedReader().readText()).asJsonObject["id"]
                    val bytes = """{"jsonrpc":"2.0","id":$id,"result":{"protocolVersion":"1.0","hostProfile":"node","latestSeq":7}}""".toByteArray()
                    exchange.sendResponseHeaders(200, bytes.size.toLong())
                    exchange.responseBody.write(bytes)
                }
            }
        }
        server.start()
        try {
            assertTrue(runCatching { node.connect(base, "invalid") }.isFailure)
            assertTrue(saved.isEmpty())
            assertEquals(7L, node.connect("$base/", token))
            assertTrue(runCatching { node.connect(base, "invalid") }.isFailure)
            assertEquals(7L, node.connect(base, ""))
            assertTrue(runCatching { node.connect("$base/other", "") }.isFailure)
            assertTrue(saved.keys == setOf(base))
        } finally {
            server.stop(0)
        }
    }
}
