package io.github.hsunhue.azkar

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Address
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.location.LocationRequest
import android.os.Build
import android.os.CancellationSignal
import android.util.Log
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.DateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.round

/**
 * The place the prayer times are for, kept by the phone as well as by the page, so that it can follow the owner
 * (Settings → Place → Follow my location): when he has moved some kilometres, the phone takes the new place, works
 * out the times itself (PrayerTimes) and redraws the widgets and resets the prayer notifications at once, with the
 * app closed; the page takes the new place when it next opens. Positions are rough (towers and Wi-Fi, or what the
 * phone already knows for other apps): enough for prayer times, little battery. Nothing leaves the phone; the place
 * is named from the page's own list of cities, never looked up anywhere.
 */
object Place {
    private const val TAG = "AzkarPlace"
    private const val KEY = "place"
    const val MOVED_KM = 5.0                               // closer than this, the times differ by seconds

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("azkar", Context.MODE_PRIVATE)

    /** {"place", "lat", "lng", "fajr_angle", "isha_angle", "asr_factor", "t", "auto"} or null before the page has set one */
    fun get(ctx: Context): JSONObject? = try {
        prefs(ctx).getString(KEY, null)?.let { JSONObject(it) }
    } catch (_: Exception) {
        null
    }

    /** the page's place and method, whenever they change there */
    @Synchronized
    fun setFromPage(ctx: Context, json: String) {
        try {
            val o = JSONObject(json)
            if (!o.has("lat") || !o.has("lng")) return
            val cur = get(ctx)
            o.put("t", cur?.optLong("t") ?: System.currentTimeMillis())
            if (cur != null && cur.optBoolean("auto") && same(cur, o)) o.put("auto", true)
            prefs(ctx).edit().putString(KEY, o.toString()).apply()
        } catch (e: Exception) {
            Log.w(TAG, "from page: $e")
        }
    }

    private fun same(a: JSONObject, b: JSONObject) =
        Math.abs(a.optDouble("lat") - b.optDouble("lat")) < 1e-4 && Math.abs(a.optDouble("lng") - b.optDouble("lng")) < 1e-4

    // ---------------------------------------------------------------- the page's cities, to name a place
    private class City(val en: String, val ar: String, val cc: String, val lat: Double, val lng: Double)
    private var cities: List<City>? = null
    private var methods: JSONObject? = null
    private var hanafi: Set<String> = emptySet()

    private fun table(ctx: Context) {
        if (cities != null) return
        try {
            val o = JSONObject(ctx.assets.open("www/places.json").bufferedReader().use { it.readText() })
            val a = o.getJSONArray("cities")
            cities = (0 until a.length()).map { i ->
                val c = a.getJSONArray(i)
                City(c.getString(0), c.getString(1), c.getString(2), c.getDouble(3), c.getDouble(4))
            }
            methods = o.getJSONObject("method")
            hanafi = o.getJSONArray("hanafi").let { h -> (0 until h.length()).map { h.getString(it) }.toSet() }
        } catch (e: Exception) {
            Log.w(TAG, "cities: $e")
            cities = emptyList()
        }
    }

    private fun nearest(ctx: Context, lat: Double, lng: Double): Pair<City, Double>? {
        table(ctx)
        return cities!!.map { it to PrayerTimes.km(lat, lng, it.lat, it.lng) }.minByOrNull { it.second }
    }

