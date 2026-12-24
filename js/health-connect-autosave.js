/**
 * 앱을 열 때 Health Connect 에서 받은 걸음수·수면·운동을 그날 기록에 바로 쓴다.
 *
 * 2026-10-14 요청: "앱으로 처음 접속할 때 헬스 커넥트에서 정보 최대한 가져와서
 * 한번에 적용해 줘. 사용자가 직접 넣은 정보는 빼고." 예전에는 칸만 채우고 저장
 * 버튼을 기다렸다. 그 버튼을 누르지 않으면 기기가 다 재 둔 기록이 남지 않았다.
 *
 * 여기는 **무엇을 쓸지만** 정한다. 쓰기와 화면은 app-core.js 가 한다.
 *
 * 직접 넣은 값의 기준:
 *  - 걸음수: 저장된 걸음수의 source 가 'health_connect' 가 아니면(직접 입력·캡처) 둔다.
 *  - 수면: 저장된 시간이 있는데 저장된 sleepSync 의 시간과 다르면(직접 적음·캡처 분석) 둔다.
 *  - 운동: exercise.healthSessions 는 Health Connect 만 쓰는 칸이라 늘 새 목록으로 바꾼다.
 *    회원이 올린 운동 사진·영상(cardioList·strengthList)은 건드리지 않는다.
 *
 *  - 어제 운동(1.0.21): 더하기만 한다. 있던 것은 지우지 않는다.
 *  - 체성분(1.0.21): 직접 입력·사진·CSV 로 넣은 날은 둔다.
 *
 * 의존성이 없는 순수 모듈이다(테스트에서 그대로 불러온다).
 */
import {
    HEALTH_CONNECT_SOURCE,
    buildHealthConnectStepData,
    buildPersistableStepData
} from './health-connect-utils.js?v=659';
import { buildSleepSyncRecord, carrySleepHeartRate, exerciseDetail, isSameWorkout, sanitizeWorkoutDetail } from './health-connect-activity.js?v=659';
import { isOlderThanSavedBody } from './health-connect-body.js?v=659';
import { withJosa } from './korean.js?v=659';

const MAX_HEALTH_SESSIONS = 12;

function sessionsForStorage(sessions = []) {
    return (Array.isArray(sessions) ? sessions : [])
        .filter((item) => item && typeof item === 'object')
        .slice(0, MAX_HEALTH_SESSIONS)
        .map((item) => ({
            type: String(item.type || 'other'),
            label: String(item.label || '운동'),
            startEpochMillis: Number(item.startEpochMillis) || 0,
            endEpochMillis: Number(item.endEpochMillis) || 0,
            minutes: Number(item.minutes) || 0,
            kcal: Number.isFinite(Number(item.kcal)) && item.kcal !== null ? Number(item.kcal) : null,
            distanceKm: Number.isFinite(Number(item.distanceKm)) && item.distanceKm !== null ? Number(item.distanceKm) : null,
            stepCounted: item.stepCounted !== false,
            providerLabel: String(item.providerLabel || 'Health Connect'),
            ...sanitizeWorkoutDetail(item),
            ...(item.aiAnalysis && typeof item.aiAnalysis === 'object' ? { aiAnalysis: item.aiAnalysis } : {})
        }));
}

// 같은 운동이 다시 오면 이미 받은 AI 분석을 이어 붙인다 — 앱을 열 때마다 운동 목록을 새로 쓰므로
// 이어 붙이지 않으면 분석이 매번 사라진다. 기록이 바뀌었으면(basis) 분석이 다시 붙는다.
export function carryAiAnalysis(next = [], saved = []) {
    return next.map((item) => {
        if (item.aiAnalysis) return item;
        const match = saved.find((s) => s && Number(s.startEpochMillis) === Number(item.startEpochMillis)
            && String(s.type || '') === String(item.type || '') && s.aiAnalysis && typeof s.aiAnalysis === 'object');
        return match ? { ...item, aiAnalysis: match.aiAnalysis } : item;
    });
}

function sameSessions(a = [], b = []) {
    // 동선·심박·페이스가 새로 오면(1.0.16) 같은 운동이라도 다시 저장한다.
    const key = (list) => JSON.stringify(sessionsForStorage(list).map((item) => [item.type, item.startEpochMillis, item.endEpochMillis, item.minutes, item.kcal, item.distanceKm, item.route?.length || 0, item.hr?.length || 0, item.pace?.length || 0]));
    return key(a) === key(b);
}

/** 저장된 걸음수가 회원이 직접 넣은 것인가. */
export function isUserEnteredSteps(savedSteps) {
    const count = Number(savedSteps?.count) || 0;
    if (count <= 0) return false;
    return String(savedSteps?.source || '').trim() !== HEALTH_CONNECT_SOURCE;
}

/** 저장된 수면 시간이 회원이 직접 넣은 것인가. */
export function isUserEnteredSleep(savedSleepAndMind) {
    const hours = Number(savedSleepAndMind?.sleepHours);
    if (!(hours > 0)) return false;
    const sync = savedSleepAndMind?.sleepSync;
    return !(sync && typeof sync === 'object' && Number(sync.sleepHours) === hours);
}

