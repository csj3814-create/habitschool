package com.habitschool.app.health

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BasalMetabolicRateRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeightRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import kotlin.reflect.KClass
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withTimeoutOrNull

enum class HealthConnectAvailabilityState {
    AVAILABLE,
    UPDATE_REQUIRED,
    UNAVAILABLE
}

data class HealthConnectSnapshot(
    val stepsCount: Long? = null,
    val allOriginsStepsCount: Long? = null,
    val syncedAtEpochMillis: Long = 0L,
    val availabilityState: HealthConnectAvailabilityState = HealthConnectAvailabilityState.UNAVAILABLE,
    val permissionGranted: Boolean = false,
    val dataOriginPackageName: String? = null,
    val dataOriginLabel: String? = null
)

/**
 * Health Connect 에서 읽은 가장 최근 체성분.
 *
 * 읽는 것은 체중·체지방률·기초대사량·키 넷이다. **골격근량과 내장지방은 Health Connect 규격에 없다.**
 * 1.0.17(20): 제지방량·골량·체수분은 읽지 않는다. 플레이가 1.0.15 를 '과도한 데이터 액세스(최소 범위)' 로
 * 거부했다(2026-11-30) — 체성분 기록 상세에만 보여 심사에서 쓰이는 곳을 확인하지 못했다.
 * 웹은 옛 앱(1.0.16 이하)이 보내는 값을 위해 hcLeanMass·hcBoneMass·hcBodyWater 를 계속 받는다.
 */
data class HealthConnectBodySnapshot(
    val weightKg: Double? = null,
    val bodyFatPercent: Double? = null,
    val basalKcalPerDay: Double? = null,
    val heightCm: Double? = null,
    val measuredAtEpochMillis: Long? = null,
    val originPackage: String? = null
) {
    // 키만 있으면 측정이 아니다 — 가져올 체성분이 없는 것으로 본다.
    fun hasAnyValue(): Boolean =
        weightKg != null || bodyFatPercent != null || basalKcalPerDay != null
}

class HealthConnectManager(private val context: Context) {
    fun getAvailability(): HealthConnectAvailabilityState =
        when (HealthConnectClient.getSdkStatus(context, PROVIDER_PACKAGE_NAME)) {
            HealthConnectClient.SDK_AVAILABLE -> HealthConnectAvailabilityState.AVAILABLE
            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> HealthConnectAvailabilityState.UPDATE_REQUIRED
            else -> HealthConnectAvailabilityState.UNAVAILABLE
        }

    fun buildProviderInstallIntent(): Intent? {
        if (getAvailability() != HealthConnectAvailabilityState.UPDATE_REQUIRED) return null
        val uriString = "market://details?id=$PROVIDER_PACKAGE_NAME&url=healthconnect%3A%2F%2Fonboarding"
        return Intent(Intent.ACTION_VIEW).apply {
            setPackage("com.android.vending")
            data = Uri.parse(uriString)
            putExtra("overlay", true)
            putExtra("callerId", context.packageName)
        }
    }

    suspend fun hasRequiredPermissions(): Boolean {
        val client = getClientOrNull() ?: return false
        return client.permissionController.getGrantedPermissions().containsAll(requiredPermissions)
    }

    suspend fun hasAnyBodyPermission(): Boolean {
        val client = getClientOrNull() ?: return false
        return client.permissionController.getGrantedPermissions().any { it in bodyPermissions }
    }

    /**
     * 체성분 단추로 한 번이라도 읽었는가. 그 단추는 웹에서 건강정보 동의를 한 회원에게만 열린다.
     * 앱을 열 때의 자동 읽기는 이 뒤에만 한다 — Health Connect 설정에서 권한만 켠 사람의 체중을
     * 동의 없이 읽지 않는다(개인정보처리방침 1-라).
     */
    fun isBodyImportUsed(): Boolean = bodyPrefs().getBoolean(KEY_BODY_IMPORT_USED, false)

