/**
 * Health Connect 에서 넘어온 수면·운동을 오늘 기록으로 바꾼다.
 *
 * 네이티브(android/.../HealthConnectActivityCodec)는 읽은 것을 고르지 않고 JSON 으로
 * 주소의 `hcActivity` 에 실어 보낸다. 여기서 고른다:
 *
 * - **밤잠은 깬 날짜에 붙인다.** 기상 후에 기록하니까. 23:10~06:40 잠은 06:40 의 날.
 *   그날 끝난 세션 중 가장 긴 것이 밤잠이고, 그 앞뒤 2시간 안에 붙은 조각은 같은
 *   밤으로 합친다(중간에 깼다 다시 잔 것). 떨어진 낮잠은 뺀다.
 * - 운동은 오늘 시작한 세션만. 걸음수가 이미 세는 종류(걷기·달리기·등산·계단)는
 *   표시해 두고, 건강습관 점수가 걸음수와 두 번 세지 않게 한다.
 *
 * 주소는 누구든 만들 수 있다. 말이 안 되는 값은 버린다.
 * 의존성이 없는 순수 모듈이다.
 */
import { healthConnectOriginLabel } from './health-connect-body.js?v=656';
import { formatClockInZone, getActiveMemberTimeZone, getDateStringInZone } from './member-time.js?v=656';

// 이 번호 이상의 Android 셸만 수면·운동 권한을 선언한다. 체성분과 같이 1.0.10(13)에서
// 선언한다 — 프로덕션 액세스 재신청 전에 건강 권한을 늘리지 않기로 했다. 1.0.9(12)에는
// 코드만 있다.
export const HEALTH_CONNECT_ACTIVITY_MIN_NATIVE_VERSION = 13;

const MINUTE_MS = 60 * 1000;
// 같은 밤으로 볼 조각 사이의 최대 간격. 2시간이었는데, 새벽에 4시간 가까이 깨어 있다
// 다시 잔 밤(낫싱 워치 20:28~02:38 + 06:36~09:54, 2026-11-27 대표)이 뒤 잠을 잃었다.
// 깬 날짜로 거르므로 전날 저녁 낮잠은 애초에 후보가 아니고, 오후 낮잠은 아래 시각으로 막는다.
const NIGHT_JOIN_GAP_MS = 5 * 60 * MINUTE_MS;
// 이 시각 이후 시작한 조각은 밤잠 뒤에 붙이지 않는다 (회원 시간대).
const AFTERNOON_CLOCK = '12:00';
// 밤근무 날(2026-12-13 대표): 근무 중 쪽잠을 자고 아침에 퇴근해 길게 잔다. 두 조각 사이가
// 5시간을 넘어 쪽잠을 잃었다. 주 수면이 시작하기 전 이 시간 안에 시작한 같은 앱의 조각은
// 간격과 상관없이 그날 잠에 더한다. 깬 날짜로 거르므로 전날 저녁 낮잠은 여기에도 들지 않는다.
const PRE_MAIN_WINDOW_MS = 16 * 60 * MINUTE_MS;
// 이보다 짧은 앞 조각은 잠깐 졸았던 것으로 보고 더하지 않는다.
const MIN_PRE_MAIN_PIECE_MINUTES = 20;
// 이보다 짧게 누워 있었으면 밤잠이 아니라 낮잠이다.
const MIN_NIGHT_IN_BED_MINUTES = 120;
const MAX_SLEEP_SESSION_MINUTES = 20 * 60;
const MAX_EXERCISE_MINUTES = 600;
const MAX_SESSIONS = 12;

/**
 * Health Connect 운동 종류. 키는 네이티브의 EXERCISE_TYPE_KEYS 와 같다.
 * stepCounted: 걸음수가 이미 세어 주는 운동인가. 기계 위에서 걷는 것(천국의 계단·
 * 일립티컬)은 시계에 따라 걸음이 잡히기도 한다 — 모르면 겹친다고 본다. 부풀리는
 * 쪽으로 틀리지 않기 위해서다 (le8-score.js 의 같은 원칙).
 */
