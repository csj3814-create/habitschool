import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withJosa } from '../js/korean.js';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');
const APP = read('js/app-core.js');

// 2026-09-21 지적: "조사에 오타 있다. 5주 연속 배지를 이라고 하던지."
//
// 배지 안내가 "주간 달성를 얻었어요", "3주 연속를 얻었어요", "도전 정신를
// 얻었어요" 로 나가고 있었다. 셋 다 받침이 있어 '을' 이 맞는데 코드가 '를' 로
// 못 박혀 있었다.
describe('the particle follows the name, not the code', () => {
    it('gets the badge names in the screenshots right', () => {
        expect(withJosa('주간 달성', '을를')).toBe('주간 달성을');
        expect(withJosa('3주 연속', '을를')).toBe('3주 연속을');
        expect(withJosa('5주 연속', '을를')).toBe('5주 연속을');
        expect(withJosa('10주 연속', '을를')).toBe('10주 연속을');
        expect(withJosa('도전 정신', '을를')).toBe('도전 정신을');
    });

    it('still says 를 when there is no 받침', () => {
        expect(withJosa('기록왕', '을를')).toBe('기록왕을');
        expect(withJosa('해빛스쿨', '을를')).toBe('해빛스쿨을');
        expect(withJosa('챌린지', '을를')).toBe('챌린지를');
        expect(withJosa('미션 마스터', '을를')).toBe('미션 마스터를');
    });

    it('is used where the badge name is printed', () => {
        // 한국어 화면에서만 조사를 붙인다(E4-1). 다른 언어는 사전 문장.
        expect(APP).toContain("? `${withJosa(badge?.name || '배지', '을를')} 얻었어요`");
        expect(APP).not.toContain("}를 얻었어요`");
    });

    it('is used for the other two places that hardcoded it', () => {
        // 챌린지 완주 안내와 자산 내역 빈 화면도 같은 실수를 하고 있었다.
        // 2026-10-29(E6-5): 완주 제목은 사전 문장('{labelObj} 끝냈어요')에 조사 붙인 이름을 넣는다.
        expect(APP).toContain("labelObj: withJosa(label, '을를')");
        expect(APP).toContain("`${withJosa(title, '을를')} 확인하는 중입니다.`");
        expect(APP).toContain("`아직 ${withJosa(title, '이가')} 없습니다.`");
    });
});

// 2026-11-30: 숫자 끝자리를 읽는 소리. 0(십·백·천)은 받침이 있고, 1·7·8(일·칠·팔)은 ㄹ 받침이라 '로'.
// 처방 초안에 "8에서 10로", "71으로" 가 나갈 수 있었다.
describe('numbers take the particle their sound asks for', () => {
    it('reads 0 as 십·백·천 (받침 있음)', () => {
        expect(withJosa('10', '으로')).toBe('10으로');
        expect(withJosa('100', '을를')).toBe('100을');
        expect(withJosa('2,000', '으로')).toBe('2,000으로');
        expect(withJosa('2,001', '으로')).toBe('2,001로');
    });

    it('reads 1·7·8 as ㄹ 받침', () => {
        expect(withJosa('71', '으로')).toBe('71로');
        expect(withJosa('7', '으로')).toBe('7로');
        expect(withJosa('8', '이가')).toBe('8이');
        expect(withJosa('21', '와과')).toBe('21과');
        expect(withJosa('11', '은는')).toBe('11은');
    });

    it('keeps the ones that were already right', () => {
        expect(withJosa('22.3', '으로')).toBe('22.3으로');
        expect(withJosa('22.2', '으로')).toBe('22.2로');
        expect(withJosa('6', '으로')).toBe('6으로');
        expect(withJosa('9', '이가')).toBe('9가');
    });
});

describe('one copy of the rule, used by both sides', () => {
    it('lives in a module with no dependencies', () => {
        const korean = read('js/korean.js');
        expect(korean).not.toContain('import ');
        expect(korean).toContain('export function withJosa');
    });

    it('is what the admin console uses too', () => {
        // 관제탑에 같은 함수가 따로 있었다. 두 벌이면 한쪽만 고쳐진다.
        const admin = read('js/admin-utils.js');
        expect(admin).toContain("export { withJosa } from './korean.js';");
        expect(admin).not.toContain('const JOSA_TAIL_HAS_BATCHIM');
    });

    it('is cached by the service worker like the other modules', () => {
        expect(read('sw.js')).toMatch(/'\.\/js\/korean\.js\?v=\d+'/);
    });
});
