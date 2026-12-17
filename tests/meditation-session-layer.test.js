import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';
import {
    MEDITATION_METHOD_IDS,
    getMeditationMethodMeta,
    getMeditationPhaseUiState
} from '../js/meditation-guide.js';

// 2026-12-04 명상 계획 1-2: 진행 화면 — 어둡게, 크게, 화면을 켜 둔 채.
// 명상의 절반이 저녁이고, 화면이 꺼지면 안내가 멈췄다(저장소에 wakeLock·vibrate 가 0건이었다).
// 시작하면 앱 안 어두운 전체 화면으로 넘어가고, 진행 중에만 화면을 켜 두며, 안드로이드는 숨 박자에 맞춰 짧게 떤다.
const app = readRepoFile('js/app-core.js');
const indexHtml = readRepoFile('index.html');

const slice = (header, endMarker) => {
    const start = app.indexOf(header);
    expect(start, header).toBeGreaterThan(-1);
    const end = app.indexOf(endMarker, start + header.length);
    expect(end, endMarker).toBeGreaterThan(start);
    return app.slice(start, end);
};

const flush = async () => {
    for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

function createWakeLockApi({ rejectWith = null, holdResolve = false } = {}) {
    const log = [];
    const sentinels = [];
    const waiting = [];
    const api = {
        request: (type) => {
            log.push(`request:${type}`);
            if (rejectWith) return Promise.reject(rejectWith);
            const sentinel = {
                released: false,
                listeners: {},
                addEventListener(name, fn) { this.listeners[name] = fn; },
                release() {
                    this.released = true;
                    log.push('release');
                    this.listeners.release?.();
                    return Promise.resolve();
                }
            };
            sentinels.push(sentinel);
            if (holdResolve) {
                return new Promise((resolve) => waiting.push(() => resolve(sentinel)));
            }
            return Promise.resolve(sentinel);
        }
    };
    return { api, log, sentinels, resolveNext: () => waiting.shift()?.() };
}

function loadDeviceHelpers({ wakeLock = null, vibrate = undefined, maxTouchPoints = 5, coarse = false, stored = {}, userActivation = undefined } = {}) {
    const source = slice('function isMeditationVibrationSupported(', '\nfunction getSelectedMeditationVideoId(');
    const warns = [];
    const vibrations = [];
    const storage = new Map(Object.entries(stored));
    const navigator = { maxTouchPoints };
    if (userActivation) navigator.userActivation = userActivation;
    if (wakeLock) navigator.wakeLock = wakeLock;
    if (vibrate !== undefined) navigator.vibrate = vibrate === true ? (pattern) => { vibrations.push(pattern); return true; } : vibrate;
    const document = { visibilityState: 'visible' };
    const env = {
        navigator,
        document,
        window: { matchMedia: () => ({ matches: coarse }) },
        localStorage: {
            getItem: (k) => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v))
        },
        console: { ...console, warn: (...args) => warns.push(args.join(' ')) },
        MEDITATION_VIBRATION_STORAGE_KEY: 'habitschool-meditation-vibration-v1',
        MEDITATION_VIBRATION_PATTERNS: { inhale: [60], exhale: [60, 110, 60], mindfulness_start: [60], complete: [140, 100, 140] }
    };
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const api = new Function(...names, `
        let _meditationVibrationEnabled = null;
        let _meditationWakeLock = null;
        let _meditationWakeLockWanted = false;
        let _meditationWakeLockGeneration = 0;
        let _meditationWakeLockPending = null;
        let _meditationWakeLockUnsupportedWarned = false;
        ${source}
        return {
            isMeditationVibrationSupported, isMeditationVibrationEnabled, persistMeditationVibrationEnabled,
            vibrateMeditationCue, requestMeditationWakeLock, releaseMeditationWakeLock,
            held: () => _meditationWakeLock
        };
    `)(...names.map((n) => env[n]));
    return { ...api, warns, vibrations, storage, document };
}

