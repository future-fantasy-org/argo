package com.futurefantasy.argo.runtime

import java.io.File
import java.io.IOException
import java.time.Instant

/** File access for the embedded runtime, confined to one app-private root (`filesDir/argo`). */
internal class SandboxFiles(root: File) {
    private val root: File = root.canonicalFile.also { it.mkdirs() }

    val rootPath: String get() = root.path

    private fun resolve(path: String): File {
        val file = File(path).canonicalFile
        if (file != root && !file.path.startsWith(root.path + File.separator)) {
            throw IOException("Path escapes the runtime sandbox: $path")
        }
        return file
    }

    fun exists(path: String): Boolean = resolve(path).exists()

    fun mkdir(path: String) {
        resolve(path).mkdirs()
    }

    fun readText(path: String): String {
        val file = resolve(path)
        if (!file.isFile) throw IOException("ENOENT: $path")
        return file.readText()
    }

    fun writeText(path: String, content: String) {
        val file = resolve(path)
        file.parentFile?.mkdirs()
        file.writeText(content)
    }

    fun listDir(path: String): List<Map<String, Any>> {
        val dir = resolve(path)
        if (!dir.isDirectory) throw IOException("ENOTDIR: $path")
        return dir.listFiles().orEmpty().sortedBy { it.name }.map {
            mapOf(
                "name" to it.name,
                "isDir" to it.isDirectory,
                "sizeBytes" to it.length(),
                "updatedAt" to Instant.ofEpochMilli(it.lastModified()).toString(),
            )
        }
    }
}
