import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';
import { longestActivityStreak } from '../js/activity-days.js';

// 2026-12-02: 관제탑 스트릭이 101 에서 멈췄다.
//
// 기록 트리거의 calculateStreak 는 하루씩 최대 100번 거슬러 올라가 101 이 최댓값이었고,
// refreshMilestones 는 최근 기록 400개로 따로 셌다. 둘 다 users.currentStreak 를 쓰고 나중에 쓴 값이 남았다.
// 2026-12-01 운영: 100일 넘게 이어 온 4명 중 3명이 101 로 보였다(실제 109·143·276일).
// 이제 두 곳 모두 functions/activity-streak.js 하나로 센다. 상한이 없다.
//
// 같은 날 4주 결과지 '최대 연속' 도 고쳤다. 기록 문서를 차례로 세기만 해서 문서가 없는 날은 연속을
// 끊지 않았다 — 결과지가 나오는 140명 중 56명이 부풀려 보였다(실제 5일이 21일).

const require = createRequire(import.meta.url);
const { createActiveDayReader, countActivityStreak } = require('../functions/activity-streak.js');

const RUNTIME = readRepoFile('functions/runtime.js');
const APP_CORE = readRepoFile('js/app-core.js');
const ADMIN = readRepoFile('admin.html');

const shift = (date, days) => {
    const at = new Date(`${date}T00:00:00Z`);
    at.setUTCDate(at.getUTCDate() + days);
    return at.toISOString().slice(0, 10);
};
const POINTS = { dietPoints: 10, exercisePoints: 0, mindPoints: 0 };
const ZERO = { dietPoints: 0, exercisePoints: 0, mindPoints: 0 };

/** endDate 로 끝나는 n 일 연속 기록 */
const daysEndingAt = (endDate, n, awardedPoints = POINTS) =>
    Array.from({ length: n }, (_, i) => ({ date: shift(endDate, -i), awardedPoints }));

/**
 * daily_logs 를 흉내 낸다. 쓰는 모양은 하나뿐이다:
 * collection('daily_logs').where('userId','==',uid).orderBy('date','desc').limit(n)[.startAfter(doc)].get()
 */
function fakeDb(logs, userId = 'u1') {
    const docs = logs
        .map((log, i) => ({ id: `d${String(i).padStart(5, '0')}`, data: { userId, ...log } }))
        .sort((a, b) => (a.data.date === b.data.date ? a.id.localeCompare(b.id) : b.data.date.localeCompare(a.data.date)));
    const stats = { gets: 0, docsRead: 0 };
    const makeQuery = (state) => ({
        where(field, op, value) { return makeQuery({ ...state, filter: { field, op, value } }); },
        orderBy(field, dir) { return makeQuery({ ...state, order: [field, dir] }); },
        select(...fields) { return makeQuery({ ...state, fields }); },
        limit(n) { return makeQuery({ ...state, limit: n }); },
        startAfter(snapshot) { return makeQuery({ ...state, after: snapshot.id }); },
        async get() {
            expect(state.filter).toEqual({ field: 'userId', op: '==', value: userId });
            expect(state.order).toEqual(['date', 'desc']);
            let rows = docs;
            if (state.after) rows = rows.slice(rows.findIndex((doc) => doc.id === state.after) + 1);
            rows = rows.slice(0, state.limit);
            stats.gets += 1;
            stats.docsRead += rows.length;
            db.lastFields = state.fields;
            const snapshots = rows.map((doc) => ({ id: doc.id, data: () => doc.data }));
            return { docs: snapshots, size: snapshots.length };
        },
    });
    const db = {
        stats,
        lastFields: null,
        collection(name) {
            expect(name).toBe('daily_logs');
            return makeQuery({});
        },
    };
    return db;
}

/** 기록 트리거가 세는 방식: 그날로 끝나는 연속, 그날은 기록한 날로 확정 */
const countForTrigger = (db, logDate, options) =>
    countActivityStreak(createActiveDayReader(db, 'u1', { alsoActive: [logDate], ...options }), logDate);

/** refreshMilestones 가 세는 방식: 400개를 먼저 읽어 두고, 오늘이 비었으면 어제부터 */
async function countForRefresh(db, today) {
    const snapshot = await db.collection('daily_logs').where('userId', '==', 'u1').orderBy('date', 'desc').limit(400).get();
    return countActivityStreak(
        createActiveDayReader(db, 'u1', { firstPage: { snapshot, limit: 400 } }),
        today,
        { allowEndDayMissing: true },
    );
}