export const HEALTH_EXERCISE_TYPES = Object.freeze({
    walking: { label: '걷기', en: 'Walking', emoji: '🚶', stepCounted: true },
    running: { label: '달리기', en: 'Running', emoji: '🏃', stepCounted: true },
    running_treadmill: { label: '러닝머신', en: 'Treadmill', emoji: '🏃', stepCounted: true },
    hiking: { label: '등산', en: 'Hiking', emoji: '🥾', stepCounted: true },
    stair_climbing: { label: '계단 오르기', en: 'Stair climbing', emoji: '🪜', stepCounted: true },
    stair_climbing_machine: { label: '천국의 계단', en: 'Stair climber', emoji: '🪜', stepCounted: true },
    biking: { label: '자전거', en: 'Cycling', emoji: '🚴', stepCounted: false },
    biking_stationary: { label: '실내 자전거', en: 'Indoor cycling', emoji: '🚴', stepCounted: false },
    elliptical: { label: '일립티컬', en: 'Elliptical', emoji: '🏋️', stepCounted: true },
    rowing_machine: { label: '로잉머신', en: 'Rowing machine', emoji: '🚣', stepCounted: false },
    swimming_pool: { label: '수영', en: 'Swimming', emoji: '🏊', stepCounted: false },
    swimming_open_water: { label: '야외 수영', en: 'Open-water swimming', emoji: '🏊', stepCounted: false },
    strength_training: { label: '근력 운동', en: 'Strength training', emoji: '💪', stepCounted: false },
    weightlifting: { label: '웨이트', en: 'Weightlifting', emoji: '🏋️', stepCounted: false },
    calisthenics: { label: '맨몸 운동', en: 'Bodyweight training', emoji: '💪', stepCounted: false },
    hiit: { label: '인터벌 운동', en: 'HIIT', emoji: '🔥', stepCounted: false },
    boot_camp: { label: '서킷 운동', en: 'Circuit training', emoji: '🔥', stepCounted: false },
    exercise_class: { label: '운동 수업', en: 'Exercise class', emoji: '🤸', stepCounted: false },
    pilates: { label: '필라테스', en: 'Pilates', emoji: '🧘', stepCounted: false },
    yoga: { label: '요가', en: 'Yoga', emoji: '🧘', stepCounted: false },
    stretching: { label: '스트레칭', en: 'Stretching', emoji: '🤸', stepCounted: false },
    dancing: { label: '댄스', en: 'Dancing', emoji: '💃', stepCounted: false },
    martial_arts: { label: '무술', en: 'Martial arts', emoji: '🥋', stepCounted: false },
    boxing: { label: '복싱', en: 'Boxing', emoji: '🥊', stepCounted: false },
    badminton: { label: '배드민턴', en: 'Badminton', emoji: '🏸', stepCounted: false },
    tennis: { label: '테니스', en: 'Tennis', emoji: '🎾', stepCounted: false },
    table_tennis: { label: '탁구', en: 'Table tennis', emoji: '🏓', stepCounted: false },
    squash: { label: '스쿼시', en: 'Squash', emoji: '🎾', stepCounted: false },
    golf: { label: '골프', en: 'Golf', emoji: '⛳', stepCounted: false },
    soccer: { label: '축구', en: 'Soccer', emoji: '⚽', stepCounted: false },
    basketball: { label: '농구', en: 'Basketball', emoji: '🏀', stepCounted: false },
    volleyball: { label: '배구', en: 'Volleyball', emoji: '🏐', stepCounted: false },
    baseball: { label: '야구', en: 'Baseball', emoji: '⚾', stepCounted: false },
    rock_climbing: { label: '클라이밍', en: 'Climbing', emoji: '🧗', stepCounted: false },
    skiing: { label: '스키', en: 'Skiing', emoji: '⛷️', stepCounted: false },
    snowboarding: { label: '스노보드', en: 'Snowboarding', emoji: '🏂', stepCounted: false },
    skating: { label: '스케이트', en: 'Skating', emoji: '⛸️', stepCounted: false },
    guided_breathing: { label: '호흡 운동', en: 'Breathing exercise', emoji: '🌬️', stepCounted: false },
    wheelchair: { label: '휠체어', en: 'Wheelchair', emoji: '♿', stepCounted: false },
    other: { label: '운동', en: 'Workout', emoji: '🏅', stepCounted: false }
});

function exerciseType(key) {
    return HEALTH_EXERCISE_TYPES[String(key || '')] || HEALTH_EXERCISE_TYPES.other;
}

function epoch(raw) {
    const ms = Number(raw);
    // 2024년 이후, 지금보다 하루 이상 미래는 아닌 값만.
    if (!Number.isFinite(ms) || ms < Date.UTC(2024, 0, 1)) return null;
    if (ms > Date.now() + 24 * 60 * MINUTE_MS) return null;
    return Math.round(ms);
}

