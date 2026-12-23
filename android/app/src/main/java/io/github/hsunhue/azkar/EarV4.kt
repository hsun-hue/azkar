package io.github.hsunhue.azkar

import ai.quranlab.tajweedformer.TajweedChunk
import ai.quranlab.tajweedformer.TajweedClient
import ai.quranlab.tajweedformer.TajweedClientOptions
import ai.quranlab.tajweedformer.TajweedModel
import ai.quranlab.tajweedformer.TajweedSession
import ai.quranlab.tajweedformer.TajweedSessionOptions
import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Process
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.LinkedBlockingQueue
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.round

/**
 * The phone's listener on Quran Lab's TajweedFormer V4, through Quran Lab's own Android SDK (the only way its licence
 * allows): the SDK downloads the model from Quran Lab once, keeps it encrypted and runs it on the phone. The app
 * gives it the microphone's samples itself (so it goes on with the screen off, inside the listening service) and reads
 * the model's output every chunk: how likely each of its 38 sounds is in each 40 ms. Those are summed into the same
 * letters the other listener (Ear) speaks in, so the page follows and counts exactly as it does with Ear.
 *
 * What leaves the phone with V4: the SDK's own anonymous usage counts and failure reports, always (Quran Lab's terms);
 * a recitation only if the owner agrees on Quran Lab's own sheet, which the SDK shows by its own rules.
 */
object EarV4 {
    private const val TAG = "AzkarEarV4"
    private const val RATE = 16000
    private const val BLOCK = 320                       // 20 ms
    private const val PUSH = 2560                       // the SDK is given 160 ms at a time
    private const val TAKE_MAX = 18L * 60 * RATE        // a take holds 20 minutes at most: a new one before that
    /** the letters a dhikr is followed in (the same as Ear's: class i + 1 is LETTERS[i], class 0 "nothing new") */
    const val LETTERS = "ءابتثجحخدذرزسشصضطظعغفقكلمنهويۥۦ"
    private val AS_LETTER = mapOf("ں" to "ن", "aa" to "ا", "uu" to "ۥ", "ii" to "ۦ")
    private val AS_UNIT = mapOf("a" to "َ", "i" to "ِ", "u" to "ُ")

    @Volatile var sink: ((String) -> Unit)? = null

    @Volatile private var ready = false
    @Volatile private var loading = false
    @Volatile private var error: String? = null
    @Volatile private var note = ""
    @Volatile private var modelName = ""
    private var client: TajweedClient? = null
    private var model: TajweedModel? = null
    private var v3Units: List<String> = emptyList()   // the page names what was heard by the other model's units
    private var v3Blank = 0
    private var active: Listening? = null

    @Volatile private var key: String? = null

    /** Quran Lab's key for this app: put into a test build by the build, into the released app as it is signed */
    private fun key(ctx: Context): String = key ?: (BuildConfig.QURANLAB_KEY.ifEmpty {
        try { ctx.assets.open("quranlab.key").use { it.readBytes().toString(Charsets.UTF_8) }.trim().filter { it.isLetterOrDigit() || it in "_-." } } catch (_: Exception) { "" }
    }).also { key = it }

    fun possible(ctx: Context) = key(ctx).isNotEmpty()

    fun status(): String = JSONObject()
        .put("ready", ready).put("loading", loading).put("error", error ?: JSONObject.NULL).put("code", note).put("pct", 0)
        .put("native", true).put("threads", 0).put("model", modelName)
        .put("letters", if (ready) LETTERS else "").toString()

    /** opens the model (the SDK downloads it first if it isn't on the phone yet: about 55 MB, once) */
    @Synchronized
    fun prepare(ctx: Context) {
        if (ready || loading || !possible(ctx)) return
        loading = true
        error = null
        note = "download"
        val app = ctx.applicationContext
        thread(name = "AzkarEarV4Load") {
            try {
                val t0 = SystemClock.elapsedRealtime()
                val man = JSONObject(app.assets.open("www/model/manifest.json").use { it.readBytes().toString(Charsets.UTF_8) })
                val u = man.getJSONArray("units")
                v3Units = List(u.length()) { u.getString(it) }
                v3Blank = man.getInt("blank")
                val c = client ?: TajweedClient(app, key(app), TajweedClientOptions(appVersion = BuildConfig.VERSION_NAME)).also { client = it }
                val m = runBlocking { c.model() }
                model = m
                modelName = "v4 " + m.version
                ready = true
                Log.i(TAG, "ready in ${SystemClock.elapsedRealtime() - t0} ms, model ${m.version}")
            } catch (e: Throwable) {
                Log.w(TAG, "V4 couldn't start: ${e.javaClass.simpleName}: ${e.message}")
                error = e.message ?: e.toString()
            } finally {
                note = ""
                loading = false
            }
        }
    }

    /** the other listener was chosen: nothing more is asked of V4 (the SDK keeps its model for the next time) */
    @Synchronized
    fun release() {
        if (active != null || loading) return
        ready = false
    }

