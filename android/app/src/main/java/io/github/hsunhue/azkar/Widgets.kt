package io.github.hsunhue.azkar

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.text.TextUtils
import android.util.Log
import android.util.TypedValue
import android.util.SizeF
import android.view.LayoutInflater
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

/**
 * The home-screen widgets: prayer times (next prayer with a live countdown, the Hijri date, the day's six times) and
 * today's adhkār. The app hands over the next 30 days of times and words whenever it is open (setWidgetData); the
 * phone redraws the widgets from that at each prayer time, at midnight and at 3 am (the app's day boundary).
 */
object Widgets {
    private const val TAG = "AzkarWidget"
    private const val KEY = "widget"
    const val ACTION_TICK = "io.github.hsunhue.azkar.WIDGET_TICK"
    private val SETS = listOf("prayer", "morning", "evening", "sleep")
    private val CELL = intArrayOf(R.id.w_c0, R.id.w_c1, R.id.w_c2, R.id.w_c3, R.id.w_c4, R.id.w_c5)
    private val NAME = intArrayOf(R.id.w_n0, R.id.w_n1, R.id.w_n2, R.id.w_n3, R.id.w_n4, R.id.w_n5)
    private val TIME = intArrayOf(R.id.w_t0, R.id.w_t1, R.id.w_t2, R.id.w_t3, R.id.w_t4, R.id.w_t5)
    private val CHIP = intArrayOf(R.id.a_c0, R.id.a_c1, R.id.a_c2, R.id.a_c3)
    private val CHIP_N = intArrayOf(R.id.a_n0, R.id.a_n1, R.id.a_n2, R.id.a_n3)
    private val CHIP_V = intArrayOf(R.id.a_v0, R.id.a_v1, R.id.a_v2, R.id.a_v3)
    private val KEYS = listOf("fajr", "sunrise", "dhuhr", "asr", "maghrib", "isha")

    fun save(ctx: Context, json: String) {
        try {
            JSONObject(json)
        } catch (e: Exception) {
            Log.w(TAG, "bad data: $e")
            return
        }
        ctx.getSharedPreferences("azkar", Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
        refresh(ctx)
    }

    /** the place changed (following the location, the app closed): the 30 days' times worked out again for it, here */
    @Synchronized
    fun recompute(ctx: Context, place: JSONObject) {
        val d = data(ctx) ?: return
        try {
            val days = d.getJSONArray("days")
            for (i in 0 until days.length()) {
                val day = days.getJSONObject(i)
                val t = Place.times(day.getString("d"), place)
                day.put("t", org.json.JSONArray(t.toList())).put("s", org.json.JSONArray(t.map { Place.clock(it) }))
            }
            d.put("place", place.optString("place"))
            ctx.getSharedPreferences("azkar", Context.MODE_PRIVATE).edit().putString(KEY, d.toString()).apply()
        } catch (e: Exception) {
            Log.w(TAG, "recompute: $e")
        }
        refresh(ctx)
    }

    private fun data(ctx: Context): JSONObject? = try {
        ctx.getSharedPreferences("azkar", Context.MODE_PRIVATE).getString(KEY, null)?.let { JSONObject(it) }
    } catch (_: Exception) {
        null
    }

    private fun dayKey(t: Long) = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(t))
    private fun plusDays(t: Long, n: Int) = Calendar.getInstance().apply { timeInMillis = t; add(Calendar.DAY_OF_MONTH, n) }.timeInMillis

    /** where the day stands: today's times, the next one, the Hijri date, the prayer whose time has come, the set for now */
    class Now(d: JSONObject, val now: Long) {
        val today: JSONObject?
        val times = LongArray(6)
        var next = 0
        var nextT = 0L
        var nextTomorrow = false
        var hijri = ""
        var greg = ""
        var fri = false
        var prayer = "isha"
        var period = "sleep"
        var progressToday = false