    // ---------------------------------------------------------------- a position from the phone
    /** a new position: if far enough from the kept place, it becomes the place, and the times follow */
    @Synchronized
    fun onLocation(ctx: Context, lat: Double, lng: Double, why: String) {
        if (!Follow.on(ctx)) return
        val cur = get(ctx) ?: return                        // the page hasn't set a place yet (first run)
        val away = PrayerTimes.km(cur.optDouble("lat"), cur.optDouble("lng"), lat, lng)
        val ar = edition(ctx) == "ar"
        if (away < MOVED_KM) {
            prefs(ctx).edit().putLong("placeSeen", System.currentTimeMillis()).apply()
            // still here, but named by the app's short city list (an older version): name the town properly
            if (cur.optBoolean("auto") && !cur.optBoolean("named")) nameLater(ctx, cur.optLong("t"), cur.optDouble("lat"), cur.optDouble("lng"), ar)
            return
        }
        val n = nearest(ctx, lat, lng)
        val was = nearest(ctx, cur.optDouble("lat"), cur.optDouble("lng"))
        val o = JSONObject(cur.toString())
        o.put("place", if (n != null && n.second < 60) (if (ar) n.first.ar else n.first.en) else if (ar) "موقعي" else "My location")
        o.put("lat", round(lat * 1e4) / 1e4).put("lng", round(lng * 1e4) / 1e4)
        // in another country, that country's usual method (as the page does when asked to use the location)
        if (n != null && n.second < 500 && (was == null || was.first.cc != n.first.cc)) {
            val pair = methods?.optString(n.first.cc, "18/17") ?: "18/17"
            val (fa, ia) = pair.split("/").map { it.toDouble() }
            o.put("fajr_angle", fa).put("isha_angle", ia).put("asr_factor", if (n.first.cc in hanafi) 2 else 1)
        }
        o.put("t", System.currentTimeMillis()).put("auto", true).remove("named")
        prefs(ctx).edit().putString(KEY, o.toString()).putLong("placeSeen", System.currentTimeMillis()).apply()
        Log.i(TAG, "moved ${"%.1f".format(away)} km ($why): now ${o.optString("place")} ${o.optDouble("lat")},${o.optDouble("lng")}")
        Widgets.recompute(ctx, o)
        Reminders.recompute(ctx, o)
        changed?.invoke()
        nameLater(ctx, o.optLong("t"), lat, lng, ar)
    }

    // ---------------------------------------------------------------- the town's own name
    private val townCache = ConcurrentHashMap<String, String>()

    /** the town or city at lat/lng as Android's place lookup names it (e.g. Sandy Springs, Alpharetta) — in Arabic for
     *  the Arabic edition — or null where the phone has no lookup or no answer comes (offline). It waits for the answer:
     *  never call it on the main thread. */
    fun town(ctx: Context, lat: Double, lng: Double, ar: Boolean): String? {
        if (!Geocoder.isPresent()) return null
        val key = String.format(Locale.US, "%.3f,%.3f,%s", lat, lng, if (ar) "ar" else "en")
        townCache[key]?.let { return it }
        val loc = if (ar) Locale("ar") else Locale.getDefault().takeIf { it.language != "ar" } ?: Locale.US
        val g = Geocoder(ctx, loc)
        val list: List<Address>? = try {
            if (Build.VERSION.SDK_INT >= 33) {
                val q = ArrayBlockingQueue<List<Address>>(1)
                g.getFromLocation(lat, lng, 1, object : Geocoder.GeocodeListener {
                    override fun onGeocode(addresses: MutableList<Address>) { q.offer(addresses) }
                    override fun onError(errorMessage: String?) { q.offer(emptyList()) }
                })
                q.poll(8, TimeUnit.SECONDS)
            } else @Suppress("DEPRECATION") g.getFromLocation(lat, lng, 1)
        } catch (e: Exception) {
            Log.w(TAG, "town: $e")
            null
        }
        val a = list?.firstOrNull() ?: return null
        val name = listOf(a.locality, a.subLocality, a.subAdminArea, a.adminArea).firstOrNull { !it.isNullOrBlank() } ?: return null
        townCache[key] = name
        return name
    }

    /** name the kept place by its town, once the answer comes (unless the place has changed again meanwhile) */
    private fun nameLater(ctx: Context, savedAt: Long, lat: Double, lng: Double, ar: Boolean) {
        Thread {
            val name = town(ctx, lat, lng, ar) ?: return@Thread
            val now: JSONObject
            synchronized(this) {
                now = get(ctx) ?: return@Thread
                if (now.optLong("t") != savedAt || !now.optBoolean("auto")) return@Thread
                if (now.optString("place") == name && now.optBoolean("named")) return@Thread
                now.put("place", name).put("named", true)
                prefs(ctx).edit().putString(KEY, now.toString()).apply()
            }
            Log.i(TAG, "named the place: $name")
            Widgets.recompute(ctx, now)
            Reminders.recompute(ctx, now)
            changed?.invoke()
        }.apply { name = "AzkarTown" }.start()
    }

