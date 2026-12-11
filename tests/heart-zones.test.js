import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';
import {
    buildAgePatch, currentAge, describeAverageHeartRate, heartZones, maxHeartRate, minutesPerZone, parseAge, recommendedRange, zoneOf
} from '../js/heart-zones.js';
import { buildWorkoutCardHtml, buildWorkoutDetailHtml, heartRateAt, toggleWorkoutCard } from '../js/workout-detail.js';
import { buildHealthExerciseCardHtml } from '../js/health-cards.js';
import { buildExerciseAnalysisText } from '../js/health-ai-text.js';
import { describeBasicInfo } from '../js/health-card-folds.js';

// 2026-12-11 대표: "키 입력 받는 곳에서 나이 입력 받아서 최대 심박수를 220-나이로 계산한 뒤에 존1-5 그래프에
// 그려주는 작업도 하자. 평균 심박수가 너무 높았으면 다음에는 심박수를 존2-3 이내인 몇에서 몇 이내로…"
const APP = readRepoFile('js/app-core.js');
const AUTH = readRepoFile('js/auth.js');
const ZONES_48 = heartZones(maxHeartRate(48));

const run = (over = {}) => ({
    type: 'running', label: '달리기', minutes: 10, distanceKm: 1.5, kcal: 100, providerLabel: 'Nothing X',
    startEpochMillis: Date.UTC(2026, 11, 11, 3, 43), endEpochMillis: Date.UTC(2026, 11, 11, 3, 53),
    hr: [90, 110, 125, 140, 160, 165, 150, 130, 0, 80], hrAvg: 139, hrMax: 165, ...over
});
const formatClock = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(11, 16);

describe('나이와 최대 심박수', () => {
    it('220 에서 나이를 뺀다. 나이를 모르면 없다', () => {
        expect(maxHeartRate(48)).toBe(172);
        expect(maxHeartRate('48')).toBe(172);
        for (const value of ['', null, undefined, '13', '111', '48.5', 'abc']) expect(maxHeartRate(value)).toBeNull();
    });

    it('나이는 적은 날부터 한 해가 지날 때마다 한 살 든다', () => {
        const profile = { age: 48, ageDate: '2026-12-11' };
        expect(currentAge(profile, '2026-12-11')).toBe(48);
        expect(currentAge(profile, '2027-12-10')).toBe(48);
        expect(currentAge(profile, '2027-12-11')).toBe(49);
        expect(currentAge({ age: 48 }, '2030-01-01')).toBe(48);
        expect(currentAge({}, '2026-12-11')).toBeNull();
        expect(currentAge(undefined, '2026-12-11')).toBeNull();
    });

    it('보여 준 나이를 그대로 저장하면 적은 날을 바꾸지 않는다', () => {
        expect(buildAgePatch('49', '49', '2028-01-01')).toEqual({});
        expect(buildAgePatch('50', '49', '2028-01-01')).toEqual({ age: 50, ageDate: '2028-01-01' });
        expect(buildAgePatch('48', '', '2026-12-11')).toEqual({ age: 48, ageDate: '2026-12-11' });
        // 비웠거나 범위 밖이면 새 나이가 없다(비우고 저장하면 화면이 지운다 — app-core ageCleared)
        expect(buildAgePatch('', '49', '2028-01-01')).toEqual({});
        expect(buildAgePatch('5', '49', '2028-01-01')).toEqual({});
        expect(parseAge('14')).toBe(14);
    });
});