    @Synchronized
    fun start(ctx: Context, test: Boolean): String {
        if (!ready || model == null) return "not-ready"
        if (active != null) return "busy"
        val l = Listening(ctx.applicationContext, test && BuildConfig.DEBUG)
        if (!l.begin()) return "failed"
        active = l
        return "started"
    }

    @Synchronized
    fun stop() {
        active?.end()
        active = null
    }

    fun listening() = active != null

    private val END = ShortArray(0)

    private class Listening(private val ctx: Context, private val test: Boolean) {
        @Volatile private var running = true
        private val queue = LinkedBlockingQueue<ShortArray>()
        private var rec: AudioRecord? = null
        @Volatile private var samples = 0L
        @Volatile private var peak = 0f
        private var cls: IntArray? = null             // the model's sound → the letter's class
        private var unit: IntArray? = null            // the model's sound → the page's unit for it

        @SuppressLint("MissingPermission")
        fun begin(): Boolean {
            if (!test) {
                val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
                val r = try {
                    AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, AudioFormat.CHANNEL_IN_MONO,
                        AudioFormat.ENCODING_PCM_16BIT, max(min, RATE * 2))
                } catch (e: Exception) {
                    Log.w(TAG, "microphone: $e")
                    return false
                }
                if (r.state != AudioRecord.STATE_INITIALIZED) {
                    r.release()
                    return false
                }
                try {
                    r.startRecording()
                } catch (e: Exception) {
                    Log.w(TAG, "microphone: $e")
                    r.release()
                    return false
                }
                rec = r
            }
            thread(name = "AzkarEarV4Mic") { if (test) feedTest() else capture() }
            thread(name = "AzkarEarV4") { compute() }
            return true
        }

        fun end() {
            running = false
        }

        private fun capture() {
            Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
            val r = rec ?: return
            try {
                while (running) {
                    val b = ShortArray(BLOCK)
                    val n = r.read(b, 0, b.size)
                    if (n > 0) queue.put(if (n == b.size) b else b.copyOf(n))
                    else if (n < 0) break
                }
            } finally {
                try { r.stop() } catch (_: Exception) {}
                r.release()
                queue.put(END)
            }
        }

        /** the test recording at the pace of a microphone, then silence until stopped (debug builds) */
        private fun feedTest() {
            try {
                val bytes = ctx.assets.open(Ear.TEST_WAV).use { it.readBytes() }
                val bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
                var at = 12
                var data = 44
                var size = bytes.size - 44
                while (at + 8 <= bytes.size) {
                    val id = String(bytes, at, 4, Charsets.US_ASCII)
                    val len = bb.getInt(at + 4)
                    if (id == "data") { data = at + 8; size = minOf(len, bytes.size - data); break }
                    at += 8 + len
                }
                val pcm = ShortArray(size / 2)
                bb.position(data)
                bb.asShortBuffer().get(pcm)
                var i = 0
                var next = SystemClock.elapsedRealtime()
                while (running) {
                    val b = if (i < pcm.size) pcm.copyOfRange(i, minOf(pcm.size, i + BLOCK)) else ShortArray(BLOCK)
                    i += BLOCK
                    queue.put(b)
                    next += 20
                    val wait = next - SystemClock.elapsedRealtime()
                    if (wait > 0) Thread.sleep(wait)
                }
            } catch (e: Exception) {
                Log.w(TAG, "test feed: $e")
            } finally {
                queue.put(END)
            }
        }

        private fun compute() {
            val m = model
            try {
                if (m == null) return
                val opts = TajweedSessionOptions(sampleRate = RATE, heads = listOf("log_probs"))
                runBlocking {
                    var session: TajweedSession = m.session(opts)
                    var sent = intArrayOf(0)
                    var reader: Job = launch(Dispatchers.Default) { val s = session; val n = sent; s.chunks.collect { onChunk(it, n) } }
                    var inTake = 0L
                    val buf = FloatArray(PUSH)
                    var fill = 0
                    try {
                        while (true) {
                            val b = queue.take()
                            if (b === END) break
                            Recordings.appendPcm(b)
                            var pk = peak
                            for (x in b) {
                                val f = x / 32768f
                                pk = max(pk, abs(f))
                                buf[fill++] = f
                                if (fill == PUSH) {
                                    session.push(buf.copyOf())
                                    fill = 0
                                }
                            }
                            peak = pk
                            samples += b.size
                            inTake += b.size
                            if (inTake >= TAKE_MAX) {             // the take's limit is near: finish it, go on in a new one
                                if (fill > 0) { session.push(buf.copyOf(fill)); fill = 0 }
                                session.finish()
                                reader.join()
                                session = m.session(opts)
                                sent = intArrayOf(0)
                                reader = launch(Dispatchers.Default) { val s = session; val n = sent; s.chunks.collect { onChunk(it, n) } }
                                inTake = 0
                                Log.i(TAG, "a new take after 18 minutes")
                            }
                        }
                        if (fill > 0) session.push(buf.copyOf(fill))
                        session.push(FloatArray(RATE * 2 / 3))        // the end: some silence, so the last word is heard out
                        session.finish()
                        reader.join()
                    } catch (e: Throwable) {
                        try { session.cancel() } catch (_: Throwable) {}
                        reader.cancel()
                        throw e
                    }
                }
            } catch (e: Throwable) {
                Log.w(TAG, "listening stopped: ${e.javaClass.simpleName}: ${e.message}")
            } finally {
                sink?.invoke(JSONObject().put("final", true).put("n", samples).toString())
            }
        }

