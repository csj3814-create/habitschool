// 해빛 정원 연결 서버(functions/garden-link.js). 약속: 게임 사이트로는 "했는지"만 나간다.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { beforeEach, describe, expect, it } from 'vitest';
import { createFakeFirestore } from './fake-firestore.js';
import { readRepoFile } from './source-helpers.js';

const require = createRequire(import.meta.url);
const {
    GARDEN_CONSENT_VERSION, MAX_MEMBERS, CLASS_TRIES, CODE_TRIES, CODE_TRIES_DOC,
    cleanClassName, doneHabits, seasonFor, handleGardenRequest, startLink, readLinkStatus, removeLink,
} = require('../functions/garden-link.js')._test;

// 한국 시간 2026-12-22 정오
const NOW = Date.parse('2026-12-22T03:00:00Z');
const SECRET_LOG = {
    userId: 'minji',
    awardedPoints: { dietPoints: 30, exercisePoints: 0, mindPoints: 10 },
    diet: { breakfastUrl: 'https://photo' },
    sleepAndMind: { gratitude: '비밀 일기' },
};

let fake;
let db;
const call = (token, action, params = {}, now = NOW) => handleGardenRequest({ db, token, body: { action, ...params }, now });
const start = (uid, now = NOW) => startLink({ db, uid, consentVersion: GARDEN_CONSENT_VERSION, now });
async function link(uid, now = NOW) {
    const { ticket } = await start(uid, now);
    const { body } = await call(null, 'link', { code: ticket }, now);
    return body.token;
}

beforeEach(() => {
    fake = createFakeFirestore({
        'users/minji': { customDisplayName: '민지', email: 'minji@example.com', coins: 900 },
        'users/haru': { customDisplayName: '하루' },
        'daily_logs/minji_2026-12-22': SECRET_LOG,
        'daily_logs/minji_2026-12-20': { awardedPoints: { exercisePoints: 20 } },
        'daily_logs/minji_2026-12-01': { awardedPoints: { exercisePoints: 20 } },
        'daily_logs/haru_2026-12-21': { awarded: { diet: true } },
        'daily_logs/haru_2026-12-22': { awardedPoints: { dietPoints: 0, exercisePoints: 0, mindPoints: 0 } },
    });
    db = fake.db;
});

