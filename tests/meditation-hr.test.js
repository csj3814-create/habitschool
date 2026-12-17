import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
    MEDITATION_HR_MIN_NATIVE_VERSION,
    MEDITATION_HR_PARAM_KEYS,
    buildMeditationHrRecord,
    canRetryMeditationHr,
    computeMeditationHrChange,
    describeMeditationHr,
    normalizeMeditationHrRecord,
    parseMeditationHrPayload,
    practiceWindowFromLog,
    supportsMeditationHr,
    supportsAutoMeditationHr,
    isMeditationHrButtonReturn,
    buildMeditationWatch,
    buildMeditationWatchUrl,
    normalizeMeditationWatch
} from '../js/meditation-hr.js';
import { KO_MESSAGES } from '../js/i18n-ko.js';
import { EN_MESSAGES } from '../js/i18n-en.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(ROOT, path), 'utf8');
const APP = read('js/app-core.js');
const INDEX = read('index.html');
const RULES = read('firestore.rules');
const SW = read('sw.js');
const MANIFEST = read('android/app/src/main/AndroidManifest.xml');
const ENTRY = read('android/app/src/main/java/com/habitschool/app/NativeEntryActivity.kt');
const ROUTES = read('android/app/src/main/java/com/habitschool/app/AppRoutes.kt');
const ACTIVITY = read('android/app/src/main/java/com/habitschool/app/HealthConnectMeditationHrActivity.kt');
const MANAGER = read('android/app/src/main/java/com/habitschool/app/health/HealthConnectManager.kt');
const CODEC = read('android/app/src/main/java/com/habitschool/app/health/MeditationHeartRateCodec.kt');
const WATCH_STORE = read('android/app/src/main/java/com/habitschool/app/health/MeditationWatchStore.kt');
const LAUNCHER = read('android/app/src/main/java/com/habitschool/app/HabitschoolLauncherActivity.kt');
const GRADLE = read('android/app/build.gradle.kts');
const POINTS = read('functions/points-utils.js');
const GALLERY = read('functions/gallery-posts.js');

// 5분 명상: 08:00:00 ~ 08:05:00 (UTC). 셸은 07:58:00 부터 15초 칸으로 보낸다.
const COMPLETED_AT = '2026-12-15T08:05:00.000Z';
const END_MS = Date.parse(COMPLETED_AT);
const START_MS = END_MS - 300_000;
const WINDOW_START = START_MS - 120_000;

function binsFor(fn, count = 32) {
    return Array.from({ length: count }, (_, i) => fn(WINDOW_START + i * 15_000 + 7_500));
}

function payloadParams(bins, extra = {}) {
    return {
        focus: 'health-connect-meditation-hr',
        mhStatus: 'ok',
        mhFor: COMPLETED_AT,
        mhStart: String(WINDOW_START),
        mhStep: '15',
        mhHr: bins.join(','),
        mhCount: '40',
        mhOrigin: 'com.sec.android.app.shealth',
        ...extra
    };
}