function minutes(raw, max) {
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > max) return null;
    return Math.round(value);
}

function round1(value) {
    return Math.round(value * 10) / 10;
}

// 이름은 한국 시간만 쓰던 때의 것이다. 회원 시간대(없으면 한국)의 날짜·시각을 돌려준다.
// 서버 functions/points-utils.js 의 수면 인정도 같은 회원 시간대로 본다.
export function toKstDateString(epochMillis) {
    const ms = Number(epochMillis);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    return getDateStringInZone(ms, getActiveMemberTimeZone()) || '';
}

export function formatKstClock(epochMillis) {
    const ms = Number(epochMillis);
    if (!Number.isFinite(ms) || ms <= 0) return '';
    return formatClockInZone(ms, getActiveMemberTimeZone());
}

export function formatDurationKo(totalMinutes) {
    return formatDuration(totalMinutes);
}

/** 33분 · 1시간 30분 — 영어 앱은 33 min · 1h 30m (2026-10-15: 영어 앱에 한글이 보였다). */
export function formatDuration(totalMinutes, { english = false } = {}) {
    const value = Math.max(0, Math.round(Number(totalMinutes) || 0));
    const h = Math.floor(value / 60);
    const m = value % 60;
    if (english) {
        if (h && m) return `${h}h ${m}m`;
        if (h) return `${h}h`;
        return `${m} min`;
    }
    if (h && m) return `${h}시간 ${m}분`;
    if (h) return `${h}시간`;
    return `${m}분`;
}

/** 운동 이름. 저장된 label 은 한국어라, 영어 앱은 종류에서 다시 찾는다. */
export function healthExerciseLabel(item, { english = false } = {}) {
    const type = exerciseType(item?.type);
    if (english) return type.en;
    return item?.label || type.label;
}

export function supportsHealthConnectActivity(nativeVersion) {
    const version = Number.parseInt(nativeVersion, 10);
    return Number.isFinite(version) && version >= HEALTH_CONNECT_ACTIVITY_MIN_NATIVE_VERSION;
}

function sanitizeSleepSession(raw) {
    const start = epoch(raw?.start);
    const end = epoch(raw?.end);
    if (start === null || end === null || end <= start) return null;
    const inBed = Math.round((end - start) / MINUTE_MS);
    if (inBed > MAX_SLEEP_SESSION_MINUTES) return null;
    const asleep = minutes(raw?.asleep, inBed);
    if (asleep === null) return null;
    return {
        start,
        end,
        inBed,
        asleep,
        awake: minutes(raw?.awake, inBed) ?? 0,
        deep: minutes(raw?.deep, inBed) ?? 0,
        rem: minutes(raw?.rem, inBed) ?? 0,
        light: minutes(raw?.light, inBed) ?? 0,
        staged: raw?.staged === true,
        origin: String(raw?.origin || '').slice(0, 200),
        segments: sanitizeStageSegments(raw?.seg, inBed),
        heartRate: sanitizeSleepHeartRate(raw, inBed)
    };
}

// 자는 동안 심박(1.0.20, 2026-12-17). 네이티브 SleepHeartRateCodec 이 5분 칸으로 요약해 보낸다.
const SLEEP_HR_BUCKET_MINUTES = 5;
// 누워 있던 시간의 이만큼은 재야 그 밤의 심박이라 부른다. 10분마다 재는 갤럭시 워치는 절반쯤 찬다.
const MIN_SLEEP_HR_COVERAGE = 0.25;

function sanitizeSleepHeartRate(raw, inBed) {
    const [avg, min, buckets] = [raw?.hrAvg, raw?.hrMin, raw?.hrN].map(Number);
    if (![avg, min, buckets].every(Number.isInteger)) return null;
    if (min < 30 || avg > 230 || min > avg) return null;
    if (buckets < 1 || buckets > Math.ceil(inBed / SLEEP_HR_BUCKET_MINUTES) + 1) return null;
    return { avg, min, buckets };
}

