package io.github.hsunhue.azkar

import android.content.Context
import android.util.Log
import android.webkit.WebResourceResponse
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** The app's own pages and files, bundled in the APK (assets/www), served as https://appassets.androidplatform.net/… */
class WwwHandler(private val ctx: Context) : WebViewAssetLoader.PathHandler {
    override fun handle(path: String): WebResourceResponse {
        var p = path
        if (p.isEmpty() || p.endsWith("/")) p += "index.html"
        if (p.split('/').any { it == ".." }) return notFound()
        return try {
            val ext = p.substringAfterLast('.', "").lowercase()
            WebResourceResponse(mime(ext), if (ext in TEXT) "utf-8" else null, 200, "OK",
                mapOf("Cache-Control" to "no-cache"), ctx.assets.open("www/$p"))
        } catch (_: IOException) {
            notFound()
        }
    }

    companion object {
        private val TEXT = setOf("html", "js", "mjs", "json", "css", "txt", "webmanifest", "svg")

        fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

        fun mime(ext: String): String = when (ext) {
            "html" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "json" -> "application/json"
            "wasm" -> "application/wasm"
            "woff2" -> "font/woff2"
            "png" -> "image/png"
            "webmanifest" -> "application/manifest+json"
            "css" -> "text/css"
            "svg" -> "image/svg+xml"
            "wav" -> "audio/wav"
            "txt" -> "text/plain"
            else -> "application/octet-stream"
        }
    }
}

/**
 * The listener model (263 MB, too big for the APK): fetched once from the app's site the first time the page asks
 * for it, kept in the app's own files as it streams through (checked against its SHA-256), then served from there.
 */
class ModelHandler(private val ctx: Context, private val www: WwwHandler) : WebViewAssetLoader.PathHandler {
    private val parts: Map<String, Pair<Long, String>> by lazy { manifest(ctx) }

    override fun handle(path: String): WebResourceResponse {
        val part = parts[path] ?: return www.handle("model/$path")
        val f = File(dir(ctx), path)
        if (f.length() == part.first) return ok(FileInputStream(f), "disk")
        for (base in SOURCES) {
            try {
                val c = URL(base + path).openConnection() as HttpURLConnection
                c.connectTimeout = 20000
                c.readTimeout = 60000
                if (c.responseCode != 200) {
                    c.disconnect()
                    continue
                }
                return ok(TeeStream(c, f, part.first, part.second), "network")
            } catch (e: IOException) {
                Log.w(TAG, "model from $base: $e")
            }
        }
        return WebResourceResponse("text/plain", "utf-8", 503, "Unavailable", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    private fun ok(s: InputStream, from: String) = WebResourceResponse(
        "application/octet-stream", null, 200, "OK",
        mapOf("X-Azkar-From" to from, "Cache-Control" to "no-store"), s
    )

    companion object {
        private const val TAG = "AzkarModel"
        private val SOURCES = listOf(
            "https://hsun-hue.github.io/azkar/model/",
            "https://raw.githubusercontent.com/hsun-hue/azkar/main/model/",
        )

        fun dir(ctx: Context) = File(ctx.filesDir, "model").apply { mkdirs() }

        private fun manifest(ctx: Context): Map<String, Pair<Long, String>> {
            val txt = ctx.assets.open("www/model/manifest.json").bufferedReader().use { it.readText() }
            val arr = JSONObject(txt).getJSONArray("parts")
            return (0 until arr.length()).associate { i ->
                val o = arr.getJSONObject(i)
                o.getString("file") to (o.getLong("size") to o.getString("sha256"))
            }
        }

        /** drop what an older model, or an interrupted download, left behind */
        fun tidy(ctx: Context) {
            Thread {
                try {
                    val keep = manifest(ctx)
                    dir(ctx).listFiles()?.forEach { f ->
                        val want = keep[f.name]
                        if (want == null || f.length() != want.first) f.delete()
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "tidy: $e")
                }
            }.start()
        }
    }
}

/** Passes the download to the page while writing it to a file; the file is kept only if it arrived whole and intact. */
private class TeeStream(
    private val conn: HttpURLConnection,
    private val dest: File,
    private val size: Long,
    private val sha256: String,
) : InputStream() {
    private val src = conn.inputStream
    private val tmp = File(dest.path + ".tmp")
    private val out = FileOutputStream(tmp)
    private val md = MessageDigest.getInstance("SHA-256")
    private var n = 0L
    private var done = false

    override fun read(): Int {
        val b = ByteArray(1)
        val r = read(b, 0, 1)
        return if (r < 0) -1 else (b[0].toInt() and 0xff)
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (done && n >= size) return -1                  // all of it has been passed on
        val r = try {
            src.read(b, off, len)
        } catch (e: IOException) {
            fail()
            throw e
        }
        if (r > 0) {
            out.write(b, off, r)
            md.update(b, off, r)
            n += r
            if (n >= size) finish()
        } else if (r < 0) {
            finish()
        }
        return r
    }

    private fun finish() {
        if (done) return
        done = true
        try { out.close() } catch (_: IOException) {}
        val hex = md.digest().joinToString("") { "%02x".format(it) }
        if (n == size && hex == sha256) tmp.renameTo(dest) else tmp.delete()
    }

    private fun fail() {
        if (done) return
        done = true
        try { out.close() } catch (_: IOException) {}
        tmp.delete()
    }

    override fun close() {
        if (!done) fail()
        try { src.close() } catch (_: IOException) {}
        conn.disconnect()
    }
}
