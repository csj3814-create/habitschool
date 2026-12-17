package com.habitschool.app.health

import android.net.Uri
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.SleepSessionRecord
import org.json.JSONArray
import org.json.JSONObject

/**
 * Health Connect 에서 읽은 수면·운동 원본. 걸음수와 함께 웹으로 간다.
 *
 * 여기서는 고르지 않는다. 어느 잠이 '어젯밤'인지, 어느 운동이 걸음수와 겹치는지는
 * 웹(js/health-connect-activity.js)이 정한다 — 그쪽에 테스트가 있다. 네이티브는
 * 읽은 것을 그대로 옮긴다.
 */
data class HealthConnectSleepSession(
    val startEpochMillis: Long,
    val endEpochMillis: Long,
    val asleepMinutes: Int,
    val awakeMinutes: Int,
    val deepMinutes: Int,
    val remMinutes: Int,
    val lightMinutes: Int,
    val hasStages: Boolean,
    val originPackage: String,
    // 단계 조각 [시작(세션 시작부터 분), 길이(분), 종류 코드]. 시간축 수면 그래프용 (2026-11-27).
    val stageSegments: List<IntArray> = emptyList(),
    // 1.0.20: 자는 동안 심박 요약. 권한·기록이 없거나 제때 못 읽으면 null.
    val heartRate: SleepHeartRateCodec.Result? = null
)

data class HealthConnectExerciseSession(
    val typeKey: String,
    val startEpochMillis: Long,
    val endEpochMillis: Long,
    val activeKcal: Int? = null,
    val distanceMeters: Int? = null,
    val originPackage: String,
    // 1.0.16: 동선 모양 [x, y, …] (0~1000), 분당 심박, 1km 페이스(초). WorkoutDetailCodec 참고.
    // 동선은 1.0.18, 페이스는 1.0.19 부터 읽지 않아 늘 비어 있다(비어 있으면 웹으로 보내지 않는다).
    val route: IntArray = IntArray(0),
    val heartRate: IntArray = IntArray(0),
    val pace: IntArray = IntArray(0)
)

data class HealthConnectActivitySnapshot(
    val sleepSessions: List<HealthConnectSleepSession> = emptyList(),
    val exerciseSessions: List<HealthConnectExerciseSession> = emptyList(),
    // 1.0.21: 어제 시작한 운동. 제때 못 읽으면 일부만 있거나 비어 있다.
    val previousDayExerciseSessions: List<HealthConnectExerciseSession> = emptyList(),
    val sleepGranted: Boolean = false,
    val exerciseGranted: Boolean = false,
    val syncedAtEpochMillis: Long = 0L
) {
    fun hasAnyPermission(): Boolean = sleepGranted || exerciseGranted
}

object HealthConnectActivityCodec {
    // 주소 길이를 지킨다. 하루 운동이 이보다 많을 일은 드물다.
    const val MAX_SESSIONS = 12

    // 주소가 8,192자를 넘으면 Hosting 이 414 로 거절해 앱이 열리지 않는다(2026-12-17 확인: 7,900자 200, 8,300자 414).
    // 걸음수·체성분 등 나머지 칸이 쓸 자리를 남긴다. 주소에 들어간 뒤(퍼센트 인코딩)의 길이다.
    private const val MAX_ENCODED_LENGTH = 6_500

    /**
     * 웹이 읽는 모양. 키 이름을 바꾸면 js/health-connect-activity.js 도 같이 바꾼다
     * (tests/health-connect-activity.test.js 가 둘을 맞춰 본다).
     */
    fun toJson(snapshot: HealthConnectActivitySnapshot): String? {
        if (!snapshot.hasAnyPermission()) return null
        val root = JSONObject()
            .put("v", 1)
            .put("syncedAt", snapshot.syncedAtEpochMillis)
            .put("sleepOk", snapshot.sleepGranted)
            .put("exerciseOk", snapshot.exerciseGranted)

        // 자리가 모자라면 그림용 자세한 값(단계 조각·심박)부터 빼고, 그래도 넘치면 그 기록을 뺀다.
        // 어제 운동을 맨 뒤에 두어 오늘 것이 먼저 자리를 쓴다.
        var left = MAX_ENCODED_LENGTH - encodedLength(root)
        fun fill(key: String, items: List<Pair<JSONObject, String>>) {
            val out = JSONArray()
            items.take(MAX_SESSIONS).forEach { (item, detailKey) ->
                if (encodedLength(item) > left) item.remove(detailKey)
                val size = encodedLength(item) + ENCODED_COMMA
                if (size > left) return@forEach
                left -= size
                out.put(item)
            }
            root.put(key, out)
        }
        fill("sleep", snapshot.sleepSessions.map { sleepJson(it) to "seg" })
        fill("exercise", snapshot.exerciseSessions.map { exerciseJson(it) to "hr" })
        fill("prev", snapshot.previousDayExerciseSessions.map { exerciseJson(it) to "hr" })
        return root.toString()
    }

