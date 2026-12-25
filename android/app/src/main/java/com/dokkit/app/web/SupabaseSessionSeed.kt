package com.dokkit.app.web

import java.net.URI
import java.time.Instant
import java.util.Base64
import java.util.Locale

/**
 * The exact localStorage entry that supabase-js reads when the web app boots.
 *
 * supabase-js stores a session under `sb-<project-ref>-auth-token` as the JSON
 * of `{ access_token, refresh_token, token_type, expires_in, expires_at, user }`.
 * Seeding it before the page loads lets the app start signed in without any
 * web-side bridge, so sign-in works even on an older deployed web bundle.
 */
data class SupabaseSessionSeed(
    val storageKey: String,
    val sessionJson: String,
    val userJson: String,
    val bootstrapJson: String,
)

object SupabaseSessionSeedBuilder {

    fun build(
        accessToken: String,
        refreshToken: String?,
        expiresIn: Long?,
        tokenType: String?,
        nowSeconds: Long = System.currentTimeMillis() / 1000,
    ): SupabaseSessionSeed? {
        val access = accessToken.trim()
        val refresh = refreshToken?.trim().orEmpty()
        if (access.isEmpty() || refresh.isEmpty()) return null
        val payload = decodeJwtPayload(access) ?: return null
        val storageKey = storageKeyForIssuer(stringField(payload, "iss").orEmpty()) ?: return null
        val sub = stringField(payload, "sub").orEmpty()
        if (sub.isEmpty()) return null

        val exp = numberField(payload, "exp") ?: (nowSeconds + (expiresIn ?: 3600L))
        val iat = numberField(payload, "iat") ?: nowSeconds
        val email = stringField(payload, "email").orEmpty()
        val phone = stringField(payload, "phone").orEmpty()
        val aud = stringField(payload, "aud") ?: "authenticated"
        val role = stringField(payload, "role") ?: "authenticated"
        val appMetadata = rawField(payload, "app_metadata", '{', '}') ?: "{}"
        val userMetadata = rawField(payload, "user_metadata", '{', '}') ?: "{}"
        val isAnonymous = booleanField(payload, "is_anonymous") ?: false
        val iso = Instant.ofEpochSecond(iat).toString()

        val userJson = buildString {
            append("{\"id\":").append(quote(sub))
            append(",\"aud\":").append(quote(aud))
            append(",\"role\":").append(quote(role))
            append(",\"email\":").append(quote(email))
            append(",\"email_confirmed_at\":").append(if (email.isNotEmpty()) quote(iso) else "null")
            append(",\"phone\":").append(quote(phone))
            append(",\"confirmed_at\":").append(quote(iso))
            append(",\"last_sign_in_at\":").append(quote(iso))
            append(",\"app_metadata\":").append(appMetadata)
            append(",\"user_metadata\":").append(userMetadata)
            append(",\"identities\":[]")
            append(",\"created_at\":").append(quote(iso))
            append(",\"updated_at\":").append(quote(iso))
            append(",\"is_anonymous\":").append(isAnonymous)
            append("}")
        }

        val resolvedType = tokenType?.trim()?.takeIf { it.isNotBlank() } ?: "bearer"
        val sessionJson = buildString {
            append("{\"access_token\":").append(quote(access))
            append(",\"token_type\":").append(quote(resolvedType))
            append(",\"expires_in\":").append(maxOf(0L, exp - nowSeconds))
            append(",\"expires_at\":").append(exp)
            append(",\"refresh_token\":").append(quote(refresh))
            append(",\"user\":").append(userJson)
            append("}")
        }
        val bootstrapJson = "{\"storageKey\":${quote(storageKey)},\"session\":$sessionJson}"
        return SupabaseSessionSeed(storageKey, sessionJson, userJson, bootstrapJson)
    }

    /** supabase-js derives the key from the first hostname label of its URL. */
    fun storageKeyForIssuer(issuer: String): String? {
        val host = runCatching { URI(issuer).host }
            .getOrNull()
            ?.lowercase()
            ?.takeIf { it.isNotBlank() }
            ?: return null
        val ref = host.substringBefore('.').trim()
        if (ref.isBlank()) return null
        return "sb-$ref-auth-token"
    }

    fun decodeJwtPayload(token: String): String? {
        val parts = token.split('.')
        if (parts.size < 2) return null
        val encoded = parts[1]
        if (encoded.isBlank()) return null
        val padded = when (encoded.length % 4) {
            0 -> encoded
            1 -> return null
            else -> encoded + "=".repeat(4 - encoded.length % 4)
        }
        val bytes = runCatching { Base64.getUrlDecoder().decode(padded) }.getOrNull() ?: return null
        return String(bytes, Charsets.UTF_8)
    }

