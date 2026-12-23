plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Every build on GitHub gets the next number, so a newer APK always installs over an older one.
val run = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

// Quran Lab's keys for TajweedFormer V4 (the owner's, one per build type): from the build's environment (GitHub
// Actions secrets), never in the repository. Without one, that build has no V4 and listens with the built-in model.
fun qlKey(name: String) = (System.getenv(name) ?: "").trim().filter { it.isLetterOrDigit() || it in "_-." }

android {
    namespace = "io.github.hsunhue.azkar"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.hsunhue.azkar"
        minSdk = 26
        targetSdk = 36
        versionCode = run
        versionName = "1.0.$run"
        // the phone (64-bit ARM), and the x86 emulator the checks run on
        ndk { abiFilters += listOf("arm64-v8a", "x86_64") }
    }

    buildTypes {
        release {
            // The release APK is signed outside the build, with the app's own key (kept by its owner).
            isMinifyEnabled = false
            buildConfigField("String", "QURANLAB_KEY", "\"${qlKey("QURANLAB_KEY")}\"")
        }
        debug {
            // A test build installs beside the real app and can be inspected from a computer.
            applicationIdSuffix = ".debug"
            buildConfigField("String", "QURANLAB_KEY", "\"${qlKey("QURANLAB_KEY_DEV")}\"")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

// the released app is for the phone (64-bit ARM): the emulator's x86 libraries stay out of it
androidComponents {
    onVariants(selector().withBuildType("release")) { v ->
        v.packaging.jniLibs.excludes.add("lib/x86_64/**")
    }
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
    // the listener's model run by the phone (Microsoft's ONNX Runtime, the same engine the page runs in WebAssembly)
    implementation("com.microsoft.onnxruntime:onnxruntime-android:1.32.0")
    // Quran Lab's TajweedFormer V4 (EarV4): its Android SDK from Maven Central, the only way its licence allows
    implementation("ai.quranlab:tajweedformer:4.1.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")
}