describe('화면 켜 두기(Wake Lock)', () => {
    it('진행 중에 한 번 잡고, 거듭 불러도 한 번만 요청한다', async () => {
        const wl = createWakeLockApi();
        const m = loadDeviceHelpers({ wakeLock: wl.api });
        await m.requestMeditationWakeLock();
        await m.requestMeditationWakeLock();
        expect(wl.log).toEqual(['request:screen']);
        expect(m.held()).toBe(wl.sentinels[0]);
    });

    it('풀면 놓고, 다시 잡으면 새로 요청한다(일시정지 → 재개)', async () => {
        const wl = createWakeLockApi();
        const m = loadDeviceHelpers({ wakeLock: wl.api });
        await m.requestMeditationWakeLock();
        m.releaseMeditationWakeLock();
        await flush();
        expect(m.held()).toBe(null);
        await m.requestMeditationWakeLock();
        expect(wl.log).toEqual(['request:screen', 'release', 'request:screen']);
        expect(wl.sentinels[1].released).toBe(false);
    });

    it('요청이 오가는 사이에 풀면, 늦게 온 잠금은 바로 놓는다', async () => {
        const wl = createWakeLockApi({ holdResolve: true });
        const m = loadDeviceHelpers({ wakeLock: wl.api });
        const pending = m.requestMeditationWakeLock();
        await flush();
        m.releaseMeditationWakeLock();
        wl.resolveNext();
        expect(await pending).toBe(false);
        await flush();
        expect(wl.sentinels[0].released).toBe(true);
        expect(m.held()).toBe(null);
    });

    it('풀고 곧바로 다시 잡아도(빠른 일시정지·재개) 옛 요청이 새 잠금을 가로채지 않는다', async () => {
        const wl = createWakeLockApi({ holdResolve: true });
        const m = loadDeviceHelpers({ wakeLock: wl.api });
        const first = m.requestMeditationWakeLock();
        await flush();
        m.releaseMeditationWakeLock();
        const second = m.requestMeditationWakeLock();
        await flush();
        wl.resolveNext();
        wl.resolveNext();
        expect(await first).toBe(false);
        expect(await second).toBe(true);
        await flush();
        expect(wl.sentinels[0].released).toBe(true);
        expect(m.held()).toBe(wl.sentinels[1]);
        expect(wl.sentinels[1].released).toBe(false);
    });

    it('브라우저가 스스로 풀면(앱을 뒤로 보냄) 잡은 것이 없다고 보고 다시 잡을 수 있다', async () => {
        const wl = createWakeLockApi();
        const m = loadDeviceHelpers({ wakeLock: wl.api });
        await m.requestMeditationWakeLock();
        wl.sentinels[0].release();
        expect(m.held()).toBe(null);
        await m.requestMeditationWakeLock();
        expect(m.held()).toBe(wl.sentinels[1]);
    });

    it('앱이 뒤에 있으면 요청하지 않는다(브라우저가 거절한다)', async () => {
        const wl = createWakeLockApi();
        const m = loadDeviceHelpers({ wakeLock: wl.api });
        m.document.visibilityState = 'hidden';
        expect(await m.requestMeditationWakeLock()).toBe(false);
        expect(wl.log).toEqual([]);
    });

    it('지원하지 않는 기기는 넘어가되 경고를 한 번 남긴다', async () => {
        const m = loadDeviceHelpers({ wakeLock: null });
        expect(await m.requestMeditationWakeLock()).toBe(false);
        expect(await m.requestMeditationWakeLock()).toBe(false);
        expect(m.warns.filter((w) => w.includes('Wake Lock'))).toHaveLength(1);
    });

    it('요청이 거절되면(절전 모드 등) 경고를 남기고 명상은 그대로 간다', async () => {
        const err = Object.assign(new Error('battery saver'), { name: 'NotAllowedError' });
        const wl = createWakeLockApi({ rejectWith: err });
        const m = loadDeviceHelpers({ wakeLock: wl.api });
        expect(await m.requestMeditationWakeLock()).toBe(false);
        expect(m.warns.some((w) => w.includes('NotAllowedError'))).toBe(true);
    });
});

describe('진동', () => {
    it('터치 기기에서 navigator.vibrate 가 있을 때만 쓴다(아이폰·데스크톱은 숨김)', () => {
        expect(loadDeviceHelpers({ vibrate: true, maxTouchPoints: 5 }).isMeditationVibrationSupported()).toBe(true);
        expect(loadDeviceHelpers({ vibrate: undefined, maxTouchPoints: 5 }).isMeditationVibrationSupported()).toBe(false);
        expect(loadDeviceHelpers({ vibrate: true, maxTouchPoints: 0, coarse: false }).isMeditationVibrationSupported()).toBe(false);
        expect(loadDeviceHelpers({ vibrate: true, maxTouchPoints: 0, coarse: true }).isMeditationVibrationSupported()).toBe(true);
    });

    it('들이쉼에 한 번, 내쉼에 두 번, 멈춤에는 떨지 않는다', () => {
        const m = loadDeviceHelpers({ vibrate: true });
        m.vibrateMeditationCue('inhale');
        m.vibrateMeditationCue('hold');
        m.vibrateMeditationCue('exhale');
        expect(m.vibrations).toEqual([[60], [60, 110, 60]]);
    });

    it('기본은 켬, 끄면 기억하고 떨지 않는다', () => {
        const m = loadDeviceHelpers({ vibrate: true });
        expect(m.isMeditationVibrationEnabled()).toBe(true);
        m.persistMeditationVibrationEnabled(false);
        expect(m.storage.get('habitschool-meditation-vibration-v1')).toBe('0');
        m.vibrateMeditationCue('inhale');
        expect(m.vibrations).toEqual([]);
        const again = loadDeviceHelpers({ vibrate: true, stored: { 'habitschool-meditation-vibration-v1': '0' } });
        expect(again.isMeditationVibrationEnabled()).toBe(false);
    });

    it('화면을 한 번도 누르지 않은 페이지에서는 보내지 않는다(크롬이 막고 콘솔 오류를 남긴다)', () => {
        const m = loadDeviceHelpers({ vibrate: true, userActivation: { hasBeenActive: false } });
        expect(m.vibrateMeditationCue('inhale')).toBe(false);
        expect(m.vibrations).toEqual([]);
        const tapped = loadDeviceHelpers({ vibrate: true, userActivation: { hasBeenActive: true } });
        expect(tapped.vibrateMeditationCue('inhale')).toBe(true);
        expect(tapped.vibrations).toEqual([[60]]);
    });

    it('진동이 던지면 경고만 남긴다', () => {
        const m = loadDeviceHelpers({ vibrate: () => { throw new Error('blocked'); } });
        expect(m.vibrateMeditationCue('inhale')).toBe(false);
        expect(m.warns.some((w) => w.includes('blocked'))).toBe(true);
    });

    it('명상 중에 소리를 꺼도 다음 틱이 같은 단계로 다시 떨지 않는다', () => {
        const cueFns = slice('function setMeditationCueTokenFromState(', '\n/**');
        const toggle = slice('window.toggleMeditationSound = function', '\nwindow.toggleMeditationVibration = function');
        const vibrations = [];
        let soundOn = true;
        const env = {
            window: {},
            getMeditationRunningCueInfo: (st) => (st && st.status === 'running'
                ? { token: 'd:box:0:1', kind: 'inhale', voiceCue: '', cycleIndex: 0 } : null),
            isMeditationSoundEnabled: () => soundOn,
            persistMeditationSoundEnabled: (v) => { soundOn = v; },
            ensureMeditationAudioContext: () => {},
            cancelMeditationVoiceCue: () => {},
            speakMeditationVoiceCue: () => false,
            playMeditationCue: () => {},
            vibrateMeditationCue: (kind) => vibrations.push(kind),
            renderMeditationUi: () => {},
            MEDITATION_VOICE_INTRO_CYCLES: 3
        };
        const names = Object.keys(env);
        // eslint-disable-next-line no-new-func
        const run = new Function(...names, `
            let _meditationUiState = { status: 'running' };
            let _meditationLastCueToken = '';
            ${cueFns}
            ${toggle}
            maybePlayMeditationRunningCue({ force: true });   // 시작: 들이쉼 한 번
            window.toggleMeditationSound();                    // 들이쉼 도중 소리 끔
            maybePlayMeditationRunningCue({ force: false });   // 1초 뒤 틱, 같은 단계
        `);
        run(...names.map((n) => env[n]));
        expect(vibrations).toEqual(['inhale']);
    });

    it('소리를 켜며 지금 단계를 다시 들려줄 때는 떨지 않는다', () => {
        const toggle = slice('window.toggleMeditationSound = function', '\nwindow.toggleMeditationVibration = function');
        expect(toggle).toContain('maybePlayMeditationRunningCue({ force: true, vibrate: false })');
        expect(slice('function maybePlayMeditationRunningCue(', '\n/**')).toContain('if (vibrate) vibrateMeditationCue(cueInfo.kind);');
    });
});

