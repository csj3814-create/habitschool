/**
 * le8-score.js
 * 건강습관 점수 — AHA Life's Essential 8 (LE8) 방식
 *
 * 대사질환과 암 예방 습관을 하나의 100점 척도로 본다.
 * LE8은 8개 항목을 각각 0~100점으로 매기고 단순 평균한다.
 *
 *   생활습관 4개 (자기보고·AI 추론): 식단 · 신체활동 · 니코틴 · 수면
 *   대사지표 4개 (계측·검사):        BMI · 혈중지질 · 혈당 · 혈압
 *
 * 객관성 수준이 다른 두 묶음을 한 숫자에 섞어 보여주지 않기 위해 UI에서도 나눠 표시한다.
 *
 * 정직성 제약 — 이 점수는 "LE8 방식"이지 AHA가 검증한 점수가 아니다.
 * 식단은 DASH/MEPA 설문 대신 사진 AI 등급을, 신체활동은 계측된 분 대신 걸음수·기록
 * 추정치를 쓴다. 두 항목은 대체지표이며 UI에 그렇게 표시한다.
 */

import { t } from './i18n.js?v=656';

// ── LE8 배점표 (AHA 2022) ────────────────────────────────────────────────

/** 식단: AI 등급 5단계가 LE8 식단 5분위와 그대로 대응한다. */
const DIET_GRADE_POINTS = { A: 100, B: 80, C: 50, D: 25, F: 0 };
/**
 * 식단 분석 2판(체크 5개)은 글자 대신 통과한 체크 수로 점수를 매긴다.
 * 2026-11-23 등급 글자가 5=S·4=A… 로 한 칸씩 올라갔지만 점수는 그대로다
 * (체크 5개 100, 4개 80, 3개 50, 2개 25, 1·0개 0). functions/health-trends.js 와 같아야 한다.
 */
const DIET_CHECK_COUNT_POINTS = [0, 0, 25, 50, 80, 100];

function dietMealPoints(a) {
    if (!a) return undefined;
    if (Number(a.version) === 2) {
        if (a.mealType !== 'meal' || !a.checks) return undefined;
        const count = Object.values(a.checks).filter((v) => v === true).length;
        return DIET_CHECK_COUNT_POINTS[Math.min(5, count)];
    }
    return DIET_GRADE_POINTS[a.grade];
}

/**
 * 끼니별 가중치. 간식을 정식 한 끼와 똑같이 세면, 잘 차린 세 끼에 과자 한 장을
 * 정직하게 기록한 사람이 손해를 본다. 기록할수록 불리한 점수는 습관 앱에 해롭다.
 */
const SLOT_WEIGHTS = { breakfast: 1, lunch: 1, dinner: 1, snack: 0.5 };

/** 니코틴 노출 */
const NICOTINE_POINTS = {
    never: 100,
    quit_5y_plus: 75,
    quit_1_5y: 50,
    quit_under_1y: 25,
    current: 0
};

// 화면 문구는 사전(js/i18n-ko.js·i18n-en.js 의 le8.*)에 있다. 그릴 때 언어로 고른다.
const nicotineLabel = (status) => t(`le8.nicotine.${status}`);

/** 복용 시 감점되는 약물 (LE8은 약으로 조절된 수치를 만점으로 보지 않는다) */
const MED_PENALTY = 20;

// ── 공통 유틸 ────────────────────────────────────────────────────────────

function num(v) {
    if (v === null || v === undefined || v === '') return null;
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : null;
}

/** 혈액검사 항목은 { value, unit, status, reference } 형태로 저장된다. */
function labValue(bloodTest, key) {
    if (!bloodTest) return null;
    const entry = bloodTest[key];
    if (entry === null || entry === undefined) return null;
    if (typeof entry === 'object') return num(entry.value);
    return num(entry);
}

function hasMed(profile, name) {
    const meds = profile && profile.meds;
    return Array.isArray(meds) && meds.includes(name);
}

/** 약물 감점은 0점 아래로 내려가지 않는다. */
function applyMedPenalty(score, penalized) {
    return penalized ? Math.max(0, score - MED_PENALTY) : score;
}

/**
 * 빈 항목은 라벨만으로 끝내지 않고 '어느 탭 어느 칸'인지까지 들고 다닌다.
 * 무엇이 없는지 알려주면서 어디에 넣는지 안 알려주면 사용자가 앱을 뒤져야 한다.
 */
function missing(label, tab, focusId) {
    return { score: 0, detail: t('le8.noData'), missing: true, missingLabel: label, tab, focusId };
}

/** 최근 로그에서 가장 마지막으로 기록된 지표 값을 찾는다 (뒤에서부터). */
function latestFromLogs(recentLogs, field) {
    if (!Array.isArray(recentLogs)) return null;
    for (let i = recentLogs.length - 1; i >= 0; i--) {
        const v = num((recentLogs[i] && recentLogs[i].metrics || {})[field]);
        if (v !== null) return v;
    }
    return null;
}

// ── 생활습관 4개 ─────────────────────────────────────────────────────────

/**
 * 식단 (0~100)
 * LE8 식단 항목은 "질"을 본다. 기록 빈도는 앱의 포인트·연속기록이 따로 다루므로
 * 여기서는 등급 평균만 쓴다. 표본이 너무 적으면 점수를 만들지 않는다.
 */
function calcDietScore(recentLogs) {
    let weightedSum = 0;
    let weightTotal = 0;
    let mealCount = 0;
    let dietDays = 0;

    (recentLogs || []).forEach(log => {
        const analysis = log && log.dietAnalysis;
        if (!analysis) return;
        let dayHadGrade = false;
        Object.entries(analysis).forEach(([slot, a]) => {
            const points = dietMealPoints(a);
            if (points === undefined) return;
            const weight = SLOT_WEIGHTS[slot] !== undefined ? SLOT_WEIGHTS[slot] : 1;
            weightedSum += points * weight;
            weightTotal += weight;
            mealCount++;
            dayHadGrade = true;
        });
        if (dayHadGrade) dietDays++;
    });

    if (mealCount < 3 || weightTotal === 0) {
        return missing(t('le8.missing.diet'), 'diet', 'txt-breakfast');
    }

    const score = Math.round(weightedSum / weightTotal);

    let detail;
    if (score >= 80) detail = t('le8.diet.great');
    else if (score >= 50) detail = t('le8.diet.ok');
    else detail = t('le8.diet.low');

    return {
        score,
        detail: `${detail}${t('le8.diet.sample', { days: dietDays, meals: mealCount })}`,
        proxy: true,
        mealCount
    };
}