describe('존 1~5', () => {
    it('48세는 86·104·121·138·155bpm 에서 존이 시작하고 서로 겹치지 않는다', () => {
        expect(ZONES_48).toEqual([
            { zone: 1, from: 86, to: 103 }, { zone: 2, from: 104, to: 120 }, { zone: 3, from: 121, to: 137 },
            { zone: 4, from: 138, to: 154 }, { zone: 5, from: 155, to: 172 }
        ]);
        expect(recommendedRange(ZONES_48)).toEqual({ from: 104, to: 137 });
        expect([85, 86, 103, 104, 137, 138, 155, 190].map((bpm) => zoneOf(bpm, ZONES_48))).toEqual([0, 1, 1, 2, 3, 4, 5, 5]);
    });

    it('모든 나이에서 존이 빈틈없이 이어진다', () => {
        for (let age = 14; age <= 110; age += 1) {
            const zones = heartZones(maxHeartRate(age));
            expect(zones).toHaveLength(5);
            zones.slice(1).forEach((z, i) => expect(z.from).toBe(zones[i].to + 1));
            expect(zones[4].to).toBe(220 - age);
        }
    });

    it('존마다 머문 시간의 합이 잰 시간과 같다', () => {
        expect(minutesPerZone(run().hr, 10, ZONES_48)).toEqual([1, 1, 1, 2, 2, 2]);
        // 120분이 넘으면 한 칸이 1분보다 길다
        const long = minutesPerZone(Array(120).fill(130), 200, ZONES_48);
        expect(long).toEqual([0, 0, 0, 200, 0, 0]);
        const uneven = minutesPerZone([90, 110, 125], 10, ZONES_48);
        expect(uneven.reduce((a, b) => a + b, 0)).toBe(10);
        expect(minutesPerZone([], 10, ZONES_48)).toEqual([0, 0, 0, 0, 0, 0]);
    });
});

describe('다음 운동 안내', () => {
    it('평균이 존 4 이상이면 높았다고 하고 존 2~3 의 심박 범위를 말한다 (12/11 대표 기록, 평균 139)', () => {
        const said = describeAverageHeartRate(139, ZONES_48);
        expect(said.level).toBe('high');
        expect(said.title).toBe('평균 139bpm, 존 4예요. 조금 높았어요.');
        expect(said.advice).toBe('다음에는 심박수를 104~137bpm(존 2~3) 안으로 유지하면서 운동해 보세요.');
        expect(said.short).toContain('104~137bpm');
        expect(describeAverageHeartRate(200, ZONES_48)).toMatchObject({ zone: 5, level: 'high' });
    });

    it('존 2~3 이면 높았다고 하지 않는다', () => {
        expect(describeAverageHeartRate(137, ZONES_48)).toMatchObject({ zone: 3, level: 'good', title: '평균 137bpm, 존 3이에요. 딱 좋아요.' });
        expect(describeAverageHeartRate(104, ZONES_48)).toMatchObject({ zone: 2, level: 'good', title: '평균 104bpm, 존 2예요. 딱 좋아요.' });
        expect(describeAverageHeartRate(95, ZONES_48)).toMatchObject({ zone: 1, level: 'easy' });
    });

    it('나이나 심박을 모르면 아무 말도 하지 않는다', () => {
        expect(describeAverageHeartRate(139, [])).toBeNull();
        expect(describeAverageHeartRate(undefined, ZONES_48)).toBeNull();
    });

    it('영어 문장에 한글이 없다', () => {
        for (const bpm of [95, 120, 139]) {
            expect(JSON.stringify(describeAverageHeartRate(bpm, ZONES_48, true))).not.toMatch(/[가-힣]/);
        }
    });
});

