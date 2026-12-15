/**
 * 공복 지표 추이 그래프의 기간 (2026-12-13 대표 제보: 30일만 보여 긴 흐름을 볼 수 없었다).
 *
 * - 기간: 30일 · 100일 · 365일 · 전체. 기간은 「기록 30개」가 아니라 오늘부터 거꾸로 센 날짜다.
 * - 긴 기간(100일 넘게 펼쳐진 기록)은 주 평균으로 묶는다 — 점 수백 개가 한 줄로 뭉개지지 않게.
 * - x 축은 날짜에 비례한다. 기록이 드문드문해도 간격이 실제 날짜만큼 벌어진다.
 *
 * 화면(캔버스) 그리기는 js/app-core.js drawFastingChart 가 하고, 여기는 계산만 한다.
 */

export const FASTING_GRAPH_RANGES = ['30', '100', '365', 'all'];
export const FASTING_GRAPH_DEFAULT_RANGE = '30';
// 이보다 길게 펼쳐진 기록은 주 평균으로 묶는다.
export const FASTING_WEEKLY_AFTER_DAYS = 100;
// 「전체」에서 한 번에 읽는 기록 수의 상한(약 5년). 기록마다 사진 주소 등이 실려 있어 끝없이 읽지 않는다.
export const FASTING_ALL_RANGE_LIMIT = 2000;

const DAY_MS = 24 * 60 * 60 * 1000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeFastingRange(range) {
    const key = String(range ?? '');
    return FASTING_GRAPH_RANGES.includes(key) ? key : FASTING_GRAPH_DEFAULT_RANGE;
}

function dayNumber(dateStr) {
    if (!DATE_RE.test(String(dateStr || ''))) return null;
    const [y, m, d] = dateStr.split('-').map(Number);
    const ms = Date.UTC(y, m - 1, d);
    return Number.isFinite(ms) ? Math.round(ms / DAY_MS) : null;
}

