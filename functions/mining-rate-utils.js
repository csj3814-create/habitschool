const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

function getKstIsoWeekId(value = new Date()) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        throw new TypeError("A valid date is required.");
    }

    const kstDate = new Date(date.getTime() + KST_OFFSET_MS);
    const calendarDate = new Date(Date.UTC(
        kstDate.getUTCFullYear(),
        kstDate.getUTCMonth(),
        kstDate.getUTCDate()
    ));
    const isoDay = calendarDate.getUTCDay() || 7;
    calendarDate.setUTCDate(calendarDate.getUTCDate() + 4 - isoDay);

    const isoYear = calendarDate.getUTCFullYear();
    const yearStart = new Date(Date.UTC(isoYear, 0, 1));
    const isoWeek = Math.ceil((((calendarDate - yearStart) / 86400000) + 1) / 7);
    return `${isoYear}-W${String(isoWeek).padStart(2, "0")}`;
}

function isCompletedRateDecision(status) {
    return ["success", "no_change", "manual"].includes(String(status || ""));
}

// 난이도 조절 상수
const RATE_SCALE = 100_000_000; // 10^8 (온체인 비율 스케일)
const MAX_RATE = 4.0;           // 1P = 최대 4 HBT
const MIN_RATE = 0.5;           // 최소 비율 (Phase 1 기준: 0.5 HBT/P)
const MAX_RATE_MULTIPLIER = 2.0; // 주당 최대 2배 상승
const MIN_RATE_MULTIPLIER = 0.5; // 주당 최소 절반 하락

// Phase 경계값 (HBT 단위)
const PHASE1_END = 35_000_000;
const PHASE2_END = 52_500_000;
const PHASE3_END = 61_250_000;
const MINING_POOL = 70_000_000;

// Phase별 주간 목표
const PHASE1_WEEKLY = 140_000;
const PHASE2_WEEKLY = 70_000;
const PHASE3_WEEKLY = 35_000;

/**
 * 누적 채굴량 기반 Phase 및 주간 목표 결정
 */
function getPhaseAndWeeklyTarget(totalMinedHbt) {
    if (totalMinedHbt < PHASE1_END) return { phase: 1, weeklyTarget: PHASE1_WEEKLY };
    if (totalMinedHbt < PHASE2_END) return { phase: 2, weeklyTarget: PHASE2_WEEKLY };
    if (totalMinedHbt < PHASE3_END) return { phase: 3, weeklyTarget: PHASE3_WEEKLY };

    // Phase 4+: 무한 반감
    let remaining = MINING_POOL - PHASE3_END;
    let extraMined = totalMinedHbt - PHASE3_END;
    let target = PHASE3_WEEKLY;
    let threshold = remaining / 2;
    let phase = 4;

    while (extraMined >= threshold && threshold > 0) {
        extraMined -= threshold;
        threshold /= 2;
        target /= 2;
        phase++;
    }
    if (target < 1) target = 1;
    return { phase, weeklyTarget: target };
}

/**
 * 새로운 P:HBT 교환 비율 계산
 */
function calculateNewRate(currentRate, last7DaysMinted, totalMinedHbt) {
    const { phase, weeklyTarget } = getPhaseAndWeeklyTarget(totalMinedHbt);

    // 조정 비율 계산
    let rawRatio;
    if (last7DaysMinted <= 0) {
        rawRatio = MAX_RATE_MULTIPLIER; // 채굴 없음 → 최대 상승
    } else {
        rawRatio = weeklyTarget / last7DaysMinted;
    }

    // 변동폭 제한 (Smoothing)
    let adjustmentRatio = rawRatio;
    let clamped = false;
    let clampReason = "";

    if (adjustmentRatio > MAX_RATE_MULTIPLIER) {
        adjustmentRatio = MAX_RATE_MULTIPLIER;
        clamped = true;
        clampReason = `상승 제한 (${rawRatio.toFixed(4)}x → ${MAX_RATE_MULTIPLIER}x)`;
    } else if (adjustmentRatio < MIN_RATE_MULTIPLIER) {
        adjustmentRatio = MIN_RATE_MULTIPLIER;
        clamped = true;
        clampReason = `하락 제한 (${rawRatio.toFixed(4)}x → ${MIN_RATE_MULTIPLIER}x)`;
    }

    let newRate = currentRate * adjustmentRatio;

    // Phase 동적 상한선/하한선 (반감기마다 절반)
    const phaseMultiplier = Math.pow(2, phase - 1);
    const effectiveMaxRate = MAX_RATE / phaseMultiplier;
    const effectiveMinRate = MIN_RATE / phaseMultiplier;

    if (newRate > effectiveMaxRate) {
        newRate = effectiveMaxRate;
        clamped = true;
        clampReason = `상한선 적용 (Phase ${phase}: → ${effectiveMaxRate} HBT/P)`;
    }
    if (newRate < effectiveMinRate) {
        newRate = effectiveMinRate;
        clamped = true;
        clampReason = `하한선 적용 (Phase ${phase}: → ${effectiveMinRate} HBT/P)`;
    }

    // 온체인 형식 변환 (RATE_SCALE = 10^8)
    let newRateScaled = Math.round(newRate * RATE_SCALE);
    if (newRateScaled < 1) newRateScaled = 1;

    return {
        newRate: parseFloat(newRate.toFixed(8)),
        newRateScaled,
        phase,
        weeklyTarget,
        adjustmentRatio: parseFloat(adjustmentRatio.toFixed(6)),
        rawRatio: parseFloat(rawRatio.toFixed(6)),
        clamped,
        clampReason
    };
}