/**
 * 신체활동 (0~100)
 * LE8은 주당 중강도 운동 분(minute)을 요구하지만 앱은 분을 받지 않는다.
 * 걸음수와 운동 기록에서 추정한다 — 어디까지나 추정치.
 *
 * 하루 분 = max(건강앱 활동분 또는 걸음수 추정분, 운동 기록 추정분)
 * 걸음수와 운동 사진이 같은 산책을 가리킬 수 있어 합치지 않고 큰 쪽만 쓴다.
 */
// 신체활동의 자는 하나다 — 주 150분(WHO·AHA). 건강습관 점수도, 운동 탭의 주간
// 막대도, 운동 사진 분석 카드도 전부 이 숫자를 본다. 자가 둘이면 같은 사람이 두
// 숫자를 보고 어느 쪽을 믿을지 모르게 된다.
export const WEEKLY_ACTIVITY_TARGET_MINUTES = 150;

/**
 * 권장 상한. 세계보건기구는 성인에게 **주 150~300분** 중강도를 권한다 — 150분이
 * 최소선이고 300분까지는 이득이 계속 늘어난다(그 뒤로도 늘긴 하지만 완만해진다).
 *
 * 2026-09-19 제안: "주간 운동량을 150분 최소량 채우고 나면 축하 메세지 나오면서
 * 300분 권장량까지 바가 더 생기는 방식 어떨까?"
 *
 * **점수에는 쓰지 않는다.** LE8 활동 점수는 150분에서 100점이 만점이고, 여기서
 * 더 걷는다고 더 받는 것이 아니다. 이 값은 화면이 다음 눈금을 보여 주기 위한
 * 것뿐이다 — 점수를 건드리면 지난 기록의 점수가 소급해서 바뀐다.
 */
export const WEEKLY_ACTIVITY_STRETCH_MINUTES = 300;

// 강도 환산(WHO): 고강도 1분은 중강도 2분에 해당한다.
// functions/runtime.js 의 EXERCISE_INTENSITY_MINUTE_WEIGHTS 와 같아야 한다.
export const EXERCISE_INTENSITY_MINUTE_WEIGHTS = Object.freeze({
    '저강도': 0.5,
    '중강도': 1,
    '고강도': 2,
    '초고강도': 3
});

// 사진 한 장으로 하루를 채웠다고 볼 수는 없다. AI 가 두 시간을 읽어 와도 여기서 끊는다.
const MAX_MEDIA_MINUTES_PER_DAY = 120;
// 2026-10-06 지시: "운동 영상에서 시간을 지정하지 않으면 30분이 아니라 5분으로 인정하도록 하자."
// 시간을 모르는 기록을 30분으로 치면 10초짜리 영상 하나로 주간 150분의 1/5 이 찬다.
// 고를 수 있는 가장 짧은 값(5분)으로 친다 — 더 했으면 적으면 된다.
const DEFAULT_MEDIA_MINUTES_PER_UNIT = 5;

// 걸음수로 어림한 시간은 저강도로 보고 절반만 센다.
//
// 2026-12-15 대표: "중강도 운동으로 150분에서 300분이 목표인데 걷는걸 중강도로 계산해버리면
// 안되잖아? 저강도로 체크해서 반으로 줄여서." 걸음수에는 속도가 없어 빠르게 걸었는지 알 수 없다.
// 빠르게 걸었다고 확인되는 것(워치 걷기의 속도, 사진의 AI 분석)은 그 강도대로 센다.
const DAILY_LIVING_STEPS = 4000;
const STEPS_PER_WALKING_MINUTE = 100;
const MAX_STEP_MINUTES_PER_DAY = 120;

export function estimateStepActivityMinutes(count) {
    const walkingMinutes = Math.max(0, (count - DAILY_LIVING_STEPS) / STEPS_PER_WALKING_MINUTE);
    return Math.min(MAX_STEP_MINUTES_PER_DAY, walkingMinutes * EXERCISE_INTENSITY_MINUTE_WEIGHTS['저강도']);
}

// 워치가 잰 걷기는 거리가 있으면 속도를 안다. functions/runtime.js 의 걷기 기준(시속 4.8km
// 미만 저강도)과 같은 선이다. 거리가 없으면 걸음수와 같이 저강도로 본다.
const BRISK_WALK_KMH = 4.8;

function resolveHealthSessionMinutes(session) {
    const minutes = num(session?.minutes);
    if (minutes === null || minutes <= 0) return 0;
    if (session.type !== 'walking') return minutes;
    const distanceKm = num(session.distanceKm);
    const brisk = distanceKm !== null && distanceKm / (minutes / 60) >= BRISK_WALK_KMH;
    return brisk ? minutes : minutes * EXERCISE_INTENSITY_MINUTE_WEIGHTS['저강도'];
}

// 걸음수가 이미 세어 주는 운동인가.
//
// 걸음수와 운동 기록을 큰 쪽만 쓰던 이유는 같은 산책이 양쪽에 잡히기 때문이고,
// 걷기·달리기에는 맞다. 근력·수영·자전거는 걸음을 만들지 않으므로 겹치지 않는다.
// 2026-09-15 측정(90일, 회원 101명): 근력 영상이 있는 367일 중 204일(55.6%)에서
// 그날 한 운동이 걸음수에 가려 사라지고 있었다. 하루 평균 34분.
const STEP_OVERLAPPING_EXERCISE_KEYWORDS = Object.freeze([
    '걷기', '걷', '산책', '달리기', '달리', '조깅', '러닝', '등산', '트레킹',
    '마라톤', '러닝머신', '트레드밀', '워킹', '하이킹', '계단'
]);

// 종류를 모르면 '겹친다'고 본다. 부풀리는 쪽으로 틀리지 않기 위해서다 —
// 덕분에 AI 분석 이전의 유산소 기록은 숫자가 그대로다.
function isStepOverlappingExercise(item) {
    const exerciseType = String(item?.aiAnalysis?.exerciseType || '').trim();
    if (!exerciseType) return true;
    return STEP_OVERLAPPING_EXERCISE_KEYWORDS.some((keyword) => exerciseType.includes(keyword));
}

