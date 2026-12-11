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
 * The listener model (263 MB, too big for the APK): fetched once from the app's site the first time it is needed,
 * kept in the app's own files as it streams through (checked against its SHA-256), then served from there. The
 * phone's own listener (Ear) keeps the three parts as the one file they make up; a part is then served as its
 * stretch of that file.
 */
class ModelHandler(private val ctx: Context, private val www: WwwHandler) : WebViewAssetLoader.PathHandler {
    private val man: ModelManifest by lazy { ModelManifest.load(ctx) }

    override fun handle(path: String): WebResourceResponse {
        val part = man.parts.firstOrNull { it.file == path } ?: man.int8?.takeIf { it.file == path } ?: return www.handle("model/$path")
        Log.i(TAG, "asked for $path (${Thread.currentThread().name})")
        val f = File(dir(ctx), path)
        if (f.length() == part.size) return ok(CheckedFile(f, part.sha256), "disk")
        val whole = File(dir(ctx), man.model)
        if (part !== man.int8 && whole.length() == man.total) return ok(CheckedRange(whole, part.offset, part.size, part.sha256), "disk")
        for (base in SOURCES) {
            try {
                val c = URL(base + path).openConnection() as HttpURLConnection
                c.connectTimeout = 20000
                c.readTimeout = 60000
                if (c.responseCode != 200) {
                    c.disconnect()
                    continue
                }
                // a part is not kept once the parts are joined into one file (the 8-bit model is a file of its own)
                return ok(TeeStream(c, f, part.size, part.sha256, if (part === man.int8) null else whole, man.total), "network")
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
        private val SOURCES = listOf(
            "https://hsun-hue.github.io/azkar/model/",
            "https://raw.githubusercontent.com/hsun-hue/azkar/main/model/",
        )

        fun dir(ctx: Context) = File(ctx.filesDir, "model").apply { mkdirs() }

        private var tidied = false
        @Volatile private var wholeChecked = false

        /**
         * Drop what an older model, or an interrupted download, left behind. Runs once per process, before the
         * page is opened, so it never touches a file that is still being written.
         */
        fun tidy(ctx: Context) {
            if (tidied) return
            tidied = true
            try {
                val man = ModelManifest.load(ctx)
                val keep = man.parts.associate { it.file to it.size } + (man.model to man.total) +
                    (man.int8?.let { mapOf(it.file to it.size) } ?: emptyMap())
                dir(ctx).listFiles()?.forEach { f ->
                    val want = keep[f.name]
                    if (want == null || f.length() != want) {
                        Log.i(TAG, "tidy: removing ${f.name} (${f.length()} bytes)")
                        f.delete()
                    }
                }
            } catch (e: Exception) {
                Log.w(TAG, "tidy: $e")
            }
        }

        fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }

        /**
         * The model as one file, for the phone's own listener: the parts downloaded first if any is missing (as the
         * page would, so each is checked as it arrives), then joined, each part and the whole checked on the way,
         * and the parts removed. A whole file already there is checked once per run of the app.
         */
        fun whole(ctx: Context, note: (String) -> Unit): File {
            val man = ModelManifest.load(ctx)
            val d = dir(ctx)
            val whole = File(d, man.model)
            if (whole.length() == man.total) {
                if (wholeChecked) return whole
                if (sha256(whole) == man.sha256) {
                    wholeChecked = true
                    return whole
                }
                Log.w(TAG, "${whole.name} on the phone does not match its SHA-256; removed, to be downloaded again")
                whole.delete()
            }
            val missing = man.parts.filter { File(d, it.file).length() != it.size }
            if (missing.isNotEmpty()) {
                val handler = ModelHandler(ctx, WwwHandler(ctx))
                val need = missing.sumOf { it.size }
                var got = 0L
                val buf = ByteArray(1 shl 16)
                for (p in missing) {
                    val r = handler.handle(p.file)
                    if (r.statusCode != 200) throw IOException("the listener couldn't be downloaded (no connection?)")
                    r.data.use { s ->
                        while (true) {
                            val n = s.read(buf)
                            if (n < 0) break
                            got += n
                            note("${(got * 100 / need).coerceIn(0, 99)}")
                        }
                    }
                    if (File(d, p.file).length() != p.size) throw IOException("the listener's download was cut short — try again")
                }
            }
            val tmp = File(d, "${man.model}.${System.nanoTime()}.tmp")
            val all = MessageDigest.getInstance("SHA-256")
            try {
                FileOutputStream(tmp).use { out ->
                    val buf = ByteArray(1 shl 16)
                    for (p in man.parts) {
                        val md = MessageDigest.getInstance("SHA-256")
                        FileInputStream(File(d, p.file)).use { s ->
                            while (true) {
                                val n = s.read(buf)
                                if (n < 0) break
                                md.update(buf, 0, n); all.update(buf, 0, n); out.write(buf, 0, n)
                            }
                        }
                        if (hex(md.digest()) != p.sha256) {
                            File(d, p.file).delete()
                            throw IOException("${p.file} on the phone was damaged; it will download again")
                        }
                    }
                    out.fd.sync()
                }
                if (hex(all.digest()) != man.sha256 || !tmp.renameTo(whole)) throw IOException("the listener's file couldn't be made")
            } finally {
                tmp.delete()
            }
            wholeChecked = true
            for (p in man.parts) File(d, p.file).delete()
            d.listFiles { f -> f.name.endsWith(".tmp") && !f.name.startsWith(man.model + ".") }?.forEach { it.delete() }
            Log.i(TAG, "kept the model as one file (${whole.length()} bytes, SHA-256 checked); parts removed")
            return whole
        }

        @Volatile private var smallChecked = false

        /** the full model is on the phone already (as one file, or its three parts) */
        fun haveFull(ctx: Context): Boolean {
            val man = ModelManifest.load(ctx)
            val d = dir(ctx)
            return File(d, man.model).length() == man.total || man.parts.all { File(d, it.file).length() == it.size }
        }

        /** the small (8-bit) model is on the phone and intact (checked once per run of the app); a damaged copy goes */
        fun haveSmall(ctx: Context): Boolean {
            val p = ModelManifest.load(ctx).int8 ?: return false
            val f = File(dir(ctx), p.file)
            if (f.length() != p.size) return false
            if (smallChecked) return true
            if (sha256(f) == p.sha256) {
                smallChecked = true
                return true
            }
            Log.w(TAG, "${f.name} on the phone does not match its SHA-256; removed, to be downloaded again")
            f.delete()
            return false
        }

        /** the small (8-bit) model for the phone's own listener: downloaded if it isn't here (checked as it arrives) */
        fun small(ctx: Context, note: (String) -> Unit): File {
            val p = ModelManifest.load(ctx).int8 ?: throw IOException("no small model in the manifest")
            val f = File(dir(ctx), p.file)
            if (haveSmall(ctx)) return f
            val r = ModelHandler(ctx, WwwHandler(ctx)).handle(p.file)
            if (r.statusCode != 200) throw IOException("the listener couldn't be downloaded (no connection?)")
            var got = 0L
            val buf = ByteArray(1 shl 16)
            r.data.use { s ->
                while (true) {
                    val n = s.read(buf)
                    if (n < 0) break
                    got += n
                    note("${(got * 100 / p.size).coerceIn(0, 99)}")
                }
            }
            if (f.length() != p.size) throw IOException("the listener's download was cut short — try again")
            smallChecked = true                                  // checked against its SHA-256 as it arrived
            return f
        }

        private fun sha256(f: File): String {
            val md = MessageDigest.getInstance("SHA-256")
            val buf = ByteArray(1 shl 16)
            FileInputStream(f).use { s ->
                while (true) {
                    val n = s.read(buf)
                    if (n < 0) break
                    md.update(buf, 0, n)
                }
            }
            return hex(md.digest())
        }
    }
}

/** the model's manifest (assets/www/model/manifest.json): the whole file and its parts, each with its SHA-256 */
class ModelManifest(val json: JSONObject) {
    class Part(val file: String, val size: Long, val sha256: String, val offset: Long)

