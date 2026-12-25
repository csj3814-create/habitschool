// 다른 회원에게 보이는 이름(functions/public-name.js, js/security.js cleanPublicName).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { cleanPublicName as cleanOnScreen } from '../js/security.js';
import { getFriendshipName } from '../js/friendship-utils.js';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');
const require = createRequire(resolve(ROOT_DIR, 'functions/package.json'));
const { cleanPublicName, resolvePublicName } = require('./public-name.js');
const { buildGalleryPostFromDailyLog, syncGalleryPostFromDailyLog } = require('./gallery-posts.js');
const { addGalleryCommentHandler } = require('./gallery-comments.js');
const { buildGalleryCommentPushPayload } = require('./gallery-comment-push.js');
const { decideChatbotFriendPush } = require('./chatbot-friend-push.js');

const ADDRESS = 'someone.long-name@example.com';

const slice = (source, from, to) => {
    const start = source.indexOf(from);
    expect(start, from).toBeGreaterThanOrEqual(0);
    return source.slice(start, source.indexOf(to, start));
};

describe('이름 판정', () => {
    const cases = [
        [ADDRESS, ''], [` ${ADDRESS} `, ''], [`나는 ${ADDRESS}`, ''], ['a＠b.kr', ''],
        ['달려라하니', '달려라하니'], [' 하루 ', '하루'], ['@haru', '@haru'], ['하루@서울', '하루@서울'], ['J. Kim', 'J. Kim'],
        ['', ''], [null, ''], [undefined, ''], [7, ''],
    ];
    it.each(cases)('화면과 서버가 같다: %s', (value, expected) => {
        expect(cleanPublicName(value)).toBe(expected);
        expect(cleanOnScreen(value)).toBe(expected);
    });
    it('직접 정한 이름, 구글 이름, 대신할 말 순서로 고른다', () => {
        expect(resolvePublicName({ customDisplayName: '하루', displayName: ADDRESS }, '회원')).toBe('하루');
        expect(resolvePublicName({ customDisplayName: ADDRESS, displayName: '민지' }, '회원')).toBe('민지');
        expect(resolvePublicName({ displayName: ADDRESS }, '회원')).toBe('회원');
        expect(resolvePublicName(null)).toBe('');
    });
});

describe('서버', () => {
    const log = (userName) => ({
        userId: 'u1', userName, date: '2026-12-26',
        shareSettings: {}, sleepAndMind: { meditationDone: true }, awardedPoints: {},
    });

    it('옛 앱이 저장한 기록이어도 갤러리 글에는 싣지 않는다', () => {
        const build = (userName) => buildGalleryPostFromDailyLog({ logId: 'u1_2026-12-26', dailyLog: log(userName) });
        expect(build('하루').userName).toBe('하루');
        expect(build(ADDRESS).userName).toBe('');
    });

    it('회원이 정한 이름이 있으면 그 이름으로 채운다', async () => {
        const written = {};
        const docs = {
            'daily_logs/u1_2026-12-26': log(ADDRESS),
            'users/u1': { displayName: ADDRESS, customDisplayName: '하루' },
        };
        const doc = (path) => ({
            path,
            get: async () => ({ exists: path in docs, data: () => docs[path] }),
            set: async (data) => { written[path] = data; },
            delete: async () => {},
        });
        const db = { doc, collection: (name) => ({ doc: (id) => doc(`${name}/${id}`) }) };
        await syncGalleryPostFromDailyLog({ db, FieldValue: { serverTimestamp: () => 'now' }, logId: 'u1_2026-12-26' });
        expect(written['gallery_posts/u1_2026-12-26'].userName).toBe('하루');
    });

    it('댓글과 답글 대상, 알림에도 싣지 않는다', async () => {
        const sets = [];
        let update;
        const docs = {
            'users/u1': { displayName: ADDRESS },
            'gallery_posts/p1': { userId: 'owner', comments: [{ id: 'c1', userId: 'u2', userName: ADDRESS, text: '좋아요' }] },
        };
        const doc = (path) => ({ path, get: async () => ({ exists: path in docs, data: () => docs[path] }) });
        const db = {
            doc,
            collection: (name) => ({ doc: () => doc(`${name}/new`) }),
            runTransaction: (fn) => fn({
                get: (ref) => ref.get(),
                set: (ref, data) => sets.push([ref.path, data]),
                create: () => {},
                update: (_ref, data) => { update = data; },
            }),
        };
        const { comment } = await addGalleryCommentHandler(
            { auth: { uid: 'u1' }, data: { postId: 'p1', text: '오늘도 멋져요', replyToCommentId: 'c1' } }, { db });
        expect(comment.userName).toBe('회원');
        expect(comment.replyTo.userName).toBe('');
        expect(update).toBeTruthy();
        const notices = sets.filter(([path]) => path === 'notifications/new').map(([, data]) => data.fromUserName);
        expect(notices).toEqual(['회원', '회원']);
    });

    it('푸시 글에도 싣지 않는다', () => {
        const push = buildGalleryCommentPushPayload('ko', { type: 'gallery_comment', fromUserName: ADDRESS, preview: '굿' }, () => '/');
        expect(push.title).toBe('💬 회원님이 댓글을 남겼어요');
        const decision = decideChatbotFriendPush({
            notification: { source: 'chatbot', type: 'friend_request', postOwnerId: 'me' },
            friendship: { status: 'pending', pendingForUid: 'me', users: ['me', 'u1'], userNames: { u1: ADDRESS } },
        });
        expect(decision).toEqual({ send: true, reason: '', friendName: '' });
    });

    it('친구·초대·소모임 이름 함수', () => {
        const runtime = read('functions/runtime.js');
        const sandbox = { cleanPublicName, resolvePublicName };
        vm.runInNewContext(`${slice(runtime, 'function getUserLabel(', 'function getEffectiveWalletAddress(')}
            ${slice(runtime, 'function getHabitGroupDisplayName(', 'function getHabitGroupPhotoUrl(')}
            this.label = getUserLabel; this.group = getHabitGroupDisplayName;`, sandbox);
        expect(sandbox.label({ displayName: ADDRESS }, ADDRESS)).toBe('회원');
        expect(sandbox.label({ displayName: ADDRESS }, '친구')).toBe('친구');
        expect(sandbox.label({ displayName: ADDRESS }, '')).toBe('');
        expect(sandbox.label({ customDisplayName: '하루' }, '친구')).toBe('하루');
        expect(sandbox.group({ data: { displayName: ADDRESS }, auth: { token: { name: ADDRESS, email: ADDRESS } } })).toBe('회원');
        expect(sandbox.group({ data: { displayName: '하루' } })).toBe('하루');
    });

    it('기록의 이름을 판정 없이 순위에 쓰지 않는다', () => {
        const runtime = read('functions/runtime.js');
        expect(runtime).not.toMatch(/stat\.name = log\.userName|touch\([^)]*log\.userName/);
    });
});

