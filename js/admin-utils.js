import { WEEKLY_ACTIVITY_TARGET_MINUTES } from './le8-score.js';
// 조사는 회원 앱도 쓴다. 두 벌로 두면 갈라지므로 공용 모듈에 둔다.
export { withJosa } from './korean.js';
import { withJosa } from './korean.js';
import { changeMultiple, METRIC_MIN_CHANGE } from './metric-change.js';
import { DIET_SLOTS } from './diet-slots.js';
import { dietMealGrade, averageDietGrade } from './diet-checks.js';

function toMillis(value) {
    if (!value) return 0;
    if (value instanceof Date) return value.getTime();
    if (typeof value.toDate === "function") return value.toDate().getTime();
    if (typeof value.seconds === "number") {
        return (value.seconds * 1000) + Math.floor((value.nanoseconds || 0) / 1e6);
    }
    const parsed = Date.parse(String(value));
    return Number.isFinite(parsed) ? parsed : 0;
}

function isRecord(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

export function filterAdminRowsByName(rows = [], searchTerm = "") {
    const normalizedTerm = String(searchTerm || "").trim().toLocaleLowerCase("ko-KR");
    if (!normalizedTerm) return [...rows];

    return rows.filter((row) =>
        String(row?.name || "").toLocaleLowerCase("ko-KR").includes(normalizedTerm)
    );
}

export const filterAdminAssetRows = filterAdminRowsByName;

export function filterAdminMemberRows(rows = [], searchTerm = "") {
    const normalizedTerm = String(searchTerm || "").trim().toLocaleLowerCase("ko-KR");
    if (!normalizedTerm) return [...rows];

    return rows.filter((row) => {
        const name = String(row?.name || "").toLocaleLowerCase("ko-KR");
        const email = String(row?.email || "").toLocaleLowerCase("ko-KR");
        // uid 로도 찾는다. 오류 제보에는 이름이 아니라 uid 가 실려 오는데, 그걸로
        // 회원을 찾을 수 없어 제보와 회원을 손으로 이어야 했다.
        const uid = String(row?.uid || "").toLocaleLowerCase("ko-KR");
        return name.includes(normalizedTerm) || email.includes(normalizedTerm) || uid.includes(normalizedTerm);
    });
}

function normalizeMediaUrl(value) {
    return typeof value === "string" ? value.trim() : "";
}

function addAdminMedia(items, seenUrls, { kind = "image", label, url, thumbUrl = "" }) {
    const normalizedUrl = normalizeMediaUrl(url);
    if (!normalizedUrl || seenUrls.has(normalizedUrl)) return;
    seenUrls.add(normalizedUrl);
    items.push({
        kind: kind === "video" ? "video" : "image",
        label: String(label || "기록 미디어"),
        url: normalizedUrl,
        thumbUrl: normalizeMediaUrl(thumbUrl),
    });
}

export function collectAdminDailyLogMedia(log = {}) {
    const items = [];
    const seenUrls = new Set();
    const diet = isRecord(log?.diet) ? log.diet : {};
    const exercise = isRecord(log?.exercise) ? log.exercise : {};
    const sleepAndMind = isRecord(log?.sleepAndMind) ? log.sleepAndMind : {};
    const steps = isRecord(log?.steps) ? log.steps : {};
    const mealLabels = {
        breakfast: "아침 식단",
        lunch: "점심 식단",
        dinner: "저녁 식단",
        snack: "간식",
        meal5: "다섯 번째 식사",
        meal6: "여섯 번째 식사",
    };

    Object.entries(mealLabels).forEach(([meal, label]) => {
        addAdminMedia(items, seenUrls, {
            kind: "image",
            label,
            url: diet[`${meal}Url`],
            thumbUrl: diet[`${meal}ThumbUrl`],
        });
    });

    const cardioList = Array.isArray(exercise.cardioList) ? exercise.cardioList : [];
    cardioList.forEach((item, index) => addAdminMedia(items, seenUrls, {
        kind: "image",
        label: `유산소 ${index + 1}`,
        url: item?.imageUrl,
        thumbUrl: item?.imageThumbUrl,
    }));
    addAdminMedia(items, seenUrls, {
        kind: "image",
        label: "유산소",
        url: exercise.cardioImageUrl,
        thumbUrl: exercise.cardioImageThumbUrl,
    });

    const strengthList = Array.isArray(exercise.strengthList) ? exercise.strengthList : [];
    strengthList.forEach((item, index) => addAdminMedia(items, seenUrls, {
        kind: "video",
        label: `근력 운동 ${index + 1}`,
        url: item?.videoUrl,
        thumbUrl: item?.videoThumbUrl,
    }));
    addAdminMedia(items, seenUrls, {
        kind: "video",
        label: "근력 운동",
        url: exercise.strengthVideoUrl,
        thumbUrl: exercise.strengthVideoThumbUrl,
    });

    addAdminMedia(items, seenUrls, {
        kind: "image",
        label: "걸음수 캡처",
        url: steps.screenshotUrl,
        thumbUrl: steps.screenshotThumbUrl,
    });
    addAdminMedia(items, seenUrls, {
        kind: "image",
        label: "수면·마음 기록",
        url: sleepAndMind.sleepImageUrl,
        thumbUrl: sleepAndMind.sleepImageThumbUrl,
    });

    return items.slice(0, 24);
}

function boundedAnalysisText(value, maxLength = 1200) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    return String(value).trim().slice(0, maxLength);
}

function addAnalysisField(fields, label, value, suffix = "") {
    const normalized = boundedAnalysisText(value);
    if (!normalized) return;
    fields.push({ label, value: `${normalized}${suffix}` });
}

function buildDietAnalysisFields(analysis) {
    if (!isRecord(analysis)) return [];
    const fields = [];
    addAnalysisField(fields, "등급", analysis.grade, "등급");
    addAnalysisField(fields, "요약", analysis.summary);
    if (analysis.naturalRatio !== null && analysis.naturalRatio !== undefined) {
        addAnalysisField(fields, "자연식품 비율", analysis.naturalRatio, "%");
    }
    const foods = Array.isArray(analysis.foods)
        ? analysis.foods
            .slice(0, 20)
            .map((food) => boundedAnalysisText(food?.name, 80))
            .filter(Boolean)
        : [];
    if (foods.length) addAnalysisField(fields, "인식한 음식", foods.join(", "));
    const scores = isRecord(analysis.scores) ? analysis.scores : {};
    const scoreLabels = {
        vitamins: "비타민",
        minerals: "무기질",
        fiber: "식이섬유",
        antioxidants: "항산화",
    };
    const scoreText = Object.entries(scoreLabels)
        .map(([key, label]) => boundedAnalysisText(scores[key]) ? `${label} ${boundedAnalysisText(scores[key])}` : "")
        .filter(Boolean)
        .join(" · ");
    if (scoreText) addAnalysisField(fields, "미량영양소", scoreText);
    // 식단 분석 2판(2026-11-20): 체크 5개. 간식·음료는 등급 대신 판정.
    if (Number(analysis.version) === 2) {
        const mealTypes = { meal: "식사", snack: "간식", drink: "음료" };
        addAnalysisField(fields, "종류", mealTypes[analysis.mealType]);
        if (isRecord(analysis.checks)) {
            const checkLabels = { vegetables: "채소", protein: "단백질", ultraprocessed: "초가공 없음", carbs: "탄수화물", sodium: "나트륨" };
            const checkText = Object.entries(checkLabels)
                .map(([key, label]) => `${label} ${analysis.checks[key] === true ? "✓" : "✕"}`)
                .join(" · ");
            addAnalysisField(fields, "체크", `${checkText} (${Number(analysis.checkCount) || 0}/5)`);
        }
        if (analysis.snackVerdict) addAnalysisField(fields, "간식 판정", analysis.snackVerdict === "good" ? "좋은 간식" : "아쉬운 간식");
        const levels = [
            analysis.proteinLevel ? `단백질 ${analysis.proteinLevel}` : "",
            analysis.sodiumLevel ? `나트륨 ${analysis.sodiumLevel}` : "",
            analysis.carbsType ? `탄수화물 ${analysis.carbsType}/${analysis.carbsAmount || "-"}` : "",
            Number.isFinite(Number(analysis.fiberGrams)) ? `섬유질 ${analysis.fiberGrams}g` : "",
        ].filter(Boolean).join(" · ");
        if (levels) addAnalysisField(fields, "세부", levels);
    }
    addAnalysisField(fields, "대사 영향", analysis.insulinComment);
    addAnalysisField(fields, "제안", analysis.suggestion);
    return fields;
}

function buildExerciseAnalysisFields(analysis) {
    if (!isRecord(analysis)) return [];
    const fields = [];
    // 운동이 아니라고 판정된 것도 관제탑에서는 보여준다 — 왜 점수에 안 잡히는지
    // 물어오는 제보가 여기서 풀린다.
    if (analysis.isExercise === false) {
        addAnalysisField(fields, "판정", "운동으로 보이지 않음");
    }
    addAnalysisField(fields, "적은 운동 시간", analysis.enteredDurationMinutes, "분");
    addAnalysisField(fields, "강도", analysis.intensity);
    addAnalysisField(fields, "운동 종류", analysis.exerciseType);
    addAnalysisField(fields, "시간 분석", analysis.timeAnalysis);
    // 2026-09-14 에 '하루 30분' 자를 없애고 '주 150분 대비 적립 분'으로 바꿨다.
    // 관제탑만 옛 필드를 읽고 있어 새 기록에서는 아무것도 안 보였다.
    addAnalysisField(fields, "적립 분(강도 환산)", analysis.weightedMinutes, "분");
    addAnalysisField(fields, "피드백", analysis.feedback);
    addAnalysisField(fields, "자세 팁", analysis.formTip);
    return fields;
}

function buildSleepAnalysisFields(analysis) {
    if (!isRecord(analysis)) return [];
    const fields = [];
    addAnalysisField(fields, "등급", analysis.grade, "등급");
    addAnalysisField(fields, "요약", analysis.summary);
    const details = isRecord(analysis.details) ? analysis.details : {};
    addAnalysisField(fields, "수면 시간", details.sleepDuration);
    addAnalysisField(fields, "수면 질", details.sleepQuality);
    addAnalysisField(fields, "감정 톤", details.emotionTone);
    addAnalysisField(fields, "스트레스", details.stressLevel);
    addAnalysisField(fields, "피드백", analysis.feedback);
    addAnalysisField(fields, "팁", analysis.tip);
    return fields;
}

function addAdminAnalysis(items, { kind, label, analysis, buildFields }) {
    const fields = buildFields(analysis);
    if (!fields.length) return false;
    items.push({ kind, label, fields });
    return true;
}