    val model: String = json.getString("model")
    val sha256: String = json.getString("sha256")
    val parts: List<Part>
    val total: Long
    /** the same model with its weights in 8 bits (model/INT8.md), for the phone's own listener: a quarter the size */
    val int8: Part? = json.optJSONObject("int8")?.let { Part(it.getString("file"), it.getLong("size"), it.getString("sha256"), 0) }

    init {
        val arr = json.getJSONArray("parts")
        var off = 0L
        parts = (0 until arr.length()).map { i ->
            val o = arr.getJSONObject(i)
            Part(o.getString("file"), o.getLong("size"), o.getString("sha256"), off).also { off += it.size }
        }
        total = off
    }

    companion object {
        fun load(ctx: Context) = ModelManifest(JSONObject(ctx.assets.open("www/model/manifest.json").bufferedReader().use { it.readText() }))
    }
}

/**
 * Passes the download to the page while writing it to a file; the file is kept only if it arrived whole and intact.
 * Each download writes its own temporary file, so two downloads of the same part can never mix.
 */
private class TeeStream(
    private val conn: HttpURLConnection,
    private val dest: File,
    private val size: Long,
    private val sha256: String,
    private val whole: File?,
    private val wholeSize: Long,
) : InputStream() {
    private val src = conn.inputStream
    private val tmp = File(dest.parentFile, "${dest.name}.${System.nanoTime()}.tmp")
    // opened at the first read: a response the WebView drops unread (its page closed meanwhile) leaves no file
    private val out by lazy {
        Log.i(TAG, "downloading ${dest.name} to ${tmp.name}")
        FileOutputStream(tmp)
    }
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
        val hex = ModelHandler.hex(md.digest())
        var good = n == size && hex == sha256
        if (n > 0) try {
            if (good) out.fd.sync()                       // on the disk before it takes the part's name
            out.close()
        } catch (e: IOException) {
            Log.w(TAG, "writing ${dest.name}: $e")
            good = false
        }
        if (good && whole != null && whole.length() == wholeSize) {
            // the parts were joined into one file meanwhile (the phone's own listener): this one is not needed
            Log.i(TAG, "not keeping ${dest.name}: the model is kept as one file")
            tmp.delete()
        } else if (good && tmp.renameTo(dest)) {
            Log.i(TAG, "kept ${dest.name} ($n bytes, SHA-256 checked)")
        } else {
            Log.w(TAG, "not keeping ${dest.name}: $n of $size bytes, SHA-256 ${if (hex == sha256) "ok" else "different"}")
            tmp.delete()
        }
    }

