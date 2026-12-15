import { describe, expect, it } from 'vitest';
import { HABIT_GROUP_AUTO_REVIEW_WAIT_MS, isAwaitingAutoGroupReview } from '../js/habit-groups.js';
import { readAppSource } from './source-helpers.js';

// 2026-12-15 대표: 운동을 저장하자 본인 기록 두 건이 「모임장 컨펌」에 떴다. 서버는 3초 뒤 둘 다 승인했다.
// 목록을 읽는 실제 함수를 가짜 Firestore 로 돌린다.
const SOURCE = readAppSource();
const start = SOURCE.indexOf('async function loadHabitGroupPendingReviewsForLeader(');
const loader = SOURCE.slice(start, SOURCE.indexOf('function resolveHabitGroupCheckinThumb', start));
const stampStart = SOURCE.indexOf('function getHabitGroupTimestampMs(');
const stamp = SOURCE.slice(stampStart, SOURCE.indexOf('function normalizeHabitGroupCheckin(', stampStart));

async function pendingIds(docs) {
    const deps = {
        isAwaitingAutoGroupReview,
        auth: {}, db: {}, chunkArray: (list) => [list],
        collection: () => ({}), where: () => ({}), limit: () => ({}), query: () => ({}),
        getDocs: async () => ({ forEach: (fn) => docs.forEach(fn) }),
        normalizeHabitGroupCheckin: (item) => item,
        withAsyncTimeout: (promise) => promise,
        logHabitGroupReadFailure: (label, error) => { throw error; },
        sortHabitGroupPendingReviews: () => 0,
        HABIT_GROUP_LOAD_TIMEOUT_MS: 1000, HABIT_GROUP_CACHE_TTL_MS: 60_000
    };
    const run = new Function(...Object.keys(deps), `
        let _habitGroupLeaderPendingReviewCache = {}, _habitGroupLeaderPendingReviewPromise = null, _habitGroupLeaderPendingReviewPromiseKey = '';
        ${stamp}
        ${loader}
        return loadHabitGroupPendingReviewsForLeader({ uid: 'leader' }, ['g1']);`);
    return (await run(...Object.values(deps))).map((item) => item.id);
}

const ago = (ms) => ({ toMillis: () => Date.now() - ms });

describe('모임장 컨펌 목록', () => {
    it('방금 저장한 기록은 서버가 보는 동안 띄우지 않는다', async () => {
        expect(await pendingIds([
            { id: 'just-now', updatedAt: ago(3000) },
            { id: 'local-write', updatedAt: null, createdAt: ago(86400000) }
        ])).toEqual([]);
    });

    it('서버가 승인하지 않고 남긴 기록은 띄운다 — 시각이 없는 옛 기록도', async () => {
        expect(await pendingIds([
            { id: 'manual-steps', updatedAt: ago(HABIT_GROUP_AUTO_REVIEW_WAIT_MS + 1000) },
            { id: 'old', createdAt: ago(86400000) },
            { id: 'no-time' }
        ])).toEqual(['manual-steps', 'old', 'no-time']);
    });
});
