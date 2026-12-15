import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveDailyGrades, resolveDietDayGrade, resolveExerciseDayGrade, resolveSleepDayGrade } from '../js/admin-utils.js';
import { WEEKLY_ACTIVITY_TARGET_MINUTES, resolveDailyActivityMinutes } from '../js/le8-score.js';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');
const ADMIN = read('admin.html');

// 2026-09-15 요청: "식단, 운동, 잠에 한눈에 볼 수 있게 등급(A~F) 보여줘서
// 한눈에 잘 하고 있는지 알게 해줘."
// 관제탑에서 회원을 열면 30일치 카드가 나오는데, 잘하고 있는지 알려면 카드마다
// 'AI 분석 결과' 아코디언을 하나씩 펼쳐야 했다. 하루 넷씩이면 백 번이다.
describe('a day says how it went without being opened', () => {
    it('reads the grade the diet analysis already gives', () => {
        const day = resolveDietDayGrade({ dietAnalysis: { breakfast: { grade: 'A' }, lunch: { grade: 'C' } } });
        expect(day.grade).toBe('B');
        expect(day.detail).toContain('2끼');
    });

    it('reads the grade the sleep analysis already gives', () => {
        const day = resolveSleepDayGrade({ sleepAndMind: { sleepAnalysis: { grade: 'B' }, sleepHours: 7.5 } });
        expect(day.grade).toBe('B');
        expect(day.detail).toContain('7.5시간');
    });

    it('derives the exercise grade from the ruler the app already uses', () => {
        // 새 기준을 만들지 않는다. 주 150분을 7로 나눈 하루치 문턱이다.
        // 걸음은 절반만 센다(2026-12-15). 10,000보 = 30분 → 주 210분 페이스 → A
        expect(resolveExerciseDayGrade({ steps: { count: 10000 } }).grade).toBe('A');
        // 8,400보 = 22분 → 주 154분 → 딱 권장선 위 → A
        expect(resolveExerciseDayGrade({ steps: { count: 8400 } }).grade).toBe('A');
        // 7,600보 = 18분 → 주 126분 → B
        expect(resolveExerciseDayGrade({ steps: { count: 7600 } }).grade).toBe('B');
        // 6,800보 = 14분 → 주 98분 → C
        expect(resolveExerciseDayGrade({ steps: { count: 6800 } }).grade).toBe('C');
        // 5,200보 = 6분 → 주 42분 → D
        expect(resolveExerciseDayGrade({ steps: { count: 5200 } }).grade).toBe('D');
        // 4,400보 = 2분 → 주 14분 → F
        expect(resolveExerciseDayGrade({ steps: { count: 4400 } }).grade).toBe('F');
    });

    it('says the pace so the letter can be checked', () => {
        const day = resolveExerciseDayGrade({ steps: { count: 8000 } });
        expect(day.detail).toContain('20분');
        expect(day.detail).toContain('주 140분');
    });

    it('counts the minutes the same way the app does', () => {
        // 어긋나면 화면 두 곳이 다른 말을 한다. 뒤의 둘은 옮겨 적은 사본이 틀리던 모양이다 —
        // Health Connect 걸음(active_minutes: null)을 0분으로 읽고, 워치 운동을 빠뜨렸다.
        const cases = [
            { steps: { count: 8000 } },
            { steps: { count: 12000 }, exercise: { strengthList: [{ durationMinutes: 30, aiAnalysis: { intensity: '고강도' } }] } },
            { exercise: { cardioList: [{ durationMinutes: 20, aiAnalysis: { exerciseType: '자전거', intensity: '중강도' } }] }, steps: { count: 9000 } },
            { exercise: { strengthList: [{ aiAnalysis: { exerciseType: '계단 오르기', intensity: '중강도' } }] }, steps: { count: 10000 } },
            { exercise: { cardioList: [{}] } },
            { steps: { count: 9000, active_minutes: null } },
            { exercise: { healthSessions: [{ type: 'running', minutes: 26, stepCounted: true }] } },
        ];
        for (const log of cases) {
            const appMinutes = Math.round(resolveDailyActivityMinutes(log).minutes);
            const adminDetail = resolveExerciseDayGrade(log).detail;
            expect(adminDetail, JSON.stringify(log)).toContain(`${appMinutes}분`);
        }
    });

    it('leaves a missing record blank instead of failing it', () => {
        // 'F' 로 채우면 안 한 것과 모르는 것이 섞인다.
        const grades = resolveDailyGrades({});
        expect(grades.diet).toBeNull();
        expect(grades.exercise).toBeNull();
        expect(grades.sleep).toBeNull();
    });

    it('shows the three letters on the card header', () => {
        expect(ADMIN).toContain('renderDailyGradeBadges(r)');
        const fn = ADMIN.split('function renderDailyGradeBadges(')[1].split('\n    }\n')[0];
        expect(fn).toContain("['diet', 'exercise', 'sleep']");
        expect(fn).toContain('hc-grade g-');
        // 자세한 근거는 마우스를 올리면 나온다 — 줄을 늘리지 않고도 알 수 있다.
        expect(fn).toContain('title="${escapeHtml(title)}"');
        for (const letter of ['A', 'B', 'C', 'D', 'F']) {
            expect(ADMIN, letter).toContain(`.hc-grade.g-${letter} {`);
        }
    });

    it('keeps the weekly target in one place', () => {
        // 2026-09-15: 예전에는 admin-utils 가 150 을 옮겨 적고 이 시험이 둘을
        // 묶어 뒀다. 이제는 le8-score 에서 직접 불러온다 — 옮겨 적은 값이 없으면
        // 어긋날 일도 없으므로, 시험은 '사본이 없는지' 를 본다.
        expect(WEEKLY_ACTIVITY_TARGET_MINUTES).toBe(150);
        const utils = read('js/admin-utils.js');
        expect(utils).toContain("import { resolveDailyActivityMinutes, WEEKLY_ACTIVITY_TARGET_MINUTES } from './le8-score.js';");
        expect(utils).not.toContain('const WEEKLY_ACTIVITY_TARGET_MINUTES =');
        expect(utils).toContain('150 / 7');
    });
});

