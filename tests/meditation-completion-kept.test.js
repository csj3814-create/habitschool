import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';
import {
    DEFAULT_MEDITATION_METHOD_ID,
    MEDITATION_METHOD_IDS,
    getMeditationMethodMeta,
    normalizeMeditationLog
} from '../js/meditation-guide.js';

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

function createLocalStorage() {
    const map = new Map();
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => { map.set(k, String(v)); },
        removeItem: (k) => { map.delete(k); },
        has: (k) => map.has(k)
    };
}

function loadMachine({
    docExists = true,
    savedLog = { userId: 'u1', date: DATE, sleepAndMind: {} },
    failDailyLogWrite = false,
    signedIn = true,
    userData = {},
    cachedLog = null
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

    const calls = { toast: [], warn: [], info: [], writes: [], reconcile: [], cache: [], serverReads: 0 };
    const localStorage = createLocalStorage();
    const window = {};
    const env = {
        window,
        localStorage,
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
        HEALTH_AUTOSAVE_READ_TIMEOUT_MS: 1000,
        HEALTH_AUTOSAVE_WRITE_TIMEOUT_MS: 1000,
        getSelectedRecordDateStr: () => DATE,
        getDatesInfo: () => ({ todayStr: DATE }),
        stopMeditationTimerTick: () => {},
        startMeditationTimerTick: () => {},
        closeMindfulnessFullscreenExperience: () => {},
        openMindfulnessFullscreenExperience: async () => {},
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
        // 실제 updateDoc 처럼 문서가 없으면 not-found 로 거절한다.
        updateDoc: async (ref, data) => {
            if (ref.startsWith('daily_logs/') && !docExists) {
                const error = new Error('No document to update');
                error.code = 'not-found';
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
        reconcileSettlementAfterBackgroundSave: (...args) => calls.reconcile.push(args),
        getDietProgramUserData: () => userData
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
    return { ...run, calls, localStorage, flush, dailyLogWrites, userWrites, meditationFields };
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
        expect(m.calls.reconcile).toEqual([['u1', `u1_${DATE}`, DATE]]);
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
        // 문서가 없는 것은 오류가 아니다. 경고 없이 저장 버튼으로 넘긴다.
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

    it('사본이 없으면 사본을 만들지 않는다 — 명상 칸만 든 반쪽 사본이 되지 않게', async () => {
        const m = loadMachine({ cachedLog: null });
        m.start();
        m.complete();
        await m.flush();
        expect(m.dailyLogWrites()).toHaveLength(1);
        expect(m.calls.cache).toHaveLength(0);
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
