import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHealthConnectActivity } from '../js/health-connect-activity.js';
import { parseHealthConnectLaunchBody } from '../js/health-connect-body.js';
import { buildYesterdayWorkoutPatch, planBodyAutoSave } from '../js/health-connect-autosave.js';
import { readRepoFile } from './source-helpers.js';

// 2026-12-17 대표: 1.0.21 — 체성분도 앱을 열 때 저절로, 저녁 운동은 다음 날 앱을 열어도 어제 기록에.
const TODAY = '2026-12-17';
const YESTERDAY = '2026-12-16';
const at = (kst) => Date.parse(`${kst}:00+09:00`);

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(at('2026-12-17T09:00')); });
afterEach(() => vi.useRealTimers());

const body = (extra = {}) => parseHealthConnectLaunchBody(JSON.stringify({
    v: 1, w: 74.52, bf: 20.1, bmr: 1650, at: at('2026-12-17T07:10'), origin: 'cn.fitdays.fitdays', ...extra
}));

describe('앱을 열 때 온 체성분', () => {
    it('값과 잰 날짜를 읽는다', () => {
        expect(body()).toMatchObject({ weight: 74.5, bodyFatPct: 20.1, fat: 15, bmr: 1650, measuredDate: TODAY, measuredAtEpochMillis: at('2026-12-17T07:10'), originLabel: 'Fitdays' });
    });
    it('깨졌거나 잰 시각·값이 없으면 버린다', () => {
        expect(parseHealthConnectLaunchBody('{')).toBeNull();
        expect(parseHealthConnectLaunchBody('')).toBeNull();
        expect(body({ v: 2 })).toBeNull();
        expect(body({ at: 0 })).toBeNull();
        expect(body({ w: 749, bf: 0, bmr: 1 })).toBeNull();
    });
});

describe('체성분을 어디에 쓸지', () => {
    const plan = (extra = {}) => planBodyAutoSave({ payload: body(), latestDate: '2026-12-10', todayStr: TODAY, ...extra });

    it('새로 잰 값은 잰 날짜의 기록·프로필·그날 체중에 쓴다', () => {
        const p = plan();
        expect(p.date).toBe(TODAY);
        expect(p.record).toMatchObject({ date: TODAY, weight: 74.5, bodyFatPct: 20.1, fat: 15, bmr: 1650, smm: null, source: 'health_connect', origin: 'Fitdays' });
        expect(p.profile).toEqual({ weight: 74.5, bodyFatPct: 20.1, fat: 15, bmr: 1650, weightDate: TODAY });
        expect(p.logWeight).toBe(74.5);
    });
    it('며칠 전에 잰 값은 그날 것으로 쓴다', () => {
        const p = plan({ payload: body({ at: at('2026-12-14T07:10') }) });
        expect(p.date).toBe('2026-12-14');
        expect(p.profile.weightDate).toBe('2026-12-14');
    });
    it('저장된 기록보다 예전이거나 30일이 넘었거나 내일이면 쓰지 않는다', () => {
        expect(plan({ payload: body({ at: at('2026-12-09T07:10') }) })).toBeNull();
        expect(plan({ payload: body({ at: at('2026-11-16T07:10') }), latestDate: '' })).toBeNull();
        expect(plan({ payload: body({ at: at('2026-11-17T07:10') }), latestDate: '' })).not.toBeNull();
        expect(plan({ payload: body({ at: at('2026-12-18T07:10') }) })).toBeNull();
    });
    it.each(['manual', 'photo', 'fitdays_csv', undefined])('그날 기록이 %s 로 있으면 덮지 않는다', (source) => {
        expect(plan({ latestDate: TODAY, savedRecord: { date: TODAY, weight: 75, source } })).toBeNull();
    });
    it('저절로 넣은 날 다시 재면 새 값으로 바꾸고, 같은 측정이면 그대로 둔다', () => {
        const savedRecord = { date: TODAY, weight: 75, source: 'health_connect', measuredAtEpochMillis: at('2026-12-17T06:00') };
        const p = plan({ latestDate: TODAY, savedRecord, loggedWeight: '75' });
        expect(p.record.weight).toBe(74.5);
        // 있던 골격근량을 빈 값으로 지우지 않는다.
        expect(p.record).not.toHaveProperty('smm');
        expect(p.logWeight).toBe(74.5);
        expect(plan({ latestDate: TODAY, savedRecord: { ...savedRecord, bodyFatPct: 21, fat: 15.7, bmr: 1600, measuredAtEpochMillis: at('2026-12-17T07:10') } })).toBeNull();
        // 잰 시각을 모르는 예전 저장은 건드리지 않는다.
        expect(plan({ latestDate: TODAY, savedRecord: { ...savedRecord, measuredAtEpochMillis: undefined } })).toBeNull();
    });
    it('같은 측정에서 늦게 온 값만 채우고, 있던 값은 고치지 않는다', () => {
        const savedRecord = { date: TODAY, weight: 74.9, bodyFatPct: null, fat: null, source: 'health_connect', measuredAtEpochMillis: at('2026-12-17T07:10') };
        const p = plan({ latestDate: TODAY, savedRecord, loggedWeight: '74.9' });
        expect(p.profile).toEqual({ bodyFatPct: 20.1, fat: 15, bmr: 1650 });
        expect(p.record).not.toHaveProperty('weight');
        expect(p.logWeight).toBeNull();
        expect(plan({ latestDate: TODAY, savedRecord: { ...savedRecord, bodyFatPct: 21, fat: 15.7, bmr: 1600 } })).toBeNull();
    });
    it('그날 체중을 직접 적었으면 일일 기록은 그대로 둔다', () => {
        expect(plan({ loggedWeight: '74.2' }).logWeight).toBeNull();
        expect(plan({ loggedWeight: '' }).logWeight).toBe(74.5);
        expect(plan({ loggedWeight: '74.5' }).logWeight).toBeNull();
    });
    it('체중 없이 온 값은 체중 자리를 건드리지 않는다', () => {
        const p = plan({ payload: body({ w: undefined }) });
        expect(p.profile).toEqual({ bodyFatPct: 20.1, bmr: 1650 });
        expect(p.logWeight).toBeNull();
    });
});

