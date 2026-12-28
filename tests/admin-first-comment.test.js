import { describe, expect, it } from 'vitest';
import firstCommentModule from '../functions/admin-first-comment.js';
import { readRepoFile } from './source-helpers.js';

// 2026-12-18: 첫 기록에 다른 회원 댓글을 받은 새 회원 7명이 모두 다시 왔다.
// 대표가 새 회원 첫 글에 직접 댓글을 달 수 있게 관제탑에 대상 목록을 둔다.

const { summarizeFirstPost, buildFirstRecordCommentQueue, buildFirstRecordWelcomeText } = firstCommentModule;
const TODAY = '2026-12-18';
const post = (overrides = {}) => ({ commentedByOthers: false, firstOtherCommentDate: '', kinds: ['식단'], thumbUrl: 't.jpg', ...overrides });

describe('summarizeFirstPost', () => {
    it('counts only comments by someone other than the owner', () => {
        const own = summarizeFirstPost({ userId: 'u', comments: [{ userId: 'u', timestamp: 1 }] });
        expect(own.commentedByOthers).toBe(false);
        const other = summarizeFirstPost({
            userId: 'u',
            comments: [{ userId: 'x', timestamp: Date.parse('2026-12-17T16:30:00Z') }],
        });
        expect(other.commentedByOthers).toBe(true);
        // 16:30 UTC = 다음 날 01:30 KST
        expect(other.firstOtherCommentDate).toBe('2026-12-18');
    });

    it('picks the record kinds and a thumbnail, diet first', () => {
        const summary = summarizeFirstPost({
            userId: 'u',
            diet: { lunchUrl: 'l.jpg', lunchThumbUrl: 'l_t.jpg' },
            exercise: { cardioList: [{ imageUrl: 'c.jpg' }] },
            sleepAndMind: { gratitude: '고마워' },
        });
        expect(summary.kinds).toEqual(['식단', '운동', '마음']);
        expect(summary.thumbUrl).toBe('l_t.jpg');
        // 관제탑에서 보고 댓글을 쓸 수 있게 사진(작은 그림·원본)과 감사 한 줄을 넘긴다.
        expect(summary.photos).toEqual([{ thumb: 'l_t.jpg', full: 'l.jpg' }, { thumb: 'c.jpg', full: 'c.jpg' }]);
        expect(summary.gratitude).toBe('고마워');
    });

    it('keeps at most four photos', () => {
        const diet = Object.fromEntries(['breakfast', 'lunch', 'dinner', 'snack', 'meal5'].map((slot) => [`${slot}Url`, `${slot}.jpg`]));
        expect(summarizeFirstPost({ userId: 'u', diet }).photos).toHaveLength(4);
    });

    it('falls back to an exercise or sleep picture when there is no meal', () => {
        expect(summarizeFirstPost({ userId: 'u', exercise: { cardioList: [{ imageUrl: 'c.jpg' }] } }).thumbUrl).toBe('c.jpg');
        expect(summarizeFirstPost({ userId: 'u', sleepAndMind: { sleepImageUrl: 's.jpg' } }).kinds).toEqual(['수면']);
    });
});