describe('서버 연속 기록 — 상한 없이 끊기는 날까지 센다', () => {
    it('101 에서 멈추지 않는다 — 276일 연속이면 276', async () => {
        const db = fakeDb(daysEndingAt('2026-12-01', 276));
        expect(await countForTrigger(db, '2026-12-01')).toBe(276);
        expect(await countForRefresh(fakeDb(daysEndingAt('2026-12-01', 276)), '2026-12-01')).toBe(276);
    });

    it('400 을 넘어도 더 읽어서 센다 — 첫 묶음 400개 뒤를 잇는다', async () => {
        const db = fakeDb(daysEndingAt('2026-12-01', 450));
        expect(await countForRefresh(db, '2026-12-01')).toBe(450);
        expect(await countForTrigger(fakeDb(daysEndingAt('2026-12-01', 450)), '2026-12-01')).toBe(450);
    });

    it('트리거와 refreshMilestones 가 같은 값을 낸다 — 누가 나중에 써도 같다', async () => {
        for (const n of [1, 7, 100, 101, 102, 109, 143, 234, 399, 400, 401]) {
            const trigger = await countForTrigger(fakeDb(daysEndingAt('2026-12-01', n)), '2026-12-01');
            const refresh = await countForRefresh(fakeDb(daysEndingAt('2026-12-01', n)), '2026-12-01');
            expect([n, trigger]).toEqual([n, n]);
            expect([n, refresh]).toEqual([n, n]);
        }
    });

    it('기록이 없는 날에서 끊긴다', async () => {
        const logs = [...daysEndingAt('2026-12-01', 5), ...daysEndingAt('2026-11-25', 30)]; // 11-26 이 빈다
        expect(await countForTrigger(fakeDb(logs), '2026-12-01')).toBe(5);
    });

    it('포인트를 못 받은 날도 끊는다 — 기록 문서만 있는 날은 기록한 날이 아니다', async () => {
        const logs = [...daysEndingAt('2026-12-01', 3), { date: '2026-11-28', awardedPoints: ZERO }, ...daysEndingAt('2026-11-27', 10)];
        expect(await countForTrigger(fakeDb(logs), '2026-12-01')).toBe(3);
    });

    it('옛 방식 표시(diet: true)만 있는 날도 기록한 날이다 — 앱의 isActiveAward 와 같은 정의', async () => {
        const logs = [...daysEndingAt('2026-12-01', 2), { date: '2026-11-29', awardedPoints: { diet: true } }];
        expect(await countForTrigger(fakeDb(logs), '2026-12-01')).toBe(3);
    });

    it('트리거의 그날은 방금 정산됐으니 문서가 아직 0점으로 읽혀도 센다', async () => {
        const logs = [{ date: '2026-12-01', awardedPoints: ZERO }, ...daysEndingAt('2026-11-30', 4)];
        expect(await countForTrigger(fakeDb(logs), '2026-12-01')).toBe(5);
    });

    it('지난 날짜 기록을 고치면 그날로 끝나는 연속을 센다 — 그 뒤 기록은 보지 않는다', async () => {
        const logs = [...daysEndingAt('2026-12-01', 2), ...daysEndingAt('2026-11-20', 6)];
        expect(await countForTrigger(fakeDb(logs), '2026-11-20')).toBe(6);
    });

    it('오늘의 연속 — 오늘 아직 안 했으면 어제까지, 어제도 비었으면 0', async () => {
        expect(await countForRefresh(fakeDb(daysEndingAt('2026-11-30', 12)), '2026-12-01')).toBe(12);
        expect(await countForRefresh(fakeDb(daysEndingAt('2026-11-29', 12)), '2026-12-01')).toBe(0);
        expect(await countForRefresh(fakeDb([]), '2026-12-01')).toBe(0);
    });

    it('같은 날짜 문서가 묶음 경계에 걸쳐도 포인트 받은 쪽을 본다', async () => {
        // 한 묶음 3개: 12-01, 11-30, 11-29(0점) | 11-29(포인트), 11-28 ...
        const logs = [
            ...daysEndingAt('2026-12-01', 2),
            { date: '2026-11-29', awardedPoints: ZERO },
            { date: '2026-11-29', awardedPoints: POINTS },
            ...daysEndingAt('2026-11-28', 3),
        ];
        const db = fakeDb(logs);
        expect(await countForTrigger(db, '2026-12-01', { pageSize: 3 })).toBe(6);
    });

    it('짧은 연속은 작은 첫 묶음 하나만 읽는다 — 기록이 많은 회원도 32개', async () => {
        // 처음부터 100개를 읽으면 저장할 때마다 읽기가 2.7배가 됐다(2026-12-02 운영 재현).
        const db = fakeDb([...daysEndingAt('2026-12-01', 3), ...daysEndingAt('2026-11-20', 200)]);
        expect(await countForTrigger(db, '2026-12-01')).toBe(3);
        expect(db.stats.gets).toBe(1);
        expect(db.stats.docsRead).toBe(32);
    });

    it('연속이 길면 묶음을 두 배씩 키워 읽는다 — 276일은 32+64+128+256 안에서 끝난다', async () => {
        const db = fakeDb(daysEndingAt('2026-12-01', 276));
        expect(await countForTrigger(db, '2026-12-01')).toBe(276);
        expect(db.stats.gets).toBe(4);
        expect(db.stats.docsRead).toBe(276);
    });

    it('판정에 쓰는 필드만 받는다', async () => {
        const db = fakeDb(daysEndingAt('2026-12-01', 2));
        await countForTrigger(db, '2026-12-01');
        expect(db.lastFields).toEqual(['date', 'awardedPoints', 'awarded']);
    });

    it('날짜가 아니면 0', async () => {
        expect(await countForTrigger(fakeDb(daysEndingAt('2026-12-01', 3)), '')).toBe(0);
    });
});

