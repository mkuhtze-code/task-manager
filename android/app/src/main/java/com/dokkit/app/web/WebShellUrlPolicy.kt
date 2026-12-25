package com.dokkit.app.web

import java.net.URI
import java.net.URLDecoder

enum class ShellUrlAction {
    LOAD_IN_APP,
    OPEN_EXTERNAL,
    BLOCK,
}

/**
 * Session data returned from Google OAuth or a magic link. Native code hands
 * these tokens to the WebView's Supabase client so the session is stored in the
 * WebView, not in the browser that ran the sign-in.
 */
data class AuthReturn(
    val accessToken: String? = null,
    val refreshToken: String? = null,
    val expiresIn: Long? = null,
    val tokenType: String? = null,
    val code: String? = null,
    val fallbackUrl: String,
) {
    val hasTokens: Boolean get() = !accessToken.isNullOrBlank() && !refreshToken.isNullOrBlank()
    val hasCode: Boolean get() = !code.isNullOrBlank()
}

/**
 * URL rules for the Dokkit Android shell.
 *
 * The live web app is the single source of truth. Keep app paths inside the
 * WebView; send everything else to the system browser or the matching app.
 * Pure Kotlin so the rules are unit-tested on the JVM.
 */
class WebShellUrlPolicy(appUrl: String) {

    val startUrl: String = normalizeStartUrl(appUrl)
    private val base: URI = URI(startUrl)
    private val baseHost: String = base.host?.lowercase().orEmpty()
    private val basePath: String = normalizeBasePath(base.path)
    private val internalHosts: Set<String> = buildSet {
        if (baseHost.isNotBlank()) add(baseHost)
        if (baseHost == "dokkit.space") add("www.dokkit.space")
        if (baseHost == "www.dokkit.space") add("dokkit.space")
    }

    fun decisionFor(rawUrl: String?): ShellUrlAction {
        val value = rawUrl?.trim().orEmpty()
        if (value.isEmpty()) return ShellUrlAction.BLOCK
        val scheme = value.substringBefore(':', missingDelimiterValue = "").lowercase()
        if (scheme == "javascript") return ShellUrlAction.BLOCK
        if (scheme == "about" || scheme == "blob" || scheme == "data") {
            return ShellUrlAction.LOAD_IN_APP
        }
        if (scheme == "dover") {
            val host = runCatching { URI(value) }.getOrNull()?.host?.lowercase()
            return if (host == "app" || host == "open" || host == "session") {
                ShellUrlAction.LOAD_IN_APP
            } else {
                ShellUrlAction.OPEN_EXTERNAL
            }
        }
        if (scheme == "http" || scheme == "https") {
            return if (isInternal(value)) ShellUrlAction.LOAD_IN_APP else ShellUrlAction.OPEN_EXTERNAL
        }
        return ShellUrlAction.OPEN_EXTERNAL
    }

    /**
     * Map an incoming App Link or the `dover://` fallback to the URL the
     * WebView should load. Magic-link hash fragments stay intact.
     */
    fun resolveAppLink(rawUrl: String?): String? {
        val value = rawUrl?.trim().orEmpty()
        if (value.isEmpty()) return null
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        if (uri.scheme?.lowercase() == "dover") {
            return when (uri.host?.lowercase()) {
                "app", "session" -> startUrl
                "open" -> {
                    val encoded = queryParam(uri.rawQuery, "url")
                    val decoded = encoded?.let {
                        runCatching { URLDecoder.decode(it, "UTF-8") }.getOrNull()
                    }
                    if (decoded != null && isInternal(decoded)) decoded else startUrl
                }
                else -> null
            }
        }
        return if (decisionFor(value) == ShellUrlAction.LOAD_IN_APP) value else null
    }

