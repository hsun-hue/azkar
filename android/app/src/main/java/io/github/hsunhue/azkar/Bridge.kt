package io.github.hsunhue.azkar

import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.HapticFeedbackConstants
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray

/** What the page can ask of the phone (window.AzkarNative). Called on a background thread; UI work goes to the main one. */
class Bridge(private val a: MainActivity) {
    private val main = Handler(Looper.getMainLooper())
    private fun ui(f: () -> Unit) {
        main.post { if (!a.isDestroyed) f() }
    }

    @JavascriptInterface fun version(): String = BuildConfig.VERSION_NAME
    @JavascriptInterface fun edition(): String = a.edition()
    @JavascriptInterface fun setEdition(e: String) = ui { a.setEdition(e) }
    @JavascriptInterface fun vibrate(pattern: String) = Haptics.vibrate(a, pattern)
    @JavascriptInterface fun keepScreenOn(on: Boolean) = ui { a.keepScreenOn(on) }
    @JavascriptInterface fun listening(on: Boolean, title: String, text: String, stop: String) = ui { a.setListening(on, title, text, stop) }
    /** where the session is, for the notification while listening (a live update on the lock screen) */
    @JavascriptInterface fun listenProgress(title: String, text: String, chip: String, done: Int, total: Int) =
        ui { ListenService.progress(a, title, text, chip, done, total) }
    @JavascriptInterface fun saveFile(name: String, text: String) = ui { a.saveFile(name, text) }
    @JavascriptInterface fun share(json: String) = ui { a.share(json) }
    @JavascriptInterface fun setBars(r: Int, g: Int, b: Int) = ui { a.setBars(r, g, b) }
    @JavascriptInterface fun notifPermission(): String = notifState(a)
    @JavascriptInterface fun requestNotifPermission() = ui { a.requestNotifPermission() }
    @JavascriptInterface fun openNotificationSettings() = ui { a.openNotificationSettings() }
    @JavascriptInterface fun canExact(): Boolean = Reminders.canExact(a)
    @JavascriptInterface fun openExactSettings() = ui { a.openExactSettings() }
    @JavascriptInterface fun setReminders(json: String): Boolean = Reminders.set(a, json)
    @JavascriptInterface fun testReminder(json: String) = Reminders.test(a, json)
    @JavascriptInterface fun setWidgetData(json: String) = Widgets.save(a, json)
    @JavascriptInterface fun haptic() = ui { a.web.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP) }
    @JavascriptInterface fun hasCompass(): Boolean = a.compass.available
    @JavascriptInterface fun compassDiag(): String = a.compass.diag()
    @JavascriptInterface fun compass(on: Boolean, lat: Double, lng: Double) = ui { if (on) a.compass.start(lat, lng) else a.compass.stop() }
    @JavascriptInterface fun openChannelSettings(id: String) = ui { a.openChannelSettings(id) }

    // the place the times are for, kept by the phone too, and following the location (Place, Follow)
    @JavascriptInterface fun placeGet(): String = Place.get(a)?.toString() ?: ""
    @JavascriptInterface fun placeSet(json: String) = Place.setFromPage(a, json)
    /** the town at lat/lng from Android's place lookup ("en" or "ar"), answered through window.__azTown(id, name)
     *  ("" when there is no answer) */
    @JavascriptInterface fun nameTown(lat: Double, lng: Double, id: String, lang: String) {
        Thread {
            val n = Place.town(a, lat, lng, lang == "ar") ?: ""
            a.js("window.__azTown && __azTown(${org.json.JSONObject.quote(id)}, ${org.json.JSONObject.quote(n)})")
        }.start()
    }
    @JavascriptInterface fun followStatus(): String = Follow.status(a)
    @JavascriptInterface fun follow(on: Boolean): String = a.follow(on)
    @JavascriptInterface fun followAlways() = a.followAlways()
    @JavascriptInterface fun debugLocation(lat: Double, lng: Double) { if (BuildConfig.DEBUG) Place.onLocation(a, lat, lng, "test") }
    @JavascriptInterface fun debugReminders(): String = if (BuildConfig.DEBUG) Reminders.dump(a) else ""

    // the phone's own listener (Ear): the model run by the phone, the page told what it hears (window.__azEar)
    @JavascriptInterface fun earStatus(): String = Hear.status(a)
    @JavascriptInterface fun earPrepare() = Hear.prepare(a)
    @JavascriptInterface fun earStart(test: Boolean): String = a.earStart(test)
    @JavascriptInterface fun earStop() = Hear.stop()
    @JavascriptInterface fun earRelease() = Hear.release()
    /** which speech model the phone's listener runs: "v3" (built in) or "v4" (Quran Lab's TajweedFormer V4) */
    @JavascriptInterface fun earModel(): String = Hear.model(a)
    @JavascriptInterface fun earSetModel(m: String) = Hear.setModel(a, m)
    @JavascriptInterface fun earTest(): Boolean = BuildConfig.DEBUG

    // recordings of listening sessions (Settings → Listening), for measuring the listener on the owner's own recitation
    @JavascriptInterface fun recBegin(name: String): Boolean = Recordings.begin(a, name)
    @JavascriptInterface fun recAudio(b64: String) = Recordings.append(b64)
    @JavascriptInterface fun recCheck(log: String) = Recordings.checkpoint(a, log)
    @JavascriptInterface fun recEnd(log: String) = Recordings.end(a, log)
    @JavascriptInterface fun recSummary(): String = Recordings.summary(a)
    @JavascriptInterface fun recDelete() = Recordings.deleteAll(a)
    @JavascriptInterface fun recSave() = ui { a.saveRecordings() }

    companion object {
        /** "granted", "default" (never asked yet) or "denied", as the web's Notification.permission */
        fun notifState(a: MainActivity): String = when {
            NotificationManagerCompat.from(a).areNotificationsEnabled() -> "granted"
            Build.VERSION.SDK_INT >= 33 && !a.prefs.getBoolean("askedNotif", false) -> "default"
            else -> "denied"
        }
    }
}

