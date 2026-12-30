import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { askChoice, askConfirm, isAskOpen, showNotice, splitConfirmText, ASK_CONFIRM_GUARD_MS } from '../js/ask-confirm.js';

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

    const settled = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };

    it('asks a different question after the open one is answered, instead of refusing it', async () => {
        const first = ask();
        const second = askConfirm({ text: '바꿀까요?', okLabel: '바꾸기', tone: 'go' });
        expect(dialogs()).toHaveLength(1);
        expect(isAskOpen()).toBe(true);
        pastGuard();
        clickOn(buttons()[0]);
        await first;
        await settled();
        const [cancel, ok] = buttons();
        expect([cancel.textContent, ok.textContent]).toEqual(['취소', '바꾸기']);
        expect(ok.className).toContain('confirm');
        expect(ok.className).not.toContain('delete');
        pastGuard();
        clickOn(ok);
        await expect(second).resolves.toBe(true);
        expect(isAskOpen()).toBe(false);
    });

    it('a notice has one button and waits its turn', async () => {
        const first = ask();
        const notice = showNotice({ text: '20MB 이하만 올릴 수 있어요.' });
        pastGuard();
        clickOn(buttons()[0]);
        await first;
        await settled();
        expect(buttons().map((button) => button.textContent)).toEqual(['확인했어요']);
        pastGuard();
        clickOn(buttons()[0]);
        await notice;
        expect(dialogs()).toHaveLength(0);
    });

    it('a choice answers the picked value, or null when nothing is picked', async () => {
        const pick = () => askChoice({ text: '왜요?', choices: [{ label: 'A', value: 'a' }, { label: 'B', value: 'b' }] });
        const first = pick();
        expect(buttons().map((button) => button.textContent)).toEqual(['A', 'B', '취소']);
        pastGuard();
        clickOn(buttons()[1]);
        await expect(first).resolves.toBe('b');
        const second = pick();
        pastGuard();
        clickOn(dialogs()[0]);
        await expect(second).resolves.toBeNull();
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
            // 답을 넘겨주는 곳(return · => · answer =)은 부른 쪽이 기다린다.
            const loose = source.split('\n').filter((line) => /askConfirm\(/.test(line)
                && !/(await|return|=>|answer =) askConfirm\(/.test(line));
            expect(loose).toEqual([]);
        });
        expect(CORE).toContain('if (!(await confirmBodyCompositionImport(parsed, rows))) return 0;');
        expect(read('js/garden-link.js')).toContain('if (!(await confirmEnd(');
    });

    it('no member screen opens a browser window, except where the app window cannot load', () => {
        const allowed = new Set(['ask-confirm.js', 'pwa-install.js']);
        const found = readdirSync(new URL('../js/', import.meta.url))
            .filter((name) => name.endsWith('.js') && !name.startsWith('admin') && !allowed.has(name))
            .flatMap((name) => read(`js/${name}`).split('\n')
                .filter((line) => /(^|[^\w.])(window\.)?(alert|confirm|prompt)\(/.test(line) && !/^\s*(\/\/|\*)/.test(line))
                .map((line) => `${name}: ${line.trim()}`));
        expect(found).toEqual([]);
    });

    it('a photo from another day is asked about once, not again for each meal slot', () => {
        expect(CORE).toContain('fallbackMismatchEntries.forEach((entry) => _mediaDateAccepted.add(getMediaDateKey(entry.file, validDate)));');
        expect(CORE).toContain('if (_mediaDateAccepted.has(key)) return true;');
    });

    it('two photos from the same other day share one answer instead of the second being dropped', async () => {
        const from = CORE.indexOf('const _mediaDateAccepted');
        const source = CORE.slice(from, CORE.indexOf('window.previewDynamicVid', from));
        const answers = [];
        const asked = vi.fn(() => new Promise((resolve) => answers.push(resolve)));
        const check = new Function('askConfirm', 't', `${source}\nreturn confirmMediaDateMismatch;`)(asked, (key) => key);
        const photo = (name) => ({ name, size: 1, lastModified: 1 });

        const both = [check(photo('a'), '2026-12-30', '2026-12-31'), check(photo('b'), '2026-12-30', '2026-12-31')];
        expect(asked).toHaveBeenCalledOnce();
        answers[0](true);
        await expect(Promise.all(both)).resolves.toEqual([true, true]);
        await expect(check(photo('b'), '2026-12-30', '2026-12-31')).resolves.toBe(true);
        expect(asked).toHaveBeenCalledOnce();

        const third = check(photo('c'), '2026-12-30', '2026-12-31');
        expect(asked).toHaveBeenCalledTimes(2);
        answers[1](false);
        await expect(third).resolves.toBe(false);
    });

    it('is saved for offline use', () => {
        expect(read('sw.js')).toMatch(/'\.\/js\/ask-confirm\.js\?v=\d+'/);
    });
});
