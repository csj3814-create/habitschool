import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';
import {
    DEFAULT_MEDITATION_METHOD_ID,
    MEDITATION_METHOD_IDS,
    getMeditationMethodMeta,
    normalizeMeditationLog
} from '../js/meditation-guide.js';
import {
    MEDITATION_WATCH_CANCEL_URL,
    buildMeditationHrRecord,
    buildMeditationWatch,
    buildMeditationWatchUrl,
    computeMeditationHrChange,
    normalizeMeditationHrRecord,
    normalizeMeditationWatch,
    parseMeditationHrPayload,
    practiceWindowFromLog,
    supportsAutoMeditationHr
} from '../js/meditation-hr.js';

// 2026-12-03 명상 계획 1-1: 끝낸 명상이 기록에서 사라지지 않게.
//
// 확인한 것(운영 데이터, 읽기만):
// - 90일 동안 완료 422건이 모두 방법이 비어 있었고 80건은 0초였다. completeMeditationSession 이
//   진행 중 상태를 펼쳐 넣어, 그 안의 빈 completionMethodId·0초가 완료 값이 됐다.
// - 명상을 마친 뒤 방법 칩을 누르면 완료가 풀리고 초안도 지워졌다. 그 뒤 저장하면 그날 명상이 false 로 덮였다.
// 그래서 완료하면 방법·길이를 분명히 넣고, 그날 문서가 있으면 바로 저장하고, 하루 기록은 완료에서 내려가지 않게 했다.
const app = readRepoFile('js/app-core.js');

const slice = (header, endMarker) => {
    const start = app.indexOf(header);
    expect(start).toBeGreaterThan(-1);
    const end = app.indexOf(endMarker, start + header.length);
    expect(end).toBeGreaterThan(start);
    return app.slice(start, end);
};

const DATE = '2026-12-03';
const DRAFT_KEY = 'habitschool-meditation-draft-v1';
const TIMER_KEY = 'habitschool-meditation-timer-v1';
const METHOD_KEY = 'habitschool-meditation-method-v1';

function createLocalStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(k, String(v)); },
        removeItem: (k) => { map.delete(k); },
        has: (k) => map.has(k)
    };
}

// 그 날을 불러오면 기기 안 사본이 남는다. 문서가 있는 날은 문서 그대로, 없는 날은 { awardedPoints: {} } 만.
const EXISTING_DOC_CACHE = { userId: 'u1', date: DATE, sleepAndMind: {}, awardedPoints: {} };
const NO_DOC_CACHE = { awardedPoints: {} };