/** 밤을 이루는 조각들의 심박을 하나로. 잰 시간이 모자라면 null. */
function nightHeartRate(pieces, inBedMinutes) {
    const measured = pieces.map((s) => s.heartRate).filter(Boolean);
    const buckets = measured.reduce((total, hr) => total + hr.buckets, 0);
    if (!buckets || buckets * SLEEP_HR_BUCKET_MINUTES < inBedMinutes * MIN_SLEEP_HR_COVERAGE) return null;
    return {
        hrAvg: Math.round(measured.reduce((total, hr) => total + hr.avg * hr.buckets, 0) / buckets),
        hrMin: Math.min(...measured.map((hr) => hr.min))
    };
}

/**
 * 같은 밤이 심박 없이 다시 오면(앱을 열 때 제때 못 읽음) 저장해 둔 심박을 이어 붙인다.
 * 밤이 달라졌으면 지난 심박을 null 로 지운다 — 저장이 merge 라 빼기만 하면 옛 값이 남는다.
 */
export function carrySleepHeartRate(night, saved) {
    if (!night || Number(night.hrAvg) > 0 || !(Number(saved?.hrAvg) > 0)) return night;
    const sameNight = Number(saved.startEpochMillis) === Number(night.startEpochMillis)
        && Number(saved.endEpochMillis) === Number(night.endEpochMillis);
    return { ...night, hrAvg: sameNight ? saved.hrAvg : null, hrMin: sameNight ? saved.hrMin : null };
}

// 수면 단계 번호 — 네이티브 HealthConnectActivityCodec.STAGE_CODE_* 와 같다.
export const SLEEP_STAGE_CODES = Object.freeze({ sleeping: 0, awake: 1, light: 2, deep: 3, rem: 4 });
const MAX_STAGE_SEGMENTS = 60;
const MAX_NIGHT_SEGMENTS = 120;

/** [시작 분, 길이 분, 코드] 조각. 세션 밖으로 나가거나 말이 안 되는 조각은 버린다. */
function sanitizeStageSegments(raw, inBed) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, MAX_STAGE_SEGMENTS).map((item) => {
        if (!Array.isArray(item) || item.length < 3) return null;
        const [from, length, code] = item.map(Number);
        if (![from, length, code].every(Number.isInteger)) return null;
        if (from < 0 || length <= 0 || from + length > inBed + 1 || code < 0 || code > 4) return null;
        return [from, length, code];
    }).filter(Boolean);
}

/**
 * `todayStr` 에 깬 밤잠 하나. 없으면 null.
 */
export function pickNightSleep(sessions = [], todayStr = '') {
    const candidates = (sessions || [])
        .map(sanitizeSleepSession)
        .filter((s) => s && toKstDateString(s.end) === todayStr)
        .sort((a, b) => a.start - b.start);
    if (!candidates.length) return null;

    // 휴대폰(삼성 헬스)과 워치 앱이 같은 밤을 따로 쓰면, 섞어서 더하면 시간이 두 배가
    // 된다(2026-11-27 대표: 삼성 헬스와 낫싱 워치가 겹친다). 조각은 같은 앱끼리만 모으고,
    // 밤 하나는 한 앱의 것만 쓴다.
    const byOrigin = new Map();
    for (const s of candidates) {
        if (!byOrigin.has(s.origin)) byOrigin.set(s.origin, []);
        byOrigin.get(s.origin).push(s);
    }
    const nights = [...byOrigin.values()]
        .map((list) => buildNight(list, todayStr))
        .filter(Boolean);
    if (!nights.length) return null;
    return nights.reduce((best, n) => (betterNight(n, best) ? n : best));
}

// 단계(깊은 잠·렘)를 잰 쪽이 손목에 찬 기기다. 둘 다 같으면 더 오래 누워 있던 쪽.
function betterNight(a, b) {
    if (a.hasStages !== b.hasStages) return a.hasStages;
    return a.inBedMinutes > b.inBedMinutes;
}

// 주 수면 앞의 쪽잠(밤근무 중 쪽잠). 주 수면과 겹치지 않고, 주 수면 시작 전 16시간 안에 시작했다.
function isPreMainPiece(s, main) {
    return s.end <= main.start
        && s.start >= main.start - PRE_MAIN_WINDOW_MS
        && s.inBed >= MIN_PRE_MAIN_PIECE_MINUTES;
}

