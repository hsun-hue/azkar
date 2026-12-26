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
    private val geo = sm?.getDefaultSensor(Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR)
    // the magnetometer's raw feed with the phone's own estimate of its bias: used when the ordinary feed is silent
    private val raw = sm?.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD_UNCALIBRATED)
    private var lastField = 0L
    // what has been heard from each sensor since the compass was last started (shown when no heading comes)
    private val heard = IntArray(5)                 // rotation, geomagnetic rotation, accelerometer, magnetometer, raw magnetometer
    private val registered = BooleanArray(5)
    private var lastRotation = 0L
    private var lastGeo = 0L
    private var sent = 0
    private var flat = 0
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
    val available: Boolean get() = rotation != null || geo != null || ((magnet != null || raw != null) && accel != null)

    /** for the Qibla screen when no heading comes: which sensors the phone has, which answered, and how often */
    fun diag(): String {
        fun one(x: Sensor?, i: Int) = if (x == null) "none" else "${if (registered[i]) "on" else "refused"} ${heard[i]}"
        return "rotation ${one(rotation, 0)} · geomagnetic ${one(geo, 1)} · accelerometer ${one(accel, 2)} · magnetometer ${one(magnet, 3)} · raw ${one(raw, 4)} · " +
            "headings $sent · too steep $flat · ${if (running) "running" else if (wanted) "waiting" else "stopped"}"
    }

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
        heard.fill(0); sent = 0; flat = 0; lastRotation = 0; lastGeo = 0; lastField = 0
        // every way of telling the heading is listened to; the best one that answers is used (the rotation sensor,
        // else the geomagnetic one, else gravity with the magnetometer). The magnetometer also says if it needs calibrating.
        for ((i, x) in listOf(rotation, geo, accel, magnet, raw).withIndex())
            registered[i] = x != null && try { sm.registerListener(this, x, SensorManager.SENSOR_DELAY_GAME) } catch (_: Exception) { false }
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
        val t = SystemClock.uptimeMillis()
        when (e.sensor.type) {
            Sensor.TYPE_ROTATION_VECTOR -> {
                heard[0]++
                if (!matrixOf(e.values)) return
                lastRotation = t
            }
            Sensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR -> {
                heard[1]++
                if (t - lastRotation < 1000 || !matrixOf(e.values)) return
                lastGeo = t
            }
            Sensor.TYPE_ACCELEROMETER -> {
                heard[2]++
                gravity = e.values.clone()
                if (t - lastRotation < 1000 || t - lastGeo < 1000 || !fromGravityAndField()) return
            }
            Sensor.TYPE_MAGNETIC_FIELD -> {
                heard[3]++
                calibration = e.accuracy
                field = e.values.clone()
                lastField = t
                if (t - lastRotation < 1000 || t - lastGeo < 1000 || !fromGravityAndField()) return
            }
            Sensor.TYPE_MAGNETIC_FIELD_UNCALIBRATED -> {
                heard[4]++
                if (t - lastField < 1000 || e.values.size < 6) return        // the ordinary feed is answering: not needed
                field = floatArrayOf(e.values[0] - e.values[3], e.values[1] - e.values[4], e.values[2] - e.values[5])
                if (t - lastRotation < 1000 || t - lastGeo < 1000 || !fromGravityAndField()) return
            }
            else -> return
        }
        // r turns the phone's axes into the world's (x east, y north, z up). The phone's top edge is column y, its
        // back is minus column z; their sum, laid flat, points where the phone points.
        val east = (r[1] - r[2]).toDouble()
        val north = (r[4] - r[5]).toDouble()
        val level = hypot(east, north)
        if (level < 0.2) { flat++; return }                         // lying face down, or on its side: no heading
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
        sent++
        var deg = Math.toDegrees(atan2(sx, cx)) + declination
        deg = ((deg % 360) + 360) % 360
        val tilt = if (level < 0.6) 1 else 0                        // held at an awkward angle: the page says so
        send("window.__azHeading && __azHeading(${"%.1f".format(java.util.Locale.ROOT, deg)}, $calibration, $tilt)")
    }

    private fun matrixOf(v: FloatArray): Boolean = try {
        SensorManager.getRotationMatrixFromVector(r, if (v.size > 4) v.copyOf(4) else v)   // (some phones add a fifth value)
        true
    } catch (_: Exception) {
        false
    }

    private fun fromGravityAndField(): Boolean {
        val g = gravity ?: return false
        val m = field ?: return false
        return SensorManager.getRotationMatrix(r, null, g, m)
    }
}