const run = (start, end, extra = {}) => ({ type: 'running', start: at(start), end: at(end), origin: 'com.nothing.smartcenter', ...extra });
const parse = (data) => parseHealthConnectActivity(JSON.stringify({ v: 1, exerciseOk: true, sleep: [], exercise: [], ...data }), { todayStr: TODAY, yesterdayStr: YESTERDAY });

describe('어제 운동', () => {
    const evening = run('2026-12-16T20:00', '2026-12-16T20:40', { dist: 6000 });

    it('오늘과 어제를 나눠 읽는다', () => {
        const a = parse({ exercise: [run('2026-12-17T06:00', '2026-12-17T06:30')], prev: [evening, run('2026-12-15T20:00', '2026-12-15T20:40')] });
        expect(a.exercises).toHaveLength(1);
        expect(a.yesterdayExercises.map((e) => e.startEpochMillis)).toEqual([evening.start]);
    });
    it('예전 앱(prev 없음)이면 비어 있다', () => {
        expect(parse({}).yesterdayExercises).toEqual([]);
    });

    const incoming = () => parse({ prev: [evening] }).yesterdayExercises;
    const patch = (sessions, exercises = incoming()) => buildYesterdayWorkoutPatch({
        savedLog: { date: YESTERDAY, exercise: { healthSessions: sessions } }, exercises, yesterdayStr: YESTERDAY
    });

    it('빈 어제 기록에 더한다', () => {
        const r = buildYesterdayWorkoutPatch({ savedLog: {}, exercises: incoming(), yesterdayStr: YESTERDAY });
        expect(r.added).toBe(1);
        expect(r.patch.exercise.healthSessions[0]).toMatchObject({ type: 'running', distanceKm: 6, minutes: 40 });
    });
    it('이미 있는 다른 운동은 지우지 않고 시간 순으로 더한다', () => {
        const morning = { type: 'walking', startEpochMillis: at('2026-12-16T07:00'), endEpochMillis: at('2026-12-16T07:30'), minutes: 30 };
        const r = patch([morning]);
        expect(r.patch.exercise.healthSessions.map((s) => s.type)).toEqual(['walking', 'running']);
    });
    it('같은 운동이면 바꾸지 않는다', () => {
        expect(patch(incoming())).toBeNull();
    });
    it('저장된 쪽에 정보가 더 많으면 그대로, 새로 온 쪽이 더 많으면 바꾸고 AI 분석은 잇는다', () => {
        const [saved] = incoming();
        expect(patch([{ ...saved, kcal: 400 }])).toBeNull();
        const r = patch([{ ...saved, distanceKm: null, aiAnalysis: { feedback: 'x' } }]);
        expect(r.added).toBe(0);
        expect(r.patch.exercise.healthSessions).toHaveLength(1);
        expect(r.patch.exercise.healthSessions[0]).toMatchObject({ distanceKm: 6, aiAnalysis: { feedback: 'x' } });
    });
    it('열두 개를 넘기지 않고, 다른 날 기록에는 쓰지 않는다', () => {
        const full = Array.from({ length: 12 }, (_, i) => ({ type: 'walking', startEpochMillis: at('2026-12-16T01:00') + i * 3600000, endEpochMillis: at('2026-12-16T01:00') + i * 3600000 + 600000, minutes: 10 }));
        expect(patch(full)).toBeNull();
        expect(buildYesterdayWorkoutPatch({ savedLog: { date: TODAY }, exercises: incoming(), yesterdayStr: YESTERDAY })).toBeNull();
    });
});