/** navigator.vibrate, done by the phone: it also works with the screen off while a session listens. */
object Haptics {
    fun vibrate(ctx: Context, pattern: String) {
        val v = vibrator(ctx) ?: return
        val ms = try {
            val p = pattern.trim()
            if (p.startsWith("[")) JSONArray(p).let { arr -> LongArray(arr.length()) { maxOf(0L, arr.optLong(it, 0L)) } }
            else longArrayOf(maxOf(0L, p.toDoubleOrNull()?.toLong() ?: 0L))
        } catch (_: Exception) {
            return
        }
        if (ms.isEmpty() || ms.all { it == 0L }) {
            v.cancel()
            return
        }
        try {
            v.vibrate(crisp(v, ms) ?: VibrationEffect.createWaveform(LongArray(ms.size + 1).also { ms.copyInto(it, 1) }, -1))
        } catch (_: Exception) {
        }
    }

    /** on phones with a fine vibration motor (the Pixel's): a count is one crisp click, a finished dhikr two clicks and a
     *  firmer knock — easy to tell apart without looking. Anything else is played as the page asked. */
    private fun crisp(v: Vibrator, ms: LongArray): VibrationEffect? {
        if (Build.VERSION.SDK_INT < 30) return null
        val C = VibrationEffect.Composition.PRIMITIVE_CLICK
        val T = VibrationEffect.Composition.PRIMITIVE_THUD
        return try {
            when {
                ms.size == 1 && ms[0] <= 30 && v.areAllPrimitivesSupported(C) ->
                    VibrationEffect.startComposition().addPrimitive(C, 0.8f).compose()
                ms.size >= 3 && v.areAllPrimitivesSupported(C, T) ->
                    VibrationEffect.startComposition().addPrimitive(C, 1f).addPrimitive(C, 1f, 90).addPrimitive(T, 1f, 120).compose()
                ms.size >= 3 && v.areAllPrimitivesSupported(C) ->
                    VibrationEffect.startComposition().addPrimitive(C, 1f).addPrimitive(C, 1f, 90).addPrimitive(C, 1f, 120).compose()
                else -> null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun vibrator(ctx: Context): Vibrator? =
        if (Build.VERSION.SDK_INT >= 31) ctx.getSystemService(VibratorManager::class.java)?.defaultVibrator
        else ctx.getSystemService(Vibrator::class.java)
}

/**
 * The page's WebView. While a session listens, it keeps telling the page it is visible when the screen goes off,
 * so the page runs at full pace (no background slowing of its timers) and keeps counting.
 */
class AzkarWebView(ctx: Context) : WebView(ctx) {
    private var windowVis = View.VISIBLE

    var keepAlive = false
        set(v) {
            field = v
            if (!v && windowVis != View.VISIBLE) super.onWindowVisibilityChanged(windowVis)
        }

    override fun onWindowVisibilityChanged(visibility: Int) {
        windowVis = visibility
        super.onWindowVisibilityChanged(if (keepAlive) View.VISIBLE else visibility)
    }
}
