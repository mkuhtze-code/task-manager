package com.dokkit.app.widgets

import java.net.URI
import java.util.Base64
import java.util.Locale
import org.json.JSONObject

/**
 * The Supabase session shared with the WebView. Kept only in app-private
 * storage on the phone; never placed in a widget view or a PendingIntent.
 */
data class WidgetSession(
    val accessToken: String,
    val refreshToken: String,
    val expiresAtSeconds: Long,
    val userId: String,
) {
    fun needsRefresh(nowSeconds: Long = System.currentTimeMillis() / 1000): Boolean =
        expiresAtSeconds <= nowSeconds + 60

    fun toJson(): String = JSONObject().apply {
        put("access_token", accessToken)
        put("refresh_token", refreshToken)
        put("expires_at", expiresAtSeconds)
        put("user_id", userId)
    }.toString()
}

object WidgetSessions {

    /** Reads the payload published by the web bridge or stored natively. */
    fun fromJson(raw: String?): WidgetSession? {
        if (raw.isNullOrBlank()) return null
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return null
        val access = json.optString("access_token").trim()
        val refresh = json.optString("refresh_token").trim()
        if (access.isEmpty() || refresh.isEmpty()) return null
        val expiresAt = json.optLong("expires_at", 0L)
            .takeIf { it > 0L }
            ?: (System.currentTimeMillis() / 1000 + json.optLong("expires_in", 3600L))
        val userId = json.optString("user_id").trim().ifEmpty { userIdFromJwt(access).orEmpty() }
        if (userId.isEmpty()) return null
        return WidgetSession(access, refresh, expiresAt, userId)
    }

    /** Parses a GoTrue refresh response (access_token, refresh_token, expires_in, user). */
    fun fromRefreshResponse(raw: String?, fallback: WidgetSession, nowSeconds: Long): WidgetSession? {
        if (raw.isNullOrBlank()) return null
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return null
        val access = json.optString("access_token").trim()
        val refresh = json.optString("refresh_token").trim().ifEmpty { fallback.refreshToken }
        if (access.isEmpty()) return null
        val expiresIn = json.optLong("expires_in", 3600L).coerceAtLeast(60L)
        val user = json.optJSONObject("user")
        val userId = user?.optString("id")?.trim().orEmpty()
            .ifEmpty { userIdFromJwt(access).orEmpty() }
            .ifEmpty { fallback.userId }
        return WidgetSession(access, refresh, nowSeconds + expiresIn, userId)
    }

    /**
     * Keeps the newer session when the web app and the native sync overlap.
     * A different user always replaces the stored session.
     */
    fun choose(current: WidgetSession?, incoming: WidgetSession?): WidgetSession? {
        if (incoming == null) return current
        if (current == null) return incoming
        if (current.userId != incoming.userId) return incoming
        return if (incoming.expiresAtSeconds > current.expiresAtSeconds) incoming else current
    }

    fun userIdFromJwt(token: String): String? {
        val parts = token.split('.')
        if (parts.size < 2) return null
        val payload = runCatching {
            val bytes = Base64.getUrlDecoder().decode(padBase64(parts[1]))
            String(bytes, Charsets.UTF_8)
        }.getOrNull() ?: return null
        return Regex("\"sub\"\\s*:\\s*\"([^\"]+)\"").find(payload)?.groupValues?.get(1)
    }

    fun projectRefFromUrl(url: String): String? {
        val host = runCatching { URI(url.trim()).host }.getOrNull()?.lowercase(Locale.US)
            ?: return null
        if (host.isEmpty()) return null
        val ref = host.substringBefore('.')
        return ref.takeIf { it.isNotBlank() }
    }

    private fun padBase64(value: String): String = when (value.length % 4) {
        0 -> value
        2 -> "$value=="
        3 -> "$value="
        else -> value
    }
}