describe('연결 코드', () => {
    it('동의하지 않았거나 옛 동의면 코드를 만들지 않는다', async () => {
        for (const consentVersion of [undefined, 0, true, '1']) {
            await expect(startLink({ db, uid: 'minji', consentVersion, now: NOW })).rejects.toThrow('동의');
        }
        expect(fake.read('garden_links/minji')).toBeUndefined();
    });

    it('한 번만, 1시간 안에만 열쇠로 바뀐다', async () => {
        const { code } = await start('minji');
        expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
        expect((await call(null, 'link', { code }, NOW + 60 * 60 * 1000)).body).toEqual({ error: 'bad_code' });
        const typed = `${code.slice(0, 3)}-${code.slice(3)}`.toLowerCase();
        expect((await call(null, 'link', { code: typed }, NOW + 59 * 60 * 1000)).status).toBe(200);
        expect((await call(null, 'link', { code })).body).toEqual({ error: 'bad_code' });
        for (const bad of [undefined, '', null, 'ABCDEF', 'ABCDEFGH', 'x'.repeat(32), {}, []]) {
            expect((await call(null, 'link', { code: bad })).body).toEqual({ error: 'bad_code' });
        }
    });

    it('버튼이 싣는 표로도 바뀌고, 하나를 쓰면 표와 코드가 함께 끝난다', async () => {
        for (const [first, second] of [['ticket', 'code'], ['code', 'ticket']]) {
            const made = await start('minji');
            expect(made.ticket).toMatch(/^[\w-]{32}$/);
            expect((await call(null, 'link', { code: made[first] })).status).toBe(200);
            expect((await call(null, 'link', { code: made[second] })).body).toEqual({ error: 'bad_code' });
        }
        const late = await start('minji');
        expect((await call(null, 'link', { code: (await start('haru')).ticket }, NOW + 59 * 60 * 1000)).status).toBe(200);
        expect((await call(null, 'link', { code: late.ticket }, NOW + 60 * 60 * 1000)).body).toEqual({ error: 'bad_code' });
    });

    it('6자리 코드는 모두 합쳐 시도를 세고, 다 써도 버튼은 된다', async () => {
        const { code, ticket } = await start('minji');
        for (let i = 0; i < CODE_TRIES; i += 1) await call(null, 'link', { code: 'ZZZZZ2' });
        expect(await call(null, 'link', { code })).toEqual({ status: 429, body: { error: 'too_many' } });
        expect(fake.read(CODE_TRIES_DOC)).toEqual({ since: NOW, count: CODE_TRIES });
        // 코드는 1시간 살아 있어도 시도 한도는 10분이면 풀린다.
        expect((await call(null, 'link', { code }, NOW + 10 * 60 * 1000 - 1)).status).toBe(429);
        expect((await call(null, 'link', { code: 'ZZZZZ2' }, NOW + 10 * 60 * 1000)).status).toBe(400);
        expect((await call(null, 'link', { code: ticket })).status).toBe(200);
        const later = NOW + 10 * 60 * 1000;
        const again = await start('minji', later);
        expect((await call(null, 'link', { code: again.code }, later)).status).toBe(200);
    });

    it('같은 이메일이면 묻지 않고 잇고, 다르면 표를 남겨 두고 거절한다', async () => {
        const hash = (text) => createHash('sha256').update(text).digest('hex');
        const emails = { minji: 'Minji@Example.com', haru: null };
        const same = (code, emailHash) => handleGardenRequest({
            db, now: NOW, emailOf: async (uid) => emails[uid], body: { action: 'linkSameEmail', code, emailHash },
        });
        const { ticket, code } = await start('minji');
        for (const wrong of [hash('haru@example.com'), 'minji@example.com', '', undefined, null]) {
            expect(await same(ticket, wrong)).toEqual({ status: 409, body: { error: 'other_account' } });
        }
        // 6자리 코드로는 되지 않는다.
        expect((await same(code, hash('minji@example.com'))).body).toEqual({ error: 'bad_code' });
        expect((await same(ticket, hash('minji@example.com'))).body.token).toMatch(/^[\w-]{43}$/);
        expect((await same(ticket, hash('minji@example.com'))).body).toEqual({ error: 'bad_code' });
        // 거절당한 표는 단추로 그대로 쓴다. 이메일이 없는 계정은 늘 단추로 간다.
        const haru = await start('haru');
        for (const guess of [undefined, null, hash(''), hash('null')]) {
            expect((await same(haru.ticket, guess)).body).toEqual({ error: 'other_account' });
        }
        expect((await call(null, 'link', { code: haru.ticket })).status).toBe(200);
    });

    it('같은 코드가 동시에 와도 열쇠는 하나만 산다', async () => {
        const { code } = await start('minji');
        const tokens = (await Promise.all([call(null, 'link', { code }), call(null, 'link', { code })]))
            .map((r) => r.body.token).filter(Boolean);
        const alive = await Promise.all(tokens.map((t) => call(t, 'snapshot')));
        expect(alive.filter((r) => r.status === 200)).toHaveLength(1);
    });

    it('코드도 열쇠도 그대로 저장하지 않는다', async () => {
        const { code, ticket } = await start('minji');
        for (const secret of [code, ticket]) expect(JSON.stringify(fake.read('garden_links/minji'))).not.toContain(secret);
        const { body } = await call(null, 'link', { code });
        expect(JSON.stringify(fake.read('garden_links/minji'))).not.toContain(body.token);
    });

    it('새로 이으면 예전 열쇠는 멈추고 반은 그대로다', async () => {
        const old = await link('minji');
        await call(old, 'createGarden', { name: '햇살반' });
        await start('minji');
        expect((await call(old, 'snapshot')).status).toBe(200);
        const fresh = await link('minji');
        expect((await call(old, 'snapshot')).body).toEqual({ error: 'unlinked' });
        expect((await call(fresh, 'snapshot')).body.garden.name).toBe('햇살반');
    });

    it('끊으면 동의까지 지워지고 열쇠가 멈춘다', async () => {
        const token = await link('minji');
        expect(await readLinkStatus(db, 'minji')).toEqual({ linked: true });
        expect((await call(token, 'unlink')).body).toEqual({ ok: true });
        expect(fake.read('garden_links/minji')).toBeUndefined();
        expect(await call(token, 'snapshot')).toEqual({ status: 401, body: { error: 'unlinked' } });
        expect(await readLinkStatus(db, 'minji')).toEqual({ linked: false });
        await removeLink(db, 'minji');
    });

    it('회원 문서가 없으면(탈퇴·보관) 아무것도 주지 않는다', async () => {
        const token = await link('minji');
        await db.doc('users/minji').delete();
        expect((await call(token, 'snapshot')).status).toBe(401);
    });
});

