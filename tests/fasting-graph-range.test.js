import { describe, expect, it } from 'vitest';
import {
    FASTING_GRAPH_RANGES,
    buildFastingSeries,
    fastingAxisTicks,
    fastingRangeStartDate,
    fastingRowFromLog,
    fastingXDomain,
    normalizeFastingRange,
    prepareFastingRows
} from '../js/fasting-graph-range.js';
import { readAppSource, readRepoFile } from './source-helpers.js';

// 공복 지표 그래프 기간 (2026-12-13 대표 제보: 30일만 보여 긴 흐름을 볼 수 없었다).
const day = (offset) => new Date(Date.UTC(2026, 0, 1) + offset * 86400000).toISOString().slice(0, 10);
const weightRows = (count, every) => Array.from({ length: count }, (_, i) => ({
    date: day(i * every), weight: 70 + i / 10, glucose: null, bpSystolic: null, bpDiastolic: null
}));

describe('기간의 첫날', () => {
    it('오늘부터 거꾸로 센 날짜다 (오늘 포함)', () => {
        expect(fastingRangeStartDate('30', '2026-12-14')).toBe('2026-11-15');
        expect(fastingRangeStartDate('100', '2026-12-14')).toBe('2026-09-06');
        expect(fastingRangeStartDate('365', '2026-12-14')).toBe('2025-12-15');
        expect(fastingRangeStartDate('all', '2026-12-14')).toBeNull();
    });

    it('모르는 기간은 30일로', () => {
        expect(FASTING_GRAPH_RANGES).toEqual(['30', '100', '365', 'all']);
        expect(normalizeFastingRange('7')).toBe('30');
        expect(normalizeFastingRange(365)).toBe('365');
    });
});

describe('기록 행', () => {
    it('공복 지표가 하나라도 있는 기록만 행이 된다', () => {
        expect(fastingRowFromLog({ date: '2026-12-01', metrics: { weight: '71.2' } }))
            .toEqual({ date: '2026-12-01', weight: 71.2, glucose: null, bpSystolic: null, bpDiastolic: null });
        expect(fastingRowFromLog({ date: '2026-12-01', metrics: {} })).toBeNull();
        expect(fastingRowFromLog({ date: 'bad', metrics: { weight: 70 } })).toBeNull();
    });

    it('기간 밖은 빼고 날짜 순으로, 같은 날은 하나만', () => {
        const rows = prepareFastingRows([
            { date: '2026-12-10', weight: 71 },
            { date: '2026-11-01', weight: 72 },
            { date: '2026-12-01', weight: 73 },
            { date: '2026-12-10', weight: 70 }
        ], { range: '30', todayStr: '2026-12-14' });
        expect(rows.map((r) => [r.date, r.weight])).toEqual([['2026-12-01', 73], ['2026-12-10', 70]]);
    });
});

describe('점 만들기', () => {
    it('100일 안쪽은 하루하루 그대로', () => {
        const { points, weekly } = buildFastingSeries(weightRows(30, 3), 'weight');
        expect(weekly).toBe(false);
        expect(points).toHaveLength(30);
    });

    it('100일보다 길게 펼쳐지면 주 평균으로 묶는다', () => {
        const { points, weekly } = buildFastingSeries(weightRows(300, 1), 'weight');
        expect(weekly).toBe(true);
        expect(points.length).toBeLessThanOrEqual(44);
        expect(points.reduce((s, p) => s + p.count, 0)).toBe(300);
        // 2026-01-01 은 목요일 — 첫 주는 목~일 4일의 평균
        expect(points[0]).toMatchObject({ count: 4, y: 70.2 });
    });

    it('x 축은 날짜에 비례하고, 고른 기간은 오늘까지 그린다', () => {
        const rows = prepareFastingRows([
            { date: '2026-12-01', weight: 70 },
            { date: '2026-12-03', weight: 71 },
            { date: '2026-12-13', weight: 72 }
        ], { range: '30', todayStr: '2026-12-14' });
        const series = buildFastingSeries(rows, 'weight');
        const domain = fastingXDomain([series], { range: '30', todayStr: '2026-12-14' });
        const [a, b, c] = series.points.map((p) => (p.day - domain.min) / (domain.max - domain.min));
        expect(a).toBe(0);
        expect(b).toBeCloseTo(2 / 13, 5);
        expect(c).toBeCloseTo(12 / 13, 5);
    });

    it('1년 넘게 펼쳐지면 눈금은 연/월', () => {
        const domain = { min: 19000, max: 19800 };
        expect(fastingAxisTicks(domain, 4).every((tick) => /^\d{2}\/\d{2}$/.test(tick.label))).toBe(true);
        expect(fastingAxisTicks(domain, 4)[0].label).toBe('22/01');
    });
});

describe('화면', () => {
    const html = readRepoFile('index.html');
    const app = readAppSource();

    it('기간 칩 넷이 있고, 제목에 30일이 박혀 있지 않다', () => {
        const card = html.slice(html.indexOf('id="fasting-graph-card"'), html.indexOf('id="fasting-chart"'));
        for (const range of ['30', '100', '365', 'all']) {
            expect(card).toContain(`onclick="switchFastingRange('${range}', this)"`);
        }
        expect(card).not.toContain('최근 30일');
    });

    it('기간을 날짜로 읽고, 「전체」는 상한까지만 읽는다', () => {
        expect(app).toContain('where("date", ">=", start), orderBy("date", "desc")');
        expect(app).toContain('limit(FASTING_ALL_RANGE_LIMIT)');
        expect(app).not.toContain('orderBy("date", "desc"), limit(30));\n        const snapshot = await getDocs(q);\n        fastingGraphData');
    });

    it('영문 사전에 기간 문구가 있다', () => {
        const en = readRepoFile('js/i18n-en.js');
        for (const key of ['range30', 'range100', 'range365', 'rangeAll', 'rangeAria', 'weeklyNote']) {
            expect(en).toContain(`'diet.fastingGraph.${key}'`);
        }
    });
});
