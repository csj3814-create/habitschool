import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runtime = readFileSync(resolve(ROOT_DIR, 'functions/runtime.js'), 'utf8');

// 2026-12-08 대표: 캡처와 워치 기록이 같은 달리기인지 "운동한 시각"으로 가린다.
// 그래서 운동 캡처 분석이 기록 화면의 시작 시각(startTime)을 읽어 둔다.
const src = 'function readClockTime(' + runtime.split('function readClockTime(')[1].split('\n}\n')[0] + '\n}';
// eslint-disable-next-line no-new-func
const readClockTime = new Function(`${src}; return readClockTime;`)();

describe('운동 시작 시각', () => {
    it('24시간 HH:MM 으로 맞춘다', () => {
        expect(readClockTime('17:55')).toBe('17:55');
        expect(readClockTime('7:05')).toBe('07:05');
        expect(readClockTime(' 00:00 ')).toBe('00:00');
    });

    it('못 읽었거나 말이 안 되는 시각은 null', () => {
        expect(readClockTime(null)).toBeNull();
        expect(readClockTime('')).toBeNull();
        expect(readClockTime('24:00')).toBeNull();
        expect(readClockTime('17:60')).toBeNull();
        expect(readClockTime('오후 5:55')).toBeNull();
    });

    it('한국어·영어 분석 지시 모두 시작 시각을 묻고, 분석 결과에 담는다', () => {
        expect(runtime).toContain('**시작 시각**(startTime)');
        expect(runtime).toContain('- startTime: the workout\'s start time as printed on a readout');
        expect(runtime).toContain('startTime: readClockTime(source.startTime),');
    });
});