function createElement(id) {
    const style = new Map();
    const classes = new Set();
    return {
        id,
        hidden: false,
        textContent: '',
        dataset: {},
        offsetWidth: 100,
        style: {
            setProperty: (k, v) => style.set(k, v),
            get: (k) => style.get(k),
            history: []
        },
        classList: {
            toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
            contains: (c) => classes.has(c)
        },
        _style: style
    };
}

function loadLayer() {
    const source = slice('function syncMindfulnessVideoFrame(', '\nfunction getMeditationPhaseStartFill(');
    const ids = ['meditation-session-layer', 'meditation-session-breath', 'meditation-session-orb',
        'meditation-session-breath-label', 'meditation-session-breath-count', 'meditation-mindfulness-iframe'];
    const els = Object.fromEntries(ids.map((id) => [id, createElement(id)]));
    els['meditation-session-layer'].hidden = true;
    const scaleLog = [];
    const orb = els['meditation-session-orb'];
    const origSet = orb.style.setProperty;
    orb.style.setProperty = (k, v) => { scaleLog.push(`${k}=${v}`); origSet(k, v); };
    const metas = [
        { attrs: { content: '#FF9800' }, dataset: {} },
        { attrs: { content: '#17151A' }, dataset: {} }
    ].map((m) => ({
        ...m,
        getAttribute: (k) => m.attrs[k],
        setAttribute: (k, v) => { m.attrs[k] = v; }
    }));
    const rootClasses = new Set();
    const calls = { request: 0, release: 0 };
    // body 바로 아래 칸들: 앱 본문, 이미 다른 기능이 inert 로 둔 칸, 알림, 진행 화면
    const bodyChildren = [
        { id: 'app', tagName: 'DIV', inert: false, dataset: {} },
        { id: 'other-inert', tagName: 'DIV', inert: true, dataset: {} },
        { id: 'toast', tagName: 'DIV', inert: false, dataset: {} },
        els['meditation-session-layer'],
        { id: '', tagName: 'SCRIPT', inert: false, dataset: {} }
    ];
    els['meditation-session-layer'].tagName = 'DIV';
    // 화면 그리기(requestAnimationFrame)는 손으로 한 장씩 넘긴다. 시계도 손으로.
    const frames = [];
    const clock = { now: 1_000_000 };
    const fakeWindow = {
        requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
        cancelAnimationFrame: () => { frames.length = 0; }
    };
    const env = {
        window: fakeWindow,
        Date: { now: () => clock.now },
        getMeditationPhaseUiState,
        document: {
            getElementById: (id) => els[id] || null,
            querySelectorAll: () => metas,
            body: { children: bodyChildren },
            documentElement: { classList: { toggle: (c, on) => (on ? rootClasses.add(c) : rootClasses.delete(c)) } }
        },
        requestMeditationWakeLock: () => { calls.request += 1; return Promise.resolve(true); },
        releaseMeditationWakeLock: () => { calls.release += 1; },
        isEnglishLocale: () => false,
        getSelectedMeditationVideoId: () => 'calm-ocean-2',
        getMindfulnessVideoStartSec: () => 0,
        buildMindfulnessVideoEmbedUrl: (_id, { autoplay }) => `https://www.youtube-nocookie.com/embed/x?autoplay=${autoplay ? 1 : 0}`,
        MEDITATION_ORB_MIN_SCALE: 0.55,
        MEDITATION_SESSION_THEME_COLOR: '#0B0F14'
    };
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const api = new Function(...names, `
        let _meditationUiState = null;
        let _meditationSessionLayerOpen = false;
        let _meditationPickerOpen = true;
        let _meditationOrbFrame = 0;
        let _meditationOrbLastScale = '';
        ${source}
        return {
            syncMeditationSessionLayer, renderMeditationBreathOrb, syncMindfulnessVideoFrame,
            getMeditationBreathScale, getMeditationBreathFill, getMeditationOrbScaleAt,
            setState: (s) => { _meditationUiState = s; },
            pickerOpen: () => _meditationPickerOpen
        };
    `)(...names.map((n) => env[n]));
    // 다음 화면 한 장: 그 시각으로 시계를 옮기고, 걸려 있는 그리기를 부른다.
    const frame = (atMs) => {
        clock.now = atMs;
        const fn = frames.shift();
        if (fn) fn(atMs);
        return !!fn;
    };
    const scale = () => els['meditation-session-orb']._style.get('--breath-scale');
    return { ...api, els, metas, rootClasses, calls, scaleLog, bodyChildren, frames, frame, clock, scale };
}

