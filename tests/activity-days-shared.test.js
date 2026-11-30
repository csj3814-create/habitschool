import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isActiveAward as clientIsActiveAward } from '../js/activity-days.js';

// 대표 결정(2026-11-30): '기록한 날' = '포인트 받은 날'. 관제탑 숫자도 이 하나로 센다.
// daily_logs 문서가 있는 것만으로는 세지 않는다 — 앱을 한 번 열거나, 수치만 적거나, 포인트가 붙지 않는
// 걸음만 동기화돼도 문서가 생겨서, 그동안 '오늘 활성'·'성장' 칸이 부풀려져 있었다.

const require = createRequire(import.meta.url);
const server = require('../functions/activity-days.js');
const dailySeries = require('../functions/admin-daily-series.js');
const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');
const RUNTIME = read('functions/runtime.js');
const ADMIN = read('admin.html');
const fnBody = (src, head) => {
    const start = src.indexOf(head);
    expect(start, head).toBeGreaterThan(-1);
    return src.slice(start, src.indexOf('\n);', start));
};

const CASES = [
    {},
    { dietPoints: 10 },
    { exercisePoints: 0, mindPoints: 0, dietPoints: 0 },
    { mindPoints: '5' },
    { diet: true },
    { exercise: true },
    { mind: false },
    { dietPoints: -3 },
    null,
    undefined,
];

describe('서버와 앱이 같은 기준을 쓴다', () => {
    it('isActiveAward 결과가 앱과 서버에서 같다', () => {
        for (const awarded of CASES) {
            expect(server.isActiveAward(awarded ?? {}), JSON.stringify(awarded)).toBe(clientIsActiveAward(awarded ?? {}));
        }
    });

    it('isActiveLog 는 awardedPoints, 없으면 옛 awarded 를 본다', () => {
        expect(server.isActiveLog({ awardedPoints: { dietPoints: 10 } })).toBe(true);
        expect(server.isActiveLog({ awarded: { exercise: true } })).toBe(true);
        expect(server.isActiveLog({ metrics: { bpSystolic: 130 } })).toBe(false);
        expect(server.isActiveLog({ steps: { count: 9000 }, awardedPoints: {} })).toBe(false);
        expect(server.isActiveLog(null)).toBe(false);
    });

    it('서버 파일은 각자 복제하지 않고 공용 모듈을 쓴다', () => {
        for (const file of ['functions/feature-badges.js', 'functions/monthly-coaching.js', 'functions/health-trends.js', 'functions/admin-daily-series.js']) {
            const src = read(file);
            expect(src, file).toContain('require("./activity-days")');
            expect(src, file).not.toMatch(/function isActiveAward\(/);
        }
        expect(RUNTIME).toContain('const { isActiveAward, isActiveLog } = require("./activity-days");');
    });
});

describe('관제탑 숫자는 포인트 받은 날로 센다', () => {
    it('일별 활성: 포인트 없는 문서의 주인은 세지 않는다', () => {
        const days = dailySeries.aggregateLogsByDate([
            { date: '2026-11-30', userId: 'a', awardedPoints: { dietPoints: 10 } },
            { date: '2026-11-30', userId: 'b', awardedPoints: {} },
            { date: '2026-11-30', userId: 'c', steps: { count: 4000 } },
        ], '2026-11-30', '2026-11-30');
        expect(days['2026-11-30']).toEqual({ active: 1, points: 10 });
    });

    it('일별 활성 캐시: 기준 이름이 다르면 버리고 다시 센다', () => {
        expect(dailySeries.ACTIVE_DEFINITION).toBe('pointsAwarded');
        const fn = fnBody(RUNTIME, 'exports.getAdminDailySeries');
        expect(fn).toContain('data.activeDefinition === dailySeries.ACTIVE_DEFINITION');
        expect(fn).toContain('activeDefinition: dailySeries.ACTIVE_DEFINITION');
        // 예전 meta 값은 옛 기준(문서 있음)이라 옮겨 담지 않는다.
        expect(fn).not.toContain('db.doc("meta/adminDailySeries")');
        expect(fn).toContain('retireLegacyMetaAdminCache("adminDailySeries")');
    });

    it('성장 칸: awardedPoints 를 함께 읽고 포인트 없는 날은 넣지 않는다', () => {
        const fn = fnBody(RUNTIME, 'exports.getAdminGrowth');
        expect(fn).toContain('.select("userId", "date", "awardedPoints")');
        expect(fn).toContain('if (!row.userId || !row.date || !isActiveLog(row)) return;');
    });

    it('대시보드 오늘·7일 활성과 7일 그래프: 포인트 받은 회원만, 건강 경보는 문서 전체', () => {
        expect(ADMIN).toContain("import { isActiveAward } from './js/activity-days.js';");
        expect(ADMIN).toContain('if (active) todaySet.add(r.userId);');
        expect(ADMIN).toContain('if (active) weekSet.add(r.userId);');
        expect(ADMIN).toContain('if (active) dayMap[r.date].add(r.userId);');
        // 수치 경보는 포인트와 상관없이 센다.
        expect(ADMIN).toMatch(/if \(r\.date === todayStr\) \{\n\s+if \(active\) todaySet\.add\(r\.userId\);\n\s+if \(\(r\.metrics\?\.glucose/);
    });

    it('기록 유형 도넛: 그 분야 포인트를 받은 문서만 센다', () => {
        const fn = fnBody(RUNTIME, 'exports.getAdminDashboardSnapshot');
        expect(fn).toContain('db.collection("daily_logs").orderBy("date", "desc").limit(500)\n                .select("awardedPoints").get()');
        expect(fn).not.toContain('diet.imageUrl');
        expect(fn).toContain('isActiveAward({ dietPoints: awarded.dietPoints, diet: awarded.diet })');
    });

    it('건강 변화 코호트: 15일 문턱을 포인트 받은 날로 센다', () => {
        expect(read('functions/health-trends.js')).toContain('if (!isActiveLog(log)) continue;');
    });

    it('처방 대기열은 예외: 미활동 판정을 문서로 한다(혈압·혈당만 적는 분의 경보가 사라지지 않게)', () => {
        // 2026-11-30 검토: 포인트 받은 날로 바꾸면 수치만 적는 회원이 noRecord·inactive 로 빠지고,
        // 그 수치에서 나오는 '사람 확인' 혈압·혈당 초안이 조용히 사라진다.
        const fields = RUNTIME.split('const PRESCRIPTION_QUEUE_NUMERIC_FIELDS = [')[1].split('];')[0];
        expect(fields).not.toContain('awardedPoints');
        expect(RUNTIME).toContain('const latestDate = logs[0] ? logs[0].date : "";');
        expect(RUNTIME).not.toContain('latestRecordedByUid');
    });

    it('관제탑 성장 머리말에 기준과 빠지는 날을 적는다', () => {
        expect(ADMIN).toContain('기록한 날 = 포인트를 받은 날입니다. 체중·혈압·혈당만 적은 날');
        expect(ADMIN).toContain('자동 동기화라도 포인트가 붙은 날(밤잠·8,000보 이상)은 셉니다.');
    });
});
