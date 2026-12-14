import { healthConnectOriginLabel } from './health-connect-body.js?v=640';
import { t } from './i18n.js?v=640';

/**
 * 오늘의 명상 카드의 워치 심박 변화 (2026-12-15 워치 연동 계획 1단계).
 *
 * Android 셸(1.0.20, HealthConnectMeditationHrActivity)이 명상 앞 2분~끝 뒤 1분의 심박을
 * 15초 칸 평균으로 줄여 주소에 실어 보낸다(AppRoutes.withMeditationHeartRate). 여기서는
 * 그 숫자를 믿을 만한 값으로 바꾸고, 명상 처음 1분과 마지막 1분의 평균을 견준다.
 *
 * 포인트와는 상관이 없다(12-03 명상 계획 "포인트는 그대로"). 워치가 없는 회원도 같은 명상을 한다.
 * 진단이 아니라 기록이다 — 숫자와 오르내림만 말하고 좋다·나쁘다를 매기지 않는다.
 *
 * 의존성이 없는 순수 모듈이다(사전 t 와 출처 이름만 쓴다).
 */

// 이 번호 이상의 Android 셸에만 명상 심박 읽기가 있다.
export const MEDITATION_HR_MIN_NATIVE_VERSION = 23;

// 셸이 주소에 싣는 이름들. hc* 는 체성분 복귀 표시라 따로 둔다.
export const MEDITATION_HR_PARAM_KEYS = Object.freeze(['mhStatus', 'mhFor', 'mhStart', 'mhStep', 'mhHr', 'mhCount', 'mhOrigin']);

const BPM_MIN = 30;
const BPM_MAX = 230;
const MAX_BINS = 400;
// 처음·마지막 1분. 시작 직전 30초와 끝 직후 30초까지는 같은 자리로 본다 — 워치가 몇 초 늦게 찍는다.
const EDGE_MS = 60_000;
const EDGE_SLACK_MS = 30_000;
// 이만큼 안쪽이면 "거의 그대로".
const STEADY_BPM = 2;

export function supportsMeditationHr(nativeVersion) {
    const version = Number.parseInt(nativeVersion, 10);
    return Number.isFinite(version) && version >= MEDITATION_HR_MIN_NATIVE_VERSION;
}

/**
 * 마친 명상의 실제 연습 구간. 마친 시각에서 길이만큼 거슬러 간다.
 * 일시정지를 했다면 실제 시작은 이보다 이르다 — 그래도 끝 1분은 맞고, 처음 1분은 명상 안쪽이다.
 */
export function practiceWindowFromLog({ completedAt = '', durationSec = 0 } = {}) {
    const endMs = Date.parse(String(completedAt || ''));
    const seconds = Number(durationSec);
    if (!Number.isFinite(endMs) || endMs <= 0) return null;
    if (!Number.isFinite(seconds) || seconds < 60 || seconds > 3600) return null;
    return { startMs: endMs - Math.round(seconds) * 1000, endMs };
}

/** 주소의 mh* 값을 읽는다. 명상 심박 복귀가 아니면 null. */
export function parseMeditationHrPayload(params = {}) {
    const status = String(params.mhStatus || '').trim();
    if (String(params.focus || '') !== 'health-connect-meditation-hr' && !status) return null;
    const forKey = String(params.mhFor || '').trim();
    if (!status) return { status: 'failed', forKey };
    if (status !== 'ok') return { status, forKey };

    const windowStartMs = Number(params.mhStart);
    const stepSec = Number(params.mhStep);
    const bins = String(params.mhHr || '').split(',').slice(0, MAX_BINS).map((raw) => {
        const value = Number.parseInt(raw, 10);
        return Number.isFinite(value) && value >= BPM_MIN && value <= BPM_MAX ? value : 0;
    });
    if (!Number.isFinite(windowStartMs) || windowStartMs <= 0) return { status: 'failed', forKey };
    if (!Number.isFinite(stepSec) || stepSec < 5 || stepSec > 60) return { status: 'failed', forKey };
    if (!bins.some((value) => value > 0)) return { status: 'empty', forKey };

    const sampleCount = Number.parseInt(params.mhCount, 10);
    return {
        status,
        forKey,
        windowStartMs,
        stepMs: stepSec * 1000,
        bins,
        sampleCount: Number.isFinite(sampleCount) && sampleCount > 0 ? sampleCount : bins.filter((value) => value > 0).length,
        originPackage: String(params.mhOrigin || '').trim().slice(0, 120),
        originLabel: healthConnectOriginLabel(params.mhOrigin)
    };
}