function loadMachine({
    docExists = true,
    savedLog = { userId: 'u1', date: DATE, sleepAndMind: {} },
    failDailyLogWrite = false,
    signedIn = true,
    userData = {},
    nativeVersion = '',
    hrReady = true,
    sensitiveConsent = true,
    cachedLog = docExists ? EXISTING_DOC_CACHE : NO_DOC_CACHE,
    recentLogs = [],
    tabBroughtBack = false,
    localStorage = createLocalStorage()
} = {}) {
    const sources = [
        slice('function createMeditationUiState(', '\nfunction readMeditationJson('),
        slice('function readMeditationJson(', '\nfunction isMeditationSoundEnabled('),
        slice('function readMeditationTimerState(', '\nfunction stopMeditationTimerTick('),
        slice('function buildMeditationSavePayload(', '\nfunction renderMeditationMethodChips('),
        slice('function completeMeditationSession(', '\nfunction startMeditationTimerTick('),
        slice('function applyMeditationLogToUi(', '\nfunction _getRecordGuideStates('),
        slice('window.selectMeditationMethod = function', '\nwindow.selectMeditationVideo = function'),
        slice('window.startMeditationSession = function', '\nwindow.pauseMeditationSession = function'),
        slice('window.cancelMeditationSession = function', '\nwindow.toggleMeditationSound = function')
    ].join('\n');

    const calls = { toast: [], warn: [], info: [], writes: [], reconcile: [], cache: [], serverReads: 0, updateAttempts: 0, reload: 0, logQueries: 0 };
    const timers = [];
    const listeners = {};
    const window = {
        location: { href: '', reload: () => { calls.reload += 1; } },
        hasSensitiveDataConsent: () => sensitiveConsent,
        setTimeout: (fn) => timers.push(fn),
        clearTimeout: (id) => { timers[id - 1] = null; },
        addEventListener: (type, fn) => { listeners[type] = fn; }
    };
    const env = {
        window,
        localStorage,
        sessionStorage: { getItem: (key) => (key === 'habitschoolTabBroughtBack' && tabBroughtBack ? '1' : null) },
        navigator: {},
        console: {
            ...console,
            warn: (...args) => calls.warn.push(args.join(' ')),
            info: (...args) => calls.info.push(args.join(' '))
        },
        DEFAULT_MEDITATION_METHOD_ID,
        MEDITATION_METHOD_IDS,
        getMeditationMethodMeta,
        normalizeMeditationLog,
        MEDITATION_DRAFT_STORAGE_KEY: DRAFT_KEY,
        MEDITATION_TIMER_STORAGE_KEY: TIMER_KEY,
        MEDITATION_METHOD_STORAGE_KEY: METHOD_KEY,
        collection: () => 'daily_logs', where: () => '', orderBy: () => '', limit: () => '', query: () => 'q',
        getDocs: async () => {
            calls.logQueries += 1;
            return { docs: recentLogs.map((log) => ({ data: () => log })) };
        },
        HEALTH_AUTOSAVE_READ_TIMEOUT_MS: 1000,
        HEALTH_AUTOSAVE_WRITE_TIMEOUT_MS: 1000,
        getSelectedRecordDateStr: () => DATE,
        getDatesInfo: () => ({ todayStr: DATE }),
        stopMeditationTimerTick: () => {},
        startMeditationTimerTick: () => {},
        prepareMindfulnessVideoStart: () => {},
        speakMeditationPrepCue: () => false,
        MEDITATION_PREP_SEC: 5,
        vibrateMeditationCue: () => {},
        cancelMeditationVoiceCue: () => {},
        ensureMeditationAudioContext: () => {},
        playMeditationCue: () => {},
        maybePlayMeditationRunningCue: () => {},
        setMeditationCueTokenFromState: () => {},
        renderMeditationUi: () => {},
        isActiveMeditationStatus: (status) => status === 'running' || status === 'paused',
        getMeditationCountdownSeconds: (s) => (s.status === 'running' && s.endAtMs > 0
            ? Math.max(0, Math.ceil((s.endAtMs - Date.now()) / 1000))
            : Math.max(0, Number(s.remainingSec || 0))),
        showToast: (m) => calls.toast.push(m),
        isEnglishLocale: () => false,
        auth: { currentUser: signedIn ? { uid: 'u1' } : null },
        db: {},
        doc: (_db, col, id) => `${col}/${id}`,
        // 바로 저장은 서버에서 미리 읽지 않는다. 읽으면 센다.
        getDocFromServer: async () => {
            calls.serverReads += 1;
            return { exists: () => docExists, data: () => savedLog };
        },
        setDoc: async (ref, data, opts) => {
            calls.writes.push({ ref, data, opts });
        },
        // 없는 문서에 updateDoc 을 보내면 규칙(update 는 resource.data.userId 를 본다)이 거절한다.
        // not-found 가 아니다 — 에뮬레이터에서 permission-denied 로 확인했다(2026-12-04).
        updateDoc: async (ref, data) => {
            if (ref.startsWith('daily_logs/')) calls.updateAttempts += 1;
            if (ref.startsWith('daily_logs/') && !docExists) {
                const error = new Error('Missing or insufficient permissions.');
                error.code = 'permission-denied';
                throw error;
            }
            if (failDailyLogWrite && ref.startsWith('daily_logs/')) {
                const error = new Error('Missing or insufficient permissions.');
                error.code = 'permission-denied';
                throw error;
            }
            calls.writes.push({ ref, data, opts: 'update' });
        },
        serverTimestamp: () => 'SERVER_TS',
        withRejectingTimeout: (promise) => promise,
        noteFirestoreConnectivityFailure: () => false,
        updateLocalDailyLogCaches: (docId, data, opts) => calls.cache.push({ docId, data, opts }),
        getCachedDailyLog: () => (cachedLog ? JSON.parse(JSON.stringify(cachedLog)) : null),
        // 실제 점수 계산은 points 테스트가 본다. 여기서는 명상을 마치면 마음 10P 로 본다.
        getEffectiveAwardedPointResult: (log, previous) => ({
            awarded: { ...previous, mindPoints: log.sleepAndMind?.meditationDone ? 10 : Number(previous?.mindPoints || 0) }
        }),
        reconcileSettlementAfterBackgroundSave: (...args) => calls.reconcile.push(args),
        getDietProgramUserData: () => userData,
        // 명상 심박 자동 채우기(1.0.21). 기본은 앱 밖이라 아무것도 부르지 않는다.
        ENABLE_HEALTH_CONNECT_STEP_IMPORT: true,
        getRememberedNativeAppSource: () => (nativeVersion ? 'android-shell' : ''),
        getRememberedNativeAppVersion: () => nativeVersion,
        getRememberedMeditationHrReady: () => hrReady,
        getKstDateString: () => DATE,
        getVisibleTabName: () => 'dashboard',
        markNativeStepRefreshAttempt: () => {},
        buildManualHealthConnectReturnUrl: (tab) => `https://habitschool.web.app/?tab=${tab}`,
        readDailyLogForHealthAutoSave: async () => {
            calls.serverReads += 1;
            return savedLog;
        },
        t: (key, values) => `${key}:${values.start}>${values.end}`,
        buildMeditationHrRecord,
        buildMeditationWatch,
        buildMeditationWatchUrl,
        MEDITATION_WATCH_CANCEL_URL,
        computeMeditationHrChange,
        normalizeMeditationHrRecord,
        normalizeMeditationWatch,
        parseMeditationHrPayload,
        practiceWindowFromLog,
        supportsAutoMeditationHr
    };
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const run = new Function(...names, `
        let _meditationUiState = null;
        let _meditationRestorableState = null;
        let _meditationLastCueToken = '';
        ${sources}
        return {
            select: (id) => window.selectMeditationMethod(id),
            start: () => window.startMeditationSession(),
            cancel: () => window.cancelMeditationSession(),
            forgetRestorable: () => { _meditationRestorableState = null; },
            complete: () => completeMeditationSession({ shouldNotify: true }),
            apply: (log) => applyMeditationLogToUi(log, { selectedDateStr: '${DATE}' }),
            payload: (saved) => buildMeditationSavePayload('${DATE}', saved),
            reopen: () => reopenForMeditationHr(),
            healthReopen: () => reopenForHealthRefresh(),
            launch: (params) => autoSaveLaunchMeditationHr('u1', params),
            state: () => _meditationUiState
        };
    `)(...names.map((n) => env[n]));
    const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
    const dailyLogWrites = () => calls.writes.filter((w) => w.ref === `daily_logs/u1_${DATE}`);
    // updateDoc 의 'sleepAndMind.x' 칸을 { x } 로 모은다.
    const meditationFields = (write) => Object.fromEntries(Object.entries(write?.data || {})
        .filter(([key]) => key.startsWith('sleepAndMind.'))
        .map(([key, value]) => [key.slice('sleepAndMind.'.length), value]));
    const userWrites = () => calls.writes.filter((w) => w.ref === 'users/u1');
    return { ...run, window, timers, listeners, calls, localStorage, flush, dailyLogWrites, userWrites, meditationFields };
}

