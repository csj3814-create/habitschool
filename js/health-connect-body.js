import { getActiveMemberTimeZone, getDateStringInZone } from './member-time.js?v=656';
import { t } from './i18n.js?v=656';

/**
 * Health Connect 에서 넘어온 체성분을 읽는다.
 *
 * TWA 에는 JS 브리지가 없어서 네이티브는 값을 주소에 실어 보낸다
 * (android/.../AppRoutes.withHealthConnectBody). 여기서는 그 주소를 믿을 만한
 * 숫자로 바꾸기만 한다. 누구든 이 주소를 손으로 만들 수 있으므로 사람 범위를
 * 벗어난 값은 버린다 — 칸에 채우기만 하고 저장은 회원이 확인한 뒤에 하지만,
 * 그래도 말이 안 되는 숫자를 칸에 넣지는 않는다.
 *
 * Health Connect 에서 받는 것: 체중 · 체지방률 · 기초대사량 · 제지방량 · 골량 · 체수분 · 키.
 * 골량·체수분은 Fitdays CSV 와 같은 `boneMass`·`bodyWater`(kg) 자리로 저장한다.
 * 키는 프로필 키 칸이 비어 있을 때만 채운다 — 측정이 아니라 한 번 넣어 두는 값이다.
 * 칸이 차 있으면 Health Connect 키와 견줘 말해 주고, 다르면 바꿀지 회원이 고른다
 * (compareHealthConnectHeight).
 *
 * Health Connect 에는 골격근량과 내장지방이 없다. 그 두 칸은 손대지 않는다 — 전에
 * 인바디로 넣은 값이 있으면 그대로 남는다. 제지방량은 뼈·장기·체수분을 포함한
 * 다른 값이라 골격근량 칸에 넣지 않는다.
 *
 * 의존성이 없는 순수 모듈이다.
 */

// 이 번호 이상의 Android 셸에만 "Health Connect 에서 가져오기" 가 있다.
// 1.0.6(9)~1.0.8(11)에는 코드만 있고 체성분 읽기 권한이 없다 — 프로덕션 액세스
// 재신청 전에 건강 권한을 늘리지 않기로 했다. 1.0.9(12)도 권한 없이 나간다(수면·운동 코드만).
// 권한을 더하는 1.0.10(13)부터 버튼을 보인다.
// (1.0.7 은 공유 대상 주소, 1.0.8 은 공유 파일을 서버로 올리는 데 먼저 썼다.)
export const HEALTH_CONNECT_BODY_MIN_NATIVE_VERSION = 13;
// 1.0.21: 단추로 한 번 가져온 뒤에는 앱을 열 때 저절로 저장한다.
export const HEALTH_CONNECT_BODY_AUTOSAVE_MIN_NATIVE_VERSION = 24;

const RANGES = Object.freeze({
    weight: [20, 300],
    bodyFatPct: [1, 75],
    bmr: [500, 5000],
    leanMass: [10, 200],
    // body-composition-csv.js 와 같은 범위 (같은 inbodyHistory 자리에 들어간다)
    boneMass: [0.5, 10],
    bodyWater: [5, 150],
    height: [100, 250]
});

// 자주 보이는 출처 앱. 모르는 패키지는 이름 대신 "Health Connect" 로 말한다.
const ORIGIN_LABELS = Object.freeze({
    'cn.fitdays.fitdays': 'Fitdays',
    'com.sec.android.app.shealth': 'Samsung Health',
    'com.google.android.apps.fitness': 'Google Fit',
    'com.fitbit.FitbitMobile': 'Fitbit',
    'com.inbody.inbodyapp': 'InBody',
    'com.xiaomi.wearable': 'Mi Fitness',
    'com.huawei.health': 'Huawei Health',
    // 워치 앱 (2026-11-27 대표: 갤럭시·가민·낫싱 워치 연계). 패키지 이름은
    // android/.../HealthConnectOriginLabels.kt 와 같다.
    'com.garmin.android.apps.connectmobile': 'Garmin Connect',
    'com.nothing.smartcenter': 'Nothing X',
    'com.nothing.cmf.watch': 'CMF Watch',
    'com.huami.watch.hmwatchmanager': 'Zepp',
    'com.withings.wiscale2': 'Withings',
    'fi.polar.polarflow': 'Polar Flow',
    'com.ouraring.oura': 'Oura',
    'com.strava': 'Strava'
});

