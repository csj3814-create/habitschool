import { describe, expect, it } from 'vitest';
import * as client from '../js/metric-change.js';
import * as server from '../functions/metric-change.js';
import { readRepoFile } from './source-helpers.js';
import { _test as coaching } from '../functions/monthly-coaching.js';
import winback from '../functions/reengagement-email.js';

// 2026-12-01 대표 결정: "각 수치별로 칭찬, 경고의 기준을 다르게 정해야 할 것 같다. 네가 알아서
// 정해봐. 너무 작은 수치 변화는 칭찬, 경고하지 않도록 하고. 다른 화면 문제도 함께 수정해 줘."
//
// 기준은 재는 일 자체의 흔들림보다 큰 변화다(근거: tasks/2026-12-01_수치별_칭찬경고_기준.md).

describe('수치마다 기준이 다르다', () => {
    const { isMeaningfulChange: meaningful, requiredChange, judgeChange } = client;

    it('혈액검사는 같은 사람을 다시 재도 움직이는 만큼보다 커야 한다', () => {
        expect(meaningful('glucose', 104, 101)).toBe(false);
        expect(meaningful('glucose', 120, 100)).toBe(true);
        expect(meaningful('hba1c', 6.0, 5.6)).toBe(false);
        expect(meaningful('hba1c', 6.0, 5.5)).toBe(true);
        expect(meaningful('ldl', 120, 95)).toBe(false);
        expect(meaningful('ldl', 120, 90)).toBe(true);
        expect(meaningful('hdl', 45, 54)).toBe(false);
        expect(meaningful('hdl', 45, 55)).toBe(true);
        expect(meaningful('uricAcid', 5.0, 6.4)).toBe(false);
        expect(meaningful('uricAcid', 5.0, 6.5)).toBe(true);
    });

    it('혈압은 대표 결정 그대로 10/5', () => {
        expect(meaningful('bpSystolic', 130, 121)).toBe(false);
        expect(meaningful('bpSystolic', 130, 120)).toBe(true);
        expect(meaningful('bpDiastolic', 85, 81)).toBe(false);
        expect(meaningful('bpDiastolic', 85, 80)).toBe(true);
    });

    it('값이 높을수록 흔들림이 큰 수치는 비율 몫이 붙는다', () => {
        expect(requiredChange('glucose', 100, 80)).toBe(20);
        expect(requiredChange('glucose', 200, 160)).toBe(30);       // 200 × 15%
        expect(requiredChange('steps', 4000, 5000)).toBe(1000);
        expect(requiredChange('steps', 8000, 9000)).toBe(1600);     // 8,000 × 20%
        expect(requiredChange('alt', 60, 40)).toBe(24);             // 60 × 40%
    });

    it('중성지방은 오를 때 더 많이 움직여야 한다', () => {
        expect(requiredChange('triglyceride', 200, 150)).toBe(80);  // 내려갈 때 40%
        expect(requiredChange('triglyceride', 200, 300)).toBe(150); // 오를 때 75%
        expect(meaningful('triglyceride', 250, 150)).toBe(true);
        expect(meaningful('triglyceride', 200, 140)).toBe(false);
    });

    it('eGFR 은 둘 다 90 이상이면 움직여도 말하지 않고, 낮을수록 작은 감소도 본다', () => {
        expect(meaningful('gfr', 115, 92)).toBe(false);
        expect(meaningful('gfr', 75, 58)).toBe(true);
        expect(meaningful('gfr', 75, 62)).toBe(false);             // 13 < 75 × 20% = 15
        expect(meaningful('gfr', 40, 28)).toBe(true);              // 30% — 바닥값 15 하나였다면 놓친다
        expect(meaningful('gfr', 20, 14)).toBe(true);              // 30%, G4 → G5
        expect(meaningful('gfr', 30, 25)).toBe(false);             // 17%
        expect(requiredChange('gfr', 30, 20)).toBe(6);
        expect(requiredChange('gfr', 10, 8)).toBe(3);
    });

    it('화면마다 다른 이름도 같은 기준을 쓴다', () => {
        expect(requiredChange('smm', 30, 28)).toBe(requiredChange('muscle', 30, 28));
        expect(requiredChange('fatPct', 30, 26)).toBe(3);
        expect(requiredChange('waistCm', 90, 85)).toBe(4);
        expect(requiredChange('triglycerides', 100, 50)).toBe(requiredChange('triglyceride', 100, 50));
    });

    it('기준이 없는 수치나 빈 값은 말하지 않는다', () => {
        expect(meaningful('hemoglobin', 12, 16)).toBe(false);
        expect(meaningful('glucose', null, 100)).toBe(false);
        expect(meaningful('glucose', '', 100)).toBe(false);
        expect(meaningful('glucose', '120', '100')).toBe(true);
    });

    it('딱 기준인 값은 부동소수 오차에 떨어지지 않는다', () => {
        expect(Math.abs(8.2 - 7.7)).toBeLessThan(0.5);
        expect(meaningful('hba1c', 7.7, 8.2)).toBe(true);
    });

    it('좋아졌는지 나빠졌는지는 기준을 넘었을 때만 말한다', () => {
        expect(judgeChange('glucose', 130, 105, -1)).toBe(1);
        expect(judgeChange('glucose', 105, 130, 'down')).toBe(-1);
        expect(judgeChange('steps', 4000, 5200, 'up')).toBe(1);
        expect(judgeChange('glucose', 104, 101, -1)).toBe(0);
        expect(judgeChange('weight', 80, 70, 0)).toBe(0);           // 체중은 좋고 나쁨이 없다
    });
});