describe('운동 카드를 누르면 펼쳐지는 자세한 분석', () => {
    const analysis = { exerciseType: '달리기', intensity: '고강도', feedback: '좋아요' };

    it('나이를 알면 존 다섯 칸과 안내, 존마다 머문 시간을 보여 준다', () => {
        const html = buildWorkoutDetailHtml(run({ aiAnalysis: analysis }), { formatClock, maxHr: 172 });
        for (let zone = 1; zone <= 5; zone += 1) expect(html).toContain(`hc-zone-band hc-zone-${zone}`);
        for (const bpm of [86, 104, 121, 138, 155, 172]) expect(html).toContain(`>${bpm}</i>`);
        expect(html).toContain('다음에는 심박수를 104~137bpm(존 2~3) 안으로 유지하면서 운동해 보세요.');
        expect(html).toContain('최대 심박수를 172bpm(220-나이)');
        expect(html).toContain('data-hc-ai');
        expect(html).not.toContain('data-hc-age');
    });

    it('나이를 모르면 존 대신 나이 넣기를 권한다', () => {
        const html = buildWorkoutDetailHtml(run(), { formatClock });
        expect(html).toContain('data-hc-age');
        expect(html).toContain('hc-zone-line');
        expect(html).not.toContain('hc-zone-band');
        expect(html).not.toContain('다음에는');
    });

    it('접힌 채로 시작하고, 열어 둔 카드는 다시 그려도 열려 있다', () => {
        const closed = buildWorkoutCardHtml(run(), { formatClock, maxHr: 172 });
        expect(closed).toContain('📈 자세히 보기');
        expect(closed).toMatch(/class="hc-panel" id="hc-panel-\d+" hidden>/);
        expect(closed).toContain('aria-expanded="false"');
        expect(closed).toContain('조금 높았어요. 다음에는 104~137bpm으로');
        const open = buildWorkoutCardHtml(run(), { formatClock, maxHr: 172, open: true });
        expect(open).toContain('has-panel is-open');
        expect(open).toMatch(/class="hc-panel" id="hc-panel-\d+">/);
    });

    it('심박도 분석도 없는 운동은 예전 카드 그대로다', () => {
        const walk = { type: 'walking', label: '걷기', minutes: 11, distanceKm: 1 };
        expect(buildWorkoutCardHtml(walk, { formatClock, maxHr: 172 })).toBe(buildHealthExerciseCardHtml(walk, { formatClock }));
        // 심박이 없어도 AI 분석이 있으면 펼칠 수 있다
        expect(buildWorkoutCardHtml({ ...walk, aiAnalysis: analysis }, { formatClock })).toContain('data-hc-more');
    });

    it('누르면 열리고 다시 누르면 닫히며, 연 카드를 기억한다', () => {
        const panel = { hidden: true };
        const attrs = {};
        const button = { textContent: '', setAttribute: (k, v) => { attrs[k] = v; } };
        const classes = new Set();
        const card = {
            dataset: { hcCard: '123' },
            classList: { toggle: (name, on) => (on ? classes.add(name) : classes.delete(name)) },
            querySelector: (selector) => (selector === '.hc-panel' ? panel : button)
        };
        const opened = new Set();
        expect(toggleWorkoutCard(card, opened, false)).toBe(true);
        expect([panel.hidden, button.textContent, attrs['aria-expanded'], [...opened], [...classes]]).toEqual([false, '접기', 'true', [123], ['is-open']]);
        expect(toggleWorkoutCard(card, opened, false)).toBe(false);
        expect([panel.hidden, button.textContent, [...opened]]).toEqual([true, '📈 자세히 보기', []]);
        expect(toggleWorkoutCard(null, opened, false)).toBe(false);
    });

    it('그래프를 짚으면 그때 시각·심박·존을 말한다', () => {
        expect(heartRateAt(run(), 0.55, { maxHr: 172, formatClock })).toMatchObject({ text: '12:48 · 165bpm · 존 5' });
        expect(heartRateAt(run(), 0, { formatClock })).toMatchObject({ ratio: 0, text: '12:43 · 90bpm' });
        expect(heartRateAt(run(), 8 / 9, { maxHr: 172, formatClock })).toBeNull(); // 못 잰 칸
        expect(heartRateAt(null, 0.5)).toBeNull();
    });

    it('저장된 값에 태그가 섞여도 그대로 내보내지 않는다', () => {
        const bad = run({ hrAvg: '<img src=x>', label: '<b>x</b>', startEpochMillis: '"><script>', hr: [100, '<i>', 120] });
        const html = buildWorkoutCardHtml(bad, { formatClock, maxHr: 172, open: true });
        expect(html).not.toMatch(/<img|<script|<b>x|<i>"/);
        expect(html).not.toContain('NaN');
    });

    it('영어 카드에 한글이 없다', () => {
        for (const maxHr of [172, null]) {
            expect(buildWorkoutCardHtml(run({ label: 'x' }), { english: true, formatClock, maxHr, open: true })).not.toMatch(/[가-힣]/);
        }
    });
});

describe('나이는 본인에게만', () => {
    it('다른 회원이 보는 갤러리 카드에는 존도 최대 심박수도 없다', () => {
        expect(buildHealthExerciseCardHtml(run(), { formatClock })).not.toMatch(/hc-zone|hc-panel|data-hc-more/);
        const overlay = APP.slice(APP.indexOf('function renderGalleryAiOverlayContent('), APP.indexOf('function renderGalleryAiOverlayContent(') + 1200);
        expect(overlay).toContain('buildHealthExerciseCardHtml(data, { english, formatClock: formatKstClock })');
        expect(overlay).not.toContain('maxHr');
        expect(readRepoFile('functions/gallery-posts.js')).not.toMatch(/ageDate|healthProfile/);
    });

    it('AI 분석에 보내는 글에 나이가 없다', () => {
        expect(buildExerciseAnalysisText({ ...run(), age: 48 }, { formatClock })).not.toMatch(/나이|48/);
    });

    it('개인정보처리방침에 나이와 쓰는 곳이 적혀 있다(한국어·영어)', () => {
        expect(readRepoFile('privacy.html')).toContain('나이는 운동 기록에서 심박 존(220-나이)을 나누는 데에만 쓰며');
        expect(readRepoFile('en/privacy.html')).toContain('Your age is used only to work out heart rate zones');
    });
});

describe('나이 칸', () => {
    it('키 옆에 있고 저장·불러오기·다시 저장 목록에 모두 들어 있다', () => {
        for (const page of ['index.html', 'en/index.html']) {
            const html = readRepoFile(page);
            const height = html.indexOf('id="prof-height"');
            const age = html.indexOf('id="prof-age"');
            expect(height, page).toBeGreaterThan(0);
            expect(age - height, page).toBeGreaterThan(0);
            expect(age - height, page).toBeLessThan(900);
        }
        expect(APP).toContain("const agePatch = buildAgePatch(ageEl?.value, ageEl?.dataset.savedAge, dateStr);");
        // 채워 준 나이를 지우고 저장하면 저장된 나이도 지운다
        expect(APP).toContain("const ageCleared = !!ageEl && ageEl.value === '' && !!ageEl.dataset.savedAge;");
        expect(APP).toContain("ageCleared ? { age: deleteField(), ageDate: deleteField() } : agePatch");
        expect(APP).toMatch(/HEALTH_PROFILE_DRAFT_FIELD_IDS = \[[^\]]*'prof-age'/);
        // 건강 정보가 없는 회원이면 앞사람의 나이를 비운다 — 그래서 healthProfile 이 있을 때만 도는 자리보다 먼저 있다.
        const ageLoad = AUTH.indexOf('currentAge(ud.healthProfile, getDatesInfo().todayStr)');
        expect(ageLoad).toBeGreaterThan(0);
        expect(ageLoad).toBeLessThan(AUTH.indexOf('const prof = ud.healthProfile;'));
        expect(AUTH).toContain('window.refreshWorkoutCards?.()');
        expect(APP).toContain('window.refreshWorkoutCards = renderHealthExerciseList;');
        expect(APP).toContain("window.focusLE8Field?.('dashboard', 'prof-age')");
    });

    it('접힌 기본 정보 한 줄에 나이가 보인다', () => {
        expect(describeBasicInfo({ height: '170', age: '48', sex: 'male' })).toBe('키 170cm · 48세 · 남성');
        expect(describeBasicInfo({ height: '170', age: '48' }, true)).toBe('170 cm · Age 48');
        expect(describeBasicInfo({ height: '170', age: '' })).toBe('키 170cm');
    });

    it('새 모듈도 미리 저장해 둔다', () => {
        const sw = readRepoFile('sw.js');
        expect(sw).toMatch(/'\.\/js\/heart-zones\.js\?v=\d+'/);
        expect(sw).toMatch(/'\.\/js\/workout-detail\.js\?v=\d+'/);
    });
});