export function collectAdminDailyLogAnalyses(log = {}) {
    const items = [];
    const diet = isRecord(log?.diet) ? log.diet : {};
    const dietAnalysis = isRecord(log?.dietAnalysis) ? log.dietAnalysis : {};
    const exercise = isRecord(log?.exercise) ? log.exercise : {};
    const sleepAndMind = isRecord(log?.sleepAndMind) ? log.sleepAndMind : {};
    const steps = isRecord(log?.steps) ? log.steps : {};
    const mealLabels = {
        breakfast: "아침 식단",
        lunch: "점심 식단",
        dinner: "저녁 식단",
        snack: "간식",
        meal5: "다섯 번째 식사",
        meal6: "여섯 번째 식사",
    };

    let hasCurrentDietAnalysis = false;
    Object.entries(mealLabels).forEach(([meal, label]) => {
        hasCurrentDietAnalysis = addAdminAnalysis(items, {
            kind: "diet",
            label,
            analysis: dietAnalysis[meal],
            buildFields: buildDietAnalysisFields,
        }) || hasCurrentDietAnalysis;
    });
    if (!hasCurrentDietAnalysis) {
        addAdminAnalysis(items, {
            kind: "diet",
            label: "식단",
            analysis: diet.analysis,
            buildFields: buildDietAnalysisFields,
        });
    }

    let hasCurrentExerciseAnalysis = false;
    [
        ["유산소", Array.isArray(exercise.cardioList) ? exercise.cardioList : []],
        ["근력 운동", Array.isArray(exercise.strengthList) ? exercise.strengthList : []],
    ].forEach(([label, list]) => {
        list.forEach((item, index) => {
            // 사용자가 적은 운동 시간은 분석이 아니라 기록 자체에 붙어 있다.
            // 주간 활동분의 실제 입력이 이 값이라, 분석이 없어도 보여야 한다.
            const enteredMinutes = Number(item?.durationMinutes);
            const analysis = item?.aiAnalysis || item?.analysis;
            const merged = Number.isFinite(enteredMinutes) && enteredMinutes > 0
                ? { ...(isRecord(analysis) ? analysis : {}), enteredDurationMinutes: Math.round(enteredMinutes) }
                : analysis;
            hasCurrentExerciseAnalysis = addAdminAnalysis(items, {
                kind: "exercise",
                label: `${label} ${index + 1}`,
                analysis: merged,
                buildFields: buildExerciseAnalysisFields,
            }) || hasCurrentExerciseAnalysis;
        });
    });
    if (!hasCurrentExerciseAnalysis) {
        addAdminAnalysis(items, {
            kind: "exercise",
            label: "운동",
            analysis: exercise.aiAnalysis || exercise.analysis,
            buildFields: buildExerciseAnalysisFields,
        });
    }

    addAdminAnalysis(items, {
        kind: "sleep",
        label: "수면·마음",
        analysis: sleepAndMind.sleepAnalysis || sleepAndMind.analysis,
        buildFields: buildSleepAnalysisFields,
    });

    if (normalizeMediaUrl(steps.screenshotUrl)) {
        const stepFields = [];
        addAnalysisField(stepFields, "걸음수", steps.count, "보");
        addAnalysisField(stepFields, "거리", steps.distance_km, "km");
        addAnalysisField(stepFields, "칼로리", steps.calories, "kcal");
        addAnalysisField(stepFields, "활동 시간", steps.active_minutes, "분");
        if (stepFields.length) items.push({
            kind: "steps",
            label: "걸음수 캡처 인식",
            fields: stepFields,
        });
    }

    return items.slice(0, 24);
}

export function getAdminPaginationState(totalRows, pageSize, requestedPageIndex = 0) {
    const safeTotalRows = Math.max(0, Number(totalRows) || 0);
    const safePageSize = Math.max(1, Number(pageSize) || 1);
    const totalPages = Math.max(1, Math.ceil(safeTotalRows / safePageSize));
    const numericPageIndex = Number(requestedPageIndex);
    const requested = Number.isFinite(numericPageIndex) ? Math.trunc(numericPageIndex) : 0;
    const pageIndex = Math.min(Math.max(0, requested), totalPages - 1);

    return {
        totalRows: safeTotalRows,
        totalPages,
        pageIndex,
        start: pageIndex * safePageSize,
        pageSize: safePageSize,
    };
}

function normalizeEmailEntry(rawEntry, fallbackDays = null, fallbackEmail = "") {
    if (!isRecord(rawEntry) || Object.keys(rawEntry).length === 0) return null;

    const resolvedDays = Number(rawEntry.days ?? fallbackDays);
    if (![3, 7].includes(resolvedDays)) return null;

    const sentAt = rawEntry.sentAt || rawEntry.lastSentAt || null;
    if (!sentAt && !rawEntry.subject && !rawEntry.html && !rawEntry.summary) return null;

    return {
        days: resolvedDays,
        sentAt,
        recipientEmail: String(rawEntry.recipientEmail || rawEntry.email || fallbackEmail || "").trim(),
        method: String(rawEntry.method || rawEntry.deliveryMethod || "gmail_nodemailer").trim() || "gmail_nodemailer",
        subject: String(rawEntry.subject || "").trim(),
        html: String(rawEntry.html || "").trim(),
        summary: String(rawEntry.summary || "").trim(),
        legacy: rawEntry.legacy === true,
    };
}

function buildLegacyEntry(rawLog = {}, days = null, fallbackEmail = "") {
    const resolvedDays = Number(days ?? rawLog.lastSentDays);
    const loggedDays = Number(rawLog.lastSentDays);
    if (![3, 7].includes(resolvedDays) || !rawLog.lastSentAt) return null;
    if ([3, 7].includes(loggedDays) && loggedDays !== resolvedDays) return null;

    return {
        days: resolvedDays,
        sentAt: rawLog.lastSentAt,
        recipientEmail: String(rawLog.lastSentRecipient || fallbackEmail || "").trim(),
        method: String(rawLog.lastSentMethod || "gmail_nodemailer").trim() || "gmail_nodemailer",
        subject: String(rawLog.lastSentSubject || `${resolvedDays}일 미활동 이메일`).trim(),
        html: String(rawLog.lastSentHtml || "").trim(),
        summary: String(
            rawLog.lastSentSummary ||
            "이전 로그에는 본문이 저장되지 않았습니다. 이번 배포 이후 발송분부터 상세 본문이 기록됩니다."
        ).trim(),
        legacy: true,
    };
}

function sortEmailEntries(entries = []) {
    return [...entries].sort((a, b) => {
        const diff = toMillis(b?.sentAt) - toMillis(a?.sentAt);
        if (diff !== 0) return diff;
        return Number(b?.days || 0) - Number(a?.days || 0);
    });
}

function pickLatestEntry(entries = [], days, rawLog = {}, fallbackEmail = "") {
    const normalizedEntries = sortEmailEntries(
        entries
            .map((entry) => normalizeEmailEntry(entry, days, fallbackEmail))
            .filter(Boolean)
    );
    return normalizedEntries[0] || buildLegacyEntry(rawLog, days, fallbackEmail);
}

export function getReEngagementMethodLabel(method = "") {
    const normalized = String(method || "").trim().toLowerCase();
    if (normalized === "gmail_nodemailer") return "Gmail SMTP (Nodemailer)";
    if (normalized === "gmail") return "Gmail";
    return normalized || "-";
}

export function formatAdminDateTime(value) {
    const time = toMillis(value);
    if (!time) return "-";
    return new Date(time).toLocaleString("ko-KR", {
        dateStyle: "medium",
        timeStyle: "short",
    });
}

export function normalizeAdminEmailLog(rawLog = {}, { email = "" } = {}) {
    const fallbackEmail = String(email || "").trim();
    const historySource = Array.isArray(rawLog.reEngagementHistory)
        ? rawLog.reEngagementHistory
        : Array.isArray(rawLog.history)
            ? rawLog.history
            : [];
    const history = historySource
            .map((entry) => normalizeEmailEntry(entry, null, fallbackEmail))
            .filter(Boolean);
    const byDaysMap = isRecord(rawLog.reEngagementByDays)
        ? rawLog.reEngagementByDays
        : isRecord(rawLog.byDays)
            ? rawLog.byDays
            : {};

    const day3 = pickLatestEntry(
        [byDaysMap.day3, ...history.filter((entry) => Number(entry.days) === 3)],
        3,
        rawLog,
        fallbackEmail
    );
    const day7 = pickLatestEntry(
        [byDaysMap.day7, ...history.filter((entry) => Number(entry.days) === 7)],
        7,
        rawLog,
        fallbackEmail
    );

    const mergedHistory = sortEmailEntries([
        ...history,
        ...[day3, day7].filter((entry) => entry && !history.some((historyEntry) =>
            Number(historyEntry.days) === Number(entry.days) &&
            toMillis(historyEntry.sentAt) === toMillis(entry.sentAt) &&
            String(historyEntry.subject || "") === String(entry.subject || "")
        )),
    ]).slice(0, 10);

    const lastSentEntry = mergedHistory[0] || null;

    return {
        sentCount: Number(rawLog.sentCount) || mergedHistory.length,
        lastSentAt: rawLog.lastSentAt || lastSentEntry?.sentAt || null,
        lastSentDays: Number(rawLog.lastSentDays) || lastSentEntry?.days || null,
        byDays: {
            day3,
            day7,
        },
        history: mergedHistory,
    };
}

export default {
    collectAdminDailyLogAnalyses,
    collectAdminDailyLogMedia,
    filterAdminAssetRows,
    filterAdminMemberRows,
    filterAdminRowsByName,
    formatAdminDateTime,
    getAdminPaginationState,
    getReEngagementMethodLabel,
    normalizeAdminEmailLog,
};

// ── 하루 등급 (식단 · 운동 · 수면) ──────────────────────────────
//
// 관제탑에서 회원을 열면 30일치 카드가 쭉 나오는데, 잘하고 있는지 알려면 카드마다
// 'AI 분석 결과' 아코디언을 하나씩 펼쳐야 했다. 하루에 넷씩, 30일이면 백 번이다.
// 카드 머리에 A~F 한 글자씩 붙여 훑어서 읽히게 한다.
//
// 자를 새로 만들지 않는다. 식단·수면은 AI 가 이미 A~F 를 준다. 운동만 등급이
// 없어서, 건강습관 점수(LE8)가 쓰는 주 150분 문턱을 하루치로 나눠 쓴다 —
// 같은 자를 다른 창으로 보는 것이지 새 기준이 아니다.

const GRADE_LETTERS = ["A", "B", "C", "D", "F"];
const GRADE_POINTS = { A: 5, B: 4, C: 3, D: 2, F: 1 };

// js/le8-score.js 의 신체활동 문턱(주 150/120/90/60/30분)을 7로 나눈 값.
//
// 2026-09-15: 예전에는 이 파일이 import 없는 순수 모듈이라 150 을 옮겨 적고
// 테스트로 둘을 묶어 뒀다. 지금은 위에서 le8-score 를 직접 불러온다 —
// 옮겨 적은 값이 없으면 어긋날 일도 없다.
//
// 값을 치르기는 한다. le8-score.js 는 39KB(gzip 13KB)이고 관제탑은 이걸
// 불러오지 않고 있었다. 관제탑은 사람 한둘이 쓰는 화면이라 그만큼은 사본이
// 어긋날 위험과 바꿀 만하다고 봤다. 회원 화면에서였다면 다르게 정했을 것이다.
const DAILY_ACTIVITY_GRADE_THRESHOLDS = [
    ["A", 150 / 7],
    ["B", 120 / 7],
    ["C", 90 / 7],
    ["D", 30 / 7],
];

function normalizeGradeLetter(value) {
    const letter = String(value || "").trim().toUpperCase();
    return GRADE_LETTERS.includes(letter) ? letter : null;
}

function averageGrade(letters) {
    const points = letters.map((l) => GRADE_POINTS[l]).filter(Boolean);
    if (!points.length) return null;
    const mean = points.reduce((sum, p) => sum + p, 0) / points.length;
    // 반올림하면 B 와 C 사이가 B 로 올라간다. 내림이 회원에게 더 정직하다.
    const rounded = Math.max(1, Math.min(5, Math.floor(mean + 0.5)));
    return GRADE_LETTERS[5 - rounded];
}

/** 그날 식단 등급. 여러 끼니면 평균을 한 글자로 접는다. */
export function resolveDietDayGrade(log = {}) {
    const analysis = isRecord(log?.dietAnalysis) ? log.dietAnalysis : {};
    // 식단 2판은 체크 수로 S~F 를 다시 정한다(js/diet-checks.js). 회원 화면과 같은 글자가 보인다.
    const meals = DIET_SLOTS.map((meal) => analysis?.[meal]).filter((entry) => dietMealGrade(entry));
    if (!meals.length) return null;
    const letters = meals.map(dietMealGrade);
    return { grade: averageDietGrade(meals), detail: `${letters.length}끼 · ${letters.join(" ")}` };
}

/** 그날 수면 등급. AI 가 준 값을 그대로 쓴다. */
export function resolveSleepDayGrade(log = {}) {
    const sleep = isRecord(log?.sleepAndMind) ? log.sleepAndMind : {};
    const grade = normalizeGradeLetter(sleep?.sleepAnalysis?.grade);
    if (!grade) return null;
    const hours = Number(sleep?.sleepHours);
    return {
        grade,
        detail: Number.isFinite(hours) && hours > 0 ? `${hours}시간` : "수면 분석",
    };
}