/**
 * 그날 기록에 덧쓸 조각. 바꿀 것이 없으면 null.
 *
 * savedLog    서버에서 읽은 오늘 기록 (없으면 {})
 * stepImport  { stepCount, stepSource, stepProviderLabel, nativeSource, syncedAtEpochMillis }
 * activity    parseHealthConnectActivity 결과 ({ sleep, exercises, exercisePermitted, syncedAtEpochMillis })
 */
export function buildHealthConnectAutoSavePatch({ savedLog = {}, stepImport = null, activity = null, todayStr = '' } = {}) {
    if (!todayStr) return null;
    const log = savedLog && typeof savedLog === 'object' ? savedLog : {};
    if (log.date && log.date !== todayStr) return null;

    const patch = {};
    const applied = { steps: null, sleepHours: null, exercises: null };

    // 걸음수
    const stepCount = Math.max(0, Number.parseInt(stepImport?.stepCount, 10) || 0);
    if (stepCount > 0 && !isUserEnteredSteps(log.steps)) {
        const savedCount = Number(log.steps?.count) || 0;
        if (savedCount !== stepCount) {
            const steps = buildPersistableStepData(buildHealthConnectStepData({
                stepCount,
                stepSource: HEALTH_CONNECT_SOURCE,
                stepProviderLabel: stepImport?.stepProviderLabel,
                nativeSource: stepImport?.nativeSource,
                syncedAtEpochMillis: stepImport?.syncedAtEpochMillis
            }));
            if (steps) {
                patch.steps = steps;
                applied.steps = stepCount;
            }
        }
    }

    // 수면 — 깬 날짜가 오늘인 밤잠만 (parseHealthConnectActivity 가 이미 거른다)
    const night = activity?.sleep;
    const savedMind = log.sleepAndMind && typeof log.sleepAndMind === 'object' ? log.sleepAndMind : {};
    if (night && night.wakeDate === todayStr && !isUserEnteredSleep(savedMind)) {
        const savedSync = savedMind.sleepSync;
        const sync = buildSleepSyncRecord(carrySleepHeartRate(night, savedSync), { syncedAtEpochMillis: activity?.syncedAtEpochMillis });
        const unchanged = Number(savedMind.sleepHours) === sync.sleepHours
            && savedSync
            && Number(savedSync.startEpochMillis) === sync.startEpochMillis
            && Number(savedSync.endEpochMillis) === sync.endEpochMillis
            && Number(savedSync.asleepMinutes) === sync.asleepMinutes
            // 단계 조각을 보내는 앱(2026-11-27)으로 바뀌면 같은 밤이라도 다시 저장해 그래프를 채운다.
            // 자는 동안 심박(1.0.20)은 워치가 늦게 넘기기도 한다. 새로 왔으면 다시 저장한다.
            && (Number(savedSync.hrAvg) || 0) === (Number(sync.hrAvg) || 0)
            && (Number(savedSync.hrMin) || 0) === (Number(sync.hrMin) || 0)
            && (Array.isArray(savedSync.stages) ? savedSync.stages.length : 0) === (sync.stages ? sync.stages.length : 0);
        if (!unchanged) {
            patch.sleepAndMind = { sleepHours: sync.sleepHours, sleepSync: sync };
            applied.sleepHours = sync.sleepHours;
        }
    }

    // 운동 — 권한이 있을 때만. 오늘 운동은 Health Connect 가 가진 것이 전부다.
    if (activity?.exercisePermitted) {
        const saved = Array.isArray(log.exercise?.healthSessions) ? log.exercise.healthSessions : [];
        const next = carryAiAnalysis(sessionsForStorage(activity.exercises), saved);
        if (!sameSessions(next, saved)) {
            patch.exercise = { healthSessions: next };
            applied.exercises = next.length;
        }
    }

    if (!Object.keys(patch).length) return null;
    return { patch, applied };
}

/** 반영한 것을 한 줄로. */
export function describeHealthConnectAutoSave(applied = {}, { english = false } = {}) {
    const parts = [];
    if (english) {
        if (applied.steps) parts.push(`${Number(applied.steps).toLocaleString('en-US')} steps`);
        if (applied.sleepHours) parts.push(`${applied.sleepHours}h of sleep`);
        if (applied.exercises) parts.push(`${applied.exercises} workout${applied.exercises > 1 ? 's' : ''}`);
        if (!parts.length) return '';
        return `📲 Added ${parts.join(' · ')} from Health Connect to today's log.`;
    }
    if (applied.steps) parts.push(`걸음 ${Number(applied.steps).toLocaleString('ko-KR')}보`);
    if (applied.sleepHours) parts.push(`수면 ${applied.sleepHours}시간`);
    if (applied.exercises) parts.push(`운동 ${applied.exercises}건`);
    if (!parts.length) return '';
    // 조사는 마지막 말을 따른다 — 걸음만 반영한 날 「…3,335보을」 로 나갔다(2026-12-09).
    return `📲 Health Connect ${withJosa(parts.join(' · '), '을를')} 오늘 기록에 반영했어요.`;
}

