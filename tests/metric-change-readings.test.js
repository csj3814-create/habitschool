import { describe, expect, it } from 'vitest';
import * as client from '../js/metric-change.js';
import * as server from '../functions/metric-change.js';
import { readRepoFile } from './source-helpers.js';
import {
    METRIC_SPECS,
    summarizeChange,
    readingsOfWindow,
    aggregateWeeklyWithReadings,
    aggregateWeekly,
    buildMemberTrends,
    buildCohortTrends,
} from '../functions/health-trends.js';
import { buildAdminPrescriptionDrafts } from '../js/admin-utils.js';
import { _test as coaching } from '../functions/monthly-coaching.js';

// 2026-12-01 대표: "측정 횟수 조건에 안맞으면 어떡해? 경고 안해?"
//   → 경보(126·140/90)는 잰 값 하나로 판단하니 그대로 나간다. 변화(좋아졌다·나빠졌다)는 적게 잰 분이라고
//     아예 말하지 않는 대신 **더 크게 움직였을 때만** 말한다. 대표: "그렇게 해줘".
//
// 필요한 변화 = max(수치별 기준, 1.96 × 한 번 잰 값의 흔들림 × √(1/n직전 + 1/n최근)).
// 근거: tasks/2026-12-01_수치별_칭찬경고_기준.md

const both = (previous, recent) => ({ previous, recent });

