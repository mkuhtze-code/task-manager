package com.dokkit.app.data.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class VoiceSourceChoicesTest {
    private val wispr = VoiceSourceChoices.knownApps[0]
    private val granola = VoiceSourceChoices.knownApps[1]

    @Test
    fun noOtherOptionGoesStraightToStandardAndroid() {
        val resolution = VoiceSourceChoices.resolve(emptyList(), null)
        assertEquals(VoicePickerResolution.Start(VoiceSourceChoices.standard), resolution)
    }

    @Test
    fun oneOtherAppShowsChooserWithStandardFirst() {
        val resolution = VoiceSourceChoices.resolve(listOf(wispr), null)
        assertEquals(
            VoicePickerResolution.Choose(
                options = listOf(VoiceSourceChoices.standard, wispr),
                selectedId = VoiceSourceChoices.standard.id,
            ),
            resolution,
        )
    }

    @Test
    fun rememberedChoiceStartsDirectly() {
        val resolution = VoiceSourceChoices.resolve(listOf(wispr, granola), "wispr-flow")
        assertEquals(VoicePickerResolution.Start(wispr), resolution)
    }

    @Test
    fun missingRememberedChoiceAsksAgain() {
        val resolution = VoiceSourceChoices.resolve(listOf(granola), "wispr-flow")
        assertEquals(
            VoicePickerResolution.Choose(
                options = listOf(VoiceSourceChoices.standard, granola),
                selectedId = VoiceSourceChoices.standard.id,
            ),
            resolution,
        )
    }

    @Test
    fun alwaysStoresChoice() {
        assertEquals("granola", VoiceSourceChoices.nextRememberedId(null, granola, remember = true))
    }

    @Test
    fun justOnceIsNotRemembered() {
        assertNull(VoiceSourceChoices.nextRememberedId(null, wispr, remember = false))
        assertEquals(
            "wispr-flow",
            VoiceSourceChoices.nextRememberedId("wispr-flow", granola, remember = false),
        )
    }

    @Test
    fun changeChoiceClearsAndAsksAgain() {
        val rememberedAfterChange = VoiceSourceChoices.nextRememberedId("granola", granola, remember = false)
        val resolution = VoiceSourceChoices.resolve(listOf(granola, wispr), rememberedAfterChange)
        assertEquals(
            VoicePickerResolution.Choose(
                options = listOf(VoiceSourceChoices.standard, granola, wispr),
                selectedId = VoiceSourceChoices.standard.id,
            ),
            resolution,
        )
    }
}