// "상세 항목 폭을 키워서 한눈에 보기 좋게" + "주간 추이 그래프도 한눈에"
describe('the detail panel is wide enough to read', () => {
    it('gives the modal room instead of squeezing two columns into 1000px', () => {
        expect(ADMIN).toContain('max-width: min(1560px, 96vw)');
        expect(ADMIN).not.toContain('max-width: 1000px; height: 95vh;');
    });

    it('gives the left column a floor so the table stops scrolling sideways', () => {
        expect(ADMIN).toContain('grid-template-columns: minmax(420px, 1fr) minmax(0, 1.25fr)');
    });

    it('lays every trend out at once instead of one chip at a time', () => {
        expect(ADMIN).toContain('<div id="member-trend-sparks" class="trend-spark-grid"></div>');
        expect(ADMIN).not.toContain('id="member-trend-toggle"');
        expect(ADMIN).toContain("renderTrendSparklines('member-trend-sparks'");
    });

    it('draws a sparkline only when there are two points to join', () => {
        // 점 하나로 선을 그으면 없는 경향을 보여주게 된다.
        const fn = ADMIN.split('function buildSparklinePath(')[1].split('\n    }\n')[0];
        expect(fn).toContain('if (points.length < 2) return null;');
        expect(fn).toContain('const span = max - min || 1;');
    });

    it('colours the direction by whether it is good, not by which way it points', () => {
        // 체중은 오르내림에 좋고 나쁨이 없다. better 가 없으면 화살표만 준다.
        const fn = ADMIN.split('function renderTrendSparklines(')[1].split('\n    }\n')[0];
        expect(fn).toContain("if (!metric.better || !isMeaningfulChange(metric.key, first, latest, readings)) { dirClass = 'flat';");
        // 첫 주·마지막 주에 잰 날 수로 흔들림을 잰다 — 한 번씩 잰 주끼리는 더 크게 움직여야 칠한다.
        expect(fn).toContain("metric.weeklyReadings[knownAt[0].index]");
        expect(fn).toContain("metric.weeklyReadings[knownAt[knownAt.length - 1].index]");
        expect(fn).toContain("const good = (metric.better === 'up') === rising;");
    });

    it('still opens the big chart when one is chosen', () => {
        const fn = ADMIN.split('function drawMemberTrendChart(')[1].split('\n    }\n')[0];
        expect(fn).toContain("renderTrendSparklines('member-trend-sparks'");
        expect(fn).toContain("renderTrendChart('trendChart', null,");
    });
});