describe('진행 화면', () => {
    const running = { dateStr: '2026-12-04', methodId: MEDITATION_METHOD_IDS.ABDOMINAL, status: 'running', endAtMs: 1000 };

    it('진행 중이면 열고 화면을 켜 두며, 상단 색을 어둡게 바꾸고 바꾸기 칩을 접는다', () => {
        const m = loadLayer();
        expect(m.syncMeditationSessionLayer(running)).toEqual({ opened: true, closed: false });
        expect(m.els['meditation-session-layer'].hidden).toBe(false);
        expect(m.rootClasses.has('meditation-session-open')).toBe(true);
        expect(m.calls.request).toBe(1);
        expect(m.metas.map((x) => x.attrs.content)).toEqual(['#0B0F14', '#0B0F14']);
        expect(m.pickerOpen()).toBe(false);
    });

    it('열려 있는 동안 뒤 화면은 inert(키보드 초점이 덮인 앱으로 빠지지 않게), 닫으면 우리가 건 것만 푼다', () => {
        const m = loadLayer();
        const [appEl, otherInert, toast, layer, script] = m.bodyChildren;
        m.syncMeditationSessionLayer(running);
        expect(appEl.inert).toBe(true);
        expect(toast.inert).toBe(false);
        expect(layer.inert).toBeFalsy();
        expect(script.inert).toBe(false);
        m.syncMeditationSessionLayer({ ...running, status: 'completed', done: true });
        expect(appEl.inert).toBe(false);
        expect(appEl.dataset.meditationInert).toBeUndefined();
        expect(otherInert.inert).toBe(true);
    });

    it('일시정지에는 화면은 그대로 두고 화면 켜 두기만 푼다', () => {
        const m = loadLayer();
        m.syncMeditationSessionLayer(running);
        expect(m.syncMeditationSessionLayer({ ...running, status: 'paused', endAtMs: 0 })).toEqual({ opened: false, closed: false });
        expect(m.els['meditation-session-layer'].hidden).toBe(false);
        expect(m.calls.release).toBe(1);
    });

    it('완료·중단이면 닫고, 화면 켜 두기를 풀고, 상단 색을 되돌린다', () => {
        const m = loadLayer();
        m.syncMeditationSessionLayer(running);
        expect(m.syncMeditationSessionLayer({ ...running, status: 'completed', done: true })).toEqual({ opened: false, closed: true });
        expect(m.els['meditation-session-layer'].hidden).toBe(true);
        expect(m.rootClasses.has('meditation-session-open')).toBe(false);
        expect(m.calls.release).toBe(1);
        expect(m.metas.map((x) => x.attrs.content)).toEqual(['#FF9800', '#17151A']);
        expect(m.metas.every((x) => x.dataset.meditationPrevColor === undefined)).toBe(true);
    });

    it('마음챙김 영상은 진행 중에만 주소를 넣고, 끝나면 비운다', () => {
        const m = loadLayer();
        const iframe = m.els['meditation-mindfulness-iframe'];
        m.syncMindfulnessVideoFrame({ active: true, autoplay: true });
        expect(iframe.src).toContain('autoplay=1');
        m.syncMindfulnessVideoFrame({ active: true, autoplay: false });
        expect(iframe.src).toContain('autoplay=0');
        m.syncMindfulnessVideoFrame({ active: false });
        expect(iframe.src).toBe('about:blank');
    });

    // 2026-12-04 대표: "실시간 풍선처럼 서서히 커지고 작아지면 더 좋지." 화면마다 실제 시각으로 크기를 정한다.
    const startRunning = (m, { prepMs = 0, methodId = MEDITATION_METHOD_IDS.ABDOMINAL } = {}) => {
        const t0 = m.clock.now;
        const state = { ...running, methodId, durationSec: 300, endAtMs: t0 + prepMs + 300_000 };
        m.setState(state);
        const at = (elapsedSec) => getMeditationPhaseUiState(methodId, { elapsedSec, remainingSec: 300 - elapsedSec, totalSec: 300 });
        m.renderMeditationBreathOrb(state, at(0), { prepSec: Math.ceil(prepMs / 1000) });
        return { t0, state, at };
    };

    it('숨 원은 풍선처럼 실시간으로 — 들이쉼 동안 서서히 커지고 내쉼 동안 서서히 작아진다', () => {
        const m = loadLayer();
        const { t0 } = startRunning(m);
        const seen = [0, 500, 1000, 2000, 3000, 4000, 7000, 9500, 10000].map((ms) => {
            expect(m.frame(t0 + ms)).toBe(true);
            return m.scale();
        });
        // 복식호흡: 들이쉼 4초(0.55 → 1, 천천히 시작해 천천히 멈춤), 내쉼 6초(1 → 0.55), 다시 들이쉼
        expect(seen).toEqual(['0.55', '0.5671', '0.6159', '0.775', '0.9341', '1', '0.775', '0.5577', '0.55']);
        // 그리기는 진행 중인 동안 계속 걸려 있다(한 장 그리면 다음 장을 건다).
        expect(m.frames).toHaveLength(1);
        // CSS 전환은 쓰지 않는다 — 커질 때 브라우저가 다시 그리느라 늦게 출발했다.
        expect(m.scaleLog.some((x) => x.startsWith('--breath-duration'))).toBe(false);
    });

    it('가운데 글자는 매초 틱이 쓴다(단계 이름과 그 단계 남은 초)', () => {
        const m = loadLayer();
        const { state, at } = startRunning(m);
        m.renderMeditationBreathOrb(state, at(1));
        expect(m.els['meditation-session-breath-label'].textContent).toBe('들이쉼');
        expect(m.els['meditation-session-breath-count'].textContent).toBe('3');
        m.renderMeditationBreathOrb(state, at(4));
        expect(m.els['meditation-session-breath-label'].textContent).toBe('내쉼');
        expect(m.els['meditation-session-breath-count'].textContent).toBe('6');
        // 틱이 거듭 불러도 그리기를 겹쳐 걸지 않는다.
        expect(m.frames).toHaveLength(1);
    });

    it('멈춤 단계는 크기를 그대로 둔다(채운 멈춤은 가장 크게, 비운 멈춤은 가장 작게)', () => {
        const m = loadLayer();
        const box = { ...running, methodId: MEDITATION_METHOD_IDS.BOX, durationSec: 300 };
        expect(m.getMeditationOrbScaleAt(box, (300 - 5.5) * 1000)).toBe(1);
        expect(m.getMeditationOrbScaleAt(box, (300 - 13.5) * 1000)).toBe(0.55);
    });

    it('준비 중에는 가장 작게 쉬고 "준비" 와 남은 초를 쓰며, 준비가 끝나는 순간부터 커진다', () => {
        const m = loadLayer();
        const { t0 } = startRunning(m, { prepMs: 5000 });
        expect(m.els['meditation-session-breath-label'].textContent).toBe('준비');
        expect(m.els['meditation-session-breath-count'].textContent).toBe('5');
        [0, 2000, 4900, 5000].forEach((ms) => { m.frame(t0 + ms); expect(m.scale()).toBe('0.55'); });
        // 크기가 그대로인 동안은 스타일을 한 번만 쓴다.
        expect(m.scaleLog.filter((x) => x.startsWith('--breath-scale'))).toHaveLength(1);
        m.frame(t0 + 6000);
        expect(m.scale()).toBe('0.6159');
    });

    it('일시정지면 그리기를 멈추고 다시 시작할 자리의 크기에 둔 채 "일시정지" 라고 쓴다', () => {
        const m = loadLayer();
        const { at } = startRunning(m);
        const paused = { ...running, durationSec: 300, status: 'paused', endAtMs: 0, remainingSec: 298 };
        m.setState(paused);
        m.renderMeditationBreathOrb(paused, at(2));
        expect(m.frames).toHaveLength(0);
        expect(m.scale()).toBe('0.775');
        expect(m.els['meditation-session-breath-label'].textContent).toBe('일시정지');
        expect(m.els['meditation-session-breath-count'].textContent).toBe('');
    });

    it('진행 중이 아니게 되면 그리기가 스스로 멈춘다(완료·중단)', () => {
        const m = loadLayer();
        const { t0 } = startRunning(m);
        m.setState({ ...running, status: 'completed', done: true });
        expect(m.frame(t0 + 1000)).toBe(true);
        expect(m.frames).toHaveLength(0);
    });

    it('마음챙김(단계가 없음)은 숨 원을 숨긴다', () => {
        const m = loadLayer();
        const ui = getMeditationPhaseUiState(MEDITATION_METHOD_IDS.MINDFULNESS, { elapsedSec: 10, remainingSec: 290, totalSec: 300 });
        m.renderMeditationBreathOrb({ ...running, methodId: MEDITATION_METHOD_IDS.MINDFULNESS }, ui);
        expect(m.els['meditation-session-breath'].hidden).toBe(true);
        expect(m.frames).toHaveLength(0);
        expect(m.getMeditationOrbScaleAt({ ...running, methodId: MEDITATION_METHOD_IDS.MINDFULNESS, durationSec: 300 }, 100_000)).toBe(null);
    });
});

