package com.dokkit.app.web

import java.net.URLEncoder
import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Exercises the exact path a sign-in return takes on the phone:
 * callback URL (App Link or dover handoff) -> AuthReturn -> Supabase storage
 * seed -> bootstrap page HTML that writes localStorage and opens the app.
 */
class AuthReturnEndToEndTest {
    private val policy = WebShellUrlPolicy("https://www.dokkit.space/app")

    private fun jwt(): String {
        val encoder = Base64.getUrlEncoder().withoutPadding()
        val header = encoder.encodeToString("""{"alg":"HS256","typ":"JWT"}""".toByteArray())
        val body = encoder.encodeToString(
            """{"aud":"authenticated","exp":4102444800,"iat":4070908800,
               "iss":"https://testref.supabase.co/auth/v1",
               "sub":"11111111-2222-4333-8444-555555555555",
               "email":"owner@dokkit.space","role":"authenticated",
               "app_metadata":{"provider":"google","providers":["google"]},
               "user_metadata":{"full_name":"Owner"},"is_anonymous":false}""".toByteArray(),
        )
        return "$header.$body.sig"
    }

    @Test
    fun appLinkCallbackSeedsTheSupabaseSessionBeforeTheAppLoads() {
        val token = jwt()
        val callback = "https://www.dokkit.space/app#access_token=$token" +
            "&refresh_token=refresh-1&expires_in=3600&token_type=bearer" +
            "&provider_token=google-token&provider_refresh_token=google-refresh&type=magiclink"
        val handoff = policy.authReturnFor(callback)
        assertNotNull(handoff)
        assertTrue(handoff!!.hasTokens)
        assertEquals("https://www.dokkit.space/app", handoff.fallbackUrl)

        val seed = SupabaseSessionSeedBuilder.build(
            accessToken = handoff.accessToken.orEmpty(),
            refreshToken = handoff.refreshToken,
            expiresIn = handoff.expiresIn,
            tokenType = handoff.tokenType,
            nowSeconds = 4070908800,
        )
        assertNotNull(seed)
        assertEquals("sb-testref-auth-token", seed!!.storageKey)
        assertEquals(4102444800L, Regex("\"expires_at\":(\\d+)").find(seed.sessionJson)!!.groupValues[1].toLong())
        assertTrue(seed.sessionJson.contains("\"refresh_token\":\"refresh-1\""))
        assertTrue(seed.sessionJson.contains("\"email\":\"owner@dokkit.space\""))

        val html = AuthBootstrapPage.build(seed, handoff.fallbackUrl)
        assertTrue(html.contains("localStorage.setItem(key,JSON.stringify(data.session))"))
        assertTrue(html.contains("\"storageKey\":\"sb-testref-auth-token\""))
        assertTrue(html.contains("localStorage.setItem(key+'-user'"))
        assertTrue(html.contains("location.replace(target)"))
        assertTrue(html.contains("\"https://www.dokkit.space/app\""))
    }

    @Test
    fun coldStartBridgeMarksTheWebSplashSeenBeforeLoadingTheApp() {
        val html = AuthBootstrapPage.buildLaunch("https://www.dokkit.space/app")
        assertTrue(html.contains("sessionStorage.setItem('dokkit-splash-seen','1')"))
        assertTrue(html.contains("data-dokkit-splash-seen"))
        assertTrue(html.contains("location.replace(target)"))
        assertTrue(html.contains("\"https://www.dokkit.space/app\""))
        assertTrue(html.contains("background:#05070F"))
    }

    @Test
    fun customSchemeSessionHandoffsAreRejectedAndOnlyHttpsAppLinksSeed() {
        val token = jwt()
        val sessionUrl = "dover://session?access_token=$token&refresh_token=refresh-1" +
            "&expires_in=3600&token_type=bearer&type=magiclink"
        assertNull(policy.authReturnFor(sessionUrl))
        assertEquals(ShellUrlAction.BLOCK, policy.decisionFor(sessionUrl))

        val nested = "dover://open?url=" + URLEncoder.encode(
            "https://www.dokkit.space/app#access_token=$token&refresh_token=refresh-1",
            "UTF-8",
        )
        assertNull(policy.authReturnFor(nested))

        val https = "https://www.dokkit.space/app#access_token=$token&refresh_token=refresh-1" +
            "&expires_in=3600&token_type=bearer&type=magiclink"
        val handoff = policy.authReturnFor(https)
        assertNotNull(handoff)
        assertEquals("refresh-1", handoff!!.refreshToken)
        assertEquals("https://www.dokkit.space/app", handoff.fallbackUrl)

        val seed = SupabaseSessionSeedBuilder.build(
            accessToken = handoff.accessToken.orEmpty(),
            refreshToken = handoff.refreshToken,
            expiresIn = handoff.expiresIn,
            tokenType = handoff.tokenType,
            nowSeconds = 4070908800,
        )
        assertNotNull(seed)
        assertEquals("sb-testref-auth-token", seed!!.storageKey)
        assertTrue(seed.sessionJson.contains("\"id\":\"11111111-2222-4333-8444-555555555555\""))
    }
}