describe('셸과 웹이 같은 말을 한다 (1.0.21)', () => {
    const base = 'android/app/src/main/java/com/habitschool/app';
    const LAUNCHER = readRepoFile(`${base}/HabitschoolLauncherActivity.kt`);
    const MANAGER = readRepoFile(`${base}/health/HealthConnectManager.kt`);
    const CODEC = readRepoFile(`${base}/health/HealthConnectActivity.kt`);

    it('체성분 칸 이름이 같다', () => {
        const kt = readRepoFile(`${base}/health/HealthConnectBodyCodec.kt`);
        for (const key of ['v', 'at', 'origin', 'w', 'bf', 'bmr']) expect(kt, key).toContain(`put("${key}"`);
        expect(readRepoFile(`${base}/AppRoutes.kt`)).toContain('"hcBody" to bodyJson');
        expect(readRepoFile('js/app-core.js')).toContain("['hcActivity', 'hcBody']");
        expect(MANAGER).toContain('const val LAUNCH_BODY_LOOKBACK_DAYS = 30L');
    });
    it('어제 운동은 앱을 열 때의 상한보다 먼저 멈춰 오늘 것을 잃지 않는다', () => {
        const cap = Number(LAUNCHER.match(/AUTO_HEALTH_SYNC_TIMEOUT_MS = (\d+)L/)[1]);
        const deadline = Number(MANAGER.match(/LAUNCH_PREVIOUS_DAY_DEADLINE_MILLIS = ([\d_]+)L/)[1].replace('_', ''));
        expect(deadline).toBeLessThanOrEqual(cap - 300);
        expect(LAUNCHER).toContain('HealthConnectManager.LAUNCH_PREVIOUS_DAY_DEADLINE_MILLIS');
        expect(MANAGER).toContain('currentCoroutineContext().ensureActive()');
    });
    it('주소 길이 상한을 지키고, 어제 운동이 가장 먼저 빠진다', () => {
        const order = ['fill("sleep"', 'fill("exercise"', 'fill("prev"'].map((s) => CODEC.indexOf(s));
        expect(order.every((i) => i > 0)).toBe(true);
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        expect(Number(CODEC.match(/MAX_ENCODED_LENGTH = ([\d_]+)/)[1].replace('_', ''))).toBeLessThanOrEqual(6500);
    });
    it('동의 뒤에만 열리는 단추로 한 번 가져온 폰에서만 체성분을 저절로 읽는다 (방침 1-라)', () => {
        expect(LAUNCHER).toContain('if (!healthConnectManager.isBodyImportUsed()) return null');
        expect(readRepoFile(`${base}/HealthConnectBodyActivity.kt`)).toContain('healthConnectManager.markBodyImportUsed()');
        expect(readRepoFile('privacy.html')).toContain('「헬스커넥트」 단추를 누르셨을 때 처음 읽습니다');
        expect(readRepoFile('en/privacy.html')).toContain('From then on, opening the app reads the latest value from the last 30 days');
        const core = readRepoFile('js/app-core.js');
        const button = core.slice(core.indexOf('window.importBodyFromHealthConnect'));
        expect(button.slice(0, 900)).toContain('hasSensitiveDataConsent');
    });
    it('체성분은 걸음수 권한과 따로이고, 단추로 돌아온 길에는 싣지 않는다', () => {
        expect(LAUNCHER).toContain('val body = async { readLaunchBodyJson(launchingUrl) }');
        expect(LAUNCHER).toContain('if (launchingUrl.getQueryParameter("hcStatus") != null) return null');
        expect(LAUNCHER).not.toContain('requestPermissions');
    });
});

describe('앱 연결', () => {
    const core = readRepoFile('js/app-core.js');
    const between = (from, to) => core.slice(core.indexOf(from), core.indexOf(to, core.indexOf(from)));

    it('건강정보 동의가 없으면 저절로 저장하지 않는다 — 읽은 뒤 쓰기 전에 본다', () => {
        const fn = between('async function autoSaveLaunchBody', '/** 자동 저장한 체성분을');
        expect(fn.indexOf('consents?.sensitive?.agreed !== true')).toBeGreaterThan(0);
        expect(fn.indexOf('consents?.sensitive?.agreed !== true')).toBeLessThan(fn.indexOf('writeBatch(db)'));
    });
    it('체성분 단추로 돌아온 길에는 저절로 저장하지 않는다', () => {
        expect(core).toContain('if (params.hcBody && !params.hcStatus)');
    });
    it('다른 날 잰 체중은 식단 탭 체중 칸에 넣지 않는다 (Health Connect·사진)', () => {
        expect(core).toContain("if (isMeasuredOnShownDay(payload.measuredDate)) put('weight'");
        expect(core).toContain('isMeasuredOnShownDay(analysis.measuredDate)');
    });
});
