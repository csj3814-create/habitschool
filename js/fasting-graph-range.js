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
