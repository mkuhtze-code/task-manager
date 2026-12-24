package com.dokkit.app.data.voice

/**
 * Meeting voice-source choice logic, mirroring lib/meetings/voiceSource.ts.
 * Pure Kotlin so it can be unit-tested on the JVM without an Android device.
 */
data class VoiceSource(
    val id: String,
    val label: String,
    val kind: String,
    val packageName: String? = null,
    val returnsText: Boolean = false,
    val hint: String? = null,
)

sealed interface VoicePickerResolution {
    data class Start(val source: VoiceSource) : VoicePickerResolution
    data class Choose(val options: List<VoiceSource>, val selectedId: String) : VoicePickerResolution
}

object VoiceSourceChoices {
    const val REMEMBERED_KEY = "dokkit_meeting_voice_source_v1"

    val standard = VoiceSource(
        id = "standard",
        label = "Standard Android",
        kind = "standard",
        returnsText = true,
        hint = "Android speech recognition.",
    )

    // Package names confirmed from the Google Play listings:
    // Wispr Flow — com.wispr.flowapp
    // Granola — ai.granola
    // Neither app exposes a public "start dictation and return the text" intent.
    val knownApps: List<VoiceSource> = listOf(
        VoiceSource(
            id = "wispr-flow",
            label = "Wispr Flow",
            kind = "app",
            packageName = "com.wispr.flowapp",
            returnsText = false,
            hint = "Opens Wispr Flow. Copy the text back into this note.",
        ),
        VoiceSource(
            id = "granola",
            label = "Granola",
            kind = "app",
            packageName = "ai.granola",
            returnsText = false,
            hint = "Opens Granola. Copy the note text back into this note.",
        ),
    )

    fun buildChoices(detected: List<VoiceSource>): List<VoiceSource> {
        val seen = mutableSetOf(standard.id)
        val options = mutableListOf(standard)
        for (source in detected) {
            if (source.id.isBlank() || source.label.isBlank()) continue
            if (!seen.add(source.id)) continue
            options += source
        }
        return options
    }

    fun resolve(detected: List<VoiceSource>, rememberedId: String?): VoicePickerResolution {
        val options = buildChoices(detected)
        if (options.size == 1) return VoicePickerResolution.Start(standard)
        val remembered = rememberedId?.let { id -> options.firstOrNull { it.id == id } }
        if (remembered != null) return VoicePickerResolution.Start(remembered)
        return VoicePickerResolution.Choose(options, standard.id)
    }

    /** "Always" stores the source; "Just once" leaves the previous stored value alone. */
    fun nextRememberedId(rememberedId: String?, source: VoiceSource, remember: Boolean): String? =
        if (remember) source.id else rememberedId
}
