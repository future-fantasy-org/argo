package com.futurefantasy.argo.runtime

import android.annotation.SuppressLint
import android.content.Context
import android.net.Uri
import android.os.Looper
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebMessagePortCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.IOException
import java.net.HttpURLConnection
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout

/** JSON-RPC error returned by the embedded kernel; `code` is an `ARGO_RPC_ERROR_CODES` value. */
internal class EmbeddedRpcException(val code: Int, message: String) :
    IOException("Embedded runtime error $code: $message")

/**
 * Boots the single Headless WebView that hosts `@futurefantasy/argo-host-embedded`
 * (产品设计/07 §4.3, Android route A) and speaks `Argo Protocol` JSON-RPC 2.0 over a
 * `WebMessagePort`. One host per process; the WebView is never attached to a window.
 */
internal class EmbeddedRuntimeHost(private val appContext: Context) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val pending = ConcurrentHashMap<Long, CompletableDeferred<JsonObject>>()
    private val inflight = ConcurrentHashMap<Long, HttpURLConnection>()
    private val nextId = AtomicLong(0)
    private val _events = MutableSharedFlow<JsonObject>(extraBufferCapacity = 128)

    /** Kernel event stream (`argo.event` envelopes), e.g. `text_delta`, `step_card`, `pool_update`. */
    val events: SharedFlow<JsonObject> = _events

    private var webView: WebView? = null
    private var port: WebMessagePortCompat? = null
    private var booting: CompletableDeferred<Unit>? = null

    /** Sends one `Argo Protocol` request and returns its `result` object. */
    suspend fun request(
        method: String,
        params: JsonObject = JsonObject(),
        timeoutMs: Long = REQUEST_TIMEOUT_MS,
    ): JsonObject {
        val target = startIfNeeded()
        val id = nextId.incrementAndGet()
        val reply = CompletableDeferred<JsonObject>()
        pending[id] = reply
        val envelope = JsonObject().apply {
            addProperty("kind", "rpc")
            add(
                "request",
                JsonObject().apply {
                    addProperty("jsonrpc", "2.0")
                    addProperty("id", id)
                    addProperty("method", method)
                    add("params", params)
                },
            )
        }
        try {
            post(target, envelope)
            val response = withTimeout(timeoutMs) { reply.await() }
            response.get("error")?.takeUnless { it.isJsonNull }?.asJsonObject?.let {
                throw EmbeddedRpcException(it.get("code")?.asInt ?: 0, it.get("message")?.asString.orEmpty())
            }
            return response.get("result")?.takeUnless { it.isJsonNull }?.asJsonObject ?: JsonObject()
        } finally {
            pending.remove(id)
        }
    }

    private suspend fun startIfNeeded(): WebMessagePortCompat {
        val gate = withContext(Dispatchers.Main) {
            booting ?: createWebView().also { booting = it }
        }
        try {
            withTimeout(BOOT_TIMEOUT_MS) { gate.await() }
        } catch (e: TimeoutCancellationException) {
            withContext(Dispatchers.Main) { release() }
            throw IOException("Embedded runtime did not start within ${BOOT_TIMEOUT_MS / 1000}s", e)
        }
        return port ?: throw IOException("Embedded runtime did not start")
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView(): CompletableDeferred<Unit> {
        check(Looper.myLooper() == Looper.getMainLooper()) { "WebView must be created on the main thread" }
        val gate = CompletableDeferred<Unit>()
        val bridge = AndroidHostBridge(
            files = SandboxFiles(appContext.filesDir.resolve("argo")),
            kv = appContext.getSharedPreferences("argo.runtime.kv", Context.MODE_PRIVATE),
            secrets = KeystoreSecretStore(appContext),
            onPageReady = { scope.launch { handPortToPage() } },
        )
        // Registered at "/": the loader strips the handler prefix, so /argo/index.html -> assets/argo/index.html.
        val assets = WebViewAssetLoader.Builder()
            .setDomain(ASSET_HOST)
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(appContext))
            .build()
        webView = WebView(appContext).apply {
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.domStorageEnabled = false
            settings.setGeolocationEnabled(false)
            addJavascriptInterface(bridge, JS_BRIDGE)
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView,
                    request: WebResourceRequest,
                ): WebResourceResponse? = assets.shouldInterceptRequest(request.url)

                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                    request.url.host != ASSET_HOST

                override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                    // The WebView is unusable now and has already been released.
                    release()
                    return true
                }
            }
            loadUrl("https://$ASSET_HOST/argo/index.html")
        }
        return gate
    }

    /** Hands one end of a fresh channel to the page once it reports that the kernel bundle loaded. */
    private fun handPortToPage() {
        val view = webView ?: return
        if (port != null) return
        val channel = WebViewCompat.createWebMessageChannel(view)
        channel[0].setWebMessageCallback(
            object : WebMessagePortCompat.WebMessageCallbackCompat() {
                override fun onMessage(port: WebMessagePortCompat, message: WebMessageCompat?) {
                    onPortMessage(message?.data)
                }
            },
        )
        port = channel[0]
        WebViewCompat.postWebMessage(view, WebMessageCompat("argo-port", arrayOf(channel[1])), Uri.parse("*"))
    }

    /** Runs on the main thread: `WebMessagePort` callbacks and the `ready` handshake. */
    private fun onPortMessage(data: Any?) {
        val raw = data as? String ?: return
        val message = runCatching { JsonParser.parseString(raw).asJsonObject }.getOrNull() ?: return
        when (message.get("kind")?.asString) {
            "ready" -> booting?.complete(Unit)
            "rpc" -> {
                val response = message.getAsJsonObject("response") ?: return
                val id = response.get("id")?.asLong ?: return
                pending.remove(id)?.complete(response)
            }
            "event" -> message.getAsJsonObject("event")?.let { _events.tryEmit(it) }
            "fetch" -> scope.launch { performFetch(message) }
            "fetch.cancel" -> inflight.remove(message.get("id")?.asLong)?.disconnect()
        }
    }

    /** Model call on behalf of the kernel: native HTTP so provider endpoints never hit CORS. */
    private suspend fun performFetch(message: JsonObject) {
        val id = message.get("id")?.asLong ?: return
        val url = message.get("url")?.asString.orEmpty()
        val result = try {
            if (url.schemeOrNull() !in setOf("http", "https")) {
                throw IOException("Unsupported URL scheme for a model request")
            }
            val response = withContext(Dispatchers.IO) {
                NativeFetch().execute(
                    method = message.get("method")?.asString ?: "GET",
                    url = url,
                    headers = message.getAsJsonObject("headers")?.entrySet()
                        ?.associate { it.key to it.value.asString }.orEmpty(),
                    body = message.get("body")?.takeUnless { it.isJsonNull }?.asString,
                    onConnect = { inflight[id] = it },
                )
            }
            JsonObject().apply {
                addProperty("status", response.status)
                add("headers", JsonObject().apply { response.headers.forEach { (k, v) -> addProperty(k, v) } })
                addProperty("body", response.body)
            }
        } catch (e: Exception) {
            JsonObject().apply { addProperty("error", e.message ?: e.javaClass.simpleName) }
        } finally {
            inflight.remove(id)
        }
        reply(
            JsonObject().apply {
                addProperty("kind", "fetch.result")
                addProperty("id", id)
                add("result", result)
            },
        )
    }

    private suspend fun reply(payload: JsonObject) {
        val target = port ?: return
        post(target, payload)
    }

    /** `WebMessagePort.postMessage` is always driven from the main thread. */
    private suspend fun post(target: WebMessagePortCompat, payload: JsonObject) {
        withContext(Dispatchers.Main) { target.postMessage(WebMessageCompat(payload.toString())) }
    }

    /** The renderer crashed, was killed, or never booted: drop it and fail whatever was in flight. */
    private fun release() {
        webView?.destroy()
        webView = null
        port = null
        booting = null
        inflight.values.forEach { it.disconnect() }
        inflight.clear()
        pending.values.forEach { it.completeExceptionally(IOException("Embedded runtime stopped")) }
        pending.clear()
    }

    private fun String.schemeOrNull(): String? = runCatching { Uri.parse(this).scheme?.lowercase() }.getOrNull()

    private companion object {
        const val ASSET_HOST = "appassets.androidplatform.net"
        const val JS_BRIDGE = "ArgoNative"
        const val BOOT_TIMEOUT_MS = 30_000L
        const val REQUEST_TIMEOUT_MS = 60_000L
    }
}
