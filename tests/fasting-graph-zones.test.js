import { describe, expect, it } from 'vitest';
import {
    bloodPressureStage, bmiStage, fastingYDomain, fastingZones, glucoseStage, placeZoneLabel, validHeightCm, visibleZones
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

    it('공복 혈당은 100 미만 정상, 126부터 당뇨 범위, 70 미만은 낮음 — 건강습관 점수와 같다', () => {
        const word = { glucoseLow: '정상 범위', bpNormal: '정상 범위', glucosePre: '전당뇨 범위', glucoseDiabetic: '당뇨 범위' };
        const expected = { 69: 'glucoseLow', 70: 'bpNormal', 99: 'bpNormal', 100: 'glucosePre', 125: 'glucosePre', 126: 'glucoseDiabetic' };
        for (const [value, stage] of Object.entries(expected)) {
            expect(name(glucoseStage(value))).toBe(stage);
            expect(JSON.stringify(calculateLE8Score({}, [], { glucose: Number(value) }))).toContain(`mg/dL — ${word[stage]}`);
        }
        expect(glucoseStage(null)).toBeNull();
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
    it('수치가 높아도 낮아도 정상 칸이 보인다', () => {
        const cases = {
            bpSystolic: [[168, 182], [142, 151], [95, 100]],
            bpDiastolic: [[101, 110], [55, 60]],
            glucose: [[180, 240], [104, 110], [85, 92], [55, 62]],
            weight: [[121, 125], [76, 78], [60, 61], [45, 46]] // 키 170cm: 정상 53.5~66.5kg
        };
        for (const [key, sets] of Object.entries(cases)) {
            const zones = fastingZones(key, 170);
            for (const values of sets) {
                const domain = fastingYDomain(values, zones);
                const good = visibleZones(zones, domain).filter((z) => z.tone === 'good');
                expect(good, `${key} ${values}`).toHaveLength(1);
                // 한 줄로 스치는 것이 아니라 칸으로 보여야 한다
                expect((good[0].to - good[0].from) / (domain.max - domain.min)).toBeGreaterThan(0.09);
                expect(domain.min).toBeLessThan(values[0]);
                expect(domain.max).toBeGreaterThan(values[1]);
            }
        }
    });

    it('값이 모두 같아도 범위가 있다', () => {
        const domain = fastingYDomain([70, 70]);
        expect(domain.max).toBeGreaterThan(domain.min);
    });
});

describe('단계 이름 자리', () => {
    const box = { left: 30, right: 290, top: 0, bottom: 60 };

    it('비어 있으면 오른쪽 가운데, 선이 지나면 비켜 선다', () => {
        expect(placeZoneLabel(box, 40)).toEqual({ x: 244, y: 30 });
        const line = Array.from({ length: 100 }, (_, i) => ({ x: 190 + i, y: 30 }));
        const spot = placeZoneLabel(box, 40, line);
        const covered = line.some((p) => p.x >= spot.x && p.x <= spot.x + 40 && Math.abs(p.y - spot.y) <= 6);
        expect(covered).toBe(false);
    });

    it('칸이 글자보다 얇으면 적지 않고, 좁아도 왼쪽 밖으로 나가지 않는다', () => {
        expect(placeZoneLabel({ ...box, bottom: 11 }, 40)).toBeNull();
        expect(placeZoneLabel({ ...box, right: 60 }, 80).x).toBe(36);
    });
});

it('키를 읽어 온 뒤 그래프를 다시 그린다', () => {
    expect(readRepoFile('js/auth.js')).toMatch(/el\('prof-height'\)\.value = prof\.heightCm \|\| '';\s+window\.refreshFastingChart\?\.\(\);/);
});
