import { describe, expect, it } from 'vitest';
import {
    buildAdminPrescriptionDrafts,
    ADMIN_PRESCRIPTION_MIN_CHANGE as MIN_CHANGE,
    ADMIN_PRESCRIPTION_ALERT_THRESHOLDS as ALERT,
    ADMIN_PRESCRIPTION_SCORE_FLOOR,
} from '../js/admin-utils.js';
import { METRIC_MIN_CHANGE } from '../js/metric-change.js';
import { METRIC_SPECS, summarizeChange } from '../functions/health-trends.js';

// 2026-12-01 대표 결정 두 단계.
//   1) "조금만 내려가도 또는 올라가도 칭찬이나 경고하지 말고 20% 이상 변화가 있을 때 하는 게 맞겠어.
//       혈압 기준은 일단 140/90으로 두자."
//   2) "일괄적으로 20%로 하니까 검사마다 수치마다 기준이 다르다는 문제가 있네. 각 수치별로 칭찬, 경고의
//       기준을 다르게 정해야 할 것 같다. 네가 알아서 정해봐. 너무 작은 수치 변화는 칭찬, 경고하지 않도록."
//
// 일괄 20% 로는 당화혈색소(6.0 → 4.8)·혈압이 한 달 새 그만큼 움직일 일이 없어 칭찬이 아예 나갈 수 없었다.
// 그래서 처방 카드도 회원 화면과 같은 수치별 표(js/metric-change.js)를 쓴다.

const TODAY = '2026-12-01';
const FULL_DAY = { date: TODAY, diet: { breakfastUrl: 'x' }, steps: { count: 9000 }, sleepAndMind: { sleepHours: 7 } };

const SPECS = {
    glucose: { label: '공복혈당', unit: ' mg/dL', decimals: 0, better: 'down' },
    hba1c: { label: '당화혈색소', unit: '%', decimals: 1, better: 'down' },
    nonHdl: { label: 'non-HDL', unit: ' mg/dL', decimals: 0, better: 'down' },
    bpSystolic: { label: '수축기혈압', unit: ' mmHg', decimals: 0, better: 'down' },
    bpDiastolic: { label: '이완기혈압', unit: ' mmHg', decimals: 0, better: 'down' },
    steps: { label: '걸음수', unit: '보', decimals: 0, better: 'up' },
    sleepHours: { label: '수면', unit: '시간', decimals: 1, better: 'up' },
    dietGrade: { label: '식단 등급', unit: '점', decimals: 0, better: 'up' },
    bodyFat: { label: '체지방', unit: 'kg', decimals: 1, better: 'down' },
    muscle: { label: '골격근량', unit: 'kg', decimals: 1, better: 'up' },
    visceral: { label: '내장지방', unit: '', decimals: 0, better: 'down' },
};

const trend = (key, previous, recent) => {
    const spec = SPECS[key];
    const up = recent > previous;
    const improved = spec.better === 'up' ? up : !up;
    return {
        key, label: spec.label, unit: spec.unit, decimals: spec.decimals,
        summary: { previous, recent, delta: recent - previous, direction: improved ? 'improved' : 'worsened' },
    };
};
const cardFor = (key, previous, recent) => buildAdminPrescriptionDrafts({
    logs: [FULL_DAY], todayStr: TODAY, trendMetrics: [trend(key, previous, recent)],
}).find((d) => d.key.startsWith('improved') || d.key.startsWith('worsened'));

