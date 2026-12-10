import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAppSource } from './source-helpers.js';
import { summarizeWeeklyActivity, WEEKLY_ACTIVITY_TARGET_MINUTES } from '../js/le8-score.js';
import { summarizeWeeklyRunning } from '../js/habit-groups.js';
import { RUNBICKERS_COVER_GROUP_ID } from '../js/partner-cover.js';

// 2026-12-06 대표 제보: "달리기 모임 참여하지 않았을 때에도 러닝 마일리지를 확인할 수 있게 하자.
// 유산소 마일리지 박스는 두 박스로 나누지 말고 한 개의 박스에서 좌우로 밀면 다음 탭을 볼 수 있게 하자."
// 2026-12-09 결정: 모든 회원의 운동 탭 한 상자에 「이번 주 운동」(분)과 「러닝 마일리지」(km) 두 쪽.
// 두 제목은 늘 위에 보인다("다 보여야 고른다"). 제목을 누르거나 좌우로 밀어 넘긴다. 처음 쪽은 런비커스 앱·
// 달리기 모임 회원이면 러닝 마일리지, 나머지는 이번 주 운동. 한 번 넘기면 다시 그려도 그 쪽에 머문다.
// 못 읽었으면 두 쪽 모두 0 대신 「다시 시도」. 새 읽기 없음 — 같은 이번 주 기록으로 두 쪽을 그린다.

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');
const SOURCE = readAppSource();

const WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
const TODAY = '2026-12-10';

function sliceSource(startMarker, endMarker) {
    const start = SOURCE.indexOf(startMarker);
    const end = SOURCE.indexOf(endMarker, start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    return SOURCE.slice(start, end);
}

function createHarness({ english = false, memberships = [], partnerCoverApp = false, uid = 'user-1' } = {}) {
    const body = sliceSource(
        'const WEEKLY_ACTIVITY_DAY_LABELS',
        'window.refreshWeeklyActivityCard = refreshWeeklyActivityCard;'
    );
    const listeners = {};
    const container = {
        innerHTML: '',
        style: {},
        addEventListener: (type, fn) => { (listeners[type] ||= []).push(fn); },
    };
    const focused = [];
    const document = {
        getElementById: (id) => {
            if (id === 'weekly-activity-card') return container;
            if (id.startsWith('weekly-activity-tab-') && container.innerHTML.includes(`id="${id}"`)) {
                return { focus: () => focused.push(id) };
            }
            return null;
        },
    };
    const auth = { currentUser: { uid } };
    const state = { snapshot: { fromCache: false, docs: [] }, error: null, reads: 0, memberships, dates: { todayStr: TODAY, weekStrs: WEEK } };

    const getDocs = vi.fn(async () => {
        state.reads += 1;
        if (state.error) throw state.error;
        const docs = state.snapshot.docs;
        return {
            metadata: { fromCache: state.snapshot.fromCache },
            forEach: (cb) => docs.forEach((d) => cb({ data: () => d })),
        };
    });

    const api = Function(
        'document', 'auth', 'getDocs', 'query', 'collection', 'where', 'db',
        'summarizeWeeklyActivity', 'summarizeWeeklyRunning', 'WEEKLY_ACTIVITY_TARGET_MINUTES', 'escapeHtml',
        'getDatesInfo', 'onRefreshFailure', 'setTimeout', 'isEnglishLocale',
        'globalThis', 'loadMyHabitGroupMemberships', 'RUNBICKERS_COVER_GROUP_ID',
        `${body}
        return { refreshWeeklyActivityCard, switchWeeklyActivityPage };`
    )(
        document, auth, getDocs, () => ({}), () => ({}), () => ({}), {},
        summarizeWeeklyActivity, summarizeWeeklyRunning, WEEKLY_ACTIVITY_TARGET_MINUTES, (s) => String(s),
        () => state.dates, () => () => {}, () => 1, () => english,
        { isPartnerCoverMember: () => partnerCoverApp }, async () => state.memberships, RUNBICKERS_COVER_GROUP_ID
    );

    const fire = (type, event) => (listeners[type] || []).forEach((fn) => fn(event));
    const swipe = (dx, dy) => {
        fire('touchstart', { touches: [{ clientX: 200, clientY: 300 }] });
        fire('touchend', { changedTouches: [{ clientX: 200 + dx, clientY: 300 + dy }] });
    };
    return { ...api, container, state, focused, fire, swipe };
}

// 상자를 두 쪽으로 가른다. 러닝 마일리지 쪽이 뒤에 온다.
function pagesOf(html) {
    const activityAt = html.lastIndexOf('<div', html.indexOf('id="weekly-activity-page-activity"'));
    const runningAt = html.lastIndexOf('<div', html.indexOf('id="weekly-activity-page-running"'));
    expect(activityAt).toBeGreaterThan(-1);
    expect(runningAt).toBeGreaterThan(activityAt);
    return { tabs: html.slice(0, activityAt), activity: html.slice(activityAt, runningAt), running: html.slice(runningAt) };
}
const openTag = (pageHtml) => pageHtml.slice(0, pageHtml.indexOf('>') + 1);
const isShown = (pageHtml) => {
    const tag = openTag(pageHtml);
    const off = /class="[^"]*\bis-off\b/.test(tag);
    // 눈에 안 보이는 쪽은 읽어 주기 프로그램에도 없어야 한다.
    expect(/aria-hidden="true"/.test(tag)).toBe(off);
    return !off;
};
function shownPage(html) {
    const { tabs, activity, running } = pagesOf(html);
    const shown = [activity, running].filter(isShown);
    expect(shown).toHaveLength(1);
    const page = shown[0] === activity ? 'activity' : 'running';
    // 고른 제목과 보이는 쪽이 늘 같다.
    expect(tabs).toMatch(new RegExp(`id="weekly-activity-tab-${page}"[^>]*aria-selected="true"`));
    expect(tabs).toMatch(new RegExp(`id="weekly-activity-tab-${page === 'activity' ? 'running' : 'activity'}"[^>]*aria-selected="false"`));
    return page;
}

