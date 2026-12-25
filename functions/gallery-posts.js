"use strict";

const { DAILY_POINT_CAPS, isAllowedUserMediaUrl } = require("./points-utils");
// 해빛 배지: 글쓴이의 대표 배지를 갤러리 글의 "배지 칸"(userBadge)에 서버가 넣는다(이름에는 넣지 않는다).
const { resolveDisplayBadgeEmoji } = require("./global-rewards");
// 자동 번역(해외 3단계 E5-2): 글을 다시 만들 때 원문이 그대로인 칸의 번역만 남긴다.
const { pruneGalleryTranslations } = require("./gallery-translation");
const { cleanPublicName } = require("./public-name");
const { pickPublicDietV2Fields } = require("./diet-checks");

// 3: 수면 분석·감사 일기를 싣기 시작했다(2026-10-15). js/app-core.js 의
// GALLERY_PERSISTED_POST_SCHEMA_VERSION 과 같은 값이어야 한다.
const GALLERY_POST_SCHEMA_VERSION = 3;
const GALLERY_POSTS_COLLECTION = "gallery_posts";
const SHARE_SETTING_KEYS = Object.freeze([
    "hideIdentity",
    "hideDate",
    "hideDiet",
    "hideExercise",
    "hidePoints",
    "hideMind",
]);
const { DIET_SLOTS } = require("./diet-slots");
const DIET_ANALYSIS_GRADES = Object.freeze(["A", "B", "C", "D", "F"]);
const DIET_FOOD_CATEGORIES = Object.freeze(["natural", "processed", "ultraprocessed"]);
const DIET_ANALYSIS_SCORE_KEYS = Object.freeze(["vitamins", "minerals", "fiber", "antioxidants"]);
const MAX_DIET_ANALYSIS_FOODS = 16;
const REACTION_TYPES = Object.freeze(["heart", "fire", "clap"]);
// 갤러리 「런비커스만」(2026-11-22 대표). 글쓴이가 런비커스 앱(partnerCover)이거나 런비커스 모임 회원이면
// 글에 community: "runbickers" 를 적는다. 병원은 하지 않는다 — 누가 어느 병원 환자인지가 드러난다(대표 선택 1번).
// 이미 있는 글은 일부러 채우지 않는다(대표: 아직 사용자가 없다). 글이 다시 만들어질 때 붙는다.
const GALLERY_COMMUNITY_RUNBICKERS = "runbickers";
const RUNBICKERS_GROUP_ID = "exercise-runbickers";

function resolveGalleryCommunity(owner = null, runbickersMember = null) {
    const cover = owner?.partnerCover;
    if (cover && cover.id === GALLERY_COMMUNITY_RUNBICKERS && cover.status === "active") return GALLERY_COMMUNITY_RUNBICKERS;
    if (runbickersMember && runbickersMember.active !== false) return GALLERY_COMMUNITY_RUNBICKERS;
    return "";
}
const MAX_MEDIA_ITEMS_PER_KIND = 12;

function getDocumentData(value) {
    if (!value || typeof value !== "object") return null;
    if (value.exists === false) return null;
    if (typeof value.data === "function") return value.data() || null;
    return value;
}

function normalizeString(value, maxLength = 256) {
    if (typeof value !== "string") return "";
    return value.trim().slice(0, maxLength);
}

function normalizeShareSettings(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const settings = {};

    for (const key of SHARE_SETTING_KEYS) {
        settings[key] = source[key] === true;
    }

    // Older daily logs used hideMindText before the single mind-sharing switch.
    if (!("hideMind" in source) && source.hideMindText === true) {
        settings.hideMind = true;
    }

    return settings;
}

function normalizePointValue(value, cap) {
    const point = Number(value);
    if (!Number.isFinite(point) || point <= 0) return 0;
    return Math.min(Math.floor(point), cap);
}

function normalizeAwardedPoints(raw, settings = normalizeShareSettings()) {
    const source = raw && typeof raw === "object" ? raw : {};
    return {
        dietPoints: settings.hideDiet
            ? 0
            : normalizePointValue(source.dietPoints, DAILY_POINT_CAPS.dietPoints),
        exercisePoints: settings.hideExercise
            ? 0
            : normalizePointValue(source.exercisePoints, DAILY_POINT_CAPS.exercisePoints),
        mindPoints: settings.hideMind
            ? 0
            : normalizePointValue(source.mindPoints, DAILY_POINT_CAPS.mindPoints),
    };
}

function normalizeMediaUrl(value, ownerId, expectedFolder, allowedStorageBuckets = null) {
    const candidate = normalizeString(value, 4096);
    return candidate && isAllowedUserMediaUrl(
        candidate,
        ownerId,
        expectedFolder,
        allowedStorageBuckets
    ) ? candidate : "";
}

function normalizeDiet(raw, ownerId, allowedStorageBuckets = null) {
    if (!raw || typeof raw !== "object") return null;
    const diet = {};

    for (const slot of DIET_SLOTS) {
        const originalUrl = normalizeMediaUrl(raw[`${slot}Url`], ownerId, "diet_images", allowedStorageBuckets);
        if (!originalUrl) continue;

        diet[`${slot}Url`] = originalUrl;
        const thumbUrl = normalizeMediaUrl(raw[`${slot}ThumbUrl`], ownerId, "diet_images_thumbnails", allowedStorageBuckets);
        if (thumbUrl) diet[`${slot}ThumbUrl`] = thumbUrl;
    }

    return Object.keys(diet).length > 0 ? diet : null;
}

