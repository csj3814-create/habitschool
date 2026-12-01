/**
 * 수치마다 "말할 만큼 움직였다" 고 볼 최소 변화 — 칭찬과 경고의 공통 기준.
 *
 * 2026-12-01 대표 결정: "일괄적으로 20%로 하니까 검사마다 수치마다 기준이 다르다는 문제가
 * 있네. 각 수치별로 칭찬, 경고의 기준을 다르게 정해야 할 것 같다. … 너무 작은 수치 변화는
 * 칭찬, 경고하지 않도록 하고. 다른 화면 문제도 함께 수정해 줘."
 *
 * 그 전에는 화면마다 기준이 달랐다. 4주 결과지·혈액검사 추이·체성분 띠는 1만 움직여도
 * 초록·빨강을 칠했고, 주간 처방은 하루 전까지 일괄 20% 였다. 공복혈당 104 → 101 에
 * "애쓰셨어요" 가 나가고, 당화혈색소는 20% 를 넘을 일이 없어 칭찬이 한 번도 나갈 수 없었다.
 *
 * 기준은 **재는 일 자체의 흔들림보다 큰 변화**다. 검사 수치는 같은 사람을 며칠 간격으로 다시
 * 재도 이만큼은 움직인다(개인 내 생물학적 변동 + 검사 오차 → 참고 변화값 RCV). 체성분은 기계
 * 오차, 걸음수·수면·식단은 날마다의 흔들림이다. 근거와 출처는
 * tasks/2026-12-01_수치별_칭찬경고_기준.md 에 있다. 혈압 10/5 는 대표 결정(2026-09-15).
 *
 * 한 줄의 뜻: 직전 값에서 max(abs, rel × 직전 값) 이상 움직여야 말한다.
 *   abs  — 숫자로 말하기 쉬운 바닥값(같은 단위)
 *   rel  — 값이 높을수록 흔들림도 커지는 수치의 비율 몫. { up, down } 이면 오를 때와 내릴 때가 다르다
 *          (중성지방은 로그정규라 오를 때 더 많이 움직여야 한다).
 *   quietAtOrAbove — 두 값이 모두 이 값 이상이면 움직여도 말하지 않는다(eGFR 90 이상은 정상 범위).
 *
 * 이 파일은 관제탑·회원 앱이 함께 쓴다. functions/metric-change.js 가 같은 표를 따로 들고 있다
 * (functions 는 js/ 를 읽지 못한다). 두 표가 같은지는 tests/metric-change.test.js 가 본다.
 */
export const METRIC_MIN_CHANGE = Object.freeze({
    // ── 혈액검사 ──
    glucose: Object.freeze({ abs: 20, rel: 0.15 }),            // mg/dL. 약 133 넘으면 15% (160 → 24)
    hba1c: Object.freeze({ abs: 0.5 }),                        // %p
    totalCholesterol: Object.freeze({ abs: 30, rel: 0.15 }),   // mg/dL
    ldl: Object.freeze({ abs: 30, rel: 0.25 }),                // mg/dL
    hdl: Object.freeze({ abs: 10 }),                           // mg/dL
    nonHdl: Object.freeze({ abs: 30, rel: 0.2 }),              // mg/dL
    triglyceride: Object.freeze({ abs: 60, rel: Object.freeze({ up: 0.75, down: 0.4 }) }), // mg/dL
    ast: Object.freeze({ abs: 10, rel: 0.35 }),                // U/L
    alt: Object.freeze({ abs: 10, rel: 0.4 }),                 // U/L
    ggt: Object.freeze({ abs: 10, rel: 0.35 }),                // U/L
    // eGFR 은 비율로 본다(RCV 약 17~20%). 바닥값을 크게 두면 신기능이 낮을수록(40 → 28, 20 → 14) 큰 감소를
    // 놓친다(2026-12-01 검토). 바닥값 3 은 정수로 적히는 값의 반올림 몫만 막는다.
    gfr: Object.freeze({ abs: 3, rel: 0.2, quietAtOrAbove: 90 }), // mL/min/1.73m²
    creatinine: Object.freeze({ abs: 0.2, rel: 0.15 }),        // mg/dL
    uricAcid: Object.freeze({ abs: 1.5, rel: 0.25 }),          // mg/dL
    // ── 혈압 (대표 결정 2026-09-15) ──
    bpSystolic: Object.freeze({ abs: 10 }),                    // mmHg
    bpDiastolic: Object.freeze({ abs: 5 }),                    // mmHg
    // ── 몸 ──
    weight: Object.freeze({ abs: 1.5 }),                       // kg
    bmi: Object.freeze({ abs: 0.5 }),                          // kg/m²
    waist: Object.freeze({ abs: 4 }),                          // cm
    bodyFatPct: Object.freeze({ abs: 3 }),                     // %p (체지방률)
    bodyFat: Object.freeze({ abs: 2 }),                        // kg (체지방량)
    muscle: Object.freeze({ abs: 1.5 }),                       // kg (골격근량)
    visceral: Object.freeze({ abs: 2 }),                       // 내장지방 레벨
    // ── 생활 기록 ──
    steps: Object.freeze({ abs: 1000, rel: 0.2 }),             // 보/일. 5,000보 넘으면 20% (8,000 → 1,600)
    sleepHours: Object.freeze({ abs: 0.75 }),                  // 시간/밤
    dietGrade: Object.freeze({ abs: 10 }),                     // 점(0~100, 끼니 등급 평균)
    dietChecks: Object.freeze({ abs: 0.5 }),                   // 개(0~5, 끼니당 통과한 식단 체크 수)
    exerciseMinutes: Object.freeze({ abs: 60, rel: 0.4 }),     // 분/주
});