// 2026-12-04 대표 요청: "시작하고 처음에 준비 시간이 있으면 좋겠어."
// 시작하면 끝나는 시각을 5초 뒤로 두고, 남은 초가 명상 길이보다 큰 동안을 준비 시간으로 본다.
function loadCueMachine({ methodId = MEDITATION_METHOD_IDS.ABDOMINAL, now = 1_000_000 } = {}) {
    const source = slice('function getMeditationCountdownSeconds(', '\n/**');
    const played = [];
    const vibrations = [];
    const spoken = [];
    const clock = { now };
    const env = {
        Date: { now: () => clock.now },
        getMeditationMethodMeta,
        getMeditationPhaseUiState,
        MEDITATION_METHOD_IDS,
        MEDITATION_VOICE_INTRO_CYCLES: 3,
        isActiveMeditationStatus: (status) => status === 'running' || status === 'paused',
        isEnglishLocale: () => false,
        speakMeditationVoiceCue: (text) => { spoken.push(text); return false; },
        playMeditationCue: (kind) => played.push(kind),
        vibrateMeditationCue: (kind) => vibrations.push(kind)
    };
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const api = new Function(...names, `
        let _meditationUiState = null;
        let _meditationLastCueToken = '';
        ${source}
        return {
            getMeditationPrepSeconds, getMeditationPracticeRemainingSeconds, getMeditationRunningCueInfo,
            maybePlayMeditationRunningCue, speakMeditationPrepCue, buildMeditationPrepLine,
            setState: (s) => { _meditationUiState = s; },
            resetCue: () => { _meditationLastCueToken = ''; }
        };
    `)(...names.map((n) => env[n]));
    const startState = { dateStr: '2026-12-04', methodId, durationSec: 300, status: 'running', done: false, endAtMs: now + 305_000 };
    return { ...api, played, vibrations, spoken, clock, startState };
}