/**
 * 그날 운동 등급.
 *
 * 활동분을 7배 해 '이 페이스를 일주일 유지하면' 으로 환산하고, 건강습관 점수가
 * 쓰는 주 150분 문턱에 맞춘다. 하루 21분이 곧 주 150분이다.
 *
 * 활동분 계산은 js/le8-score.js 의 resolveDailyActivityMinutes 와 같아야 한다.
 * 관제탑은 그 모듈을 싣지 않으므로 최소한만 옮겨 적는다.
 */
export function resolveExerciseDayGrade(log = {}, { dailyMinutes = null } = {}) {
    const minutes = Number.isFinite(dailyMinutes) ? dailyMinutes : estimateDailyActivityMinutes(log);
    if (minutes === null) return null;

    const rounded = Math.round(minutes);
    const found = DAILY_ACTIVITY_GRADE_THRESHOLDS.find(([, floor]) => minutes >= floor);
    return {
        grade: found ? found[0] : "F",
        detail: `${rounded}분 · 주 ${Math.round(minutes * 7)}분 페이스`,
    };
}

const EXERCISE_INTENSITY_MINUTE_WEIGHTS = { "저강도": 0.5, "중강도": 1, "고강도": 2, "초고강도": 3 };
const STEP_OVERLAPPING_EXERCISE_KEYWORDS = [
    "걷기", "걷", "산책", "달리기", "달리", "조깅", "러닝", "등산", "트레킹",
    "마라톤", "러닝머신", "트레드밀", "워킹", "하이킹", "계단",
];
const MAX_MEDIA_MINUTES_PER_DAY = 120;
const DEFAULT_MEDIA_MINUTES_PER_UNIT = 5; // js/le8-score.js 와 같아야 한다 (2026-10-06 30→5)

function itemMinutes(item) {
    const entered = Number(item?.durationMinutes);
    if (Number.isFinite(entered) && entered > 0) {
        const weight = EXERCISE_INTENSITY_MINUTE_WEIGHTS[item?.aiAnalysis?.intensity] || 1;
        return Math.min(MAX_MEDIA_MINUTES_PER_DAY, entered * weight);
    }
    const weighted = Number(item?.aiAnalysis?.weightedMinutes);
    if (Number.isFinite(weighted) && weighted > 0) return Math.min(MAX_MEDIA_MINUTES_PER_DAY, weighted);
    return DEFAULT_MEDIA_MINUTES_PER_UNIT;
}

function isStepOverlapping(item) {
    const type = String(item?.aiAnalysis?.exerciseType || "").trim();
    if (!type) return true;
    return STEP_OVERLAPPING_EXERCISE_KEYWORDS.some((keyword) => type.includes(keyword));
}

/** 기록이 하나도 없으면 null — '안 했다'가 아니라 '모른다'이다. */
function estimateDailyActivityMinutes(log = {}) {
    const steps = isRecord(log?.steps) ? log.steps : {};
    const exercise = isRecord(log?.exercise) ? log.exercise : {};
    const cardio = Array.isArray(exercise.cardioList) ? exercise.cardioList : [];
    const strength = Array.isArray(exercise.strengthList) ? exercise.strengthList : [];

    const active = Number(steps.active_minutes);
    const count = Number(steps.count);
    const hasSteps = Number.isFinite(active) || Number.isFinite(count);
    if (!hasSteps && !cardio.length && !strength.length) return null;

    let stepMinutes = 0;
    if (Number.isFinite(active)) stepMinutes = active;
    else if (Number.isFinite(count)) stepMinutes = Math.min(120, Math.max(0, (count - 4000) / 100));

    let overlapping = 0;
    let separate = 0;
    cardio.forEach((item) => {
        const minutes = itemMinutes(item);
        if (isStepOverlapping(item)) overlapping += minutes; else separate += minutes;
    });
    strength.forEach((item) => {
        const minutes = itemMinutes(item);
        const knownType = String(item?.aiAnalysis?.exerciseType || "").trim();
        if (knownType && isStepOverlapping(item)) overlapping += minutes; else separate += minutes;
    });

    overlapping = Math.min(MAX_MEDIA_MINUTES_PER_DAY, overlapping);
    separate = Math.min(MAX_MEDIA_MINUTES_PER_DAY, separate);
    return Math.max(stepMinutes, overlapping) + separate;
}

/** 카드 머리에 붙일 세 등급. 기록이 없는 항목은 자리를 비운다. */
export function resolveDailyGrades(log = {}) {
    return {
        diet: resolveDietDayGrade(log),
        exercise: resolveExerciseDayGrade(log),
        sleep: resolveSleepDayGrade(log),
    };
}

export const ADMIN_DAILY_GRADE_TARGET_MINUTES = WEEKLY_ACTIVITY_TARGET_MINUTES;

// ── 다이렉트 처방 초안 ──────────────────────────────────────────
//
// 버튼 넷이 누구에게나 같은 말을 했다. 혈당을 한 번도 안 잰 회원에게도
// "혈당 조절에 한 걸음 더 가까워지고 있어요" 가 갔다. 받는 사람은 이게 나를 보고
// 쓴 말이 아니라는 것을 안다.
//
// 그래서 회원의 실제 숫자에서 문장을 만든다. 규칙은 하나다 —
// **근거가 되는 숫자가 없으면 그 초안은 아예 만들지 않는다.** 빈 자리를 일반론으로
// 채우면 예전 버튼으로 돌아간다.
//
// 초안마다 evidence 를 함께 준다. 보내기 전에 관리자가 눈으로 확인할 자리다.
//
// 메시지는 두 겹이다. summary 는 대시보드 카드의 머리 한 줄(40자 안팎)이고,
// message 는 그 아래 두 줄로 접히는 본문이다. 회원 화면은 좁고, 카드가 길면
// 대시보드를 통째로 밀어낸다. 할 말을 다 쓰는 것보다 읽히는 것이 먼저다.

/**
 * 경보 기준.
 *
 * 혈압은 한쪽만 걸렸을 때 기준을 따로 둔다. 140/90 을 양쪽에 그대로 적용하면
 * 132/90 이나 128/90 처럼 이완기 하나만 아슬아슬하게 닿은 값이 매주 대기열
 * 맨 위를 차지했다. 한 번 잰 값으로 연락할 일은 아니다.
 *
 * 그래서 한쪽만 걸린 경우는 (1) 기준을 145 / 95 로 올리고 (2) 30일에 두 번
 * 이상 나왔을 때만 경보로 본다. 양쪽이 함께 걸린 것은 예전 기준 그대로,
 * 한 번만 나와도 올린다 — 그건 아슬아슬한 값이 아니다.
 */
const PRESCRIPTION_ALERT_THRESHOLDS = {
    glucose: 126,
    bpSystolic: 140, bpDiastolic: 90,
    bpSystolicAlone: 145, bpDiastolicAlone: 95,
};
// 한쪽만 걸린 혈압은 이만큼 반복돼야 경보로 본다.
const PRESCRIPTION_ALERT_MIN_REPEATS_ALONE = 2;

// 조사를 붙인다. 이게 틀리면 "걸음수이 85점에서 95점로 올랐습니다" 가 되고,
// 받는 사람은 한 줄 만에 사람이 쓴 글이 아니라는 것을 안다. 정성 들인 메시지가
// 목적인 기능에서는 이 한 글자가 문장 전체를 무너뜨린다.
//
// 규칙: 받침이 없으면 가/는/로, 있으면 이/은/으로. 단 ㄹ 받침은 '로' 를 쓴다.
// 숫자와 단위는 읽는 소리로 판단한다 — kg 는 '킬로그램', 3 은 '삼' 이라 받침이 있다.
const PRESCRIPTION_STREAK_MILESTONES = [365, 300, 200, 150, 100, 50, 30, 14, 7];

/**
 * 연속 기록을 사람이 쓰는 단위로 옮긴다. "66일" 은 숫자일 뿐이고
 * "두 달 넘게" 가 그 사람이 한 일이다.
 */
//
// 2026-11-30: 내림으로 단위를 바꾸면 실제보다 짧게 들렸다('20일째… 2주째', '30일째… 4주째' 라
// 한 달이 사라짐, '400일째… 1년을'). 딱 맞으면 '채우셨습니다/…을', 넘으면 '넘기셨습니다/넘게'.
// 달 수는 말로 쓴다('두 달', '석 달').
const MONTH_WORDS = ["", "한 달", "두 달", "석 달", "넉 달", "다섯 달", "여섯 달",
    "일곱 달", "여덟 달", "아홉 달", "열 달", "열한 달", "열두 달"];
function streakSpanText(days) {
    if (days >= 365) {
        const years = Math.floor(days / 365);
        return `${years}년${days % 365 ? " 넘게" : "을"} 하루도 빠뜨리지 않으셨습니다.`;
    }
    if (days >= 30) {
        const months = Math.min(12, Math.floor(days / 30));
        return `${MONTH_WORDS[months]}${days % 30 ? " 넘게" : "을"} 하루도 빠뜨리지 않으셨습니다.`;
    }
    // '2주째 이어오고 계십니다' 로 쓰면 앞 문장의 '계십니다' 와 겹쳐 읽힌다.
    if (days >= 14) return `${Math.floor(days / 7)}주를 ${days % 7 ? "넘기셨습니다" : "채우셨습니다"}.`;
    // 10일에게 "일주일을 채우셨습니다" 는 사흘을 빠뜨리고 세는 말이다.
    return days === 7 ? "일주일을 채우셨습니다." : "일주일을 넘기셨습니다.";
}

// 2주까지 남은 날. 7~13일 카드에서 '다음 주면' 이라고 하면 13일째인 분께는 내일 일을 다음 주라 한다.
const DAYS_LEFT_WORDS = ["", "하루", "이틀", "사흘", "나흘", "닷새", "엿새", "일주일"];

/**
 * 축하와 응원. **끊길 때 이야기는 하지 않는다.**
 *
 * 2026-09-15 지적: "66일 연속 기록을 축하하면서 응원을 해야 하는 메세지가
 * 나와야 하는데 엉뚱한 이야기를 하고 있어."
 *
 * 그 전 문장은 66일째인 분께 "2주를 넘기면…" 이라고 했고(분기가 100일 기준
 * 둘뿐이라 7일과 99일이 같은 말을 받았다), 둘째 줄은 통째로 '혹시 끊기더라도'
 * 였다. 축하 자리에서 실패를 먼저 꺼낸 셈이다.
 */
//
// 2026-11-23 지적: "너무 AI가 쓴 티가 난다." 구간마다 '손에 꼽습니다' '흐름 그대로'
// 같은 틀이 돌아가며 붙었다. 칭찬 형용사 대신 그 구간에서 실제로 무슨 일이
// 일어나는지를 한 마디 한다 — 의사가 진료실에서 하는 말이 그렇다.
//
// 2026-11-30 다시 "AI 티" 지적(혈당 경보를 대표가 직접 고침). '기록이 아니라 생활'
// 같은 'A가 아니라 B' 대구와 '다음 고비는…' 같은 격언 투를 뺐다. 7~13일에는
// 다음 축하를 약속하지 않는다 — 처방은 주 한 번 골라 보내서 그날 나간다는 보장이
// 없다. 대신 2주까지 남은 날을 센다. 100일 이상은 30일 문장('하루 일과가 된')과 같은
// 틀을 피하고, 그만큼 쌓인 기록으로 의사가 할 수 있는 일을 말한다. 숫자를 넣지 않는
// 것은 1년 넘은 분께 앞 줄이 '1년을' 이라고 한 뒤 '석 달' 로 낮춰 말하지 않기 위해서다.
function streakCheerText(days) {
    if (days >= 100) return "이만큼 쌓인 기록이면 혈당이나 체중 흐름도 같이 놓고 볼 수 있어요. 진심으로 축하드려요.";
    if (days >= 30) return "매일 남기시는 게 이제 하루 일과가 된 것 같아요. 축하드려요.";
    if (days >= 14) return "이제 기록하는 데 좀 익숙해지셨죠? 이대로 쭉 가 보세요.";
    const left = DAYS_LEFT_WORDS[Math.max(1, Math.min(7, 14 - days))];
    return `지금처럼 하루 한 번씩만 남겨 주세요. 2주까지 이제 ${left} 남았어요.`;
}