describe('관제탑·회원 앱과 서버가 같은 표를 쓴다', () => {
    it('표가 같다', () => {
        expect(JSON.parse(JSON.stringify(server.METRIC_MIN_CHANGE))).toEqual(JSON.parse(JSON.stringify(client.METRIC_MIN_CHANGE)));
    });

    it('계산도 같다', () => {
        const keys = Object.keys(client.METRIC_MIN_CHANGE).concat(['smm', 'fatPct', 'waistCm', 'triglycerides', 'egfr', 'dietScore', 'hemoglobin']);
        for (const key of keys) {
            for (const [previous, recent] of [[100, 80], [5, 6.5], [200, 300], [92, 115], [8000, 9700], [0, 12], [null, 3]]) {
                expect(server.changeMultiple(key, previous, recent), `${key} ${previous}→${recent}`)
                    .toBe(client.changeMultiple(key, previous, recent));
                expect(server.isMeaningfulChange(key, previous, recent)).toBe(client.isMeaningfulChange(key, previous, recent));
            }
        }
    });

    it('회원 앱이 오프라인에서도 기준표를 쓴다', () => {
        expect(readRepoFile('sw.js')).toMatch(/'\.\/js\/metric-change\.js\?v=\d+'/);
    });
});

describe('다른 화면도 같은 기준으로 칠한다', () => {
    const APP = readRepoFile('js/app-core.js');
    const ADMIN = readRepoFile('admin.html');

    it('4주 결과지의 체중·혈당·혈압 차이', () => {
        // 첫 측정 한 번과 마지막 측정 한 번을 견주므로 한 번씩 잰 흔들림으로 잰다(혈압 수축기 24 쯤).
        expect(APP).toContain("const ONE_READING_EACH = { previous: 1, recent: 1 };");
        expect(APP).toContain("const diffTone = (key, first, last, diff) => (!diff || !isMeaningfulChange(key, first, last, ONE_READING_EACH)) ? '' : diff < 0 ? 'good' : 'warn';");
        for (const key of ['weight', 'glucose', 'bpSystolic']) expect(APP).toContain(`diffTone('${key}',`);
        expect(APP).not.toContain("wDiff < 0 ? 'good'");
    });

    it('프로필 체성분 변화', () => {
        expect(APP).toContain('const judged = isMeaningfulChange(metric.key, before, after) ? diff * metric.better : 0;');
        for (const key of ['muscle', 'bodyFatPct', 'waist']) expect(APP).toContain(`{ key: '${key}', label:`);
    });

    it('관제탑 작은 그래프', () => {
        expect(ADMIN).toContain("import { isMeaningfulChange } from './js/metric-change.js';");
    });
});

