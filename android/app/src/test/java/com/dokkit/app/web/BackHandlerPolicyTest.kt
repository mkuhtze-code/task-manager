package com.dokkit.app.web

import org.junit.Assert.assertEquals
import org.junit.Test

class BackHandlerPolicyTest {
    @Test
    fun backMovesBackInsideTheWebViewFirst() {
        assertEquals(WebBackAction.WEB_BACK, BackHandlerPolicy.decide(canGoBack = true))
    }

    @Test
    fun backExitsWhenThereIsNoWebHistory() {
        assertEquals(WebBackAction.EXIT, BackHandlerPolicy.decide(canGoBack = false))
    }
}
