package com.habitschool.app.health

import kotlin.math.roundToInt

/**
 * 명상 한 번 앞뒤의 심박을 웹으로 보낼 짧은 숫자 줄로 줄인다 (1.0.20, 2026-12-15 워치 연동 계획 1단계).
 *
 * 한 사람이 워치 두 개를 차거나 휴대폰 앱이 따로 심박을 쓰면 같은 시각의 값이 겹친다.
 * 섞어 평균을 내면 어느 기기의 변화인지 알 수 없으니, 이 창에서 표본이 가장 많은 출처 하나만 쓴다.
 * 표본은 15초 칸 평균으로 줄인다 — 5분 명상 앞뒤 창(약 8분)이 32칸이라 주소에 실어도 짧다.
 * 계산(처음 1분과 마지막 1분 비교)은 웹(js/meditation-hr.js)이 한다.
 */
object MeditationHeartRateCodec {
    const val BUCKET_MILLIS = 15_000L
    // 명상은 5분이다. 앞뒤 여유를 더해도 이보다 길면 주소가 길어지고 명상이 아니다.
    const val MAX_WINDOW_MILLIS = 70 * 60_000L
    const val LEAD_MILLIS = 2 * 60_000L
    const val TAIL_MILLIS = 60_000L

    data class Sample(val origin: String, val timeMillis: Long, val bpm: Double)

    data class Result(
        val originPackage: String,
        val windowStartMillis: Long,
        val bins: IntArray,
        val sampleCount: Int
    )

    /** 표본이 가장 많은 출처의 15초 칸 평균. 쓸 표본이 없으면 null. */
    fun summarize(samples: List<Sample>, windowStartMillis: Long, windowEndMillis: Long): Result? {
        val span = windowEndMillis - windowStartMillis
        if (span <= 0 || span > MAX_WINDOW_MILLIS) return null
        val inWindow = samples.filter { s ->
            s.timeMillis in windowStartMillis..windowEndMillis && s.bpm.isFinite() && s.bpm in 30.0..230.0
        }
        if (inWindow.isEmpty()) return null
        // 표본 수가 같으면 패키지 이름 순 — 같은 입력에는 늘 같은 출처를 고른다.
        val origin = inWindow.groupingBy { it.origin }.eachCount()
            .entries
            .sortedWith(compareByDescending<Map.Entry<String, Int>> { it.value }.thenBy { it.key })
            .first().key
        val picked = inWindow.filter { it.origin == origin }
        val bucketCount = ((span + BUCKET_MILLIS - 1) / BUCKET_MILLIS).toInt().coerceAtLeast(1)
        val sums = DoubleArray(bucketCount)
        val counts = IntArray(bucketCount)
        picked.forEach { s ->
            val i = ((s.timeMillis - windowStartMillis) / BUCKET_MILLIS).toInt().coerceIn(0, bucketCount - 1)
            sums[i] += s.bpm
            counts[i] += 1
        }
        val bins = IntArray(bucketCount) { i -> if (counts[i] > 0) (sums[i] / counts[i]).roundToInt() else 0 }
        return Result(
            originPackage = origin,
            windowStartMillis = windowStartMillis,
            bins = bins,
            sampleCount = picked.size
        )
    }
}
