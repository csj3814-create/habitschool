package com.habitschool.app.health

import android.content.Context

/**
 * 다음에 앱을 열 때 심박을 채울 명상 하나 (1.0.21, 2026-12-17 대표).
 *
 * 명상은 손을 대지 않은 채 끝난다. 그때 웹이 앱 주소를 부르면 크롬이 앱 화면을 닫고(2026-12-16 v647 사고),
 * 워치도 심박을 아직 안 넘겼을 수 있다. 그래서 「시작」을 누를 때 시각만 적어 두고, 다음에 앱을 열 때 읽는다.
 * 웹은 건강정보에 동의한 회원의 명상만 적는다. 새로 적으면 앞의 것은 지워진다.
 */
class MeditationWatchStore(context: Context) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun remember(window: MeditationWatchWindow) {
        prefs.edit()
            .putLong(KEY_START, window.startMillis)
            .putLong(KEY_END, window.endMillis)
            .putString(KEY_FOR, window.forKey)
            .apply()
    }

    fun read(): MeditationWatchWindow? {
        val forKey = prefs.getString(KEY_FOR, null) ?: return null
        return MeditationWatchWindow(prefs.getLong(KEY_START, 0L), prefs.getLong(KEY_END, 0L), forKey)
    }

    fun clear() {
        prefs.edit().clear().apply()
    }

    private companion object {
        const val PREFS_NAME = "habitschool_meditation_watch"
        const val KEY_START = "start"
        const val KEY_END = "end"
        const val KEY_FOR = "for"
    }
}

/** 명상 연습 구간. [forKey] 는 웹이 준 마친 시각이고 그대로 돌려준다. */
data class MeditationWatchWindow(val startMillis: Long, val endMillis: Long, val forKey: String) {
    enum class Due { WAIT, READ, EXPIRED }

    /** 「시작」·「이어서」를 막 누른 명상인가. 누구든 주소를 만들 수 있으니 범위를 본다. */
    fun isJustStarted(nowMillis: Long): Boolean =
        forKey.isNotBlank() &&
            endMillis > startMillis &&
            endMillis - startMillis <= MAX_PRACTICE_MILLIS &&
            endMillis > nowMillis &&
            endMillis <= nowMillis + MAX_PRACTICE_MILLIS + START_SLACK_MILLIS

    fun due(nowMillis: Long): Due = when {
        nowMillis < endMillis -> Due.WAIT
        nowMillis > endMillis + MAX_AGE_MILLIS -> Due.EXPIRED
        else -> Due.READ
    }

    /** 처음 1분과 마지막 1분에 모두 심박이 있는가. 없으면 워치가 덜 넘긴 것이라 다음에 다시 읽는다. */
    fun isCoveredBy(result: MeditationHeartRateCodec.Result): Boolean {
        fun hasBeat(from: Long, to: Long) = result.bins.withIndex().any { (index, bpm) ->
            bpm > 0 && result.windowStartMillis + index * MeditationHeartRateCodec.BUCKET_MILLIS +
                MeditationHeartRateCodec.BUCKET_MILLIS / 2 in from..to
        }
        // 웹(js/meditation-hr.js computeMeditationHrChange)의 처음·끝 자리와 같다.
        return hasBeat(startMillis - EDGE_SLACK_MILLIS, startMillis + EDGE_MILLIS) &&
            hasBeat(endMillis - EDGE_MILLIS, endMillis + EDGE_SLACK_MILLIS)
    }

    companion object {
        // 명상은 5분이다. 길이를 넉넉히 두되, 심박 칸이 주소를 길게 만들지 않게 막는다.
        const val MAX_PRACTICE_MILLIS = 20 * 60_000L
        // 저녁 명상을 다음 날 밤에 열어도 되게 하루 반. 단추로 가져올 때와 같다.
        const val MAX_AGE_MILLIS = 36 * 60 * 60_000L
        private const val START_SLACK_MILLIS = 60_000L
        private const val EDGE_MILLIS = 60_000L
        private const val EDGE_SLACK_MILLIS = 30_000L
    }
}
