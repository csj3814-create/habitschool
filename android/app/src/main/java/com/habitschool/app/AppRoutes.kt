package com.habitschool.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.habitschool.app.health.MeditationHeartRateCodec

object AppRoutes {
    const val WEB_ORIGIN = "https://habitschool.web.app"
    const val EXTRA_SKIP_AUTO_HEALTH_SYNC = "com.habitschool.app.extra.SKIP_AUTO_HEALTH_SYNC"

    fun homeUri(nativeSource: String = "android-shell"): Uri =
        buildUri("/", mapOf("native" to nativeSource))

    fun exerciseUri(nativeSource: String = "android-shell"): Uri =
        buildUri("/", mapOf("tab" to "exercise", "native" to nativeSource))

    fun dietSharedUploadUri(nativeSource: String = "android-share"): Uri =
        buildUri(
            "/",
            mapOf(
                "tab" to "diet",
                "native" to nativeSource,
                "focus" to "shared-upload"
            )
        )

    /**
     * 서버에 올려 둔 공유 파일을 웹이 받아 가게 한다 ([SharedUploadClient]).
     * 웹의 공유 흐름(focus=shared-upload)을 그대로 타고, 파일만 서버에서 온다.
     */
    fun sharedUploadUri(ids: List<String>, shareFrom: String? = null): Uri =
        withNativeVersion(
            buildUri(
                "/",
                mapOf(
                    "tab" to "diet",
                    "native" to "android-share",
                    "focus" to "shared-upload",
                    "sharedUploads" to ids.joinToString(","),
                    "shareFrom" to shareFrom
                )
            )
        )

    fun exerciseImportUri(
        nativeSource: String = "android-shell",
        stepsCount: Long,
        syncedAtEpochMillis: Long,
        stepSource: String = "health_connect",
        stepProviderLabel: String? = null
    ): Uri = withHealthConnectSteps(
        baseUri = exerciseUri(nativeSource),
        nativeSource = nativeSource,
        stepsCount = stepsCount,
        syncedAtEpochMillis = syncedAtEpochMillis,
        stepSource = stepSource,
        stepProviderLabel = stepProviderLabel
    )

    fun withHealthConnectSteps(
        baseUri: Uri,
        nativeSource: String = "android-shell",
        stepsCount: Long,
        syncedAtEpochMillis: Long,
        stepSource: String = "health_connect",
        stepProviderLabel: String? = null,
        activityJson: String? = null
    ): Uri =
        mergeQueryParameters(
            baseUri,
            mapOf(
                "native" to (
                    baseUri.getQueryParameter("native")
                        ?.takeUnless { it.isBlank() }
                        ?: nativeSource
                    ),
                "focus" to "health-connect-steps",
                "stepCount" to stepsCount.toString(),
                "stepSource" to stepSource,
                "stepProvider" to stepProviderLabel,
                "syncedAt" to syncedAtEpochMillis.toString(),
                // 수면·운동 원본(HealthConnectActivityCodec). 권한이 없으면 빠진다.
                "hcActivity" to activityJson
            )
        )

    /**
     * 앱을 열 때 읽은 최근 체성분(HealthConnectBodyCodec)을 덧붙인다 (1.0.21).
     * 단추로 가져온 hc* 와 이름을 나눈다 — hcStatus 가 있으면 웹이 프로필 탭을 연다.
     */
    fun withLaunchBody(baseUri: Uri, bodyJson: String): Uri =
        mergeQueryParameters(baseUri, mapOf("hcBody" to bodyJson))

    /** 심박을 읽을 수 있는 폰인가 (1.0.21). 웹은 1 일 때만 명상 「시작」에서 앱을 부른다. */
    fun withMeditationReady(baseUri: Uri, ready: Boolean): Uri =
        mergeQueryParameters(baseUri, mapOf("mhReady" to if (ready) "1" else "0"))

    /**
     * 앱을 열 때 읽은 지난 명상의 심박 (1.0.21). mhVia 로 단추로 가져온 것과 나눈다 —
     * 웹이 명상 카드로 옮겨 가지 않고 그 명상의 기록에 조용히 저장한다.
     */
    fun withLaunchMeditationHeartRate(
        baseUri: Uri,
        forKey: String,
        result: MeditationHeartRateCodec.Result
    ): Uri =
        mergeQueryParameters(
            baseUri,
            mapOf(
                "mhVia" to "launch",
                "mhStatus" to "ok",
                "mhFor" to forKey,
                "mhStart" to result.windowStartMillis.toString(),
                "mhStep" to (MeditationHeartRateCodec.BUCKET_MILLIS / 1000L).toString(),
                "mhHr" to result.bins.joinToString(","),
                "mhCount" to result.sampleCount.toString(),
                "mhOrigin" to result.originPackage
            )
        )

    fun profileUri(nativeSource: String = "android-shell"): Uri =
        buildUri("/", mapOf("tab" to "profile", "native" to nativeSource))

