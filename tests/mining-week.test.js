// 지난주·이번 주 채굴량과 비율이 바뀌는 기준 (2026-12-22 대표: 관제탑 마이닝 레이트·자산 탭 반감기 카드).
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

const require = createRequire(import.meta.url);
const {
    calculateNewRate,
    getMiningWeekWindows,
    buildWeeklyMiningStatus,
} = require('../functions/mining-rate-utils.js');

describe('주간 채굴 창', () => {
    it('월요일 검토와 같은 월~일로 자른다', () => {
        expect(getMiningWeekWindows('2026-12-22')).toEqual({
            lastWeek: { start: '2026-12-14', end: '2026-12-20' },
            thisWeek: { start: '2026-12-21', end: '2026-12-22' },
            nextReviewDate: '2026-12-28',
        });
        // 월요일·일요일 당일
        expect(getMiningWeekWindows('2026-12-21').thisWeek).toEqual({ start: '2026-12-21', end: '2026-12-21' });
        expect(getMiningWeekWindows('2026-12-27').thisWeek.start).toBe('2026-12-21');
        expect(getMiningWeekWindows('2027-01-01').lastWeek).toEqual({ start: '2026-12-21', end: '2026-12-27' });
    });
});

describe('주간 채굴 현황', () => {
    const minedByDate = { '2026-12-13': 999, '2026-12-15': 12000, '2026-12-20': 500, '2026-12-21': 3000, '2026-12-22': 1000 };

    it('지난주·이번 주를 나눠 더하고, A구간 최고 비율이면 내려가기만 한다', () => {
        const week = buildWeeklyMiningStatus({ todayStr: '2026-12-22', ratePerPoint: 4, totalMinedHbt: 764764, minedByDate });
        expect(week.lastWeek.mined).toBe(12500);
        expect(week.thisWeek.mined).toBe(4000);
        expect(week).toMatchObject({ phase: 1, weeklyTarget: 140000, atMaxRate: true, targetPoints: 35000, maxRatePerPoint: 4, nextRatePerPoint: 4 });
    });

    it('기준을 넘으면 기준÷채굴량만큼 내려가고 한 번에 절반까지만', () => {
        const over = buildWeeklyMiningStatus({ todayStr: '2026-12-22', ratePerPoint: 4, totalMinedHbt: 764764, minedByDate: { '2026-12-21': 175000 } });
        expect(over.nextRatePerPoint).toBe(3.2);
        const far = buildWeeklyMiningStatus({ todayStr: '2026-12-22', ratePerPoint: 4, totalMinedHbt: 764764, minedByDate: { '2026-12-21': 1e6 } });
        expect(far.nextRatePerPoint).toBe(2);
        // 검토 함수와 같은 계산이다.
        expect(over.nextRatePerPoint).toBe(calculateNewRate(4, 175000, 764764).newRate);
    });

    it('최고 비율이 아니면 적게 채굴될 때 올라간다', () => {
        const week = buildWeeklyMiningStatus({ todayStr: '2026-12-22', ratePerPoint: 1, totalMinedHbt: 764764, minedByDate: { '2026-12-21': 100000 } });
        expect(week.atMaxRate).toBe(false);
        expect(week.nextRatePerPoint).toBe(1.4);
    });
});

describe('화면 연결', () => {
    const runtime = readRepoFile('functions/runtime.js');
    const app = readRepoFile('js/app-core.js');
    const admin = readRepoFile('admin.html');

    it('토큰 통계가 검토와 같은 거래(성공한 전환, 지금 체인)로 주간 채굴량을 싣는다', () => {
        const helper = runtime.slice(runtime.indexOf('async function readWeeklyMiningStatus('), runtime.indexOf('exports.getTokenStats = onCall('));
        expect(helper).toContain('.where("type", "==", "conversion")');
        expect(helper).toContain('.where("status", "==", "success")');
        expect(helper).toContain('.where("network", "==", ACTIVE_CHAIN.networkTag)');
        expect(helper).toContain('return null;');
        expect(runtime).toContain('weeklyMining,');
    });

    it('자산 탭 반감기 카드와 관제탑 마이닝 레이트에 보인다', () => {
        ['index.html', 'en/index.html'].forEach((file) => {
            const html = readRepoFile(file);
            expect(html).toContain('id="halving-week"');
            expect(html).toContain('id="halving-week-note"');
        });
        expect(app).toContain('renderHalvingWeek(stats.weeklyMining);');
        expect(admin).toContain('id="mining-week-summary"');
        expect(admin).toContain('renderMiningWeekSummary(stats?.weeklyMining)');
        expect(admin).toContain('지난 7일 채굴');
    });
});