describe('AI 코칭 편지는 기준을 넘은 변화만 변화로 말한다', () => {
    const week = (n, extra) => ({ week: n, recordedDays: 5, ...extra });

    it('기준을 넘은 것만 meaningfulChanges 에 담는다', () => {
        const changes = coaching.meaningfulCoachingChanges([
            week(1, { weightAvg: 72.0, glucoseAvg: 118, bpAvg: '138/88', stepsAvg: 4200, sleepHoursAvg: 6.1, dietScoreAvg: 2.4, exerciseMinutes: 90 }),
            week(2, { weightAvg: 71.6, glucoseAvg: 112, bpAvg: '134/86', stepsAvg: 4800, sleepHoursAvg: 6.4, dietScoreAvg: 2.6, exerciseMinutes: 120 }),
            week(3, { weightAvg: 70.9, glucoseAvg: 109, bpAvg: '130/84', stepsAvg: 5300, sleepHoursAvg: 6.5, dietScoreAvg: 3.0, exerciseMinutes: 150 }),
            week(4, { weightAvg: 70.4, glucoseAvg: 104, bpAvg: '127/83', stepsAvg: 5600, sleepHoursAvg: 6.6, dietScoreAvg: 3.1, exerciseMinutes: 160 }),
        ]);
        const byMetric = Object.fromEntries(changes.map((c) => [c.metric, c]));
        // 체중 1.6kg·수축기 11·걸음수 1,400보·식단 체크 0.7개·운동 70분 → 넘었다.
        expect(byMetric.weight).toMatchObject({ from: 72, to: 70.4, direction: 'down', fromWeek: 1, toWeek: 4 });
        expect(byMetric.bpSystolic).toMatchObject({ from: 138, to: 127, direction: 'down' });
        expect(byMetric.steps).toMatchObject({ direction: 'up' });
        expect(byMetric.dietScoreAvg).toMatchObject({ direction: 'up' });
        expect(byMetric.exerciseMinutes).toMatchObject({ from: 90, to: 160 });
        // 공복혈당 14·이완기 5 는 아직 기준(20·5) — 이완기는 딱 5 라 넘고, 혈당과 수면 0.5시간은 못 넘는다.
        expect(byMetric.glucose).toBeUndefined();
        expect(byMetric.sleepHours).toBeUndefined();
        expect(byMetric.bpDiastolic).toMatchObject({ from: 88, to: 83 });
    });

    // 실제 기록 → 주간 요약 → 프롬프트 데이터를 그대로 거친다.
    const TODAY = '2026-11-30';                         // 창: 11-03 ~ 11-30, 주 시작 11-03·10·17·24
    const exerciseDay = (date, minutes) => ({
        date, awardedPoints: { exercisePoints: 10 },
        exercise: { cardioList: [{ type: 'walk', durationMinutes: minutes }] },
    });
    const changesFrom = (logs) => coaching.coachingPromptData(coaching.summarizeCoachingLogs(logs, { todayStr: TODAY })).meaningfulChanges;
    const daysFrom = (start, end) => {
        const out = [];
        for (let d = new Date(`${start}T12:00:00Z`); d <= new Date(`${end}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
        return out;
    };

    it('주 중간에 시작한 첫 주의 작은 합계를 늘었다고 읽지 않는다', () => {
        // 11-08 부터 매일 30분 — 첫 주는 이틀(60분), 그 뒤는 210분.
        const logs = daysFrom('2026-11-08', TODAY).map((date) => exerciseDay(date, 30));
        expect(changesFrom(logs).filter((c) => c.metric === 'exerciseMinutes')).toEqual([]);
    });

    it('운동한 날만 적어도 주 운동량이 두 배가 된 것은 말한다', () => {
        const dates = ['2026-11-03', '2026-11-06', '2026-11-10', '2026-11-12', '2026-11-14',
            '2026-11-17', '2026-11-19', '2026-11-21', '2026-11-24', '2026-11-25', '2026-11-27', '2026-11-29'];
        const changes = changesFrom(dates.map((date) => exerciseDay(date, 60)));
        expect(changes.find((c) => c.metric === 'exerciseMinutes')).toMatchObject({ from: 120, to: 240, direction: 'up' });
    });

    it('기록 없는 주의 운동 0분을 줄었다고 읽지 않는다', () => {
        const changes = coaching.meaningfulCoachingChanges([
            week(1, { exerciseMinutes: 200 }),
            { week: 2, recordedDays: 0, exerciseMinutes: 0 },
        ]);
        expect(changes).toEqual([]);
    });

    it('프롬프트가 그 목록 밖의 변화를 말하지 말라고 한다', () => {
        const summary = {
            from: '2026-11-03', to: '2026-11-30',
            weekly: [week(1, { weightAvg: 72.0 }), week(2, { weightAvg: 71.9 })],
        };
        const ko = coaching.buildCoachingPrompt(summary, 'ko');
        expect(ko).toContain('meaningfulChanges 에 있는 항목뿐입니다');
        expect(ko).toContain('"meaningfulChanges":[]');
        const en = coaching.buildCoachingPrompt(summary, 'en');
        expect(en).toContain('ONLY if it is listed in meaningfulChanges');
    });
});

describe('오래 쉰 분께 보내는 편지는 체중이 1.5kg 넘게 줄었을 때만 말한다', () => {
    const log = (date, kg) => ({ date, awardedPoints: { dietPoints: 10 }, metrics: { weight: kg } });

    it('1.4kg 은 말하지 않고 1.5kg 은 말한다', () => {
        const small = winback.summarizeWinbackHistory([log('2026-06-01', 70), log('2026-07-01', 68.6)], '2026-11-11');
        expect(small.weightLoss).toBeNull();
        const enough = winback.summarizeWinbackHistory([log('2026-06-01', 70), log('2026-07-01', 68.5)], '2026-11-11');
        expect(enough.weightLoss).toMatchObject({ lossKg: 1.5 });
    });
});