    /**
     * Health Connect 에서 읽은 최신 체성분을 웹의 프로필 체성분 칸으로 넘긴다.
     * 걸음수와 같은 방식 — 값은 주소에 실려 가고, 웹이 칸을 채운 뒤 회원이 저장한다.
     * 값이 없거나 권한이 없으면 hcStatus 로 그 사실만 넘긴다.
     */
    fun withHealthConnectBody(
        baseUri: Uri,
        nativeSource: String,
        status: String,
        weightKg: Double? = null,
        bodyFatPercent: Double? = null,
        basalKcalPerDay: Double? = null,
        heightCm: Double? = null,
        measuredAtEpochMillis: Long? = null,
        originPackage: String? = null
    ): Uri =
        mergeQueryParameters(
            baseUri,
            mapOf(
                "native" to (
                    baseUri.getQueryParameter("native")
                        ?.takeUnless { it.isBlank() }
                        ?: nativeSource
                    ),
                "tab" to "profile",
                "focus" to "health-connect-body",
                "hcStatus" to status,
                "hcWeight" to weightKg?.let { "%.2f".format(java.util.Locale.US, it) },
                "hcBodyFat" to bodyFatPercent?.let { "%.1f".format(java.util.Locale.US, it) },
                "hcBmr" to basalKcalPerDay?.let { "%.0f".format(java.util.Locale.US, it) },
                "hcHeight" to heightCm?.let { "%.1f".format(java.util.Locale.US, it) },
                "hcMeasuredAt" to measuredAtEpochMillis?.toString(),
                "hcOrigin" to originPackage
            )
        )

    fun sleepUri(nativeSource: String = "android-shell"): Uri =
        buildUri("/", mapOf("tab" to "sleep", "native" to nativeSource))

    /**
     * 명상 앞뒤 심박(15초 칸)을 웹의 오늘의 명상 카드로 넘긴다 (1.0.20, HealthConnectMeditationHrActivity).
     * 이름을 mh* 로 따로 둔다 — hcStatus 는 웹이 체성분 복귀로 알아보는 표시다.
     * mhFor 는 웹이 준 명상 표시(마친 시각)를 그대로 돌려준다. 그 사이 명상을 다시 했으면 웹이 버린다.
     */
    fun withMeditationHeartRate(
        baseUri: Uri,
        nativeSource: String,
        status: String,
        forKey: String? = null,
        windowStartEpochMillis: Long? = null,
        bucketSeconds: Long? = null,
        bins: IntArray? = null,
        sampleCount: Int? = null,
        originPackage: String? = null
    ): Uri =
        mergeQueryParameters(
            baseUri,
            mapOf(
                "native" to (
                    baseUri.getQueryParameter("native")
                        ?.takeUnless { it.isBlank() }
                        ?: nativeSource
                    ),
                "tab" to "sleep",
                "focus" to "health-connect-meditation-hr",
                "mhStatus" to status,
                "mhFor" to forKey,
                "mhStart" to windowStartEpochMillis?.toString(),
                "mhStep" to bucketSeconds?.takeIf { bins != null }?.toString(),
                "mhHr" to bins?.joinToString(","),
                "mhCount" to sampleCount?.toString(),
                "mhOrigin" to originPackage
            )
        )

    /**
     * 웹이 지금 어느 셸 안에서 열렸는지 알게 한다. 웹은 이 번호로 이 셸에 있는 기능만
     * 보여 준다 — 예전 셸에서 Health Connect 체성분 버튼을 누르면 아무 일도 안 일어난다.
     */
    fun withNativeVersion(uri: Uri): Uri {
        if (uri.scheme != "https" || uri.host != Uri.parse(WEB_ORIGIN).host) return uri
        if (!uri.getQueryParameter("nativeVersion").isNullOrBlank()) return uri
        return uri.buildUpon()
            .appendQueryParameter("nativeVersion", BuildConfig.VERSION_CODE.toString())
            .build()
    }

    fun dashboardUri(nativeSource: String = "android-shell"): Uri =
        buildUri("/", mapOf("tab" to "dashboard", "native" to nativeSource))

    // 기기 언어를 따른다 — 한국어 기기는 values-ko 의 /privacy.html, 나머지는 /en/privacy.
    fun privacyUri(context: Context): Uri =
        Uri.parse("$WEB_ORIGIN${context.getString(R.string.privacy_policy_path)}")

    fun twaIntent(context: Context, uri: Uri, skipAutoHealthSync: Boolean = false): Intent =
        Intent(Intent.ACTION_VIEW, uri, context, HabitschoolLauncherActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            if (skipAutoHealthSync) {
                putExtra(EXTRA_SKIP_AUTO_HEALTH_SYNC, true)
            }
        }

    private fun buildUri(path: String, query: Map<String, String?>): Uri {
        val builder = Uri.parse("$WEB_ORIGIN$path").buildUpon().clearQuery()
        query.forEach { (key, value) ->
            if (!value.isNullOrBlank()) {
                builder.appendQueryParameter(key, value)
            }
        }
        return builder.build()
    }

    private fun mergeQueryParameters(baseUri: Uri, overrides: Map<String, String?>): Uri {
        val builder = baseUri.buildUpon().clearQuery()
        baseUri.queryParameterNames.forEach { key ->
            if (overrides.containsKey(key)) return@forEach
            baseUri.getQueryParameters(key).forEach { value ->
                builder.appendQueryParameter(key, value)
            }
        }
        overrides.forEach { (key, value) ->
            if (!value.isNullOrBlank()) {
                builder.appendQueryParameter(key, value)
            }
        }
        return builder.build()
    }
}