const DAY_MS = 24 * 60 * 60 * 1000;

function shiftKstDate(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    return new Date(d.getTime() + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * 비율 검토는 월요일 00:00 KST 에 지난 월~일 7일의 전환 채굴량으로 한다(adjustMiningRate).
 * 그 기준에 맞춘 지난주·이번 주 날짜 창. todayStr 은 KST 날짜.
 */
function getMiningWeekWindows(todayStr) {
    const isoDay = new Date(`${todayStr}T00:00:00Z`).getUTCDay() || 7;
    const thisStart = shiftKstDate(todayStr, 1 - isoDay);
    return {
        lastWeek: { start: shiftKstDate(thisStart, -7), end: shiftKstDate(thisStart, -1) },
        thisWeek: { start: thisStart, end: todayStr },
        nextReviewDate: shiftKstDate(thisStart, 7),
    };
}

/**
 * 관제탑·자산 탭에 보여 줄 주간 채굴 현황. minedByDate 는 { 'YYYY-MM-DD': 전환으로 채굴된 HBT }.
 * nextRatePerPoint 는 "이번 주가 지금 끝나면" 정해질 비율 — 채굴량은 늘기만 하므로 이미 기준을 넘었으면
 * 적어도 이만큼은 내려간다.
 */
function buildWeeklyMiningStatus({ todayStr, ratePerPoint, totalMinedHbt, minedByDate = {} }) {
    const windows = getMiningWeekWindows(todayStr);
    const sum = ({ start, end }) => Object.entries(minedByDate)
        .filter(([date]) => date >= start && date <= end)
        .reduce((acc, [, hbt]) => acc + (Number(hbt) || 0), 0);
    const lastWeekMined = sum(windows.lastWeek);
    const thisWeekMined = sum(windows.thisWeek);
    const { phase, weeklyTarget } = getPhaseAndWeeklyTarget(totalMinedHbt);
    const phaseMultiplier = Math.pow(2, phase - 1);
    const maxRatePerPoint = MAX_RATE / phaseMultiplier;
    const minRatePerPoint = MIN_RATE / phaseMultiplier;
    const next = calculateNewRate(ratePerPoint, thisWeekMined, totalMinedHbt);
    return {
        phase,
        weeklyTarget,
        lastWeek: { ...windows.lastWeek, mined: lastWeekMined },
        thisWeek: { ...windows.thisWeek, mined: thisWeekMined },
        nextReviewDate: windows.nextReviewDate,
        ratePerPoint,
        maxRatePerPoint,
        minRatePerPoint,
        atMaxRate: ratePerPoint >= maxRatePerPoint - 1e-9,
        // 지금 비율로 기준만큼 채굴하려면 한 주에 전환해야 하는 포인트.
        targetPoints: ratePerPoint > 0 ? Math.round(weeklyTarget / ratePerPoint) : 0,
        nextRatePerPoint: next.newRate,
    };
}

module.exports = {
    RATE_SCALE,
    MAX_RATE,
    MIN_RATE,
    getKstIsoWeekId,
    isCompletedRateDecision,
    getPhaseAndWeeklyTarget,
    calculateNewRate,
    getMiningWeekWindows,
    buildWeeklyMiningStatus,
};
