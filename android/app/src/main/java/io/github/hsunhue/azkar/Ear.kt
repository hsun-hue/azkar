package io.github.hsunhue.azkar

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Process
import android.os.SystemClock
import android.util.Base64
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.LongBuffer
import java.util.concurrent.LinkedBlockingQueue
import kotlin.concurrent.thread
import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.round

/**
 * The listener, run by the phone itself rather than inside the page. The microphone as Android hands it to speech
 * recognisers (VOICE_RECOGNITION: no echo cancelling, noise suppression or gain riding), the same features (Fbank)
 * and the same Quran Lab model as the page's listener, on ONNX Runtime with several cores. Every 0.48 s of audio
 * comes out as 12 frames (40 ms each) of what the model hears, per letter (Letters), with its first guess, handed
 * to the page (window.__azEar), which counts.
 *
 * Model licence: Quran-Lab No-Profit License 1.2 (assets/www/model/LICENSE): never charged for, nor any feature it
 * powers; its output is no authoritative ruling on anyone's recitation.
 */
object Ear {
    private const val TAG = "AzkarEar"
    private const val RATE = 16000
    private const val BLOCK = 320                       // 20 ms
    private const val TAIL = 10560                      // 0.66 s of silence at the end, as the page's listener
    const val TEST_WAV = "www/test/tahmid10.wav"        // a debug build can listen to this instead of the microphone

    /** where each frame batch goes (the page), set by the activity */
    @Volatile var sink: ((String) -> Unit)? = null

    @Volatile private var ready = false
    @Volatile private var loading = false
    @Volatile private var error: String? = null
    @Volatile private var note = ""                   // "start", "download" (with pct), or ""
    @Volatile private var pct = 0
    @Volatile private var threads = 0
    @Volatile private var modelName = ""
    private var env: OrtEnvironment? = null
    private var model: OrtSession? = null
    private lateinit var letters: Letters
    private var T = 61
    private var chunk = 48
    private val specs = LinkedHashMap<String, Pair<Boolean, LongArray>>()   // state → (int64?, shape)
    private var active: Listening? = null

    /** as the page's engine status */
    fun status(): String = JSONObject()
        .put("ready", ready).put("loading", loading).put("error", error ?: JSONObject.NULL).put("code", note).put("pct", pct)
        .put("native", true).put("threads", threads).put("model", modelName)
        .put("letters", if (ready) letters.letters else "").toString()

    /** loads the model (downloading it first if it isn't on the phone yet), once */
    @Synchronized
    fun prepare(ctx: Context) {
        if (ready || loading) return
        loading = true
        error = null
        note = "start"
        val app = ctx.applicationContext
        thread(name = "AzkarEarLoad") {
            try {
                load(app)
                ready = true
                note = ""
            } catch (e: Throwable) {
                Log.w(TAG, "the phone's listener couldn't start", e)
                error = e.message ?: e.toString()
                note = ""
            } finally {
                loading = false
            }
        }
    }