function normalizePercent(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return null;
    return Math.max(0, Math.min(100, Math.round(numeric)));
}

function normalizeDietAnalysisEntry(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

    // 2판(체크 5개, 2026-11-20). 체크·등급은 저장된 값을 믿지 않고 다시 계산한다.
    // 간식·음료는 등급이 없으니 아래 예전 규칙(등급 필수)으로 가면 빠져 버린다.
    if (Number(raw.version) === 2) return pickPublicDietV2Fields(raw);

    const grade = normalizeString(raw.grade, 2).toUpperCase();
    if (!DIET_ANALYSIS_GRADES.includes(grade)) return null;

    const result = { grade };
    const foods = [];
    const rawFoods = Array.isArray(raw.foods) ? raw.foods : [];
    for (const food of rawFoods) {
        if (foods.length >= MAX_DIET_ANALYSIS_FOODS) break;
        if (!food || typeof food !== "object" || Array.isArray(food)) continue;
        const name = normalizeString(food.name, 80);
        const category = normalizeString(food.category, 32);
        if (!name || !DIET_FOOD_CATEGORIES.includes(category)) continue;
        foods.push({ name, category });
    }
    if (foods.length > 0) result.foods = foods;

    if (raw.scores && typeof raw.scores === "object" && !Array.isArray(raw.scores)) {
        const scores = {};
        for (const key of DIET_ANALYSIS_SCORE_KEYS) {
            const value = normalizePercent(raw.scores[key]);
            if (value !== null) scores[key] = value;
        }
        if (Object.keys(scores).length > 0) result.scores = scores;
    }

    const naturalRatio = normalizePercent(raw.naturalRatio);
    if (naturalRatio !== null) result.naturalRatio = naturalRatio;

    const summary = normalizeString(raw.summary, 280);
    const insulinComment = normalizeString(raw.insulinComment, 500);
    const suggestion = normalizeString(raw.suggestion, 500);
    if (summary) result.summary = summary;
    if (insulinComment) result.insulinComment = insulinComment;
    if (suggestion) result.suggestion = suggestion;

    return result;
}

/**
 * Rebuilds the public AI payload from display-only fields. Analysis is shared
 * only for a meal whose owner-validated image is present in the same post.
 */
function normalizeDietAnalysis(raw, diet) {
    if (!raw || typeof raw !== "object" || !diet) return null;
    const result = {};

    for (const slot of DIET_SLOTS) {
        if (!diet[`${slot}Url`]) continue;
        const analysis = normalizeDietAnalysisEntry(raw[slot]);
        if (analysis) result[slot] = analysis;
    }

    return Object.keys(result).length > 0 ? result : null;
}

function normalizeMediaId(value, fallback) {
    const candidate = normalizeString(value, 128);
    if (candidate && /^[A-Za-z0-9_-]+$/.test(candidate)) return candidate;
    return fallback;
}

// 갤러리가 운동 분석을 보여줄 수 있게 함께 내보낸다.
// 식단(normalizeDietAnalysis)은 이미 내보내는데 운동만 빠져 있었다. 그래서 화면의
// '분석 확인' 버튼 코드가 있어도 운동 사진에는 영영 뜨지 않았다.
// 화면이 실제로 쓰는 것만 추린다 — 원문을 통째로 실어 보내지 않는다.
const EXERCISE_INTENSITY_WORDS = ["저강도", "중강도", "고강도", "초고강도"];

function normalizeExerciseAnalysisEntry(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    // 운동이 아니라고 판정된 것은 갤러리에 내보내지 않는다. 남들에게 보일 자리다.
    if (raw.isExercise === false) return null;

    const intensity = normalizeString(raw.intensity, 8);
    if (!EXERCISE_INTENSITY_WORDS.includes(intensity)) return null;

    const entry = { intensity };
    const exerciseType = normalizeString(raw.exerciseType, 40);
    if (exerciseType) entry.exerciseType = exerciseType;
    const timeAnalysis = normalizeString(raw.timeAnalysis, 200);
    if (timeAnalysis) entry.timeAnalysis = timeAnalysis;
    const feedback = normalizeString(raw.feedback, 500);
    if (feedback) entry.feedback = feedback;
    const formTip = normalizeString(raw.formTip, 300);
    if (formTip) entry.formTip = formTip;

    const weighted = Number(raw.weightedMinutes);
    if (Number.isFinite(weighted) && weighted > 0) entry.weightedMinutes = Math.min(1440, Math.round(weighted));

    return entry;
}

function normalizeExerciseList(rawItems, {
    ownerId,
    kind,
    originalKey,
    thumbKey,
    originalFolder,
    thumbFolder,
    allowedStorageBuckets = null,
} = {}) {
    const items = Array.isArray(rawItems) ? rawItems : [];
    const result = [];
    const seenUrls = new Set();

    for (let index = 0; index < items.length && result.length < MAX_MEDIA_ITEMS_PER_KIND; index += 1) {
        const source = items[index];
        if (!source || typeof source !== "object") continue;

        const originalUrl = normalizeMediaUrl(source[originalKey], ownerId, originalFolder, allowedStorageBuckets);
        if (!originalUrl || seenUrls.has(originalUrl)) continue;

        const item = {
            mediaId: normalizeMediaId(source.mediaId, `${kind}-${index + 1}`),
            [originalKey]: originalUrl,
        };
        const thumbUrl = normalizeMediaUrl(source[thumbKey], ownerId, thumbFolder, allowedStorageBuckets);
        if (thumbUrl) item[thumbKey] = thumbUrl;

        const analysis = normalizeExerciseAnalysisEntry(source.aiAnalysis);
        if (analysis) item.aiAnalysis = analysis;

        seenUrls.add(originalUrl);
        result.push(item);
    }

    return result;
}