function inRange(key, raw) {
    const value = Number(raw);
    if (!Number.isFinite(value)) return null;
    const [min, max] = RANGES[key];
    if (value < min || value > max) return null;
    return Math.round(value * 10) / 10;
}

// 측정일은 회원 시간대(없으면 한국)의 날짜다. 이름은 한국 시간만 쓰던 때의 것이다.
function toKstDate(epochMillis) {
    const ms = Number(epochMillis);
    if (!Number.isFinite(ms) || ms <= 0) return null;
    return getDateStringInZone(ms, getActiveMemberTimeZone());
}

export function healthConnectOriginLabel(packageName = '') {
    const name = String(packageName || '').trim();
    return ORIGIN_LABELS[name] || 'Health Connect';
}

/** 이 셸에 Health Connect 체성분 가져오기가 있는가. */
export function supportsHealthConnectBody(nativeVersion) {
    const version = Number.parseInt(nativeVersion, 10);
    return Number.isFinite(version) && version >= HEALTH_CONNECT_BODY_MIN_NATIVE_VERSION;
}

/**
 * 주소의 hc* 값을 읽는다. focus 가 health-connect-body 도 아니고 hcStatus 도 없으면 null.
 *
 * 체지방량(kg)은 Health Connect 에 없다. 체중과 체지방률이 둘 다 있으면 곱해서
 * 채운다 — 추측이 아니라 산수라 계산했다고 표시해 둔다.
 */
export function parseHealthConnectBodyPayload(params = {}) {
    // 셸이 복귀 주소에 걸음수 동기화를 덧붙이면 focus 가 health-connect-steps 로 덮인다.
    // hcStatus 는 체성분 복귀에만 붙으니 그것만 있어도 체성분으로 본다.
    if (String(params.focus || '') !== 'health-connect-body' && !String(params.hcStatus || '').trim()) return null;
    const status = String(params.hcStatus || '').trim() || 'failed';
    if (status !== 'ok') return { status };

    const weight = inRange('weight', params.hcWeight);
    const bodyFatPct = inRange('bodyFatPct', params.hcBodyFat);
    const bmr = inRange('bmr', params.hcBmr);
    const leanMass = inRange('leanMass', params.hcLeanMass);
    const boneMass = inRange('boneMass', params.hcBoneMass);
    const bodyWater = inRange('bodyWater', params.hcBodyWater);
    const height = inRange('height', params.hcHeight);
    const fat = weight !== null && bodyFatPct !== null
        ? Math.round((weight * bodyFatPct) / 100 * 10) / 10
        : null;

    // 키만 왔으면 측정이 없는 것이다 (셸도 같은 기준으로 empty 를 보낸다).
    if ([weight, bodyFatPct, bmr, leanMass, boneMass, bodyWater].every((value) => value === null)) {
        return { status: 'empty' };
    }

    return {
        status,
        weight,
        bodyFatPct,
        fat,
        fatDerived: fat !== null,
        bmr: bmr === null ? null : Math.round(bmr),
        leanMass,
        boneMass,
        bodyWater,
        height,
        measuredDate: toKstDate(params.hcMeasuredAt),
        // 같은 날 다시 쟀는지 가린다 (health-connect-autosave.js planBodyAutoSave).
        measuredAtEpochMillis: Math.round(Number(params.hcMeasuredAt)) || 0,
        originLabel: healthConnectOriginLabel(params.hcOrigin)
    };
}

/**
 * 앱을 열 때 셸이 함께 실어 보낸 최근 체성분(1.0.21, HealthConnectBodyCodec).
 * 단추로 가져온 값(hc*)과 같은 검사를 거친다. 값이나 측정일이 없으면 null.
 */
