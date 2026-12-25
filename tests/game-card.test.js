import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { DINER_URL, dinerUrl, isGameCardOpen, maybeShowGameCard, renderGameDoor, shouldShowGameCard } from '../js/game-card.js';
import { PRODUCT_EVENT_NAMES } from '../js/product-events.js';
import { readRawRepoFile, readRepoFile } from './source-helpers.js';

const TODAY = '2026-12-22';
const NOW = Date.parse('2026-12-22T03:00:00Z');
const ARGS = { env: 'staging', uid: 'u1', dateStr: TODAY, today: TODAY, now: NOW };

describe('해빛 식당 권유 카드 — 언제 뜨는가', () => {
    it('운영에서도 열려 있다 (2026-12-23 대표)', () => {
        expect(isGameCardOpen('prod')).toBe(true);
        expect(shouldShowGameCard({ ...ARGS, env: 'prod' })).toBe(true);
        expect(shouldShowGameCard(ARGS)).toBe(true);
    });

    it('오늘 기록을 저장했을 때만, 하루 한 번', () => {
        expect(shouldShowGameCard({ ...ARGS, dateStr: '2026-12-21' })).toBe(false);
        expect(shouldShowGameCard({ ...ARGS, dateStr: '' })).toBe(false);
        expect(shouldShowGameCard({ ...ARGS, state: { shownDate: TODAY } })).toBe(false);
        expect(shouldShowGameCard({ ...ARGS, state: { shownDate: '2026-12-21' } })).toBe(true);
    });

    it('병원·런비커스 앱과 로그인하지 않은 사람에게는 뜨지 않는다', () => {
        expect(shouldShowGameCard({ ...ARGS, isPartnerApp: true })).toBe(false);
        expect(shouldShowGameCard({ ...ARGS, uid: '' })).toBe(false);
    });
});

describe('해빛 식당 권유 카드 — 화면', () => {
    let store;
    let cards;
    const find = (node, name) => node.className === name ? node : (node.children || []).map((c) => find(c, name)).find(Boolean);

    beforeEach(() => {
        vi.useFakeTimers({ now: NOW });
        store = new Map();
        cards = [];
        vi.stubGlobal('localStorage', { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) });
        vi.stubGlobal('document', {
            querySelector: () => cards[0] || null,
            createElement: () => ({
                children: [], listeners: {},
                setAttribute() {},
                addEventListener(type, fn) { this.listeners[type] = fn; },
                append(...nodes) { this.children.push(...nodes); },
                remove() { cards = cards.filter((card) => card !== this); },
            }),
            body: { appendChild: (card) => cards.push(card) },
        });
        return () => { vi.useRealTimers(); vi.unstubAllGlobals(); };
    });

    it('「식당 열러 가기」는 새 창으로 식당을 열고, 그날은 다시 뜨지 않는다', () => {
        const track = vi.fn();
        expect(maybeShowGameCard({ ...ARGS, track })).toBe(true);
        const open = find(cards[0], 'game-card-open');
        expect([open.href, open.target, open.rel]).toEqual([DINER_URL, '_blank', 'noopener']);
        open.listeners.click();
        expect(cards).toHaveLength(0);
        expect(track.mock.calls.flat()).toEqual(['game_card_view', 'game_card_open']);
        expect(maybeShowGameCard({ ...ARGS, track })).toBe(false);
        const tomorrow = { dateStr: '2026-12-23', today: '2026-12-23', now: NOW + 86400000 };
        expect(maybeShowGameCard({ ...ARGS, ...tomorrow, track })).toBe(true);
    });

    it('「괜찮아요」를 누르면 일주일 쉰다', () => {
        maybeShowGameCard(ARGS);
        find(cards[0], 'game-card-later').listeners.click();
        const on = (day) => ({ ...ARGS, dateStr: `2026-12-${day}`, today: `2026-12-${day}`, now: NOW + (day - 22) * 86400000 });
        expect(maybeShowGameCard(on(28))).toBe(false);
        expect(maybeShowGameCard(on(29))).toBe(true);
    });

    it('첫 저장에 다른 창이 떴으면 그날은 넘어가고, 다음 날 다시 뜬다', () => {
        expect(maybeShowGameCard({ ...ARGS, isQuiet: () => false })).toBe(false);
        expect(maybeShowGameCard(ARGS)).toBe(false);
        const tomorrow = { dateStr: '2026-12-23', today: '2026-12-23', now: NOW + 86400000 };
        expect(maybeShowGameCard({ ...ARGS, ...tomorrow })).toBe(true);
    });

    it('그냥 두면 20초 뒤에 물러난다', () => {
        maybeShowGameCard(ARGS);
        vi.advanceTimersByTime(19000);
        expect(cards).toHaveLength(1);
        vi.advanceTimersByTime(1500);
        expect(cards).toHaveLength(0);
    });
});

