package com.futurefantasy.argo.data

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext

data class NodeBundle(val name: String, val installed: Boolean)

data class PendingTool(val id: String, val action: String, val purpose: String, val session: String)

internal class RemoteNode(
    private val read: (String) -> String?,
    private val save: (String, String) -> Unit,
    private val remember: (String) -> Unit,
    val lastEndpoint: String,
) {
    val transport = GatewayTransport(read)

    private suspend fun rpc(
        url: String, method: String, params: JsonObject = JsonObject(), client: GatewayTransport = transport,
    ): JsonObject = withContext(Dispatchers.IO) {
        val id = UUID.randomUUID().toString()
        val body = JsonObject().apply {
            addProperty("jsonrpc", "2.0")
            addProperty("id", id)
            addProperty("method", method)
            add("params", params)
        }
        val timeoutMs = if (method == "plugin.install" || method == "plugin.remove") 180_000 else 30_000
        val reply = client.requestJson(url, "/v1/rpc", body.toString(), timeoutMs)
        require(reply["jsonrpc"]?.asString == "2.0" && reply["id"]?.asString == id && !reply.has("error"))
        reply.getAsJsonObject("result") ?: throw IOException("Missing RPC result")
    }

    suspend fun connect(endpoint: String, token: String): Long = withContext(Dispatchers.IO) {
        val base = requireNotNull(runtimeBaseUrl(endpoint))
        val secret = token.ifBlank { read(base).orEmpty() }
        require(secret.isNotBlank() && secret.none { it.isISOControl() })
        val hello = rpc(base, "runtime.handshake", client = GatewayTransport { secret })
        require(hello["hostProfile"]?.asString == "node" && hello["protocolVersion"]?.asString == "1.0")
        ensureActive()
        if (token.isNotBlank()) save(base, secret)
        remember(base)
        hello["latestSeq"]?.asLong ?: 0
    }

    suspend fun catalog(url: String, change: NodeBundle?): List<NodeBundle> {
        if (change != null) {
            val params = JsonObject().apply { addProperty("name", change.name) }
            if (!change.installed) {
                val check = rpc(url, "plugin.inspect", params)
                require(check["status"].asString == "accepted" && check["official"].asBoolean)
                params.addProperty("requestId", UUID.randomUUID().toString())
            }
            val result = rpc(url, if (change.installed) "plugin.remove" else "plugin.install", params)
            require(result["ok"].asBoolean && result["application"].asString == "applied")
        }
        val list = rpc(url, "plugin.list").getAsJsonArray("bundles")
        return list.mapNotNull {
            val item = it.asJsonObject
            val installed = item["installed"].asBoolean
            val installable = item["official"].asBoolean && item.has("installTarget")
            if (if (installed) item["removable"].asBoolean else installable) {
                NodeBundle(item["name"].asString, installed)
            } else null
        }
    }

    suspend fun decide(endpoint: String, request: PendingTool, allow: Boolean) {
        val result = rpc(endpoint, "approval.resolve", JsonObject().apply {
            addProperty("approvalId", request.id)
            addProperty("decision", if (allow) "allow" else "deny")
        })
        require(result["ok"]?.asBoolean == true && result["approvalId"]?.asString == request.id)
    }

    suspend fun pending(url: String): List<PendingTool> =
        rpc(url, "approval.list").getAsJsonArray("approvals").map {
            val item = it.asJsonObject
            PendingTool(item["approvalId"].asString, item["action"].asString,
                item["purpose"]?.asString.orEmpty(), item["argoSessionId"].asString)
        }

    private suspend fun reconcile(url: String, space: String) {
        val params = JsonObject().apply { addProperty("spaceId", space) }
        val sessions = rpc(url, "session.list", params).getAsJsonArray("sessions")
        for (item in sessions) {
            val session = item.asJsonObject
            if (session["stage"]?.asString == "ended") continue
            val id = session["argoSessionId"]?.takeIf { it.isJsonPrimitive }?.asString ?: continue
            runCatching { rpc(url, "session.reconcile", JsonObject().apply { addProperty("argoSessionId", id) }) }
            currentCoroutineContext().ensureActive()
        }
    }

    suspend fun follow(
        endpoint: String, initial: Long, space: String,
        update: (RuntimeHealth, List<PendingTool>) -> Unit,
    ) = withContext(Dispatchers.IO) {
        val base = requireNotNull(runtimeBaseUrl(endpoint))
        var cursor = initial
        while (isActive) {
            try {
                val latest = rpc(base, "runtime.handshake")["latestSeq"]?.asLong ?: 0
                cursor = minOf(cursor, latest)
                reconcile(base, space)
                update(RuntimeHealth.Connected, runCatching { pending(base) }.getOrDefault(emptyList()))
                val connection = URL("$base/v1/rpc/events?fromSeq=$cursor").openConnection() as HttpURLConnection
                try {
                    connection.instanceFollowRedirects = false
                    connection.connectTimeout = 10_000
                    connection.readTimeout = 45_000
                    connection.setRequestProperty("Authorization", "Bearer " + requireNotNull(read(base)))
                    connection.setRequestProperty("Accept", "text/event-stream")
                    if (connection.responseCode != 200) throw IOException("Event stream unavailable")
                    connection.inputStream.bufferedReader().use { reader ->
                        val frame = NodeEventReader()
                        while (isActive) {
                            val line = reader.readLine() ?: break
                            val event = frame.feed(line) ?: continue
                            val seq = event["seq"]?.asLong ?: continue
                            if (seq <= cursor) continue
                            if (event["type"]?.asString == "approval_request" ||
                                event.getAsJsonObject("payload")?.has("approvalId") == true) {
                                val list = pending(base)
                                ensureActive()
                                update(RuntimeHealth.Connected, list)
                            }
                            cursor = seq
                        }
                    }
                } finally {
                    connection.disconnect()
                }
            } catch (_: Exception) {
                ensureActive()
                update(RuntimeHealth.Unavailable, emptyList())
            }
            delay(3000)
        }
    }
}

internal class NodeEventReader {
    private val data = StringBuilder()
    private var id: String? = null

    fun feed(line: String): JsonObject? {
        if (line.startsWith("id:")) id = line.substring(3).trim()
        if (line.startsWith("data:")) {
            require(data.length + line.length < 4 * 1024 * 1024)
            data.appendLine(line.substring(5).trimStart())
        }
        if (line.isNotEmpty()) return null
        val expected = id
        id = null
        val raw = data.toString()
        data.clear()
        if (raw.isBlank()) return null
        return runCatching {
            val envelope = JsonParser.parseString(raw).asJsonObject
            val event = if (envelope.has("jsonrpc") || envelope.has("method")) {
                require(envelope["jsonrpc"]?.asString == "2.0" && envelope["method"]?.asString == "argo.event")
                envelope.getAsJsonObject("params")
            } else envelope
            val seq = event["seq"].asLong
            event.takeIf { seq >= 0 && (expected == null || expected == seq.toString()) }
        }.getOrNull()
    }
}