function appendLegacyExerciseItem(items, source, {
    ownerId,
    mediaId,
    originalKey,
    thumbKey,
    originalFolder,
    thumbFolder,
    allowedStorageBuckets = null,
} = {}) {
    const originalUrl = normalizeMediaUrl(source?.[originalKey], ownerId, originalFolder, allowedStorageBuckets);
    if (!originalUrl || items.some((item) => item[originalKey] === originalUrl)) return items;

    const legacy = { mediaId, [originalKey]: originalUrl };
    const thumbUrl = normalizeMediaUrl(source?.[thumbKey], ownerId, thumbFolder, allowedStorageBuckets);
    if (thumbUrl) legacy[thumbKey] = thumbUrl;
    return [legacy, ...items].slice(0, MAX_MEDIA_ITEMS_PER_KIND);
}

function normalizeExercise(raw, ownerId, allowedStorageBuckets = null) {
    if (!raw || typeof raw !== "object") return null;

    let cardioList = normalizeExerciseList(raw.cardioList, {
        ownerId,
        kind: "cardio",
        originalKey: "imageUrl",
        thumbKey: "imageThumbUrl",
        originalFolder: "exercise_images",
        thumbFolder: "exercise_images_thumbnails",
        allowedStorageBuckets,
    });
    cardioList = appendLegacyExerciseItem(cardioList, raw, {
        ownerId,
        mediaId: "cardio-legacy",
        originalKey: "cardioImageUrl",
        thumbKey: "cardioImageThumbUrl",
        originalFolder: "exercise_images",
        thumbFolder: "exercise_images_thumbnails",
        allowedStorageBuckets,
    }).map((item) => {
        if (!("cardioImageUrl" in item)) return item;
        const normalized = {
            mediaId: item.mediaId,
            imageUrl: item.cardioImageUrl,
        };
        if (item.cardioImageThumbUrl) normalized.imageThumbUrl = item.cardioImageThumbUrl;
        return normalized;
    });

    let strengthList = normalizeExerciseList(raw.strengthList, {
        ownerId,
        kind: "strength",
        originalKey: "videoUrl",
        thumbKey: "videoThumbUrl",
        originalFolder: "exercise_videos",
        thumbFolder: "exercise_videos_thumbnails",
        allowedStorageBuckets,
    });
    strengthList = appendLegacyExerciseItem(strengthList, raw, {
        ownerId,
        mediaId: "strength-legacy",
        originalKey: "strengthVideoUrl",
        thumbKey: "strengthVideoThumbUrl",
        originalFolder: "exercise_videos",
        thumbFolder: "exercise_videos_thumbnails",
        allowedStorageBuckets,
    }).map((item) => {
        if (!("strengthVideoUrl" in item)) return item;
        const normalized = {
            mediaId: item.mediaId,
            videoUrl: item.strengthVideoUrl,
        };
        if (item.strengthVideoThumbUrl) normalized.videoThumbUrl = item.strengthVideoThumbUrl;
        return normalized;
    });

    const exercise = {};
    if (cardioList.length > 0) exercise.cardioList = cardioList;
    if (strengthList.length > 0) exercise.strengthList = strengthList;
    const healthSessions = normalizeHealthSessions(raw.healthSessions);
    if (healthSessions.length > 0) exercise.healthSessions = healthSessions;
    return Object.keys(exercise).length > 0 ? exercise : null;
}

// 워치·폰이 잰 운동·수면 (2026-11-27 대표: 캡처 없이 갤러리에도). 사진 대신
// 이 숫자로 카드를 그린다(js/health-cards.js). 숫자만 옮기고 범위를 벗어나면 버린다.
const MAX_GALLERY_HEALTH_SESSIONS = 4;

function boundedNumber(value, min, max) {
    const n = Number(value);
    return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

function normalizeHealthSessions(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 12).map((item) => {
        if (!item || typeof item !== "object") return null;
        const start = boundedNumber(item.startEpochMillis, 1, 8.64e15);
        const end = boundedNumber(item.endEpochMillis, 1, 8.64e15);
        const minutes = boundedNumber(item.minutes, 1, 600);
        if (start === null || end === null || end <= start || minutes === null) return null;
        const type = normalizeString(item.type, 40);
        const session = {
            type: /^[a-z_]+$/.test(type) ? type : "other",
            label: normalizeString(item.label, 20),
            startEpochMillis: start,
            endEpochMillis: end,
            minutes: Math.round(minutes),
            providerLabel: normalizeString(item.providerLabel, 40),
        };
        const kcal = boundedNumber(item.kcal, 1, 5000);
        const distanceKm = boundedNumber(item.distanceKm, 0.01, 300);
        if (kcal !== null) session.kcal = Math.round(kcal);
        if (distanceKm !== null) session.distanceKm = Math.round(distanceKm * 10) / 10;
        Object.assign(session, normalizeWorkoutDetail(item));
        // 워치 기록 AI 분석 (2026-11-27) — 사진 운동 분석과 같은 모양·같은 거르기
        const analysis = normalizeExerciseAnalysisEntry(item.aiAnalysis);
        if (analysis) session.aiAnalysis = analysis;
        return session;
    }).filter(Boolean).slice(0, MAX_GALLERY_HEALTH_SESSIONS);
}

