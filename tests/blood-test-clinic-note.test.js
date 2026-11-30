import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 혈액검사 분석은 결과지를 읽어 주는 도우미다. 이상 수치가 있으면 "병원에서 확인" 한 줄을
// AI 문장에 맡기지 않고 코드로 붙인다(2026-11-30).

const require = createRequire(import.meta.url);
const { withBloodTestClinicNote, BLOOD_TEST_CLINIC_NOTE } = require('../functions/blood-test-profile.js');
const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RUNTIME = readFileSync(resolve(ROOT_DIR, 'functions/runtime.js'), 'utf8');

const abnormal = {
    metrics: {
        glucose: { value: 131, status: 'abnormal' },
        hdl: { value: 55, status: 'normal' },
    },
    advice: '식이섬유를 늘려 보세요.',
};

describe('혈액검사 병원 확인 문장', () => {
    it('이상 수치가 있으면 조언 끝에 붙인다', () => {
        const out = withBloodTestClinicNote(abnormal, 'ko');
        expect(out.advice).toBe(`식이섬유를 늘려 보세요. ${BLOOD_TEST_CLINIC_NOTE.ko}`);
        expect(abnormal.advice).toBe('식이섬유를 늘려 보세요.');
    });

    it('영어 회원에게는 영어로 붙인다', () => {
        expect(withBloodTestClinicNote(abnormal, 'en').advice).toContain(BLOOD_TEST_CLINIC_NOTE.en);
    });

    it('조언이 비어 있어도 문장은 남는다', () => {
        expect(withBloodTestClinicNote({ ...abnormal, advice: '' }, 'ko').advice).toBe(BLOOD_TEST_CLINIC_NOTE.ko);
    });

    it('경계·정상뿐이면 붙이지 않는다', () => {
        const borderline = { metrics: { hba1c: { status: 'borderline' }, ldl: { status: 'normal' } }, advice: 'a' };
        expect(withBloodTestClinicNote(borderline, 'ko')).toBe(borderline);
    });

    it('대소문자·공백이 섞인 status 도 이상으로 읽는다', () => {
        const odd = { metrics: { alt: { status: ' Abnormal ' } }, advice: 'a' };
        expect(withBloodTestClinicNote(odd, 'ko').advice).toContain(BLOOD_TEST_CLINIC_NOTE.ko);
    });

    it('두 번 붙이지 않는다', () => {
        const once = withBloodTestClinicNote(abnormal, 'ko');
        expect(withBloodTestClinicNote(once, 'ko').advice).toBe(once.advice);
    });

    it('서버는 저장 전에 이 함수를 거치고, 프롬프트는 진단하지 않는 도우미로 시작한다', () => {
        expect(RUNTIME).toContain('const analysis = withBloodTestClinicNote(JSON.parse(jsonStr), locale);');
        expect(RUNTIME).not.toContain('임상병리 전문의 AI');
        expect(RUNTIME).not.toContain('You are a clinical-pathology AI');
        expect(RUNTIME).toContain('진단이나 처방은 하지 않습니다.');
    });
});