describe('준비 시간', () => {
    it('시작하면 5초 동안 준비 — 명상 남은 시간은 그동안 5분 그대로다', () => {
        const m = loadCueMachine();
        expect(m.getMeditationPrepSeconds(m.startState)).toBe(5);
        expect(m.getMeditationPracticeRemainingSeconds(m.startState)).toBe(300);
        m.clock.now += 2_500;
        expect(m.getMeditationPrepSeconds(m.startState)).toBe(3);
        expect(m.getMeditationPracticeRemainingSeconds(m.startState)).toBe(300);
        m.clock.now += 2_500;
        expect(m.getMeditationPrepSeconds(m.startState)).toBe(0);
        expect(m.getMeditationPracticeRemainingSeconds(m.startState)).toBe(300);
        m.clock.now += 1_000;
        expect(m.getMeditationPracticeRemainingSeconds(m.startState)).toBe(299);
    });

    it('준비 중에 일시정지해도 준비 시간은 이어진다(남은 초에 들어 있다). 끝난 명상은 준비가 없다', () => {
        const m = loadCueMachine();
        expect(m.getMeditationPrepSeconds({ ...m.startState, status: 'paused', endAtMs: 0, remainingSec: 303 })).toBe(3);
        expect(m.getMeditationPrepSeconds({ ...m.startState, status: 'paused', endAtMs: 0, remainingSec: 200 })).toBe(0);
        expect(m.getMeditationPrepSeconds({ ...m.startState, status: 'completed', done: true })).toBe(0);
    });

    it('준비 중에는 소리·진동이 없고, 준비가 끝나는 틱에 첫 들이쉼이 한 번 울린다', () => {
        const m = loadCueMachine();
        m.setState(m.startState);
        expect(m.getMeditationRunningCueInfo(m.startState)).toBe(null);
        m.maybePlayMeditationRunningCue({ force: true });
        for (let i = 0; i < 4; i += 1) {
            m.clock.now += 1_000;
            m.maybePlayMeditationRunningCue({ force: false });
        }
        expect(m.played).toEqual([]);
        expect(m.vibrations).toEqual([]);
        m.clock.now += 1_000; // 준비 끝
        m.maybePlayMeditationRunningCue({ force: false });
        m.clock.now += 1_000; // 같은 들이쉼의 둘째 초
        m.maybePlayMeditationRunningCue({ force: false });
        expect(m.played).toEqual(['inhale']);
        expect(m.vibrations).toEqual(['inhale']);
    });

    it('마음챙김은 준비가 끝날 때 시작 소리와 진동을 한 번 낸다', () => {
        const m = loadCueMachine({ methodId: MEDITATION_METHOD_IDS.MINDFULNESS });
        m.setState(m.startState);
        m.maybePlayMeditationRunningCue({ force: true });
        expect(m.played).toEqual([]);
        m.clock.now += 5_000;
        m.maybePlayMeditationRunningCue({ force: false });
        m.clock.now += 1_000;
        m.maybePlayMeditationRunningCue({ force: false });
        expect(m.played).toEqual(['mindfulness_start']);
        expect(m.vibrations).toEqual(['mindfulness_start']);
        expect(app).toMatch(/mindfulness_start: \[60\]/);
    });

    it('마음챙김 도중에 안내 소리를 껐다 켜도 시작 소리는 다시 울리지 않는다', () => {
        const m = loadCueMachine({ methodId: MEDITATION_METHOD_IDS.MINDFULNESS });
        const toggle = slice('window.toggleMeditationSound = function', '\nwindow.toggleMeditationVibration = function');
        const cueFns = slice('function getMeditationCountdownSeconds(', '\n/**');
        const played = [];
        const vibrations = [];
        let soundOn = true;
        const clock = { now: 1_000_000 };
        const env = {
            window: {},
            Date: { now: () => clock.now },
            getMeditationMethodMeta,
            getMeditationPhaseUiState,
            MEDITATION_METHOD_IDS,
            MEDITATION_VOICE_INTRO_CYCLES: 3,
            isActiveMeditationStatus: (status) => status === 'running' || status === 'paused',
            isEnglishLocale: () => false,
            isMeditationSoundEnabled: () => soundOn,
            persistMeditationSoundEnabled: (v) => { soundOn = v; },
            ensureMeditationAudioContext: () => {},
            cancelMeditationVoiceCue: () => {},
            speakMeditationVoiceCue: () => false,
            playMeditationCue: (kind) => played.push(kind),
            vibrateMeditationCue: (kind) => vibrations.push(kind),
            renderMeditationUi: () => {}
        };
        const names = Object.keys(env);
        // eslint-disable-next-line no-new-func
        const api = new Function(...names, `
            let _meditationUiState = ${JSON.stringify(m.startState)};
            let _meditationLastCueToken = '';
            ${cueFns}
            ${toggle}
            return { tick: () => maybePlayMeditationRunningCue({ force: false }), toggle: () => window.toggleMeditationSound() };
        `)(...names.map((n) => env[n]));
        clock.now += 5_000;
        api.tick();                 // 준비 끝: 시작 소리 한 번
        clock.now += 60_000;
        api.toggle();               // 1분 뒤 소리 끔
        api.toggle();               // 다시 켬
        clock.now += 1_000;
        api.tick();
        expect(played).toEqual(['mindfulness_start']);
        expect(vibrations).toEqual(['mindfulness_start']);
    });

    it('준비 문구와 안내 한 줄', () => {
        const m = loadCueMachine();
        expect(m.buildMeditationPrepLine(3)).toBe('3초 뒤 시작해요. 편하게 앉아 어깨 힘을 빼요.');
        m.speakMeditationPrepCue();
        expect(m.spoken).toEqual(['편하게 앉아 어깨 힘을 빼요.']);
    });

    function runStart({ methodId = MEDITATION_METHOD_IDS.ABDOMINAL } = {}) {
        const source = slice('window.startMeditationSession = function', '\nwindow.pauseMeditationSession = function');
        const calls = [];
        const window = {};
        const env = {
            window,
            Date: { now: () => 1_000_000 },
            DEFAULT_MEDITATION_METHOD_ID: MEDITATION_METHOD_IDS.ABDOMINAL,
            MEDITATION_METHOD_IDS,
            MEDITATION_PREP_SEC: 5,
            getSelectedRecordDateStr: () => '2026-12-04',
            getMeditationMethodMeta,
            ensureMeditationAudioContext: () => calls.push('audio'),
            cancelMeditationVoiceCue: () => {},
            stopMeditationTimerTick: () => {},
            clearMeditationDraftState: () => {},
            createMeditationUiState: (o = {}) => ({ ...o }),
            writeMeditationTimerState: (s) => calls.push(`write:${s.endAtMs}`),
            prepareMindfulnessVideoStart: () => calls.push('video'),
            renderMeditationUi: () => calls.push('render'),
            speakMeditationPrepCue: () => calls.push('prep-voice'),
            maybePlayMeditationRunningCue: () => calls.push('cue'),
            playMeditationCue: (kind) => calls.push(`play:${kind}`),
            startMeditationTimerTick: () => calls.push('tick'),
            rememberMeditationMethod: () => {},
            rememberMeditationForHeartRate: () => {}
        };
        const names = Object.keys(env);
        // eslint-disable-next-line no-new-func
        const state = new Function(...names, `
            let _meditationUiState = { methodId: '${methodId}', dateStr: '2026-12-04', status: 'idle' };
            let _meditationRestorableState = null;
            let _meditationLastCueToken = 'x';
            ${source}
            window.startMeditationSession();
            return _meditationUiState;
        `)(...names.map((n) => env[n]));
        return { state, calls };
    }

    it('시작을 누르면 끝나는 시각이 5초 + 5분 뒤이고, 누른 순간에는 준비 안내만 말한다', () => {
        const { state, calls } = runStart();
        expect(state).toMatchObject({ status: 'running', durationSec: 300, remainingSec: 305, endAtMs: 1_000_000 + 305_000 });
        expect(calls).toEqual(['audio', 'write:1305000', 'render', 'prep-voice', 'tick']);
    });

    it('마음챙김도 같다 — 시작 소리는 누른 순간이 아니라 준비가 끝날 때', () => {
        const { calls } = runStart({ methodId: MEDITATION_METHOD_IDS.MINDFULNESS });
        expect(calls).toEqual(['audio', 'write:1305000', 'video', 'render', 'prep-voice', 'tick']);
    });

    it('준비 중에 안내 소리를 켜면 준비 안내를 말한다(누른 순간 — iOS 음성 허락)', () => {
        const toggle = slice('window.toggleMeditationSound = function', '\nwindow.toggleMeditationVibration = function');
        const calls = [];
        const env = {
            window: {},
            isMeditationSoundEnabled: () => false,
            persistMeditationSoundEnabled: () => {},
            ensureMeditationAudioContext: () => {},
            cancelMeditationVoiceCue: () => {},
            getMeditationPrepSeconds: () => 3,
            speakMeditationPrepCue: () => calls.push('prep-voice'),
            maybePlayMeditationRunningCue: () => calls.push('cue'),
            setMeditationCueTokenFromState: () => {},
            renderMeditationUi: () => {}
        };
        const names = Object.keys(env);
        // eslint-disable-next-line no-new-func
        new Function(...names, `
            let _meditationUiState = { status: 'running' };
            let _meditationLastCueToken = 'x';
            ${toggle}
            window.toggleMeditationSound();
        `)(...names.map((n) => env[n]));
        expect(calls).toEqual(['prep-voice']);
    });

    it('준비 중 화면: 남은 시간은 5분 그대로, 문구는 준비 안내, 단계 칸은 아무것도 켜지 않는다', () => {
        const source = slice('function renderMeditationProgress(', '\nfunction renderMeditationUi(');
        const els = {
            'meditation-phase-steps': {},
            'meditation-phase-line': { textContent: '' },
            'meditation-remaining-time': { textContent: '' },
            'meditation-progress-bar': { style: {} }
        };
        const seen = {};
        const env = {
            document: { getElementById: (id) => els[id] || null },
            createMeditationUiState: () => ({}),
            getMeditationMethodMeta,
            getMeditationPhaseUiState,
            getMeditationPhaseLine: () => '단계 문구',
            getMeditationPrepSeconds: () => 4,
            getMeditationPracticeRemainingSeconds: () => 300,
            buildMeditationPrepLine: (sec) => `${sec}초 뒤 시작`,
            formatMeditationClock: (sec) => `clock:${sec}`,
            renderMeditationPhaseSteps: (_el, phase) => { seen.activeIndex = phase.activeIndex; },
            renderMeditationBreathOrb: (_s, _p, opts) => { seen.orb = opts; }
        };
        const names = Object.keys(env);
        // eslint-disable-next-line no-new-func
        new Function(...names, `
            let _meditationUiState = null;
            ${source}
            renderMeditationProgress({ methodId: '${MEDITATION_METHOD_IDS.ABDOMINAL}', durationSec: 300, status: 'running', done: false });
        `)(...names.map((n) => env[n]));
        expect(els['meditation-remaining-time'].textContent).toBe('clock:300');
        expect(els['meditation-phase-line'].textContent).toBe('4초 뒤 시작');
        expect(els['meditation-progress-bar'].style.width).toBe('0%');
        expect(seen.activeIndex).toBe(-1);
        expect(seen.orb).toEqual({ prepSec: 4 });
    });
});

