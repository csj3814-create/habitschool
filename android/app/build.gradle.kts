import org.gradle.api.GradleException
import java.io.File
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

fun loadReleaseSigningProperties(): Map<String, String?> {
    val properties = Properties()
    listOf(
        rootProject.file("release-signing.properties"),
        rootProject.file("release-signing.local.properties")
    ).forEach { file ->
        if (file.exists()) {
            file.inputStream().use(properties::load)
        }
    }

    fun value(propertyKey: String, envKey: String): String? =
        System.getenv(envKey)?.takeIf { it.isNotBlank() }
            ?: properties.getProperty(propertyKey)?.takeIf { it.isNotBlank() }

    return mapOf(
        "storeFile" to value("storeFile", "HABITSCHOOL_ANDROID_STORE_FILE"),
        "storePassword" to value("storePassword", "HABITSCHOOL_ANDROID_STORE_PASSWORD"),
        "keyAlias" to value("keyAlias", "HABITSCHOOL_ANDROID_KEY_ALIAS"),
        "keyPassword" to value("keyPassword", "HABITSCHOOL_ANDROID_KEY_PASSWORD")
    )
}

fun resolveSigningStoreFile(path: String): File {
    val candidate = File(path)
    return if (candidate.isAbsolute) candidate else rootProject.file(path)
}

val releaseSigning = loadReleaseSigningProperties()
val hasReleaseSigning =
    releaseSigning.values.all { !it.isNullOrBlank() }

android {
    namespace = "com.habitschool.app"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.habitschool.app"
        minSdk = 26
        // compileSdk 36에 맞춰 targetSdk도 36으로 올린다. 플레이는 매년 8월 말에
        // 신규/업데이트 제출의 targetSdk 하한을 올리므로, 등록 직후 재제출을 피한다.
        targetSdk = 36
        // 1.0.6: 공유 시트로 CSV(Fitdays 체성분 내보내기)를 받는다.
        // 1.0.7: 공유 대상 action 을 전체 주소로. 상대 경로였어서 크롬이 공유를 넘기지 않았다.
        //        (그래도 크롬 153 은 파일을 버렸다 — 제목만 도착.)
        // 1.0.8: 공유 파일을 서버에 먼저 올리고 id 만 웹에 넘긴다. 파일이 크롬을 지나지 않는다.
        // 1.0.9: 수면·운동 읽기 코드. 권한은 선언하지 않아 지금은 걸음수만 읽는다 (1.0.10 에서 켠다).
        // 1.0.10: 수면·운동·체성분 건강 권한.
        // 1.0.11: R8(코드 축소·최적화)을 켠다. Play 가 'DEX 코드 최적화 기준 미만(난독화 1%)' 으로
        //         지적했다(기한 2027-02). 기능 변화 없음.
        // 1.0.12: 앱 안 평점 창(ReviewActivity). 웹은 nativeVersion 15 이상에서만 부른다.
        // 1.0.13: 앱 글자 영어(기본) + 한국어(values-ko). 한국어가 아닌 기기는 영어로 나온다.
        // 1.0.14: 알림 권한(POST_NOTIFICATIONS)과 허락 창. 안드로이드 13 이상에서 알림이 막혀 있었다.
        // 1.0.17: 제지방량·골량·체수분 권한을 뺐다(플레이가 1.0.15 를 '최소 범위' 로 거부, 2026-11-30).
        // 1.0.18: 운동 경로 권한을 뺐다(앱 권한 창으로 줄 수 없고 삼성 헬스도 경로를 쓰지 않음, 2026-12-04).
        // 1.0.19: 운동 속도 권한도 뺐다(Nothing X 는 운동마다 평균 속도 하나만 써 페이스 그래프를 보여 줄 수 없음, 2026-12-04).
        // 1.0.20: 명상 심박 변화(habitschool://health-connect/meditation-hr). 새 권한 없음 — 운동 심박 권한을 같이 쓴다(2026-12-15).
        //         운동 첫 1분 심박이 비던 것(먼저 시작한 기록이 빠짐), 권한 허용 직후 첫 동기화 실패 창도 고쳤다(2026-12-16).
        //         자는 동안 심박(평균·최저)도 같은 권한으로 읽는다(2026-12-17).
        // 1.0.22: 게임 사이트(game.habitschool.kr)를 주소창 없이 연다. 새 권한 없음(2026-12-23).
        versionCode = 25
        versionName = "1.0.22"
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = resolveSigningStoreFile(releaseSigning.getValue("storeFile")!!)
                storePassword = releaseSigning.getValue("storePassword")
                keyAlias = releaseSigning.getValue("keyAlias")
                keyPassword = releaseSigning.getValue("keyPassword")
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }

    buildTypes {
        release {
            // R8. 앱 코드는 리플렉션을 쓰지 않고, 매니페스트에 적힌 활동·위젯·타일은 aapt 가
            // 지킨다. 라이브러리(Health Connect, androidbrowserhelper, coroutines)는 자기 규칙을
            // 싣고 온다. 켠 뒤에는 mapping.txt 를 번들과 함께 Play 에 올린다(자동 포함).
            isMinifyEnabled = true
            isShrinkResources = true
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }
}

tasks.register("printReleaseSigningStatus") {
    doLast {
        if (hasReleaseSigning) {
            println("Release signing configured:")
            println(" - storeFile: ${releaseSigning.getValue("storeFile")}")
            println(" - keyAlias: ${releaseSigning.getValue("keyAlias")}")
        } else {
            println("Release signing is not configured. Add android/release-signing.properties or env vars.")
        }
    }
}

gradle.taskGraph.whenReady {
    val needsReleaseSigning = allTasks.any { task ->
        task.path.contains("Release", ignoreCase = false) &&
            (task.path.contains("assemble", ignoreCase = true) ||
                task.path.contains("bundle", ignoreCase = true))
    }

    if (needsReleaseSigning && !hasReleaseSigning) {
        throw GradleException(
            "Release signing is not configured. Add android/release-signing.properties " +
                "or HABITSCHOOL_ANDROID_* environment variables before building release artifacts."
        )
    }
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.health.connect:connect-client:1.1.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("com.google.android.material:material:1.12.0")
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.6.2")
    implementation("com.google.android.play:review-ktx:2.0.2")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")
}