describe('수치마다 다른 기준 — 그 아래로 움직인 것은 칭찬도 경고도 하지 않는다', () => {
    it('처방 카드는 회원 화면과 같은 표를 쓴다', () => {
        expect(MIN_CHANGE).toBe(METRIC_MIN_CHANGE);
    });

    it('공복혈당 104 → 101 에는 칭찬하지 않는다 — 이 결정을 부른 장면', () => {
        expect(cardFor('glucose', 104, 101)).toBeUndefined();
        expect(cardFor('glucose', 130, 110).key).toBe('improved-glucose');
    });

    it('기준 바로 아래는 조용하고 기준이면 말한다 — 칭찬', () => {
        for (const [key, previous, under, at] of [
            ['glucose', 130, 111, 110],          // 20
            ['hba1c', 7.0, 6.6, 6.5],            // 0.5%p — 일괄 20% 로는 6.0 → 4.8 이어야 했다
            ['nonHdl', 160, 131, 128],           // max(30, 160 × 20% = 32)
            ['bpSystolic', 140, 131, 130],       // 10 (대표 결정)
            ['bpDiastolic', 90, 86, 85],         // 5 (대표 결정)
            ['steps', 4000, 4900, 5000],         // 1,000보
            ['sleepHours', 6.0, 6.7, 6.8],       // 45분 — 화면 0.1시간 단위라 0.8
            ['dietGrade', 60, 69, 70],           // 10점
            ['bodyFat', 25.0, 23.1, 23.0],       // 2kg
            ['muscle', 25.0, 26.4, 26.5],        // 1.5kg
            ['visceral', 12, 11, 10],            // 2레벨
        ]) {
            expect(cardFor(key, previous, under), `${key} ${previous}→${under}`).toBeUndefined();
            expect(cardFor(key, previous, at)?.key, `${key} ${previous}→${at}`).toBe(`improved-${key}`);
        }
    });

    it('기준 바로 아래는 조용하고 기준이면 말한다 — 경고', () => {
        // 최근 값이 기준(GOOD_ENOUGH) 밖인 경우만 고른다. 기준 안쪽은 원래 경고하지 않는다.
        for (const [key, previous, under, at] of [
            ['glucose', 100, 119, 120],
            ['hba1c', 5.5, 5.9, 6.0],
            ['nonHdl', 120, 149, 150],
            ['bpSystolic', 115, 124, 125],
            ['bpDiastolic', 78, 82, 83],
            ['steps', 6000, 4900, 4800],         // max(1,000, 6,000 × 20% = 1,200)
            ['sleepHours', 7.0, 6.3, 6.2],
            ['dietGrade', 85, 76, 75],
            ['bodyFat', 20.0, 21.9, 22.0],
            ['muscle', 30.0, 28.6, 28.5],
            ['visceral', 10, 11, 12],
        ]) {
            expect(cardFor(key, previous, under), `${key} ${previous}→${under}`).toBeUndefined();
            expect(cardFor(key, previous, at)?.key, `${key} ${previous}→${at}`).toBe(`worsened-${key}`);
        }
    });

    it('값이 높을수록 흔들림도 큰 수치는 비율 몫이 붙는다', () => {
        // 걸음수 8,000보에서는 1,600보, 공복혈당 160 에서는 24 를 움직여야 한다.
        expect(cardFor('steps', 8000, 9500)).toBeUndefined();
        expect(cardFor('steps', 8000, 9600)?.key).toBe('improved-steps');
        expect(cardFor('glucose', 160, 137)).toBeUndefined();
        expect(cardFor('glucose', 160, 136)?.key).toBe('improved-glucose');
    });

    it('날것과 화면 숫자 둘 다 기준을 넘어야 한다', () => {
        expect(cardFor('glucose', 100, 120).message).toContain('100 mg/dL에서 120 mg/dL');
        // 날것은 19.9 인데 화면에는 "100에서 120으로" 적힌다.
        expect(cardFor('glucose', 100.4, 120.3)).toBeUndefined();
        // 날것은 1.9 인데 반올림하면 "5에서 7로"(2)가 된다.
        expect(cardFor('visceral', 5.4, 7.3)).toBeUndefined();
    });

    it('딱 기준인 값은 부동소수 오차에 떨어지지 않는다', () => {
        // 8.2 - 7.7 은 0.4999999999999991 이다.
        expect(cardFor('hba1c', 8.2, 7.7)?.key).toBe('improved-hba1c');
    });
});

