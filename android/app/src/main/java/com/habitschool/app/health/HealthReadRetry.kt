package com.habitschool.app.health

import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

/**
 * Health Connect 를 읽다 예외가 나면 잠깐 쉬고 다시 읽는다 (1.0.20, 2026-12-16).
 *
 * 권한을 막 허락한 직후의 첫 읽기가 예외로 끝나 「동기화에 실패했어요」 창이 떴고, 「다시 동기화」를
 * 누르면 바로 됐다(2026-12-04 시연 영상 27~31초). 사람이 누르던 그 한 번을 대신 한다.
 * 끝까지 안 되면 마지막 예외를 그대로 던진다 — 부르는 쪽의 실패 화면은 전과 같다.
 */
object HealthReadRetry {
    private const val TAG = "HealthReadRetry"
    private val RETRY_DELAYS_MILLIS = longArrayOf(700L, 1_500L)

    suspend fun <T> run(block: suspend () -> T): T {
        for (waitMillis in RETRY_DELAYS_MILLIS) {
            try {
                return block()
            } catch (cancelled: CancellationException) {
                throw cancelled // 화면이 닫혔다. 다시 읽지 않는다.
            } catch (error: Exception) {
                Log.w(TAG, "health read failed, retrying in ${waitMillis}ms", error)
                delay(waitMillis)
            }
        }
        return block()
    }
}
