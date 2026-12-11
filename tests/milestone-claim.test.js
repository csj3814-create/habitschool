import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 2026-12-11: 연속이 끊긴 회원에게도 「+50P 받기」가 보이는데 누르면 서버가 거절했다(운영 300명).
// 대표 결정: 한 번 달성했으면 준다.

const require = createRequire(import.meta.url);
const { hasReachedMilestone } = require('../functions/milestone-claim.js');

const DEFS = [
    { id: 'streak1', category: 'streak', target: 1 },
    { id: 'streak7', category: 'streak', target: 7 },
    { id: 'streak30', category: 'streak', target: 30 },
    { id: 'diet7', category: 'diet', target: 7 }
];
const def = (id) => DEFS.find((item) => item.id === id);
const reached = (id, stats, milestones) =>
    hasReachedMilestone({ definition: def(id), definitions: DEFS, stats, milestones });

describe('마일스톤 보너스를 받을 수 있는가', () => {
    it('지금 채웠으면 받는다', () => {
        expect(reached('streak7', { streak: 7 }, {})).toBe(true);
    });

    it('연속이 끊겼어도 한 번 달성했으면 받는다', () => {
        expect(reached('streak7', { streak: 0 }, { streak7: { achieved: true, bonusClaimed: false } })).toBe(true);
    });

    it('더 높은 단계를 달성했으면 아래 단계도 받는다 — 앱이 그렇게 단추를 띄운다', () => {
        expect(reached('streak1', { streak: 0 }, { streak7: { achieved: true } })).toBe(true);
    });

    it('달성한 적이 없으면 받지 못한다', () => {
        expect(reached('streak30', { streak: 6 }, { streak7: { achieved: true } })).toBe(false);
        expect(reached('streak7', { streak: 0 }, {})).toBe(false);
        expect(reached('streak7', { streak: 0 }, { streak7: { achieved: false } })).toBe(false);
    });

    it('다른 분야를 달성한 것으로는 받지 못한다', () => {
        expect(reached('streak7', { streak: 0, diet: 7 }, { diet7: { achieved: true } })).toBe(false);
    });

    it('모르는 마일스톤은 받지 못한다', () => {
        expect(hasReachedMilestone({ definitions: DEFS, stats: { streak: 99 } })).toBe(false);
    });
});

describe('서버가 이 규칙으로 준다', () => {
    const CLAIM = readRepoFile('functions/runtime.js')
        .split('exports.claimMilestoneBonus = onCall(')[1]
        .split('\n);')[0];

    it('이미 받은 사람을 먼저 거르고, 달성했는지는 저장된 기록까지 본다', () => {
        const already = CLAIM.indexOf('ledgerSnapshot.exists ||');
        const reachedAt = CLAIM.indexOf('if (!hasReachedMilestone(');
        const credit = CLAIM.indexOf('tx.create(ledgerEntry');
        expect(already).toBeGreaterThan(-1);
        expect(reachedAt).toBeGreaterThan(already);
        expect(credit).toBeGreaterThan(reachedAt);
    });

    it('회원이 달성 기록을 직접 쓸 수 없다', () => {
        const rules = readRepoFile('firestore.rules').split('match /users/{userId} {')[1].split('allow delete')[0];
        expect(rules).toMatch(/hasAny\(\[[^\]]*'milestones'/);
    });
});
