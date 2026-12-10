import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getHabitGroupRules, isHabitGroupWindowOpen, summarizeHabitGroupProgress } from '../js/habit-groups.js';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');

// 2026-11-23: 완주 보상 1,000P → 500P(런비커스 제외). 지금 바퀴는 1,000P 그대로라는 것을 한 번 알린다.
describe('members of non-Runbickers groups hear about the 500P reward once', () => {
    const app = read('js/app-core.js');

    // app-core.js 의 안내 함수들을 그대로 꺼내 실제 모임 규칙과 함께 돌린다.
    const TODAY = '2026-12-10';
    const source = app.slice(
        app.indexOf('const HABIT_GROUP_RULE_NOTICE_LAST_DAY'),
        app.indexOf('window.dismissHabitGroupRuleNotice')
    );
    const load = (storage = {}) => new Function('getHabitGroupRules', 'isHabitGroupWindowOpen', 't', 'escapeHtml', 'localStorage',
        `${source}\nreturn { shouldShowHabitGroupRuleNotice, buildHabitGroupRuleNoticeHtml };`)(
        getHabitGroupRules, isHabitGroupWindowOpen, key => key, text => text, { getItem: key => storage[key] ?? null });
    const round = (groupId, rest = {}) => ({ groupId, startedDate: '2026-11-20', windowEndDate: '2026-12-17', rewardStatus: 'in_progress', ...rest });
    // loadHabitGroupRewardProgress 가 돌려주는 모양.
    const progressMap = (...rounds) => new Map(rounds.map(item => [item.groupId, { ...item, ...summarizeHabitGroupProgress(item, TODAY) }]));
    const noticeLines = (progress, { today = TODAY, storage = {} } = {}) => {
        const fns = load(storage);
        if (!fns.shouldShowHabitGroupRuleNotice('member', progress, today)) return null;
        const html = fns.buildHabitGroupRuleNoticeHtml(progress);
        return ['reward', 'currentRound'].filter(key => html.includes(`<li>habitGroup.ruleNotice.${key}</li>`));
    };

    it('tells members whose current 4 weeks still pay 1,000P both lines', () => {
        expect(noticeLines(progressMap(round('exercise-walking-10000', { rewardPoints: 1000 })))).toEqual(['reward', 'currentRound']);
        // 11/8 이전 문서의 3,000P 도 1,000P 로 받는 4주다. 마지막 날까지는 아직 하고 있는 4주다.
        expect(noticeLines(progressMap(round('exercise-gym-checkin', { rewardPoints: 3000, windowEndDate: TODAY })))).toEqual(['reward', 'currentRound']);
    });

    it('stays away from members whose current 4 weeks pay 500P', () => {
        expect(noticeLines(progressMap(round('exercise-walking-10000', { startedDate: '2026-12-01', windowEndDate: '2026-12-28', rewardPoints: 500 })))).toBeNull();
        // 금액이 안 적힌 진행 문서는 서버도 지금 규칙(500P)으로 준다.
        expect(noticeLines(progressMap(round('exercise-home-training')))).toBeNull();
    });

    it('does not speak of "your current 4 weeks" once they are over', () => {
        expect(noticeLines(progressMap(round('exercise-running-club', { rewardPoints: 1000, windowEndDate: '2026-12-09' })))).toEqual(['reward']);
        // 두 모임 회원: 다른 모임의 4주가 열려 있어도 1,000P 로 시작한 4주가 끝났으면 말하지 않는다.
        expect(noticeLines(progressMap(
            round('exercise-walking-10000', { rewardPoints: 1000, windowEndDate: '2026-12-09' }),
            round('exercise-runbickers', { rewardPoints: 1000 })
        ))).toEqual(['reward']);
        expect(noticeLines(progressMap(
            round('exercise-walking-10000', { rewardPoints: 1000, windowEndDate: '2026-12-09' }),
            round('exercise-gym-checkin', { rewardPoints: 1000 })
        ))).toEqual(['reward', 'currentRound']);
    });

    it('stays away from Runbickers, whose reward is still 1,000P', () => {
        expect(noticeLines(progressMap(round('exercise-runbickers', { rewardPoints: 1000 })))).toBeNull();
        expect(noticeLines(progressMap(
            round('exercise-runbickers', { rewardPoints: 1000 }),
            round('exercise-walking-10000', { rewardPoints: 1000 })
        ))).toEqual(['reward', 'currentRound']);
    });

    it('is shown until 12/21, until they tap OK, and not when progress could not be read', () => {
        const progress = progressMap(round('exercise-walking-10000', { rewardPoints: 1000 }));
        expect(noticeLines(progress, { today: '2026-12-21' })).not.toBeNull();
        expect(noticeLines(progress, { today: '2026-12-22' })).toBeNull();
        expect(noticeLines(progress, { storage: { habitGroupRuleNotice_20261123_member: 'seen' } })).toBeNull();
        expect(noticeLines(new Map())).toBeNull();
        expect(app).toContain("localStorage.setItem(getHabitGroupRuleNoticeKey(uid), 'seen')");
    });

    it('sits at the top of the joined group card', () => {
        expect(app).toContain('${ruleNoticeHtml}\n            ${summaryHtml}');
        expect(app).toMatch(/shouldShowHabitGroupRuleNotice\(user\.uid, progressByGroupId, todayStr\)\s+\? buildHabitGroupRuleNoticeHtml\(progressByGroupId\)/);
    });

    it('says the new amount and that the current round keeps 1,000P, in both languages', () => {
        for (const file of ['js/i18n-ko.js', 'js/i18n-en.js']) {
            const dict = read(file);
            for (const key of ['title', 'reward', 'currentRound', 'ok']) {
                expect(dict).toContain(`'habitGroup.ruleNotice.${key}'`);
            }
        }
        expect(read('js/i18n-ko.js')).toContain('처음 약속대로 1,000P');
    });
});