describe('잰 날이 적으면 더 크게 움직여야 말한다', () => {
    const { requiredChange, isMeaningfulChange: meaningful } = client;

    it('혈압 — 4주에 두 번이면 17, 한 번끼리면 24, 여섯 번 넘게 재면 대표 기준 10', () => {
        expect(requiredChange('bpSystolic', 140, 130, both(2, 2))).toBeCloseTo(16.66, 2);
        expect(requiredChange('bpSystolic', 140, 130, both(1, 1))).toBeCloseTo(23.56, 2);
        expect(requiredChange('bpSystolic', 140, 130, both(6, 6))).toBe(10);
        expect(requiredChange('bpSystolic', 140, 130, both(5, 5))).toBeGreaterThan(10);
        expect(requiredChange('bpDiastolic', 90, 85, both(2, 2))).toBeCloseTo(11.37, 2);
        expect(requiredChange('bpDiastolic', 90, 85, both(1, 1))).toBeCloseTo(16.08, 2);
        expect(requiredChange('bpDiastolic', 90, 85, both(11, 11))).toBe(5);
        expect(requiredChange('bpDiastolic', 90, 85, both(10, 10))).toBeGreaterThan(5);
    });

    it('140 → 130 은 두 번만 쟀으면 말하지 않고, 150 → 125 처럼 크게 움직이면 두 번이어도 말한다', () => {
        expect(meaningful('bpSystolic', 140, 130, both(2, 2))).toBe(false);
        expect(meaningful('bpSystolic', 140, 130, both(12, 12))).toBe(true);
        expect(meaningful('bpSystolic', 150, 125, both(2, 2))).toBe(true);
        expect(client.isHeldByFewReadings('bpSystolic', 140, 130, both(2, 2))).toBe(true);
        expect(client.isHeldByFewReadings('bpSystolic', 140, 132, both(2, 2))).toBe(false);   // 기준에도 못 미침
        expect(client.isHeldByFewReadings('bpSystolic', 150, 125, both(2, 2))).toBe(false);   // 말한다
    });

    it('한쪽만 적어도 흔들린다 — 직전 4주 한 번, 최근 4주 매일', () => {
        expect(requiredChange('bpSystolic', 140, 130, both(1, 28))).toBeCloseTo(1.96 * 8.5 * Math.sqrt(1 + 1 / 28), 6);
        expect(meaningful('bpSystolic', 140, 125, both(1, 28))).toBe(false);
        expect(meaningful('bpSystolic', 140, 122, both(1, 28))).toBe(true);
    });

    it('걸음수 — 흔들림이 걸음수에 비례한다(14일 22%, 7일 31%)', () => {
        expect(requiredChange('steps', 8000, 9000, both(28, 28))).toBe(1600);             // 기준 20% 그대로
        expect(requiredChange('steps', 8000, 9000, both(14, 14)) / 8000).toBeCloseTo(0.222, 3);
        expect(requiredChange('steps', 8000, 9000, both(7, 7)) / 8000).toBeCloseTo(0.314, 3);
        expect(requiredChange('steps', 3000, 4000, both(7, 7))).toBe(1000);              // 바닥값이 더 크다
        expect(requiredChange('steps', 3000, 4000, both(3, 3))).toBeCloseTo(1440.3, 1);
    });

    it('수면 — 14밤이면 45분, 7밤이면 63분', () => {
        expect(requiredChange('sleepHours', 6, 7, both(14, 14)) * 60).toBe(45);
        expect(requiredChange('sleepHours', 6, 7, both(7, 7)) * 60).toBeCloseTo(62.9, 1);
        expect(meaningful('sleepHours', 6.0, 6.9, both(7, 7))).toBe(false);
        expect(meaningful('sleepHours', 6.0, 7.1, both(7, 7))).toBe(true);
    });

    it('기준이 이미 한 번 잰 값끼리인 수치는 올리지 않는다 — 공복혈당·체중·혈액검사·체성분', () => {
        for (const [key, previous, recent] of [['glucose', 100, 80], ['weight', 70, 68], ['hba1c', 7, 6.4],
            ['ldl', 120, 90], ['muscle', 25, 27], ['waist', 90, 86], ['dietGrade', 70, 80], ['exerciseMinutes', 100, 200]]) {
            expect(requiredChange(key, previous, recent, both(1, 1)), key).toBe(requiredChange(key, previous, recent));
        }
    });

    it('잰 날 수를 모르면 표의 기준만 쓴다', () => {
        for (const counts of [undefined, null, {}, both(0, 3), both(3, null), both(-1, 2), both('x', 2)]) {
            expect(requiredChange('bpSystolic', 140, 130, counts), JSON.stringify(counts)).toBe(10);
        }
    });

    it('판단(좋아짐·나빠짐)도 잰 날 수를 따른다', () => {
        expect(client.judgeChange('bpSystolic', 140, 130, 'down', both(2, 2))).toBe(0);
        expect(client.judgeChange('bpSystolic', 140, 130, 'down', both(12, 12))).toBe(1);
        expect(client.judgeChange('bpSystolic', 130, 155, 'down', both(2, 2))).toBe(-1);
    });

    it('4주 결과지 — 첫 측정 한 번과 마지막 측정 한 번이라 혈압은 24 쯤 움직여야 칠한다', () => {
        const ONE_EACH = both(1, 1);
        expect(meaningful('bpSystolic', 130, 118, ONE_EACH)).toBe(false);
        expect(meaningful('bpSystolic', 140, 116, ONE_EACH)).toBe(true);
        expect(meaningful('glucose', 120, 100, ONE_EACH)).toBe(true);    // 혈당 기준 20 은 원래 한 번끼리
        expect(meaningful('weight', 70, 68.5, ONE_EACH)).toBe(true);
    });
});

describe('서버와 관제탑·회원 앱이 같은 값으로 잰다', () => {
    it('흔들림 계산이 같다', () => {
        const keys = Object.keys(client.METRIC_MIN_CHANGE);
        const countsList = [undefined, both(1, 1), both(2, 2), both(1, 28), both(3.5, 6), both(0, 4)];
        for (const key of keys) {
            for (const [previous, recent] of [[140, 130], [8000, 9700], [6.2, 7.1], [90, 84], [3000, 4400]]) {
                for (const counts of countsList) {
                    const label = `${key} ${previous}→${recent} ${JSON.stringify(counts)}`;
                    expect(server.requiredChange(key, previous, recent, counts), label).toBe(client.requiredChange(key, previous, recent, counts));
                    expect(server.isMeaningfulChange(key, previous, recent, counts), label).toBe(client.isMeaningfulChange(key, previous, recent, counts));
                    expect(server.isHeldByFewReadings(key, previous, recent, counts), label).toBe(client.isHeldByFewReadings(key, previous, recent, counts));
                }
            }
        }
    });
});

