/**
 * HBT 전환을 뒤에서 돌린다 (2026-12-12 대표 제보: 전환이 150초 걸리는 동안 화면을 떠날 수 없었다).
 *
 * 온체인 민팅(tx.wait)은 1~3분 걸릴 수 있다. 회원은 기다리지 않고 다른 화면으로 가도 된다.
 * - 진행 중인 전환 하나를 기기에 적어 둔다(attemptId·포인트·시작 시각). 앱을 닫았다 다시 열어도
 *   자산 탭 위 띠가 「전환 중」으로 돌아오고, 서버 거래 기록에서 결과를 찾아 끝낸다.
 * - 적어 둔 전환이 있는 동안에는 새 전환을 받지 않는다 — 두 번 눌러 두 번 빠지지 않게.
 *
 * 이 파일은 상태와 띠 그리기만 한다. 서버 호출과 결과 확인은 blockchain-manager.js 가 한다.
 */

export const HBT_CONVERSION_JOB_STORAGE_KEY = 'hbt_conversion_job_v1';
// 서버 함수 제한 시간(180초)과 결과 기록까지 넉넉히. 이보다 오래된 기록은 끝난 것으로 본다.
export const HBT_CONVERSION_JOB_MAX_AGE_MS = 5 * 60 * 1000;
export const HBT_CONVERSION_BAND_ID = 'hbt-conversion-band';

function safeStorage(storage) {
    try {
        return storage && typeof storage.getItem === 'function' ? storage : null;
    } catch (_) {
        return null;
    }
}

/** 이 회원의 진행 중인 전환. 없거나, 깨졌거나, 다른 회원 것이거나, 오래됐으면 null. */
export function readPendingConversionJob(storage, uid, now = Date.now()) {
    const store = safeStorage(storage);
    if (!store || !uid) return null;
    let job = null;
    try {
        job = JSON.parse(store.getItem(HBT_CONVERSION_JOB_STORAGE_KEY) || 'null');
    } catch (_) {
        job = null;
    }
    const valid = job
        && typeof job === 'object'
        && job.uid === uid
        && typeof job.attemptId === 'string' && /^[A-Za-z0-9_-]{6,80}$/.test(job.attemptId)
        && Number.isInteger(job.pointAmount) && job.pointAmount > 0
        && Number.isFinite(job.startedAt);
    if (!valid) return null;
    const age = now - job.startedAt;
    if (age < -60 * 1000 || age > HBT_CONVERSION_JOB_MAX_AGE_MS) return null;
    return { uid: job.uid, attemptId: job.attemptId, pointAmount: job.pointAmount, startedAt: job.startedAt };
}

export function savePendingConversionJob(storage, { uid, attemptId, pointAmount, startedAt = Date.now() }) {
    const store = safeStorage(storage);
    if (!store) return;
    try {
        store.setItem(HBT_CONVERSION_JOB_STORAGE_KEY, JSON.stringify({ uid, attemptId, pointAmount, startedAt }));
    } catch (_) { /* 저장소가 막혀도 전환은 계속된다 */ }
}

export function clearPendingConversionJob(storage) {
    const store = safeStorage(storage);
    if (!store) return;
    try {
        store.removeItem(HBT_CONVERSION_JOB_STORAGE_KEY);
    } catch (_) { /* noop */ }
}

/** 띠에 쓸 문장. phase: running · done · unconfirmed */
export function describeConversionBand(state, translate, now = Date.now()) {
    const tr = typeof translate === 'function' ? translate : (key) => key;
    const points = Number(state?.pointAmount) || 0;
    if (state?.phase === 'done') {
        return {
            title: tr('hbt.job.doneTitle'),
            detail: tr('hbt.job.doneDetail', { points, hbt: Number(state?.hbtReceived) || 0 })
        };
    }
    if (state?.phase === 'unconfirmed') {
        return { title: tr('hbt.job.unconfirmedTitle'), detail: tr('hbt.job.unconfirmedDetail') };
    }
    const seconds = Math.max(0, Math.floor((now - (Number(state?.startedAt) || now)) / 1000));
    return {
        title: tr('hbt.job.runningTitle', { points }),
        detail: tr('hbt.job.runningDetail', { seconds })
    };
}

let _tickTimer = null;
let _hideTimer = null;

function stopTimers() {
    if (_tickTimer) clearInterval(_tickTimer);
    if (_hideTimer) clearTimeout(_hideTimer);
    _tickTimer = null;
    _hideTimer = null;
}

/**
 * 자산 탭 맨 위의 띠를 그린다. state 가 null 이면 띠를 감춘다.
 * 다른 탭에 있어도 띠는 자산 탭 안에 그려 두고, 끝나면 알림(토스트)이 따로 뜬다.
 */
export function renderConversionBand(state, translate, doc = (typeof document !== 'undefined' ? document : null)) {
    if (!doc) return;
    stopTimers();
    const host = doc.getElementById('assets');
    let band = doc.getElementById(HBT_CONVERSION_BAND_ID);
    if (!state) {
        if (band) band.hidden = true;
        return;
    }
    if (!host) return;
    if (!band) {
        band = doc.createElement('div');
        band.id = HBT_CONVERSION_BAND_ID;
        band.className = 'hbt-conversion-band';
        band.setAttribute('role', 'status');
        band.setAttribute('aria-live', 'polite');
        band.innerHTML = '<div class="hbt-conversion-band-text"><strong></strong><span></span></div>'
            + '<div class="hbt-conversion-band-track"><i></i></div>';
        host.insertBefore(band, host.firstChild);
    }
    band.hidden = false;
    band.dataset.phase = state.phase || 'running';
    const paint = () => {
        const { title, detail } = describeConversionBand(state, translate);
        band.querySelector('strong').textContent = title;
        band.querySelector('span').textContent = detail;
    };
    paint();
    if (state.phase === 'running') {
        _tickTimer = setInterval(paint, 1000);
    } else {
        _hideTimer = setTimeout(() => { band.hidden = true; }, state.phase === 'done' ? 8000 : 15000);
    }
}
