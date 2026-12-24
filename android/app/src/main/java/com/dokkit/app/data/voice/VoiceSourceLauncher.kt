package com.dokkit.app.data.voice

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.speech.RecognizerIntent
import java.util.Locale

/**
 * Builds the intent for a chosen voice source.
 *
 * Standard Android and detected recognizer activities use the public
 * ACTION_RECOGNIZE_SPEECH intent and return recognised text in
 * EXTRA_RESULTS. Known dictation apps (Wispr Flow, Granola) have no public
 * dictation intent, so they are opened with their launcher intent and the
 * user copies the text back into the note.
 */
object VoiceSourceLauncher {
    private const val RECOGNIZER_PREFIX = "recognizer:"

    fun createIntent(context: Context, source: VoiceSource): Intent? {
        if (source.kind == "standard" || source.id == VoiceSourceChoices.standard.id) {
            return recognizerIntent(context, null)
        }
        if (source.id.startsWith(RECOGNIZER_PREFIX)) {
            val target = source.id.removePrefix(RECOGNIZER_PREFIX)
            val slash = target.indexOf('/')
            if (slash <= 0 || slash >= target.length - 1) return null
            val pkg = target.substring(0, slash)
            val activity = target.substring(slash + 1)
            return recognizerIntent(context, ComponentName(pkg, activity))
        }
        val pkg = source.packageName ?: return null
        val launch = context.packageManager.getLaunchIntentForPackage(pkg) ?: return null
        return launch.addCategory(Intent.CATEGORY_LAUNCHER)
    }

    private fun recognizerIntent(context: Context, component: ComponentName?): Intent =
        Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            if (component != null) this.component = component
            addCategory(Intent.CATEGORY_DEFAULT)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.getDefault())
            putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak your meeting note")
        }

    fun transcriptFrom(resultCode: Int, data: Intent?): String? {
        if (resultCode != Activity.RESULT_OK) return null
        val results = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS) ?: return null
        return results.firstOrNull()?.trim()?.takeIf { it.isNotBlank() }
    }
}