/**
 * 나빠진 지표에 붙이는 한 마디. **이번 주에 해 볼 일 하나만** 말한다.
 *
 * 2026-11-23 전에는 어느 지표든 "2주만 여기에 신경 써 주세요. 4주가 다시 쌓이면
 * 제가 보고 말씀드리겠습니다." 였다. 수면이 줄어도, 혈압이 올라도 같은 말이면
 * 사람이 읽고 쓴 글이 아니다. 진료실에서 하듯 지표에 맞는 작은 행동 하나를 건넨다.
 */
//
// 2026-11-30: '금방 돌아옵니다' 는 근거 없는 장담이라 뺐다. 함께 나빠지는 짝(공복혈당과
// 당화혈색소, 수축기와 이완기, 체지방과 내장지방, 체중과 BMI)이 같은 문장이면 한 회원이
// 같은 줄을 두 번 받으므로 짝마다 행동을 갈랐다. 걷기는 걸음수 카드에만 둔다.
const METRIC_WORSENED_TIPS = {
    // 분당 100보(PRESCRIPTION_STEPS_PER_MINUTE)로 잡으면 10분이 천 보쯤이다.
    steps: "식사 뒤 10분씩만 걸어 보세요. 10분이면 천 보쯤 되거든요.",
    sleepHours: "잠자리에 드는 시간을 30분만 당겨 보세요. 휴대폰은 침대 밖에 두시고요.",
    dietGrade: "한 끼만이라도 채소를 먼저 드셔 보세요.",
    glucose: "저녁밥을 평소보다 3분의 1쯤 덜어 내고 드셔 보세요.",
    hba1c: "흰쌀밥 대신 잡곡밥을 드셔 보세요.",
    nonHdl: "튀김이나 가공육을 한 주에 한두 번만 줄여 보세요.",
    bpSystolic: "국물은 반만 드시고, 잴 때는 5분 앉아 쉬었다가 재 주세요.",
    bpDiastolic: "짠 반찬을 한 가지만 줄여 보세요. 잴 때는 5분 앉아 쉬었다가 재 주시고요.",
    bodyFat: "야식이나 단 음료부터 하나 줄여 보세요.",
    visceral: "저녁 식사 뒤로는 물만 드셔 보세요.",
    muscle: "끼니마다 단백질을 챙기시고, 주 2번은 근력 운동을 넣어 보세요.",
    // 체중·BMI 는 좋고 나쁨을 말할 수 없다(metricVerb 참조). 나무라지 않고 묻는다.
    weight: "일부러 바꾸시는 중이 아니라면, 저녁 식사량부터 한번 살펴보세요.",
    bmi: "일부러 조절하시는 중이 아니라면, 요즘 끼니 시간이 달라지진 않았는지 한번 봐 주세요.",
};
const METRIC_WORSENED_TIP_DEFAULT = "2주만 여기에 신경 써 보세요. 다음 달에 같이 다시 볼게요.";

// 당화혈색소는 경보 경로가 없다(경보는 공복혈당·혈압만). 당뇨 진단 기준(6.5%) 위로 올랐는데
// 잡곡밥 팁만 건네면, 공복혈당 126 반복에는 진료를 권하면서 이쪽은 넘어가는 셈이 된다.
const HBA1C_DIABETES_LINE = 6.5;
const HBA1C_OVER_LINE_TIP = "당뇨 진단 기준인 6.5% 이상이라 진료를 받아 보셔야 합니다. 병원 가실 때 이 기록을 보여 주세요.";

function isHba1cOverDiabetesLine(metric) {
    return metric?.key === "hba1c" && toNumber(metric?.summary?.recent) >= HBA1C_DIABETES_LINE;
}

/**
 * 당화혈색소가 6.5% 이상인 채로 올랐다. 서버는 0.5%p 아래로 오른 것을 'flat' 으로 넘기지만
 * (수치별 기준), 진료 권유는 변화 크기가 아니라 기준선의 일이라 그대로 카드가 되어야 한다.
 */
function isHba1cRisingOverLine(metric) {
    if (!isHba1cOverDiabetesLine(metric)) return false;
    const recent = toNumber(metric?.summary?.recent);
    const previous = toNumber(metric?.summary?.previous);
    if (recent === null || previous === null) return false;
    // 화면에 적히는 숫자로 올라야 한다. 7.0 → 7.05 를 넘기면 "7.0%에서 7.0%로 올랐습니다" 가 나간다.
    return roundForDisplay(recent, metric) > roundForDisplay(previous, metric);
}

function worsenedTip(metric) {
    if (isHba1cOverDiabetesLine(metric)) return HBA1C_OVER_LINE_TIP;
    return METRIC_WORSENED_TIPS[metric?.key] || METRIC_WORSENED_TIP_DEFAULT;
}

/**
 * 좋아진 지표에 붙이는 한 마디. "지금 하시는 방식이 맞습니다" 대신
 * **그 숫자가 몸에 무슨 뜻인지**를 말한다. 그게 의사가 덧붙일 수 있는 말이다.
 */
//
// 2026-11-30: '확실히', '아주 좋은 신호', '든든한 저축' 같은 장담·비유를 빼고 숫자의 뜻을
// 말한다. 몸 이야기는 조건까지 맞게 쓴다 — 근육은 '식사 뒤' 혈당을 가장 많이 받아 쓰는
// 곳이지, 늘 혈당을 가장 많이 쓰는 곳이 아니다(가만히 있을 때는 뇌). 이완기 혈압은 혈관
// 벽이 안에서 받는 압력이다.
const METRIC_IMPROVED_NOTES = {
    // 이 문장은 PRESCRIPTION_GOOD_ENOUGH.steps 이상일 때만 나간다. '주 150분을 채우신 셈' 이라고
    // 쓰지 않는다 — 걸음수 평균 하나로 판정해서 운동 기록·건강앱 시간까지 세는 앱 화면과 반대로
    // 말할 수 있고, 천천히 걸은 6천 보를 중강도 150분이라 하기도 어렵다(2026-11-30 검토).
    steps: "이만큼 걸으시면 혈당과 혈압에도 도움이 돼요.",
    sleepHours: "이렇게 7시간을 채워 주무시면 다음 날 식욕도 덜 흔들려요.",
    dietGrade: "이렇게 바뀐 식단이 이어지면 몇 달 뒤 피검사 숫자에서도 보일 거예요.",
    // 2026-12-01 부터 20 이상 내려가야 이 카드가 나간다(130 → 108 처럼). 104 → 101 에는 나가지 않는다.
    glucose: "공복혈당은 쉽게 내려가지 않는 숫자인데, 애쓰셨어요.",
    hba1c: "당화혈색소는 석 달 평균이라 더 반가운 숫자예요.",
    nonHdl: "non-HDL은 혈관 벽에 쌓이는 쪽 콜레스테롤이라, 내려간 만큼 혈관 부담이 덜해요.",
    // '이만큼만 내려도' 는 작게 내려간 것을 달래는 말이다. 10 넘게 내려간 분께는 맞지 않는다(2026-12-01).
    bpSystolic: "혈압이 이만큼 내려가면 심장·뇌혈관 위험도 같이 줄어요.",
    bpDiastolic: "아래 혈압이 이만큼 내려왔다는 건 심장이 쉬는 사이에도 혈관 벽이 받는 압력이 줄었다는 뜻이에요.",
    bodyFat: "체중은 근육이 빠져도 줄기 때문에, 저는 체중보다 이 숫자를 더 눈여겨봐요.",
    visceral: "내장지방이 줄면 혈당이나 혈압도 따라 내려가는 경우가 많아서, 그쪽 숫자도 기대하고 있을게요.",
    muscle: "근육이 늘면 혈당 관리도 한결 쉬워져요. 식사 뒤 혈당을 제일 많이 받아 쓰는 곳이 근육이거든요.",
};
const METRIC_IMPROVED_NOTE_DEFAULT = "지금처럼만 하시면 됩니다.";

// 좋아졌지만 아직 기준(PRESCRIPTION_GOOD_ENOUGH) 아래일 때. 걸음수 4천 보대에
// "이 정도 걸으시면 확실히 도움이 됩니다" 는 사실이 아니다.
// 걸음수 기준은 6,142보쯤이라 '하루 6,000보' 로 적으면 6,000~6,142보인 분께 이미 넘은
// 목표를 말하게 된다. 숫자로 목표를 말하지 않고 다음 한 걸음만 말한다.
const METRIC_IMPROVED_NOT_YET_NOTES = {
    steps: "여기에 식사 뒤 10분씩만 더 걸어 보세요. 숨이 조금 찰 만큼 빠르게 걸으시면 더 좋아요.",
    sleepHours: "어른은 하루 7시간 이상 주무셔야 해서, 잠자리에 드는 시간을 조금만 더 당겨 보세요.",
};

/**
 * 지표마다 맞는 동사가 있다. 걸음수는 '늘리고' 혈당은 '내리고' 체지방은 '줄인다'.
 * 전부 '올라섰습니다' 로 쓰면 틀에서 뽑은 글이라는 게 한 줄 만에 읽힌다.
 *
 * 좋아진 쪽은 **회원이 주어**다 — 스스로 해낸 일이니 '걸음수를 … 늘려오셨습니다'.
 * 나빠진 쪽은 **지표가 주어**다 — 탓하는 문장이 되면 안 되니 '체중이 … 늘었습니다'.
 * 주어가 바뀌므로 조사도 을/를 과 이/가 로 갈린다.
 */
const METRIC_VERBS = {
    steps: { improved: "늘려오셨습니다", worsened: "줄었습니다" },
    sleepHours: { improved: "늘리셨습니다", worsened: "줄었습니다" },
    muscle: { improved: "늘리셨습니다", worsened: "줄었습니다" },
    dietGrade: { improved: "올리셨습니다", worsened: "내려갔습니다" },
    glucose: { improved: "내리셨습니다", worsened: "올랐습니다" },
    hba1c: { improved: "내리셨습니다", worsened: "올랐습니다" },
    nonHdl: { improved: "내리셨습니다", worsened: "올랐습니다" },
    bpSystolic: { improved: "내리셨습니다", worsened: "올랐습니다" },
    bpDiastolic: { improved: "내리셨습니다", worsened: "올랐습니다" },
    bodyFat: { improved: "줄이셨습니다", worsened: "늘었습니다" },
    visceral: { improved: "줄이셨습니다", worsened: "늘었습니다" },
};

function metricVerb(metric, direction) {
    const table = METRIC_VERBS[metric?.key];
    if (table) return table[direction];
    // 체중·BMI 는 좋고 나쁨을 말할 수 없는 지표다(health-trends.js 의 better: null).
    // 여기서 '나빠졌습니다' 를 쓰면 저체중 회원의 증량까지 나무라는 문장이 된다.
    // 판단은 빼고 움직인 방향만 적는다.
    // 좋아진 쪽 문장은 회원이 주어('…을 … 까지')라 '줄었습니다' 를 쓰면 비문이 된다.
    const up = toNumber(metric?.summary?.delta) > 0;
    if (direction === "improved") return up ? "늘리셨습니다" : "줄이셨습니다";
    return up ? "늘었습니다" : "줄었습니다";
}

/**
 * 2026-09-12 는 기계가 쓰는 형식이다. 회원이 읽는 문장에는 '9월 12일' 로 넣는다.
 * 관제탑이 보는 evidence 는 ISO 그대로 둔다 — 보내기 전에 대조할 값이라서다.
 */
function toKoreanDate(dateStr) {
    const match = String(dateStr || "").match(/^\d{4}-(\d{2})-(\d{2})$/);
    if (!match) return String(dateStr || "");
    return `${Number(match[1])}월 ${Number(match[2])}일`;
}

function toNumber(value) {
    const parsed = typeof value === "number" ? value : parseFloat(value);
    return Number.isFinite(parsed) ? parsed : null;
}

function formatMetricValue(value, metric = {}) {
    const number = toNumber(value);
    if (number === null) return null;
    const decimals = Number.isFinite(metric.decimals) ? metric.decimals : 1;
    const text = decimals === 0 ? Math.round(number).toLocaleString() : number.toFixed(decimals);
    return metric.unit ? `${text}${metric.unit}` : text;
}

