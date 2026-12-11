import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 2026-12-11 스테이징: 휴대폰에 남은 옛 index.html 과 새 auth.js 가 섞였다. 동의 창은 지난번(8월) 바뀐 점을
// 보여 주는데, 누르면 새 판본(2026-12-11)에 동의한 것으로 적힌다. 본 적 없는 내용에 동의한 기록이 된다.
const AUTH = readRepoFile('js/auth.js');
const VERSION = AUTH.match(/const CONSENT_DOC_VERSION = '([^']+)';/)[1];
const SOURCE = AUTH.slice(AUTH.indexOf('const hasCurrentReconsentNotice'), AUTH.indexOf('function openReconsentModal('));

function fakeModal(version, label) {
    const parts = {
        '#reconsent-head-refresh': { label: `${label} 제목` },
        '.reconsent-changes': { label: `${label} 목록`, hidden: false, getAttribute: () => version }
    };
    for (const [selector, node] of Object.entries(parts)) {
        node.replaceWith = (next) => { parts[selector] = next; };
    }
    return { parts, querySelector: (selector) => parts[selector] || null };
}

async function run({ shown, fetched, english = false }) {
    const calls = { fetch: [], translated: 0 };
    const refresh = new Function('CONSENT_DOC_VERSION', 'fetch', 'DOMParser', 'document', 'isEnglishLocale', 'applyDomTranslations', 'console',
        `${SOURCE}\nreturn refreshStaleReconsentNotice;`)(
        VERSION,
        async (url, options) => {
            calls.fetch.push([url, options.cache]);
            if (!fetched) throw new Error('offline');
            return { text: async () => '' };
        },
        class { parseFromString() { return { getElementById: () => fetched }; } },
        { importNode: (node) => node },
        () => english,
        () => { calls.translated += 1; },
        { warn: () => {} }
    );
    await refresh(shown);
    return calls;
}

describe('동의 창은 지금 판본의 바뀐 점만 보여 준다', () => {
    it('화면에 적힌 판본과 기록하는 판본이 같다(한국어·영어)', () => {
        for (const page of ['index.html', 'en/index.html']) {
            expect(readRepoFile(page), page).toContain(`<ul class="reconsent-changes" data-doc-version="${VERSION}">`);
        }
    });

    it('화면이 지금 것이면 아무것도 하지 않는다', async () => {
        const shown = fakeModal(VERSION, '지금');
        const calls = await run({ shown, fetched: null });
        expect(calls.fetch).toEqual([]);
        expect(shown.parts['.reconsent-changes'].hidden).toBe(false);
    });

    it('화면이 옛것이면 새 화면에서 제목과 목록을 가져온다', async () => {
        const shown = fakeModal(null, '옛');
        const calls = await run({ shown, fetched: fakeModal(VERSION, '새') });
        expect(calls.fetch).toEqual([['/', 'reload']]);
        expect(shown.parts['#reconsent-head-refresh'].label).toBe('새 제목');
        expect(shown.parts['.reconsent-changes']).toMatchObject({ label: '새 목록', hidden: false });
        expect(calls.translated).toBe(1);
        expect((await run({ shown: fakeModal(null, '옛'), fetched: fakeModal(VERSION, '새'), english: true })).fetch[0][0]).toBe('/en');
    });

    it('못 가져오거나 받은 것도 옛것이면 옛 목록을 감춘 채로 둔다', async () => {
        for (const fetched of [null, fakeModal('2026-08-15', '더 옛')]) {
            const shown = fakeModal(null, '옛');
            await run({ shown, fetched });
            expect(shown.parts['.reconsent-changes']).toMatchObject({ label: '옛 목록', hidden: true });
        }
    });

    it('재동의일 때만, 창을 보이기 전에 확인한다', () => {
        const open = AUTH.split('function openReconsentModal(user, userData = {}, { firstTime = false } = {}) {')[1].split('\n}')[0];
        const check = open.indexOf('if (!firstTime) refreshStaleReconsentNotice(modal);');
        expect(check).toBeGreaterThan(-1);
        expect(open.indexOf("modal.style.display = 'flex';")).toBeGreaterThan(check);
    });
});
