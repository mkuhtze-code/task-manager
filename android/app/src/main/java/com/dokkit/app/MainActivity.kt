package com.dokkit.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import androidx.browser.customtabs.CustomTabsIntent
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import com.dokkit.app.data.voice.VoiceSourcesBridgeController
import com.dokkit.app.data.voice.VoiceSourcesBridgeScript
import com.dokkit.app.data.voice.VoiceSourcesJsInterface
import com.dokkit.app.share.ShareFilePolicy
import com.dokkit.app.share.ShareFilesBridgeController
import com.dokkit.app.share.ShareFilesJsInterface
import com.dokkit.app.share.SharedAttachment
import com.dokkit.app.web.AuthBootstrapPage
import com.dokkit.app.web.AuthReturn
import com.dokkit.app.web.SupabaseSessionSeed
import com.dokkit.app.web.SupabaseSessionSeedBuilder
import com.dokkit.app.web.BackHandlerPolicy
import com.dokkit.app.web.ShellUrlAction
import com.dokkit.app.web.WebBackAction
import com.dokkit.app.web.WebShellUrlPolicy
import com.dokkit.app.notifications.AppVisibility
import com.dokkit.app.notifications.NotificationController
import com.dokkit.app.widgets.WidgetController
import com.dokkit.app.widgets.WidgetIntents
import com.dokkit.app.widgets.WidgetsBridgeController
import com.dokkit.app.widgets.WidgetsJsInterface
import java.io.File
import org.json.JSONObject

