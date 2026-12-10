import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPreviousMonthKey, loadMonthUserIds } from '../functions/community-stats.js';
import { readRepoFile } from './source-helpers.js';

// 2026-12-10: 매시간 도는 커뮤니티 집계가 "새로 온 회원" 하나를 세려고 지난달 기록을
// 통째로 다시 읽었다. 하루 24번이라 하루 3만 건이었다. 하루에 한 번만 읽어야 한다.

function createDb(logs) {
    const reads = [];
    const db = {
        collection: (name) => {
            const query = { name, filters: [], fields: null };
            const api = {
                where: (field, op, value) => { query.filters.push([field, op, value]); return api; },
                select: (...fields) => { query.fields = fields; return api; },
                get: async () => {
                    reads.push(query);
                    const from = query.filters.find(([, op]) => op === '>=')[2];
                    const to = query.filters.find(([, op]) => op === '<=')[2];
                    return logs
                        .filter((log) => log.date >= from && log.date <= to)
                        .map((log) => ({ data: () => log }));
                },
            };
            return api;
        },
    };
    return { db, reads };
}

function createCacheRef(initial = null, { getError = null, setError = null } = {}) {
    let value = initial;
    return {
        get: async () => {
            if (getError) throw getError;
            return { exists: value !== null, data: () => value };
        },
        set: async (next) => {
            if (setError) throw setError;
            value = next;
        },
        current: () => value,
    };
}

const LOGS = [
    { date: '2026-10-31', userId: 'old' },
    { date: '2026-11-01', userId: 'a' },
    { date: '2026-11-30', userId: 'b' },
    { date: '2026-11-30', userId: 'a' },
    { date: '2026-11-12' },
    { date: '2026-12-01', userId: 'new' },
];

describe('지난달 회원 명단은 하루에 한 번만 읽는다', () => {
    afterEach(() => vi.restoreAllMocks());

    it('첫 집계는 지난달 기록에서 uid 만 읽어 저장한다', async () => {
        const { db, reads } = createDb(LOGS);
        const cacheRef = createCacheRef();

        const users = await loadMonthUserIds(db, cacheRef, '2026-11', '2026-12-10');

        expect([...users].sort()).toEqual(['a', 'b']);
        expect(reads).toHaveLength(1);
        expect(reads[0]).toMatchObject({ name: 'daily_logs', fields: ['userId'] });
        expect(cacheRef.current()).toEqual({ month: '2026-11', readOn: '2026-12-10', userIds: ['a', 'b'] });
    });

    it('같은 날 24번 돌아도 원본은 한 번만 읽고 답은 같다', async () => {
        const { db, reads } = createDb(LOGS);
        const cacheRef = createCacheRef();

        for (let hour = 0; hour < 24; hour += 1) {
            const users = await loadMonthUserIds(db, cacheRef, '2026-11', '2026-12-10');
            expect([...users].sort()).toEqual(['a', 'b']);
        }
        expect(reads).toHaveLength(1);
    });

    it('지난달에 아무도 없었어도 그 사실을 저장해 다시 읽지 않는다', async () => {
        const { db, reads } = createDb([]);
        const cacheRef = createCacheRef();
        await loadMonthUserIds(db, cacheRef, '2026-11', '2026-12-10');
        const users = await loadMonthUserIds(db, cacheRef, '2026-11', '2026-12-10');
        expect(users.size).toBe(0);
        expect(reads).toHaveLength(1);
    });

    it('다음 날이면 다시 읽어 늦은 기록과 탈퇴를 반영한다', async () => {
        const logs = [...LOGS];
        const { db, reads } = createDb(logs);
        const cacheRef = createCacheRef();
        await loadMonthUserIds(db, cacheRef, '2026-11', '2026-12-01');

        logs.push({ date: '2026-11-29', userId: 'late' });
        expect((await loadMonthUserIds(db, cacheRef, '2026-11', '2026-12-01')).has('late')).toBe(false);
        expect((await loadMonthUserIds(db, cacheRef, '2026-11', '2026-12-02')).has('late')).toBe(true);
        expect(reads).toHaveLength(2);
    });

    it('달이 바뀌면 앞의 달 명단을 쓰지 않는다', async () => {
        const { db } = createDb(LOGS);
        const cacheRef = createCacheRef({ month: '2026-10', readOn: '2026-12-01', userIds: ['old'] });
        const users = await loadMonthUserIds(db, cacheRef, '2026-11', '2026-12-01');
        expect([...users].sort()).toEqual(['a', 'b']);
    });

    it('저장 자리를 읽거나 쓰지 못해도 명단은 맞고, 실패는 기록에 남는다', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { db } = createDb(LOGS);
        const broken = createCacheRef(null, { getError: new Error('읽기 막힘'), setError: new Error('쓰기 막힘') });

        const users = await loadMonthUserIds(db, broken, '2026-11', '2026-12-10');

        expect([...users].sort()).toEqual(['a', 'b']);
        expect(warn).toHaveBeenCalledTimes(2);
    });
});

describe('앞 달 구하기', () => {
    it.each([
        ['2026-12', '2026-11'],
        ['2026-10', '2026-09'],
        ['2026-03', '2026-02'],
        ['2027-01', '2026-12'],
    ])('%s 의 앞 달은 %s', (month, previous) => {
        expect(getPreviousMonthKey(month)).toBe(previous);
    });

    it('월이 아니면 조용히 넘기지 않는다', () => {
        expect(() => getPreviousMonthKey('2026')).toThrow();
        expect(() => getPreviousMonthKey('')).toThrow();
    });
});

describe('매시간 집계의 연결', () => {
    const runtime = readRepoFile('functions/runtime.js');
    const job = runtime.slice(
        runtime.indexOf('async function computeCommunityStatsLogic()'),
        runtime.indexOf('exports.computeCommunityStats = onSchedule(')
    );

    it('원본은 이번 달만 읽고 지난달은 저장한 명단을 쓴다', () => {
        expect(job.match(/collection\("daily_logs"\)/g)).toHaveLength(1);
        expect(job).toContain('loadMonthUserIds(');
    });

    it('uid 가 든 명단은 회원이 읽지 못하는 admin_cache 에 둔다', () => {
        expect(job).toContain('adminCacheRef("communityPrevMonthUsers")');
        expect(job).not.toContain('meta/communityPrevMonthUsers');
    });

    it('신규 회원 집계 실패를 삼키지 않는다', () => {
        expect(job).not.toMatch(/catch \(_\) \{\}/);
        expect(job).toContain('신규 회원 집계 실패');
    });
});
