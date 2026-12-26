package com.hankyleisplay.aethermusic

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {

    private var tauriWebView: WebView? = null
    private var safeTopDp: Float = 0f
    private var safeBottomDp: Float = 0f
    private var safeLeftDp: Float = 0f
    private var safeRightDp: Float = 0f

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        super.onCreate(savedInstanceState)

        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        requestNotificationPermissionIfNeeded()

        ViewCompat.setOnApplyWindowInsetsListener(window.decorView) { _, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
            )
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            safeTopDp = bars.top / density
            safeBottomDp = bars.bottom / density
            safeLeftDp = bars.left / density
            safeRightDp = bars.right / density
            injectSafeAreaCssVars()
            insets
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = tauriWebView
                if (wv == null) {
                    handleRootBack()
                    return
                }
                wv.evaluateJavascript(
                    "(function(){ try { return typeof window.__aetherNativeBack === 'function' ? Boolean(window.__aetherNativeBack()) : false; } catch (e) { return false; } })()"
                ) { rawResult ->
                    if (rawResult != "true") {
                        handleRootBack()
                    }
                }
            }
        })
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        tauriWebView = webView

        webView.setBackgroundColor(Color.parseColor("#07090F"))
        webView.settings.mediaPlaybackRequiresUserGesture = false
        webView.settings.domStorageEnabled = true
        webView.settings.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW
        webView.addJavascriptInterface(AndroidMediaJsBridge(), "AetherAndroidMedia")

        MediaPlaybackService.actionDispatcher = { action, value ->
            dispatchMediaActionToJs(action, value)
        }

        // Push safe-area CSS vars after initial WebView document load
        webView.postDelayed({ injectSafeAreaCssVars() }, 250L)
        webView.postDelayed({ injectSafeAreaCssVars() }, 1200L)
    }

    override fun onPause() {
        super.onPause()
        if (MediaPlaybackService.isCurrentlyPlaying) {
            // WryActivity.onPause() calls webView.onPause(), which suspends WebView media/AudioContext.
            tauriWebView?.onResume()
            tauriWebView?.resumeTimers()
            Log.d("AetherMusic", "onPause: kept WebView active for background playback")
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            injectSafeAreaCssVars()
        }
    }

    override fun onDestroy() {
        if (isFinishing) {
            MediaPlaybackService.actionDispatcher = null
            MediaPlaybackService.stopPlayback(applicationContext)
        }
        super.onDestroy()
    }

    private fun handleRootBack() {
        if (MediaPlaybackService.isCurrentlyPlaying) {
            moveTaskToBack(true)
        } else {
            finish()
        }
    }

    private fun injectSafeAreaCssVars() {
        val wv = tauriWebView ?: return
        val js = """
            (function() {
                var r = document.documentElement;
                if (!r) return;
                r.style.setProperty('--android-safe-top', '${safeTopDp}px');
                r.style.setProperty('--android-safe-bottom', '${safeBottomDp}px');
                r.style.setProperty('--android-safe-left', '${safeLeftDp}px');
                r.style.setProperty('--android-safe-right', '${safeRightDp}px');
            })();
        """.trimIndent()
        wv.post {
            try {
                wv.evaluateJavascript(js, null)
            } catch (_: Throwable) {
            }
        }
    }

    private fun dispatchMediaActionToJs(action: String, value: Double?) {
        val wv = tauriWebView ?: return
        val quotedAction = JSONObject.quote(action)
        val valueExpr = if (value != null && value.isFinite()) value.toString() else "undefined"
        val js = "if (typeof window.__aetherNativeMediaAction === 'function') { window.__aetherNativeMediaAction($quotedAction, $valueExpr); }"
        wv.post {
            try {
                wv.evaluateJavascript(js, null)
            } catch (_: Throwable) {
            }
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                ActivityCompat.requestPermissions(
                    this,
                    arrayOf(Manifest.permission.POST_NOTIFICATIONS),
                    1001
                )
            }
        }
    }

    inner class AndroidMediaJsBridge {
        @JavascriptInterface
        fun updateMedia(
            title: String,
            artist: String,
            album: String,
            coverUrl: String,
            durationMs: Long,
            positionMs: Long,
            isPlaying: Boolean
        ) {
            MediaPlaybackService.updatePlayback(
                context = applicationContext,
                title = title,
                artist = artist,
                album = album,
                coverUrl = coverUrl,
                durationMs = durationMs,
                positionMs = positionMs,
                isPlaying = isPlaying
            )
        }

        @JavascriptInterface
        fun stopMedia() {
            MediaPlaybackService.stopPlayback(applicationContext)
        }

        @JavascriptInterface
        fun logDiagnostic(level: String, message: String) {
            when (level.lowercase()) {
                "error" -> Log.e("AetherMusic", message)
                "warn" -> Log.w("AetherMusic", message)
                "info" -> Log.i("AetherMusic", message)
                else -> Log.d("AetherMusic", message)
            }
        }

        @JavascriptInterface
        fun openExternalUrl(url: String): Boolean {
            val trimmed = url.trim()
            if (!trimmed.startsWith("https://") && !trimmed.startsWith("http://")) {
                return false
            }
            return try {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trimmed)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
                true
            } catch (_: Throwable) {
                false
            }
        }
    }
}
