package com.habitschool.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.health.connect.client.PermissionController
import androidx.lifecycle.lifecycleScope
import com.habitschool.app.health.HealthConnectAvailabilityState
import com.habitschool.app.health.HealthConnectManager
import com.habitschool.app.health.HealthReadRetry
import com.habitschool.app.health.MeditationHeartRateCodec
import com.habitschool.app.health.MeditationWatchStore
import com.habitschool.app.health.MeditationWatchWindow
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/**
 * 오늘의 명상 카드의 "워치 심박 변화 보기" (1.0.20, 2026-12-15 워치 연동 계획 1단계).
 *
 * 화면 없이 지나가는 활동이다(HealthConnectBodyActivity 와 같은 꼴). 웹이 명상 시작·끝 시각을 주면
 * 그 앞 2분부터 끝 뒤 1분까지의 심박을 읽어 명상 카드로 돌려보낸다. 권한은 운동 심박과 같은
 * 하나(READ_HEART_RATE)만 쓴다 — 새 권한을 더하지 않는다. 없으면 그 하나만 묻는다.
 *
 * 워치가 휴대폰으로 심박을 넘기는 때는 워치 앱이 정한다. 방금 마친 명상이면 아직 없을 수 있어
 * empty 로 돌려보내고, 웹이 "다시 가져오기" 를 보인다.
 */
class HealthConnectMeditationHrActivity : ComponentActivity() {
    private val healthConnectManager by lazy { HealthConnectManager(this) }

    private val requestPermissions = registerForActivityResult(
        PermissionController.createRequestPermissionResultContract()
    ) { granted ->
        lifecycleScope.launch {
            if (granted.containsAll(HealthConnectManager.meditationHeartRatePermissions)) {
                readAndReturn()
            } else {
                returnToWeb(STATUS_DENIED)
            }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) return

        if (practiceWindow() == null) {
            returnToWeb(STATUS_FAILED)
            return
        }

        lifecycleScope.launch {
            when (healthConnectManager.getAvailability()) {
                HealthConnectAvailabilityState.AVAILABLE -> {
                    if (healthConnectManager.hasHeartRatePermission()) {
                        readAndReturn()
                    } else {
                        requestPermissions.launch(HealthConnectManager.meditationHeartRatePermissions)
                    }
                }

                HealthConnectAvailabilityState.UPDATE_REQUIRED -> {
                    healthConnectManager.buildProviderInstallIntent()?.let(::startActivity)
                    returnToWeb(STATUS_UPDATE_REQUIRED)
                }

                HealthConnectAvailabilityState.UNAVAILABLE -> returnToWeb(STATUS_UNAVAILABLE)
            }
        }
    }

    /** 웹이 준 명상 시각이 말이 되면 (시작, 끝). 누구든 주소를 만들 수 있으니 범위를 본다. */
    private fun practiceWindow(): Pair<Long, Long>? {
        val start = intent.getLongExtra(EXTRA_START, 0L)
        val end = intent.getLongExtra(EXTRA_END, 0L)
        val now = System.currentTimeMillis()
        if (start <= 0L || end <= start) return null
        if (end - start > MAX_PRACTICE_MILLIS) return null
        if (end > now + 60_000L || start < now - MAX_AGE_MILLIS) return null
        return start to end
    }

    private suspend fun readAndReturn() {
        val (start, end) = practiceWindow() ?: run {
            returnToWeb(STATUS_FAILED)
            return
        }
        val windowStart = start - MeditationHeartRateCodec.LEAD_MILLIS
        val windowEnd = end + MeditationHeartRateCodec.TAIL_MILLIS
        val result = try {
            MeditationHeartRateCodec.summarize(
                HealthReadRetry.run { healthConnectManager.readHeartRateSamples(windowStart, windowEnd) },
                windowStart,
                windowEnd
            )
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            Log.e(TAG, "meditation heart rate read failed", error)
            returnToWeb(STATUS_FAILED)
            return
        }
        // 워치가 아직 덜 넘겼으면 이 시간을 적어 두고 다음에 앱을 열 때 다시 읽는다(1.0.21).
        val window = intent.getStringExtra(EXTRA_FOR)?.let { MeditationWatchWindow(start, end, it) }
        if (window != null && (result == null || !window.isCoveredBy(result))) {
            MeditationWatchStore(this).remember(window)
        }
        if (result == null) {
            returnToWeb(STATUS_EMPTY)
            return
        }
        returnToWeb(STATUS_OK, result)
    }

    private fun returnToWeb(status: String, result: MeditationHeartRateCodec.Result? = null) {
        val source = intent.getStringExtra(EXTRA_SOURCE)?.takeUnless { it.isBlank() } ?: "health-connect-meditation-hr"
        val base = intent.getStringExtra(EXTRA_RETURN_TO)?.let(Uri::parse) ?: AppRoutes.sleepUri(source)
        val uri = AppRoutes.withMeditationHeartRate(
            baseUri = base,
            nativeSource = source,
            status = status,
            forKey = intent.getStringExtra(EXTRA_FOR),
            windowStartEpochMillis = result?.windowStartMillis,
            bucketSeconds = MeditationHeartRateCodec.BUCKET_MILLIS / 1000L,
            bins = result?.bins,
            sampleCount = result?.sampleCount,
            originPackage = result?.originPackage
        )
        startActivity(AppRoutes.twaIntent(this, uri, skipAutoHealthSync = true))
        finish()
    }

    companion object {
        const val STATUS_OK = "ok"
        const val STATUS_EMPTY = "empty"
        const val STATUS_DENIED = "denied"
        const val STATUS_UNAVAILABLE = "unavailable"
        const val STATUS_UPDATE_REQUIRED = "update_required"
        const val STATUS_FAILED = "failed"

        private const val TAG = "HealthConnectMeditationHr"
        private const val EXTRA_SOURCE = "extra_source"
        private const val EXTRA_RETURN_TO = "extra_return_to"
        private const val EXTRA_START = "extra_start"
        private const val EXTRA_END = "extra_end"
        private const val EXTRA_FOR = "extra_for"
        // 명상은 5분이다. 일시정지를 넉넉히 쳐도 한 시간을 넘지 않는다.
        private const val MAX_PRACTICE_MILLIS = 60 * 60_000L
        // 오늘 명상만 묻는다. 자정 넘어 다시 열어도 되게 하루 반.
        private const val MAX_AGE_MILLIS = 36 * 60 * 60_000L

        fun createIntent(
            context: Context,
            source: String,
            returnTo: Uri,
            startEpochMillis: Long,
            endEpochMillis: Long,
            forKey: String?
        ): Intent =
            Intent(context, HealthConnectMeditationHrActivity::class.java).apply {
                putExtra(EXTRA_SOURCE, source)
                putExtra(EXTRA_RETURN_TO, returnTo.toString())
                putExtra(EXTRA_START, startEpochMillis)
                putExtra(EXTRA_END, endEpochMillis)
                putExtra(EXTRA_FOR, forKey)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
    }
}
