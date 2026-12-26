package com.futurefantasy.argo.runtime

import android.content.SharedPreferences
import android.webkit.JavascriptInterface
import com.google.gson.Gson

/**
 * Synchronous native bridge for the embedded runtime page (`ArgoNative.*`).
 *
 * Calls arrive on the WebView's JavaBridge thread. Every method returns `{ok:true,value}` or
 * `{ok:false,error}` JSON because JavascriptInterface can only hand back primitives and cannot
 * throw into JS. Values are never logged — `secretGet` carries the model API key.
 */
internal class AndroidHostBridge(
    private val files: SandboxFiles,
    private val kv: SharedPreferences,
    private val secrets: KeystoreSecretStore,
    private val onPageReady: () -> Unit,
) {
    private val gson = Gson()

    @JavascriptInterface
    fun pageReady() = onPageReady()

    @JavascriptInterface
    fun getDataDir(): String = ok(files.rootPath)

    @JavascriptInterface
    fun fsExists(path: String): String = call { files.exists(path) }

    @JavascriptInterface
    fun fsMkdir(path: String): String = call { files.mkdir(path) }

    @JavascriptInterface
    fun fsReadText(path: String): String = call { files.readText(path) }

    @JavascriptInterface
    fun fsWriteText(path: String, content: String): String = call { files.writeText(path, content) }

    @JavascriptInterface
    fun fsListDir(path: String): String = call { files.listDir(path) }

    @JavascriptInterface
    fun kvGet(key: String): String = call { kv.getString(key, null) }

    @JavascriptInterface
    fun kvSet(key: String, value: String): String = call { check(kv.edit().putString(key, value).commit()) }

    @JavascriptInterface
    fun kvDelete(key: String): String = call { kv.edit().remove(key).commit() }

    @JavascriptInterface
    fun secretGet(key: String): String = call { secrets.get(key) }

    @JavascriptInterface
    fun secretSet(key: String, value: String): String = call { secrets.set(key, value) }

    @JavascriptInterface
    fun secretDelete(key: String): String = call { secrets.delete(key) }

    private inline fun call(block: () -> Any?): String = try {
        ok(block())
    } catch (e: Exception) {
        fail(e.message ?: e.javaClass.simpleName)
    }

    private fun ok(value: Any?): String = gson.toJson(mapOf("ok" to true, "value" to value))

    private fun fail(message: String): String = gson.toJson(mapOf("ok" to false, "error" to message))
}
