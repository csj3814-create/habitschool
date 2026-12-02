import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

const require = createRequire(import.meta.url);
const { selectStreakAlertRecipients, selectHabitReminderRecipients } = require('../functions/notification-utils.js');
const { isActiveLog } = require('../functions/activity-days.js');

// 2026-09-23: 연속 알림에 메일을 붙이려다 대상 목록이 틀린 것을 발견했다.
//
// users.currentStreak > 0 인 회원이 121명인데, 그중 81명은 마지막 기록이 46일 넘게
// 지났고 180일 전에 멈춘 사람이 currentStreak=2 로 남아 있었다. 매일 밤 121명이
// 대상이 되고 연속이 진짜 살아 있는 사람은 14명이었다.
//
// 푸시 토큰을 가진 회원이 12명뿐이라 이 낭비가 드러나지 않았다. 여기에 메일을
// 그대로 붙였으면 매일 밤 100명 넘는 분께 틀린 메일이 나갔을 것이다.

const RUNTIME = readRepoFile('functions/runtime.js');
const ALERT = RUNTIME.split('exports.sendStreakAlert = onSchedule(')[1].split('\n);')[0];
const MAILER = RUNTIME.split('async function sendStreakAlertEmails(')[1].split('\n}\n')[0];

describe('the alert goes to a streak that is actually alive', () => {
    it('decides from the records, not from the stored streak', () => {
        // 저장된 값은 낡는다. 기록은 낡지 않는다.
        expect(ALERT).not.toContain('.where("currentStreak", ">", 0)');
        // 2026-10-16: 회원마다 오늘이 다르므로(시간대) 가능한 날짜의 기록을 모두 읽는다.
        expect(ALERT).toContain('getLoggedDatesByUid(getPossibleMemberDates(now))');
        expect(ALERT).toContain('selectStreakAlertRecipients({ now, loggedDatesByUid, membersByUid })');
    });

    it('picks the people who recorded yesterday but not yet today', () => {
        // 이 사람들만 오늘 밤 실제로 무언가를 잃는다. (한국 밤 10시 = 13:00 UTC)
        const loggedDatesByUid = new Map([
            ['yesterday-only', new Set(['2026-09-22'])],
            ['both-days', new Set(['2026-09-22', '2026-09-23'])],
            ['today-only', new Set(['2026-09-23'])],
            ['long-gone', new Set(['2026-03-27'])],
        ]);
        const recipients = selectStreakAlertRecipients({ now: Date.UTC(2026, 8, 23, 13, 0), loggedDatesByUid });
        expect(recipients.map(({ uid }) => uid)).toEqual(['yesterday-only']);
        expect(ALERT).toContain('const eligibleUserIds = recipients.map(({ uid }) => uid);');
    });

    it('says how many are actually at risk, so a wrong list shows up in the log', () => {
        expect(ALERT).toContain('live streaks at risk');
    });
});