    private const val ENCODED_COMMA = 3

    private fun encodedLength(json: JSONObject): Int = Uri.encode(json.toString()).length

    private fun sleepJson(s: HealthConnectSleepSession): JSONObject =
        JSONObject()
            .put("start", s.startEpochMillis)
            .put("end", s.endEpochMillis)
            .put("asleep", s.asleepMinutes)
            .put("awake", s.awakeMinutes)
            .put("deep", s.deepMinutes)
            .put("rem", s.remMinutes)
            .put("light", s.lightMinutes)
            .put("staged", s.hasStages)
            .put("origin", s.originPackage)
            .apply {
                if (s.stageSegments.isNotEmpty()) {
                    val seg = JSONArray()
                    s.stageSegments.forEach { seg.put(JSONArray().put(it[0]).put(it[1]).put(it[2])) }
                    put("seg", seg)
                }
                s.heartRate?.let {
                    put("hrAvg", it.avgBpm)
                    put("hrMin", it.minBpm)
                    put("hrN", it.buckets)
                }
            }

    private fun exerciseJson(e: HealthConnectExerciseSession): JSONObject =
        JSONObject()
            .put("type", e.typeKey)
            .put("start", e.startEpochMillis)
            .put("end", e.endEpochMillis)
            .apply {
                e.activeKcal?.let { put("kcal", it) }
                e.distanceMeters?.let { put("dist", it) }
                if (e.route.isNotEmpty()) put("route", JSONArray().apply { e.route.forEach { put(it) } })
                if (e.heartRate.isNotEmpty()) put("hr", JSONArray().apply { e.heartRate.forEach { put(it) } })
                if (e.pace.isNotEmpty()) put("pace", JSONArray().apply { e.pace.forEach { put(it) } })
            }
            .put("origin", e.originPackage)

    /**
     * 수면 단계로 잔 시간을 나눈다. 깸·침대 밖·침대에서 깸은 잔 시간이 아니다.
     * 단계가 없는 기록(시작·끝만 있는 것)은 전체를 잔 시간으로 본다.
     */
    fun summarizeSleep(record: SleepSessionRecord): HealthConnectSleepSession {
        var asleep = 0L
        var awake = 0L
        var deep = 0L
        var rem = 0L
        var light = 0L
        record.stages.forEach { stage ->
            val millis = (stage.endTime.toEpochMilli() - stage.startTime.toEpochMilli()).coerceAtLeast(0L)
            when (stage.stage) {
                SleepSessionRecord.STAGE_TYPE_AWAKE,
                SleepSessionRecord.STAGE_TYPE_OUT_OF_BED,
                SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> awake += millis
                SleepSessionRecord.STAGE_TYPE_DEEP -> { deep += millis; asleep += millis }
                SleepSessionRecord.STAGE_TYPE_REM -> { rem += millis; asleep += millis }
                SleepSessionRecord.STAGE_TYPE_LIGHT -> { light += millis; asleep += millis }
                else -> asleep += millis
            }
        }
        val start = record.startTime.toEpochMilli()
        val end = record.endTime.toEpochMilli()
        val hasStages = record.stages.isNotEmpty()
        if (!hasStages) asleep = (end - start).coerceAtLeast(0L)
        val segments = if (hasStages) stageSegments(record, start) else emptyList()
        return HealthConnectSleepSession(
            startEpochMillis = start,
            endEpochMillis = end,
            asleepMinutes = toMinutes(asleep),
            awakeMinutes = toMinutes(awake),
            deepMinutes = toMinutes(deep),
            remMinutes = toMinutes(rem),
            lightMinutes = toMinutes(light),
            hasStages = hasStages,
            originPackage = record.metadata.dataOrigin.packageName,
            stageSegments = segments
        )
    }

    // 웹(js/health-connect-activity.js SLEEP_STAGE_CODES)과 같은 번호.
    const val STAGE_CODE_SLEEPING = 0
    const val STAGE_CODE_AWAKE = 1
    const val STAGE_CODE_LIGHT = 2
    const val STAGE_CODE_DEEP = 3
    const val STAGE_CODE_REM = 4
    // 주소 길이를 지킨다. 밤 하나에 조각이 이보다 많으면 짧은 것부터 이웃에 합친다.
    const val MAX_STAGE_SEGMENTS = 60

    private fun stageCode(stage: Int): Int = when (stage) {
        SleepSessionRecord.STAGE_TYPE_AWAKE,
        SleepSessionRecord.STAGE_TYPE_OUT_OF_BED,
        SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> STAGE_CODE_AWAKE
        SleepSessionRecord.STAGE_TYPE_LIGHT -> STAGE_CODE_LIGHT
        SleepSessionRecord.STAGE_TYPE_DEEP -> STAGE_CODE_DEEP
        SleepSessionRecord.STAGE_TYPE_REM -> STAGE_CODE_REM
        else -> STAGE_CODE_SLEEPING
    }