        init {
            val days = d.getJSONArray("days")
            fun find(key: String): JSONObject? {
                for (i in 0 until days.length()) if (days.getJSONObject(i).optString("d") == key) return days.getJSONObject(i)
                return null
            }
            today = find(dayKey(now))
            if (today != null) {
                val t = today.getJSONArray("t")
                for (i in 0 until 6) times[i] = t.getLong(i)
                fri = today.optBoolean("fri")
                greg = today.optString("g")
                val idx = (0 until 6).firstOrNull { times[it] > now }
                if (idx != null) {
                    next = idx; nextT = times[idx]
                } else {
                    val tm = find(dayKey(plusDays(now, 1)))
                    next = 0; nextTomorrow = true
                    nextT = tm?.getJSONArray("t")?.getLong(0) ?: (times[0] + 86_400_000L)
                }
                hijri = today.getJSONArray("h").optString(if (now >= times[4]) 1 else 0)
                prayer = if (now < times[0]) "isha" else listOf(0, 2, 3, 4, 5).filter { times[it] <= now }.map { KEYS[it] }.last()
                period = when {
                    now >= times[0] && now < times[3] -> "morning"
                    now >= times[3] && now < times[5] -> "evening"
                    else -> "sleep"
                }
            }
            progressToday = d.optString("appDay") == dayKey(now - 3 * 3_600_000L)
        }
    }

    private fun rtlByHand(d: JSONObject) = d.optBoolean("rtl") &&
        TextUtils.getLayoutDirectionFromLocale(Locale.getDefault()) != View.LAYOUT_DIRECTION_RTL

    private fun name(d: JSONObject, i: Int, fri: Boolean): String {
        val n = d.getJSONObject("names")
        return if (i == 2 && fri) n.optString("jumuah") else n.optString(KEYS[i])
    }

    private fun shortTime(s: String) = s.replace(Regex("\\s*(AM|PM|am|pm|ص|م)$"), "")

    private fun open(ctx: Context, code: Int, extra: Pair<String, String>?): PendingIntent {
        val i = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (extra != null) i.putExtra(extra.first, extra.second)
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }

    private fun countdown(rv: RemoteViews, id: Int, d: JSONObject, n: Now) {
        rv.setChronometerCountDown(id, true)
        rv.setChronometer(id, SystemClock.elapsedRealtime() + (n.nextT - n.now), d.getJSONObject("w").optString("in", "%s"), true)
    }

    // ---------------------------------------------------------------- prayer times
    const val SMALL = 0
    const val LARGE = 1
    const val XL = 2                                        // four by three: with the place, the night and the adhkār

