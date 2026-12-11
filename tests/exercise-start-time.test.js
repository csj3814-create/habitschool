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

    // 2026-12-11 제보: 삼성 헬스 공유 그림에는 "12월 11일 오후 12:43" 만 있고 "시작" 이라는 말이 없어 시각을 비워 두었고,
    // 같은 달리기가 러닝 마일리지에 두 번 들어갔다. 설명만 더하면 여섯 장 중 한 장이 흔들렸고(5번 중 3번 빈칸),
    // 찍힌 글자를 먼저 옮겨 적게 하니 한국어 80번·영어 60번이 모두 맞았다.
    it('찍힌 날짜·시각을 먼저 옮겨 적고, "시작" 이라는 말이 없어도 시작 시각으로 읽는다', () => {
        const prompt = (name) => runtime.split(`const ${name} = `)[1].split('`;')[0];
        const ko = prompt('EXERCISE_ANALYSIS_PROMPT');
        const en = prompt('EXERCISE_ANALYSIS_PROMPT_EN');
        for (const text of [ko, en]) {
            const answer = text.slice(text.indexOf('"isExercise": true'));
            expect(answer.indexOf('"clockText"')).toBeGreaterThan(-1);
            expect(answer.indexOf('"clockText"')).toBeLessThan(answer.indexOf('"startTime"'));
        }
        expect(ko).toContain('**"시작" 이라는 말이 없어도 됩니다.**');
        expect(en).toContain('**It does not need a "start" label**');
        // 휴대폰 시계와 끝 시각을 시작으로 읽으면 다른 달리기가 마일리지에서 빠진다.
        expect(ko).toContain('끝(종료) 시각만 있을 때, 휴대폰 맨 위 상태 표시줄의 시계뿐일 때');
        expect(en).toContain("when the only clock is the phone's status bar");
    });
});
