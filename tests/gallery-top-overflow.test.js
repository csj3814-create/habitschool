import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 2026-11-29 제보(prod IrV1CvkT3jRJz2hhX3AK): "내 게시물 반응이 길어져서 박스가 벗어나는 듯"
// 글씨를 크게 쓰는 폰에서 한 줄로 묶인 반응 줄이 화면보다 길어지고, 위 격자 칸(1fr = 최소 내용 너비)이
// 같이 넓어져 아래 「이번 주 열심 학생」 상자까지 오른쪽으로 잘렸다.
const CSS = readRepoFile('styles-features.css');

function rule(selector) {
    const at = CSS.indexOf(`${selector} {`);
    expect(at, selector).toBeGreaterThan(-1);
    return CSS.slice(at, CSS.indexOf('}', at));
}

describe('갤러리 위 상자가 화면 밖으로 넘치지 않는다', () => {
    it('위 격자 칸은 내용이 길어도 화면보다 넓어지지 않는다', () => {
        expect(rule('.gallery-top-grid')).toContain('grid-template-columns: minmax(0, 1fr);');
        // 휴대폰 너비 규칙도 1fr 로 되돌리지 않는다
        expect(CSS).not.toMatch(/\.gallery-top-grid\s*\{[^}]*grid-template-columns:\s*1fr;/);
    });

    it('반응 줄은 넘치면 다음 줄로 내려간다', () => {
        expect(rule('.gallery-slim-box .slim-row')).toContain('flex-wrap: wrap;');
        expect(rule('.gallery-slim-box .slim-stats')).toContain('flex-wrap: wrap;');
    });
});