/**
 * 어제 기록에 더할 운동 (1.0.21). 저녁에 운동하고 다음 날 앱을 열면 그 운동이 빠졌다(2026-12-17).
 *
 * 오늘 운동과 달리 목록을 바꾸지 않고 더하기만 한다 — 어제 것은 시간이 모자라 다 못 읽고 올 수 있다.
 * 같은 운동이 이미 있으면 새로 온 쪽에 정보가 더 많을 때만 바꾼다. 바꿀 것이 없으면 null.
 */
export function buildYesterdayWorkoutPatch({ savedLog = {}, exercises = [], yesterdayStr = '' } = {}) {
    if (!yesterdayStr || !Array.isArray(exercises) || !exercises.length) return null;
    const log = savedLog && typeof savedLog === 'object' ? savedLog : {};
    if (log.date && log.date !== yesterdayStr) return null;

    const saved = (Array.isArray(log.exercise?.healthSessions) ? log.exercise.healthSessions : [])
        .filter((item) => item && typeof item === 'object');
    const next = [...saved];
    let added = 0;
    let changed = false;
    for (const item of sessionsForStorage(exercises)) {
        const index = next.findIndex((kept) => isSameWorkout(kept, item));
        if (index === -1) {
            if (next.length >= MAX_HEALTH_SESSIONS) continue;
            next.push(item);
            added += 1;
            changed = true;
            continue;
        }
        const gain = exerciseDetail(item) - exerciseDetail(next[index]);
        if (gain > 0 || (gain === 0 && item.minutes > (Number(next[index].minutes) || 0))) {
            next[index] = item;
            changed = true;
        }
    }
    if (!changed) return null;
    const sessions = carryAiAnalysis(next, saved).sort((a, b) => Number(a.startEpochMillis) - Number(b.startEpochMillis));
    return { patch: { exercise: { healthSessions: sessions } }, added };
}

// 이보다 예전에 잰 체성분은 저절로 넣지 않는다. 「헬스커넥트」 단추로는 180일까지 가져올 수 있다.
export const BODY_AUTOSAVE_MAX_AGE_DAYS = 30;

function daysBetween(fromDateStr, toDateStr) {
    return Math.round((Date.parse(`${toDateStr}T00:00:00Z`) - Date.parse(`${fromDateStr}T00:00:00Z`)) / 86400000);
}

/**
 * 앱을 열 때 온 체성분을 어디에 쓸지 정한다 (1.0.21). 쓸 것이 없으면 null.
 *
 * payload       parseHealthConnectLaunchBody 결과
 * latestDate    저장된 체성분 기록 중 가장 최근 날짜
 * savedRecord   잰 날짜의 체성분 기록 (없으면 null)
 * loggedWeight  잰 날짜의 일일 기록에 있는 체중
 */
export function planBodyAutoSave({ payload = null, latestDate = '', savedRecord = null, loggedWeight = null, todayStr = '' } = {}) {
    const date = payload?.measuredDate;
    if (!date || !todayStr) return null;
    const age = daysBetween(date, todayStr);
    if (!(age >= 0 && age <= BODY_AUTOSAVE_MAX_AGE_DAYS)) return null;
    if (isOlderThanSavedBody(date, latestDate)) return null;

    const has = (value) => value !== null && value !== undefined;
    let keys = ['weight', 'bodyFatPct', 'fat', 'bmr'].filter((key) => has(payload[key]));
    if (savedRecord) {
        // 그날 것이 이미 있으면 같은 길로 들어온 값이고 더 나중에 잰 것일 때만 바꾼다.
        const savedAt = Number(savedRecord.measuredAtEpochMillis) || 0;
        if (savedRecord.source !== HEALTH_CONNECT_SOURCE || !savedAt || payload.measuredAtEpochMillis < savedAt) return null;
        // 같은 측정이면 그때 안 온 값(체중만 먼저 오고 체지방률이 늦게 온 때)만 채운다.
        if (payload.measuredAtEpochMillis === savedAt) keys = keys.filter((key) => !has(savedRecord[key]));
        if (!keys.length) return null;
    }

    const measured = Object.fromEntries(keys.map((key) => [key, payload[key]]));
    const logged = String(loggedWeight ?? '').trim();
    const loggedByUs = savedRecord && logged !== '' && Number(logged) === Number(savedRecord.weight);
    return {
        date,
        record: {
            ...(savedRecord ? {} : { smm: null, fat: null, visceral: null, bmr: null }),
            ...measured,
            date,
            source: HEALTH_CONNECT_SOURCE,
            origin: payload.originLabel,
            measuredAtEpochMillis: payload.measuredAtEpochMillis
        },
        profile: { ...measured, ...(measured.weight !== undefined ? { weightDate: date } : {}) },
        // 일일 기록의 체중은 비어 있거나 우리가 넣은 값일 때만 쓴다. 직접 적은 값은 회원의 값이다.
        logWeight: measured.weight !== undefined && (logged === '' || loggedByUs) && Number(logged || NaN) !== measured.weight
            ? measured.weight
            : null
    };
}
