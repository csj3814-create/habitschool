// 프로필의 「해빛 정원」 카드(js/garden-link.js): 동의 없이는 아무것도 시작하지 않는다.
import { describe, expect, it, vi } from 'vitest';
import {
    GARDEN_CONSENT_VERSION, GARDEN_LINK_OPEN_IN_PROD, gardenUrl, initGardenLink, isGardenLinkOpen, openGameWindow,
} from '../js/garden-link.js';
import { readRepoFile } from './source-helpers.js';

const TICKET = 'aB-_'.repeat(8);
const HTML = readRepoFile('index.html');
const EN_HTML = readRepoFile('en/index.html');
const IDS = ['card', 'open', 'end', 'state', 'code', 'code-box', 'modal', 'agree', 'cancel'].map((id) => `garden-link-${id}`);

function screen({ env = 'local', signedIn = true, linked = false, sayYes = true, fail = null } = {}) {
    const elements = Object.fromEntries(IDS.map((id) => [id, {
        hidden: true, disabled: false, textContent: '', style: {}, on: {},
        addEventListener(type, fn) { this.on[type] = fn; },
    }]));
    const calls = [];
    const go = vi.fn();
    const toast = vi.fn();
    const askLogin = vi.fn();
    const doc = {
        visibilityState: 'visible', on: {},
        getElementById: (id) => elements[id] || null,
        addEventListener(type, fn) { this.on[type] = fn; },
        removeEventListener(type) { delete this.on[type]; },
    };
    const open = initGardenLink({
        env, go, toast, askLogin,
        doc,
        isSignedIn: () => signedIn,
        errorText: (_error, fallback) => fallback,
        confirmEnd: () => sayYes,
        call: async (name, data) => {
            calls.push([name, data]);
            if (fail === name) throw new Error('down');
            return name === 'startGardenLink' ? { code: 'ABC234', ticket: TICKET } : { linked };
        },
    });
    const el = (name) => elements[`garden-link-${name}`];
    const click = async (name) => el(name).on.click({ currentTarget: el(name), target: el(name) });
    return { el, click, calls, go, toast, askLogin, open, doc };
}

