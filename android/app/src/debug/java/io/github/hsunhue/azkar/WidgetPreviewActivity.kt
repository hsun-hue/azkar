package io.github.hsunhue.azkar

import android.app.Activity
import android.graphics.Color
import android.graphics.Rect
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
        val drawn = mutableListOf<Pair<String, View>>()
        fun add(label: String, rv: RemoteViews, w: Int, h: Float) {
            col.addView(TextView(this).apply { text = label; setTextColor(Color.WHITE); textSize = 11f })
            val box = FrameLayout(this)
            col.addView(box, LinearLayout.LayoutParams((minOf(w, room) * dp).toInt(), (h * dp).toInt()).apply { bottomMargin = (12 * dp).toInt() })
            try {
                val v = rv.apply(this, box)
                box.addView(v)
                drawn.add(label to v)
                val texts = mutableListOf<String>()
                shown(v, texts)
                report.append("OK $label: ${texts.joinToString(" | ")}\n")
            } catch (e: Exception) {
                box.addView(TextView(this).apply { text = "FAILED: $e"; setTextColor(Color.RED) })
                report.append("FAILED $label: $e\n")
            }
        }
        val need = Widgets.minHeights(this)
        add("Prayer times · 4×3", Widgets.prayerViews(this, d, now, Widgets.XL), 320, 250f)
        add("Prayer times · 4×2", Widgets.prayerViews(this, d, now, Widgets.LARGE), 320, 140f)
        add("Prayer times · 2×1", Widgets.prayerViews(this, d, now, Widgets.SMALL), 160, 80f)
        add("Today's adhkār · 4×1", Widgets.adhkarViews(this, d, now, true), 320, 80f)
        add("Today's adhkār · 2×1", Widgets.adhkarViews(this, d, now, false), 160, 80f)
        add("Before the app has run once", Widgets.prayerViews(this, null, now, Widgets.LARGE), 320, 140f)
        // the smallest each larger layout is shown at (the heights the widget itself goes by)
        add("Prayer times · 4×3, the smallest it is shown", Widgets.prayerViews(this, d, now, Widgets.XL), 320, need[1])
        add("Prayer times · 4×2, the smallest it is shown", Widgets.prayerViews(this, d, now, Widgets.LARGE), 320, need[0])
        setContentView(ScrollView(this).apply { addView(col) })
        report.append("SIZES large ${"%.1f".format(need[0])} dp, four by three ${"%.1f".format(need[1])} dp, text scale ${resources.configuration.fontScale}\n")
        // once laid out: anything cut off (shorter than its text, or past the widget's edge) or shortened with "…"
        col.viewTreeObserver.addOnGlobalLayoutListener(object : android.view.ViewTreeObserver.OnGlobalLayoutListener {
            override fun onGlobalLayout() {
                col.viewTreeObserver.removeOnGlobalLayoutListener(this)
                for ((label, root) in drawn) {
                    val cut = mutableListOf<String>()
                    val short = mutableListOf<String>()
                    fun walk(v: View) {
                        if (v.visibility != View.VISIBLE) return
                        val name = if (v.id != View.NO_ID) runCatching { resources.getResourceEntryName(v.id) }.getOrDefault("?") else "?"
                        if (v is TextView && v.text.isNotEmpty()) {
                            val fm = v.paint.fontMetricsInt
                            val want = (if (v.includeFontPadding) fm.bottom - fm.top else fm.descent - fm.ascent) + v.paddingTop + v.paddingBottom
                            val r = Rect(0, 0, v.width, v.height)
                            root.let { (it as? ViewGroup)?.offsetDescendantRectToMyCoords(v, r) }
                            if (v.height + 1 < want) cut.add("$name ${v.height}<$want")
                            else if (r.bottom > root.height + 1 || r.right > root.width + 1) cut.add("$name past the edge")
                            val l = v.layout
                            if (l != null && l.lineCount > 0 && l.getEllipsisCount(0) > 0) short.add(name)
                        }
                        if (v is ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i))
                    }
                    walk(root)
                    if (cut.isNotEmpty()) report.append("CUT $label: ${cut.joinToString(", ")}\n")
                    if (short.isNotEmpty()) report.append("SHORTENED $label: ${short.joinToString(", ")}\n")
                }
                File(filesDir, "widget_preview.txt").writeText(report.toString())
            }
        })
    }
}