describe('명상을 마치면 방법과 길이가 남는다', () => {
    it('마친 방법 id 와 300초가 바로 그날 기록에 저장된다', async () => {
        const m = loadMachine();
        m.select(MEDITATION_METHOD_IDS.BOX);
        m.start();
        m.complete();
        await m.flush();

        expect(m.state()).toMatchObject({ done: true, completionMethodId: 'box_breathing', completionDurationSec: 300 });
        const writes = m.dailyLogWrites();
        expect(writes).toHaveLength(1);
        // updateDoc: 문서가 없으면 새로 만들지 않는다.
        expect(writes[0].opts).toBe('update');
        expect(m.meditationFields(writes[0])).toEqual({
            meditationDone: true,
            meditationMethodId: 'box_breathing',
            meditationDurationSec: 300,
            meditationCompletedAt: expect.any(String)
        });
        // 명상 네 칸만 쓴다. 화면의 다른 칸(아직 저장하지 않은 사진·글)은 싣지 않는다.
        expect(Object.keys(writes[0].data).sort()).toEqual([
            'sleepAndMind.meditationCompletedAt',
            'sleepAndMind.meditationDone',
            'sleepAndMind.meditationDurationSec',
            'sleepAndMind.meditationMethodId',
            'timestamp'
        ]);
        // 쓰기 앞에 같은 문서를 서버에서 읽지 않는다(2026-12-03 스테이징: 읽기·쓰기가 겹쳐 연결이 멈췄다).
        expect(m.calls.serverReads).toBe(0);
        // 이번 명상으로 받을 마음 점수가 서버에 보일 때까지 기다리게 넘긴다.
        expect(m.calls.reconcile).toEqual([['u1', `u1_${DATE}`, DATE, { expected: { mindPoints: 10 } }]]);
        expect(m.calls.toast.at(-1)).toContain('오늘 기록에 바로 저장했어요');
        expect(m.payload({})).toMatchObject({ meditationDone: true, meditationMethodId: 'box_breathing', meditationDurationSec: 300 });
    });

    it('처음 마친 때를 회원 설정에 한 번만 남긴다', async () => {
        const m = loadMachine();
        m.start();
        m.complete();
        await m.flush();
        expect(m.userWrites()).toEqual([{
            ref: 'users/u1',
            data: { settings: { meditationFirstDoneAt: 'SERVER_TS' } },
            opts: { merge: true }
        }]);

        m.start();
        m.complete();
        await m.flush();
        expect(m.userWrites()).toHaveLength(1);
    });

    it('회원 문서에 이미 처음 날이 있으면 덮지 않는다', async () => {
        const m = loadMachine({ userData: { settings: { meditationFirstDoneAt: '2026-10-01T00:00:00Z' } } });
        m.start();
        m.complete();
        await m.flush();
        expect(m.dailyLogWrites()).toHaveLength(1);
        expect(m.userWrites()).toHaveLength(0);
    });

    it('앱을 닫아 둔 사이 시간이 다 된 명상도 방법과 길이를 남기고 바로 저장한다', async () => {
        const m = loadMachine();
        m.localStorage.setItem(TIMER_KEY, JSON.stringify({
            dateStr: DATE, methodId: 'four_seven_eight', durationSec: 300,
            remainingSec: 0, endAtMs: Date.now() - 1000, status: 'running'
        }));
        m.apply({});
        await m.flush();
        expect(m.state()).toMatchObject({ done: true, completionMethodId: 'four_seven_eight', completionDurationSec: 300 });
        expect(m.meditationFields(m.dailyLogWrites()[0])).toMatchObject({ meditationMethodId: 'four_seven_eight', meditationDurationSec: 300 });
    });
});

