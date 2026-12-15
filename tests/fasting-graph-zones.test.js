import { describe, expect, it } from 'vitest';
import {
    bloodPressureStage, bmiStage, fastingYDomain, fastingZones, validHeightCm, visibleZones
} from '../js/fasting-graph-range.js';
import { calculateLE8Score } from '../js/le8-score.js';
import { readRepoFile } from './source-helpers.js';

// 2026-12-15 대표 요청: 그래프에 BMI 단계와 혈압 단계를 보인다.
const name = (key) => key.split('.').pop();

describe('단계 기준', () => {
    it('BMI 경계는 18.5 · 23 · 25 · 30 · 35', () => {
        // 키 200cm 이면 BMI 1 = 4kg
        expect(fastingZones('weight', 200).map((z) => z.from)).toEqual([0, 74, 92, 100, 120, 140]);
        expect(name(bmiStage(91.9, 200).key)).toBe('normal');
        expect(name(bmiStage(92, 200).key)).toBe('over');
        expect(name(bmiStage(100, 200).key)).toBe('obese1');
        expect(name(bmiStage(120, 200).key)).toBe('obese2');
    });

    it('키를 모르거나 입력 중이면 BMI 단계를 그리지 않는다', () => {
        for (const height of [null, undefined, '', '17', '999']) {
            expect(validHeightCm(height)).toBeNull();
            expect(fastingZones('weight', height)).toEqual([]);
            expect(bmiStage(70, height)).toBeNull();
        }
    });

    it('혈압은 수축기·이완기 중 무거운 쪽이 단계다', () => {
        const stage = (s, d) => name(bloodPressureStage(s, d));
        expect(stage(119, 79)).toBe('bpNormal');
        // 120/80 「이하」가 정상 (2026-12-15 대표)
        expect(stage(120, 80)).toBe('bpNormal');
        expect(stage(121, 80)).toBe('bpElevated');
        expect(stage(120, 81)).toBe('bpPre');
        expect(stage(130, 70)).toBe('bpPre');
        expect(stage(118, 90)).toBe('bpStage1');
        expect(stage(140, 70)).toBe('bpStage1');
        expect(stage(160, 70)).toBe('bpStage2');
        expect(stage(120, 100)).toBe('bpStage2');
        expect(bloodPressureStage(150, null)).toBeNull();
    });

    it('건강습관 점수와 같은 기준이다 — 정확히 120·80 인 값만 빼고', () => {
        const points = { bpNormal: 100, bpElevated: 75, bpPre: 50, bpStage1: 25, bpStage2: 0 };
        const factor = (result, pick) => Object.values(result).flatMap((v) => (v && typeof v === 'object' ? [v, ...Object.values(v)] : [])).find(pick);
        for (const s of [119, 121, 129, 130, 139, 140, 159, 160]) {
            for (const d of [79, 81, 89, 90, 99, 100]) {
                const le8 = factor(calculateLE8Score({}, [], { bpSystolic: s, bpDiastolic: d }), (v) => v?.systolic === s);
                expect(le8.score, `${s}/${d}`).toBe(points[name(bloodPressureStage(s, d))]);
            }
        }
        const word = { under: '저체중', normal: '정상', over: '과체중', obese1: '비만', obese2: '비만', obese3: '비만' };
        for (const kg of [73, 75, 91, 93, 99, 101, 121, 141]) {
            const le8 = factor(calculateLE8Score({ heightCm: 200, weight: kg }, [], { weight: kg }), (v) => Number.isFinite(v?.bmi));
            expect(le8.detail, `${kg}kg`).toContain(`아시아 기준 ${word[name(bmiStage(kg, 200).key)]}`);
        }
    });
});

describe('세로축', () => {
    it('가까운 경계는 보이게 넓히고, 먼 경계는 끌어오지 않는다', () => {
        const zones = fastingZones('bpSystolic');
        const near = fastingYDomain([112, 116], zones, 10);
        expect(near.max).toBeGreaterThan(120);
        expect(visibleZones(zones, near).map((z) => name(z.key))).toEqual(['bpNormal', 'bpElevated']);
        const far = fastingYDomain([98, 102], zones, 10);
        expect(far.max).toBeLessThan(110);
        expect(visibleZones(zones, far)).toHaveLength(1);
    });

    it('혈압이 높아도 낮아도 정상 칸이 보인다', () => {
        for (const [key, keep, sets] of [['bpSystolic', 120, [[168, 182], [142, 151], [95, 100]]], ['bpDiastolic', 80, [[101, 110], [55, 60]]]]) {
            for (const values of sets) {
                const zones = fastingZones(key);
                const names = visibleZones(zones, fastingYDomain(values, zones, 10, keep)).map((z) => name(z.key));
                expect(names[0], `${key} ${values}`).toBe('bpNormal');
                expect(names.length).toBeGreaterThan(1);
            }
        }
    });

    it('값이 모두 같아도 범위가 있다', () => {
        const domain = fastingYDomain([70, 70]);
        expect(domain.max).toBeGreaterThan(domain.min);
    });
});

it('키를 읽어 온 뒤 그래프를 다시 그린다', () => {
    expect(readRepoFile('js/auth.js')).toMatch(/el\('prof-height'\)\.value = prof\.heightCm \|\| '';\s+window\.refreshFastingChart\?\.\(\);/);
});
