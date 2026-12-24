import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readRawRepoFile, readRepoFile } from './source-helpers.js';

// 가입할 때 「나중에 할게요」를 고른 플레이 앱 회원에게 알릴 시각을 묻던 단계(v639~v658).
// 첫 기록이 28% → 30% 로 거의 그대로라 v659 에서 묻기를 뺐다. 이미 고른 분께 가는 사흘 알림과 관제탑 칸은 남아 있다.
// 설계: tasks/2026-12-11_나중에_할게요_알림.md
const require = createRequire(import.meta.url);
const { FIRST_RECORD_REMINDER_DAYS, selectFirstRecordReminders } = require('../functions/notification-utils.js');
const { buildAdminGrowth } = require('../functions/admin-growth.js');

const CORE = readRawRepoFile('js/app-core.js');
const RUNTIME = readRepoFile('functions/runtime.js');
const fn = (source, signature) => {
    const start = source.indexOf(signature);
    expect(start, signature).toBeGreaterThan(-1);
    return source.slice(start, source.indexOf('\n}\n', start) + 2);
};
const at = (kst) => Date.parse(`${kst}:00+09:00`);

describe('더 묻지 않는다', () => {
    it('「나중에 할게요」를 누르면 저장한 뒤 바로 창을 닫고 식단 탭으로 간다', () => {
        expect(fn(CORE, 'function skipOnboardingPhoto(')).toContain("completeOnboarding({ choice: 'later' })");
        const complete = fn(CORE, 'async function completeOnboarding(');
        const cleared = complete.indexOf('clearPendingSignupOnboardingState();');
        const closed = complete.indexOf("document.getElementById('onboarding-modal').style.display = 'none';");
        expect(cleared).toBeGreaterThan(complete.indexOf("'onboarding_save_timeout'"));
        expect(closed).toBeGreaterThan(cleared);
        expect(complete.slice(cleared, closed)).not.toContain('await');
        expect(complete.indexOf('openWeeklyMissionRecord(selectedHabit')).toBeGreaterThan(closed);
    });

    it('묻는 칸과 문구가 앱에 남아 있지 않다', () => {
        for (const file of ['index.html', 'en/index.html', 'js/app-core.js', 'js/i18n-ko.js', 'js/i18n-en.js', 'styles-guest-demo.css', 'styles-clinic-theme.css']) {
            expect(readRawRepoFile(file), file).not.toMatch(/ob-step-remind|onboarding[-.]remind|answerFirstRecordReminder|askFirstRecordReminderTime/);
        }
    });

    it('남은 알림은 사흘까지다', () => {
        expect(FIRST_RECORD_REMINDER_DAYS).toBe(3);
    });
});

describe('서버가 부를 분 고르기', () => {
    const member = (reminder, extra = {}) => ({ uid: 'u', data: { settings: { firstRecordReminder: { active: true, hour: 18, startDate: '2026-12-11', ...reminder } }, ...extra } });
    const pick = (user, when) => selectFirstRecordReminders([user], { now: at(when) });

    it('고른 날 고른 시각부터 사흘, 하루 한 번', () => {
        expect(pick(member(), '2026-12-11T18:00').due).toEqual([{ uid: 'u', today: '2026-12-11' }]);
        expect(pick(member(), '2026-12-12T18:00').due).toHaveLength(1);
        expect(pick(member(), '2026-12-13T18:00').due).toHaveLength(1);
        expect(pick(member(), '2026-12-14T00:00')).toEqual({ due: [], expired: ['u'] });
    });

    it('다른 시각이나 시작 날 전에는 부르지도 끄지도 않는다', () => {
        for (const when of ['2026-12-11T17:00', '2026-12-11T19:00', '2026-12-10T18:00']) expect(pick(member(), when)).toEqual({ due: [], expired: [] });
    });

    it('꺼 둔 분은 건너뛰고, 값이 망가졌으면 끈다', () => {
        expect(pick(member({ active: false }), '2026-12-11T18:00')).toEqual({ due: [], expired: [] });
        for (const bad of [{ startDate: '' }, { startDate: 'soon' }, { hour: 99 }, { hour: 'x' }]) expect(pick(member(bad), '2026-12-11T18:00').expired).toEqual(['u']);
    });

    it('해외 회원은 그 나라 시각으로 부른다', () => {
        const ny = member({}, { timeZone: 'America/New_York' });
        expect(pick(ny, '2026-12-11T18:00').due).toEqual([]);
        expect(pick(ny, '2026-12-12T08:00').due).toEqual([{ uid: 'u', today: '2026-12-11' }]);
    });
});

