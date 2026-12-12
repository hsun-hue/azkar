package io.github.hsunhue.azkar

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * A Quick Settings tile: one swipe down and a tap opens the adhkār for now (morning from Fajr, evening from ʿAṣr,
 * before sleep from ʿIshāʾ — or a prayer's own adhkār if they are due), with its name under the tile.
 */
class AdhkarTile : TileService() {
    override fun onStartListening() {
        super.onStartListening()
        val t = qsTile ?: return
        t.label = getString(R.string.tile_label)
        if (Build.VERSION.SDK_INT >= 29) t.subtitle = getString(when (period()) {
            "morning" -> R.string.tile_morning
            "evening" -> R.string.tile_evening
            else -> R.string.tile_sleep
        })
        t.state = Tile.STATE_INACTIVE
        t.updateTile()
        warm()
    }

    /** while the shade is open, have Android load its web engine, so a tap opens the app sooner */
    private fun warm() {
        if (warmed) return
        warmed = true
        try {
            android.webkit.WebSettings.getDefaultUserAgent(applicationContext)
        } catch (e: Throwable) {
            Log.w("AzkarTile", "warm: $e")
        }
    }

    companion object {
        @Volatile private var warmed = false
    }

    private fun period(): String = try {
        val p = Place.get(this) ?: return "morning"
        val now = System.currentTimeMillis()
        val t = Place.times(SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(now)), p)   // fajr … ʿishāʾ
        if (now >= t[0] && now < t[3]) "morning" else if (now >= t[3] && now < t[5]) "evening" else "sleep"
    } catch (e: Exception) {
        "morning"
    }

    override fun onClick() {
        super.onClick()
        val i = Intent(this, MainActivity::class.java).putExtra(MainActivity.EXTRA_GO, "now")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        try {
            if (Build.VERSION.SDK_INT >= 34)
                startActivityAndCollapse(PendingIntent.getActivity(this, 300, i, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            else @Suppress("DEPRECATION") startActivityAndCollapse(i)
        } catch (e: Exception) {
            Log.w("AzkarTile", "open: $e")
        }
    }
}