// 화면마다 같은 수치를 다른 이름으로 부른다. 표는 하나로 두고 이름만 맞춘다.
const KEY_ALIASES = Object.freeze({
    triglycerides: 'triglyceride',
    egfr: 'gfr',
    smm: 'muscle',
    fatPct: 'bodyFatPct',
    bodyFatPercent: 'bodyFatPct',
    waistCm: 'waist',
    dietScore: 'dietGrade',
});

function toFiniteNumber(value) {
    if (value === null || value === undefined || value === '') return null;
    const number = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(number) ? number : null;
}

export function metricChangeRule(key) {
    return METRIC_MIN_CHANGE[KEY_ALIASES[key] || key] || null;
}

/** 이 수치가 previous 에서 recent 쪽으로 움직일 때 넘어야 할 크기. 기준이 없으면 null. */
export function requiredChange(key, previous, recent) {
    const rule = metricChangeRule(key);
    const prev = toFiniteNumber(previous);
    if (!rule || prev === null) return null;
    const next = toFiniteNumber(recent);
    let rel = rule.rel || 0;
    if (rel && typeof rel === 'object') rel = (next !== null && next > prev) ? rel.up : rel.down;
    return Math.max(rule.abs, rel * Math.abs(prev));
}

/**
 * 기준의 몇 배만큼 움직였나. 1 이상이면 말할 만하다. 기준이 없거나 값이 없으면 null.
 * 지표를 가로질러 "누가 더 크게 움직였나" 를 견줄 때도 이 값을 쓴다 — 걸음수 2,000보와
 * 공복혈당 20 은 단위로는 견줄 수 없지만, 둘 다 '기준의 두 배' 면 같은 크기다.
 */
export function changeMultiple(key, previous, recent) {
    const prev = toFiniteNumber(previous);
    const next = toFiniteNumber(recent);
    const rule = metricChangeRule(key);
    if (!rule || prev === null || next === null) return null;
    if (rule.quietAtOrAbove !== undefined && prev >= rule.quietAtOrAbove && next >= rule.quietAtOrAbove) return 0;
    const required = requiredChange(key, prev, next);
    if (!(required > 0)) return null;
    return Math.abs(next - prev) / required;
}

/** 말할 만큼 움직였나. 1e-9 는 부동소수 오차 몫이다(당화혈색소 7.7 → 8.2 의 차가 0.4999999999999991 이다). */
export function isMeaningfulChange(key, previous, recent) {
    const multiple = changeMultiple(key, previous, recent);
    return multiple !== null && multiple >= 1 - 1e-9;
}

/**
 * 좋아졌으면 1, 나빠졌으면 -1, 말할 만큼 움직이지 않았거나 좋고 나쁨이 없으면 0.
 * better: 높을수록 좋으면 1 또는 'up', 낮을수록 좋으면 -1 또는 'down', 없으면 0·null.
 */
export function judgeChange(key, previous, recent, better) {
    const direction = better === 'up' ? 1 : better === 'down' ? -1 : Math.sign(Number(better) || 0);
    if (!direction || !isMeaningfulChange(key, previous, recent)) return 0;
    return Math.sign(Number(recent) - Number(previous)) * direction;
}