export function parseHealthConnectLaunchBody(raw) {
    if (!raw) return null;
    let data;
    try {
        data = typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (_) {
        return null;
    }
    if (!data || typeof data !== 'object' || data.v !== 1) return null;
    const payload = parseHealthConnectBodyPayload({
        focus: 'health-connect-body',
        hcStatus: 'ok',
        hcWeight: data.w,
        hcBodyFat: data.bf,
        hcBmr: data.bmr,
        hcMeasuredAt: data.at,
        hcOrigin: data.origin
    });
    return payload?.status === 'ok' && payload.measuredDate && payload.measuredAtEpochMillis ? payload : null;
}

/**
 * Health Connect 값이 이미 저장된 체성분 기록보다 예전 것인가 (2026-10-30 대표).
 * 최신 정보를 넣는 것이 맞으니, 예전 값이면 칸을 채우지 않는다. 같은 날이면 채운다 —
 * 그날 다시 잰 값일 수 있다. 날짜를 모르면 막지 않는다.
 */
export function isOlderThanSavedBody(measuredDate, latestSavedDate) {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const measured = String(measuredDate || '');
    const saved = String(latestSavedDate || '');
    return day.test(measured) && day.test(saved) && measured < saved;
}

// 키는 0.5cm 안쪽이면 같은 키로 본다. 체중계 앱이 반올림한 값과 회원이 넣은 값이 조금 다를 수 있다.
const SAME_HEIGHT_CM = 0.5;

function formatCm(value) {
    return String(Math.round(Number(value) * 10) / 10);
}

/**
 * Health Connect 키를 프로필 키 칸과 견준다 (2026-12-08).
 *
 * 키 칸이 차 있으면 전에는 Health Connect 키를 읽고도 아무 데도 쓰지 않았다. 키를 한 번
 * 넣은 회원에게는 키 읽기 권한이 하는 일이 보이지 않았고, 플레이 심사 영상에도 담을 수
 * 없었다. 이제는 칸이 차 있어도 Health Connect 키를 말해 준다. 회원이 넣어 둔 키는
 * 그대로 두고, 다르면 바꿀지는 회원이 고른다.
 *
 * action: 'none' (Health Connect 키 없음) · 'fill' (칸이 비어 채움) ·
 *         'same' (같음) · 'differs' (다름 — 바꾸기 단추를 보인다)
 */
export function compareHealthConnectHeight(hcHeight, currentValue) {
    if (hcHeight === null || hcHeight === undefined || hcHeight === '') return { action: 'none' };
    const hc = Number(hcHeight);
    if (!Number.isFinite(hc) || hc <= 0) return { action: 'none' };
    const raw = String(currentValue ?? '').trim();
    if (!raw) return { action: 'fill', hc };
    const current = Number(raw);
    if (Number.isFinite(current) && Math.abs(current - hc) < SAME_HEIGHT_CM) {
        return { action: 'same', hc, current };
    }
    return { action: 'differs', hc, current: raw };
}

/**
 * 키를 견준 결과를 한 문장으로. Health Connect 키가 없으면 ''.
 * 어느 경우든 키를 읽었고 BMI 에 쓴다는 것까지 말한다 — 키 읽기 권한이 무엇에 쓰이는지
 * 회원(과 플레이 심사)이 화면에서 바로 알 수 있게.
 */
export function describeHealthConnectHeight(comparison) {
    if (!comparison) return '';
    if (comparison.action === 'fill') return t('hcBody.heightFilled', { cm: formatCm(comparison.hc) });
    if (comparison.action === 'same') return t('hcBody.heightSame', { cm: formatCm(comparison.hc) });
    if (comparison.action === 'differs') {
        return t('hcBody.heightKept', { saved: comparison.current, hc: formatCm(comparison.hc) });
    }
    return '';
}

/** 다를 때 보이는 단추 글자. */
export function healthConnectHeightButtonLabel(comparison) {
    return comparison?.action === 'differs' ? t('hcBody.useHeight', { cm: formatCm(comparison.hc) }) : '';
}

/** 가져오기 결과를 한 줄로. 못 가져온 이유도 사람 말로 한다. */
export function describeHealthConnectBody(payload) {
    if (!payload) return '';
    switch (payload.status) {
        case 'ok': {
            const when = payload.measuredDate ? t('hcBody.measuredOn', { date: payload.measuredDate }) : '';
            return t('hcBody.ok', { origin: payload.originLabel, when });
        }
        case 'empty':
            return t('hcBody.none');
        case 'denied':
            return t('hcBody.permission');
        case 'unavailable':
            return t('hcBody.unavailable');
        case 'update_required':
            return t('hcBody.install');
        default:
            return t('hcBody.failed');
    }
}