// 운동 기록 한 건이 몇 분인가. 아는 사람 순서대로 묻는다.
//
// 1. 사용자가 적은 시간. 한 번 누른 값이 지어낸 값보다 낫다. 특히 하이퍼랩스는
//    시간을 지워 버린 영상이라, 10초짜리 파일이 10분인지 한 시간인지 화면에서
//    알 방법이 아예 없다. 강도만 AI 에게 빌려 환산한다.
// 2. AI 가 사진의 계기판에서 읽어낸 시간(가중치는 서버에서 이미 곱해 왔다).
// 3. 둘 다 없으면 한 건당 5분으로 친다 (2026-10-06 전에는 30분).
export function resolveExerciseItemMinutes(item) {
    const entered = num(item && item.durationMinutes);
    if (entered !== null && entered > 0) {
        const intensity = item && item.aiAnalysis && item.aiAnalysis.intensity;
        const weight = EXERCISE_INTENSITY_MINUTE_WEIGHTS[intensity] || 1;
        return Math.min(MAX_MEDIA_MINUTES_PER_DAY, entered * weight);
    }

    const weighted = num(item && item.aiAnalysis && item.aiAnalysis.weightedMinutes);
    if (weighted !== null && weighted > 0) return Math.min(MAX_MEDIA_MINUTES_PER_DAY, weighted);

    return DEFAULT_MEDIA_MINUTES_PER_UNIT;
}

/**
 * 하루치 로그에서 의도적 활동 분을 뽑는다.
 *
 * 이 함수가 규칙의 유일한 자리다. 건강습관 점수(최근 7일)와 운동 탭 주간 막대
 * (이번 주 월~일)는 보는 창이 다를 뿐 같은 규칙을 쓴다. 규칙이 두 벌이면 한쪽만
 * 고쳐지고, 화면 두 곳이 다른 숫자를 말하게 된다.
 */
export function resolveDailyActivityMinutes(log) {
    const steps = (log && log.steps) || {};
    const exercise = (log && log.exercise) || {};
    let usedHealthApp = false;
    let hasSignal = false;

    // 건강앱이 활동 분을 직접 주면 그대로 믿는다.
    let stepMinutes = num(steps.active_minutes);
    if (stepMinutes !== null) {
        usedHealthApp = true;
        hasSignal = true;
    } else {
        const count = num(steps.count);
        if (count !== null) hasSignal = true;
        // 일상 이동분(약 4000보)을 뺀 나머지를 의도적 활동으로 본다. 분당 100보, 저강도라 절반.
        stepMinutes = count !== null ? estimateStepActivityMinutes(count) : 0;
    }

    const cardioItems = exercise.cardioList || [];
    const strengthItems = exercise.strengthList || [];
    if (cardioItems.length > 0 || strengthItems.length > 0) hasSignal = true;

    // 걸음수가 세어 주는 운동과 그렇지 않은 운동을 나눈다.
    let overlappingMinutes = 0;
    let separateMinutes = 0;
    cardioItems.forEach((item) => {
        const minutes = resolveExerciseItemMinutes(item);
        if (isStepOverlappingExercise(item)) overlappingMinutes += minutes;
        else separateMinutes += minutes;
    });
    // 근력 영상은 기본적으로 따로 센다 — 역기를 든다고 걸음수가 오르지 않는다.
    // 다만 이 칸에 1인칭 계단·등산 영상을 올리는 사람도 있다. 그건 걸음수가
    // 이미 세어 주므로 겹치는 쪽으로 보낸다. 종류를 모르면 예전대로 따로 센다.
    strengthItems.forEach((item) => {
        const minutes = resolveExerciseItemMinutes(item);
        const knownType = String(item?.aiAnalysis?.exerciseType || '').trim();
        if (knownType && isStepOverlappingExercise(item)) overlappingMinutes += minutes;
        else separateMinutes += minutes;
    });

    overlappingMinutes = Math.min(MAX_MEDIA_MINUTES_PER_DAY, overlappingMinutes);
    separateMinutes = Math.min(MAX_MEDIA_MINUTES_PER_DAY, separateMinutes);

    // Health Connect 운동 세션(시계·삼성헬스가 잰 시간). 같은 운동을 사진으로도
    // 올렸을 수 있어 사진·영상과 더하지 않고 같은 쪽끼리 큰 값만 쓴다. 다른 운동을
    // 둘로 나눠 올린 날은 조금 덜 세지만, 두 번 세는 것보다 낫다.
    let sessionOverlapping = 0;
    let sessionSeparate = 0;
    (Array.isArray(exercise.healthSessions) ? exercise.healthSessions : []).forEach((item) => {
        const minutes = resolveHealthSessionMinutes(item);
        if (minutes <= 0) return;
        if (item?.stepCounted === false) sessionSeparate += minutes;
        else sessionOverlapping += minutes;
        usedHealthApp = true;
        hasSignal = true;
    });
    overlappingMinutes = Math.max(overlappingMinutes, Math.min(MAX_MEDIA_MINUTES_PER_DAY, sessionOverlapping));
    separateMinutes = Math.max(separateMinutes, Math.min(MAX_MEDIA_MINUTES_PER_DAY, sessionSeparate));

    // 같은 산책을 두 번 세지 않으려면 겹치는 쪽은 큰 것만 쓴다. 걸음수가 설명하지
    // 못하는 운동은 더한다 — 걸음수가 근력 한 시간을 설명하지는 않는다.
    return {
        minutes: Math.max(stepMinutes, overlappingMinutes) + separateMinutes,
        usedHealthApp,
        hasSignal
    };
}

/**
 * 이번 주(월~일) 완수율. 운동 탭 막대가 쓴다.
 *
 * 창이 최근 7일이 아니라 달력 주인 이유: '며칠 남았다'가 성립해야 오늘 얼마를
 * 하면 되는지 말할 수 있다. 남은 양 ÷ 남은 일수가 곧 처방이다.
 */