describe('명상 심박 변화 — 순수 계산', () => {
    it('1.0.20(23) 셸부터 쓴다', () => {
        expect(MEDITATION_HR_MIN_NATIVE_VERSION).toBe(23);
        expect(supportsMeditationHr('22')).toBe(false);
        expect(supportsMeditationHr('23')).toBe(true);
        expect(supportsMeditationHr('')).toBe(false);
    });

    it('마친 시각과 길이로 연습 구간을 잡고, 말이 안 되면 null', () => {
        expect(practiceWindowFromLog({ completedAt: COMPLETED_AT, durationSec: 300 })).toEqual({ startMs: START_MS, endMs: END_MS });
        expect(practiceWindowFromLog({ completedAt: '', durationSec: 300 })).toBeNull();
        expect(practiceWindowFromLog({ completedAt: COMPLETED_AT, durationSec: 0 })).toBeNull();
        expect(practiceWindowFromLog({ completedAt: COMPLETED_AT, durationSec: 99999 })).toBeNull();
    });

    it('명상 심박 복귀가 아니면 null, 체성분 복귀(hcStatus)와 섞이지 않는다', () => {
        expect(parseMeditationHrPayload({})).toBeNull();
        expect(parseMeditationHrPayload({ focus: 'health-connect-body', hcStatus: 'ok' })).toBeNull();
        expect(parseMeditationHrPayload({ mhStatus: 'empty', mhFor: COMPLETED_AT })).toEqual({ status: 'empty', forKey: COMPLETED_AT });
        expect(parseMeditationHrPayload({ mhStatus: 'denied' }).status).toBe('denied');
    });

    it('사람 범위를 벗어난 심박은 버리고, 하나도 없으면 empty', () => {
        const parsed = parseMeditationHrPayload(payloadParams([0, 12, 999, 70]));
        expect(parsed.bins).toEqual([0, 0, 0, 70]);
        expect(parseMeditationHrPayload(payloadParams([0, 5, 400])).status).toBe('empty');
        expect(parseMeditationHrPayload(payloadParams([70], { mhStep: '0' })).status).toBe('failed');
        expect(parseMeditationHrPayload(payloadParams([70], { mhStart: 'x' })).status).toBe('failed');
    });

    it('처음 1분과 마지막 1분 평균을 견준다', () => {
        // 처음 72 에서 끝 64 로 고르게 내려간다. 명상 전은 80.
        const bins = binsFor((t) => {
            if (t < START_MS) return 80;
            if (t > END_MS) return 66;
            return Math.round(72 - ((t - START_MS) / 300_000) * 8);
        });
        const payload = parseMeditationHrPayload(payloadParams(bins));
        const change = computeMeditationHrChange(payload, { startMs: START_MS, endMs: END_MS });
        expect(change.status).toBe('ok');
        expect(change.startBpm).toBeGreaterThanOrEqual(71);
        expect(change.startBpm).toBeLessThanOrEqual(78);
        expect(change.endBpm).toBeGreaterThanOrEqual(64);
        expect(change.endBpm).toBeLessThanOrEqual(66);
        expect(change.deltaBpm).toBeLessThan(0);
        expect(change.minBpm).toBe(64);
        expect(change.coverage).toBe(1);
        expect(change.originLabel).toBe('Samsung Health');
    });

    it('처음이나 끝에 심박이 없으면 sparse — 10분마다 재는 워치', () => {
        const bins = binsFor((t) => (Math.abs(t - (START_MS + 150_000)) < 8_000 ? 70 : 0));
        const payload = parseMeditationHrPayload(payloadParams(bins));
        const change = computeMeditationHrChange(payload, { startMs: START_MS, endMs: END_MS });
        expect(change.status).toBe('sparse');
        expect(canRetryMeditationHr(change)).toBe(true);
    });

    it('기록 모양은 규칙과 같고, 다른 명상의 기록은 읽지 않는다', () => {
        const change = { status: 'ok', startBpm: 72, endBpm: 64, minBpm: 63, coverage: 0.9, originPackage: 'com.sec.android.app.shealth' };
        const record = buildMeditationHrRecord(change, { forCompletedAt: COMPLETED_AT, readAt: '2026-12-15T08:10:00.000Z' });
        expect(Object.keys(record).sort()).toEqual(['coverage', 'endBpm', 'forCompletedAt', 'minBpm', 'origin', 'readAt', 'startBpm']);
        expect(buildMeditationHrRecord({ status: 'sparse' })).toBeNull();
        expect(normalizeMeditationHrRecord(record, { completedAt: COMPLETED_AT }).deltaBpm).toBe(-8);
        expect(normalizeMeditationHrRecord(record, { completedAt: '2026-12-15T09:00:00.000Z' })).toBeNull();
        expect(normalizeMeditationHrRecord({ startBpm: 10, endBpm: 64 })).toBeNull();
    });

    it('한 줄로 말한다 — 숫자와 오르내림만, 좋다·나쁘다를 매기지 않는다', () => {
        const down = describeMeditationHr({ status: 'ok', startBpm: 72, endBpm: 64, deltaBpm: -8, originLabel: 'Samsung Health' });
        expect(down).toContain('72');
        expect(down).toContain('64');
        expect(down).toContain('8회 내려갔어요');
        expect(describeMeditationHr({ status: 'ok', startBpm: 70, endBpm: 71, deltaBpm: 1 })).toContain('거의 그대로');
        expect(describeMeditationHr({ status: 'ok', startBpm: 70, endBpm: 75, deltaBpm: 5 })).toContain('5회 올라갔어요');
        ['empty', 'sparse', 'denied', 'unavailable', 'update_required', 'failed'].forEach((status) => {
            expect(describeMeditationHr({ status })).not.toMatch(/meditationHr\./);
        });
        expect(describeMeditationHr(null)).toBe('');
    });

    it('사전 두 벌에 같은 키가 있다', () => {
        const ko = Object.keys(KO_MESSAGES).filter((key) => key.startsWith('meditationHr.')).sort();
        const en = Object.keys(EN_MESSAGES).filter((key) => key.startsWith('meditationHr.')).sort();
        expect(ko.length).toBeGreaterThan(5);
        expect(en).toEqual(ko);
    });
});