    /** 단계를 [시작 분, 길이 분, 코드] 로. 같은 단계가 이어지면 하나로 합친다. */
    fun stageSegments(record: SleepSessionRecord, sessionStartMillis: Long): List<IntArray> {
        val merged = mutableListOf<IntArray>()
        record.stages.sortedBy { it.startTime }.forEach { stage ->
            val from = ((stage.startTime.toEpochMilli() - sessionStartMillis) / 60_000L).toInt().coerceAtLeast(0)
            val length = toMinutes(stage.endTime.toEpochMilli() - stage.startTime.toEpochMilli())
            if (length <= 0) return@forEach
            val code = stageCode(stage.stage)
            val last = merged.lastOrNull()
            if (last != null && last[2] == code && from <= last[0] + last[1] + 1) {
                last[1] = (from + length) - last[0]
            } else {
                merged += intArrayOf(from, length, code)
            }
        }
        while (merged.size > MAX_STAGE_SEGMENTS) {
            val i = merged.indices.minByOrNull { merged[it][1] } ?: break
            val target = if (i > 0) i - 1 else i + 1
            val keep = merged[target]
            val drop = merged[i]
            val begin = minOf(keep[0], drop[0])
            val finish = maxOf(keep[0] + keep[1], drop[0] + drop[1])
            keep[0] = begin
            keep[1] = finish - begin
            merged.removeAt(i)
        }
        return merged
    }

    /**
     * 운동 종류는 숫자 대신 이름으로 보낸다. 숫자는 라이브러리 상수라 웹에서 외워
     * 두면 어긋나도 모른다. 여기 없는 종류는 "other" 로 가고 웹은 '운동'이라 부른다.
     */
    fun exerciseTypeKey(type: Int): String = EXERCISE_TYPE_KEYS[type] ?: "other"

    private fun toMinutes(millis: Long): Int = ((millis + 30_000L) / 60_000L).toInt()

    private val EXERCISE_TYPE_KEYS: Map<Int, String> = mapOf(
        ExerciseSessionRecord.EXERCISE_TYPE_WALKING to "walking",
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING to "running",
        ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL to "running_treadmill",
        ExerciseSessionRecord.EXERCISE_TYPE_HIKING to "hiking",
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING to "stair_climbing",
        ExerciseSessionRecord.EXERCISE_TYPE_STAIR_CLIMBING_MACHINE to "stair_climbing_machine",
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING to "biking",
        ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY to "biking_stationary",
        ExerciseSessionRecord.EXERCISE_TYPE_ELLIPTICAL to "elliptical",
        ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE to "rowing_machine",
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL to "swimming_pool",
        ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER to "swimming_open_water",
        ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING to "strength_training",
        ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING to "weightlifting",
        ExerciseSessionRecord.EXERCISE_TYPE_CALISTHENICS to "calisthenics",
        ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING to "hiit",
        ExerciseSessionRecord.EXERCISE_TYPE_BOOT_CAMP to "boot_camp",
        ExerciseSessionRecord.EXERCISE_TYPE_EXERCISE_CLASS to "exercise_class",
        ExerciseSessionRecord.EXERCISE_TYPE_PILATES to "pilates",
        ExerciseSessionRecord.EXERCISE_TYPE_YOGA to "yoga",
        ExerciseSessionRecord.EXERCISE_TYPE_STRETCHING to "stretching",
        ExerciseSessionRecord.EXERCISE_TYPE_DANCING to "dancing",
        ExerciseSessionRecord.EXERCISE_TYPE_MARTIAL_ARTS to "martial_arts",
        ExerciseSessionRecord.EXERCISE_TYPE_BOXING to "boxing",
        ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON to "badminton",
        ExerciseSessionRecord.EXERCISE_TYPE_TENNIS to "tennis",
        ExerciseSessionRecord.EXERCISE_TYPE_TABLE_TENNIS to "table_tennis",
        ExerciseSessionRecord.EXERCISE_TYPE_SQUASH to "squash",
        ExerciseSessionRecord.EXERCISE_TYPE_GOLF to "golf",
        ExerciseSessionRecord.EXERCISE_TYPE_SOCCER to "soccer",
        ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL to "basketball",
        ExerciseSessionRecord.EXERCISE_TYPE_VOLLEYBALL to "volleyball",
        ExerciseSessionRecord.EXERCISE_TYPE_BASEBALL to "baseball",
        ExerciseSessionRecord.EXERCISE_TYPE_ROCK_CLIMBING to "rock_climbing",
        ExerciseSessionRecord.EXERCISE_TYPE_SKIING to "skiing",
        ExerciseSessionRecord.EXERCISE_TYPE_SNOWBOARDING to "snowboarding",
        ExerciseSessionRecord.EXERCISE_TYPE_SKATING to "skating",
        ExerciseSessionRecord.EXERCISE_TYPE_GUIDED_BREATHING to "guided_breathing",
        ExerciseSessionRecord.EXERCISE_TYPE_WHEELCHAIR to "wheelchair",
        ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT to "other"
    )
}