describe('바로 저장하지 못하면 저장 버튼으로 남긴다', () => {
    it('그날 문서가 없으면 새로 만들지 않는다 — 첫 기록은 식단 사진', async () => {
        const m = loadMachine({ docExists: false });
        m.start();
        m.complete();
        await m.flush();
        expect(m.dailyLogWrites()).toHaveLength(0);
        expect(m.userWrites()).toHaveLength(0);
        expect(m.localStorage.has(DRAFT_KEY)).toBe(true);
        expect(m.calls.toast.at(-1)).toContain('저장하면 오늘 기록에 반영돼요');
        expect(m.payload({})).toMatchObject({ meditationDone: true, meditationMethodId: 'abdominal_breathing' });
        // 문서가 없는 것은 오류가 아니다. 쓰기를 보내지 않고(보내면 규칙 거절이 온다) 경고 없이 저장 버튼으로 넘긴다.
        expect(m.calls.updateAttempts).toBe(0);
        expect(m.calls.serverReads).toBe(0);
        expect(m.calls.warn).toHaveLength(0);
        expect(m.calls.reconcile).toHaveLength(0);
        expect(m.calls.cache).toHaveLength(0);
    });

    it('쓰기가 거부되면 초안이 남고 경고를 남긴다', async () => {
        const m = loadMachine({ failDailyLogWrite: true });
        m.start();
        m.complete();
        await m.flush();
        expect(m.localStorage.has(DRAFT_KEY)).toBe(true);
        expect(m.calls.warn.some((line) => line.includes('[meditation-autosave]') && line.includes('permission-denied'))).toBe(true);
        expect(m.calls.toast.at(-1)).toContain('저장하면 오늘 기록에 반영돼요');
        expect(m.calls.reconcile).toHaveLength(0);
    });

    it('로그인 전이면 쓰지 않는다', async () => {
        const m = loadMachine({ signedIn: false });
        m.start();
        m.complete();
        await m.flush();
        expect(m.calls.writes).toHaveLength(0);
        expect(m.localStorage.has(DRAFT_KEY)).toBe(true);
    });
});

describe('기기 안 사본에는 명상 칸만 더한다', () => {
    it('저장 버튼이 먼저 끝나 사본이 더 새것이면 그 사본에 명상만 더한다', async () => {
        const m = loadMachine({
            savedLog: { userId: 'u1', date: DATE, sleepAndMind: {} },
            cachedLog: { userId: 'u1', date: DATE, sleepAndMind: { gratitude: '방금 쓴 감사' }, gratitudeWritten: true }
        });
        m.start();
        m.complete();
        await m.flush();
        const cached = m.calls.cache.at(-1);
        expect(cached.docId).toBe(`u1_${DATE}`);
        expect(cached.data.gratitudeWritten).toBe(true);
        expect(cached.data.sleepAndMind).toMatchObject({ gratitude: '방금 쓴 감사', meditationDone: true, meditationMethodId: 'abdominal_breathing' });
    });

    it('사본이 없으면 문서가 있는지 모르니 쓰지 않고 저장 버튼으로 넘긴다', async () => {
        const m = loadMachine({ cachedLog: null });
        m.start();
        m.complete();
        await m.flush();
        expect(m.calls.updateAttempts).toBe(0);
        expect(m.calls.cache).toHaveLength(0);
        expect(m.localStorage.has(DRAFT_KEY)).toBe(true);
        expect(m.calls.toast.at(-1)).toContain('저장하면 오늘 기록에 반영돼요');
    });

    it('자동 AI 분석이 만든 날(사본에 userId 없이 칸만 있음)도 문서가 있는 것으로 보고 쓴다', async () => {
        const m = loadMachine({ cachedLog: { awardedPoints: {}, sleepAndMind: { sleepAnalysis: { summary: 'x' } } } });
        m.start();
        m.complete();
        await m.flush();
        expect(m.calls.updateAttempts).toBe(1);
        expect(m.dailyLogWrites()).toHaveLength(1);
    });

    it('사본은 있는데 서버에 문서가 없으면(드문 경우) 거절을 경고로 남기고 초안을 지킨다', async () => {
        const m = loadMachine({ docExists: false, cachedLog: EXISTING_DOC_CACHE });
        m.start();
        m.complete();
        await m.flush();
        expect(m.calls.updateAttempts).toBe(1);
        expect(m.calls.warn.some((line) => line.includes('[meditation-autosave]') && line.includes('permission-denied'))).toBe(true);
        expect(m.localStorage.has(DRAFT_KEY)).toBe(true);
    });
});