describe('내 기록의 해빛 식당 문', () => {
    let slot;
    const draw = (options) => {
        renderGameDoor(slot, { env: 'staging', hasAnyRecord: true, ...options });
        return slot.children[0];
    };

    beforeEach(() => {
        const make = (tag) => ({
            tag, children: [], listeners: {},
            setAttribute() {},
            addEventListener(type, fn) { this.listeners[type] = fn; },
            append(...nodes) { this.children.push(...nodes); },
            replaceChildren(...nodes) { this.children = nodes; },
        });
        slot = make('div');
        vi.stubGlobal('document', { createElement: make });
        return () => vi.unstubAllGlobals();
    });

    it('오늘 기록하기 전에는 닫혀 있고, 누르면 기록하러 간다', () => {
        const onRecord = vi.fn();
        const track = vi.fn();
        const row = draw({ onRecord, track });
        expect([row.tag, row.href]).toEqual(['button', undefined]);
        row.listeners.click();
        expect(onRecord).toHaveBeenCalledOnce();
        expect(track).toHaveBeenCalledWith('game_door_locked');
    });

    it('기록하면 열리고, 누르면 새 창으로 식당에 간다', () => {
        const onRecord = vi.fn();
        const track = vi.fn();
        const row = draw({ recordedToday: true, onRecord, track });
        expect([row.tag, row.href, row.target, row.rel]).toEqual(['a', DINER_URL, '_blank', 'noopener']);
        row.listeners.click();
        expect(onRecord).not.toHaveBeenCalled();
        expect(track).toHaveBeenCalledWith('game_door_open');
        draw({ recordedToday: true });
        expect(slot.children.map((el) => el.className)).toEqual(['game-door-row is-open', 'game-door-note']);
    });

    it('정원이 열려 있으면 식당 옆에 나란히 서고, 정원은 동의부터 받는 길로 간다', () => {
        const onRecord = vi.fn();
        const openGarden = vi.fn();
        const track = vi.fn();
        draw({ openGarden, onRecord, track });
        expect(slot.children.map((row) => row.tag)).toEqual(['button', 'button', 'p']);
        expect(slot.children[2].textContent).toBe('오늘 기록하면 게임 도장이 하나 찍혀요');
        slot.children[1].listeners.click();
        expect(onRecord).toHaveBeenCalledOnce();
        expect(openGarden).not.toHaveBeenCalled();

        draw({ openGarden, recordedToday: true, track });
        const [diner, garden] = slot.children;
        expect([diner.tag, diner.href, garden.tag, garden.href]).toEqual(['a', DINER_URL, 'button', undefined]);
        garden.listeners.click();
        expect(openGarden).toHaveBeenCalledWith(garden);
        expect(track.mock.calls.flat()).toEqual(['game_door_locked', 'garden_door_open']);
        expect(slot.children[2].textContent).toBe('들어가면 오늘의 게임 도장이 찍혀요');
    });

    it('첫 기록이 없는 회원에게는 보이지 않고, 운영에서는 보인다', () => {
        draw({ hasAnyRecord: false });
        expect([slot.hidden, slot.children.length]).toEqual([true, 0]);
        draw({ env: 'prod', recordedToday: true });
        expect([slot.hidden, slot.children.length]).toEqual([false, 2]);
    });

    it('병원·런비커스 앱에서는 숨기고, 기록 칸 바로 아래에 있다', () => {
        expect(readRawRepoFile('styles-features.css')).toContain('html.clinic-branded .game-door, html.partner-cover .game-door { display: none; }');
        const html = readRawRepoFile('index.html');
        const at = html.indexOf('id="game-door"');
        expect(at).toBeGreaterThan(html.indexOf('id="dashboard-action-mind"'));
        expect(at).toBeLessThan(html.indexOf('id="dashboard-extra-stack"'));
    });
});

describe('해빛 식당 권유 카드 — 이어진 곳', () => {
    it('저장이 끝난 자리에서, 별점·공유·첫 기록 창이 뜨지 않았을 때만 부른다', () => {
        const core = readRawRepoFile('js/app-core.js').replace(/\r\n/g, '\n');
        expect(core.match(/maybeShowGameCard\(\{/g)).toHaveLength(1);
        const around = core.slice(core.indexOf('maybeShowGameCard({') - 900, core.indexOf('maybeShowGameCard({') + 600);
        expect(around).toContain('!reviewAsked && !shareShown && !firstRecordResultShown');
        expect(around).toContain('uploadFailures.length === 0 && isQuietForPlayReview()');
        expect(around).toContain('window.isClinicMember?.() === true || window.isPartnerCoverMember?.() === true');
    });

    it('문구에 포인트·HBT 얘기가 없다', () => {
        for (const file of ['js/i18n-ko.js', 'js/i18n-en.js']) {
            const lines = readRawRepoFile(file).split('\n').filter((line) => line.includes("'gameCard."));
            expect(lines).toHaveLength(13);
            lines.forEach((line) => expect(line).not.toMatch(/\dP\b|포인트|point|reward|보상|HBT/i));
        }
    });

    it('이벤트·오프라인 목록·그림·관제탑 이름이 있다', () => {
        for (const name of ['game_card_view', 'game_card_open', 'game_card_dismiss', 'game_door_open', 'game_door_locked', 'garden_door_open']) expect(PRODUCT_EVENT_NAMES).toContain(name);
        expect(readRepoFile('sw.js')).toContain("'./js/game-card.js?v=");
        for (const game of ['diner', 'garden']) expect(existsSync(`assets/games/${game}.webp`)).toBe(true);
        expect(readRawRepoFile('admin.html')).toContain("diner: '해빛 식당(게임)'");
    });
});

describe('앱에서 연 게임', () => {
    it('플레이 앱에서만 돌아올 곳 표시를 단다', () => {
        expect(dinerUrl(false)).toBe(DINER_URL);
        expect(dinerUrl(true)).toBe(`${DINER_URL}?from=app`);
    });
});
