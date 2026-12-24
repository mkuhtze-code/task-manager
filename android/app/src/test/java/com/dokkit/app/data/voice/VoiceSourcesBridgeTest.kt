package com.dokkit.app.data.voice

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceSourcesBridgeTest {
    @Test
    fun listJsonCarriesTheFieldsTheWebBridgeReads() {
        val sources = listOf(
            VoiceSource(
                id = "wispr-flow",
                label = "Wispr \"Flow\"",
                kind = "app",
                packageName = "com.wispr.flowapp",
                returnsText = false,
                hint = "Opens\nWispr Flow.",
            ),
            VoiceSource(
                id = "recognizer:pkg/.Recognizer",
                label = "Phone voice",
                kind = "recognizer",
                packageName = "pkg",
                returnsText = true,
                hint = null,
            ),
        )
        val json = VoiceSourcePayload.listJson(sources)
        assertEquals(
            "[{\"id\":\"wispr-flow\",\"label\":\"Wispr \\\"Flow\\\"\",\"kind\":\"app\"," +
                "\"packageName\":\"com.wispr.flowapp\",\"returnsText\":false," +
                "\"hint\":\"Opens\\nWispr Flow.\"}," +
                "{\"id\":\"recognizer:pkg/.Recognizer\",\"label\":\"Phone voice\",\"kind\":\"recognizer\"," +
                "\"packageName\":\"pkg\",\"returnsText\":true}]",
            json,
        )
    }

    @Test
    fun startResultsMatchTheWebBridgeContract() {
        assertEquals("{\"text\":\"Call Jamie\"}", VoiceSourcePayload.textResult("Call Jamie"))
        assertEquals(
            "{\"opened\":true,\"message\":\"Wispr Flow opened.\"}",
            VoiceSourcePayload.openedResult("Wispr Flow opened."),
        )
        assertEquals(
            "{\"opened\":false,\"message\":\"Voice input was cancelled.\"}",
            VoiceSourcePayload.messageResult("Voice input was cancelled."),
        )
    }

    @Test
    fun shimExposesWindowDokkitVoiceSourcesListAndStart() {
        val script = VoiceSourcesBridgeScript.SCRIPT
        assertTrue(script.contains("window.DokkitVoiceSources"))
        assertTrue(script.contains("list: function"))
        assertTrue(script.contains("start: function"))
        assertTrue(script.contains("window.DokkitVoiceSourcesNative"))
        assertTrue(script.contains("__dokkitVoiceSourcesResolve"))
        assertEquals(
            "window.__dokkitVoiceSourcesResolve(\"req-1\", \"{\\\"text\\\":\\\"Hi\\\"}\");",
            VoiceSourcesBridgeScript.resolveScript("req-1", "{\"text\":\"Hi\"}"),
        )
    }

    @Test
    fun jsInterfaceDelegatesListAndStartToTheHost() {
        val calls = mutableListOf<String>()
        val host = object : VoiceSourcesHost {
            override fun listJson(): String {
                calls += "list"
                return "[]"
            }

            override fun start(requestId: String, sourceId: String, optionsJson: String) {
                calls += "start:$requestId:$sourceId:$optionsJson"
            }
        }
        val bridge = VoiceSourcesJsInterface(host)
        assertEquals("[]", bridge.list())
        bridge.start("req-1", "wispr-flow", "{}")
        bridge.start(null, null, null)
        assertEquals(
            listOf("list", "start:req-1:wispr-flow:{}", "start:::"),
            calls,
        )
    }

    @Test
    fun detectorChoicesStillPutStandardFirst() {
        val choices = VoiceSourceChoices.buildChoices(
            listOf(VoiceSourceChoices.knownApps[0], VoiceSourceChoices.knownApps[1]),
        )
        assertEquals(
            listOf("standard", "wispr-flow", "granola"),
            choices.map { it.id },
        )
    }
}