describe('하루 기록은 완료에서 내려가지 않는다', () => {
    it('마친 뒤 칩을 눌러도 완료가 남고, 칩은 다시 할 방법만 고른다', async () => {
        const m = loadMachine({ docExists: false });
        m.start();
        m.complete();
        await m.flush();
        m.select(MEDITATION_METHOD_IDS.FOUR_SEVEN_EIGHT);
        expect(m.state()).toMatchObject({
            done: true,
            status: 'completed',
            methodId: 'four_seven_eight',
            completionMethodId: 'abdominal_breathing',
            completionDurationSec: 300
        });
        expect(m.localStorage.has(DRAFT_KEY)).toBe(true);
        expect(m.payload({})).toMatchObject({ meditationDone: true, meditationMethodId: 'abdominal_breathing' });
    });

    it("'다시 하기' 도중에 저장해도 아까 마친 명상이 실린다", async () => {
        const m = loadMachine({ docExists: false });
        m.start();
        m.complete();
        await m.flush();
        m.start();
        expect(m.state()).toMatchObject({ done: false, status: 'running' });
        expect(m.payload({})).toMatchObject({ meditationDone: true, meditationMethodId: 'abdominal_breathing', meditationDurationSec: 300 });
    });

    it("'다시 하기' 를 중단하면 아까 마친 명상으로 돌아간다", async () => {
        const m = loadMachine({ docExists: false });
        m.start();
        m.complete();
        await m.flush();
        m.start();
        m.cancel();
        expect(m.state()).toMatchObject({ done: true, status: 'completed', completionMethodId: 'abdominal_breathing' });
        expect(m.localStorage.has(DRAFT_KEY)).toBe(true);
    });

    it('돌아갈 상태를 잃었어도 그날 초안이 있으면 중단은 완료로 돌아간다', async () => {
        const m = loadMachine({ docExists: false });
        m.start();
        m.complete();
        await m.flush();
        m.start();
        m.forgetRestorable();
        m.cancel();
        expect(m.state()).toMatchObject({ done: true, completionMethodId: 'abdominal_breathing', completionDurationSec: 300 });
        expect(m.localStorage.has(DRAFT_KEY)).toBe(true);
    });

    it('마친 적 없는 날의 중단은 지금처럼 처음으로', () => {
        const m = loadMachine();
        m.start();
        m.forgetRestorable();
        m.cancel();
        expect(m.state()).toMatchObject({ done: false, status: 'idle', remainingSec: 300 });
        expect(m.localStorage.has(DRAFT_KEY)).toBe(false);
    });

    it('이미 저장된 완료 위에 감사 일기만 저장해도 완료가 남는다', () => {
        const m = loadMachine();
        m.select(MEDITATION_METHOD_IDS.BOX);
        const payload = m.payload({ meditationDone: true, meditationMethodId: 'four_seven_eight', meditationDurationSec: 300 });
        // 저장된 방법·길이·시각은 ...oldData.sleepAndMind 그대로 두고 완료만 다시 적는다.
        expect(payload).toEqual({ meditationDone: true });
    });

    it('마치기 전 저장에는 방법과 길이를 싣지 않는다', () => {
        const m = loadMachine();
        m.select(MEDITATION_METHOD_IDS.BOX);
        const payload = m.payload({});
        expect(payload).toEqual({ meditationDone: false, meditationCompletedAt: '' });
        expect(payload).not.toHaveProperty('meditationMethodId');
        expect(payload).not.toHaveProperty('meditationDurationSec');
    });

    it('저장 흐름은 그날 저장된 기록을 넘겨 완료가 내려가지 않게 한다', () => {
        expect(app).toContain('buildMeditationSavePayload(selectedDateStr, oldData.sleepAndMind)');
    });
});