function dateFromDayNumber(n) {
    return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** 기간의 첫날(포함). 「전체」는 null. todayStr 은 회원 시간대의 오늘 'YYYY-MM-DD'. */
export function fastingRangeStartDate(range, todayStr) {
    const key = normalizeFastingRange(range);
    if (key === 'all') return null;
    const today = dayNumber(todayStr);
    if (today === null) return null;
    return dateFromDayNumber(today - (Number(key) - 1));
}

function readNumber(value) {
    const n = parseFloat(value);
    return Number.isFinite(n) && n > 0 ? n : null;
}

/** daily_logs 문서 데이터 하나 → 그래프 행. 공복 지표가 하나도 없으면 null. */
export function fastingRowFromLog(data) {
    const metrics = data && typeof data === 'object' ? data.metrics : null;
    if (!metrics || typeof metrics !== 'object' || !DATE_RE.test(String(data.date || ''))) return null;
    const row = {
        date: data.date,
        weight: readNumber(metrics.weight),
        glucose: readNumber(metrics.glucose),
        bpSystolic: readNumber(metrics.bpSystolic),
        bpDiastolic: readNumber(metrics.bpDiastolic)
    };
    return row.weight !== null || row.glucose !== null || row.bpSystolic !== null ? row : null;
}

/** 행 목록을 날짜 오름차순으로, 같은 날짜는 하나로(나중 것). 기간 밖 행은 뺀다. */
export function prepareFastingRows(rows, { range = FASTING_GRAPH_DEFAULT_RANGE, todayStr = '' } = {}) {
    const start = fastingRangeStartDate(range, todayStr);
    const byDate = new Map();
    for (const row of rows || []) {
        if (!row || !DATE_RE.test(String(row.date || ''))) continue;
        if (start && row.date < start) continue;
        if (todayStr && row.date > todayStr) continue;
        byDate.set(row.date, row);
    }
    return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// 월요일 시작 주의 첫날(일 번호).
function weekStartDay(n) {
    const weekday = (new Date(n * DAY_MS).getUTCDay() + 6) % 7; // 월=0
    return n - weekday;
}

const round1 = (n) => Math.round(n * 10) / 10;

/**
 * 한 지표의 점들. 기록이 FASTING_WEEKLY_AFTER_DAYS 보다 길게 펼쳐져 있으면 주 평균.
 * 반환: { points: [{ date, day, y, count }], weekly }
 * - date 는 원래 날짜(주 평균이면 그 주에 실제로 기록한 날들의 가운데 날)
 * - day 는 x 위치에 쓰는 일 번호
 */
export function buildFastingSeries(rows, key) {
    const raw = (rows || [])
        .filter((row) => row && row[key] !== null && row[key] !== undefined && Number.isFinite(Number(row[key])))
        .map((row) => ({ date: row.date, day: dayNumber(row.date), y: Number(row[key]) }))
        .filter((p) => p.day !== null);
    if (raw.length < 2) return { points: raw.map((p) => ({ ...p, count: 1 })), weekly: false };
    const span = raw[raw.length - 1].day - raw[0].day;
    if (span <= FASTING_WEEKLY_AFTER_DAYS) {
        return { points: raw.map((p) => ({ ...p, count: 1 })), weekly: false };
    }
    const weeks = new Map();
    for (const p of raw) {
        const w = weekStartDay(p.day);
        if (!weeks.has(w)) weeks.set(w, []);
        weeks.get(w).push(p);
    }
    const points = [...weeks.keys()].sort((a, b) => a - b).map((w) => {
        const list = weeks.get(w);
        const day = Math.round(list.reduce((s, p) => s + p.day, 0) / list.length);
        return {
            date: dateFromDayNumber(day),
            day,
            y: round1(list.reduce((s, p) => s + p.y, 0) / list.length),
            count: list.length
        };
    });
    return { points, weekly: true };
}

/** 날짜에 비례한 x 축의 범위. 기간을 고른 경우에는 그 기간 전체를, 「전체」는 기록 처음~끝. */
export function fastingXDomain(seriesList, { range = FASTING_GRAPH_DEFAULT_RANGE, todayStr = '' } = {}) {
    const days = seriesList.flatMap((s) => s.points.map((p) => p.day));
    if (!days.length) return null;
    let min = Math.min(...days);
    let max = Math.max(...days);
    const key = normalizeFastingRange(range);
    const today = dayNumber(todayStr);
    if (key !== 'all' && today !== null) {
        // 고른 기간이 축 전체다. 단, 기록이 그보다 늦게 시작했으면 첫 기록부터 — 빈 앞쪽을 길게 그리지 않는다.
        max = Math.max(max, today);
        min = Math.min(min, max);
    }
    if (max === min) max = min + 1;
    return { min, max };
}

/** x 축 눈금 날짜 3~5개. 1년 넘게 펼쳐지면 'YY/MM', 아니면 'MM/DD'. */
export function fastingAxisTicks(domain, count = 4) {
    if (!domain) return [];
    const span = domain.max - domain.min;
    const n = Math.max(2, Math.min(5, count));
    const ticks = [];
    for (let i = 0; i < n; i += 1) {
        const day = Math.round(domain.min + (span * i) / (n - 1));
        const date = dateFromDayNumber(day);
        const label = span > 366 ? `${date.slice(2, 4)}/${date.slice(5, 7)}` : `${date.slice(5, 7)}/${date.slice(8, 10)}`;
        if (!ticks.some((t) => t.label === label)) ticks.push({ day, label });
    }
    return ticks;
}

/**
 * 그래프 바탕에 칠하는 단계. from 은 그 단계가 시작하는 값(포함, after 가 있으면 그 값을 넘어야), key 는 i18n 열쇠.
 * 기준은 건강습관 점수(js/le8-score.js)와 같아야 한다 — tests/fasting-graph-zones.test.js 가 맞춰 본다.
 */
const BMI_ZONES = [
    { from: 0, key: 'le8.bmi.under', tone: 'low' },
    { from: 18.5, key: 'le8.bmi.normal', tone: 'good' },
    { from: 23, key: 'le8.bmi.over', tone: 'watch' },
    { from: 25, key: 'diet.fastingGraph.obese1', tone: 'warn' },
    { from: 30, key: 'diet.fastingGraph.obese2', tone: 'high' },
    { from: 35, key: 'diet.fastingGraph.obese3', tone: 'severe' }
];
// 대한고혈압학회 단계. 「주의」는 수축기에만 있다(이완기는 80을 넘으면 바로 전단계).
// 정상은 120/80 「이하」다(2026-12-15 대표 결정) — 정확히 120 이나 80 인 날은 정상. 건강습관 점수는
// 미국심장협회 방식 그대로 120·80 미만을 만점으로 보므로, 이 두 값에서만 그래프와 다르다.
const SYSTOLIC_ZONES = [
    { from: 0, key: 'diet.fastingGraph.bpNormal', tone: 'good' },
    { from: 120, after: true, key: 'diet.fastingGraph.bpElevated', tone: 'watch' },
    { from: 130, key: 'diet.fastingGraph.bpPre', tone: 'warn' },
    { from: 140, key: 'diet.fastingGraph.bpStage1', tone: 'high' },
    { from: 160, key: 'diet.fastingGraph.bpStage2', tone: 'severe' }
];
const DIASTOLIC_ZONES = [
    { from: 0, key: 'diet.fastingGraph.bpNormal', tone: 'good' },
    { from: 80, after: true, key: 'diet.fastingGraph.bpPre', tone: 'warn' },
    { from: 90, key: 'diet.fastingGraph.bpStage1', tone: 'high' },
    { from: 100, key: 'diet.fastingGraph.bpStage2', tone: 'severe' }
];
// 공복 혈당. 70 미만은 저혈당 범위라 초록으로 칠하지 않는다.
const GLUCOSE_ZONES = [
    { from: 0, key: 'diet.fastingGraph.glucoseLow', tone: 'low' },
    { from: 70, key: 'diet.fastingGraph.bpNormal', tone: 'good' },
    { from: 100, key: 'diet.fastingGraph.glucosePre', tone: 'warn' },
    { from: 126, key: 'diet.fastingGraph.glucoseDiabetic', tone: 'high' }
];
// 가벼운 쪽 → 무거운 쪽
const BP_STAGE_ORDER = SYSTOLIC_ZONES.map((zone) => zone.key);

const zoneAt = (zones, value) => zones.filter((zone) => (zone.after ? value > zone.from : value >= zone.from)).pop() || null;

/** 키(cm). 입력 중이거나 잘못된 값이면 null — 프로필 저장이 받는 범위와 같다. */
export function validHeightCm(value) {
    const n = parseFloat(value);
    return Number.isFinite(n) && n >= 100 && n <= 250 ? n : null;
}

/** 지표별 단계. 체중은 키로 BMI 경계를 kg 으로 바꾼 것 — 키를 모르면 빈 목록. */
export function fastingZones(metricKey, heightCm = null) {
    if (metricKey === 'bpSystolic') return SYSTOLIC_ZONES;
    if (metricKey === 'bpDiastolic') return DIASTOLIC_ZONES;
    if (metricKey === 'glucose') return GLUCOSE_ZONES;
    const height = metricKey === 'weight' ? validHeightCm(heightCm) : null;
    if (height === null) return [];
    const square = (height / 100) ** 2;
    return BMI_ZONES.map((zone) => ({ ...zone, from: zone.from * square }));
}

/** 체중과 키 → { bmi, key }. 키를 모르면 null. */
export function bmiStage(weightKg, heightCm) {
    const height = validHeightCm(heightCm);
    const weight = readNumber(weightKg);
    if (height === null || weight === null) return null;
    const bmi = weight / (height / 100) ** 2;
    return { bmi, key: zoneAt(BMI_ZONES, bmi).key };
}

/** 공복 혈당의 단계. */
export function glucoseStage(value) {
    const glucose = readNumber(value);
    return glucose === null ? null : zoneAt(GLUCOSE_ZONES, glucose).key;
}

/** 한 번 잰 혈압의 단계 — 수축기와 이완기 중 무거운 쪽. 둘 다 있어야 정한다. */
export function bloodPressureStage(systolic, diastolic) {
    const sbp = readNumber(systolic);
    const dbp = readNumber(diastolic);
    if (sbp === null || dbp === null) return null;
    const keys = [zoneAt(SYSTOLIC_ZONES, sbp).key, zoneAt(DIASTOLIC_ZONES, dbp).key];
    return keys.sort((a, b) => BP_STAGE_ORDER.indexOf(b) - BP_STAGE_ORDER.indexOf(a))[0];
}

/**
 * 세로축 범위. 기록 전체에 더해, 정상 칸의 가까운 쪽 경계까지 늘 넣는다 —
 * 수치가 높은(낮은) 분도 정상이 어디인지 보이게 (2026-12-15 대표 요청).
 */
export function fastingYDomain(values, zones = []) {
    let min = Math.min(...values);
    let max = Math.max(...values);
    const goodIndex = zones.findIndex((zone) => zone.tone === 'good');
    if (goodIndex >= 0) {
        const floor = zones[goodIndex].from;
        const edge = max < floor ? floor : zones[goodIndex + 1].from;
        min = Math.min(min, edge);
        max = Math.max(max, edge);
    }
    const margin = (max - min || 1) * 0.12;
    return { min: min - margin, max: max + margin };
}

/**
 * 단계 이름을 칸 안 어디에 적을지 — 선(obstacles: 선이 지나는 화면 좌표들)과 가장 덜 겹치는 자리.
 * 겹치지 않는 자리가 여럿이면 오른쪽·가운데가 먼저. 칸이 글자보다 얇으면 null.
 * 반환: 글자 왼쪽 끝 x 와 세로 가운데 y.
 */
export function placeZoneLabel({ left, right, top, bottom }, textWidth, obstacles = [], textHeight = 12) {
    const inset = 6;
    if (bottom - top < textHeight) return null;
    const half = textHeight / 2;
    const xStart = left + inset;
    const xEnd = Math.max(xStart, right - inset - textWidth);
    const xs = [1, 0.75, 0.5, 0.25, 0].map((r) => xStart + (xEnd - xStart) * r);
    const ys = [(top + bottom) / 2, top + half, bottom - half];
    let best = null;
    for (const x of xs) {
        for (const y of ys) {
            const hits = obstacles.filter((p) => p.x > x - 4 && p.x < x + textWidth + 4 && p.y > y - half - 2 && p.y < y + half + 2).length;
            if (!best || hits < best.hits) best = { x, y, hits };
        }
    }
    return { x: best.x, y: best.y };
}

/** 세로축 범위 안에 보이는 단계들: [{ key, tone, from, to, startsInside }] (아래 → 위) */
export function visibleZones(zones, domain) {
    return zones.map((zone, i) => ({
        key: zone.key,
        tone: zone.tone,
        from: Math.max(zone.from, domain.min),
        to: Math.min(zones[i + 1]?.from ?? Infinity, domain.max),
        startsInside: zone.from > domain.min && zone.from < domain.max
    })).filter((zone) => zone.to > zone.from);
}
