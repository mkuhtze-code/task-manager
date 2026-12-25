package com.dokkit.app.web

import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SupabaseSessionSeedTest {
    private fun jwt(payload: String): String {
        val encoder = Base64.getUrlEncoder().withoutPadding()
        val header = encoder.encodeToString("""{"alg":"HS256","typ":"JWT"}""".toByteArray())
        val body = encoder.encodeToString(payload.toByteArray())
        return "$header.$body.signature"
    }

    private val payload = """
        {"aud":"authenticated","exp":1900000000,"iat":1899996400,
         "iss":"https://abcd1234.supabase.co/auth/v1",
         "sub":"00000000-0000-4000-8000-000000000001",
         "email":"owner@dokkit.space","phone":"",
         "app_metadata":{"provider":"google","providers":["google"]},
         "user_metadata":{"full_name":"Owner","note":"say \"hi\""},
         "role":"authenticated","aal":"aal1","session_id":"sess-1","is_anonymous":false}
    """.trimIndent()

    @Test
    fun buildsTheExactSupabaseLocalStorageEntryFromTheJwt() {
        val seed = SupabaseSessionSeedBuilder.build(
            accessToken = jwt(payload),
            refreshToken = "refresh-1",
            expiresIn = 3600,
            tokenType = "bearer",
            nowSeconds = 1899996400,
        )
        assertNotNull(seed)
        assertEquals("sb-abcd1234-auth-token", seed!!.storageKey)
        assertTrue(seed.sessionJson.contains("\"access_token\":\"${jwt(payload)}\""))
        assertTrue(seed.sessionJson.contains("\"refresh_token\":\"refresh-1\""))
        assertTrue(seed.sessionJson.contains("\"expires_at\":1900000000"))
        assertTrue(seed.sessionJson.contains("\"expires_in\":3600"))
        assertTrue(seed.sessionJson.contains("\"token_type\":\"bearer\""))
        assertTrue(seed.userJson.contains("\"id\":\"00000000-0000-4000-8000-000000000001\""))
        assertTrue(seed.userJson.contains("\"email\":\"owner@dokkit.space\""))
        assertTrue(seed.userJson.contains("\"provider\":\"google\""))
        assertTrue(seed.userJson.contains("\\\"hi\\\""))
        assertTrue(seed.bootstrapJson.contains("\"storageKey\":\"sb-abcd1234-auth-token\""))
    }

    @Test
    fun refusesTokensWithoutTheProjectIssuerOrUser() {
        assertNull(SupabaseSessionSeedBuilder.storageKeyForIssuer(""))
        assertNull(SupabaseSessionSeedBuilder.storageKeyForIssuer("not a url"))
        assertEquals(
            "sb-ref-auth-token",
            SupabaseSessionSeedBuilder.storageKeyForIssuer("https://ref.supabase.co/auth/v1"),
        )
        assertNull(
            SupabaseSessionSeedBuilder.build(
                accessToken = jwt("""{"iss":"https://ref.supabase.co/auth/v1","sub":"u"}"""),
                refreshToken = null,
                expiresIn = null,
                tokenType = null,
            )
        )
        assertNull(
            SupabaseSessionSeedBuilder.build(
                accessToken = jwt("""{"iss":"https://ref.supabase.co/auth/v1"}"""),
                refreshToken = "r",
                expiresIn = null,
                tokenType = null,
            )
        )
        assertNull(
            SupabaseSessionSeedBuilder.build(
                accessToken = "not-a-jwt",
                refreshToken = "r",
                expiresIn = null,
                tokenType = null,
            )
        )
    }

    @Test
    fun bootstrapWritesLocalStorageBeforeReplacingThePage() {
        val seed = SupabaseSessionSeedBuilder.build(
            accessToken = jwt(payload),
            refreshToken = "refresh-1",
            expiresIn = 3600,
            tokenType = "bearer",
            nowSeconds = 1899996400,
        )!!
        val html = AuthBootstrapPage.build(seed, "https://www.dokkit.space/app")
        assertTrue(html.contains("localStorage.setItem(key,JSON.stringify(data.session))"))
        assertTrue(html.contains("localStorage.setItem(key+'-user'"))
        assertTrue(html.contains("location.replace(target)"))
        assertTrue(html.contains("\"https://www.dokkit.space/app\""))
        assertTrue(html.contains("background:#05070F"))
        assertFalse(html.contains("</script></script>"))
    }

    @Test
    fun bootstrapEscapesScriptClosingSequences() {
        val seed = SupabaseSessionSeedBuilder.build(
            accessToken = jwt(payload),
            refreshToken = "refresh-1",
            expiresIn = 3600,
            tokenType = "bearer",
            nowSeconds = 1899996400,
        )!!
        val html = AuthBootstrapPage.build(seed, "https://www.dokkit.space/app?x=</script>")
        assertTrue(html.contains("</script></body></html>"))
        assertEquals(1, Regex("</script>").findAll(html).count())
    }
}