describe('기준선을 넘은 것은 변화폭과 상관없이 말한다', () => {
    it('당화혈색소가 당뇨 진단 기준 6.5% 이상이면 조금만 올라도 진료를 권한다', () => {
        const over = cardFor('hba1c', 6.3, 6.6);
        expect(over?.key).toBe('worsened-hba1c');
        expect(over.message).toContain('진료');
        // 6.5 아래에서 조금 오른 것은 다른 지표처럼 조용하다.
        expect(cardFor('hba1c', 6.0, 6.3)).toBeUndefined();
    });

    it('서버가 0.3%p 상승을 유지(flat)로 넘겨도 진료 권유는 나간다', () => {
        // 서버의 summarizeChange 가 실제로 만든 요약을 그대로 넣는다(손으로 방향을 정하지 않는다).
        const spec = METRIC_SPECS.find((m) => m.key === 'hba1c');
        const summary = summarizeChange([null, null, null, null, null, 6.3, 6.3, null, null, 6.6, 6.6, null, null], spec);
        expect(summary.direction).toBe('flat');
        const list = buildAdminPrescriptionDrafts({
            logs: [FULL_DAY], todayStr: TODAY,
            trendMetrics: [{ key: 'hba1c', label: '당화혈색소', unit: '%', decimals: 1, summary }],
        });
        expect(list[0]?.key).toBe('worsened-hba1c');
        expect(list[0].message).toContain('진료');
        // 화면 숫자로는 오르지 않은 것(7.0 → 7.05, "7.0%에서 7.0%로")은 카드가 되지 않는다.
        const unseen = summarizeChange([null, null, null, null, null, 7.0, 7.0, null, null, 7.0, 7.1, null, null], spec);
        expect(unseen.delta).toBeGreaterThan(0);
        expect(buildAdminPrescriptionDrafts({
            logs: [FULL_DAY], todayStr: TODAY,
            trendMetrics: [{ key: 'hba1c', label: '당화혈색소', unit: '%', decimals: 1, summary: unseen }],
        })).toEqual([]);
        // 6.5 아래의 flat 은 그대로 조용하다.
        const below = summarizeChange([null, null, null, null, null, 6.0, 6.0, null, null, 6.3, 6.3, null, null], spec);
        expect(buildAdminPrescriptionDrafts({
            logs: [FULL_DAY], todayStr: TODAY,
            trendMetrics: [{ key: 'hba1c', label: '당화혈색소', unit: '%', decimals: 1, summary: below }],
        })).toEqual([]);
    });

    it('공복혈당·혈압 경보는 그대로다(혈압 기준 140/90 유지)', () => {
        expect(ALERT.bpSystolic).toBe(140);
        expect(ALERT.bpDiastolic).toBe(90);
        expect(ALERT.glucose).toBe(126);
        const bp = buildAdminPrescriptionDrafts({
            logs: [{ date: TODAY, metrics: { bpSystolic: 142, bpDiastolic: 91 } }], todayStr: TODAY,
        });
        expect(bp[0].key).toBe('alert-혈압');
        const glucose = buildAdminPrescriptionDrafts({
            logs: [{ date: TODAY, metrics: { glucose: 127 } }], todayStr: TODAY,
        });
        expect(glucose[0].key).toBe('alert-공복혈당');
    });
});

describe('두 장으로 자르기 전에 거른다', () => {
    // 지표 순서대로 두 개를 먼저 자르고 나서 거르면, 기준을 못 넘는 혈당·혈압이 두 칸을 차지해
    // 뒤에 있는 큰 변화가 조용히 빠졌다(2026-12-01 검토).
    const drafts = (...metrics) => buildAdminPrescriptionDrafts({ logs: [FULL_DAY], todayStr: TODAY, trendMetrics: metrics });
    const keys = (list) => list.map((d) => d.key);

    it('작은 변화 둘이 앞에 있어도 큰 변화는 나간다 — 경고', () => {
        expect(keys(drafts(trend('glucose', 100, 104), trend('bpSystolic', 120, 126), trend('steps', 6000, 3600))))
            .toEqual(['worsened-steps']);
    });

    it('작은 변화 둘이 앞에 있어도 큰 변화는 나간다 — 칭찬', () => {
        expect(keys(drafts(trend('glucose', 110, 105), trend('bpSystolic', 130, 125), trend('steps', 4000, 6500))))
            .toEqual(['improved-steps']);
    });

    it('당화혈색소 진료 권유는 지표 순서가 뒤라도 빠지지 않고, 맨 앞에 선다', () => {
        expect(keys(drafts(trend('glucose', 110, 114), trend('bpSystolic', 125, 130), trend('hba1c', 6.2, 6.8))))
            .toEqual(['worsened-hba1c']);
        // 걸음수 2.5배·수면 2.7배·혈당 1.25배 → 진료 권유와 가장 크게 움직인 수면.
        expect(keys(drafts(trend('steps', 7000, 3500), trend('sleepHours', 7.0, 5.0), trend('glucose', 100, 125), trend('hba1c', 6.2, 6.8))))
            .toEqual(['worsened-hba1c', 'worsened-sleepHours']);
    });

    it('셋 이상 넘으면 기준의 몇 배인지로 큰 둘을 고른다', () => {
        // 혈당 21(1.05배), 걸음수 3,500보(2.5배), 수면 2시간(2.7배) → 수면·걸음수.
        expect(keys(drafts(trend('glucose', 100, 121), trend('steps', 7000, 3500), trend('sleepHours', 7.0, 5.0))).sort())
            .toEqual(['worsened-sleepHours', 'worsened-steps']);
    });

    it('고르는 순서와 점수 순서가 같은 값을 쓴다', () => {
        // 식단 30점(3배)이 혈당 24(1.2배)보다 앞서고 점수도 높다.
        const two = drafts(trend('dietGrade', 90, 60), trend('glucose', 100, 124));
        expect(keys(two)).toEqual(['worsened-dietGrade', 'worsened-glucose']);
        expect(two[0].score).toBeGreaterThan(two[1].score);
        // 셋째(걸음수 1,610보 = 1.15배)가 끼면 가장 작게 움직인 걸음수가 빠진다.
        expect(keys(drafts(trend('dietGrade', 90, 60), trend('glucose', 100, 124), trend('steps', 7000, 5390))))
            .toEqual(['worsened-dietGrade', 'worsened-glucose']);
    });
});