    /**
     * Parse a Supabase sign-in return: an App Link with tokens in the query or
     * hash, a PKCE `code` on the app or account path, or a `dover://session`
     * handoff from the browser. Returns null for normal in-app URLs.
     */
    fun authReturnFor(rawUrl: String?): AuthReturn? {
        val value = rawUrl?.trim().orEmpty()
        if (value.isEmpty()) return null
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        val scheme = uri.scheme?.lowercase().orEmpty()
        if (scheme == "dover") {
            return when (uri.host?.lowercase()) {
                "session" -> {
                    val params = paramsFrom(uri.rawQuery) + paramsFrom(uri.rawFragment)
                    val access = params["access_token"]?.takeIf { it.isNotBlank() }
                    val refresh = params["refresh_token"]?.takeIf { it.isNotBlank() }
                    val code = params["code"]?.takeIf { it.isNotBlank() }
                    if (access == null && code == null) null
                    else AuthReturn(
                        accessToken = access,
                        refreshToken = refresh,
                        expiresIn = params["expires_in"]?.toLongOrNull(),
                        tokenType = params["token_type"]?.takeIf { it.isNotBlank() },
                        code = code,
                        fallbackUrl = startUrl,
                    )
                }
                "open" -> {
                    val encoded = queryParam(uri.rawQuery, "url") ?: return null
                    val decoded = runCatching { URLDecoder.decode(encoded, "UTF-8") }.getOrNull()
                        ?: return null
                    authReturnFor(decoded)
                }
                else -> null
            }
        }
        if (scheme != "http" && scheme != "https") return null
        if (!isInternal(value)) return null
        val params = paramsFrom(uri.rawQuery) + paramsFrom(uri.rawFragment)
        val access = params["access_token"]?.takeIf { it.isNotBlank() }
        val refresh = params["refresh_token"]?.takeIf { it.isNotBlank() }
        val code = params["code"]?.takeIf { it.isNotBlank() }
        val path = uri.path.orEmpty().ifBlank { basePath }
        val tokenReturn = access != null && refresh != null
        val codeReturn = code != null && (path == basePath || path == "$basePath/account")
        if (!tokenReturn && !codeReturn) return null
        val keptQuery = uri.rawQuery.orEmpty()
            .split('&')
            .filter { part ->
                val key = part.substringBefore('=', missingDelimiterValue = "")
                key.isNotBlank() && key !in AUTH_QUERY_KEYS
            }
            .joinToString("&")
        val portPart = if (uri.port > 0) ":${uri.port}" else ""
        val clean = "$scheme://${uri.host}$portPart$path" +
            if (keptQuery.isNotBlank()) "?$keptQuery" else ""
        return AuthReturn(
            accessToken = if (tokenReturn) access else null,
            refreshToken = if (tokenReturn) refresh else null,
            expiresIn = params["expires_in"]?.toLongOrNull(),
            tokenType = params["token_type"]?.takeIf { it.isNotBlank() },
            code = if (tokenReturn) null else code,
            fallbackUrl = clean,
        )
    }

    private fun paramsFrom(raw: String?): Map<String, String> {
        if (raw.isNullOrBlank()) return emptyMap()
        val result = mutableMapOf<String, String>()
        val clean = raw.removePrefix("#").removePrefix("?")
        for (part in clean.split('&')) {
            if (part.isBlank()) continue
            val index = part.indexOf('=')
            val name = if (index >= 0) part.substring(0, index) else part
            val value = if (index >= 0) part.substring(index + 1) else ""
            val decoded = runCatching { URLDecoder.decode(value, "UTF-8") }.getOrDefault(value)
            result[name] = decoded
        }
        return result
    }

    /** App Links and auth callbacks on the Dokkit hosts belong in the app. */
    fun isReturnUrl(rawUrl: String?): Boolean = rawUrl != null && isInternal(rawUrl)

    private fun queryParam(rawQuery: String?, key: String): String? {
        val query = rawQuery ?: return null
        for (part in query.split('&')) {
            val index = part.indexOf('=')
            val name = if (index >= 0) part.substring(0, index) else part
            if (name == key) return if (index >= 0) part.substring(index + 1) else ""
        }
        return null
    }