describe('서버 추이 — 창마다 잰 날 수', () => {
    const bpSpec = METRIC_SPECS.find((spec) => spec.key === 'bpSystolic');
    // 13주 시계열. 앞 5주는 비우고, 직전 4주·최근 4주에 값과 잰 날 수를 넣는다.
    const series = (previousWeeks, recentWeeks) => {
        const weekly = Array(13).fill(null);
        const readings = Array(13).fill(0);
        previousWeeks.forEach(([value, count], i) => { if (count) { weekly[5 + i] = value; readings[5 + i] = count; } });
        recentWeeks.forEach(([value, count], i) => { if (count) { weekly[9 + i] = value; readings[9 + i] = count; } });
        return { weekly, readings };
    };

    it('주 평균의 평균이라 유효 횟수는 W² / Σ(1/n주)', () => {
        expect(readingsOfWindow([0, 7, 1, 0], 0, 4)).toEqual({ total: 8, effective: 3.5 });
        expect(readingsOfWindow([3, 3, 3, 3], 0, 4)).toEqual({ total: 12, effective: 12 });
        expect(readingsOfWindow([0, 0, 0, 0], 0, 4)).toEqual({ total: 0, effective: null });
        expect(readingsOfWindow([1, 1, 2], 0, 3).effective).toBe(3.6);    // 9 / (1 + 1 + 0.5) — 실제 4번보다 적다
    });

    it('두 번씩 잰 140 → 130 은 유지, 이유도 남긴다', () => {
        const { weekly, readings } = series([[140, 1], [140, 1]], [[130, 1], [130, 1]]);
        const summary = summarizeChange(weekly, bpSpec, { weeklyReadings: readings });
        expect(summary.direction).toBe('flat');
        expect(summary.fewReadings).toBe(true);
        expect(summary.readings).toEqual({ previous: 2, recent: 2 });
        expect(summary.effectiveReadings).toEqual({ previous: 2, recent: 2 });
    });

    it('여섯 번씩 잰 140 → 130 은 개선', () => {
        const { weekly, readings } = series([[140, 3], [140, 3]], [[130, 3], [130, 3]]);
        const summary = summarizeChange(weekly, bpSpec, { weeklyReadings: readings });
        expect(summary.direction).toBe('improved');
        expect(summary.fewReadings).toBeUndefined();
    });

    it('두 번씩 잰 150 → 125 도 개선 — 큰 변화는 적게 재도 말한다', () => {
        const { weekly, readings } = series([[150, 1], [150, 1]], [[125, 1], [125, 1]]);
        expect(summarizeChange(weekly, bpSpec, { weeklyReadings: readings }).direction).toBe('improved');
        const worse = series([[125, 1], [125, 1]], [[150, 1], [150, 1]]);
        expect(summarizeChange(worse.weekly, bpSpec, { weeklyReadings: worse.readings }).direction).toBe('worsened');
    });

    it('잰 날 수를 주지 않으면 예전처럼 표의 기준만 쓴다', () => {
        const { weekly } = series([[140, 1], [140, 1]], [[130, 1], [130, 1]]);
        const summary = summarizeChange(weekly, bpSpec);
        expect(summary.direction).toBe('improved');
        expect(summary.readings).toBeUndefined();
    });

    it('비교할 수 없어도(한 창에 한 주뿐) 잰 날 수는 적는다', () => {
        const { weekly, readings } = series([[140, 4]], [[130, 1], [130, 2]]);
        const summary = summarizeChange(weekly, bpSpec, { weeklyReadings: readings });
        expect(summary.direction).toBe('unknown');
        expect(summary.readings).toEqual({ previous: 4, recent: 3 });
        expect(summary.effectiveReadings).toBeUndefined();
    });

    it('주마다 잰 날 수를 센다 — 주간 평균은 그대로', () => {
        const weekKeys = ['2026-11-16', '2026-11-23'];
        const samples = [
            { date: '2026-11-16', value: 130 }, { date: '2026-11-18', value: 140 },
            { date: '2026-11-24', value: 120 }, { date: '2026-11-25', value: null },
        ];
        expect(aggregateWeeklyWithReadings(samples, weekKeys)).toEqual({ weekly: [135, 120], readings: [2, 1] });
        expect(aggregateWeekly(samples, weekKeys)).toEqual([135, 120]);
    });
});

