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
 *   readingSd / readingCv — 집에서 날마다 재는 수치의 **한 번 잰 값의 흔들림**(같은 단위의 SD, 또는 값에 대한
 *          비율). 잰 날 수(counts)를 함께 주면 그만큼 기준이 올라간다(아래 readingNoise).
 *
 * 잰 날이 적으면 더 크게 움직여야 말한다(2026-12-01 대표 승인 "그렇게 해줘").
 *   혈압 10/5 는 4주에 6번(이완기 11번)쯤 잰 평균끼리일 때의 기준이다. 4주에 두 번만 잰 평균은 그 자체로
 *   수축기 17, 이완기 11 쯤 흔들린다. 그래서 아예 말하지 않는 대신 기준을
 *   max(위 기준, 1.96 × 한 번의 흔들림 × √(1/n직전 + 1/n최근)) 로 올린다. 150 → 125 처럼 크게 움직이면 두 번만
 *   재도 말한다. 경보(126·140/90)는 잰 값 하나로 판단하므로 이 계산과 상관없다.
 *   공복혈당 20 은 처음부터 한 번 잰 값끼리의 기준(가정용 혈당계 날마다 SD 7.5 × 2.77)이라 올리지 않는다.
 *   체중·혈액검사·체성분도 기준이 이미 한 번 잰 값끼리의 흔들림이다.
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
    // 한 번 잰 가정혈압의 날마다 SD: 수축기 약 8.5, 이완기 5.6~6.0 (Stergiou 2002, Guimarães-Neto 2025)
    bpSystolic: Object.freeze({ abs: 10, readingSd: 8.5 }),    // mmHg. 4주에 6번 넘게 재면 10, 두 번이면 17, 한 번끼리 24
    bpDiastolic: Object.freeze({ abs: 5, readingSd: 5.8 }),    // mmHg. 11번 넘게 재면 5, 두 번이면 11, 한 번끼리 16
    // ── 몸 ──
    weight: Object.freeze({ abs: 1.5 }),                       // kg
    bmi: Object.freeze({ abs: 0.5 }),                          // kg/m²
    waist: Object.freeze({ abs: 4 }),                          // cm
    bodyFatPct: Object.freeze({ abs: 3 }),                     // %p (체지방률)
    bodyFat: Object.freeze({ abs: 2 }),                        // kg (체지방량)
    muscle: Object.freeze({ abs: 1.5 }),                       // kg (골격근량)
    visceral: Object.freeze({ abs: 2 }),                       // 내장지방 레벨
    // ── 생활 기록 ──
    // 하루 걸음수의 날마다 흔들림 CV 약 30~35% (Demeyer 2016, Brady 2023) — 낮은 쪽을 쓴다.
    steps: Object.freeze({ abs: 1000, rel: 0.2, readingCv: 0.3 }), // 보/일. 5,000보 넘으면 20%. 14일이면 22%, 7일이면 31%
    // 밤마다 수면 시간의 개인 내 SD 61~86분 (Messman 2022) — 튀는 밤에 덜 흔들리는 61분(약 1시간)을 쓴다.
    sleepHours: Object.freeze({ abs: 0.75, readingSd: 1 }),    // 시간/밤. 14밤이면 45분, 7밤이면 63분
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

/** 95% 양쪽 — 흔들림 계산에 곱하는 수. */
const Z95 = 1.96;

function positiveCount(value) {
    const number = toFiniteNumber(value);
    return number !== null && number > 0 ? number : null;
}

/**
 * 잰 날 수만큼 평균이 흔들리는 크기 — 이보다 작은 변화는 흔들림일 수 있다.
 * counts = { previous: 직전 쪽 잰 날 수, recent: 최근 쪽 잰 날 수 }. 주 평균의 평균이면 유효 횟수를 준다.
 * 잰 날 수를 모르거나(혈액검사처럼 한 번씩 재는 것) 이 수치에 흔들림 값이 없으면 0 이다.
 */
export function readingNoise(key, previous, counts) {
    const rule = metricChangeRule(key);
    if (!rule || !counts) return 0;
    const prev = toFiniteNumber(previous);
    const spread = rule.readingSd !== undefined ? rule.readingSd
        : (rule.readingCv !== undefined && prev !== null ? rule.readingCv * Math.abs(prev) : null);
    if (!(spread > 0)) return 0;
    const before = positiveCount(counts.previous);
    const after = positiveCount(counts.recent);
    if (before === null || after === null) return 0;
    return Z95 * spread * Math.sqrt(1 / before + 1 / after);
}

/**
 * 이 수치가 previous 에서 recent 쪽으로 움직일 때 넘어야 할 크기. 기준이 없으면 null.
 * counts(잰 날 수)를 주면 적게 잰 만큼 기준이 올라간다(readingNoise).
 */
export function requiredChange(key, previous, recent, counts) {
    const rule = metricChangeRule(key);
    const prev = toFiniteNumber(previous);
    if (!rule || prev === null) return null;
    const next = toFiniteNumber(recent);
    let rel = rule.rel || 0;
    if (rel && typeof rel === 'object') rel = (next !== null && next > prev) ? rel.up : rel.down;
    return Math.max(rule.abs, rel * Math.abs(prev), readingNoise(key, prev, counts));
}

/**
 * 기준의 몇 배만큼 움직였나. 1 이상이면 말할 만하다. 기준이 없거나 값이 없으면 null.
 * 지표를 가로질러 "누가 더 크게 움직였나" 를 견줄 때도 이 값을 쓴다 — 걸음수 2,000보와
 * 공복혈당 20 은 단위로는 견줄 수 없지만, 둘 다 '기준의 두 배' 면 같은 크기다.
 */
export function changeMultiple(key, previous, recent, counts) {
    const prev = toFiniteNumber(previous);
    const next = toFiniteNumber(recent);
    const rule = metricChangeRule(key);
    if (!rule || prev === null || next === null) return null;
    if (rule.quietAtOrAbove !== undefined && prev >= rule.quietAtOrAbove && next >= rule.quietAtOrAbove) return 0;
    const required = requiredChange(key, prev, next, counts);
    if (!(required > 0)) return null;
    return Math.abs(next - prev) / required;
}

/** 말할 만큼 움직였나. 1e-9 는 부동소수 오차 몫이다(당화혈색소 7.7 → 8.2 의 차가 0.4999999999999991 이다). */
export function isMeaningfulChange(key, previous, recent, counts) {
    const multiple = changeMultiple(key, previous, recent, counts);
    return multiple !== null && multiple >= 1 - 1e-9;
}

/** 표의 기준은 넘었는데 잰 날이 적어서 말하지 않는 변화인가. 관제탑이 '유지' 옆에 이유를 적는 데 쓴다. */
export function isHeldByFewReadings(key, previous, recent, counts) {
    return isMeaningfulChange(key, previous, recent) && !isMeaningfulChange(key, previous, recent, counts);
}

/**
 * 좋아졌으면 1, 나빠졌으면 -1, 말할 만큼 움직이지 않았거나 좋고 나쁨이 없으면 0.
 * better: 높을수록 좋으면 1 또는 'up', 낮을수록 좋으면 -1 또는 'down', 없으면 0·null.
 */
export function judgeChange(key, previous, recent, better, counts) {
    const direction = better === 'up' ? 1 : better === 'down' ? -1 : Math.sign(Number(better) || 0);
    if (!direction || !isMeaningfulChange(key, previous, recent, counts)) return 0;
    return Math.sign(Number(recent) - Number(previous)) * direction;
}