// 2026-12-17 대표: 명상 심박도 저절로 채우기(1.0.21). 시작할 때 앱에 시각만 적어 두고, 다음에 앱을 열 때 받는다.
describe('명상 심박을 다음에 앱을 열 때 저절로 채운다', () => {
    const WATCH_KEY = 'habitschool_meditation_hr_watch';
    const END_MS = Date.now() - 60_000;
    const DONE_AT = new Date(END_MS).toISOString();
    const watch = { uid: 'u1', dateStr: DATE, completedAt: DONE_AT, durationSec: 300 };
    const consented = { consents: { sensitive: { agreed: true } } };
    // 처음 72, 끝 64. 셸은 앞 2분부터 15초 칸으로 보낸다.
    const launchParams = (forKey = DONE_AT) => ({
        focus: 'health-connect-steps', mhVia: 'launch', mhStatus: 'ok', mhFor: forKey,
        mhStart: String(END_MS - 420_000), mhStep: '15', mhOrigin: 'com.sec.android.app.shealth', mhCount: '32',
        mhHr: Array.from({ length: 32 }, (_, i) => (i < 16 ? 72 : 64)).join(',')
    });
    const logWith = (mind) => ({ userId: 'u1', date: DATE, sleepAndMind: mind });
    // 동의 기록과 그날 기록을 같은 자리(서버)에서 읽는다. 틀이 하나만 돌려주므로 둘을 합쳐 둔다.
    const load = (mind, options = {}) => {
        const m = loadMachine({ nativeVersion: '24', savedLog: { ...logWith(mind), ...consented }, ...options });
        m.localStorage.setItem(WATCH_KEY, JSON.stringify(watch));
        return m;
    };
    const hrWrites = (m) => m.dailyLogWrites().filter((w) => w.data['sleepAndMind.meditationHr']);

    it('시작을 누르면 앱에 끝나는 시각까지 적고, 마친 명상과 이름이 같다', () => {
        const m = loadMachine({ nativeVersion: '24' });
        m.start();
        const url = new URL(m.window.location.href);
        expect(url.pathname).toBe('/meditation-watch');
        const saved = JSON.parse(m.localStorage.getItem(WATCH_KEY));
        expect(saved.completedAt).toBe(new Date(m.state().endAtMs).toISOString());
        expect(url.searchParams.get('for')).toBe(saved.completedAt);
    });

    it('웹·옛 앱·심박을 못 읽는 폰·동의하지 않은 회원은 앱을 부르지 않는다', () => {
        [{}, { nativeVersion: '23' }, { nativeVersion: '24', hrReady: false }, { nativeVersion: '24', sensitiveConsent: false }]
            .forEach((options) => {
                const m = loadMachine(options);
                m.start();
                expect(m.window.location.href).toBe('');
                expect(m.localStorage.has(WATCH_KEY)).toBe(false);
                expect(m.state().status).toBe('running');
            });
    });

    it('그 명상의 기록에 심박만 쓰고 적어 둔 것을 지운다', async () => {
        const mind = { meditationDone: true, meditationCompletedAt: DONE_AT, gratitude: '고마운 하루' };
        const m = load(mind, { cachedLog: logWith(mind) });
        expect(await m.launch(launchParams())).toBe('hcAuto.meditationToday:72>64');
        expect(hrWrites(m)).toHaveLength(1);
        expect(Object.keys(hrWrites(m)[0].data)).toEqual(['sleepAndMind.meditationHr']);
        expect(hrWrites(m)[0].data['sleepAndMind.meditationHr']).toMatchObject({ startBpm: 72, endBpm: 64, forCompletedAt: DONE_AT });
        expect(m.localStorage.has(WATCH_KEY)).toBe(false);
        // 화면 사본의 감사 일기는 그대로다.
        expect(m.calls.cache.at(-1).data.sleepAndMind.gratitude).toBe('고마운 하루');
    });

    it('동의를 거둔 회원이면 쓰지 않고 읽은 값도 남기지 않는다', async () => {
        const m = load({ meditationCompletedAt: DONE_AT }, { savedLog: logWith({ meditationCompletedAt: DONE_AT }) });
        expect(await m.launch(launchParams())).toBe('');
        expect(hrWrites(m)).toHaveLength(0);
        expect(m.localStorage.has(WATCH_KEY)).toBe(false);
    });

    it('다른 명상의 값, 이미 채운 명상, 그 뒤 다시 한 명상에는 쓰지 않는다', async () => {
        const other = load({ meditationCompletedAt: DONE_AT });
        expect(await other.launch(launchParams('2026-12-01T00:00:00.000Z'))).toBe('');
        expect(other.calls.serverReads).toBe(0);

        const filled = load({ meditationCompletedAt: DONE_AT, meditationHr: { startBpm: 80, endBpm: 70, forCompletedAt: DONE_AT } });
        expect(await filled.launch(launchParams())).toBe('');
        expect(hrWrites(filled)).toHaveLength(0);

        const again = load({ meditationCompletedAt: new Date(END_MS + 30_000).toISOString() });
        expect(await again.launch(launchParams())).toBe('');
        expect(hrWrites(again)).toHaveLength(0);
        expect(again.localStorage.has(WATCH_KEY)).toBe(false);
    });

    it('저장이 실패하면 들고 있다가 다음에 앱을 열 때 쓴다', async () => {
        const m = load({ meditationCompletedAt: DONE_AT }, { failDailyLogWrite: true });
        expect(await m.launch(launchParams())).toBe('');
        const kept = JSON.parse(m.localStorage.getItem(WATCH_KEY));
        expect(kept.record).toMatchObject({ startBpm: 72, endBpm: 64 });

        const next = load({ meditationCompletedAt: DONE_AT });
        next.localStorage.setItem(WATCH_KEY, JSON.stringify(kept));
        // 이번에는 셸이 심박을 안 보냈다. 들고 있던 값만으로 쓴다.
        expect(await next.launch({ focus: 'health-connect-steps' })).toBe('hcAuto.meditationToday:72>64');
        expect(hrWrites(next)).toHaveLength(1);
    });

    it('오래 비웠다 돌아오면 셸을 거쳐 다시 연다. 세 번까지만', async () => {
        const m = load({ meditationCompletedAt: DONE_AT });
        expect(m.reopen()).toBe(true);
        const url = new URL(m.window.location.href);
        expect(url.pathname).toBe('/reopen');
        expect(url.searchParams.get('returnTo')).toBe('https://habitschool.web.app/?tab=dashboard');
        // 셸이 나타나지 않으면 예전처럼 새로 고치고, 나타나면 새로 고치지 않는다.
        m.timers.at(-1)();
        expect(m.calls.reload).toBe(1);
        expect(m.reopen()).toBe(true);
        m.listeners.blur();
        expect(m.timers.at(-1)).toBeNull();
        expect(m.reopen()).toBe(true);
        expect(m.reopen()).toBe(false);
        // 그 길로 온 심박도 같은 기록에 들어간다.
        await m.launch(launchParams());
        expect(hrWrites(m)).toHaveLength(1);
    });

    it('채울 것이 없으면 셸을 거치지 않는다', () => {
        expect(loadMachine({ nativeVersion: '24' }).reopen()).toBe(false);
        // 못 쓴 값을 들고 있으면 그냥 새로 고치면 쓴다.
        const unsaved = load({});
        unsaved.localStorage.setItem(WATCH_KEY, JSON.stringify({ ...watch, record: { startBpm: 72 } }));
        expect(unsaved.reopen()).toBe(false);
        // 아직 명상 중이다.
        const running = loadMachine({ nativeVersion: '24' });
        running.start();
        expect(running.reopen()).toBe(false);
        [{ nativeVersion: '' }, { nativeVersion: '23' }, { hrReady: false }, { sensitiveConsent: false }].forEach((options) => {
            const m = load({}, options);
            expect(m.reopen()).toBe(false);
            expect(m.window.location.href).toBe('');
        });
        expect(app).toContain('if (!reopenForMeditationHr() && !reopenForHealthRefresh()) location.reload();');
    });

    it('채울 명상이 없어도 1.0.21 이상 앱이면 셸을 거쳐 걸음수·체성분을 새로 읽는다', () => {
        const m = loadMachine({ nativeVersion: '24' });
        expect(m.reopen()).toBe(false);
        expect(m.healthReopen()).toBe(true);
        const url = new URL(m.window.location.href);
        expect(url.pathname).toBe('/reopen');
        expect(url.searchParams.get('source')).toBe('web-return');
        expect(url.searchParams.get('returnTo')).toBe('https://habitschool.web.app/?tab=dashboard');
        // 셸이 나타나지 않으면 예전처럼 새로 고친다.
        m.timers.at(-1)();
        expect(m.calls.reload).toBe(1);
        // 동의·명상 심박 준비와 상관없다 — 런처가 권한 있는 것만 읽는다.
        expect(loadMachine({ nativeVersion: '24', hrReady: false, sensitiveConsent: false }).healthReopen()).toBe(true);
    });

    it('예전 앱·웹·명상 중·되살린 탭이면 셸을 거치지 않고 그냥 새로 고친다', () => {
        [{ nativeVersion: '' }, { nativeVersion: '23' }, { nativeVersion: '24', tabBroughtBack: true }].forEach((options) => {
            const m = loadMachine(options);
            expect(m.healthReopen()).toBe(false);
            expect(m.window.location.href).toBe('');
        });
        const running = loadMachine({ nativeVersion: '24' });
        running.start();
        expect(running.healthReopen()).toBe(false);
    });

    it('중단하면 셸과 기기에서 시각을 지운다', () => {
        const m = loadMachine({ nativeVersion: '24' });
        m.start();
        m.cancel();
        expect(m.localStorage.has(WATCH_KEY)).toBe(false);
        expect(m.window.location.href).toBe(MEDITATION_WATCH_CANCEL_URL);
        expect(new URL(MEDITATION_WATCH_CANCEL_URL).searchParams.has('for')).toBe(false);
    });

    it('걸음수·체성분이 함께 오지 않는 회원도 못 쓴 값을 다시 쓴다', () => {
        const start = app.indexOf('function startHealthConnectAutoSave(');
        const body = app.slice(start, app.indexOf('\n}\n', start) + 3);
        const run = (unsaved, params) => {
            let called = 0;
            new Function('ENABLE_HEALTH_CONNECT_STEP_IMPORT', 'hasUnsavedMeditationHr', 'autoSaveHealthConnectLaunchImport', 'params',
                `${body}; startHealthConnectAutoSave(params);`)(true, () => unsaved, async () => { called += 1; }, params);
            return called;
        };
        expect(run(true, {})).toBe(1);
        expect(run(false, {})).toBe(0);
        // 주소에 아무것도 안 붙은 길에서도 그 문까지 온다.
        expect(app).toContain("if ((params.hcBody || params.mhStatus || hasUnsavedMeditationHr()) && params.focus !== 'health-connect-steps') {");
    });

    it('앱을 닫아 둔 사이 끝난 명상은, 명상이 저장된 뒤에 심박을 쓴다', async () => {
        const m = load({}, {});
        m.localStorage.setItem(TIMER_KEY, JSON.stringify({
            dateStr: DATE, methodId: MEDITATION_METHOD_IDS.BOX, durationSec: 300, remainingSec: 0, endAtMs: END_MS, status: 'running'
        }));
        // 심박이 먼저 왔다. 서버에는 아직 이 명상이 없다.
        expect(await m.launch(launchParams())).toBe('');
        expect(hrWrites(m)).toHaveLength(0);
        m.apply({});
        await m.flush();
        await m.flush();
        expect(m.state().completedAt).toBe(DONE_AT);
        expect(hrWrites(m)).toHaveLength(1);
        expect(m.localStorage.has(WATCH_KEY)).toBe(false);
    });
});