function findMetric(metrics, key) {
    return (Array.isArray(metrics) ? metrics : []).find((metric) => metric && metric.key === key) || null;
}

/** 최근 N일 로그. 날짜 내림차순으로 잘라 준다. */
function recentLogs(logs, days, todayStr) {
    const list = (Array.isArray(logs) ? logs : []).filter((log) => /^\d{4}-\d{2}-\d{2}$/.test(String(log?.date || "")));
    const sorted = [...list].sort((a, b) => (a.date < b.date ? 1 : -1));
    if (!todayStr || !days) return sorted;
    const floor = new Date(`${todayStr}T12:00:00Z`).getTime() - (days - 1) * 86400000;
    return sorted.filter((log) => new Date(`${log.date}T12:00:00Z`).getTime() >= floor);
}

function countDaysWith(logs, pick) {
    return logs.reduce((count, log) => (pick(log) ? count + 1 : count), 0);
}

/**
 * 연속 기록이 아직 살아 있을 수 있나. **부르는 쪽이 준 숫자가 아니라 기록으로 본다.**
 *
 * 2026-09-23: `users/{uid}.currentStreak` 은 기록을 저장할 때만 갱신되므로 그만둔
 * 회원 문서에는 옛 값이 그대로 남는다. 그 값이 121명 중 107명에게 낡아 있었고,
 * 180일 전에 멈춘 사람이 `currentStreak = 2` 였다.
 *
 * 이 카드는 **회원에게 그대로 나간다.** 46일 전에 멈춘 분께 "30일 연속으로 기록하고
 * 계십니다. 한 달 넘게 하루도 빠뜨리지 않으셨습니다" 를 보내는 일이 실제로 가능했다.
 * 재료를 고치는 것과 별개로, 문장을 만드는 자리에서 한 번 더 본다 — 여기서 틀리면
 * 되돌릴 방법이 없다.
 *
 * **점수가 아니라 간격을 본다.** 주간 처방 대기열은 문서를 줄여 실어 보내느라
 * `awardedPoints` 를 아예 싣지 않는다(PRESCRIPTION_QUEUE_*_FIELDS). 점수로 판단하면
 * 그 경로에서는 모두가 조용히 탈락해, 축하가 통째로 사라지고도 아무 신호가 없다.
 * 이 함수가 막아야 하는 것은 "어제 점수가 몇 점이었나" 가 아니라 **"몇 주째 아무것도
 * 없나"** 이므로, 오늘·어제 기록의 존재만으로 충분하다. 숫자 자체의 정확도는
 * 재료 쪽(resolveStoredStreak)이 맡는다.
 */
function isStreakStillAlive(logs, todayStr) {
    if (!todayStr) return false;
    return recentLogs(logs, 2, todayStr).length > 0;
}

function hasDietRecord(log) {
    const diet = isRecord(log?.diet) ? log.diet : {};
    return DIET_SLOTS.some((slot) => diet[`${slot}Url`]);
}

function hasExerciseRecord(log) {
    const exercise = isRecord(log?.exercise) ? log.exercise : {};
    const steps = toNumber(isRecord(log?.steps) ? log.steps.count : null);
    return (Array.isArray(exercise.cardioList) && exercise.cardioList.length > 0)
        || (Array.isArray(exercise.strengthList) && exercise.strengthList.length > 0)
        || (steps !== null && steps > 0);
}

function hasSleepRecord(log) {
    const sleep = isRecord(log?.sleepAndMind) ? log.sleepAndMind : {};
    return !!sleep.sleepImageUrl || toNumber(sleep.sleepHours) !== null || !!sleep.sleepAnalysis;
}

/**
 * "이 정도면 잘하고 있다" 는 선.
 *
 * 2026-09-15 지적: "2만보는 엄청 많이 걷는 건데 그걸 좀 줄었다고 잔소리를 해야
 * 겠냐? 잘 하고 있는데 조금 떨어졌다고 잔소리 하진 말자."
 *
 * 그때까지 '나빠진 지표' 는 **상대 변화만** 봤다. 23,816보 → 21,851보 는 줄어든
 * 것이 맞지만 21,851보는 목표의 세 배가 넘는다. 줄었다는 사실만으로 연락하면
 * 잘하고 있는 사람에게 잔소리가 간다.
 *
 * 그래서 최근 값이 아래 선 안쪽이면 초안을 만들지 않는다. 숫자는 새로 정한 것이
 * 아니라 앱이 이미 쓰는 기준이다(js/le8-score.js):
 *   - 수면 7~9시간 = 100점
 *   - 식단 등급 B = 80점
 *   - 공복혈당 100 미만이 정상(그 이상은 전당뇨)
 *   - 혈압 120/80 미만 = 100점
 *   - 당화혈색소 5.7 미만 만점, non-HDL 130 미만 = 100점
 *
 * 체지방·골격근량·내장지방은 LE8 에 기준이 없다. 잘하고 있는지 말할 수 없으므로
 * 지금처럼 알린다 — 모르면서 괜찮다고 하는 것이 더 나쁘다.
 */
// 걸음수는 활동 점수와 같은 자로 잰다. 일상 이동분 4,000보를 빼고 분당 100보로
// 환산해 주 150분(=하루 150/7분)을 채우는 걸음수.
const PRESCRIPTION_STEP_BASELINE = 4000;
const PRESCRIPTION_STEPS_PER_MINUTE = 100;
/**
 * '비어 있는 자리' 초안을 만들기 전에 필요한 두 가지.
 *
 * 2026-09-15 지적: "신규 회원들에게 식단이 없다는 둥 운동이 없다는 둥 하면
 * 안되지."
 *
 * 관제탑 대기열에 올라온 세 분은 최근 7일에 기록이 **하루**뿐이었다. 그 하루로
 * "운동은 1일 남기셨는데 식단이 한 번도 없습니다" 라고 한 것이다. 이제 막
 * 시작한 분께 빠진 것부터 세는 셈이고, 애초에 판단할 만큼 쌓이지도 않았다.
 *
 * 그래서 (1) 들어오신 지 2주는 지나야 하고, (2) 하고 계신 영역이 최소 사흘은
 * 있어야 그 영역을 '하고 있다' 고 부른다.
 *
 * 2026-09-18 지적: "운동과 수면이 다 기록이 없는데 운동하라는 권유는 없고
 * 수면 기록 권유만 있네? 이유가 있나?"
 *
 * 그 회원은 걸음수를 하루 남겼고, hasExerciseRecord 는 걸음수도 운동으로 센다.
 * 그래서 운동 1일 — 0일도 아니고 사흘도 아닌 중간에 걸려 규칙이 보지 못하는
 * 자리였다. 0일에서 1일로 올라선 바로 그때가 한 마디가 가장 잘 닿는 자리인데
 * 그때부터 조용해졌던 것이다. 그래서 (3) 하루 이하를 함께 본다.
 */
const PRESCRIPTION_GAP_MIN_HISTORY_DAYS = 14;
const PRESCRIPTION_GAP_MIN_STRONG_DAYS = 3;
const PRESCRIPTION_GAP_MAX_TARGET_DAYS = 1;
// 이미 한 번 남기신 분은 아주 비어 있는 분보다 뒤에 세운다. 한 회원에게 둘 다
// 있으면 0일 쪽을 먼저 말하는 것이 맞다.
const PRESCRIPTION_GAP_STARTED_DISCOUNT = 5;

const PRESCRIPTION_GOOD_ENOUGH = {
    steps: { atLeast: PRESCRIPTION_STEP_BASELINE
        + (WEEKLY_ACTIVITY_TARGET_MINUTES / 7) * PRESCRIPTION_STEPS_PER_MINUTE },
    sleepHours: { atLeast: 7 },
    dietGrade: { atLeast: 80 },
    glucose: { atMost: 100 },
    hba1c: { atMost: 5.7 },
    nonHdl: { atMost: 130 },
    bpSystolic: { atMost: 120 },
    bpDiastolic: { atMost: 80 },
};

/**
 * "실제로 움직였다" 고 말할 수 있는 최소 변화 — 수치마다 다르다(js/metric-change.js).
 *
 * 2026-09-15 지적: "이완기 혈압, 수축기 혈압 이정도 차이는 임상적으로 별 의미
 * 없는 차이야. 최소 수축기 10 이상, 이완기 5 이상은 차이가 나야 칭찬할 만
 * 하다고 할 수 있겠어."
 * 2026-11-25: 걸음수 4,103보 → 4,278보(175보, 4%)를 "한 달 새 늘려오셨습니다" 로 보냈다.
 * 2026-12-01 대표: "조금만 내려가도 또는 올라가도 칭찬이나 경고하지 말고 20% 이상 변화가 있을 때"
 *   → 같은 날 "일괄적으로 20%로 하니까 검사마다 수치마다 기준이 다르다는 문제가 있네. 각 수치별로
 *   칭찬, 경고의 기준을 다르게 정해야 할 것 같다."
 *
 * 그래서 처방 카드도 회원 화면과 같은 표를 쓴다. 공복혈당 20(약 133 넘으면 15%), 당화혈색소 0.5%p,
 * 혈압 10/5, 걸음수 1,000보(5,000보 넘으면 20%), 수면 45분 …. 일괄 20% 로는 당화혈색소·혈압이
 * 한 달 새 20% 를 넘을 일이 없어 칭찬이 아예 나갈 수 없었다.
 *
 * 칭찬만이 아니라 악화 쪽에도 똑같이 건다. 3mmHg 올랐다고 "나빠졌습니다" 라고
 * 하는 것도 같은 정도로 근거가 없다.
 *
 * 크기는 날것과 **화면에 적히는 숫자** 둘 다로 재서 둘 다 넘어야 한다(changeMultipleOf).
 * "100에서 119로" 라고 적힌 카드가 기준 20 을 넘었다고 나가면 읽는 사람이 규칙을 믿을 수 없다.
 *
 * 잰 날이 적으면 더 크게 움직여야 한다(2026-12-01 대표 승인). 4주에 두 번만 잰 혈압은 10 이 아니라 17 쯤.
 * 서버가 summary.effectiveReadings 로 준 잰 날 수를 그대로 넘겨, 관제탑 표의 개선·악화와 같은 판단을 한다.
 *
 * 경보(공복혈당 126·혈압 140/90)는 변화가 아니라 잰 값이 기준을 넘은 것이라 이 문턱과 상관없다.
 * 당화혈색소가 당뇨 진단 기준(6.5%) 이상인 채로 오른 경우도 같은 이유로 이 문턱을 거치지 않는다
 * (아래 worsened 처리 참조).
 */
const PRESCRIPTION_MIN_CHANGE = METRIC_MIN_CHANGE;

/**
 * 회원 순위를 문장에 넣는 선. **위쪽일 때만** 말한다.
 *
 * 2026-11-25 보낸 처방에 "회원분들 중에서도 상위 94%예요" 가 칭찬으로 나갔다.
 * percentile 은 "나보다 못한 회원의 비율" 이라 6 이면 아래에서 6% — 꼴찌 쪽이다.
 * 같은 날 수면 8.9시간 분께는 "상위 0%" 가 나갔다(모두보다 높으면 100 → 100-100).
 * 순위는 자랑할 만할 때만 쓰고, 0% 는 1% 로 읽는다.
 *
 * 수면은 순위를 쓰지 않는다. 9시간을 넘으면 오히려 나쁜 쪽이라(LE8 7~9시간 만점)
 * "가장 오래 주무시는 분" 은 칭찬할 자리가 아니다.
 */
const PRESCRIPTION_RANK_SHOWN_TOP = 30;
const PRESCRIPTION_RANK_SKIPPED = new Set(["sleepHours"]);

/** 칭찬 문장에 넣을 '상위 N%'. 말할 자리가 아니면 null. */
function topRankPercent(metric) {
    const percentile = toNumber(metric?.percentile);
    if (percentile === null || PRESCRIPTION_RANK_SKIPPED.has(metric?.key)) return null;
    const top = Math.max(1, 100 - Math.round(percentile));
    return top <= PRESCRIPTION_RANK_SHOWN_TOP ? top : null;
}

// 수면이 9시간을 넘어 늘어난 것은 좋아진 것이 아니다(LE8 7~9시간 만점).
const PRESCRIPTION_IMPROVED_CEILING = { sleepHours: 9 };