describe('마친 시각은 실제로 끝난 시각', () => {
    function loadComplete({ endAtMs }) {
        const source = slice('function completeMeditationSession(', '\nfunction showMeditationSavePendingToast(');
        const saved = [];
        const vibrations = [];
        const env = {
            getSelectedRecordDateStr: () => '2026-12-04',
            stopMeditationTimerTick: () => {},
            clearMeditationJson: () => {},
            createMeditationUiState: (o = {}) => ({ ...o }),
            writeMeditationDraftState: () => {},
            cancelMeditationVoiceCue: () => {},
            playMeditationCue: () => {},
            vibrateMeditationCue: (kind) => vibrations.push(kind),
            renderMeditationUi: () => {},
            saveCompletedMeditationNow: async (state) => { saved.push(state); },
            MEDITATION_TIMER_STORAGE_KEY: 'k'
        };
        const names = Object.keys(env);
        // eslint-disable-next-line no-new-func
        new Function(...names, `
            let _meditationUiState = { dateStr: '2026-12-04', methodId: 'box_breathing', durationSec: 300, status: 'running', endAtMs: ${endAtMs} };
            let _meditationRestorableState = null;
            let _meditationLastCueToken = 'x';
            ${source}
            completeMeditationSession({ shouldNotify: false });
        `)(...names.map((n) => env[n]));
        return { saved, vibrations };
    }

    it('화면이 꺼져 늦게 확인해도 끝난 시각(endAtMs)을 남기고, 마칠 때 한 번 떤다', () => {
        const endAtMs = Date.now() - 90_000; // 1분 반 늦게 돌아왔다
        const { saved, vibrations } = loadComplete({ endAtMs });
        expect(saved[0].completedAt).toBe(new Date(endAtMs).toISOString());
        expect(saved[0].completionMethodId).toBe('box_breathing');
        expect(vibrations).toEqual(['complete']);
    });

    it('앱을 닫아 둔 사이 끝난 명상도 다시 연 시각이 아니라 끝난 시각을 남긴다', () => {
        const apply = slice('function applyMeditationLogToUi(', '\nfunction _getRecordGuideStates(');
        expect(apply).toContain('completedAt: new Date(Math.min(timerState.endAtMs, Date.now())).toISOString()');
    });
});

