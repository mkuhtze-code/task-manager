package com.dokkit.app.share

import android.webkit.JavascriptInterface
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.io.RandomAccessFile
import java.util.Base64

data class SharedAttachment(
    val file: File,
    val name: String,
    val mimeType: String,
    val size: Long,
)

object ShareFilePolicy {
    const val MAX_FILE_BYTES = 10L * 1024 * 1024
    const val MAX_FILES = 5
    const val TOO_LARGE_MESSAGE =
        "That file is too big for Dokkit. Share a photo or PDF up to 10 MB."
    const val TOO_MANY_MESSAGE =
        "Dokkit can add up to 5 shared files at once. Share fewer files and try again."
    const val UNREADABLE_MESSAGE =
        "Dokkit could not open that shared file. Try sharing it again."

    fun isTooLarge(bytes: Long): Boolean = bytes > MAX_FILE_BYTES

    /**
     * Copy at most [maxBytes] from [input] to [output].
     * Returns null when the stream is larger than the guard.
     */
    fun copyBounded(
        input: InputStream,
        output: OutputStream,
        maxBytes: Long = MAX_FILE_BYTES,
    ): Long? {
        val buffer = ByteArray(16 * 1024)
        var total = 0L
        while (true) {
            val read = input.read(buffer)
            if (read < 0) break
            if (read == 0) continue
            if (total + read > maxBytes) return null
            output.write(buffer, 0, read)
            total += read
        }
        return total
    }
}

interface ShareFilesHost {
    fun listJson(): String
    fun readChunk(index: Int, offset: Int, length: Int): String
}

class ShareFilesJsInterface(private val host: ShareFilesHost) {
    @JavascriptInterface
    fun list(): String = host.listJson()

    @JavascriptInterface
    fun readChunk(index: Int, offset: Int, length: Int): String =
        host.readChunk(index, offset, length)
}

object SharedFilesPayload {
    const val CHUNK_LIMIT = 256 * 1024

    fun listJson(files: List<SharedAttachment>): String =
        files.joinToString(prefix = "[", postfix = "]", separator = ",") { file ->
            buildString {
                append('{')
                append("\"name\":").append(quote(file.name)).append(',')
                append("\"type\":").append(quote(file.mimeType)).append(',')
                append("\"size\":").append(file.size)
                append('}')
            }
        }

    fun readChunk(file: File?, offset: Int, length: Int): String {
        if (file == null || offset < 0 || length <= 0) return ""
        return try {
            val available = file.length() - offset.toLong()
            if (available <= 0L) return ""
            val size = minOf(length, CHUNK_LIMIT, available.toInt())
            if (size <= 0) return ""
            RandomAccessFile(file, "r").use { raf ->
                raf.seek(offset.toLong())
                val bytes = ByteArray(size)
                val read = raf.read(bytes)
                if (read <= 0) return ""
                val used = if (read == size) bytes else bytes.copyOf(read)
                Base64.getEncoder().encodeToString(used)
            }
        } catch (_: Exception) {
            ""
        }
    }

    fun quote(value: String): String = buildString {
        append('"')
        for (ch in value) {
            when (ch) {
                '\\' -> append("\\\\")
                '"' -> append("\\\"")
                '\n' -> append("\\n")
                '\r' -> append("\\r")
                '\t' -> append("\\t")
                else -> if (ch < ' ') append("\\u%04x".format(ch.code)) else append(ch)
            }
        }
        append('"')
    }
}

class ShareFilesBridgeController : ShareFilesHost {
    private var files: List<SharedAttachment> = emptyList()

    fun setFiles(newFiles: List<SharedAttachment>) {
        files = newFiles.toList()
    }

    fun clear() {
        files = emptyList()
    }

    override fun listJson(): String = SharedFilesPayload.listJson(files)

    override fun readChunk(index: Int, offset: Int, length: Int): String =
        SharedFilesPayload.readChunk(files.getOrNull(index)?.file, offset, length)

    companion object {
        const val JS_INTERFACE_NAME = "DokkitShareFilesNative"
    }
}