describe('명상 심박 변화 — 셸과 웹이 맞물린다', () => {
    it('셸에 새 주소와 활동이 있고, 새 권한은 없다', () => {
        expect(MANIFEST).toMatch(/android:host="health-connect"\s*android:path="\/meditation-hr"/);
        expect(MANIFEST).toContain('android:name=".HealthConnectMeditationHrActivity"');
        expect(ENTRY).toContain('data.path == "/meditation-hr"');
        expect(MANAGER).toContain('val meditationHeartRatePermissions: Set<String> = workoutDetailPermissions');
        // 권한 줄 수가 그대로다 — 심박 권한은 1.0.16 부터 있다.
        expect(MANIFEST).toContain('android.permission.health.READ_HEART_RATE');
        expect(MANIFEST).not.toMatch(/READ_MINDFULNESS|WRITE_/);
    });

    it('셸이 쓰는 주소 이름을 웹이 모두 읽고 지운다', () => {
        MEDITATION_HR_PARAM_KEYS.forEach((key) => expect(ROUTES).toContain(`"${key}" to`));
        expect(ROUTES).toContain('"focus" to "health-connect-meditation-hr"');
        expect(APP).toContain('...HEALTH_CONNECT_ACTIVITY_PARAM_KEYS, ...MEDITATION_HR_PARAM_KEYS].map(');
        expect(APP).toContain('...HEALTH_CONNECT_ACTIVITY_PARAM_KEYS, ...MEDITATION_HR_PARAM_KEYS].forEach');
        expect(APP).toContain("new URL('habitschool://health-connect/meditation-hr')");
        expect(APP).toContain('if (isMeditationHrButtonReturn(params)) {');
    });

    it('웹이 묻는 창과 셸이 읽는 창이 같다 (앞 2분, 뒤 1분, 15초 칸)', () => {
        expect(CODEC).toContain('const val BUCKET_MILLIS = 15_000L');
        expect(CODEC).toContain('const val LEAD_MILLIS = 2 * 60_000L');
        expect(CODEC).toContain('const val TAIL_MILLIS = 60_000L');
        expect(ACTIVITY).toContain('start - MeditationHeartRateCodec.LEAD_MILLIS');
        expect(ACTIVITY).toContain('skipAutoHealthSync = true');
    });

    it('1.0.20(23) 이상에서만 단추를 약속한다', () => {
        const versionCode = Number(GRADLE.match(/versionCode = (\d+)/)[1]);
        expect(versionCode).toBeGreaterThanOrEqual(MEDITATION_HR_MIN_NATIVE_VERSION);
        expect(INDEX).toMatch(/id="meditation-hr-btn"[^>]*hidden/);
        expect(INDEX).toMatch(/id="meditation-hr-line"[^>]*hidden/);
        expect(APP).toContain('supportsMeditationHr(getRememberedNativeAppVersion())');
    });

    it('저장 칸이 규칙 화이트리스트에 있고 모양을 검사한다', () => {
        expect(RULES).toContain("'meditationHr',");
        expect(RULES).toContain('function isValidMeditationHr(hr)');
        expect(RULES).toContain("hr.keys().hasOnly(['startBpm', 'endBpm', 'minBpm', 'coverage', 'origin', 'forCompletedAt', 'readAt'])");
        expect(APP).toContain("'sleepAndMind.meditationHr': record");
    });

    it('포인트와 갤러리에는 쓰이지 않는다', () => {
        expect(POINTS).not.toContain('meditationHr');
        expect(GALLERY).not.toContain('meditationHr');
    });

    it('서비스 워커가 새 모듈을 미리 받는다', () => {
        expect(SW).toMatch(/'\.\/js\/meditation-hr\.js\?v=\d+'/);
    });
});