/**
 * Thin, polished Android shell that loads the live Dokkit web app.
 *
 * The web app stays the single source of truth for screens and features.
 * Native code only covers what the Android platform must provide: the
 * WebView host, runtime permissions and file picker, the voice-source bridge,
 * share intake, auth return deep links, safe areas and offline recovery.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var loadingOverlay: View
    private lateinit var offlineOverlay: View
    private lateinit var offlineMessage: TextView
    private lateinit var statusBarBar: View
    private lateinit var shellContent: FrameLayout
    private lateinit var urlPolicy: WebShellUrlPolicy
    private lateinit var voiceBridge: VoiceSourcesBridgeController
    private lateinit var shareFilesBridge: ShareFilesBridgeController
    private lateinit var widgetsBridge: WidgetsBridgeController
    private val mainHandler = Handler(Looper.getMainLooper())

    private var pendingWebPermission: PermissionRequest? = null
    private var pendingWebPermissionGrantResources: Array<String> = emptyArray()

    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingFileParams: WebChromeClient.FileChooserParams? = null
    private var pendingCameraUri: Uri? = null
    private var pendingCameraFile: File? = null
    private var lastFailedUrl: String? = null
    private var pendingAuthPayload: String? = null
    private var pendingAuthSeed: SupabaseSessionSeed? = null
    private var authTabOpen = false
    private var authSeedLoading = false
    private var bridgesRegistered = false
    private var lastImeBottom = 0

    private val hideLoadingRunnable = Runnable { hideLoading() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        urlPolicy = WebShellUrlPolicy(BuildConfig.APP_URL)

        setContentView(R.layout.activity_main)
        bindViews()
        shareFilesBridge = ShareFilesBridgeController()
        setupWindow()
        setupInsets()
        setupWebView()
        setupOfflineRetry()

        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        val launchUrl = initialLoadUrl(intent)
        val seed = pendingAuthSeed
        val webSeed = if (seed == null) {
            WidgetController.pendingWebSeed(this)?.let { (accessToken, refreshToken) ->
                SupabaseSessionSeedBuilder.build(
                    accessToken = accessToken,
                    refreshToken = refreshToken,
                    expiresIn = null,
                    tokenType = "bearer",
                )
            }
        } else {
            null
        }
        if (seed != null) {
            pendingAuthSeed = null
            authSeedLoading = true
            loadAuthSeed(seed, launchUrl)
        } else if (webSeed != null) {
            WidgetController.markWebSessionSeeded(this)
            authSeedLoading = true
            loadAuthSeed(webSeed, launchUrl)
        } else if (pendingAuthPayload != null) {
            webView.loadUrl(launchUrl)
            scheduleAuthInjection()
        } else {
            authSeedLoading = true
            loadLaunchBridge(launchUrl)
        }
        WidgetController.syncAsync(this)
        NotificationController.ensureScheduled(this)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQUEST_NOTIFICATIONS)
        }
        scheduleLoadingTimeout()
    }

    private fun bindViews() {
        webView = findViewById(R.id.web_view)
        loadingOverlay = findViewById(R.id.loading_overlay)
        offlineOverlay = findViewById(R.id.offline_overlay)
        offlineMessage = findViewById(R.id.offline_message)
        statusBarBar = findViewById(R.id.status_bar_bar)
        shellContent = findViewById(R.id.shell_content)
    }

    @Suppress("DEPRECATION")
    private fun setupWindow() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.isNavigationBarContrastEnforced = false
        }
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = false
        val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        controller.isAppearanceLightNavigationBars = !night
    }

    private fun setupInsets() {
        val root = findViewById<View>(R.id.shell_root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            statusBarBar.layoutParams = statusBarBar.layoutParams.apply {
                height = bars.top
            }
            // The keyboard overlays the WebView. Pad only for system bars here
            // and publish the IME height so the web layer can keep fields and
            // sheet actions above the keyboard.
            shellContent.setPadding(
                bars.left,
                bars.top,
                bars.right,
                bars.bottom,
            )
            lastImeBottom = ime.bottom
            publishImeInset()
            insets
        }
        ViewCompat.requestApplyInsets(root)
    }

    private fun publishImeInset() {
        if (!::webView.isInitialized) return
        val px = lastImeBottom
        webView.evaluateJavascript(
            "(function(){var r=document.documentElement;if(r){r.style.setProperty('--ime-inset','${px}px');}})();",
            null,
        )
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        webView.setBackgroundColor(getColor(R.color.dokkit_night))
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            loadWithOverviewMode = true
            useWideViewPort = true
            javaScriptCanOpenWindowsAutomatically = false
            mediaPlaybackRequiresUserGesture = false
            setSupportMultipleWindows(false)
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        CookieManager.getInstance().apply {
            setAcceptCookie(true)
            // SEC-M-06: only first-party app cookies; no third-party tracking.
            setAcceptThirdPartyCookies(webView, false)
        }
        voiceBridge = VoiceSourcesBridgeController(this) { webView }
        widgetsBridge = WidgetsBridgeController(this)
        // Start URL is the trusted app origin. Bridges are removed when the
        // WebView navigates to any page outside the Dokkit /app host+path.
        registerBridges()
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val url = request?.url?.toString() ?: return false
                return handleNavigation(url)
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                super.onPageStarted(view, url, favicon)
                offlineOverlay.visibility = View.GONE
                val value = url ?: return
                updateBridgesFor(value)
                if (urlPolicy.isAuthUrl(value)) {
                    view?.stopLoading()
                    openInCustomTab(value)
                    return
                }
                if (urlPolicy.isReturnUrl(value)) {
                    lastFailedUrl = null
                    hideLoading()
                }
            }

            override fun onPageCommitVisible(view: WebView?, url: String?) {
                super.onPageCommitVisible(view, url)
                injectPendingAuth()
                hideLoading()
                hideWebSplash(view)
                evaluatePageScripts(view, url)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                publishImeInset()
                lastFailedUrl = null
                if (authSeedLoading && urlPolicy.isReturnUrl(url)) {
                    authSeedLoading = false
                    webView.clearHistory()
                }
                injectPendingAuth()
                hideLoading()
                hideWebSplash(view)
                evaluatePageScripts(view, url)
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?,
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    lastFailedUrl = request.url?.toString()
                    hideLoading()
                    showOffline()
                }
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                handleWebPermissionRequest(request)
            }

            override fun onPermissionRequestCanceled(request: PermissionRequest?) {
                if (pendingWebPermission === request) {
                    pendingWebPermission = null
                    pendingWebPermissionGrantResources = emptyArray()
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                if (filePathCallback == null) return false
                pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = null
                pendingFileParams = null
                val accepts = fileChooserParams?.acceptTypes?.toList().orEmpty()
                val includeCamera = wantsCamera(
                    accepts,
                    fileChooserParams?.isCaptureEnabled == true,
                )
                if (includeCamera && !hasPermission(Manifest.permission.CAMERA)) {
                    pendingFileCallback = filePathCallback
                    pendingFileParams = fileChooserParams
                    requestPermissions(
                        arrayOf(Manifest.permission.CAMERA),
                        REQUEST_CAMERA_FOR_FILE,
                    )
                    return true
                }
                launchFileChooser(filePathCallback, fileChooserParams, includeCamera)
                return true
            }
        }
    }

    private fun registerBridges() {
        if (bridgesRegistered) return
        webView.addJavascriptInterface(
            VoiceSourcesJsInterface(voiceBridge),
            VoiceSourcesBridgeController.JS_INTERFACE_NAME,
        )
        webView.addJavascriptInterface(
            ShareFilesJsInterface(shareFilesBridge),
            ShareFilesBridgeController.JS_INTERFACE_NAME,
        )
        webView.addJavascriptInterface(
            WidgetsJsInterface(widgetsBridge),
            WidgetsBridgeController.JS_INTERFACE_NAME,
        )
        bridgesRegistered = true
    }

    private fun unregisterBridges() {
        if (!bridgesRegistered) return
        webView.removeJavascriptInterface(VoiceSourcesBridgeController.JS_INTERFACE_NAME)
        webView.removeJavascriptInterface(ShareFilesBridgeController.JS_INTERFACE_NAME)
        webView.removeJavascriptInterface(WidgetsBridgeController.JS_INTERFACE_NAME)
        bridgesRegistered = false
    }

    private fun updateBridgesFor(url: String?) {
        if (urlPolicy.isInternal(url.orEmpty())) registerBridges() else unregisterBridges()
    }

    private fun evaluatePageScripts(view: WebView?, url: String?) {
        if (view == null) return
        if (!urlPolicy.isInternal(url.orEmpty())) return
        view.evaluateJavascript(VoiceSourcesBridgeScript.SCRIPT, null)
        view.evaluateJavascript(WidgetsBridgeController.SYNC_SESSION_SCRIPT, null)
    }

    private fun setupOfflineRetry() {
        offlineMessage.text = getString(R.string.offline_message)
        findViewById<Button>(R.id.retry_button).setOnClickListener {
            val target = lastFailedUrl?.takeIf { it.isNotBlank() } ?: urlPolicy.startUrl
            offlineOverlay.visibility = View.GONE
            showLoading()
            webView.loadUrl(target)
        }
    }

    private fun initialLoadUrl(intent: Intent?): String {
        if (intent?.action == Intent.ACTION_VIEW) {
            val data = intent.data?.toString()
            if (!data.isNullOrBlank()) {
                val authUrl = authRedirectFor(data)
                if (authUrl != null) return authUrl
                val resolved = urlPolicy.resolveAppLink(data)
                if (resolved != null) return resolved
                when (urlPolicy.decisionFor(data)) {
                    ShellUrlAction.LOAD_IN_APP -> return data
                    ShellUrlAction.OPEN_EXTERNAL -> openExternal(data)
                    ShellUrlAction.BLOCK -> Unit
                }
            }
        }
        if (intent != null && isShareIntent(intent)) {
            shareIntentUrl(intent)?.let { return it }
        }
        return urlPolicy.startUrl
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra(WidgetIntents.EXTRA_OPEN_TODAY, false)) {
            showLoading()
            webView.loadUrl(urlPolicy.startUrl)
            return
        }
        when {
            intent.action == Intent.ACTION_VIEW -> {
                val url = intent.data?.toString() ?: return
                val authUrl = authRedirectFor(url)
                if (authUrl != null) {
                    presentAuthReturn(authUrl)
                    return
                }
                val resolved = urlPolicy.resolveAppLink(url)
                if (resolved != null) {
                    showLoading()
                    webView.loadUrl(resolved)
                    return
                }
                when (urlPolicy.decisionFor(url)) {
                    ShellUrlAction.LOAD_IN_APP -> {
                        showLoading()
                        webView.loadUrl(url)
                    }
                    ShellUrlAction.OPEN_EXTERNAL -> openExternal(url)
                    ShellUrlAction.BLOCK -> Unit
                }
            }
            isShareIntent(intent) -> {
                shareIntentUrl(intent)?.let {
                    showLoading()
                    webView.loadUrl(it)
                }
            }
        }
    }

    private fun handleNavigation(url: String): Boolean {
        val authUrl = authRedirectFor(url)
        if (authUrl != null) {
            presentAuthReturn(authUrl)
            return true
        }
        if (urlPolicy.isAuthUrl(url)) {
            openInCustomTab(url)
            return true
        }
        return when (urlPolicy.decisionFor(url)) {
            ShellUrlAction.LOAD_IN_APP -> false
            ShellUrlAction.OPEN_EXTERNAL -> {
                openExternal(url)
                true
            }
            ShellUrlAction.BLOCK -> true
        }
    }

    /**
     * Google and Supabase sign-in must not run inside the WebView. Open them
     * in a Custom Tab (or the system browser), then let the App Link return
     * the callback URL to the WebView's own session.
     */
    private fun openInCustomTab(url: String) {
        try {
            val intent = CustomTabsIntent.Builder().build().intent
            intent.data = Uri.parse(url)
            startActivity(intent)
            authTabOpen = true
        } catch (_: Exception) {
            openExternal(url)
            authTabOpen = true
        }
    }

    /**
     * Turn an auth callback into a Supabase session seed plus a clean in-app URL.
     * Tokens never load as a page URL: the WebView would treat a hash-only
     * change as the same page and never re-run Supabase URL detection. The
     * session is written straight into the WebView's Supabase localStorage key
     * before the web app boots, so sign-in works even when the deployed web
     * bundle has no native bridge.
     */
    private fun authRedirectFor(url: String): String? {
        val handoff = urlPolicy.authReturnFor(url) ?: return null
        lastFailedUrl = null
        authTabOpen = false
        if (handoff.hasTokens) {
            val seed = SupabaseSessionSeedBuilder.build(
                accessToken = handoff.accessToken.orEmpty(),
                refreshToken = handoff.refreshToken,
                expiresIn = handoff.expiresIn,
                tokenType = handoff.tokenType,
            )
            if (seed != null) {
                pendingAuthSeed = seed
                pendingAuthPayload = null
                return handoff.fallbackUrl
            }
        }
        pendingAuthSeed = null
        pendingAuthPayload = authPayloadJson(handoff)
        return handoff.fallbackUrl
    }

    private fun presentAuthReturn(authUrl: String) {
        val seed = pendingAuthSeed
        if (seed != null) {
            pendingAuthSeed = null
            authSeedLoading = true
            showLoading()
            loadAuthSeed(seed, authUrl)
            return
        }
        showLoading()
        webView.loadUrl(authUrl)
        injectPendingAuth()
        scheduleAuthInjection()
    }

    /**
     * Loads a tiny page on the Dokkit origin (via loadDataWithBaseURL) that
     * stores the session in localStorage, then replaces itself with the real
     * app URL. The page uses the same dark brand colour as the app shell so no
     * white or light frame appears between the splash and the app.
     */
    private fun loadAuthSeed(seed: SupabaseSessionSeed, targetUrl: String) {
        val html = AuthBootstrapPage.build(seed, targetUrl)
        webView.loadDataWithBaseURL(originFor(targetUrl), html, "text/html", "utf-8", null)
    }

    /** Marks the web splash as seen before the app loads on a cold start. */
    private fun loadLaunchBridge(targetUrl: String) {
        val html = AuthBootstrapPage.buildLaunch(targetUrl)
        webView.loadDataWithBaseURL(originFor(targetUrl), html, "text/html", "utf-8", null)
    }

    private fun originFor(targetUrl: String): String = runCatching {
        val uri = java.net.URI(targetUrl)
        val port = if (uri.port > 0) ":${uri.port}" else ""
        "${uri.scheme}://${uri.host}$port/"
    }.getOrNull() ?: urlPolicy.startUrl

    /** Hides the web app's own splash inside the native shell; the system
     * splash already showed the mark, so the app goes straight to content. */
    private fun hideWebSplash(view: WebView?) {
        view?.evaluateJavascript(
            "(function(){try{if(typeof window.DokkitShareFilesNative!=='undefined')" +
                "{try{sessionStorage.setItem('dokkit-splash-seen','1')}catch(e){};" +
                "document.documentElement.setAttribute('data-dokkit-splash-seen','1');" +
                "if(document.head&&!document.getElementById('dokkit-native-no-splash'))" +
                "{var s=document.createElement('style');s.id='dokkit-native-no-splash';" +
                "s.textContent='.dokkit-splash-backdrop{display:none!important}';" +
                "document.head.appendChild(s);}}}catch(e){}})()",
            null,
        )
    }

    private fun authPayloadJson(handoff: AuthReturn): String = JSONObject().apply {
        handoff.accessToken?.let { put("access_token", it) }
        handoff.refreshToken?.let { put("refresh_token", it) }
        handoff.expiresIn?.let { put("expires_in", it) }
        handoff.tokenType?.let { put("token_type", it) }
        handoff.code?.let { put("code", it) }
    }.toString()

    private fun scheduleAuthInjection() {
        mainHandler.postDelayed({ injectPendingAuth() }, 350)
        mainHandler.postDelayed({ injectPendingAuth() }, 1_200)
        mainHandler.postDelayed({ injectPendingAuth() }, 2_500)
    }

    private fun injectPendingAuth() {
        val payload = pendingAuthPayload ?: return
        val script = "(function(){try{if(window.DokkitAuth&&typeof window.DokkitAuth.applySession==='function'){window.DokkitAuth.applySession($payload);return '1';}}catch(e){}return '0';})()"
        webView.evaluateJavascript(script) { result ->
            if (result?.contains("1") == true) {
                pendingAuthPayload = null
                hideLoading()
            }
        }
    }

    private fun openExternal(url: String) {
        // SEC-L-05: only safe browsing links leave the app. intent:, file:,
        // content: and other schemes are blocked.
        val uri = runCatching { Uri.parse(url) }.getOrNull() ?: return
        val scheme = uri.scheme?.lowercase().orEmpty()
        if (scheme != "http" && scheme != "https" && scheme != "mailto" && scheme != "tel") return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: Exception) {
            // No app can open this link. Keep the user in Dokkit.
        }
    }

    private fun isShareIntent(intent: Intent?): Boolean =
        intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

    private fun shareIntentUrl(intent: Intent): String? {
        shareFilesBridge.clear()
        clearSharedCache()
        val type = intent.type.orEmpty()
        var title = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString()?.trim().orEmpty()
        var text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val attachments = mutableListOf<String>()
        val files = mutableListOf<SharedAttachment>()
        var uploadError: String? = null

        val uris = collectStreamUris(intent)
        for ((index, uri) in uris.withIndex()) {
            val mime = (contentResolver.getType(uri) ?: type).ifBlank { "application/octet-stream" }
            val name = displayName(uri)
                ?: uri.lastPathSegment?.substringAfterLast('/')?.takeIf { it.isNotBlank() }
                ?: "shared file"
            val kind = when {
                mime.startsWith("image/") -> "image"
                mime == "application/pdf" -> "PDF"
                else -> "file"
            }
            attachments += "$kind: $name ($mime)"
            if (title.isBlank()) title = name
            if (text.isBlank()) text = "Shared $kind: $name"
            if (files.size >= ShareFilePolicy.MAX_FILES) {
                if (uploadError == null) uploadError = ShareFilePolicy.TOO_MANY_MESSAGE
                continue
            }
            val declaredSize = displaySize(uri)
            if (declaredSize != null && ShareFilePolicy.isTooLarge(declaredSize)) {
                if (uploadError == null) uploadError = ShareFilePolicy.TOO_LARGE_MESSAGE
                continue
            }
            val cached = cacheSharedFile(uri, index, name, mime)
            when {
                cached.first != null -> files += cached.first!!
                cached.second != null -> if (uploadError == null) uploadError = cached.second
            }
        }
        shareFilesBridge.setFiles(files)
        if (title.isBlank() && text.isBlank() && attachments.isEmpty()) return null
        val attachment = attachments.joinToString("; ").takeIf { it.isNotBlank() }
        return urlPolicy.shareUrl(title, text, null, attachment, uploadError)
    }

    private fun cacheSharedFile(
        uri: Uri,
        index: Int,
        name: String,
        mime: String,
    ): Pair<SharedAttachment?, String?> {
        val dir = File(cacheDir, "shared").apply { mkdirs() }
        val temp = File(dir, "share_${System.currentTimeMillis()}_$index.tmp")
        return try {
            val input = contentResolver.openInputStream(uri)
            if (input == null) {
                temp.delete()
                return Pair(null, ShareFilePolicy.UNREADABLE_MESSAGE)
            }
            val copied = input.use { inp ->
                temp.outputStream().use { out ->
                    ShareFilePolicy.copyBounded(inp, out, ShareFilePolicy.MAX_FILE_BYTES)
                }
            }
            when {
                copied == null -> {
                    temp.delete()
                    Pair(null, ShareFilePolicy.TOO_LARGE_MESSAGE)
                }
                copied <= 0L -> {
                    temp.delete()
                    Pair(null, ShareFilePolicy.UNREADABLE_MESSAGE)
                }
                else -> Pair(SharedAttachment(temp, name, mime, copied), null)
            }
        } catch (_: Exception) {
            temp.delete()
            Pair(null, ShareFilePolicy.UNREADABLE_MESSAGE)
        }
    }

    private fun clearSharedCache() {
        val dir = File(cacheDir, "shared")
        if (!dir.exists()) return
        dir.listFiles()?.forEach { it.delete() }
    }

    @Suppress("DEPRECATION")
    private fun collectStreamUris(intent: Intent): List<Uri> {
        val uris = mutableListOf<Uri>()
        val clip = intent.clipData
        if (clip != null) {
            for (index in 0 until clip.itemCount) {
                clip.getItemAt(index)?.uri?.let { if (it !in uris) uris += it }
            }
        }
        if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
            val list: ArrayList<Uri>? =
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
                }
            list?.forEach { if (it !in uris) uris += it }
        } else {
            val single: Uri? =
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                } else {
                    intent.getParcelableExtra(Intent.EXTRA_STREAM)
                }
            if (single != null && single !in uris) uris += single
        }
        return uris
    }

    private fun displayName(uri: Uri): String? = try {
        contentResolver.query(
            uri,
            arrayOf(OpenableColumns.DISPLAY_NAME),
            null,
            null,
            null,
        )?.use { cursor ->
            if (cursor.moveToFirst()) {
                cursor.getString(0)?.trim()?.takeIf { it.isNotBlank() }
            } else {
                null
            }
        }
    } catch (_: Exception) {
        null
    }

    private fun displaySize(uri: Uri): Long? = try {
        contentResolver.query(
            uri,
            arrayOf(OpenableColumns.SIZE),
            null,
            null,
            null,
        )?.use { cursor ->
            if (cursor.moveToFirst() && !cursor.isNull(0)) cursor.getLong(0) else null
        }
    } catch (_: Exception) {
        null
    }

    private fun wantsCamera(acceptTypes: List<String>, captureEnabled: Boolean): Boolean {
        if (captureEnabled) return true
        if (acceptTypes.isEmpty()) return true
        return acceptTypes.any { type ->
            val clean = type.trim().lowercase()
            clean == "*/*" || clean.startsWith("image/")
        }
    }

    @Suppress("DEPRECATION")
    private fun launchFileChooser(
        callback: ValueCallback<Array<Uri>>,
        params: WebChromeClient.FileChooserParams?,
        includeCamera: Boolean,
    ) {
        pendingFileCallback = callback
        pendingFileParams = null
        pendingCameraUri = null
        pendingCameraFile = null

        val accepts = params?.acceptTypes?.map { it.trim() }?.filter { it.isNotBlank() }.orEmpty()
        val mimeTypes = accepts.filter { it.contains("/") }
        val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = when {
                mimeTypes.size == 1 -> mimeTypes[0]
                else -> "*/*"
            }
            if (mimeTypes.size > 1) {
                putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes.toTypedArray())
            }
            if (params?.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        }
        val chooser = Intent.createChooser(contentIntent, "Choose a photo or file")
        if (includeCamera) {
            createCameraIntent()?.let { cameraIntent ->
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(cameraIntent))
            }
        }
        try {
            startActivityForResult(chooser, REQUEST_FILE_CHOOSER)
        } catch (_: ActivityNotFoundException) {
            pendingFileCallback = null
            pendingCameraUri = null
            pendingCameraFile = null
            callback.onReceiveValue(null)
        }
    }

    private fun createCameraIntent(): Intent? {
        return try {
            val dir = File(cacheDir, "captures").apply { mkdirs() }
            val file = File(dir, "capture_${System.currentTimeMillis()}.jpg")
            val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", file)
            pendingCameraUri = uri
            pendingCameraFile = file
            Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                putExtra(MediaStore.EXTRA_OUTPUT, uri)
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun handleWebPermissionRequest(request: PermissionRequest) {
        val toGrant = mutableListOf<String>()
        val toRequest = mutableListOf<String>()
        for (resource in request.resources.orEmpty()) {
            when (resource) {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                    if (hasPermission(Manifest.permission.RECORD_AUDIO)) {
                        toGrant += resource
                    } else {
                        toRequest += Manifest.permission.RECORD_AUDIO
                    }
                }
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                    if (hasPermission(Manifest.permission.CAMERA)) {
                        toGrant += resource
                    } else {
                        toRequest += Manifest.permission.CAMERA
                    }
                }
            }
        }
        if (toRequest.isEmpty()) {
            if (toGrant.isNotEmpty()) request.grant(toGrant.toTypedArray()) else request.deny()
            return
        }
        pendingWebPermission?.deny()
        pendingWebPermission = request
        pendingWebPermissionGrantResources = toGrant.toTypedArray()
        requestPermissions(toRequest.distinct().toTypedArray(), REQUEST_WEB_PERMISSION)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        when (requestCode) {
            REQUEST_WEB_PERMISSION -> {
                val request = pendingWebPermission ?: return
                val granted = pendingWebPermissionGrantResources.toMutableList()
                for (index in permissions.indices) {
                    val allowed = index < grantResults.size &&
                        grantResults[index] == PackageManager.PERMISSION_GRANTED
                    if (!allowed) continue
                    when (permissions[index]) {
                        Manifest.permission.RECORD_AUDIO ->
                            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE !in granted) {
                                granted += PermissionRequest.RESOURCE_AUDIO_CAPTURE
                            }
                        Manifest.permission.CAMERA ->
                            if (PermissionRequest.RESOURCE_VIDEO_CAPTURE !in granted) {
                                granted += PermissionRequest.RESOURCE_VIDEO_CAPTURE
                            }
                    }
                }
                if (granted.isNotEmpty()) request.grant(granted.toTypedArray()) else request.deny()
                pendingWebPermission = null
                pendingWebPermissionGrantResources = emptyArray()
            }
            REQUEST_CAMERA_FOR_FILE -> {
                val callback = pendingFileCallback
                val params = pendingFileParams
                pendingFileCallback = null
                pendingFileParams = null
                val granted = permissions.isNotEmpty() &&
                    grantResults.isNotEmpty() &&
                    grantResults[0] == PackageManager.PERMISSION_GRANTED
                if (callback != null) launchFileChooser(callback, params, includeCamera = granted)
            }
        }
    }

    @Suppress("DEPRECATION")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == VoiceSourcesBridgeController.REQUEST_VOICE) {
            voiceBridge.onActivityResult(resultCode, data)
            return
        }
        if (requestCode == REQUEST_FILE_CHOOSER) {
            val callback = pendingFileCallback
            pendingFileCallback = null
            pendingFileParams = null
            val cameraUri = pendingCameraUri
            val cameraFile = pendingCameraFile
            pendingCameraUri = null
            pendingCameraFile = null
            if (callback == null) {
                super.onActivityResult(requestCode, resultCode, data)
                return
            }
            if (resultCode != RESULT_OK) {
                callback.onReceiveValue(null)
                return
            }
            val uris = mutableListOf<Uri>()
            val clip = data?.clipData
            if (clip != null) {
                for (index in 0 until clip.itemCount) {
                    clip.getItemAt(index)?.uri?.let { if (it !in uris) uris += it }
                }
            }
            data?.data?.let { if (it !in uris) uris += it }
            if (uris.isEmpty() && cameraUri != null && (cameraFile?.length() ?: 0L) > 0L) {
                uris += cameraUri
            }
            callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    private fun hasPermission(permission: String): Boolean =
        checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun showLoading() {
        offlineOverlay.visibility = View.GONE
        loadingOverlay.visibility = View.VISIBLE
        scheduleLoadingTimeout()
    }

    private fun hideLoading() {
        mainHandler.removeCallbacks(hideLoadingRunnable)
        loadingOverlay.visibility = View.GONE
    }

    private fun scheduleLoadingTimeout() {
        mainHandler.removeCallbacks(hideLoadingRunnable)
        mainHandler.postDelayed(hideLoadingRunnable, LOADING_TIMEOUT_MS)
    }

    private fun showOffline() {
        loadingOverlay.visibility = View.GONE
        offlineOverlay.visibility = View.VISIBLE
    }

    override fun onStart() {
        super.onStart()
        AppVisibility.foreground = true
        // Reconcile reminders as soon as the app comes forward: stale ones are
        // cancelled and anything due while the app is open counts as handled.
        NotificationController.tickAsync(this)
    }

    override fun onStop() {
        AppVisibility.foreground = false
        NotificationController.ensureScheduled(this)
        super.onStop()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (BackHandlerPolicy.decide(webView.canGoBack()) == WebBackAction.WEB_BACK) {
            webView.goBack()
            return
        }
        super.onBackPressed()
    }

    override fun onPause() {
        webView.onPause()
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        widgetsBridge.refresh()
        webView.post {
            if (urlPolicy.isInternal(webView.url.orEmpty())) {
                webView.evaluateJavascript(WidgetsBridgeController.SYNC_SESSION_SCRIPT, null)
            }
        }
        if (authTabOpen) {
            authTabOpen = false
            webView.post {
                // Tell the web client the auth tab closed. Then reload the app
                // shell: if the WebView already holds a Supabase session in its
                // own localStorage it boots signed in, and if the person
                // cancelled, the login screen resets the "Signing in..." state.
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('dokkit-auth-return'));",
                    null,
                )
                webView.reload()
            }
        }
    }

    override fun onDestroy() {
        mainHandler.removeCallbacksAndMessages(null)
        pendingWebPermission?.deny()
        pendingWebPermission = null
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        unregisterBridges()
        shareFilesBridge.clear()
        clearSharedCache()
        webView.stopLoading()
        (webView.parent as? ViewGroup)?.removeView(webView)
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private const val REQUEST_WEB_PERMISSION = 4101
        private const val REQUEST_FILE_CHOOSER = 4102
        private const val REQUEST_CAMERA_FOR_FILE = 4103
        private const val REQUEST_NOTIFICATIONS = 4104
        private const val LOADING_TIMEOUT_MS = 6_000L
    }
}
