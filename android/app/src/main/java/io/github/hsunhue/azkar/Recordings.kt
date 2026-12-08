package io.github.hsunhue.azkar

import android.content.Context
import android.net.Uri
import android.util.Base64
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.io.RandomAccessFile
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Recordings of listening sessions, kept only when the owner turns them on (Settings → Listening), to measure the
 * listener on his own recitation: each session's audio exactly as the listener heard it (16 kHz mono, 16-bit WAV) and
 * a log of what the app did (which dhikr, each count by voice, each tap and undo, where the highlight was), side by
 * side. They stay in the app's own files until he saves them (one zip, wherever he picks) or deletes them.
 */
object Recordings {
    private const val TAG = "AzkarRec"
    private const val RATE = 16000
    private var wav: RandomAccessFile? = null
    private var name = ""
    private var bytes = 0L

    fun dir(ctx: Context) = File(ctx.filesDir, "recordings").apply { mkdirs() }

    @Synchronized
    fun begin(ctx: Context, n: String): Boolean {
        end(ctx, null)
        val safe = n.replace(Regex("[^A-Za-z0-9_.-]"), "_").take(80)
        if (safe.isEmpty()) return false
        return try {
            val f = File(dir(ctx), "$safe.wav")
            val raf = RandomAccessFile(f, "rw")
            raf.setLength(0)
            raf.write(header(0))
            wav = raf; name = safe; bytes = 0
            true
        } catch (e: Exception) {
            Log.w(TAG, "begin: $e")
            false
        }
    }

    /** 16-bit little-endian samples, base64 */
    @Synchronized
    fun append(b64: String) {
        val raf = wav ?: return
        try {
            val pcm = Base64.decode(b64, Base64.DEFAULT)
            raf.seek(44 + bytes)
            raf.write(pcm)
            bytes += pcm.size
        } catch (e: Exception) {
            Log.w(TAG, "append: $e")
        }
    }

    /** samples straight from the phone's own listener (Ear), when a recording is open */
    @Synchronized
    fun appendPcm(pcm: ShortArray) {
        val raf = wav ?: return
        try {
            val b = java.nio.ByteBuffer.allocate(pcm.size * 2).order(java.nio.ByteOrder.LITTLE_ENDIAN)
            b.asShortBuffer().put(pcm)
            raf.seek(44 + bytes)
            raf.write(b.array())
            bytes += pcm.size * 2
        } catch (e: Exception) {
            Log.w(TAG, "append: $e")
        }
    }

    /** the log so far, and the WAV's sizes as they stand: a session cut short (the app swiped away) still reads */
    @Synchronized
    fun checkpoint(ctx: Context, log: String) {
        val raf = wav ?: return
        try {
            raf.seek(0)
            raf.write(header(bytes))
            File(dir(ctx), "$name.json").writeText(log)
        } catch (e: Exception) {
            Log.w(TAG, "checkpoint: $e")
        }
    }

    /** the WAV's sizes filled in, and the log beside it */
    @Synchronized
    fun end(ctx: Context, log: String?) {
        val raf = wav ?: return
        try {
            raf.seek(0)
            raf.write(header(bytes))
            raf.close()
            if (log != null) File(dir(ctx), "$name.json").writeText(log)
            if (bytes == 0L) {
                File(dir(ctx), "$name.wav").delete()
                File(dir(ctx), "$name.json").delete()
            }
        } catch (e: Exception) {
            Log.w(TAG, "end: $e")
        }
        wav = null; name = ""; bytes = 0
    }

    fun summary(ctx: Context): String {
        val wavs = dir(ctx).listFiles { f -> f.name.endsWith(".wav") }.orEmpty().filter { it.name.removeSuffix(".wav") != name }
        val all = dir(ctx).listFiles().orEmpty()
        val secs = wavs.sumOf { ((it.length() - 44).coerceAtLeast(0) / 2).toDouble() / RATE }
        return JSONObject().put("count", wavs.size).put("bytes", all.sumOf { it.length() }).put("minutes", secs / 60).toString()
    }

    fun deleteAll(ctx: Context) {
        synchronized(this) { if (wav != null) end(ctx, null) }
        dir(ctx).listFiles().orEmpty().forEach { it.delete() }
    }

    /** every recording and its log in one zip, written where the owner chose */
    fun zipTo(ctx: Context, uri: Uri): Int {
        val files = dir(ctx).listFiles().orEmpty().filter { it.name.removeSuffix(".wav").removeSuffix(".json") != name }.sortedBy { it.name }
        files.filter { it.name.endsWith(".wav") }.forEach { repair(it) }
        ctx.contentResolver.openOutputStream(uri, "w")?.use { out ->
            ZipOutputStream(out).use { zip ->
                for (f in files) {
                    zip.putNextEntry(ZipEntry(f.name))
                    f.inputStream().use { it.copyTo(zip) }
                    zip.closeEntry()
                }
            }
        } ?: return -1
        return files.count { it.name.endsWith(".wav") }
    }

    /** a recording whose session was cut short says less audio than it holds: its header made to match */
    private fun repair(f: File) {
        try {
            RandomAccessFile(f, "rw").use { r ->
                if (r.length() < 44) return
                val data = r.length() - 44
                val b = ByteArray(4)
                r.seek(40)
                r.readFully(b)
                val said = java.nio.ByteBuffer.wrap(b).order(java.nio.ByteOrder.LITTLE_ENDIAN).int.toLong() and 0xffffffffL
                if (said != data) {
                    r.seek(0)
                    r.write(header(data))
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "repair: $e")
        }
    }

    private fun header(data: Long): ByteArray {
        val b = java.nio.ByteBuffer.allocate(44).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        b.put("RIFF".toByteArray()); b.putInt((36 + data).toInt()); b.put("WAVE".toByteArray())
        b.put("fmt ".toByteArray()); b.putInt(16); b.putShort(1); b.putShort(1); b.putInt(RATE); b.putInt(RATE * 2)
        b.putShort(2); b.putShort(16)
        b.put("data".toByteArray()); b.putInt(data.toInt())
        return b.array()
    }
}
