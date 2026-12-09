import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KO_MESSAGES } from '../js/i18n-ko.js';
import { EN_MESSAGES } from '../js/i18n-en.js';
import { t } from '../js/i18n.js';
import { DIET_CHECK_KEYS, summarizeDietChecks, bestDietCheckImprovement } from '../js/diet-checks.js';
import { readRawRepoFile } from './source-helpers.js';

// 2026-12-09 대표 결정 2 (운영 제보 abPiZtWxq2TKYrR507wG, 12-06 대표 본인):
// "나트륨 낮음으로 해서 긍정신호의 개수를 세는 것으로 바꾸자"
// → 4주 결과지 「🤖 AI가 본 4주」 식단 칸의 「🧂 나트륨 높음」(짠 날·빨간 칸·「n일」)을
//   「🧂 나트륨 적당」으로, 다른 4줄처럼 통과한 날을 초록 칸·「n/28일」로 센다.
//   통과 = 그날 끼니 절반 이상이 checks.sodium 통과(높음이 아닌 끼니). 등급·포인트·저장 값은 그대로.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const APP = readRawRepoFile('js/app-core.js');

function loadRenderer() {
    const start = APP.indexOf('function reportDietCellClass(');
    const end = APP.indexOf('const REPORT_PRINT_TOP_SECTIONS', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return Function(
        't', 'escapeHtml', 'DIET_CHECK_KEYS', 'bestDietCheckImprovement',
        `${APP.slice(start, end)}\nreturn renderReportDietChecks;`
    )(t, (v) => String(v ?? ''), DIET_CHECK_KEYS, bestDietCheckImprovement);
}

function onPath(pathname) {
    globalThis.window = { location: { pathname, origin: 'https://habitschool.web.app' } };
}

afterEach(() => {
    delete globalThis.window;
});

const all = (value) => ({ vegetables: value, protein: value, ultraprocessed: value, carbs: value, sodium: value });
const meal = (checks) => ({ version: 2, mealType: 'meal', checks, grade: 'B' });
const day = (date, ...meals) => ({
    date,
    dietAnalysis: Object.fromEntries(meals.map((m, i) => [['breakfast', 'lunch', 'dinner'][i], m]))
});
const salty = () => meal({ ...all(true), sodium: false });
const fine = () => meal(all(true));

// 1주: 짠 날 2일(통과 0) · 4주: 짠 끼니가 절반 미만인 날 3일(통과 3). 다른 체크는 늘 통과라 늘어난 줄은 나트륨뿐이다.
const LOGS = [
    day('2026-11-11', salty()),
    day('2026-11-12', salty(), salty(), fine()), // 3끼 중 1끼만 통과 → 통과 아님
    day('2026-12-02', fine()),
    day('2026-12-03', salty(), fine()), // 2끼 중 1끼 통과 → 절반이라 통과
    day('2026-12-04', fine(), fine(), salty()),
];
const START = '2026-11-11';

function rowOf(html, label) {
    const rows = html.split('<div class="report-diet-row">').slice(1);
    // 마지막 줄 뒤에는 줄바꿈과 추세·안내가 붙는다 — 줄 하나만 남긴다.
    return rows.map((row) => row.split('\n')[0]).find((row) => row.startsWith(`<span>${label}</span>`));
}

describe('4주 결과지 식단 칸 — 「나트륨 적당」 (2026-12-09)', () => {
    it('나트륨도 같은 셈: 그날 끼니 절반 이상이 통과한 날', () => {
        const s = summarizeDietChecks(LOGS, START);
        expect(s.days).toBe(5);
        expect(s.weekDays).toEqual([2, 0, 0, 3]);
        expect(s.checks.sodium.passDays).toBe(3);
        expect(s.checks.sodium.weeks).toEqual([0, 0, 0, 3]);
        expect(bestDietCheckImprovement(s)).toEqual({ key: 'sodium', fromWeek: 1, toWeek: 4, from: 0, to: 3, gain: 3 });
    });

    it('한국어: 줄 이름 「🧂 나트륨 적당」, 초록 칸에 통과한 날, 「n/28일」', () => {
        onPath('/');
        const html = loadRenderer()(summarizeDietChecks(LOGS, START), 28);
        const row = rowOf(html, '🧂 나트륨 적당');
        expect(row).toBeTruthy();
        // 1주는 기록한 날 2일 중 통과 0일, 4주는 3일 모두 통과
        expect(row).toContain('<span class="report-diet-cell good-0">0</span>');
        expect(row).toContain('<span class="report-diet-cell good-2">3</span>');
        expect(row).toContain('<span class="report-diet-count">3/28일</span>');
        // 기록 없는 주는 빈 칸
        expect(row.match(/<span class="report-diet-cell good-0"><\/span>/g)).toHaveLength(2);
        expect(html).not.toContain('나트륨 높음');
        expect(html).not.toMatch(/\bbad\b|bad-\d/);
    });

    it('다섯 줄이 모두 같은 모양(통과한 날 / 28일)', () => {
        onPath('/');
        const html = loadRenderer()(summarizeDietChecks(LOGS, START), 28);
        for (const key of DIET_CHECK_KEYS) {
            const row = rowOf(html, KO_MESSAGES[`report.diet.check.${key}`]);
            expect(row, key).toMatch(/<span class="report-diet-count">\d+\/28일<\/span><\/div>$/);
        }
        // 칸 아래 안내(「칸 안 숫자는 그 주에 통과한 날 수예요…」)는 그대로 — 이제 다섯 줄 모두에 맞는 말이다.
        expect(html).toContain(KO_MESSAGES['report.diet.foot']);
    });

    it('추세 문장도 다른 줄과 같은 문장으로 나트륨을 고른다', () => {
        onPath('/');
        const html = loadRenderer()(summarizeDietChecks(LOGS, START), 28);
        expect(html).toContain('📈 「나트륨 적당」 날이 1주 0일에서 4주 3일로 늘었어요.');
        expect(html).not.toContain('짠 날이');
    });

    it('영어: 「🧂 Moderate sodium」, 같은 추세 문장', () => {
        onPath('/en');
        const html = loadRenderer()(summarizeDietChecks(LOGS, START), 28);
        const row = rowOf(html, '🧂 Moderate sodium');
        expect(row).toBeTruthy();
        expect(row).toContain('<span class="report-diet-count">3/28 days</span>');
        expect(html).toContain('📈 "Moderate sodium" days rose from 0 in week 1 to 3 in week 4.');
        expect(html).not.toMatch(/Salty|[가-힣]/);
    });
});

describe('사전과 스타일 정리', () => {
    it('나트륨 이름 키가 두 사전에 짝으로 있고, 짠 날 전용 키는 없다', () => {
        expect(KO_MESSAGES['report.diet.check.sodium']).toBe('🧂 나트륨 적당');
        expect(EN_MESSAGES['report.diet.check.sodium']).toBe('🧂 Moderate sodium');
        expect(KO_MESSAGES['report.diet.name.sodium']).toBe('나트륨 적당');
        expect(EN_MESSAGES['report.diet.name.sodium']).toBe('Moderate sodium');
        for (const key of ['report.diet.highDays', 'report.diet.trendSodium']) {
            expect(KO_MESSAGES).not.toHaveProperty(key);
            expect(EN_MESSAGES).not.toHaveProperty(key);
        }
        // 추세 문장은 report.diet.name.<체크> 로 이름을 붙인다 — 다섯 체크 모두 이름이 있어야 한다.
        for (const key of DIET_CHECK_KEYS) {
            expect(KO_MESSAGES[`report.diet.name.${key}`], key).toBeTruthy();
            expect(EN_MESSAGES[`report.diet.name.${key}`], key).toBeTruthy();
        }
    });

    it('결과지 코드에 나트륨만 거꾸로 세는 갈래가 없다', () => {
        const fn = APP.slice(APP.indexOf('function reportDietCellClass('), APP.indexOf('const REPORT_PRINT_TOP_SECTIONS'));
        expect(fn).not.toContain("key === 'sodium'");
        expect(fn).not.toContain('highDays');
        expect(fn).not.toContain('trendSodium');
    });

    it('빨간 칸 스타일은 없애고 초록 칸 스타일은 그대로', () => {
        const light = readFileSync(resolve(ROOT, 'styles-reports.css'), 'utf8');
        const dark = readFileSync(resolve(ROOT, 'styles-dark-mode.css'), 'utf8');
        for (const css of [light, dark]) {
            expect(css).not.toMatch(/\.report-diet-cell\.bad-\d/);
            expect(css).not.toContain('.report-diet-count.bad');
        }
        for (const level of [1, 2, 3, 4]) expect(light).toContain(`.report-diet-cell.good-${level} {`);
        expect(dark).toContain('body.dark-mode .report-diet-cell.good-0 {');
    });
});