    fun isInternal(rawUrl: String): Boolean {
        val uri = runCatching { URI(rawUrl) }.getOrNull() ?: return false
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "http" && scheme != "https") return false
        val host = uri.host?.lowercase() ?: return false
        if (host !in internalHosts) return false
        val path = uri.path.orEmpty().ifBlank { "/" }
        return path == basePath || path.startsWith("$basePath/")
    }

    /** Google, Microsoft and Supabase auth pages must not load in the WebView. */
    fun isAuthUrl(rawUrl: String): Boolean {
        val uri = runCatching { URI(rawUrl) }.getOrNull() ?: return false
        val host = uri.host?.lowercase() ?: return false
        val path = uri.path.orEmpty().lowercase()
        if (host == "accounts.google.com" || host == "accounts.youtube.com") return true
        if (host == "login.microsoftonline.com" || host == "login.live.com") return true
        if ((host == "supabase.co" || host.endsWith(".supabase.co")) && path.startsWith("/auth/v1/")) {
            return true
        }
        return false
    }

    fun shareUrl(
        title: String?,
        text: String?,
        url: String?,
        attachment: String? = null,
        uploadError: String? = null,
    ): String = ShareUrlBuilder.build(startUrl, title, text, url, attachment, uploadError)

    companion object {
        const val DEFAULT_APP_URL = "https://www.dokkit.space/app"

        private val AUTH_QUERY_KEYS = setOf(
            "access_token",
            "refresh_token",
            "expires_in",
            "token_type",
            "provider_token",
            "provider_refresh_token",
            "type",
            "code",
        )

        fun normalizeStartUrl(raw: String): String {
            val clean = raw.trim().ifBlank { DEFAULT_APP_URL }
            val uri = runCatching { URI(clean) }.getOrNull() ?: return DEFAULT_APP_URL
            val scheme = uri.scheme?.lowercase()
            if (scheme != "http" && scheme != "https") return DEFAULT_APP_URL
            val host = uri.host ?: return DEFAULT_APP_URL
            val path = normalizeBasePath(uri.path)
            val portPart = if (uri.port > 0) ":${uri.port}" else ""
            return "$scheme://$host$portPart$path"
        }

        private fun normalizeBasePath(path: String?): String {
            val trimmed = path.orEmpty().trimEnd('/')
            if (trimmed.isBlank() || trimmed == "/") return "/app"
            return if (trimmed.startsWith("/")) trimmed else "/$trimmed"
        }
    }
}

object ShareUrlBuilder {
    fun build(
        baseUrl: String,
        title: String?,
        text: String?,
        url: String?,
        attachment: String? = null,
        uploadError: String? = null,
    ): String {
        val start = WebShellUrlPolicy.normalizeStartUrl(baseUrl)
        val base = URI(start)
        val sharePath = base.path.trimEnd('/') + "/share"
        val origin = "${base.scheme}://${base.rawAuthority}"
        val query = listOf(
            "title" to title?.trim().orEmpty(),
            "text" to text?.trim().orEmpty(),
            "url" to url?.trim().orEmpty(),
            "attachment" to attachment?.trim().orEmpty(),
            "uploadError" to uploadError?.trim().orEmpty(),
        )
            .filter { it.second.isNotEmpty() }
            .joinToString("&") { (key, value) -> "$key=${encode(value)}" }
        return origin + sharePath + if (query.isBlank()) "" else "?$query"
    }

    private fun encode(value: String): String =
        java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")
}

enum class WebBackAction {
    WEB_BACK,
    EXIT,
}

object BackHandlerPolicy {
    fun decide(canGoBack: Boolean): WebBackAction =
        if (canGoBack) WebBackAction.WEB_BACK else WebBackAction.EXIT
}
