import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import { readRawRepoFile, readRepoFile } from './source-helpers.js';
import { firstRecordReminderOptions, normalizeReminderPermissionResult } from '../js/first-record-return.js';

// 가입할 때 「나중에 할게요」를 고른 플레이 앱 회원에게 알릴 시각을 묻는다.
// 설계: tasks/2026-12-11_나중에_할게요_알림.md
const require = createRequire(import.meta.url);
const { FIRST_RECORD_REMINDER_DAYS, selectFirstRecordReminders } = require('../functions/notification-utils.js');
const { buildAdminGrowth } = require('../functions/admin-growth.js');

const CORE = readRawRepoFile('js/app-core.js');
const HTML = readRepoFile('index.html');
const RUNTIME = readRepoFile('functions/runtime.js');
const fn = (source, signature) => {
    const start = source.indexOf(signature);
    expect(start, signature).toBeGreaterThan(-1);
    return source.slice(start, source.indexOf('\n}\n', start) + 2);
};
const at = (kst) => Date.parse(`${kst}:00+09:00`);

describe('권하는 시각', () => {
    const labels = (hour) => firstRecordReminderOptions(hour).map((o) => `${o.dayOffset ? '내일' : '오늘'}${o.hour}`);

    it('앞으로 올 끼니 셋이고, 두 시간 안에 올 끼니는 건너뛴다', () => {
        expect(labels(1)).toEqual(['오늘8', '오늘12', '오늘18']);
        expect(labels(6)).toEqual(['오늘8', '오늘12', '오늘18']);
        expect(labels(7)).toEqual(['오늘12', '오늘18', '내일8']);
        expect(labels(10)).toEqual(['오늘12', '오늘18', '내일8']);
        expect(labels(11)).toEqual(['오늘18', '내일8', '내일12']);
        expect(labels(16)).toEqual(['오늘18', '내일8', '내일12']);
        expect(labels(17)).toEqual(['내일8', '내일12', '내일18']);
        expect(labels(23)).toEqual(['내일8', '내일12', '내일18']);
    });

    it('어느 시각에 가입해도 셋이 나오고, 값이 이상해도 멈추지 않는다', () => {
        for (let h = 0; h < 24; h++) expect(firstRecordReminderOptions(h)).toHaveLength(3);
        expect(firstRecordReminderOptions(undefined)).toHaveLength(3);
    });

    it('모든 시각의 이름이 두 언어 사전에 있다', () => {
        for (const file of ['js/i18n-ko.js', 'js/i18n-en.js']) {
            const dict = readRawRepoFile(file);
            for (const day of ['today', 'tomorrow']) for (const hour of [8, 12, 18]) expect(dict).toContain(`'onboarding.remind.${day}.${hour}'`);
            expect(dict).toContain("'onboarding.remind.saved'");
        }
    });
});