describe('나가는 것', () => {
    it('날짜별 했는지만 나간다. 이름·uid·점수·내용은 나가지 않는다', async () => {
        const token = await link('minji');
        await call(token, 'createGarden', { name: '햇살반' });
        const { body } = await call(token, 'snapshot');
        expect(Object.keys(body).sort()).toEqual(['days', 'garden', 'season', 'today', 'v']);
        expect(body.today).toBe('2026-12-22');
        // 14일이 지난 12월 1일 기록은 없다.
        expect(body.days).toEqual([
            { date: '2026-12-20', diet: false, exercise: true, mind: false },
            { date: '2026-12-22', diet: true, exercise: false, mind: true },
        ]);
        expect(Object.keys(body.garden).sort()).toEqual(['activeToday', 'goal', 'id', 'inviteCode', 'light', 'memberCount', 'name']);
        // 정원 id 는 무작위 16진수라 우연히 '900' 이 들어갈 수 있다. 모양만 보고 글자 검사에서는 뺀다.
        expect(body.garden.id).toMatch(/^g_[0-9a-f]{18}$/);
        const text = JSON.stringify({ ...body, garden: { ...body.garden, id: '' } });
        for (const secret of ['minji', '민지', 'example.com', 'photo', '비밀', '900', 'Points']) expect(text).not.toContain(secret);
    });

    it('오늘은 회원 시간대로 정한다', async () => {
        await db.doc('users/minji').set({ timeZone: 'America/Los_Angeles' }, { merge: true });
        expect((await call(await link('minji'), 'snapshot')).body.today).toBe('2026-12-21');
    });

    it('점수가 0보다 크거나 옛 true 만 한 것으로 본다', () => {
        expect(doneHabits({ awardedPoints: { dietPoints: 1, exercisePoints: 0 }, exercise: { cardioList: [1] } })).toEqual(['diet']);
        expect(doneHabits({ awarded: { mind: true } })).toEqual(['mind']);
        expect(doneHabits(undefined)).toEqual([]);
    });

    it('워치로 채워진 운동과 잠도 센다. 점수 칸만 읽고 워치 기록은 읽지 않는다', async () => {
        await db.doc('daily_logs/minji_2026-12-21').set({
            awardedPoints: { exercisePoints: 10, mindPoints: 10 },
            exercise: { healthSessions: [{ type: 'run', minutes: 47 }] },
            sleepAndMind: { sleepHours: 7.3, sleepSync: { source: 'health_connect', sleepHours: 7.3 } },
        });
        const { body } = await call(await link('minji'), 'snapshot');
        expect(body.days).toContainEqual({ date: '2026-12-21', diet: false, exercise: true, mind: true });
        expect(JSON.stringify(body)).not.toMatch(/health|sleep|7\.3|47/);
        expect(readRepoFile('functions/garden-link.js')).toContain('fieldMask: ["awardedPoints", "awarded"]');
    });
});