export function summarizeWeeklyActivity(weekLogs = [], { todayStr = '', weekStrs = [] } = {}) {
    const byDate = new Map();
    (weekLogs || []).forEach((log) => {
        if (log && log.date) byDate.set(String(log.date), log);
    });

    const days = (weekStrs || []).map((dateStr) => {
        const summary = resolveDailyActivityMinutes(byDate.get(dateStr));
        return {
            date: dateStr,
            minutes: Math.round(summary.minutes),
            isFuture: !!todayStr && dateStr > todayStr,
            isToday: dateStr === todayStr
        };
    });

    const weeklyMinutes = Math.round(days.reduce((sum, day) => sum + day.minutes, 0));
    const targetMinutes = WEEKLY_ACTIVITY_TARGET_MINUTES;
    const remainingMinutes = Math.max(0, targetMinutes - weeklyMinutes);
    // 오늘도 아직 할 수 있는 날이다. 오늘을 빼면 '남은 0일'이 되어 안내가 사라진다.
    const daysLeft = days.filter((day) => day.isFuture || day.isToday).length;

    // 150분을 넘긴 뒤의 눈금. 최소선을 채운 사람에게 0% 로 되돌아간 막대를
    // 보여 주면 방금 한 일이 지워진 것처럼 보이므로, 150 을 기준점으로 잡는다.
    const stretchMinutes = WEEKLY_ACTIVITY_STRETCH_MINUTES;
    const stretchSpan = Math.max(1, stretchMinutes - targetMinutes);
    const stretchRemaining = Math.max(0, stretchMinutes - weeklyMinutes);

    return {
        days,
        weeklyMinutes,
        targetMinutes,
        remainingMinutes,
        percent: Math.min(100, Math.round((weeklyMinutes / targetMinutes) * 100)),
        met: weeklyMinutes >= targetMinutes,
        daysLeft,
        perDayNeeded: daysLeft > 0 ? Math.ceil(remainingMinutes / daysLeft) : remainingMinutes,
        stretchMinutes,
        stretchRemaining,
        stretchPercent: Math.min(100, Math.max(0,
            Math.round(((weeklyMinutes - targetMinutes) / stretchSpan) * 100))),
        stretchMet: weeklyMinutes >= stretchMinutes
    };
}

function calcActivityScore(recentLogs) {
    if (!Array.isArray(recentLogs) || recentLogs.length === 0) {
        return missing(t('le8.missing.activity'), 'exercise', 'step-card');
    }

    let weeklyMinutes = 0;
    let usedHealthApp = false;
    let hasSignal = false;

    recentLogs.forEach(log => {
        const daily = resolveDailyActivityMinutes(log);
        if (daily.usedHealthApp) usedHealthApp = true;
        if (daily.hasSignal) hasSignal = true;
        weeklyMinutes += daily.minutes;
    });

    // 걸음수도 운동 기록도 전혀 없으면 "안 움직였다"가 아니라 "모른다"이다.
    // 0점을 주면 걸음수를 연동하지 않은 사용자의 총점이 부당하게 깎인다.
    if (!hasSignal) {
        return missing(t('le8.missing.activity'), 'exercise', 'step-card');
    }

    weeklyMinutes = Math.round(weeklyMinutes);

    let score;
    if (weeklyMinutes >= WEEKLY_ACTIVITY_TARGET_MINUTES) score = 100;
    else if (weeklyMinutes >= 120) score = 90;
    else if (weeklyMinutes >= 90) score = 80;
    else if (weeklyMinutes >= 60) score = 60;
    else if (weeklyMinutes >= 30) score = 40;
    else if (weeklyMinutes >= 1) score = 20;
    else score = 0;

    const source = usedHealthApp ? t('le8.activity.sourceHealthApp') : t('le8.activity.sourceEstimate');
    let detail;
    if (score >= 100) detail = t('le8.activity.great', { target: WEEKLY_ACTIVITY_TARGET_MINUTES });
    else if (score >= 60) detail = t('le8.activity.ok', { target: WEEKLY_ACTIVITY_TARGET_MINUTES });
    else detail = t('le8.activity.low');

    return {
        score,
        detail: `${detail}${t('le8.activity.sample', { minutes: weeklyMinutes, source })}`,
        proxy: true,
        weeklyMinutes
    };
}

/** 니코틴 노출 (0~100) — 간접흡연 노출 시 20점 감점 */
function calcNicotineScore(profile) {
    const status = profile && profile.smokingStatus;
    if (!status || NICOTINE_POINTS[status] === undefined) {
        return missing(t('le8.missing.nicotine'), 'dashboard', 'smoking-status-group');
    }

    const base = NICOTINE_POINTS[status];
    const secondhand = !!(profile && profile.secondhandSmoke);
    const score = Math.max(0, base - (secondhand ? 20 : 0));

    let detail = nicotineLabel(status);
    if (secondhand) detail += t('le8.nicotine.secondhand');
    if (status === 'never' && !secondhand) detail += t('le8.nicotine.best');
    else if (status === 'current') detail += t('le8.nicotine.quitTip');

    return { score, detail, status };
}

/**
 * 수면 (0~100)
 * 수면 스크린샷 AI 분석에서 시간을 읽는다. 한 밤의 잡음이 점수를 정하지 않도록
 * 최소 2박이 있어야 계산한다.
 */
function calcSleepScore(recentLogs) {
    const hours = [];
    let usedManual = false;

    (recentLogs || []).forEach(log => {
        const sam = (log && log.sleepAndMind) || null;
        if (!sam) return;

        // 직접 입력한 수면 시간이 먼저다. AI 분석은 '🤖 AI 분석' 버튼을 눌러야만
        // 생기는 선택 동작이라, 그것에만 기대면 사진을 올려도 점수가 안 나온다.
        let h = num(sam.sleepHours);
        if (h !== null) {
            usedManual = true;
        } else {
            h = resolveAnalysisSleepHours(sam.sleepAnalysis);
        }
        if (h !== null && h > 0 && h < 24) hours.push(h);
    });

    if (hours.length < 2) {
        return missing(t('le8.missing.sleep'), 'sleep', 'sleep-hours');
    }

    const avg = hours.reduce((a, b) => a + b, 0) / hours.length;

    let score;
    if (avg >= 7 && avg < 9) score = 100;
    else if (avg >= 9 && avg < 10) score = 90;
    else if (avg >= 6 && avg < 7) score = 70;
    else if ((avg >= 5 && avg < 6) || avg >= 10) score = 40;
    else if (avg >= 4 && avg < 5) score = 20;
    else score = 0;

    let detail;
    if (score === 100) detail = t('le8.sleep.great');
    else if (avg < 7) detail = t('le8.sleep.short');
    else detail = t('le8.sleep.long');

    return {
        score,
        detail: `${detail}${t('le8.sleep.sample', { hours: avg.toFixed(1), days: hours.length })}`,
        proxy: !usedManual,
        avgHours: Math.round(avg * 10) / 10
    };
}