describe('기준을 넘은 것끼리는 크기로 줄을 서고, 종류 순서는 지킨다', () => {
    const scoreOf = (key, previous, recent) => cardFor(key, previous, recent)?.score;

    it('같은 종류 안에서는 많이 움직인 쪽이 앞에 선다', () => {
        expect(scoreOf('steps', 5000, 7500)).toBeGreaterThan(scoreOf('steps', 5000, 6100));
        expect(scoreOf('glucose', 100, 140)).toBeGreaterThan(scoreOf('glucose', 100, 121));
    });

    it('나빠짐 64~74, 좋아짐 55~61 — 기준이면 바닥, 기준의 세 배면 꼭대기', () => {
        expect(scoreOf('glucose', 100, 120)).toBe(64);
        expect(scoreOf('glucose', 100, 200)).toBe(74);
        expect(scoreOf('steps', 5000, 6000)).toBe(55);
        expect(scoreOf('steps', 5000, 9000)).toBe(59);
    });

    it('가장 큰 칭찬도 가장 작은 경고를 앞지르지 못한다', () => {
        const list = buildAdminPrescriptionDrafts({
            logs: [FULL_DAY], todayStr: TODAY,
            trendMetrics: [trend('hba1c', 6.4, 6.6), { ...trend('steps', 5000, 9000), percentile: 90 }],
        });
        expect(list.map((d) => d.key)).toEqual(['worsened-hba1c', 'improved-steps']);
        expect(list[1].score).toBe(61);
        expect(list[0].score).toBeGreaterThan(list[1].score);
    });

    it('경고는 경보를 앞지르지 못한다', () => {
        const list = buildAdminPrescriptionDrafts({
            logs: [{ date: TODAY, metrics: { glucose: 126 } }], todayStr: TODAY,
            trendMetrics: [trend('steps', 7000, 1000)],
        });
        expect(list.map((d) => d.key)).toEqual(['alert-공복혈당', 'worsened-steps']);
        expect(list[0].score).toBeGreaterThan(list[1].score);
    });

    it('기준을 넘어 좋아진 것은 빈자리 권유·연속 기록 축하보다 앞에 선다', () => {
        const day = (n) => {
            const d = new Date(`${TODAY}T12:00:00Z`);
            d.setUTCDate(d.getUTCDate() - n);
            return d.toISOString().slice(0, 10);
        };
        // 최근 7일 식단 7일·운동 0·수면 0, 들어오신 지 20일 → 빈자리 54점. 연속 100일 → 45점.
        const logs = [...[0, 1, 2, 3, 4, 5, 6].map((n) => ({ date: day(n), diet: { breakfastUrl: 'x' } })), { date: day(20) }];
        const list = buildAdminPrescriptionDrafts({
            logs, streak: 100, todayStr: TODAY, trendMetrics: [trend('steps', 5000, 6000)],
        });
        expect(list[0].key).toBe('improved-steps');
        expect(list.map((d) => d.key)).toContain('streak');
        expect(list.some((d) => d.key.startsWith('gap-'))).toBe(true);
        for (const other of list.slice(1)) expect(list[0].score, other.key).toBeGreaterThan(other.score);
    });

    it('어느 카드도 바닥 점수 아래로 내려가 빠지지 않는다', () => {
        expect(cardFor('steps', 5000, 6000).score).toBeGreaterThanOrEqual(ADMIN_PRESCRIPTION_SCORE_FLOOR);
        expect(cardFor('hba1c', 6.4, 6.6).score).toBeGreaterThanOrEqual(ADMIN_PRESCRIPTION_SCORE_FLOOR);
    });
});
