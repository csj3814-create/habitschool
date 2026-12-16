import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    PLAY_STORE_INTENT_URL,
    decidePlayReviewPrompt,
    highestReachedStreakMilestone,
    isQuietForPlayReview,
    promptPlayReviewAfterRecord,
    recordPlayReviewAsked,
} from '../js/play-review.js';
import { readRawRepoFile, readRepoFile } from './source-helpers.js';

const BASE = { milestoneId: 'streak7', nativeSource: 'android-shell', state: {}, today: '2026-10-30' };

describe('플레이 앱 평점 부탁', () => {
    it('앱 회원에게는 눌러서 스토어로 가는 카드를 보여 준다', () => {
        expect(decidePlayReviewPrompt(BASE)).toBe('store-card');
    });

    // 2026-12-16 v647: 누르지 않은 때에 habitschool://review/request 를 부르자 크롬이 앱 화면을 닫아 앱이 꺼졌다.
    it('저절로 앱 주소를 부르지 않는다 — 이동은 카드 단추를 눌렀을 때뿐이다', () => {
        const code = readRawRepoFile('js/play-review.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
        expect(code).not.toContain('habitschool://');
        expect(code.match(/location/g)).toHaveLength(1);
        expect(code).toMatch(/open\.addEventListener\('click', \(\) => \{[^}]*\}\);\s*window\.location\.href = PLAY_STORE_INTENT_URL;/);
    });

    it('셸 밖(웹·아이폰)과 연속 기록이 아닌 보상에서는 띄우지 않는다', () => {
        expect(decidePlayReviewPrompt({ ...BASE, nativeSource: '' })).toBeNull();
        expect(decidePlayReviewPrompt({ ...BASE, milestoneId: 'streak1' })).toBeNull();
        expect(decidePlayReviewPrompt({ ...BASE, milestoneId: 'streak60' })).toBeNull();
        expect(decidePlayReviewPrompt({ ...BASE, milestoneId: 'diet7' })).toBeNull();
        ['streak3', 'streak7', 'streak14', 'streak30'].forEach((milestoneId) => {
            expect(decidePlayReviewPrompt({ ...BASE, milestoneId })).toBe('store-card');
        });
    });

    it('반응하지 않으면 다음 연속 기록 보상 때 다시, 스토어로 갔으면 그만', () => {
        const after3 = recordPlayReviewAsked({}, 'streak3', '2026-10-27');
        expect(after3).toEqual({ asked: { streak3: '2026-10-27' }, lastAskedDate: '2026-10-27' });
        // 같은 보상으로는 한 번만
        expect(decidePlayReviewPrompt({ ...BASE, milestoneId: 'streak3', state: after3 })).toBeNull();
        // 넘겼으면 7일 보상 때 다시
        expect(decidePlayReviewPrompt({ ...BASE, state: after3 })).toBe('store-card');
        // 카드에서 스토어로 갔으면 더 묻지 않는다
        expect(decidePlayReviewPrompt({ ...BASE, state: { ...after3, wentToStore: true } })).toBeNull();
    });

    it('밀린 보상을 한꺼번에 받아도 하루에 한 번만 부탁한다', () => {
        const sameDay = recordPlayReviewAsked({}, 'streak3', '2026-10-30');
        expect(decidePlayReviewPrompt({ ...BASE, state: sameDay })).toBeNull();
        expect(decidePlayReviewPrompt({ ...BASE, state: sameDay, today: '2026-10-31' })).toBe('store-card');
    });

    it('높은 단계로 부탁했으면 아래 단계 보상을 받을 때 다시 묻지 않는다', () => {
        const after14 = recordPlayReviewAsked({ asked: { streak3: '2026-10-01' } }, 'streak14', '2026-10-30');
        expect(after14.asked).toEqual({ streak3: '2026-10-01', streak7: '2026-10-30', streak14: '2026-10-30' });
        const later = { ...BASE, state: after14, today: '2026-11-02' };
        expect(decidePlayReviewPrompt({ ...later, milestoneId: 'streak7' })).toBeNull();
        expect(decidePlayReviewPrompt({ ...later, milestoneId: 'streak30' })).toBe('store-card');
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

    it('연속 기록 보상을 받은 직후에 부른다', () => {
        expect(readRawRepoFile('js/app-core.js')).toMatch(
            /showToast\(t\('milestone\.bonusPaid', \{ n: reward \}\)\);\s*const reviewPrompt = maybePromptPlayReview\(\{\s*uid: currentUser\.uid,\s*milestoneId,\s*nativeSource: getRememberedNativeAppSource\(\),/
        );
        expect(readRepoFile('sw.js')).toContain("'./js/play-review.js?v=");
    });

    it('정산 뒤 마일스톤을 확인한 자리에서 부른다 — 「받기」를 누르지 않아도 닿는다', () => {
        const core = readRawRepoFile('js/app-core.js');
        const fn = core.slice(core.indexOf('async function refreshMilestonesAfterSettlement('), core.indexOf('async function reconcileSettlementAfterSave('));
        expect(fn).toMatch(/const milestones = await renderMilestones\(uid\);[\s\S]*await promptPlayReviewAfterRecord\(\{\s*uid,\s*milestones,/);
        expect(fn).toContain("getVisibleTabName() !== 'gallery' && isQuietForPlayReview()");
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

describe('기록한 뒤에 부탁하기', () => {
    const milestones = { streak1: { achieved: true }, streak3: { achieved: true }, streak7: { achieved: true } };
    const ARGS = { uid: 'u1', milestones, nativeSource: 'android-shell' };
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
        const pending = promptPlayReviewAfterRecord({ ...ARGS, ...args });
        await vi.advanceTimersByTimeAsync(ms);
        return pending;
    };
    const saved = () => JSON.parse(store.get('habitschoolPlayReviewCard:u1') || 'null');

    it('조용한 순간이 오면 카드를 띄우고 한 번만 부탁한다. 누르기 전에는 이동하지 않는다', async () => {
        let checks = 0;
        expect(await run({ isQuiet: () => { checks += 1; return checks >= 3; } })).toBe('store-card');
        expect(checks).toBe(3);
        expect(cards).toHaveLength(1);
        expect(location.href).toBe('');
        expect(saved()).toEqual({ asked: { streak3: '2026-12-16', streak7: '2026-12-16' }, lastAskedDate: '2026-12-16' });

        cards = [];
        vi.setSystemTime(new Date('2026-12-20T03:00:00Z'));
        expect(await run({ isQuiet: () => true })).toBeNull();
        expect(cards).toHaveLength(0);
    });

    it('카드에서 평가하기를 누르면 스토어로 가고, 다음 단계에서 다시 묻지 않는다', async () => {
        await run({ isQuiet: () => true });
        const [, openButton] = cards[0].children[2].children;
        openButton.listeners.click();
        expect(location.href).toBe(PLAY_STORE_INTENT_URL);
        expect(cards).toHaveLength(0);
        expect(saved().wentToStore).toBe(true);
        vi.setSystemTime(new Date('2026-12-30T03:00:00Z'));
        expect(await run({ isQuiet: () => true, milestones: { ...milestones, streak30: { achieved: true } } })).toBeNull();
    });

    it('v647 까지 앱 안 창으로 부탁한 기록은 잇지 않고, 스토어에 간 회원만 빼 준다', async () => {
        store.set('habitschoolPlayReview:u1', JSON.stringify({ asked: { streak7: '2026-12-16' }, lastAskedDate: '2026-12-16' }));
        expect(await run({ isQuiet: () => true })).toBe('store-card');
        store.clear();
        store.set('habitschoolPlayReview:u1', JSON.stringify({ asked: { streak7: '2026-11-01' }, wentToStore: true }));
        expect(await run({ isQuiet: () => true })).toBeNull();
    });

    it('1분 동안 틈이 없으면 기억하지 않고 다음 기록으로 미룬다', async () => {
        expect(await run({ isQuiet: () => false })).toBeNull();
        expect(saved()).toBeNull();
        expect(await run({ isQuiet: () => true })).toBe('store-card');
    });

    it('기다리는 사이 로그아웃했거나, 앱 밖이거나, 3일 연속을 못 했으면 부르지 않는다', async () => {
        const isQuiet = vi.fn(() => true);
        expect(await run({ isQuiet, isStillCurrent: () => false })).toBeNull();
        expect(await run({ isQuiet, nativeSource: '' })).toBeNull();
        expect(await run({ isQuiet, milestones: { streak1: { achieved: true } } })).toBeNull();
        expect(await run({ isQuiet, milestones: null })).toBeNull();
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