function buildNight(candidates, todayStr) {
    const main = candidates.reduce((best, s) => (s.inBed > best.inBed ? s : best));
    let clusterStart = main.start;
    let clusterEnd = main.end;
    const night = [main];
    // 붙어 있는 조각을 바깥으로 넓혀 가며 모은다.
    let grew = true;
    while (grew) {
        grew = false;
        for (const s of candidates) {
            if (night.includes(s)) continue;
            // 밤잠이 끝난 뒤 오후에 시작한 조각은 낮잠이다 — 간격이 짧아도 붙이지 않는다.
            if (s.start > main.end && formatKstClock(s.start) >= AFTERNOON_CLOCK) continue;
            const nearCluster = s.end >= clusterStart - NIGHT_JOIN_GAP_MS && s.start <= clusterEnd + NIGHT_JOIN_GAP_MS;
            if (nearCluster || isPreMainPiece(s, main)) {
                night.push(s);
                clusterStart = Math.min(clusterStart, s.start);
                clusterEnd = Math.max(clusterEnd, s.end);
                grew = true;
            }
        }
    }

    const sum = (key) => night.reduce((total, s) => total + s[key], 0);
    const inBedMinutes = sum('inBed');
    if (inBedMinutes < MIN_NIGHT_IN_BED_MINUTES) return null;
    const asleepMinutes = sum('asleep');
    if (asleepMinutes <= 0) return null;

    // 시간축 그래프용 조각 — 밤 시작(clusterStart)부터의 분. 조각 사이 빈 시간은 그대로 비워 둔다.
    // Firestore 는 배열 안의 배열을 못 담아서 [시작, 길이, 코드, 시작, 길이, 코드, …] 로 편다.
    const stages = night
        .flatMap((s) => s.segments.map(([from, length, code]) => [
            Math.round((s.start - clusterStart) / MINUTE_MS) + from, length, code
        ]))
        .sort((a, b) => a[0] - b[0])
        .slice(0, MAX_NIGHT_SEGMENTS)
        .flat();

    return {
        wakeDate: todayStr,
        startEpochMillis: clusterStart,
        endEpochMillis: clusterEnd,
        ...(stages.length ? { stages } : {}),
        ...(nightHeartRate(night, inBedMinutes) || {}),
        asleepMinutes,
        inBedMinutes,
        awakeMinutes: sum('awake'),
        deepMinutes: sum('deep'),
        remMinutes: sum('rem'),
        lightMinutes: sum('light'),
        hasStages: night.some((s) => s.staged),
        // 따로 떨어진 잠 덩어리 수(밤근무 날 쪽잠 + 퇴근 뒤 잠 = 2). 붙어 있는 조각은 한 덩어리로 센다.
        pieces: countSleepBlocks(night),
        providerLabel: healthConnectOriginLabel(main.origin),
        sleepHours: round1(asleepMinutes / 60)
    };
}

// 5시간 넘게 떨어진 덩어리만 따로 센다 — 새벽에 잠깐 깬 밤은 한 덩어리다.
function countSleepBlocks(pieces) {
    const sorted = [...pieces].sort((a, b) => a.start - b.start);
    let blocks = 0;
    let lastEnd = -Infinity;
    for (const s of sorted) {
        if (s.start > lastEnd + NIGHT_JOIN_GAP_MS) blocks += 1;
        lastEnd = Math.max(lastEnd, s.end);
    }
    return blocks;
}

function sanitizeExercise(raw, todayStr) {
    const start = epoch(raw?.start);
    const end = epoch(raw?.end);
    if (start === null || end === null || end <= start) return null;
    if (toKstDateString(start) !== todayStr) return null;
    const durationMinutes = Math.round((end - start) / MINUTE_MS);
    if (durationMinutes < 1 || durationMinutes > MAX_EXERCISE_MINUTES) return null;
    const type = String(raw?.type || 'other');
    const known = HEALTH_EXERCISE_TYPES[type] ? type : 'other';
    const kcal = minutes(raw?.kcal, 5000);
    const dist = minutes(raw?.dist, 300000);
    return {
        type: known,
        label: exerciseType(known).label,
        startEpochMillis: start,
        endEpochMillis: end,
        minutes: durationMinutes,
        kcal: kcal && kcal > 0 ? kcal : null,
        distanceKm: dist && dist > 0 ? round1(dist / 1000) : null,
        stepCounted: exerciseType(known).stepCounted,
        providerLabel: healthConnectOriginLabel(raw?.origin),
        ...sanitizeWorkoutDetail(raw)
    };
}

// 1.0.16 (2026-11-27): 운동 동선·심박·페이스. 네이티브 WorkoutDetailCodec 과 같은 모양.
const ROUTE_SIZE = 1000;
const MAX_ROUTE_NUMBERS = 300; // 150점
const MAX_SERIES = 120;

