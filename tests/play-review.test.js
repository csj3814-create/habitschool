import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    IN_APP_REVIEW_URL,
    PLAY_STORE_INTENT_URL,
    askPlayReviewAfterSave,
    canOpenNativeUrl,
    decidePlayReviewPrompt,
    highestReachedStreakMilestone,
    isQuietForPlayReview,
    recordPlayReviewAsked,
} from '../js/play-review.js';
import { readRawRepoFile, readRepoFile } from './source-helpers.js';

const BASE = { milestoneId: 'streak7', nativeSource: 'android-shell', nativeVersion: '22', state: {}, today: '2026-10-30' };

describe('플레이 앱 평점 부탁', () => {
    it('1.0.12(15) 이상 셸은 앱 안 별점 창, 그 전 셸은 스토어 카드', () => {
        expect(decidePlayReviewPrompt(BASE)).toBe('in-app');
        expect(decidePlayReviewPrompt({ ...BASE, nativeVersion: '15' })).toBe('in-app');
        expect(decidePlayReviewPrompt({ ...BASE, nativeVersion: '14' })).toBe('store-card');
        expect(decidePlayReviewPrompt({ ...BASE, nativeVersion: '' })).toBe('store-card');
    });

    // 2026-12-16 v647: 누르지 않은 때에 앱 주소를 부르자 크롬이 앱 화면을 닫아 앱이 꺼졌다.
    it('앱 주소는 방금 누른 것이 아직 유효할 때만 부른다', () => {
        const ok = { tapAt: 10000, now: 11000, activation: { isActive: true }, doc: { hasFocus: () => true } };
        expect(canOpenNativeUrl(ok)).toBe(true);
        expect(canOpenNativeUrl({ ...ok, now: 14001 })).toBe(false);
        expect(canOpenNativeUrl({ ...ok, now: 10500 })).toBe(false);
        expect(canOpenNativeUrl({ ...ok, activation: { isActive: false } })).toBe(false);
        expect(canOpenNativeUrl({ ...ok, activation: undefined, doc: { hasFocus: () => true } })).toBe(false);
        expect(canOpenNativeUrl({ ...ok, doc: { hasFocus: () => false } })).toBe(false);
        const code = readRawRepoFile('js/play-review.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        expect(code.match(/location/g)).toHaveLength(2);
        expect(code).toContain("(how === 'in-app' && !canOpen())) continue;");
        expect(code.indexOf('!canOpen()')).toBeLessThan(code.indexOf('window.location.href = IN_APP_REVIEW_URL'));
    });

    it('셸 밖(웹·아이폰)과 연속 기록이 아닌 보상에서는 띄우지 않는다', () => {
        expect(decidePlayReviewPrompt({ ...BASE, nativeSource: '' })).toBeNull();
        expect(decidePlayReviewPrompt({ ...BASE, milestoneId: 'streak1' })).toBeNull();
        expect(decidePlayReviewPrompt({ ...BASE, milestoneId: 'streak60' })).toBeNull();
        expect(decidePlayReviewPrompt({ ...BASE, milestoneId: 'diet7' })).toBeNull();
        ['streak3', 'streak7', 'streak14', 'streak30'].forEach((milestoneId) => {
            expect(decidePlayReviewPrompt({ ...BASE, milestoneId })).toBe('in-app');
        });
    });

    it('반응하지 않으면 다음 연속 기록 보상 때 다시, 스토어로 갔으면 그만', () => {
        const after3 = recordPlayReviewAsked({}, 'streak3', '2026-10-27');
        expect(after3).toEqual({ asked: { streak3: '2026-10-27' }, lastAskedDate: '2026-10-27' });
        // 같은 보상으로는 한 번만
        expect(decidePlayReviewPrompt({ ...BASE, milestoneId: 'streak3', state: after3 })).toBeNull();
        // 넘겼으면 7일 보상 때 다시
        expect(decidePlayReviewPrompt({ ...BASE, state: after3 })).toBe('in-app');
        // 카드에서 스토어로 갔으면 카드는 더 묻지 않는다. 앱 안 창은 이미 남긴 사람을 구글이 걸러 준다.
        const went = { ...BASE, state: { ...after3, wentToStore: true } };
        expect(decidePlayReviewPrompt({ ...went, nativeVersion: '14' })).toBeNull();
        expect(decidePlayReviewPrompt(went)).toBe('in-app');
    });

    it('밀린 보상을 한꺼번에 받아도 하루에 한 번만 부탁한다', () => {
        const sameDay = recordPlayReviewAsked({}, 'streak3', '2026-10-30');
        expect(decidePlayReviewPrompt({ ...BASE, state: sameDay })).toBeNull();
        expect(decidePlayReviewPrompt({ ...BASE, state: sameDay, today: '2026-10-31' })).toBe('in-app');
    });

    it('높은 단계로 부탁했으면 아래 단계 보상을 받을 때 다시 묻지 않는다', () => {
        const after14 = recordPlayReviewAsked({ asked: { streak3: '2026-10-01' } }, 'streak14', '2026-10-30');
        expect(after14.asked).toEqual({ streak3: '2026-10-01', streak7: '2026-10-30', streak14: '2026-10-30' });
        const later = { ...BASE, state: after14, today: '2026-11-02' };
        expect(decidePlayReviewPrompt({ ...later, milestoneId: 'streak7' })).toBeNull();
        expect(decidePlayReviewPrompt({ ...later, milestoneId: 'streak30' })).toBe('in-app');
    });

    it('달성한 연속 기록 가운데 가장 높은 단계로 부탁한다', () => {
        const done = { achieved: true };
        expect(highestReachedStreakMilestone({})).toBeNull();
        expect(highestReachedStreakMilestone(null)).toBeNull();
        expect(highestReachedStreakMilestone({ streak1: done, diet7: done })).toBeNull();
        expect(highestReachedStreakMilestone({ streak1: done, streak3: done, streak7: { achieved: false } })).toBe('streak3');
        expect(highestReachedStreakMilestone({ streak3: done, streak7: done, streak14: done, streak30: done, streak60: done })).toBe('streak30');
    });

    it('스토어 주소', () => {
        expect(PLAY_STORE_INTENT_URL).toContain('scheme=market;package=com.android.vending');
        expect(PLAY_STORE_INTENT_URL).toContain('S.browser_fallback_url=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dcom.habitschool.app');
    });

    it('저장이 끝난 자리에서만 부르고, 띄웠으면 공유 권유는 미룬다', () => {
        const core = readRawRepoFile('js/app-core.js').replace(/\r\n/g, '\n');
        expect(core.match(/askPlayReviewAfterSave\(\{/g)).toHaveLength(1);
        const at = core.indexOf('askPlayReviewAfterSave({');
        const around = core.slice(at - 200, at + 1500);
        expect(around).toContain('if (uploadFailures.length === 0) {');
        expect(around).toContain("getVisibleTabName() !== 'gallery' && isQuietForPlayReview()");
        expect(around).toMatch(/if \(reviewAsked\) return;\s*const shareShown = maybeShowShareAfterSave\(/);
        expect(around).toContain('nativeVersion: getRememberedNativeAppVersion()');
        expect(readRepoFile('sw.js')).toContain("'./js/play-review.js?v=");
    });

    it('카드 문구에 보상 얘기가 없다 (플레이 정책)', () => {
        for (const file of ['js/i18n-ko.js', 'js/i18n-en.js']) {
            const lines = readRawRepoFile(file).split('\n').filter((line) => line.includes("'playReview."));
            expect(lines).toHaveLength(4);
            lines.forEach((line) => expect(line).not.toMatch(/P\b|포인트|point|reward|보상/i));
        }
    });

    it('셸 1.0.12 에 평점 창 주소가 있다', () => {
        const manifest = readRepoFile('android/app/src/main/AndroidManifest.xml');
        const entry = readRepoFile('android/app/src/main/java/com/habitschool/app/NativeEntryActivity.kt');
        const gradle = readRepoFile('android/app/build.gradle.kts');
        expect(manifest).toContain('android:host="review"');
        expect(manifest).toContain('android:name=".ReviewActivity"');
        expect(entry).toContain('data.host == "review"');
        // 평점 창이 들어간 15 이상이면 된다 (1.0.13 = 16).
        expect(Number(gradle.match(/versionCode = (\d+)/)[1])).toBeGreaterThanOrEqual(15);
        expect(gradle).toContain('com.google.android.play:review-ktx');
    });
});

describe('저장한 뒤에 부탁하기', () => {
    const milestones = { streak1: { achieved: true }, streak3: { achieved: true }, streak7: { achieved: true } };
    const always = () => true;
    const ARGS = { uid: 'u1', getMilestones: () => milestones, nativeSource: 'android-shell', nativeVersion: '22', isQuiet: always, canOpen: always };
    const OLD_SHELL = { nativeVersion: '14' };
    let store;
    let location;
    let cards;

    beforeEach(() => {
        vi.useFakeTimers({ now: new Date('2026-12-16T03:00:00Z') });
        store = new Map();
        location = { href: '' };
        vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
        vi.stubGlobal('window', { location });
        cards = [];
        const element = () => ({
            children: [], listeners: {},
            setAttribute() {}, focus() {},
            addEventListener(type, fn) { this.listeners[type] = fn; },
            append(...nodes) { this.children.push(...nodes); },
            remove() { cards = cards.filter((card) => card !== this); },
        });
        vi.stubGlobal('document', {
            querySelector: () => cards[0] || null,
            createElement: element,
            body: { appendChild: (card) => cards.push(card) },
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const run = async (args, ms = 70000) => {
        const pending = askPlayReviewAfterSave({ ...ARGS, ...args });
        await vi.advanceTimersByTimeAsync(ms);
        return pending;
    };
    const saved = () => JSON.parse(store.get('habitschoolPlayReviewSheet:u1') || 'null');

    it('방금 누른 것이 유효하면 저장 직후 1초 안에 별점 창을 부르고, 한 번만 부탁한다', async () => {
        expect(await run({}, 1000)).toBe('in-app');
        expect(location.href).toBe(IN_APP_REVIEW_URL);
        expect(cards).toHaveLength(0);
        expect(saved()).toEqual({ asked: { streak3: '2026-12-16', streak7: '2026-12-16' }, lastAskedDate: '2026-12-16' });

        location.href = '';
        vi.setSystemTime(new Date('2026-12-20T03:00:00Z'));
        expect(await run({})).toBeNull();
        expect(location.href).toBe('');
    });

    it('저장이 오래 걸렸으면 부르지 않고 다음 누름을 기다린다. 1분 안에 없으면 다음 저장으로 미룬다', async () => {
        expect(await run({ canOpen: () => false })).toBeNull();
        expect(location.href).toBe('');
        expect(saved()).toBeNull();
        let checks = 0;
        expect(await run({ canOpen: () => { checks += 1; return checks >= 20; } })).toBe('in-app');
        expect(checks).toBe(20);
    });

    it('다른 창이 떠 있으면 닫힐 때까지 부르지 않는다', async () => {
        let checks = 0;
        expect(await run({ isQuiet: () => { checks += 1; return checks >= 3; } })).toBe('in-app');
        expect(checks).toBe(3);
        expect(await run({ uid: 'u2', isQuiet: () => false })).toBeNull();
    });

    it('이번 저장으로 달성한 단계는 정산 뒤에 들어와도 알아본다', async () => {
        let reads = 0;
        expect(await run({ getMilestones: () => { reads += 1; return reads >= 10 ? milestones : null; } })).toBe('in-app');
    });

    it('연달아 저장해도 한 번만 부른다', async () => {
        const first = askPlayReviewAfterSave({ ...ARGS });
        const second = askPlayReviewAfterSave({ ...ARGS });
        await vi.advanceTimersByTimeAsync(2000);
        expect([await first, await second]).toEqual([null, 'in-app']);
    });

    it('옛 셸: 카드를 띄우고, 평가하기를 누르면 스토어로 간다. 다음 단계에서 다시 묻지 않는다', async () => {
        expect(await run({ ...OLD_SHELL, canOpen: () => false })).toBe('store-card');
        expect(location.href).toBe('');
        const [, openButton] = cards[0].children[2].children;
        openButton.listeners.click();
        expect(location.href).toBe(PLAY_STORE_INTENT_URL);
        expect(cards).toHaveLength(0);
        expect(saved().wentToStore).toBe(true);
        vi.setSystemTime(new Date('2026-12-30T03:00:00Z'));
        expect(await run({ ...OLD_SHELL, getMilestones: () => ({ ...milestones, streak30: { achieved: true } }) })).toBeNull();
    });

    it('v647·v648 로 부탁한 기록은 잇지 않는다. 스토어에 간 회원은 카드만 빼 준다', async () => {
        store.set('habitschoolPlayReviewCard:u1', JSON.stringify({ asked: { streak7: '2026-12-16' }, lastAskedDate: '2026-12-16', wentToStore: true }));
        expect(await run(OLD_SHELL)).toBeNull();
        expect(await run({})).toBe('in-app');
    });

    it('기다리는 사이 로그아웃했거나, 앱 밖이거나, 3일 연속을 못 했으면 부르지 않는다', async () => {
        const isQuiet = vi.fn(always);
        expect(await run({ isQuiet, isStillCurrent: () => false })).toBeNull();
        expect(await run({ isQuiet, nativeSource: '' })).toBeNull();
        expect(await run({ isQuiet, getMilestones: () => ({ streak1: { achieved: true } }) })).toBeNull();
        expect(await run({ isQuiet, getMilestones: () => null })).toBeNull();
        expect(isQuiet).not.toHaveBeenCalled();
        expect(saved()).toBeNull();
        expect(location.href).toBe('');
    });

    it('글 쓰는 중·다른 창이 뜬 때·화면을 떠난 때는 조용한 순간이 아니다', () => {
        const el = (shown) => ({ getClientRects: () => (shown ? [{}] : []) });
        const doc = (over = {}) => ({ visibilityState: 'visible', activeElement: { matches: () => false }, querySelectorAll: () => [el(false)], ...over });
        expect(isQuietForPlayReview(doc())).toBe(true);
        expect(isQuietForPlayReview(doc({ activeElement: null }))).toBe(true);
        expect(isQuietForPlayReview(doc({ visibilityState: 'hidden' }))).toBe(false);
        expect(isQuietForPlayReview(doc({ activeElement: { matches: () => true } }))).toBe(false);
        expect(isQuietForPlayReview(doc({ querySelectorAll: () => [el(false), el(true)] }))).toBe(false);
    });
});

describe('「받기」는 3일 연속을 달성한 날부터 보인다', () => {
    const css = readRawRepoFile('styles-guest-demo.css').replace(/\r\n/g, '\n');

    it('3일 연속을 달성했으면 초기 회원에게도 마일스톤을 편다', () => {
        for (const stage of ['repeat', 'forming']) {
            expect(css).toContain(`#dashboard[data-lifecycle="${stage}"]:not([data-streak-milestone]) .dashboard-more-tools`);
            expect(css).not.toContain(`#dashboard[data-lifecycle="${stage}"] .dashboard-more-tools`);
        }
    });

    it('1일짜리 보상만 있으면 펴지 않고, 3일 연속을 달성하면 다 받을 때까지 펴 둔다', () => {
        const core = readRawRepoFile('js/app-core.js').replace(/\r\n/g, '\n');
        const start = core.indexOf('function syncStreakMilestoneOnDashboard(');
        const source = core.slice(start, core.indexOf('\n}', start) + 2);
        const dashboard = { dataset: {} };
        // eslint-disable-next-line no-new-func
        const sync = new Function('document', `${source}; return syncStreakMilestoneOnDashboard;`)({ getElementById: () => dashboard });
        sync({ streak1: { achieved: true } });
        expect(dashboard.dataset).toEqual({});
        sync({ streak3: { achieved: true, bonusClaimed: false } });
        expect(dashboard.dataset).toEqual({ streakMilestone: 'true' });
        sync({ streak3: { achieved: true, bonusClaimed: true }, diet3: { achieved: true } });
        expect(dashboard.dataset).toEqual({ streakMilestone: 'true' });
        sync({});
        expect(dashboard.dataset).toEqual({});
    });
});