/**
 * 가장 오래된 기록으로부터 며칠 지났나.
 *
 * 불러온 창(회원 상세 30일, 대기열 63일)보다 길게는 셀 수 없다. 오래 다니신
 * 분은 어느 쪽이든 문턱을 넘으므로, 이 상한 때문에 잘못 막히지는 않는다.
 */
function daysSinceFirstRecord(logs, todayStr) {
    const dates = (Array.isArray(logs) ? logs : [])
        .map((log) => String(log?.date || ""))
        .filter(Boolean)
        .sort();
    if (!dates.length || !todayStr) return 0;
    return Math.round(
        (new Date(`${todayStr}T12:00:00Z`).getTime() - new Date(`${dates[0]}T12:00:00Z`).getTime()) / 86400000
    );
}

/** 화면에 적히는 자릿수로 반올림한 값. formatMetricValue 와 같은 규칙. */
function roundForDisplay(number, metric = {}) {
    const decimals = Number.isFinite(metric.decimals) ? metric.decimals : 1;
    return decimals === 0 ? Math.round(number) : Number(number.toFixed(decimals));
}

/**
 * 기준의 몇 배만큼 움직였나(1 이상이면 말할 만하다). **날것과 화면 숫자 중 작은 쪽**을 돌려준다.
 * 값이 없거나 기준이 없는 지표면 null.
 *
 * 화면 숫자만 보면 반올림 때문에 날것으로는 기준에 못 미친 변화가 넘은 것처럼 적힌다(내장지방
 * 5.4 → 7.3 은 1.9 인데 "5에서 7"). 날것만 보면 그 반대가 생긴다. 둘 다 넘어야 카드가 되므로,
 * 나가는 카드는 늘 적힌 숫자로도 기준 이상이다.
 */
function changeMultipleOf(metric) {
    const recentRaw = toNumber(metric?.summary?.recent);
    const previousRaw = toNumber(metric?.summary?.previous);
    if (recentRaw === null || previousRaw === null) return null;
    // 잰 날 수(서버 summary.effectiveReadings). 없으면(혈액검사처럼 한 번씩 재는 것) 표의 기준만 쓴다.
    const readings = metric?.summary?.effectiveReadings || undefined;
    const raw = changeMultiple(metric?.key, previousRaw, recentRaw, readings);
    const shown = changeMultiple(metric?.key, roundForDisplay(previousRaw, metric), roundForDisplay(recentRaw, metric), readings);
    if (raw === null || shown === null) return null;
    return Math.min(raw, shown);
}

/**
 * 변화폭이 말할 만한가 — 그 수치의 기준(js/metric-change.js) 이상.
 * 기준이 없는 지표(표에 없는 키)는 말하지 않는다. 모르면서 칭찬하는 것보다 조용한 편이 낫다.
 * 1e-9 는 부동소수 오차 몫이다. 당화혈색소 7.7 → 8.2 의 차는 0.4999999999999991 이다.
 */
function isChangeWorthMentioning(metric) {
    const multiple = changeMultipleOf(metric);
    return multiple !== null && multiple >= 1 - 1e-9;
}

/** 최근 값이 기준 안쪽인가. 기준이 없는 지표는 판단하지 않는다(false). */
function isStillGoodEnough(metric) {
    const line = PRESCRIPTION_GOOD_ENOUGH[metric?.key];
    const recent = toNumber(metric?.summary?.recent);
    if (!line || recent === null) return false;
    if (line.atLeast !== undefined) return recent >= line.atLeast;
    return recent <= line.atMost;
}

/**
 * 초안 점수 — 얼마나 먼저 보여줄지. 0~100.
 *
 * 지금까지는 종류 순서(경보→나빠짐→좋아짐→꾸준함→빈자리→복귀)가 곧 순위였다.
 * 그래서 걸음수가 100보 늘어난 사람과 3,000보 늘어난 사람이 같은 자리를 받았다.
 * "가장 의미있는 것부터" 를 하려면 변화의 크기가 순위에 들어가야 한다.
 *
 * 종류마다 **바닥 점수**를 주어 큰 순서는 지키고, 그 위에 **크기 점수**를 얹어
 * 같은 종류 안에서 갈리게 한다. 바닥끼리 겹치지 않게 띄워 두었으므로 종류를
 * 건너뛰는 역전은 일어나지 않는다 — 걸음수가 아무리 늘어도 혈당 경보를 밀어내지
 * 못한다.
 *
 * 종류별 자리(2026-12-01 다시 맞춤):
 *   경보 75~100 · 나빠짐 64~74 · 좋아짐 55~61 · 빈자리 ~54 · 꾸준함 25~45
 * 칭찬·경고는 이제 수치별 기준을 넘은 것만 나온다. 예전 점수(나빠짐 55+0~20, 좋아짐 35+0~20)를
 * 기준~기준의 세 배에 맞춰 다시 펴면 좋아짐이 빈자리·꾸준함 아래로, 나빠짐이 좋아짐과 겹치는 자리로
 * 내려간다 — 한 회원에게 한 장만 보이는 대기열에서는 그게 곧 경고가 칭찬 뒤에 숨는 일이다.
 * 그래서 바닥을 올리고 크기 점수 폭을 좁혀, 같은 종류 안에서만 갈리게 했다.
 *
 * 하한선 아래는 아예 만들지 않는다. 보낼 말이 없으면 보내지 않는 게 맞다.
 * 다만 사소한 변화를 거르는 일은 여기가 아니라 앞에서 한다 — 서버가 수치별 기준(잰 날 수 포함)에
 * 못 미친 것을 flat 으로 보내고, 그래도 넘어온 것 중 화면 숫자로 기준을 못 넘으면 isChangeWorthMentioning 이
 * 초안을 만들지 않는다. 이 하한선은 그 뒤에 남는 것들을 위한 것이다.
 */
const PRESCRIPTION_SCORE_FLOOR = 30;
const PRESCRIPTION_WORSENED_BASE = 64;   // + 0~10 → 64~74, 경보(75~) 아래
const PRESCRIPTION_IMPROVED_BASE = 55;   // + 0~4 + 순위 2 → 55~61, 나빠짐(64~) 아래·빈자리(~54) 위

/**
 * 변화 크기를 0~20점으로. 기준만큼 움직이면 0점, 기준의 세 배 넘게 움직였으면 만점.
 *
 * 단위가 아니라 '기준의 몇 배' 로 재는 이유: 걸음수 2,000보와 수면 0.5시간은 단위로는
 * 견줄 수 없다. 그 수치에서 말할 만한 변화의 몇 배인지가 지표를 가로질러 비교된다.
 */
/** 직전·최근 값이 둘 다 있어야 "…에서 …로" 문장을 쓸 수 있다. */
function hasBothValues(metric) {
    return !!formatMetricValue(metric?.summary?.recent, metric) && !!formatMetricValue(metric?.summary?.previous, metric);
}

/**
 * 더 크게 움직인 지표가 앞으로 — '기준의 몇 배' 로 견준다. 같으면 지표 순서(서버가 준 순서)를
 * 지킨다(안정 정렬).
 */
function byLargerChange(a, b) {
    const ra = changeMultipleOf(a) ?? 0;
    const rb = changeMultipleOf(b) ?? 0;
    if (ra === rb) return 0;
    return rb > ra ? 1 : -1;
}

// 두 장을 고르는 정렬(byLargerChange)과 같은 값(changeMultipleOf)으로 잰다. 따로 재면 정렬에서
// 앞섰던 카드가 점수에서는 뒤로 가고, 셋째 지표가 끼면 점수 높은 카드가 잘리는 일이 생긴다(2026-12-01 재검토).
function changeMagnitudeScore(metric) {
    const multiple = changeMultipleOf(metric);
    if (multiple === null) return 0;
    return Math.max(0, Math.min(20, Math.round((multiple - 1) * 10)));
}

/**
 * 경보 본문.
 *
 * 2026-11-30 대표가 혈당 1회 문장을 "너무 AI 티가 나" 라며 직접 고쳤다.
 *   전: "기준 126 mg/dL보다 높고, 최근 30일에는 이번 한 번입니다. 한 번으로 판단하진
 *        않을게요. … 두세 번 값이 모여야 제대로 보입니다."
 *   후: "당뇨 기준인 126 mg/dL보다 높기 때문에 한 번뿐이긴 하지만 신경 써야 합니다.
 *        며칠간 아침 공복 혈당 재서 올려 주세요. 신경 써서 봐 드릴게요."
 * 기준에 이름을 붙이고, 사실을 늘어놓는 대신 이유로 잇고, '왜 이렇게 판단하는지' 해명은
 * 뺀다. 나머지 경보도 같은 결로 맞췄다.
 *
 * - 닿은 것과 넘은 것은 다른 말이다(atLimit). 아슬아슬한 값을 "넘었다" 고 쓰면 보내는
 *   쪽도 받는 쪽도 실제보다 나쁘게 읽는다. 양쪽 혈압은 150/90 처럼 한쪽만 딱 닿을 수
 *   있어 '보다 높기' 가 아니라 '이상이라' 로 쓴다. 반복 횟수도 기준과 같은 값을 세므로 '이상인'.
 * - 한쪽만 걸린 혈압의 145·95 는 앱이 일부러 높게 잡은 선이라 '고혈압 기준' 이라 부르지 않는다.
 * - 1회는 진료를 말하지 않고 다시 재 달라고 한다. 반복이면 진료를 권한다.
 * - 어떻게 재는지까지 말해야 다음 값을 믿을 수 있다. 혈당은 아침 공복, 혈압은 아침에 5분 쉬고.
 * - 마무리는 카드마다 다르게 둔다. 모두 '봐 드릴게요' 로 끝나면 그것도 틀이다.
 */
function alertMessage(alert, repeats) {
    const date = toKoreanDate(alert.date);
    if (alert.kind === "공복혈당") {
        if (repeats > 1) {
            const head = alert.atLimit
                ? `${date} 공복혈당이 ${withJosa(alert.value, "으로")} 당뇨 기준에 딱 닿았네요. 기준 이상인 게`
                : `${date} 공복혈당이 ${alert.value} 나왔네요. 당뇨 기준인 ${alert.limit} 이상인 게`;
            return `${head} 한 달 새 벌써 ${repeats}번째라 진료를 받아 보셔야 합니다.\n`
                + "그때까지 아침 공복 혈당은 계속 재서 올려 주시고, 병원 가실 때 그 기록을 보여 주세요.";
        }
        return `${date} 공복혈당이 ${alert.value} 나왔네요. `
            + (alert.atLimit ? "당뇨 기준에 딱 닿는 값이라" : `당뇨 기준인 ${alert.limit}보다 높기 때문에`)
            + " 한 번뿐이긴 하지만 신경 써야 합니다.\n"
            + "며칠간 아침 공복 혈당 재서 올려 주세요. 신경 써서 봐 드릴게요.";
    }
    // 혈압은 '딱 닿는 값' 이라고 하지 않는다. 회원은 집에서 재는데 140/90 은 진료실 기준이고
    // 가정혈압 기준은 그보다 낮아서, 집에서 잰 140/90 은 닿은 게 아니라 이미 넘은 값이다.
    // '이상' 은 140/90 에도 150/90 에도 맞는 말이다.
    if (alert.kind === "혈압") {
        if (repeats > 1) {
            return `${date} 혈압이 ${alert.value} 나왔네요. 고혈압 기준인 ${alert.limit} 이상인 게`
                + ` 한 달 새 벌써 ${repeats}번째라 진료를 받아 보셔야 합니다.\n`
                + "병원 가시기 전까지 아침에 5분 앉아 쉬었다가 재서 계속 올려 주세요. 저도 지켜보고 있을게요.";
        }
        return `${date} 혈압이 ${alert.value} 나왔네요. 고혈압 기준인 ${alert.limit} 이상이라`
            + " 한 번이긴 해도 신경 써야 합니다.\n"
            + "며칠간 아침에 5분 앉아 쉬었다가 재서 올려 주세요. 그 값을 보고 다시 말씀드릴게요.";
    }
    // 한쪽만 걸린 혈압. 반복될 때만 경보가 되므로(PRESCRIPTION_ALERT_MIN_REPEATS_ALONE) 여기는
    // 늘 반복 문장이다. 수축기·이완기는 따로 입력하니 다른 쪽이 비어 '150/- mmHg' 가 될 수 있다.
    // 그때는 전체 값 대신 걸린 쪽 값으로 말한다.
    const opening = alert.reading && !alert.reading.includes("-")
        ? `${date} 혈압이 ${alert.reading} 나왔네요. ${withJosa(alert.kind, "이가")} ${alert.limit} 이상인 게`
        : `${date} ${withJosa(alert.kind, "이가")} ${alert.value} 나왔네요. ${alert.limit} 이상인 게`;
    return `${opening} 한 달 새 벌써 ${repeats}번째라 진료를 받아 보셔야 합니다.\n`
        + "그때까지 아침에 5분 앉아 쉬었다가 잰 값을 계속 올려 주세요.";
}