    /** following stopped: the kept place is the page's own again */
    @Synchronized
    fun settle(ctx: Context) {
        val cur = get(ctx) ?: return
        if (cur.optBoolean("auto")) prefs(ctx).edit().putString(KEY, cur.put("auto", false).toString()).apply()
    }

    /** the page, while it is open, is told the place changed (it takes it at once) */
    @Volatile var changed: (() -> Unit)? = null

    fun edition(ctx: Context): String = prefs(ctx).getString("edition", null) ?: if (Locale.getDefault().language == "ar") "ar" else "en"

    // ---------------------------------------------------------------- the times for a place, worked out here
    /** fajr … ʿishāʾ (epoch ms) on the local date of `day` (yyyy-MM-dd) for the place */
    fun times(day: String, p: JSONObject): LongArray {
        val (y, m, d) = day.split("-").map { it.toInt() }
        val tz = TimeZone.getDefault()
        return PrayerTimes.compute(y, m, d, p.optDouble("lat"), p.optDouble("lng"), p.optDouble("fajr_angle", 15.0),
            p.optDouble("isha_angle", 17.0), p.optDouble("asr_factor", 1.0), tz, ramadan(y, m, d, tz))
    }

    /** Ramaḍān by Umm al-Qura (ʿIshāʾ 30 minutes later there, as the page does) */
    private fun ramadan(y: Int, m: Int, d: Int, tz: TimeZone): Boolean = try {
        val cal = android.icu.util.IslamicCalendar(android.icu.util.TimeZone.getTimeZone(tz.id))
        cal.calculationType = android.icu.util.IslamicCalendar.CalculationType.ISLAMIC_UMALQURA
        val noon = Calendar.getInstance(tz).apply { clear(); set(y, m - 1, d, 12, 0, 0) }
        cal.timeInMillis = noon.timeInMillis
        cal.get(android.icu.util.Calendar.MONTH) == android.icu.util.IslamicCalendar.RAMADAN
    } catch (_: Throwable) {
        false
    }

    /** a time as the page shows it ("5:28 PM") */
    fun clock(t: Long): String = DateFormat.getTimeInstance(DateFormat.SHORT, Locale.getDefault()).format(Date(t)).replace(' ', ' ')
}

/**
 * Following the owner's location: on or off (Settings → Place), the permissions it has, and Android's updates. The
 * phone hands over the positions it works out anyway for other apps (no cost), and a rough one of its own every
 * half hour or so, and only after moving some kilometres (low power: towers and Wi-Fi). With "Allow all the time"
 * these come with the app closed; otherwise whenever it opens.
 */
object Follow {
    private const val TAG = "AzkarPlace"
    const val ACTION = "io.github.hsunhue.azkar.LOCATION"

    private fun prefs(ctx: Context) = ctx.getSharedPreferences("azkar", Context.MODE_PRIVATE)

    fun on(ctx: Context) = prefs(ctx).getBoolean("follow", false)

    fun set(ctx: Context, on: Boolean) {
        prefs(ctx).edit().putBoolean("follow", on).apply()
        if (on) register(ctx) else {
            unregister(ctx)
            Place.settle(ctx)                               // the place stays where it is, no longer the phone's to move
        }
    }

    private fun has(ctx: Context, p: String) = ContextCompat.checkSelfPermission(ctx, p) == PackageManager.PERMISSION_GRANTED

    /** "none", "while" (only while the app is open) or "always" */
    fun permission(ctx: Context): String = when {
        !has(ctx, Manifest.permission.ACCESS_COARSE_LOCATION) && !has(ctx, Manifest.permission.ACCESS_FINE_LOCATION) -> "none"
        Build.VERSION.SDK_INT < 29 || has(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) -> "always"
        else -> "while"
    }