describe('매초 그리는 것', () => {
    it('타이머 틱은 시간·문구·숨 원만 고친다 — 칩과 기록 안내 카드는 다시 그리지 않는다', () => {
        const tick = slice('function startMeditationTimerTick(', '\nfunction applyMeditationLogToUi(');
        expect(tick).toContain('renderMeditationProgress(_meditationUiState);');
        expect(tick).not.toContain('renderMeditationUi(');
        const progress = slice('function renderMeditationProgress(', '\nfunction renderMeditationUi(');
        expect(progress).not.toContain('renderMeditationMethodChips');
        expect(progress).not.toContain('updateRecordFlowGuides');
    });

    it('앱으로 돌아오면 명상 중일 때만 화면 켜 두기를 다시 잡는다', () => {
        const start = app.indexOf("document.addEventListener('visibilitychange', () => {\n    if (document.visibilityState === 'visible' && _meditationUiState?.status === 'running')");
        expect(start).toBeGreaterThan(-1);
        expect(app.slice(start, start + 260)).toContain('void requestMeditationWakeLock();');
    });
});

describe('화면 마크업', () => {
    const layerStart = indexHtml.indexOf('<div class="meditation-session-layer" id="meditation-session-layer"');
    const layer = indexHtml.slice(layerStart, indexHtml.indexOf('<div id="toast"', layerStart));
    const cardStart = indexHtml.indexOf('<div class="meditation-practice-card" id="meditation-practice-card">');
    const card = indexHtml.slice(cardStart, indexHtml.indexOf('<div class="meditation-journal-block">', cardStart));

    it('진행 화면은 탭 밖(body 바로 아래)에 있어 어느 탭에서 다시 열어도 보인다', () => {
        expect(layerStart).toBeGreaterThan(indexHtml.indexOf('<div id="gallery"'));
        expect(layer).toContain('role="dialog" aria-modal="true"');
        expect(layer).toMatch(/id="meditation-session-layer"[^>]*hidden>/);
    });

    it('마음챙김은 문구가 영상 위, 시간이 영상 아래에 있다(영상 위에 겹치지 않는다)', () => {
        const phase = layer.indexOf('id="meditation-phase-line"');
        const video = layer.indexOf('id="meditation-mindfulness-video"');
        const timer = layer.indexOf('id="meditation-remaining-time"');
        expect(phase).toBeGreaterThan(-1);
        expect(phase).toBeLessThan(video);
        expect(video).toBeLessThan(timer);
    });

    it('일시정지·재개·중단과 진동 토글은 진행 화면에, 시작 전 카드는 방법·시작·바꾸기만', () => {
        for (const id of ['meditation-pause-btn', 'meditation-resume-btn', 'meditation-stop-btn', 'meditation-vibration-toggle', 'meditation-session-sound-toggle', 'meditation-phase-steps']) {
            expect(layer, id).toContain(`id="${id}"`);
            expect(card, id).not.toContain(`id="${id}"`);
        }
        for (const id of ['meditation-method-name', 'meditation-start-btn', 'meditation-picker-toggle', 'meditation-method-chip-list']) {
            expect(card, id).toContain(`id="${id}"`);
        }
        expect(card).toMatch(/id="meditation-method-picker"[^>]*hidden>/);
    });

    it('진동 토글은 처음엔 숨겨 두고 코드가 지원 여부를 보고 연다', () => {
        expect(layer).toMatch(/id="meditation-vibration-toggle"[^>]*hidden>/);
    });

    it('짧은·가로 화면에서도 영상이 위아래 띠(일시정지·중단)를 덮지 않는다', () => {
        expect(indexHtml).toMatch(/\.meditation-session-top,\s*\.meditation-session-phase,\s*\.meditation-session-bottom \{\s*position: relative;\s*z-index: 1;/);
        expect(indexHtml).toContain('width: min(100%, 760px, max(160px, calc((100svh - 300px) * 16 / 9)));');
        expect(indexHtml).toContain('width: min(100%, 760px, max(160px, calc((100vh - 300px) * 16 / 9)));');
    });

    it('진행 화면은 다크 모드와 상관없이 어둡고, 열려 있는 동안 뒤 화면이 스크롤되지 않는다', () => {
        expect(indexHtml).toContain('html.meditation-session-open body {');
        expect(indexHtml).toMatch(/\.meditation-session-layer \{[^}]*position: fixed;[^}]*z-index: 10060;[^}]*color-scheme: dark;/s);
    });

    it('방법 데이터는 그대로다', () => {
        expect(getMeditationMethodMeta(MEDITATION_METHOD_IDS.ABDOMINAL).phaseSteps.map((s) => s.visual)).toEqual(['inhale', 'exhale']);
    });
});