// 1.0.16 동선 [x, y, …](0~1000, 위도·경도 아님) · 분당 심박 · 1km 페이스(초).
function normalizeIntSeries(raw, maxLength, min, max) {
    if (!Array.isArray(raw)) return null;
    const out = raw.slice(0, maxLength).map(Number);
    if (!out.every((n) => Number.isInteger(n) && (n === 0 || (n >= min && n <= max)))) return null;
    return out.some((n) => n > 0) ? out : null;
}

function normalizeWorkoutDetail(item) {
    const detail = {};
    const route = Array.isArray(item.route) ? item.route.slice(0, 300).map(Number) : [];
    if (route.length >= 4 && route.length % 2 === 0
        && route.every((n) => Number.isInteger(n) && n >= 0 && n <= 1000)) {
        detail.route = route;
    }
    const hr = normalizeIntSeries(item.hr, 120, 30, 230);
    if (hr) {
        const beats = hr.filter((n) => n > 0);
        detail.hr = hr;
        detail.hrAvg = Math.round(beats.reduce((a, b) => a + b, 0) / beats.length);
        detail.hrMax = Math.max(...beats);
    }
    const pace = normalizeIntSeries(item.pace, 120, 120, 1800);
    if (pace) detail.pace = pace;
    return detail;
}

/** 칸에 적힌 수면 시간이 그 밤의 기기 값 그대로일 때만 — 회원이 고친 시간이면 싣지 않는다. */
function normalizeSleepSync(raw, sleepHours) {
    if (!raw || typeof raw !== "object" || raw.source !== "health_connect") return null;
    const hours = boundedNumber(raw.sleepHours, 0.1, 24);
    if (hours === null || Number(sleepHours) !== hours) return null;
    const start = boundedNumber(raw.startEpochMillis, 1, 8.64e15);
    const end = boundedNumber(raw.endEpochMillis, 1, 8.64e15);
    const asleep = boundedNumber(raw.asleepMinutes, 1, 1440);
    if (start === null || end === null || end <= start || asleep === null) return null;
    const minutes = (key) => Math.round(boundedNumber(raw[key], 0, 1440) || 0);
    return {
        source: "health_connect",
        providerLabel: normalizeString(raw.providerLabel, 40),
        wakeDate: normalizeString(raw.wakeDate, 10),
        startEpochMillis: start,
        endEpochMillis: end,
        sleepHours: hours,
        asleepMinutes: Math.round(asleep),
        inBedMinutes: minutes("inBedMinutes"),
        deepMinutes: minutes("deepMinutes"),
        remMinutes: minutes("remMinutes"),
        lightMinutes: minutes("lightMinutes"),
        awakeMinutes: minutes("awakeMinutes"),
        hasStages: raw.hasStages === true,
        // 밤근무 날처럼 떨어진 잠 덩어리를 더한 수 (2026-12-13). 2 이상일 때만 싣는다.
        ...(boundedNumber(raw.pieces, 2, 12) !== null ? { pieces: Math.round(raw.pieces) } : {}),
        ...normalizeSleepStages(raw.stages),
    };
}

// 시간축 수면 그래프 조각 [시작 분, 길이 분, 코드, …] (js/health-connect-activity.js buildNight).
function normalizeSleepStages(raw) {
    if (!Array.isArray(raw) || raw.length < 3) return {};
    const flat = [];
    for (let i = 0; i + 2 < raw.length && flat.length < 360; i += 3) {
        const from = Number(raw[i]);
        const length = Number(raw[i + 1]);
        const code = Number(raw[i + 2]);
        if (![from, length, code].every(Number.isInteger)) continue;
        if (from < 0 || from > 1440 || length <= 0 || length > 1440 || code < 0 || code > 4) continue;
        flat.push(from, length, code);
    }
    return flat.length ? { stages: flat } : {};
}

const SLEEP_ANALYSIS_GRADES = ["A", "B", "C", "D", "F"];
const GRATITUDE_MAX_LENGTH = 500;

// 감사 일기를 갤러리에 싣는 날짜 (2026-10-15 대표 결정 "안전하게 B로 가자").
//
//   ~ 07-10  : 갤러리가 daily_logs 를 직접 읽던 때라 실제로 공개돼 있었다 → 싣는다
//   07-11 ~  : 갤러리용 사본이 감사 일기를 '비공개 일기' 로 정해 뺐다. 회원은
//              공개되지 않는다는 상태에서 썼다 → 싣지 않는다
//   ~ 이후   : 입력칸 아래 "갤러리에 함께 공개돼요" 안내가 나간 날부터 → 싣는다
//
// GRATITUDE_PUBLIC_FROM 은 운영에 안내(v511)가 나간 날이어야 한다. 운영 배포가
// 늦어지면 이 날짜도 함께 늦춘다 — 안내 없이 쓴 날이 공개되면 안 된다.
const GRATITUDE_PRIVATE_FROM = "2026-07-11";
const GRATITUDE_PUBLIC_FROM = "2026-10-16";