describe('buildFirstRecordCommentQueue', () => {
    it('lists new members whose first record was within the last three days and has no comment', () => {
        const users = [
            { uid: 'today', createdDate: '2026-12-18', name: '오늘' },
            { uid: 'yday', createdDate: '2026-12-15', name: '어제' },
            { uid: 'twoago', createdDate: '2026-12-10', name: '그제' },
            { uid: 'old', createdDate: '2026-12-10', name: '사흘전' },
            { uid: 'done', createdDate: '2026-12-17', name: '댓글받음' },
            { uid: 'nopost', createdDate: '2026-12-17', name: '글없음' },
            { uid: 'none', createdDate: '2026-12-17', name: '기록없음' },
        ];
        const logDatesByUid = {
            today: ['2026-12-18'],
            yday: ['2026-12-17', '2026-12-18'],
            twoago: ['2026-12-16'],
            old: ['2026-12-15'],
            done: ['2026-12-17'],
            nopost: ['2026-12-18'],
        };
        const posts = {
            'today_2026-12-18': post(),
            'yday_2026-12-17': post({ kinds: ['운동'] }),
            'twoago_2026-12-16': post(),
            'old_2026-12-15': post(),
            'done_2026-12-17': post({ commentedByOthers: true, firstOtherCommentDate: '2026-12-17' }),
        };
        const { queue } = buildFirstRecordCommentQueue({ todayStr: TODAY, users, logDatesByUid, posts });
        // 오래된 첫 기록이 먼저 — 더 급하다.
        expect(queue.map((row) => row.uid)).toEqual(['twoago', 'yday', 'today']);
        expect(queue[1]).toMatchObject({ name: '어제', firstDate: '2026-12-17', postId: 'yday_2026-12-17', kinds: ['운동'], recordedDays: 2 });
    });

    // 2026-12-28: 자정 넘어 가입한 분이 어제저녁 사진으로 첫 기록을 남기면 기록 날짜가 가입일보다 하루 앞선다.
    it('counts a record dated the day before signup as the first record', () => {
        const users = [{ uid: 'mid', createdDate: '2026-12-18', name: '자정' }];
        const { queue, summary } = buildFirstRecordCommentQueue({
            todayStr: TODAY, users, logDatesByUid: { mid: ['2026-12-17'] }, posts: { 'mid_2026-12-17': post() }
        });
        expect(queue.map((row) => row.postId)).toEqual(['mid_2026-12-17']);
        expect(summary.firstRecorders).toBe(1);
        const runtime = readRepoFile('functions/runtime.js');
        expect(runtime).toContain('d >= firstRecordFromDate(u.createdDate)');
        const growth = readRepoFile('functions/admin-growth.js');
        expect(growth).toContain('hasLogBetween(u.uid, firstRecordFromDate(u.createdDate), todayStr)');
    });

    it('ignores records from before signup and members who joined more than 14 days ago', () => {
        const users = [
            { uid: 'a', createdDate: '2026-12-04', name: '' },
            { uid: 'b', createdDate: '2026-12-05', name: '' },
        ];
        const logDatesByUid = { a: ['2026-12-18'], b: ['2026-12-01', '2026-12-18'] };
        const posts = { 'a_2026-12-18': post(), 'b_2026-12-18': post() };
        const { queue } = buildFirstRecordCommentQueue({ todayStr: TODAY, users, logDatesByUid, posts });
        expect(queue.map((row) => row.uid)).toEqual(['b']);
    });

    it('compares 3-day return for members commented by the next day against the rest', () => {
        const users = ['c1', 'c2', 'late', 'n1', 'n2', 'recent'].map((uid) => ({ uid, createdDate: '2026-12-08', name: uid }));
        const logDatesByUid = {
            c1: ['2026-12-10', '2026-12-12'],
            c2: ['2026-12-10'],
            late: ['2026-12-10', '2026-12-11'],
            n1: ['2026-12-10', '2026-12-14'], // 4일 뒤 — 3일 창 밖
            n2: ['2026-12-10'],
            recent: ['2026-12-16'], // 3일을 다 못 봤다
        };
        const posts = {
            'c1_2026-12-10': post({ commentedByOthers: true, firstOtherCommentDate: '2026-12-11' }),
            'c2_2026-12-10': post({ commentedByOthers: true, firstOtherCommentDate: '2026-12-10' }),
            'late_2026-12-10': post({ commentedByOthers: true, firstOtherCommentDate: '2026-12-13' }),
            'n1_2026-12-10': post(),
            'n2_2026-12-10': post(),
            'recent_2026-12-16': post(),
        };
        const { summary } = buildFirstRecordCommentQueue({ todayStr: TODAY, users, logDatesByUid, posts });
        expect(summary.returnCommented).toEqual({ people: 2, back: 1, rate: 50 });
        // 늦게 받은 댓글(late)은 "못 받음" 에 든다.
        expect(summary.returnNotCommented).toEqual({ people: 3, back: 1, rate: 33 });
        expect(summary).toMatchObject({ firstRecorders: 6, withPost: 6, commented: 3, commentedRate: 50 });
    });
});

describe('첫 기록 환영 댓글', () => {
    it('uses the owner sentence, dropping "식사" when the first record has no meal', () => {
        expect(buildFirstRecordWelcomeText(['식단', '운동'])).toBe('첫 식사 기록을 남겨주셨네요 ^^ 환영합니다. 해빛스쿨에서 함께 건강 습관 만들어 봅시다!');
        expect(buildFirstRecordWelcomeText(['수면'])).toBe('첫 기록을 남겨주셨네요 ^^ 환영합니다. 해빛스쿨에서 함께 건강 습관 만들어 봅시다!');
    });

    it('runs in the daytime only, once per member, through the app comment path', () => {
        const runtime = readRepoFile('functions/runtime.js');
        const fn = runtime.split('exports.welcomeFirstRecords = onSchedule(')[1].split('\n);')[0];
        // 밤(22~8시)에는 댓글 알림이 가지 않는다.
        expect(fn).toContain('schedule: "0 8,12,16,20 * * *"');
        expect(fn).toContain('timeZone: "Asia/Seoul"');
        expect(fn).toContain('meta/firstRecordWelcome');
        expect(fn).toMatch(/first_record_welcome\/\$\{row\.uid\}[\s\S]*markerRef\.create\(/);
        expect(fn).toContain('addGalleryCommentHandler({ auth: { uid: authorUid }');
        expect(readRepoFile('functions/gallery-comments.js')).toContain('exports.addGalleryCommentHandler = addGalleryCommentHandler;');
    });
});

describe('관제탑 연결', () => {
    it('runtime exposes the admin-only callable and admin.html renders the list', () => {
        const runtime = readRepoFile('functions/runtime.js');
        expect(runtime).toMatch(/exports\.getAdminFirstRecordComments = onCall\([\s\S]{0,200}assertAdminRequest\(request\)/);
        const admin = readRepoFile('admin.html');
        expect(admin).toContain("httpsCallable(fns, 'getAdminFirstRecordComments')");
        expect(admin).toContain('id="first-comment-list"');
    });
});
