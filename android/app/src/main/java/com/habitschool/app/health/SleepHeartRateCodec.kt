package com.habitschool.app.health

import kotlin.math.roundToInt

/**
 * 잠 한 조각의 심박을 평균·최저 두 숫자로 줄인다 (1.0.20, 2026-12-17 워치 연동 계획 2단계).
 *
 * 5분 칸 평균을 먼저 낸다. 최저는 **가장 낮은 5분 평균**이다 — 워치가 한 번 잘못 잰 값이
 * 그대로 최저 심박이 되지 않는다. 평균도 칸끼리 내서, 촘촘히 잰 때가 더 크게 세지지 않는다.
 * 얼마나 쟀는지는 칸 수([Result.buckets])로 보낸다. 믿을 만한지는 웹이 밤 전체로 판단한다
 * (js/health-connect-activity.js nightHeartRate).
 */
object SleepHeartRateCodec {
    const val BUCKET_MILLIS = 5 * 60_000L

    data class Result(val avgBpm: Int, val minBpm: Int, val buckets: Int)

    /** (시각, 심박) 표본 → 요약. 이 잠 안의 쓸 표본이 없으면 null. */
    fun summarize(samples: List<Pair<Long, Double>>, startMillis: Long, endMillis: Long): Result? {
        if (endMillis <= startMillis) return null
        val averages = samples
            .filter { (time, bpm) -> time in startMillis..endMillis && bpm.isFinite() && bpm in 30.0..230.0 }
            .groupBy { (time, _) -> (time - startMillis) / BUCKET_MILLIS }
            .values
            .map { bucket -> bucket.sumOf { it.second } / bucket.size }
        if (averages.isEmpty()) return null
        return Result(
            avgBpm = averages.average().roundToInt(),
            minBpm = averages.min().roundToInt(),
            buckets = averages.size
        )
    }
}