function averageOf(values = []) {
    if (!values.length) return null;
    return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

/**
 * 처음 1분과 마지막 1분을 견준다. 둘 중 하나라도 심박이 없으면 status 'sparse'.
 * 칸은 가운데 시각으로 어느 자리인지 정한다.
 */
export function computeMeditationHrChange(payload, practice) {
    if (!payload || payload.status !== 'ok' || !practice) return null;
    const { windowStartMs, stepMs, bins } = payload;
    const startEdge = [];
    const endEdge = [];
    const during = [];
    bins.forEach((bpm, index) => {
        if (!(bpm > 0)) return;
        const mid = windowStartMs + index * stepMs + stepMs / 2;
        if (mid >= practice.startMs - EDGE_SLACK_MS && mid <= practice.startMs + EDGE_MS) startEdge.push(bpm);
        if (mid >= practice.endMs - EDGE_MS && mid <= practice.endMs + EDGE_SLACK_MS) endEdge.push(bpm);
        if (mid >= practice.startMs && mid <= practice.endMs) during.push(bpm);
    });
    const practiceBins = Math.max(1, Math.round((practice.endMs - practice.startMs) / stepMs));
    const coverage = Math.min(1, Math.round((during.length / practiceBins) * 100) / 100);
    if (!startEdge.length || !endEdge.length) {
        return { status: 'sparse', coverage, originLabel: payload.originLabel };
    }
    const startBpm = averageOf(startEdge);
    const endBpm = averageOf(endEdge);
    const minBpm = Math.min(...(during.length ? during : [...startEdge, ...endEdge]));
    return {
        status: 'ok',
        startBpm,
        endBpm,
        deltaBpm: endBpm - startBpm,
        minBpm,
        coverage,
        originPackage: payload.originPackage,
        originLabel: payload.originLabel
    };
}

/** 그날 기록에 남길 모양. sleepAndMind.meditationHr (firestore.rules 의 isValidMeditationHr 와 같다). */
export function buildMeditationHrRecord(change, { forCompletedAt = '', readAt = new Date().toISOString() } = {}) {
    if (!change || change.status !== 'ok') return null;
    return {
        startBpm: change.startBpm,
        endBpm: change.endBpm,
        minBpm: change.minBpm,
        coverage: change.coverage,
        origin: String(change.originPackage || '').slice(0, 120),
        forCompletedAt: String(forCompletedAt || '').slice(0, 40),
        readAt: String(readAt || '').slice(0, 40)
    };
}

/** 저장된 기록을 다시 읽는다. 그날 마친 명상(completedAt)과 짝이 안 맞으면 null — 다시 한 명상의 것이 아니다. */
export function normalizeMeditationHrRecord(raw, { completedAt = '' } = {}) {
    if (!raw || typeof raw !== 'object') return null;
    const bpm = (value) => {
        const n = Number(value);
        return Number.isFinite(n) && n >= BPM_MIN && n <= BPM_MAX ? Math.round(n) : null;
    };
    const startBpm = bpm(raw.startBpm);
    const endBpm = bpm(raw.endBpm);
    if (startBpm === null || endBpm === null) return null;
    const forCompletedAt = String(raw.forCompletedAt || '');
    if (completedAt && forCompletedAt && forCompletedAt !== completedAt) return null;
    return {
        status: 'ok',
        startBpm,
        endBpm,
        deltaBpm: endBpm - startBpm,
        minBpm: bpm(raw.minBpm) ?? Math.min(startBpm, endBpm),
        coverage: Number.isFinite(Number(raw.coverage)) ? Number(raw.coverage) : null,
        originPackage: String(raw.origin || ''),
        originLabel: healthConnectOriginLabel(raw.origin),
        forCompletedAt
    };
}

/** 카드 한 줄. 결과든 못 가져온 까닭이든 사람 말로. */
export function describeMeditationHr(result) {
    if (!result) return '';
    switch (result.status) {
        case 'ok': {
            const delta = Number(result.deltaBpm) || 0;
            const base = t('meditationHr.ok', {
                start: result.startBpm,
                end: result.endBpm,
                origin: result.originLabel || 'Health Connect'
            });
            if (delta <= -STEADY_BPM) return `${base} ${t('meditationHr.down', { n: Math.abs(delta) })}`;
            if (delta >= STEADY_BPM) return `${base} ${t('meditationHr.up', { n: delta })}`;
            return `${base} ${t('meditationHr.steady')}`;
        }
        case 'sparse':
            return t('meditationHr.sparse');
        case 'empty':
            return t('meditationHr.empty');
        case 'denied':
            return t('meditationHr.permission');
        case 'unavailable':
            return t('meditationHr.unavailable');
        case 'update_required':
            return t('meditationHr.install');
        default:
            return t('meditationHr.failed');
    }
}

/** 다시 가져오면 나아질 수 있는 결과인가 (워치가 아직 안 넘겼거나, 잠깐 실패). */
export function canRetryMeditationHr(result) {
    return !!result && ['empty', 'sparse', 'failed', 'denied', 'update_required'].includes(result.status);
}