    fun markBodyImportUsed() {
        bodyPrefs().edit().putBoolean(KEY_BODY_IMPORT_USED, true).apply()
    }

    private fun bodyPrefs() = context.getSharedPreferences(BODY_PREFS_NAME, Context.MODE_PRIVATE)

    suspend fun hasHeartRatePermission(): Boolean {
        val client = getClientOrNull() ?: return false
        return client.permissionController.getGrantedPermissions().containsAll(meditationHeartRatePermissions)
    }

    /**
     * 명상 앞뒤 창의 심박 표본 전부 (1.0.20). 운동 심박과 같은 권한이다 — 새 권한을 더하지 않는다.
     * 어느 출처를 쓸지는 [MeditationHeartRateCodec.summarize] 가 고른다.
     */
    suspend fun readHeartRateSamples(windowStartMillis: Long, windowEndMillis: Long): List<MeditationHeartRateCodec.Sample> {
        val client = getClientOrNull() ?: return emptyList()
        return readHeartRateRecords(
            client = client,
            start = Instant.ofEpochMilli(windowStartMillis),
            end = Instant.ofEpochMilli(windowEndMillis),
            leadMinutes = RESTING_HEART_RATE_LEAD_MINUTES
        ).flatMap { record ->
            val origin = record.metadata.dataOrigin.packageName
            record.samples.map { sample ->
                MeditationHeartRateCodec.Sample(origin, sample.time.toEpochMilli(), sample.beatsPerMinute.toDouble())
            }
        }
    }