// 2026-11-29(일) 기준: 최근 4주 = 11-02·09·16·23 주, 직전 4주 = 10-05·12·19·26 주.
const TODAY = '2026-11-29';
const dateAt = (start, offset) => new Date(Date.parse(`${start}T12:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
const bpLog = (date, systolic, diastolic) => ({ date, metrics: { bpSystolic: systolic, bpDiastolic: diastolic } });
const fewBpLogs = () => [
    bpLog('2026-10-06', 140, 90), bpLog('2026-10-13', 140, 90),
    bpLog('2026-11-03', 130, 85), bpLog('2026-11-10', 130, 85),
];
const dailyBpLogs = () => Array.from({ length: 56 }, (_, i) => {
    const date = dateAt('2026-10-05', i);
    return i < 28 ? bpLog(date, 140, 90) : bpLog(date, 130, 85);
});

describe('관제탑 회원 상세·꾸준 회원 표', () => {
    it('회원 상세는 창마다 잰 날 수와 주마다 잰 날 수를 함께 준다', () => {
        const result = buildMemberTrends({ logs: fewBpLogs(), todayStr: TODAY });
        const bp = result.metrics.find((metric) => metric.key === 'bpSystolic');
        expect(bp.summary.direction).toBe('flat');
        expect(bp.summary.fewReadings).toBe(true);
        expect(bp.summary.readings).toEqual({ previous: 2, recent: 2 });
        expect(bp.weeklyReadings).toHaveLength(13);
        expect(bp.weeklyReadings.reduce((sum, count) => sum + count, 0)).toBe(4);

        const daily = buildMemberTrends({ logs: dailyBpLogs(), todayStr: TODAY }).metrics.find((metric) => metric.key === 'bpSystolic');
        expect(daily.summary.direction).toBe('improved');
        expect(daily.summary.readings).toEqual({ previous: 28, recent: 28 });
    });

    it('꾸준 회원 표의 개선 인원도 그 사람이 잰 날 수로 센다', () => {
        // 둘 다 꾸준 회원(최근 30일 중 15일 이상 포인트) — 혈압만 다르게 잰다.
        const active = Array.from({ length: 29 }, (_, i) => ({ date: dateAt('2026-11-01', i), awardedPoints: { dietPoints: 10 } }));
        const merge = (logs) => {
            const byDate = new Map(active.map((log) => [log.date, { ...log }]));
            for (const log of logs) byDate.set(log.date, { ...(byDate.get(log.date) || {}), ...log });
            return [...byDate.values()];
        };
        const result = buildCohortTrends({ todayStr: TODAY, logsByUid: { few: merge(fewBpLogs()), daily: merge(dailyBpLogs()) }, profiles: {} });
        const bp = result.metrics.find((metric) => metric.key === 'bpSystolic');
        expect(result.memberCount).toBe(2);
        expect(bp.counts.improved).toBe(1);
        expect(bp.counts.flat).toBe(1);
        // 여러 분의 평균 방향은 예전처럼 평균의 기준(2%)으로 본다.
        expect(bp.summary.readings).toBeUndefined();
    });
});

describe('주간 처방 카드', () => {
    const TODAY_RX = '2026-12-01';
    const FULL_DAY = { date: TODAY_RX, diet: { breakfastUrl: 'x' }, steps: { count: 9000 }, sleepAndMind: { sleepHours: 7 } };
    const bpTrend = (previous, recent, readings, direction = 'improved') => ({
        key: 'bpSystolic', label: '수축기혈압', unit: ' mmHg', decimals: 0,
        summary: { previous, recent, delta: recent - previous, direction, effectiveReadings: readings },
    });
    const drafts = (trendMetrics, logs = [FULL_DAY]) => buildAdminPrescriptionDrafts({ logs, todayStr: TODAY_RX, trendMetrics });
    const changeCard = (list) => list.find((draft) => /^(improved|worsened)-/.test(draft.key));

    it('두 번씩 잰 140 → 130 에는 칭찬하지 않고, 열두 번씩이면 칭찬한다', () => {
        expect(changeCard(drafts([bpTrend(140, 130, both(2, 2))]))).toBeUndefined();
        expect(changeCard(drafts([bpTrend(140, 130, both(12, 12))])).key).toBe('improved-bpSystolic');
    });

    it('적게 재도 크게 움직이면 칭찬·경고한다', () => {
        expect(changeCard(drafts([bpTrend(150, 125, both(2, 2))])).key).toBe('improved-bpSystolic');
        expect(changeCard(drafts([bpTrend(125, 150, both(2, 2), 'worsened')])).key).toBe('worsened-bpSystolic');
    });

    it('서버 판단(개선)과 잰 날 수가 어긋나면 잰 날 수를 따른다', () => {
        // 예전 서버가 잰 날 수 없이 '개선' 을 보냈더라도 카드는 잰 날 수로 다시 잰다.
        expect(changeCard(drafts([bpTrend(140, 130, both(1, 1))]))).toBeUndefined();
    });

    it('경보는 잰 날 수와 상관없이 그대로 나간다 — 한 번 잰 150/95 도', () => {
        const list = drafts([bpTrend(140, 130, both(2, 2))], [{ date: TODAY_RX, metrics: { bpSystolic: 150, bpDiastolic: 95 } }]);
        expect(list[0].key).toBe('alert-혈압');
        expect(list[0].requiresHuman).toBe(true);
    });

    it('서버가 만든 추이를 그대로 넣어도 같은 판단이다', () => {
        const few = buildMemberTrends({ logs: fewBpLogs(), todayStr: TODAY }).metrics;
        expect(changeCard(drafts(few))).toBeUndefined();
        const daily = buildMemberTrends({ logs: dailyBpLogs(), todayStr: TODAY }).metrics;
        expect(changeCard(drafts(daily)).key).toBe('improved-bpSystolic');
    });

    it('대기열도 잰 날 수를 넘긴다', () => {
        const RUNTIME = readRepoFile('functions/runtime.js');
        expect(RUNTIME).toContain('const { weekly, readings } = aggregateWeeklyWithReadings(');
        expect(RUNTIME).toContain('const summary = summarizeChange(weekly, spec, { weeklyReadings: readings });');
        expect(RUNTIME).not.toMatch(/\baggregateWeekly\(/);
    });
});

describe('관제탑 표가 잰 날 수를 적는다', () => {
    const ADMIN = readRepoFile('admin.html');

    it('최근 4주·직전 4주 옆에 잰 날 수', () => {
        expect(ADMIN).toContain('${renderReadingsTag(summary.readings?.recent, metric)}');
        expect(ADMIN).toContain('${renderReadingsTag(summary.readings?.previous, metric)}');
    });

    it('잰 날이 적어 유지로 둔 것은 이유를 적는다', () => {
        expect(ADMIN).toContain('summary.fewReadings');
        expect(ADMIN).toContain('잰 날 적음');
    });
});

describe('AI 코칭 편지', () => {
    const TODAY_C = '2026-11-30';                      // 창: 11-03 ~ 11-30, 주 시작 11-03·10·17·24
    const changesFrom = (logs) => coaching.coachingPromptData(coaching.summarizeCoachingLogs(logs, { todayStr: TODAY_C })).meaningfulChanges;
    const metricOf = (changes, name) => changes.find((change) => change.metric === name);

    it('주마다 잰 날 수를 적는다', () => {
        const summary = coaching.summarizeCoachingLogs([
            { date: '2026-11-04', metrics: { bpSystolic: 140, bpDiastolic: 88 }, steps: { count: 5000 }, sleepAndMind: { sleepHours: 7 } },
            { date: '2026-11-05', metrics: { bpSystolic: 138, bpDiastolic: 86 }, steps: { count: 6000 } },
        ], { todayStr: TODAY_C });
        expect(summary.weekly[0]).toMatchObject({ bpSystolicDays: 2, bpDiastolicDays: 2, stepsDays: 2, sleepDays: 1 });
        expect(summary.weekly[1]).toMatchObject({ bpSystolicDays: 0, bpDiastolicDays: 0, stepsDays: 0, sleepDays: 0 });
    });

    it('수축기만 적은 날도 수축기 잰 날로 센다 — 이완기 횟수로 수축기를 재지 않는다', () => {
        // 수축기 매일·이완기 하루뿐인 주끼리(2026-12-01 검토). 수축기 14 는 일곱 번씩이면 기준(10)을 넘는다.
        const week = (start, systolic, diastolic) => Array.from({ length: 7 }, (_, i) => ({
            date: dateAt(start, i), metrics: i === 0 ? { bpSystolic: systolic, bpDiastolic: diastolic } : { bpSystolic: systolic },
        }));
        const changes = changesFrom([...week('2026-11-03', 140, 88), ...week('2026-11-24', 126, 86)]);
        expect(metricOf(changes, 'bpSystolic')).toMatchObject({ from: 140, to: 126, direction: 'down' });
        expect(metricOf(changes, 'bpDiastolic')).toBeUndefined();
    });

    it('수면 — 매일 적어도 한 주 평균끼리는 약 1시간은 움직여야 한다', () => {
        const sleepWeek = (start, hours) => Array.from({ length: 7 }, (_, i) => ({ date: dateAt(start, i), sleepAndMind: { sleepHours: hours } }));
        expect(metricOf(changesFrom([...sleepWeek('2026-11-03', 6.0), ...sleepWeek('2026-11-24', 6.9)]), 'sleepHours')).toBeUndefined();
        expect(metricOf(changesFrom([...sleepWeek('2026-11-03', 6.0), ...sleepWeek('2026-11-24', 7.1)]), 'sleepHours')).toMatchObject({ direction: 'up' });
    });

    it('프롬프트가 한 주 평균의 흔들림과, 목록 밖을 "그대로" 라고 단정하지 말라는 것을 말한다', () => {
        const summary = coaching.summarizeCoachingLogs([bpLog('2026-11-04', 140, 88)], { todayStr: TODAY_C });
        const ko = coaching.buildCoachingPrompt(summary, 'ko');
        expect(ko).toContain('혈압·걸음수·수면은 한 주 평균이 흔들리는 만큼 기준이 더 큽니다');
        expect(ko).toContain('"그대로다"·"비슷하다"고 단정하지도 마세요');
        expect(ko).not.toContain('"비슷하게 유지" 로만 쓰세요');
        const en = coaching.buildCoachingPrompt(summary, 'en');
        expect(en).toContain('do not claim it stayed the same either');
        expect(en).not.toContain('at most say it stayed about the same');
    });

    it('첫 주·마지막 주에 한 번씩 잰 혈압 140 → 128 은 변화로 말하지 않는다', () => {
        const changes = changesFrom([bpLog('2026-11-04', 140, 88), bpLog('2026-11-25', 128, 82)]);
        expect(metricOf(changes, 'bpSystolic')).toBeUndefined();
        expect(metricOf(changes, 'bpDiastolic')).toBeUndefined();
    });

    it('한 번씩이어도 150 → 124 는 말한다', () => {
        const changes = changesFrom([bpLog('2026-11-04', 150, 92), bpLog('2026-11-25', 124, 80)]);
        expect(metricOf(changes, 'bpSystolic')).toMatchObject({ from: 150, to: 124, direction: 'down' });
    });

    it('매일 잰 주끼리는 수축기 11 도 말한다', () => {
        const logs = [];
        for (let i = 0; i < 7; i += 1) logs.push(bpLog(dateAt('2026-11-03', i), 138, 88));
        for (let i = 0; i < 7; i += 1) logs.push(bpLog(dateAt('2026-11-24', i), 127, 83));
        const changes = changesFrom(logs);
        expect(metricOf(changes, 'bpSystolic')).toMatchObject({ from: 138, to: 127 });
        // 이완기 5 는 한 주 일곱 번 평균끼리의 흔들림(약 6)보다 작다.
        expect(metricOf(changes, 'bpDiastolic')).toBeUndefined();
    });

    it('걸음수 — 한 주 평균끼리는 31% 는 움직여야 한다', () => {
        const stepsDay = (date, count) => ({ date, steps: { count } });
        const week = (start, count) => Array.from({ length: 7 }, (_, i) => stepsDay(dateAt(start, i), count));
        expect(metricOf(changesFrom([...week('2026-11-03', 8000), ...week('2026-11-24', 9800)]), 'steps')).toBeUndefined();
        expect(metricOf(changesFrom([...week('2026-11-03', 8000), ...week('2026-11-24', 10600)]), 'steps')).toMatchObject({ direction: 'up' });
    });
});