const withSteps = (date, count) => ({ date, steps: { count }, exercise: null });
const withRun = (date, distanceKm, durationMinutes) => ({
    date,
    steps: null,
    exercise: { cardioList: [{ imageUrl: 'x', aiAnalysis: { exerciseType: '러닝', distanceKm, durationMinutes } }] },
});
const RUNNING_GROUP = [{ groupId: RUNBICKERS_COVER_GROUP_ID, active: true }];

describe('one box, two pages, for every member', () => {
    it('draws both pages for a member who is not in a running group', async () => {
        const h = createHarness();
        h.state.snapshot.docs = [withSteps('2026-12-08', 9000), withRun('2026-12-09', 5.2, 31)];
        await h.refreshWeeklyActivityCard();
        const { tabs, activity, running } = pagesOf(h.container.innerHTML);
        // 두 제목이 늘 위에 있다.
        expect(tabs).toContain('role="tablist"');
        expect(tabs).toContain('>이번 주 운동</button>');
        expect(tabs).toContain('>러닝 마일리지</button>');
        // 「이번 주 운동」 쪽: 분과 막대, 세계보건기구 안내.
        expect(activity).toMatch(/<strong>\d+<\/strong> \/ 150분/);
        expect(activity).toContain('weekly-activity-bar-bg');
        expect(activity).toContain('세계보건기구는 주 150~300분');
        // 「러닝 마일리지」 쪽: 같은 기록에서 센 거리.
        expect(running).toContain('<strong>5.2</strong><span>km</span>');
        expect(running).toContain('31분 · 1일 달림');
        expect(running).toContain('러닝 앱 화면에서 AI가 읽은 거리·시간과 워치로 기록한 달리기를 더해요.');
        expect(h.container.style.display).toBe('block');
        // 두 쪽에 이번 주 기록 한 번 읽기.
        expect(h.state.reads).toBe(1);
    });

    // 「0km 를 담백하게」(2026-12-09 대표). 달리지 않는 회원이 이 쪽을 열 때마다 매주 권유를 보지 않게(2026-12-10 검토).
    it('shows 0 km plainly, without a nudge, when a member who does not run has no run this week', async () => {
        const h = createHarness();
        h.state.snapshot.docs = [withSteps('2026-12-08', 9000)];
        await h.refreshWeeklyActivityCard();
        const { running } = pagesOf(h.container.innerHTML);
        expect(running).toContain('<strong>0</strong><span>km</span>');
        expect(running).not.toContain('첫 달리기');
        expect(running).not.toContain('running-mileage-sub');
    });

    it('keeps the first-run line for running-group members (the 2026-11-21 card)', async () => {
        const h = createHarness({ memberships: RUNNING_GROUP });
        h.state.snapshot.docs = [withSteps('2026-12-08', 9000)];
        await h.refreshWeeklyActivityCard();
        const { running } = pagesOf(h.container.innerHTML);
        expect(running).toContain('<strong>0</strong><span>km</span>');
        expect(running).toContain('이번 주 첫 달리기를 올려 보세요');
    });
});

