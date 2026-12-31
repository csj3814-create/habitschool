import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 오래 앱을 열지 않은 회원에게 매일 가던 알림을 줄인다(대표 결정 2026-12-31).
// 7일까지 매일, 14·21·28일째 한 번, 그 뒤로는 멈춘다. 앱을 열면 다시 매일이다.
const require = createRequire(import.meta.url);
const { ROUTINE_REMINDER_LAST_DAY, shouldSendRoutineReminder } = require('../functions/notification-utils.js');
const memberTime = require('../functions/member-time.js');
const { isActiveLog } = require('../functions/activity-days.js');

const RUNTIME = readRepoFile('functions/runtime.js');
const fn = (signature) => {
    const start = RUNTIME.indexOf(signature);
    expect(start, signature).toBeGreaterThan(-1);
    return RUNTIME.slice(start, RUNTIME.indexOf('\n}\n', start) + 2);
};
const TODAY = '2026-12-31';
const daysAgo = (days) => memberTime.addDaysToDateString(TODAY, -days);
const noonKst = (date) => Date.parse(`${date}T12:00:00+09:00`);

describe('며칠째에 보내나', () => {
    it('7일까지 매일, 14·21·28일째만, 그 뒤로는 멈춘다', () => {
        const sent = Array.from({ length: 60 }, (_, days) => days)
            .filter((days) => shouldSendRoutineReminder(daysAgo(days), TODAY));
        expect(sent).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 14, 21, 28]);
    });

    it('마지막으로 연 날을 모르거나 오늘보다 뒤면 바꾸기 전처럼 보낸다', () => {
        for (const seen of ['', null, undefined, 'x', '2027-01-01']) expect(shouldSendRoutineReminder(seen, TODAY)).toBe(true);
    });
});

describe('보낼 분 고르기', () => {
    function build({ logs = {}, failRead = false } = {}) {
        const reads = [];
        const db = { collection: () => {
            let uid; let from;
            const query = {
                where: (field, _op, value) => { if (field === 'userId') uid = value; else from = value; return query; },
                orderBy: () => query,
                select: () => query,
                get: async () => {
                    reads.push(uid);
                    if (failRead) throw new Error('unavailable');
                    const rows = (logs[uid] || []).filter((row) => row.date >= from).sort((a, b) => (a.date < b.date ? 1 : -1));
                    return { docs: rows.map((row) => ({ data: () => row })) };
                },
            };
            return query;
        } };
        // eslint-disable-next-line no-new-func
        const drop = new Function('db', 'addDaysToDateString', 'getDateStringInZone', 'getMemberTimeZone', 'getMemberToday', 'isActiveLog', 'ROUTINE_REMINDER_LAST_DAY', 'shouldSendRoutineReminder', 'console',
            `${fn('async function getLastRecordedDate(')}\n${fn('async function dropQuietMembers(')}\nreturn dropQuietMembers;`)(
            db, memberTime.addDaysToDateString, memberTime.getDateStringInZone, memberTime.getMemberTimeZone, memberTime.getMemberToday,
            isActiveLog, ROUTINE_REMINDER_LAST_DAY, shouldSendRoutineReminder, { log: () => {}, warn: () => {} }
        );
        return { drop, reads };
    }
    const target = (uid, days) => ({ uid, lastSeenMs: days === null ? 0 : noonKst(daysAgo(days)) });
    const today = (...uids) => new Map(uids.map((uid) => [uid, TODAY]));
    const point = { awardedPoints: { dietPoints: 10 } };

    it('기기 날짜로 거르고, 뺄 분만 기록을 한 번 더 읽는다', async () => {
        const { drop, reads } = build();
        const kept = await drop([target('fresh', 3), target('gone', 10), target('week2', 14), target('long', 40), target('unknown', null)],
            { todayByUid: today('fresh', 'gone', 'week2', 'long', 'unknown') });
        expect(kept.map(({ uid }) => uid)).toEqual(['fresh', 'week2', 'unknown']);
        expect(reads.sort()).toEqual(['gone', 'long']);
    });

    it('기기 날짜가 멈췄어도 최근에 기록한 분께는 보낸다', async () => {
        const { drop } = build({ logs: {
            stuck: [{ date: daysAgo(1), ...point }],
            empty: [{ date: daysAgo(1), awardedPoints: {} }],
            old: [{ date: daysAgo(12), ...point }],
        } });
        const kept = await drop([target('stuck', 40), target('empty', 40), target('old', 40)], { todayByUid: today('stuck', 'empty', 'old') });
        expect(kept.map(({ uid }) => uid)).toEqual(['stuck']);
    });

    it('기록이 기기 날짜보다 오래됐으면 기기 날짜를 따른다', async () => {
        // 10일 전에 열었고 14일 전에 기록했다 — 14일째가 아니라 10일째다.
        const { drop } = build({ logs: { u: [{ date: daysAgo(14), ...point }] } });
        expect(await drop([target('u', 10)], { todayByUid: today('u') })).toEqual([]);
    });

    it('기록을 읽지 못하면 줄이지 않는다', async () => {
        const { drop } = build({ failRead: true });
        expect(await drop([target('u', 40)], { todayByUid: today('u') })).toHaveLength(1);
    });

    it('마지막으로 연 날도 회원 날짜로 센다', async () => {
        // 한국 12/24 08시는 로스앤젤레스 12/23 이다. 그곳의 12/31 로는 8일째라 쉰다.
        const seen = { uid: 'la', lastSeenMs: Date.parse('2026-12-24T08:00:00+09:00') };
        const { drop } = build();
        expect(await drop([seen], { todayByUid: today('la') })).toHaveLength(1);
        expect(await drop([seen], { todayByUid: today('la'), memberByUid: new Map([['la', { timeZone: 'America/Los_Angeles' }]]) })).toEqual([]);
    });
});