/**
 * 수면 AI 분석 결과에서 시간을 뽑는다. 서버는 `sleepHours` 를 숫자로 달라고
 * 요청하지만 항상 오는 보장이 없어, 화면에 쓰이는 `sleepDuration`("8시간 20분")
 * 문구를 폴백으로 읽는다.
 *
 * 점수 계산과 기록 화면의 입력칸이 **같은 규칙**을 써야 한다. 예전에는 입력칸이
 * `details.sleepHours` 하나만 봤고, 그래서 점수는 나오는데 칸은 비어 있는 상태가
 * 생겼다 (2026-09-11 제보).
 */
export function resolveAnalysisSleepHours(sleepAnalysis) {
    const details = sleepAnalysis && sleepAnalysis.details;
    if (!details) return null;
    const direct = num(details.sleepHours);
    return direct !== null ? direct : parseSleepDuration(details.sleepDuration);
}

/** "7시간 30분", "7h 30m", "7.5" 같은 문자열에서 시간을 뽑는다. */
export function parseSleepDuration(raw) {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;

    const text = String(raw).trim();
    if (!text) return null;

    const hourMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:시간|h|H|hr)/);
    const minMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:분|m|M|min)/);

    if (hourMatch) {
        const h = parseFloat(hourMatch[1]);
        const m = minMatch ? parseFloat(minMatch[1]) : 0;
        return h + m / 60;
    }
    if (minMatch) return parseFloat(minMatch[1]) / 60;

    // "7:30" 형태
    const clock = text.match(/^(\d{1,2}):(\d{2})$/);
    if (clock) return parseInt(clock[1], 10) + parseInt(clock[2], 10) / 60;

    const bare = parseFloat(text);
    return Number.isFinite(bare) ? bare : null;
}

// ── 대사지표 4개 ─────────────────────────────────────────────────────────

/**
 * BMI (0~100)
 * 점수는 AHA 배점표로 계산한다 — 아시아 기준으로 바꾸면 국제 비교가 깨진다.
 * 다만 한국인에게는 아시아-태평양 기준이 더 맞으므로 설명 문구에 함께 적는다.
 */
/**
 * 체중은 두 곳에 있다 — 식단 탭의 오늘 기록(metrics.weight)과 체성분 칸(healthProfile.weight).
 * 더 최근에 잰 쪽을 쓴다.
 *
 * 2026-09-24 제보: "Fitdays 데이터를 저장했는데 건강습관 점수가 반응이 없어. 새로고침해도."
 * 체성분 칸에 74.5kg 을 저장했는데, 이 항목은 일일 기록만 봐서 최근 7일에 체중을 적지
 * 않은 회원은 계속 "체중 기록 필요" 로 빠졌다. 체중계를 쓰는 사람일수록 체성분 칸에 넣는다.
 */
/**
 * 체성분 저장이 그날 일일 기록의 체중 칸에 넣을 값을 고른다. 넣지 않으면 null.
 *
 * 2026-11-05 제보: 아침에 체성분 사진으로 체중을 저장했는데 그날 기록에 없었다.
 * 체성분 저장은 프로필과 체성분 기록에만 쓰고, 공복 지표 카드·추이는 일일 기록만 읽는다.
 *
 * 프로필 체중 칸에는 지난번 값이 미리 채워져 있다. 약이나 허리둘레만 고쳐 저장했을 때
 * 그 옛 값이 오늘 잰 체중으로 들어가면 안 되므로, 가져왔거나 손으로 바꾼 값만 넣는다.
 * 지난 날짜의 기록에 이미 체중이 있으면 그 값이 그날의 값이다.
 */
export function pickBodyWeightForDailyLog({ bodyWeight, importedWeight, savedProfileWeight, loggedWeight, recordDate, todayStr }) {
    const typed = num(bodyWeight);
    const imported = num(importedWeight);
    const weight = typed !== null ? typed : imported;
    if (weight === null) return null;
    if (imported === null && typed === num(savedProfileWeight)) return null;
    const logged = num(loggedWeight);
    if (logged === weight) return null;
    if (logged !== null && recordDate < todayStr) return null;
    return weight;
}

function resolveLatestWeight(profile, recentLogs, latestMetrics) {
    let fromLog = null;
    if (Array.isArray(recentLogs)) {
        for (let i = recentLogs.length - 1; i >= 0; i--) {
            const v = num((recentLogs[i] && recentLogs[i].metrics || {}).weight);
            if (v !== null) { fromLog = { value: v, date: String(recentLogs[i].date || '') }; break; }
        }
    }
    if (!fromLog) {
        const v = num(latestMetrics && latestMetrics.weight);
        if (v !== null) fromLog = { value: v, date: '' };
    }
    const profileWeight = num(profile && profile.weight);
    const fromProfile = profileWeight !== null && profileWeight > 0
        ? { value: profileWeight, date: String((profile && (profile.weightDate || profile.updatedAt)) || '').slice(0, 10), source: 'profile' }
        : null;
    if (!fromLog) return fromProfile;
    if (!fromProfile) return fromLog;
    // 날짜가 같거나 모르면 일일 기록을 먼저 본다 — 예전과 같은 답이다.
    return fromProfile.date && fromProfile.date > fromLog.date ? fromProfile : fromLog;
}

function calcBmiScore(profile, recentLogs, latestMetrics) {
    const height = num(profile && profile.heightCm);
    const latestWeight = resolveLatestWeight(profile, recentLogs, latestMetrics);
    const weight = latestWeight ? latestWeight.value : null;

    if (height === null) return missing(t('le8.missing.height'), 'dashboard', 'prof-height');
    if (weight === null) return missing(t('le8.missing.weight'), 'diet', 'weight');

    const bmi = weight / Math.pow(height / 100, 2);

    let score;
    if (bmi < 25) score = 100;
    else if (bmi < 30) score = 70;
    else if (bmi < 35) score = 30;
    else if (bmi < 40) score = 15;
    else score = 0;

    // 아시아-태평양 기준 해석 (WHO 서태평양)
    let asian;
    if (bmi < 18.5) asian = t('le8.bmi.under');
    else if (bmi < 23) asian = t('le8.bmi.normal');
    else if (bmi < 25) asian = t('le8.bmi.over');
    else asian = t('le8.bmi.obese');

    return {
        score,
        detail: `${t('le8.bmi.detail', { bmi: bmi.toFixed(1), category: asian })}${latestWeight.source === 'profile' ? t('le8.bmi.fromBody') : ''}`,
        bmi: Math.round(bmi * 10) / 10
    };
}