        /** the model's sounds by letter, from the names the model itself gives them */
        private fun classes(names: List<String>) {
            val c = IntArray(names.size)
            val u = IntArray(names.size) { v3Blank }
            for ((i, name) in names.withIndex()) {
                val letter = AS_LETTER[name] ?: name
                val at = if (letter.codePointCount(0, letter.length) == 1) LETTERS.indexOf(letter) else -1
                c[i] = if (at >= 0) at + 1 else 0
                val un = if (at >= 0) letter else AS_UNIT[name]
                if (un != null) v3Units.indexOf(un).let { if (it >= 0) u[i] = it }
            }
            cls = c
            unit = u
            Log.i(TAG, "sounds: ${names.size}, of them letters: ${c.count { it > 0 }}")
        }

        /** what the model heard in a chunk, to the page, as Ear sends it (sent: the take's frames already sent) */
        private fun onChunk(chunk: TajweedChunk, sent: IntArray) {
            val head = chunk.heads["log_probs"] ?: return
            val v = head.classes
            if (cls == null || cls!!.size != v) classes(head.classNames)
            val c = cls ?: return
            val un = unit ?: return
            val lp = head.values
            val rows = minOf(head.frames, lp.size / v)
            val from = (sent[0] - chunk.firstFrame).coerceIn(0, rows)       // a chunk's own frames, or the take's so far
            val n = rows - from
            if (n <= 0) return
            sent[0] = chunk.firstFrame + rows
            val C = LETTERS.length + 1
            val q = DoubleArray(C)
            val bytes = ByteBuffer.allocate(n * C * 4).order(ByteOrder.LITTLE_ENDIAN)
            val us = JSONArray()
            val ps = JSONArray()
            for (t in from until rows) {
                q.fill(0.0)
                var best = 0
                for (k in 0 until v) {
                    val x = lp[t * v + k]
                    q[c[k]] += exp(x.toDouble())
                    if (x > lp[t * v + best]) best = k
                }
                for (k in 0 until C) bytes.putFloat(ln(max(q[k], 1e-12)).toFloat())
                us.put(un[best])
                ps.put(round(exp(lp[t * v + best].toDouble()) * 1000) / 1000)
            }
            val o = JSONObject().put("n", samples).put("lvl", round(peak * 1000.0) / 1000).put("c", C)
                .put("f", Base64.encodeToString(bytes.array(), Base64.NO_WRAP)).put("u", us).put("p", ps).put("ms", 0)
            peak = 0f
            sink?.invoke(o.toString())
        }
    }
}

/** The phone's listener, whichever model the owner chose (Settings → Listening): Ear (built in) or EarV4. */
object Hear {
    private fun prefs(ctx: Context) = ctx.getSharedPreferences("azkar", Context.MODE_PRIVATE)

    fun model(ctx: Context): String = if (EarV4.possible(ctx) && prefs(ctx).getString("earModel", "v3") == "v4") "v4" else "v3"

    /** the choice changes: the one that was listening stops, the other gets ready */
    fun setModel(ctx: Context, m: String) {
        val want = if (m == "v4" && EarV4.possible(ctx)) "v4" else "v3"
        if (want == model(ctx)) return
        stop()
        prefs(ctx).edit().putString("earModel", want).apply()
        if (want == "v4") Ear.release() else EarV4.release()
        prepare(ctx)
    }

    fun setSink(s: ((String) -> Unit)?) { Ear.sink = s; EarV4.sink = s }
    fun hasSink(s: (String) -> Unit) = Ear.sink === s
    fun status(ctx: Context): String = JSONObject(if (model(ctx) == "v4") EarV4.status() else Ear.status())
        .put("engine", model(ctx)).put("v4", EarV4.possible(ctx)).toString()
    fun prepare(ctx: Context) = if (model(ctx) == "v4") EarV4.prepare(ctx) else Ear.prepare(ctx)
    fun start(ctx: Context, test: Boolean): String = if (model(ctx) == "v4") EarV4.start(ctx, test) else Ear.start(ctx, test)
    fun stop() { Ear.stop(); EarV4.stop() }
    fun release() { Ear.release(); EarV4.release() }
}