    private fun load(ctx: Context) {
        val t0 = SystemClock.elapsedRealtime()
        val progress: (String) -> Unit = { p ->
            pct = p.toIntOrNull() ?: 0
            note = "download"
        }
        // the small (8-bit) model: a quarter of the memory to read for each chunk, so quicker and lighter on the
        // battery. If the full one is already here (downloaded for the page's listener before), it serves now and
        // the small one comes in the background, for the next time the app starts.
        val hasSmall = ModelManifest.load(ctx).int8 != null
        val file = when {
            hasSmall && ModelHandler.haveSmall(ctx) -> ModelHandler.small(ctx, progress)
            hasSmall && !ModelHandler.haveFull(ctx) -> ModelHandler.small(ctx, progress)
            else -> ModelHandler.whole(ctx, progress).also {
                if (hasSmall) thread(name = "AzkarEarSmall") {
                    try {
                        ModelHandler.small(ctx) {}
                        Log.i(TAG, "small model kept, for the next start")
                    } catch (e: Exception) {
                        Log.w(TAG, "small model: $e")
                    }
                }
            }
        }
        modelName = if (hasSmall && file.name == ModelManifest.load(ctx).int8?.file) "int8" else "fp32"
        note = "start"
        val man = ModelManifest.load(ctx).json
        T = man.getInt("T")
        chunk = man.getInt("chunk")
        val units = man.getJSONArray("units").let { a -> (0 until a.length()).map { a.getString(it) } }
        letters = Letters(units, man.getInt("blank"))
        val st = man.getJSONObject("states")
        specs.clear()
        for (name in st.keys()) {
            val o = st.getJSONObject(name)
            val dims = o.getJSONArray("dims").let { a -> LongArray(a.length()) { a.getLong(it) } }
            specs[name] = (o.getString("type") == "int64") to dims
        }
        val e = OrtEnvironment.getEnvironment()
        try { e.setTelemetry(false) } catch (_: Exception) {}           // nothing about the listener leaves the phone
        threads = Runtime.getRuntime().availableProcessors().let { (it / 2).coerceIn(1, 4) }
        val opts = OrtSession.SessionOptions().apply {
            setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
            setIntraOpNumThreads(threads)
            setInterOpNumThreads(1)
            addConfigEntry("session.intra_op.allow_spinning", "0")     // idle between chunks, not spinning
        }
        val s = e.createSession(file.path, opts)
        env = e
        model = s
        // a first chunk, so the first real one is quick
        Run().use { r -> r.chunk(FloatArray(T * Fbank.NB) { Fbank.LOG_EPS }) }
        Log.i(TAG, "ready in ${SystemClock.elapsedRealtime() - t0} ms, $modelName, $threads threads, letters ${letters.letters}")
    }

    /** a stream through the model: its states carried from one chunk to the next */
    private class Run : AutoCloseable {
        private val e = env!!
        private val s = model!!
        private var states = HashMap<String, OnnxTensor>()
        private var held: OrtSession.Result? = null
        private val zeros = ArrayList<OnnxTensor>()

        init {
            for ((name, spec) in specs) {
                val n = spec.second.fold(1L) { a, b -> a * b }.toInt()
                val t = if (spec.first) OnnxTensor.createTensor(e, LongBuffer.allocate(n), spec.second)
                else OnnxTensor.createTensor(e, FloatBuffer.allocate(n), spec.second)
                states[name] = t
                zeros.add(t)
            }
        }

        /** T frames of features in; the model's log-probabilities (frames × units) out */
        fun chunk(feats: FloatArray): FloatArray {
            val x = OnnxTensor.createTensor(e, FloatBuffer.wrap(feats), longArrayOf(1, T.toLong(), Fbank.NB.toLong()))
            val inputs = HashMap<String, OnnxTensor>(states)
            inputs["x"] = x
            val res = try { s.run(inputs) } finally { x.close() }
            val lpT = res.get("log_probs").get() as OnnxTensor
            val fb = lpT.floatBuffer
            val lp = FloatArray(fb.remaining())
            fb.get(lp)
            val next = HashMap<String, OnnxTensor>()
            for (entry in res) if (entry.key.startsWith("new_")) next[entry.key.removePrefix("new_")] = entry.value as OnnxTensor
            held?.close()
            zeros.forEach { it.close() }
            zeros.clear()
            held = res
            states = next
            return lp
        }

        override fun close() {
            held?.close()
            held = null
            zeros.forEach { it.close() }
            zeros.clear()
        }
    }

    /** lets the model go (the owner chose the page's own listener): its memory back, until it is wanted again */
    @Synchronized
    fun release() {
        if (active != null || loading || !ready) return
        ready = false
        try { model?.close() } catch (_: Exception) {}
        model = null
        Log.i(TAG, "released")
    }