/**
 * 혈중지질 (0~100) — non-HDL 콜레스테롤
 * non-HDL = 총콜레스테롤 − HDL. 총콜레스테롤이 없으면 LDL + 30으로 근사한다.
 */
function calcLipidScore(profile, bloodTest) {
    // 혈액검사 결과지가 있으면 그쪽이 먼저. 없으면 직접 입력한 값을 쓴다 —
    // 콜레스테롤은 가정용 기기로 잴 수 없어 검사지 업로드만 길로 두면 영영 빈칸이다.
    const total = labValue(bloodTest, 'totalCholesterol') ?? num(profile && profile.totalCholesterol);
    const hdl = labValue(bloodTest, 'hdl') ?? num(profile && profile.hdl);
    const ldl = labValue(bloodTest, 'ldl') ?? num(profile && profile.ldl);

    let nonHdl = null;
    let approximated = false;
    if (total !== null && hdl !== null) {
        nonHdl = total - hdl;
    } else if (ldl !== null) {
        nonHdl = ldl + 30;
        approximated = true;
    }

    if (nonHdl === null) return missing(t('le8.missing.lipids'), 'dashboard', 'prof-total-chol');

    let score;
    if (nonHdl < 130) score = 100;
    else if (nonHdl < 160) score = 60;
    else if (nonHdl < 190) score = 40;
    else if (nonHdl < 220) score = 20;
    else score = 0;

    const onStatin = hasMed(profile, '고지혈증약');
    score = applyMedPenalty(score, onStatin);

    let detail = `non-HDL ${Math.round(nonHdl)} mg/dL`;
    if (approximated) detail += t('le8.lipids.fromLdl');
    if (onStatin) detail += t('le8.lipids.onMed');

    return { score, detail, nonHdl: Math.round(nonHdl), approximated };
}

/**
 * 혈당 (0~100) — HbA1c 우선, 없으면 공복혈당
 * 당뇨 여부에 따라 배점표가 달라진다. 당뇨약 복용은 당뇨로 본다.
 */
function calcGlucoseScore(profile, recentLogs, latestMetrics, bloodTest) {
    const hba1c = num(profile && profile.hba1c) ?? labValue(bloodTest, 'hba1c');
    const fpg = latestFromLogs(recentLogs, 'glucose')
        ?? num(latestMetrics && latestMetrics.glucose)
        ?? labValue(bloodTest, 'glucose');

    if (hba1c === null && fpg === null) return missing(t('le8.missing.glucose'), 'diet', 'glucose');

    const onDiabetesMed = hasMed(profile, '당뇨약');
    const diabetic = onDiabetesMed
        || (hba1c !== null && hba1c >= 6.5)
        || (hba1c === null && fpg !== null && fpg >= 126);

    let score;
    let detail;

    if (!diabetic) {
        // 비당뇨: HbA1c 5.7 미만 만점, 전당뇨 구간 60점
        const prediabetic = hba1c !== null ? hba1c >= 5.7 : fpg >= 100;
        score = prediabetic ? 60 : 100;
        detail = prediabetic ? t('le8.glucose.prediabetic') : t('le8.glucose.normal');
    } else {
        // 당뇨: HbA1c 수준에 따라 40 → 0
        const a1c = hba1c !== null ? hba1c : 7.5; // 약만 알고 수치가 없으면 중간값 가정
        if (a1c < 7.0) score = 40;
        else if (a1c < 8.0) score = 30;
        else if (a1c < 9.0) score = 20;
        else if (a1c < 10.0) score = 10;
        else score = 0;
        detail = t('le8.glucose.diabetic');
        if (onDiabetesMed) detail += t('le8.glucose.onMed');
    }

    const measure = hba1c !== null ? `HbA1c ${hba1c}%` : t('le8.glucose.fpg', { value: Math.round(fpg) });
    return { score, detail: `${measure} — ${detail}`, hba1c, fpg, diabetic };
}

/** 혈압 (0~100) — 고혈압약 복용 시 20점 감점 */
function calcBpScore(profile, recentLogs, latestMetrics) {
    const sbp = latestFromLogs(recentLogs, 'bpSystolic') ?? num(latestMetrics && latestMetrics.bpSystolic);
    const dbp = latestFromLogs(recentLogs, 'bpDiastolic') ?? num(latestMetrics && latestMetrics.bpDiastolic);

    if (sbp === null || dbp === null) return missing(t('le8.missing.bp'), 'diet', 'bp-systolic');

    // 나쁜 구간부터 따진다 — 수축기와 이완기 중 나쁜 쪽이 등급을 정한다.
    let score;
    if (sbp >= 160 || dbp >= 100) score = 0;
    else if (sbp >= 140 || dbp >= 90) score = 25;
    else if (sbp >= 130 || dbp >= 80) score = 50;
    else if (sbp >= 120) score = 75;
    else score = 100;

    const onBpMed = hasMed(profile, '고혈압약');
    score = applyMedPenalty(score, onBpMed);

    let detail = `${Math.round(sbp)}/${Math.round(dbp)} mmHg`;
    if (score >= 100) detail += t('le8.bp.normal');
    else if (sbp >= 140 || dbp >= 90) detail += t('le8.bp.high');
    else detail += t('le8.bp.elevated');
    if (onBpMed) detail += t('le8.bp.onMed');

    return { score, detail, systolic: sbp, diastolic: dbp };
}

// ── 총점 ─────────────────────────────────────────────────────────────────

/** 총점을 보여주기 위한 최소 데이터 요건 */
const MIN_BEHAVIORS = 2;
const MIN_FACTORS = 2;

/**
 * 건강습관 점수 (LE8 방식, 100점)
 *
 * @param {object} profile      users/{uid}.healthProfile
 * @param {object[]} recentLogs 최근 7일 daily_logs (날짜 오름차순)
 * @param {object} latestMetrics 최신 지표 폴백
 * @param {object} bloodTest    최신 혈액검사 문서
 */