function intSeries(raw, max, { min = 0, max: hi } = {}) {
    if (!Array.isArray(raw)) return [];
    const out = raw.slice(0, max).map(Number);
    if (!out.every((n) => Number.isInteger(n) && (n === 0 || (n >= min && n <= hi)))) return [];
    return out.some((n) => n > 0) ? out : [];
}

/**
 * 동선 [x, y, …](0~1000), 분당 심박, 1km 페이스(초)를 받는다. 말이 안 되면 그 칸만 버린다.
 * 저장된 기록(route·hr·pace)과 네이티브 주소(route·hr·pace) 모두 같은 이름이다.
 */
export function sanitizeWorkoutDetail(raw) {
    const out = {};
    const route = Array.isArray(raw?.route) ? raw.route.slice(0, MAX_ROUTE_NUMBERS).map(Number) : [];
    if (route.length >= 4 && route.length % 2 === 0
        && route.every((n) => Number.isInteger(n) && n >= 0 && n <= ROUTE_SIZE)) {
        out.route = route;
    }
    const hr = intSeries(raw?.hr, MAX_SERIES, { min: 30, max: 230 });
    if (hr.length) {
        const beats = hr.filter((n) => n > 0);
        out.hr = hr;
        out.hrAvg = Math.round(beats.reduce((a, b) => a + b, 0) / beats.length);
        out.hrMax = Math.max(...beats);
    }
    const pace = intSeries(raw?.pace, MAX_SERIES, { min: 120, max: 1800 });
    if (pace.length) out.pace = pace;
    return out;
}


/** 분 칸 그래프(운동 시간을 같은 칸으로 나눈 것)에서 [start, end] 시간에 드는 칸만 남긴다. */
function cropSeries(series, fromMs, toMs, startMs, endMs) {
    if (!Array.isArray(series) || !series.length || !(toMs > fromMs)) return [];
    const width = (toMs - fromMs) / series.length;
    const out = series.filter((_, i) => {
        const mid = fromMs + (i + 0.5) * width;
        return mid >= startMs && mid <= endMs;
    });
    return out.filter((n) => n > 0).length >= 2 ? out : [];
}

/**
 * 같은 운동을 두 기기가 따로 쓴 것을 하나로 합친다 (2026-11-27 대표: "같은 시간에 한 운동은
 * 삼성헬스 정보와 워치 정보를 합쳐서 더 좋은 데이터"). 하나를 버리지 않고 빈 칸을 서로 채운다.
 *
 * - 동선이 있는 쪽(휴대폰 GPS)이 기준이다 — 시작·끝·거리·페이스가 그 동선과 맞아야 한다.
 * - 기준에 없는 심박·구간 페이스는 다른 쪽에서 **기준 시간만큼 잘라** 가져온다.
 * - 칼로리·거리도 기준에 없으면 채운다. 출처는 「Samsung Health + Nothing X」.
 */
function fuseExercise(base, other) {
    const fused = { ...base };
    let borrowed = false;
    const window = [base.startEpochMillis, base.endEpochMillis];
    if (!fused.hr && other.hr) {
        const hr = cropSeries(other.hr, other.startEpochMillis, other.endEpochMillis, ...window);
        if (hr.length) {
            const beats = hr.filter((n) => n > 0);
            fused.hr = hr;
            fused.hrAvg = Math.round(beats.reduce((x, y) => x + y, 0) / beats.length);
            fused.hrMax = Math.max(...beats);
            borrowed = true;
        }
    }
    if (!fused.pace && other.pace) {
        const pace = cropSeries(other.pace, other.startEpochMillis, other.endEpochMillis, ...window);
        if (pace.length) { fused.pace = pace; borrowed = true; }
    }
    if (!fused.route && other.route) { fused.route = other.route; borrowed = true; }
    if (!fused.distanceKm && other.distanceKm) { fused.distanceKm = other.distanceKm; borrowed = true; }
    if (!fused.kcal && other.kcal) { fused.kcal = other.kcal; borrowed = true; }
    if (fused.type === 'other' && other.type !== 'other') {
        fused.type = other.type;
        fused.label = other.label;
        fused.stepCounted = other.stepCounted;
    }
    if (borrowed && other.providerLabel && !String(fused.providerLabel || '').includes(other.providerLabel)) {
        fused.providerLabel = `${fused.providerLabel} + ${other.providerLabel}`.slice(0, 60);
    }
    return fused;
}