describe('우리 반', () => {
    it('만들고, 초대 코드로 들어오고, 합계에는 이번 시즌 기록만 센다', async () => {
        const minji = await link('minji');
        const made = (await call(minji, 'createGarden', { name: ' 햇살  반 ' })).body.garden;
        expect(made).toMatchObject({ name: '햇살 반', memberCount: 1, activeToday: 1, light: 2, goal: 17 });
        const haru = await link('haru');
        const joined = (await call(haru, 'joinGarden', { inviteCode: made.inviteCode.toLowerCase() })).body.garden;
        // 12월 20일은 지난 시즌이라 빠진다. 하루의 오늘 문서는 점수가 0이라 참여로 세지 않는다.
        expect(joined).toMatchObject({ id: made.id, memberCount: 2, activeToday: 1, light: 3, goal: 34 });
        expect((await call(haru, 'joinGarden', { inviteCode: made.inviteCode })).body).toEqual({ error: 'already_in_garden' });
        expect((await call(haru, 'leaveGarden')).body.garden).toBeNull();
        expect((await call(minji, 'snapshot')).body.garden.memberCount).toBe(1);
    });

    it('연결을 끊은 사람은 반 인원에서도 바로 빠진다', async () => {
        const minji = await link('minji');
        const { inviteCode } = (await call(minji, 'createGarden', { name: '햇살반' })).body.garden;
        const haru = await link('haru');
        await call(haru, 'joinGarden', { inviteCode });
        await removeLink(db, 'haru');
        expect((await call(minji, 'snapshot')).body.garden).toMatchObject({ memberCount: 1, light: 2 });
    });

    it('합계는 1분 동안 다시 쓰고 그 뒤에는 새로 센다', async () => {
        const token = await link('minji');
        await call(token, 'createGarden', { name: '햇살반' });
        await db.doc('daily_logs/minji_2026-12-21').set({ awardedPoints: { dietPoints: 5 } });
        expect((await call(token, 'snapshot', {}, NOW + 30_000)).body.garden.light).toBe(2);
        expect((await call(token, 'snapshot', {}, NOW + 61_000)).body.garden.light).toBe(3);
    });

    it(`${MAX_MEMBERS}명이 차면 더 받지 않는다`, async () => {
        const minji = await link('minji');
        const { id, inviteCode } = (await call(minji, 'createGarden', { name: '햇살반' })).body.garden;
        for (let i = 1; i < MAX_MEMBERS; i += 1) await db.doc(`garden_links/m${i}`).set({ gardenId: id });
        expect((await call(await link('haru'), 'joinGarden', { inviteCode })).body).toEqual({ error: 'garden_full' });
    });

    it('초대 코드를 찍어 맞히지 못하게 시도를 센다', async () => {
        const token = await link('haru');
        for (let i = 0; i < CLASS_TRIES; i += 1) {
            expect((await call(token, 'joinGarden', { inviteCode: 'ZZZZZ2' })).body).toEqual({ error: 'no_such_garden' });
        }
        expect((await call(token, 'joinGarden', { inviteCode: 'ZZZZZ2' })).status).toBe(429);
        expect((await call(token, 'joinGarden', { inviteCode: 'ZZZZZ2' }, NOW + 60 * 60 * 1000)).status).toBe(404);
        expect((await call(token, 'joinGarden', {}, NOW + 60 * 60 * 1000)).status).toBe(404);
    });

    it('반 이름', () => {
        expect(cleanClassName('가')).toBeNull();
        expect(cleanClassName('가'.repeat(13))).toBeNull();
        expect(cleanClassName('<b>반</b>')).toBeNull();
        expect(cleanClassName('반\u200b반')).toBeNull();
        expect(cleanClassName('🌸🌸')).toBe('🌸🌸');
        expect(cleanClassName(undefined)).toBeNull();
    });

    it('시즌은 14일씩 이어지고 이름은 계절을 따른다', () => {
        expect(seasonFor('2026-12-21')).toMatchObject({ id: 's1', dayIndex: 1, name: '겨울 해빛 정원' });
        expect(seasonFor('2027-01-03')).toMatchObject({ id: 's1', dayIndex: 14 });
        expect(seasonFor('2027-01-04')).toMatchObject({ id: 's2', dayIndex: 1, start: '2027-01-04' });
        expect(seasonFor('2027-04-20').name).toBe('봄맞이 해빛 정원');
        expect(seasonFor('2027-07-20').name).toBe('여름 해빛 정원');
    });
});

describe('열려 있지 않은 것', () => {
    it('열쇠가 없거나 틀리면, 모르는 일을 시키면 거절한다', async () => {
        expect((await call(null, 'snapshot')).status).toBe(401);
        expect((await call('x'.repeat(43), 'snapshot')).status).toBe(401);
        expect((await call(await link('minji'), 'record')).status).toBe(400);
        expect((await handleGardenRequest({ db, body: null, token: null })).status).toBe(401);
    });

    it('클라이언트 규칙이 없고, 탈퇴하면 지우고, 배포 목록에 있다', () => {
        expect(readRepoFile('firestore.rules')).not.toContain('garden_');
        const deletion = readRepoFile('functions/account-deletion.js');
        expect(deletion.split('const OWNED_DOCS_BY_UID = Object.freeze([')[1].split(']);')[0]).toContain('"garden_links"');
        const index = readRepoFile('functions/index.js');
        for (const name of ['gardenApi', 'getGardenLink', 'startGardenLink', 'endGardenLink']) {
            expect(index.split(name).length - 1, name).toBeGreaterThanOrEqual(3);
        }
    });
});
