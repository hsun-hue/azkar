package io.github.hsunhue.azkar

import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/**
 * Runs while a session listens: Android lets an app use the microphone with the screen off only from a foreground
 * service (with its notification), and the wake lock keeps the phone's processor going for the listener.
 */
class ListenService : Service() {
    private var wake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        Notify.channels(this)
        base = Base(
            intent?.getStringExtra("title").orEmpty().ifBlank { getString(R.string.listening) },
            intent?.getStringExtra("text").orEmpty(),
            intent?.getStringExtra("stop").orEmpty().ifBlank { getString(R.string.stop) })
        live = null
        val n = build(this)
        try {
            val type = if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
            ServiceCompat.startForeground(this, ID, n, type)
            running = true
        } catch (e: Exception) {
            Log.w(TAG, "can't keep listening with the screen off: $e")
            stopSelf()
            return START_NOT_STICKY
        }
        if (wake == null) {
            wake = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "azkar:listening")
                .apply {
                    setReferenceCounted(false)
                    acquire(3 * 3600 * 1000L)
                }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        running = false
        live = null
        wake?.let { if (it.isHeld) it.release() }
        wake = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "AzkarListen"
        private const val ID = 7

        private data class Base(val title: String, val text: String, val stop: String)
        private data class Live(val title: String, val text: String, val chip: String, val done: Int, val total: Int)
        private var base: Base? = null
        private var live: Live? = null
        @Volatile private var running = false

        /** the listening notification: the dhikr being recited and how far the session has come. On Android 16 and
         *  later it asks to be a live update (on the lock screen and as a chip in the status bar, e.g. "7/33"). */
        private fun build(ctx: Context): android.app.Notification {
            val b = base ?: Base(ctx.getString(R.string.listening), "", ctx.getString(R.string.stop))
            val l = live
            val flagsPi = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
            val open = PendingIntent.getActivity(ctx, 10,
                Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), flagsPi)
            val halt = PendingIntent.getActivity(ctx, 11,
                Intent(ctx, MainActivity::class.java).setAction(MainActivity.ACTION_STOP_LISTENING)
                    .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), flagsPi)
            val title = l?.title ?: b.title
            val text = l?.text ?: b.text
            if (Build.VERSION.SDK_INT >= 36) try {
                val nb = android.app.Notification.Builder(ctx, Notify.CH_LISTEN)
                    .setSmallIcon(R.drawable.ic_stat_azkar)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setContentIntent(open)
                    .addAction(android.app.Notification.Action.Builder(null, b.stop, halt).build())
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setCategory(android.app.Notification.CATEGORY_PROGRESS)
                    .setForegroundServiceBehavior(android.app.Notification.FOREGROUND_SERVICE_IMMEDIATE)
                    .addExtras(android.os.Bundle().apply { putBoolean("android.requestPromotedOngoing", true) })   // a live update
                if (l != null && l.total > 0) {
                    val max = l.total * 100
                    nb.setStyle(android.app.Notification.ProgressStyle()
                        .setStyledByProgress(true)
                        .setProgressSegments(listOf(android.app.Notification.ProgressStyle.Segment(max).setColor(Notify.GOLD)))
                        .setProgress(minOf(max, l.done)))
                    if (l.chip.isNotBlank()) nb.setShortCriticalText(l.chip)
                }
                return nb.build()
            } catch (e: Throwable) {
                Log.w(TAG, "live update: $e")
            }
            val nc = NotificationCompat.Builder(ctx, Notify.CH_LISTEN)
                .setSmallIcon(R.drawable.ic_stat_azkar)
                .setColor(Notify.GOLD)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(open)
                .addAction(0, b.stop, halt)
                .setOngoing(true)
                .setSilent(true)
                .setOnlyAlertOnce(true)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            if (l != null && l.total > 0) nc.setProgress(l.total * 100, minOf(l.total * 100, l.done), false)
            return nc.build()
        }

        /** done is in hundredths of a dhikr (finished adhkār × 100 + the share of the current one) */
        fun progress(ctx: Context, title: String, text: String, chip: String, done: Int, total: Int) {
            if (!running) return
            live = Live(title, text, chip, done, total)
            try {
                ctx.getSystemService(android.app.NotificationManager::class.java)?.notify(ID, build(ctx))
            } catch (e: Exception) {
                Log.w(TAG, "progress: $e")
            }
        }

        fun lastShown(): String = live?.let { "${it.title} | ${it.text} | ${it.chip} | ${it.done}/${it.total * 100}" } ?: ""

        fun start(ctx: Context, title: String, text: String, stop: String) {
            try {
                ContextCompat.startForegroundService(ctx, Intent(ctx, ListenService::class.java)
                    .putExtra("title", title).putExtra("text", text).putExtra("stop", stop))
            } catch (e: Exception) {
                Log.w(TAG, "listen service: $e")
            }
        }

        fun stop(ctx: Context) {
            ctx.stopService(Intent(ctx, ListenService::class.java))
        }
    }
}