    private fun stringField(json: String, name: String): String? {
        val match = Regex("\"${Regex.escape(name)}\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"")
            .find(json) ?: return null
        return unescapeJsonString(match.groupValues[1])
    }

    private fun numberField(json: String, name: String): Long? =
        Regex("\"${Regex.escape(name)}\"\\s*:\\s*(-?\\d+)")
            .find(json)
            ?.groupValues
            ?.get(1)
            ?.toLongOrNull()

    private fun booleanField(json: String, name: String): Boolean? =
        Regex("\"${Regex.escape(name)}\"\\s*:\\s*(true|false)")
            .find(json)
            ?.groupValues
            ?.get(1)
            ?.toBooleanStrictOrNull()

    private fun rawField(json: String, name: String, open: Char, close: Char): String? {
        val match = Regex("\"${Regex.escape(name)}\"\\s*:\\s*").find(json) ?: return null
        var index = match.range.last + 1
        while (index < json.length && json[index].isWhitespace()) index++
        if (index >= json.length || json[index] != open) return null
        var depth = 0
        var inString = false
        var escaped = false
        var i = index
        while (i < json.length) {
            val c = json[i]
            if (inString) {
                when {
                    escaped -> escaped = false
                    c == '\\' -> escaped = true
                    c == '"' -> inString = false
                }
            } else {
                when (c) {
                    '"' -> inString = true
                    open -> depth++
                    close -> {
                        depth--
                        if (depth == 0) return json.substring(index, i + 1)
                    }
                }
            }
            i++
        }
        return null
    }

    private fun unescapeJsonString(value: String): String {
        if (!value.contains('\\')) return value
        val out = StringBuilder(value.length)
        var i = 0
        while (i < value.length) {
            val c = value[i]
            if (c != '\\' || i + 1 >= value.length) {
                out.append(c)
                i++
                continue
            }
            val next = value[i + 1]
            when (next) {
                '"' -> { out.append('"'); i += 2 }
                '\\' -> { out.append('\\'); i += 2 }
                '/' -> { out.append('/'); i += 2 }
                'b' -> { out.append('\b'); i += 2 }
                'f' -> { out.append('\u000C'); i += 2 }
                'n' -> { out.append('\n'); i += 2 }
                'r' -> { out.append('\r'); i += 2 }
                't' -> { out.append('\t'); i += 2 }
                'u' -> {
                    val hex = value.substring(i + 2, minOf(i + 6, value.length))
                    val code = hex.toIntOrNull(16)
                    if (code != null) {
                        out.append(code.toChar())
                        i += 6
                    } else {
                        out.append(next)
                        i += 2
                    }
                }
                else -> { out.append(next); i += 2 }
            }
        }
        return out.toString()
    }

    private fun quote(value: String): String {
        val out = StringBuilder(value.length + 2)
        out.append('"')
        for (c in value) {
            when (c) {
                '"' -> out.append("\\\"")
                '\\' -> out.append("\\\\")
                '\n' -> out.append("\\n")
                '\r' -> out.append("\\r")
                '\t' -> out.append("\\t")
                else -> if (c < ' ') {
                    out.append("\\u")
                    out.append(String.format(Locale.US, "%04x", c.code))
                } else {
                    out.append(c)
                }
            }
        }
        out.append('"')
        return out.toString()
    }
}

/**
 * Tiny same-origin page loaded with loadDataWithBaseURL. It writes the session
 * into the WebView's persistent localStorage, then replaces itself with the real
 * app URL. Because the origin is the Dokkit origin, the app boots already signed
 * in and never renders the login screen.
 */
object AuthBootstrapPage {
    fun build(seed: SupabaseSessionSeed, targetUrl: String): String {
        val json = seed.bootstrapJson.replace("</", "<\\/")
        val target = scriptQuote(targetUrl).replace("</", "<\\/")
        return "<!doctype html><html><head><meta charset=\"utf-8\">" +
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
            "<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#05070F}</style>" +
            "</head><body><script>" +
            "(function(){" +
            "var data=$json;var target=$target;" +
            "try{" +
            "var key=data.storageKey;" +
            "try{if(localStorage.getItem(key)===null){for(var j=0;j<localStorage.length;j++){" +
            "var n=localStorage.key(j);" +
            "if(n&&/^sb-.*-auth-token$/.test(n)&&n!==key){key=n;break;}}}}" +
            "catch(e){}" +
            "try{localStorage.setItem(key,JSON.stringify(data.session));}catch(e){}" +
            "try{localStorage.setItem(key+'-user',JSON.stringify({user:data.session.user}));}catch(e){}" +
            "try{localStorage.setItem('dokkit-has-signed-in','true');}catch(e){}" +
            "try{sessionStorage.setItem('dokkit-splash-seen','1');}catch(e){}" +
            "}catch(e){}" +
            "try{location.replace(target);}catch(e){document.location=target;}" +
            "})();" +
            "</script></body></html>"
    }

    /**
     * Launch bridge for every cold start. It marks the web splash as seen on
     * the Dokkit origin (sessionStorage) before the app loads, so the live web
     * bundle (even an older deploy) paints app content directly after the
     * Android system splash with no second splash.
     */
    fun buildLaunch(targetUrl: String): String {
        val target = scriptQuote(targetUrl).replace("</", "<\\/")
        return "<!doctype html><html><head><meta charset=\"utf-8\">" +
            "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
            "<style>html,body{margin:0;padding:0;width:100%;height:100%;background:#05070F}</style>" +
            "</head><body><script>" +
            "(function(){var target=$target;" +
            "try{sessionStorage.setItem('dokkit-splash-seen','1');}catch(e){}" +
            "try{document.documentElement.setAttribute('data-dokkit-splash-seen','1');}catch(e){}" +
            "try{location.replace(target);}catch(e){document.location=target;}" +
            "})();" +
            "</script></body></html>"
    }

    private fun scriptQuote(value: String): String {
        val escaped = value
            .replace("\\", "\\\\")
            .replace("\"", "\\\"")
            .replace("\n", "\\n")
            .replace("\r", "\\r")
            .replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029")
        return "\"$escaped\""
    }
}