// 2026-12-17 대표: "호흡 명상 방법 기존에 했던 걸로 저장되어 있게 해줘. 복식호흡으로 바뀌어 있더라고."
describe('지난번에 한 명상 방법으로 시작한다', () => {
    const { ABDOMINAL, BOX, FOUR_SEVEN_EIGHT } = MEDITATION_METHOD_IDS;
    const done = (date, methodId) => ({ date, sleepAndMind: { meditationDone: true, meditationMethodId: methodId, meditationDurationSec: 300 } });

    it('「시작」한 방법이 앱을 새로 열어도 골라져 있다', () => {
        const localStorage = createLocalStorage();
        const first = loadMachine({ localStorage });
        first.select(BOX);
        first.start();
        first.cancel();
        const next = loadMachine({ localStorage });
        next.apply({});
        expect(next.state()).toMatchObject({ status: 'idle', done: false, methodId: BOX, durationSec: 300 });
    });

    it('칩만 눌러 본 방법은 기억하지 않는다', () => {
        const localStorage = createLocalStorage();
        const first = loadMachine({ localStorage });
        first.select(BOX);
        expect(localStorage.has(METHOD_KEY)).toBe(false);
    });

    it('이 기기에 기억이 없으면 최근 기록에서 한 번만 찾는다', async () => {
        const recentLogs = [{ date: DATE, sleepAndMind: {} }, done('2026-12-02', FOUR_SEVEN_EIGHT), done('2026-12-01', BOX)];
        const m = loadMachine({ recentLogs });
        m.apply({});
        expect(m.state().methodId).toBe(ABDOMINAL);
        await m.flush();
        expect(m.state()).toMatchObject({ status: 'idle', methodId: FOUR_SEVEN_EIGHT });
        m.apply({});
        await m.flush();
        expect(m.state().methodId).toBe(FOUR_SEVEN_EIGHT);
        expect(m.calls.logQueries).toBe(1);
    });

    it('찾는 사이 「시작」했으면 하던 명상을 바꾸지 않는다', async () => {
        const m = loadMachine({ recentLogs: [done('2026-12-02', FOUR_SEVEN_EIGHT)] });
        m.apply({});
        m.select(BOX);
        m.start();
        await m.flush();
        expect(m.state()).toMatchObject({ status: 'running', methodId: BOX });
        expect(JSON.parse(m.localStorage.getItem(METHOD_KEY)).methodId).toBe(BOX);
    });

    it('명상한 적이 없으면 복식호흡이고, 다음에 다시 읽지 않는다', async () => {
        const localStorage = createLocalStorage();
        const m = loadMachine({ localStorage });
        m.apply({});
        await m.flush();
        expect(m.state().methodId).toBe(ABDOMINAL);
        const next = loadMachine({ localStorage });
        next.apply({});
        await next.flush();
        expect(next.calls.logQueries).toBe(0);
    });

    it('지난 날짜를 열어 본 것이 더 새로운 기억을 덮지 않는다', () => {
        const m = loadMachine();
        m.localStorage.setItem(METHOD_KEY, JSON.stringify({ methodId: BOX, date: '2026-12-10' }));
        m.apply(done(DATE, FOUR_SEVEN_EIGHT).sleepAndMind);
        expect(JSON.parse(m.localStorage.getItem(METHOD_KEY)).methodId).toBe(BOX);
    });
});

// 2026-12-17 에뮬레이터(크롬 147): 폰이 정리했다가 되살린 탭에서는 새로 고치거나 한 번 누른 뒤에도 "Continue to Habit School?" 창이 떴다.
describe('크롬이 막는 화면에서는 셸을 부르지 않는다', () => {
    const canOpen = (tabBroughtBack) => {
        const m = loadMachine({ nativeVersion: '24', tabBroughtBack });
        m.localStorage.setItem('habitschool_meditation_hr_watch', JSON.stringify({
            uid: 'u1', dateStr: DATE, completedAt: new Date(Date.now() - 600000).toISOString(), durationSec: 300
        }));
        const opened = m.reopen();
        return { opened, tries: JSON.parse(m.localStorage.getItem('habitschool_meditation_hr_watch')).reopenTries || 0 };
    };
    it('되살린 적 없는 탭에서만 부르고, 막힐 때는 횟수도 쓰지 않는다', () => {
        expect(canOpen(false)).toEqual({ opened: true, tries: 1 });
        expect(canOpen(true)).toEqual({ opened: false, tries: 0 });
    });
});