describe('붙인 자리', () => {
    const DAILY = RUNTIME.split('exports.sendDailyReminder = onSchedule(')[1].split('\n);')[0];
    const DIET = fn('async function sendDietProgramReminder(');

    it('기기 문서의 날짜가 보낼 목록까지 따라온다', () => {
        const noop = () => {};
        // eslint-disable-next-line no-new-func
        const { add, finalize } = new Function('normalizeLocale', 'pickLatestPushDevicePerUser',
            `${fn('function addPushTarget(')}\n${fn('function finalizePushTargets(')}\n${fn('function addLatestPushDevices(')}\nreturn { add: addLatestPushDevices, finalize: finalizePushTargets };`)(
            (locale) => locale || 'ko', require('../functions/notification-utils.js').pickLatestPushDevicePerUser, noop
        );
        const map = new Map();
        add(map, [{ uid: 'a', token: 't1', updatedAtMs: 5 }, { uid: 'a', token: 't2', updatedAtMs: 9 }, { uid: 'b', token: 't3', updatedAtMs: 0 }]);
        expect(finalize(map).map(({ uid, lastSeenMs }) => [uid, lastSeenMs])).toEqual([['a', 9], ['b', 0]]);
    });

    it('장부를 잡기 전에 거른다', () => {
        for (const source of [DAILY, DIET]) {
            const filter = source.indexOf('targets = await dropQuietMembers(targets, { todayByUid, memberByUid,');
            expect(filter).toBeGreaterThan(source.indexOf('await collectPushTargetsForUsers('));
            expect(source.indexOf('reserveNotificationDeliveriesByMemberDate(targets')).toBeGreaterThan(filter);
        }
    });

    it('식사 시간 알림 둘 다 회원 정보를 넘긴다', () => {
        const window = RUNTIME.split('exports.sendDietProgramWindowReminders = onSchedule(')[1].split('\n);')[0];
        expect(window.match(/todayByUid,\n\s+memberByUid,/g)).toHaveLength(2);
    });

    it('연속 기록 알림·첫 기록 알림에는 걸지 않는다', () => {
        expect(RUNTIME.match(/await dropQuietMembers\(/g)).toHaveLength(2);
    });
});