    /**
     * [start]~[end] 에 걸친 심박 기록. [leadMinutes] 만큼 앞에서 시작한 기록까지 함께 읽는다.
     *
     * Health Connect 는 기록을 **시작 시각으로만** 거른다(AOSP RecordHelper.getReadTableWhereClause).
     * 창보다 몇 초라도 먼저 시작한 기록은 창 안의 표본까지 통째로 빠진다 — 12-04 13분 달리기의
     * 첫 칸이 비었다. 창 밖 표본은 부르는 쪽의 순수 함수(WorkoutDetailCodec·MeditationHeartRateCodec)가 버린다.
     */
    private suspend fun readHeartRateRecords(
        client: HealthConnectClient,
        start: Instant,
        end: Instant,
        leadMinutes: Long,
        dataOriginFilter: Set<DataOrigin> = emptySet()
    ): List<HeartRateRecord> {
        val range = TimeRangeFilter.between(start.minus(leadMinutes, ChronoUnit.MINUTES), end)
        val out = mutableListOf<HeartRateRecord>()
        var pageToken: String? = null
        var pages = 0
        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = HeartRateRecord::class,
                    timeRangeFilter = range,
                    dataOriginFilter = dataOriginFilter,
                    pageToken = pageToken
                )
            )
            out += response.records
            pageToken = response.pageToken
            pages += 1
        } while (!pageToken.isNullOrBlank() && pages < MAX_HEART_RATE_PAGES)
        return out
    }

    /**
     * 최근 [lookbackDays]일(보통 180일) 안의 가장 최근 측정 하나.
     *
     * 항목마다 "가장 최근" 을 따로 고르면 오늘 잰 체중과 석 달 전 체지방률이 한 기록으로
     * 묶인다. 그래서 기준 기록을 하나 정하고, 그와 [SAME_MEASUREMENT_WINDOW_HOURS] 안에
     * 있는 값만 함께 보낸다. 기준은 체중이다 — 체성분 저울은 한 번에 모두 쓰고, 체중이
     * 가장 흔하게 남는 값이다. 체중이 없으면 남은 것 중 가장 최근 것이 기준이다.
     *
     * 키는 측정이 아니라 한 번 넣어 두는 설정값이라 시각을 따지지 않는다.
     */
    suspend fun readLatestBodyComposition(
        lookbackDays: Long = BODY_LOOKBACK_DAYS,
        includeHeight: Boolean = true
    ): HealthConnectBodySnapshot {
        val client = getClientOrNull() ?: return HealthConnectBodySnapshot()
        val granted = client.permissionController.getGrantedPermissions()
        val end = Instant.now()
        val start = end.minus(lookbackDays, ChronoUnit.DAYS)

        suspend fun <T : Record> latest(type: KClass<T>, from: Instant = start): T? {
            if (HealthPermission.getReadPermission(type) !in granted) return null
            return client.readRecords(
                ReadRecordsRequest(
                    recordType = type,
                    timeRangeFilter = TimeRangeFilter.between(from, end),
                    ascendingOrder = false,
                    pageSize = 1
                )
            ).records.firstOrNull()
        }

        val weight = latest(WeightRecord::class)
        val bodyFat = latest(BodyFatRecord::class)
        val bmr = latest(BasalMetabolicRateRecord::class)
        val height = if (!includeHeight) null else
            latest(HeightRecord::class, end.minus(HEIGHT_LOOKBACK_DAYS, ChronoUnit.DAYS))

        val timed: List<Pair<Instant, String>> = listOfNotNull(
            bodyFat?.let { it.time to it.metadata.dataOrigin.packageName },
            bmr?.let { it.time to it.metadata.dataOrigin.packageName }
        )
        val anchor: Pair<Instant, String>? = weight?.let { it.time to it.metadata.dataOrigin.packageName }
            ?: timed.maxByOrNull { it.first }

        fun sameMeasurement(time: Instant): Boolean {
            val at = anchor?.first ?: return false
            return kotlin.math.abs(ChronoUnit.MINUTES.between(at, time)) <= SAME_MEASUREMENT_WINDOW_HOURS * 60
        }

        return HealthConnectBodySnapshot(
            weightKg = weight?.weight?.inKilograms,
            bodyFatPercent = bodyFat?.takeIf { sameMeasurement(it.time) }?.percentage?.value,
            basalKcalPerDay = bmr?.takeIf { sameMeasurement(it.time) }?.basalMetabolicRate?.inKilocaloriesPerDay,
            heightCm = height?.height?.inMeters?.let { it * 100 },
            measuredAtEpochMillis = anchor?.first?.toEpochMilli(),
            originPackage = anchor?.second
        )
    }

    /**
     * 이 빌드의 매니페스트에 선언된 수면·운동 권한. 선언하지 않은 권한은 요청해도
     * 받을 수 없고, 권한 창에 이상한 빈 항목만 남긴다. 1.0.9(12)까지는 비어 있다 —
     * 프로덕션 액세스 재신청 전에 건강 권한을 늘리지 않기로 했다.
     */
    fun declaredActivityPermissions(): Set<String> {
        val declared = runCatching {
            @Suppress("DEPRECATION")
            context.packageManager
                .getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
                .requestedPermissions
                ?.toSet()
        }.getOrNull() ?: emptySet()
        return (activityPermissions + workoutDetailPermissions).filterTo(mutableSetOf()) { it in declared }
    }

    suspend fun hasAllDeclaredActivityPermissions(): Boolean {
        val declared = declaredActivityPermissions()
        if (declared.isEmpty()) return true
        val client = getClientOrNull() ?: return false
        return client.permissionController.getGrantedPermissions().containsAll(declared)
    }

    /**
     * 오늘 기록에 쓸 수면·운동을 읽는다. 허락된 것만 읽고, 하나가 실패해도 다른
     * 하나는 보낸다 — 운동을 못 읽었다고 수면까지 버리지 않는다.
     *
     * 수면은 어제 정오부터 지금까지 끝난 세션을 전부 보낸다. 어느 것이 어젯밤인지는
     * 웹이 고른다(깬 날짜 기준). 운동은 오늘 0시 이후 시작한 세션이다.
     *
     * 자는 동안 심박은 곁다리다. 운동과 나란히 읽고 [sleepHeartRateBudgetMillis] 안에 못 끝내면
     * 심박만 빼고 보낸다 — 앱을 열 때는 전체가 1.5초라, 심박 때문에 수면·운동까지 잃으면 안 된다.
     *
     * 어제 시작한 운동은 시작한 뒤 [previousDayDeadlineMillis] 까지만 읽는다(같은 이유).
     */
    suspend fun readTodayActivity(
        sleepHeartRateBudgetMillis: Long = SLEEP_HEART_RATE_BUDGET_MILLIS,
        previousDayDeadlineMillis: Long = PREVIOUS_DAY_DEADLINE_MILLIS
    ): HealthConnectActivitySnapshot = coroutineScope {
        val startedAt = SystemClock.elapsedRealtime()
        val client = getClientOrNull() ?: return@coroutineScope HealthConnectActivitySnapshot()
        val granted = client.permissionController.getGrantedPermissions()
        val sleepGranted = HealthPermission.getReadPermission(SleepSessionRecord::class) in granted
        val exerciseGranted = HealthPermission.getReadPermission(ExerciseSessionRecord::class) in granted
        val heartRateGranted = HealthPermission.getReadPermission(HeartRateRecord::class) in granted

        val zoneId = ZoneId.systemDefault()
        val today = LocalDate.now(zoneId)
        val startOfToday = today.atStartOfDay(zoneId).toInstant()
        val yesterdayNoon = today.minusDays(1).atTime(12, 0).atZone(zoneId).toInstant()
        val now = Instant.now()

        val sleepSessions = if (!sleepGranted) emptyList() else runCatching {
            client.readRecords(
                ReadRecordsRequest(
                    recordType = SleepSessionRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(yesterdayNoon, now),
                    pageSize = HealthConnectActivityCodec.MAX_SESSIONS
                )
            ).records
                .filter { !it.endTime.isAfter(now) }
                .map(HealthConnectActivityCodec::summarizeSleep)
        }.onFailure { Log.w(TAG, "sleep read failed", it) }.getOrDefault(emptyList())

        val sleepHeartRates = if (!heartRateGranted || sleepSessions.isEmpty()) null else async {
            readSleepHeartRates(client, sleepSessions, sleepHeartRateBudgetMillis)
        }

        val exerciseSessions = if (!exerciseGranted) emptyList() else runCatching {
            buildList { readExerciseSessions(client, granted, startOfToday, now) { add(it) } }
        }.onFailure { Log.w(TAG, "exercise read failed", it) }.getOrDefault(emptyList())

        // 어제 운동(1.0.21). 오늘 것을 다 읽은 뒤 남은 시간에만 읽고, 읽은 데까지 보낸다 — 웹은 더하기만 한다.
        val previousDaySessions = mutableListOf<HealthConnectExerciseSession>()
        if (exerciseGranted) {
            val budgetMillis = previousDayDeadlineMillis - (SystemClock.elapsedRealtime() - startedAt)
            val finished = withTimeoutOrNull(budgetMillis) {
                try {
                    val startOfYesterday = today.minusDays(1).atStartOfDay(zoneId).toInstant()
                    readExerciseSessions(client, granted, startOfYesterday, startOfToday) { previousDaySessions += it }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Exception) {
                    Log.w(TAG, "previous day exercise read failed", error)
                }
                true
            }
            if (finished == null) Log.w(TAG, "previous day exercise did not finish in ${budgetMillis}ms")
        }

        val heartRates = sleepHeartRates?.await() ?: emptyMap()
        HealthConnectActivitySnapshot(
            sleepSessions = sleepSessions.map { it.copy(heartRate = heartRates[it]) },
            exerciseSessions = exerciseSessions,
            previousDayExerciseSessions = previousDaySessions,
            sleepGranted = sleepGranted,
            exerciseGranted = exerciseGranted,
            syncedAtEpochMillis = System.currentTimeMillis()
        )
    }

    /** [from] 부터 [until] 전까지 시작한 운동을 하나씩 [onSession] 에 준다. 자정을 넘긴 운동은 시작한 날의 것이다. */
    private suspend fun readExerciseSessions(
        client: HealthConnectClient,
        granted: Set<String>,
        from: Instant,
        until: Instant,
        onSession: (HealthConnectExerciseSession) -> Unit
    ) {
        val caloriesGranted = HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class) in granted
        val distanceGranted = HealthPermission.getReadPermission(DistanceRecord::class) in granted
        val heartRateGranted = HealthPermission.getReadPermission(HeartRateRecord::class) in granted
        client.readRecords(
            ReadRecordsRequest(
                recordType = ExerciseSessionRecord::class,
                timeRangeFilter = TimeRangeFilter.between(from, until),
                pageSize = HealthConnectActivityCodec.MAX_SESSIONS
            )
        ).records
            .filter { !it.startTime.isBefore(from) && it.startTime.isBefore(until) }
            .forEach { record ->
                val origin = setOf(record.metadata.dataOrigin)
                val totals = if (!caloriesGranted && !distanceGranted) null else runCatching {
                    client.aggregate(
                        AggregateRequest(
                            metrics = buildSet {
                                if (caloriesGranted) add(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
                                if (distanceGranted) add(DistanceRecord.DISTANCE_TOTAL)
                            },
                            timeRangeFilter = TimeRangeFilter.between(record.startTime, record.endTime),
                            dataOriginFilter = origin
                        )
                    )
                }.getOrNull()
                val typeKey = HealthConnectActivityCodec.exerciseTypeKey(record.exerciseType)
                val detailed = typeKey in DETAIL_EXERCISE_TYPES
                val startMs = record.startTime.toEpochMilli()
                val endMs = record.endTime.toEpochMilli()
                // 1.0.16: 심박. 실패해도 운동 기록은 그대로 간다.
                // 동선(경로)은 1.0.18, 속도(구간 페이스)는 1.0.19 부터 읽지 않는다 — 매니페스트 주석 참고.
                // 다시 넣으려면 그 데이터를 1분보다 촘촘히 실제로 쓰는 워치 앱부터 확인한다(Nothing X 는 운동마다 평균 하나).
                val heartRate = if (!detailed || !heartRateGranted) IntArray(0) else runCatching {
                    val samples = readHeartRateRecords(
                        client = client,
                        start = record.startTime,
                        end = record.endTime,
                        leadMinutes = WORKOUT_HEART_RATE_LEAD_MINUTES,
                        dataOriginFilter = origin
                    ).flatMap { r -> r.samples.map { it.time.toEpochMilli() to it.beatsPerMinute.toDouble() } }
                    WorkoutDetailCodec.heartRateSeries(samples, startMs, endMs)
                }.onFailure { Log.w(TAG, "heart rate read failed", it) }.getOrDefault(IntArray(0))
                // 위 runCatching 은 시간 초과(취소)도 삼킨다. 칼로리·심박이 빠진 반쪽 기록을 내보내지 않는다.
                currentCoroutineContext().ensureActive()
                onSession(
                    HealthConnectExerciseSession(
                        typeKey = typeKey,
                        startEpochMillis = startMs,
                        endEpochMillis = endMs,
                        activeKcal = totals?.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)
                            ?.inKilocalories?.let { Math.round(it).toInt() },
                        distanceMeters = totals?.get(DistanceRecord.DISTANCE_TOTAL)
                            ?.inMeters?.let { Math.round(it).toInt() },
                        originPackage = record.metadata.dataOrigin.packageName,
                        heartRate = heartRate
                    )
                )
            }
    }

    /**
     * 잠마다 그 잠을 쓴 앱의 심박 요약. 늦게 끝난 잠(어젯밤)부터 읽고, 시간이 다 되면 읽은 데까지만 준다.
     * 하나가 실패해도 다른 잠은 읽는다.
     */
    private suspend fun readSleepHeartRates(
        client: HealthConnectClient,
        sessions: List<HealthConnectSleepSession>,
        budgetMillis: Long
    ): Map<HealthConnectSleepSession, SleepHeartRateCodec.Result> {
        val out = mutableMapOf<HealthConnectSleepSession, SleepHeartRateCodec.Result>()
        val finished = withTimeoutOrNull(budgetMillis) {
            sessions.sortedByDescending { it.endEpochMillis }.forEach { session ->
                try {
                    val samples = readHeartRateRecords(
                        client = client,
                        start = Instant.ofEpochMilli(session.startEpochMillis),
                        end = Instant.ofEpochMilli(session.endEpochMillis),
                        leadMinutes = RESTING_HEART_RATE_LEAD_MINUTES,
                        dataOriginFilter = setOf(DataOrigin(session.originPackage))
                    ).flatMap { r -> r.samples.map { it.time.toEpochMilli() to it.beatsPerMinute.toDouble() } }
                    SleepHeartRateCodec.summarize(samples, session.startEpochMillis, session.endEpochMillis)
                        ?.let { out[session] = it }
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Exception) {
                    Log.w(TAG, "sleep heart rate read failed", error)
                }
            }
            true
        }
        if (finished == null) Log.w(TAG, "sleep heart rate did not finish in ${budgetMillis}ms")
        return out
    }

    suspend fun syncTodaySteps(): HealthConnectSnapshot {
        val availability = getAvailability()
        if (availability != HealthConnectAvailabilityState.AVAILABLE) {
            return HealthConnectSnapshot(availabilityState = availability)
        }

        val client = getClientOrNull() ?: return HealthConnectSnapshot(availabilityState = availability)
        val permissionGranted = client.permissionController.getGrantedPermissions().containsAll(requiredPermissions)
        if (!permissionGranted) {
            return HealthConnectSnapshot(
                availabilityState = availability,
                permissionGranted = false
            )
        }

        val zoneId = ZoneId.systemDefault()
        val startTime = LocalDate.now(zoneId).atStartOfDay(zoneId).toInstant()
        val endTime = Instant.now()
        val totalStepsCount = aggregateSteps(
            client = client,
            startTime = startTime,
            endTime = endTime
        ) ?: 0L
        val samsungHealthAggregateStepsCount = aggregateSteps(
            client = client,
            startTime = startTime,
            endTime = endTime,
            dataOriginFilter = setOf(DataOrigin(SAMSUNG_HEALTH_PACKAGE_NAME))
        )
        val samsungHealthRawStepsCount = readStepsSum(
            client = client,
            startTime = startTime,
            endTime = endTime,
            dataOriginFilter = setOf(DataOrigin(SAMSUNG_HEALTH_PACKAGE_NAME))
        )
        val samsungHealthStepsCount = listOfNotNull(
            samsungHealthAggregateStepsCount,
            samsungHealthRawStepsCount
        ).maxOrNull()

        // 워치 앱(가민·낫싱 등)도 앱별로 센다. 삼성 헬스는 위에서 원시 합계까지 본 값을 쓴다.
        val perOrigin = mutableMapOf<String, Long>()
        samsungHealthStepsCount?.let { perOrigin[SAMSUNG_HEALTH_PACKAGE_NAME] = it }
        runCatching { readStepOrigins(client, startTime, endTime) }
            .onFailure { Log.w(TAG, "step origins read failed", it) }
            .getOrDefault(emptySet())
            .filter { it != SAMSUNG_HEALTH_PACKAGE_NAME }
            .forEach { pkg ->
                runCatching {
                    aggregateSteps(client, startTime, endTime, setOf(DataOrigin(pkg)))
                }.getOrNull()?.let { perOrigin[pkg] = it }
            }

        val (resolvedStepsCount, resolvedOriginPackage) =
            HealthConnectOriginLabels.pickSteps(totalStepsCount, perOrigin)
        val resolvedOriginLabel = HealthConnectOriginLabels.labelFor(resolvedOriginPackage)

        return HealthConnectSnapshot(
            stepsCount = resolvedStepsCount,
            allOriginsStepsCount = totalStepsCount,
            syncedAtEpochMillis = System.currentTimeMillis(),
            availabilityState = availability,
            permissionGranted = true,
            dataOriginPackageName = resolvedOriginPackage,
            dataOriginLabel = resolvedOriginLabel
        )
    }

    private suspend fun aggregateSteps(
        client: HealthConnectClient,
        startTime: Instant,
        endTime: Instant,
        dataOriginFilter: Set<DataOrigin> = emptySet()
    ): Long? {
        val response = client.aggregate(
            AggregateRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(startTime, endTime),
                dataOriginFilter = dataOriginFilter
            )
        )
        return response[StepsRecord.COUNT_TOTAL]
    }

    /** 오늘 걸음수를 쓴 앱들. */
    private suspend fun readStepOrigins(
        client: HealthConnectClient,
        startTime: Instant,
        endTime: Instant
    ): Set<String> {
        val origins = mutableSetOf<String>()
        var pageToken: String? = null
        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = StepsRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(startTime, endTime),
                    pageToken = pageToken
                )
            )
            response.records.forEach { origins += it.metadata.dataOrigin.packageName }
            pageToken = response.pageToken
        } while (!pageToken.isNullOrBlank() && origins.size < MAX_STEP_ORIGINS)
        return origins
    }

    private suspend fun readStepsSum(
        client: HealthConnectClient,
        startTime: Instant,
        endTime: Instant,
        dataOriginFilter: Set<DataOrigin> = emptySet()
    ): Long? {
        var pageToken: String? = null
        var totalCount = 0L
        var foundAnyRecord = false

        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = StepsRecord::class,
                    timeRangeFilter = TimeRangeFilter.between(startTime, endTime),
                    dataOriginFilter = dataOriginFilter,
                    pageToken = pageToken
                )
            )

            response.records.forEach { record ->
                foundAnyRecord = true
                totalCount += record.count
            }
            pageToken = response.pageToken
        } while (!pageToken.isNullOrBlank())

        return if (foundAnyRecord) totalCount else null
    }

    private fun getClientOrNull(): HealthConnectClient? {
        if (getAvailability() != HealthConnectAvailabilityState.AVAILABLE) return null
        return HealthConnectClient.getOrCreate(context)
    }

    companion object {
        const val PROVIDER_PACKAGE_NAME = "com.google.android.apps.healthdata"
        const val SAMSUNG_HEALTH_PACKAGE_NAME = "com.sec.android.app.shealth"

        val requiredPermissions: Set<String> = setOf(
            HealthPermission.getReadPermission(StepsRecord::class)
        )

        // 체성분은 걸음수와 따로 묻는다. 하나라도 허락되면 그만큼만 읽는다.
        val bodyPermissions: Set<String> = setOf(
            HealthPermission.getReadPermission(WeightRecord::class),
            HealthPermission.getReadPermission(BodyFatRecord::class),
            HealthPermission.getReadPermission(BasalMetabolicRateRecord::class),
            HealthPermission.getReadPermission(HeightRecord::class)
        )

        // 수면·운동도 걸음수와 따로 묻는다. 걸음수만 허락한 사람의 동기화는 그대로 돈다.
        // 매니페스트에 없으면 declaredActivityPermissions() 가 걸러낸다.
        val activityPermissions: Set<String> = setOf(
            HealthPermission.getReadPermission(SleepSessionRecord::class),
            HealthPermission.getReadPermission(ExerciseSessionRecord::class),
            HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
            HealthPermission.getReadPermission(DistanceRecord::class)
        )

        // 1.0.16: 운동 심박 (2026-11-27). 수면·운동과 같은 창에서 묻는다.
        // 1.0.18: 동선(READ_EXERCISE_ROUTES)은 뺐다 — 이 창으로는 줄 수 없는 권한이었다(매니페스트 주석).
        // 1.0.19: 속도(READ_SPEED)도 뺐다 — Nothing X 는 운동마다 평균 속도 하나만 써서 페이스 그래프를 보여 줄 수 없었다.
        val workoutDetailPermissions: Set<String> = setOf(
            HealthPermission.getReadPermission(HeartRateRecord::class)
        )

        // 1.0.20: 명상 심박 변화(2026-12-15). 운동 심박과 같은 권한 하나만 쓴다 — 새로 늘리지 않는다.
        val meditationHeartRatePermissions: Set<String> = workoutDetailPermissions

        // 한 쪽이 기록 1,000개다. 보통 한 쪽이면 끝난다. 혹시 잘게 나뉜 기록이 와도 무한히 넘기지 않는다.
        private const val MAX_HEART_RATE_PAGES = 5

        // 창보다 먼저 시작한 기록을 얼마나 앞까지 찾을까(readHeartRateRecords).
        // 운동은 앱을 열 때 1.5초 안에 읽어야 해(AUTO_HEALTH_SYNC_TIMEOUT_MS) 짧게 둔다.
        // 명상·수면은 넉넉히 — 쉬는 동안의 심박은 한 기록을 길게 묶어 쓰는 앱이 있을 수 있다.
        private const val WORKOUT_HEART_RATE_LEAD_MINUTES = 10L
        private const val RESTING_HEART_RATE_LEAD_MINUTES = 60L

        // 자는 동안 심박에 쓰는 시간. 회원이 누른 동기화는 넉넉히, 앱을 열 때는 짧게(전체가 1.5초다).
        private const val SLEEP_HEART_RATE_BUDGET_MILLIS = 5_000L
        const val LAUNCH_SLEEP_HEART_RATE_BUDGET_MILLIS = 600L

        // 어제 운동을 언제까지 읽을까(읽기 시작부터). 앱을 열 때의 1.5초 상한보다 일찍 멈춰야 오늘 것이 함께 버려지지 않는다.
        private const val PREVIOUS_DAY_DEADLINE_MILLIS = 8_000L
        const val LAUNCH_PREVIOUS_DAY_DEADLINE_MILLIS = 1_100L

        // 앱을 열 때 저절로 저장하는 체성분은 최근 것만(웹 BODY_AUTOSAVE_MAX_AGE_DAYS 와 같다).
        const val LAUNCH_BODY_LOOKBACK_DAYS = 30L

        // 심박이 뜻이 있는 운동만 자세히 읽는다.
        private val DETAIL_EXERCISE_TYPES = setOf("walking", "running", "running_treadmill", "hiking", "biking")

        private const val TAG = "HealthConnectManager"
        private const val BODY_PREFS_NAME = "habitschool_health_body"
        private const val KEY_BODY_IMPORT_USED = "import_used"
        private const val BODY_LOOKBACK_DAYS = 180L
        // 키는 자주 바꾸지 않는다. 몇 년 전에 넣은 값도 맞는 값이다.
        private const val HEIGHT_LOOKBACK_DAYS = 3650L
        // 한 번 저울에 올라 쓴 기록들은 같은 시각이다. 앱마다 몇 초~몇 분 어긋나는 것까지 넉넉히.
        private const val SAME_MEASUREMENT_WINDOW_HOURS = 12L
        // 걸음수를 쓰는 앱은 보통 한두 개다. 너무 많으면 더 찾지 않는다.
        private const val MAX_STEP_ORIGINS = 8
    }
}
