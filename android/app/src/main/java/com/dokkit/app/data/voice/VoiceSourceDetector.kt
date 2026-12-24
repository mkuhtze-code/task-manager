package com.dokkit.app.data.voice

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.speech.RecognizerIntent

/**
 * Device-only speech-to-text check. It never calls the network and never sends
 * the result off the device.
 *
 * Package visibility is limited by the manifest <queries>:
 *  - com.wispr.flowapp and ai.granola (declared by package name)
 *  - activities that answer android.speech.action.RECOGNIZE_SPEECH
 *
 * If package visibility hides an app, it is not listed and Dokkit falls back
 * to Standard Android.
 */
object VoiceSourceDetector {
    fun detect(context: Context): List<VoiceSource> {
        val pm = context.packageManager
        val found = mutableListOf<VoiceSource>()
        val seenPackages = mutableSetOf<String>()

        val activities = try {
            pm.queryIntentActivities(
                Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH),
                PackageManager.MATCH_DEFAULT_ONLY,
            )
        } catch (_: Exception) {
            emptyList()
        }
        for (info in activities) {
            val activityInfo = info.activityInfo ?: continue
            val pkg = activityInfo.packageName.orEmpty()
            val activityName = activityInfo.name.orEmpty()
            if (pkg.isBlank() || activityName.isBlank()) continue
            if (pkg == context.packageName) continue
            if (!seenPackages.add(pkg)) continue
            val label = try {
                info.loadLabel(pm).toString()
            } catch (_: Exception) {
                ""
            }
            found += VoiceSource(
                id = "recognizer:$pkg/$activityName",
                label = label.ifBlank { pkg },
                kind = "recognizer",
                packageName = pkg,
                returnsText = true,
                hint = null,
            )
        }

        for (known in VoiceSourceChoices.knownApps) {
            val pkg = known.packageName ?: continue
            if (pkg.isBlank() || seenPackages.contains(pkg)) continue
            val installed = try {
                pm.getPackageInfo(pkg, 0)
                true
            } catch (_: PackageManager.NameNotFoundException) {
                false
            }
            if (!installed) continue
            seenPackages += pkg
            val label = try {
                pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
            } catch (_: Exception) {
                known.label
            }
            found += known.copy(label = label.ifBlank { known.label })
        }

        return found
    }
}
