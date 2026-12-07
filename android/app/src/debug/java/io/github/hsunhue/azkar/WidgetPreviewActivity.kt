package io.github.hsunhue.azkar

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.RemoteViews
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject

/** Test builds only: draws every widget the way a home screen would (RemoteViews.apply), for the emulator checks. */
class WidgetPreviewActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val dp = resources.displayMetrics.density
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding((14 * dp).toInt(), (44 * dp).toInt(), (14 * dp).toInt(), (14 * dp).toInt())
            setBackgroundColor(Color.rgb(44, 58, 86))
        }
        val d = getSharedPreferences("azkar", MODE_PRIVATE).getString("widget", null)?.let { JSONObject(it) }
        val now = System.currentTimeMillis()
        fun add(label: String, rv: RemoteViews, w: Int, h: Int) {
            col.addView(TextView(this).apply { text = label; setTextColor(Color.WHITE); textSize = 11f })
            val box = FrameLayout(this)
            col.addView(box, LinearLayout.LayoutParams((w * dp).toInt(), (h * dp).toInt()).apply { bottomMargin = (12 * dp).toInt() })
            try {
                box.addView(rv.apply(this, box))
            } catch (e: Exception) {
                box.addView(TextView(this).apply { text = "FAILED: $e"; setTextColor(Color.RED) })
            }
        }
        add("Prayer times · 4×2", Widgets.prayerViews(this, d, now, true), 320, 140)
        add("Prayer times · 2×1", Widgets.prayerViews(this, d, now, false), 160, 62)
        add("Today's adhkār · 4×1", Widgets.adhkarViews(this, d, now, true), 320, 64)
        add("Today's adhkār · 2×1", Widgets.adhkarViews(this, d, now, false), 160, 62)
        add("Before the app has run once", Widgets.prayerViews(this, null, now, true), 320, 140)
        setContentView(ScrollView(this).apply { addView(col) })
    }
}