describe('가입 안내 창에서 묻기', () => {
    function setup({ inPlayApp = true, groupLink = false, hour = 14, status = 'granted', failSave = false } = {}) {
        const el = () => ({ style: {}, innerHTML: '', focus: vi.fn(), setAttribute: vi.fn() });
        const els = { 'onboarding-modal': el(), 'ob-step-1': el(), 'ob-step-remind': el(), 'onboarding-remind-options': el(), 'onboarding-remind-title': el() };
        const writes = [];
        const toasts = [];
        const ensure = vi.fn(async () => ({ status }));
        const src = CORE.slice(CORE.indexOf('let _firstRecordReminderAsk = null;'), CORE.indexOf('function getFirstRecordReturnContext() {'));
        // eslint-disable-next-line no-new-func
        const api = new Function('document', 'window', 'auth', 'db', 'doc', 'setDoc', 'serverTimestamp', 'getFirstRecordReturnContext', 'hasPendingHabitGroupLink',
            'getKstDateString', 'getKstHour', 'addDaysFromKstDateString', 'firstRecordReminderOptions', 'normalizeReminderPermissionResult', 'escapeHtml', 't', 'showToast', 'isEnglishLocale',
            `${src}\nreturn { ask: askFirstRecordReminderTime, answer: answerFirstRecordReminder, asking: isAskingFirstRecordReminder };`)(
            { getElementById: (id) => els[id] || null }, { ensureAppNotificationPermission: ensure }, { currentUser: { uid: 'u1' } }, {}, (_, ...path) => path.join('/'),
            async (path, data, options) => {
                expect(path).toBe('users/u1');
                expect(options).toEqual({ merge: true });
                if (failSave && data.settings.firstRecordReminder.result) throw new Error('offline');
                writes.push(data.settings.firstRecordReminder);
            },
            () => 'NOW', () => ({ inPlayApp }), () => groupLink, () => '2026-12-31', () => hour,
            (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10),
            firstRecordReminderOptions, normalizeReminderPermissionResult, (v) => v, (key, vars) => (vars ? `${key}|${vars.when}` : key), (m) => toasts.push(m), () => false
        );
        return { ...api, els, writes, toasts, ensure };
    }
    const flush = () => new Promise((resolve) => { setTimeout(resolve, 0); });

    it('시각을 고르면 허락을 받고, 시작 날과 시각을 남긴다', async () => {
        const s = setup();
        const asked = s.ask();
        expect(s.els['ob-step-1'].style.display).toBe('none');
        expect(s.els['ob-step-remind'].style.display).toBe('block');
        expect(s.els['onboarding-remind-options'].innerHTML.match(/<button/g)).toHaveLength(3);
        s.answer(1); // 14시 가입 → 오늘 18, 내일 8, 내일 12
        // 기기 허락 창은 누른 손길 안에서 떠야 한다.
        expect(s.ensure).toHaveBeenCalledTimes(1);
        expect(await asked).toBe(true);
        await flush();
        expect(s.writes).toEqual([
            { choice: '', result: '', at: 'NOW' },
            { choice: 'pick', hour: 8 },
            { result: 'granted', active: true, hour: 8, startDate: '2027-01-01' },
        ]);
        expect(s.toasts).toEqual(['onboarding.remind.saved|onboarding.remind.tomorrow.8']);
    });

    it('허락하지 않으면 알림을 켜지 않고 "알려 드릴게요" 라고 말하지 않는다', async () => {
        const s = setup({ status: 'permission-denied' });
        const asked = s.ask();
        s.answer(0);
        expect(await asked).toBe(true);
        await flush();
        expect(s.writes.at(-1)).toEqual({ result: 'denied' });
        expect(s.toasts).toEqual([]);
    });

    it('저장하지 못했으면 성공이라고 말하지 않는다', async () => {
        const s = setup({ failSave: true });
        s.ask();
        s.answer(0);
        await flush();
        expect(s.toasts).toEqual(['알림 시각을 저장하지 못했어요.']);
    });

    it('알림 없이 가면 허락 창을 띄우지 않는다', async () => {
        const s = setup();
        const asked = s.ask();
        s.answer();
        expect(await asked).toBe(false);
        expect(s.ensure).not.toHaveBeenCalled();
        expect(s.writes.at(-1)).toEqual({ choice: 'skip' });
    });

    it('답을 기다리는 동안 가입 확인이 다시 돌아도 창을 닫지 않고, 답이 끝나면 첫 칸으로 되돌린다', async () => {
        const s = setup();
        s.ask();
        expect(s.asking('u1')).toBe(true);
        const check = fn(CORE, 'async function checkOnboarding()');
        const guard = check.indexOf('if (isAskingFirstRecordReminder(user.uid)) return;');
        // 회원 문서를 읽는 사이에 질문이 뜰 수도 있어, 읽은 뒤에 본다.
        expect(guard).toBeGreaterThan(check.indexOf('getDoc('));
        expect(guard).toBeLessThan(check.indexOf("modal.style.display = 'none'"));
        s.answer();
        expect(s.asking('u1')).toBe(false);
        expect(s.els['ob-step-1'].style.display).toBe('');
        expect(s.els['ob-step-remind'].style.display).toBe('none');
        expect(s.els['onboarding-modal'].setAttribute).toHaveBeenLastCalledWith('aria-labelledby', 'onboarding-title');
    });

    it('다른 계정으로 바뀌면 앞 계정의 질문을 치운다', () => {
        const s = setup();
        s.ask();
        expect(s.asking('u2')).toBe(false);
        expect(s.els['ob-step-1'].style.display).toBe('');
        s.answer(0);
        expect(s.ensure).not.toHaveBeenCalled();
    });

    it('두 번 눌러도 한 번만 묻고 한 번만 답한다', async () => {
        const s = setup();
        const first = s.ask();
        const second = s.ask();
        expect(second).toBe(first);
        s.answer(0);
        s.answer(0);
        expect(s.ensure).toHaveBeenCalledTimes(1);
        expect(s.writes.filter((w) => w.choice === '')).toHaveLength(1);
        expect(await second).toBe(true);
    });

    it('웹이거나 모임 링크로 온 분에게는 묻지 않고 지금처럼 간다', async () => {
        for (const s of [setup({ inPlayApp: false }), setup({ groupLink: true })]) {
            expect(await s.ask()).toBe(false);
            expect(s.writes).toEqual([]);
            expect(s.els['ob-step-1'].style.display).toBeUndefined();
        }
    });

    it('가입 안내를 저장한 다음, 창을 닫기 전에 묻는다', () => {
        const complete = fn(CORE, 'async function completeOnboarding(');
        const saved = complete.indexOf("'onboarding_save_timeout'");
        const cleared = complete.indexOf('clearPendingSignupOnboardingState();');
        const ask = complete.indexOf("openRecord && choice === 'later' && await askFirstRecordReminderTime()");
        const closed = complete.indexOf("document.getElementById('onboarding-modal').style.display = 'none';");
        expect(saved).toBeGreaterThan(-1);
        expect(cleared).toBeGreaterThan(saved);
        expect(ask).toBeGreaterThan(cleared);
        expect(closed).toBeGreaterThan(ask);
        expect(complete).toContain('if (!reminderPicked) showToast(');
    });

    it('화면에 며칠 알리는지, 언제 멈추는지 적는다', () => {
        const step = HTML.slice(HTML.indexOf('id="ob-step-remind"'), HTML.indexOf('id="ob-step-runbickers"'));
        expect(step).toContain('언제 알려 드릴까요?');
        expect(step).toContain('길어도 사흘만 알려 드리고, 첫 기록을 남기면 멈춰요.');
        expect(step).toContain('onclick="answerFirstRecordReminder()"');
        expect(FIRST_RECORD_REMINDER_DAYS).toBe(3);
        expect(CORE).toContain('window.answerFirstRecordReminder = answerFirstRecordReminder;');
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