    fun status(ctx: Context): String = JSONObject()
        .put("on", on(ctx)).put("perm", permission(ctx))
        .put("place", Place.get(ctx) ?: JSONObject.NULL)
        .put("seen", prefs(ctx).getLong("placeSeen", 0L)).toString()

    private fun pending(ctx: Context, code: Int) = PendingIntent.getBroadcast(
        ctx, 400 + code, Intent(ctx, LocationReceiver::class.java).setAction(ACTION),
        PendingIntent.FLAG_MUTABLE or PendingIntent.FLAG_UPDATE_CURRENT    // the location goes into it
    )

    @SuppressLint("MissingPermission")
    fun register(ctx: Context) {
        if (!on(ctx) || permission(ctx) == "none") return
        val lm = ctx.getSystemService(LocationManager::class.java) ?: return
        try {
            lm.requestLocationUpdates(LocationManager.PASSIVE_PROVIDER, 10 * 60_000L, 3000f, pending(ctx, 0))
        } catch (e: Exception) {
            Log.w(TAG, "passive: $e")
        }
        try {
            if (Build.VERSION.SDK_INT >= 31 && lm.hasProvider(LocationManager.FUSED_PROVIDER)) {
                val req = LocationRequest.Builder(30 * 60_000L).setQuality(LocationRequest.QUALITY_LOW_POWER)
                    .setMinUpdateDistanceMeters(3000f).setMinUpdateIntervalMillis(10 * 60_000L).build()
                lm.requestLocationUpdates(LocationManager.FUSED_PROVIDER, req, pending(ctx, 1))
            } else if (lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 30 * 60_000L, 3000f, pending(ctx, 1))
            }
        } catch (e: Exception) {
            Log.w(TAG, "updates: $e")
        }
    }

    fun unregister(ctx: Context) {
        val lm = ctx.getSystemService(LocationManager::class.java) ?: return
        for (c in 0..1) try { lm.removeUpdates(pending(ctx, c)) } catch (_: Exception) {}
    }

    /** the app is open: where the phone is now (what it last knew at once, then a fresh rough fix) */
    @SuppressLint("MissingPermission")
    fun check(ctx: Context) {
        if (!on(ctx) || permission(ctx) == "none") return
        register(ctx)
        val lm = ctx.getSystemService(LocationManager::class.java) ?: return
        val app = ctx.applicationContext
        try {
            val known = listOf(LocationManager.FUSED_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.PASSIVE_PROVIDER)
                .filter { Build.VERSION.SDK_INT >= 31 || it != LocationManager.FUSED_PROVIDER }
                .mapNotNull { p -> try { lm.getLastKnownLocation(p) } catch (_: Exception) { null } }
                .maxByOrNull { it.time }
            if (known != null && System.currentTimeMillis() - known.time < 6 * 3600_000L) Place.onLocation(app, known.latitude, known.longitude, "last known")
            if (Build.VERSION.SDK_INT >= 30) {
                val p = when {
                    Build.VERSION.SDK_INT >= 31 && lm.hasProvider(LocationManager.FUSED_PROVIDER) -> LocationManager.FUSED_PROVIDER
                    lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER) -> LocationManager.NETWORK_PROVIDER
                    else -> null
                }
                if (p != null) lm.getCurrentLocation(p, CancellationSignal(), ctx.mainExecutor) { loc: Location? ->
                    if (loc != null) Thread { Place.onLocation(app, loc.latitude, loc.longitude, "now") }.start()
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "check: $e")
        }
    }
}

class LocationReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action != Follow.ACTION) return
        @Suppress("DEPRECATION")
        val loc: Location? = intent.getParcelableExtra(LocationManager.KEY_LOCATION_CHANGED)
        if (loc == null) return
        val r = goAsync()
        Thread {
            try { Place.onLocation(ctx.applicationContext, loc.latitude, loc.longitude, "update") } finally { r.finish() }
        }.start()
    }
}