// 2026-12-17 대표: 명상 심박도 저절로. 명상이 끝날 때가 아니라 다음에 앱을 열 때 채운다(1.0.21).
describe('명상 심박 — 다음에 앱을 열 때 저절로 채우기', () => {
    const watch = buildMeditationWatch({ uid: 'u1', dateStr: '2026-12-15', endAtMs: END_MS, durationSec: 300 });

    it('시작할 때 정한 끝 시각이 마친 명상의 이름이 된다', () => {
        expect(watch).toEqual({ uid: 'u1', dateStr: '2026-12-15', completedAt: COMPLETED_AT, durationSec: 300 });
        const url = new URL(buildMeditationWatchUrl(watch));
        expect(url.protocol + '//' + url.host + url.pathname).toBe('habitschool://health-connect/meditation-watch');
        expect(Number(url.searchParams.get('start'))).toBe(START_MS);
        expect(Number(url.searchParams.get('end'))).toBe(END_MS);
        expect(url.searchParams.get('for')).toBe(COMPLETED_AT);
    });

    it('로그인 전이거나 길이가 말이 안 되면 적지 않는다', () => {
        expect(buildMeditationWatch({ uid: '', dateStr: '2026-12-15', endAtMs: END_MS, durationSec: 300 })).toBeNull();
        expect(buildMeditationWatch({ uid: 'u1', dateStr: '2026-12-15', endAtMs: END_MS, durationSec: 0 })).toBeNull();
        expect(buildMeditationWatchUrl(null)).toBe('');
    });

    it('다른 회원의 것이나 오래된 것은 쓰지 않는다', () => {
        const nowMs = END_MS + 12 * 3600_000;
        expect(normalizeMeditationWatch(watch, { uid: 'u1', nowMs })).toBe(watch);
        expect(normalizeMeditationWatch(watch, { uid: 'u2', nowMs })).toBeNull();
        expect(normalizeMeditationWatch(watch, { uid: 'u1', nowMs: END_MS + 4 * 86_400_000 })).toBeNull();
    });

    it('저절로 온 것은 명상 카드로 옮겨 가지 않는다', () => {
        const params = payloadParams(binsFor(() => 70), { focus: 'health-connect-steps' });
        expect(isMeditationHrButtonReturn(params)).toBe(true);
        expect(isMeditationHrButtonReturn({ ...params, mhVia: 'launch' })).toBe(false);
        expect(isMeditationHrButtonReturn({ focus: 'health-connect-steps', mhReady: '1' })).toBe(false);
        expect(parseMeditationHrPayload({ ...params, mhVia: 'launch' }).forKey).toBe(COMPLETED_AT);
    });

    it('앱 주소는 누른 자리(시작·이어서)에서만, 심박을 읽을 수 있고 동의한 회원에게만 부른다', () => {
        const calls = APP.split('rememberMeditationForHeartRate();').length - 1;
        expect(calls).toBe(2);
        const body = (name) => APP.slice(APP.indexOf(name), APP.indexOf('\n};', APP.indexOf(name)));
        expect(body('window.startMeditationSession = function')).toContain('rememberMeditationForHeartRate();');
        expect(body('window.resumeMeditationSession = function')).toContain('rememberMeditationForHeartRate();');
        const start = APP.indexOf('function rememberMeditationForHeartRate(');
        const fn = APP.slice(start, APP.indexOf('window.location.href', start));
        ['supportsAutoMeditationHr(', 'getRememberedMeditationHrReady()', 'hasSensitiveDataConsent', 'userActivation.isActive']
            .forEach((guard) => expect(fn).toContain(guard));
        expect(supportsAutoMeditationHr('23')).toBe(false);
        expect(supportsAutoMeditationHr('24')).toBe(true);
    });

    it('셸은 시각만 적고 화면을 열지 않는다. 읽는 것은 다음에 앱을 열 때다', () => {
        expect(MANIFEST).toMatch(/android:host="health-connect"\s*android:path="\/meditation-watch"/);
        const at = ENTRY.indexOf('data.path == "/meditation-watch"');
        const branch = ENTRY.slice(at, ENTRY.indexOf('data.path == "/reopen"', at));
        expect(branch).toContain('MeditationWatchStore(this).remember(it)');
        expect(branch).toContain('MeditationWatchStore(this).clear()');
        expect(branch).not.toContain('startActivity');
        expect(LAUNCHER).toContain('if (result == null || !window.isCoveredBy(result)) return null');
        expect(WATCH_STORE).toContain('const val MAX_AGE_MILLIS = 36 * 60 * 60_000L');
    });

    // 2026-12-17 에뮬레이터: 뒤에 떠 있던 앱에 보낸 주소를 크롬이 버렸고, 셸은 이미 지워 심박을 잃었다.
    it('셸은 보냈다고 지우지 않고 기한까지 다시 보낸다', () => {
        const fn = LAUNCHER.slice(LAUNCHER.indexOf('private suspend fun readRememberedMeditation('));
        const body = fn.slice(0, fn.indexOf('\n    }\n'));
        expect(body.match(/store\.clear\(\)/g)).toHaveLength(1);
        expect(body.indexOf('store.clear()')).toBeLessThan(body.indexOf('readHeartRateSamples('));
    });

    it('웹이 부르는 다시 열기 주소가 셸에 등록돼 있고 런처를 거친다', () => {
        expect(MANIFEST).toMatch(/android:host="health-connect"\s*android:path="\/reopen"/);
        const at = ENTRY.indexOf('data.path == "/reopen"');
        expect(ENTRY.slice(at, at + 200)).toContain('AppRoutes.twaIntent(this, returnToUri');
    });

    it('웹이 견주는 처음·끝 자리와 셸이 "다 왔다" 고 보는 자리가 같다', () => {
        const WEB = read('js/meditation-hr.js');
        expect(WEB).toContain('const EDGE_MS = 60_000;');
        expect(WEB).toContain('const EDGE_SLACK_MS = 30_000;');
        expect(WATCH_STORE).toContain('EDGE_MILLIS = 60_000L');
        expect(WATCH_STORE).toContain('EDGE_SLACK_MILLIS = 30_000L');
    });
});