describe('서버에서 연속을 세는 곳은 하나다', () => {
    it('하루씩 최대 100번 거슬러 올라가던 calculateStreak 가 없다', () => {
        expect(RUNTIME).not.toContain('async function calculateStreak');
        expect(RUNTIME).not.toContain('for (let i = 1; i <= 100; i++)');
        expect(RUNTIME).not.toContain('function calculateCurrentActivityStreak');
    });

    it('기록 트리거는 그날로 끝나는 연속을 공용 함수로 센다', () => {
        expect(RUNTIME).toContain(`const streak = await countActivityStreak(
                    createActiveDayReader(db, userId, { alsoActive: [logDate] }),
                    logDate
                );`);
    });

    it('refreshMilestones 도 같은 함수로, 이미 읽은 400개를 첫 묶음으로 쓴다', () => {
        expect(RUNTIME).toContain(`const streak = await countActivityStreak(
        createActiveDayReader(db, userId, { firstPage: { snapshot, limit: MILESTONE_STATS_LOG_LIMIT } }),
        today,
        { allowEndDayMissing: true }
    );`);
    });
});

describe('4주 결과지 최대 연속 — 날짜가 이어져야 연속이다', () => {
    const log = (date, awardedPoints = POINTS) => ({ date, awardedPoints });

    it('기록이 없는 날이 끼면 끊는다', () => {
        // 예전 방식은 이 다섯 개를 5일 연속으로 셌다.
        const logs = ['2026-11-03', '2026-11-04', '2026-11-08', '2026-11-09', '2026-11-10'].map((date) => log(date));
        expect(longestActivityStreak(logs)).toBe(3);
    });

    it('포인트를 못 받은 날도 끊는다', () => {
        expect(longestActivityStreak([log('2026-11-03'), log('2026-11-04', ZERO), log('2026-11-05')])).toBe(1);
    });

    it('순서가 섞여 있고 같은 날 문서가 둘이어도 날짜로 센다', () => {
        expect(longestActivityStreak([log('2026-11-05'), log('2026-11-03'), log('2026-11-04'), log('2026-11-04')])).toBe(3);
    });

    it('옛 방식 표시도 기록한 날이다', () => {
        expect(longestActivityStreak([log('2026-11-03', { mind: true }), log('2026-11-04')])).toBe(2);
    });

    it('기록이 없으면 0', () => {
        expect(longestActivityStreak([])).toBe(0);
        expect(longestActivityStreak([log('2026-11-03', ZERO)])).toBe(0);
    });

    it('결과지가 이 함수를 쓰고, 문서 차례대로 세던 루프는 없다', () => {
        expect(APP_CORE).toContain('const maxStreak = longestActivityStreak(logs);');
        expect(APP_CORE).not.toContain('currentStreak++; maxStreak = Math.max(maxStreak, currentStreak);');
    });
});

describe('관제탑에서 Lv(주간 미션 단계)를 뺐다', () => {
    // 2026-11-13 주간 미션 카드를 감춘 뒤로 오를 길이 없어 그때 값에 멈춰 있었다.
    // 회원 1,369명 중 1,352명은 값이 없어 Lv.1, 17명은 11월 12일 이전에 굳은 값이었다.
    it('상세 머리글과 목록 툴팁에 Lv 가 없다', () => {
        expect(ADMIN).not.toContain('Lv.${m.missionLevel');
        expect(ADMIN).not.toContain('Lv.${r.level}');
        expect(ADMIN).toContain("document.getElementById('modal-sub').textContent = `🔥${m.currentStreak||0}일 · ");
    });

    it('회원 목록 payload 에도 싣지 않는다', () => {
        const fields = RUNTIME.slice(RUNTIME.indexOf('const ADMIN_MEMBER_FIELDS = ['), RUNTIME.indexOf('];', RUNTIME.indexOf('const ADMIN_MEMBER_FIELDS = [')));
        expect(fields).not.toContain('missionLevel');
        expect(RUNTIME).not.toContain('missionLevel: data.missionLevel || 1,');
    });
});