describe('which page shows first', () => {
    it('starts on 이번 주 운동 for other members', async () => {
        const h = createHarness();
        await h.refreshWeeklyActivityCard();
        expect(shownPage(h.container.innerHTML)).toBe('activity');
    });

    it('starts on 러닝 마일리지 for running-group members', async () => {
        const h = createHarness({ memberships: RUNNING_GROUP });
        await h.refreshWeeklyActivityCard();
        expect(shownPage(h.container.innerHTML)).toBe('running');
    });

    it('starts on 러닝 마일리지 in the Runbickers app', async () => {
        const h = createHarness({ partnerCoverApp: true });
        await h.refreshWeeklyActivityCard();
        expect(shownPage(h.container.innerHTML)).toBe('running');
    });

    it('does not count a group the member has left', async () => {
        const h = createHarness({ memberships: [{ groupId: RUNBICKERS_COVER_GROUP_ID, active: false }] });
        await h.refreshWeeklyActivityCard();
        expect(shownPage(h.container.innerHTML)).toBe('activity');
    });

    // 2026-12-10 검토: 런비커스 앱이 오프라인으로 열리면 「이번 주 운동」 이 먼저 보이고, 다시 읽히면 손대지 않았는데
    // 「러닝 마일리지」 로 넘어갔다. 런비커스 앱인지는 읽지 않아도 안다.
    it('starts on 러닝 마일리지 in the Runbickers app even when the first read fails, and stays there once it loads', async () => {
        const h = createHarness({ partnerCoverApp: true });
        h.state.error = new Error('Failed to get document because the client is offline');
        await h.refreshWeeklyActivityCard();
        expect(h.container.innerHTML).toContain('다시 시도');
        expect(shownPage(h.container.innerHTML)).toBe('running');

        h.state.error = null;
        h.state.snapshot.docs = [withRun('2026-12-09', 5, 30)];
        await h.refreshWeeklyActivityCard({ force: true });
        expect(shownPage(h.container.innerHTML)).toBe('running');
        expect(pagesOf(h.container.innerHTML).running).toContain('<strong>5</strong><span>km</span>');
    });

    // 달리기 모임은 멤버십을 읽어야 알 수 있다 — 못 읽은 동안엔 이번 주 운동, 읽히면 러닝 마일리지.
    it('starts a running-group member on 이번 주 운동 while nothing can be read', async () => {
        const h = createHarness({ memberships: RUNNING_GROUP });
        h.state.snapshot = { fromCache: true, docs: [] };
        await h.refreshWeeklyActivityCard();
        expect(shownPage(h.container.innerHTML)).toBe('activity');
        h.state.snapshot = { fromCache: false, docs: [] };
        await h.refreshWeeklyActivityCard({ force: true });
        expect(shownPage(h.container.innerHTML)).toBe('running');
    });

    it('keeps the page already on screen when a new week cannot be read', async () => {
        const h = createHarness({ memberships: RUNNING_GROUP });
        await h.refreshWeeklyActivityCard();
        expect(shownPage(h.container.innerHTML)).toBe('running');
        // 월요일이 됐는데 연결이 끊겼다. 지난주 상자가 러닝 마일리지였으면 모르는 동안에도 그 쪽이다.
        h.state.dates = { todayStr: '2026-12-14', weekStrs: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'] };
        h.state.snapshot = { fromCache: true, docs: [] };
        await h.refreshWeeklyActivityCard();
        expect(h.container.innerHTML).toContain('다시 시도');
        expect(shownPage(h.container.innerHTML)).toBe('running');
    });
});

describe('switching pages', () => {
    it('switches when a title is tapped, without reading again', async () => {
        const h = createHarness();
        h.state.snapshot.docs = [withRun('2026-12-09', 4, 25)];
        await h.refreshWeeklyActivityCard();
        const { tabs } = pagesOf(h.container.innerHTML);
        expect(tabs).toContain(`onclick="switchWeeklyActivityPage('running', { focus: true })"`);
        expect(tabs).toContain(`onclick="switchWeeklyActivityPage('activity', { focus: true })"`);

        h.switchWeeklyActivityPage('running', { focus: true });
        expect(shownPage(h.container.innerHTML)).toBe('running');
        expect(pagesOf(h.container.innerHTML).running).toContain('<strong>4</strong><span>km</span>');
        // 다시 그린 뒤에도 누른 제목에 초점이 남는다(키보드).
        expect(h.focused).toEqual(['weekly-activity-tab-running']);

        h.switchWeeklyActivityPage('activity');
        expect(shownPage(h.container.innerHTML)).toBe('activity');
        expect(h.state.reads).toBe(1);
    });

    it('switches when the box is swiped sideways', async () => {
        const h = createHarness();
        await h.refreshWeeklyActivityCard();
        h.swipe(-80, 10);   // 왼쪽으로 → 뒤쪽
        expect(shownPage(h.container.innerHTML)).toBe('running');
        h.swipe(80, -6);    // 오른쪽으로 → 앞쪽
        expect(shownPage(h.container.innerHTML)).toBe('activity');
    });

    it('leaves a mostly vertical move alone, so the page still scrolls', async () => {
        const h = createHarness();
        await h.refreshWeeklyActivityCard();
        h.swipe(-60, 140);  // 화면을 내리는 손
        expect(shownPage(h.container.innerHTML)).toBe('activity');
        h.swipe(-20, 0);    // 살짝 스친 것
        expect(shownPage(h.container.innerHTML)).toBe('activity');
    });

    it('moves between titles with the arrow keys', async () => {
        const h = createHarness();
        await h.refreshWeeklyActivityCard();
        const tab = { getAttribute: (name) => (name === 'role' ? 'tab' : null) };
        h.fire('keydown', { key: 'ArrowRight', target: tab, preventDefault: () => {} });
        expect(shownPage(h.container.innerHTML)).toBe('running');
        expect(h.focused).toEqual(['weekly-activity-tab-running']);
        h.fire('keydown', { key: 'ArrowLeft', target: tab, preventDefault: () => {} });
        expect(shownPage(h.container.innerHTML)).toBe('activity');
        // 제목이 아닌 곳의 화살표는 두고 간다.
        h.fire('keydown', { key: 'ArrowRight', target: { getAttribute: () => null }, preventDefault: () => {} });
        expect(shownPage(h.container.innerHTML)).toBe('activity');
    });

    it('keeps only the inactive title out of the tab order', async () => {
        const h = createHarness();
        await h.refreshWeeklyActivityCard();
        const { tabs } = pagesOf(h.container.innerHTML);
        expect(tabs).toMatch(/id="weekly-activity-tab-activity"[^>]*tabindex="0"/);
        expect(tabs).toMatch(/id="weekly-activity-tab-running"[^>]*tabindex="-1"/);
        expect(tabs).toMatch(/id="weekly-activity-tab-running"[^>]*aria-controls="weekly-activity-page-running"/);
    });
});

describe('the chosen page stays', () => {
    it('survives a redraw after a save', async () => {
        const h = createHarness();
        await h.refreshWeeklyActivityCard();
        h.switchWeeklyActivityPage('running');
        h.state.snapshot.docs = [withRun('2026-12-10', 3, 20)];
        await h.refreshWeeklyActivityCard({ force: true });
        expect(shownPage(h.container.innerHTML)).toBe('running');
        expect(pagesOf(h.container.innerHTML).running).toContain('<strong>3</strong><span>km</span>');
    });

    it('wins over the membership default too', async () => {
        const h = createHarness({ memberships: RUNNING_GROUP });
        await h.refreshWeeklyActivityCard();
        expect(shownPage(h.container.innerHTML)).toBe('running');
        h.swipe(90, 0);
        await h.refreshWeeklyActivityCard({ force: true });
        expect(shownPage(h.container.innerHTML)).toBe('activity');
    });

    it('keeps the chosen page and the numbers it heard when a later read fails', async () => {
        const h = createHarness();
        h.state.snapshot.docs = [withRun('2026-12-09', 6, 36)];
        await h.refreshWeeklyActivityCard();
        h.switchWeeklyActivityPage('running');
        h.state.error = new Error('Failed to get document because the client is offline');
        await h.refreshWeeklyActivityCard({ force: true });
        // 이 주를 이미 서버에서 들었으므로 화면은 그대로다(0 으로도, 모름으로도 덮지 않는다).
        expect(shownPage(h.container.innerHTML)).toBe('running');
        expect(pagesOf(h.container.innerHTML).running).toContain('<strong>6</strong><span>km</span>');
        expect(h.container.innerHTML).not.toContain('불러오지 못했어요');
    });
});

describe('a week we could not read is not zero on either page', () => {
    for (const [label, setup] of [
        ['cache-only answer', (h) => { h.state.snapshot = { fromCache: true, docs: [] }; }],
        ['offline error', (h) => { h.state.error = new Error('Failed to get document because the client is offline'); }],
    ]) {
        it(`shows — and 다시 시도 on both pages (${label})`, async () => {
            const h = createHarness({ memberships: RUNNING_GROUP });
            setup(h);
            await h.refreshWeeklyActivityCard();
            const { tabs, activity, running } = pagesOf(h.container.innerHTML);
            expect(tabs).toContain('>러닝 마일리지</button>');
            for (const page of [activity, running]) {
                expect(page).toContain('<strong>—</strong>');
                expect(page).toContain('다시 시도');
                expect(page).toContain('refreshWeeklyActivityCard({ force: true })');
                expect(page).not.toMatch(/<strong>\d/);
            }
            expect(running).not.toContain('첫 달리기');
            expect(activity).not.toContain('0%');
            // 모르는 동안에도 쪽은 넘길 수 있다.
            h.switchWeeklyActivityPage('running');
            expect(shownPage(h.container.innerHTML)).toBe('running');
        });
    }
});

describe('English app', () => {
    it('labels both titles in English and leaves no Korean in either page', async () => {
        const h = createHarness({ english: true });
        h.state.snapshot.docs = [withSteps(TODAY, 8000), withRun('2026-12-09', 5, 70)];
        await h.refreshWeeklyActivityCard();
        const html = h.container.innerHTML;
        // 2026-12-10 검토: 첫 제목이 'This week' 면 러닝 마일리지 쪽 머리의 'This week' 와 겹친다.
        expect(html).toContain('>Active minutes</button>');
        expect(html).toContain('>Running mileage</button>');
        expect(pagesOf(html).tabs).not.toContain('This week');
        expect(pagesOf(html).running).toContain('1 h 10 min · 1 day');
        expect(html).not.toMatch(/[가-힣]/);
    });

    it('has no Korean in the could-not-read box either', async () => {
        const h = createHarness({ english: true });
        h.state.snapshot = { fromCache: true, docs: [] };
        await h.refreshWeeklyActivityCard();
        expect(h.container.innerHTML).toContain('Try again');
        expect(h.container.innerHTML).not.toMatch(/[가-힣]/);
    });
});

describe('the two titles fit a 360px phone', () => {
    const features = read('styles-features.css');
    const dark = read('styles-dark-mode.css');
    const rule = (css, selector) => {
        const at = css.indexOf(`${selector} {`);
        expect(at, selector).toBeGreaterThan(-1);
        return css.slice(at, css.indexOf('}', at));
    };

    it('splits the row in half and never wraps a title', () => {
        const tab = rule(features, '.weekly-activity-tab');
        expect(tab).toContain('flex: 1 1 0;');
        expect(tab).toContain('white-space: nowrap;');
        expect(tab).toContain('font-size: 13px;');
        expect(rule(features, '.weekly-activity-tabs')).toContain('display: flex;');
    });

    // 2026-12-10 대표: "이번주 운동과 러닝 마일리지가 크기가 같으면 좋겠어". 쪽마다 길이가 달라 넘길 때마다
    // 상자가 늘었다 줄었다 했다(254px 대 288px). 두 쪽을 같은 칸에 겹쳐, 안 보이는 쪽도 자리는 차지한다.
    it('keeps one box height for both pages by stacking them in one cell', async () => {
        expect(rule(features, '.weekly-activity-pages')).toContain('display: grid;');
        expect(rule(features, '.weekly-activity-page')).toContain('grid-area: 1 / 1;');
        // 자리는 남아도 보이지도, 눌리지도, 읽히지도 않는다. display 로 숨기면 높이가 다시 달라진다.
        const off = rule(features, '.weekly-activity-page.is-off');
        expect(off).toContain('visibility: hidden;');
        expect(off).not.toContain('display');

        const h = createHarness();
        h.state.snapshot.docs = [withRun('2026-12-09', 5.2, 31)];
        await h.refreshWeeklyActivityCard();
        expect(h.container.innerHTML).toMatch(/<\/div><div class="weekly-activity-pages"><div class="weekly-activity-page"/);
        // 안 보이는 쪽도 내용까지 그려 둔다 — 비워 두면 높이를 맞출 수 없다.
        const { activity, running } = pagesOf(h.container.innerHTML);
        expect(isShown(activity)).toBe(true);
        expect(isShown(running)).toBe(false);
        expect(openTag(running)).not.toMatch(/\shidden(\s|>)/);
        expect(running).toContain('weekly-activity-days');
    });

    it('lets the page scroll up and down over the box', () => {
        expect(rule(features, '.weekly-activity-card')).toContain('touch-action: pan-y');
    });

    it('colours only the running days orange', () => {
        expect(features).toContain('.running-mileage-day.is-done .weekly-activity-day-dot { background: #F86C37; }');
        expect(features).not.toContain('is-running-mileage');
        expect(SOURCE).not.toContain('is-running-mileage');
    });

    it('has a look in dark mode', () => {
        expect(dark).toContain('body.dark-mode .weekly-activity-tab {');
        expect(dark).toContain('body.dark-mode .weekly-activity-tab.is-active {');
    });
});