// 영어 앱 감사 일기는 영어 앱에 갤러리 탭과 "갤러리에 함께 공개돼요" 안내가 **운영에 나간 날부터** 쓴 것만 싣는다
// (2026-10-21 대표, 한국어 GRATITUDE_PUBLIC_FROM 과 같은 규칙). 비어 있으면 아직 싣지 않는다.
// 운영 배포하는 날로 정하고 functions 와 hosting 을 같은 날 올린다 — 안내보다 앞서면 안 된다.
const GRATITUDE_EN_PUBLIC_FROM = "2026-10-21";

function isEnglishGratitudeShareableOn(logDate) {
    const date = typeof logDate === "string" ? logDate.trim() : "";
    return !!GRATITUDE_EN_PUBLIC_FROM && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= GRATITUDE_EN_PUBLIC_FROM;
}

function isGratitudeShareableOn(logDate) {
    const date = typeof logDate === "string" ? logDate.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    return date < GRATITUDE_PRIVATE_FROM || date >= GRATITUDE_PUBLIC_FROM;
}

/**
 * 갤러리에 내보낼 수면 분석. 화면(js/diet-analysis.js renderSleepMindAnalysisResult)이
 * 읽는 것 중 등급·요약·수면 시간·수면 질만 추린다.
 *
 * 2026-09-17 에 실었다가 2026-09-18 에 뺐고(대표: "수면 분석은 AI 분석 확인을 빼는 게
 * 낫겠는데?"), 2026-10-15 에 다시 싣는다(대표: "수면 등급 보여주는 게 뭐 걸릴 게
 * 있나?"). 식단은 처음부터 AI 등급을 공개해 왔고, 수면 캡처 자체가 이미 공개라
 * 등급을 더해 새로 드러나는 것은 거의 없다. 숨기고 싶은 회원은 공유 설정의
 * '마음' 을 끈다(hideMind — 이 칸 전체가 빠진다).
 *
 * **emotionTone·stressLevel·feedback 은 여전히 뺀다.** 감정 상태나 건강 조언 같은
 * AI 판단은 등급과 결이 다르다. 필요하면 여기에 더하면 된다.
 */
function normalizeSleepAnalysisEntry(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;

    const grade = normalizeString(raw.grade, 2).toUpperCase();
    const summary = normalizeString(raw.summary, 200);
    if (!SLEEP_ANALYSIS_GRADES.includes(grade) && !summary) return null;

    const result = {};
    // 화면이 종류로 분기한다. 없으면 식단 분석으로 잘못 읽힌다.
    result.type = normalizeString(raw.type, 8) === "mind" ? "mind" : "sleep";
    if (SLEEP_ANALYSIS_GRADES.includes(grade)) result.grade = grade;
    if (summary) result.summary = summary;

    const rawDetails = raw.details;
    if (rawDetails && typeof rawDetails === "object" && !Array.isArray(rawDetails)) {
        const details = {};
        const duration = normalizeString(rawDetails.sleepDuration, 40);
        const quality = normalizeString(rawDetails.sleepQuality, 60);
        if (duration) details.sleepDuration = duration;
        if (quality) details.sleepQuality = quality;
        if (Object.keys(details).length > 0) result.details = details;
    }
    return result;
}

/**
 * 갤러리에 나가는 마음 칸: 수면 캡처와 그 분석, 명상 여부, 감사 일기.
 *
 * 감사 일기는 3월부터 7월 10일까지 갤러리에 보였다(그때는 갤러리가 daily_logs 를
 * 직접 읽었다). 7월 11일 gallery_posts 로 옮기면서 이 칸이 빠져, 그 뒤로는
 * 아무에게도 보이지 않았다 — 일부러 뺀 흔적은 없다. 2026-10-15 에 되돌린다
 * (대표: "공개를 감안하고 작성하는 것 아닐까? 비밀 일기가 아니잖아?").
 * 저장 쪽(js/app-core.js)은 그동안에도 hideMind 면 감사 일기를 비워 저장해 왔다.
 */
function normalizeSleepAndMind(raw, ownerId, allowedStorageBuckets = null, logDate = "", gratitudeLocale = "") {
    if (!raw || typeof raw !== "object") return null;

    const sleepImageUrl = normalizeMediaUrl(raw.sleepImageUrl, ownerId, "sleep_images", allowedStorageBuckets);
    const meditationDone = raw.meditationDone === true;
    // 영어 앱에서 쓴 감사 일기는 공개 안내가 나간 날부터만 싣는다(위 GRATITUDE_EN_PUBLIC_FROM).
    // 그 전에는 영어 앱에 갤러리 탭이 없어 공개된다는 사실을 알릴 자리가 없었다(2026-10-15).
    const gratitudeAllowed = gratitudeLocale === "en"
        ? isEnglishGratitudeShareableOn(logDate)
        : isGratitudeShareableOn(logDate);
    const gratitude = gratitudeAllowed
        ? normalizeString(raw.gratitude, GRATITUDE_MAX_LENGTH)
        : "";
    const sleepSync = normalizeSleepSync(raw.sleepSync, raw.sleepHours);
    if (!sleepImageUrl && !meditationDone && !gratitude && !sleepSync) return null;

    const result = { meditationDone };
    if (sleepSync) {
        result.sleepSync = sleepSync;
        // 수면 캡처 없이 워치 수면만 있는 날 — 워치 기록 분석을 함께 싣는다(2026-11-27).
        if (!sleepImageUrl && raw.sleepAnalysis?.source === "health_connect") {
            const analysis = normalizeSleepAnalysisEntry(raw.sleepAnalysis);
            if (analysis) result.sleepAnalysis = analysis;
        }
    }
    if (sleepImageUrl) {
        result.sleepImageUrl = sleepImageUrl;
        const thumbUrl = normalizeMediaUrl(raw.sleepImageThumbUrl, ownerId, "sleep_images_thumbnails", allowedStorageBuckets);
        if (thumbUrl) result.sleepImageThumbUrl = thumbUrl;
        // 사진이 나가는 경우에만 분석을 함께 보낸다. 사진 없이 분석만 있으면
        // 걸어 둘 자리가 없다.
        const analysis = normalizeSleepAnalysisEntry(raw.sleepAnalysis);
        if (analysis) result.sleepAnalysis = analysis;
    }
    if (gratitude) result.gratitude = gratitude;
    return result;
}