/** 운동 기록에 담긴 정보의 양. 같은 운동이면 이 값이 큰 쪽이 낫다. */
export function exerciseDetail(item) {
    return (item.kcal ? 1 : 0) + (item.distanceKm ? 1 : 0)
        + (item.route ? 1 : 0) + (item.hr ? 1 : 0) + (item.pace ? 1 : 0);
}

/** 짧은 쪽 시간의 절반 넘게 겹치면 같은 운동이다. */
export function isSameWorkout(a, b) {
    const overlap = Math.min(a.endEpochMillis, b.endEpochMillis) - Math.max(a.startEpochMillis, b.startEpochMillis);
    const shorter = Math.min(a.endEpochMillis - a.startEpochMillis, b.endEpochMillis - b.startEpochMillis);
    return overlap > 0 && overlap * 2 > shorter;
}

/**
 * 같은 운동을 두 앱이 쓰면(휴대폰 삼성 헬스 + 워치 앱) 시작 시각이 몇 초씩 달라서
 * 같은 세션으로 안 보였다. 짧은 쪽 시간의 절반 넘게 겹치면 같은 운동으로 보고 하나로 합친다
 * (기준은 동선이 있는 쪽, 없으면 정보가 더 많은 쪽 · 더 긴 쪽).
 */
export function mergeOverlappingExercises(items = []) {
    const kept = [];
    const ordered = [...items].sort((a, b) =>
        ((b.route ? 1 : 0) - (a.route ? 1 : 0))
        || (exerciseDetail(b) - exerciseDetail(a)) || (b.minutes - a.minutes) || (a.startEpochMillis - b.startEpochMillis));
    for (const item of ordered) {
        const index = kept.findIndex((k) => isSameWorkout(k, item));
        if (index === -1) kept.push(item);
        else kept[index] = fuseExercise(kept[index], item);
    }
    return kept;
}

/**
 * 주소의 hcActivity 를 읽는다. 없거나 깨졌으면 null.
 */
