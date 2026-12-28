import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

// Machine-local, gitignored configuration (see local.properties).
// Only public publishable keys live here — never service-role secrets.
val localProps = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}

fun localProp(name: String): String =
    localProps.getProperty(name)?.trim().orEmpty()

android {
    namespace = "com.dokkit.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.dokkit.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 10
        versionName = "0.4.2"

        buildConfigField(
            "String",
            "APP_URL",
            "\"${localProp("dokkit.app.url").ifBlank { "https://www.dokkit.space/app" }}\""
        )
        // Public Supabase project URL and publishable (anon) key. The web
        // bundle ships the same two values in every browser; RLS protects the
        // data. Widget sync sends the signed-in user's own session token, never
        // the service-role key. Override in local.properties if the project
        // moves: dokkit.supabase.url / dokkit.supabase.anonKey.
        buildConfigField(
            "String",
            "SUPABASE_URL",
            "\"${localProp("dokkit.supabase.url").ifBlank { "https://mmxazcmhckngolecgyxw.supabase.co" }}\""
        )
        buildConfigField(
            "String",
            "SUPABASE_ANON_KEY",
            "\"${localProp("dokkit.supabase.anonKey").ifBlank { "sb_publishable_zc12R-ZmcXxe2r05_PX4ZQ_yTigfYlN" }}\""
        )
    }

    // Release signing is enabled only when CI provides the keystore secrets.
    // Without them the release build falls back to the debug signing config,
    // so local and secretless builds still work.
    val releaseKeystorePath = System.getenv("DOKKIT_KEYSTORE_FILE")?.trim().orEmpty()
    val releaseStorePassword = System.getenv("KEYSTORE_PASSWORD")?.trim().orEmpty()
    val releaseKeyAlias = System.getenv("KEY_ALIAS")?.trim().orEmpty()
    val releaseKeyPassword = System.getenv("KEY_PASSWORD")?.trim().orEmpty()
    val hasReleaseSigning = releaseKeystorePath.isNotEmpty() &&
        file(releaseKeystorePath).exists() &&
        releaseStorePassword.isNotEmpty() &&
        releaseKeyAlias.isNotEmpty() &&
        releaseKeyPassword.isNotEmpty()

    // CI supplies an explicit debug keystore path. Without it AGP resolves the
    // default debug keystore from XDG_CONFIG_HOME on some runners, which does
    // not match the cached ~/.android/debug.keystore and changes the key.
    val ciDebugKeystorePath = System.getenv("DOKKIT_DEBUG_KEYSTORE")?.trim().orEmpty()
    val hasCiDebugKeystore = ciDebugKeystorePath.isNotEmpty() &&
        file(ciDebugKeystorePath).exists()

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(releaseKeystorePath)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
        if (hasCiDebugKeystore) {
            create("ciDebug") {
                storeFile = file(ciDebugKeystorePath)
                storePassword = "android"
                keyAlias = "androiddebugkey"
                keyPassword = "android"
            }
        }
    }

    buildTypes {
        getByName("debug") {
            if (hasCiDebugKeystore) {
                signingConfig = signingConfigs.getByName("ciDebug")
            }
        }
        release {
            signingConfig = when {
                hasReleaseSigning -> signingConfigs.getByName("release")
                hasCiDebugKeystore -> signingConfigs.getByName("ciDebug")
                else -> signingConfigs.getByName("debug")
            }
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }

    buildFeatures {
        buildConfig = true
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true
        }
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.browser)

    testImplementation(libs.junit)
    testImplementation("org.json:json:20240303")
    testImplementation("org.robolectric:robolectric:4.16.1")
}