function normalizeComment(comment) {
    if (!comment || typeof comment !== "object") return null;
    const userId = normalizeString(comment.userId, 128);
    const userName = normalizeString(cleanPublicName(comment.userName), 80);
    const text = normalizeString(comment.text, 200);
    if (!userId || !text) return null;

    const normalized = { userId, userName, text };
    const userBadge = normalizeString(comment.userBadge, 8);
    if (userBadge) normalized.userBadge = userBadge;
    const id = normalizeString(comment.id, 128);
    if (id && /^[A-Za-z0-9_-]+$/.test(id)) normalized.id = id;
    if (comment.timestamp !== undefined && comment.timestamp !== null) {
        normalized.timestamp = comment.timestamp;
    }
    return normalized;
}

function normalizeStringArray(value) {
    if (!Array.isArray(value)) return [];
    return Array.from(new Set(value
        .map((entry) => normalizeString(entry, 128))
        .filter(Boolean)));
}

/**
 * Engagement is copied exclusively from the existing gallery post. It is
 * intentionally never accepted from a daily log, keeping the private source
 * and the signed-in social document as separate trust domains.
 */
function preserveGalleryEngagement(existingPost) {
    const source = getDocumentData(existingPost);
    if (!source) return {};
    const preserved = {};

    if (Array.isArray(source.comments)) {
        preserved.comments = source.comments.map(normalizeComment).filter(Boolean);
    }

    if (source.reactions && typeof source.reactions === "object") {
        preserved.reactions = {};
        for (const type of REACTION_TYPES) {
            preserved.reactions[type] = normalizeStringArray(source.reactions[type]);
        }
    }

    if (Array.isArray(source.reactionPointAwardedUserIds)) {
        preserved.reactionPointAwardedUserIds = normalizeStringArray(
            source.reactionPointAwardedUserIds
        );
    }

    return preserved;
}

