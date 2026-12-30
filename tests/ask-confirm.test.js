import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { askConfirm, splitConfirmText, ASK_CONFIRM_GUARD_MS } from '../js/ask-confirm.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/** jsdom 없이 쓰는 아주 작은 화면 흉내. 실제 모양은 브라우저에서 본다. */
class FakeElement extends EventTarget {
    constructor(tag) { super(); this.tag = tag; this.children = []; this.attrs = {}; this.open = false; this.textContent = ''; }
    append(...nodes) { this.children.push(...nodes); nodes.forEach((node) => { node.parent = this; }); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter((node) => node !== this); }
    setAttribute(name, value) { this.attrs[name] = value; }
    focus() { document.activeElement = this; }
    showModal() { this.open = true; }
    close() { this.open = false; this.dispatchEvent(new Event('close')); }
}

const findAll = (node, test) => [...(test(node) ? [node] : []), ...node.children.flatMap((child) => findAll(child, test))];
const dialogs = () => document.body.children;
const buttons = () => findAll(dialogs()[0], (node) => node.tag === 'button');
function clickOn(target) {
    const event = new Event('click');
    Object.defineProperty(event, 'target', { value: target });
    dialogs()[0].dispatchEvent(event);
}

describe('askConfirm', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal('document', { body: new FakeElement('body'), createElement: (tag) => new FakeElement(tag), activeElement: null });
        vi.stubGlobal('window', new EventTarget());
        vi.stubGlobal('HTMLDialogElement', FakeElement);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const ask = () => askConfirm({ text: '이 댓글을 지울까요?\n지우면 되돌릴 수 없어요.', okLabel: '지우기', keepLabel: '그대로 두기' });
    const pastGuard = () => vi.advanceTimersByTime(ASK_CONFIRM_GUARD_MS + 1);

    it('uses the first line as the title and the rest as the body', () => {
        expect(splitConfirmText('가\n\n나\n다')).toEqual({ title: '가', body: '나\n다' });
        expect(splitConfirmText('한 줄')).toEqual({ title: '한 줄', body: '' });
    });

    it('starts on the safe button and answers true only for the action button', async () => {
        const answer = ask();
        const [keep, ok] = buttons();
        expect([keep.textContent, ok.textContent]).toEqual(['그대로 두기', '지우기']);
        expect(document.activeElement).toBe(keep);
        pastGuard();
        clickOn(ok);
        await expect(answer).resolves.toBe(true);
        expect(dialogs()).toHaveLength(0);
    });

    it('ignores the second tap of a double tap that opened it', async () => {
        const answer = ask();
        clickOn(buttons()[1]);
        expect(dialogs()).toHaveLength(1);
        pastGuard();
        clickOn(buttons()[0]);
        await expect(answer).resolves.toBe(false);
    });

    it.each([
        ['the backdrop', () => clickOn(dialogs()[0])],
        ['Escape or Android back', () => dialogs()[0].dispatchEvent(new Event('cancel'))],
        ['browser back', () => window.dispatchEvent(new Event('popstate'))]
    ])('keeps things as they are on %s', async (_name, act) => {
        const answer = ask();
        pastGuard();
        act();
        await expect(answer).resolves.toBe(false);
        expect(dialogs()).toHaveLength(0);
    });

    it('falls back to the browser window where <dialog> is missing', async () => {
        vi.stubGlobal('HTMLDialogElement', undefined);
        window.confirm = vi.fn(() => true);
        await expect(ask()).resolves.toBe(true);
        expect(window.confirm).toHaveBeenCalledOnce();
        expect(dialogs()).toHaveLength(0);
    });

    it('shows one question at a time, and can ask again afterwards', async () => {
        const first = ask();
        await expect(ask()).resolves.toBe(false);
        expect(dialogs()).toHaveLength(1);
        pastGuard();
        clickOn(buttons()[0]);
        await first;
        ask();
        expect(dialogs()).toHaveLength(1);
        dialogs()[0].dispatchEvent(new Event('cancel'));
    });
});

describe('removal actions ask in the app window, not the browser one', () => {
    const CORE = read('js/app-core.js');
    const AUTH = read('js/auth.js');
    const MARKET = read('js/reward-market.js');

    it.each([
        ['gallery.unshare.confirm', CORE], ['gallery.comment.deleteConfirm', CORE],
        ['friends.confirmCancel', CORE], ['friends.confirmRemove', CORE], ['habitGroup.leave.confirm', CORE],
        ['profile.held.deleteNowConfirm', AUTH], ['consent.revokeConfirm', AUTH], ['market.delete.confirm', MARKET]
    ])('%s', (key, source) => {
        expect(source).toMatch(new RegExp(`text: t\\('${key.replaceAll('.', '\\.')}'`));
        expect(source).not.toMatch(new RegExp(`confirm\\(t\\('${key.replaceAll('.', '\\.')}'`));
    });

    it('every askConfirm call is awaited', () => {
        [CORE, AUTH, MARKET].forEach((source) => {
            const calls = source.match(/askConfirm\(/g).length;
            expect(source.match(/await askConfirm\(/g)).toHaveLength(calls);
        });
    });

    it('is saved for offline use', () => {
        expect(read('sw.js')).toMatch(/'\.\/js\/ask-confirm\.js\?v=\d+'/);
    });
});