/**
 * 회원의 기록에서 처방 초안을 만든다.
 *
 * 종류: 건강 경보 → 나빠진 지표 → 좋아진 지표 → 꾸준함 → 비어 있는 자리.
 * 급한 것이 위로 오되, 나쁜 말만 늘어놓지 않도록 좋아진 것도 함께 올린다.
 * 순서는 점수가 정한다(PRESCRIPTION_SCORE_FLOOR 위 주석 참조).
 *
 * 복귀 권유는 여기에 없다. 앱을 안 여는 분께 앱 카드로 보내봐야 닿지 않는다 —
 * 그 일은 재참여 메일이 한다.
 */
export function buildAdminPrescriptionDrafts({
    logs = [],
    trendMetrics = [],
    streak = 0,
    todayStr = "",
} = {}) {
    const drafts = [];

    const last7 = recentLogs(logs, 7, todayStr);
    const last30 = recentLogs(logs, 30, todayStr);

    // ── 1. 건강 경보 — 잰 값이 기준을 넘었을 때만
    const alerts = [];
    for (const log of last30) {
        const metrics = isRecord(log?.metrics) ? log.metrics : {};
        const glucose = toNumber(metrics.glucose);
        const systolic = toNumber(metrics.bpSystolic);
        const diastolic = toNumber(metrics.bpDiastolic);
        if (glucose !== null && glucose >= PRESCRIPTION_ALERT_THRESHOLDS.glucose) {
            alerts.push({
                kind: "공복혈당", value: `${glucose} mg/dL`, date: log.date,
                limit: `${PRESCRIPTION_ALERT_THRESHOLDS.glucose} mg/dL`,
                atLimit: glucose === PRESCRIPTION_ALERT_THRESHOLDS.glucose,
                // 기준에서 얼마나 멀리 있는지(%). 126 과 141 은 같은 '초과' 가 아니다.
                overBy: ((glucose - PRESCRIPTION_ALERT_THRESHOLDS.glucose) / PRESCRIPTION_ALERT_THRESHOLDS.glucose) * 100,
            });
        }
        // 혈압은 숫자가 둘이다. 하나만 걸렸는데 "기준 140/90 을 넘었다" 고 쓰면
        // 132/90 이 둘 다 넘은 것처럼 읽힌다 — 132 는 140 을 넘지 않았다.
        // 걸린 쪽을 지목하고 전체 수치는 괄호로 함께 보여준다.
        const bothHigh = systolic !== null && diastolic !== null
            && systolic >= PRESCRIPTION_ALERT_THRESHOLDS.bpSystolic
            && diastolic >= PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolic;
        // 한쪽만 걸린 경우는 더 높은 기준을 넘어야 한다.
        const systolicAlone = !bothHigh && systolic !== null
            && systolic >= PRESCRIPTION_ALERT_THRESHOLDS.bpSystolicAlone;
        const diastolicAlone = !bothHigh && !systolicAlone && diastolic !== null
            && diastolic >= PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolicAlone;

        if (bothHigh || systolicAlone || diastolicAlone) {
            const reading = `${systolic ?? "-"}/${diastolic ?? "-"} mmHg`;
            const bp = bothHigh
                ? {
                    kind: "혈압", value: reading, limit: "140/90 mmHg", alone: false,
                    atLimit: systolic === PRESCRIPTION_ALERT_THRESHOLDS.bpSystolic
                        && diastolic === PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolic,
                    overBy: Math.max(
                        ((systolic - PRESCRIPTION_ALERT_THRESHOLDS.bpSystolic) / PRESCRIPTION_ALERT_THRESHOLDS.bpSystolic) * 100,
                        ((diastolic - PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolic) / PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolic) * 100
                    ),
                }
                : systolicAlone
                    ? {
                        kind: "수축기혈압", value: `${systolic} mmHg`, alone: true,
                        limit: `${PRESCRIPTION_ALERT_THRESHOLDS.bpSystolicAlone} mmHg`,
                        atLimit: systolic === PRESCRIPTION_ALERT_THRESHOLDS.bpSystolicAlone,
                        overBy: ((systolic - PRESCRIPTION_ALERT_THRESHOLDS.bpSystolicAlone) / PRESCRIPTION_ALERT_THRESHOLDS.bpSystolicAlone) * 100,
                    }
                    : {
                        kind: "이완기혈압", value: `${diastolic} mmHg`, alone: true,
                        limit: `${PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolicAlone} mmHg`,
                        atLimit: diastolic === PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolicAlone,
                        overBy: ((diastolic - PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolicAlone) / PRESCRIPTION_ALERT_THRESHOLDS.bpDiastolicAlone) * 100,
                    };
            alerts.push({ ...bp, date: log.date, reading });
        }
    }

    // 종류별로 센다. 지금까지는 전체 건수를 썼는데, 혈당 1회 + 혈압 2회인 분께
    // 혈당 메시지가 "최근 30일에 3번입니다" 라고 나갔다 — 혈당은 한 번이었다.
    const alertCountByKind = {};
    for (const alert of alerts) {
        alertCountByKind[alert.kind] = (alertCountByKind[alert.kind] || 0) + 1;
    }
    // 한쪽만 걸린 혈압은 반복돼야 경보로 본다. 한 번 잰 값으로 연락할 일은 아니다.
    const eligibleAlerts = alerts.filter((alert) =>
        !alert.alone || alertCountByKind[alert.kind] >= PRESCRIPTION_ALERT_MIN_REPEATS_ALONE);
    if (eligibleAlerts.length) {
        // 반복된 경보를 먼저 고른다. 가장 최근 것만 쓰면 더 최근의 1회 경보가 진료를 권해야 할
        // 반복 경보를 가려 "한 번이긴 해도" 가 나간다(2026-11-30 검토에서 재현).
        const first = eligibleAlerts.find((alert) => alertCountByKind[alert.kind] > 1) || eligibleAlerts[0];
        const repeats = alertCountByKind[first.kind];
        drafts.push({
            key: `alert-${first.kind}`,
            tone: "warn",
            label: `⚠️ ${first.kind} 확인`,
            evidence: `${first.date} ${first.kind} ${first.value}`
                + (first.reading && first.reading !== first.value ? ` (혈압 ${first.reading})` : "")
                + ` · 기준 ${first.limit} 이상 · 최근 30일 ${repeats}회`,
            // 잰 값이 기준을 넘었다. 반복될수록, 기준에서 멀수록 올린다.
            score: Math.min(100, 75 + Math.min(15, (repeats - 1) * 5) + Math.min(10, Math.round(first.overBy / 2))),
            // 사람이 읽고 보낸다. 자동 발송 후보에 넣지 않는다.
            requiresHuman: true,
            // 카드 머리 줄도 회원이 읽는다. 숫자만 던지면 검사 결과지처럼 읽힌다.
            // 본문 첫 줄과 같은 말을 되풀이하지 않게 판단 한 마디만 둔다.
            summary: `${first.kind} ${first.value}, ${repeats > 1 ? "병원에 한번 가 보셔야 해요" : "그냥 넘길 값은 아니에요"}`,
            message: alertMessage(first, repeats),
        });
    }

    // ── 2. 나빠진 지표 — 서버가 방향을 정해 준 것 중 말할 만한 것만
    //
    // 두 개로 자르기 **전에** 거른다. 자르고 나서 거르면 기준을 못 넘는 작은 변화가 지표 순서대로
    // 두 칸을 먼저 차지해, 뒤에 있는 40% 변화나 당화혈색소 진료 권유가 조용히 빠진다(2026-12-01 검토).
    const worsened = (Array.isArray(trendMetrics) ? trendMetrics : [])
        .filter((metric) => (metric?.summary?.direction === "worsened" || isHba1cRisingOverLine(metric)) && hasBothValues(metric))
        // 기준 안쪽이면 줄었어도 연락할 일이 아니다. 2만보 걷는 분께
        // "걸음수가 줄었습니다" 는 잔소리다.
        .filter((metric) => !isStillGoodEnough(metric))
        // 재는 자체의 흔들림만큼 움직인 것은 움직인 것이 아니다. 수치별 기준을 못 넘으면 경고하지 않는다.
        // 당화혈색소가 당뇨 진단 기준(6.5%) 이상인 채로 오른 것만은 예외다. 6.3 → 6.6 은 0.3%p 지만
        // 진료를 권할 자리라, 공복혈당 126·혈압 140/90 경보처럼 기준선으로 본다.
        .filter((metric) => isHba1cOverDiabetesLine(metric) || isChangeWorthMentioning(metric))
        .sort((a, b) => Number(isHba1cOverDiabetesLine(b)) - Number(isHba1cOverDiabetesLine(a)) || byLargerChange(a, b));
    for (const metric of worsened.slice(0, 2)) {
        const recent = formatMetricValue(metric.summary.recent, metric);
        const previous = formatMetricValue(metric.summary.previous, metric);
        drafts.push({
            key: `worsened-${metric.key}`,
            tone: "warn",
            label: `📉 ${metric.label} 되돌리기`,
            evidence: `${metric.label} 직전 4주 ${previous} → 최근 4주 ${recent}`,
            // 진료 권유(당화혈색소 6.5% 이상)는 변화 크기와 상관없이 나빠짐 맨 위에 둔다. 대기열은
            // 회원마다 한 장만 보이므로, 걸음수가 크게 줄었다는 카드 뒤에 숨으면 안 된다.
            score: isHba1cOverDiabetesLine(metric)
                ? PRESCRIPTION_WORSENED_BASE + 10
                : PRESCRIPTION_WORSENED_BASE + Math.round(changeMagnitudeScore(metric) / 2),
            // '이번 주 한 가지만' 은 명사로 끊겨 메모처럼 읽혔다. 근력·수면·혈압 팁은 두 갈래라
            // '하나만' 도 맞지 않는다. '이것부터' 처럼 가리키는 말은 접힌 카드에서 낚시 제목이 된다.
            summary: `${metric.label} ${previous} → ${recent}, `
                + (isHba1cOverDiabetesLine(metric) ? "병원에 한번 가 보셔야 해요" : "이번 주에 해 보실 게 있어요"),
            message: `요즘 ${withJosa(metric.label, "이가")} 한 달 전 ${previous}에서 ${withJosa(recent, "으로")} ${metricVerb(metric, "worsened")}.\n`
                + worsenedTip(metric),
        });
    }

    // ── 3. 좋아진 지표 — 칭찬도 숫자로 한다. 나빠진 지표처럼 거른 뒤에 두 개로 자른다.
    const improved = (Array.isArray(trendMetrics) ? trendMetrics : [])
        .filter((metric) => metric?.summary?.direction === "improved" && hasBothValues(metric))
        // 3mmHg 내려간 것을 "잘 내리셨습니다" 라고 하면 칭찬이 아니라 빈말이 된다. 수치별 기준 이상만 칭찬한다.
        .filter((metric) => isChangeWorthMentioning(metric))
        .filter((metric) => {
            const ceiling = PRESCRIPTION_IMPROVED_CEILING[metric.key];
            return ceiling === undefined || toNumber(metric.summary.recent) <= ceiling;
        })
        .sort(byLargerChange);
    for (const metric of improved.slice(0, 2)) {
        const recent = formatMetricValue(metric.summary.recent, metric);
        const previous = formatMetricValue(metric.summary.previous, metric);
        const percentile = toNumber(metric.percentile);
        const top = topRankPercent(metric);
        const rank = top !== null ? ` 회원분들 중에서도 상위 ${top}%예요.` : "";
        // 늘었어도 아직 기준 아래면 "확실히 도움이 됩니다" 는 맞지 않는 말이다. 다음 걸음을 말한다.
        const stillBelow = !!PRESCRIPTION_GOOD_ENOUGH[metric.key] && !isStillGoodEnough(metric);
        const note = (stillBelow && METRIC_IMPROVED_NOT_YET_NOTES[metric.key])
            || METRIC_IMPROVED_NOTES[metric.key] || METRIC_IMPROVED_NOTE_DEFAULT;
        drafts.push({
            key: `improved-${metric.key}`,
            tone: "good",
            label: `📈 ${metric.label} 칭찬`,
            evidence: `${metric.label} 직전 4주 ${previous} → 최근 4주 ${recent}${percentile !== null ? ` · 상위 ${Math.max(1, 100 - Math.round(percentile))}%` : ""}`,
            // 나빠진 것보다는 덜 급하다. 순위가 위쪽이면 조금 더 얹는다.
            score: PRESCRIPTION_IMPROVED_BASE + Math.round(changeMagnitudeScore(metric) / 5)
                + (percentile !== null && percentile >= 75 ? 2 : 0),
            summary: `${metric.label} ${previous} → ${recent}, 잘하셨어요`,
            message: `한 달 새 ${withJosa(metric.label, "을를")} ${previous}에서 ${recent}까지 ${metricVerb(metric, "improved")}.${rank}\n`
                + note,
        });
    }

    // ── 4. 꾸준함 — 스트릭이 실제로 쌓였고, **아직 살아 있을 때만**
    const streakDays = toNumber(streak) || 0;
    if (streakDays >= 7 && isStreakStillAlive(logs, todayStr)) {
        const milestone = PRESCRIPTION_STREAK_MILESTONES.find((days) => streakDays >= days);
        drafts.push({
            key: "streak",
            tone: "good",
            label: `🔥 ${streakDays}일 연속 축하`,
            evidence: `연속 기록 ${streakDays}일`,
            // 100일과 7일은 같은 말을 들을 일이 아니다. 마일스톤 자릿수로 가른다.
            score: 25 + Math.min(20, Math.round(Math.log10(Math.max(milestone, 1)) * 10)),
            summary: `${streakDays}일 연속 기록, 축하드려요`,
            message: `${streakDays}일째 이어서 기록하고 계시네요. ${streakSpanText(streakDays)}\n`
                + streakCheerText(streakDays),
        });
    }

    // ── 5. 거의 비어 있는 자리 — 최근 7일에 기록이 하루 이하인 영역
    //
    // 막 시작한 분께는 하지 않는다. 빠진 것부터 세는 인사가 되고, 애초에
    // 판단할 만큼 기록이 쌓이지도 않았다.
    if (last7.length && daysSinceFirstRecord(logs, todayStr) >= PRESCRIPTION_GAP_MIN_HISTORY_DAYS) {
        const areas = [
            { key: "diet", label: "식단", days: countDaysWith(last7, hasDietRecord), how: "드시기 전에 사진 한 장이면 됩니다" },
            { key: "exercise", label: "운동", days: countDaysWith(last7, hasExerciseRecord), how: "걸음수만 적으셔도 됩니다" },
            { key: "sleep", label: "수면", days: countDaysWith(last7, hasSleepRecord), how: "수면 앱 화면 캡처 한 장이면 됩니다" },
        ];
        // 하루 기록으로 "운동은 1일 남기셨는데" 라고 하는 것은 근거가 아니다.
        const filled = areas.filter((area) => area.days >= PRESCRIPTION_GAP_MIN_STRONG_DAYS);
        // 0일과 1일을 함께 본다. 1일을 빼 두면 한 번 남기신 분은 그 뒤로 아무
        // 말도 듣지 못한다. 0일이 먼저다 — sort 는 안정 정렬이라 같은 일수면
        // 식단·운동·수면 차례를 지킨다.
        const sparse = areas
            .filter((area) => area.days <= PRESCRIPTION_GAP_MAX_TARGET_DAYS)
            .sort((a, b) => a.days - b.days);
        if (sparse.length && filled.length) {
            const target = sparse[0];
            const strong = filled.slice().sort((a, b) => b.days - a.days)[0];
            const started = target.days > 0;
            drafts.push({
                key: `gap-${target.key}`,
                tone: "cheer",
                label: `🧩 ${target.label} ${started ? "이어가기" : "채우기"} 권유`,
                // 세 영역을 다 적는다. 강한 것과 빈 것만 적으면 관제탑에서는
                // "운동은 왜 그냥 넘어갔지?" 를 알 수 없다 — 실제로 받은 질문이다.
                evidence: `최근 7일 · ${areas.map((area) => `${area.label} ${area.days}일`).join(" / ")}`,
                // 이미 성실한 회원일수록 비어 있는 한 칸이 점수를 더 많이 깎는다.
                score: 40 + strong.days * 2 - target.days * PRESCRIPTION_GAP_STARTED_DISCOUNT,
                // 머리 줄이 본문 한 문장을 그대로 되풀이하던 것을 2026-11-30 갈랐다.
                // '…도 시작해 보세요' 같은 지시는 앱 푸시 문구라 쓰지 않는다.
                summary: started
                    ? `${target.label} 기록이 보여서 반가워요`
                    : `${target.label} 기록도 기다릴게요`,
                // 없는 것을 세지 않는다. 하고 계신 것을 먼저 말하고, 한 칸 더
                // 얹어 달라고 청한다. 2026-11-23 전에는 이유가 "건강 점수도 하시는
                // 만큼 올라갑니다" 였다 — 앱이 하는 말이다. 의사가 청하는 이유는
                // "같이 놓고 봐야 드릴 말씀이 생긴다" 이다.
                message: started
                    ? `지난 7일 중 ${withJosa(strong.label, "은는")} ${strong.days}일, ${target.label}도 하루 남기셨네요.\n`
                        + `${target.how}. 며칠만 더 이어가시면 ${withJosa(strong.label, "와과")} 같이 놓고 봐 드릴게요.`
                    : `지난 7일 중 ${withJosa(strong.label, "은는")} ${strong.days}일 남기셨네요. 꾸준히 잘하고 계세요.\n`
                        + `이제 ${target.label}도 같이 보고 싶어요. ${target.how}.`,
            });
        }
    }

    // ── 복귀 권유는 여기서 만들지 않는다 ─────────────────────────
    //
    // 2026-09-15 지적: "마지막 기록 복귀 권유는 메일로 해야지 앱에다 잔소리로
    // 보내봐야 볼 수가 없지."
    //
    // 맞는 말이다. 이 초안은 코치 메시지 카드로 나가는데, 그 카드는 앱을 열어야
    // 보인다. 열흘째 안 들어온 분께 앱 안에서 "열흘째 기록이 없습니다" 라고
    // 적어 두는 것은 닿지 않는 자리에 써 붙이는 것과 같다.
    //
    // 그 일은 이미 메일이 한다 — sendReEngagementEmailsScheduled 가 3일·7일
    // 미활동 메일을 보내고, 관제탑 회원 상세에 발송 이력이 함께 보인다.

    // 점수순. 같은 점수면 만들어진 차례(종류 순서)를 지킨다 — sort 는 안정 정렬이다.
    // 하한선 아래는 버린다. 할 말이 없는데 억지로 한 줄 보내는 것이 가장 나쁘다.
    return drafts
        .map((draft) => ({ ...draft, score: Math.max(0, Math.min(100, Math.round(draft.score ?? 0))) }))
        .filter((draft) => draft.score >= PRESCRIPTION_SCORE_FLOOR)
        .sort((a, b) => b.score - a.score);
}