export function calculateLE8Score(profile = {}, recentLogs = [], latestMetrics = {}, bloodTest = null) {
    const behaviors = {
        diet: calcDietScore(recentLogs),
        activity: calcActivityScore(recentLogs),
        nicotine: calcNicotineScore(profile),
        sleep: calcSleepScore(recentLogs)
    };

    const factors = {
        bmi: calcBmiScore(profile, recentLogs, latestMetrics),
        lipids: calcLipidScore(profile, bloodTest),
        glucose: calcGlucoseScore(profile, recentLogs, latestMetrics, bloodTest),
        bp: calcBpScore(profile, recentLogs, latestMetrics)
    };

    const availBehaviors = Object.values(behaviors).filter(c => !c.missing);
    const availFactors = Object.values(factors).filter(c => !c.missing);

    // 혈압 하나만 재고 100점을 받는 오해를 막는다.
    const sufficient = availBehaviors.length >= MIN_BEHAVIORS && availFactors.length >= MIN_FACTORS;

    const available = availBehaviors.concat(availFactors);
    const total = sufficient
        ? Math.round(available.reduce((sum, c) => sum + c.score, 0) / available.length)
        : null;

    const behaviorScore = availBehaviors.length
        ? Math.round(availBehaviors.reduce((s, c) => s + c.score, 0) / availBehaviors.length)
        : null;
    const factorScore = availFactors.length
        ? Math.round(availFactors.reduce((s, c) => s + c.score, 0) / availFactors.length)
        : null;

    return {
        total,
        level: total === null ? null : getLevel(total),
        behaviors,
        factors,
        behaviorScore,
        factorScore,
        sufficient,
        availableCount: available.length,
        neededBehaviors: Math.max(0, MIN_BEHAVIORS - availBehaviors.length),
        neededFactors: Math.max(0, MIN_FACTORS - availFactors.length),
        insights: generateInsights(behaviors, factors)
    };
}

/** LE8 표준 구간 */
export function getLevel(total) {
    if (total >= 80) return { key: 'high', label: t('le8.level.high'), color: '#2E7D32' };
    if (total >= 50) return { key: 'moderate', label: t('le8.level.moderate'), color: '#F9A825' };
    return { key: 'low', label: t('le8.level.low'), color: '#C62828' };
}

/**
 * 구간이 무슨 뜻인지. 숫자만 보여주면 90점이 좋은 건지 나쁜 건지 알 수 없다.
 * 개인의 발병 확률이 아니라 '습관이 어느 구간에 있는지'만 말한다.
 */
const levelMeaning = (key) => t(`le8.meaning.${key}`);

/** 가장 개선 여지가 큰 항목부터 최대 3개를 짚는다. */
function generateInsights(behaviors, factors) {
    const label = (key) => t(`le8.item.${key}`);
    const tip = (key) => t(`le8.tip.${key}`);

    // 구간 의의는 LEVEL_MEANING 이 카드 위쪽에서 이미 말한다. 여기서 또 하면
    // 같은 문장이 한 화면에 두 번 나온다. 여기는 '무엇을 올릴지'만 다룬다.
    const insights = [];

    const all = Object.entries({ ...behaviors, ...factors })
        .filter(([, c]) => !c.missing && c.score < 100)
        .sort((a, b) => a[1].score - b[1].score);

    all.slice(0, 3).forEach(([key, c]) => {
        insights.push(t('le8.insight', { label: label(key), score: c.score, tip: tip(key) }));
    });

    return insights.slice(0, 3);
}

// ── 렌더링 ───────────────────────────────────────────────────────────────
// 기존 대사건강 점수 카드(ms-*)의 스타일을 그대로 재사용한다.

function renderRows(group, labelMap) {
    return Object.entries(group).map(([key, data]) => {
        const label = labelMap[key];
        if (data.missing) {
            // 목적지를 아는 항목은 눌러서 바로 그 칸으로 갈 수 있게 한다.
            const clickable = data.tab && data.focusId;
            const attrs = clickable
                ? ` class="ms-area-item ms-area-missing le8-area-actionable" role="button" tabindex="0"`
                  + ` aria-label="${escapeAttr(label)} — ${escapeAttr(data.missingLabel)}. ${escapeAttr(t('le8.goFill'))}"`
                  + ` onclick="window.focusLE8Field &amp;&amp; window.focusLE8Field('${data.tab}','${data.focusId}')"`
                  + ` onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();window.focusLE8Field&amp;&amp;window.focusLE8Field('${data.tab}','${data.focusId}')}"`
                : ` class="ms-area-item ms-area-missing"`;
            return `<div${attrs}>
                <span class="ms-area-icon">${labelMap[key + '_icon'] || '•'}</span>
                <span class="ms-area-label">${label}</span>
                <span class="ms-area-need">${data.missingLabel}${clickable ? ' <span class="le8-go">›</span>' : ''}</span>
            </div>`;
        }
        const proxy = data.proxy ? '<span style="color:#aaa;" aria-hidden="true">*</span>' : '';
        return `<div class="ms-area-item" title="${escapeAttr(data.detail)}">
            <span class="ms-area-icon">${labelMap[key + '_icon'] || '•'}</span>
            <span class="ms-area-label">${label}${proxy}</span>
            <div class="ms-area-bar-bg"><div class="ms-area-bar-fill" style="width:${data.score}%;"></div></div>
            <span class="ms-area-val">${data.score}</span>
        </div>`;
    }).join('');
}

// 사용법 6편 ⓘ (js/guide-help.js). 테스트처럼 window 가 없으면 아무것도 넣지 않는다.
function guideHelp(guideId) {
    return typeof window !== 'undefined' && typeof window.guideHelpButtonHtml === 'function'
        ? window.guideHelpButtonHtml(guideId)
        : '';
}

