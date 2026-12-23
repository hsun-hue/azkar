package io.github.hsunhue.azkar

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.util.Log
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import java.util.Locale
import kotlin.math.max
import org.json.JSONObject

/**
 * The app: the same pages as the web app (bundled, offline), in a WebView, with the phone's own pieces added:
 * listening with the screen off, reminders set on the phone, vibration, files, sharing and the Back button.
 */
class MainActivity : ComponentActivity() {
    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val SITE = "https://hsun-hue.github.io/azkar/"
        const val ACTION_STOP_LISTENING = "io.github.hsunhue.azkar.STOP_LISTENING"
        const val EXTRA_GO = "go"
        const val EXTRA_TAB = "tab"
        private const val TAG = "Azkar"
    }

    lateinit var web: AzkarWebView
        private set
    lateinit var prefs: SharedPreferences
        private set
    private lateinit var root: FrameLayout
    private lateinit var loader: WebViewAssetLoader
    private var listening = false
    private var pendingMic: PermissionRequest? = null
    private var pendingGeo: GeolocationPermissions.Callback? = null
    private var pendingGeoOrigin: String? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var saveText: String? = null
    private var bg = Color.rgb(20, 18, 16)
    val compass by lazy { Compass(this) { js(it) } }

    private val micPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        pendingMic?.let { if (ok) it.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else it.deny() }
        pendingMic = null
    }
    // the phone's own listener: the microphone asked for, then the page told (it starts listening again if allowed)
    private val earMicPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        js("window.__azEarMic && __azEarMic($ok)")
    }
    private val earSink: (String) -> Unit = { s -> js("window.__azEar && __azEar($s)") }
    // following the location (Settings → Place): Android's own prompts ("while using the app", then "all the time"),
    // then the page told where things stand
    private val followPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { followDone() }
    private val alwaysPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { followDone() }
    private val placeChanged: () -> Unit = { js("window.__azPlace && __azPlace()") }
    private val geoPerm = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { res ->
        pendingGeo?.invoke(pendingGeoOrigin, res.values.any { it }, false)
        pendingGeo = null
        pendingGeoOrigin = null
    }
    private val notifPerm = registerForActivityResult(ActivityResultContracts.RequestPermission()) { _ ->
        js("window.__azPermDone && window.__azPermDone(${q(Bridge.notifState(this))})")
    }
    private val openDoc = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        fileCallback?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        fileCallback = null
    }
    private val createDoc = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        val text = saveText
        saveText = null
        if (uri != null && text != null) {
            val ok = try {
                contentResolver.openOutputStream(uri, "wt")?.use { it.write(text.toByteArray()) } != null
            } catch (e: Exception) {
                Log.w(TAG, "backup", e); false
            }
            val ar = edition() == "ar"
            val msg = if (ok) (if (ar) "حُفظت النسخة الاحتياطية" else "Backup saved")
            else (if (ar) "تعذّر حفظ النسخة الاحتياطية" else "Couldn't save the backup")
            js("window.toast && toast(${q(msg)})")
        }
    }

    // the listening sessions' recordings, saved as one zip wherever the owner picks (Drive, Downloads, …)
    private val createZip = registerForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        if (uri == null) return@registerForActivityResult
        Thread {
            val n = try { Recordings.zipTo(this, uri) } catch (e: Exception) { Log.w(TAG, "recordings", e); -1 }
            runOnUiThread { js("window.__azRecSaved && __azRecSaved($n)") }
        }.start()
    }

    fun saveRecordings() {
        val stamp = java.text.SimpleDateFormat("yyyy-MM-dd-HHmm", java.util.Locale.US).format(java.util.Date())
        try {
            createZip.launch("azkar-recordings-$stamp.zip")
        } catch (_: ActivityNotFoundException) {
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(SystemBarStyle.dark(Color.TRANSPARENT), SystemBarStyle.dark(Color.TRANSPARENT))
        super.onCreate(savedInstanceState)
        prefs = getSharedPreferences("azkar", MODE_PRIVATE)
        Notify.channels(this)
        Place.changed = placeChanged
        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true)

        root = FrameLayout(this)
        root.setBackgroundColor(bg)
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            v.setPadding(bars.left, bars.top, bars.right, max(bars.bottom, ime.bottom))
            WindowInsetsCompat.CONSUMED
        }

        val www = WwwHandler(this)
        loader = WebViewAssetLoader.Builder()
            .setDomain(HOST)
            .addPathHandler("/model/", ModelHandler(this, www))
            .addPathHandler("/", www)
            .build()
        makeWebView()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() = back()
        })

        ModelHandler.tidy(this)                       // before the page can ask for the model
        web.loadUrl(startUrl(goOf(intent), tabOf(intent)))
        Reminders.schedule(this)
        Widgets.refresh(this)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun makeWebView() {
        web = AzkarWebView(this)
        web.setBackgroundColor(bg)
        root.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            setGeolocationEnabled(true)
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            userAgentString = "$userAgentString AzkarAndroid/${BuildConfig.VERSION_NAME}"
        }
        // the page keeps its full priority while it listens with the screen off
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        web.webViewClient = Client()
        web.webChromeClient = Chrome()
        web.addJavascriptInterface(Bridge(this), "AzkarNative")
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
            loader.shouldInterceptRequest(request.url)

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val u = request.url
            if (u.host == HOST) return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, u))
            } catch (_: ActivityNotFoundException) {
            }
            return true
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            // the page's process was ended (memory): open the page again rather than close the app
            Log.w(TAG, "page process gone (crashed: ${detail.didCrash()}); reopening")
            if (listening) setListening(false, "", "", "")
            Hear.stop()
            keepScreenOn(false)
            root.removeView(view)
            view.destroy()
            makeWebView()
            web.loadUrl(startUrl(null))
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) {
            runOnUiThread {
                val audio = PermissionRequest.RESOURCE_AUDIO_CAPTURE
                if (request.origin.host != HOST || !request.resources.contains(audio)) {
                    request.deny()
                } else if (has(Manifest.permission.RECORD_AUDIO)) {
                    request.grant(arrayOf(audio))
                } else {
                    pendingMic?.deny()
                    pendingMic = request
                    micPerm.launch(Manifest.permission.RECORD_AUDIO)
                }
            }
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (pendingMic === request) pendingMic = null
        }

        override fun onGeolocationPermissionsShowPrompt(origin: String, callback: GeolocationPermissions.Callback) {
            if (has(Manifest.permission.ACCESS_COARSE_LOCATION) || has(Manifest.permission.ACCESS_FINE_LOCATION)) {
                callback.invoke(origin, true, false)
                return
            }
            pendingGeo = callback
            pendingGeoOrigin = origin
            geoPerm.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION))
        }

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: WebChromeClient.FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            return try {
                openDoc.launch(arrayOf("*/*"))
                true
            } catch (_: ActivityNotFoundException) {
                fileCallback = null
                false
            }
        }

        override fun onJsAlert(view: WebView, url: String, message: String, result: JsResult): Boolean {
            dialog(message, null, result, null, false)
            return true
        }

        override fun onJsConfirm(view: WebView, url: String, message: String, result: JsResult): Boolean {
            dialog(message, null, result, null, true)
            return true
        }

        override fun onJsPrompt(view: WebView, url: String, message: String, defaultValue: String?, result: JsPromptResult): Boolean {
            dialog(message, defaultValue ?: "", null, result, true)
            return true
        }

        override fun onConsoleMessage(m: ConsoleMessage): Boolean {
            val level = if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) Log.ERROR else Log.INFO
            Log.println(level, "AzkarPage", "${m.message()} (${m.sourceId()}:${m.lineNumber()})")
            return true
        }
    }

    // The phone's Back button: the page closes what is open or goes home; at home the app steps aside.
    private fun back() {
        web.evaluateJavascript("(function(){try{return !!(window.__azBack&&window.__azBack())}catch(e){return false}})()") { r ->
            if (r != "true") moveTaskToBack(true)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action == ACTION_STOP_LISTENING) {
            js("window.stopListening && stopListening()")
            return
        }
        goOf(intent)?.let { js("location.hash = '#go=$it'") }
        tabOf(intent)?.let { js("window.__azTab && window.__azTab('$it')") }
    }

    private fun goOf(i: Intent?): String? = i?.getStringExtra(EXTRA_GO)?.takeIf { Regex("^[a-z]{2,12}$").matches(it) }
    private fun tabOf(i: Intent?): String? = i?.getStringExtra(EXTRA_TAB)?.takeIf { it in setOf("home", "prayer", "places") }

    override fun onResume() {
        super.onResume()
        web.onResume()
        compass.resume()
        Follow.check(this)                                  // where the phone is now, if following
    }

    override fun onPause() {
        super.onPause()
        compass.pause()
        if (!listening) web.onPause()
    }

    override fun onDestroy() {
        compass.stop()
        if (Hear.hasSink(earSink)) {
            Hear.stop()
            Hear.setSink(null)
        }
        if (Place.changed === placeChanged) Place.changed = null
        if (listening) ListenService.stop(this)
        root.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    // ---------------------------------------------------------------- what the page asks of the phone (Bridge)
    fun edition(): String = prefs.getString("edition", null) ?: if (Locale.getDefault().language == "ar") "ar" else "en"

    fun setEdition(e: String) {
        if (e != "en" && e != "ar") return
        prefs.edit().putString("edition", e).apply()
        if (listening) setListening(false, "", "", "")
        keepScreenOn(false)
        compass.stop()
        web.loadUrl(startUrl(null))
    }

    fun startUrl(go: String?, tab: String? = null): String =
        "https://$HOST/" + (if (edition() == "ar") "ar/" else "") + (if (go != null) "#go=$go" else if (tab != null) "#tab=$tab" else "")

    /** follow the location or not: the status (as Follow.status), or "asking" while Android asks for the permission */
    fun follow(on: Boolean): String {
        Follow.set(this, on)
        if (on && Follow.permission(this) == "none") {
            runOnUiThread { followPerm.launch(Manifest.permission.ACCESS_COARSE_LOCATION) }
            return "asking"
        }
        if (on) Follow.check(this)
        return Follow.status(this)
    }

    /** "Allow all the time", so the times follow with the app closed (Android shows its own settings page for it) */
    fun followAlways() {
        if (Build.VERSION.SDK_INT >= 29) runOnUiThread {
            try { alwaysPerm.launch(Manifest.permission.ACCESS_BACKGROUND_LOCATION) } catch (_: ActivityNotFoundException) {}
        }
    }

    private fun followDone() {
        if (Follow.permission(this) != "none") Follow.check(this)
        js("window.__azFollow && __azFollow(${JSONObject.quote(Follow.status(this))})")
    }

    /** the phone's own listener (Ear): "started", "mic" (asking for the microphone; the page is told), or why not */
    fun earStart(test: Boolean): String {
        Hear.setSink(earSink)
        if (!test && !has(Manifest.permission.RECORD_AUDIO)) {
            runOnUiThread { earMicPerm.launch(Manifest.permission.RECORD_AUDIO) }
            return "mic"
        }
        return Hear.start(this, test)
    }

    fun setListening(on: Boolean, title: String, text: String, stop: String) {
        if (!on && !listening) return
        listening = on
        web.keepAlive = on
        if (on) ListenService.start(this, title, text, stop) else ListenService.stop(this)
    }

    fun keepScreenOn(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    fun saveFile(name: String, text: String) {
        saveText = text
        try {
            createDoc.launch(name)
        } catch (_: ActivityNotFoundException) {
            saveText = null
        }
    }

    fun share(json: String) {
        val o = try { JSONObject(json) } catch (_: Exception) { JSONObject() }
        val url = o.optString("url").replace("https://$HOST/", SITE)
        val text = listOf(o.optString("text"), url).filter { it.isNotBlank() }.joinToString("\n")
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        if (o.optString("title").isNotBlank()) send.putExtra(Intent.EXTRA_SUBJECT, o.optString("title"))
        try {
            startActivity(Intent.createChooser(send, null))
        } catch (_: ActivityNotFoundException) {
        }
    }

    fun requestNotifPermission() {
        prefs.edit().putBoolean("askedNotif", true).apply()
        if (Build.VERSION.SDK_INT >= 33 && !has(Manifest.permission.POST_NOTIFICATIONS)) {
            notifPerm.launch(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            js("window.__azPermDone && window.__azPermDone(${q(Bridge.notifState(this))})")
        }
    }

    fun openNotificationSettings() {
        try {
            startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
        } catch (_: ActivityNotFoundException) {
            try {
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
            } catch (_: ActivityNotFoundException) {
            }
        }
    }

    /** one notification channel's own page (its sound, for instance) */
    fun openChannelSettings(id: String) {
        Notify.channels(this)
        try {
            startActivity(Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, packageName).putExtra(Settings.EXTRA_CHANNEL_ID, id))
        } catch (_: ActivityNotFoundException) {
            openNotificationSettings()
        }
    }

    fun openExactSettings() {
        if (Build.VERSION.SDK_INT >= 31) try {
            startActivity(Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:$packageName")))
        } catch (_: ActivityNotFoundException) {
        }
    }

    // the bars around the page take the page's own background (dark or light theme)
    fun setBars(r: Int, g: Int, b: Int) {
        bg = Color.rgb(r, g, b)
        root.setBackgroundColor(bg)
        web.setBackgroundColor(bg)
        val light = (0.299 * r + 0.587 * g + 0.114 * b) > 150
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = light
            isAppearanceLightNavigationBars = light
        }
    }

    fun has(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED

    /** the page's alert(), confirm() and prompt(), as the phone's own dialog */
    private fun dialog(message: String, field: String?, result: JsResult?, promptResult: JsPromptResult?, cancel: Boolean) {
        val ar = edition() == "ar"
        val input = field?.let {
            EditText(this).apply {
                setText(it)
                setSelectAllOnFocus(true)
                inputType = if (it.isNotEmpty() && it.all(Char::isDigit)) InputType.TYPE_CLASS_NUMBER else InputType.TYPE_CLASS_TEXT
            }
        }
        var answered = false
        val b = AlertDialog.Builder(this).setMessage(message)
            .setPositiveButton(if (ar) "حسنًا" else "OK") { _, _ ->
                answered = true
                if (promptResult != null) promptResult.confirm(input?.text?.toString() ?: "") else result?.confirm()
            }
        if (input != null) {
            val pad = (20 * resources.displayMetrics.density).toInt()
            b.setView(FrameLayout(this).apply { setPadding(pad, 0, pad, 0); addView(input) })
        }
        if (cancel) b.setNegativeButton(if (ar) "إلغاء" else "Cancel", null)
        b.setOnDismissListener { if (!answered) { promptResult?.cancel(); result?.cancel() } }
        try {
            b.show()
        } catch (_: Exception) {
            promptResult?.cancel(); result?.cancel()
        }
    }

    fun js(code: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript(code, null) }

    private fun q(s: String): String = JSONObject.quote(s)
}