describe('해빛 정원 카드', () => {
    it('처음이면 동의 화면을 먼저 보이고, 동의해야 코드를 만들어 보낸다', async () => {
        const s = screen();
        await s.click('open');
        expect(s.el('modal').style.display).toBe('flex');
        expect(s.go).not.toHaveBeenCalled();
        expect(s.calls.map(([name]) => name)).toEqual(['getGardenLink']);
        await s.click('agree');
        expect(s.calls.at(-1)).toEqual(['startGardenLink', { consentVersion: GARDEN_CONSENT_VERSION }]);
        expect(s.go).toHaveBeenCalledWith(`http://localhost:3000/connect/habitschool#code=${TICKET}`);
        expect(s.el('code').textContent).toBe('ABC234');
        expect(s.el('code-box').hidden).toBe(false);
    });

    it('새 창에서 연결하고 돌아오면 카드가 연결됨으로 바뀌고 코드를 치운다', async () => {
        const s = screen({ linked: true });
        await s.click('agree');
        expect(s.el('code-box').hidden).toBe(false);
        s.doc.visibilityState = 'hidden';
        s.doc.on.visibilitychange();
        expect(s.calls).toHaveLength(1);
        s.doc.visibilityState = 'visible';
        s.doc.on.visibilitychange();
        await new Promise((resolve) => setTimeout(resolve));
        expect(s.el('state').textContent).toBe('연결되어 있어요.');
        expect(s.el('code-box').hidden).toBe(true);
        expect(s.doc.on.visibilitychange).toBeUndefined();
    });

    it('게임은 새 창에서 열고, 브라우저가 막으면 지금 창에서 연다', () => {
        const opened = { opener: 'app' };
        const win = { open: vi.fn(() => opened), location: { assign: vi.fn() } };
        openGameWindow('https://x.test/', win);
        expect(win.open).toHaveBeenCalledWith('https://x.test/', '_blank');
        expect(opened.opener).toBe(null);
        expect(win.location.assign).not.toHaveBeenCalled();
        win.open = vi.fn(() => null);
        openGameWindow('https://x.test/', win);
        expect(win.location.assign).toHaveBeenCalledWith('https://x.test/');
        expect(readRepoFile('js/app-core.js')).toContain('go: openGameWindow,');
    });

    it('취소하면 아무것도 만들지 않는다', async () => {
        const s = screen();
        await s.click('open');
        await s.click('cancel');
        expect(s.el('modal').style.display).toBe('none');
        expect(s.calls).toHaveLength(1);
    });

    it('이미 이어졌으면 묻지 않고 정원을 연다', async () => {
        const s = screen({ linked: true });
        await s.click('open');
        expect(s.go).toHaveBeenCalledWith('http://localhost:3000/connect/habitschool');
        expect(s.el('end').hidden).toBe(false);
    });

    it('내 기록의 정원 문도 같은 길을 간다. 운영에서 닫혀 있으면 길이 없다', async () => {
        const s = screen();
        const button = { disabled: false };
        await s.open(button);
        expect(s.el('modal').style.display).toBe('flex');
        expect(s.go).not.toHaveBeenCalled();
        expect(button.disabled).toBe(false);
        // 오늘 기록해야 열리는 문이라, 동의 창을 거쳐도 그 표시가 남는다. 프로필 카드로 가면 없다.
        await s.click('agree');
        expect(s.go.mock.lastCall[0]).toMatch(/#code=.+&rec=1$/);
        await s.click('open');
        await s.click('agree');
        expect(s.go.mock.lastCall[0]).not.toContain('rec=');
        const again = screen({ linked: true });
        await again.open({ disabled: false });
        expect(again.go).toHaveBeenCalledWith('http://localhost:3000/connect/habitschool#rec=1');
        expect(screen({ env: 'prod' }).open === null).toBe(!GARDEN_LINK_OPEN_IN_PROD);
    });

    it('로그인하지 않았으면 로그인부터', async () => {
        const s = screen({ signedIn: false });
        await s.click('open');
        expect(s.askLogin).toHaveBeenCalled();
        expect(s.calls).toEqual([]);
    });

    it('끊기는 한 번 더 묻는다', async () => {
        const no = screen({ linked: true, sayYes: false });
        await no.click('end');
        expect(no.calls).toEqual([]);
        const yes = screen({ linked: true });
        await yes.click('end');
        expect(yes.calls).toEqual([['endGardenLink', undefined]]);
        expect(yes.el('end').hidden).toBe(true);
    });

    it('서버가 실패하면 알리고 단추를 다시 살린다', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const s = screen({ fail: 'startGardenLink' });
        await s.click('agree');
        expect(s.toast).toHaveBeenCalled();
        expect(s.go).not.toHaveBeenCalled();
        expect(s.el('agree').disabled).toBe(false);
        log.mockRestore();
    });

    it('표는 주소의 # 뒤에만 싣는다', () => {
        const url = new URL(gardenUrl('prod', TICKET));
        expect(url.origin).toBe('https://game.habitschool.kr');
        expect(url.search).toBe('');
        expect(url.hash).toBe(`#code=${TICKET}`);
        // 앱에서 연 것만 표시한다. 표시는 # 앞에, 표는 그대로 # 뒤에.
        expect(gardenUrl('prod', TICKET, true)).toBe(`https://game.habitschool.kr/connect/habitschool?from=app#code=${TICKET}`);
    });
});

describe('화면과 서버가 맞는지', () => {
    it('카드는 숨은 채로 시작하고 코드가 쓰는 자리가 모두 있다', () => {
        for (const html of [HTML, EN_HTML]) {
            for (const id of IDS) expect(html.split(`id="${id}"`).length, id).toBe(2);
            expect(html).toMatch(/id="garden-link-card" hidden>/);
        }
        expect(readRepoFile('styles-en.css')).toContain('html.locale-en .garden-link-card,');
    });

    it('동의 화면이 받는 곳, 알려 주는 것, 쓰는 곳, 기간, 거부할 수 있음을 말한다', () => {
        const modal = HTML.split('id="garden-link-modal"')[1].split('id="garden-link-agree"')[0];
        for (const text of ['받는 곳', '알려 주는 것', '쓰는 곳', '기간', '워치로 채워진 기록 포함', '함께 운영하는', '이름은 보내지 않아요', '동의하지 않아도']) {
            expect(modal).toContain(text);
        }
    });

    it('동의 버전이 서버와 같다', () => {
        expect(readRepoFile('functions/garden-link.js')).toContain(`const GARDEN_CONSENT_VERSION = ${GARDEN_CONSENT_VERSION};`);
    });

    it('개인정보처리방침을 고치기 전에는 운영에서 열지 않는다', () => {
        expect(isGardenLinkOpen('prod')).toBe(GARDEN_LINK_OPEN_IN_PROD);
        expect(isGardenLinkOpen('staging')).toBe(true);
        const ready = readRepoFile('privacy.html').includes('해빛 정원') && readRepoFile('en/privacy.html').includes('Haebit Garden');
        expect(GARDEN_LINK_OPEN_IN_PROD && !ready, 'tasks/2026-12-22_해빛정원_연결.md 의 방침 초안을 먼저 넣는다').toBe(false);
    });
});