export const ADMIN_PRESCRIPTION_ALERT_THRESHOLDS = PRESCRIPTION_ALERT_THRESHOLDS;
export const ADMIN_PRESCRIPTION_ALERT_MIN_REPEATS_ALONE = PRESCRIPTION_ALERT_MIN_REPEATS_ALONE;
export const ADMIN_PRESCRIPTION_GOOD_ENOUGH = PRESCRIPTION_GOOD_ENOUGH;
export const ADMIN_PRESCRIPTION_MIN_CHANGE = PRESCRIPTION_MIN_CHANGE;
export const ADMIN_PRESCRIPTION_GAP_MIN_HISTORY_DAYS = PRESCRIPTION_GAP_MIN_HISTORY_DAYS;
export const ADMIN_PRESCRIPTION_GAP_MIN_STRONG_DAYS = PRESCRIPTION_GAP_MIN_STRONG_DAYS;
export const ADMIN_PRESCRIPTION_GAP_MAX_TARGET_DAYS = PRESCRIPTION_GAP_MAX_TARGET_DAYS;
export const ADMIN_PRESCRIPTION_SCORE_FLOOR = PRESCRIPTION_SCORE_FLOOR;

// ── 대시보드 일별 활성 유저·지급 포인트 기간 보기 (7·30·100·365일) ──────────
// 7·30일은 날마다 막대, 100일은 날마다 선, 365일은 주 단위로 묶은 선.
// 주 묶음은 오늘에서 거꾸로 7일씩 끊는다(마지막 묶음이 늘 오늘로 끝난다). 맨 앞 묶음은 7일보다 짧을 수 있다.
// 활성 유저는 그 주 하루 평균(같은 회원을 여러 날 세지 않도록 합하지 않는다), 포인트는 그 주 합계.
export const ADMIN_SERIES_RANGES = [7, 30, 100, 365];

export function buildAdminDailySeriesView(rows = [], days = 7) {
    const safeRows = (Array.isArray(rows) ? rows : [])
        .filter((row) => row && typeof row.date === 'string')
        .slice()
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const weekly = Number(days) >= 365;
    const chartType = Number(days) >= 100 ? 'line' : 'bar';

    if (!weekly) {
        return {
            chartType,
            unit: 'day',
            activeLabel: '활성 유저',
            pointsLabel: '지급 포인트',
            labels: safeRows.map((row) => row.date.slice(5)),
            active: safeRows.map((row) => Number(row.active) || 0),
            points: safeRows.map((row) => Number(row.points) || 0),
        };
    }

    const buckets = [];
    for (let end = safeRows.length; end > 0; end -= 7) {
        buckets.unshift(safeRows.slice(Math.max(0, end - 7), end));
    }
    return {
        chartType,
        unit: 'week',
        activeLabel: '활성 유저 (주 평균/일)',
        pointsLabel: '지급 포인트 (주 합계)',
        labels: buckets.map((bucket) => bucket[0].date.slice(5)),
        active: buckets.map((bucket) => {
            const sum = bucket.reduce((total, row) => total + (Number(row.active) || 0), 0);
            return Math.round((sum / bucket.length) * 10) / 10;
        }),
        points: buckets.map((bucket) => bucket.reduce((total, row) => total + (Number(row.points) || 0), 0)),
    };
}

/**
 * 휴대폰에서 표를 카드로 그릴 때(.m-stack) 칸마다 머리글 이름을 data-label 로 단다
 * (2026-12-09 대표: 관제탑 모바일). 화면은 CSS 가 `td::before { content: attr(data-label) }` 로 그린다.
 * 렌더러는 손대지 않고, tbody 가 바뀔 때마다 이것만 다시 부른다.
 * 여러 칸을 합친 줄(불러오는 중·없음 안내)은 이름표를 달지 않는다. 정렬 표시(↕)는 뺀다.
 */
export function labelStackedTable(table) {
    const head = table?.tHead?.rows?.[0];
    if (!head) return;
    const labels = Array.from(head.cells, (th) => String(th.textContent || '').replace(/↕/g, '').trim());
    Array.from(table.tBodies || []).forEach((body) => {
        Array.from(body.rows || []).forEach((row) => {
            let column = 0;
            Array.from(row.cells || []).forEach((cell) => {
                const span = Number(cell.colSpan) || 1;
                if (span === 1 && labels[column]) cell.dataset.label = labels[column];
                column += span;
            });
        });
    });
}