    fun prayerViews(ctx: Context, d: JSONObject?, now: Long, size: Int): RemoteViews {
        val large = size >= LARGE
        val rv = RemoteViews(ctx.packageName, when (size) { XL -> R.layout.widget_prayer_xl; LARGE -> R.layout.widget_prayer; else -> R.layout.widget_prayer_small })
        rv.setOnClickPendingIntent(R.id.w_root, open(ctx, 201, "tab" to "prayer"))
        val n = d?.let { Now(it, now) }
        if (d == null || n?.today == null) {
            rv.setTextViewText(R.id.w_next, if (d != null) d.getJSONObject("w").optString("open") else ctx.getString(R.string.widget_open))
            rv.setTextViewTextSize(R.id.w_next, TypedValue.COMPLEX_UNIT_SP, 15f)
            rv.setViewVisibility(R.id.w_count, View.GONE)
            rv.setTextViewText(R.id.w_hijri, "")
            if (large) {
                rv.setTextViewText(R.id.w_next_time, "")
                rv.setTextViewText(R.id.w_greg, "")
                rv.setViewVisibility(R.id.w_row, View.GONE)
            }
            if (size == XL) {
                rv.setTextViewText(R.id.w_place, "")
                rv.setViewVisibility(R.id.w_night, View.GONE)
                rv.setViewVisibility(R.id.w_adhkar, View.GONE)
            }
            return rv
        }
        val today = n.today
        val nextName = name(d, n.next, n.fri && !n.nextTomorrow)
        val nextTime = if (n.nextTomorrow) {
            d.getJSONArray("days").let { days -> (0 until days.length()).map { days.getJSONObject(it) }
                .firstOrNull { it.optString("d") == dayKey(plusDays(now, 1)) }?.getJSONArray("s")?.optString(0) } ?: ""
        } else today.getJSONArray("s").optString(n.next)
        countdown(rv, R.id.w_count, d, n)
        rv.setTextViewText(R.id.w_hijri, n.hijri)
        if (!large) {
            rv.setTextViewText(R.id.w_next, "$nextName $nextTime")
            return rv
        }
        rv.setTextViewText(R.id.w_next, nextName)
        rv.setTextViewText(R.id.w_next_time, nextTime)
        rv.setTextViewText(R.id.w_greg, n.greg)
        val done = d.optJSONObject("prog")?.optJSONArray("prayers")
        val order = if (rtlByHand(d)) (5 downTo 0).toList() else (0 until 6).toList()
        val ink = ContextCompat.getColor(ctx, R.color.w_ink)
        val dim = ContextCompat.getColor(ctx, R.color.w_dim)
        val faint = ContextCompat.getColor(ctx, R.color.w_faint)
        val teal = ContextCompat.getColor(ctx, R.color.w_teal)
        order.forEachIndexed { slot, i ->
            val isNext = !n.nextTomorrow && i == n.next
            val past = n.times[i] <= now
            val p5 = listOf(0, 2, 3, 4, 5).indexOf(i)
            val tick = if (p5 >= 0 && n.progressToday && done?.optBoolean(p5) == true) " ✓" else ""
            rv.setTextViewText(NAME[slot], name(d, i, n.fri) + tick)
            rv.setTextViewText(TIME[slot], shortTime(today.getJSONArray("s").optString(i)))
            rv.setInt(CELL[slot], "setBackgroundResource", if (isNext) R.drawable.widget_cell_now else R.drawable.widget_cell)
            rv.setTextColor(NAME[slot], if (isNext) teal else if (past) faint else dim)
            rv.setTextColor(TIME[slot], if (isNext) teal else if (past) faint else ink)
        }
        if (size == XL) {
            rv.setTextViewText(R.id.w_place, d.optString("place"))
            rv.setViewVisibility(R.id.w_place, if (d.optString("place").isEmpty()) View.GONE else View.VISIBLE)
            // the night (Maghrib to Fajr): its middle and its last third; before Fajr, the night now running
            val night = night(d, n, now)
            if (night == null) rv.setViewVisibility(R.id.w_night, View.GONE) else {
                val w = d.getJSONObject("w")
                val (mid, third, fajr) = night
                rv.setViewVisibility(R.id.w_night, View.VISIBLE)
                rv.setTextViewText(R.id.w_mid_n, w.optString("mid", ctx.getString(R.string.widget_mid)))
                rv.setTextViewText(R.id.w_mid_t, Place.clock(mid))
                rv.setTextViewText(R.id.w_third_n, w.optString("third", ctx.getString(R.string.widget_third)))
                rv.setTextViewText(R.id.w_third_t, Place.clock(third))
                val inThird = now in third until fajr
                rv.setTextColor(R.id.w_third_t, if (inThird) teal else ink)
                rv.setTextColor(R.id.w_third_n, if (inThird) teal else dim)
            }
            rv.setViewVisibility(R.id.w_adhkar, View.VISIBLE)
            chips(ctx, rv, d, n, SETS)
        }
        return rv
    }

    /** the night's middle and the start of its last third, and its Fajr: tonight's, or before Fajr the one now running */
    private fun night(d: JSONObject, n: Now, now: Long): Triple<Long, Long, Long>? {
        val days = d.getJSONArray("days")
        fun t(key: String, i: Int): Long? {
            for (k in 0 until days.length()) {
                val o = days.getJSONObject(k)
                if (o.optString("d") == key) return o.getJSONArray("t").optLong(i)
            }
            return null
        }
        val mag: Long
        val fajr: Long
        if (now < n.times[0]) {
            mag = t(dayKey(plusDays(now, -1)), 4) ?: return null
            fajr = n.times[0]
        } else {
            mag = n.times[4]
            fajr = t(dayKey(plusDays(now, 1)), 0) ?: return null
        }
        val span = fajr - mag
        if (span <= 0) return null
        return Triple(mag + span / 2, mag + span * 2 / 3, fajr)
    }

    // ---------------------------------------------------------------- today's adhkār
    fun adhkarViews(ctx: Context, d: JSONObject?, now: Long, wide: Boolean): RemoteViews {
        val rv = RemoteViews(ctx.packageName, R.layout.widget_adhkar)
        val n = d?.let { Now(it, now) }
        if (d == null || n?.today == null) {
            for (i in 1 until 4) rv.setViewVisibility(CHIP[i], View.GONE)
            rv.setTextViewText(CHIP_N[0], "")
            rv.setTextViewText(CHIP_V[0], if (d != null) d.getJSONObject("w").optString("open") else ctx.getString(R.string.widget_open))
            rv.setOnClickPendingIntent(CHIP[0], open(ctx, 210, null))
            return rv
        }
        val prog = d.optJSONObject("prog")
        val nowSet = if (n.progressToday && prog != null && done(prog, "prayer", n) == false) "prayer" else n.period
        chips(ctx, rv, d, n, if (wide) SETS else listOf(nowSet))
        return rv
    }

