package io.github.hsunhue.azkar

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.max

/**
 * Prayer reminders, set on the phone itself (no server): the page hands over its next 30 days of reminder times
 * (with each notification's words), and Android's alarm clock wakes the app for the next one.
 */
object Reminders {
    private const val TAG = "AzkarRemind"
    private const val KEY = "reminders"
    private const val STALE = 20 * 60 * 1000L          // a reminder more than 20 minutes late is dropped
    const val ACTION_FIRE = "io.github.hsunhue.azkar.REMIND"

    // d, p, off: the day (yyyy-MM-dd), the prayer and the minutes after its time, so the phone can set the time again
    // when the place changes (following the location, the app closed); tpl: an adhān body with control characters
    // 1 and 2 standing for the time and the place
    private data class Item(val t: Long, val k: String, val title: String, val body: String,
                            val d: String = "", val p: String = "", val off: Long = 0, val tpl: String = "")

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("azkar", Context.MODE_PRIVATE)

    private fun item(o: JSONObject) = Item(o.getLong("t"), o.getString("k"), o.optString("title"), o.optString("body"),
        o.optString("d"), o.optString("p"), o.optLong("off"), o.optString("tpl"))

    private fun load(ctx: Context): List<Item> = try {
        val arr = JSONArray(prefs(ctx).getString(KEY, "[]"))
        List(arr.length()) { item(arr.getJSONObject(it)) }
    } catch (_: Exception) {
        emptyList()
    }

    private fun save(ctx: Context, items: List<Item>) {
        val arr = JSONArray()
        items.sortedBy { it.t }.forEach {
            val o = JSONObject().put("t", it.t).put("k", it.k).put("title", it.title).put("body", it.body)
            if (it.p.isNotEmpty()) o.put("d", it.d).put("p", it.p).put("off", it.off).put("tpl", it.tpl)
            arr.put(o)
        }
        prefs(ctx).edit().putString(KEY, arr.toString()).commit()
    }

    /** the page's list: {"lang": "en", "items": [{"t": ms, "k": "fajr", "title": "…", "body": "…"}, …]} */
    @Synchronized
    fun set(ctx: Context, json: String): Boolean = try {
        val arr = JSONObject(json).getJSONArray("items")
        val now = System.currentTimeMillis()
        val tests = load(ctx).filter { it.k == "test" && it.t > now }
        save(ctx, List(arr.length()) { item(arr.getJSONObject(it)) } + tests)
        schedule(ctx)
        true
    } catch (e: Exception) {
        Log.w(TAG, "set: $e")
        false
    }

    /** "Send a test reminder": one in five seconds, through the same alarm as the real ones */
    @Synchronized
    fun test(ctx: Context, json: String) {
        val o = try { JSONObject(json) } catch (_: Exception) { JSONObject() }
        save(ctx, load(ctx) + Item(System.currentTimeMillis() + 5000, "test", o.optString("title", "Azkar"), o.optString("body")))
        schedule(ctx)
    }

    /** the place changed (following the location): each reminder's time worked out again for it, here */
    @Synchronized
    fun recompute(ctx: Context, place: JSONObject) {
        val now = System.currentTimeMillis()
        val cache = HashMap<String, LongArray>()
        val out = load(ctx).mapNotNull { it ->
            val idx = PrayerTimes.KEYS.indexOf(it.p)
            if (idx < 0 || it.d.isEmpty()) return@mapNotNull it
            val pt = cache.getOrPut(it.d) { Place.times(it.d, place) }[idx]
            val t = pt + it.off * 60_000L
            if (t <= now + 30_000L) return@mapNotNull null
            it.copy(t = t, body = if (it.tpl.isNotEmpty()) it.tpl.replace("\u0001", Place.clock(pt)).replace("\u0002", place.optString("place")) else it.body)
        }
        save(ctx, out)
        schedule(ctx)
    }

    /** the kept reminders (for the checks) */
    fun dump(ctx: Context): String = prefs(ctx).getString(KEY, "[]") ?: "[]"

