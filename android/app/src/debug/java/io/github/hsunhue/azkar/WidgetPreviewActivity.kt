package io.github.hsunhue.azkar

import android.app.Activity
import android.graphics.Color
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.RemoteViews
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONObject
import java.io.File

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
        val now = intent.getLongExtra("now", 0L).takeIf { it > 0 } ?: System.currentTimeMillis()   // a set time, for checks
        val room = resources.configuration.screenWidthDp - 28       // as wide as asked, or as the screen allows
        val report = StringBuilder()
        fun shown(v: View, out: MutableList<String>) {
            if (v.visibility != View.VISIBLE) return
            if (v is TextView && v.text.isNotBlank()) out.add(v.text.toString())
            if (v is ViewGroup) for (i in 0 until v.childCount) shown(v.getChildAt(i), out)
        }
        fun add(label: String, rv: RemoteViews, w: Int, h: Int) {
            col.addView(TextView(this).apply { text = label; setTextColor(Color.WHITE); textSize = 11f })
            val box = FrameLayout(this)
            col.addView(box, LinearLayout.LayoutParams((minOf(w, room) * dp).toInt(), (h * dp).toInt()).apply { bottomMargin = (12 * dp).toInt() })
            try {
                val v = rv.apply(this, box)
                box.addView(v)
                val texts = mutableListOf<String>()
                shown(v, texts)
                report.append("OK $label: ${texts.joinToString(" | ")}\n")
            } catch (e: Exception) {
                box.addView(TextView(this).apply { text = "FAILED: $e"; setTextColor(Color.RED) })
                report.append("FAILED $label: $e\n")
            }
        }
        add("Prayer times · 4×3", Widgets.prayerViews(this, d, now, Widgets.XL), 320, 250)
        add("Prayer times · 4×2", Widgets.prayerViews(this, d, now, Widgets.LARGE), 320, 140)
        add("Prayer times · 2×1", Widgets.prayerViews(this, d, now, Widgets.SMALL), 160, 80)
        add("Today's adhkār · 4×1", Widgets.adhkarViews(this, d, now, true), 320, 80)
        add("Today's adhkār · 2×1", Widgets.adhkarViews(this, d, now, false), 160, 80)
        add("Before the app has run once", Widgets.prayerViews(this, null, now, Widgets.LARGE), 320, 140)
        setContentView(ScrollView(this).apply { addView(col) })
        File(filesDir, "widget_preview.txt").writeText(report.toString())
    }
}