function escapeAttr(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

// 이름은 그릴 때 언어로 고른다(le8.item.*). 아이콘은 언어와 상관없다.
const behaviorLabels = () => ({
    diet: t('le8.item.diet'), diet_icon: '🥗',
    activity: t('le8.item.activity'), activity_icon: '🏃',
    nicotine: t('le8.item.nicotine'), nicotine_icon: '🚭',
    sleep: t('le8.item.sleep'), sleep_icon: '🌙'
});

const factorLabels = () => ({
    bmi: t('le8.item.bmi'), bmi_icon: '⚖️',
    lipids: t('le8.item.lipids'), lipids_icon: '🧈',
    glucose: t('le8.item.glucose'), glucose_icon: '🩸',
    bp: t('le8.item.bp'), bp_icon: '🩺'
});

export function renderLE8ScoreCard(container, scoreData) {
    if (!container || !scoreData) return;

    const { total, level, behaviors, factors, behaviorScore, factorScore,
            sufficient, insights, neededBehaviors, neededFactors } = scoreData;

    const color = sufficient ? level.color : '#BDBDBD';
    const circumference = 2 * Math.PI * 45;
    const offset = sufficient ? circumference - (total / 100) * circumference : circumference;

    const circleContent = sufficient
        ? `<div class="ms-circle-text">
               <div class="ms-circle-num" style="color:${color};">${total}</div>
               <div class="ms-circle-label">/ 100<br>${level.label}</div>
           </div>`
        : `<div class="ms-circle-text">
               <div class="ms-circle-num" style="color:#BDBDBD;">—</div>
               <div class="ms-circle-label">${t('le8.circleEmpty')}</div>
           </div>`;

    const need = [];
    if (neededBehaviors > 0) need.push(t('le8.need.behaviors', { n: neededBehaviors }));
    if (neededFactors > 0) need.push(t('le8.need.factors', { n: neededFactors }));
    const partialNote = !sufficient
        ? `<div class="ms-partial-note">${t('le8.partialNote', { need: need.join(', ') })}</div>`
        : '';

    const groupHeader = (title, sub, score) =>
        `<div class="le8-group-head">
            <span>${title}</span>
            <span class="le8-group-sub">${sub}</span>
            ${score !== null ? `<span class="le8-group-score">${score}</span>` : ''}
        </div>`;

    const insightsHtml = (insights || []).map(i => `<div class="ms-insight-item">${i}</div>`).join('');

    // 구간 눈금자 — 0~50~80~100 중 내가 어디인지 한눈에 보이게 한다.
    const meaningHtml = sufficient
        ? `<div class="le8-meaning">
               <div class="le8-scale">
                   <div class="le8-scale-bar">
                       <span class="le8-scale-seg le8-seg-low"></span>
                       <span class="le8-scale-seg le8-seg-mid"></span>
                       <span class="le8-scale-seg le8-seg-high"></span>
                       <span class="le8-scale-marker" style="left:${Math.min(100, Math.max(0, total))}%;"></span>
                   </div>
                   <div class="le8-scale-labels">
                       <span>${t('le8.scale.low')}</span><span>${t('le8.scale.moderate')}</span><span>${t('le8.scale.high')}</span>
                   </div>
               </div>
               <p class="le8-meaning-text"><strong style="color:${color};">${level.label}</strong> — ${levelMeaning(level.key)}</p>
           </div>`
        : '';

    container.innerHTML = `
        <div class="metabolic-score-card">
            <h3>${t('le8.title')}
                <span style="font-size:11px; font-weight:400; color:#999;">${t('le8.method')}</span>
                ${guideHelp('guide-06')}
            </h3>
            <div class="ms-score-row">
                <div class="ms-circle-wrap">
                    <svg class="ms-circle" viewBox="0 0 100 100">
                        <circle cx="50" cy="50" r="45" fill="none" stroke="#E0E0E0" stroke-width="6"/>
                        <circle cx="50" cy="50" r="45" fill="none" stroke="${color}" stroke-width="6"
                            stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"
                            stroke-linecap="round" transform="rotate(-90 50 50)"/>
                    </svg>
                    ${circleContent}
                </div>
                <div class="ms-areas" style="flex:1;">
                    ${groupHeader(t('le8.group.behaviors'), t('le8.group.behaviorsSub'), sufficient ? behaviorScore : null)}
                    ${renderRows(behaviors, behaviorLabels())}
                    ${groupHeader(t('le8.group.factors'), t('le8.group.factorsSub'), sufficient ? factorScore : null)}
                    ${renderRows(factors, factorLabels())}
                </div>
            </div>
            ${partialNote}
            ${meaningHtml}
            ${insightsHtml ? `<div class="ms-insights">${insightsHtml}</div>` : ''}
            <div class="le8-footnote">${t('le8.footnote')}</div>
        </div>
    `;
    container.style.display = 'block';
}

/**
 * 빈 항목에서 해당 입력칸으로 데려가 붉게 표시한다.
 * 탭 전환이 DOM을 다시 그리므로 한 프레임 기다린 뒤 대상을 찾는다.
 */
function focusLE8Field(tab, focusId) {
    if (tab && typeof window.openTab === 'function') {
        try { window.openTab(tab); } catch (_) { /* 탭 전환 실패해도 강조는 시도한다 */ }
    }

    setTimeout(() => {
        const el = document.getElementById(focusId);
        if (!el) return;
        // 건강 정보는 내 기록 탭의 접힌 띠 안에 있다. 접힌 채로는 데려갈 수 없다.
        window.revealInClosedDetails?.(el);

        // 화면에 없는 칸으로는 데려갈 수 없다. 감춰진 요소는 스크롤도 포커스도 받지
        // 않아서, 그대로 두면 "눌렀는데 아무 일도 없다"로 끝난다. 감춘 쪽(건강정보
        // 동의)이 왜 막혔는지 대신 말하게 한다.
        if (el.offsetParent === null && window.revealSensitiveField?.(el)) return;

        // 입력칸이면 그 칸을, 아니면 그 칸이 속한 카드를 통째로 표시한다.
        const isField = typeof el.matches === 'function' && el.matches('input, select, textarea');
        const marked = isField ? el : (el.closest('.card') || el);

        marked.scrollIntoView({ behavior: 'smooth', block: 'center' });

        // 같은 항목을 두 번 눌렀을 때도 애니메이션이 다시 돌게 한다.
        marked.classList.remove('le8-needs-input');
        void marked.offsetWidth;
        marked.classList.add('le8-needs-input');

        if (isField) {
            try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); }
        }

        window.setTimeout(() => marked.classList.remove('le8-needs-input'), 4000);
    }, 250);
}

// 전역 노출
if (typeof window !== 'undefined') {
    window.calculateLE8Score = calculateLE8Score;
    window.renderLE8ScoreCard = renderLE8ScoreCard;
    window.focusLE8Field = focusLE8Field;
}
