package com.dokkit.app.web

import java.net.URLEncoder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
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
    fun keepsAuthCallbacksMagicLinksAndShareInsideTheApp() {
        val magic = "https://www.dokkit.space/app#access_token=abc&refresh_token=def&type=magiclink"
        val calendar = "https://www.dokkit.space/app/api/auth/google-calendar/callback?code=1&state=2"
        val drive = "https://www.dokkit.space/app/api/auth/google-drive/callback?code=1&state=2"
        val microsoft = "https://www.dokkit.space/app/api/auth/microsoft/callback?code=1&state=2"
        val share = "https://dokkit.space/app/share?text=Call%20Ben"
        for (url in listOf(magic, calendar, drive, microsoft, share)) {
            assertTrue(url, policy.isInternal(url))
            assertTrue(url, policy.isReturnUrl(url))
            assertEquals(url, ShellUrlAction.LOAD_IN_APP, policy.decisionFor(url))
        }
        // Token-bearing HTTPS App Links are parsed by authReturnFor and never
        // loaded as a page URL. Plain callback links still resolve.
        assertNull(policy.resolveAppLink(magic))
        assertEquals(calendar, policy.resolveAppLink(calendar))
    }

    @Test
    fun resolvesTheDoverCustomSchemeFallback() {
        assertEquals(ShellUrlAction.LOAD_IN_APP, policy.decisionFor("dover://app"))
        assertEquals(policy.startUrl, policy.resolveAppLink("dover://app"))
        val inner = "https://dokkit.space/app/jobs?tab=1"
        val encoded = URLEncoder.encode(inner, "UTF-8")
        val fallback = "dover://open?url=$encoded"
        assertEquals(ShellUrlAction.LOAD_IN_APP, policy.decisionFor(fallback))
        assertEquals(inner, policy.resolveAppLink(fallback))
        // Custom-scheme open is navigation only and rejects credentials or codes.
        val auth = "https://www.dokkit.space/app/api/auth/google-calendar/callback?code=1"
        assertEquals(
            policy.startUrl,
            policy.resolveAppLink("dover://open?url=${URLEncoder.encode(auth, "UTF-8")}"),
        )
        assertEquals(
            policy.startUrl,
            policy.resolveAppLink("dover://open?url=${URLEncoder.encode("https://example.com/app", "UTF-8")}"),
        )
        assertNull(policy.resolveAppLink("dover://other"))
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor("dover://other"))
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor("dover://session?access_token=abc&refresh_token=def"))
        assertEquals(ShellUrlAction.OPEN_EXTERNAL, policy.decisionFor("https://example.com/app"))
    }

    @Test
    fun parsesMagicLinkTokensFromTheHashAndDropsThemFromTheLoadUrl() {
        val magic = "https://www.dokkit.space/app#access_token=abc&refresh_token=def&expires_in=3600&token_type=bearer&type=magiclink"
        val parsed = policy.authReturnFor(magic)
        assertTrue(parsed != null)
        assertEquals("abc", parsed!!.accessToken)
        assertEquals("def", parsed.refreshToken)
        assertEquals(3600L, parsed.expiresIn)
        assertEquals("bearer", parsed.tokenType)
        assertNull(parsed.code)
        assertEquals("https://www.dokkit.space/app", parsed.fallbackUrl)
    }

    @Test
    fun parsesOAuthTokensAndKeepsNonAuthQueryValues() {
        val callback = "https://www.dokkit.space/app/account?section=teams#access_token=abc&refresh_token=def&provider_token=ghi&type=magiclink"
        val parsed = policy.authReturnFor(callback)
        assertTrue(parsed != null)
        assertEquals("abc", parsed!!.accessToken)
        assertEquals("def", parsed.refreshToken)
        assertEquals("https://www.dokkit.space/app/account?section=teams", parsed.fallbackUrl)
    }

    @Test
    fun parsesPkceCodeOnAppAndAccountPathsButNotResetPassword() {
        val appCode = policy.authReturnFor("https://www.dokkit.space/app?code=one-time")
        assertTrue(appCode != null)
        assertEquals("one-time", appCode!!.code)
        assertNull(appCode.accessToken)
        assertEquals("https://www.dokkit.space/app", appCode.fallbackUrl)

        val accountCode = policy.authReturnFor("https://www.dokkit.space/app/account?section=teams&code=one-time")
        assertTrue(accountCode != null)
        assertEquals("one-time", accountCode!!.code)
        assertEquals("https://www.dokkit.space/app/account?section=teams", accountCode.fallbackUrl)

        assertNull(policy.authReturnFor("https://www.dokkit.space/app/reset-password?code=one-time"))
    }

    @Test
    fun rejectsCustomSchemeSessionHandoffAndIgnoresNormalLinks() {
        val handoff = "dover://session?access_token=abc&refresh_token=def&expires_in=1800&token_type=bearer&type=magiclink"
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor(handoff))
        assertNull(policy.resolveAppLink(handoff))
        assertNull(policy.authReturnFor(handoff))

        val viaOpen = "dover://open?url=" + URLEncoder.encode(handoff, "UTF-8")
        assertNull(policy.authReturnFor(viaOpen))
        assertNull(policy.authReturnFor("dover://open?url=" + URLEncoder.encode("https://www.dokkit.space/app#access_token=abc&refresh_token=def", "UTF-8")))

        // Only a verified HTTPS App Link on the Dokkit host carries a session.
        val https = "https://www.dokkit.space/app#access_token=abc&refresh_token=def&expires_in=1800"
        assertEquals("abc", policy.authReturnFor(https)?.accessToken)
        assertEquals("def", policy.authReturnFor(https)?.refreshToken)

        assertNull(policy.authReturnFor("https://www.dokkit.space/app"))
        assertNull(policy.authReturnFor("https://www.dokkit.space/app/jobs?tab=open"))
        assertNull(policy.authReturnFor("https://example.com/app#access_token=abc&refresh_token=def"))
        assertNull(policy.authReturnFor("https://www.dokkit.space/app#access_token=only-one"))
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
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor("geo:0,0?q=Site"))
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor("intent://scan/#Intent;scheme=zxing;end"))
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor("file:///etc/passwd"))
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor("content://com.example/secret"))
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