describe('서버가 보내기', () => {
    function run({ reminders, logs = {}, now }) {
        const updates = [];
        const sent = [];
        const reserved = [];
        const query = (rows) => ({ where: () => query(rows), select: () => query(rows), limit: () => query(rows), get: async () => ({ size: rows.length, docs: rows }) });
        const db = {
            collection: (name) => (name === 'users'
                ? query(Object.entries(reminders).map(([id, r]) => ({ id, data: () => ({ settings: { firstRecordReminder: r } }) })))
                : { where: (_, __, uid) => query((logs[uid] || []).map((row) => ({ data: () => row }))) }),
            doc: (path) => ({ update: async (data) => { updates.push([path, data]); } }),
        };
        const src = fn(RUNTIME, 'async function sendFirstRecordReminders(');
        // eslint-disable-next-line no-new-func
        const send = new Function('db', 'selectFirstRecordReminders', 'isActiveLog', 'collectPushTargetsForUsers', 'reserveNotificationDeliveriesByMemberDate', 'sendLocalizedMulticast', 'buildFirstRecordReminderPayload', 'console',
            `${src}\nreturn sendFirstRecordReminders;`)(
            db, selectFirstRecordReminders, require('../functions/activity-days.js').isActiveLog,
            async (uids) => uids.map((uid) => ({ uid })),
            async (targets, byDate, kind) => { targets.forEach((x) => reserved.push([x.uid, byDate.get(x.uid), kind])); return targets; },
            async (targets) => { sent.push(...targets.map((x) => x.uid)); }, () => ({}), { log: () => {}, warn: () => {} }
        );
        return send(at(now)).then(() => ({ updates, sent, reserved }));
    }
    const on = { active: true, hour: 12, startDate: '2026-12-11' };

    it('기록이 없는 분만 부르고, 기록했거나 사흘이 지난 분은 끈다', async () => {
        const got = await run({
            now: '2026-12-12T12:00',
            reminders: { none: on, empty: on, done: on, old: { ...on, startDate: '2026-12-01' }, evening: { ...on, hour: 18 } },
            logs: { empty: [{ awardedPoints: {} }], done: [{ awardedPoints: {} }, { awardedPoints: { dietPoints: 10 } }] },
        });
        expect(got.sent.sort()).toEqual(['empty', 'none']);
        expect(got.reserved).toContainEqual(['none', '2026-12-12', 'first-record-reminder']);
        expect(got.updates.map(([path]) => path).sort()).toEqual(['users/done', 'users/old']);
        expect(got.updates[0][1]).toEqual({ 'settings.firstRecordReminder.active': false });
    });

    it('습관 알림과 함께 매시간 돌고, 넘어져도 습관 알림은 간다', () => {
        const daily = RUNTIME.split('exports.sendDailyReminder = onSchedule(')[1].split('\n);')[0];
        expect(daily).toMatch(/try \{\s*await sendFirstRecordReminders\(now\);\s*\} catch \(error\) \{\s*console\.error\(/);
        expect(daily.indexOf('sendFirstRecordReminders(now)')).toBeGreaterThan(daily.indexOf('buildPersonalizedReminderPayload'));
    });

    it('누르면 식단 탭으로 열고, 앱이 알림으로 들어온 것을 안다', () => {
        const payload = fn(RUNTIME, 'function buildFirstRecordReminderPayload(');
        expect(payload).toContain('getReminderTarget("diet")');
        expect(payload).toContain('source: "first-record-reminder"');
        expect(fn(CORE, 'function rememberNotificationRecordEntry(')).toContain("source === 'first-record-reminder'");
    });
});

describe('관제탑 성장 칸', () => {
    it('물어본 분·고른 분·허락된 분의 첫 기록률을 낸다', () => {
        const ask = (shownDate, choice = '', result = '') => ({ shownDate, choice, result });
        const users = [
            { uid: 'a', createdDate: '2026-12-11', firstRecordReminder: ask('2026-12-11', 'pick', 'granted') },
            { uid: 'b', createdDate: '2026-12-11', firstRecordReminder: ask('2026-12-11', 'pick', 'denied') },
            { uid: 'c', createdDate: '2026-12-12', firstRecordReminder: ask('2026-12-12', 'skip') },
            { uid: 'd', createdDate: '2026-12-12', firstRecordReminder: ask('2026-12-12') },
            { uid: 'tooNew', createdDate: '2026-12-24', firstRecordReminder: ask('2026-12-24', 'pick', 'granted') },
            { uid: 'never', createdDate: '2026-12-12' },
        ];
        const got = buildAdminGrowth({ todayStr: '2026-12-25', users, logDatesByUid: { a: ['2026-12-11'], b: ['2026-12-20'], c: ['2026-12-19'], tooNew: ['2026-12-24'] } }).laterReminder;
        expect(got.asked).toEqual({ people: 4, back: 2, rate: 50 });
        expect(got.picked).toEqual({ people: 2, back: 1, rate: 50 });
        expect(got.granted).toEqual({ people: 1, back: 1, rate: 100 });
        expect(got.notPicked).toEqual({ people: 2, back: 1, rate: 50 });
    });

    it('서버가 읽어 넘기고 화면에 칸이 있다', () => {
        const growth = RUNTIME.split('exports.getAdminGrowth = onCall(')[1].split('\n);')[0];
        expect(growth).toContain('"settings.firstRecordReminder"');
        expect(growth).toContain('readFirstRecordReminderForGrowth(row.settings?.firstRecordReminder)');
        const admin = readRepoFile('admin.html');
        expect(admin).toContain('id="g-later-remind"');
        expect(admin).toContain('id="g-later-remind-sub"');
    });
});
