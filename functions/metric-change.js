"use strict";

/**
 * 수치마다 "말할 만큼 움직였다" 고 볼 최소 변화 — js/metric-change.js 와 **같은 표**.
 *
 * functions 는 js/ 를 읽지 못해서(hosting 과 functions 는 따로 올라간다) 표를 한 벌 더 둔다.
 * 두 벌이 갈라지면 관제탑은 조용한데 AI 편지·메일은 같은 변화를 칭찬하는 일이 생긴다.
 * tests/metric-change.test.js 가 두 표와 계산이 같은지 본다. 고칠 때는 둘 다 고친다.
 *
 * 쓰는 곳: health-trends.js(관제탑 추이 표·처방 대기열의 개선·악화), monthly-coaching.js(4주 코칭 편지가
 * '좋아졌다·나빠졌다' 를 말해도 되는 변화), reengagement-email.js(오래 쉰 분께 보내는 편지의 체중 감소).
 *
 * readingSd / readingCv 와 counts(잰 날 수)의 뜻은 js/metric-change.js 머리말에 있다 — 잰 날이 적으면
 * 더 크게 움직여야 말한다(2026-12-01 대표 승인).
 */
const METRIC_MIN_CHANGE = Object.freeze({
    glucose: Object.freeze({ abs: 20, rel: 0.15 }),
    hba1c: Object.freeze({ abs: 0.5 }),
    totalCholesterol: Object.freeze({ abs: 30, rel: 0.15 }),
    ldl: Object.freeze({ abs: 30, rel: 0.25 }),
    hdl: Object.freeze({ abs: 10 }),
    nonHdl: Object.freeze({ abs: 30, rel: 0.2 }),
    triglyceride: Object.freeze({ abs: 60, rel: Object.freeze({ up: 0.75, down: 0.4 }) }),
    ast: Object.freeze({ abs: 10, rel: 0.35 }),
    alt: Object.freeze({ abs: 10, rel: 0.4 }),
    ggt: Object.freeze({ abs: 10, rel: 0.35 }),
    gfr: Object.freeze({ abs: 3, rel: 0.2, quietAtOrAbove: 90 }),
    creatinine: Object.freeze({ abs: 0.2, rel: 0.15 }),
    uricAcid: Object.freeze({ abs: 1.5, rel: 0.25 }),
    bpSystolic: Object.freeze({ abs: 10, readingSd: 8.5 }),
    bpDiastolic: Object.freeze({ abs: 5, readingSd: 5.8 }),
    weight: Object.freeze({ abs: 1.5 }),
    bmi: Object.freeze({ abs: 0.5 }),
    waist: Object.freeze({ abs: 4 }),
    bodyFatPct: Object.freeze({ abs: 3 }),
    bodyFat: Object.freeze({ abs: 2 }),
    muscle: Object.freeze({ abs: 1.5 }),
    visceral: Object.freeze({ abs: 2 }),
    steps: Object.freeze({ abs: 1000, rel: 0.2, readingCv: 0.3 }),
    sleepHours: Object.freeze({ abs: 0.75, readingSd: 1 }),
    dietGrade: Object.freeze({ abs: 10 }),
    dietChecks: Object.freeze({ abs: 0.5 }),
    exerciseMinutes: Object.freeze({ abs: 60, rel: 0.4 }),
});

const KEY_ALIASES = Object.freeze({
    triglycerides: "triglyceride",
    egfr: "gfr",
    smm: "muscle",
    fatPct: "bodyFatPct",
    bodyFatPercent: "bodyFatPct",
    waistCm: "waist",
    dietScore: "dietGrade",
});

function toFiniteNumber(value) {
    if (value === null || value === undefined || value === "") return null;
    const number = typeof value === "number" ? value : Number(value);
    return Number.isFinite(number) ? number : null;
}

function metricChangeRule(key) {
    return METRIC_MIN_CHANGE[KEY_ALIASES[key] || key] || null;
}

const Z95 = 1.96;

function positiveCount(value) {
    const number = toFiniteNumber(value);
    return number !== null && number > 0 ? number : null;
}

function readingNoise(key, previous, counts) {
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

function requiredChange(key, previous, recent, counts) {
    const rule = metricChangeRule(key);
    const prev = toFiniteNumber(previous);
    if (!rule || prev === null) return null;
    const next = toFiniteNumber(recent);
    let rel = rule.rel || 0;
    if (rel && typeof rel === "object") rel = (next !== null && next > prev) ? rel.up : rel.down;
    return Math.max(rule.abs, rel * Math.abs(prev), readingNoise(key, prev, counts));
}

function changeMultiple(key, previous, recent, counts) {
    const prev = toFiniteNumber(previous);
    const next = toFiniteNumber(recent);
    const rule = metricChangeRule(key);
    if (!rule || prev === null || next === null) return null;
    if (rule.quietAtOrAbove !== undefined && prev >= rule.quietAtOrAbove && next >= rule.quietAtOrAbove) return 0;
    const required = requiredChange(key, prev, next, counts);
    if (!(required > 0)) return null;
    return Math.abs(next - prev) / required;
}

function isMeaningfulChange(key, previous, recent, counts) {
    const multiple = changeMultiple(key, previous, recent, counts);
    return multiple !== null && multiple >= 1 - 1e-9;
}

function isHeldByFewReadings(key, previous, recent, counts) {
    return isMeaningfulChange(key, previous, recent) && !isMeaningfulChange(key, previous, recent, counts);
}

module.exports = {
    METRIC_MIN_CHANGE,
    metricChangeRule,
    readingNoise,
    requiredChange,
    changeMultiple,
    isMeaningfulChange,
    isHeldByFewReadings,
};