    /** the adhkār chips (in the adhkār widget, and the prayer widget at its largest) */
    private fun chips(ctx: Context, rv: RemoteViews, d: JSONObject, n: Now, shown: List<String>) {
        val w = d.getJSONObject("w")
        val prog = d.optJSONObject("prog")
        val teal = ContextCompat.getColor(ctx, R.color.w_teal)
        val ink = ContextCompat.getColor(ctx, R.color.w_ink)
        val nowSet = if (n.progressToday && prog != null && done(prog, "prayer", n) == false) "prayer" else n.period
        val order = if (rtlByHand(d)) shown.reversed() else shown
        for (slot in 0 until 4) {
            if (slot >= order.size) { rv.setViewVisibility(CHIP[slot], View.GONE); continue }
            val set = order[slot]
            rv.setViewVisibility(CHIP[slot], View.VISIBLE)
            rv.setTextViewText(CHIP_N[slot], w.optString(if (set == "prayer") "after" else set))   // (a tap opens the prayer's own)
            val (v, complete) = value(prog, set, n)
            rv.setTextViewText(CHIP_V[slot], v)
            rv.setTextColor(CHIP_V[slot], if (complete) teal else ink)
            rv.setInt(CHIP[slot], "setBackgroundResource", if (set == nowSet && !complete) R.drawable.widget_cell_now else R.drawable.widget_cell)
            rv.setOnClickPendingIntent(CHIP[slot], open(ctx, 211 + SETS.indexOf(set), "go" to (if (set == "prayer") n.prayer else set)))
        }
    }

    private fun done(prog: JSONObject, set: String, n: Now): Boolean? =
        if (set == "prayer") prog.optJSONArray("prayers")?.optBoolean(listOf("fajr", "dhuhr", "asr", "maghrib", "isha").indexOf(n.prayer)) else null

    /** "3/5", "10/26" or ✓ (zeros once the app's day has turned and the app hasn't been opened since) */
    private fun value(prog: JSONObject?, set: String, n: Now): Pair<String, Boolean> {
        if (set == "prayer") {
            val a = prog?.optJSONArray("prayers")
            val c = if (n.progressToday && a != null) (0 until a.length()).count { a.optBoolean(it) } else 0
            return (if (c == 5) "✓" else "$c/5") to (c == 5)
        }
        val a = prog?.optJSONArray(set)
        val total = a?.optInt(1) ?: 0
        val c = if (n.progressToday && a != null) a.optInt(0) else 0
        return (if (total > 0 && c >= total) "✓" else "$c/$total") to (total > 0 && c >= total)
    }