export function parseHealthConnectActivity(raw, { todayStr = '', yesterdayStr = '' } = {}) {
    if (!raw || !todayStr) return null;
    let data;
    try {
        data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (_) {
        return null;
    }
    if (!data || typeof data !== 'object' || data.v !== 1) return null;

    const listOf = (raw) => (Array.isArray(raw) ? raw.slice(0, MAX_SESSIONS) : []);
    const workoutsOn = (list, dateStr) => mergeOverlappingExercises(
        list.map((item) => sanitizeExercise(item, dateStr)).filter(Boolean)
    ).sort((a, b) => a.startEpochMillis - b.startEpochMillis);
    const exercises = workoutsOn(listOf(data.exercise), todayStr);
    // 어제 운동(1.0.21). 휴대폰과 회원의 시간대가 다르면 휴대폰의 오늘 운동이 회원의 어제일 수 있어 함께 본다.
    const yesterdayExercises = yesterdayStr
        ? workoutsOn([...listOf(data.prev), ...listOf(data.exercise)], yesterdayStr)
        : [];

    return {
        syncedAtEpochMillis: epoch(data.syncedAt) || 0,
        sleepPermitted: data.sleepOk === true,
        exercisePermitted: data.exerciseOk === true,
        sleep: pickNightSleep(Array.isArray(data.sleep) ? data.sleep.slice(0, MAX_SESSIONS) : [], todayStr),
        exercises,
        yesterdayExercises
    };
}

/** `sleepAndMind.sleepSync` 로 저장하는 모양. firestore.rules 는 map 만 확인한다. */
export function buildSleepSyncRecord(night, { syncedAtEpochMillis = 0 } = {}) {
    if (!night) return null;
    return {
        source: 'health_connect',
        providerLabel: night.providerLabel,
        wakeDate: night.wakeDate,
        startEpochMillis: night.startEpochMillis,
        endEpochMillis: night.endEpochMillis,
        asleepMinutes: night.asleepMinutes,
        inBedMinutes: night.inBedMinutes,
        awakeMinutes: night.awakeMinutes,
        deepMinutes: night.deepMinutes,
        remMinutes: night.remMinutes,
        lightMinutes: night.lightMinutes,
        hasStages: night.hasStages,
        ...(Number(night.pieces) > 1 ? { pieces: Math.min(12, Math.round(Number(night.pieces))) } : {}),
        ...(Array.isArray(night.stages) && night.stages.length ? { stages: night.stages.slice(0, MAX_NIGHT_SEGMENTS * 3) } : {}),
        ...(night.hrAvg !== undefined ? { hrAvg: night.hrAvg, hrMin: night.hrMin ?? null } : {}),
        sleepHours: night.sleepHours,
        syncedAtEpochMillis: Number(syncedAtEpochMillis) || 0
    };
}

/**
 * 그날 기록의 수면 10P 를 Health Connect 밤잠으로 받을 수 있는가.
 * 서버 functions/points-utils.js isHealthConnectSleepEvidence 와 같은 기준이다 —
 * 미리 보여 준 점수가 정산 뒤에 사라지면 안 된다.
 */
export function hasHealthConnectSleepCredit(sleepAndMind = {}, logDate = '') {
    const sync = sleepAndMind && typeof sleepAndMind.sleepSync === 'object' ? sleepAndMind.sleepSync : null;
    if (!sync || sync.source !== 'health_connect') return false;
    const date = String(logDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || sync.wakeDate !== date) return false;
    const end = Number(sync.endEpochMillis);
    const start = Number(sync.startEpochMillis);
    if (!Number.isFinite(end) || !Number.isFinite(start) || end <= start) return false;
    if (toKstDateString(end) !== date) return false;
    const inBed = Number(sync.inBedMinutes);
    const asleep = Number(sync.asleepMinutes);
    if (!(inBed >= MIN_NIGHT_IN_BED_MINUTES) || !(asleep > 0) || asleep > inBed) return false;
    const hours = Number(sync.sleepHours);
    if (!(hours > 0) || hours > 24) return false;
    return Number(sleepAndMind.sleepHours) === hours;
}

/**
 * Health Connect 운동이 유산소 캡처 한 장으로 인정되는가 (2026-11-27 대표: 워치 러닝 10P).
 * 서버 functions/points-utils.js hasHealthConnectExerciseEvidence 와 같은 기준이다.
 */
export function hasHealthConnectExerciseCredit(exercise = {}, logDate = '') {
    const sessions = exercise && Array.isArray(exercise.healthSessions) ? exercise.healthSessions : [];
    const date = String(logDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    return sessions.slice(0, MAX_SESSIONS).some((item) => {
        if (!item || typeof item !== 'object') return false;
        const start = Number(item.startEpochMillis);
        const end = Number(item.endEpochMillis);
        if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
        const minutes = Math.round((end - start) / MINUTE_MS);
        if (minutes < 10 || minutes > MAX_EXERCISE_MINUTES) return false;
        return toKstDateString(start) === date;
    });
}

export function describeHealthSleep(night, { english = false } = {}) {
    if (!night) return '';
    const window = `${formatKstClock(night.startEpochMillis)}~${formatKstClock(night.endEpochMillis)}`;
    const d = (minutes) => formatDuration(minutes, { english });
    const stages = night.hasStages
        ? [
            night.deepMinutes ? `${english ? 'deep' : '깊은 잠'} ${d(night.deepMinutes)}` : '',
            night.remMinutes ? `${english ? 'REM' : '렘'} ${d(night.remMinutes)}` : '',
            night.awakeMinutes ? `${english ? 'awake' : '깸'} ${d(night.awakeMinutes)}` : ''
        ].filter(Boolean).join(' · ')
        : '';
    const pieces = Number(night.pieces) > 1
        ? (english ? `${night.pieces} blocks, ` : `${night.pieces}조각 합계 `)
        : '';
    const asleep = english ? `${pieces}${d(night.asleepMinutes)} asleep` : `${pieces}${d(night.asleepMinutes)} 잠`;
    return `${night.providerLabel} · ${window} · ${asleep}${stages ? ` (${stages})` : ''}`;
}

export function describeHealthExercise(item, { english = false } = {}) {
    if (!item) return '';
    const type = exerciseType(item.type);
    return [
        `${type.emoji} ${healthExerciseLabel(item, { english })}`,
        formatKstClock(item.startEpochMillis),
        formatDuration(item.minutes, { english }),
        item.kcal ? `${item.kcal}kcal` : '',
        item.distanceKm ? `${item.distanceKm}km` : ''
    ].filter(Boolean).join(' · ');
}