    private fun fail() {
        if (done) return
        done = true
        Log.w(TAG, "download of ${dest.name} stopped at $n of $size bytes")
        if (n > 0) try { out.close() } catch (_: IOException) {}
        tmp.delete()
    }

    override fun close() {
        if (!done) fail()
        try { src.close() } catch (_: IOException) {}
        conn.disconnect()
    }
}

/**
 * Serves a kept part to the page and checks it again on the way: a copy that no longer matches its SHA-256 is
 * removed and its read fails, so the page reads the model again and the part downloads afresh, instead of the
 * listener running on a damaged model, or failing on every start.
 */
private class CheckedFile(private val f: File, private val sha256: String) : InputStream() {
    private val src = FileInputStream(f)
    private val md = MessageDigest.getInstance("SHA-256")
    private val size = f.length()
    private var n = 0L
    private var judged = false

    override fun read(): Int {
        val b = ByteArray(1)
        val r = read(b, 0, 1)
        return if (r < 0) -1 else (b[0].toInt() and 0xff)
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        val r = src.read(b, off, len)
        if (r > 0) {
            md.update(b, off, r)
            n += r
        } else if (r < 0 && !judged) {
            judged = true
            if (n == size && ModelHandler.hex(md.digest()) != sha256) {
                Log.w(TAG, "${f.name} on the phone does not match its SHA-256; removed, to be downloaded again")
                f.delete()
                throw IOException("${f.name}: the kept copy is damaged")   // the page's read fails, and it reads again
            }
        }
        return r
    }

    override fun close() = src.close()
}

/** a part served from the one file the parts were joined into: its stretch of it, checked again on the way */
private class CheckedRange(private val f: File, offset: Long, private val size: Long, private val sha256: String) : InputStream() {
    private val src = FileInputStream(f).apply { channel.position(offset) }
    private val md = MessageDigest.getInstance("SHA-256")
    private var n = 0L
    private var judged = false

    override fun read(): Int {
        val b = ByteArray(1)
        val r = read(b, 0, 1)
        return if (r < 0) -1 else (b[0].toInt() and 0xff)
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (n >= size) {
            judge()
            return -1
        }
        val r = src.read(b, off, minOf(len.toLong(), size - n).toInt())
        if (r > 0) {
            md.update(b, off, r)
            n += r
        } else if (r < 0) judge()
        return r
    }

    private fun judge() {
        if (judged) return
        judged = true
        if (n != size || ModelHandler.hex(md.digest()) != sha256) {
            Log.w(TAG, "${f.name} on the phone does not match its SHA-256; removed, to be downloaded again")
            f.delete()
            throw IOException("${f.name}: the kept copy is damaged")
        }
    }

    override fun close() = src.close()
}

private const val TAG = "AzkarModel"