    // ---------------------------------------------------------------- drawing and the next redraw
    private fun bigEnough(opts: Bundle, w: Int, h: Float) =
        opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH) >= w && opts.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT) >= h

    private var heights: Pair<Float, FloatArray>? = null

    /** the height (dp) the four-by-two and the four-by-three layouts need, measured on this phone with its own fonts and
     *  text size, so a larger layout is shown only where it fits without anything cut off */
    fun minHeights(ctx: Context): FloatArray {
        val scale = ctx.resources.configuration.fontScale
        heights?.let { if (it.first == scale) return it.second }
        val dm = ctx.resources.displayMetrics
        fun need(layout: Int, fallback: Float): Float = try {
            val v = LayoutInflater.from(ctx).inflate(layout, null)
            v.measure(View.MeasureSpec.makeMeasureSpec((300 * dm.density).toInt(), View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
            v.measuredHeight / dm.density + 2f
        } catch (e: Exception) {
            Log.w(TAG, "measuring a widget layout: $e")
            fallback
        }
        val h = floatArrayOf(need(R.layout.widget_prayer, 122f), need(R.layout.widget_prayer_xl, 236f))
        heights = scale to h
        return h
    }

    fun refresh(ctx: Context) {
        try {
            val mgr = AppWidgetManager.getInstance(ctx) ?: return
            val d = data(ctx)
            val now = System.currentTimeMillis()
            val prayerIds = mgr.getAppWidgetIds(ComponentName(ctx, PrayerWidget::class.java))
            val adhkarIds = mgr.getAppWidgetIds(ComponentName(ctx, AdhkarWidget::class.java))
            val (hl, hx) = if (prayerIds.isNotEmpty()) minHeights(ctx).let { it[0] to it[1] } else 0f to 0f
            for (id in prayerIds) {
                val views = if (Build.VERSION.SDK_INT >= 31) RemoteViews(mapOf(
                    SizeF(100f, 40f) to prayerViews(ctx, d, now, SMALL),
                    SizeF(220f, hl) to prayerViews(ctx, d, now, LARGE),
                    SizeF(220f, hx) to prayerViews(ctx, d, now, XL),
                )) else {
                    val o = mgr.getAppWidgetOptions(id)
                    prayerViews(ctx, d, now, if (bigEnough(o, 220, hx)) XL else if (bigEnough(o, 220, hl)) LARGE else SMALL)
                }
                mgr.updateAppWidget(id, views)
            }
            for (id in adhkarIds) {
                val views = if (Build.VERSION.SDK_INT >= 31) RemoteViews(mapOf(
                    SizeF(100f, 40f) to adhkarViews(ctx, d, now, false),
                    SizeF(220f, 40f) to adhkarViews(ctx, d, now, true),
                )) else adhkarViews(ctx, d, now, bigEnough(mgr.getAppWidgetOptions(id), 220, 40f))
                mgr.updateAppWidget(id, views)
            }
            schedule(ctx, d, now, prayerIds.size + adhkarIds.size)
        } catch (e: Exception) {
            Log.w(TAG, "refresh: $e")
        }
    }

    private fun schedule(ctx: Context, d: JSONObject?, now: Long, count: Int) {
        val am = ctx.getSystemService(AlarmManager::class.java) ?: return
        val pi = PendingIntent.getBroadcast(ctx, 300, Intent(ctx, WidgetTick::class.java).setAction(ACTION_TICK),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        if (count == 0) {
            am.cancel(pi)
            return
        }
        val at = mutableListOf<Long>()
        if (d != null) {
            val days = d.getJSONArray("days")
            for (i in 0 until days.length()) {
                val t = days.getJSONObject(i).getJSONArray("t")
                for (k in 0 until t.length()) if (t.getLong(k) > now + 500) at.add(t.getLong(k))
            }
        }
        val cal = Calendar.getInstance().apply { timeInMillis = now; set(Calendar.HOUR_OF_DAY, 0); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 1); set(Calendar.MILLISECOND, 0) }
        cal.add(Calendar.DAY_OF_MONTH, 1); at.add(cal.timeInMillis)                    // the date turns
        cal.add(Calendar.HOUR_OF_DAY, 3); at.add(cal.timeInMillis)                     // the app's day turns
        val back = Calendar.getInstance().apply { timeInMillis = now; set(Calendar.HOUR_OF_DAY, 3); set(Calendar.MINUTE, 0); set(Calendar.SECOND, 1) }
        if (back.timeInMillis > now) at.add(back.timeInMillis)
        val next = (at.filter { it > now + 500 }.minOrNull() ?: (now + 3_600_000L)) + 1000
        try {
            if (Reminders.canExact(ctx)) am.setExact(AlarmManager.RTC, next, pi) else am.set(AlarmManager.RTC, next, pi)
        } catch (e: SecurityException) {
            am.set(AlarmManager.RTC, next, pi)
        }
    }
}

class PrayerWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) = Widgets.refresh(ctx)
    override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) = Widgets.refresh(ctx)
    override fun onDisabled(ctx: Context) = Widgets.refresh(ctx)
}

class AdhkarWidget : AppWidgetProvider() {
    override fun onUpdate(ctx: Context, mgr: AppWidgetManager, ids: IntArray) = Widgets.refresh(ctx)
    override fun onAppWidgetOptionsChanged(ctx: Context, mgr: AppWidgetManager, id: Int, opts: Bundle) = Widgets.refresh(ctx)
    override fun onDisabled(ctx: Context) = Widgets.refresh(ctx)
}

class WidgetTick : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == Widgets.ACTION_TICK) Widgets.refresh(ctx)
    }
}
