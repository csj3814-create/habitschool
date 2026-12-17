package com.habitschool.app.health

import org.json.JSONObject

/**
 * 앱을 열 때 함께 보내는 최근 체성분 (1.0.21). 웹이 잰 날짜로 저장한다.
 *
 * 키 이름을 바꾸면 js/health-connect-body.js 의 parseHealthConnectLaunchBody 도 같이 바꾼다
 * (tests/health-connect-launch-body.test.js 가 맞춰 본다). 키(신장)는 보내지 않는다 —
 * 잰 값이 아니라 설정값이라, 회원이 「헬스커넥트」 단추로 가져올 때만 쓴다.
 */
object HealthConnectBodyCodec {
    fun toJson(body: HealthConnectBodySnapshot): String? {
        val measuredAt = body.measuredAtEpochMillis ?: return null
        if (!body.hasAnyValue()) return null
        return JSONObject()
            .put("v", 1)
            .put("at", measuredAt)
            .put("origin", body.originPackage.orEmpty())
            .apply {
                body.weightKg?.let { put("w", round(it, 100)) }
                body.bodyFatPercent?.let { put("bf", round(it, 10)) }
                body.basalKcalPerDay?.let { put("bmr", round(it, 1)) }
            }
            .toString()
    }

    private fun round(value: Double, scale: Int): Double = Math.round(value * scale).toDouble() / scale
}