// 2026-12-02: 대상은 '기록 문서가 있는 날' 로 골라지고 있었다. 11월 한 달 한국 밤 10시를 다시 골라 보니
// 102명이 어제 포인트 없이 문서만 있는 날(명상 기본값만 저장, 8,000보 미만 걸음, 체중·혈압만) 때문에
// 대상이 됐고, 마지막 연속 메일 322통 중 78통은 어제 기록이 없는 분께 갔다("어제 기록하셨어요").
// 거꾸로 오늘 그런 문서가 먼저 생긴 18명은 연속이 걸렸는데도 알림을 못 받았다.
describe('a day counts only when it earned points', () => {
    const LOGGED_DATES_BODY = RUNTIME.split('async function getLoggedDatesByUid(')[1].split('\n}\n')[0];

    function fakeDb(rows) {
        const db = {
            selected: null,
            collection(name) {
                expect(name).toBe('daily_logs');
                return {
                    where(field, op, value) {
                        expect([field, op]).toEqual(['date', '==']);
                        return {
                            select(...fields) {
                                db.selected = fields;
                                return {
                                    async get() {
                                        return { docs: rows.filter((row) => row.date === value).map((row) => ({ data: () => row })) };
                                    },
                                };
                            },
                        };
                    },
                };
            },
        };
        return db;
    }

    function loadGetLoggedDatesByUid(db) {
        // eslint-disable-next-line no-new-func
        return new Function('db', 'isActiveLog',
            `return async function getLoggedDatesByUid(${LOGGED_DATES_BODY}\n};`)(db, isActiveLog);
    }

    // 2026-11-23 한국 밤 10시. 회원의 어제는 11-22, 오늘은 11-23.
    const NIGHT = Date.UTC(2026, 10, 23, 13, 0);
    const MEDITATION_DEFAULTS = { meditationDone: false, meditationMethodId: 'breath', meditationDurationSec: 300 };

    async function recipientsFor(rows) {
        const db = fakeDb(rows);
        const loggedDatesByUid = await loadGetLoggedDatesByUid(db)(['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24']);
        return { db, loggedDatesByUid, uids: selectStreakAlertRecipients({ now: NIGHT, loggedDatesByUid }).map(({ uid }) => uid) };
    }

    it('reads only the fields it needs to tell', async () => {
        const { db } = await recipientsFor([]);
        expect(db.selected).toEqual(['userId', 'awardedPoints', 'awarded']);
        expect(RUNTIME).toContain('if (!uid || !isActiveLog(data)) return;');
    });

    it('does not alert someone whose yesterday is a document without points', async () => {
        const { uids } = await recipientsFor([
            { userId: 'meditation-default-only', date: '2026-11-22', awardedPoints: {}, sleepAndMind: MEDITATION_DEFAULTS },
            { userId: 'short-walk', date: '2026-11-22', awardedPoints: { exercisePoints: 0 }, steps: { count: 3794 } },
            { userId: 'weight-only', date: '2026-11-22', metrics: { weight: 70 } },
            { userId: 'recorded', date: '2026-11-22', awardedPoints: { dietPoints: 10 } },
        ]);
        expect(uids).toEqual(['recorded']);
    });

    it('still alerts someone whose today has only a document without points', async () => {
        // 앱을 열었거나 걸음만 동기화됐을 뿐 오늘 기록은 아직이다. 연속은 오늘 밤 끊긴다.
        const { uids } = await recipientsFor([
            { userId: 'opened-app-today', date: '2026-11-22', awardedPoints: { mindPoints: 5 } },
            { userId: 'opened-app-today', date: '2026-11-23', awardedPoints: {}, sleepAndMind: MEDITATION_DEFAULTS },
            { userId: 'recorded-today', date: '2026-11-22', awardedPoints: { dietPoints: 10 } },
            { userId: 'recorded-today', date: '2026-11-23', awardedPoints: { exercisePoints: 10 } },
        ]);
        expect(uids).toEqual(['opened-app-today']);
    });

    it('counts the old-style flags the same way the streak does', async () => {
        const { uids } = await recipientsFor([
            { userId: 'legacy', date: '2026-11-22', awarded: { diet: true } },
        ]);
        expect(uids).toEqual(['legacy']);
    });

    it('the daily reminder reads today through the same function', () => {
        const REMINDER = RUNTIME.split('exports.sendDailyReminder = onSchedule(')[1].split('\n);')[0];
        expect(REMINDER).toContain('const loggedDatesByUid = await getLoggedDatesByUid(dueNow.map(({ today }) => today));');
        expect(REMINDER).toContain('selectHabitReminderRecipients(enabledUsers, { now, loggedDatesByUid })');
    });

    it('lets the daily reminder through when today has no points yet', async () => {
        // 습관 알림도 같은 기준이다(같은 함수를 쓴다 — 바로 위 시험).
        const { loggedDatesByUid } = await recipientsFor([
            { userId: 'steps-only', date: '2026-11-23', awardedPoints: {}, steps: { count: 2000 } },
            { userId: 'done', date: '2026-11-23', awardedPoints: { dietPoints: 10 } },
        ]);
        const users = ['steps-only', 'done'].map((uid) => ({
            uid,
            data: { settings: { reminderPreference: { enabled: true, category: 'diet', hourKst: 22 } } },
        }));
        const due = selectHabitReminderRecipients(users, { now: NIGHT, loggedDatesByUid: new Map() }).map(({ uid }) => uid);
        const reminded = selectHabitReminderRecipients(users, { now: NIGHT, loggedDatesByUid }).map(({ uid }) => uid);
        expect(due).toEqual(['steps-only', 'done']);
        expect(reminded).toEqual(['steps-only']);
    });
});