    fun canExact(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < 31 || ctx.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()

    @Synchronized
    fun schedule(ctx: Context) {
        val am = ctx.getSystemService(AlarmManager::class.java) ?: return
        val pi = pending(ctx)
        val first = load(ctx).minByOrNull { it.t }
        if (first == null) {
            am.cancel(pi)
            return
        }
        val at = max(first.t, System.currentTimeMillis() + 1000)
        try {
            if (canExact(ctx)) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        } catch (e: SecurityException) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
    }

    /** the alarm went off: show what is due (one per prayer), then set the alarm for the next one */
    @Synchronized
    fun fire(ctx: Context) {
        val now = System.currentTimeMillis()
        val (due, later) = load(ctx).partition { it.t <= now + 1000 }
        due.filter { now - it.t <= STALE }
            .groupBy { it.k }.values
            .map { g -> g.maxBy { it.t } }
            .forEach { post(ctx, it) }
        save(ctx, later)
        schedule(ctx)
    }

    @SuppressLint("MissingPermission")
    private fun post(ctx: Context, it: Item) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        Notify.channels(ctx)
        // "adhan_<prayer>": the prayer's time has come (its own channel, its own sound); a tap opens the Prayer screen
        val adhan = it.k.startsWith("adhan_")
        val open = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (adhan) open.putExtra(MainActivity.EXTRA_TAB, "prayer")
        else if (it.k != "test") open.putExtra(MainActivity.EXTRA_GO, it.k)
        val pi = PendingIntent.getActivity(ctx, 100 + (it.k.hashCode() and 0xffff), open,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val n = NotificationCompat.Builder(ctx, if (adhan) Notify.CH_ADHAN else Notify.CH_REMIND)
            .setSmallIcon(R.drawable.ic_stat_azkar)
            .setColor(Notify.GOLD)
            .setContentTitle(it.title)
            .setContentText(it.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(it.body))
            .setContentIntent(pi)
            .setAutoCancel(true)
            .setCategory(if (adhan) NotificationCompat.CATEGORY_ALARM else NotificationCompat.CATEGORY_REMINDER)
            .setTimeoutAfter(if (adhan) 3 * 3600_000L else 0L)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setWhen(it.t)
            .setShowWhen(true)
            .build()
        try {
            NotificationManagerCompat.from(ctx).notify("azkar-" + it.k, 1, n)
        } catch (e: SecurityException) {
            Log.w(TAG, "notify: $e")
        }
    }

    private fun pending(ctx: Context): PendingIntent = PendingIntent.getBroadcast(
        ctx, 0, Intent(ctx, ReminderReceiver::class.java).setAction(ACTION_FIRE),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
}

class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == Reminders.ACTION_FIRE) Reminders.fire(ctx)
    }
}

/** after a restart, an update or a change of clock or time zone, the next reminder's alarm is set again */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        Reminders.schedule(ctx)
        Widgets.refresh(ctx)
        Follow.register(ctx)                               // Android forgets location requests at a restart
    }
}

object Notify {
    const val CH_ADHAN = "adhan"
    const val CH_REMIND = "reminders"
    const val CH_LISTEN = "listening"
    val GOLD = Color.rgb(217, 181, 106)

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannels(listOf(
            NotificationChannel(CH_ADHAN, ctx.getString(R.string.ch_adhan), NotificationManager.IMPORTANCE_HIGH).apply {
                description = ctx.getString(R.string.ch_adhan_desc)
            },
            NotificationChannel(CH_REMIND, ctx.getString(R.string.ch_reminders), NotificationManager.IMPORTANCE_HIGH).apply {
                description = ctx.getString(R.string.ch_reminders_desc)
            },
            NotificationChannel(CH_LISTEN, ctx.getString(R.string.ch_listening), NotificationManager.IMPORTANCE_LOW).apply {
                description = ctx.getString(R.string.ch_listening_desc)
                setShowBadge(false)
            },
        ))
    }
}