describe('화면', () => {
    it('친구 목록은 예전에 저장된 값도 거른다', () => {
        const friendship = { users: ['me', 'u1'], userNames: { u1: ADDRESS }, requesterUid: 'u1', requesterName: ADDRESS };
        expect(getFriendshipName(friendship, 'me')).toBe('친구');
        expect(getFriendshipName({ ...friendship, userNames: { u1: '하루' } }, 'me')).toBe('하루');
    });

    it('이름을 고르고 저장하는 자리가 모두 판정을 지난다', () => {
        const auth = read('js/auth.js');
        expect(auth).not.toMatch(/displayName: user\.displayName/);
        expect(auth).not.toMatch(/_userDisplayName = user\?\.displayName/);
        const app = read('js/app-core.js');
        const sandbox = {
            cleanPublicName: cleanOnScreen,
            window: { _userDisplayName: ADDRESS },
            auth: { currentUser: { displayName: ADDRESS } },
        };
        vm.runInNewContext(`${slice(app, 'function getUserDisplayName()', 'async function changeDisplayName()')} this.name = getUserDisplayName;`, sandbox);
        expect(sandbox.name()).toBe('사용자');
        sandbox.window._userDisplayName = '하루';
        expect(sandbox.name()).toBe('하루');
    });

    it('닉네임으로는 받지 않고 이유를 알려 준다', async () => {
        const app = read('js/app-core.js');
        const toasts = [];
        const saved = [];
        const input = { value: 'a@b.kr' };
        const sandbox = {
            cleanPublicName: cleanOnScreen,
            window: {}, auth: { currentUser: { uid: 'u1' } },
            document: { getElementById: (id) => (id === 'profile-nickname' ? input : null) },
            showToast: (m) => toasts.push(m), t: (key) => key,
            doc: () => ({}), db: {}, setDoc: async (...args) => { saved.push(args); }, sanitizeText: (s) => s,
            console: { error: () => {} },
        };
        vm.runInNewContext(`${slice(app, 'function getUserDisplayName()', '// -----')} this.change = changeDisplayName;`, sandbox);
        await sandbox.change();
        expect(toasts).toEqual(['profile.nickname.email']);
        expect(saved).toHaveLength(0);
        for (const file of ['js/i18n-ko.js', 'js/i18n-en.js']) expect(read(file)).toContain("'profile.nickname.email'");
    });
});