describe('the alert reaches people push cannot', () => {
    it('emails only those the push did not reach', () => {
        // 같은 밤에 두 번 말을 걸지 않는다.
        expect(ALERT).toContain('const mailUids = eligibleUserIds.filter((uid) => !pushableUids.has(uid));');
    });

    it('does not email someone the habit reminder already pushed today', () => {
        // 습관 알림과 같은 장부('habit-reminder')라 오늘 습관 푸시를 받은 회원은 예약에서 빠진다.
        // 예약된 목록으로 메일 대상을 가르면 그 회원이 '푸시가 안 닿은 사람' 이 되어 같은 밤에
        // 메일이 한 번 더 갔다(2026-12-02 검토). 그래서 예약 전 목록으로 가른다.
        const split = ALERT.indexOf('const pushableUids = new Set(pushTargets.map((target) => target?.uid).filter(Boolean));');
        const reserve = ALERT.indexOf('const targets = await reserveNotificationDeliveriesByMemberDate(pushTargets, todayByUid, "habit-reminder");');
        expect(split).toBeGreaterThan(-1);
        expect(reserve).toBeGreaterThan(split);
        expect(ALERT).not.toContain('pushedUids');
        // 푸시는 예약된 목록에만 보낸다. 예약 전 목록에 보내면 습관 푸시를 받은 회원이 한 번 더 받고,
        // 스케줄러가 두 번 돌면 모두 두 번 받는다.
        expect(ALERT).toContain('await sendLocalizedMulticast(targets, (locale) => {');
        expect(ALERT).not.toContain('sendLocalizedMulticast(pushTargets');
        expect(ALERT).toContain('await sendStreakAlertEmails(mailUids, getTodayKST());');
    });

    it('waits a week between emails to the same person', () => {
        // 메일은 남는다. 이틀에 한 번 기록하는 분께 매일 밤 보내면 잔소리가 된다.
        expect(RUNTIME).toContain('const STREAK_ALERT_EMAIL_COOLDOWN_DAYS = 7;');
        expect(MAILER).toContain('shiftKstDateString(todayKST, STREAK_ALERT_EMAIL_COOLDOWN_DAYS)');
        expect(MAILER).toContain('if (lastSent && lastSent > cooldownStart) {');
    });

    it('remembers when it last wrote to someone', () => {
        expect(MAILER).toContain('streakAlertSentAt: new Date().toISOString()');
    });

    it('skips someone with no address instead of failing the run', () => {
        expect(MAILER).toContain('stats.noEmail += 1;');
        expect(MAILER).toContain('if (!email) {');
    });

    it('reports a failed send instead of counting it as sent', () => {
        expect(MAILER).toContain('stats.failed += 1;');
        expect(MAILER).toContain('console.error(');
        expect(MAILER).not.toContain('catch (_) {}');
    });

    it('does nothing at all when nobody qualifies', () => {
        expect(MAILER).toContain('if (!Array.isArray(uids) || uids.length === 0) return');
        // 아무도 없으면 메일 연결을 열 이유도 없다.
        const beforeTransport = MAILER.split('nodemailer.createTransport')[0];
        expect(beforeTransport).toContain('if (candidates.length === 0) {');
    });

    it('declares the secrets it needs, or the whole night fails', () => {
        // GMAIL_USER.value() 는 시크릿이 없으면 그 자리에서 터지고, 푸시까지 막힌다.
        const config = ALERT.slice(0, ALERT.indexOf('async () =>'));
        expect(config).toContain('secrets: [GMAIL_USER, GMAIL_APP_PASSWORD]');
    });
});