function isValidDateString(value) {
    const candidate = normalizeString(value, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return false;
    const parsed = new Date(`${candidate}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime())
        && parsed.toISOString().slice(0, 10) === candidate;
}

function getGalleryProjectionFingerprint(log = null) {
    if (!log) return "deleted";
    return JSON.stringify({
        userId: log.userId || "",
        userName: log.userName || "",
        date: log.date || "",
        timestamp: log.timestamp || null,
        awardedPoints: log.awardedPoints || null,
        shareSettings: log.shareSettings || null,
        diet: log.diet || null,
        dietAnalysis: log.dietAnalysis || null,
        exercise: log.exercise || null,
        sleepAndMind: log.sleepAndMind || null,
        gratitudeLocale: log.gratitudeLocale || "",
    });
}

/**
 * Builds an allowlist-only gallery document from a private daily log.
 * Returning null means there is no shareable media or meditation completion.
 */
function buildGalleryPostFromDailyLog({
    logId,
    dailyLog,
    existingPost = null,
    updatedAt,
    allowedStorageBuckets = null,
    userBadge = "",
    community = "",
} = {}) {
    const source = getDocumentData(dailyLog);
    const resolvedLogId = normalizeString(logId || dailyLog?.id, 256);
    const ownerId = normalizeString(source?.userId, 128);
    if (!source || !resolvedLogId || !ownerId) return null;

    const shareSettings = normalizeShareSettings(source.shareSettings);
    const diet = shareSettings.hideDiet ? null : normalizeDiet(source.diet, ownerId, allowedStorageBuckets);
    const dietAnalysis = shareSettings.hideDiet ? null : normalizeDietAnalysis(source.dietAnalysis, diet);
    const exercise = shareSettings.hideExercise ? null : normalizeExercise(source.exercise, ownerId, allowedStorageBuckets);
    const sleepAndMind = shareSettings.hideMind
        ? null
        : normalizeSleepAndMind(source.sleepAndMind, ownerId, allowedStorageBuckets, source.date, source.gratitudeLocale);

    if (!diet && !exercise && !sleepAndMind) return null;

    const post = {
        schemaVersion: GALLERY_POST_SCHEMA_VERSION,
        sourceLogId: resolvedLogId,
        userId: ownerId,
        userName: shareSettings.hideIdentity
            ? ""
            : normalizeString(cleanPublicName(source.userName), 80),
        shareSettings,
    };
    // 원본(daily_logs)에 회원이 넣은 값은 쓰지 않는다. 투영하는 쪽이 사용자 문서에서 읽어 넘긴다.
    const badge = normalizeString(userBadge, 8);
    if (!shareSettings.hideIdentity && post.userName && badge) post.userBadge = badge;
    if (community === GALLERY_COMMUNITY_RUNBICKERS) post.community = community;

    if (!shareSettings.hideDate) {
        if (isValidDateString(source.date)) post.date = source.date.trim();
        if (source.timestamp !== undefined && source.timestamp !== null) {
            post.timestamp = source.timestamp;
        }
    }
    if (updatedAt !== undefined && updatedAt !== null) post.updatedAt = updatedAt;
    if (!shareSettings.hidePoints) {
        post.awardedPoints = normalizeAwardedPoints(source.awardedPoints, shareSettings);
    }
    if (diet) post.diet = diet;
    if (dietAnalysis) post.dietAnalysis = dietAnalysis;
    if (exercise) post.exercise = exercise;
    if (sleepAndMind) post.sleepAndMind = sleepAndMind;

    const rebuilt = {
        ...post,
        ...preserveGalleryEngagement(existingPost),
    };
    // 번역은 원문이 남아 있고 그대로인 칸만 따라간다. 숨긴 칸·지운 댓글의 번역이 문서에 남아 읽히면 안 된다.
    const translations = pruneGalleryTranslations(getDocumentData(existingPost)?.translations, rebuilt);
    if (translations) rebuilt.translations = translations;
    return rebuilt;
}

function getGalleryPostReference(db, logId) {
    if (typeof db?.doc === "function") {
        return db.doc(`${GALLERY_POSTS_COLLECTION}/${logId}`);
    }
    if (typeof db?.collection === "function") {
        return db.collection(GALLERY_POSTS_COLLECTION).doc(logId);
    }
    return null;
}

function getDailyLogReference(db, logId) {
    if (typeof db?.doc === "function") {
        return db.doc(`daily_logs/${logId}`);
    }
    if (typeof db?.collection === "function") {
        return db.collection("daily_logs").doc(logId);
    }
    return null;
}

function resolveServerTimestamp(FieldValue) {
    if (typeof FieldValue?.serverTimestamp !== "function") {
        throw new TypeError("FieldValue.serverTimestamp is required");
    }
    return FieldValue.serverTimestamp();
}

async function readExistingPost(reference, transaction = null) {
    if (transaction && typeof transaction.get === "function") {
        return transaction.get(reference);
    }
    if (typeof reference.get === "function") return reference.get();
    return null;
}

async function writePost(reference, payload, transaction = null) {
    if (transaction && typeof transaction.set === "function") {
        transaction.set(reference, payload);
        return;
    }
    if (typeof reference.set !== "function") {
        throw new TypeError("The gallery post reference cannot be written");
    }
    // No merge: allowlist reconstruction must remove stale private fields.
    await reference.set(payload);
}

async function deletePost(reference, transaction = null) {
    if (transaction && typeof transaction.delete === "function") {
        transaction.delete(reference);
        return;
    }
    if (typeof reference.delete !== "function") {
        throw new TypeError("The gallery post reference cannot be deleted");
    }
    await reference.delete();
}

// 회원 공개 설정(2026-11-18 대표: "한번 설정했으면 이전과 이후 본인 데이터에 모두 적용, 바꿀 때까지 유지").
// 회원 문서 settings.shareSettings 가 있으면 그날 기록의 shareSettings 보다 먼저 쓴다.
// 다만 갤러리에서 글 하나를 「공유 취소」 한 기록(식단·운동·마음 모두 숨김)은 그 글의 선택을 지킨다 —
// 그러지 않으면 계정 설정이 내린 글을 다시 올린다.
function resolveEffectiveShareSettings(logSettings, accountSettings) {
    if (!accountSettings || typeof accountSettings !== "object") return logSettings;
    const log = normalizeShareSettings(logSettings);
    if (log.hideDiet && log.hideExercise && log.hideMind) return logSettings;
    const base = logSettings && typeof logSettings === "object" ? { ...logSettings } : {};
    for (const key of SHARE_SETTING_KEYS) base[key] = accountSettings[key] === true;
    return base;
}

// 글쓴이 회원 문서(대표 배지·공개 설정). 못 읽으면 배지 없이, 그날 기록의 공개 설정으로 투영한다.
// 트랜잭션 밖에서 읽는다 — 기록을 저장할 때 포인트 지급(awardPoints)이 같은 사용자 문서를 쓰므로,
// 트랜잭션에 묶으면 서로 기다린다. 배지는 보여 주기용이라 몇 초 늦어도 괜찮고, 바꿀 때는 setDisplayBadge 가 맞춘다.
// 런비커스 모임 회원 칸. 못 읽으면 소속 없음으로 둔다(글은 그대로 만든다).
async function readRunbickersMembership(db, ownerId) {
    if (!ownerId) return null;
    const reference = typeof db?.doc === "function"
        ? db.doc(`habit_group_members/${RUNBICKERS_GROUP_ID}_${ownerId}`)
        : db?.collection?.("habit_group_members")?.doc(`${RUNBICKERS_GROUP_ID}_${ownerId}`);
    if (!reference || typeof reference.get !== "function") return null;
    try {
        return getDocumentData(await reference.get());
    } catch (error) {
        console.warn("gallery projection: runbickers membership read failed", ownerId, error?.message || error);
        return null;
    }
}

/** 회원 문서의 이름(앱의 getUserDisplayName 과 같은 순서). */
function resolveOwnerDisplayName(owner) {
    return normalizeString([owner?.customDisplayName, owner?.displayName, owner?.name].map(cleanPublicName).find(Boolean) || "", 80);
}

async function readOwnerData(db, ownerId) {
    if (!ownerId) return null;
    const userReference = typeof db?.doc === "function"
        ? db.doc(`users/${ownerId}`)
        : db?.collection?.("users")?.doc(ownerId);
    if (!userReference || typeof userReference.get !== "function") return null;
    try {
        return getDocumentData(await userReference.get());
    } catch (error) {
        console.warn("gallery projection: owner read failed", ownerId, error?.message || error);
        return null;
    }
}

/**
 * Synchronizes one private daily log into its signed-in gallery projection.
 * The live private source and current projection are read inside one
 * transaction. This makes out-of-order Firestore trigger delivery harmless:
 * an older event can never recreate a post after the owner has unshared it.
 */
async function syncGalleryPostFromDailyLog({
    db,
    FieldValue,
    logId,
    before, // Kept in the trigger-facing contract; source deletion is driven by after.
    after,
    allowedStorageBuckets = null,
    // 공개 설정 다시 적용(applyMyShareSettings) 전용. 이미 있는 갤러리 글만 고치고(갤러리 글이 없던 옛 기록을
    // 새로 올리지 않는다), 글의 updatedAt 을 그대로 둔다 — 피드는 updatedAt 순서라, 바꾸면 옛 글이 맨 위로 올라온다.
    onlyExisting = false,
    keepUpdatedAt = false,
} = {}) {
    void before;
    void after;
    const resolvedLogId = normalizeString(logId, 256);
    if (!resolvedLogId) throw new TypeError("logId is required");

    const reference = getGalleryPostReference(db, resolvedLogId);
    const sourceReference = getDailyLogReference(db, resolvedLogId);
    if (!reference || !sourceReference) {
        throw new TypeError("An Admin Firestore db interface is required");
    }

    const updatedAt = resolveServerTimestamp(FieldValue);
    const synchronize = async (transaction = null) => {
        const [sourceSnapshot, existingSnapshot] = await Promise.all([
            readExistingPost(sourceReference, transaction),
            readExistingPost(reference, transaction),
        ]);
        const rawSource = getDocumentData(sourceSnapshot);
        if (!rawSource) {
            await deletePost(reference, transaction);
            return null;
        }
        const existingData = getDocumentData(existingSnapshot);
        if (onlyExisting && !existingData) return null;
        // 회원 문서는 트랜잭션 밖에서 읽는다(readOwnerData 설명). 한 번 읽어 배지와 공개 설정에 쓴다.
        const owner = await readOwnerData(db, normalizeString(rawSource.userId, 128));
        const source = {
            ...rawSource,
            shareSettings: resolveEffectiveShareSettings(rawSource.shareSettings, owner?.settings?.shareSettings),
        };
        // 이름을 숨긴 채 저장한 기록은 daily_logs 의 userName 이 빈 값이다. 뒤에 이름을 다시 보이게
        // 해도 그 글은 이름 없이(「익명」) 남았다(2026-11-24 대표 제보). 이름을 보일 때 기록에 이름이
        // 없으면 회원 문서의 이름으로 채운다.
        if (!normalizeShareSettings(source.shareSettings).hideIdentity && !cleanPublicName(source.userName)) {
            source.userName = resolveOwnerDisplayName(owner);
        }
        const userBadge = owner && !normalizeShareSettings(source.shareSettings).hideIdentity
            ? resolveDisplayBadgeEmoji(owner)
            : "";
        // 런비커스 앱이면 모임 칸은 읽지 않아도 된다.
        const coverCommunity = resolveGalleryCommunity(owner, null);
        const community = coverCommunity
            || resolveGalleryCommunity(null, await readRunbickersMembership(db, normalizeString(rawSource.userId, 128)));
        const payload = buildGalleryPostFromDailyLog({
            logId: resolvedLogId,
            dailyLog: source,
            existingPost: existingSnapshot,
            updatedAt: keepUpdatedAt && existingData?.updatedAt ? existingData.updatedAt : updatedAt,
            allowedStorageBuckets,
            userBadge,
            community,
        });

        if (!payload) {
            await deletePost(reference, transaction);
            return null;
        }

        await writePost(reference, payload, transaction);
        return payload;
    };

    if (typeof db.runTransaction === "function") {
        return db.runTransaction((transaction) => synchronize(transaction));
    }
    return synchronize();
}

module.exports = {
    GALLERY_POST_SCHEMA_VERSION,
    GALLERY_POSTS_COLLECTION,
    GRATITUDE_PRIVATE_FROM,
    GRATITUDE_PUBLIC_FROM,
    GRATITUDE_EN_PUBLIC_FROM,
    isGratitudeShareableOn,
    isEnglishGratitudeShareableOn,
    SHARE_SETTING_KEYS,
    normalizeShareSettings,
    normalizeAwardedPoints,
    normalizeDietAnalysis,
    preserveGalleryEngagement,
    getGalleryProjectionFingerprint,
    buildGalleryPostFromDailyLog,
    resolveEffectiveShareSettings,
    resolveGalleryCommunity,
    GALLERY_COMMUNITY_RUNBICKERS,
    sanitizeDailyLogForGallery: buildGalleryPostFromDailyLog,
    syncGalleryPostFromDailyLog,
};
