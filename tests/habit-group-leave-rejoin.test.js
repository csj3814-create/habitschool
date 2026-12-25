import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const partnerCover = require('../functions/partner-cover.js');
const publicName = require('../functions/public-name.js');
const runningGroup = require('../functions/running-group.js');
const autoCheckin = require('../functions/group-auto-checkin.js');
const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runtime = readFileSync(resolve(ROOT_DIR, 'functions/runtime.js'), 'utf8').replace(/\r\n/g, '\n');
const section = runtime.slice(runtime.indexOf('// EXERCISE HABIT GROUPS'), runtime.indexOf('// SOCIAL CHALLENGES'));

const HOME = 'exercise-home-training';
const GYM = 'exercise-gym-checkin';
const RUNNING = 'exercise-running-club';
const RUNBICKERS = 'exercise-runbickers';
const UID = 'u1';

const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const DAY0 = '2027-01-01';

/**
 * 소모임 서버 코드(가입·나가기·마무리·인증·보상)를 runtime.js 에서 그대로 꺼내 메모리 Firestore 위에서 돌린다.
 * 문자열 검사로는 "나갔다 돌아오기를 되풀이하면 얼마를 받는가" 를 볼 수 없다.
 */
function createServer({ coins = 1000 } = {}) {
    const store = new Map();
    const queue = [];
    let today = DAY0;
    const STAMP = { __stamp: true };
    const DELETE = { __delete: true };
    const clone = (value) => (value === undefined ? undefined : structuredClone(value));
    const mergeInto = (target, data) => {
        for (const [key, value] of Object.entries(data)) {
            if (value?.__delete) delete target[key];
            else if (value?.__inc !== undefined) target[key] = (Number(target[key]) || 0) + value.__inc;
            else if (value && typeof value === 'object' && !Array.isArray(value) && !value.__stamp) {
                target[key] = mergeInto(target[key] && typeof target[key] === 'object' ? target[key] : {}, value);
            } else target[key] = value;
        }
        return target;
    };
    const write = (path, data, options) => {
        const before = clone(store.get(path));
        store.set(path, mergeInto(options?.merge ? clone(before) || {} : {}, data));
        if (/^(habit_group_checkins|daily_logs)\//.test(path)) queue.push([path, before, clone(store.get(path))]);
    };
    const ref = (path) => ({
        path,
        id: path.split('/').pop(),
        get: async () => snapshot(path),
        set: async (data, options) => write(path, data, options),
        update: async (data) => write(path, data, { merge: true }),
        collection: (name) => ({ doc: (id) => ref(`${path}/${name}/${id}`) }),
    });
    const snapshot = (path) => ({ exists: store.has(path), id: path.split('/').pop(), ref: ref(path), data: () => clone(store.get(path)) });
    const query = (name, filters) => ({
        where: (field, _, value) => query(name, [...filters, [field, value]]),
        limit: () => query(name, filters),
        get: async () => {
            const docs = [...store.keys()]
                .filter((path) => path.startsWith(`${name}/`) && path.split('/').length === 2)
                .filter((path) => filters.every(([field, value]) => store.get(path)[field] === value))
                .map(snapshot);
            return { docs, size: docs.length, forEach: (fn) => docs.forEach(fn) };
        },
    });
    const db = {
        doc: ref,
        collection: (name) => query(name, []),
        runTransaction: async (fn) => {
            const writes = [];
            const result = await fn({
                get: async (target) => {
                    if (writes.length) throw new Error('트랜잭션에서 쓰기 뒤에 읽었다');
                    return target.get();
                },
                set: (target, data, options) => writes.push(() => write(target.path, data, options)),
                update: (target, data) => writes.push(() => write(target.path, data, { merge: true })),
            });
            writes.forEach((apply) => apply());
            return result;
        },
    };
    class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
    const env = {
        exports: {}, require, db, HttpsError, console,
        FieldValue: { serverTimestamp: () => STAMP, delete: () => DELETE, increment: (n) => ({ __inc: n }) },
        onCall: (_, handler) => handler,
        onDocumentWritten: (_, handler) => handler,
        admin: { auth: () => ({ getUser: async () => ({ metadata: {} }) }) },
        readMemberToday: async () => today,
        getCurrentKstDateString: () => today,
        addDaysToKstDateString: addDays,
        normalizeEmail: (value) => String(value || ''),
        isBootstrapAdminEmail: () => false,
        ...partnerCover, ...publicName, ...runningGroup, ...autoCheckin,
    };
    new Function(...Object.keys(env), section)(...Object.values(env));

    const drain = async () => {
        while (queue.length) {
            const [path, before, after] = queue.shift();
            const event = { data: { before: { data: () => before, ref: ref(path) }, after: { data: () => after, ref: ref(path) } } };
            if (path.startsWith('habit_group_checkins/')) await env.exports.onHabitGroupCheckinWritten(event);
            else await env.exports.syncRunningGroupCheckin(event);
        }
    };
    const call = async (name, groupId) => {
        const result = await env.exports[name]({ auth: { uid: UID, token: {} }, data: { groupId } });
        await drain();
        return result;
    };
    store.set(`users/${UID}`, { coins });
    const progress = (groupId) => store.get(`exercise_group_reward_progress/${groupId}_${UID}`);
    return {
        day: (n) => { today = addDays(DAY0, n); },
        join: (groupId) => call('joinHabitGroup', groupId),
        leave: (groupId) => call('leaveHabitGroup', groupId),
        coins: () => store.get(`users/${UID}`).coins,
        progress,
        round: (groupId, date) => store.get(`exercise_group_reward_progress/${groupId}_${UID}/rounds/${date}`),
        rewards: () => [...store.values()].filter((doc) => doc.type === 'exercise_group_reward').map((doc) => doc.groupId),
        // 앱에서 그날 달리기 기록을 저장한다(지난 날 다시 저장 포함). 지금 들어 있는 모임에 인증이 따라간다.
        async save(n) {
            const date = addDays(DAY0, n);
            const logPath = `daily_logs/${UID}_${date}`;
            const edit = (store.get(logPath)?.exercise?.edit || 0) + 1;
            write(logPath, {
                userId: UID, date,
                exercise: { edit, cardioList: [{ imageUrl: 'https://x/a.jpg', aiAnalysis: { isExercise: true, exerciseType: '러닝', distanceKm: 3, durationMinutes: 20 } }] },
            }, { merge: true });
            await drain();
            for (const [path, member] of [...store]) {
                if (!path.startsWith('habit_group_members/') || member.active !== true || member.groupId === RUNBICKERS) continue;
                const checkinPath = `habit_group_checkins/${member.groupId}_${date}_${UID}`;
                if (store.get(checkinPath)?.reviewStatus === 'approved') continue;
                write(checkinPath, { groupId: member.groupId, uid: UID, date, reviewStatus: 'pending', countsTowardReward: true }, { merge: true });
                await drain();
            }
        },
    };
}

describe('보상 전에 나갔다 돌아와도 같은 4주로 보상은 한 번 (2026-12-10 운영 전 검토)', () => {
    it('모임 넷을 걸어 두고 지난 기록을 다시 저장해도 보상은 한 번뿐이다', async () => {
        const server = createServer({ coins: 2000 });
        for (const [i, groupId] of [HOME, GYM, RUNNING, RUNBICKERS].entries()) {
            server.day(i);
            await server.join(groupId);
            await server.leave(groupId);
        }
        await server.join(HOME);
        for (let i = 3; i < 17; i += 1) { server.day(i); await server.save(i); }
        expect(server.rewards()).toEqual([HOME]);

        let previous = HOME;
        for (const [i, groupId] of [GYM, RUNNING, RUNBICKERS].entries()) {
            server.day(28 + i);
            await server.leave(previous);
            const joined = await server.join(groupId);
            // 겹치는 바퀴를 이어 하지 않고 새 4주, 새 참가비로 시작한다.
            expect(joined).toMatchObject({ newRound: true, round: 2, entryFeeCharged: true });
            for (let d = 3; d < 17; d += 1) await server.save(d);
            expect(server.progress(groupId)).toMatchObject({ approvedCount: 0, startedDate: addDays(DAY0, 28 + i) });
            previous = groupId;
        }
        expect(server.rewards()).toEqual([HOME]);
    });

    it('기록을 나눠 두 모임을 오가도 겹친 4주에 두 번 받지 못한다', async () => {
        const server = createServer();
        await server.join(HOME);
        for (let i = 0; i < 5; i += 1) { server.day(i); await server.save(i); }
        server.day(5);
        await server.leave(HOME);
        await server.join(GYM);
        for (let i = 5; i < 14; i += 1) { server.day(i); await server.save(i); }
        server.day(14);
        await server.leave(GYM);
        // 보상 없이 돌아온 것은 그대로 이어진다 — 참가비도 다시 받지 않는다.
        expect(await server.join(HOME)).toMatchObject({ newRound: false, entryFeeCharged: false });
        expect(server.progress(HOME).approvedCount).toBe(5);
        for (let i = 14; i < 23; i += 1) { server.day(i); await server.save(i); }
        expect(server.rewards()).toEqual([HOME]);

        server.day(28);
        await server.leave(HOME);
        await server.join(GYM);
        for (let i = 28; i < 33; i += 1) { server.day(i); await server.save(i); }
        expect(server.rewards()).toEqual([HOME]);
        expect(server.progress(GYM)).toMatchObject({ round: 2, approvedCount: 5, rewardStatus: 'in_progress' });
        // 닫힌 바퀴의 기록은 남는다.
        expect(server.round(GYM, addDays(DAY0, 5))).toMatchObject({ round: 1, approvedCount: 9, rewardPaid: false });
    });

    it('보상 받은 모임에 새 바퀴로 먼저 들어가도 겹친 바퀴가 되살아나지 않는다', async () => {
        const server = createServer();
        await server.join(HOME);
        await server.leave(HOME);
        server.day(5);
        await server.join(GYM);
        for (let i = 5; i < 14; i += 1) { server.day(i); await server.save(i); }
        await server.leave(GYM);
        await server.join(HOME);
        for (let i = 5; i < 19; i += 1) { server.day(Math.max(i, 13)); await server.save(i); }
        expect(server.rewards()).toEqual([HOME]);

        // 홈트 새 바퀴가 지난 보상 기록을 덮은 뒤 헬스장으로 돌아간다.
        server.day(28);
        await server.leave(HOME);
        expect(await server.join(HOME)).toMatchObject({ newRound: true, round: 2 });
        expect(server.progress(GYM)).toMatchObject({ rewardStatus: 'expired' });
        expect(server.round(GYM, addDays(DAY0, 5))).toMatchObject({ approvedCount: 9, rewardPaid: false });
        await server.leave(HOME);
        expect(await server.join(GYM)).toMatchObject({ newRound: true, round: 2, entryFeeCharged: true });
        for (let i = 14; i < 33; i += 1) { server.day(Math.max(i, 28)); await server.save(i); }
        expect(server.rewards()).toEqual([HOME]);
    });

    it('시간대를 바꿔 날짜가 하루 되돌아가도 같은 날 끝난 바퀴가 다시 열리지 않는다', async () => {
        const server = createServer();
        await server.join(GYM);
        await server.leave(GYM);
        await server.join(HOME);
        for (let i = 0; i < 14; i += 1) { server.day(i); await server.save(i); }
        server.day(28);
        await server.leave(HOME);
        await server.join(HOME); // 새 바퀴가 홈트의 보상 기록을 덮는다.
        server.day(27); // 서울 → 로스앤젤레스
        await server.leave(HOME);
        expect(await server.join(GYM)).toMatchObject({ newRound: true, entryFeeCharged: true });
        for (let i = 0; i < 28; i += 1) await server.save(i);
        expect(server.rewards()).toEqual([HOME]);
    });

    it('같은 모임에 다시 들어오면 그 4주를 참가비 없이 이어 세고 보상을 한 번 받는다', async () => {
        const server = createServer();
        await server.join(GYM);
        for (let i = 0; i < 5; i += 1) { server.day(i); await server.save(i); }
        await server.leave(GYM);
        server.day(6);
        expect(await server.join(GYM)).toMatchObject({ newRound: false, entryFeeCharged: false });
        expect(server.progress(GYM).approvedCount).toBe(5);
        for (let i = 6; i < 15; i += 1) { server.day(i); await server.save(i); }
        expect(server.rewards()).toEqual([GYM]);
        expect(server.coins()).toBe(1000 - 200 + 500);
    });

    it('보상을 받은 4주가 끝난 뒤 새로 시작한 4주는 다시 보상을 받는다', async () => {
        const server = createServer();
        await server.join(HOME);
        for (let i = 0; i < 14; i += 1) { server.day(i); await server.save(i); }
        await expect(server.leave(HOME)).rejects.toThrow('보상을 받은 4주가');
        server.day(28);
        await server.leave(HOME);
        await server.join(GYM);
        for (let i = 28; i < 42; i += 1) { server.day(i); await server.save(i); }
        expect(server.rewards()).toEqual([HOME, GYM]);
        expect(server.coins()).toBe(1000 - 400 + 1000);
    });
});
