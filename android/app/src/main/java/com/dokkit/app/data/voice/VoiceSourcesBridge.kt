package com.dokkit.app.data.voice

import android.app.Activity
import android.content.Intent
import android.webkit.JavascriptInterface
import android.webkit.WebView

interface VoiceSourcesHost {
    fun listJson(): String
    fun start(requestId: String, sourceId: String, optionsJson: String)
}

/**
 * Payloads and the JS shim for the web app's `window.DokkitVoiceSources`
 * bridge (PR #867). Pure JVM code so the bridge surface is unit-tested.
 */
object VoiceSourcePayload {
    fun listJson(sources: List<VoiceSource>): String =
        sources.joinToString(prefix = "[", postfix = "]", separator = ",") { source ->
            buildString {
                append('{')
                append("\"id\":").append(quote(source.id)).append(',')
                append("\"label\":").append(quote(source.label)).append(',')
                append("\"kind\":").append(quote(source.kind)).append(',')
                source.packageName?.let { append("\"packageName\":").append(quote(it)).append(',') }
                append("\"returnsText\":").append(if (source.returnsText) "true" else "false")
                source.hint?.let { append(",\"hint\":").append(quote(it)) }
                append('}')
            }
        }

    fun textResult(text: String): String = "{\"text\":${quote(text)}}"

    fun openedResult(message: String): String =
        "{\"opened\":true,\"message\":${quote(message)}}"

    fun messageResult(message: String): String =
        "{\"opened\":false,\"message\":${quote(message)}}"

    fun quote(value: String): String = buildString {
        append('"')
        for (ch in value) {
            when (ch) {
                '\\' -> append("\\\\")
                '"' -> append("\\\"")
                '\n' -> append("\\n")
                '\r' -> append("\\r")
                '\t' -> append("\\t")
                else -> if (ch < ' ') append("\\u%04x".format(ch.code)) else append(ch)
            }
        }
        append('"')
    }
}

object VoiceSourcesBridgeScript {
    const val INTERFACE_NAME = "DokkitVoiceSourcesNative"

    val SCRIPT: String = """
        (function () {
          if (window.DokkitVoiceSources && window.DokkitVoiceSources.__dokkitShell) return;
          var native = window.DokkitVoiceSourcesNative;
          if (!native) return;
          var pending = {};
          window.DokkitVoiceSources = {
            __dokkitShell: true,
            list: function () {
              try {
                var raw = native.list();
                if (typeof raw === 'string') return JSON.parse(raw || '[]');
                return raw || [];
              } catch (err) {
                return [];
              }
            },
            start: function (sourceId, options) {
              return new Promise(function (resolve) {
                var id = 'voice-' + Date.now() + '-' + Math.random().toString(36).slice(2);
                pending[id] = resolve;
                try {
                  native.start(id, String(sourceId || 'standard'), JSON.stringify(options || {}));
                } catch (err) {
                  delete pending[id];
                  resolve({ opened: false, message: 'Could not start voice input.' });
                }
              });
            }
          };
          window.__dokkitVoiceSourcesResolve = function (id, json) {
            var resolve = pending[id];
            if (!resolve) return;
            delete pending[id];
            var value;
            try { value = JSON.parse(json || '{}'); } catch (err) { value = {}; }
            resolve(value);
          };
        })();
    """.trimIndent()

    fun resolveScript(requestId: String, resultJson: String): String =
        "window.__dokkitVoiceSourcesResolve(${VoiceSourcePayload.quote(requestId)}, " +
            "${VoiceSourcePayload.quote(resultJson)});"
}

class VoiceSourcesJsInterface(private val host: VoiceSourcesHost) {
    @JavascriptInterface
    fun list(): String = host.listJson()

    @JavascriptInterface
    fun start(requestId: String?, sourceId: String?, optionsJson: String?) {
        host.start(requestId.orEmpty(), sourceId.orEmpty(), optionsJson.orEmpty())
    }
}

/**
 * Hosts the on-device voice source check and opens the chosen source.
 * Detection stays device-only; nothing is sent off the phone.
 */
class VoiceSourcesBridgeController(
    private val activity: Activity,
    private val webViewProvider: () -> WebView?,
) : VoiceSourcesHost {

    private var pendingVoiceRequestId: String? = null

    override fun listJson(): String =
        VoiceSourcePayload.listJson(VoiceSourceDetector.detect(activity))

    override fun start(requestId: String, sourceId: String, optionsJson: String) {
        activity.runOnUiThread {
            val cleanRequestId = requestId.trim()
            val wantedId = sourceId.trim().ifBlank { VoiceSourceChoices.standard.id }
            val source = if (wantedId == VoiceSourceChoices.standard.id) {
                VoiceSourceChoices.standard
            } else {
                VoiceSourceDetector.detect(activity).firstOrNull { it.id == wantedId }
            }
            if (source == null) {
                resolveOnWeb(
                    cleanRequestId,
                    VoiceSourcePayload.messageResult("That voice source is not available on this device."),
                )
                return@runOnUiThread
            }
            if (source.kind == "app") {
                openKnownApp(cleanRequestId, source)
                return@runOnUiThread
            }
            openRecognizer(cleanRequestId, source)
        }
    }

    private fun openKnownApp(requestId: String, source: VoiceSource) {
        val launch = VoiceSourceLauncher.createIntent(activity, source)
        if (launch == null) {
            resolveOnWeb(
                requestId,
                VoiceSourcePayload.messageResult("${source.label} could not be opened."),
            )
            return
        }
        try {
            activity.startActivity(launch)
            resolveOnWeb(
                requestId,
                VoiceSourcePayload.openedResult(
                    "${source.label} opened. Copy the text back into this note.",
                ),
            )
        } catch (_: Exception) {
            resolveOnWeb(
                requestId,
                VoiceSourcePayload.messageResult("${source.label} could not be opened."),
            )
        }
    }

    @Suppress("DEPRECATION")
    private fun openRecognizer(requestId: String, source: VoiceSource) {
        val intent = VoiceSourceLauncher.createIntent(activity, source)
        if (intent == null) {
            resolveOnWeb(
                requestId,
                VoiceSourcePayload.messageResult(
                    "Speech input is not available on this device. You can type instead.",
                ),
            )
            return
        }
        pendingVoiceRequestId = requestId
        try {
            activity.startActivityForResult(intent, REQUEST_VOICE)
        } catch (_: Exception) {
            pendingVoiceRequestId = null
            resolveOnWeb(
                requestId,
                VoiceSourcePayload.messageResult(
                    "Speech input is not available on this device. You can type instead.",
                ),
            )
        }
    }

    fun onActivityResult(resultCode: Int, data: Intent?) {
        val requestId = pendingVoiceRequestId ?: return
        pendingVoiceRequestId = null
        val transcript = VoiceSourceLauncher.transcriptFrom(resultCode, data)
        val json = when {
            !transcript.isNullOrBlank() -> VoiceSourcePayload.textResult(transcript)
            resultCode == Activity.RESULT_CANCELED ->
                VoiceSourcePayload.messageResult("Voice input was cancelled.")
            else -> VoiceSourcePayload.messageResult("No speech was recognised. Try again.")
        }
        resolveOnWeb(requestId, json)
    }

    private fun resolveOnWeb(requestId: String, json: String) {
        val script = VoiceSourcesBridgeScript.resolveScript(requestId, json)
        activity.runOnUiThread {
            webViewProvider()?.evaluateJavascript(script, null)
        }
    }

    companion object {
        const val REQUEST_VOICE = 4110
        const val JS_INTERFACE_NAME = VoiceSourcesBridgeScript.INTERFACE_NAME
    }
}
