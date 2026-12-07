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
        val title = intent?.getStringExtra("title").orEmpty().ifBlank { getString(R.string.listening) }
        val text = intent?.getStringExtra("text").orEmpty()
        val stop = intent?.getStringExtra("stop").orEmpty().ifBlank { getString(R.string.stop) }
        val flagsPi = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open = PendingIntent.getActivity(this, 10,
            Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), flagsPi)
        val halt = PendingIntent.getActivity(this, 11,
            Intent(this, MainActivity::class.java).setAction(MainActivity.ACTION_STOP_LISTENING)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), flagsPi)
        val n = NotificationCompat.Builder(this, Notify.CH_LISTEN)
            .setSmallIcon(R.drawable.ic_stat_azkar)
            .setColor(Notify.GOLD)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(open)
            .addAction(0, stop, halt)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
        try {
            val type = if (Build.VERSION.SDK_INT >= 30) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
            ServiceCompat.startForeground(this, ID, n, type)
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
        wake?.let { if (it.isHeld) it.release() }
        wake = null
        super.onDestroy()
    }

    companion object {
        private const val TAG = "AzkarListen"
        private const val ID = 7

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
