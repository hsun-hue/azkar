plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Every build on GitHub gets the next number, so a newer APK always installs over an older one.
val run = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "io.github.hsunhue.azkar"
    compileSdk = 36

    defaultConfig {
        applicationId = "io.github.hsunhue.azkar"
        minSdk = 26
        targetSdk = 36
        versionCode = run
        versionName = "1.0.$run"
    }

    buildTypes {
        release {
            // The release APK is signed outside the build, with the app's own key (kept by its owner).
            isMinifyEnabled = false
        }
        debug {
            // A test build installs beside the real app and can be inspected from a computer.
            applicationIdSuffix = ".debug"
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

kotlin {
    jvmToolchain(17)
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
}