    /**
     * Starts listening: "started", "busy" (already listening), "not-ready", or "failed". With test, a debug build
     * listens to the test recording (then silence) instead of the microphone.
     */
    @Synchronized
    fun start(ctx: Context, test: Boolean): String {
        if (!ready) return "not-ready"
        if (active != null) return "busy"
        val l = Listening(ctx.applicationContext, test && BuildConfig.DEBUG)
        if (!l.begin()) return "failed"
        active = l
        return "started"
    }

    /** stops listening; what was heard to the end comes to the page, then a last batch marked final */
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
                    Log.w(TAG, "microphone not available")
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
            thread(name = "AzkarEarMic") { if (test) feedTest() else capture() }
            thread(name = "AzkarEar") { compute() }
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
                    else if (n < 0) {
                        Log.w(TAG, "microphone read: $n")
                        break
                    }
                }
            } finally {
                try { r.stop() } catch (_: Exception) {}
                r.release()
                queue.put(END)
            }
        }

        /** the test recording at the pace of a microphone, then silence until stopped */
        private fun feedTest() {
            try {
                val bytes = ctx.assets.open(TEST_WAV).use { it.readBytes() }
                val bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
                var at = 12
                var data = 44
                var size = bytes.size - 44
                while (at + 8 <= bytes.size) {                      // find the "data" chunk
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
            val fb = Fbank()
            val feats = FloatArray(T * Fbank.NB)
            var samples = 0L
            var peak = 0f
            Run().use { run ->
                try {
                    while (true) {
                        val b = queue.take()
                        if (b === END) break
                        val x = FloatArray(b.size)
                        for (i in b.indices) {
                            x[i] = b[i] / 32768f
                            peak = max(peak, abs(x[i]))
                        }
                        Recordings.appendPcm(b)
                        fb.push(x, 0, x.size)
                        samples += b.size
                        while (fb.frames() >= T) {
                            fb.peek(feats, T)
                            fb.drop(chunk)
                            val t0 = SystemClock.elapsedRealtimeNanos()
                            val lp = run.chunk(feats)
                            send(lp, samples, peak, (SystemClock.elapsedRealtimeNanos() - t0) / 1e6)
                            peak = 0f
                        }
                    }
                    // the end, as the page's listener ends a stream: 0.66 s of silence, the rest padded to a window
                    fb.push(FloatArray(TAIL), 0, TAIL)
                    while (fb.frames() >= T) {
                        fb.peek(feats, T)
                        fb.drop(chunk)
                        send(run.chunk(feats), samples, peak, 0.0)
                    }
                    if (fb.frames() > 0) {
                        fb.padTo(T)
                        fb.peek(feats, T)
                        fb.drop(fb.frames())
                        send(run.chunk(feats), samples, peak, 0.0)
                    }
                } catch (e: Throwable) {
                    Log.w(TAG, "listening stopped", e)
                } finally {
                    sink?.invoke(JSONObject().put("final", true).put("n", samples).toString())
                }
            }
        }

        private val scratch = DoubleArray(64)

        /** what the model heard in a chunk, to the page; ms: how long the model took over it */
        private fun send(lp: FloatArray, samples: Long, peak: Float, ms: Double) {
            val v = letters.units
            val frames = lp.size / v
            val c = letters.classes
            val q = FloatArray(frames * c)
            val u = JSONArray()
            val p = JSONArray()
            for (t in 0 until frames) {
                val best = letters.collapse(lp, t * v, q, t * c, scratch)
                u.put(best)
                p.put(round(exp(lp[t * v + best].toDouble()) * 1000) / 1000)
            }
            val bytes = ByteBuffer.allocate(q.size * 4).order(ByteOrder.LITTLE_ENDIAN)
            for (x in q) bytes.putFloat(x)
            val o = JSONObject().put("n", samples).put("lvl", round(peak * 1000.0) / 1000).put("c", c)
                .put("f", Base64.encodeToString(bytes.array(), Base64.NO_WRAP)).put("u", u).put("p", p)
                .put("ms", round(ms * 10) / 10)
            sink?.invoke(o.toString())
        }
    }
}
