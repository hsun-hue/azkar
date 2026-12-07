package io.github.hsunhue.azkar

import android.content.Context
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.SystemClock
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

/**
 * The phone's compass, for the Qibla screen: which way the phone points, measured from true north (the magnetic
 * reading corrected by the magnetic declination where you are), smoothed and handed to the page about 20 times a
 * second while that screen is open.
 *
 * "Which way the phone points" is the top edge when it lies flat and the back when it is held upright in front of
 * you; the sum of the two directions gives one steady heading through every angle in between.
 */
class Compass(ctx: Context, private val send: (String) -> Unit) : SensorEventListener {
    private val sm = ctx.getSystemService(Context.SENSOR_SERVICE) as SensorManager?
    private val rotation = sm?.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
    private val accel = sm?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val magnet = sm?.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD)
    private val r = FloatArray(9)
    private var gravity: FloatArray? = null
    private var field: FloatArray? = null
    private var declination = 0f
    private var sx = 0.0
    private var cx = 0.0
    private var primed = false
    private var calibration = SensorManager.SENSOR_STATUS_ACCURACY_HIGH
    private var wanted = false
    private var running = false
    private var lastSent = 0L

    /** a magnetometer, and something to tell which way is down */
    val available: Boolean get() = magnet != null && (rotation != null || accel != null)

    fun start(lat: Double, lng: Double) {
        declination = try {
            GeomagneticField(lat.toFloat(), lng.toFloat(), 0f, System.currentTimeMillis()).declination
        } catch (_: Exception) {
            0f
        }
        wanted = true
        resume()
    }

    fun stop() {
        wanted = false
        pause()
    }

    /** the app came back to the front: carry on if the Qibla screen is still open */
    fun resume() {
        if (!wanted || running || sm == null || !available) return
        running = true
        primed = false
        if (rotation != null) sm.registerListener(this, rotation, SensorManager.SENSOR_DELAY_GAME)
        else sm.registerListener(this, accel, SensorManager.SENSOR_DELAY_GAME)
        // its readings (when there is no rotation sensor) and, either way, whether it needs calibrating
        sm.registerListener(this, magnet, SensorManager.SENSOR_DELAY_GAME)
    }

    fun pause() {
        if (!running) return
        running = false
        sm?.unregisterListener(this)
    }

    override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) {
        if (sensor.type == Sensor.TYPE_MAGNETIC_FIELD) calibration = accuracy
    }

    override fun onSensorChanged(e: SensorEvent) {
        when (e.sensor.type) {
            Sensor.TYPE_ROTATION_VECTOR -> SensorManager.getRotationMatrixFromVector(r, e.values)
            Sensor.TYPE_ACCELEROMETER -> {
                gravity = e.values.clone()
                if (rotation != null || !fromGravityAndField()) return
            }
            Sensor.TYPE_MAGNETIC_FIELD -> {
                calibration = e.accuracy
                if (rotation != null) return
                field = e.values.clone()
                if (!fromGravityAndField()) return
            }
            else -> return
        }
        // r turns the phone's axes into the world's (x east, y north, z up). The phone's top edge is column y, its
        // back is minus column z; their sum, laid flat, points where the phone points.
        val east = (r[1] - r[2]).toDouble()
        val north = (r[4] - r[5]).toDouble()
        val level = hypot(east, north)
        if (level < 0.2) return                                     // lying face down, or on its side: no heading
        val a = atan2(east, north)
        if (!primed) {
            sx = sin(a); cx = cos(a); primed = true
        } else {
            sx += (sin(a) - sx) * 0.16
            cx += (cos(a) - cx) * 0.16
        }
        val now = SystemClock.uptimeMillis()
        if (now - lastSent < 50) return
        lastSent = now
        var deg = Math.toDegrees(atan2(sx, cx)) + declination
        deg = ((deg % 360) + 360) % 360
        val tilt = if (level < 0.6) 1 else 0                        // held at an awkward angle: the page says so
        send("window.__azHeading && __azHeading(${"%.1f".format(java.util.Locale.ROOT, deg)}, $calibration, $tilt)")
    }

    private fun fromGravityAndField(): Boolean {
        val g = gravity ?: return false
        val m = field ?: return false
        return SensorManager.getRotationMatrix(r, null, g, m)
    }
}
