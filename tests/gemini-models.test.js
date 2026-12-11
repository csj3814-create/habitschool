import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 2026-12-11: 구글이 gemini-2.5-flash 를 말없이 3.5-flash-lite 로 돌려 답하고 있었다. 이름을 한 곳에 고정한다.
// 3.x 는 thinkingBudget: 0 을 400 으로 거절하므로, 어느 한 곳이라도 옛 설정이 남으면 그 분석만 멈춘다.
const require = createRequire(import.meta.url);
const models = require('../functions/gemini-models.js');

const SOURCES = readdirSync('functions')
    .filter((name) => name.endsWith('.js') && name !== 'gemini-models.js')
    .map((name) => ({ name, source: readRepoFile(`functions/${name}`) }));
const calls = SOURCES.flatMap(({ name, source }) => source.split('getGenerativeModel({').slice(1)
    .map((rest) => ({ name, body: rest.slice(0, rest.indexOf('});')) })));

describe('Gemini 모델', () => {
    it('모델 이름과 생각 설정은 gemini-models.js 에만 있다', () => {
        for (const { name, source } of SOURCES) {
            expect(source, name).not.toMatch(/["'`]gemini-\d/);
            expect(source, name).not.toMatch(/thinkingBudget|thinkingLevel/);
        }
    });

    it('모든 호출이 정한 모델과 생각 끄기를 함께 쓴다', () => {
        expect(calls.length).toBeGreaterThanOrEqual(11);
        for (const { name, body } of calls) {
            expect(body, name).toMatch(/model: GEMINI_MODEL(_BLOOD_TEST)?,/);
            expect(body, name).toContain('thinkingConfig: GEMINI_THINKING_OFF');
        }
    });

    it('상위 모델은 혈액검사 한 곳에서만 쓴다', () => {
        expect(calls.filter(({ body }) => body.includes('model: GEMINI_MODEL_BLOOD_TEST,'))).toHaveLength(1);
        const fn = readRepoFile('functions/runtime.js').split('exports.analyzeBloodTest = onCall(')[1].split('\n);\n')[0];
        expect(fn).toContain('model: GEMINI_MODEL_BLOOD_TEST,');
    });

    it('3.x 가 받는 생각 끄기 설정이다', () => {
        expect(models.GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
        expect(models.GEMINI_MODEL_BLOOD_TEST).toBe('gemini-3.6-flash');
        expect(models.GEMINI_THINKING_OFF).toEqual({ thinkingLevel: 'minimal' });
    });

    it('혈액검사는 한국어·영어 모두 가장 최근 검사 칸을 읽으라고 한다', () => {
        const runtime = readRepoFile('functions/runtime.js');
        const ko = runtime.split('const BLOOD_TEST_ANALYSIS_PROMPT = `')[1].split('`;')[0];
        const en = runtime.split('const BLOOD_TEST_ANALYSIS_PROMPT_EN = `')[1].split('`;')[0];
        expect(ko).toContain('가장 최근 검사일의 칸');
        expect(en).toContain('the column of the most recent test date');
    });
});
