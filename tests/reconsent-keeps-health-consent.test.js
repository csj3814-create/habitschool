import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 2026-12-11 대표 결정: 건강정보에 이미 동의한 회원에게는 동의 창에서 그 칸을 뺀다.
// 묻지 않았으니 기록(처음 동의한 시각·판본)도 건드리지 않는다. 동의하지 않았던 회원에게는 빈칸으로 묻는다.
const AUTH = readRepoFile('js/auth.js');
const between = (start, end) => {
    const from = AUTH.indexOf(start);
    expect(from, start).toBeGreaterThan(-1);
    return AUTH.slice(from, AUTH.indexOf(end, from));
};
const SOURCE = [
    between('const CONSENT_DOC_VERSION', '\nconst CONSENT_IDS'),
    between('function buildConsentRecordFromSelection(', '\n// ===== 약관 개정 재동의'),
    between('const CONSENT_SAVE_TIMEOUT_MS', '\n/**').split('\nlet _reconsentUser')[0],
    between('let _reconsentUser = null;', '\n\n'),
    between('function collectReconsentSelection()', '// 잠긴 동의 버튼을 눌렀을 때'),
    between('function bindReconsentListeners()', '// 화면(index.html)은 휴대폰에 남은 옛것인데'),
    between('function openReconsentModal(', 'window.submitReconsent = '),
    between('window.submitReconsent = ', '\n};') + '\n};'
].join('\n');

function screen() {
    const make = (id, required) => {
        const row = { hidden: false };
        return {
            id, required, checked: false, disabled: false, row, listeners: [],
            closest: () => row,
            addEventListener(_type, fn) { this.listeners.push(fn); },
            tap() { this.checked = !this.checked; this.listeners.forEach((fn) => fn()); }
        };
    };
    const boxes = {
        'reconsent-all': make('reconsent-all'), 'reconsent-terms': make('reconsent-terms', true),
        'reconsent-privacy': make('reconsent-privacy', true), 'reconsent-age': make('reconsent-age', true),
        'reconsent-sensitive': make('reconsent-sensitive')
    };
    const list = Object.values(boxes);
    const note = { hidden: false };
    const els = {
        ...boxes,
        'reconsent-box': {
            dataset: {},
            querySelectorAll: (selector) => (selector.includes('required') ? list.filter((el) => el.required) : list)
        },
        'reconsent-submit': { disabled: false, setAttribute() {}, classList: { toggle() {} } },
        'reconsent-modal': { style: {}, querySelector: (selector) => (selector === '.consent-note' ? note : null) }
    };
    const writes = [];
    const window = {};
    const env = {
        window, db: {}, auth: { currentUser: { uid: 'u1' } },
        document: { getElementById: (id) => els[id] || null, querySelectorAll: () => [] },
        t: (key) => key, isEnglishLocale: () => false, showToast() {}, refreshStaleReconsentNotice() {},
        reportMissingReconsent: () => list.some((el) => el.required && !el.checked),
        doc: (_db, col, id) => `${col}/${id}`,
        setDoc: async (path, data, options) => { writes.push({ path, data, options }); },
        withAsyncTimeout: (promise) => promise, setTimeout: () => 0
    };
    const open = new Function(...Object.keys(env), `${SOURCE}\nreturn openReconsentModal;`)(...Object.values(env));
    return { open: (consents) => open({ uid: 'u1' }, { consents }, {}), boxes, note, writes, window };
}

const OLD = { agreed: true, at: '2026-08-20T01:00:00.000Z', firstAgreedAt: '2026-08-20T01:00:00.000Z', version: '2026-08-15' };
const REQUIRED = { terms: OLD, privacy: OLD, age14: OLD };
const tapRequired = (s) => ['reconsent-terms', 'reconsent-privacy', 'reconsent-age'].forEach((id) => s.boxes[id].tap());

describe('건강정보에 이미 동의한 회원', () => {
    it('그 칸과 안내가 보이지 않고, 예전 동의 기록을 건드리지 않는다', async () => {
        const s = screen();
        s.open({ ...REQUIRED, sensitive: OLD });
        expect(s.boxes['reconsent-sensitive'].row.hidden).toBe(true);
        expect(s.note.hidden).toBe(true);
        tapRequired(s);
        expect(s.boxes['reconsent-all'].checked).toBe(true);
        await s.window.submitReconsent();
        expect(Object.keys(s.writes[0].data.consents).sort()).toEqual(['age14', 'privacy', 'terms']);
        expect(s.writes[0].options).toEqual({ merge: true });
        expect(s.window._sensitiveConsentAgreed).toBe(true);
    });

    it('「전체 동의」를 켰다 꺼도 건강정보 동의는 풀리지 않는다', async () => {
        const s = screen();
        s.open({ ...REQUIRED, sensitive: OLD });
        s.boxes['reconsent-all'].tap();
        s.boxes['reconsent-all'].tap();
        expect(s.boxes['reconsent-sensitive'].checked).toBe(true);
        tapRequired(s);
        expect(s.boxes['reconsent-all'].checked).toBe(true);
        await s.window.submitReconsent();
        expect(s.writes[0].data.consents).not.toHaveProperty('sensitive');
        expect(s.window._sensitiveConsentAgreed).toBe(true);
    });
});

describe('동의하지 않았거나 철회한 회원', () => {
    for (const [name, sensitive] of [['거부', { agreed: false, at: null }], ['기록 없음', undefined]]) {
        it(`빈칸으로 묻고, 고르지 않으면 동의하지 않은 것으로 남는다 (${name})`, async () => {
            const s = screen();
            s.open({ ...REQUIRED, sensitive });
            expect(s.boxes['reconsent-sensitive']).toMatchObject({ checked: false, disabled: false });
            expect(s.boxes['reconsent-sensitive'].row.hidden).toBe(false);
            expect(s.note.hidden).toBe(false);
            tapRequired(s);
            await s.window.submitReconsent();
            expect(s.writes[0].data.consents.sensitive).toMatchObject({ agreed: false, at: null });
            expect(s.window._sensitiveConsentAgreed).toBe(false);
        });
    }

    it('이번에 고르면 오늘 동의한 것으로 적힌다', async () => {
        const s = screen();
        s.open({ ...REQUIRED, sensitive: { agreed: false, at: null } });
        s.boxes['reconsent-all'].tap();
        await s.window.submitReconsent();
        const { sensitive } = s.writes[0].data.consents;
        expect(sensitive.agreed).toBe(true);
        expect(sensitive.firstAgreedAt).toBe(sensitive.at);
        expect(s.window._sensitiveConsentAgreed).toBe(true);
    });
});
