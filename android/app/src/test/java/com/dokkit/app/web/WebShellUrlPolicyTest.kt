package com.dokkit.app.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WebShellUrlPolicyTest {
    private val policy = WebShellUrlPolicy("https://www.dokkit.space/app")

    @Test
    fun normalizesTheStartUrlToTheAppPath() {
        assertEquals("https://www.dokkit.space/app", WebShellUrlPolicy.normalizeStartUrl("https://www.dokkit.space"))
        assertEquals("https://www.dokkit.space/app", WebShellUrlPolicy.normalizeStartUrl("https://www.dokkit.space/app/"))
        assertEquals("https://dokkit.space/app", WebShellUrlPolicy.normalizeStartUrl("https://dokkit.space"))
        assertEquals(
            "http://10.0.2.2:3000/app",
            WebShellUrlPolicy.normalizeStartUrl("http://10.0.2.2:3000"),
        )
    }

    @Test
    fun keepsWebAppPathsInsideTheWebView() {
        assertTrue(policy.isInternal("https://www.dokkit.space/app"))
        assertTrue(policy.isInternal("https://www.dokkit.space/app/jobs?tab=open"))
        assertTrue(policy.isInternal("https://www.dokkit.space/app/api/auth/google-calendar/callback?code=1"))
        assertTrue(policy.isInternal("https://dokkit.space/app/meetings/42"))
        assertEquals(ShellUrlAction.LOAD_IN_APP, policy.decisionFor("https://www.dokkit.space/app"))
    }

    @Test
    fun sendsOtherHostsAndOutsidePathsToTheBrowser() {
        assertFalse(policy.isInternal("https://www.dokkit.space/"))
        assertFalse(policy.isInternal("https://www.dokkit.space/privacy"))
        assertFalse(policy.isInternal("https://example.com/app"))
        assertFalse(policy.isInternal("https://accounts.google.com/o/oauth2/v2/auth"))
        assertEquals(
            ShellUrlAction.OPEN_EXTERNAL,
            policy.decisionFor("https://accounts.google.com/o/oauth2/v2/auth"),
        )
        assertEquals(
            ShellUrlAction.OPEN_EXTERNAL,
            policy.decisionFor("https://docs.google.com/picker?clientid=1"),
        )
        assertEquals(
            ShellUrlAction.OPEN_EXTERNAL,
            policy.decisionFor("https://project.supabase.co/auth/v1/authorize?provider=google"),
        )
    }

    @Test
    fun opensPhoneLinksOutsideAndBlocksScriptUrls() {
        assertEquals(ShellUrlAction.OPEN_EXTERNAL, policy.decisionFor("mailto:support@dokkit.space"))
        assertEquals(ShellUrlAction.OPEN_EXTERNAL, policy.decisionFor("tel:+6421000000"))
        assertEquals(ShellUrlAction.OPEN_EXTERNAL, policy.decisionFor("geo:0,0?q=Site"))
        assertEquals(ShellUrlAction.OPEN_EXTERNAL, policy.decisionFor("intent://scan/#Intent;scheme=zxing;end"))
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor("javascript:alert(1)"))
        assertEquals(ShellUrlAction.LOAD_IN_APP, policy.decisionFor("about:blank"))
    }

    @Test
    fun recognizesAuthUrls() {
        assertTrue(policy.isAuthUrl("https://accounts.google.com/o/oauth2/v2/auth"))
        assertTrue(policy.isAuthUrl("https://login.microsoftonline.com/common/oauth2/v2.0/authorize"))
        assertTrue(policy.isAuthUrl("https://abc.supabase.co/auth/v1/authorize?provider=google"))
        assertFalse(policy.isAuthUrl("https://www.dokkit.space/app"))
        assertFalse(policy.isAuthUrl("https://example.com/auth/v1/authorize"))
    }

    @Test
    fun buildsShareUrlsForSharedTextAndAttachments() {
        val url = policy.shareUrl(
            title = "Site notice",
            text = "Check the gate & call",
            url = null,
            attachment = "image: site.jpg (image/jpeg)",
        )
        assertEquals(
            "https://www.dokkit.space/app/share?title=Site%20notice" +
                "&text=Check%20the%20gate%20%26%20call" +
                "&attachment=image%3A%20site.jpg%20%28image%2Fjpeg%29",
            url,
        )
        assertEquals(
            "https://www.dokkit.space/app/share?text=Call%20Ben",
            ShareUrlBuilder.build("https://www.dokkit.space/app", null, "Call Ben", null),
        )
    }

    @Test
    fun shareTargetCarriesUploadErrorsOnlyWhenPresent() {
        val clean = policy.shareUrl(title = "quote.pdf", text = "Shared PDF: quote.pdf", url = null)
        assertFalse(clean.contains("uploadError"))
        val guarded = policy.shareUrl(
            title = "huge.pdf",
            text = "Shared PDF: huge.pdf",
            url = null,
            attachment = "PDF: huge.pdf (application/pdf)",
            uploadError = "That file is too big for Dokkit. Share a photo or PDF up to 10 MB.",
        )
        assertEquals(
            "https://www.dokkit.space/app/share?title=huge.pdf" +
                "&text=Shared%20PDF%3A%20huge.pdf" +
                "&attachment=PDF%3A%20huge.pdf%20%28application%2Fpdf%29" +
                "&uploadError=That%20file%20is%20too%20big%20for%20Dokkit.%20Share%20a%20photo%20or%20PDF%20up%20to%2010%20MB.",
            guarded,
        )
    }
}
