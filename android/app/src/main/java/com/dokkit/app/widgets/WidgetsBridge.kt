package com.dokkit.app.widgets

import android.content.Context
import android.webkit.JavascriptInterface

interface WidgetsBridgeHost {
    fun publishSession(json: String?)
    fun currentSessionJson(): String
    fun refresh()
    fun clearSession()
}

class WidgetsJsInterface(private val host: WidgetsBridgeHost) {
    @JavascriptInterface
    fun publishSession(json: String?) = host.publishSession(json)

    @JavascriptInterface
    fun currentSession(): String = host.currentSessionJson()

    @JavascriptInterface
    fun refresh() = host.refresh()

    @JavascriptInterface
    fun clearSession() = host.clearSession()
}

class WidgetsBridgeController(context: Context) : WidgetsBridgeHost {
    private val app = context.applicationContext

    override fun publishSession(json: String?) {
        if (WidgetController.publishSession(app, json)) {
            WidgetController.syncAsync(app)
        }
    }

    override fun currentSessionJson(): String = WidgetController.currentSessionJson(app)

    override fun refresh() {
        WidgetController.syncAsync(app)
    }

    override fun clearSession() {
        WidgetController.clearSession(app)
    }

    companion object {
        const val JS_INTERFACE_NAME = "DokkitWidgetsNative"

        /**
         * Runs inside the WebView after a page loads and on resume. With the
         * current web bundle the bridge component keeps the session fresh; this
         * script also covers an older deployed bundle by reading the Supabase
         * session straight from localStorage. If native refreshed the session
         * more recently, the newer tokens are handed back through DokkitAuth.
         */
        val SYNC_SESSION_SCRIPT: String = """
            (function(){
              try {
                var nativeBridge = window.DokkitWidgetsNative;
                if (!nativeBridge) return;
                var best = null;
                try {
                  for (var i = 0; i < localStorage.length; i++) {
                    var key = localStorage.key(i);
                    if (key && /^sb-.*-auth-token$/.test(key)) {
                      var raw = localStorage.getItem(key);
                      if (raw) {
                        var parsed = JSON.parse(raw);
                        if (parsed && parsed.access_token && parsed.refresh_token) { best = parsed; break; }
                      }
                    }
                  }
                } catch (e) {}
                if (!best) { nativeBridge.clearSession(); return; }
                var nowSec = Math.floor(Date.now() / 1000);
                var payload = {
                  access_token: best.access_token,
                  refresh_token: best.refresh_token,
                  expires_at: best.expires_at || (nowSec + (best.expires_in || 3600)),
                  user_id: (best.user && best.user.id) || ''
                };
                try {
                  var nativeRaw = nativeBridge.currentSession();
                  var current = nativeRaw && nativeRaw !== 'null' ? JSON.parse(nativeRaw) : null;
                  if (current && current.expires_at && current.user_id === payload.user_id &&
                      current.expires_at > payload.expires_at + 30 &&
                      window.DokkitAuth && typeof window.DokkitAuth.applySession === 'function') {
                    window.DokkitAuth.applySession({
                      access_token: current.access_token,
                      refresh_token: current.refresh_token,
                      expires_in: Math.max(60, current.expires_at - nowSec),
                      token_type: 'bearer'
                    });
                    return;
                  }
                } catch (e) {}
                nativeBridge.publishSession(JSON.stringify(payload));
              } catch (e) {}
            })();
        """.trimIndent()
    }
}
