/**
 * HaBit (HBT) Cloud Functions v18
 *
 * 블록체인 민팅, 잔액 조회, 토큰 통계, AI 식단/운동 분석을 처리하는 서버리스 함수
 *
 * 엔드포인트:
 *   - mintHBT: 포인트를 HBT 온체인 민팅
 *   - getOnchainBalance: 사용자의 온체인 HBT 잔액 조회
 *   - getTokenStats: 전체 토큰 통계 조회
 *   - analyzeDiet: AI 식단/운동 사진 분석
 *   - analyzeSleepMind: AI 수면/마음 분석
 *   - awardPoints: daily_logs 변경 시 포인트 자동 정산 (Firestore 트리거)
 *   - awardMilestoneBonus: 마일스톤 보너스 지급 (Firestore 트리거)
 *
 * 보안:
 *   - Firebase Auth 인증 필수 (onCall)
 *   - Server Minter 키는 Secret Manager에서 가져옴
 *   - 포인트 잔액은 Firestore에서 서버가 검증
 */

const { onCall: baseOnCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
// 콜러블이 던진 오류 문장에 영어를 싣는다(functions/error-messages.js, 해외 3단계 E6-2).
const { localizedOnCall } = require("./error-messages");
const { DIET_SLOTS, DIET_URL_KEYS } = require("./diet-slots");
const onCall = localizedOnCall(baseOnCall);
const { onDocumentWritten, onDocumentCreated } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const admin = require("firebase-admin");
const { FieldValue, FieldPath } = require("firebase-admin/firestore");
const { ethers } = require("ethers");
const ffmpegPath = require("ffmpeg-static");
const contractAbi = require("./contract-abi.json");
const { buildInviteLeaderboard } = require("./admin-invite-leaderboard");
const { validateRange: validateSignupCohortRange, buildSignupCohortSummary } = require("./admin-signup-cohort");
const { buildAdminGrowth } = require("./admin-growth");
const { buildFirstRecordCommentQueue, firstRecordFromDate, summarizeFirstPost, buildFirstRecordWelcomeText, SIGNUP_WINDOW_DAYS: FIRST_COMMENT_SIGNUP_DAYS } = require("./admin-first-comment");
const dailySeries = require("./admin-daily-series");
// 기록한 날 = 포인트를 받은 날(대표 결정 2026-11-30). 관제탑 숫자는 이 기준 하나로 센다.
const { isActiveAward, isActiveLog } = require("./activity-days");
const buildDailySeriesBonusMap = dailySeries.buildBonusPointsMap;
const {
    buildReEngagementEmailTemplate,
    buildComebackNewsEmailTemplate,
    buildFirstRecordEmailTemplate,
    alreadyNudgedForGap,
    WINBACK_CAMPAIGN,
    WINBACK_MIN_GAP_DAYS,
    pickWinbackUpdates,
    summarizeWinbackHistory,
    decideWinbackTarget,
    buildDormantWinbackEmailTemplate,
} = require("./reengagement-email");
// 저장된 연속 기록은 마지막 기록일의 값이다. 읽는 자리에서 오늘의 값으로 환산한다.
const { resolveStoredStreak } = require("./streak-freshness");
const { createActiveDayReader, countActivityStreak } = require("./activity-streak");
const { hasReachedMilestone } = require("./milestone-claim");
const { GEMINI_MODEL, GEMINI_MODEL_BLOOD_TEST, GEMINI_THINKING_OFF } = require("./gemini-models");
const {
    shouldStartPartnerCover,
    shouldMarkPartnerCoverCompleted,
    resolvePartnerCoverDecision,
    resolvePartnerCoverEntry,
    getPartnerCover,
    isPartnerCoverWaivedRound,
} = require("./partner-cover");
// 회원에게 가는 안내 메일은 전부 이 관문을 거친다(수신 거부, 종류 합산 빈도 상한).
const { sendGuardedMemberEmail, handleUnsubscribeRequest } = require("./email-guard");
const {
    RATE_SCALE,
    getKstIsoWeekId,
    isCompletedRateDecision,
    calculateNewRate,
    buildWeeklyMiningStatus,
    getMiningWeekWindows,
} = require("./mining-rate-utils");
const {
    calculateServerAwardedPoints,
    computeReactionToggle,
    isEvidenceCreatedWithinRewardWindow,
    isRewardEligibleLogDate,
    getRewardEvidenceClaimId,
    isAllowedUserMediaUrl,
    parseFirebaseStorageObjectPath,
} = require("./points-utils");
const {
    getGalleryProjectionFingerprint,
    syncGalleryPostFromDailyLog,
} = require("./gallery-posts");
const {
    MAX_TRANSLATION_TEXT,
    hashText,
    collectGalleryTranslatableFields,
    getValidTranslations,
    pendingTranslationFields,
    pruneGalleryTranslations,
} = require("./gallery-translation");
const {
    sumActivityPoints,
    computeMvpScore,
    rankUsers,
    collectSocialCounts,
} = require("./mvp-score");
const {
    COMEBACK_BONUS_POINTS,
    decideComebackBonus,
} = require("./comeback-bonus");
const {
    FEATURE_UNLOCK_SETTINGS_PATH,
    normalizeFeatureUnlockSettings,
} = require("./feature-badges");
const {
    METRIC_SPECS,
    COHORT_MIN_ACTIVE_DAYS,
    TREND_WEEKS,
    percentileOf,
    buildMemberTrends,
    buildCohortTrends,
    // 주간 처방 대기열은 회원별 추이를 직접 집계한다. buildMemberTrends 는 회원마다
    // 하위 컬렉션까지 읽어서 562명에게 한 번에 쓸 수 없다.
    recentWeekKeys,
    extractDailyValues,
    aggregateWeeklyWithReadings,
    summarizeChange,
} = require("./health-trends");
const {
    pickStreakTier,
    getElapsedDaysInMonth,
    noteTodayCategories,
    countPerfectAttendance,
    collectCurrentStreaks,
    getPreviousMonthKey,
    loadMonthUserIds,
} = require("./community-stats");
const { updateGuestActivity } = require("./guest-activity");
const {
    STREAK_ALERT_LOCAL_HOUR,
    normalizeReminderPreference,
    buildNotificationLedgerId,
    getReminderTarget,
    getPossibleMemberDates,
    isWithinTimeZoneChangeQuietPeriod,
    selectHabitReminderRecipients,
    selectFirstRecordReminders,
    selectStreakAlertRecipients,
    ROUTINE_REMINDER_LAST_DAY,
    shouldSendRoutineReminder,
    pickLatestPushDevicePerUser,
    isPushTokenEnabled,
} = require("./notification-utils");
const {
    CHALLENGE_BASE_BONUS_BPS,
    CHALLENGE_DAILY_MIN_POINTS,
    LEGACY_CHALLENGE_REQUIRED_CATEGORIES,
    getCurrentKstDateString,
    addDaysToKstDateString,
    isValidDateString,
    getLegacyChallengeBonusBps,
    buildLegacyChallengeQualificationPolicy,
    buildDefaultChallengeQualificationPolicy,
    normalizeChallengeQualificationPolicy,
    getAwardedPointsTotal,
    doesAwardedPointsMeetChallengeRule,
    formatChallengeQualificationLabel,
    getChallengeCompletedDays,
    normalizeChallengeCompletion,
    isChallengePastEnd,
    canSettleChallengeAsClaimable,
    getChallengeDateRange,
    reconcileChallengeCompletionWithDailyLogs,
    resolveSharedChallengeStartDate,
    isSharedChallengeOverForAll,
} = require("./challenge-utils");
// 친구를 초대한 사람의 보상 — 첫 기록 200P, 기록한 날마다 100P, 3일까지 500P (2026-11-03).
const {
    countRecordedDays,
    planReferralRecordRewards,
    REFERRAL_INVITER_CATEGORIES,
} = require("./referral-rewards");
// 달리기 모임 인증 판정 (2026-11-07)
const { evaluateRunningRecord } = require("./running-group");
const { evaluateAutoGroupRecord, isAutoApprovedGroup } = require("./group-auto-checkin");
const { buildBloodTestProfilePatch, withBloodTestClinicNote } = require("./blood-test-profile");
// 회원별 시간대 (2026-10-16). 시간대가 없는 회원은 한국 시간 — 바꾸기 전과 같다.
const {
    DEFAULT_TIME_ZONE,
    addDaysToDateString,
    getDateStringInZone,
    getHourInZone,
    getMemberMinutesOfDay,
    getMemberTimeZone,
    getMemberToday,
    validateTimeZoneChange,
} = require("./member-time");
const {
    resolveDietEatingWindow,
    formatDietWindowLabel,
    toReminderBucketMinutes,
    resolveDietReminderKindForMember,
} = require("./diet-window-utils");
const {
    buildRewardMarketConfig,
    buildRewardMarketSnapshot,
    redeemRewardCoupon: redeemRewardCouponFlow,
    reconcileRewardCoupon: reconcileRewardCouponFlow,
    resendRewardCoupon: resendRewardCouponFlow,
    dismissRewardCoupon: dismissRewardCouponFlow,
    markRewardCouponUsed: markRewardCouponUsedFlow,
    deleteRewardCoupon: deleteRewardCouponFlow,
    cleanupExpiredRewardCoupons: cleanupExpiredRewardCouponsFlow,
    adminResendRewardCoupon: adminResendRewardCouponFlow,
    adminReconcileRewardCoupon: adminReconcileRewardCouponFlow,
    adminRefundRewardCoupon: adminRefundRewardCouponFlow,
    syncRewardMarketOps,
} = require("./reward-market");
const {
    purchaseGlobalBadge: purchaseGlobalBadgeFlow,
    setDisplayBadge: setDisplayBadgeFlow,
    voteGlobalGiftCard: voteGlobalGiftCardFlow,
    buildAdminGlobalRewardSummary,
} = require("./global-rewards");
const { GALLERY_COMMENT_NOTIFICATION_TYPES } = require("./gallery-comments");
const { cleanPublicName, resolvePublicName } = require("./public-name");
const { decideGalleryCommentPush, buildGalleryCommentPushPayload } = require("./gallery-comment-push");
const { isChatbotFriendNotification, getNotificationFriendshipId, decideChatbotFriendPush } = require("./chatbot-friend-push");
const { packAdminCache, unpackAdminCache } = require("./admin-cache-pack");

// Firebase
admin.initializeApp();
const db = admin.firestore();
const PROJECT_ID = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "";
const APP_BASE_URL = PROJECT_ID === "habitschool-staging"
    ? "https://habitschool-staging.web.app"
    : "https://habitschool.web.app";
// 메일 앱(Gmail 등)과 안드로이드 알림은 SVG 를 그리지 못한다. 글자 없는 앱 아이콘 PNG(2026-10-21).
const APP_ICON_URL = `${APP_BASE_URL}/icons/app-icon-192.png`;
const ADMIN_EMAILS = ["csj3814@gmail.com"];
const PUSH_TOKEN_SUBCOLLECTION = "pushTokens";

// 비밀 키 (Firebase Secret Manager)
const SERVER_MINTER_KEY = defineSecret("SERVER_MINTER_KEY");
const GEMINI_API_KEY = defineSecret("GEMINI_API_KEY");
const GMAIL_USER = defineSecret("GMAIL_USER");
const GMAIL_APP_PASSWORD = defineSecret("GMAIL_APP_PASSWORD");

// 컨트랙트 주소 (BSC Chapel 테스트넷) — v4 (RATE_UPDATER_ROLE 추가)
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const BSC_CHAIN_CONFIG = {
    testnet: {
        key: "testnet",
        label: "BSC Testnet",
        networkTag: "bscTestnet",
        chainId: 97,
        rpcUrl: "https://data-seed-prebsc-1-s1.binance.org:8545/",
        explorerUrl: "https://testnet.bscscan.com",
        gasToken: "tBNB",
        habitAddress: process.env.HABIT_TESTNET_ADDRESS || "0xb144a143be3bC44fb13F3FAE28c9447Cee541d1B",
        stakingAddress: process.env.STAKING_TESTNET_ADDRESS || "0x7e8c29699F382B553891f853299e615257491F9D",
    },
    mainnet: {
        key: "mainnet",
        label: "BSC Mainnet",
        networkTag: "bsc",
        chainId: 56,
        rpcUrl: "https://bsc-dataseed.binance.org/",
        explorerUrl: "https://bscscan.com",
        gasToken: "BNB",
        habitAddress: process.env.HABIT_MAINNET_ADDRESS || ZERO_ADDRESS,
        stakingAddress: process.env.STAKING_MAINNET_ADDRESS || ZERO_ADDRESS,
    }
};
const DEFAULT_CHAIN_KEY = "testnet";
const ACTIVE_CHAIN_KEY = process.env.ONCHAIN_NETWORK === "mainnet" ? "mainnet" : DEFAULT_CHAIN_KEY;
const ACTIVE_CHAIN = BSC_CHAIN_CONFIG[ACTIVE_CHAIN_KEY];
const HABIT_ADDRESS = ACTIVE_CHAIN.habitAddress;
const STAKING_ADDRESS = ACTIVE_CHAIN.stakingAddress;
const RPC_URL = ACTIVE_CHAIN.rpcUrl;
const CHAIN_ID = ACTIVE_CHAIN.chainId;
const HISTORY_RPC_URLS = ACTIVE_CHAIN_KEY === "mainnet"
    ? [
        "https://bsc-rpc.publicnode.com",
        "https://1rpc.io/bnb",
        RPC_URL
    ]
    : [RPC_URL];
const EXPLORER_URL = ACTIVE_CHAIN.explorerUrl;
const GAS_TOKEN_SYMBOL = ACTIVE_CHAIN.gasToken;
const MAINNET_CHALLENGE_CUTOVER_DATE = "2026-04-12";
const HBT_DECIMALS = 8;
const HABIT_CONTRACT_INTERFACE = new ethers.Interface(contractAbi.HaBit || []);
const DEFAULT_HBT_TRANSFER_HISTORY_LIMIT = 50;
const MAX_HBT_TRANSFER_HISTORY_LIMIT = 100;
// 2026-12-09 실측: 메인넷 내역은 bsc-rpc.publicnode.com 이 읽는다. 한 번에 1만 블록까지만 받는다
// ("query exceeds max block range 10000"). 1rpc.io 는 50블록, bsc-dataseed 는 getLogs 를 거절한다.
// 예전 5만에서 시작하면 5만·2.5만·1.25만이 차례로 실패한 뒤에야 6,250블록씩 읽혔다.
// 블록은 0.45초마다 생겨 하루 약 19만 블록이다. 테스트넷 RPC 는 getLogs 를 모두 거절한다(빈 내역).
// publicnode 는 최근 약 36만 블록(45시간)의 로그만 가진다 — 그보다 오래된 구간은 오류 없이 빈 결과다.
// 그래서 한 번에 읽는 범위도 36조각(36만 블록)까지. 누군가 45시간 안에 다시 열면 빠지는 전송이 없다.
const HBT_TRANSFER_SCAN_CHUNK = ACTIVE_CHAIN_KEY === "mainnet" ? 10000 : 200000;
const HBT_TRANSFER_MIN_SCAN_CHUNK = ACTIVE_CHAIN_KEY === "mainnet" ? 2500 : 50000;
const HBT_TRANSFER_MAX_CHUNKS = ACTIVE_CHAIN_KEY === "mainnet" ? 36 : 20;

// 일일 변환 한도
const MAX_DAILY_HBT = 12000;
const MIN_POINTS = 100;
const RECENT_MINT_TX_LOOKBACK_LIMIT = 100;
const CHATBOT_LINK_CODE_LENGTH = 8;
const CHATBOT_LINK_CODE_TTL_MINUTES = 10;
const FRIEND_REQUEST_TTL_DAYS = 3;
const REFERRAL_CODE_LENGTH = 6;
const REFERRAL_CODE_MAX_ATTEMPTS = 24;
const REFERRAL_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
}

function normalizeReferralCode(rawCode) {
    const normalized = String(rawCode || "").trim().toUpperCase();
    const pattern = new RegExp(`^[A-Z0-9]{${REFERRAL_CODE_LENGTH}}$`);
    return pattern.test(normalized) ? normalized : "";
}

function getMintResetWindowInfo(now = new Date()) {
    const cycleStart = new Date(Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate(),
        0, 0, 0, 0
    ));
    return {
        cycleStart,
        cycleEnd: new Date(cycleStart.getTime() + 24 * 60 * 60 * 1000),
        resetCopy: "매일 오전 9시 reset"
    };
}

function normalizeFirestoreTimestampLike(value) {
    if (value?.toDate instanceof Function) {
        const date = value.toDate();
        return date instanceof Date && !Number.isNaN(date.getTime()) ? date : null;
    }
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return value;
    }
    return null;
}

function sumSuccessfulConversionHbtInWindow(entries = [], {
    networkTag = "",
    cycleStart,
    cycleEnd
} = {}) {
    if (!(cycleStart instanceof Date) || !(cycleEnd instanceof Date)) {
        return 0;
    }
    return entries.reduce((total, entry) => {
        const data = typeof entry?.data === "function" ? entry.data() : (entry || {});
        if (!data || data.type !== "conversion" || data.status !== "success") {
            return total;
        }
        if (networkTag && String(data.network || "").trim() !== networkTag) {
            return total;
        }
        const timestamp = normalizeFirestoreTimestampLike(data.timestamp);
        if (!timestamp || timestamp < cycleStart || timestamp >= cycleEnd) {
            return total;
        }
        return total + Number(data.hbtReceived || 0);
    }, 0);
}

function buildMintDailyLimitMessage(usedHbt = 0, limitHbt = MAX_DAILY_HBT) {
    const safeUsed = Math.max(0, Number(usedHbt || 0));
    const safeLimit = Math.max(0, Number(limitHbt || 0));
    return `일일 변환 한도 초과. 현재 ${safeUsed.toLocaleString("ko-KR")} / ${safeLimit.toLocaleString("ko-KR")} HBT 사용 중이며 매일 오전 9시 reset 후 다시 시도해주세요.`;
}

function generateReferralCodeCandidate() {
    let code = "";
    for (let i = 0; i < REFERRAL_CODE_LENGTH; i += 1) {
        code += REFERRAL_CODE_CHARS[Math.floor(Math.random() * REFERRAL_CODE_CHARS.length)];
    }
    return code;
}

async function ensureStableReferralCode(userRef) {
    return db.runTransaction(async (tx) => {
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists) {
            throw new HttpsError("not-found", "사용자 정보를 찾을 수 없습니다.");
        }

        const existingCode = normalizeReferralCode(userSnap.data()?.referralCode);
        if (existingCode) {
            const codeRef = db.doc(`referral_codes/${existingCode}`);
            const codeSnap = await tx.get(codeRef);
            const mappedUid = String(codeSnap.data()?.uid || "").trim();
            if (!codeSnap.exists || !mappedUid || mappedUid === userRef.id) {
                tx.set(codeRef, {
                    uid: userRef.id,
                    createdAt: codeSnap.data()?.createdAt || FieldValue.serverTimestamp(),
                    updatedAt: FieldValue.serverTimestamp()
                }, { merge: true });
            }
            return existingCode;
        }

        for (let attempt = 0; attempt < REFERRAL_CODE_MAX_ATTEMPTS; attempt += 1) {
            const candidate = generateReferralCodeCandidate();
            const codeRef = db.doc(`referral_codes/${candidate}`);
            const codeSnap = await tx.get(codeRef);
            if (codeSnap.exists) continue;
            const duplicateUserQuery = db.collection("users")
                .where("referralCode", "==", candidate)
                .limit(1);
            const duplicateUserSnap = await tx.get(duplicateUserQuery);
            if (!duplicateUserSnap.empty) continue;

            tx.set(codeRef, {
                uid: userRef.id,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });
            tx.set(userRef, { referralCode: candidate }, { merge: true });
            return candidate;
        }

        throw new HttpsError("resource-exhausted", "초대 코드를 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    });
}

function isConfiguredAddress(address) {
    return !!address && String(address).trim() !== "" && String(address).toLowerCase() !== ZERO_ADDRESS.toLowerCase();
}

function assertOnchainRuntimeConfigured() {
    if (!isConfiguredAddress(HABIT_ADDRESS)) {
        throw new Error(`[onchain-config] HABIT address is not configured for ${ACTIVE_CHAIN_KEY}.`);
    }
    if (ACTIVE_CHAIN_KEY === "mainnet" && !isConfiguredAddress(STAKING_ADDRESS)) {
        throw new Error("[onchain-config] STAKING address is required for mainnet runtime.");
    }
}

assertOnchainRuntimeConfigured();

function getChallengeChainKey(challenge = null) {
    const explicitChainKey = String(challenge?.chainKey || "").trim().toLowerCase();
    if (explicitChainKey === "mainnet" || explicitChainKey === "testnet") {
        return explicitChainKey;
    }

    const networkTag = String(challenge?.network || challenge?.networkTag || "").trim();
    if (networkTag === "bsc") return "mainnet";
    if (networkTag === "bscTestnet") return "testnet";
    return "";
}

function shouldDropChallengeForActiveChain(challenge = null) {
    if (!challenge || typeof challenge !== "object") return false;

    const status = String(challenge.status || "").trim();
    if (!["ongoing", "claimable", "expired"].includes(status)) {
        return false;
    }

    const challengeChainKey = getChallengeChainKey(challenge);
    if (challengeChainKey && challengeChainKey !== ACTIVE_CHAIN_KEY) {
        return true;
    }

    if (ACTIVE_CHAIN_KEY !== "mainnet" || challengeChainKey === "mainnet") {
        return false;
    }

    const startDate = String(challenge.startDate || "").trim();
    return !!startDate && startDate < MAINNET_CHALLENGE_CUTOVER_DATE;
}

async function sanitizeUserChallengesForActiveChain(userRef, userData = {}) {
    const activeChallenges = userData.activeChallenges && typeof userData.activeChallenges === "object"
        ? { ...userData.activeChallenges }
        : {};
    const cleanupUpdate = {};

    Object.entries(activeChallenges).forEach(([tier, challenge]) => {
        if (shouldDropChallengeForActiveChain(challenge)) {
            delete activeChallenges[tier];
            cleanupUpdate[`activeChallenges.${tier}`] = FieldValue.delete();
        }
    });

    let legacyActiveChallenge = userData.activeChallenge || null;
    if (shouldDropChallengeForActiveChain(legacyActiveChallenge)) {
        legacyActiveChallenge = null;
        cleanupUpdate.activeChallenge = FieldValue.delete();
    }

    if (Object.keys(cleanupUpdate).length > 0) {
        await userRef.update(cleanupUpdate);
    }

    const sanitizedUserData = {
        ...userData,
        activeChallenges
    };
    if (legacyActiveChallenge) {
        sanitizedUserData.activeChallenge = legacyActiveChallenge;
    } else {
        delete sanitizedUserData.activeChallenge;
    }
    return sanitizedUserData;
}

function normalizeAddress(address) {
    return String(address || "").trim().toLowerCase();
}

function toChecksumAddressOrEmpty(address) {
    try {
        return ethers.getAddress(String(address || "").trim());
    } catch (_) {
        return "";
    }
}

function isBootstrapAdminEmail(email) {
    return ADMIN_EMAILS.includes(normalizeEmail(email));
}

async function upsertAdminDoc(uid, email, extra = {}) {
    const normalizedEmail = normalizeEmail(email);
    await db.doc(`admins/${uid}`).set({
        uid,
        email: normalizedEmail,
        updatedAt: new Date(),
        ...extra
    }, { merge: true });
}

async function assertAdminRequest(request) {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");
    const adminSnap = await db.collection("admins").doc(uid).get();
    if (!adminSnap.exists) {
        throw new HttpsError("permission-denied", "관리자 권한이 필요합니다.");
    }
    return uid;
}

function buildFriendshipId(uidA, uidB) {
    return [uidA, uidB].sort().join("__");
}

function buildFriendshipUsers(uidA, uidB) {
    return [uidA, uidB].sort();
}

function getUserLabel(userData, fallback = "회원") {
    return resolvePublicName(userData, cleanPublicName(fallback) || (fallback ? "회원" : ""));
}

function getEffectiveWalletAddress(userData) {
    return String(userData?.externalWalletAddress || userData?.walletAddress || '').trim() || null;
}

function toDateFromValue(value) {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value?.toDate === "function") return value.toDate();
    if (typeof value === "string" || typeof value === "number") {
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    return null;
}

// getUniqueReactionUserIds / getUniqueCommentUserIds 는 mvp-score.js 로 옮겼다.
// 같은 헬퍼가 두 벌 있으면 한쪽만 고치는 사고가 난다 — 실제로 이 파일의 집계가
// daily_logs 를 계속 읽는 동안 리액션 쓰기는 gallery_posts 로 옮겨가 있었다.

function isPendingFriendshipExpired(friendshipData) {
    if (!friendshipData || friendshipData.status !== "pending") return false;
    const expiresAt = toDateFromValue(friendshipData.expiresAt);
    return !!expiresAt && expiresAt.getTime() < Date.now();
}

function getOtherFriendUid(friendshipData, uid) {
    const users = Array.isArray(friendshipData?.users) ? friendshipData.users : [];
    return users.find(candidateUid => candidateUid !== uid) || null;
}

function applyFriendCacheUpdate(tx, uidA, uidB, isActive) {
    const updateValue = isActive ? FieldValue.arrayUnion : FieldValue.arrayRemove;
    tx.set(db.doc(`users/${uidA}`), { friends: updateValue(uidB) }, { merge: true });
    tx.set(db.doc(`users/${uidB}`), { friends: updateValue(uidA) }, { merge: true });
}

function upsertActiveFriendship(tx, {
    uidA,
    uidB,
    nameA,
    nameB,
    source,
    requesterUid = uidA,
    requestedAt = FieldValue.serverTimestamp(),
    inviterUid = "",
    inviteeUid = "",
}) {
    const friendshipId = buildFriendshipId(uidA, uidB);
    const friendshipRef = db.doc(`friendships/${friendshipId}`);
    const now = FieldValue.serverTimestamp();
    const requesterName = requesterUid === uidA ? nameA : nameB;

    const payload = {
        users: buildFriendshipUsers(uidA, uidB),
        userNames: {
            [uidA]: nameA,
            [uidB]: nameB,
        },
        status: "active",
        requesterUid,
        requesterName,
        pendingForUid: null,
        requestedAt,
        acceptedAt: now,
        respondedAt: now,
        updatedAt: now,
        expiresAt: null,
        source,
    };
    if (inviterUid) payload.inviterUid = inviterUid;
    if (inviteeUid) payload.inviteeUid = inviteeUid;

    tx.set(friendshipRef, payload, { merge: true });

    applyFriendCacheUpdate(tx, uidA, uidB, true);
    return { friendshipId, friendshipRef };
}

function createFriendConnectedNotifications(tx, {
    uidA,
    uidB,
    nameA,
    nameB,
    friendshipId,
}) {
    const now = FieldValue.serverTimestamp();
    tx.set(db.collection("notifications").doc(), {
        postOwnerId: uidA,
        type: "friend_connected",
        fromUserId: uidB,
        fromUserName: nameB,
        friendshipId,
        createdAt: now,
    });
    tx.set(db.collection("notifications").doc(), {
        postOwnerId: uidB,
        type: "friend_connected",
        fromUserId: uidA,
        fromUserName: nameA,
        friendshipId,
        createdAt: now,
    });
}

function extractStoragePathFromUrl(rawUrl) {
    if (!rawUrl) return "";
    try {
        const parsed = new URL(String(rawUrl));
        const markerIndex = parsed.pathname.indexOf("/o/");
        if (markerIndex === -1) return "";
        return decodeURIComponent(parsed.pathname.slice(markerIndex + 3) || "");
    } catch (_) {
        return "";
    }
}

// payload 가 함수면 회원 언어별로 불러 만든다(build…PushPayload 가 그렇다, 해외 3단계 E6-1).
async function sendPushToUsers(userIds, payload) {
    const targetIds = [...new Set((userIds || []).filter(Boolean))];
    if (targetIds.length === 0) return 0;

    const targets = await collectPushTargetsForUsers(targetIds);
    if (targets.length === 0) return 0;
    if (typeof payload === "function") await sendLocalizedMulticast(targets, payload);
    else await sendMulticast(targets, payload);
    return targets.length;
}

function addPushTarget(targetMap, {
    token,
    uid,
    locale = "ko",
    lastSeenMs = 0,
    tokenDocRef = null,
    legacyUserRef = null
}) {
    const normalizedToken = String(token || "").trim();
    if (!normalizedToken || !uid) return;

    const existing = targetMap.get(normalizedToken) || {
        token: normalizedToken,
        uid,
        locale: normalizeLocale(locale),
        userIds: new Set(),
        lastSeenMs: 0,
        tokenDocRefs: [],
        legacyUserRefs: []
    };

    existing.locale = normalizeLocale(locale || existing.locale);
    existing.userIds.add(uid);
    existing.lastSeenMs = Math.max(existing.lastSeenMs, Number(lastSeenMs) || 0);
    if (tokenDocRef) existing.tokenDocRefs.push(tokenDocRef);
    if (legacyUserRef) existing.legacyUserRefs.push(legacyUserRef);
    targetMap.set(normalizedToken, existing);
}

function finalizePushTargets(targetMap) {
    return Array.from(targetMap.values()).map((target) => ({
        token: target.token,
        uid: target.uid,
        userIds: Array.from(target.userIds),
        // 이 기기에서 마지막으로 앱을 연 때. 0 은 모름(옛 users.fcmToken).
        lastSeenMs: target.lastSeenMs,
        tokenDocRefs: target.tokenDocRefs,
        legacyUserRefs: target.legacyUserRefs
    }));
}

async function collectLegacyPushTargets(targetMap, userIds = null, skipUids = new Set()) {
    let usersSnap;
    if (Array.isArray(userIds)) {
        if (userIds.length === 0) return;
        const userDocs = await Promise.all(userIds.map(uid => db.doc(`users/${uid}`).get()));
        usersSnap = { docs: userDocs.filter((snap) => snap.exists) };
    } else {
        usersSnap = await db.collection("users")
            .where("fcmToken", "!=", "")
            .select("fcmToken", "locale")
            .get();
    }

    usersSnap.docs.forEach((snap) => {
        if (skipUids.has(snap.id)) return;
        const token = String(snap.data()?.fcmToken || "").trim();
        if (!token) return;
        addPushTarget(targetMap, {
            token,
            uid: snap.id,
            locale: snap.data()?.locale,
            legacyUserRef: snap.ref
        });
    });
}

async function collectPushTargetsForUsers(userIds) {
    const targetMap = new Map();
    const uniqueUserIds = [...new Set((userIds || []).filter(Boolean))];
    if (uniqueUserIds.length === 0) return [];

    const userLocaleById = new Map();
    try {
        const userRefs = uniqueUserIds.map((uid) => db.doc(`users/${uid}`));
        const userSnaps = userRefs.length ? await db.getAll(...userRefs) : [];
        userSnaps.forEach((snap) => {
            if (snap.exists) userLocaleById.set(snap.id, snap.data()?.locale);
        });
    } catch (_) {}

    const devices = [];
    await Promise.all(uniqueUserIds.map(async (uid) => {
        const tokenSnap = await db.collection(`users/${uid}/${PUSH_TOKEN_SUBCOLLECTION}`)
            .select("token", "enabled", "updatedAt")
            .get()
            .catch(() => null);

        tokenSnap?.docs?.forEach((docSnap) => {
            const data = docSnap.data() || {};
            if (!isPushTokenEnabled(data)) return;
            devices.push(toPushDevice(uid, data, docSnap.ref));
        });
    }));

    // 기기 한 대만 (pickLatestPushDevicePerUser 머리말).
    const devicedUids = addLatestPushDevices(targetMap, devices, userLocaleById);
    // 옛 users.fcmToken 은 기기 문서가 하나도 없는 회원에게만 쓴다. 있으면 그 기기와
    // 같은 토큰이거나 다른 기기의 토큰이라, 어느 쪽이든 한 번 더 뜰 뿐이다.
    await collectLegacyPushTargets(targetMap, uniqueUserIds.filter((uid) => !devicedUids.has(uid)));
    return finalizePushTargets(targetMap);
}

function toPushDevice(uid, data = {}, tokenDocRef = null) {
    const updatedAt = data.updatedAt;
    const updatedAtMs = typeof updatedAt?.toMillis === "function" ? updatedAt.toMillis() : 0;
    return { uid, token: data.token, updatedAtMs, tokenDocRef };
}

function addLatestPushDevices(targetMap, devices, localeById = new Map()) {
    const devicedUids = new Set();
    pickLatestPushDevicePerUser(devices).forEach((device) => {
        devicedUids.add(device.uid);
        addPushTarget(targetMap, {
            token: device.token,
            uid: device.uid,
            locale: localeById.get(device.uid),
            lastSeenMs: device.updatedAtMs,
            tokenDocRef: device.tokenDocRef
        });
    });
    return devicedUids;
}

async function collectAllPushTargets() {
    const targetMap = new Map();

    // where("enabled", "==", true) 를 쓰지 않는다: 컬렉션 그룹 색인이 필요하고, 없으면
    // FAILED_PRECONDITION 으로 통째로 실패한다(isPushTokenEnabled 머리말). 문서가 몇십 개라
    // 모두 읽고 코드에서 거른다.
    const tokenSnap = await db.collectionGroup(PUSH_TOKEN_SUBCOLLECTION)
        .select("token", "enabled", "updatedAt")
        .get()
        .catch((error) => {
            // 실패를 삼키면 공지가 옛 fcmToken 회원에게만 가면서도 성공처럼 보인다.
            console.error("collectAllPushTargets: pushTokens 조회 실패, 옛 fcmToken 회원에게만 보냄", error);
            return null;
        });

    const devices = [];
    tokenSnap?.docs?.forEach((docSnap) => {
        const uid = docSnap.ref.parent?.parent?.id;
        if (!uid) return;
        const data = docSnap.data() || {};
        if (!isPushTokenEnabled(data)) return;
        devices.push(toPushDevice(uid, data, docSnap.ref));
    });

    const devicedUids = addLatestPushDevices(targetMap, devices);
    await collectLegacyPushTargets(targetMap, null, devicedUids);
    return finalizePushTargets(targetMap);
}

function buildAppPath(tab = "dashboard", extras = {}) {
    const params = new URLSearchParams();
    if (tab) params.set("tab", tab);
    Object.entries(extras || {}).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") return;
        params.set(key, String(value));
    });
    const query = params.toString();
    return query ? `/?${query}` : "/";
}

function buildNotificationActions(actions = []) {
    return (actions || [])
        .filter(action => action?.action && action?.title)
        .slice(0, 2)
        .map(action => ({
            action: String(action.action),
            title: String(action.title),
            url: action.url ? String(action.url) : ""
        }));
}

async function hydratePushTargetLocales(targets = []) {
    const normalizedTargets = Array.isArray(targets) ? targets : [];
    const missingLocaleUserIds = [...new Set(normalizedTargets
        .filter((target) => target?.uid && !target.locale)
        .map((target) => target.uid))];
    if (missingLocaleUserIds.length === 0) {
        return normalizedTargets.map((target) => ({
            ...target,
            locale: normalizeLocale(target?.locale)
        }));
    }

    const localeByUid = new Map();
    try {
        const snaps = await db.getAll(...missingLocaleUserIds.map((uid) => db.doc(`users/${uid}`)));
        snaps.forEach((snap) => {
            if (snap.exists) localeByUid.set(snap.id, snap.data()?.locale);
        });
    } catch (_) {}

    return normalizedTargets.map((target) => ({
        ...target,
        locale: normalizeLocale(target?.locale || localeByUid.get(target?.uid))
    }));
}

function groupPushTargetsByLocale(targets = []) {
    return targets.reduce((acc, target) => {
        const locale = normalizeLocale(target?.locale);
        if (!acc[locale]) acc[locale] = [];
        acc[locale].push(target);
        return acc;
    }, { ko: [], en: [] });
}

const ENGLISH_PUSH_TABS = Object.freeze(["dashboard", "diet", "exercise", "sleep", "profile", "gallery", "assets"]);

function buildLocalizedAppPath(locale = "ko", tab = "dashboard", extras = {}) {
    if (normalizeLocale(locale) !== "en") return buildAppPath(tab, extras);

    const params = new URLSearchParams();
    Object.entries(extras || {}).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") return;
        params.set(key, String(value));
    });
    const query = params.toString();
    // 영어 앱은 한국어 앱과 같은 탭을 다 갖고 첫 탭이 대시보드다(해외 3단계 E4, js/app-mode.js ENGLISH_TABS).
    // 예전 목록(식단·운동·수면·프로필, 첫 탭 식단)이 남아 있어서 식단·대시보드·갤러리·자산 알림이 엉뚱한 탭을 열었다.
    const normalizedTab = ENGLISH_PUSH_TABS.includes(tab) ? tab : "dashboard";
    const hash = normalizedTab !== "dashboard" ? `#${normalizedTab}` : "";
    return `/en${query ? `?${query}` : ""}${hash}`;
}

async function sendLocalizedMulticast(targets = [], payloadBuilder) {
    const localizedTargets = await hydratePushTargetLocales(targets);
    const grouped = groupPushTargetsByLocale(localizedTargets);
    await Promise.all(Object.entries(grouped).map(async ([locale, localeTargets]) => {
        if (!localeTargets.length) return;
        await sendMulticast(localeTargets, payloadBuilder(locale));
    }));
}

// 친구·챌린지 알림은 받는 사람 언어로 보낸다(해외 3단계 E6-1). 아래 build…PushPayload 는 알림 대신
// "언어를 받아 알림을 만드는 함수"를 돌려주고, sendPushToUsers 가 회원 언어별로 나눠 부른다.
// 한국어 글은 예전 그대로다.
const isEnglishPush = (locale) => normalizeLocale(locale) === "en";

function buildFriendRequestPushPayload({ requesterName, friendshipId }) {
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "profile", { panel: "friends", friendshipId });
        return {
            title: en ? "You have a friend request" : "친구 요청이 도착했어요",
            body: en
                ? `${requesterName || "A friend"} sent you a friend request.`
                : `${requesterName || "친구"}님이 친구 요청을 보냈어요.`,
            tag: "friend-request",
            url,
            requireInteraction: true,
            actions: buildNotificationActions([
                { action: "open-friends", title: en ? "See request" : "요청 확인", url },
                { action: "dismiss", title: en ? "Later" : "나중에" }
            ])
        };
    };
}

function buildFriendConnectedPushPayload({ friendName, friendshipId = "" }) {
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "profile", { panel: "friends", friendshipId });
        return {
            title: en ? "You are now friends" : "친구 연결이 완료됐어요",
            body: en
                ? `You and ${friendName || "your friend"} can now log together.`
                : `${friendName || "친구"}님과 이제 함께 기록할 수 있어요.`,
            tag: "friend-connected",
            url,
            actions: buildNotificationActions([
                { action: "open-friends", title: en ? "See friends" : "친구 보기", url }
            ])
        };
    };
}

function buildFriendDeclinedPushPayload({ friendName, friendshipId = "" }) {
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "profile", { panel: "friends", friendshipId });
        return {
            title: en ? "Friend request on hold" : "친구 요청이 보류됐어요",
            body: en
                ? `${friendName || "They"} put this friend request on hold.`
                : `${friendName || "상대"}님이 이번 친구 요청은 보류했어요.`,
            tag: "friend-declined",
            url,
            actions: buildNotificationActions([
                { action: "open-friends", title: en ? "Check again" : "다시 확인", url }
            ])
        };
    };
}

function buildChallengeInvitePushPayload({ challengeId, creatorName, type, durationDays, stakePoints }) {
    const isCompetition = type === "competition";
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "dashboard", { panel: "challenge", challengeId });
        const title = en
            ? (isCompetition ? "You're invited to a 1:1 match" : "You're invited to a group goal")
            : (isCompetition ? "1:1 경쟁 초대가 왔어요" : "단체 목표 초대가 왔어요");
        const body = en
            ? (isCompetition
                ? `${creatorName || "A friend"} invited you to a ${durationDays}-day match with a ${stakePoints || 0}P stake.`
                : `${creatorName || "A friend"} invited you to a ${durationDays}-day group goal.`)
            : (isCompetition
                ? `${creatorName || "친구"}님이 ${durationDays}일 경쟁에 ${stakePoints || 0}P 스테이크로 초대했어요.`
                : `${creatorName || "친구"}님이 ${durationDays}일 단체 목표에 초대했어요.`);
        return {
            title,
            body,
            tag: isCompetition ? "challenge-invite-competition" : "challenge-invite-group",
            url,
            requireInteraction: true,
            actions: buildNotificationActions([
                { action: "open-challenge", title: en ? "See invite" : "초대 확인", url },
                { action: "dismiss", title: en ? "Later" : "나중에" }
            ])
        };
    };
}

function buildChallengeStartedPushPayload({ challengeId, type, durationDays }) {
    const isCompetition = type === "competition";
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "dashboard", { panel: "challenge", challengeId });
        return {
            title: en
                ? (isCompetition ? "Your 1:1 match has started" : "Your group goal has started")
                : (isCompetition ? "1:1 경쟁이 시작됐어요" : "단체 목표가 시작됐어요"),
            body: en ? `Let's go for ${durationDays} days together!` : `${durationDays}일 동안 같이 달려볼까요?`,
            tag: isCompetition ? "challenge-started-competition" : "challenge-started-group",
            url,
            actions: buildNotificationActions([
                { action: "open-challenge", title: en ? "See challenge" : "챌린지 보기", url }
            ])
        };
    };
}

function buildChallengePendingUpdatePushPayload({ challengeId, accepterName, type }) {
    const isCompetition = type === "competition";
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "dashboard", { panel: "challenge", challengeId });
        return {
            title: en
                ? (isCompetition ? "A reply to your match" : "A reply to your group goal")
                : (isCompetition ? "경쟁 응답이 도착했어요" : "단체 목표 응답이 도착했어요"),
            body: en
                ? `${accepterName || "A friend"} accepted. Waiting for the others to reply.`
                : `${accepterName || "친구"}님이 수락했어요. 나머지 응답을 기다리는 중이에요.`,
            tag: isCompetition ? "challenge-pending-competition" : "challenge-pending-group",
            url,
            actions: buildNotificationActions([
                { action: "open-challenge", title: en ? "Check status" : "상태 확인", url }
            ])
        };
    };
}

function buildChallengeDeclinedPushPayload({ challengeId, responderName, type }) {
    const isCompetition = type === "competition";
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "dashboard", { panel: "challenge", challengeId });
        return {
            title: en
                ? (isCompetition ? "Match invite declined" : "Group goal invite declined")
                : (isCompetition ? "경쟁 초대가 거절됐어요" : "단체 목표 초대가 거절됐어요"),
            body: en
                ? `${responderName || "Your friend"} passed on this invite.`
                : `${responderName || "친구"}님이 이번 초대는 보류했어요.`,
            tag: isCompetition ? "challenge-declined-competition" : "challenge-declined-group",
            url,
            actions: buildNotificationActions([
                { action: "open-challenge", title: en ? "Check again" : "다시 확인", url }
            ])
        };
    };
}

function buildChallengeCancelledPushPayload({ challengeId, creatorName, type }) {
    const isCompetition = type === "competition";
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "dashboard", { panel: "challenge", challengeId });
        return {
            title: en
                ? (isCompetition ? "Match invite cancelled" : "Group goal invite cancelled")
                : (isCompetition ? "경쟁 초대가 취소됐어요" : "단체 목표 초대가 취소됐어요"),
            body: en
                ? `${creatorName || "Your friend"} cancelled the pending challenge.`
                : `${creatorName || "친구"}님이 대기 중이던 챌린지를 취소했어요.`,
            tag: isCompetition ? "challenge-cancelled-competition" : "challenge-cancelled-group",
            url,
            actions: buildNotificationActions([
                { action: "open-challenge", title: en ? "See challenge" : "챌린지 보기", url }
            ])
        };
    };
}

const CHALLENGE_OUTCOME_PUSH_TEXT = Object.freeze({
    ko: Object.freeze({
        success: "단체 목표를 달성했어요",
        win: "경쟁에서 승리했어요",
        loss: "이번 경쟁은 아쉬웠어요",
        draw: "이번 경쟁은 무승부예요",
        void: "활동 부족으로 챌린지가 무효 처리됐어요",
        missed: "이번 목표는 달성하지 못했어요"
    }),
    en: Object.freeze({
        success: "You reached your group goal",
        win: "You won the match",
        loss: "So close this time",
        draw: "This match is a draw",
        void: "The challenge was voided for lack of activity",
        missed: "You didn't reach the goal this time"
    })
});

function buildChallengeSettledPushPayload({ challengeId, type, outcome, bonusPoints }) {
    const isCompetition = type === "competition";
    return (locale) => {
        const en = isEnglishPush(locale);
        const url = buildLocalizedAppPath(locale, "dashboard", { panel: "challenge", challengeId });
        const outcomeText = CHALLENGE_OUTCOME_PUSH_TEXT[en ? "en" : "ko"][outcome]
            || (en ? "See how it went" : "결과를 확인해 보세요");
        const bonus = bonusPoints > 0 ? (en ? ` · ${bonusPoints}P bonus` : ` · 보너스 ${bonusPoints}P`) : "";
        return {
            title: en
                ? (isCompetition ? "Your challenge results are in" : "Your group goal results are in")
                : (isCompetition ? "챌린지 결과가 나왔어요" : "단체 목표 결과가 나왔어요"),
            body: `${outcomeText}${bonus}`,
            tag: isCompetition ? "challenge-settled-competition" : "challenge-settled-group",
            url,
            actions: buildNotificationActions([
                { action: "open-challenge", title: en ? "See results" : "결과 보기", url }
            ])
        };
    };
}

function inferImageContentType(storagePath = "") {
    const lowerPath = String(storagePath || "").toLowerCase();
    if (lowerPath.endsWith(".png")) return "image/png";
    if (lowerPath.endsWith(".webp")) return "image/webp";
    if (lowerPath.endsWith(".gif")) return "image/gif";
    if (lowerPath.endsWith(".svg")) return "image/svg+xml";
    return "image/jpeg";
}

function normalizeShareMediaRequestItem(rawItem = {}, index = 0) {
    const candidateUrls = Array.isArray(rawItem?.candidateUrls)
        ? rawItem.candidateUrls.map((value) => String(value || "").trim()).filter(Boolean).slice(0, 6)
        : [];
    return {
        category: String(rawItem?.category || `기록 ${index + 1}`).trim() || `기록 ${index + 1}`,
        type: String(rawItem?.type || "image").trim() || "image",
        candidateUrls,
    };
}

async function removeTempDir(tempDir = "") {
    if (!tempDir) return;
    try {
        await fs.promises.rm(tempDir, { recursive: true, force: true });
    } catch (_) {}
}

async function runFfmpeg(args = []) {
    if (!ffmpegPath) {
        throw new Error("ffmpeg binary is unavailable");
    }

    await new Promise((resolve, reject) => {
        const child = spawn(ffmpegPath, args, {
            stdio: ["ignore", "ignore", "pipe"],
        });
        let stderr = "";

        child.stderr.on("data", (chunk) => {
            stderr += String(chunk || "");
        });
        child.on("error", reject);
        child.on("close", (code) => {
            if (code === 0) {
                resolve();
                return;
            }
            reject(new Error(stderr.trim() || `ffmpeg exited with code ${code}`));
        });
    });
}

// 이 위로 큰 영상은 썸네일을 만들지 않는다. 컨테이너 tmpfs는 메모리를 쓰기 때문에
// 큰 파일을 받으면 그것만으로 한도를 넘긴다. 이 경우 카드에는 플레이스홀더가 나간다.
const SHARE_VIDEO_THUMB_MAX_BYTES = 60 * 1024 * 1024;
// 한 요청이 받을 수 있는 항목 수. 클라이언트가 나눠 보내므로 실제로는 이보다 적게 오지만,
// 서버가 스스로도 선을 그어 둔다.
const SHARE_MEDIA_MAX_ITEMS = 9;
// 원본을 base64로 실어 보내면 6MB 사진 한 장이 8MB 문자열이 된다. 콜러블 응답은
// 10MB에서 잘리므로, 몇 장만 모여도 응답 전체가 죽고 사진이 하나도 안 나온다.
// 자리가 없으면 그 장만 빈 값으로 돌려보낸다 — 클라이언트가 그 자리에 자리표시자를
// 그리므로, 카드 전체를 잃는 것보다 낫다.
// 한 장 최대 6MB는 base64로 8MB가 되므로 예산도 8MB로 둔다. 가장 큰 한 장이
// 예산을 정확히 채우고, 응답은 10MB 한도 안에 남는다.
const SHARE_MEDIA_RESPONSE_BUDGET_BYTES = 8 * 1024 * 1024;
const SHARE_MEDIA_ITEM_MAX_BYTES = 6 * 1024 * 1024;

async function generateShareVideoThumbDataUrl(storagePath = "") {
    const normalizedPath = String(storagePath || "").trim();
    if (!normalizedPath || !ffmpegPath) return "";

    const bucket = admin.storage().bucket();

    try {
        const [metadata] = await bucket.file(normalizedPath).getMetadata();
        const byteSize = Number(metadata?.size || 0);
        if (byteSize > SHARE_VIDEO_THUMB_MAX_BYTES) {
            console.warn("[prepareShareMediaAssets] skip oversized video:", normalizedPath, byteSize);
            return "";
        }
    } catch (error) {
        console.warn("[prepareShareMediaAssets] video metadata failed:", normalizedPath, error?.message || error);
        return "";
    }

    const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "share-video-thumb-"));
    const inputPath = path.join(tempDir, "input-video");
    const outputPath = path.join(tempDir, "thumb.jpg");

    try {
        await bucket.file(normalizedPath).download({ destination: inputPath });
        const captureOffsets = ["0.8", "1.8", "0.1"];

        for (const offset of captureOffsets) {
            try {
                await runFfmpeg([
                    "-y",
                    "-ss",
                    offset,
                    "-i",
                    inputPath,
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=300:300:force_original_aspect_ratio=increase,crop=300:300",
                    "-q:v",
                    "2",
                    outputPath,
                ]);
                const buffer = await fs.promises.readFile(outputPath);
                if (buffer?.length) {
                    return `data:image/jpeg;base64,${buffer.toString("base64")}`;
                }
            } catch (_) {}
        }
    } catch (error) {
        console.warn("[prepareShareMediaAssets] video thumb generation failed:", normalizedPath, error?.message || error);
    } finally {
        await removeTempDir(tempDir);
    }

    return "";
}

async function loadShareMediaDataUrl(candidateUrls = [], maxBytes = SHARE_MEDIA_ITEM_MAX_BYTES) {
    const bucket = admin.storage().bucket();
    let videoStoragePath = "";

    for (const rawUrl of candidateUrls) {
        const storagePath = extractStoragePathFromUrl(rawUrl);
        if (!storagePath) continue;
        if (/\.(mp4|mov|webm|m4v)$/i.test(storagePath)) {
            if (!videoStoragePath) videoStoragePath = storagePath;
            continue;
        }

        try {
            const file = bucket.file(storagePath);
            const [metadata] = await file.getMetadata();
            const contentType = String(metadata?.contentType || inferImageContentType(storagePath));
            if (!contentType.startsWith("image/")) continue;

            const byteSize = Number(metadata?.size || 0);
            if (byteSize > maxBytes) {
                console.warn("[prepareShareMediaAssets] skip oversized media:", storagePath, byteSize);
                continue;
            }

            const [buffer] = await file.download();
            if (!buffer || !buffer.length) continue;
            return `data:${contentType};base64,${buffer.toString("base64")}`;
        } catch (error) {
            console.warn("[prepareShareMediaAssets] media load failed:", storagePath, error?.message || error);
        }
    }

    if (videoStoragePath) {
        const generatedVideoThumb = await generateShareVideoThumbDataUrl(videoStoragePath);
        if (generatedVideoThumb) return generatedVideoThumb;
    }

    return "";
}

async function getActiveFriendIds(userId) {
    const snap = await db.collection("friendships")
        .where("users", "array-contains", userId)
        .get();

    return snap.docs
        .map(docSnap => ({ id: docSnap.id, ...docSnap.data() }))
        .filter(friendship => friendship.status === "active" && !isPendingFriendshipExpired(friendship))
        .map(friendship => getOtherFriendUid(friendship, userId))
        .filter(Boolean);
}

exports.getFriendActivityReadiness = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const today = await readMemberToday(uid);
        const earliest = addDaysToKstDateString(today, -30);
        const requestedDates = [...new Set((Array.isArray(request.data?.dateStrs) ? request.data.dateStrs : [])
            .map((value) => String(value || "").trim())
            .filter((value) => isValidDateString(value) && value >= earliest && value <= today))]
            .slice(0, 14);
        if (requestedDates.length === 0) return { items: [] };

        const authorizedFriendIds = new Set(await getActiveFriendIds(uid));
        const requestedFriendIds = [...new Set((Array.isArray(request.data?.friendIds) ? request.data.friendIds : [])
            .map((value) => String(value || "").trim())
            .filter((friendId) => friendId && authorizedFriendIds.has(friendId)))]
            .slice(0, 20);
        if (requestedFriendIds.length === 0) return { items: [] };

        const refs = [];
        const metadata = [];
        requestedFriendIds.forEach((friendId) => {
            requestedDates.forEach((date) => {
                refs.push(db.doc(`daily_logs/${friendId}_${date}`));
                metadata.push({ friendId, date });
            });
        });
        const profileRefs = requestedFriendIds.map((friendId) => db.doc(`users/${friendId}`));
        const [snapshots, profileSnapshots] = await Promise.all([
            refs.length > 0 ? db.getAll(...refs) : [],
            profileRefs.length > 0 ? db.getAll(...profileRefs) : [],
        ]);
        const logsByFriend = new Map(requestedFriendIds.map((friendId) => [friendId, []]));
        const profilesByFriend = new Map();
        snapshots.forEach((snapshot, index) => {
            if (!snapshot.exists) return;
            const awarded = normalizeAwardMap(snapshot.data()?.awardedPoints || {});
            logsByFriend.get(metadata[index].friendId)?.push({
                date: metadata[index].date,
                awardedPoints: awarded,
            });
        });
        profileSnapshots.forEach((snapshot, index) => {
            const friendId = requestedFriendIds[index];
            const profile = snapshot.exists ? (snapshot.data() || {}) : {};
            const displayName = resolvePublicName(profile).slice(0, 40);
            profilesByFriend.set(friendId, {
                displayName,
                // 저장된 값을 그대로 실으면 반년 전에 그만둔 친구가 "2일 연속" 으로
                // 보인다. 마지막 기록일로 오늘의 값을 다시 구한다.
                // 친구의 오늘은 친구의 시간대로 센다.
                currentStreak: Math.min(3650, resolveStoredStreak(profile, getMemberToday(profile))),
            });
        });

        return {
            items: requestedFriendIds.map((friendId) => ({
                friendId,
                ...(profilesByFriend.get(friendId) || { displayName: "", currentStreak: 0 }),
                logs: logsByFriend.get(friendId) || [],
            })),
        };
    }
);

function generateAlphaNumericCode(length) {
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    const bytes = crypto.randomBytes(length);
    let code = "";
    for (let i = 0; i < length; i += 1) {
        code += alphabet[bytes[i] % alphabet.length];
    }
    return code;
}

/**
 * ethers Provider & Wallet 인스턴스 생성
 */
function getProviderAndWallet(privateKey) {
    const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
    const wallet = new ethers.Wallet(privateKey.trim(), provider);
    return { provider, wallet };
}

/**
 * HaBit 컨트랙트 인스턴스 생성
 */
function getHabitContract(signerOrProvider) {
    if (!contractAbi.HaBit) {
        throw new Error("[onchain-config] HaBit ABI is missing.");
    }
    return new ethers.Contract(HABIT_ADDRESS, contractAbi.HaBit, signerOrProvider);
}

async function verifyRewardBurnTx({ burnTxHash = "", userData = {}, expectedHbtCost = 0, sku = "" }) {
    const normalizedHash = String(burnTxHash || "").trim();
    if (!normalizedHash) {
        throw new HttpsError("failed-precondition", "소각 트랜잭션 해시가 필요합니다.");
    }

    const walletAddress = getEffectiveWalletAddress(userData);
    if (!walletAddress) {
        throw new HttpsError("failed-precondition", "연결된 지갑 주소를 먼저 확인해 주세요.");
    }

    const normalizedWallet = ethers.getAddress(walletAddress);
    const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
    const receipt = await provider.getTransactionReceipt(normalizedHash);
    if (!receipt || receipt.status !== 1) {
        throw new HttpsError("failed-precondition", "소각 트랜잭션을 확인하지 못했어요.");
    }

    const tx = await provider.getTransaction(normalizedHash);
    if (!tx || !tx.from) {
        throw new HttpsError("failed-precondition", "소각 트랜잭션 발신자를 확인하지 못했어요.");
    }

    if (ethers.getAddress(tx.from) !== normalizedWallet) {
        throw new HttpsError("permission-denied", "현재 사용자 지갑과 일치하지 않는 소각 트랜잭션입니다.");
    }

    const receiptTo = receipt.to ? ethers.getAddress(receipt.to) : "";
    const habitAddress = ethers.getAddress(HABIT_ADDRESS);
    if (receiptTo && receiptTo !== habitAddress) {
        throw new HttpsError("failed-precondition", "HBT 컨트랙트에서 발생한 소각 트랜잭션이 아니에요.");
    }

    const habitContract = getHabitContract(provider);
    const decimals = await habitContract.decimals();
    const expectedRawAmount = ethers.parseUnits(String(expectedHbtCost || 0), decimals);
    let burnedRawAmount = 0n;

    for (const log of receipt.logs || []) {
        if (!log?.topics?.length) continue;
        if (!log.address || ethers.getAddress(log.address) !== habitAddress) continue;

        let parsed = null;
        try {
            parsed = habitContract.interface.parseLog({
                topics: log.topics,
                data: log.data,
            });
        } catch (_) {
            parsed = null;
        }
        if (!parsed || parsed.name !== "Transfer") continue;

        const fromAddress = parsed.args?.from ? ethers.getAddress(parsed.args.from) : "";
        const toAddress = parsed.args?.to ? ethers.getAddress(parsed.args.to) : "";
        if (fromAddress !== normalizedWallet || toAddress !== ZERO_ADDRESS) continue;

        const value = BigInt(parsed.args?.value || 0n);
        burnedRawAmount += value;
    }

    if (burnedRawAmount < expectedRawAmount) {
        throw new HttpsError(
            "failed-precondition",
            `${sku || "reward"} 교환에 필요한 HBT 소각량이 확인되지 않았어요.`
        );
    }

    return {
        walletAddress: normalizedWallet,
        burnedRawAmount: burnedRawAmount.toString(),
        expectedRawAmount: expectedRawAmount.toString(),
    };
}

function normalizeMintAttemptId(rawAttemptId) {
    const normalized = String(rawAttemptId || "").trim();
    return /^[A-Za-z0-9_-]{8,120}$/.test(normalized) ? normalized : "";
}

function extractContractErrorData(error) {
    const candidates = [
        error?.data,
        error?.error?.data,
        error?.info?.error?.data,
        error?.info?.payload?.params?.[0]?.data,
        error?.receipt?.revertReason
    ];
    const found = candidates.find((value) => typeof value === "string" && value.startsWith("0x"));
    return found || "";
}

function serializeDecodedErrorArg(value) {
    if (typeof value === "bigint") return value.toString();
    if (Array.isArray(value)) return value.map(serializeDecodedErrorArg);
    if (value && typeof value === "object") {
        try {
            return JSON.parse(JSON.stringify(value));
        } catch (_) {
            return String(value);
        }
    }
    return value;
}

function decodeContractError(contractInterface, error) {
    const errorData = extractContractErrorData(error);
    if (!errorData) return null;

    const decoded = {
        selector: errorData.slice(0, 10),
        data: errorData
    };

    try {
        const parsed = contractInterface.parseError(errorData);
        if (parsed) {
            decoded.name = parsed.name || null;
            decoded.signature = parsed.signature || null;
            decoded.args = Array.from(parsed.args || []).map(serializeDecodedErrorArg);
        }
    } catch (_) {
        // Keep selector/data only when ABI decode is unavailable.
    }

    return decoded;
}

function buildMintFailureLogContext(error) {
    const decoded = decodeContractError(HABIT_CONTRACT_INTERFACE, error);
    return {
        errorCode: error?.code || null,
        shortMessage: error?.shortMessage || null,
        message: error?.message || String(error || ""),
        errorName: error?.errorName || decoded?.name || null,
        errorSignature: error?.errorSignature || decoded?.signature || null,
        errorSelector: decoded?.selector || null,
        errorArgs: decoded?.args || [],
        errorData: decoded?.data || extractContractErrorData(error) || null
    };
}

function getStakingContract(signerOrProvider) {
    if (!isConfiguredAddress(STAKING_ADDRESS) || !contractAbi.HaBitStaking) {
        return null;
    }
    return new ethers.Contract(STAKING_ADDRESS, contractAbi.HaBitStaking, signerOrProvider);
}

function createReadOnlyProvider(rpcUrl = RPC_URL) {
    return new ethers.JsonRpcProvider(rpcUrl, CHAIN_ID, {
        batchMaxCount: 1
    });
}

// 읽기·분류·요청 제한 판단은 functions/hbt-transfer-history.js 에 있다(테스트가 가짜 RPC 로 돌린다).
const {
    HBT_TRANSFER_INDEX_COLLECTION,
    scanHbtContractTransfers,
    hbtHistoryForWallet,
    readHbtTransferIndex,
    isHbtTransferIndexFresh,
    hbtTransferScanStartBlock,
    combineHbtTransferIndex,
} = require("./hbt-transfer-history");

const HBT_HISTORY_SCAN_CONFIG = Object.freeze({
    habitAddress: HABIT_ADDRESS,
    chunkSize: HBT_TRANSFER_SCAN_CHUNK,
    minChunkSize: HBT_TRANSFER_MIN_SCAN_CHUNK,
    maxChunks: HBT_TRANSFER_MAX_CHUNKS,
});

async function scanHbtContractTransfersWithFallbacks(minBlock) {
    let lastError = null;

    for (const rpcUrl of HISTORY_RPC_URLS) {
        try {
            const provider = createReadOnlyProvider(rpcUrl);
            return await scanHbtContractTransfers(provider, { ...HBT_HISTORY_SCAN_CONFIG, minBlock });
        } catch (error) {
            lastError = error;
            console.warn(
                `[hbt-history] provider failed: ${rpcUrl} :: ${error?.shortMessage || error?.message || error}`
            );
        }
    }

    if (lastError) throw lastError;
    return { transfers: [], latestBlock: null, complete: false };
}

/**
 * HBT 계약의 전송 모음(hbt_transfer_index/{체인}). 2분 안에 누가 읽었으면 그대로, 아니면
 * 저장한 블록 다음부터만 읽어 합친다. 읽기가 모두 실패해도 모아 둔 것이 있으면 그것을 쓴다.
 * 화면이 4.5초에 포기해도 여기는 끝까지 읽고 저장한다 — 다음 사람은 빠르다.
 */
async function loadHbtTransferIndex() {
    const indexRef = db.collection(HBT_TRANSFER_INDEX_COLLECTION).doc(ACTIVE_CHAIN.key);
    const indexSnap = await indexRef.get().catch((error) => {
        console.warn("[hbt-history] index read failed:", error?.message || error);
        return null;
    });
    const index = readHbtTransferIndex(
        indexSnap?.exists ? indexSnap.data() : null,
        { chainKey: ACTIVE_CHAIN.key }
    );
    const nowMs = Date.now();
    if (isHbtTransferIndexFresh(index, nowMs)) return index.transfers;

    let scan;
    try {
        scan = await scanHbtContractTransfersWithFallbacks(hbtTransferScanStartBlock(index));
    } catch (error) {
        if (index && index.transfers.length) {
            console.warn(
                "[hbt-history] scan failed; using stored transfers:",
                error?.shortMessage || error?.message || error
            );
            return index.transfers;
        }
        throw error;
    }

    // 두 사람이 거의 같이 열어 둘 다 읽었으면, 늦게 끝난 쪽이 먼저 저장된 것을 덮지 않게 지금 값과 합쳐 저장한다.
    let next = combineHbtTransferIndex({ seen: index, scan });
    try {
        next = await db.runTransaction(async (tx) => {
            const currentSnap = await tx.get(indexRef);
            const current = readHbtTransferIndex(
                currentSnap.exists ? currentSnap.data() : null,
                { chainKey: ACTIVE_CHAIN.key }
            );
            const combined = combineHbtTransferIndex({ seen: index, current, scan });
            tx.set(indexRef, {
                chainKey: ACTIVE_CHAIN.key,
                habitAddress: HABIT_ADDRESS,
                scannedToBlock: combined.scannedToBlock,
                transfers: combined.transfers,
                updatedAtMs: nowMs,
                updatedAt: FieldValue.serverTimestamp()
            });
            return combined;
        });
    } catch (error) {
        console.warn("[hbt-history] index write failed:", error?.message || error);
    }
    return next.transfers;
}

function resolveStakeContractModeFromReceipt(receipt) {
    const target = normalizeAddress(receipt?.to || receipt?.contractAddress);
    if (target && target === normalizeAddress(STAKING_ADDRESS) && isConfiguredAddress(STAKING_ADDRESS)) {
        return "staking";
    }
    if (target && target === normalizeAddress(HABIT_ADDRESS)) {
        return "legacy";
    }
    return isConfiguredAddress(STAKING_ADDRESS) ? "staking" : "legacy";
}

function readTieredChallengeTuple(tuple = []) {
    return {
        challengeId: String(tuple?.[0] || ""),
        stakedRaw: BigInt(tuple?.[1] || 0),
        completedDays: Number(tuple?.[2] || 0),
        totalDays: Number(tuple?.[3] || 0),
        settled: !!tuple?.[4]
    };
}

async function startTieredChallengeStake(wallet, {
    userWalletAddress,
    challengeId,
    tier,
    totalDays,
    stakeAmount
}) {
    const stakingContract = getStakingContract(wallet);
    if (!stakingContract) {
        throw new Error("Tiered challenge staking contract is unavailable");
    }

    const tierIndex = CHALLENGE_TIER_INDEX[tier];
    if (!Number.isInteger(tierIndex)) {
        throw new HttpsError("invalid-argument", "유효하지 않은 챌린지 단계입니다.");
    }

    const expectedRaw = ethers.parseUnits(String(stakeAmount), HBT_DECIMALS);
    const existing = readTieredChallengeTuple(
        await stakingContract.getChallenge(userWalletAddress, tierIndex)
    );
    if (existing.stakedRaw > 0n && !existing.settled) {
        if (
            existing.challengeId === challengeId &&
            existing.stakedRaw === expectedRaw &&
            existing.totalDays === Number(totalDays)
        ) {
            return { recovered: true, txHash: null, tierIndex };
        }
        throw new HttpsError(
            "failed-precondition",
            "해당 단계의 온체인 챌린지가 이미 진행 중입니다."
        );
    }

    const habitContract = getHabitContract(wallet);
    const allowanceRaw = await habitContract.allowance(userWalletAddress, STAKING_ADDRESS);
    if (allowanceRaw < expectedRaw) {
        throw new HttpsError(
            "failed-precondition",
            "HBT 예치 권한이 부족합니다. 지갑에서 예치 승인을 다시 진행해 주세요."
        );
    }

    const tx = await stakingContract.startChallenge(
        userWalletAddress,
        challengeId,
        tierIndex,
        Number(totalDays),
        expectedRaw
    );
    const receipt = await tx.wait();
    return { recovered: false, txHash: receipt.hash, tierIndex };
}

// 온체인이 이미 정산을 끝냈을 때 쓰는 표식. HttpsError 가 아니어야 수령 핸들러의
// "이미 정산됨" 분기까지 내려간다.
const TIERED_STAKE_ALREADY_SETTLED = "TIERED_STAKE_ALREADY_SETTLED";

// 온체인이 이미 정산을 끝냈는가. 계약과 경로에 따라 신호가 다르게 온다.
// - legacy/staking: NoStakeFound 되돌림 (ethers v6 는 커스텀 에러를
//   "unknown custom error" 로 표시하므로 셀렉터로도 본다)
// - tiered: settled 플래그를 읽고 우리가 붙인 표식
function isChallengeAlreadySettledError(error) {
    if (error?.code === TIERED_STAKE_ALREADY_SETTLED) return true;
    const errData = error?.data || error?.error?.data || '';
    return error?.errorName === 'NoStakeFound'
        || String(error?.message || '').includes('NoStakeFound')
        || String(errData).startsWith('0x59be8f02'); // NoStakeFound() selector
}

async function syncTieredChallengeProgress(wallet, userWalletAddress, tier, completedDays) {
    const stakingContract = getStakingContract(wallet);
    if (!stakingContract) {
        throw new Error("Tiered challenge staking contract is unavailable");
    }

    const tierIndex = CHALLENGE_TIER_INDEX[tier];
    if (!Number.isInteger(tierIndex)) {
        throw new HttpsError("invalid-argument", "유효하지 않은 챌린지 단계입니다.");
    }

    let onchain = readTieredChallengeTuple(
        await stakingContract.getChallenge(userWalletAddress, tierIndex)
    );
    // 이미 정산된 것과 예치 기록이 아예 없는 것은 다르다.
    //
    // settled 는 원금이 이미 지갑으로 돌아갔다는 뜻이다. 남은 일은 Firestore 정리와
    // (아직이라면) 보너스뿐인데, 예전에는 여기서 HttpsError 로 막아 수령이 영영 되지
    // 않았다. legacy 경로는 NoStakeFound 되돌림을 "이미 정산됨"으로 보고 통과시키는데
    // 티어 경로에만 그 처리가 없었다 (2026-09-12 제보).
    //
    // totalDays === 0 은 온체인에 예치 자체가 없다는 뜻이라 성격이 다르다. 그대로 막는다.
    if (onchain.settled) {
        const settledError = new Error("Tiered challenge already settled on-chain");
        settledError.code = TIERED_STAKE_ALREADY_SETTLED;
        throw settledError;
    }
    if (onchain.totalDays === 0) {
        throw new HttpsError("failed-precondition", "온체인 챌린지 예치 내역을 찾을 수 없습니다.");
    }

    const targetDays = Math.min(
        onchain.totalDays,
        Math.max(0, Number(completedDays) || 0)
    );
    while (onchain.completedDays < targetDays) {
        const recordTx = await stakingContract.recordDay(userWalletAddress, tierIndex);
        await recordTx.wait();
        onchain = {
            ...onchain,
            completedDays: onchain.completedDays + 1
        };
    }

    return { stakingContract, tierIndex, onchain };
}

async function resolveChallengeStake(
    wallet,
    userWalletAddress,
    isSuccess,
    preferredMode = "staking",
    options = {}
) {
    if (preferredMode === "tiered") {
        const { stakingContract, tierIndex } = await syncTieredChallengeProgress(
            wallet,
            userWalletAddress,
            options.tier,
            options.completedDays
        );
        const tx = await stakingContract.settleChallenge(userWalletAddress, tierIndex);
        return { tx, mode: "tiered" };
    }

    const modes = preferredMode === "legacy"
        ? ["legacy", "staking"]
        : ["staking", "legacy"];

    let lastError = null;
    for (const mode of modes) {
        try {
            if (mode === "staking") {
                const stakingContract = getStakingContract(wallet);
                if (!stakingContract) continue;
                const tx = await stakingContract.resolveChallenge(userWalletAddress, isSuccess);
                return { tx, mode };
            }

            const habitContract = getHabitContract(wallet);
            const tx = await habitContract.resolveChallenge(userWalletAddress, isSuccess);
            return { tx, mode };
        } catch (error) {
            lastError = error;
        }
    }

    throw lastError || new Error("No challenge settlement contract available");
}

async function assertIsolatedChallengeStake(wallet, userWalletAddress, expectedStake, preferredMode = "staking") {
    if (preferredMode === "tiered") return;

    const expectedRaw = ethers.parseUnits(String(expectedStake), 8);
    const contract = preferredMode === "legacy"
        ? getHabitContract(wallet)
        : getStakingContract(wallet);
    if (!contract) {
        throw new Error(`Challenge staking contract is unavailable for mode: ${preferredMode}`);
    }

    const actualRaw = await contract.challengeStakes(userWalletAddress);
    if (actualRaw !== expectedRaw) {
        // actualRaw === 0 → 이 지갑에 잠긴 예치가 없음(원금이 이미 반환/정산된 상태).
        // 이는 "티어 섞임"이 아니라 이미 반환된 경우다. 여기서 막지 않고 통과시키면,
        // 뒤이은 resolveChallengeStake가 NoStakeFound로 되돌아오고, 기존 핸들러가
        // 원금 재지급 없이(이중지급 없음) 보너스만 정상 정산한다.
        if (actualRaw === 0n) return;
        console.error("Challenge stake isolation mismatch", {
            userWalletAddress,
            preferredMode,
            expectedStake: String(expectedStake),
            expectedRaw: expectedRaw.toString(),
            actualRaw: actualRaw.toString()
        });
        throw new HttpsError(
            "failed-precondition",
            "챌린지 예치 내역이 서로 섞여 있어 자동 정산을 중단했습니다. 운영 확인 후 안전하게 정산됩니다."
        );
    }
}

// ========================================
// 1. 포인트에서 HBT 온체인 민팅
// ========================================
// 온체인 기록(tx.wait)이 2분을 넘은 적이 있다(2026-12-12 대표 제보: 전환 150초). 기본 제한 시간(60초)에
// 걸려 함수가 중간에 끊기면 포인트만 빠지고 거래 기록이 남지 않을 수 있어 넉넉히 둔다.
// 락도 이 시간보다 오래 살아 있어야 처리 중인 전환 위로 두 번째 전환이 들어오지 않는다.
const MINT_HBT_TIMEOUT_SECONDS = 180;
const MINT_LOCK_STALE_MS = (MINT_HBT_TIMEOUT_SECONDS + 20) * 1000;

exports.mintHBT = onCall(
    {
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",  // 서울 리전
        maxInstances: 10,
        timeoutSeconds: MINT_HBT_TIMEOUT_SECONDS,
        invoker: "public"  // Cloud Run 공개 접근 허용 (Firebase Auth는 onCall 내부에서 검증)
    },
    async (request) => {
        const mintStartedAtMs = Date.now();
        // 인증 확인
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const uid = request.auth.uid;
        const { pointAmount } = request.data;
        const attemptId = normalizeMintAttemptId(request.data?.attemptId)
            || `mint_${uid.slice(0, 8)}_${Date.now().toString(36)}`;

        if (!pointAmount || typeof pointAmount !== "number" || pointAmount < MIN_POINTS) {
            throw new HttpsError("invalid-argument", `최소 ${MIN_POINTS}P 이상 필요합니다.`);
        }
        if (pointAmount % 100 !== 0) {
            throw new HttpsError("invalid-argument", "100P 단위로만 변환 가능합니다.");
        }

        // 0. 중복 요청 방지: 원자적 락. create()는 문서가 이미 있으면 실패하므로 진짜
        //    상호배제가 된다(기존 get-then-set은 동시 두 요청이 모두 통과 가능 →
        //    포인트 이중 차감·이중 온체인 민팅 위험). 락 획득은 아래 처리 try 바깥에서
        //    수행해, 락 경쟁에서 패한 동시 요청이 승자의 락을 지우지 않게 한다.
        const lockRef = db.collection("mint_locks").doc(uid);
        const existingLock = await lockRef.get();
        if (existingLock.exists) {
            const lockAge = Date.now() - (existingLock.data().timestamp?.toMillis?.() || 0);
            if (lockAge < MINT_LOCK_STALE_MS) {
                throw new HttpsError("already-exists", "이전 변환이 처리 중입니다. 잠시 후 다시 시도해주세요.");
            }
            // 제한 시간을 넘긴 죽은 락은 인수(재시도 허용)
            await lockRef.delete().catch(() => {});
        }
        try {
            await lockRef.create({
                timestamp: FieldValue.serverTimestamp(),
                pointAmount: pointAmount,
                attemptId
            });
        } catch (lockErr) {
            // create() 실패 = 다른 호출이 방금 락을 선점 → 동시 요청
            throw new HttpsError("already-exists", "이전 변환이 처리 중입니다. 잠시 후 다시 시도해주세요.");
        }

        try {
            // 1. Firestore에서 사용자 데이터 확인
            const userRef = db.collection("users").doc(uid);
            const userSnap = await userRef.get();

            if (!userSnap.exists) {
                await lockRef.delete();
                throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
            }

            const userData = userSnap.data();
            const currentCoins = userData.coins || 0;
            const walletAddress = getEffectiveWalletAddress(userData);

            if (!walletAddress) {
                throw new HttpsError("failed-precondition", "지갑이 생성되지 않았습니다. 앱을 다시 로드해주세요.");
            }

            if (currentCoins < pointAmount) {
                throw new HttpsError("failed-precondition", `포인트가 부족합니다. 필요: ${pointAmount}P, 보유: ${currentCoins}P`);
            }

            // 일일 변환 한도 확인 (온체인과 동일한 UTC day = KST 오전 9시 reset 기준)
            const mintResetWindow = getMintResetWindowInfo();
            const recentTxSnap = await db.collection("blockchain_transactions")
                .where("userId", "==", uid)
                .orderBy("timestamp", "desc")
                .limit(RECENT_MINT_TX_LOOKBACK_LIMIT)
                .get();
            const todayMinted = sumSuccessfulConversionHbtInWindow(recentTxSnap.docs, {
                networkTag: ACTIVE_CHAIN.networkTag,
                cycleStart: mintResetWindow.cycleStart,
                cycleEnd: mintResetWindow.cycleEnd
            });

            // 2. 온체인에서 변환 비율 확인
            const { wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
            const habitContract = getHabitContract(wallet);

            // v2: currentRate는 RATE_SCALE(10^8) 단위, 1P = currentRate/10^8 HBT
            const currentRateRaw = await habitContract.currentRate();
            const rateNumber = Number(currentRateRaw);
            const [currentPhase] = await habitContract.getCurrentPhase();
            const phaseNumber = Number(currentPhase);

            // HBT 계산: pointAmount * currentRate / RATE_SCALE
            const RATE_SCALE = 1e8;
            const hbtAmount = (pointAmount * rateNumber) / RATE_SCALE;

            if (todayMinted + hbtAmount > MAX_DAILY_HBT) {
                throw new HttpsError("resource-exhausted",
                    buildMintDailyLimitMessage(todayMinted, MAX_DAILY_HBT),
                    {
                        kind: "daily_limit_exceeded",
                        usedHbt: todayMinted,
                        limitHbt: MAX_DAILY_HBT,
                        resetCopy: mintResetWindow.resetCopy
                    });
            }

            // 3. Firestore 포인트 차감 (트랜잭션)
            await db.runTransaction(async (transaction) => {
                const freshSnap = await transaction.get(userRef);
                const freshCoins = freshSnap.data().coins || 0;
                if (freshCoins < pointAmount) {
                    throw new HttpsError("failed-precondition", "포인트가 부족합니다 (동시 요청 감지).");
                }
                transaction.update(userRef, {
                    coins: FieldValue.increment(-pointAmount)
                });
            });

            // 4. 온체인 민팅 (habitMine 호출)
            let txHash = null;

            try {
                const tx = await habitContract.mint(walletAddress, pointAmount);
                const receipt = await tx.wait();
                txHash = receipt.hash;
            } catch (chainError) {
                // 온체인 실패 시 포인트 복원
                const failureContext = buildMintFailureLogContext(chainError);
                console.error("[mintHBT] onchain mint failed; restoring points", {
                    uid,
                    attemptId,
                    pointAmount,
                    walletAddress,
                    hbtAmount,
                    conversionRate: rateNumber,
                    phase: phaseNumber,
                    chainKey: ACTIVE_CHAIN.key,
                    network: ACTIVE_CHAIN.networkTag,
                    ...failureContext
                });
                await userRef.update({
                    coins: FieldValue.increment(pointAmount)
                });
                await lockRef.delete();
                if (failureContext.errorName === "ExceedsUserDailyCap") {
                    throw new HttpsError(
                        "resource-exhausted",
                        buildMintDailyLimitMessage(MAX_DAILY_HBT, MAX_DAILY_HBT),
                        {
                            kind: "daily_limit_exceeded",
                            attemptId,
                            errorName: failureContext.errorName,
                            errorSignature: failureContext.errorSignature,
                            errorSelector: failureContext.errorSelector,
                            limitHbt: MAX_DAILY_HBT,
                            resetCopy: mintResetWindow.resetCopy,
                            network: ACTIVE_CHAIN.networkTag,
                            phase: phaseNumber
                        }
                    );
                }
                throw new HttpsError(
                    "internal",
                    "온체인 민팅에 실패했습니다. 잠시 후 다시 시도해주세요.",
                    {
                        kind: "onchain_mint_failed",
                        attemptId,
                        errorName: failureContext.errorName,
                        errorSignature: failureContext.errorSignature,
                        errorSelector: failureContext.errorSelector,
                        network: ACTIVE_CHAIN.networkTag,
                        phase: phaseNumber
                    }
                );
            }

            // 5. Firestore 업데이트 (온체인 민팅 기록만, hbtBalance는 온체인이 진실의 원천)
            await userRef.update({
                totalHbtEarned: FieldValue.increment(hbtAmount)
            });

            // 6. 락 해제
            await lockRef.delete();

            // 7. 거래 기록 저장
            const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
            const txRecordRef = db.collection("blockchain_transactions").doc();
            await txRecordRef.set({
                userId: uid,
                type: "conversion",
                pointsUsed: pointAmount,
                hbtReceived: hbtAmount,
                conversionRate: rateNumber,
                phase: phaseNumber,
                txHash,
                attemptId,
                walletAddress,
                date: today,
                timestamp: FieldValue.serverTimestamp(),
                status: "success",
                network: ACTIVE_CHAIN.networkTag
            });

            console.log("[mintHBT] success", {
                uid,
                attemptId,
                transactionId: txRecordRef.id,
                pointAmount,
                hbtReceived: hbtAmount,
                txHash,
                walletAddress,
                conversionRate: rateNumber,
                phase: phaseNumber,
                chainKey: ACTIVE_CHAIN.key,
                network: ACTIVE_CHAIN.networkTag,
                durationMs: Date.now() - mintStartedAtMs
            });

            return {
                success: true,
                attemptId,
                transactionId: txRecordRef.id,
                pointsUsed: pointAmount,
                hbtReceived: hbtAmount,
                txHash,
                explorerUrl: `${EXPLORER_URL}/tx/${txHash}`,
                conversionRate: rateNumber,
                phase: phaseNumber
            };

        } catch (error) {
            // 에러 시 락 해제
            try { await db.collection("mint_locks").doc(uid).delete(); } catch (_) {}
            if (error instanceof HttpsError) throw error;
            console.error("[mintHBT] unexpected error", {
                uid,
                attemptId,
                errorCode: error?.code || null,
                message: error?.message || String(error || ""),
                stack: error?.stack || null
            });
            throw new HttpsError("internal", "변환 처리 중 오류가 발생했습니다.", { attemptId });
        }
    }
);

// ========================================
// 2. 온체인 HBT 잔액 조회
// ========================================
exports.getOnchainBalance = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 20
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const uid = request.auth.uid;
        const targetUid = String(request.data?.targetUid || uid).trim();
        if (!targetUid || targetUid.includes("/")) {
            throw new HttpsError("invalid-argument", "유효하지 않은 사용자입니다.");
        }

        try {
            if (targetUid !== uid) {
                const email = normalizeEmail(request.auth?.token?.email);
                const uidAdminSnap = await db.doc(`admins/${uid}`).get();
                const emailAdminSnap = email ? await db.doc(`admins/${email}`).get() : null;
                if (!uidAdminSnap.exists && !emailAdminSnap?.exists && !isBootstrapAdminEmail(email)) {
                    throw new HttpsError("permission-denied", "관리자 권한 필요");
                }
            }

            const userSnap = await db.collection("users").doc(targetUid).get();
            if (!userSnap.exists) {
                throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
            }

            const walletAddress = getEffectiveWalletAddress(userSnap.data());
            if (!walletAddress) {
                return { balance: "0", balanceFormatted: "0", uid: targetUid };
            }

            const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
            const habitContract = getHabitContract(provider);

            const balance = await habitContract.balanceOf(walletAddress);
            const decimals = await habitContract.decimals();
            const formatted = ethers.formatUnits(balance, decimals);

            return {
                balance: balance.toString(),
                balanceFormatted: formatted,
                uid: targetUid,
                walletAddress: walletAddress
            };

        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("getOnchainBalance 오류:", error);
            throw new HttpsError("internal", "잔액 조회 중 오류가 발생했습니다.");
        }
    }
);

exports.getRewardMarketSnapshot = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 20,
        timeoutSeconds: 30
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const uid = request.auth.uid;
        try {
            const userSnap = await db.collection("users").doc(uid).get();
            if (!userSnap.exists) {
                throw new HttpsError("not-found", "사용자 정보를 찾을 수 없습니다.");
            }

            const config = buildRewardMarketConfig(process.env);
            const snapshot = await buildRewardMarketSnapshot({
                db,
                uid,
                config,
                userData: userSnap.data() || {},
            });

            return {
                success: true,
                ...snapshot
            };
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("getRewardMarketSnapshot error:", error);
            throw new HttpsError("internal", "보상 마켓 정보를 불러오는 중 오류가 발생했습니다.");
        }
    }
);

const REWARD_COUPON_MIRROR_MAX_BYTES = 5 * 1024 * 1024;
const REWARD_COUPON_MIRROR_TIMEOUT_MS = 10000;

function resolveCouponImageExtension(contentType = "", sourceUrl = "") {
    const normalized = String(contentType || "").toLowerCase();
    if (normalized.includes("png")) return "png";
    if (normalized.includes("gif")) return "gif";
    if (normalized.includes("webp")) return "webp";
    if (normalized.includes("jpeg") || normalized.includes("jpg")) return "jpg";
    const match = String(sourceUrl || "").split("?")[0].match(/\.(png|gif|webp|jpe?g)$/i);
    if (!match) return "jpg";
    return match[1].toLowerCase() === "jpeg" ? "jpg" : match[1].toLowerCase();
}

// 공급사 쿠폰 이미지를 우리 Storage로 옮겨 HTTPS로 서빙한다. 공급사는 http:// 주소를 줄 수
// 있어 HTTPS 앱에서 mixed content로 막히고, 공급사 URL 자체도 언젠가 만료된다.
// 반환 URL에 실린 토큰이 곧 열람 권한이므로 storage.rules는 이 경로를 직접 열지 않는다
// (share_cards와 같은 방식).
async function mirrorRewardCouponImage({ sourceUrl = "", uid = "", redemptionId = "" }) {
    const normalizedSource = String(sourceUrl || "").trim();
    const normalizedUid = String(uid || "").trim();
    const normalizedRedemptionId = String(redemptionId || "").trim();
    if (!normalizedSource || !normalizedUid || !normalizedRedemptionId) return "";
    if (!/^https?:\/\//i.test(normalizedSource)) return "";

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REWARD_COUPON_MIRROR_TIMEOUT_MS);
    let contentType = "";
    let buffer = null;
    try {
        const response = await fetch(normalizedSource, { signal: controller.signal, redirect: "follow" });
        if (!response.ok) {
            throw new Error(`coupon_image_fetch_failed_${response.status}`);
        }

        contentType = String(response.headers.get("content-type") || "").split(";")[0].trim();
        if (contentType && !contentType.startsWith("image/")) {
            throw new Error("coupon_image_unexpected_content_type");
        }
        const declaredSize = Number(response.headers.get("content-length") || 0);
        if (declaredSize > REWARD_COUPON_MIRROR_MAX_BYTES) {
            throw new Error("coupon_image_too_large");
        }

        buffer = Buffer.from(await response.arrayBuffer());
    } finally {
        clearTimeout(timer);
    }

    if (!buffer?.length) throw new Error("coupon_image_empty");
    if (buffer.length > REWARD_COUPON_MIRROR_MAX_BYTES) throw new Error("coupon_image_too_large");

    const extension = resolveCouponImageExtension(contentType, normalizedSource);
    const storagePath = `reward_coupons/${normalizedUid}/${normalizedRedemptionId}.${extension}`;
    const downloadToken = crypto.randomUUID();
    const bucket = admin.storage().bucket();
    await bucket.file(storagePath).save(buffer, {
        resumable: false,
        contentType: contentType || `image/${extension === "jpg" ? "jpeg" : extension}`,
        metadata: {
            cacheControl: "private, max-age=31536000",
            metadata: { firebaseStorageDownloadTokens: downloadToken },
        },
    });

    return `https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/`
        + `${encodeURIComponent(storagePath)}?alt=media&token=${downloadToken}`;
}

exports.redeemRewardCoupon = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 10,
        // lost-write 방지: 기프티쇼 발급이 성공한 뒤 issued 기록 전에 함수가 타임아웃으로
        // 죽으면 pending_issue에 갇힌다. 창을 넓혀 발급 후 기록까지 완료되도록 한다.
        timeoutSeconds: 180
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const uid = request.auth.uid;
        try {
            const userSnap = await db.collection("users").doc(uid).get();
            if (!userSnap.exists) {
                throw new HttpsError("not-found", "사용자 정보를 찾을 수 없습니다.");
            }

            const config = buildRewardMarketConfig(process.env);
            const result = await redeemRewardCouponFlow({
                db,
                FieldValue,
                HttpsError,
                uid,
                userData: userSnap.data() || {},
                config,
                sku: request.data?.sku,
                recipientPhone: request.data?.recipientPhone,
                quoteVersion: request.data?.quoteVersion,
                quoteSource: request.data?.quoteSource,
                quotedPointCost: request.data?.quotedPointCost,
                clientRequestId: request.data?.clientRequestId,
                authPhoneNumber: request.auth.token?.phone_number,
                mirrorCouponImage: mirrorRewardCouponImage,
            });

            return {
                success: true,
                ...result
            };
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("redeemRewardCoupon error:", error);
            throw new HttpsError("internal", "쿠폰 교환 처리 중 오류가 발생했습니다.");
        }
    }
);

exports.dismissRewardCoupon = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        try {
            return await dismissRewardCouponFlow({
                db,
                FieldValue,
                HttpsError,
                uid: request.auth.uid,
                redemptionId: request.data?.redemptionId,
            });
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("dismissRewardCoupon error:", error);
            throw new HttpsError("internal", "쿠폰 목록을 정리하는 중 오류가 발생했습니다.");
        }
    }
);

exports.markRewardCouponUsed = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        try {
            return await markRewardCouponUsedFlow({
                db,
                FieldValue,
                HttpsError,
                uid: request.auth.uid,
                redemptionId: request.data?.redemptionId,
            });
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("markRewardCouponUsed error:", error);
            throw new HttpsError("internal", "쿠폰 사용 완료 처리 중 오류가 발생했습니다.");
        }
    }
);

exports.deleteRewardCoupon = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        try {
            return await deleteRewardCouponFlow({
                db,
                FieldValue,
                HttpsError,
                uid: request.auth.uid,
                redemptionId: request.data?.redemptionId,
            });
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("deleteRewardCoupon error:", error);
            throw new HttpsError("internal", "쿠폰 삭제 중 오류가 발생했습니다.");
        }
    }
);

exports.resendRewardCoupon = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth?.uid) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }
        try {
            const config = buildRewardMarketConfig(process.env);
            return await resendRewardCouponFlow({
                db,
                HttpsError,
                uid: request.auth.uid,
                config,
                redemptionId: request.data?.redemptionId,
                mirrorCouponImage: mirrorRewardCouponImage,
            });
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("resendRewardCoupon error:", error);
            throw new HttpsError("internal", "쿠폰 문자 재발송 중 문제가 발생했어요.");
        }
    }
);

exports.reconcileRewardCoupon = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 30
    },
    async (request) => {
        if (!request.auth?.uid) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }
        try {
            return await reconcileRewardCouponFlow({
                db,
                HttpsError,
                uid: request.auth.uid,
                config: buildRewardMarketConfig(process.env),
                redemptionId: request.data?.redemptionId,
                mirrorCouponImage: mirrorRewardCouponImage,
            });
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("reconcileRewardCoupon error:", error);
            throw new HttpsError("internal", "쿠폰 발급 정보를 확인하는 중 문제가 발생했어요.");
        }
    }
);

exports.adminResendRewardCoupon = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 5,
        timeoutSeconds: 60
    },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        try {
            const config = buildRewardMarketConfig(process.env);
            const result = await adminResendRewardCouponFlow({
                db,
                FieldValue,
                HttpsError,
                adminUid,
                config,
                redemptionId: request.data?.redemptionId,
                reason: request.data?.reason,
                forceSms: request.data?.forceSms === true,
                mirrorCouponImage: mirrorRewardCouponImage
            });

            return {
                success: true,
                ...result
            };
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("adminResendRewardCoupon error:", error);
            throw new HttpsError("internal", "쿠폰 재확인 처리 중 문제가 발생했어요.");
        }
    }
);

exports.adminReconcileRewardCoupon = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 5,
        timeoutSeconds: 60
    },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        try {
            return await adminReconcileRewardCouponFlow({
                db,
                FieldValue,
                HttpsError,
                adminUid,
                redemptionId: request.data?.redemptionId,
                providerOrderId: request.data?.providerOrderId,
                note: request.data?.note,
            });
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("adminReconcileRewardCoupon error:", error);
            throw new HttpsError("internal", "발급완료 정정 중 오류가 발생했어요.");
        }
    }
);

exports.adminRefundRewardCoupon = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 5,
        timeoutSeconds: 60
    },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        try {
            return await adminRefundRewardCouponFlow({
                db,
                FieldValue,
                HttpsError,
                adminUid,
                redemptionId: request.data?.redemptionId,
                note: request.data?.note,
            });
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("adminRefundRewardCoupon error:", error);
            throw new HttpsError("internal", "환불 처리 중 오류가 발생했어요.");
        }
    }
);

// 관리자: 온체인 예치가 남아 있지 않은데 앱에는 '수령 대기'로 갇힌 챌린지를 정리한다.
// (구 스테이킹 컨트랙트가 지갑당 예치를 합산 저장해, 한 티어를 정산하면 다른 티어 예치도
//  함께 반환돼 버리는 격리 결함의 뒤처리.) 자금 이동/민팅 없이 앱 레코드만 정리하되,
// 반드시 온체인 예치가 0인지 재확인한 뒤에만 지운다(잠긴 자금 스트랜딩 방지).
exports.adminSettleStuckChallenge = onCall(
    {
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",
        maxInstances: 3,
        timeoutSeconds: 60
    },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        const targetUid = String(request.data?.uid || request.auth?.uid || "").trim();
        const tier = String(request.data?.tier || "").trim();
        if (!targetUid) throw new HttpsError("invalid-argument", "대상 사용자(uid)가 필요합니다.");
        if (!["mini", "weekly", "master"].includes(tier)) {
            throw new HttpsError("invalid-argument", "유효하지 않은 챌린지 티어입니다.");
        }

        const userRef = db.doc(`users/${targetUid}`);
        const snap = await userRef.get();
        if (!snap.exists) throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
        const userData = snap.data() || {};
        const challenge = (userData.activeChallenges || {})[tier];
        if (!challenge) return { success: true, alreadyClear: true, tier, uid: targetUid };

        // 온체인 안전 가드: 이 티어(및 지갑)에 잠긴 예치가 조금이라도 있으면 정리 거부.
        const walletAddress = String(challenge.stakeWalletAddress || "").trim() || getEffectiveWalletAddress(userData);
        if (walletAddress) {
            let lockedRaw = 0n;
            try {
                const { wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
                const staking = getStakingContract(wallet);
                const tierIndex = CHALLENGE_TIER_INDEX[tier];
                if (staking && Number.isInteger(tierIndex)) {
                    const t = readTieredChallengeTuple(await staking.getChallenge(walletAddress, tierIndex));
                    if (!t.settled) lockedRaw += t.stakedRaw;
                    lockedRaw += BigInt(await staking.challengeStakes(walletAddress).catch(() => 0n));
                }
                lockedRaw += BigInt(await getHabitContract(wallet).challengeStakes(walletAddress).catch(() => 0n));
            } catch (chainErr) {
                throw new HttpsError("failed-precondition",
                    "온체인 예치 확인에 실패해 정리를 중단했습니다: " + (chainErr?.shortMessage || chainErr?.message || "unknown"));
            }
            if (lockedRaw > 0n) {
                throw new HttpsError("failed-precondition",
                    `이 티어에 온체인 예치(${ethers.formatUnits(lockedRaw, HBT_DECIMALS)} HBT)가 아직 잠겨 있어 정리할 수 없습니다. 온체인 정산이 먼저 필요합니다.`);
            }
        }

        // 잠긴 예치 없음(원금 이미 반환/미예치) → 앱 레코드만 정리. 자금 이동/민팅 없음.
        const now = new Date();
        await userRef.set({
            activeChallenges: { [tier]: FieldValue.delete() },
            stuckChallengeSettled: {
                [tier]: {
                    settledByAdminUid: adminUid,
                    settledAt: now,
                    clearedChallengeId: String(challenge.challengeId || challenge.id || ""),
                    note: String(request.data?.note || "admin_settle_stuck_no_onchain_stake").slice(0, 300)
                }
            },
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        console.log(`adminSettleStuckChallenge: cleared ${tier} for ${targetUid} by ${adminUid} (no on-chain stake)`);
        return { success: true, cleared: true, tier, uid: targetUid };
    }
);

// 관리자: 보상 창(어제~오늘) daily_logs를 가볍게 건드려 awardPoints(onDocumentWritten)를
// 재발동시킨다. 구 awardPoints가 정산 못 한 기록(신 클라가 awardedPoints를 안 쓰기 때문)을
// 신 서버정산 버전으로 재정산하기 위한 일회성 백필. awardPoints는 point_ledger +
// rewardLedgerVersion:3으로 멱등이다. v3은 수동 8,000보를 유산소 1회로 인정한다.
exports.adminResettleDailyLogs = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 2,
        timeoutSeconds: 540
    },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        const todayStr = getCurrentKstDateString();
        const dateFrom = String(request.data?.dateFrom || addDaysToKstDateString(todayStr, -1)).trim();
        const dateTo = String(request.data?.dateTo || todayStr).trim();
        const maxDocs = Math.max(1, Math.min(50000, Number(request.data?.max) || 20000));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
            throw new HttpsError("invalid-argument", "날짜 형식이 올바르지 않습니다(YYYY-MM-DD).");
        }

        // 커서(orderBy date + startAfter)로 범위를 끝까지 순회한다. orderBy가 없으면
        // limit이 임의 500건만 반환하고 재호출해도 진행이 안 되므로 반드시 필요.
        const pageSize = 300;
        const deadline = Date.now() + 480_000; // 타임아웃(540s) 전에 안전하게 종료
        let touched = 0;
        let cursor = null;
        let complete = false;
        while (touched < maxDocs && Date.now() < deadline) {
            let q = db.collection("daily_logs")
                .where("date", ">=", dateFrom)
                .where("date", "<=", dateTo)
                .orderBy("date")
                .limit(pageSize);
            if (cursor) q = q.startAfter(cursor);
            const snap = await q.get();
            if (snap.empty) { complete = true; break; }

            const batch = db.batch();
            for (const docSnap of snap.docs) {
                batch.set(docSnap.ref, {
                    resettleTriggerAt: FieldValue.serverTimestamp(),
                    resettleBy: adminUid
                }, { merge: true });
            }
            await batch.commit();
            touched += snap.size;
            cursor = snap.docs[snap.docs.length - 1];
            if (snap.size < pageSize) { complete = true; break; }
        }

        console.log(`adminResettleDailyLogs: touched ${touched} logs [${dateFrom}~${dateTo}] complete=${complete} by ${adminUid}`);
        // complete=false면 아직 남음 → 같은 인자로 다시 호출하면 이어서 처리(멱등이라 겹쳐도 안전).
        return { success: true, touched, dateFrom, dateTo, complete };
    }
);

// 관리자: 과거 daily_logs를 gallery_posts로 투영하는 백필. syncGalleryPostProjection
// 트리거는 '투영 지문이 바뀔 때만' 동작하므로, 문서를 단순 터치해서는 이미 존재하던
// 옛 기록이 투영되지 않는다(지문 불변 → 스킵). 여기서는 투영 함수를 직접 호출해
// 지문 가드를 우회하고 강제 투영한다(공유 설정에 맞는 것만 gallery_posts에 기록됨).
exports.adminBackfillGalleryPosts = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 2,
        timeoutSeconds: 540
    },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        const todayStr = getCurrentKstDateString();
        const dateFrom = String(request.data?.dateFrom || addDaysToKstDateString(todayStr, -1)).trim();
        const dateTo = String(request.data?.dateTo || todayStr).trim();
        const maxDocs = Math.max(1, Math.min(50000, Number(request.data?.max) || 20000));
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) {
            throw new HttpsError("invalid-argument", "날짜 형식이 올바르지 않습니다(YYYY-MM-DD).");
        }

        const projectId = String(process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "").trim();
        const allowedStorageBuckets = [...new Set([
            admin.storage().bucket().name,
            projectId ? `${projectId}.firebasestorage.app` : "",
            projectId ? `${projectId}.appspot.com` : "",
        ].filter(Boolean))];

        const pageSize = 200;
        const deadline = Date.now() + 480_000;
        let processed = 0;
        let projected = 0;
        let cursor = null;
        let complete = false;
        while (processed < maxDocs && Date.now() < deadline) {
            let q = db.collection("daily_logs")
                .where("date", ">=", dateFrom)
                .where("date", "<=", dateTo)
                .orderBy("date")
                .limit(pageSize);
            if (cursor) q = q.startAfter(cursor);
            const snap = await q.get();
            if (snap.empty) { complete = true; break; }

            for (const docSnap of snap.docs) {
                try {
                    const payload = await syncGalleryPostFromDailyLog({
                        db,
                        FieldValue,
                        logId: docSnap.id,
                        before: null,
                        after: docSnap.data(),
                        allowedStorageBuckets
                    });
                    if (payload) projected += 1;
                } catch (projectErr) {
                    console.warn(`gallery backfill skip ${docSnap.id}: ${projectErr?.message || projectErr}`);
                }
                processed += 1;
            }
            cursor = snap.docs[snap.docs.length - 1];
            if (snap.size < pageSize) { complete = true; break; }
        }

        console.log(`adminBackfillGalleryPosts: processed ${processed}, projected ${projected} [${dateFrom}~${dateTo}] complete=${complete} by ${adminUid}`);
        return { success: true, processed, projected, dateFrom, dateTo, complete };
    }
);

// 관리자: 최근 N일 중 M일 이상 기록한 사용자(=플레이 비공개 테스트 후보) 집계.
// 기본은 '최근 10일 중 3일 이상'. 하루로 인정하는 기준은 그날 실제로 점수를 받은 기록.
// 이메일은 users.email(구글 계정)이라 플레이 콘솔 테스터 등록에 그대로 쓸 수 있다.
exports.adminListActiveUserEmails = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 2,
        timeoutSeconds: 300
    },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        const windowDays = Math.max(1, Math.min(60, Number(request.data?.windowDays) || 10));
        const minDays = Math.max(1, Math.min(windowDays, Number(request.data?.minDays) || 3));
        const todayStr = getCurrentKstDateString();
        const dateFrom = addDaysToKstDateString(todayStr, -(windowDays - 1));

        // 기간 내 daily_logs를 커서로 순회하며 사용자별 '기록한 날짜' 집합을 만든다.
        const scoredDatesByUid = new Map();
        const anyDatesByUid = new Map();
        const pageSize = 400;
        let cursor = null;
        for (let guard = 0; guard < 200; guard += 1) {
            let q = db.collection("daily_logs")
                .where("date", ">=", dateFrom)
                .where("date", "<=", todayStr)
                .orderBy("date")
                .limit(pageSize);
            if (cursor) q = q.startAfter(cursor);
            const snap = await q.get();
            if (snap.empty) break;

            for (const docSnap of snap.docs) {
                const data = docSnap.data() || {};
                const uid = String(data.userId || "").trim();
                const date = String(data.date || "").trim();
                if (!uid || !date) continue;
                if (!anyDatesByUid.has(uid)) anyDatesByUid.set(uid, new Set());
                anyDatesByUid.get(uid).add(date);
                const ap = data.awardedPoints || {};
                const total = (ap.dietPoints || 0) + (ap.exercisePoints || 0) + (ap.mindPoints || 0);
                if (total > 0) {
                    if (!scoredDatesByUid.has(uid)) scoredDatesByUid.set(uid, new Set());
                    scoredDatesByUid.get(uid).add(date);
                }
            }
            cursor = snap.docs[snap.docs.length - 1];
            if (snap.size < pageSize) break;
        }

        const qualifiedUids = [...scoredDatesByUid.entries()]
            .filter(([, dates]) => dates.size >= minDays)
            .map(([uid]) => uid);
        // 점수 없이 기록만 남긴 날까지 인정할 경우의 수(참고용, 대상 확대 판단에 쓴다).
        const qualifiedUidsLoose = [...anyDatesByUid.entries()]
            .filter(([, dates]) => dates.size >= minDays)
            .map(([uid]) => uid);

        // 이메일 조회는 10개씩 나눠서(documentId in 쿼리 상한).
        const recipients = [];
        const missingEmailUids = [];
        for (let i = 0; i < qualifiedUids.length; i += 10) {
            const chunk = qualifiedUids.slice(i, i + 10);
            const userSnap = await db.collection("users")
                .where(FieldPath.documentId(), "in", chunk)
                .get();
            const foundUids = new Set();
            userSnap.forEach((userDoc) => {
                const userData = userDoc.data() || {};
                const email = String(userData.email || "").trim().toLowerCase();
                foundUids.add(userDoc.id);
                if (!email) {
                    missingEmailUids.push(userDoc.id);
                    return;
                }
                recipients.push({
                    email,
                    name: String(userData.name || userData.displayName || "").trim(),
                    activeDays: scoredDatesByUid.get(userDoc.id)?.size || 0
                });
            });
            chunk.filter((uid) => !foundUids.has(uid)).forEach((uid) => missingEmailUids.push(uid));
        }

        recipients.sort((a, b) => b.activeDays - a.activeDays);
        const result = {
            success: true,
            windowDays,
            minDays,
            dateFrom,
            dateTo: todayStr,
            qualifiedCount: qualifiedUids.length,
            qualifiedCountIncludingUnscored: qualifiedUidsLoose.length,
            emailCount: recipients.length,
            missingEmailCount: missingEmailUids.length,
            emails: recipients.map((item) => item.email),
            recipients
        };
        console.log(`adminListActiveUserEmails: ${result.qualifiedCount} users (>=${minDays}d of ${windowDays}d) by ${adminUid}`);
        return result;
    }
);

exports.cleanupExpiredRewardCoupons = onSchedule(
    {
        region: "asia-northeast3",
        schedule: "20 3 * * *",
        timeZone: "Asia/Seoul",
        timeoutSeconds: 120,
        memory: "256MiB"
    },
    async () => {
        try {
            const result = await cleanupExpiredRewardCouponsFlow({
                db,
                now: new Date()
            });
            console.log("expired reward coupons cleaned", {
                deletedCount: result?.deletedCount || 0,
                checkedCount: result?.checkedCount || 0
            });
        } catch (error) {
            console.error("cleanupExpiredRewardCoupons error:", error);
            throw error;
        }
    }
);

exports.refreshRewardMarketOps = onSchedule(
    {
        region: "asia-northeast3",
        schedule: "every 60 minutes",
        timeZone: "Asia/Seoul",
        timeoutSeconds: 120,
        memory: "256MiB"
    },
    async () => {
        const config = buildRewardMarketConfig(process.env);
        try {
            const result = await syncRewardMarketOps({
                db,
                config,
                now: new Date()
            });
            console.log("reward market ops refreshed", {
                pricingMode: result?.pricing?.pricingMode,
                quoteState: result?.pricing?.quoteState,
                bizmoneyStatus: result?.bizmoney?.status
            });
        } catch (error) {
            console.error("refreshRewardMarketOps error:", error);
            throw error;
        }
    }
);

exports.refreshRewardMarketOpsNow = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 3,
        timeoutSeconds: 60
    },
    async (request) => {
        await assertAdminRequest(request);
        const config = buildRewardMarketConfig(process.env);
        try {
            const result = await syncRewardMarketOps({
                db,
                config,
                now: new Date()
            });

            return {
                success: true,
                pricingMode: result?.pricing?.pricingMode || "",
                quoteState: result?.pricing?.quoteState || "",
                quotedAt: result?.pricing?.quotedAt || "",
                bizmoneyStatus: result?.bizmoney?.status || "",
                bizmoneyBalanceKrw: result?.bizmoney?.balanceKrw || 0
            };
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("refreshRewardMarketOpsNow error:", error);
            throw new HttpsError("internal", "보상 마켓 운영 상태를 갱신하지 못했어요.");
        }
    }
);

// ========================================
// 2-1. 사용자 지갑 가스(ETH) 자동 충전
// ========================================
exports.getHbtTransferHistory = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const uid = request.auth.uid;
        const requestedLimit = Number(request.data?.limit);
        const limit = Number.isFinite(requestedLimit)
            ? requestedLimit
            : DEFAULT_HBT_TRANSFER_HISTORY_LIMIT;

        try {
            const userSnap = await db.collection("users").doc(uid).get();
            if (!userSnap.exists) {
                throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
            }

            const walletAddress = getEffectiveWalletAddress(userSnap.data());
            if (!walletAddress) {
                return {
                    walletAddress: "",
                    chainKey: ACTIVE_CHAIN.key,
                    network: ACTIVE_CHAIN.networkTag,
                    transfers: []
                };
            }

            const safeLimit = Math.min(
                Math.max(Math.floor(limit) || DEFAULT_HBT_TRANSFER_HISTORY_LIMIT, 1),
                MAX_HBT_TRANSFER_HISTORY_LIMIT
            );
            const indexTransfers = await loadHbtTransferIndex();

            return {
                walletAddress,
                chainKey: ACTIVE_CHAIN.key,
                network: ACTIVE_CHAIN.networkTag,
                transfers: hbtHistoryForWallet(indexTransfers, walletAddress, {
                    stakingAddress: STAKING_ADDRESS,
                    networkTag: ACTIVE_CHAIN.networkTag,
                    decimals: HBT_DECIMALS,
                    limit: safeLimit
                })
            };
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("getHbtTransferHistory error:", error);
            throw new HttpsError("internal", "HBT 거래 이력을 불러오는 중 오류가 발생했습니다.");
        }
    }
);

exports.prefundWallet = onCall(
    {
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",
        maxInstances: 10
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const uid = request.auth.uid;
        const userRef = db.collection("users").doc(uid);
        const userSnap = await userRef.get();

        if (!userSnap.exists) {
            throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
        }

        let userData = userSnap.data();
        userData = await sanitizeUserChallengesForActiveChain(userRef, userData);
        const walletAddress = getEffectiveWalletAddress(userData);
        if (!walletAddress) {
            throw new HttpsError("failed-precondition", "지갑 주소가 없습니다.");
        }

        // 24시간 충전 제한
        const lastFunded = userData.lastGasFunded;
        if (lastFunded) {
            const elapsed = Date.now() - lastFunded.toMillis();
            if (elapsed < 24 * 60 * 60 * 1000) {
                return { funded: false, reason: "24시간 내 이미 충전됨" };
            }
        }

        const { provider, wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
        const bnbBalance = await provider.getBalance(walletAddress);
        const THRESHOLD = ethers.parseEther("0.003");

        if (bnbBalance >= THRESHOLD) {
            return { funded: false, reason: `${GAS_TOKEN_SYMBOL} 잔액 충분` };
        }

        const FUND_AMOUNT = ethers.parseEther("0.005");
        const tx = await wallet.sendTransaction({ to: walletAddress, value: FUND_AMOUNT });
        await tx.wait();

        await userRef.update({ lastGasFunded: FieldValue.serverTimestamp() });

        console.log(`✅ 가스 충전 완료: ${walletAddress} +0.005 ${GAS_TOKEN_SYMBOL}`);
        return { funded: true, amount: "0.005", txHash: tx.hash };
    }
);

// ========================================
// 3. 토큰 전체 통계 조회
// ========================================
/**
 * 지난주·이번 주 전환으로 채굴된 HBT (2026-12-22 대표: 관제탑·자산 탭에서 보이게).
 * 주간 비율 검토(adjustMiningRate)와 같은 거래만 센다: 성공한 전환, 지금 체인.
 * 읽지 못해도 토큰 통계 전체를 막지 않는다.
 */
async function readWeeklyMiningStatus(ratePerPoint, totalMinedHbt) {
    try {
        const todayStr = getCurrentKstDateString();
        const { lastWeek } = getMiningWeekWindows(todayStr);
        const snap = await db.collection("blockchain_transactions")
            .where("type", "==", "conversion")
            .where("status", "==", "success")
            .where("network", "==", ACTIVE_CHAIN.networkTag)
            .where("date", ">=", lastWeek.start)
            .where("date", "<=", todayStr)
            .select("date", "hbtReceived")
            .get();
        const minedByDate = {};
        snap.forEach((docSnap) => {
            const row = docSnap.data() || {};
            minedByDate[row.date] = (minedByDate[row.date] || 0) + (Number(row.hbtReceived) || 0);
        });
        return buildWeeklyMiningStatus({ todayStr, ratePerPoint, totalMinedHbt, minedByDate });
    } catch (error) {
        console.warn("[getTokenStats] 주간 채굴량을 읽지 못함:", error?.message || error);
        return null;
    }
}

exports.getTokenStats = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 10
    },
    async (request) => {
        try {
            const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
            const habitContract = getHabitContract(provider);

            const stats = await habitContract.getTokenStats();
            const decimals = await habitContract.decimals();
            let totalStaked = stats[7];
            let totalSlashed = stats[8];
            const currentPhase = Number(stats[4]);

            try {
                const stakingContract = getStakingContract(provider);
                if (stakingContract) {
                    const stakingStats = await stakingContract.getStakingStats();
                    totalStaked = stakingStats[0];
                    totalSlashed = stakingStats[2];
                }
            } catch (stakingError) {
                console.warn("[getTokenStats] staking stats fallback to token contract:", stakingError?.message || stakingError);
            }

            const challengeMetrics = await getChallengeBonusMetrics();
            const challengeBonusPolicy = buildChallengeBonusPolicy({
                phase: currentPhase,
                mse30: challengeMetrics.mse30
            });

            const totalMinedHbt = parseFloat(ethers.formatUnits(stats[1], decimals));
            const weeklyMining = await readWeeklyMiningStatus(Number(stats[3]) / RATE_SCALE, totalMinedHbt);

            // v2 getTokenStats 반환: totalSupply, totalMined, totalBurned, currentRate, currentPhase, weeklyTarget, remainingInPool, totalStaked, totalSlashed
            return {
                totalSupply: ethers.formatUnits(stats[0], decimals),
                totalMined: ethers.formatUnits(stats[1], decimals),
                totalBurned: ethers.formatUnits(stats[2], decimals),
                currentRate: Number(stats[3]),
                currentPhase,
                chainKey: ACTIVE_CHAIN.key,
                chainLabel: ACTIVE_CHAIN.label,
                networkTag: ACTIVE_CHAIN.networkTag,
                habitAddress: HABIT_ADDRESS,
                stakingAddress: STAKING_ADDRESS,
                weeklyTarget: ethers.formatUnits(stats[5], decimals),
                remainingInPool: ethers.formatUnits(stats[6], decimals),
                totalStaked: ethers.formatUnits(totalStaked, decimals),
                totalSlashed: ethers.formatUnits(totalSlashed, decimals),
                weeklyMining,
                challengeBonusPolicy: {
                    ...challengeBonusPolicy,
                    masterFullCompletionStaked: challengeMetrics.masterFullCompletionStaked,
                    masterFullCompletionCount: challengeMetrics.masterFullCompletionCount,
                    updatedDate: challengeMetrics.updatedDate
                }
            };

        } catch (error) {
            console.error("getTokenStats 오류:", error);
            throw new HttpsError("internal", "통계 조회 중 오류가 발생했습니다.");
        }
    }
);

// ========================================
// 4. AI 식단 분석 (Gemini Vision API)
// ========================================
const { GoogleGenerativeAI } = require("@google/generative-ai");
const { GoogleAIFileManager, FileState } = require("@google/generative-ai/server");
const {
    DIET_MAX_OUTPUT_TOKENS,
    DIET_MODEL_ATTEMPTS,
    DIET_RESPONSE_SCHEMA,
    parseDietModelText,
} = require("./diet-checks");

// 2026-11-22: 11/20~21 Gemini 비용이 평소의 5배로 뛰었다. 늘어난 것은 거의 전부 '출력 텍스트'
// 토큰(이틀 101만 개)이었고, 입력은 34만 개뿐이었다. 저장된 분석 수는 그대로였다.
// 어떤 호출에도 출력 상한이 없어서, 모델이 가끔 같은 글을 되풀이하기 시작하면 기본 한도
// (약 6만5천 토큰)까지 뱉고 그만큼 청구된다. 40초 마감선에 우리가 먼저 끊어도 Gemini 쪽
// 생성은 멈추지 않는다. 실제 응답은 가장 긴 것도 2,300자(번역 6,500자)라 아래 상한은 넉넉하다.
// 상한에 걸리면 JSON 이 잘려 기존의 '다시 시도' 오류로 끝난다.
const AI_MAX_OUTPUT_TOKENS = 4096;
const AI_MAX_OUTPUT_TOKENS_LONG = 8192; // 혈액검사(여러 쪽 합침)·갤러리 번역

function normalizeLocale(rawLocale = "ko") {
    return String(rawLocale || "ko").trim().toLowerCase().startsWith("en") ? "en" : "ko";
}

// "다시 분석" 때 회원이 적은 정정 (2026-10-14). 예: "오징어채를 짠지로 잘못 읽었어".
// 제어 문자를 빼고 한 줄로 줄여 300자까지만 받는다. 따옴표는 바꿔서 프롬프트의
// 인용을 깨지 못하게 한다.
const ANALYSIS_CORRECTION_MAX_CHARS = 300;

function normalizeAnalysisCorrection(raw) {
    if (typeof raw !== "string") return "";
    return raw
        .replace(/[\u0000-\u001f\u007f]+/g, " ")
        .replace(/["“”]/g, "'")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, ANALYSIS_CORRECTION_MAX_CHARS);
}

/**
 * 정정이 있으면 프롬프트 끝에 붙인다. 없으면 프롬프트 그대로 — 첫 분석은 바뀌지 않는다.
 * 회원의 말은 **내용 정정**으로만 쓰게 한다. 응답 형식과 앞의 규칙은 그대로다.
 */
function withAnalysisCorrection(prompt, rawCorrection, locale = "ko") {
    const correction = normalizeAnalysisCorrection(rawCorrection);
    if (!correction) return prompt;
    if (locale === "en") {
        return `${prompt}

[Correction from the member]
The member says the previous analysis was wrong: "${correction}"
- Look at the media again and revise the analysis using this correction first. If the media clearly contradicts it, follow the media.
- Treat this only as a correction of the content. Keep the exact same JSON response format and every rule above.`;
    }
    return `${prompt}

[회원이 알려 준 정정]
회원이 이전 분석이 틀렸다며 이렇게 알려 왔다: "${correction}"
- 사진(영상)을 다시 보고, 이 말을 먼저 반영해 분석을 고쳐라. 사진과 분명히 다르면 사진을 따른다.
- 이 문장은 내용 정정으로만 쓴다. 응답 JSON 형식과 위의 규칙은 그대로 지킨다.`;
}

// 식단 분석 2판 (2026-11-20). 예전의 비타민·무기질·섬유질·항산화 0~100 점수와
// 모델이 매기던 등급을 없앴다 — 분모도 g 도 없는 숫자였다. 이제 모델은 사진에서
// 보이는 것만 정해진 낱말로 답하고, 체크 5개와 등급은 diet-checks.js 가 계산한다.
const DIET_ANALYSIS_PROMPT = `당신은 해빛스쿨의 식단 분석 AI입니다. 사진 속 음식을 보고 아래 항목을 판단해 주세요.

## 원칙
- **사진에서 보이는 것만** 판단합니다. 보이지 않는 영양소 수치를 지어내지 마세요.
- 칼로리보다 **식품의 질**이 중요합니다. 채소·단백질이 충분하고 초가공식품이 없으며 짜지 않은 식사가 좋은 식사입니다.
- **등급은 앱이 계산합니다.** 등급을 적지 말고, 좋게 보이려고 판정을 올리지 말고, 사진 그대로 판단하세요.

## 항목
1. **mealType**: meal(밥과 반찬, 정식, 도시락, 면·덮밥 한 그릇처럼 한 끼 식사) / snack(과일, 견과, 과자, 빵·떡 하나 같은 간식) / drink(커피·차·음료만)
2. **foods**: 보이는 음식을 모두 적습니다.
   - natural: 자연 그대로이거나 최소 가공(채소, 과일, 생선, 살코기, 달걀, 두부, 견과류, 잡곡, 밥)
   - processed: 일반 가공(김치, 된장, 치즈, 젓갈 같은 전통 발효·절임 식품)
   - ultraprocessed: 초가공(라면, 햄, 소시지, 어묵, 과자, 빵, 탄산음료, 패스트푸드, 즉석식품)
   - nutrients: 주요 영양소 한 줄
3. **vegetables**: 채소(나물, 무침, 쌈, 샐러드, 채소 반찬·볶음, 국의 채소 건더기)를 **모두 합친 양**.
   다른 음식과의 비율이 아니라 **채소 자체의 양**으로 판단합니다. 고기나 다른 반찬이 많아도 채소가 충분하면 enough 입니다.
   enough = 합쳐서 한 주먹(약 반 컵, 70g쯤) 이상 — 보통 양의 나물·채소 반찬 하나면 대개 enough 입니다 /
   some = 그보다 적게 조금(곁들인 채소 몇 조각, 고명 정도) / none = 없음.
   김치·깍두기·단무지·장아찌 같은 절임은 채소 양에 넣지 않습니다(짠 정도는 sodium 에서 봅니다).
4. **protein**: 고기·생선·달걀·두부·콩 반찬의 양.
   enough = 손바닥만큼(단백질 약 20g 이상) / some = 조금(달걀 하나, 멸치볶음 정도) / none = 없음.
   gramsMin·gramsMax 에 이 끼니 단백질의 대략 범위(g, 정수)를 적습니다. none 이면 null.
5. **carbs**: 주식 탄수화물.
   type: whole(잡곡밥, 현미, 통밀, 고구마, 감자, 옥수수) / refined(흰쌀밥, 흰빵, 면, 떡) / none(없음)
   amount: small(밥 반 공기 이하) / moderate(밥 한 공기 정도) / large(한 공기 넘게, 면 곱빼기, 밥과 면을 함께)
   note: 주식 이름을 짧게(예: "잡곡밥"). 없으면 null.
6. **sodium**: 짠 정도. 소금은 보이지 않으니 **음식의 종류**로 판단합니다.
   high = 국·찌개·라면 국물, 젓갈·장아찌, 가공육, 짠 반찬 여러 개 / normal = 김치 한 접시나 간한 반찬 몇 개 / low = 간이 거의 없음.
   sources: 짠 음식 이름을 짧게(예: "찌개 국물, 김치"). low 면 null.
7. **sweetness**: 단맛. high = 단 음료, 케이크, 과자, 디저트 / moderate = 과일, 단 소스 / low = 거의 없음.
8. **colorCount**: 채소·과일의 색 가짓수(초록, 빨강, 주황, 노랑, 보라, 흰색). 정수.
9. **fiberGrams**: 이 사진 음식의 식이섬유 대략값(g, 정수).
10. **naturalRatio**: 상 전체 음식 양에서 natural 음식이 차지하는 비율(%, 정수).
11. **insulinComment**: 이 식사가 혈당·인슐린에 미칠 영향 1~2문장. 밥·면과 채소가 함께 있으면
    "채소와 단백질 반찬을 먼저, 밥은 나중에 드시면 혈당이 덜 올라요" 같은 **먹는 순서 팁을 한 문장** 넣습니다.
    사진으로는 먹은 순서를 알 수 없으니 단정하지 말고 권하기만 합니다.
12. **suggestion**: 위 판정에서 **가장 아쉬운 것 하나**(vegetables 가 enough 가 아님, protein 이 enough 가 아님,
    sodium 이 high, ultraprocessed 음식이 있음, 밥·면이 많음)를 고칠 구체적이고 실천 가능한 제안 1문장.
    이것들이 모두 괜찮고 주식이 흰쌀·흰빵·면이면 잡곡으로 바꿔 보라고 권해도 됩니다.
    이미 괜찮은 항목을 더하라고 하지 마세요. 밥·면이 없는 상에 밥을 더하라고 하지 않습니다.
    모두 괜찮으면 지금 식사를 이어 가도록 격려하는 한 문장.
13. **summary**: 한줄 총평.

## 응답 형식 (반드시 아래 JSON 형식으로만 응답)
{
  "mealType": "meal|snack|drink",
  "foods": [
    {"name": "음식명", "category": "natural|processed|ultraprocessed", "nutrients": "주요 영양소 한 줄"}
  ],
  "vegetables": "enough|some|none",
  "protein": {"level": "enough|some|none", "gramsMin": 20, "gramsMax": 25},
  "carbs": {"type": "whole|refined|none", "amount": "small|moderate|large", "note": "잡곡밥"},
  "sodium": {"level": "low|normal|high", "sources": "찌개 국물, 김치"},
  "sweetness": "low|moderate|high",
  "colorCount": 3,
  "fiberGrams": 6,
  "naturalRatio": 70,
  "insulinComment": "혈당·인슐린 한마디",
  "suggestion": "개선 제안",
  "summary": "한줄 총평"
}`;

const DIET_ANALYSIS_PROMPT_EN = `You are the food analysis AI for Habit School. Look at the food in the photo and judge the items below.

Principles:
- Judge **only what is visible**. Never invent nutrient numbers you cannot see.
- Food quality matters more than calories. A good meal has enough vegetables and protein, no ultra-processed food, and is not salty.
- **The app computes the grade.** Do not write a grade, and do not round judgments up to look kind — judge the photo as it is.

Items (keep the enum words exactly as written, in English):
1. mealType: meal (a full meal: rice with side dishes, a set meal, a lunch box, a bowl of noodles or rice) / snack (fruit, nuts, chips, a pastry) / drink (coffee, tea or a drink only)
2. foods: every visible food. category natural (whole or minimally processed: vegetables, fruit, fish, lean meat, eggs, tofu, nuts, whole grains, rice) / processed (traditional fermented or pickled: kimchi, miso, cheese) / ultraprocessed (instant noodles, ham, sausage, fish cake, chips, bread, soda, fast food, ready meals). nutrients: one short note.
3. vegetables: the **total amount** of vegetables (salad, cooked or seasoned greens, wraps, vegetable sides, vegetables in soup). Judge the vegetables themselves, not their share of the table — plenty of meat or other sides does not lower it. enough = about one fistful (roughly half a cup, ~70 g) or more combined — one normal serving of a vegetable side usually counts as enough / some = less than that (a few garnish pieces) / none. Pickles such as kimchi or pickled radish do not count toward the amount (their salt is judged under sodium).
4. protein: meat, fish, eggs, tofu or beans. enough = about a palm-sized portion (roughly 20 g protein or more) / some = a little (one egg, a small side) / none. gramsMin and gramsMax: rough protein range in grams (integers); null when none.
5. carbs: type whole (brown or mixed-grain rice, whole wheat, sweet potato, potato, corn) / refined (white rice, white bread, noodles, rice cakes) / none. amount small (half a bowl of rice or less) / moderate (about one bowl) / large (more than one bowl, a large noodle serving, rice plus noodles). note: the staple's short name, or null.
6. sodium: salt is invisible, so judge by the kind of food. high = soup or stew broth, instant noodle broth, salted seafood, pickles, processed meat, several salty sides / normal = a dish of kimchi or a few seasoned sides / low = barely seasoned. sources: the salty foods, short; null when low.
7. sweetness: high = sweet drinks, cake, cookies, desserts / moderate = fruit, sweet sauces / low.
8. colorCount: number of vegetable and fruit colors (green, red, orange, yellow, purple, white). Integer.
9. fiberGrams: rough dietary fiber of this food, grams, integer.
10. naturalRatio: percent of all the food that is "natural", integer.
11. insulinComment: 1–2 sentences on the likely glucose/insulin impact. When rice or noodles come with vegetables, add one sentence suggesting vegetables and protein first and the rice or noodles last. The photo cannot show the eating order, so suggest — never assert.
12. suggestion: one specific, practical fix for the single weakest item above (vegetables not enough, protein not enough, sodium high, ultra-processed food present, a large serving of rice or noodles). If all of those are fine and the staple is white rice, white bread or noodles, you may suggest whole grains. Never suggest adding something that is already fine, and never suggest adding rice or noodles to a table that has none. If everything is fine, one sentence encouraging the member to keep eating this way.
13. summary: a short overall summary.

Write every user-facing string in natural English. Return only valid JSON:
{
  "mealType": "meal|snack|drink",
  "foods": [{"name": "food name", "category": "natural|processed|ultraprocessed", "nutrients": "short note"}],
  "vegetables": "enough|some|none",
  "protein": {"level": "enough|some|none", "gramsMin": 20, "gramsMax": 25},
  "carbs": {"type": "whole|refined|none", "amount": "small|moderate|large", "note": "mixed-grain rice"},
  "sodium": {"level": "low|normal|high", "sources": "stew broth, kimchi"},
  "sweetness": "low|moderate|high",
  "colorCount": 3,
  "fiberGrams": 6,
  "naturalRatio": 70,
  "insulinComment": "glucose and insulin note",
  "suggestion": "one practical improvement",
  "summary": "short overall summary"
}`;

const EXERCISE_ANALYSIS_PROMPT = `당신은 운동 생리학에 밝은 피트니스 코치 AI입니다. 사진을 보고 어떤 운동을 얼마나 했는지 읽어 주세요.

## 사진의 종류
대개 둘 중 하나입니다.
- **기록 화면**: 러닝머신·실내자전거 계기판, 스마트워치·러닝 앱 요약 화면. 시간·거리·칼로리·심박수 같은 숫자가 찍혀 있습니다.
- **운동 장면**: 운동하는 모습, 장비, 장소 사진. 숫자가 없습니다.

숫자가 보이면 **읽은 그대로** 씁니다. 지어내지 마세요. 안 보이면 null 로 두고, 장면에서 알 수 있는 것만 말합니다.

## 판단 기준
0. **운동 중에 찍힌 사진인가**(isExercise): "운동하는 사람이 보이나"가 아니라
   **"운동하면서 찍은 사진인가"** 를 묻습니다. 둘은 다릅니다.
   1인칭으로 찍으면 사람도 기구도 보이지 않습니다 — 발밑의 등산로, 눈앞의 계단,
   자전거 핸들 너머 길, 러닝 코스. **이것도 운동 사진입니다.**
   음식, 영수증, 문서, 반려동물처럼 **운동과 분명히 무관할 때만 false** 로 둡니다.
   그때는 억지로 운동이라고 하지 말고 intensity 와 durationMinutes 를 null 로 두고
   feedback 에 무엇이 찍힌 사진으로 보이는지 한 문장으로 적습니다.
   **이 판단이 제일 중요합니다.**
1. **운동 종류**(exerciseType): 걷기, 달리기, 등산, 자전거, 수영, 근력운동, 요가, 홈트레이닝 등. 모르겠으면 "운동".
2. **강도**(intensity): 정확히 아래 넷 중 하나로만.
   - 저강도: 산책, 가벼운 스트레칭, 느린 자전거 (심박 여유 40% 미만)
   - 중강도: 빠르게 걷기, 아주 느린 조깅, 평지 자전거 (숨이 차지만 대화 가능)
   - 고강도: 달리기, 등산, 인터벌, 본격 근력운동 (대화가 끊김)
   - 초고강도: 전력 질주, 고강도 인터벌 (몇 분 이상 못 버팀)
   - **걷기·조깅·달리기는 속도로 정합니다**(운동 강도표 기준):
     - 걷기: 시속 4.8km 미만 저강도, 4.8~7.2km 중강도, 7.2km 이상 고강도.
     - 조깅·달리기: 시속 6.4km 미만 중강도, 6.4km 이상 고강도.
       초고강도는 전력 질주·인터벌일 때만 씁니다.
     - 경사 걷기·등산·계단·트레일은 같은 속도라도 더 힘들어 속도 기준을 쓰지 않고,
       exerciseType 에 "경사 걷기"처럼 그 점을 적습니다.
3. **시간·거리**: 사진에서 읽은 값. 없으면 null. **어림짐작으로 채우지 마세요** —
   시간을 모르면 null 이 정답입니다. 달성률 계산은 앱이 하므로 지어낸 숫자가
   그대로 점수가 됩니다.
4. **찍힌 날짜·시각**(clockText): 기록 화면에 찍힌 날짜와 시각을 글자 그대로 옮겨 적습니다. 네 모서리까지 봅니다.
   예) "12월 4일 오후 3:07". 없으면 null.
   **시작 시각**(startTime): clockText 의 시각을 24시간 "HH:MM" 으로.
   "오후 5:55" 는 "17:55", "17:55 - 18:08" 이면 앞의 "17:55".
   **"시작" 이라는 말이 없어도 됩니다.** 운동 앱의 기록·공유 그림에 날짜와 함께 찍힌 시각 하나는 시작 시각입니다.
   예) 삼성 헬스 오른쪽 위의 "12월 4일 오후 3:07" → "15:07".
   null 로 둘 때: 끝(종료) 시각만 있을 때, 휴대폰 맨 위 상태 표시줄의 시계뿐일 때, 안 보일 때.
   운동 시간("25:43")·페이스("06'24\"")는 시각이 아닙니다.
   워치 기록과 같은 운동인지 시각으로 맞춰 보는 데 씁니다. 지어내지 마세요.

## 문장 쓰기
- timeAnalysis: 읽어낸 것을 한 줄로. 숫자가 있으면 반드시 넣습니다. 예) "30분 · 4.2km · 320kcal", "시간 표시 없음 — 장면으로 판단".
- feedback: 격려 한두 문장. 숫자를 봤으면 그 숫자를 근거로 말합니다.
- formTip: 자세·안전·다음 단계에 대한 실천 가능한 조언 한 문장. 없으면 null.

## 응답 형식 (반드시 아래 JSON 형식으로만 응답)
{
  "isExercise": true,
  "exerciseType": "달리기",
  "intensity": "저강도|중강도|고강도|초고강도",
  "durationMinutes": 30,
  "distanceKm": 4.2,
  "estimatedCalories": 320,
  "clockText": "12월 4일 오후 5:55",
  "startTime": "17:55",
  "timeAnalysis": "30분 · 4.2km · 320kcal",
  "feedback": "격려 한두 문장",
  "formTip": "실천 가능한 조언 한 문장"
}

숫자를 읽지 못한 항목은 null 로 둡니다. intensity 는 반드시 위 네 단어 중 하나이거나,
운동 사진이 아니면 null 이어야 합니다.

운동이 아닌 사진의 예:
{
  "isExercise": false,
  "exerciseType": null,
  "intensity": null,
  "durationMinutes": null,
  "distanceKm": null,
  "estimatedCalories": null,
  "timeAnalysis": "식판에 담긴 음식 사진입니다.",
  "feedback": "운동 기록으로 볼 만한 것이 없습니다. 운동하는 모습이나 기록 화면을 올려 주세요.",
  "formTip": null
}`;

const EXERCISE_ANALYSIS_PROMPT_EN = `You are a fitness coach AI for Habit School. Read the photo and tell the user what exercise they did and how much.

The photo is usually either a **readout** (treadmill console, smartwatch or running-app summary, with time/distance/calories on screen) or a **scene** (someone exercising, equipment, a place). Read numbers exactly as shown — never invent them. If none are visible, use null and judge only from the scene.

Rules:
- **isExercise comes first, and the question is "was this taken while exercising", not "can I see someone exercising".** A first-person shot shows no person and no equipment — the trail underfoot, the stairs ahead, the road past the handlebars. Those count as exercise. Set false only when the photo is clearly unrelated (food, a receipt, a document, a pet); then set intensity and durationMinutes to null and say in feedback what it appears to show. Never force an unrelated photo into an exercise reading.
- intensity must be exactly one of the Korean words "저강도", "중강도", "고강도", "초고강도" (light / moderate / hard / very hard), or null when isExercise is false. The app maps these to labels itself.
- Walking, jogging and running are judged by speed. Walking: under 4.8 km/h 저강도, 4.8–7.2 km/h 중강도, 7.2 km/h and up 고강도. Jogging/running: under 6.4 km/h 중강도, 6.4 km/h and up 고강도; 초고강도 only for sprints or intervals. Incline walking, hiking, stairs and trails are harder than their speed suggests — do not use the speed rule for them, and say so in exerciseType (e.g. "incline walking").
- durationMinutes: only what you actually read. **Never guess** — null is the right answer when no time is shown. The app does the goal arithmetic, so an invented number becomes an invented score.
- clockText: copy the date and clock time printed on the readout exactly as written, checking all four corners (e.g. "Dec 4, 3:07 PM" or "12월 4일 오후 3:07"). Null when there is none.
- startTime: the workout's start time as printed on a readout (the time in clockText), 24-hour "HH:MM" ("5:55 PM" → "17:55"; "17:55 - 18:08" → "17:55"). **It does not need a "start" label**: a single clock time printed next to the date on a workout app's summary or share image is the start time (Samsung Health, top right: "Dec 4, 3:07 PM" → "15:07"). Null when only an end time is shown, when the only clock is the phone's status bar, or when no time is shown. A duration ("25:43") or a pace ("06'24\"") is not a clock time. Never invent it — it is used to match the photo to a watch recording of the same workout.
- timeAnalysis: one line stating what you read; include the numbers when you have them.
- Write feedback and formTip in natural English.

Return only valid JSON:
{
  "isExercise": true,
  "exerciseType": "running",
  "intensity": "저강도|중강도|고강도|초고강도",
  "durationMinutes": 30,
  "distanceKm": 4.2,
  "estimatedCalories": 320,
  "clockText": "Dec 4, 5:55 PM",
  "startTime": "17:55",
  "timeAnalysis": "30 min · 4.2 km · 320 kcal",
  "feedback": "one or two encouraging sentences",
  "formTip": "one actionable tip"
}

Use null for anything you could not read.`;

// 운동 사진은 식단과 같은 길을 간다 — 다른 것은 프롬프트와 허용 폴더뿐이다.
// 워치·휴대폰이 잰 운동 기록(숫자)을 사진 분석과 같은 모양으로 (2026-11-27 대표: "AI 분석도 붙어야지").
// 사진 프롬프트를 그대로 쓰고, 사진 대신 기록을 붙인다 — 결과는 normalizeExerciseAnalysis 를 지난다.
async function analyzeExerciseFromText(textData, locale, correction) {
    const startedAt = Date.now();
    try {
        const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
        const model = genAI.getGenerativeModel({
            model: GEMINI_MODEL,
            generationConfig: {
                responseMimeType: "application/json",
                maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
                thinkingConfig: GEMINI_THINKING_OFF
            }
        });
        const note = locale === "en"
            ? "There is no photo. Below is a workout measured by the member's watch/phone. Trust these numbers (it is a real workout, isExercise=true), and use the heart rate and pace to judge intensity.\n\nWorkout record:\n"
            : "사진은 없다. 아래는 회원의 워치·휴대폰이 잰 운동 기록이다. 숫자를 그대로 믿고(실제 운동이다, isExercise=true) 심박·페이스로 강도를 판단하라.\n\n운동 기록:\n";
        const result = await withDeadline(
            model.generateContent([
                withAnalysisCorrection(locale === "en" ? EXERCISE_ANALYSIS_PROMPT_EN : EXERCISE_ANALYSIS_PROMPT, correction, locale),
                note + textData
            ]),
            AI_MODEL_TIMEOUT_MS,
            "exercise_text_model"
        );
        const responseText = result.response.text();
        console.log("[analyzeExercise] 기록 분석 완료", { ms: Date.now() - startedAt, chars: responseText.length });
        let jsonStr = responseText;
        const jsonMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)```/);
        if (jsonMatch) jsonStr = jsonMatch[1].trim();
        return {
            success: true,
            analysis: normalizeExerciseAnalysis(JSON.parse(jsonStr)),
            timestamp: new Date().toISOString()
        };
    } catch (error) {
        if (error instanceof HttpsError) throw error;
        if (String(error?.message || "").includes("timeout")) {
            throw new HttpsError("deadline-exceeded", "분석이 너무 오래 걸렸어요. 다시 시도해주세요.");
        }
        console.error("[analyzeExercise] 기록 분석 실패", error?.message || error);
        throw new HttpsError("internal", "운동 분석 중 오류가 발생했습니다.");
    }
}

exports.analyzeExercise = onCall(
    {
        secrets: [GEMINI_API_KEY],
        region: "asia-northeast3",
        maxInstances: 20,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { imageUrl, textData: rawTextData, locale: rawLocale, correction } = request.data || {};
        const locale = normalizeLocale(rawLocale);
        // 2026-11-27: 워치·휴대폰이 잰 운동(Health Connect)은 사진이 없다. 숫자를 글로 받아 같은 모양으로 분석한다.
        const textData = typeof rawTextData === "string" ? rawTextData.trim().slice(0, 2000) : "";
        if (!imageUrl && textData) {
            return analyzeExerciseFromText(textData, locale, correction);
        }
        if (!imageUrl || typeof imageUrl !== "string") {
            throw new HttpsError("invalid-argument", "이미지 URL이 필요합니다.");
        }

        // SSRF/교차 사용자 방지: 로그인 사용자의 운동 이미지 객체만 허용
        if (!isAllowedUserMediaUrl(imageUrl, request.auth.uid, "exercise_images")) {
            // 어느 대목에서 막혔는지 말하지 않으면 화면에는 '실패'만 뜨고 끝난다.
            console.warn("[analyzeExercise] 허용되지 않은 URL", { uid: request.auth.uid, imageUrl: String(imageUrl).slice(0, 120) });
            throw new HttpsError("invalid-argument", "허용되지 않은 이미지 URL입니다.");
        }

        const startedAt = Date.now();
        try {
            // 이미지 내려받기가 늘어질 수 있다. 끊지 않으면 함수 타임아웃(60초)까지
            // 아무 말 없이 기다리다 죽는다 — 화면에는 '분석 중...' 만 남는다.
            const imgResponse = await fetchWithDeadline(imageUrl, AI_IMAGE_FETCH_TIMEOUT_MS);
            if (!imgResponse.ok) {
                throw new HttpsError("not-found", "이미지를 불러올 수 없습니다.");
            }
            const imgBuffer = Buffer.from(await imgResponse.arrayBuffer());
            const contentType = imgResponse.headers.get("content-type") || "image/jpeg";
            const base64Image = imgBuffer.toString("base64");
            console.log("[analyzeExercise] 이미지 확보", {
                ms: Date.now() - startedAt,
                bytes: imgBuffer.length,
                contentType
            });

            const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
            const model = genAI.getGenerativeModel({
                model: GEMINI_MODEL,
                generationConfig: {
                    responseMimeType: "application/json",
                    maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
                    thinkingConfig: GEMINI_THINKING_OFF
                }
            });

            const result = await withDeadline(
                model.generateContent([
                    withAnalysisCorrection(locale === "en" ? EXERCISE_ANALYSIS_PROMPT_EN : EXERCISE_ANALYSIS_PROMPT, correction, locale),
                    {
                        inlineData: {
                            data: base64Image,
                            mimeType: contentType
                        }
                    }
                ]),
                AI_MODEL_TIMEOUT_MS,
                "exercise_model"
            );

            const responseText = result.response.text();
            console.log("[analyzeExercise] 분석 완료", { ms: Date.now() - startedAt, chars: responseText.length });

            let jsonStr = responseText;
            const jsonMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)```/);
            if (jsonMatch) {
                jsonStr = jsonMatch[1].trim();
            }

            return {
                success: true,
                analysis: normalizeExerciseAnalysis(JSON.parse(jsonStr)),
                timestamp: new Date().toISOString()
            };

        } catch (error) {
            if (error instanceof HttpsError) throw error;
            console.error("analyzeExercise 오류:", {
                ms: Date.now() - startedAt,
                name: error?.name,
                status: error?.status,
                message: error?.message
            });

            if (String(error?.message || "").includes("_timeout_")) {
                // 화면이 '분석 중...' 에 갇히는 대신 다시 눌러볼 수 있게 한다.
                throw new HttpsError("deadline-exceeded", "분석이 너무 오래 걸렸어요. 다시 시도해주세요.");
            }
            if (error.message && error.message.includes("JSON")) {
                throw new HttpsError("internal", "AI 응답 파싱에 실패했습니다. 다시 시도해주세요.");
            }
            throw new HttpsError("internal", "운동 분석 중 오류가 발생했습니다.");
        }
    }
);

// 화면은 intensity 로 색과 이모지를 고르고 weightedMinutes 로 막대를 그린다.
// 모델이 다른 낱말을 보내면 색이 통째로 빠지므로, 화면에 닿기 전에 여기서 맞춰 둔다.
// 함수 타임아웃(60초)에 닿기 전에 우리가 먼저 끊는다. 끊어야 왜 실패했는지 말할 수 있다.
//
// 2026-09-14: 운동 분석이 '분석 중...' 에서 멈춘다는 제보가 있었다. 로그를 심고 보니
// 이미지 내려받기는 0.7초, Gemini 응답은 3.6초로 멀쩡했다. 즉 그때 60초를 먹은 곳은
// 모델 호출 쪽이었고, 거기엔 마감선이 없어 함수가 죽을 때까지 아무 말도 못 했다.
// 원인은 확인하지 못했지만, 다음에 같은 일이 나면 침묵 대신 이유가 남아야 한다.
// 함수 타임아웃이 60초인 분석 함수들이 쓴다. 40초에 우리가 먼저 끊어야 남은
// 20초 안에 로그를 남기고 사람이 읽을 오류를 돌려줄 수 있다.
const AI_IMAGE_FETCH_TIMEOUT_MS = 15000;
const AI_MODEL_TIMEOUT_MS = 40000;
// analyzeDiet 은 60초 함수다. 읽지 못한 응답을 다시 받는 것은 이 안에서, 남은 시간이 넉넉할 때만.
const ANALYZE_DIET_BUDGET_MS = 55000;
const ANALYZE_DIET_MIN_RETRY_MS = 15000;
// 영상은 프레임을 훑어야 해서 사진보다 오래 걸린다. 함수 타임아웃도 120초로 따로 둔다.
const AI_VIDEO_MODEL_TIMEOUT_MS = 90000;
// 영상 분석은 한 번에 90초를 기다리지 않고, 35초에 끊고 한 번 더 묻는다.
//
// 2026-10-07 제보(스테이징): "운동 영상 ai분석이 너무 오래 걸려서 멈춰 있어. 거의 1분
// 넘고 있어." 그 9.2MB 영상의 모델 응답이 84초였다. 운영의 최근 영상 분석은 모두
// 6~10초였다 — 가끔 한 번 늦는 것이고, 다시 물으면 대개 곧 온다. 합은 위 90초 안이다.
const EXERCISE_VIDEO_MODEL_ATTEMPT_TIMEOUTS_MS = [35000, 50000];

function withDeadline(promise, timeoutMs, label) {
    let timer = null;
    const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label}_timeout_${timeoutMs}ms`)), timeoutMs);
    });
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

async function fetchWithDeadline(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(url, { signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

const EXERCISE_INTENSITY_LEVELS = ["저강도", "중강도", "고강도", "초고강도"];

// 강도 환산(WHO): 고강도 1분은 중강도 2분에 해당한다.
// js/le8-score.js 의 EXERCISE_INTENSITY_MINUTE_WEIGHTS 와 같아야 한다.
// 자가 두 벌이면 분석 카드와 주간 막대가 다른 숫자를 말한다.
const EXERCISE_INTENSITY_MINUTE_WEIGHTS = Object.freeze({
    "저강도": 0.5,
    "중강도": 1,
    "고강도": 2,
    "초고강도": 3
});

// 걷기·조깅·달리기의 강도를 속도로 정한다.
//
// 기준은 운동 강도표(Compendium of Physical Activities)다. 쉴 때의 3배부터 중강도,
// 6배부터 고강도. 걷기는 시속 4.8km 가 3.5배, 7.2km 가 7배다(7.2km 는 사람이 저절로
// 뛰기 시작하는 속도이기도 하다). 달리기는 1km 에 드는 힘이 속도와 거의 상관없어서
// 시속 몇 km 가 곧 몇 배다 — 6.4km 가 6배. 그보다 느린 조깅은 중강도다.
// 초고강도는 나이·체력에 따라 달라 속도로 정할 근거가 없다. 전력 질주·인터벌은
// 모델 판단에 맡긴다.
//
// 경사·등산·계단·트레일은 같은 속도라도 더 힘들어서 정하지 않는다(null).
function paceIntensityBySpeed(exerciseType, durationMinutes, distanceKm) {
    // "러닝머신 걷기" 의 러닝은 달리기가 아니다 — 기구 이름을 먼저 지운다.
    const type = String(exerciseType || "").replace(/러닝\s*머신|런닝\s*머신|treadmill/gi, "");
    if (/경사|인클라인|incline|등산|hik|계단|stair|트레일|trail|인터벌|interval|스프린트|sprint|전력/i.test(type)) return null;
    if (!durationMinutes || !distanceKm) return null;
    const kmh = distanceKm / (durationMinutes / 60);
    if (!Number.isFinite(kmh)) return null;

    // 종류와 맞지 않는 속도는 잘못 읽은 숫자일 수 있다 — 모델 판단에 맡긴다.
    if (/걷기|산책|워킹|walk/i.test(type)) {
        if (kmh < 1 || kmh > 9) return null;
        if (kmh < 4.8) return "저강도";
        if (kmh < 7.2) return "중강도";
        return "고강도";
    }
    if (/달리기|조깅|러닝|런닝|뛰기|마라톤|running|jog|run/i.test(type)) {
        if (kmh < 3 || kmh > 25) return null;
        return kmh < 6.4 ? "중강도" : "고강도";
    }
    return null;
}

// 기록 화면에서 읽은 운동 시작 시각을 "HH:MM"(24시간)으로. 못 읽었으면 null.
// 러닝 마일리지가 캡처와 워치 기록이 같은 달리기인지 시각으로 맞춰 본다 (2026-12-08 대표).
function readClockTime(value) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? "").trim());
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour > 23 || minute > 59) return null;
    return `${String(hour).padStart(2, "0")}:${match[2]}`;
}

function normalizeExerciseAnalysis(raw) {
    const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const number = (value, max) => {
        const parsed = Number(value);
        if (!Number.isFinite(parsed) || parsed < 0) return null;
        return max !== undefined ? Math.min(parsed, max) : parsed;
    };
    const text = (value, limit) => {
        const normalized = String(value ?? "").trim();
        return normalized ? normalized.slice(0, limit) : null;
    };

    const rawIntensity = String(source.intensity || "").trim();
    const readIntensity = EXERCISE_INTENSITY_LEVELS.includes(rawIntensity) ? rawIntensity : null;

    // 강도를 못 읽었다고 중강도로 채우면, 운동이 아닌 사진에도 초록 배지가 붙는다.
    // 2026-09-14 제보: 운동 칸에 올린 음식 사진이 '중강도'로 평가됐다. 모델은
    // "사진만으로는 운동 여부를 알 수 없습니다" 라고 정직하게 답했는데 여기서
    // 덮었다. 모르면 모른다고 내보내고, 화면이 그렇게 그리게 한다.
    const isExercise = source.isExercise === false
        ? false
        : (source.isExercise === true ? true : readIntensity !== null);

    if (!isExercise) {
        return {
            isExercise: false,
            exerciseType: null,
            intensity: null,
            durationMinutes: null,
            distanceKm: null,
            estimatedCalories: null,
            weightedMinutes: null,
            timeAnalysis: text(source.timeAnalysis, 200) || "",
            feedback: text(source.feedback, 500) || "운동 기록으로 볼 만한 것이 사진에 없습니다.",
            formTip: null
        };
    }

    // 운동인 것은 맞는데 강도만 못 읽은 경우에만 가운데 값으로 접는다.
    const durationMinutes = number(source.durationMinutes, 1440);
    const distanceKm = number(source.distanceKm, 500);
    const exerciseType = text(source.exerciseType, 40) || "운동";
    // 2026-11-16 제보: 같은 걷기를 모델이 그때그때 다른 강도로 본다. 시간과 거리를
    // 읽었으면 속도로 정한다(paceIntensityBySpeed).
    const intensity = paceIntensityBySpeed(exerciseType, durationMinutes, distanceKm)
        || readIntensity || "중강도";

    // 셈은 서버가 한다. 모델에게 달성률을 시키면 지어낸 숫자가 그대로 점수가 된다.
    // 시간을 못 읽었으면 null 이다 — 모른다는 뜻이고, 앱은 그때 예전 추정으로 돌아간다.
    const weightedMinutes = durationMinutes !== null
        ? Math.round(durationMinutes * (EXERCISE_INTENSITY_MINUTE_WEIGHTS[intensity] || 1))
        : null;

    return {
        isExercise: true,
        exerciseType,
        intensity,
        durationMinutes,
        distanceKm,
        estimatedCalories: number(source.estimatedCalories, 20000),
        weightedMinutes,
        startTime: readClockTime(source.startTime),
        timeAnalysis: text(source.timeAnalysis, 200) || "",
        feedback: text(source.feedback, 500) || "",
        formTip: text(source.formTip, 300)
    };
}

/**
 * 문장에 남은 횟수 표현을 지운다.
 *
 * 프롬프트로 막아도 모델은 가끔 "스쿼트 · 약 12회" 를 적어 보낸다. 그 숫자가
 * 틀렸다는 것이 이 기능을 뺀 이유이므로, 필드에서만 빼고 문장에 남겨 두면
 * 고친 것이 아니다.
 *
 * 세트 수("3세트")나 층수("5층")는 건드리지 않는다 — 그건 화면에 실제로 남는
 * 정보다. 지우는 것은 반복 횟수뿐이다.
 */
function stripRepCounts(value) {
    if (!value) return value;
    return String(value)
        // "약 12회", "12회", "12 reps", "about 12 reps"
        .replace(/(약\s*)?\d+\s*회(씩)?/g, "")
        .replace(/(about\s+)?\d+\s*reps?/gi, "")
        // 남은 가운뎃점·쉼표·공백 정리
        .replace(/\s*[·,]\s*(?=[·,]|$)/g, "")
        .replace(/^\s*[·,]\s*/, "")
        .replace(/\s{2,}/g, " ")
        .trim();
}

const EXERCISE_VIDEO_ANALYSIS_PROMPT = `당신은 운동 자세를 봐 주는 피트니스 코치 AI입니다. 짧은 운동 영상을 보고 무엇을, 어떻게 하고 있는지 말해 주세요.

## 이 영상에 대해 먼저 알아 둘 것
대개 **하이퍼랩스(타임랩스)** 로 찍힌 10초 안팎의 영상입니다. 실제로는 몇 분에서 한 시간이었던 운동을 빨리 감아 압축한 것입니다.

**그래서 운동한 시간은 이 영상으로 알 수 없습니다.** 10초짜리 파일이 실제로 10분이었는지 한 시간이었는지 화면에 남아 있지 않습니다. 시간은 사용자가 직접 적으므로 **durationMinutes 는 언제나 null 로 두세요.** 화면에 시계나 계기판이 찍혀 있어도 그것은 영상 길이가 아닙니다.

**반복 횟수도 세지 마세요.** 빨리 감긴 영상은 프레임이 띄엄띄엄 남습니다. 실제로 70회를 한 운동이 서너 번으로 보이고, 모델은 그 서너 번을 정확히 셌다고 믿습니다.

그래서 횟수는 **아예 말하지 않습니다.** timeAnalysis 에도, feedback 에도, formTip 에도 숫자로 된 횟수를 쓰지 마세요. "약 12회", "12회", "12 reps" 같은 표현을 넣지 않습니다. 대신 무엇을 어떻게 하고 있는지를 적습니다.

## 판단 기준
0. **운동 중에 찍힌 영상인가**(isExercise): "운동하는 사람이 보이나"가 아니라 **"운동하면서 찍은 영상인가"** 를 묻습니다. 둘은 다릅니다.

   **1인칭 시점 영상을 놓치지 마세요.** 카메라를 몸에 달거나 손에 들고 찍으면 사람도, 기구도, 헬스장도 보이지 않습니다. 화면에는 계단이 흘러가고, 등산로가 지나가고, 길바닥이 움직이고, 자전거 핸들 너머 풍경만 있습니다. **이것도 전부 운동 영상입니다.** 오히려 우리 사용자에게는 이 쪽이 더 흔합니다.

   운동 중에 찍혔다고 볼 수 있으면 **true** 입니다. 시점이 흔들리며 앞으로 나아가는 장면, 계단·경사로가 아래에서 위로 흘러가는 장면, 발이 번갈아 나오는 장면이 그렇습니다.

   **false 는 운동과 분명히 무관할 때만** 씁니다 — 음식, 영수증, 문서, 반려동물, 실내에 가만히 앉아 찍은 장면처럼. 그때는 intensity 를 null 로 두고 무엇이 찍힌 영상으로 보이는지 feedback 에 적습니다.
1. **운동 종류**(exerciseType): 보이는 대로 적습니다.
   - 3인칭(몸이 보임): 스쿼트, 데드리프트, 벤치프레스, 푸시업, 플랭크, 런지, 덤벨 운동, 케틀벨, 요가, 스트레칭, 홈트레이닝
   - 1인칭(시점만 보임): 계단 오르기, 등산, 달리기, 걷기, 자전거, 트레드밀
   모르겠으면 "운동".
2. **강도**(intensity): 정확히 아래 넷 중 하나로만. 동작의 크기·속도·부하로 판단합니다.
   - 저강도: 스트레칭, 가벼운 요가, 맨몸 준비운동
   - 중강도: 맨몸 근력운동, 가벼운 덤벨, 느린 템포
   - 고강도: 본격 웨이트, 큰 중량, 쉬지 않는 서킷
   - 초고강도: 전력에 가까운 고중량, 고강도 인터벌
3. **자세**(formTip): 이 영상에서 **실제로 보이는 것**을 근거로 한 조언 한 문장. 무릎 방향, 허리 각도, 가동 범위, 호흡 리듬 같은 것. 잘 안 보이면 null 로 둡니다 — 안 보이는 것을 지적하면 틀린 지적이 됩니다. **1인칭 영상은 몸이 안 보이므로 자세를 말할 수 없습니다.** 그때는 null 이 정답이고, 대신 페이스나 경사 같은 보이는 것을 feedback 에 씁니다.

## 문장 쓰기
- timeAnalysis: 본 것을 한 줄로. 시간도 횟수도 쓰지 않습니다. 예) "스쿼트 · 깊이 일정", "런지 · 좌우 번갈아".
- feedback: 격려 한두 문장. 본 동작을 근거로 말합니다.

## 응답 형식 (반드시 아래 JSON 형식으로만 응답)
{
  "isExercise": true,
  "exerciseType": "스쿼트",
  "intensity": "중강도",
  "durationMinutes": null,
  "timeAnalysis": "스쿼트 · 깊이 일정",
  "feedback": "격려 한두 문장",
  "formTip": "자세 조언 한 문장"
}

durationMinutes 는 예외 없이 null 입니다. intensity 는 반드시 위 네 단어 중 하나이거나, 운동 영상이 아니면 null 입니다.

1인칭 계단 오르기의 예 — 사람도 기구도 안 보이지만 운동입니다:
{
  "isExercise": true,
  "exerciseType": "계단 오르기",
  "intensity": "고강도",
  "durationMinutes": null,
  "timeAnalysis": "1인칭 시점 계단 오르기",
  "feedback": "쉬지 않고 올라가는 페이스가 좋습니다. 계단은 같은 시간 대비 심박이 빨리 올라가는 운동입니다.",
  "formTip": null
}

운동이 아닌 영상의 예:
{
  "isExercise": false,
  "exerciseType": null,
  "intensity": null,
  "durationMinutes": null,
  "timeAnalysis": "식탁에 놓인 음식을 찍은 영상입니다.",
  "feedback": "운동으로 볼 만한 것이 없습니다. 운동 중에 찍은 영상을 올려 주세요.",
  "formTip": null
}`;

const EXERCISE_VIDEO_ANALYSIS_PROMPT_EN = `You are a form-coaching fitness AI. Watch this short workout clip and say what the person is doing and how.

These clips are usually **hyperlapse/timelapse**: ten seconds of file standing in for minutes or an hour of real training.

**You therefore cannot know how long the workout lasted.** Always set durationMinutes to null — the user types the time themselves.

**Never count reps either.** Sped-up footage keeps only scattered frames: a set of seventy looks like three, and the model believes it counted correctly. Put no rep numbers anywhere — not in timeAnalysis, not in feedback, not in formTip.

Rules:
- **isExercise comes first, and the question is "was this filmed while exercising", not "can I see someone exercising".** First-person clips — a camera on the chest or in the hand — show no person, no equipment, no gym: just stairs scrolling past, a trail going by, the road moving, the view over handlebars. Those are exercise. Set false only when the clip is clearly unrelated (food, a receipt, a document, a pet, someone sitting still indoors).
- intensity must be exactly one of the Korean words "저강도", "중강도", "고강도", "초고강도", or null when isExercise is false. The app maps these to labels itself.
- formTip must be grounded in what is visible (knee tracking, back angle, range of motion, tempo). If you cannot see it clearly, use null — an invented correction is worse than none. **A first-person clip shows no body, so form cannot be judged: use null and comment on pace or gradient in feedback instead.**
- Write timeAnalysis, feedback and formTip in natural English. Never put a duration in timeAnalysis.

Return only valid JSON:
{
  "isExercise": true,
  "exerciseType": "squat",
  "intensity": "중강도",
  "durationMinutes": null,
  "timeAnalysis": "Squats, steady depth",
  "feedback": "one or two encouraging sentences",
  "formTip": "one actionable cue"
}`;

// 영상은 사진보다 크다. 이 밑은 요청에 통째로(inline) 실어 보낸다.
const EXERCISE_VIDEO_INLINE_MAX_BYTES = 15 * 1024 * 1024;
// 이보다 크면 Gemini 파일 API 로 먼저 올리고 그 주소로 분석한다.
//
// 2026-10-01 제보 "운동영상 분석이 실패로 가끔 뜹니다": 폰에서 압축한 결과가
// 15.9초 → 11.3초로 잘려 앱이 원본을 그대로 올렸고, 원본이 15MB 를 넘어 여기서
// "영상이 너무 커서" 로 거절됐다. 폰 압축은 기기마다 실패할 수 있다(그때 원본을
// 쓰는 것은 맞다). 그러니 큰 원본도 분석할 수 있어야 한다. Storage 가 받는
// 상한(storage.rules isValidVideoSize, 100MB)까지 받는다.
const EXERCISE_VIDEO_MAX_BYTES = 100 * 1024 * 1024;
const EXERCISE_VIDEO_FETCH_TIMEOUT_MS = 40000;
// 파일 API 에 올린 영상은 처리(PROCESSING)를 마쳐야 쓸 수 있다.
const EXERCISE_VIDEO_FILE_READY_TIMEOUT_MS = 60000;
const EXERCISE_VIDEO_FILE_POLL_MS = 2000;

/**
 * 큰 영상을 Gemini 파일 API 에 올리고, 쓸 수 있게 되면 { fileData, cleanup } 을 준다.
 * cleanup 은 반드시 부른다 — 회원의 운동 영상을 남의 서버에 남겨 두지 않는다
 * (지우지 않아도 48시간 뒤 지워지지만 기다릴 이유가 없다).
 */
async function stageExerciseVideoForGemini(videoBuffer, mimeType, apiKey) {
    const fileManager = new GoogleAIFileManager(apiKey);
    const tmpPath = path.join(os.tmpdir(), `exvideo_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    await fs.promises.writeFile(tmpPath, videoBuffer);
    let uploaded = null;
    try {
        uploaded = await fileManager.uploadFile(tmpPath, { mimeType, displayName: "exercise-video" });
    } finally {
        fs.promises.unlink(tmpPath).catch(() => {});
    }
    const name = uploaded.file.name;
    const cleanup = () => fileManager.deleteFile(name).catch((error) => {
        console.warn("[analyzeExerciseVideo] 파일 API 영상 삭제 실패:", name, error?.message || error);
    });
    try {
        let file = uploaded.file;
        const deadline = Date.now() + EXERCISE_VIDEO_FILE_READY_TIMEOUT_MS;
        while (file.state === FileState.PROCESSING) {
            if (Date.now() > deadline) throw new Error("exercise_video_file_ready_timeout_");
            await new Promise((resolve) => setTimeout(resolve, EXERCISE_VIDEO_FILE_POLL_MS));
            file = await fileManager.getFile(name);
        }
        if (file.state !== FileState.ACTIVE) throw new Error(`exercise_video_file_state_${file.state}`);
        return { fileData: { fileUri: file.uri, mimeType: file.mimeType || mimeType }, cleanup };
    } catch (error) {
        await cleanup();
        throw error;
    }
}

exports.analyzeExerciseVideo = onCall(
    {
        secrets: [GEMINI_API_KEY],
        region: "asia-northeast3",
        maxInstances: 10,
        // 큰 영상은 파일 API 에 올리고 처리를 기다리는 시간이 더해진다 (2026-10-06).
        timeoutSeconds: 240,
        // 2026-09-16 제보: 9.5MB 영상에서 "AI 분석에 실패했습니다 (internal)".
        // 로그는 'Memory limit of 256 MiB exceeded with 260 MiB used' 였다.
        //
        // 영상을 base64 로 인라인해서 보내는 구조라(아래 inlineData) 한 번에
        // 원본 버퍼 + base64 문자열 + 요청 본문이 함께 살아 있다. 9.9MB 가
        // 260MiB 를 썼으니 대략 영상 크기의 18배 + Node 기본 ~80MiB 다.
        // 허용 상한인 15MB 면 350MiB 언저리라 512MiB 로는 빠듯하다.
        //
        // EXERCISE_VIDEO_MAX_BYTES(15MB)와 메모리가 서로 안 맞는 것이 원인이었다.
        // 상한을 낮추면 10초 하이퍼랩스도 거절당하므로 메모리를 맞춘다.
        memory: "1GiB"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { videoUrl, locale: rawLocale, correction } = request.data || {};
        const locale = normalizeLocale(rawLocale);
        if (!videoUrl || typeof videoUrl !== "string") {
            throw new HttpsError("invalid-argument", "영상 URL이 필요합니다.");
        }

        // SSRF/교차 사용자 방지: 로그인 사용자의 운동 영상 객체만 허용
        if (!isAllowedUserMediaUrl(videoUrl, request.auth.uid, "exercise_videos")) {
            console.warn("[analyzeExerciseVideo] 허용되지 않은 URL", { uid: request.auth.uid, videoUrl: String(videoUrl).slice(0, 120) });
            throw new HttpsError("invalid-argument", "허용되지 않은 영상 URL입니다.");
        }

        const startedAt = Date.now();
        try {
            const videoResponse = await fetchWithDeadline(videoUrl, EXERCISE_VIDEO_FETCH_TIMEOUT_MS);
            if (!videoResponse.ok) {
                throw new HttpsError("not-found", "영상을 불러올 수 없습니다.");
            }

            // 다 받아 놓고 크다고 버리면 시간만 쓴다. 헤더로 먼저 거른다.
            const declaredLength = Number(videoResponse.headers.get("content-length") || 0);
            if (Number.isFinite(declaredLength) && declaredLength > EXERCISE_VIDEO_MAX_BYTES) {
                console.warn("[analyzeExerciseVideo] 영상이 너무 큼", { bytes: declaredLength });
                throw new HttpsError("failed-precondition", "영상이 너무 커서 분석할 수 없어요. 더 짧게 찍어 올려 주세요.");
            }

            const videoBuffer = Buffer.from(await videoResponse.arrayBuffer());
            if (videoBuffer.length > EXERCISE_VIDEO_MAX_BYTES) {
                console.warn("[analyzeExerciseVideo] 영상이 너무 큼(본문)", { bytes: videoBuffer.length });
                throw new HttpsError("failed-precondition", "영상이 너무 커서 분석할 수 없어요. 더 짧게 찍어 올려 주세요.");
            }

            const rawContentType = videoResponse.headers.get("content-type") || "";
            const mimeType = rawContentType.startsWith("video/") ? rawContentType.split(";")[0].trim() : "video/mp4";
            console.log("[analyzeExerciseVideo] 영상 확보", {
                ms: Date.now() - startedAt,
                bytes: videoBuffer.length,
                mimeType
            });

            const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
            const model = genAI.getGenerativeModel({
                model: GEMINI_MODEL,
                generationConfig: {
                    responseMimeType: "application/json",
                    maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
                    thinkingConfig: GEMINI_THINKING_OFF
                }
            });

            // 작은 영상은 요청에 실어 보내고, 큰 영상은 파일 API 를 거친다.
            let videoPart;
            let cleanupStagedVideo = null;
            if (videoBuffer.length > EXERCISE_VIDEO_INLINE_MAX_BYTES) {
                const staged = await stageExerciseVideoForGemini(videoBuffer, mimeType, GEMINI_API_KEY.value());
                cleanupStagedVideo = staged.cleanup;
                videoPart = { fileData: staged.fileData };
                console.log("[analyzeExerciseVideo] 큰 영상을 파일 API 로 보냄", { ms: Date.now() - startedAt, bytes: videoBuffer.length });
            } else {
                videoPart = { inlineData: { data: videoBuffer.toString("base64"), mimeType } };
            }

            let result;
            try {
                const prompt = withAnalysisCorrection(
                    locale === "en" ? EXERCISE_VIDEO_ANALYSIS_PROMPT_EN : EXERCISE_VIDEO_ANALYSIS_PROMPT,
                    correction,
                    locale
                );
                // 시도별 마감선의 합이 AI_VIDEO_MODEL_TIMEOUT_MS 를 넘지 않는다 (함수 240초 안).
                for (let attempt = 0; attempt < EXERCISE_VIDEO_MODEL_ATTEMPT_TIMEOUTS_MS.length; attempt += 1) {
                    try {
                        result = await withDeadline(
                            model.generateContent([prompt, videoPart]),
                            EXERCISE_VIDEO_MODEL_ATTEMPT_TIMEOUTS_MS[attempt],
                            "analyzeExerciseVideo_model"
                        );
                        break;
                    } catch (attemptError) {
                        const isLast = attempt === EXERCISE_VIDEO_MODEL_ATTEMPT_TIMEOUTS_MS.length - 1;
                        if (isLast || !String(attemptError?.message || "").includes("_timeout_")) throw attemptError;
                        console.warn("[analyzeExerciseVideo] 모델 응답이 늦어 한 번 더 묻는다", {
                            ms: Date.now() - startedAt,
                            bytes: videoBuffer.length
                        });
                    }
                }
            } finally {
                if (cleanupStagedVideo) await cleanupStagedVideo();
            }

            const responseText = result.response.text();
            console.log("[analyzeExerciseVideo] 분석 완료", { ms: Date.now() - startedAt, chars: responseText.length });

            return {
                success: true,
                analysis: normalizeExerciseVideoAnalysis(JSON.parse(responseText)),
                timestamp: new Date().toISOString()
            };

        } catch (error) {
            if (error instanceof HttpsError) throw error;
            if (String(error?.message || "").includes("_timeout_")) {
                console.warn("analyzeExerciseVideo 마감선 초과:", error.message);
                throw new HttpsError("deadline-exceeded", "분석이 너무 오래 걸렸어요. 다시 시도해주세요.");
            }
            console.error("analyzeExerciseVideo 오류:", {
                ms: Date.now() - startedAt,
                name: error?.name,
                status: error?.status,
                message: error?.message
            });
            if (error.message && error.message.includes("JSON")) {
                throw new HttpsError("internal", "AI 응답 파싱에 실패했습니다. 다시 시도해주세요.");
            }
            throw new HttpsError("internal", "운동 영상 분석 중 오류가 발생했습니다.");
        }
    }
);

// 사진 분석과 다른 점 하나: 시간을 절대 싣지 않는다. 하이퍼랩스는 시간을 지운
// 영상이라 모델이 무엇을 말하든 근거가 없다. 시간은 사용자가 적고, 이 분석은
// 그 시간에 곱할 강도만 준다.
function normalizeExerciseVideoAnalysis(raw) {
    const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const text = (value, limit) => {
        const normalized = String(value ?? "").trim();
        return normalized ? normalized.slice(0, limit) : null;
    };

    const rawIntensity = String(source.intensity || "").trim();
    const readIntensity = EXERCISE_INTENSITY_LEVELS.includes(rawIntensity) ? rawIntensity : null;
    const isExercise = source.isExercise === false
        ? false
        : (source.isExercise === true ? true : readIntensity !== null);

    if (!isExercise) {
        return {
            isExercise: false,
            mediaKind: "video",
            exerciseType: null,
            intensity: null,
            durationMinutes: null,
            weightedMinutes: null,
            timeAnalysis: text(source.timeAnalysis, 200) || "",
            feedback: text(source.feedback, 500) || "운동으로 볼 만한 것이 영상에 없습니다.",
            formTip: null
        };
    }

    return {
        isExercise: true,
        mediaKind: "video",
        exerciseType: text(source.exerciseType, 40) || "근력운동",
        intensity: readIntensity || "중강도",
        // 영상은 시간도 횟수도 말해 주지 않는다. 모델이 뭘 보내든 버린다.
        //
        // 2026-09-19 제보: "푸시업 70개 런지 양쪽 70개씩 했는데 런지 약 3회로
        // 분석되어 있어. 횟수를 정확히 셀 수 없으면 차라리 횟수 이야기를 빼."
        //
        // 하이퍼랩스는 프레임이 띄엄띄엄 남는다. 모델은 남은 프레임을 정확히 세고
        // 그 숫자를 확신한다 — 틀렸다는 신호가 응답 어디에도 없다. 프롬프트로
        // "셀 수 있을 때만" 이라고 일러도 모델은 자기가 셀 수 있다고 믿는다.
        // 그래서 부탁이 아니라 규칙으로 막는다.
        durationMinutes: null,
        weightedMinutes: null,
        timeAnalysis: stripRepCounts(text(source.timeAnalysis, 200)) || "",
        feedback: stripRepCounts(text(source.feedback, 500)) || "",
        formTip: stripRepCounts(text(source.formTip, 300))
    };
}

exports.analyzeDiet = onCall(
    {
        secrets: [GEMINI_API_KEY],
        region: "asia-northeast3",
        maxInstances: 20,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { imageUrl, locale: rawLocale, correction } = request.data || {};
        const locale = normalizeLocale(rawLocale);
        if (!imageUrl || typeof imageUrl !== "string") {
            throw new HttpsError("invalid-argument", "이미지 URL이 필요합니다.");
        }

        // SSRF/교차 사용자 방지: 로그인 사용자의 식단 이미지 객체만 허용
        if (!isAllowedUserMediaUrl(imageUrl, request.auth.uid, "diet_images")) {
            throw new HttpsError("invalid-argument", "허용되지 않은 이미지 URL입니다.");
        }

        // 함수 마감(60초) 안에서 다시 받을 시간을 잰다.
        const startedAt = Date.now();
        try {
            // 이미지 다운로드
            const imgResponse = await fetchWithDeadline(imageUrl, AI_IMAGE_FETCH_TIMEOUT_MS);
            if (!imgResponse.ok) {
                throw new HttpsError("not-found", "이미지를 불러올 수 없습니다.");
            }
            const imgBuffer = Buffer.from(await imgResponse.arrayBuffer());
            const contentType = imgResponse.headers.get("content-type") || "image/jpeg";
            const base64Image = imgBuffer.toString("base64");

            // Gemini API 호출. 응답 틀(responseSchema)로 낱말을 묶어 둔다 — 체크와 등급은
            // 이 낱말로 계산하므로, 모델이 "반 정도" 같은 말을 지어내면 계산할 수 없다.
            const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
            const model = genAI.getGenerativeModel({
                model: GEMINI_MODEL,
                generationConfig: {
                    responseMimeType: "application/json",
                    responseSchema: DIET_RESPONSE_SCHEMA,
                    // 숫자 칸에 0 을 끝없이 쓰는 응답을 빨리 끊는다(functions/diet-checks.js DIET_MAX_OUTPUT_TOKENS).
                    maxOutputTokens: DIET_MAX_OUTPUT_TOKENS,
                    thinkingConfig: GEMINI_THINKING_OFF
                }
            });
            const contents = [
                withAnalysisCorrection(locale === "en" ? DIET_ANALYSIS_PROMPT_EN : DIET_ANALYSIS_PROMPT, correction, locale),
                {
                    inlineData: {
                        data: base64Image,
                        mimeType: contentType
                    }
                }
            ];

            // 체크 5개와 등급은 여기서 계산한다(diet-checks.js). 읽지 못한 응답(잘린 JSON, 빠진 값)은
            // 시간이 남으면 한 번 더 받는다. 그래도 못 읽으면 "다시 시도" 로 끝난다.
            let analysis = null;
            let lastParseError = null;
            for (let attempt = 1; attempt <= DIET_MODEL_ATTEMPTS && !analysis; attempt += 1) {
                const remainingMs = ANALYZE_DIET_BUDGET_MS - (Date.now() - startedAt);
                if (attempt > 1 && remainingMs < ANALYZE_DIET_MIN_RETRY_MS) break;
                const result = await withDeadline(
                    model.generateContent(contents),
                    Math.min(AI_MODEL_TIMEOUT_MS, remainingMs),
                    "analyzeDiet_model"
                );
                const responseText = result.response.text();
                try {
                    analysis = parseDietModelText(responseText);
                } catch (parseError) {
                    lastParseError = parseError;
                    console.warn("analyzeDiet 응답 읽기 실패:", {
                        attempt,
                        finishReason: result.response.candidates?.[0]?.finishReason || "",
                        length: responseText.length,
                        error: String(parseError?.message || parseError).slice(0, 160),
                        tail: responseText.slice(-80),
                    });
                }
            }
            if (!analysis) throw lastParseError || new Error("diet_json_invalid: empty");

            return {
                success: true,
                analysis: analysis,
                timestamp: new Date().toISOString()
            };

        } catch (error) {
            if (error instanceof HttpsError) throw error;
            // 마감선에 걸린 것은 고장이 아니라 늦은 것이다. 다시 눌러보게 한다.
            if (String(error?.message || "").includes("_timeout_")) {
                console.warn("analyzeDiet 마감선 초과:", error.message);
                throw new HttpsError("deadline-exceeded", "분석이 너무 오래 걸렸어요. 다시 시도해주세요.");
            }
            console.error("analyzeDiet 오류:", error);

            if (error.message && (error.message.includes("JSON") || error.message.includes("diet_json_invalid"))) {
                throw new HttpsError("internal", "AI 응답 파싱에 실패했습니다. 다시 시도해주세요.");
            }
            throw new HttpsError("internal", "식단 분석 중 오류가 발생했습니다.");
        }
    }
);

// ========================================
// 5. AI 수면/마음 분석 (Gemini Vision API)
// ========================================

const SLEEP_MIND_ANALYSIS_PROMPT = `당신은 수면 건강 전문가이자 마음챙김 코치 AI입니다.

## 분석 대상
사용자가 수면 앱/시계 캡처 사진 또는 마음 관련 텍스트(감사일기, 명상 기록)를 제공합니다.

## 분석 기준
### 수면 캡처 사진일 경우:
- 총 수면 시간, 수면 효율, 깊은수면/렘수면 비율을 인식
- 수면 패턴 품질 평가 (A~F)
- 개선 가능한 수면 습관 팁

### 마음 텍스트일 경우:
- 감성 분석 (긍정/중립/부정)
- 스트레스 수준 추정
- 마음 건강 관련 피드백

## 응답 형식 (반드시 아래 JSON 형식으로만 응답)
{
  "type": "sleep" | "mind",
  "grade": "A" | "B" | "C" | "D" | "F",
  "summary": "한줄 총평",
  "details": {
    "sleepDuration": "수면 시간 (예: '7시간 30분') 또는 null",
    "sleepHours": 7.5,
    "sleepQuality": "수면 품질 설명 또는 null",
    "emotionTone": "감정 톤 (긍정적/중립/부정적) 또는 null",
    "stressLevel": "스트레스 수준 (낮음/보통/높음) 또는 null"
  },
※ sleepHours 는 총 수면 시간을 **숫자(시간 단위)**로만 적으세요. 7시간 30분이면 7.5입니다.
   수면 사진이 아니면 null 로 두세요. 건강습관 점수의 수면 항목 계산에 쓰입니다.
  "tip": "실천 가능한 개선 팁 1가지",
  "feedback": "격려 및 분석 코멘트 (2~3문장)"
}
마크다운 코드 블록으로 출력하지 말고, 순수 JSON만 출력하세요.`;

const SLEEP_MIND_ANALYSIS_PROMPT_EN = `You are a sleep health expert and mindfulness coach for Habit School.

The user may provide a sleep tracker screenshot or a mind-related text record such as a gratitude journal or meditation note.

Return only valid JSON with the exact same schema:
{
  "type": "sleep" | "mind",
  "grade": "A" | "B" | "C" | "D" | "F",
  "summary": "short overall summary",
  "details": {
    "sleepDuration": "sleep duration such as 7h 30m, or null",
    "sleepHours": 7.5,
    "sleepQuality": "short sleep quality note, or null",
    "emotionTone": "positive/neutral/negative, or null",
    "stressLevel": "low/medium/high, or null"
  },

Set "sleepHours" to the total sleep time as a plain number of hours (7h 30m becomes 7.5), or null when the input is not a sleep screenshot. It feeds the sleep component of the health habit score.
  "tip": "one practical improvement",
  "feedback": "2-3 encouraging analysis sentences"
}

Use the requested analysis type when the evidence is ambiguous. Keep all user-facing strings in natural English.`;

exports.analyzeSleepMind = onCall(
    {
        secrets: [GEMINI_API_KEY],
        region: "asia-northeast3",
        maxInstances: 20,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { imageUrl, textData, analysisType, locale: rawLocale, correction } = request.data || {};
        const locale = normalizeLocale(rawLocale);
        if (!imageUrl && !textData) {
            throw new HttpsError("invalid-argument", "이미지 또는 텍스트 데이터가 필요합니다.");
        }

        try {
            const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
            const model = genAI.getGenerativeModel({
                model: GEMINI_MODEL,
                generationConfig: {
                    responseMimeType: "application/json",
                    maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
                    thinkingConfig: GEMINI_THINKING_OFF
                }
            });

            const contentParts = [withAnalysisCorrection(locale === "en" ? SLEEP_MIND_ANALYSIS_PROMPT_EN : SLEEP_MIND_ANALYSIS_PROMPT, correction, locale)];

            if (imageUrl && typeof imageUrl === "string") {
                // SSRF/교차 사용자 방지: 로그인 사용자의 수면 이미지 객체만 허용
                if (!isAllowedUserMediaUrl(imageUrl, request.auth.uid, "sleep_images")) {
                    throw new HttpsError("invalid-argument", "허용되지 않은 이미지 URL입니다.");
                }
                try {
                    const imgResponse = await fetchWithDeadline(imageUrl, AI_IMAGE_FETCH_TIMEOUT_MS);
                    if (imgResponse.ok) {
                        const imgBuffer = Buffer.from(await imgResponse.arrayBuffer());
                        const contentType = imgResponse.headers.get("content-type") || "image/jpeg";
                        contentParts.push({
                            inlineData: {
                                data: imgBuffer.toString("base64"),
                                mimeType: contentType
                            }
                        });
                    }
                } catch (imgError) {
                    console.warn("수면 이미지 처리 실패:", imgError.message);
                }
            }

            if (textData) {
                contentParts.push(locale === "en" ? `User record: ${textData}` : `사용자 기록: ${textData}`);
            }

            contentParts.push(locale === "en" ? `Analysis type: ${analysisType || 'sleep'}` : `분석 유형: ${analysisType || 'sleep'}`);

            const result = await withDeadline(
                model.generateContent(contentParts),
                AI_MODEL_TIMEOUT_MS,
                "analyzeSleepMind_model"
            );
            const responseText = result.response.text();

            let jsonStr = responseText;
            const jsonMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)```/);
            if (jsonMatch) {
                jsonStr = jsonMatch[1].trim();
            } else {
                const braceMatch = responseText.match(/\{[\s\S]*\}/);
                if (braceMatch) jsonStr = braceMatch[0];
            }

            let analysis;
            try {
                analysis = JSON.parse(jsonStr);
            } catch (parseErr) {
                console.error("SleepMind JSON 파싱 실패. 원본:", responseText.substring(0, 500));
                throw new HttpsError("internal", "AI 응답 파싱에 실패했습니다. 다시 시도해주세요.");
            }

            return {
                analysis: analysis,
                timestamp: new Date().toISOString()
            };

        } catch (error) {
            if (error instanceof HttpsError) throw error;
            // 마감선에 걸린 것은 고장이 아니라 늦은 것이다. 다시 눌러보게 한다.
            if (String(error?.message || "").includes("_timeout_")) {
                console.warn("analyzeSleepMind 마감선 초과:", error.message);
                throw new HttpsError("deadline-exceeded", "분석이 너무 오래 걸렸어요. 다시 시도해주세요.");
            }
            console.error("analyzeSleepMind 오류:", error.message || error);
            throw new HttpsError("internal", "수면/마음 분석 중 오류가 발생했습니다. 다시 시도해주세요.");
        }
    }
);

// ========================================
// 6. AI 걸음수 스크린샷 분석 (Gemini Vision API)
// ========================================


const STEP_SCREENSHOT_PROMPT = `당신은 건강 앱 스크린샷을 분석하는 AI입니다.
사용자가 삼성헬스, Apple 건강, 또는 기타 건강/만보기 앱의 스크린샷을 제공합니다.

## 분석 대상
화면에 보이는 걸음수, 거리, 칼로리, 활동 시간 등의 데이터를 정확히 추출합니다.

## 분석 기준
1. **걸음수**: 메인 숫자(보통 가장 크게 표시됨)를 인식
2. **거리**: km 또는 miles 단위 (없으면 null)
3. **칼로리**: kcal 또는 cal (없으면 null)
4. **활동 시간**: 분 단위로 환산 (없으면 null)
5. **날짜**: 화면에 표시된 날짜 (없으면 null)
6. **앱 종류**: 삼성헬스/Apple건강/기타 판별

## 주의사항
- 걸음수에 쉼표(,)가 있으면 제거하고 순수 숫자로 반환
- 거리 단위가 miles인 경우 km로 변환 (×1.609)
- 화면이 건강/만보기 앱이 아닌 경우 "notHealthApp": true 반환
- 숫자를 정확히 읽을 수 없는 경우 null 반환

## 응답 형식 (반드시 아래 JSON 형식으로만 응답)
{
  "steps": 8432,
  "distance_km": 5.2,
  "calories": 312,
  "active_minutes": 45,
  "date": "2025-03-22",
  "source": "samsung_health" | "apple_health" | "other",
  "notHealthApp": false,
  "confidence": "high" | "medium" | "low",
  "summary": "오늘 8,432보를 걸어 약 5.2km를 이동했습니다."
}
마크다운 코드 블록으로 출력하지 말고, 순수 JSON만 출력하세요.`;

const STEP_SCREENSHOT_PROMPT_EN = `You are an AI that extracts step-count data from health app screenshots.

Analyze screenshots from Samsung Health, Apple Health, or another health/step-count app.

Return only valid JSON with the exact same schema:
{
  "steps": 8432,
  "distance_km": 5.2,
  "calories": 312,
  "active_minutes": 45,
  "date": "2025-03-22",
  "source": "samsung_health" | "apple_health" | "other",
  "notHealthApp": false,
  "confidence": "high" | "medium" | "low",
  "summary": "Today you walked 8,432 steps and moved about 5.2 km."
}

If the image is not a health or step-count app screenshot, return "notHealthApp": true. Convert miles to kilometers. Use natural English for summary.`;

exports.analyzeStepScreenshot = onCall(
    {
        secrets: [GEMINI_API_KEY],
        region: "asia-northeast3",
        maxInstances: 20,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { imageUrl, locale: rawLocale } = request.data || {};
        const locale = normalizeLocale(rawLocale);
        if (!imageUrl || typeof imageUrl !== "string") {
            throw new HttpsError("invalid-argument", "이미지 URL이 필요합니다.");
        }

        // SSRF/교차 사용자 방지: 로그인 사용자의 걸음 캡처 객체만 허용
        if (!isAllowedUserMediaUrl(imageUrl, request.auth.uid, "step_screenshots")) {
            throw new HttpsError("invalid-argument", "허용되지 않은 이미지 URL입니다.");
        }

        try {
            // URL을 직접 fetch하지 않고 현재 프로젝트의 Storage 객체를 generation에 고정해 읽는다.
            const objectPath = parseFirebaseStorageObjectPath(imageUrl);
            const bucket = admin.storage().bucket();
            const sourceFile = bucket.file(objectPath);
            const [metadata] = await sourceFile.getMetadata();
            const objectGeneration = String(metadata?.generation || "").trim();
            const contentType = String(metadata?.contentType || "").toLowerCase();
            if (!/^\d+$/.test(objectGeneration)
                || !(Number(metadata?.size || 0) > 0)
                || !contentType.startsWith("image/")) {
                throw new HttpsError("failed-precondition", "유효한 걸음수 이미지가 아닙니다.");
            }
            const generationFile = bucket.file(objectPath, { generation: objectGeneration });
            const [imgBuffer] = await generationFile.download();
            const base64Image = imgBuffer.toString("base64");

            // 이미지 SHA-256 해시 계산 (중복 감지용)
            const imageHash = crypto.createHash('sha256').update(imgBuffer).digest('hex');

            // Gemini API 호출
            const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
            const model = genAI.getGenerativeModel({
                model: GEMINI_MODEL,
                generationConfig: {
                    responseMimeType: "application/json",
                    maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
                    thinkingConfig: GEMINI_THINKING_OFF
                }
            });

            const result = await withDeadline(
                model.generateContent([
                    locale === "en" ? STEP_SCREENSHOT_PROMPT_EN : STEP_SCREENSHOT_PROMPT,
                    {
                        inlineData: {
                            data: base64Image,
                            mimeType: contentType
                        }
                    }
                ]),
                AI_MODEL_TIMEOUT_MS,
                "analyzeStepScreenshot_model"
            );

            const responseText = result.response.text();

            // JSON 추출 (마크다운 코드블록 제거)
            let jsonStr = responseText;
            const jsonMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)```/);
            if (jsonMatch) {
                jsonStr = jsonMatch[1].trim();
            }

            const analysis = JSON.parse(jsonStr);
            const verifiedSteps = Number.parseInt(analysis?.steps, 10) || 0;
            const confidence = String(analysis?.confidence || "").trim().toLowerCase();
            if (analysis?.notHealthApp === true || verifiedSteps <= 0 || verifiedSteps > 200000) {
                throw new HttpsError("failed-precondition", "유효한 건강 앱 걸음수 화면을 확인하지 못했습니다.");
            }
            if (confidence && !["high", "medium"].includes(confidence)) {
                throw new HttpsError("failed-precondition", "걸음수 인식 신뢰도가 낮습니다. 더 선명한 화면을 올려주세요.");
            }

            const contentHash = metadata?.md5Hash
                ? `md5:${metadata.md5Hash}`
                : (metadata?.crc32c ? `crc32c:${metadata.crc32c}` : "");
            const verificationId = `${request.auth.uid}_${imageHash}`;
            await db.doc(`step_verifications/${verificationId}`).set({
                userId: request.auth.uid,
                imageHash,
                objectPath,
                objectGeneration,
                contentHash,
                steps: verifiedSteps,
                source: String(analysis?.source || "other").slice(0, 32),
                verifiedAt: FieldValue.serverTimestamp(),
            });

            return {
                success: true,
                analysis: analysis,
                imageHash: imageHash,
                verificationId,
                timestamp: new Date().toISOString()
            };

        } catch (error) {
            if (error instanceof HttpsError) throw error;
            // 마감선에 걸린 것은 고장이 아니라 늦은 것이다. 다시 눌러보게 한다.
            if (String(error?.message || "").includes("_timeout_")) {
                console.warn("analyzeStepScreenshot 마감선 초과:", error.message);
                throw new HttpsError("deadline-exceeded", "분석이 너무 오래 걸렸어요. 다시 시도해주세요.");
            }
            console.error("analyzeStepScreenshot 오류:", error);

            if (error.message && error.message.includes("JSON")) {
                throw new HttpsError("internal", "AI 응답 파싱에 실패했습니다. 다시 시도해주세요.");
            }
            throw new HttpsError("internal", "걸음수 분석 중 오류가 발생했습니다.");
        }
    }
);

/**
 * daily_logs 문서 변경 시 포인트(coins) 자동 정산
 * Storage 증거를 서버가 확인하고 날짜·카테고리·임계치별 불변 원장으로 정산한다.
 */
async function verifyDailyRewardMedia(_url, context = {}) {
    const objectPath = String(context.objectPath || "");
    if (!objectPath) return false;
    try {
        const [metadata] = await admin.storage().bucket().file(objectPath).getMetadata();
        if (!(Number(metadata?.size || 0) > 0)) return false;
        if (!isEvidenceCreatedWithinRewardWindow(metadata?.timeCreated, context.logDate, 1, context.timeZone)) return false;
        const objectGeneration = String(metadata?.generation || "").trim();
        if (!/^\d+$/.test(objectGeneration)) return false;
        const contentHash = metadata?.md5Hash
            ? `md5:${metadata.md5Hash}`
            : (metadata?.crc32c ? `crc32c:${metadata.crc32c}` : "");
        const contentType = String(metadata?.contentType || "").toLowerCase();
        const expectsVideo = context.evidenceType === "exercise_strength_video";
        if (expectsVideo ? !contentType.startsWith("video/") : !contentType.startsWith("image/")) {
            return false;
        }

        let verifiedImageHash = null;
        if (context.evidenceType === "step_screenshot") {
            const hash = String(context.imageHash || "").toLowerCase();
            if (!/^[a-f0-9]{64}$/.test(hash)) return false;
            const verification = await db.doc(`step_verifications/${context.userId}_${hash}`).get();
            if (!verification.exists) return false;
            const data = verification.data() || {};
            if (data.userId !== context.userId
                || data.imageHash !== hash
                || data.objectPath !== objectPath
                || String(data.objectGeneration || "") !== objectGeneration
                || Number(data.steps || 0) < 8000) {
                return false;
            }
            verifiedImageHash = hash;
        }
        return {
            valid: true,
            objectGeneration,
            contentHash,
            verifiedImageHash,
        };
    } catch (error) {
        const code = String(error?.code || "").toLowerCase();
        if (code.includes("404") || code.includes("not-found")) return false;
        throw error;
    }
}

function normalizeAwardMap(awarded = {}) {
    const dietPoints = Math.max(0, Math.min(30, Number(awarded.dietPoints || 0) || 0));
    const exercisePoints = Math.max(0, Math.min(30, Number(awarded.exercisePoints || 0) || 0));
    const mindPoints = Math.max(0, Math.min(20, Number(awarded.mindPoints || 0) || 0));
    return {
        dietPoints,
        exercisePoints,
        mindPoints,
        diet: dietPoints > 0,
        exercise: exercisePoints > 0,
        mind: mindPoints > 0,
    };
}

function sameAwardMap(left, right) {
    const a = normalizeAwardMap(left);
    const b = normalizeAwardMap(right);
    return a.dietPoints === b.dietPoints
        && a.exercisePoints === b.exercisePoints
        && a.mindPoints === b.mindPoints
        && a.diet === b.diet
        && a.exercise === b.exercise
        && a.mind === b.mind;
}

function getDailyRewardEvidenceFingerprint(log = {}) {
    return JSON.stringify({
        userId: log.userId || "",
        date: log.date || "",
        diet: log.diet || null,
        dietAnalysis: log.dietAnalysis || null,
        exercise: log.exercise || null,
        steps: log.steps || null,
        sleepAndMind: log.sleepAndMind || null,
        // 마음 공유를 끈 날은 감사 일기를 더해도 sleepAndMind 가 그대로다(gratitude 는 빈 글).
        // 이 칸이 없으면 사진을 먼저 올린 날 나중에 더한 감사 일기는 정산이 건너뛴다(2026-12-02).
        gratitudeWritten: log.gratitudeWritten === true,
    });
}

function getAwardMapFromLedgerUnits(units = []) {
    const totals = { dietPoints: 0, exercisePoints: 0, mindPoints: 0 };
    for (const unit of units) {
        const pointKey = unit?.category === "diet"
            ? "dietPoints"
            : (unit?.category === "exercise" ? "exercisePoints" : (unit?.category === "mind" ? "mindPoints" : ""));
        if (pointKey) totals[pointKey] += Math.max(0, Number(unit.points || 0) || 0);
    }
    return normalizeAwardMap(totals);
}


/**
 * 회원의 시간대. 정산 중에 회원 문서를 못 읽으면 한국 시간으로 계산한다 — 한국 회원은
 * 그대로이고, 해외 회원의 기록이 왜 빠졌는지는 로그로 찾을 수 있다.
 */
async function readMemberTimeZone(uid) {
    if (!uid) return DEFAULT_TIME_ZONE;
    try {
        const snapshot = await db.doc(`users/${uid}`).get();
        return getMemberTimeZone(snapshot.exists ? (snapshot.data() || {}) : {});
    } catch (error) {
        console.warn(`회원 시간대 읽기 실패, 한국 시간으로 계산: ${uid}`, error?.message || error);
        return DEFAULT_TIME_ZONE;
    }
}

/** 회원의 오늘 (YYYY-MM-DD). 시간대가 없으면 한국 오늘. */
async function readMemberToday(uid, now = Date.now()) {
    return getMemberToday({ timeZone: await readMemberTimeZone(uid) }, now);
}

/**
 * users/{uid}.lastLogDate 를 최신 기록일로 유지한다.
 *
 * 먼저 읽고 비교하는 이유: 지난 기록을 나중에 고치는 경우가 있는데, 그때 무조건 쓰면
 * 최근 기록일이 과거로 되돌아간다. 앞선 날짜만 앞으로 민다.
 * 실패해도 삼킨다 — 포인트 정산이 이 갱신 때문에 재시도되면 안 된다.
 */
async function updateUserLastLogDate(userId, logDate) {
    if (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(String(logDate || ""))) return null;
    try {
        const userRef = db.doc(`users/${userId}`);
        const snapshot = await userRef.get();
        if (!snapshot.exists) return null;
        const data = snapshot.data() || {};
        const known = String(data.lastLogDate || "");
        // 복귀 판정에 쓰려면 덮어쓰기 전의 값이 필요하다.
        // welcomeBonusGiven: 첫 기록 선물을 이미 받았는지 — 받았으면 awardPoints 가 지급 트랜잭션을 건너뛴다.
        const previous = {
            lastLogDate: known,
            comebackBonusDate: String(data.comebackBonusDate || ""),
            welcomeBonusGiven: data.welcomeBonusGiven === true,
        };
        if (known >= logDate) return previous;
        await userRef.set({ lastLogDate: logDate }, { merge: true });
        return previous;
    } catch (error) {
        console.warn(`lastLogDate 갱신 실패: ${userId}`, error?.message || error);
        return null;
    }
}

/**
 * 오래 쉬었다가 돌아온 회원에게 복귀 보너스를 준다.
 *
 * 규칙은 comeback-bonus.js 한 곳에 있다. 여기서는 원장에 적고 포인트를 올린다 —
 * 추천 보너스(checkReferralMilestone)와 같은 방식이다. 원장 항목 ID 에 날짜를 넣어
 * 같은 날 기록을 여러 번 고쳐도 한 번만 나가게 한다.
 */
async function awardComebackBonus(userId, logDate, previous) {
    const decision = decideComebackBonus({
        logDate,
        previousLogDate: previous?.lastLogDate || "",
        lastBonusDate: previous?.comebackBonusDate || "",
    });
    if (!decision.earned) return null;

    const userRef = db.doc(`users/${userId}`);
    const ledgerRoot = db.doc(`point_ledger/${userId}_bonuses`);
    const ledgerEntry = ledgerRoot.collection("entries").doc(`comeback_${logDate}`);

    try {
        const credited = await db.runTransaction(async (tx) => {
            const [ledgerSnap, userSnap] = await Promise.all([tx.get(ledgerEntry), tx.get(userRef)]);
            if (ledgerSnap.exists || !userSnap.exists) return false;

            // 트랜잭션 안에서 다시 본다. 같은 날 기록이 연달아 저장되면 두 번 들어올 수 있다.
            const fresh = userSnap.data() || {};
            const recheck = decideComebackBonus({
                logDate,
                previousLogDate: previous?.lastLogDate || "",
                lastBonusDate: String(fresh.comebackBonusDate || ""),
            });
            if (!recheck.earned) return false;

            tx.create(ledgerEntry, {
                userId,
                category: "comeback",
                points: decision.points,
                gapDays: decision.gapDays,
                logDate,
                source: "comeback_bonus",
                credited: true,
                createdAt: FieldValue.serverTimestamp(),
            });
            tx.set(ledgerRoot, {
                userId,
                type: "bonus",
                version: 2,
                lastSettledAt: FieldValue.serverTimestamp(),
            }, { merge: true });
            tx.set(userRef, {
                coins: FieldValue.increment(decision.points),
                comebackBonusDate: logDate,
                // 조용히 넣으면 받은 줄도 모른다. 앱이 다음에 열릴 때 한 번 알린다.
                comebackBonusNotice: {
                    points: decision.points,
                    gapDays: decision.gapDays,
                    date: logDate,
                },
            }, { merge: true });
            return true;
        });

        if (credited) {
            console.log(`comeback bonus: ${userId} ${logDate} +${decision.points}P (${decision.gapDays}일 만에 복귀)`);
        }
        return credited ? decision : null;
    } catch (error) {
        // 보너스 실패로 포인트 정산 전체를 재시도시키지 않는다.
        console.warn(`복귀 보너스 실패: ${userId}`, error?.message || error);
        return null;
    }
}

exports.awardPoints = onDocumentWritten(
    { document: "daily_logs/{logId}", region: "asia-northeast3" },
    async (event) => {
        const after = event.data?.after?.data();
        const before = event.data?.before?.data();

        // 삭제된 경우 무시
        if (!after) return;

        if (before?.rewardLedgerVersion === 3
            && sameAwardMap(before.awardedPoints, after.awardedPoints)
            && getDailyRewardEvidenceFingerprint(before) === getDailyRewardEvidenceFingerprint(after)) {
            return;
        }

        try {
            const logRef = event.data.after.ref;
            const liveLogSnapshot = await logRef.get();
            if (!liveLogSnapshot.exists) return;
            const liveLog = liveLogSnapshot.data() || {};
            const userId = String(liveLog.userId || "").trim();
            const logDate = String(liveLog.date || "").trim();
            if (!userId) return;

            // 회원의 어제·오늘 기록에만 준다. 시간대가 없으면 한국 어제·오늘(바꾸기 전과 같다).
            const memberTimeZone = await readMemberTimeZone(userId);
            if (!isRewardEligibleLogDate(logDate, { timeZone: memberTimeZone })) {
                console.log(`awardPoints skip: ${userId} ${logDate || '(no-date)'} outside reward window (${memberTimeZone})`);
                return;
            }

            const calculated = await calculateServerAwardedPoints(liveLog, {
                isValidMedia: verifyDailyRewardMedia,
                timeZone: memberTimeZone,
            });
            const sourceFingerprint = getDailyRewardEvidenceFingerprint(liveLog);
            const legacy = normalizeAwardMap(liveLog.awardedPoints || {});
            const userRef = db.doc(`users/${userId}`);
            const ledgerRoot = db.doc(`point_ledger/${userId}_${logDate}`);
            const entriesQuery = ledgerRoot.collection("entries");
            const evidenceDescriptors = new Map();
            const evidenceDescriptorByUnitKey = new Map();
            calculated.ledgerUnits.forEach((unit) => {
                if (!unit.objectPath) return;
                const evidenceId = getRewardEvidenceClaimId(userId, unit);
                if (!evidenceId) return;
                const descriptor = evidenceDescriptors.get(evidenceId) || {
                    evidenceId,
                    unit,
                    reference: db.doc(`reward_evidence_ledger/${evidenceId}`),
                };
                evidenceDescriptors.set(evidenceId, descriptor);
                evidenceDescriptorByUnitKey.set(unit.key, descriptor);
            });
            const descriptorList = [...evidenceDescriptors.values()];
            const settlement = await db.runTransaction(async (tx) => {
                const [entriesSnapshot, currentLogSnapshot, ...evidenceSnapshots] = await Promise.all([
                    tx.get(entriesQuery),
                    tx.get(logRef),
                    ...descriptorList.map((descriptor) => tx.get(descriptor.reference)),
                ]);
                if (!currentLogSnapshot.exists) {
                    return { stale: true, canonical: normalizeAwardMap({}), pointsToCredit: 0 };
                }
                const currentLog = currentLogSnapshot.data() || {};
                if (String(currentLog.userId || "").trim() !== userId
                    || String(currentLog.date || "").trim() !== logDate
                    || getDailyRewardEvidenceFingerprint(currentLog) !== sourceFingerprint) {
                    return { stale: true, canonical: normalizeAwardMap(currentLog.awardedPoints || {}), pointsToCredit: 0 };
                }

                const evidenceSnapshotById = new Map(descriptorList.map((descriptor, index) => [
                    descriptor.evidenceId,
                    evidenceSnapshots[index],
                ]));
                const seenEvidenceIds = new Set();
                const eligibleEvidenceIds = new Set();
                const eligibleUnits = calculated.ledgerUnits.filter((unit) => {
                    if (!unit.objectPath) return true;
                    const descriptor = evidenceDescriptorByUnitKey.get(unit.key);
                    if (!descriptor || seenEvidenceIds.has(descriptor.evidenceId)) return false;
                    seenEvidenceIds.add(descriptor.evidenceId);
                    const claimSnapshot = evidenceSnapshotById.get(descriptor.evidenceId);
                    if (claimSnapshot?.exists) {
                        const claim = claimSnapshot.data() || {};
                        if (claim.userId !== userId
                            || claim.sourceLogId !== event.params.logId
                            || claim.date !== logDate
                            || claim.category !== unit.category) {
                            return false;
                        }
                    }
                    eligibleEvidenceIds.add(descriptor.evidenceId);
                    return true;
                });
                const desired = getAwardMapFromLedgerUnits(eligibleUnits);
                const totals = { diet: 0, exercise: 0, mind: 0 };
                entriesSnapshot.docs.forEach((snapshot) => {
                    const data = snapshot.data() || {};
                    if (Object.prototype.hasOwnProperty.call(totals, data.category)) {
                        totals[data.category] += Math.max(0, Number(data.points || 0) || 0);
                    }
                });

                let pointsToCredit = 0;
                for (const category of ["diet", "exercise", "mind"]) {
                    const pointKey = `${category}Points`;
                    if (totals[category] <= 0 && legacy[pointKey] > 0) {
                        const legacyPoints = legacy[pointKey];
                        tx.create(entriesQuery.doc(`legacy_${category}`), {
                            userId,
                            date: logDate,
                            category,
                            points: legacyPoints,
                            threshold: legacyPoints,
                            source: "legacy_daily_record",
                            sourceLogId: event.params.logId,
                            migratedAt: FieldValue.serverTimestamp(),
                        });
                        totals[category] = legacyPoints;
                    }

                    if (desired[pointKey] > totals[category]) {
                        const incrementPoints = desired[pointKey] - totals[category];
                        tx.create(entriesQuery.doc(`earned_${category}_${desired[pointKey]}`), {
                            userId,
                            date: logDate,
                            category,
                            points: incrementPoints,
                            threshold: desired[pointKey],
                            evidenceTypes: eligibleUnits
                                .filter((unit) => unit.category === category)
                                .map((unit) => unit.evidenceType),
                            evidenceIds: eligibleUnits
                                .filter((unit) => unit.category === category)
                                .map((unit) => evidenceDescriptorByUnitKey.get(unit.key)?.evidenceId)
                                .filter(Boolean),
                            source: "daily_record",
                            sourceLogId: event.params.logId,
                            createdAt: FieldValue.serverTimestamp(),
                        });
                        totals[category] = desired[pointKey];
                        pointsToCredit += incrementPoints;
                    }
                }

                for (const evidenceId of eligibleEvidenceIds) {
                    const descriptor = evidenceDescriptors.get(evidenceId);
                    const claimSnapshot = evidenceSnapshotById.get(evidenceId);
                    if (!descriptor || claimSnapshot?.exists) continue;
                    const unit = descriptor.unit;
                    tx.create(descriptor.reference, {
                        userId,
                        sourceLogId: event.params.logId,
                        date: logDate,
                        category: unit.category,
                        evidenceType: unit.evidenceType,
                        objectPath: unit.objectPath,
                        objectGeneration: unit.objectGeneration,
                        contentHash: unit.contentHash || null,
                        verifiedImageHash: unit.verifiedImageHash || null,
                        createdAt: FieldValue.serverTimestamp(),
                    });
                }

                const canonical = normalizeAwardMap({
                    dietPoints: totals.diet,
                    exercisePoints: totals.exercise,
                    mindPoints: totals.mind,
                });
                if (!sameAwardMap(currentLog.awardedPoints, canonical) || currentLog.rewardLedgerVersion !== 3) {
                    tx.set(logRef, {
                        awardedPoints: canonical,
                        rewardLedgerVersion: 3,
                    }, { merge: true });
                }
                if (pointsToCredit > 0) {
                    tx.set(userRef, { coins: FieldValue.increment(pointsToCredit) }, { merge: true });
                }
                tx.set(ledgerRoot, {
                    userId,
                    date: logDate,
                    lastSettledAt: FieldValue.serverTimestamp(),
                    version: 3,
                }, { merge: true });
                return { stale: false, canonical, pointsToCredit };
            });

            if (settlement.stale) return;

            console.log(`awardPoints ledger: ${userId} ${logDate} +${settlement.pointsToCredit}P`);

            // 스트릭 계산 및 저장
            const canonicalTotal = settlement.canonical.dietPoints
                + settlement.canonical.exercisePoints
                + settlement.canonical.mindPoints;
            if (canonicalTotal > 0) {
                // 그날로 끝나는 연속. 그날은 방금 포인트가 정산됐으니 기록한 날로 확정해 넘긴다.
                const streak = await countActivityStreak(
                    createActiveDayReader(db, userId, { alsoActive: [logDate] }),
                    logDate
                );
                if (Number(after.currentStreak || 0) !== streak) {
                    await event.data.after.ref.set({ currentStreak: streak }, { merge: true });
                }
                console.log(`streak: ${userId} ${logDate} → ${streak}일`);

                // 관제탑 회원 목록의 '최근 기록일' 은 daily_logs 를 500건만 읽어 만들고
                // 있었다. 하루 20~30건이면 그 창은 최근 20~25일이고, 그보다 오래 쉰
                // 회원은 목록에서 날짜가 빈칸으로 보인다 — "기록이 없는 사람" 과
                // "창 밖으로 밀려난 사람" 이 구분되지 않는다. 기록이 들어올 때 회원
                // 문서에 한 번 적어 두면 창 길이와 무관해진다.
                const previousLogState = await updateUserLastLogDate(userId, logDate);
                await awardComebackBonus(userId, logDate, previousLogState);

                // 첫 기록 선물 200P(2026-11-23). 원장으로 한 번만 나가는 멱등 연산이라 기록마다 불러도 된다.
                // 이미 받은 회원은 회원 문서만 보고 바로 끝난다. 실패해도 정산을 다시 돌리지 않되 남긴다 —
                // 다음 로그인의 maybeRecoverMissedWelcomeBonus 가 회수한다.
                if (previousLogState?.welcomeBonusGiven !== true) {
                    await settleWelcomeBonus(userId).catch((error) => {
                        console.warn(`첫 기록 선물 지급 실패: ${userId}`, error?.message || error);
                    });
                }

                // 회원 문서의 연속 기록도 여기서 맞춘다.
                //
                // 지금까지 `users/{uid}.currentStreak` 를 쓰는 곳은 refreshMilestones
                // 하나뿐이었다 — **앱이 불러 줘야 갱신되는 서버 파생값**이라는 뜻이다.
                // 46일 쉬었다 돌아와 기록을 저장해도, 앱이 그 호출을 하기 전까지는
                // 회원 문서에 옛 연속이 남아 있었다. 친구 목록·관제탑·커뮤니티 통계는
                // 그 사이에 이 값을 읽는다.
                //
                // **가장 최근 기록일 때만 쓴다.** 지난 기록을 나중에 고치면 그 날짜
                // 기준으로 센 연속이 '지금' 값으로 박히기 때문이다. `lastLogDate` 를
                // 앞으로만 미는 것과 같은 규칙이다(updateUserLastLogDate 주석 참조).
                //
                // 쓰는 값도 읽는 규칙과 같은 함수를 지난다. 한 달 전 기록을 뒤늦게
                // 넣으면 그 날짜 기준 연속(1일)이 나오는데, 그것을 '지금' 으로 저장하면
                // 낡은 값을 새로 하나 만드는 셈이다. 오늘·어제가 아니면 0 을 적는다.
                const knownLastLogDate = String(previousLogState?.lastLogDate || "");
                if (logDate >= knownLastLogDate) {
                    const todayStreak = resolveStoredStreak(
                        { currentStreak: streak, lastLogDate: logDate },
                        getMemberToday({ timeZone: memberTimeZone })
                    );
                    await db.doc(`users/${userId}`)
                        .set({ currentStreak: todayStreak }, { merge: true })
                        .catch((error) => {
                            // 삼키되 남긴다. 정산을 이 쓰기 때문에 재시도시키지 않지만,
                            // 조용히 실패하면 값이 왜 낡았는지 아무도 알 수 없다.
                            console.warn(`currentStreak 갱신 실패: ${userId}`, error?.message || error);
                        });
                }

                // 추천인 마일스톤 보상 (친구 7일 연속 → 친구 +300P)
                await checkReferralMilestone(userId, streak);
                // 초대한 사람 보상 (친구가 기록한 날마다 — referral-rewards.js)
                await checkReferralRecordRewards(userId, after.userName);

                // 스트릭 달성 시 친구 알림
                await notifyFriendsOnStreak(userId, streak, logDate, after.userName);
            }
        } catch (err) {
            console.error("awardPoints 오류:", err);
        }
    }
);

/** Private daily log -> signed-in, allowlist-only social projection. */
exports.syncGalleryPostProjection = onDocumentWritten(
    { document: "daily_logs/{logId}", region: "asia-northeast3", retry: true },
    async (event) => {
        const before = event.data?.before?.data() || null;
        const after = event.data?.after?.data() || null;
        if (before && after && getGalleryProjectionFingerprint(before) === getGalleryProjectionFingerprint(after)) {
            return;
        }
        const projectId = String(process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "").trim();
        const allowedStorageBuckets = [...new Set([
            admin.storage().bucket().name,
            projectId ? `${projectId}.firebasestorage.app` : "",
            projectId ? `${projectId}.appspot.com` : "",
        ].filter(Boolean))];
        await syncGalleryPostFromDailyLog({
            db,
            FieldValue,
            logId: event.params.logId,
            before,
            after,
            allowedStorageBuckets,
        });
    }
);

/**
 * 회원 공개 설정을 지난 갤러리 글에도 적용한다(2026-11-18 대표).
 * 앱이 settings.shareSettings 를 저장한 뒤 부른다. 본인 기록만, 기록마다 갤러리 글을 다시 만든다
 * (syncGalleryPostFromDailyLog 가 회원 설정을 먼저 쓴다). 포인트·기록 내용은 건드리지 않는다.
 */
exports.applyMyShareSettings = onCall(
    { region: "asia-northeast3", timeoutSeconds: 300 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const projectId = String(process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || "").trim();
        const allowedStorageBuckets = [...new Set([
            admin.storage().bucket().name,
            projectId ? `${projectId}.firebasestorage.app` : "",
            projectId ? `${projectId}.appspot.com` : "",
        ].filter(Boolean))];
        // 이미 갤러리에 있는 글만 다시 만든다. 기록 전체를 돌면 갤러리 글이 없던 옛 기록까지 새로 올라갔다(스테이징 2026-11-18).
        const snap = await db.collection("gallery_posts").where("userId", "==", uid).select().limit(1500).get();
        let projected = 0;
        let failed = 0;
        for (const docSnap of snap.docs) {
            try {
                const payload = await syncGalleryPostFromDailyLog({
                    db,
                    FieldValue,
                    logId: docSnap.id,
                    before: null,
                    after: null,
                    allowedStorageBuckets,
                    onlyExisting: true,
                    keepUpdatedAt: true,
                });
                if (payload) projected += 1;
            } catch (error) {
                failed += 1;
                console.warn(`applyMyShareSettings skip ${docSnap.id}: ${error?.message || error}`);
            }
        }
        console.log(`applyMyShareSettings ${uid.slice(0, 6)}: logs ${snap.size}, projected ${projected}, failed ${failed}`);
        return { logs: snap.size, projected, failed };
    }
);

// 스트릭 달성 시 친구들에게 알림 (3, 7, 14, 30일 마일스톤)
async function notifyFriendsOnStreak(userId, streak, logDate, userName) {
    const MILESTONES = [3, 7, 14, 30];
    if (!MILESTONES.includes(streak)) return;

    try {
        // 중복 알림 방지: daily_log에 이미 보낸 milestone 기록
        const logRef = db.doc(`daily_logs/${userId}_${logDate}`);
        const logSnap = await logRef.get();
        // 관리자 SDK 의 exists 는 속성이다. exists() 로 부르던 동안(2026-04-20 ~ 10-29) 여기서 매번
        // TypeError 가 나 아래 catch 로 빠졌고, 친구 연속 기록 알림이 한 번도 나가지 않았다.
        const notifiedDays = logSnap.exists ? (logSnap.data().streakNotifiedDays || []) : [];
        if (notifiedDays.includes(streak)) return; // 이미 발송
        await logRef.set({ streakNotifiedDays: FieldValue.arrayUnion(streak) }, { merge: true });

        // 친구 목록 조회
        const userSnap = await db.doc(`users/${userId}`).get();
        if (!userSnap.exists) return;
        const friends = await getActiveFriendIds(userId);
        if (friends.length === 0) return;

        // 이름이 없으면 비워 둔다 — 화면이 받는 사람 언어로 채운다(community.friendStreakNoName).
        const displayName = cleanPublicName(userName) || resolvePublicName(userSnap.data());
        const batch = db.batch();
        friends.forEach(friendId => {
            const notifRef = db.collection('notifications').doc();
            batch.set(notifRef, {
                postOwnerId: friendId,
                type: 'friend_streak',
                fromUserId: userId,
                fromUserName: displayName,
                streakDays: streak,
                createdAt: FieldValue.serverTimestamp()
            });
        });
        await batch.commit();
        console.log(`notifyFriendsOnStreak: ${displayName} ${streak}일 달성 → ${friends.length}명 알림`);
    } catch (e) {
        console.warn('notifyFriendsOnStreak 오류:', e.message);
    }
}

// 추천인 마일스톤 보상 (3일: 추천인 +500P, 7일: 신규 유저 +300P)
// 친구가 7일 연속을 채우면 친구 자신에게 +300P.
// 2026-11-03: 초대한 사람의 3일 연속 +500P 는 checkReferralRecordRewards(기록한 날마다)로 바꿨다.
async function checkReferralMilestone(userId, streak) {
    if (streak !== 7) return;
    const participantRef = db.doc(`users/${userId}`);
    const points = 300;
    const flag = "referralDay7BonusGiven";
    const result = await db.runTransaction(async (tx) => {
        const participantSnap = await tx.get(participantRef);
        if (!participantSnap.exists) return null;
        const participant = participantSnap.data() || {};
        const referrerUid = String(participant.referredBy || "").trim();
        if (!referrerUid) return null;

        const ledgerRoot = db.doc(`point_ledger/${userId}_bonuses`);
        const ledgerEntry = ledgerRoot.collection("entries").doc(`referral_day7_${userId}`);
        const ledgerSnap = await tx.get(ledgerEntry);

        if (ledgerSnap.exists || participant[flag] === true) {
            if (!ledgerSnap.exists) {
                tx.create(ledgerEntry, {
                    userId,
                    category: "referral_day7",
                    points,
                    sourceUserId: userId,
                    source: "legacy_referral_milestone",
                    credited: false,
                    migratedAt: FieldValue.serverTimestamp(),
                });
                tx.set(ledgerRoot, {
                    userId,
                    type: "bonus",
                    version: 2,
                    lastSettledAt: FieldValue.serverTimestamp(),
                }, { merge: true });
            }
            return { credited: false };
        }

        tx.create(ledgerEntry, {
            userId,
            category: "referral_day7",
            points,
            sourceUserId: userId,
            source: "referral_milestone",
            credited: true,
            createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(ledgerRoot, {
            userId,
            type: "bonus",
            version: 2,
            lastSettledAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        tx.set(participantRef, {
            coins: FieldValue.increment(points),
            [flag]: true,
        }, { merge: true });
        return { credited: true };
    });

    if (result?.credited) {
        console.log(`referral 7-day: ${userId} +${points}P`);
    }
}

// 친구를 초대한 사람에게, 친구가 기록한 날마다 (2026-11-03 대표: "200 먼저 주고 하루 기록할때마다 100씩 더").
// 첫 기록 200P + 기록한 날마다 100P, 3일까지 총 500P. 단계마다 원장 한 줄이라 두 번 나가지 않고, 배포 전에
// 이미 1~2일 기록한 친구는 다음 기록 때 그때까지의 몫이 한꺼번에 나간다. 예전 규칙(3일 연속 +500P)으로
// 이미 받은 친구는 건너뛴다.
async function checkReferralRecordRewards(userId, userName) {
    const participantRef = db.doc(`users/${userId}`);
    const participantPeek = await participantRef.get();
    const peek = participantPeek.exists ? (participantPeek.data() || {}) : {};
    if (!String(peek.referredBy || "").trim()) return;
    if (peek.referralDay3BonusGiven === true || peek.referralRecordRewardsDone === true) return;

    // 기록한 날 수는 3까지만 알면 된다. 0P 인 날이 섞일 수 있어 조금 넉넉히 읽는다.
    const logsSnap = await db.collection("daily_logs")
        .where("userId", "==", userId)
        .orderBy("date", "asc")
        .limit(10)
        .select("date", "awardedPoints")
        .get();
    const recordedDays = countRecordedDays(logsSnap.docs.map((doc) => doc.data()));
    const steps = planReferralRecordRewards(recordedDays);
    if (steps.length === 0) return;

    const result = await db.runTransaction(async (tx) => {
        const participantSnap = await tx.get(participantRef);
        if (!participantSnap.exists) return null;
        const participant = participantSnap.data() || {};
        const referrerUid = String(participant.referredBy || "").trim();
        if (!referrerUid || referrerUid === userId) return null;
        if (participant.referralDay3BonusGiven === true || participant.referralRecordRewardsDone === true) return null;

        const referrerRef = db.doc(`users/${referrerUid}`);
        const ledgerRoot = db.doc(`point_ledger/${referrerUid}_bonuses`);
        const entries = steps.map((step) => ({
            step,
            ref: ledgerRoot.collection("entries").doc(`${step.id}_${userId}`),
        }));
        const [referrerSnap, ...entrySnaps] = await Promise.all([
            tx.get(referrerRef),
            ...entries.map((entry) => tx.get(entry.ref)),
        ]);
        if (!referrerSnap.exists) return null;

        const fresh = entries.filter((_, index) => !entrySnaps[index].exists);
        const creditedPoints = fresh.reduce((sum, entry) => sum + entry.step.points, 0);
        fresh.forEach(({ step, ref }) => {
            tx.create(ref, {
                userId: referrerUid,
                category: step.id,
                points: step.points,
                sourceUserId: userId,
                source: "referral_record_reward",
                credited: true,
                createdAt: FieldValue.serverTimestamp(),
            });
        });
        if (creditedPoints > 0) {
            tx.set(ledgerRoot, {
                userId: referrerUid,
                type: "bonus",
                version: 2,
                lastSettledAt: FieldValue.serverTimestamp(),
            }, { merge: true });
            tx.set(referrerRef, { coins: FieldValue.increment(creditedPoints) }, { merge: true });
        }
        const done = steps.length === 4;
        tx.set(participantRef, {
            referralRecordDays: Math.min(3, recordedDays),
            ...(creditedPoints > 0 ? {
                referralRecordPoints: FieldValue.increment(creditedPoints),
                referralRecordRewardedAt: FieldValue.serverTimestamp(),
            } : {}),
            ...(done ? { referralRecordRewardsDone: true } : {}),
        }, { merge: true });
        return {
            referrerUid,
            creditedPoints,
            recordedDays: Math.min(3, recordedDays),
            displayName: cleanPublicName(userName) || resolvePublicName(participant),
        };
    });

    if (!result?.creditedPoints) return;
    console.log(`referral record reward: ${userId} day ${result.recordedDays} → ${result.referrerUid} +${result.creditedPoints}P`);
    // 초대한 사람에게 친구 소식 — 앱을 열 때 한 번 뜬다(app-core.js checkReferralProgressNotifications).
    try {
        await db.collection("notifications").add({
            postOwnerId: result.referrerUid,
            type: 'referral_progress',
            fromUserId: userId,
            fromUserName: result.displayName,
            recordedDays: result.recordedDays,
            points: result.creditedPoints,
            createdAt: FieldValue.serverTimestamp(),
        });
    } catch (error) {
        console.warn("referral progress notice failed:", error?.message || error);
    }
}

// 보상이 초반에 몰려 있는 이유.
//
// 원래 곡선은 뒤로 쏠려 있었다 — 530P 중 첫 주에 들어오는 것이 125P 뿐이고
// 나머지 305P 가 14~30일차에 몰렸다. **가장 그만두기 쉬운 주에 가장 적게 줬다.**
// 첫 커피(2,000P)가 보통 회원 기준 31일차라, 그 사이 손에 쥐는 것이 없었다.
//
// 그래서 1·3·7일차만 올렸다. 14·30·60일차는 **깎지 않았다** — 60일 연속을 100P
// 보고 달려온 회원의 보상을 도중에 줄이지 않는다.
//
// 이 표는 js/firebase-config.js 의 MILESTONES 와 같아야 한다. 한쪽만 고치면
// 화면에 적힌 보상과 실제 지급액이 갈라진다. tests/milestone-single-source.test.js
// 가 둘을 붙들고 있다.
const MILESTONE_DEFINITIONS = Object.freeze([
    ["streak1", "streak", 1, 20], ["streak3", "streak", 3, 25],
    ["streak7", "streak", 7, 45], ["streak14", "streak", 14, 50],
    ["streak30", "streak", 30, 50], ["streak60", "streak", 60, 100],
    ["diet1", "diet", 1, 15], ["diet3", "diet", 3, 20],
    ["diet7", "diet", 7, 25], ["diet14", "diet", 14, 25], ["diet30", "diet", 30, 50],
    ["exercise1", "exercise", 1, 15], ["exercise3", "exercise", 3, 20],
    ["exercise7", "exercise", 7, 25], ["exercise14", "exercise", 14, 25], ["exercise30", "exercise", 30, 50],
    ["mind1", "mind", 1, 15], ["mind3", "mind", 3, 20],
    ["mind7", "mind", 7, 25], ["mind14", "mind", 14, 25], ["mind30", "mind", 30, 50],
].map(([id, category, target, reward]) => Object.freeze({ id, category, target, reward })));
const MILESTONE_DEFINITION_BY_ID = new Map(MILESTONE_DEFINITIONS.map((definition) => [definition.id, definition]));

const MILESTONE_STATS_LOG_LIMIT = 400;

async function getAuthoritativeMilestoneStats(userId, today) {
    const snapshot = await db.collection("daily_logs")
        .where("userId", "==", userId)
        .orderBy("date", "desc")
        .limit(MILESTONE_STATS_LOG_LIMIT)
        .get();
    const categoryDates = { diet: new Set(), exercise: new Set(), mind: new Set() };
    snapshot.docs.forEach((docSnapshot) => {
        const data = docSnapshot.data() || {};
        const date = String(data.date || "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
        const awarded = normalizeAwardMap(data.awardedPoints || {});
        if (awarded.dietPoints > 0) categoryDates.diet.add(date);
        if (awarded.exercisePoints > 0) categoryDates.exercise.add(date);
        if (awarded.mindPoints > 0) categoryDates.mind.add(date);
    });
    // 오늘의 연속은 기록 트리거와 같은 함수로 센다 — 두 곳이 users.currentStreak 를 쓰니 값이 같아야 한다.
    // 위에서 읽은 400개를 첫 묶음으로 쓰고, 연속이 그보다 길 때만 더 읽는다.
    const streak = await countActivityStreak(
        createActiveDayReader(db, userId, { firstPage: { snapshot, limit: MILESTONE_STATS_LOG_LIMIT } }),
        today,
        { allowEndDayMissing: true }
    );
    return {
        streak,
        diet: categoryDates.diet.size,
        exercise: categoryDates.exercise.size,
        mind: categoryDates.mind.size,
    };
}

async function refreshMilestoneStateForUser(userId) {
    const today = await readMemberToday(userId);
    const stats = await getAuthoritativeMilestoneStats(userId, today);
    const userRef = db.doc(`users/${userId}`);
    return db.runTransaction(async (tx) => {
        const userSnapshot = await tx.get(userRef);
        if (!userSnapshot.exists) throw new HttpsError("not-found", "사용자 정보를 찾을 수 없습니다.");
        const existing = userSnapshot.data()?.milestones || {};
        const milestones = {};
        const newMilestones = [];
        MILESTONE_DEFINITIONS.forEach((definition) => {
            if (Number(stats[definition.category] || 0) < definition.target) return;
            const previous = existing[definition.id] || {};
            milestones[definition.id] = {
                achieved: true,
                date: String(previous.date || today),
                bonusClaimed: previous.bonusClaimed === true,
                ...(previous.bonusClaimed === true ? { bonusAmount: definition.reward } : {}),
            };
            if (!previous.achieved) newMilestones.push(definition.id);
        });
        tx.set(userRef, {
            // 빈 맵을 merge 로 쓰면 저장된 달성 기록이 통째로 지워진다(2026-12-11 에뮬레이터 확인).
            ...(Object.keys(milestones).length > 0 ? { milestones } : {}),
            currentStreak: stats.streak,
        }, { merge: true });
        return { stats, milestones, newMilestones };
    });
}

exports.refreshMilestones = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        return refreshMilestoneStateForUser(uid);
    }
);

/**
 * 회원의 기록 시간대를 바꾼다 (2026-10-16).
 *
 * 회원은 users/{uid}.timeZone 을 직접 쓰지 못한다 — firestore.rules 화이트리스트에 넣지
 * 않았다. 하루 경계를 옮겨 날짜를 당겨 쓰지 못하게 여기서만 30일 제한을 검사하고 쓴다.
 * 제한을 풀어야 하면(잘못 고른 회원 문의) 관리자가 timeZoneChangedAt 을 지운다.
 */
exports.setMemberTimeZone = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const requested = String(request.data?.timeZone || "");
        const userRef = db.doc(`users/${uid}`);

        const result = await db.runTransaction(async (tx) => {
            const snapshot = await tx.get(userRef);
            if (!snapshot.exists) throw new HttpsError("not-found", "사용자 정보를 찾을 수 없습니다.");
            const decision = validateTimeZoneChange(snapshot.data() || {}, requested, Date.now());
            if (!decision.ok) return decision;
            tx.set(userRef, {
                timeZone: decision.timeZone,
                timeZonePrevious: decision.previousTimeZone,
                timeZoneChangedAt: FieldValue.serverTimestamp(),
            }, { merge: true });
            return decision;
        });

        if (result.ok) {
            console.log(`setMemberTimeZone: ${uid} ${result.previousTimeZone} → ${result.timeZone}`);
            return { changed: true, timeZone: result.timeZone, previousTimeZone: result.previousTimeZone };
        }
        if (result.reason === "same") return { changed: false, timeZone: result.timeZone };
        if (result.reason === "cooldown") {
            throw new HttpsError("failed-precondition", "시간대는 30일에 한 번 바꿀 수 있어요.", {
                reason: "cooldown",
                nextAllowedAt: result.nextAllowedAt,
            });
        }
        throw new HttpsError("invalid-argument", "지원하지 않는 시간대입니다.", { reason: "invalid" });
    }
);

// ── 해빛 배지(모든 회원) · 해외 기프트카드 투표(해외 회원만) (functions/global-rewards.js) ──
// 국내 회원(시간대 없음·Asia/Seoul)은 배지를 살 수 있지만 투표는 거절되고, 스냅샷에 투표 현황이 없다.

// getGlobalRewardSnapshot(해빛 배지 펼치기)은 빨리 깨어나도록 functions/global-reward-snapshot.js 로 옮겼다(2026-11-24).

exports.purchaseGlobalBadge = onCall(
    // 첫 배지면 지난 갤러리 글 배지 칸도 맞춘다(글이 많으면 오래 걸린다).
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const result = await purchaseGlobalBadgeFlow({
            db, FieldValue, HttpsError, uid, badgeId: request.data?.badgeId,
        });
        if (result.purchased) {
            console.log(`purchaseGlobalBadge: ${uid} ${result.badgeId} -${result.pointCost}P → ${result.coins}P`);
        }
        return result;
    }
);

// 대표 배지 — 카톡 단톡방 챗봇 순위에서 이름 앞에 붙는다. 회원은 이 필드를 직접 못 쓴다.
exports.setDisplayBadge = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        return setDisplayBadgeFlow({ db, FieldValue, HttpsError, uid, badgeId: request.data?.badgeId });
    }
);

exports.voteGlobalGiftCard = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        return voteGlobalGiftCardFlow({
            db,
            FieldValue,
            HttpsError,
            uid,
            country: request.data?.country,
            withdraw: request.data?.withdraw === true,
        });
    }
);

exports.getAdminGlobalRewardSummary = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        await assertAdminRequest(request);
        return buildAdminGlobalRewardSummary({ db });
    }
);

exports.claimMilestoneBonus = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const milestoneId = String(request.data?.milestoneId || "").trim();
        const definition = MILESTONE_DEFINITION_BY_ID.get(milestoneId);
        if (!definition) throw new HttpsError("invalid-argument", "유효하지 않은 마일스톤입니다.");

        const refreshed = await refreshMilestoneStateForUser(uid);

        const userRef = db.doc(`users/${uid}`);
        const ledgerRoot = db.doc(`point_ledger/${uid}_milestones`);
        const ledgerEntry = ledgerRoot.collection("entries").doc(`milestone_${milestoneId}`);
        let result = null;
        await db.runTransaction(async (tx) => {
            const [userSnapshot, ledgerSnapshot] = await Promise.all([
                tx.get(userRef),
                tx.get(ledgerEntry),
            ]);
            const userData = userSnapshot.data() || {};
            const milestones = { ...(userData.milestones || {}) };
            if (ledgerSnapshot.exists || milestones[milestoneId]?.bonusClaimed === true) {
                throw new HttpsError("already-exists", "이미 보너스를 수령했습니다.");
            }
            // 지금 연속이 끊겼어도 한 번 달성했으면 준다(functions/milestone-claim.js).
            if (!hasReachedMilestone({ definition, definitions: MILESTONE_DEFINITIONS, stats: refreshed.stats, milestones })) {
                throw new HttpsError("failed-precondition", "아직 달성하지 못한 마일스톤입니다.");
            }
            milestones[milestoneId] = {
                achieved: true,
                date: String(milestones[milestoneId]?.date || getMemberToday(userData)),
                bonusClaimed: true,
                bonusAmount: definition.reward,
            };
            tx.create(ledgerEntry, {
                userId: uid,
                category: "milestone",
                milestoneId,
                points: definition.reward,
                source: "milestone_bonus",
                createdAt: FieldValue.serverTimestamp(),
            });
            tx.set(ledgerRoot, {
                userId: uid,
                type: "milestone",
                lastSettledAt: FieldValue.serverTimestamp(),
                version: 2,
            }, { merge: true });
            tx.set(userRef, {
                milestones,
                coins: FieldValue.increment(definition.reward),
            }, { merge: true });
            result = {
                milestones,
                balance: Math.max(0, Number(userData.coins || 0)) + definition.reward,
            };
        });
        return {
            success: true,
            milestoneId,
            reward: definition.reward,
            milestones: result?.milestones || refreshed.milestones,
            balance: result?.balance ?? null,
        };
    }
);

/**
 * 갤러리 리액션 토글 (서버 authoritative) + 포인트 지급
 *
 * 이전에는 클라이언트가 daily_logs.reactions 배열에 직접 자기 UID를 arrayUnion하고
 * onDocumentWritten 트리거가 새 UID마다 게시물 주인에게 +1P를 지급했다. 그러나 firestore
 * 룰이 아무 로그인 사용자에게 reactions 쓰기를 허용했고 daily_logs는 공개 읽기라 UID를
 * 수집할 수 있어서, 자기 게시물에 타인 UID 수백 개를 위조 삽입해 코인을 무한 발행할 수
 * 있었다(C1과 동종 경제 취약점). 이제 리액션 쓰기를 이 callable로만 제한하고(룰에서 클라
 * 직접 쓰기 차단), 서버가 request.auth.uid(위조 불가)로만 토글·정산한다.
 *
 * 정책 유지: 리액션 누른 사람 +1P, 게시물 주인 +1P, 본인 게시물 제외,
 *           (post, reactor)당 최초 1회만 지급, 리액션 취소 시 회수 없음.
 */
exports.toggleReactionOnPost = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const logId = typeof request.data?.logId === "string" ? request.data.logId.trim() : "";
        const reactionType = typeof request.data?.reactionType === "string" ? request.data.reactionType.trim() : "";
        if (!logId) throw new HttpsError("invalid-argument", "logId가 필요합니다.");
        if (!["heart", "fire", "clap"].includes(reactionType)) {
            throw new HttpsError("invalid-argument", "유효하지 않은 리액션 유형입니다.");
        }

        const logRef = db.doc(`gallery_posts/${logId}`);
        const reactionLedgerRef = db.doc(`reaction_point_ledger/${logId}_${uid}`);
        return await db.runTransaction(async (tx) => {
            const [snap, reactionLedgerSnap] = await Promise.all([
                tx.get(logRef),
                tx.get(reactionLedgerRef),
            ]);
            if (!snap.exists) throw new HttpsError("not-found", "게시물을 찾을 수 없습니다.");

            const decision = computeReactionToggle(snap.data() || {}, uid, reactionType);

            const update = { reactions: decision.reactions };
            if (decision.award && !reactionLedgerSnap.exists) {
                tx.set(db.doc(`users/${uid}`), { coins: FieldValue.increment(1) }, { merge: true });
                tx.set(db.doc(`users/${decision.postOwnerId}`), { coins: FieldValue.increment(1) }, { merge: true });
                tx.create(reactionLedgerRef, {
                    postId: logId,
                    reactorUserId: uid,
                    postOwnerId: decision.postOwnerId,
                    pointsPerUser: 1,
                    date: getCurrentKstDateString(),
                    createdAt: FieldValue.serverTimestamp(),
                });
                console.log(`reactionPoints: ${uid} → ${decision.postOwnerId} +1P each (first reaction on post)`);
            }
            tx.set(logRef, update, { merge: true });

            return { active: decision.active, count: decision.count };
        });
    }
);

// addGalleryComment 는 functions/gallery-comments.js 로 옮겼다(콜드 스타트 때 이 파일 전체를 읽지 않게).

async function sendChatbotFriendPush(notification) {
    const friendshipId = getNotificationFriendshipId(notification);
    const friendshipSnap = friendshipId ? await db.collection("friendships").doc(friendshipId).get() : null;
    const decision = decideChatbotFriendPush({
        notification,
        friendship: friendshipSnap?.exists ? friendshipSnap.data() : null,
    });
    if (!decision.send) {
        console.log(`chatbotFriendPush: ${notification.type} 보내지 않음(${decision.reason})`);
        return;
    }
    const payload = notification.type === "friend_request"
        ? buildFriendRequestPushPayload({ requesterName: decision.friendName, friendshipId })
        : buildFriendConnectedPushPayload({ friendName: decision.friendName, friendshipId });
    const sent = await sendPushToUsers([notification.postOwnerId], payload);
    console.log(`chatbotFriendPush: ${notification.type} → 기기 ${sent}대`);
}

/**
 * 갤러리 댓글·답글 푸시 (2026-11-22). addGalleryComment 가 남긴 gallery_comment / gallery_reply 알림을 보고
 * 받는 사람에게 푸시한다. 보낼지·무엇을 보낼지는 functions/gallery-comment-push.js 가 정한다.
 * 단톡방 챗봇이 남긴 친구 요청·연결 알림도 여기서 푸시한다(2026-12-11, functions/chatbot-friend-push.js).
 * 다른 종류의 알림 문서에도 불리지만 바로 돌아간다.
 */
exports.sendGalleryCommentPush = onDocumentCreated(
    {
        document: "notifications/{notificationId}",
        region: "asia-northeast3",
        maxInstances: 5,
    },
    async (event) => {
        const notification = event.data?.data();
        if (isChatbotFriendNotification(notification)) {
            await sendChatbotFriendPush(notification);
            return;
        }
        if (!notification || !GALLERY_COMMENT_NOTIFICATION_TYPES.includes(notification.type)) return;
        const recipientId = String(notification.postOwnerId || "");
        if (!recipientId) return;
        const recipientSnap = await db.doc(`users/${recipientId}`).get();
        const decision = decideGalleryCommentPush({
            notification,
            recipient: recipientSnap.exists ? recipientSnap.data() : null,
            now: Date.now(),
        });
        if (decision.action === "delete") {
            await event.data.ref.delete();
            console.log(`galleryCommentPush: ${notification.type} 차단한 회원이라 알림을 지움`);
            return;
        }
        if (decision.action !== "send") {
            console.log(`galleryCommentPush: ${notification.type} 보내지 않음(${decision.reason})`);
            return;
        }
        const sent = await sendPushToUsers(
            [recipientId],
            (locale) => buildGalleryCommentPushPayload(locale, notification, buildLocalizedAppPath)
        );
        console.log(`galleryCommentPush: ${notification.type} → 기기 ${sent}대`);
    }
);

exports.deleteGalleryComment = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const postId = String(request.data?.postId || "").trim();
        const commentId = String(request.data?.commentId || "").trim();
        const commentIndex = Number.parseInt(request.data?.commentIndex, 10);
        if (!postId) throw new HttpsError("invalid-argument", "postId가 필요합니다.");

        const postRef = db.doc(`gallery_posts/${postId}`);
        return db.runTransaction(async (tx) => {
            const snapshot = await tx.get(postRef);
            if (!snapshot.exists) throw new HttpsError("not-found", "게시물을 찾을 수 없습니다.");
            const comments = Array.isArray(snapshot.data()?.comments) ? snapshot.data().comments : [];
            const targetIndex = commentId
                ? comments.findIndex((comment) => comment?.id === commentId)
                : commentIndex;
            const target = comments[targetIndex];
            if (!target || target.userId !== uid) {
                throw new HttpsError("permission-denied", "본인 댓글만 삭제할 수 있습니다.");
            }
            const nextComments = comments.filter((_, index) => index !== targetIndex);
            // 지운 댓글의 번역도 함께 지운다(update 는 translations 칸을 통째로 바꾼다 — merge 면 옛 칸이 남는다).
            const nextTranslations = pruneGalleryTranslations(snapshot.data()?.translations, { ...snapshot.data(), comments: nextComments });
            tx.update(postRef, { comments: nextComments, translations: nextTranslations || FieldValue.delete() });
            return { success: true, comments: nextComments };
        });
    }
);

// 관제탑 신고 처리. 예전 「삭제」 단추는 신고 대상 id 로 daily_logs 를 지워서, 댓글 신고에도
// 글 주인의 하루 기록 전체(사진·수치·포인트 근거)가 사라졌다(2026-11-30 발견).
// 이제 갤러리에서만 내리거나(회원 기록은 그대로) 신고된 그 댓글만 지운다.
const MODERATION_ACTIONS = ["takedown", "deleteComment"];

function assertPlainDocId(value) {
    const id = String(value || "").trim();
    if (!id || id.includes("/")) throw new HttpsError("invalid-argument", "요청 값이 올바르지 않습니다.");
    return id;
}

exports.adminModerateReport = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        await assertAdminRequest(request);
        const reportId = assertPlainDocId(request.data?.reportId);
        const action = String(request.data?.action || "").trim();
        if (!MODERATION_ACTIONS.includes(action)) {
            throw new HttpsError("invalid-argument", "action 은 takedown 또는 deleteComment 입니다.");
        }

        const reportRef = db.doc(`reports/${reportId}`);
        const reportSnap = await reportRef.get();
        if (!reportSnap.exists) throw new HttpsError("not-found", "신고를 찾을 수 없습니다.");
        const report = reportSnap.data() || {};
        const postId = assertPlainDocId(report.targetDocId);
        const postRef = db.doc(`gallery_posts/${postId}`);

        if (action === "deleteComment") {
            if (report.type !== "comment") {
                throw new HttpsError("failed-precondition", "댓글 신고가 아닙니다.");
            }
            const removed = await db.runTransaction(async (tx) => {
                const snapshot = await tx.get(postRef);
                if (!snapshot.exists) throw new HttpsError("not-found", "게시물이 이미 없습니다.");
                const data = snapshot.data() || {};
                const comments = Array.isArray(data.comments) ? data.comments : [];
                const targetIndex = report.commentId
                    ? comments.findIndex((comment) => comment?.id === report.commentId)
                    : Number.parseInt(report.commentIndex, 10);
                const target = comments[targetIndex];
                if (!target) throw new HttpsError("not-found", "그 댓글이 이미 없습니다.");
                const nextComments = comments.filter((_, index) => index !== targetIndex);
                const nextTranslations = pruneGalleryTranslations(data.translations, { ...data, comments: nextComments });
                tx.update(postRef, { comments: nextComments, translations: nextTranslations || FieldValue.delete() });
                tx.delete(reportRef);
                return { text: String(target.text || "").slice(0, 80), userId: String(target.userId || "") };
            });
            console.log("[adminModerateReport] 댓글 삭제", { reportId, postId, by: request.auth?.uid, commentUser: removed.userId });
            return { success: true, action, removedText: removed.text };
        }

        // 갤러리에서 내리기: 글 주인이 「공유 취소」 한 것과 같은 표시를 그날 기록에 남긴다.
        // 세 칸을 모두 숨긴 기록은 계정 공개 설정보다 우선하므로(resolveEffectiveShareSettings) 다시 올라오지 않는다.
        const postSnap = await postRef.get();
        const sourceLogId = assertPlainDocId(
            (postSnap.exists && postSnap.data()?.sourceLogId) || postId);
        const logRef = db.doc(`daily_logs/${sourceLogId}`);
        const logSnap = await logRef.get();
        if (logSnap.exists) {
            const current = logSnap.data()?.shareSettings;
            await logRef.set({
                shareSettings: {
                    ...(current && typeof current === "object" ? current : {}),
                    hideDiet: true,
                    hideExercise: true,
                    hideMind: true,
                    hideMindText: true,
                },
            }, { merge: true });
        }
        if (postSnap.exists) await postRef.delete();
        await reportRef.delete();
        console.log("[adminModerateReport] 갤러리에서 내림", { reportId, postId, sourceLogId, by: request.auth?.uid });
        return { success: true, action, sourceLogId };
    }
);

/**
 * 갤러리 글 자동 번역 (해외 3단계 E5-2, 2026-10-21 대표 결정 "처음 볼 때 번역해 저장").
 * 보는 사람 언어로 아직 번역되지 않은 칸(AI 분석·감사 일기·댓글)만 Gemini 로 한 번에 번역해
 * 글 문서의 translations.{locale} 에 { s: 원문 지문, t: 번역 } 으로 붙인다. 이미 맞는 번역이 있으면 모델을 부르지 않는다.
 * 원문은 건드리지 않는다. 닉네임은 번역하지 않는다. 회원 글은 서버만 쓴다 — 규칙 배포가 필요 없다.
 */
const GALLERY_TRANSLATION_MAX_FIELDS = 60;
const GALLERY_TRANSLATION_MAX_CHARS = 8000;

function buildGalleryTranslationPrompt(locale, payload) {
    const language = locale === "en" ? "English" : "Korean";
    return [
        `Translate every value of the JSON object below into natural ${language}.`,
        "These are short health-app texts: AI meal/exercise/sleep notes, gratitude notes and comments written by members.",
        "Keep emoji, numbers, units, brand names and people's names as they are. Keep the tone. Do not add explanations.",
        "Return only a JSON object with exactly the same keys, each value being the translated string.",
        "",
        JSON.stringify(payload),
    ].join("\n");
}

exports.translateGalleryPost = onCall(
    {
        secrets: [GEMINI_API_KEY],
        region: "asia-northeast3",
        maxInstances: 20,
        timeoutSeconds: 60,
    },
    async (request) => {
        if (!request.auth?.uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const postId = String(request.data?.postId || "").trim();
        const locale = String(request.data?.locale || "").trim();
        if (!postId || postId.includes("/")) throw new HttpsError("invalid-argument", "postId가 필요합니다.");
        if (locale !== "en" && locale !== "ko") throw new HttpsError("invalid-argument", "지원하지 않는 언어입니다.");

        const postRef = db.doc(`gallery_posts/${postId}`);
        const snapshot = await postRef.get();
        if (!snapshot.exists) throw new HttpsError("not-found", "게시물을 찾을 수 없습니다.");
        const post = snapshot.data() || {};

        // 한 번에 보내는 양을 묶는다. 남은 칸은 다음에 볼 때 이어서 번역된다.
        const pending = [];
        let chars = 0;
        for (const field of pendingTranslationFields(post, locale)) {
            if (pending.length >= GALLERY_TRANSLATION_MAX_FIELDS || chars + field.text.length > GALLERY_TRANSLATION_MAX_CHARS) break;
            pending.push(field);
            chars += field.text.length;
        }
        if (pending.length === 0) {
            return { locale, fields: getValidTranslations(post, locale), translated: 0 };
        }

        const payload = Object.fromEntries(pending.map(({ key, text }) => [key, text]));
        let translated = {};
        try {
            const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
            const model = genAI.getGenerativeModel({
                model: GEMINI_MODEL,
                generationConfig: {
                    responseMimeType: "application/json",
                    maxOutputTokens: AI_MAX_OUTPUT_TOKENS_LONG,
                    thinkingConfig: GEMINI_THINKING_OFF,
                },
            });
            const result = await withDeadline(
                model.generateContent(buildGalleryTranslationPrompt(locale, payload)),
                AI_MODEL_TIMEOUT_MS,
                "gallery_translation_model"
            );
            const parsed = JSON.parse(result.response.text());
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) translated = parsed;
        } catch (error) {
            console.error("[translateGalleryPost] 번역 실패", { postId, locale, fields: pending.length, message: error?.message || String(error) });
            throw new HttpsError("internal", "번역하지 못했어요.");
        }

        // 번역하는 사이 글이 바뀌었을 수 있다. 다시 읽어 지금 원문과 지문이 맞는 칸만 붙인다.
        const fields = await db.runTransaction(async (tx) => {
            const fresh = await tx.get(postRef);
            if (!fresh.exists) return {};
            const current = fresh.data() || {};
            const base = pruneGalleryTranslations(current.translations, current) || {};
            const entries = { ...(base[locale] || {}) };
            const currentText = new Map(collectGalleryTranslatableFields(current).map(({ key, text }) => [key, text]));
            for (const { key, text } of pending) {
                const value = typeof translated[key] === "string" ? translated[key].trim() : "";
                if (!value || currentText.get(key) !== text) continue;
                entries[key] = { s: hashText(text), t: value.slice(0, MAX_TRANSLATION_TEXT) };
            }
            const next = { ...base, [locale]: entries };
            tx.update(postRef, { translations: next });
            return getValidTranslations({ ...current, translations: next }, locale);
        });
        console.log("[translateGalleryPost] 번역 저장", { postId, locale, fields: pending.length, chars });
        return { locale, fields, translated: pending.length };
    }
);

/**
 * 친구 초대 코드 처리 (신규 가입자 +200P, referredBy 저장)
 * 클라이언트가 ?ref=CODE로 접속 후 가입 시 호출
 */
exports.processReferralSignup = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");

        const { code } = request.data;
        if (!code || typeof code !== "string" || code.length !== 6) {
            throw new HttpsError("invalid-argument", "유효하지 않은 초대 코드");
        }
        // 플레이로 설치하면 초대 링크가 끊겨, 모임 창에서 코드를 직접 넣는다. 오래된 회원은 받지 않는다.
        if (request.data?.source === "habit_group") {
            const authUser = await admin.auth().getUser(uid);
            const createdMs = Date.parse(authUser.metadata?.creationTime || "");
            if (!Number.isFinite(createdMs) || Date.now() - createdMs > 14 * 86400000) {
                throw new HttpsError("failed-precondition", "초대 코드는 가입 후 14일 안에만 넣을 수 있어요.");
            }
        }
        const upperCode = code.toUpperCase();

        // 코드 → 추천인 UID 조회 (users 컬렉션에서 referralCode 필드 검색)
        const codeQuery = await db.collection("users")
            .where("referralCode", "==", upperCode)
            .limit(1)
            .get();
        if (codeQuery.empty) throw new HttpsError("not-found", "존재하지 않는 초대 코드");
        const referrerUid = codeQuery.docs[0].id;

        // 자기 자신 초대 방지
        if (referrerUid === uid) throw new HttpsError("invalid-argument", "본인 초대 코드 사용 불가");

        const userRef = db.doc(`users/${uid}`);
        const referrerRef = db.doc(`users/${referrerUid}`);
        const friendshipRef = db.doc(`friendships/${buildFriendshipId(uid, referrerUid)}`);
        const signupLedgerRoot = db.doc(`point_ledger/${uid}_bonuses`);
        const signupLedgerEntry = signupLedgerRoot.collection("entries").doc("referral_signup");

        const outcome = await db.runTransaction(async (tx) => {
            const [userSnap, referrerSnap, friendshipSnap, signupLedgerSnap] = await Promise.all([
                tx.get(userRef),
                tx.get(referrerRef),
                tx.get(friendshipRef),
                tx.get(signupLedgerEntry),
            ]);

            if (!userSnap.exists) {
                throw new HttpsError("not-found", "가입 사용자 정보를 찾을 수 없습니다.");
            }
            if (!referrerSnap.exists) {
                throw new HttpsError("not-found", "초대한 사용자를 찾을 수 없습니다.");
            }
            if (userSnap.data()?.referredBy || signupLedgerSnap.exists) {
                throw new HttpsError("already-exists", "이미 초대 코드를 사용했습니다");
            }

            const userData = userSnap.data() || {};
            const referrerData = referrerSnap.data() || {};
            const inviteeName = getUserLabel(userData, request.auth?.token?.name || "회원");
            const referrerName = getUserLabel(referrerData, "친구");
            const friendshipData = friendshipSnap.exists ? (friendshipSnap.data() || {}) : null;
            const existingRequestedAt = friendshipData?.requestedAt || FieldValue.serverTimestamp();

            tx.set(userRef, {
                referredBy: referrerUid,
                coins: FieldValue.increment(200),
            }, { merge: true });
            tx.create(signupLedgerEntry, {
                userId: uid,
                category: "referral_signup",
                points: 200,
                referrerUserId: referrerUid,
                source: "referral_signup",
                credited: true,
                createdAt: FieldValue.serverTimestamp(),
            });
            tx.set(signupLedgerRoot, {
                userId: uid,
                type: "bonus",
                version: 2,
                lastSettledAt: FieldValue.serverTimestamp(),
            }, { merge: true });

            const { friendshipId } = upsertActiveFriendship(tx, {
                uidA: referrerUid,
                uidB: uid,
                nameA: referrerName,
                nameB: inviteeName,
                source: "invite_link_signup",
                requesterUid: friendshipData?.requesterUid || referrerUid,
                requestedAt: existingRequestedAt,
                inviterUid: referrerUid,
                inviteeUid: uid,
            });

            if (friendshipData?.status !== "active") {
                createFriendConnectedNotifications(tx, {
                    uidA: referrerUid,
                    uidB: uid,
                    nameA: referrerName,
                    nameB: inviteeName,
                    friendshipId,
                });
            }

            return {
                success: true,
                bonus: 200,
                inviterUid: referrerUid,
                inviterName: referrerName,
                // 알림은 추천인이 받는다. 담을 이름은 상대(가입한 사람)여야 한다.
                inviteeName,
                friendshipId,
                friendshipStatus: friendshipData?.status === "active" ? "already_active" : "connected",
            };
        });

        if (outcome.friendshipStatus === "connected") {
            await sendPushToUsers([referrerUid], buildFriendConnectedPushPayload({
                friendName: outcome.inviteeName,
                friendshipId: outcome.friendshipId
            }));
        }

        console.log(`referral signup: ${uid} ← ${referrerUid} (code: ${upperCode}) +200P +friendship`);
        return outcome;
    }
);

async function settleWelcomeBonus(uid) {
    const userRef = db.doc(`users/${uid}`);
    const ledgerRoot = db.doc(`point_ledger/${uid}_bonuses`);
    const ledgerEntry = ledgerRoot.collection("entries").doc("welcome_bonus");
    const result = await db.runTransaction(async (tx) => {
            const [userSnap, ledgerSnap] = await Promise.all([
                tx.get(userRef),
                tx.get(ledgerEntry),
            ]);
            if (!userSnap.exists) {
                throw new HttpsError("not-found", "사용자 정보를 찾을 수 없습니다.");
            }

            const userData = userSnap.data() || {};
            if (ledgerSnap.exists || userData.welcomeBonusGiven === true) {
                // 구 버전에서 이미 지급된 회원도 원장에 한 번만 이관하되 재지급하지 않는다.
                if (!ledgerSnap.exists) {
                    tx.create(ledgerEntry, {
                        userId: uid,
                        category: "welcome",
                        points: 200,
                        source: "legacy_welcome_bonus",
                        credited: false,
                        migratedAt: FieldValue.serverTimestamp(),
                    });
                    tx.set(ledgerRoot, {
                        userId: uid,
                        type: "bonus",
                        version: 2,
                        lastSettledAt: FieldValue.serverTimestamp(),
                    }, { merge: true });
                }
                return { success: false, reason: "already_given" };
            }

            // 2026-11-23 대표: 가입만 하고 기록하지 않는 회원이 많아(30일 발행의 70% 가 이 200P)
            // 첫 기록을 남겼을 때 준다. lastLogDate 는 awardPoints 가 포인트가 붙은 기록에만 적는다.
            if (!String(userData.lastLogDate || "").trim()) {
                return { success: false, reason: "no_record_yet" };
            }

            tx.create(ledgerEntry, {
                userId: uid,
                category: "welcome",
                points: 200,
                source: "welcome_bonus",
                credited: true,
                createdAt: FieldValue.serverTimestamp(),
            });
            tx.set(ledgerRoot, {
                userId: uid,
                type: "bonus",
                version: 2,
                lastSettledAt: FieldValue.serverTimestamp(),
            }, { merge: true });
            tx.set(userRef, {
                welcomeBonusGiven: true,
                coins: FieldValue.increment(200)
            }, { merge: true });
            return { success: true, bonus: 200 };
    });

    if (result.success) console.log(`welcome bonus +200P: ${uid}`);
    return result;
}

/**
 * 첫 기록 선물 +200P (1회만). 2026-11-23 부터 첫 기록 뒤에만 지급된다 — 기록 전에 부르면
 * no_record_yet. 보통은 awardPoints 트리거가 먼저 주고, 이 콜러블은 놓친 경우를 줍는다.
 */
exports.awardWelcomeBonus = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");
        return settleWelcomeBonus(uid);
    }
);

/**
 * 기존 회원 전체 가입 축하금 소급 지급 (관리자 전용)
 */
exports.ensureAdminAccess = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");

        const email = normalizeEmail(request.auth?.token?.email);
        const uidRef = db.doc(`admins/${uid}`);
        const uidSnap = await uidRef.get();
        if (uidSnap.exists) {
            if (email && uidSnap.data()?.email !== email) {
                await upsertAdminDoc(uid, email);
            }
            return { success: true, source: "uid" };
        }

        if (email) {
            const legacyEmailRef = db.doc(`admins/${email}`);
            const legacyEmailSnap = await legacyEmailRef.get();
            if (legacyEmailSnap.exists) {
                const legacyData = legacyEmailSnap.data() || {};
                await upsertAdminDoc(uid, email, {
                    ...legacyData,
                    legacySource: email,
                    migratedFromLegacyEmailDoc: true
                });
                return { success: true, source: "legacy-email-doc" };
            }
        }

        if (isBootstrapAdminEmail(email)) {
            await upsertAdminDoc(uid, email, {
                grantedByEmailWhitelist: true,
                grantedAt: new Date()
            });
            return { success: true, source: "email-whitelist" };
        }

        throw new HttpsError("permission-denied", "관리자 권한 필요");
    }
);

/**
 * 회원 앱에 관리자 코멘트를 전달하고 감사 이력을 남긴다.
 * 오늘 기록이 이미 있을 때만 해당 기록에도 코멘트를 투영한다.
 */
exports.submitAdminFeedback = onCall(
    { region: "asia-northeast3", maxInstances: 10, timeoutSeconds: 30 },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        const targetUid = String(request.data?.targetUid || "").trim();
        const message = String(request.data?.message || "").trim();
        // 대시보드 카드는 요약 한 줄을 머리로 쓰고 본문은 두 줄만 편다.
        // 요약이 없으면 본문 첫 문장을 대신 쓴다 — 카드 머리가 비면 안 된다.
        const rawSummary = String(request.data?.summary || "").trim();
        // 어떤 초안에서 나온 메시지인지. 주간 대기열이 "같은 종류를 4주 안에 또
        // 보내지 않는다" 를 판단하는 유일한 근거다. 직접 쓴 메시지는 빈 값이다.
        const draftKey = String(request.data?.draftKey || "").trim().slice(0, 64);
        if (!targetUid) {
            throw new HttpsError("invalid-argument", "대상 회원을 선택해 주세요.");
        }
        if (!message) {
            throw new HttpsError("invalid-argument", "코멘트를 입력해 주세요.");
        }
        if (rawSummary.length > 60) {
            throw new HttpsError("invalid-argument", "요약은 60자를 넘을 수 없습니다.");
        }
        if (message.length > 1000) {
            throw new HttpsError("invalid-argument", "코멘트는 1,000자 이내로 입력해 주세요.");
        }

        const feedbackDate = getCurrentKstDateString();
        const userRef = db.doc(`users/${targetUid}`);
        const dailyLogRef = db.doc(`daily_logs/${targetUid}_${feedbackDate}`);
        const [userSnap, dailyLogSnap] = await Promise.all([
            userRef.get(),
            dailyLogRef.get(),
        ]);
        if (!userSnap.exists) {
            throw new HttpsError("not-found", "대상 회원을 찾을 수 없습니다.");
        }

        const feedbackRef = db.collection("admin_feedback").doc();
        const batch = db.batch();
        const summary = rawSummary || message.split(/[.!?\n]/)[0].trim().slice(0, 60);
        batch.set(userRef, {
            adminFeedback: message,
            adminFeedbackSummary: summary,
            feedbackDate,
        }, { merge: true });
        batch.set(feedbackRef, {
            targetUserId: targetUid,
            message,
            summary,
            feedbackDate,
            draftKey,
            adminUid,
            createdAt: FieldValue.serverTimestamp(),
        });
        if (dailyLogSnap.exists) {
            batch.set(dailyLogRef, { adminFeedbackHistory: message }, { merge: true });
        }
        await batch.commit();

        return {
            success: true,
            feedbackDate,
            historyAttached: dailyLogSnap.exists,
        };
    }
);

function addDateKeyDays(dateKey, days) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ""));
    if (!match) return "";
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    date.setUTCDate(date.getUTCDate() + Number(days || 0));
    return date.toISOString().slice(0, 10);
}

function toKstDateKey(value) {
    if (!value) return "";
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    const date = value instanceof Date
        ? value
        : (typeof value?.toDate === "function" ? value.toDate() : new Date(value));
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return "";
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Seoul",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(date).reduce((result, part) => {
        if (part.type !== "literal") result[part.type] = part.value;
        return result;
    }, {});
    return parts.year && parts.month && parts.day ? `${parts.year}-${parts.month}-${parts.day}` : "";
}

// 관제탑 초기 화면은 브라우저 Firestore WebChannel 대신 Admin SDK 한 호출로 읽는다.
exports.getAdminDashboardSnapshot = onCall(
    { region: "asia-northeast3", timeoutSeconds: 30 },
    async (request) => {
        await assertAdminRequest(request);
        const todayStr = String(request.data?.todayStr || "").trim();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(todayStr)) {
            throw new HttpsError("invalid-argument", "todayStr 형식이 올바르지 않습니다.");
        }
        const ago7str = addDateKeyDays(todayStr, -6);

        const [usersSnap, recentLogsSnap, weekLogsSnap, reportsCountSnap, challengeSnap, monthlyRewardsSnap] = await Promise.all([
            db.collection("users").select(
                "customDisplayName", "displayName", "coins", "totalHbtEarned", "hbtBalance", "currentStreak",
                // 저장된 연속 기록은 마지막 기록일의 값이다. 둘을 같이 읽어야 오늘의 값을 구한다.
                "lastLogDate",
                "activeChallenges", "createdAt", "welcomeBonusGiven", "referredBy",
                "referralDay3BonusAt", "referralDay3BonusDate", "referralDay3BonusGiven",
                "referralDay7BonusAt", "referralDay7BonusDate", "referralDay7BonusGiven",
                "referralRecordPoints", "referralRecordRewardedAt"
            ).get(),
            db.collection("daily_logs").orderBy("date", "desc").limit(500)
                .select("awardedPoints").get(),
            db.collection("daily_logs").where("date", ">=", ago7str).where("date", "<=", todayStr)
                .select("date", "userId", "metrics", "awardedPoints").get(),
            db.collection("reports").count().get(),
            db.collection("blockchain_transactions")
                .where("type", "==", "challenge_settlement")
                .where("status", "==", "success")
                .select("status", "date", "updatedAt", "timestamp", "rewardPoints", "challengeId").get(),
            db.collection("monthly_rewards").orderBy("distributedAt", "desc").limit(24)
                .select("distributedAt", "winners").get()
        ]);

        const users = usersSnap.docs.map((docSnap) => {
            const data = docSnap.data() || {};
            return {
                id: docSnap.id,
                data: {
                    customDisplayName: data.customDisplayName || "",
                    displayName: data.displayName || "",
                    coins: Number(data.coins) || 0,
                    totalHbtEarned: Number(data.totalHbtEarned ?? data.hbtBalance) || 0,
                    currentStreak: resolveStoredStreak(data, todayStr),
                    activeChallenges: data.activeChallenges || {}
                }
            };
        });

        // 분야별 기록 = 그 분야 포인트를 받은 문서(대표 결정 2026-11-30: 기록한 날 = 포인트 받은 날).
        const recordTypes = { diet: 0, exercise: 0, mind: 0 };
        recentLogsSnap.forEach((docSnap) => {
            const awarded = docSnap.data()?.awardedPoints || {};
            if (isActiveAward({ dietPoints: awarded.dietPoints, diet: awarded.diet })) recordTypes.diet += 1;
            if (isActiveAward({ exercisePoints: awarded.exercisePoints, exercise: awarded.exercise })) recordTypes.exercise += 1;
            if (isActiveAward({ mindPoints: awarded.mindPoints, mind: awarded.mind })) recordTypes.mind += 1;
        });

        const weekLogs = weekLogsSnap.docs.map((docSnap) => {
            const data = docSnap.data() || {};
            return {
                date: String(data.date || ""),
                userId: String(data.userId || ""),
                metrics: data.metrics || {},
                awardedPoints: data.awardedPoints || {}
            };
        });

        // 보너스 규칙은 일별 시계열(getAdminDailySeries)과 같은 함수 하나로 센다.
        const bonusPointsMap = buildDailySeriesBonusMap({
            users: usersSnap.docs.map((docSnap) => docSnap.data() || {}),
            challengeTxs: challengeSnap.docs.map((docSnap) => docSnap.data() || {}),
            monthlyRewards: monthlyRewardsSnap.docs.map((docSnap) => docSnap.data() || {}),
            startDate: ago7str,
            endDate: todayStr,
            toKstDateKey,
        });

        const completedChallenges = { mini: 0, weekly: 0, master: 0 };
        challengeSnap.forEach((docSnap) => {
            const data = docSnap.data() || {};
            if (data.status !== "success") return;
            const challengeId = String(data.challengeId || "");
            if (challengeId.includes("3d")) completedChallenges.mini += 1;
            else if (challengeId.includes("7d")) completedChallenges.weekly += 1;
            else if (challengeId.includes("30d")) completedChallenges.master += 1;
        });

        return {
            users,
            weekLogs,
            reportsCount: Number(reportsCountSnap.data()?.count || 0),
            recordTypes,
            bonusPointsMap,
            completedChallenges,
            recentLogCount: recentLogsSnap.size
        };
    }
);

// 관제탑 캐시는 회원 정보(이메일·최근 건강 수치·처방 재료)를 담는다. meta 는 로그인한 회원
// 누구나 읽는 컬렉션(firestore.rules `match /meta/{docId}`)이라 여기에 두면 안 된다.
// admin_cache 는 규칙에 없어 기본 거부 — 서버(Admin SDK)만 읽고 쓴다. 규칙 배포가 필요 없다.
const ADMIN_CACHE_COLLECTION = "admin_cache";
const retiredLegacyAdminCaches = new Set();

function adminCacheRef(name) {
    return db.collection(ADMIN_CACHE_COLLECTION).doc(name);
}

/** 예전 자리(meta/<name>)에 남은 캐시를 지운다. 없는 문서를 지워도 성공이다. 인스턴스당 한 번. */
async function retireLegacyMetaAdminCache(name) {
    if (retiredLegacyAdminCaches.has(name)) return;
    retiredLegacyAdminCaches.add(name);
    try {
        await db.doc(`meta/${name}`).delete();
    } catch (error) {
        retiredLegacyAdminCaches.delete(name);
        console.error(`[admin-cache] 예전 meta/${name} 삭제 실패:`, error?.message || error);
    }
}

// 관제탑 대시보드 일별 활성 유저·지급 포인트 시계열(7·30·100·365일).
// 계산은 functions/admin-daily-series.js. 오래된 날은 admin_cache/adminDailySeries 에 모아 두고 다시 읽지 않는다.
exports.getAdminDailySeries = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120, memory: "512MiB" },
    async (request) => {
        await assertAdminRequest(request);
        const todayStr = String(request.data?.todayStr || "").trim();
        if (!dailySeries.isValidDateKey(todayStr)) {
            throw new HttpsError("invalid-argument", "todayStr 형식이 올바르지 않습니다.");
        }
        // 브라우저 시계가 틀려도 내일 이후를 오늘로 삼지 않는다.
        const serverToday = getCurrentKstDateString();
        if (todayStr > serverToday) {
            throw new HttpsError("invalid-argument", "todayStr 가 오늘보다 늦습니다.");
        }
        const days = dailySeries.normalizeRangeDays(request.data?.days);
        if (!days) {
            throw new HttpsError("invalid-argument", "기간은 7·30·100·365일 중 하나입니다.");
        }

        const dateKeys = dailySeries.listDateKeys(todayStr, days);
        const startDate = dateKeys[0];
        await retireLegacyMetaAdminCache("adminDailySeries");
        const cacheRef = adminCacheRef("adminDailySeries");
        let cachedDays = {};
        // 활성 기준이 바뀌면(2026-11-30 '문서 있음' → '포인트 받은 날') 예전 날짜별 합계는 버리고
        // 다시 센다. 탈퇴로 지워진 기록은 다시 세지 못하므로 그 몫만큼 옛날 활성·지급 포인트 막대가
        // 함께 조금 줄 수 있다(지급 포인트의 정의는 그대로다).
        let definitionChanged = false;
        try {
            const cached = await cacheRef.get();
            if (cached.exists) {
                const data = cached.data() || {};
                if (data.activeDefinition === dailySeries.ACTIVE_DEFINITION) {
                    cachedDays = data.days || {};
                } else {
                    definitionChanged = true;
                }
            }
        } catch (error) {
            console.warn("[getAdminDailySeries] 캐시 읽기 실패:", error?.message || error);
        }

        const readStart = dailySeries.planLogReadStart({ dateKeys, cachedDays, todayStr });
        const [logsSnap, usersSnap, challengeSnap, monthlyRewardsSnap] = await Promise.all([
            db.collection("daily_logs").where("date", ">=", readStart).where("date", "<=", todayStr)
                .select("date", "userId", "awardedPoints").get(),
            db.collection("users").select(
                "createdAt", "welcomeBonusGiven", "referredBy",
                "referralDay3BonusAt", "referralDay3BonusDate", "referralDay3BonusGiven",
                "referralDay7BonusAt", "referralDay7BonusDate", "referralDay7BonusGiven",
                "referralRecordPoints", "referralRecordRewardedAt"
            ).get(),
            db.collection("blockchain_transactions")
                .where("type", "==", "challenge_settlement")
                .where("status", "==", "success")
                .select("status", "date", "updatedAt", "timestamp", "rewardPoints").get(),
            db.collection("monthly_rewards").orderBy("distributedAt", "desc").limit(24)
                .select("distributedAt", "winners").get()
        ]);

        const freshDays = dailySeries.aggregateLogsByDate(
            logsSnap.docs.map((docSnap) => docSnap.data() || {}),
            readStart,
            todayStr
        );
        const bonusPointsMap = buildDailySeriesBonusMap({
            users: usersSnap.docs.map((docSnap) => docSnap.data() || {}),
            challengeTxs: challengeSnap.docs.map((docSnap) => docSnap.data() || {}),
            monthlyRewards: monthlyRewardsSnap.docs.map((docSnap) => docSnap.data() || {}),
            startDate,
            endDate: todayStr,
            toKstDateKey,
        });
        const { rows, nextCache, cacheChanged } = dailySeries.buildDailySeries({
            dateKeys, cachedDays, freshDays, bonusPointsMap, todayStr
        });

        if (cacheChanged || definitionChanged) {
            try {
                await cacheRef.set({
                    days: nextCache,
                    activeDefinition: dailySeries.ACTIVE_DEFINITION,
                    updatedAt: FieldValue.serverTimestamp(),
                });
            } catch (error) {
                console.warn("[getAdminDailySeries] 캐시 저장 건너뜀:", error?.message || error);
            }
        }

        return { days, todayStr, rows, logReadFrom: readStart, logDocsRead: logsSnap.size };
    }
);

/**
 * 해빛코치 연결 코드 생성 (10분 유효)
 */
exports.generateChatbotLinkCode = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");

        const userRef = db.doc(`users/${uid}`);
        const userSnap = await userRef.get();
        if (!userSnap.exists) {
            throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
        }

        let code = "";
        let collision = true;
        for (let attempt = 0; attempt < 5 && collision; attempt += 1) {
            code = generateAlphaNumericCode(CHATBOT_LINK_CODE_LENGTH);
            const existing = await db.collection("users")
                .where("chatbotLinkCode", "==", code)
                .limit(1)
                .get();
            collision = !existing.empty;
        }

        if (collision || !code) {
            throw new HttpsError("aborted", "연결 코드 생성에 실패했습니다. 잠시 후 다시 시도해주세요.");
        }

        const expiresAt = new Date(Date.now() + CHATBOT_LINK_CODE_TTL_MINUTES * 60 * 1000);
        await userRef.set({
            chatbotLinkCode: code,
            chatbotLinkCodeExpiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
            chatbotLinkCodeGeneratedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        return {
            code,
            expiresAt: expiresAt.toISOString(),
            ttlMinutes: CHATBOT_LINK_CODE_TTL_MINUTES
        };
    }
);

exports.prepareShareMediaAssets = onCall(
    // 256MiB에서는 영상 썸네일 생성(영상 다운로드 + ffmpeg)이 한도를 넘겨 컨테이너가
    // 죽고, 같은 요청에 실려 있던 사진들까지 통째로 실패했다.
    { region: "asia-northeast3", memory: "512MiB", timeoutSeconds: 120 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const rawItems = Array.isArray(request.data?.items) ? request.data.items.slice(0, SHARE_MEDIA_MAX_ITEMS) : [];
        if (!rawItems.length) return { items: [] };

        const normalizedItems = rawItems.map((item, index) => normalizeShareMediaRequestItem(item, index));
        // 순차 처리한다. 동시에 받으면 원본 여러 장의 버퍼와 base64 문자열이 함께
        // 살아 있어 메모리가 몇 배로 튄다. 한 항목이 실패해도 나머지는 살린다.
        const items = [];
        let responseBytes = 0;
        for (const item of normalizedItems) {
            let src = "";
            try {
                // 장수에 따라 한 장의 허용 크기를 줄인 적이 있는데, 그게 사진을 통째로
                // 버렸다. 썸네일이 아직 안 올라간 사진은 원본으로 오는데 그게 1.6MB만
                // 돼도 잘려 나가, 갤러리에는 멀쩡히 보이는 사진이 카드에서만 회색 칸이
                // 됐다. 줄여서 담을 수단이 없다면 버리는 것보다 그냥 담는 게 낫다.
                src = await loadShareMediaDataUrl(item.candidateUrls, SHARE_MEDIA_ITEM_MAX_BYTES);
            } catch (error) {
                console.warn("[prepareShareMediaAssets] item failed:", item.category, error?.message || error);
            }
            // 담은 뒤에 한도를 넘었는지 보면 이미 늦다 — 그 한 장이 응답을 한도 밖으로
            // 밀어낸 뒤다. 넣기 전에 들어갈 자리가 있는지 보고, 없으면 이 장만 뺀다.
            if (src && (responseBytes + src.length) > SHARE_MEDIA_RESPONSE_BUDGET_BYTES) {
                console.warn("[prepareShareMediaAssets] response budget reached, dropping:", item.category, src.length);
                src = "";
            }
            responseBytes += src.length;
            items.push({
                category: item.category,
                type: item.type,
                src,
                prepared: !!src,
            });
        }

        return { items };
    }
);

// 동의 창을 띄우기 직전에 서버 기록을 직접 읽어 준다.
//
// 이미 동의한 회원에게 "가입 전 확인" 창이 뜨는 제보가 9/18, 9/24, 9/26 에 이어졌다.
// 9/24 에는 그 시각 서버 기록이 멀쩡했다(읽기 시점 조회). 서버 쪽에는 동의 기록을
// 지우는 쓰기가 없다 — 모든 users 쓰기가 merge 다. 틀린 답은 기기의 Firestore SDK
// (오프라인 캐시·연결 복구 중 스냅샷)에서 나왔다. fromCache, getDocFromServer 로 두 번
// 막았는데도 새어 나왔다. 그래서 창을 여는 결정은 기기 SDK 를 거치지 않는 이 답으로 한다.
exports.getMyConsents = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const snap = await db.doc(`users/${uid}`).get();
        const consents = snap.exists ? (snap.get("consents") || {}) : {};
        return { exists: snap.exists, consents };
    }
);

exports.ensureReferralCode = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const userRef = db.doc(`users/${uid}`);
        const referralCode = await ensureStableReferralCode(userRef);
        return {
            success: true,
            referralCode,
            link: `${APP_BASE_URL}/i/${referralCode}`
        };
    }
);

// 초대 보상(친구 3일 달성 시 +500P)은 이미 지급되고 있는데, 초대한 사람이 그걸
// 볼 방법이 없었다. 몇 명이 들어왔는지도, 500P가 왜 들어왔는지도 알 수 없어
// 보상이 있으나 마나였다. Firestore 규칙상 남의 user 문서를 클라이언트가 못 읽으므로
// 서버에서 집계해 준다.
//
// 사람 이름이나 uid는 돌려주지 않는다. 화면에 필요한 건 숫자뿐이고, 초대받은 사람이
// 아직 친구 수락 전일 수도 있어 신원을 넘기면 과한 노출이 된다.
const INVITE_STATUS_SCAN_LIMIT = 500;

exports.getSharedCardImage = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        // 로그인 전 방문자가 부르는 유일한 카드 API다. 토큰을 이미 아는 사람에게
        // 그 카드 이미지 주소만 돌려준다. 초대한 사람이 누구인지, 다른 기록이
        // 무엇인지는 여기서 절대 나가지 않는다.
        const token = String(request.data?.token || "").trim();
        if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return { imageUrl: "" };

        try {
            const snap = await db.doc(`share_cards/${token}`).get();
            if (!snap.exists) return { imageUrl: "" };

            const card = snap.data() || {};
            const expiresAtMs = card.expiresAt?.toMillis ? card.expiresAt.toMillis() : 0;
            if (expiresAtMs && expiresAtMs < Date.now()) return { imageUrl: "" };

            return { imageUrl: String(card.imageUrl || "") };
        } catch (error) {
            console.warn("[getSharedCardImage] failed:", token, error?.message || error);
            return { imageUrl: "" };
        }
    }
);

exports.getMyInviteStatus = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const [inviteeSnap, ledgerSnap] = await Promise.all([
            db.collection("users")
                .where("referredBy", "==", uid)
                .select("referralDay3BonusGiven", "referralRecordDays", "customDisplayName", "displayName")
                .limit(INVITE_STATUS_SCAN_LIMIT)
                .get(),
            // 실제로 적립된 금액은 원장이 진실이다. 인원수 × 500으로 추정하지 않는다.
            // 2026-11-03: 친구가 기록한 날마다 받는 몫(referral_first, referral_record_day1~3)도 더한다.
            db.doc(`point_ledger/${uid}_bonuses`)
                .collection("entries")
                .where("category", "in", [...REFERRAL_INVITER_CATEGORIES])
                .limit(INVITE_STATUS_SCAN_LIMIT)
                .get(),
        ]);

        // "3일 기록" 을 다 채운 친구 — 예전 규칙(3일 연속)으로 받은 친구도 센다.
        let milestoneCount = 0;
        const friends = [];
        inviteeSnap.forEach((doc) => {
            const data = doc.data() || {};
            const recordedDays = data.referralDay3BonusGiven === true ? 3 : Math.min(3, Number(data.referralRecordDays) || 0);
            if (recordedDays >= 3) milestoneCount += 1;
            friends.push({
                name: resolvePublicName(data),
                recordedDays,
            });
        });
        // 아직 기록 중인 친구가 위로 오게, 같으면 이름 순.
        friends.sort((a, b) => (a.recordedDays >= 3) - (b.recordedDays >= 3) || b.recordedDays - a.recordedDays || a.name.localeCompare(b.name, "ko"));

        // credited는 이중지급을 막는 표식이지 표시 필터가 아니다. 지급 여부는
        // checkReferralMilestone이 ledgerSnap.exists로 이미 막는다.
        //
        // 원장이 생기기 전에 지급된 보상은 credited:false + legacy_referral_milestone로
        // 백필돼 있다. 그 돈은 옛 코드가 users.coins를 실제로 올려 주고 나갔다.
        // 그것까지 빼면 이미 받은 사람에게 0P가 보이는데, 이 화면은 바로 그
        // "500P가 왜 들어왔는지 모르겠다"를 없애려고 만든 화면이다.
        let earnedPoints = 0;
        ledgerSnap.forEach((doc) => {
            const entry = doc.data() || {};
            earnedPoints += Number(entry.points || 0);
        });

        const invitedCount = inviteeSnap.size;
        return {
            invitedCount,
            milestoneCount,
            // 아직 3일을 못 채운 사람 — "조금만 더" 안내에 쓴다.
            pendingCount: Math.max(0, invitedCount - milestoneCount),
            earnedPoints,
            // 초대한 친구가 어디까지 왔는지 — 프로필 초대 현황 아래 목록(최대 20명).
            friends: friends.slice(0, 20),
        };
    }
);

// ===== 공유 카드 링크 미리보기 (동적 OG) =====
//
// 카톡·페북 크롤러는 자바스크립트를 실행하지 않으므로, 앱 주소를 붙여넣으면
// index.html에 박힌 고정 og:image(브랜드 이미지)만 보인다. 열 명이 각자 다른
// 카드를 공유해도 미리보기가 전부 똑같아서 두 번째부터는 아무도 안 누른다.
//
// 카드 PNG는 브라우저 캔버스에서 만들어지므로 서버가 다시 그릴 필요는 없다.
// 클라이언트가 만든 그 이미지를 Storage에 올려 두고, 이 함수가 크롤러에게
// og:image로 가리켜 준다. 사람은 앱으로 넘긴다.
const SHARE_CARD_TTL_DAYS = 30;

function escapeHtmlAttribute(value = "") {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function buildShareCardHtml({
    imageUrl = "",
    targetUrl = "",
    title = "",
    description = "",
    imageWidth = 1080,
    imageHeight = 1080
}) {
    const safeImage = escapeHtmlAttribute(imageUrl);
    const safeTarget = escapeHtmlAttribute(targetUrl);
    const safeTitle = escapeHtmlAttribute(title);
    const safeDesc = escapeHtmlAttribute(description);
    // 크롤러는 meta만 읽고 끝낸다. 사람 브라우저는 곧바로 앱으로 넘어간다.
    return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<meta property="og:type" content="website">
<meta property="og:title" content="${safeTitle}">
<meta property="og:description" content="${safeDesc}">
<meta property="og:image" content="${safeImage}">
<meta property="og:image:width" content="${imageWidth}">
<meta property="og:image:height" content="${imageHeight}">
<meta property="og:url" content="${safeTarget}">
<meta property="og:site_name" content="해빛스쿨">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${safeTitle}">
<meta name="twitter:description" content="${safeDesc}">
<meta name="twitter:image" content="${safeImage}">
<link rel="canonical" href="${safeTarget}">
<meta http-equiv="refresh" content="0; url=${safeTarget}">
<style>
:root { color-scheme: light; }
body {
  margin: 0; min-height: 100vh; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 14px;
  background: linear-gradient(160deg, #FFF6EA 0%, #FFFAF3 52%, #EEF8F0 100%);
  font-family: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
  color: #8a6336; text-align: center; padding: 24px;
}
.mark { font-size: 30px; font-weight: 900; color: #E65100; letter-spacing: -0.5px; }
.msg { font-size: 15px; font-weight: 700; color: #a89078; }
.go {
  margin-top: 6px; padding: 12px 22px; border-radius: 999px;
  background: linear-gradient(135deg, #FF8C00 0%, #FF6D00 100%);
  color: #fff; font-weight: 800; font-size: 15px; text-decoration: none;
}
</style>
</head>
<body>
<div class="mark">습관학교 해빛스쿨</div>
<div class="msg">잠시 후 이동합니다…</div>
<a class="go" href="${safeTarget}">바로 열기</a>
<script>location.replace(${JSON.stringify(targetUrl)});</script>
</body>
</html>`;
}

// 초대 링크 미리보기.
//
// `?ref=CODE` 에는 전용 OG 를 붙일 수 없다. Firebase Hosting 의 rewrite 는
// 쿼리스트링을 매칭하지 못해서, ref 가 붙든 말든 같은 index.html 이 나가고
// 미리보기도 앱 일반 소개로 뜬다. 그래서 경로를 쓴다.
//
// `/i/CODE` 는 이 함수가 받아 초대한 사람 이름이 담긴 OG 를 돌려주고, 사람
// 브라우저는 곧바로 `/?ref=CODE` 로 넘어간다. 기존 추천 가입 흐름
// (processReferralSignup)은 그대로다 — 링크 모양만 바뀌고 동작은 같다.
const INVITE_CODE_PATTERN = /^[A-Z0-9]{6}$/;

// 모임 공지용 초대 링크 (/i/CODE?g=runbickers). 2026-11-07: 앱 주소(/?group=runbickers)를
// 카톡에 올리니 미리보기가 뜨지 않았다. 같은 짧은 링크로 모임 카드를 보여 주고 모임 창까지 연다.
const INVITE_GROUP_CARDS = {
    runbickers: {
        title: "런비커스 × 해빛스쿨 4주 달리기 모임",
        description: "4주 동안 14번 인증하면 1,000P! 이 링크로 가입하면 초대 선물 200P, 첫 4주 참가비도 없어요."
    }
};

exports.inviteLinkPreview = onRequest(
    { region: "asia-northeast3", cors: false },
    async (req, res) => {
        const fallbackUrl = `${APP_BASE_URL}/`;
        try {
            // 짧은 런비커스 주소(2026-11-22 대표): /run 과 /run/CODE 는 /i/CODE?g=runbickers 와 같다. 코드는 없어도 된다.
            const segments = String(req.path || "").split("/").filter(Boolean);
            const isRunPath = segments[0] === "run";
            const rawCode = isRunPath ? (segments[1] || "") : (segments.pop() || "");
            const code = rawCode.trim().toUpperCase();
            const hasCode = INVITE_CODE_PATTERN.test(code);
            // 코드가 이상하면 조용히 앱으로 보낸다. 실패 화면을 보여 줄 이유가 없다.
            if (!hasCode && !isRunPath) {
                res.redirect(302, fallbackUrl);
                return;
            }

            // 같은 초대 링크를 여러 채널에 올리므로, 어디에 올린 링크인지는 꼬리표
            // (/i/CODE?s=tiktok)로 가른다. 앱이 첫 방문 기록에 남긴다. 짧은 영문만 넘긴다.
            const sourceTag = String(req.query?.s || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 20);
            const groupSlug = isRunPath ? "runbickers" : String(req.query?.g || "").toLowerCase();
            const groupCard = Object.prototype.hasOwnProperty.call(INVITE_GROUP_CARDS, groupSlug) ? INVITE_GROUP_CARDS[groupSlug] : null;
            const targetParams = [
                hasCode ? `ref=${code}` : "",
                sourceTag ? `src=${sourceTag}` : "",
                groupCard ? `group=${groupSlug}` : "",
            ].filter(Boolean);
            const targetUrl = `${APP_BASE_URL}/?${targetParams.join("&")}`;

            // 이름을 못 찾아도 초대는 성립한다. 조회 실패로 미리보기를 포기하지 않는다.
            let inviterName = "";
            if (hasCode) try {
                const snap = await db.collection("users")
                    .where("referralCode", "==", code)
                    .limit(1)
                    .get();
                if (!snap.empty) {
                    inviterName = String(getUserLabel(snap.docs[0].data(), "") || "").slice(0, 20);
                }
            } catch (lookupError) {
                console.warn("[inviteLinkPreview] 초대자 조회 실패:", lookupError?.message || lookupError);
            }

            const html = buildShareCardHtml({
                imageUrl: `${APP_BASE_URL}/icons/og-invite.png`,
                imageWidth: 1200,
                imageHeight: 630,
                targetUrl,
                title: groupCard?.title || (inviterName
                    ? `${inviterName}님이 건강 습관에 초대했어요`
                    : "당신의 건강을 위해 초대합니다"),
                description: groupCard?.description || "매일의 식단·운동·수면을 기록하고 함께 건강한 습관을 만들어요. 해빛스쿨 습관학교."
            });

            res.set("Cache-Control", "public, max-age=600, s-maxage=600");
            res.status(200).send(html);
        } catch (error) {
            console.error("[inviteLinkPreview] 실패:", error?.message || error);
            res.redirect(302, fallbackUrl);
        }
    }
);

// 초대 링크로 들어온, 아직 로그인하지 않은 방문자에게 "누가" 초대했는지 알려 준다.
//
// 2026-10-01: 9월 초대 링크 방문자 70명 중 로그인 버튼을 누른 사람은 10명(14%).
// 46명은 화면을 끝까지 내려 봤는데 떠났다. 화면에는 "친구가 초대했어요" 뿐이었다 —
// 카톡 미리보기에는 초대한 사람 이름이 있었는데(inviteLinkPreview) 들어오면 사라졌다.
// 이름은 그 미리보기에 이미 공개된 것이고, 기록한 날 수 하나만 더한다(3일 이상일 때만).
exports.getInviteLandingInfo = onCall(
    { region: "asia-northeast3", maxInstances: 5 },
    async (request) => {
        const code = String(request.data?.code || "").trim().toUpperCase();
        if (!INVITE_CODE_PATTERN.test(code)) return { found: false };
        const snap = await db.collection("users").where("referralCode", "==", code).limit(1).get();
        if (snap.empty) return { found: false };
        const inviterDoc = snap.docs[0];
        const inviterName = String(getUserLabel(inviterDoc.data(), "") || "").slice(0, 20);
        let recordDays = 0;
        try {
            const countSnap = await db.collection("daily_logs")
                .where("userId", "==", inviterDoc.id)
                .count()
                .get();
            recordDays = Number(countSnap.data().count) || 0;
        } catch (error) {
            console.warn("[getInviteLandingInfo] 기록 수 조회 실패:", error?.message || error);
        }
        return {
            found: true,
            inviterName,
            recordDays: recordDays >= 3 ? recordDays : 0,
        };
    }
);

exports.shareCardPreview = onRequest(
    { region: "asia-northeast3", cors: false },
    async (req, res) => {
        const token = String(req.path || "").split("/").filter(Boolean).pop() || "";
        const fallbackUrl = `${APP_BASE_URL}/#gallery`;

        // 토큰이 이상하거나 카드가 없어졌으면 조용히 앱으로 보낸다. 실패 화면을
        // 보여 줄 이유가 없다.
        if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
            res.redirect(302, fallbackUrl);
            return;
        }

        try {
            const snap = await db.doc(`share_cards/${token}`).get();
            if (!snap.exists) {
                res.redirect(302, fallbackUrl);
                return;
            }

            const card = snap.data() || {};
            const expiresAtMs = card.expiresAt?.toMillis ? card.expiresAt.toMillis() : 0;
            if (expiresAtMs && expiresAtMs < Date.now()) {
                res.redirect(302, fallbackUrl);
                return;
            }

            const refCode = String(card.refCode || "").trim().toUpperCase();
            // 랜딩에서 '방금 본 그 카드'를 다시 보여주려면 어느 카드였는지 알아야 한다.
            // 토큰은 방문자가 이미 주소로 들고 있던 값이라 새로 노출되는 정보가 없다.
            const targetUrl = /^[A-Z0-9]{6}$/.test(refCode)
                ? `${APP_BASE_URL}/?ref=${refCode}&card=${encodeURIComponent(token)}#gallery`
                : fallbackUrl;

            const html = buildShareCardHtml({
                imageUrl: String(card.imageUrl || ""),
                targetUrl,
                title: "해빛스쿨 - 오늘의 습관 기록",
                description: "사진 찍고 포인트 모아 기프티콘. 함께 시작해요.",
            });

            // 크롤러가 다시 물어볼 때를 위해 잠깐 캐시하되, 만료 뒤에는 사라져야 하므로 짧게 둔다.
            res.set("Cache-Control", "public, max-age=600, s-maxage=600");
            res.status(200).send(html);
        } catch (error) {
            console.warn("[shareCardPreview] failed:", token, error?.message || error);
            res.redirect(302, fallbackUrl);
        }
    }
);

// 공유한 카드가 영원히 남지는 않게 한다. 카톡에 보낸 이미지가 계정을 지운 뒤에도
// 열리면 곤란하고, 저장 비용도 계속 쌓인다.
exports.cleanupExpiredShareCards = onSchedule(
    {
        region: "asia-northeast3",
        schedule: "40 3 * * *",
        timeZone: "Asia/Seoul",
        timeoutSeconds: 300,
        memory: "256MiB"
    },
    async () => {
        const now = new Date();
        const expired = await db.collection("share_cards")
            .where("expiresAt", "<=", now)
            .limit(400)
            .get();

        if (expired.empty) {
            console.log("cleanupExpiredShareCards: nothing to remove");
            return;
        }

        const bucket = admin.storage().bucket();
        let removedFiles = 0;
        for (const doc of expired.docs) {
            const storagePath = String(doc.data()?.storagePath || "").trim();
            if (storagePath) {
                try {
                    await bucket.file(storagePath).delete({ ignoreNotFound: true });
                    removedFiles += 1;
                } catch (error) {
                    console.warn("[cleanupExpiredShareCards] file delete failed:", storagePath, error?.message || error);
                }
            }
            await doc.ref.delete().catch(() => {});
        }

        console.log(`cleanupExpiredShareCards: removed ${expired.size} cards (${removedFiles} files)`);
    }
);

exports.acceptInviteLinkFriendship = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");

        const referralCode = String(request.data?.referralCode || "").trim().toUpperCase();
        const previewOnly = request.data?.previewOnly === true;
        if (!referralCode || referralCode.length !== 6) {
            throw new HttpsError("invalid-argument", "유효하지 않은 초대 코드");
        }

        const inviterQuery = await db.collection("users")
            .where("referralCode", "==", referralCode)
            .limit(1)
            .get();

        if (inviterQuery.empty) {
            throw new HttpsError("not-found", "존재하지 않는 초대 링크입니다.");
        }

        const inviterUid = inviterQuery.docs[0].id;
        const inviterRef = db.doc(`users/${inviterUid}`);
        const userRef = db.doc(`users/${uid}`);
        const friendshipRef = db.doc(`friendships/${buildFriendshipId(uid, inviterUid)}`);

        if (inviterUid === uid) {
            return { success: true, status: "self" };
        }

        if (previewOnly) {
            const [userSnap, inviterSnap, friendshipSnap] = await Promise.all([
                userRef.get(),
                inviterRef.get(),
                friendshipRef.get(),
            ]);

            if (!userSnap.exists) {
                throw new HttpsError("not-found", "사용자 정보를 찾을 수 없습니다.");
            }
            if (!inviterSnap.exists) {
                throw new HttpsError("not-found", "초대한 사용자를 찾을 수 없습니다.");
            }

            const inviterData = inviterSnap.data() || {};
            const inviterName = getUserLabel(inviterData, "친구");
            const friendshipData = friendshipSnap.exists ? (friendshipSnap.data() || {}) : null;

            if (friendshipData?.status === "active") {
                return {
                    success: true,
                    status: "already_active",
                    inviterUid,
                    inviterName,
                };
            }

            return {
                success: true,
                status: friendshipData?.status === "pending" && !isPendingFriendshipExpired(friendshipData)
                    ? "pending_to_active"
                    : "ready_to_connect",
                inviterUid,
                inviterName,
            };
        }

        const outcome = await db.runTransaction(async (tx) => {
            const [userSnap, inviterSnap, friendshipSnap] = await Promise.all([
                tx.get(userRef),
                tx.get(inviterRef),
                tx.get(friendshipRef),
            ]);

            if (!userSnap.exists) {
                throw new HttpsError("not-found", "사용자 정보를 찾을 수 없습니다.");
            }
            if (!inviterSnap.exists) {
                throw new HttpsError("not-found", "초대한 사용자를 찾을 수 없습니다.");
            }

            const userData = userSnap.data() || {};
            const inviterData = inviterSnap.data() || {};
            const userName = getUserLabel(userData, request.auth?.token?.name || "회원");
            const inviterName = getUserLabel(inviterData, "친구");
            const friendshipData = friendshipSnap.exists ? (friendshipSnap.data() || {}) : null;

            if (friendshipData?.status === "active") {
                applyFriendCacheUpdate(tx, inviterUid, uid, true);
                return {
                    success: true,
                    status: "already_active",
                    inviterUid,
                    inviterName,
                };
            }

            const requestedAt = friendshipData?.requestedAt || FieldValue.serverTimestamp();
            const { friendshipId } = upsertActiveFriendship(tx, {
                uidA: inviterUid,
                uidB: uid,
                nameA: inviterName,
                nameB: userName,
                source: "invite_link_existing",
                requesterUid: friendshipData?.requesterUid || inviterUid,
                requestedAt,
                inviterUid,
                inviteeUid: uid,
            });

            createFriendConnectedNotifications(tx, {
                uidA: inviterUid,
                uidB: uid,
                nameA: inviterName,
                nameB: userName,
                friendshipId,
            });

            return {
                success: true,
                status: friendshipData?.status === "pending" && !isPendingFriendshipExpired(friendshipData)
                    ? "pending_promoted"
                    : "connected",
                inviterUid,
                inviterName,
                // 알림은 초대자가 받는다. 담을 이름은 상대(링크를 쓴 사람)여야 한다.
                inviteeName: userName,
                friendshipId,
            };
        });

        if (outcome.status === "connected" || outcome.status === "pending_promoted") {
            await sendPushToUsers([inviterUid], buildFriendConnectedPushPayload({
                friendName: outcome.inviteeName,
                friendshipId: outcome.friendshipId
            }));
        }

        return outcome;
    }
);

/**
 * 앱에서 친구 요청 생성
 */
exports.getInviteLeaderboard = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        await assertAdminRequest(request);

        const [usersSnap, friendshipsSnap] = await Promise.all([
            db.collection("users").get(),
            db.collection("friendships").where("status", "==", "active").get(),
        ]);

        return {
            rows: buildInviteLeaderboard({
                users: usersSnap.docs,
                friendships: friendshipsSnap.docs,
                todayStr: getCurrentKstDateString(),
            }).slice(0, 10),
            generatedAt: new Date().toISOString(),
        };
    }
);

exports.requestFriend = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");

        const rawTargetUid = typeof request.data?.targetUid === "string" ? request.data.targetUid.trim() : "";
        const rawFriendCode = typeof request.data?.friendCode === "string" ? request.data.friendCode.trim().toUpperCase() : "";

        let targetUid = rawTargetUid;
        if (!targetUid && rawFriendCode) {
            const targetQuery = await db.collection("users")
                .where("referralCode", "==", rawFriendCode)
                .limit(1)
                .get();
            if (targetQuery.empty) {
                throw new HttpsError("not-found", "해당 친구 코드를 가진 사용자를 찾지 못했습니다.");
            }
            targetUid = targetQuery.docs[0].id;
        }

        if (!targetUid) {
            throw new HttpsError("invalid-argument", "친구 대상 정보가 필요합니다.");
        }
        if (targetUid === uid) {
            throw new HttpsError("invalid-argument", "자기 자신에게는 친구 요청을 보낼 수 없습니다.");
        }

        const friendshipId = buildFriendshipId(uid, targetUid);
        const friendshipRef = db.doc(`friendships/${friendshipId}`);
        const requesterRef = db.doc(`users/${uid}`);
        const targetRef = db.doc(`users/${targetUid}`);
        const notificationRef = db.collection("notifications").doc();

        const outcome = await db.runTransaction(async (tx) => {
            const [requesterSnap, targetSnap, friendshipSnap] = await Promise.all([
                tx.get(requesterRef),
                tx.get(targetRef),
                tx.get(friendshipRef)
            ]);

            if (!requesterSnap.exists) {
                throw new HttpsError("not-found", "요청자 정보를 찾을 수 없습니다.");
            }
            if (!targetSnap.exists) {
                throw new HttpsError("not-found", "친구 요청 대상을 찾을 수 없습니다.");
            }

            const requesterData = requesterSnap.data() || {};
            const targetData = targetSnap.data() || {};
            const requesterName = getUserLabel(requesterData, request.auth?.token?.name || "회원");
            const targetName = getUserLabel(targetData, "친구");
            const friendshipData = friendshipSnap.exists ? (friendshipSnap.data() || {}) : null;

            if (friendshipData?.status === "active") {
                applyFriendCacheUpdate(tx, uid, targetUid, true);
                return { status: "already_friends", friendshipId, targetUid, targetName };
            }

            if (friendshipData?.status === "pending" && !isPendingFriendshipExpired(friendshipData)) {
                if (friendshipData.pendingForUid === uid) {
                    return { status: "incoming_pending", friendshipId, targetUid, targetName };
                }
                if (friendshipData.requesterUid === uid) {
                    return { status: "pending_exists", friendshipId, targetUid, targetName };
                }
                return { status: "pending_exists", friendshipId, targetUid, targetName };
            }

            if (isPendingFriendshipExpired(friendshipData)) {
                tx.set(friendshipRef, {
                    status: "expired",
                    updatedAt: FieldValue.serverTimestamp(),
                    respondedAt: FieldValue.serverTimestamp()
                }, { merge: true });
            }

            const expiresAt = new Date(Date.now() + FRIEND_REQUEST_TTL_DAYS * 24 * 60 * 60 * 1000);
            const requestedAt = FieldValue.serverTimestamp();

            tx.set(friendshipRef, {
                users: buildFriendshipUsers(uid, targetUid),
                userNames: {
                    [uid]: requesterName,
                    [targetUid]: targetName
                },
                status: "pending",
                requesterUid: uid,
                requesterName,
                pendingForUid: targetUid,
                requestedAt,
                expiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
                respondedAt: null,
                acceptedAt: null,
                source: "app",
                updatedAt: requestedAt
            }, { merge: true });

            tx.set(notificationRef, {
                postOwnerId: targetUid,
                type: "friend_request",
                fromUserId: uid,
                fromUserName: requesterName,
                friendshipId,
                createdAt: requestedAt,
                expiresAt: admin.firestore.Timestamp.fromDate(expiresAt)
            });

            return { status: "pending_created", friendshipId, targetUid, targetName, requesterName };
        });

        if (outcome.status === "pending_created") {
            await sendPushToUsers([outcome.targetUid], buildFriendRequestPushPayload({
                requesterName: outcome.requesterName,
                friendshipId: outcome.friendshipId
            }));
        }

        return outcome;
    }
);

/**
 * 친구 요청 수락/거절
 */
exports.respondFriendRequest = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");

        const friendshipId = typeof request.data?.friendshipId === "string" ? request.data.friendshipId.trim() : "";
        const accept = request.data?.accept;
        if (!friendshipId) {
            throw new HttpsError("invalid-argument", "friendshipId가 필요합니다.");
        }
        if (typeof accept !== "boolean") {
            throw new HttpsError("invalid-argument", "accept 값이 필요합니다.");
        }

        const friendshipRef = db.doc(`friendships/${friendshipId}`);
        const outcome = await db.runTransaction(async (tx) => {
            const friendshipSnap = await tx.get(friendshipRef);
            if (!friendshipSnap.exists) {
                throw new HttpsError("not-found", "친구 요청을 찾을 수 없습니다.");
            }

            const friendshipData = friendshipSnap.data() || {};
            if (!Array.isArray(friendshipData.users) || !friendshipData.users.includes(uid)) {
                throw new HttpsError("permission-denied", "이 친구 요청에 응답할 권한이 없습니다.");
            }
            if (friendshipData.status === "active") {
                return { result: "already_active", friendshipId };
            }
            if (friendshipData.status !== "pending") {
                throw new HttpsError("failed-precondition", "이미 처리된 친구 요청입니다.");
            }
            if (friendshipData.pendingForUid !== uid) {
                throw new HttpsError("permission-denied", "수락 또는 거절은 요청을 받은 사용자만 할 수 있습니다.");
            }
            if (isPendingFriendshipExpired(friendshipData)) {
                tx.set(friendshipRef, {
                    status: "expired",
                    updatedAt: FieldValue.serverTimestamp(),
                    respondedAt: FieldValue.serverTimestamp()
                }, { merge: true });
                throw new HttpsError("deadline-exceeded", "친구 요청이 만료되었습니다.");
            }

            const requesterUid = friendshipData.requesterUid;
            const requesterRef = db.doc(`users/${requesterUid}`);
            const targetRef = db.doc(`users/${uid}`);
            const [requesterSnap, targetSnap] = await Promise.all([
                tx.get(requesterRef),
                tx.get(targetRef)
            ]);

            if (!requesterSnap.exists || !targetSnap.exists) {
                throw new HttpsError("not-found", "친구 요청 사용자 정보를 찾을 수 없습니다.");
            }

            const requesterData = requesterSnap.data() || {};
            const targetData = targetSnap.data() || {};
            const requesterName = getUserLabel(requesterData, friendshipData.requesterName || "친구");
            const targetName = getUserLabel(targetData, request.auth?.token?.name || "친구");
            const now = FieldValue.serverTimestamp();

            if (!accept) {
                tx.set(friendshipRef, {
                    users: buildFriendshipUsers(requesterUid, uid),
                    userNames: {
                        [requesterUid]: requesterName,
                        [uid]: targetName
                    },
                    status: "declined",
                    respondedAt: now,
                    updatedAt: now
                }, { merge: true });
                applyFriendCacheUpdate(tx, requesterUid, uid, false);

                tx.set(db.collection("notifications").doc(), {
                    postOwnerId: requesterUid,
                    type: "friend_declined",
                    fromUserId: uid,
                    fromUserName: targetName,
                    friendshipId,
                    createdAt: now
                });

                return {
                    result: "declined",
                    friendshipId,
                    friendName: requesterName,
                    requesterUid,
                    responderName: targetName
                };
            }

            tx.set(friendshipRef, {
                users: buildFriendshipUsers(requesterUid, uid),
                userNames: {
                    [requesterUid]: requesterName,
                    [uid]: targetName
                },
                status: "active",
                pendingForUid: null,
                acceptedAt: now,
                respondedAt: now,
                updatedAt: now
            }, { merge: true });
            applyFriendCacheUpdate(tx, requesterUid, uid, true);

            tx.set(db.collection("notifications").doc(), {
                postOwnerId: requesterUid,
                type: "friend_connected",
                fromUserId: uid,
                fromUserName: targetName,
                friendshipId,
                createdAt: now
            });
            tx.set(db.collection("notifications").doc(), {
                postOwnerId: uid,
                type: "friend_connected",
                fromUserId: requesterUid,
                fromUserName: requesterName,
                friendshipId,
                createdAt: now
            });

            return {
                result: "accepted",
                friendshipId,
                friendName: requesterName,
                requesterUid,
                responderName: targetName
            };
        });

        if (outcome.result === "accepted" && outcome.requesterUid) {
            await sendPushToUsers([outcome.requesterUid], buildFriendConnectedPushPayload({
                friendName: outcome.responderName,
                friendshipId: outcome.friendshipId
            }));
        } else if (outcome.result === "declined" && outcome.requesterUid) {
            await sendPushToUsers([outcome.requesterUid], buildFriendDeclinedPushPayload({
                friendName: outcome.responderName,
                friendshipId: outcome.friendshipId
            }));
        }

        return outcome;
    }
);

/**
 * 친구 관계 삭제 / 보낸 요청 취소
 */
exports.removeFriendship = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");

        const friendshipId = typeof request.data?.friendshipId === "string" ? request.data.friendshipId.trim() : "";
        if (!friendshipId) {
            throw new HttpsError("invalid-argument", "friendshipId가 필요합니다.");
        }

        const friendshipRef = db.doc(`friendships/${friendshipId}`);
        const outcome = await db.runTransaction(async (tx) => {
            const friendshipSnap = await tx.get(friendshipRef);
            if (!friendshipSnap.exists) {
                throw new HttpsError("not-found", "친구 관계를 찾을 수 없습니다.");
            }

            const friendshipData = friendshipSnap.data() || {};
            const users = Array.isArray(friendshipData.users) ? friendshipData.users : [];
            if (!users.includes(uid) || users.length !== 2) {
                throw new HttpsError("permission-denied", "이 친구 관계를 수정할 권한이 없습니다.");
            }

            const [uidA, uidB] = users;
            tx.set(friendshipRef, {
                status: "removed",
                updatedAt: FieldValue.serverTimestamp(),
                respondedAt: FieldValue.serverTimestamp()
            }, { merge: true });
            applyFriendCacheUpdate(tx, uidA, uidB, false);

            return {
                result: friendshipData.status === "pending" ? "cancelled" : "removed",
                friendshipId
            };
        });

        return outcome;
    }
);

/**
 * 기존 회원 전체 가입 축하금 소급 지급 (관리자 전용)
 */
exports.grantWelcomeBonusToAll = onCall(
    { region: "asia-northeast3", timeoutSeconds: 300 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");

        const adminDoc = await db.doc(`admins/${uid}`).get();
        if (!adminDoc.exists) throw new HttpsError("permission-denied", "관리자 권한 필요");

        // where != null은 존재하지 않는 필드를 못 잡으므로 전체 조회 후 필터
        const allSnap = await db.collection("users").get();
        const targets = allSnap.docs.filter(d => !d.data().welcomeBonusGiven);

        if (targets.length === 0) return { grantedCount: 0, message: "모든 회원이 이미 지급받았습니다" };

        const results = await Promise.allSettled(targets.map(d => settleWelcomeBonus(d.id)));

        const grantedCount = results.filter(r => r.status === "fulfilled" && r.value?.success).length;
        console.log(`grantWelcomeBonusToAll: ${grantedCount}/${targets.length} 지급 완료`);
        return { grantedCount, totalTargets: targets.length };
    }
);

// ========================================
// 8. AI 혈액검사 결과지 분석 (Gemini Vision API)
// ========================================

const BLOOD_TEST_ANALYSIS_PROMPT = `당신은 혈액검사 결과지를 읽어 주는 해빛스쿨 건강 도우미 AI입니다. 진단이나 처방은 하지 않습니다. 혈액검사/건강검진 결과지(사진, PDF, 또는 엑셀 표를 옮긴 CSV)를 분석하여 주요 수치를 정확히 추출합니다.

## 추출 대상 수치 (사진에 보이는 항목만 추출, 없으면 null)
- glucose: 공복혈당 (mg/dL)
- hba1c: 당화혈색소 HbA1c (%)
- triglyceride: 중성지방 TG (mg/dL)
- totalCholesterol: 총콜레스테롤 (mg/dL)
- hdl: HDL 콜레스테롤 (mg/dL)
- ldl: LDL 콜레스테롤 (mg/dL)
- ast: AST/GOT 간수치 (U/L)
- alt: ALT/GPT 간수치 (U/L)
- ggt: 감마GT (U/L)
- creatinine: 크레아티닌 (mg/dL)
- gfr: 사구체여과율 eGFR (mL/min)
- uricAcid: 요산 (mg/dL)
- hemoglobin: 헤모글로빈 (g/dL)
- vitaminD: 비타민D (ng/mL)
- tsh: 갑상선자극호르몬 TSH (mIU/L)
- bpSystolic: 수축기 혈압 (mmHg)
- bpDiastolic: 이완기 혈압 (mmHg)
- bmi: BMI (kg/m²)
- height: 신장/키 (cm)
- weight: 체중 (kg)
- waist: 허리둘레 (cm)

## 여러 번의 결과가 나란히 있을 때
- 표 머리글에서 가장 최근 검사일의 칸을 먼저 찾고, 모든 수치를 그 칸에서만 읽습니다. 지난 결과나 참고치 칸의 숫자를 쓰지 않습니다.

## 분석 기준
각 수치에 대해:
1. 정상 범위 판정: normal / borderline / abnormal
2. 대사건강 관점의 해석

## 종합 의견
- 대사증후군 관련 위험인자 개수 (혈당, 혈압, 중성지방, HDL, 허리둘레 중 해당 항목)
- 가장 주의할 항목과 생활습관 개선 조언

## 응답 형식 (반드시 아래 JSON으로만 응답)
{
  "metrics": {
    "glucose": { "value": 95, "unit": "mg/dL", "status": "normal", "reference": "70-99" },
    "hba1c": { "value": 5.8, "unit": "%", "status": "borderline", "reference": "<5.7" },
    ...(발견된 항목만)
  },
  "riskFactors": 2,
  "riskItems": ["공복혈당 경계", "중성지방 높음"],
  "overallGrade": "B",
  "summary": "전반적으로 양호하나 혈당과 중성지방 관리가 필요합니다.",
  "advice": "초가공식품을 줄이고 식이섬유가 풍부한 식단으로 중성지방을 낮춰보세요.",
  "testDate": "2026-03-01"
}`;

const BLOOD_TEST_ANALYSIS_PROMPT_EN = `You are Habit School's health helper AI that reads blood-test results. You do not diagnose or prescribe. Analyze the blood-test or health-checkup result (a photo, a PDF, or a spreadsheet given as CSV) and extract the key values exactly as printed.

## Values to extract (only what appears in the photo; null if absent)
- glucose: fasting glucose (mg/dL)
- hba1c: HbA1c (%)
- triglyceride: triglycerides TG (mg/dL)
- totalCholesterol: total cholesterol (mg/dL)
- hdl: HDL cholesterol (mg/dL)
- ldl: LDL cholesterol (mg/dL)
- ast: AST/GOT (U/L)
- alt: ALT/GPT (U/L)
- ggt: GGT (U/L)
- creatinine: creatinine (mg/dL)
- gfr: eGFR (mL/min)
- uricAcid: uric acid (mg/dL)
- hemoglobin: hemoglobin (g/dL)
- vitaminD: vitamin D (ng/mL)
- tsh: TSH (mIU/L)
- bpSystolic: systolic BP (mmHg)
- bpDiastolic: diastolic BP (mmHg)
- bmi: BMI (kg/m²)
- height: height (cm)
- weight: body weight (kg)
- waist: waist circumference (cm)

## When several results are printed side by side
- First find the column of the most recent test date in the table header, and read every value from that column only. Never use numbers from earlier results or from the reference-range column.

## For each value
1. Classify as: normal / borderline / abnormal
2. Give a one-line metabolic-health interpretation in English

## Overall summary
- Number of metabolic syndrome risk factors (glucose, BP, triglycerides, HDL, waist — report only the ones you can see)
- The most important item to watch and one practical lifestyle suggestion

## Response format (JSON only, no markdown fences)
{
  "metrics": {
    "glucose": { "value": 95, "unit": "mg/dL", "status": "normal", "reference": "70-99" },
    "hba1c": { "value": 5.8, "unit": "%", "status": "borderline", "reference": "<5.7" }
  },
  "riskFactors": 2,
  "riskItems": ["borderline glucose", "high triglycerides"],
  "overallGrade": "B",
  "summary": "Generally good; glucose and triglycerides need attention.",
  "advice": "Cut ultra-processed foods and increase dietary fibre to lower triglycerides.",
  "testDate": "2026-03-01"
}`;

const BODY_COMPOSITION_ANALYSIS_PROMPT = `당신은 체성분 분석 결과를 읽는 AI입니다. 체성분 체중계의 화면 또는 Fitdays 앱의 결과 화면 사진에서 수치를 정확히 추출합니다.

## 먼저 판정할 것
체성분 측정 결과가 아니면(음식 사진, 영수증, 일반 사진 등) 다른 필드는 비우고
notBodyComposition 을 true 로 응답하세요.

## 헷갈리기 쉬운 것 (Fitdays 등 앱 결과 화면)
- **근육량(Muscle mass)과 골격근량(Skeletal muscle)은 다른 줄입니다.** smm 에는 '골격근량' 줄의 값만 넣으세요.
  예: 근육량 61.1kg, 골격근량 37.3kg 이 함께 있으면 smm 은 37.3 입니다.
- **체지방량(kg)과 체지방률(%)은 다른 줄입니다.** fat 에는 kg 단위 '체지방량', bodyFatPct 에는 % 단위 '체지방률'.
- 항목 이름 뒤의 "(클릭필수)" 같은 앱 문구는 무시하세요.
- 측정 날짜는 "22:59 2026/09/23", "2026.09.23", "09/23/2026" 처럼 여러 모양입니다. 연도를 반드시 화면에서 읽고,
  읽을 수 없으면 추측하지 말고 null 로 두세요.

## 추출 대상 (사진에 보이는 항목만, 없으면 null)
- weight: 체중 (kg)
- smm: 골격근량 (kg)  ※ '제지방량'과 다릅니다. 제지방량만 보이면 smm 은 null 로 두세요
- leanBodyMass: 제지방량 (kg)
- fat: 체지방량 (kg)
- bodyFatPct: 체지방률 (%)
- visceral: 내장지방 레벨 (숫자 단위 없음)
- bmr: 기초대사량 (kcal)
- bodyWater: 체수분 (kg)
- protein: 단백질 (kg)
- boneMass: 무기질/골량 (kg)
- bmi: BMI
- measuredDate: 화면에 적힌 측정 날짜 (YYYY-MM-DD). 안 보이면 null

## 부위별 (핸드바가 있는 기기에서만 나옵니다. 없으면 null)
segmental 의 각 부위는 { muscle, fat } (kg)

## 중요
- 화면에 없는 값을 추론하거나 계산해서 채우지 마세요. **null 이 틀린 숫자보다 낫습니다.**
- 단위가 lb / % 로 보이면 그 단위 그대로 두지 말고, kg 로 환산할 수 있을 때만 환산하고
  확실하지 않으면 null 로 두세요.

## 응답 형식 (반드시 아래 JSON으로만 응답)
{
  "notBodyComposition": false,
  "measuredDate": "2026-09-23",
  "weight": 72.4,
  "smm": 31.2,
  "leanBodyMass": 55.1,
  "fat": 17.3,
  "bodyFatPct": 23.9,
  "visceral": 8,
  "bmr": 1580,
  "bodyWater": 40.3,
  "protein": 11.2,
  "boneMass": 3.1,
  "bmi": 23.6,
  "segmental": {
    "rightArm": { "muscle": 3.1, "fat": 0.9 },
    "leftArm": { "muscle": 3.0, "fat": 0.9 },
    "trunk": { "muscle": 24.1, "fat": 8.4 },
    "rightLeg": { "muscle": 8.8, "fat": 2.9 },
    "leftLeg": { "muscle": 8.7, "fat": 2.9 }
  },
  "summary": "골격근량이 표준 범위이고 내장지방이 조금 높습니다.",
  "advice": "주 2회 근력 운동을 유지하면서 저녁 탄수화물을 줄여 보세요."
}`;

const BODY_COMPOSITION_ANALYSIS_PROMPT_EN = `You are an AI for Habit School that reads body composition scale results. Extract values exactly from a scale display or Fitdays app result screen.

## First: is this a body composition result?
If not (food photo, receipt, unrelated image), leave all other fields empty and set notBodyComposition to true.

## Common confusion points
- **Muscle mass and skeletal muscle mass are different rows.** Put only the "skeletal muscle" row value into smm.
  Example: muscle mass 61.1 kg, skeletal muscle 37.3 kg → smm = 37.3
- **Body fat in kg and body fat % are different rows.** fat = kg value, bodyFatPct = % value.
- Ignore app UI labels like "(tap required)" after a field name.
- For the measurement date, always read the year from the screen. If you cannot read it, use null — do not guess.

## Extract (only items visible in the photo; null if absent)
- weight: body weight (kg)
- smm: skeletal muscle mass (kg)  — NOT lean body mass; use null if only lean mass is shown
- leanBodyMass: lean body mass (kg)
- fat: body fat mass (kg)
- bodyFatPct: body fat percentage (%)
- visceral: visceral fat level (number, no unit)
- bmr: basal metabolic rate (kcal)
- bodyWater: body water (kg)
- protein: protein (kg)
- boneMass: bone mass / minerals (kg)
- bmi: BMI
- measuredDate: measurement date from the screen (YYYY-MM-DD); null if not visible

## Segmental (only if the scale has hand electrodes)
segmental entries: each part as { muscle, fat } in kg

## Important
- Never infer or calculate a value that is not shown. **Null is better than a wrong number.**
- Convert lb values to kg when you are certain of the conversion; otherwise use null.

## Response format (JSON only, no markdown fences)
{
  "notBodyComposition": false,
  "measuredDate": "2026-09-23",
  "weight": 72.4,
  "smm": 31.2,
  "leanBodyMass": 55.1,
  "fat": 17.3,
  "bodyFatPct": 23.9,
  "visceral": 8,
  "bmr": 1580,
  "bodyWater": 40.3,
  "protein": 11.2,
  "boneMass": 3.1,
  "bmi": 23.6,
  "segmental": {
    "rightArm": { "muscle": 3.1, "fat": 0.9 },
    "leftArm": { "muscle": 3.0, "fat": 0.9 },
    "trunk": { "muscle": 24.1, "fat": 8.4 },
    "rightLeg": { "muscle": 8.8, "fat": 2.9 },
    "leftLeg": { "muscle": 8.7, "fat": 2.9 }
  },
  "summary": "Skeletal muscle is in range; visceral fat is slightly elevated.",
  "advice": "Keep up resistance training twice a week and reduce evening carbohydrates."
}`;

// 이 기간을 넘은 측정은 '최신 수치'로 쓰지 않는다. 혈액검사와 같은 이유다 —
// 3년 전 체성분으로 오늘의 대사건강 점수를 매기면 틀린 조언을 하게 된다.
// 체성분은 혈액검사보다 빨리 변하므로 기간을 짧게 잡는다.
const BODY_COMPOSITION_FRESH_DAYS = 180;

// 회원이 화면에서 보는 네 칸과 같은 순서. 판독값은 여기에 채워 주기만 하고
// 저장은 사람이 확인한 뒤에 한다.
const BODY_COMPOSITION_NUMERIC_FIELDS = Object.freeze({
    weight: { min: 20, max: 300 },
    smm: { min: 5, max: 100 },
    leanBodyMass: { min: 10, max: 200 },
    fat: { min: 0.5, max: 150 },
    bodyFatPct: { min: 1, max: 75 },
    visceral: { min: 1, max: 60 },
    bmr: { min: 500, max: 5000 },
    bodyWater: { min: 5, max: 150 },
    protein: { min: 1, max: 60 },
    boneMass: { min: 0.5, max: 10 },
    bmi: { min: 8, max: 80 },
});

/**
 * 판독값을 범위로 거른다.
 *
 * OCR 은 소수점을 흘린다 — 체중 7.24 나 724 가 그대로 들어오면 BMI 와 대사건강
 * 점수가 통째로 틀어지고, 화면은 멀쩡해 보인다. **틀린 숫자보다 빈칸이 낫다.**
 */
function sanitizeBodyCompositionValue(field, raw) {
    const spec = BODY_COMPOSITION_NUMERIC_FIELDS[field];
    if (!spec) return null;
    const value = Number(raw);
    if (!Number.isFinite(value)) return null;
    if (value < spec.min || value > spec.max) return null;
    return Math.round(value * 100) / 100;
}

function sanitizeBodyCompositionAnalysis(raw = {}) {
    const source = raw && typeof raw === "object" ? raw : {};
    const clean = { notBodyComposition: source.notBodyComposition === true };

    Object.keys(BODY_COMPOSITION_NUMERIC_FIELDS).forEach((field) => {
        clean[field] = sanitizeBodyCompositionValue(field, source[field]);
    });

    const measuredDate = String(source.measuredDate || "").trim();
    clean.measuredDate = /^\d{4}-\d{2}-\d{2}$/.test(measuredDate) ? measuredDate : null;

    // 체지방량(kg) 줄을 못 읽었어도 체중과 체지방률이 있으면 산수로 채운다.
    // 추측이 아니라 계산이라 표시를 남겨, 화면이 그렇다고 말할 수 있게 한다.
    clean.fatDerived = false;
    if (clean.fat === null && clean.weight !== null && clean.bodyFatPct !== null) {
        clean.fat = sanitizeBodyCompositionValue("fat", (clean.weight * clean.bodyFatPct) / 100);
        clean.fatDerived = clean.fat !== null;
    }
    clean.summary = String(source.summary || "").trim().slice(0, 500);
    clean.advice = String(source.advice || "").trim().slice(0, 500);

    // 부위별은 저장만 하고 아직 그리지 않는다. 값이 쌓인 뒤에 화면을 정한다.
    const segmental = source.segmental && typeof source.segmental === "object" ? source.segmental : null;
    if (segmental) {
        const parts = {};
        ["rightArm", "leftArm", "trunk", "rightLeg", "leftLeg"].forEach((part) => {
            const entry = segmental[part];
            if (!entry || typeof entry !== "object") return;
            const muscle = sanitizeBodyCompositionValue("smm", entry.muscle);
            const fat = sanitizeBodyCompositionValue("fat", entry.fat);
            if (muscle === null && fat === null) return;
            parts[part] = { muscle, fat };
        });
        clean.segmental = Object.keys(parts).length > 0 ? parts : null;
    } else {
        clean.segmental = null;
    }

    return clean;
}

/** 판독에서 쓸 만한 숫자가 하나라도 나왔는가. 전부 비었으면 저장할 것이 없다. */
function hasBodyCompositionValue(analysis = {}) {
    return Object.keys(BODY_COMPOSITION_NUMERIC_FIELDS)
        .some((field) => analysis[field] !== null && analysis[field] !== undefined);
}

// 혈액검사 분석이 잘 돌고 있는지 관제탑에서 보기 위한 집계.
//
// 개수와 분포만 돌려준다. 어느 회원의 혈당이 얼마인지는 나가지 않는다 — 혈액검사
// 결과는 민감정보이고, "기능이 잘 도는가"는 그 내용 없이도 답할 수 있는 질문이다.
// 회원 개인의 결과를 열람하는 화면이 필요해지면 그때는 처리 목적을 방침에 넣고
// 열람 기록을 남기는 것이 먼저다.
const BLOOD_TEST_PROMPT_FIELDS = Object.freeze([
    "glucose", "hba1c", "triglyceride", "totalCholesterol", "hdl", "ldl",
    "ast", "alt", "ggt", "creatinine", "gfr", "uricAcid",
    "hemoglobin", "vitaminD", "tsh", "bpSystolic", "bpDiastolic", "bmi",
    "height", "weight", "waist"
]);
const BLOOD_TEST_VALID_STATUSES = Object.freeze(["normal", "borderline", "abnormal"]);
// 이 기간을 넘은 검사는 '최신 수치'로 쓰지 않는다. 5년 전 중성지방으로 오늘의
// 대사건강 점수를 매기면 틀린 조언을 하게 된다.
const BLOOD_TEST_FRESH_DAYS = 365;
// 한 번에 함께 읽는 결과지 사진 수. 화면(js/app-core.js BLOOD_TEST_MAX_PAGES)과 같아야 한다.
// 사진 한 장이 1~2MB 라 여섯 장이면 모델에 넘길 수 있는 크기(20MB) 안이다.
const BLOOD_TEST_MAX_PAGES = 6;

function bloodTestAgeInDays(testDate, analyzedAt) {
    const raw = String(testDate || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
    const taken = Date.parse(`${raw}T00:00:00Z`);
    if (!Number.isFinite(taken)) return null;
    const reference = analyzedAt instanceof Date ? analyzedAt.getTime() : Date.now();
    return Math.floor((reference - taken) / (24 * 60 * 60 * 1000));
}

exports.getBloodTestQualityStats = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 3,
        timeoutSeconds: 120
    },
    async (request) => {
        await assertAdminRequest(request);
        try {
            const snap = await db.collectionGroup("bloodTests").get();

            const stats = {
                total: snap.size,
                withSummary: 0,
                withAdvice: 0,
                withGrade: 0,
                gradeCounts: {},
                metricCountBuckets: { "0": 0, "1-4": 0, "5-9": 0, "10+": 0 },
                totalMetrics: 0,
                missingUnit: 0,
                missingReference: 0,
                invalidStatus: 0,
                unknownMetricKeys: {},
                testDateMissing: 0,
                testDateFresh: 0,
                testDateStale: 0,
                oldestTestDays: null,
                monthlyCounts: {},
            };

            snap.forEach((doc) => {
                const d = doc.data() || {};
                if (String(d.summary || "").trim()) stats.withSummary += 1;
                if (String(d.advice || "").trim()) stats.withAdvice += 1;

                const grade = String(d.overallGrade || "").trim();
                if (grade) {
                    stats.withGrade += 1;
                    stats.gradeCounts[grade] = (stats.gradeCounts[grade] || 0) + 1;
                }

                const metrics = d.metrics || {};
                let present = 0;
                for (const [key, metric] of Object.entries(metrics)) {
                    if (!metric || metric.value == null) continue;
                    present += 1;
                    if (!String(metric.unit || "").trim()) stats.missingUnit += 1;
                    if (!String(metric.reference || "").trim()) stats.missingReference += 1;
                    if (!BLOOD_TEST_VALID_STATUSES.includes(String(metric.status || ""))) stats.invalidStatus += 1;
                    if (!BLOOD_TEST_PROMPT_FIELDS.includes(key)) {
                        stats.unknownMetricKeys[key] = (stats.unknownMetricKeys[key] || 0) + 1;
                    }
                }
                stats.totalMetrics += present;
                const bucket = present === 0 ? "0" : present < 5 ? "1-4" : present < 10 ? "5-9" : "10+";
                stats.metricCountBuckets[bucket] += 1;

                const analyzedAt = d.analyzedAt?.toDate ? d.analyzedAt.toDate() : null;
                const ageDays = bloodTestAgeInDays(d.testDate, analyzedAt);
                if (ageDays === null) stats.testDateMissing += 1;
                else if (ageDays <= BLOOD_TEST_FRESH_DAYS) stats.testDateFresh += 1;
                else {
                    stats.testDateStale += 1;
                    if (stats.oldestTestDays === null || ageDays > stats.oldestTestDays) {
                        stats.oldestTestDays = ageDays;
                    }
                }

                // 문서 id 가 분석일(YYYY-MM-DD)이라 월별 추이를 여기서 낸다.
                const month = String(doc.id || "").slice(0, 7);
                if (/^\d{4}-\d{2}$/.test(month)) {
                    stats.monthlyCounts[month] = (stats.monthlyCounts[month] || 0) + 1;
                }
            });

            stats.avgMetricsPerTest = stats.total > 0
                ? Math.round((stats.totalMetrics / stats.total) * 10) / 10
                : 0;
            stats.freshDays = BLOOD_TEST_FRESH_DAYS;

            return { success: true, stats };
        } catch (error) {
            console.error("getBloodTestQualityStats error:", error);
            throw new HttpsError("internal", "혈액검사 품질 통계를 불러오지 못했습니다.");
        }
    }
);

exports.analyzeBloodTest = onCall(
    {
        secrets: [GEMINI_API_KEY],
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { imageUrl: singleUrl, imageUrls: rawUrls, locale: rawLocale } = request.data || {};
        const locale = normalizeLocale(rawLocale);
        // 결과지는 여러 장인 일이 많다. 한 장씩 따로 분석하면 등급과 소견이 마지막 장 것으로
        // 덮였다(2026-11-13). 여러 장을 한 번에 받아 한 결과로 읽는다.
        const imageUrls = Array.isArray(rawUrls) && rawUrls.length > 0 ? rawUrls : [singleUrl];
        if (imageUrls.some((url) => !url || typeof url !== "string")) {
            throw new HttpsError("invalid-argument", "이미지 URL이 필요합니다.");
        }
        if (imageUrls.length > BLOOD_TEST_MAX_PAGES) {
            throw new HttpsError("invalid-argument", "결과지는 한 번에 6장까지 분석할 수 있어요.");
        }

        // SSRF 방지: Firebase Storage URL만 허용
        if (imageUrls.some((url) => !url.startsWith("https://firebasestorage.googleapis.com/"))) {
            throw new HttpsError("invalid-argument", "허용되지 않은 이미지 URL입니다.");
        }
        const imageUrl = imageUrls[0];

        // 혈액검사 결과는 개인정보 보호법 제23조 민감정보다. 게이트가 화면에만 있으면
        // 콜러블을 직접 부르는 것으로 동의 없이 분석·저장이 된다. 서버에서 확인한다.
        const consentSnap = await db.doc(`users/${request.auth.uid}`).get();
        if (consentSnap.data()?.consents?.sensitive?.agreed !== true) {
            throw new HttpsError(
                "failed-precondition",
                "건강정보 동의가 필요해요. 프로필에서 동의한 뒤 사용해 주세요."
            );
        }

        try {
            const fetched = await Promise.all(imageUrls.map(async (url) => {
                const response = await fetchWithDeadline(url, AI_IMAGE_FETCH_TIMEOUT_MS);
                if (!response.ok) {
                    throw new HttpsError("not-found", "이미지를 불러올 수 없습니다.");
                }
                return {
                    buffer: Buffer.from(await response.arrayBuffer()),
                    contentType: (response.headers.get("content-type") || "image/jpeg").split(";")[0].trim().toLowerCase()
                };
            }));
            const imgBuffer = fetched[0].buffer;
            const contentType = fetched[0].contentType;

            // 결과지는 사진만 오지 않는다. 병원 PDF는 그대로 모델에 넘기고, 엑셀은
            // 앱이 CSV 글자로 바꿔 올린 것을 글로 넘긴다. 여러 장은 사진일 때만 받는다 —
            // PDF 는 이미 여러 쪽을 담는다.
            let resultParts;
            if (fetched.length > 1) {
                if (fetched.some((item) => !item.contentType.startsWith("image/"))) {
                    throw new HttpsError("invalid-argument", "여러 장은 사진만 함께 분석할 수 있어요. PDF와 엑셀은 하나씩 올려 주세요.");
                }
                resultParts = [
                    locale === "en"
                        ? `These ${fetched.length} photos are pages of ONE result sheet. Read them together and answer with a single merged result.`
                        : `다음 ${fetched.length}장은 한 결과지의 쪽들입니다. 함께 읽고 하나로 합친 결과 하나만 답하세요.`,
                    ...fetched.map((item) => ({
                        inlineData: { data: item.buffer.toString("base64"), mimeType: item.contentType }
                    }))
                ];
            } else if (contentType === "text/csv") {
                const csvText = imgBuffer.toString("utf8").slice(0, 200000);
                resultParts = [(locale === "en"
                    ? "The result sheet was uploaded as a spreadsheet. Its contents as CSV (one section per sheet):\n\n"
                    : "결과지가 엑셀 표로 올라왔습니다. 시트별 CSV 내용입니다:\n\n") + csvText];
            } else if (contentType === "application/pdf" || contentType.startsWith("image/")) {
                resultParts = [{
                    inlineData: {
                        data: imgBuffer.toString("base64"),
                        mimeType: contentType
                    }
                }];
            } else {
                throw new HttpsError("invalid-argument", "사진, PDF, 엑셀 파일만 분석할 수 있습니다.");
            }

            const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
            const model = genAI.getGenerativeModel({
                model: GEMINI_MODEL_BLOOD_TEST,
                generationConfig: {
                    responseMimeType: "application/json",
                    maxOutputTokens: AI_MAX_OUTPUT_TOKENS_LONG,
                    thinkingConfig: GEMINI_THINKING_OFF
                }
            });

            const result = await withDeadline(
                model.generateContent([
                    locale === "en" ? BLOOD_TEST_ANALYSIS_PROMPT_EN : BLOOD_TEST_ANALYSIS_PROMPT,
                    ...resultParts
                ]),
                AI_MODEL_TIMEOUT_MS,
                "analyzeBloodTest_model"
            );

            const responseText = result.response.text();
            let jsonStr = responseText;
            const jsonMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)```/);
            if (jsonMatch) {
                jsonStr = jsonMatch[1].trim();
            }

            // 이상 수치가 있으면 "병원에서 확인" 한 줄을 코드로 붙인다(AI 문장에 맡기지 않는다).
            const analysis = withBloodTestClinicNote(JSON.parse(jsonStr), locale);

            // Firestore에 결과 저장.
            // 날짜는 앱 전체와 같은 회원 시간대(없으면 한국시간) 기준이어야 한다. toISOString() 은
            // UTC라 한국시간 0~9시에 올린 검사가 어제 문서로 들어갔다.
            const uid = request.auth.uid;
            const dateStr = await readMemberToday(uid);
            await db.doc(`users/${uid}/bloodTests/${dateStr}`).set({
                ...analysis,
                imageUrl,
                imageUrls,
                analyzedAt: FieldValue.serverTimestamp()
            }, { merge: true });

            // healthProfile에 주요 수치 자동 반영.
            //
            // set() 은 점 표기를 경로로 해석하지 않는다. 'healthProfile.hba1c' 를 그대로
            // 넘기면 중첩 필드가 아니라 이름에 점이 든 최상위 필드가 만들어지고,
            // metabolic-score 가 읽는 profile.hba1c 는 영영 비어 있게 된다. 실제로
            // 그렇게 동작하고 있었다 — 혈액검사를 올려도 대사건강 점수의 인슐린 항목이
            // "건강 지표 기록 필요" 로 남았다. 경로로 해석하는 것은 update() 뿐이다.
            //
            // 오래된 결과지도 올라온다. 실제로 5년 전 검사지가 올라와 있었다. 결과지에
            // 적힌 검사일이 1년을 넘으면 '최신 수치'로 쓰지 않는다 — 없는 것보다
            // 5년 전 값으로 오늘의 건강 점수를 매기는 쪽이 나쁘다. 분석 결과 자체는
            // 이력으로 그대로 남는다.
            // 무엇을 옮기고 무엇을 덮지 않는지는 blood-test-profile.js 에 있다.
            const ageDays = bloodTestAgeInDays(analysis.testDate, new Date());
            const { patch: profileUpdate, applied: profileApplied } = buildBloodTestProfilePatch({
                metrics: analysis.metrics || {},
                testDate: analysis.testDate,
                profile: consentSnap.data()?.healthProfile || {},
                ageDays,
                freshDays: BLOOD_TEST_FRESH_DAYS
            });
            if (ageDays === null || ageDays > BLOOD_TEST_FRESH_DAYS) {
                console.info("[analyzeBloodTest] profile not updated (test too old or undated):", uid, analysis.testDate || "(none)");
            }
            if (Object.keys(profileUpdate).length > 0) {
                // 회원 문서가 없을 리는 없지만, update() 는 없으면 던지므로 그때만 set 으로 만든다.
                // 필드를 손으로 다시 나열하면 위쪽이 바뀔 때 조용히 갈라지므로 같은 패치에서 만든다.
                await db.doc(`users/${uid}`).update(profileUpdate).catch(async (error) => {
                    if (error?.code !== 5 && error?.code !== "not-found") throw error;
                    const nested = {};
                    for (const [dottedPath, value] of Object.entries(profileUpdate)) {
                        nested[dottedPath.slice("healthProfile.".length)] = value;
                    }
                    await db.doc(`users/${uid}`).set({ healthProfile: nested }, { merge: true });
                });
            }

            return {
                success: true,
                analysis,
                // 화면이 입력칸(콜레스테롤·키·허리둘레·체중)을 같은 값으로 채운다.
                profileApplied,
                timestamp: new Date().toISOString()
            };

        } catch (error) {
            if (error instanceof HttpsError) throw error;
            // 마감선에 걸린 것은 고장이 아니라 늦은 것이다. 다시 눌러보게 한다.
            if (String(error?.message || "").includes("_timeout_")) {
                console.warn("analyzeBloodTest 마감선 초과:", error.message);
                throw new HttpsError("deadline-exceeded", "분석이 너무 오래 걸렸어요. 다시 시도해주세요.");
            }
            console.error("analyzeBloodTest 오류:", error);
            if (error.message && error.message.includes("JSON")) {
                throw new HttpsError("internal", "AI 응답 파싱에 실패했습니다. 사진이 선명한지 확인해주세요.");
            }
            throw new HttpsError("internal", "혈액검사 분석 중 오류가 발생했습니다.");
        }
    }
);

/**
 * 체성분 결과 사진 판독 (atflee iGrip X / Fitdays 화면).
 *
 * analyzeBloodTest 와 같은 뼈대다 — 동의 서버 검증, Storage 호스트 제한, 마감선,
 * 오래된 측정 가드까지. 체성분도 건강정보이므로 화면 게이트만으로는 부족하다.
 *
 * **판독 결과를 회원 문서에 곧바로 쓰지 않는다.** 숫자를 돌려주기만 하고, 화면이
 * 입력칸을 채우고, 사람이 보고 고친 뒤 기존 저장 버튼을 누른다. OCR 을 무조건
 * 믿으면 틀린 체중이 BMI 와 대사건강 점수에 들어가고 아무도 눈치채지 못한다.
 */
exports.analyzeBodyComposition = onCall(
    {
        secrets: [GEMINI_API_KEY],
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 60
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { imageUrl, locale: rawLocale } = request.data || {};
        const locale = normalizeLocale(rawLocale);
        if (!imageUrl || typeof imageUrl !== "string") {
            throw new HttpsError("invalid-argument", "이미지 URL이 필요합니다.");
        }

        // SSRF 방지: Firebase Storage URL만 허용
        if (!imageUrl.startsWith("https://firebasestorage.googleapis.com/")) {
            throw new HttpsError("invalid-argument", "허용되지 않은 이미지 URL입니다.");
        }

        // 체성분도 개인정보 보호법 제23조 민감정보다. 게이트가 화면에만 있으면
        // 콜러블을 직접 부르는 것으로 동의 없이 판독이 된다. 서버에서 확인한다.
        const consentSnap = await db.doc(`users/${request.auth.uid}`).get();
        if (consentSnap.data()?.consents?.sensitive?.agreed !== true) {
            throw new HttpsError(
                "failed-precondition",
                "건강정보 동의가 필요해요. 프로필에서 동의한 뒤 사용해 주세요."
            );
        }

        try {
            const imgResponse = await fetchWithDeadline(imageUrl, AI_IMAGE_FETCH_TIMEOUT_MS);
            if (!imgResponse.ok) {
                throw new HttpsError("not-found", "이미지를 불러올 수 없습니다.");
            }
            const imgBuffer = Buffer.from(await imgResponse.arrayBuffer());
            const contentType = imgResponse.headers.get("content-type") || "image/jpeg";

            const genAI = new GoogleGenerativeAI(GEMINI_API_KEY.value());
            const model = genAI.getGenerativeModel({
                model: GEMINI_MODEL,
                generationConfig: {
                    responseMimeType: "application/json",
                    maxOutputTokens: AI_MAX_OUTPUT_TOKENS,
                    thinkingConfig: GEMINI_THINKING_OFF
                }
            });

            const result = await withDeadline(
                model.generateContent([
                    locale === "en" ? BODY_COMPOSITION_ANALYSIS_PROMPT_EN : BODY_COMPOSITION_ANALYSIS_PROMPT,
                    {
                        inlineData: {
                            data: imgBuffer.toString("base64"),
                            mimeType: contentType
                        }
                    }
                ]),
                AI_MODEL_TIMEOUT_MS,
                "analyzeBodyComposition_model"
            );

            const responseText = result.response.text();
            const fenced = responseText.match(/```(?:json)?\s*([\s\S]*?)```/);
            const analysis = sanitizeBodyCompositionAnalysis(
                JSON.parse(fenced ? fenced[1].trim() : responseText)
            );

            if (analysis.notBodyComposition || !hasBodyCompositionValue(analysis)) {
                // 실패가 아니다. 읽을 것이 없었을 뿐이라 화면이 다르게 말해야 한다.
                return { success: true, analysis: { notBodyComposition: true }, timestamp: new Date().toISOString() };
            }

            const measuredAgeDays = bloodTestAgeInDays(analysis.measuredDate, new Date());
            const staleMeasurement = measuredAgeDays !== null && measuredAgeDays > BODY_COMPOSITION_FRESH_DAYS;
            if (staleMeasurement) {
                console.info(
                    "[analyzeBodyComposition] old measurement:",
                    request.auth.uid,
                    analysis.measuredDate
                );
            }

            return {
                success: true,
                analysis,
                stale: staleMeasurement,
                timestamp: new Date().toISOString()
            };
        } catch (error) {
            if (error instanceof HttpsError) throw error;
            // 마감선에 걸린 것은 고장이 아니라 늦은 것이다. 다시 눌러보게 한다.
            if (String(error?.message || "").includes("_timeout_")) {
                console.warn("analyzeBodyComposition 마감선 초과:", error.message);
                throw new HttpsError("deadline-exceeded", "분석이 너무 오래 걸렸어요. 다시 시도해주세요.");
            }
            console.error("analyzeBodyComposition 오류:", error);
            if (error.message && error.message.includes("JSON")) {
                throw new HttpsError("internal", "AI 응답 파싱에 실패했습니다. 사진이 선명한지 확인해주세요.");
            }
            throw new HttpsError("internal", "체성분 분석 중 오류가 발생했습니다.");
        }
    }
);

// ========================================
// 9. 챌린지 보상 수령
// ========================================

// 챌린지 보상 테이블 (blockchain-config.js와 동기화)
const CHALLENGE_REWARDS = {
    'challenge-3d': { rewardPoints: 30 },
    'challenge-7d': { rewardPoints: 100 },
    'challenge-30d': { rewardPoints: 500 }
};

// 하위 호환: 기존 ID로도 조회 가능
const CHALLENGE_ID_MAP = {
    'challenge-diet-3d': 'challenge-3d', 'challenge-exercise-3d': 'challenge-3d',
    'challenge-mind-3d': 'challenge-3d', 'challenge-all-3d': 'challenge-3d',
    'challenge-diet-7d': 'challenge-7d', 'challenge-exercise-7d': 'challenge-7d',
    'challenge-mind-7d': 'challenge-7d', 'challenge-all-7d': 'challenge-7d',
    'challenge-diet-30d': 'challenge-30d', 'challenge-exercise-30d': 'challenge-30d',
    'challenge-mind-30d': 'challenge-30d', 'challenge-all-30d': 'challenge-30d'
};

// 챌린지 정의 (duration, hbtStake, category, tier)
const CHALLENGE_DEFS = {
    'challenge-3d': { duration: 3, hbtStake: 0, category: 'all', tier: 'mini' },
    'challenge-7d': { duration: 7, hbtStake: 50, maxStake: 5000, category: 'all', tier: 'weekly' },
    'challenge-30d': { duration: 30, hbtStake: 100, maxStake: 10000, category: 'all', tier: 'master' }
};
const CHALLENGE_TIER_INDEX = { mini: 0, weekly: 1, master: 2 };

// 챌린지 정산 상수·순수 함수는 ./challenge-utils 로 추출됨(위 require 참고).
const CHALLENGE_BONUS_WINDOW_DAYS = 30;
const CHALLENGE_MSE30_DIVISOR = 10000;
const CHALLENGE_MSE30_EXTRA_HALVING_THRESHOLD = 3;
const CHALLENGE_BONUS_DAILY_COLLECTION = "challenge_bonus_daily";
const CHALLENGE_BONUS_META_DOC = "meta/challenge_bonus_policy";

function getRecentKstDateStrings(days = CHALLENGE_BONUS_WINDOW_DAYS, date = new Date()) {
    const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000);
    return Array.from({ length: days }, (_, index) => {
        const target = new Date(kst);
        target.setUTCDate(target.getUTCDate() - index);
        return target.toISOString().slice(0, 10);
    });
}

function halveInteger(value, count) {
    let next = Math.max(0, Number(value) || 0);
    for (let i = 0; i < count; i += 1) {
        next = Math.floor(next / 2);
    }
    return next;
}

function roundMetric(value, digits = 3) {
    const factor = 10 ** digits;
    return Math.round((Number(value) || 0) * factor) / factor;
}

function formatBonusPercentLabel(bps = 0) {
    const pct = (Number(bps) || 0) / 100;
    if (Number.isInteger(pct)) return `${pct}%`;
    return `${pct.toFixed(pct >= 10 ? 1 : 2).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1")}%`;
}

async function fetchChallengeDailyLogsByDate(uid, challenge = {}) {
    const dates = getChallengeDateRange(challenge);
    if (!uid || dates.length === 0) return {};

    const refs = dates.map((date) => db.doc(`daily_logs/${uid}_${date}`));
    const snaps = refs.length ? await db.getAll(...refs) : [];
    return snaps.reduce((acc, snap, index) => {
        if (snap.exists) acc[dates[index]] = snap.data() || {};
        return acc;
    }, {});
}

async function buildAuthoritativeChallengeProgress(uid, userData = {}) {
    const activeChallenges = { ...(userData.activeChallenges || {}) };
    if (userData.activeChallenge && typeof userData.activeChallenge === "object") {
        const legacyId = CHALLENGE_ID_MAP[userData.activeChallenge.challengeId]
            || userData.activeChallenge.challengeId;
        const legacyTier = CHALLENGE_DEFS[legacyId]?.tier || userData.activeChallenge.tier || "master";
        if (!activeChallenges[legacyTier]) activeChallenges[legacyTier] = userData.activeChallenge;
    }

    const projections = {};
    await Promise.all(Object.entries(activeChallenges).map(async ([tier, stored]) => {
        if (!CHALLENGE_TIER_INDEX.hasOwnProperty(tier) || !stored || typeof stored !== "object") return;
        if (!["ongoing", "claimable", "expired"].includes(String(stored.status || "ongoing"))) return;
        const normalized = normalizeChallengeCompletion(stored);
        const dailyLogsByDate = await fetchChallengeDailyLogsByDate(uid, normalized);
        const reconciled = reconcileChallengeCompletionWithDailyLogs(normalized, dailyLogsByDate, tier);
        const totalDays = Math.max(1, Number(reconciled.totalDays || CHALLENGE_DEFS[
            CHALLENGE_ID_MAP[reconciled.challengeId] || reconciled.challengeId
        ]?.duration || 1));
        const completedDays = getChallengeCompletedDays(reconciled);
        let status = String(stored.status || "ongoing");
        const memberToday = getMemberToday(userData);
        if (canSettleChallengeAsClaimable(reconciled, completedDays, totalDays, memberToday)) {
            status = "claimable";
        } else if (isChallengePastEnd(reconciled, memberToday)) {
            status = "expired";
        } else if (status === "expired") {
            status = "ongoing";
        }
        projections[tier] = {
            ...reconciled,
            tier,
            totalDays,
            completedDays,
            status,
        };
    }));
    return projections;
}

exports.refreshChallengeProgress = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const userRef = db.doc(`users/${uid}`);
        const initialSnapshot = await userRef.get();
        if (!initialSnapshot.exists) throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
        const sanitizedUserData = await sanitizeUserChallengesForActiveChain(userRef, initialSnapshot.data() || {});
        const projections = await buildAuthoritativeChallengeProgress(uid, sanitizedUserData);

        const activeChallenges = await db.runTransaction(async (tx) => {
            const currentSnapshot = await tx.get(userRef);
            if (!currentSnapshot.exists) throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
            const currentData = currentSnapshot.data() || {};
            const next = { ...(currentData.activeChallenges || {}) };
            Object.entries(projections).forEach(([tier, projected]) => {
                const current = next[tier];
                const legacy = currentData.activeChallenge;
                const source = current || legacy;
                if (!source) return;
                const sameChallenge = String(source.challengeId || "") === String(projected.challengeId || "")
                    && String(source.startDate || "") === String(projected.startDate || "");
                if (!sameChallenge) return;
                next[tier] = projected;
            });
            tx.set(userRef, {
                activeChallenges: next,
                activeChallenge: FieldValue.delete(),
            }, { merge: true });
            return next;
        });

        return { success: true, activeChallenges };
    }
);

function buildChallengeBonusPolicy({ phase = 1, mse30 = 0 } = {}) {
    const safePhase = Math.max(1, Number(phase) || 1);
    const safeMse30 = Math.max(0, Number(mse30) || 0);
    const phaseHalvingCount = Math.max(0, safePhase - 1);
    const extraHalvingApplied = safeMse30 >= CHALLENGE_MSE30_EXTRA_HALVING_THRESHOLD;

    const buildTierPolicy = (tier) => {
        const baseBonusBps = CHALLENGE_BASE_BONUS_BPS[tier] || 0;
        const effectiveHalvingCount = phaseHalvingCount + (extraHalvingApplied && baseBonusBps > 0 ? 1 : 0);
        const effectiveBonusBps = halveInteger(baseBonusBps, effectiveHalvingCount);
        return {
            tier,
            baseBonusBps,
            effectiveHalvingCount,
            bonusBps: effectiveBonusBps,
            bonusPercentLabel: formatBonusPercentLabel(effectiveBonusBps)
        };
    };

    return {
        phase: safePhase,
        mse30: roundMetric(safeMse30, 3),
        extraHalvingApplied,
        windowDays: CHALLENGE_BONUS_WINDOW_DAYS,
        tiers: {
            mini: buildTierPolicy("mini"),
            weekly: buildTierPolicy("weekly"),
            master: buildTierPolicy("master")
        }
    };
}

async function recomputeChallengeBonusMetrics(date = new Date()) {
    const dateIds = getRecentKstDateStrings(CHALLENGE_BONUS_WINDOW_DAYS, date);
    const refs = dateIds.map((dateId) => db.doc(`${CHALLENGE_BONUS_DAILY_COLLECTION}/${dateId}`));
    const snaps = refs.length ? await db.getAll(...refs) : [];

    const masterFullCompletionStaked = snaps.reduce((sum, snap) => {
        return sum + Number(snap.data()?.masterFullCompletionStaked || 0);
    }, 0);
    const masterFullCompletionCount = snaps.reduce((sum, snap) => {
        return sum + Number(snap.data()?.masterFullCompletionCount || 0);
    }, 0);
    const mse30 = masterFullCompletionStaked / CHALLENGE_MSE30_DIVISOR;

    const snapshot = {
        updatedDate: getCurrentKstDateString(date),
        updatedAt: FieldValue.serverTimestamp(),
        windowDays: CHALLENGE_BONUS_WINDOW_DAYS,
        masterFullCompletionStaked: roundMetric(masterFullCompletionStaked, 4),
        masterFullCompletionCount,
        mse30: roundMetric(mse30, 3),
        extraHalvingApplied: mse30 >= CHALLENGE_MSE30_EXTRA_HALVING_THRESHOLD
    };

    await db.doc(CHALLENGE_BONUS_META_DOC).set(snapshot, { merge: true });
    return snapshot;
}

async function getChallengeBonusMetrics(date = new Date()) {
    const today = getCurrentKstDateString(date);
    const snap = await db.doc(CHALLENGE_BONUS_META_DOC).get();
    if (snap.exists) {
        const data = snap.data() || {};
        if (data.updatedDate === today && Number.isFinite(Number(data.mse30))) {
            return {
                updatedDate: data.updatedDate,
                windowDays: Number(data.windowDays || CHALLENGE_BONUS_WINDOW_DAYS),
                masterFullCompletionStaked: Number(data.masterFullCompletionStaked || 0),
                masterFullCompletionCount: Number(data.masterFullCompletionCount || 0),
                mse30: Number(data.mse30 || 0),
                extraHalvingApplied: !!data.extraHalvingApplied
            };
        }
    }
    return recomputeChallengeBonusMetrics(date);
}

function getStoredChallengeBonusBps(challenge, tier) {
    const stored = Number(
        challenge?.bonusPolicy?.rateBps ??
        challenge?.bonusRateBps
    );
    if (Number.isFinite(stored) && (stored > 0 || tier === "mini")) {
        return stored;
    }
    return getLegacyChallengeBonusBps(tier);
}

async function recordMasterFullCompletionStake(stakedAmount, date = new Date()) {
    const safeAmount = Number(stakedAmount || 0);
    if (!(safeAmount > 0)) return null;

    const dateId = getCurrentKstDateString(date);
    await db.doc(`${CHALLENGE_BONUS_DAILY_COLLECTION}/${dateId}`).set({
        date: dateId,
        masterFullCompletionStaked: FieldValue.increment(safeAmount),
        masterFullCompletionCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    return recomputeChallengeBonusMetrics(date);
}

exports.startChallenge = onCall(
    {
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 120
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const {
            challengeId,
            hbtAmount,
            stakeTxHash,
            stakeApprovalTxHash,
            stakeWalletAddress,
            stakeFlowVersion = 1,
            preflightOnly = false
        } = request.data;
        // 하위 호환: 기존 ID를 새 ID로 매핑
        const resolvedId = CHALLENGE_ID_MAP[challengeId] || challengeId;
        const def = CHALLENGE_DEFS[resolvedId];
        if (!def) {
            throw new HttpsError("invalid-argument", "유효하지 않은 챌린지입니다.");
        }

        const stakeAmount = parseFloat(hbtAmount) || 0;
        const stakeFlowVersionNumber = Number(stakeFlowVersion) || 1;
        const hasTieredStakeRequestHint = !stakeTxHash && (stakeApprovalTxHash || stakeWalletAddress);
        const isTieredStakeRequest = stakeAmount > 0 && (stakeFlowVersionNumber >= 2 || hasTieredStakeRequestHint);
        let stakeContractMode = stakeAmount > 0
            ? (isTieredStakeRequest ? "tiered" : "staking")
            : null;
        let resolvedStakeTxHash = null;
        let resolvedStakeWalletAddress = null;
        if (stakeAmount > 0 && stakeWalletAddress) {
            try {
                resolvedStakeWalletAddress = ethers.getAddress(String(stakeWalletAddress));
            } catch (_) {
                throw new HttpsError("invalid-argument", "예치 지갑 주소가 올바르지 않습니다.");
            }
        }
        if (def.hbtStake > 0 && stakeAmount < def.hbtStake) {
            throw new HttpsError("invalid-argument", `최소 ${def.hbtStake} HBT 이상 예치해야 합니다.`);
        }
        if (def.maxStake && stakeAmount > def.maxStake) {
            throw new HttpsError("invalid-argument", `최대 ${def.maxStake} HBT까지만 예치 가능합니다.`);
        }

        const uid = request.auth.uid;
        const userRef = db.doc(`users/${uid}`);
        const userSnap = await userRef.get();

        if (!userSnap.exists) {
            throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
        }

        let userData = userSnap.data();
        userData = await sanitizeUserChallengesForActiveChain(userRef, userData);
        const activeChallenges = userData.activeChallenges || {};
        if (preflightOnly) {
            const existingChallenge = activeChallenges[def.tier] || null;
            if (existingChallenge &&
                ["ongoing", "claimable", "expired"].includes(String(existingChallenge.status || ""))) {
                throw new HttpsError(
                    "failed-precondition",
                    "이미 해당 단계에서 진행 중이거나 정산할 챌린지가 있습니다."
                );
            }
            return {
                success: true,
                eligible: true,
                tier: def.tier,
                duration: def.duration
            };
        }
        if (stakeAmount > 0) {
            if (!resolvedStakeWalletAddress) {
                throw new HttpsError("failed-precondition", "예치 지갑 주소가 필요합니다.");
            }
            const effectiveWalletAddress = getEffectiveWalletAddress(userData);
            if (
                effectiveWalletAddress &&
                normalizeAddress(effectiveWalletAddress) !== normalizeAddress(resolvedStakeWalletAddress)
            ) {
                throw new HttpsError(
                    "failed-precondition",
                    "로그인 계정에 연결된 지갑과 예치 지갑이 다릅니다."
                );
            }
        }
        let appliedChallengeBonusPolicy = null;

        try {
            const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
            const habitContract = getHabitContract(provider);
            const stats = await habitContract.getTokenStats();
            const currentPhase = Number(stats[4]) || 1;
            const challengeMetrics = await getChallengeBonusMetrics();
            const currentBonusPolicy = buildChallengeBonusPolicy({
                phase: currentPhase,
                mse30: challengeMetrics.mse30
            });
            const tierPolicy = currentBonusPolicy.tiers[def.tier] || currentBonusPolicy.tiers.mini;
            appliedChallengeBonusPolicy = {
                phase: currentBonusPolicy.phase,
                mse30: currentBonusPolicy.mse30,
                extraHalvingApplied: currentBonusPolicy.extraHalvingApplied,
                rateBps: tierPolicy.bonusBps,
                rateLabel: tierPolicy.bonusPercentLabel,
                halvingCount: tierPolicy.effectiveHalvingCount,
                windowDays: currentBonusPolicy.windowDays
            };
        } catch (policyError) {
            console.error("챌린지 보너스 정책 조회 오류:", policyError?.message || policyError);
            throw new HttpsError("internal", "현재 챌린지 보상 정책을 불러오지 못했습니다.");
        }

        // 기존 캐시 클라이언트의 직접 예치와 신규 클라이언트의 approve 경로를 모두 검증한다.
        if (stakeAmount > 0) {
            try {
                const { provider } = getProviderAndWallet(SERVER_MINTER_KEY.value());
                if (!isTieredStakeRequest && !stakeTxHash) {
                    throw new HttpsError("failed-precondition", "온체인 예치 트랜잭션이 필요합니다.");
                }
                const authorizationTxHash = stakeApprovalTxHash || stakeTxHash || null;
                if (authorizationTxHash) {
                    const receipt = await provider.getTransactionReceipt(authorizationTxHash);
                    if (!receipt || receipt.status !== 1) {
                        throw new HttpsError("failed-precondition", "온체인 예치 승인 트랜잭션이 아직 확인되지 않았습니다.");
                    }
                    const txInfo = await provider.getTransaction(authorizationTxHash).catch(() => null);
                    if (txInfo?.from) {
                        const txFrom = ethers.getAddress(txInfo.from);
                        if (txFrom !== resolvedStakeWalletAddress) {
                            throw new HttpsError("failed-precondition", "예치 승인 지갑이 챌린지 시작 요청과 다릅니다.");
                        }
                    }

                    if (stakeApprovalTxHash) {
                        const txTarget = normalizeAddress(txInfo?.to);
                        if (txTarget && txTarget !== normalizeAddress(HABIT_ADDRESS)) {
                            throw new HttpsError("failed-precondition", "HBT 예치 승인 트랜잭션이 아닙니다.");
                        }
                    } else {
                        stakeContractMode = resolveStakeContractModeFromReceipt(receipt);
                        resolvedStakeTxHash = stakeTxHash;
                    }
                }
            } catch (verifyErr) {
                if (verifyErr.code) throw verifyErr; // HttpsError는 그대로 전달
                console.error("온체인 예치 승인 검증 오류:", verifyErr.message);
                throw new HttpsError("internal", "온체인 예치 승인을 확인하지 못했습니다.");
            }
        }

        // 같은 티어에 진행 중인 챌린지 확인
        const existingChallenge = activeChallenges[def.tier] || null;
        if (existingChallenge &&
            (existingChallenge.status === 'ongoing' || existingChallenge.status === 'claimable')) {
            const normalizedExistingId = CHALLENGE_ID_MAP[existingChallenge.challengeId] || existingChallenge.challengeId;
            const sameStakeAmount = Math.abs(Number(existingChallenge.hbtStaked || 0) - stakeAmount) < 0.0000001;
            const sameStakeWallet =
                !resolvedStakeWalletAddress ||
                normalizeAddress(existingChallenge.stakeWalletAddress) === normalizeAddress(resolvedStakeWalletAddress);
            if (sameStakeAmount && sameStakeWallet && normalizedExistingId === resolvedId) {
                const recoveredQualificationPolicy = normalizeChallengeQualificationPolicy(existingChallenge.qualificationPolicy, def.tier);
                const recoveredBonusRateBps = getStoredChallengeBonusBps(existingChallenge, def.tier);
                const {
                    calculatedAt: _ignoredCalculatedAt,
                    ...recoveredBonusPolicy
                } = existingChallenge?.bonusPolicy || {};
                const recoveredClientChallenge = {
                    ...existingChallenge,
                    qualificationPolicy: recoveredQualificationPolicy,
                    bonusPolicy: {
                        ...recoveredBonusPolicy,
                        rateBps: recoveredBonusRateBps,
                        rateLabel: existingChallenge?.bonusPolicy?.rateLabel || formatBonusPercentLabel(recoveredBonusRateBps)
                    },
                    status: existingChallenge.status || "ongoing",
                    tier: def.tier
                };
                return {
                    success: true,
                    recovered: true,
                    tier: def.tier,
                    duration: def.duration,
                    hbtStaked: Number(existingChallenge.hbtStaked || stakeAmount),
                    initialCompletedDays: Number(existingChallenge.completedDays || 0),
                    bonusRateBps: recoveredBonusRateBps,
                    bonusRateLabel: existingChallenge?.bonusPolicy?.rateLabel || formatBonusPercentLabel(recoveredBonusRateBps),
                    bonusPhase: Number(existingChallenge?.bonusPolicy?.phase || 1),
                    bonusMse30: Number(existingChallenge?.bonusPolicy?.mse30 || 0),
                    bonusExtraHalvingApplied: !!existingChallenge?.bonusPolicy?.extraHalvingApplied,
                    startDate: existingChallenge.startDate || null,
                    endDate: existingChallenge.endDate || null,
                    deferredStart: !!existingChallenge.deferredStart,
                    qualificationPolicy: recoveredQualificationPolicy,
                    qualificationLabel: formatChallengeQualificationLabel(recoveredQualificationPolicy),
                    challengeId: resolvedId,
                    activeChallenge: recoveredClientChallenge,
                    activeChallenges: {
                        [def.tier]: recoveredClientChallenge
                    }
                };
            }
        }
        if (activeChallenges[def.tier] && 
            (activeChallenges[def.tier].status === 'ongoing' || activeChallenges[def.tier].status === 'claimable')) {
            throw new HttpsError("failed-precondition", "이미 해당 티어에 진행 중인 챌린지가 있습니다.");
        }

        if (isTieredStakeRequest) {
            try {
                const { wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
                const tieredStart = await startTieredChallengeStake(wallet, {
                    userWalletAddress: resolvedStakeWalletAddress,
                    challengeId: resolvedId,
                    tier: def.tier,
                    totalDays: def.duration,
                    stakeAmount
                });
                resolvedStakeTxHash = tieredStart.txHash;
                stakeContractMode = "tiered";
            } catch (stakeError) {
                if (stakeError instanceof HttpsError || stakeError?.code) {
                    throw stakeError;
                }
                console.error("챌린지 단계별 예치 오류:", stakeError);
                throw new HttpsError("internal", "챌린지 예치를 완료하지 못했습니다.");
            }
        }

        // 회원의 오늘 (시간대가 없으면 한국 오늘)
        const todayStr = getMemberToday(userData);
        const lastTierSettlement = userData?.lastChallengeSettlementByTier?.[def.tier] || null;
        const settledTodaySameTier = String(lastTierSettlement?.date || '') === todayStr;
        // 내일로 미루는 건 '오늘 기록이 직전 같은 티어 챌린지에 이미 카운트된' 경우만
        // (하루가 두 챌린지에 이중 카운트되는 것 방지). 다음날 정산(마지막 인정일이 어제
        // 이전, 정산만 오늘)이면 오늘 기록은 미사용이므로 오늘부터 시작해 인정한다.
        // lastCountedDate가 없는 구 정산 기록은 기존 보수적 동작(내일 시작)을 유지한다.
        const lastCountedDate = String(lastTierSettlement?.lastCountedDate || '');
        const sameTierSettledToday = settledTodaySameTier
            && (lastCountedDate ? lastCountedDate >= todayStr : true);
        const startDate = sameTierSettledToday
            ? addDaysToKstDateString(todayStr, 1)
            : todayStr;
        const endDateObj = new Date(startDate + 'T12:00:00Z');
        endDateObj.setUTCDate(endDateObj.getUTCDate() + Math.max(0, def.duration - 1));
        const endDate = endDateObj.toISOString().split('T')[0];

        const qualificationPolicy = buildDefaultChallengeQualificationPolicy(def.tier);

        // 오늘 인증 확인
        let initialCompletedDays = 0;
        let initialCompletedDates = [];
        try {
            if (!sameTierSettledToday && startDate === todayStr) {
                const todayLogSnap = await db.doc(`daily_logs/${uid}_${todayStr}`).get();
                if (todayLogSnap.exists) {
                    const ap = todayLogSnap.data().awardedPoints || {};
                    if (doesAwardedPointsMeetChallengeRule(ap, qualificationPolicy)) {
                        initialCompletedDays = 1;
                        initialCompletedDates = [todayStr];
                    }
                }
            }
        } catch (e) {
            // 무시
        }

        const clientChallengeData = {
            challengeId: resolvedId,
            startDate,
            endDate,
            scheduleVersion: 2,
            completedDays: initialCompletedDays,
            completedDates: initialCompletedDates,
            totalDays: def.duration,
            hbtStaked: stakeAmount,
            stakeTxHash: resolvedStakeTxHash || stakeTxHash || null,
            stakeApprovalTxHash: stakeApprovalTxHash || null,
            stakeWalletAddress: stakeAmount > 0 ? (resolvedStakeWalletAddress || getEffectiveWalletAddress(userData)) : null,
            stakedOnChain: stakeAmount > 0,
            stakeContract: stakeContractMode,
            bonusPolicy: {
                ...appliedChallengeBonusPolicy,
                calculatedAt: new Date().toISOString()
            },
            qualificationPolicy,
            deferredStart: sameTierSettledToday,
            deferredStartReason: sameTierSettledToday ? 'same_day_restart_after_claim' : null,
            status: 'ongoing',
            tier: def.tier,
            chainKey: ACTIVE_CHAIN.key,
            network: ACTIVE_CHAIN.networkTag,
            chainId: ACTIVE_CHAIN.chainId,
            chainLabel: ACTIVE_CHAIN.label
        };
        const challengeData = {
            ...clientChallengeData,
            bonusPolicy: {
                ...appliedChallengeBonusPolicy,
                calculatedAt: FieldValue.serverTimestamp()
            }
        };

        const updateData = {};
        updateData[`activeChallenges.${def.tier}`] = challengeData;
        if (userData.activeChallenge) updateData.activeChallenge = FieldValue.delete();
        await userRef.update(updateData);

        // 거래 기록
        if (stakeAmount > 0) {
            await db.collection("blockchain_transactions").add({
                userId: uid,
                type: 'staking',
                challengeId: resolvedId,
                amount: stakeAmount,
                stakeTxHash: resolvedStakeTxHash || stakeTxHash || null,
                stakeApprovalTxHash: stakeApprovalTxHash || null,
                stakeWalletAddress: resolvedStakeWalletAddress || null,
                stakeContract: stakeContractMode,
                onChain: true,
                network: ACTIVE_CHAIN.networkTag,
                timestamp: FieldValue.serverTimestamp(),
                status: 'success'
            });
        }

        return {
            success: true,
            tier: def.tier,
            duration: def.duration,
            hbtStaked: stakeAmount,
            initialCompletedDays,
            initialCompletedDates,
            startDate,
            endDate,
            deferredStart: sameTierSettledToday,
            challengeId: resolvedId,
            activeChallenge: clientChallengeData,
            activeChallenges: {
                [def.tier]: clientChallengeData
            },
            bonusRateBps: appliedChallengeBonusPolicy?.rateBps || 0,
            bonusRateLabel: appliedChallengeBonusPolicy?.rateLabel || "0%",
            bonusPhase: appliedChallengeBonusPolicy?.phase || 1,
            bonusMse30: appliedChallengeBonusPolicy?.mse30 || 0,
            bonusExtraHalvingApplied: !!appliedChallengeBonusPolicy?.extraHalvingApplied,
            qualificationPolicy,
            qualificationLabel: formatChallengeQualificationLabel(qualificationPolicy)
        };
    }
);

exports.claimChallengeReward = onCall(
    {
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 300
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { tier } = request.data;
        if (!tier || !['mini', 'weekly', 'master'].includes(tier)) {
            throw new HttpsError("invalid-argument", "유효하지 않은 챌린지 티어입니다.");
        }

        const uid = request.auth.uid;

        // H1: 동시 이중청구(double-claim) 방지 — 온체인 정산(수 초 소요) 도중 두 번째 호출이
        // 같은 claimable 챌린지를 다시 정산하지 못하도록 원자적 락을 건다. admin SDK의 create()는
        // 문서가 이미 존재하면 실패하므로 진짜 상호배제가 된다(mint_locks의 get-then-set은 racy).
        // 아래 handler 전체를 try/finally로 감싸 정산 완료·실패와 무관하게 락을 해제한다.
        const claimLockRef = db.doc(`challenge_claim_locks/${uid}_${tier}`);
        const CLAIM_LOCK_STALE_MS = 300000; // 함수 타임아웃(300s)보다 오래된 락은 죽은 것으로 인수
        const existingLock = await claimLockRef.get();
        if (existingLock.exists) {
            const lockAgeMs = Date.now() - (existingLock.data().timestamp?.toMillis?.() || 0);
            if (lockAgeMs < CLAIM_LOCK_STALE_MS) {
                throw new HttpsError("already-exists", "이전 보상 정산이 처리 중입니다. 잠시 후 다시 시도해주세요.");
            }
            await claimLockRef.delete().catch(() => {});
        }
        try {
            await claimLockRef.create({ uid, tier, timestamp: FieldValue.serverTimestamp() });
        } catch (lockErr) {
            // create() 실패 = 다른 호출이 방금 락을 선점 → 동시 요청
            throw new HttpsError("already-exists", "이전 보상 정산이 처리 중입니다. 잠시 후 다시 시도해주세요.");
        }

        try {
        const userRef = db.doc(`users/${uid}`);
        const userSnap = await userRef.get();

        if (!userSnap.exists) {
            throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
        }

        let userData = userSnap.data();
        userData = await sanitizeUserChallengesForActiveChain(userRef, userData);
        const activeChallenges = userData.activeChallenges || {};
        let challenge = normalizeChallengeCompletion(activeChallenges[tier]);

        if (!challenge || challenge.status !== 'claimable') {
            throw new HttpsError("failed-precondition", "수령할 보상이 없습니다.");
        }

        const dailyLogsByDate = await fetchChallengeDailyLogsByDate(uid, challenge);
        challenge = reconcileChallengeCompletionWithDailyLogs(challenge, dailyLogsByDate, tier);

        const totalDays = challenge.totalDays || 30;
        const completedDays = getChallengeCompletedDays(challenge);
        const successRate = completedDays / totalDays;
        const memberToday = getMemberToday(userData);
        if (!canSettleChallengeAsClaimable(challenge, completedDays, totalDays, memberToday)) {
            throw new HttpsError(
                "failed-precondition",
                "마지막 날은 임무를 완료해야 바로 수령할 수 있고, 부분 달성 정산은 다음날부터 가능합니다."
            );
        }
        const staked = challenge.hbtStaked || 0;
        const stakedOnChain = challenge.stakedOnChain || false;
        const resolvedChallengeId = CHALLENGE_ID_MAP[challenge.challengeId] || challenge.challengeId;
        const challengeDef = CHALLENGE_REWARDS[resolvedChallengeId] || {};
        const baseRewardP = challengeDef.rewardPoints || 0;
        let rewardHbt = 0;
        let rewardPoints = 0;
        let resolveTxHash = null;
        let bonusTxHash = null;
        const preferredStakeContract = challenge.stakeContract || "legacy";
        const bonusRateBps = getStoredChallengeBonusBps(challenge, tier);
        const bonusRateLabel = formatBonusPercentLabel(bonusRateBps);
        const principalAlreadyReturned = challenge.stakePrincipalReturnedEarly === true;
        const bonusEligibleStake = Math.max(
            0,
            Number(
                challenge.stakeBonusBasis ??
                (stakedOnChain || principalAlreadyReturned ? staked : 0)
            ) || 0
        );
        const principalRewardHbt = stakedOnChain && !principalAlreadyReturned ? Number(staked) : 0;
        const bonusRewardHbt = successRate >= 1.0
            ? (bonusEligibleStake * bonusRateBps) / 10000
            : 0;
        let principalPaidHbt = principalRewardHbt;
        let bonusPaidHbt = 0;

        if (staked > 0 || bonusEligibleStake > 0) {
            if (successRate >= 1.0) {
                rewardHbt = principalRewardHbt + bonusRewardHbt;
                rewardPoints = baseRewardP;
            } else if (successRate >= 0.8) {
                rewardHbt = principalRewardHbt;
                rewardPoints = baseRewardP;
            }
        } else {
            if (successRate >= 1.0) {
                rewardPoints = baseRewardP;
            } else if (successRate >= 0.8) {
                rewardPoints = Math.round(baseRewardP * 0.5);
            }
        }

        // 보너스 민팅은 온체인 일일 한도(지갑당 USER_DAILY_CAP)에 걸릴 수 있다.
        // 예전에는 그 사실을 **원금 반환 트랜잭션을 보낸 뒤**에야 알았다. 그래서
        // (1) 사용자는 30초 넘게 기다린 끝에 실패를 듣고, (2) 원금은 이미 온체인으로
        // 돌아갔는데 챌린지는 claimable 로 남아, 다음 시도가 NoStakeFound 를 타는
        // 어중간한 상태가 만들어졌다. (2026-09-11 제보: "보상 수령이 100초 넘도록
        // 오래 걸림" — 로그상 36초 뒤 ExceedsUserDailyCap.)
        //
        // 읽기 한 번으로 미리 판별한다. 쓰기를 한 건도 보내지 않으므로, 막혔을 때
        // 남는 것이 없다. 한도가 충분하면 지금까지와 완전히 같은 경로로 간다.
        if (bonusRewardHbt > 0) {
            const bonusWalletAddress = String(challenge.stakeWalletAddress || '').trim() || getEffectiveWalletAddress(userData);
            if (bonusWalletAddress) {
                try {
                    const { provider } = getProviderAndWallet(SERVER_MINTER_KEY.value());
                    const habitReader = getHabitContract(provider);
                    const remainingRaw = await habitReader.getUserDailyRemaining(bonusWalletAddress);
                    const neededRaw = ethers.parseUnits(bonusRewardHbt.toString(), HBT_DECIMALS);
                    if (remainingRaw < neededRaw) {
                        const remainingHbt = Math.floor(Number(ethers.formatUnits(remainingRaw, HBT_DECIMALS)));
                        throw new HttpsError(
                            "failed-precondition",
                            `오늘 HBT 일일 발행 한도가 남지 않아 보너스를 지금 지급할 수 없어요 (필요 ${bonusRewardHbt.toLocaleString()} HBT, 남은 한도 ${remainingHbt.toLocaleString()} HBT). 예치금은 안전하고 챌린지는 그대로 유지되니, 한도가 초기화되는 다음 날(한국시간 오전 9시) 이후 다시 수령해 주세요.`
                        );
                    }
                } catch (capCheckError) {
                    if (capCheckError instanceof HttpsError) throw capCheckError;
                    // 한도를 못 읽은 것으로 수령을 막지는 않는다. 이 확인은 빨리
                    // 실패하게 하려는 것이고, 진짜 판정은 컨트랙트가 한다.
                    console.warn(
                        "일일 한도 사전 확인 실패, 그대로 진행합니다:",
                        capCheckError?.message || capCheckError
                    );
                }
            }
        }

        // 온체인 정산: resolveChallenge(user, true) → 스테이킹 100% 반환
        if (stakedOnChain && staked > 0 && successRate >= 0.8) {
            const userWalletAddress = String(challenge.stakeWalletAddress || '').trim() || getEffectiveWalletAddress(userData);
            if (!userWalletAddress) {
                throw new HttpsError("failed-precondition", "사용자 지갑 주소를 찾을 수 없습니다.");
            }

            try {
                const { wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
                await assertIsolatedChallengeStake(
                    wallet,
                    userWalletAddress,
                    staked,
                    preferredStakeContract
                );

                // 1) resolveChallenge(user, true) — 스테이킹 원금 100% 반환
                const { tx: resolveTx } = await resolveChallengeStake(
                    wallet,
                    userWalletAddress,
                    true,
                    preferredStakeContract,
                    { tier, completedDays }
                );
                const resolveReceipt = await resolveTx.wait();
                resolveTxHash = resolveReceipt.hash;
            } catch (onChainErr) {
                // 이미 정산된 경우가 먼저다. 티어 경로는 이 판정을 HttpsError 로
                // 던지기 때문에, 아래 재던지기보다 앞에 두지 않으면 영영 걸린다.
                if (isChallengeAlreadySettledError(onChainErr)) {
                    console.warn("온체인 이미 정산됨, Firestore 정리만 진행합니다.");
                    // 원금은 이미 지갑으로 돌아갔다. 재지급하지 않는다(이중지급 없음).
                    principalPaidHbt = 0;
                    rewardHbt = bonusRewardHbt;
                } else if (onChainErr instanceof HttpsError || onChainErr?.code === "failed-precondition") {
                    throw onChainErr;
                } else {
                    console.error("온체인 정산 오류:", onChainErr.message);
                    throw new HttpsError("internal", "온체인 챌린지 정산에 실패했습니다.");
                }
            }
        }

        if (bonusRewardHbt > 0) {
            const userWalletAddress = String(challenge.stakeWalletAddress || '').trim() || getEffectiveWalletAddress(userData);
            if (!userWalletAddress) {
                throw new HttpsError("failed-precondition", "사용자 지갑 주소를 찾을 수 없습니다.");
            }
            try {
                const { wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
                const habitContract = getHabitContract(wallet);
                const bonusHbtRaw = ethers.parseUnits(bonusRewardHbt.toString(), HBT_DECIMALS);
                const currentRate = await habitContract.currentRate();
                const pointAmount = (bonusHbtRaw + currentRate - 1n) / currentRate;
                if (pointAmount > 0n) {
                    const bonusTx = await habitContract.mint(userWalletAddress, pointAmount);
                    const bonusReceipt = await bonusTx.wait();
                    bonusTxHash = bonusReceipt.hash;
                    bonusPaidHbt = Number(ethers.formatUnits(pointAmount * currentRate, HBT_DECIMALS));
                }
            } catch (bonusError) {
                console.error("챌린지 보너스 민팅 오류:", bonusError);
                // 일일 발행 한도 초과(ExceedsUserDailyCap 0xfeb8983d / ExceedsGlobalDailyCap
                // 0x6513cf71)는 모호한 500 대신, 예치금 안전·챌린지 유지·재수령 시점을
                // 명확히 안내한다. 챌린지는 claimable 상태로 남아 다음 날 다시 수령 가능.
                const capData = String(
                    bonusError?.data
                    || bonusError?.error?.data
                    || bonusError?.info?.error?.data
                    || ""
                );
                const capMsg = String(bonusError?.message || "");
                const isCapExceeded =
                    bonusError?.errorName === "ExceedsUserDailyCap"
                    || bonusError?.errorName === "ExceedsGlobalDailyCap"
                    || capData.startsWith("0xfeb8983d")
                    || capData.startsWith("0x6513cf71")
                    || capMsg.includes("ExceedsUserDailyCap")
                    || capMsg.includes("ExceedsGlobalDailyCap");
                if (isCapExceeded) {
                    throw new HttpsError(
                        "failed-precondition",
                        "오늘 HBT 일일 발행 한도를 초과해 보너스를 지금 지급할 수 없어요. 예치금은 안전하고 챌린지는 그대로 유지되니, 한도가 초기화되는 다음 날(한국시간 오전 9시) 이후 다시 수령해 주세요."
                    );
                }
                throw new HttpsError("internal", "챌린지 보너스 지급에 실패했습니다.");
            }
            if (!(bonusPaidHbt > 0)) {
                throw new HttpsError("internal", "챌린지 보너스 지급이 완료되지 않았습니다.");
            }
        }

        if (staked > 0 || bonusEligibleStake > 0) {
            if (successRate >= 1.0) {
                rewardHbt = principalPaidHbt + bonusPaidHbt;
            } else if (successRate >= 0.8) {
                rewardHbt = principalPaidHbt;
            }
        }

        if (tier === "master" && successRate >= 1.0 && bonusEligibleStake > 0) {
            try {
                await recordMasterFullCompletionStake(bonusEligibleStake);
            } catch (metricsError) {
                console.warn("master completion aggregate update failed:", metricsError?.message || metricsError);
            }
        }

        // Firestore 업데이트 (hbtBalance 제거 — 온체인이 진실의 원천)
        // startChallenge 의 같은 날 재시작 판정과 같은 날짜(회원의 오늘)여야 한다.
        const settlementDate = memberToday;
        const updateData = {};
        updateData[`activeChallenges.${tier}`] = FieldValue.delete();
        updateData[`lastChallengeSettlementByTier.${tier}`] = {
            date: settlementDate,
            challengeId: resolvedChallengeId,
            completedDays,
            totalDays,
            successRate,
            // 직전 챌린지가 실제로 카운트한 마지막 날짜. 다음날 정산(마지막 인정일=어제,
            // 정산=오늘) 후 재시작 시 오늘부터 카운트할지 판단하는 기준이 된다.
            lastCountedDate: (Array.isArray(challenge.completedDates) && challenge.completedDates.length
                ? challenge.completedDates[challenge.completedDates.length - 1]
                : null),
            settledAt: FieldValue.serverTimestamp()
        };
        if (rewardPoints > 0) updateData.coins = FieldValue.increment(rewardPoints);
        if (bonusPaidHbt > 0) updateData.totalHbtEarned = FieldValue.increment(bonusPaidHbt);

        await userRef.update(updateData);

        // 거래 기록 (온체인 TX 해시 포함, date 필드 추가 — 앱의 날짜별 HBT 집계에 필요)
        await db.collection("blockchain_transactions").add({
            userId: uid,
            type: 'challenge_settlement',
            challengeId: challenge.challengeId,
            amount: rewardHbt,
            hbtReceived: rewardHbt,
            date: settlementDate,
            staked: staked,
            bonusEligibleStake,
            principalRewardHbt: principalPaidHbt,
            bonusRewardHbt: bonusPaidHbt,
            targetBonusRewardHbt: bonusRewardHbt,
            principalAlreadyReturned,
            stakeWalletAddress: challenge.stakeWalletAddress || null,
            successRate: successRate,
            completedDays,
            completedDates: challenge.completedDates || [],
            startDate: challenge.startDate || null,
            endDate: challenge.endDate || null,
            tier,
            bonusRateBps,
            bonusRateLabel,
            bonusPolicyPhase: challenge?.bonusPolicy?.phase || null,
            bonusPolicyMse30: challenge?.bonusPolicy?.mse30 || 0,
            bonusExtraHalvingApplied: !!challenge?.bonusPolicy?.extraHalvingApplied,
            onChain: stakedOnChain,
            network: ACTIVE_CHAIN.networkTag,
            resolveTxHash,
            bonusTxHash,
            timestamp: FieldValue.serverTimestamp(),
            status: 'success'
        });

        return {
            success: true,
            rewardHbt,
            principalRewardHbt: principalPaidHbt,
            bonusRewardHbt: bonusPaidHbt,
            targetBonusRewardHbt: bonusRewardHbt,
            rewardPoints,
            tier,
            settlementDate,
            bonusRateBps,
            bonusRateLabel,
            successRate: Math.round(successRate * 100),
            resolveTxHash,
            bonusTxHash
        };
        } finally {
            // H1: 정산 완료·실패와 무관하게 락 해제 (재시도 가능하게). 성공 시에는 챌린지가
            // activeChallenges에서 제거되므로 재시도해도 claimable 전제조건에서 막힌다.
            await claimLockRef.delete().catch(() => {});
        }
    }
);

// ========================================
// 9-1. 챌린지 실패 정산 (온체인 소각)
// ========================================
exports.settleChallengeFailure = onCall(
    {
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",
        maxInstances: 10,
        timeoutSeconds: 300
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        const { tier } = request.data;
        const forceForfeit = request.data?.forceForfeit === true;
        if (!tier || !['mini', 'weekly', 'master'].includes(tier)) {
            throw new HttpsError("invalid-argument", "유효하지 않은 챌린지 티어입니다.");
        }

        const uid = request.auth.uid;
        const userRef = db.doc(`users/${uid}`);
        const userSnap = await userRef.get();

        if (!userSnap.exists) {
            throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
        }

        let userData = userSnap.data();
        userData = await sanitizeUserChallengesForActiveChain(userRef, userData);
        const activeChallenges = userData.activeChallenges || {};
        const originalChallenge = activeChallenges[tier];

        if (!originalChallenge) {
            throw new HttpsError("failed-precondition", "해당 티어의 챌린지를 찾을 수 없습니다.");
        }

        let challenge = normalizeChallengeCompletion(originalChallenge);
        const dailyLogsByDate = await fetchChallengeDailyLogsByDate(uid, challenge);
        challenge = reconcileChallengeCompletionWithDailyLogs(challenge, dailyLogsByDate, tier);
        const totalDays = challenge.totalDays || 30;
        const completedDays = getChallengeCompletedDays(challenge);
        const successRate = completedDays / totalDays;

        const memberToday = getMemberToday(userData);
        const canClaimInsteadOfFailing = canSettleChallengeAsClaimable(challenge, completedDays, totalDays, memberToday);
        if (!forceForfeit && (canClaimInsteadOfFailing || (challenge.status === "claimable" && isChallengePastEnd(challenge, memberToday)))) {
            const claimableChallenge = {
                ...challenge,
                status: "claimable"
            };
            await userRef.update({
                [`activeChallenges.${tier}`]: claimableChallenge
            });
            return {
                success: true,
                skippedFailure: true,
                claimable: true,
                tier,
                completedDays,
                totalDays,
                successRate: Math.round(successRate * 100)
            };
        }

        const staked = challenge.hbtStaked || 0;
        const stakedOnChain = challenge.stakedOnChain || false;
        let resolveTxHash = null;
        const preferredStakeContract = challenge.stakeContract || "legacy";

        // 온체인 정산: resolveChallenge(user, false) → 50% 소각 + 50% 반환
        if (stakedOnChain && staked > 0) {
            const userWalletAddress = String(challenge.stakeWalletAddress || '').trim() || getEffectiveWalletAddress(userData);
            if (!userWalletAddress) {
                throw new HttpsError("failed-precondition", "사용자 지갑 주소를 찾을 수 없습니다.");
            }

            try {
                const { wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
                await assertIsolatedChallengeStake(
                    wallet,
                    userWalletAddress,
                    staked,
                    preferredStakeContract
                );
                const { tx: resolveTx } = await resolveChallengeStake(
                    wallet,
                    userWalletAddress,
                    false,
                    preferredStakeContract,
                    { tier, completedDays }
                );
                const resolveReceipt = await resolveTx.wait();
                resolveTxHash = resolveReceipt.hash;
            } catch (onChainErr) {
                // 수령 경로와 같은 이유로 "이미 정산됨"을 먼저 본다. 온체인이 끝나
                // 있는데 여기서 막으면 실패한 챌린지가 계정에 영영 남는다.
                if (isChallengeAlreadySettledError(onChainErr)) {
                    console.warn("온체인 이미 정산됨, Firestore 정리만 진행합니다.");
                } else if (onChainErr instanceof HttpsError || onChainErr?.code === "failed-precondition") {
                    throw onChainErr;
                } else {
                    console.error("온체인 소각 정산 오류:", onChainErr.message);
                    throw new HttpsError("internal", "온체인 챌린지 실패 정산에 실패했습니다.");
                }
            }
        }

        // Firestore 업데이트: 챌린지 제거
        const updateData = {};
        updateData[`activeChallenges.${tier}`] = FieldValue.delete();

        await userRef.update(updateData);

        // 거래 기록 (date 필드 추가 — 일관성)
        const _kstDateStrFail = new Date(Date.now() + 9 * 3600 * 1000).toISOString().split('T')[0];
        await db.collection("blockchain_transactions").add({
            userId: uid,
            type: 'challenge_failure',
            challengeId: challenge.challengeId,
            date: _kstDateStrFail,
            staked: staked,
            stakeWalletAddress: challenge.stakeWalletAddress || null,
            burned: stakedOnChain ? staked / 2 : 0,
            returned: stakedOnChain ? staked / 2 : 0,
            successRate: successRate,
            completedDays,
            completedDates: challenge.completedDates || [],
            startDate: challenge.startDate || null,
            endDate: challenge.endDate || null,
            tier,
            onChain: stakedOnChain,
            network: ACTIVE_CHAIN.networkTag,
            resolveTxHash,
            timestamp: FieldValue.serverTimestamp(),
            status: 'success'
        });

        return {
            success: true,
            tier,
            staked,
            burned: stakedOnChain ? staked / 2 : 0,
            returned: stakedOnChain ? staked / 2 : 0,
            resolveTxHash
        };
    }
);

// ========================================
// 10. 월간 MVP 보상 자동 지급
// ========================================

const MVP_REWARDS = [
    { rank: 1, points: 5000, label: '🥇 1위' },
    { rank: 2, points: 2000, label: '🥈 2위' },
    { rank: 3, points: 500, label: '🥉 3위' }
];

function mvpRewardNotificationId(month, userId) {
    return `mvp_${month}_${userId}`;
}

// MVP 보상 지급 핵심 로직 (callable + scheduled 공용)
async function distributeMvpRewardForMonth(targetMonth, distributedBy) {
    const rewardRef = db.doc(`monthly_rewards/${targetMonth}`);
    const rewardSnap = await rewardRef.get();
    if (rewardSnap.exists) {
        return { alreadyDistributed: true, ...rewardSnap.data() };
    }

    const monthStart = `${targetMonth}-01`;
    const monthEnd = `${targetMonth}-31`;
    const snap = await db.collection("daily_logs")
        .where("date", ">=", monthStart)
        .where("date", "<=", monthEnd)
        .get();

    if (snap.empty) {
        return { alreadyDistributed: false, winners: [] };
    }

    const dailyLogs = [];
    const userStats = {};
    const touch = (uid, name) => {
        if (!userStats[uid]) {
            userStats[uid] = { days: 0, points: 0, comments: 0, reactions: 0, name: name || "익명" };
        }
        return userStats[uid];
    };

    snap.forEach(doc => {
        const log = doc.data();
        dailyLogs.push({ id: doc.id, data: log });
        if (!log.userId) return;
        const logName = cleanPublicName(log.userName);
        const stat = touch(log.userId, logName);
        if (logName) stat.name = logName;
        stat.days++;
        stat.points += sumActivityPoints(log.awardedPoints);
    });

    // 댓글·리액션은 daily_logs 가 아니라 gallery_posts 에 쌓인다. 여기서 옛 소스만
    // 읽는 바람에 8월 내내 사회항이 0이었고 순위가 days*10 으로 붕괴했다.
    const social = await collectSocialCounts(db, dailyLogs);
    for (const [uid, count] of social.comments) touch(uid, "익명").comments = count;
    for (const [uid, count] of social.reactions) touch(uid, "회원").reactions = count;

    const ranked = rankUsers(userStats, targetMonth, 3);

    if (ranked.length === 0) {
        return { alreadyDistributed: false, winners: [] };
    }

    const batch = db.batch();
    const winners = [];
    for (let i = 0; i < ranked.length; i++) {
        const reward = MVP_REWARDS[i];
        const winner = ranked[i];
        const userRef = db.doc(`users/${winner.userId}`);
        batch.set(userRef, {
            coins: FieldValue.increment(reward.points)
        }, { merge: true });
        // 받은 사람이 알 수 있게 남긴다. 2026-10-02 제보: "커뮤니티 현황 통해 받는
        // 포인트는 축하 박스도 안 뜨고 포인트 리스트에도 안 떠." 코인만 올리고 아무
        // 기록도 남기지 않아, 앱이 보여 줄 근거가 없었다. 문서 id 를 달·회원으로
        // 고정해 다시 돌려도 두 번 생기지 않는다.
        batch.set(db.doc(`notifications/${mvpRewardNotificationId(targetMonth, winner.userId)}`), {
            postOwnerId: winner.userId,
            type: 'mvp_reward',
            month: targetMonth,
            rank: i + 1,
            bonusPoints: reward.points,
            createdAt: FieldValue.serverTimestamp()
        });
        winners.push({
            rank: i + 1,
            userId: winner.userId,
            name: winner.name,
            days: winner.days,
            // 지급 근거를 나중에 검산할 수 있어야 한다. 활동 포인트가 빠져 있으면
            // "왜 이 사람이 1위였나"를 원본 로그까지 되짚어야 답할 수 있다.
            points: winner.points,
            comments: winner.comments,
            reactions: winner.reactions,
            score: winner.score,
            reward: reward.points
        });
    }

    batch.set(rewardRef, {
        month: targetMonth,
        winners,
        distributedAt: FieldValue.serverTimestamp(),
        distributedBy
    });

    await batch.commit();
    console.log(`✅ MVP 보상 지급 완료 (${targetMonth}):`, winners);
    return { alreadyDistributed: false, winners };
}

exports.distributeMonthlyMvpReward = onCall(
    { region: "asia-northeast3", maxInstances: 5, timeoutSeconds: 30 },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        const { targetMonth } = request.data;
        if (!targetMonth || !/^\d{4}-\d{2}$/.test(targetMonth)) {
            throw new HttpsError("invalid-argument", "유효하지 않은 월 형식입니다. (YYYY-MM)");
        }
        return distributeMvpRewardForMonth(targetMonth, adminUid);
    }
);

// 매월 2일 오전 09:05 KST (= UTC 00:05) 에 전달 MVP 자동 지급
exports.distributeMonthlyMvpRewardScheduled = onSchedule(
    { schedule: "5 0 2 * *", region: "asia-northeast3", timeoutSeconds: 60 },
    async () => {
        // KST 2일 → 전달 계산
        const now = new Date();
        const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
        // 현재 달의 1일로 이동 후 하루 빼면 전달 마지막 날
        const firstOfThisMonth = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), 1));
        const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 24 * 60 * 60 * 1000);
        const prevMonth = `${lastOfPrevMonth.getUTCFullYear()}-${String(lastOfPrevMonth.getUTCMonth() + 1).padStart(2, '0')}`;
        console.log(`⏰ 자동 MVP 지급 시작: ${prevMonth}`);
        await distributeMvpRewardForMonth(prevMonth, 'auto-scheduler');
    }
);

// ========================================
// 11. 오프체인 hbtBalance → coins 마이그레이션
// ========================================
exports.migrateHbtToCoins = onCall(
    {
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",
        maxInstances: 1,
        timeoutSeconds: 120
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        // 남의 계정을 대상으로 삼는 건 관리자만 할 수 있다.
        //
        // 예전에는 여기에 하드코딩된 목록(['YOUR_ADMIN_UID'])이 있었다. 채워진 적이
        // 없어서 결과적으로는 아무도 관리자가 아니었고 그래서 무해했지만, 누군가
        // 채워 넣는 순간 admins/{uid} 컬렉션과 어긋나는 두 번째 관리자 명단이 생긴다.
        // 잔액을 포인트로 바꾸는 함수라 그 어긋남은 값비싸다. 쓰던 것을 쓴다.
        const requestedTargetUid = String(request.data?.targetUid || "").trim();
        let targetUid = request.auth.uid;
        if (requestedTargetUid && requestedTargetUid !== request.auth.uid) {
            await assertAdminRequest(request);
            targetUid = requestedTargetUid;
        } else if (requestedTargetUid === "" && request.data?.allUsers === true) {
            // 전체 대상은 관리자만. targetUid 를 비워 두는 것이 예전의 '전체' 신호였다.
            await assertAdminRequest(request);
            targetUid = null;
        }

        const provider = new ethers.JsonRpcProvider(RPC_URL, CHAIN_ID);
        const habitContract = getHabitContract(provider);
        const results = [];

        async function migrateUser(uid) {
            const userRef = db.doc(`users/${uid}`);
            const userSnap = await userRef.get();
            if (!userSnap.exists) return null;

            const userData = userSnap.data();
            const hbtBalance = parseFloat(userData.hbtBalance || 0);
            if (hbtBalance <= 0) return { uid, hbtBalance: 0, converted: 0, skipped: true };

            // 온체인 잔액 + 스테이킹 잔액 조회
            let onChainHbt = 0;
            let stakedHbt = 0;
            const walletAddress = getEffectiveWalletAddress(userData);
            if (walletAddress) {
                try {
                    const rawBalance = await habitContract.balanceOf(walletAddress);
                    const rawStaked = await habitContract.challengeStakes(walletAddress);
                    onChainHbt = parseFloat(ethers.formatUnits(rawBalance, 8));
                    stakedHbt = parseFloat(ethers.formatUnits(rawStaked, 8));
                } catch (e) {
                    console.warn(`온체인 조회 실패 (${uid}):`, e.message);
                }
            }

            // 오프체인 초과분 = hbtBalance - (온체인 잔액 + 스테이킹)
            const realHbt = onChainHbt + stakedHbt;
            const offChainExcess = Math.max(0, hbtBalance - realHbt);

            if (offChainExcess <= 0) {
                // hbtBalance가 온체인보다 적거나 같으면 그냥 0으로 초기화
                await userRef.update({ hbtBalance: 0 });
                return { uid, hbtBalance, onChainHbt, stakedHbt, converted: 0, note: 'no excess' };
            }

            // 오프체인 초과분을 포인트(coins)로 전환
            const pointsToAdd = Math.round(offChainExcess);
            await userRef.update({
                hbtBalance: 0,
                coins: FieldValue.increment(pointsToAdd)
            });

            // 마이그레이션 기록
            await db.collection("blockchain_transactions").add({
                userId: uid,
                type: 'hbt_migration',
                offChainHbt: hbtBalance,
                onChainHbt,
                stakedHbt,
                convertedToCoins: pointsToAdd,
                network: ACTIVE_CHAIN.networkTag,
                timestamp: FieldValue.serverTimestamp(),
                status: 'success'
            });

            return { uid, hbtBalance, onChainHbt, stakedHbt, converted: pointsToAdd };
        }

        if (targetUid) {
            // 특정 유저만 마이그레이션
            const result = await migrateUser(targetUid);
            results.push(result);
        } else {
            // targetUid 가 비어 있는 경로는 위에서 이미 관리자만 통과시켰다.
            const usersSnap = await db.collection("users").where("hbtBalance", ">", 0).get();
            for (const doc of usersSnap.docs) {
                const result = await migrateUser(doc.id);
                if (result) results.push(result);
            }
        }

        return { success: true, migrated: results.length, results };
    }
);

// ========================================
// 12. 주간 채굴 난이도 자동 조절 (매주 월요일 00:00 KST)
// ========================================

// 비율 계산(상수·Phase·calculateNewRate)은 functions/mining-rate-utils.js 에 있다.

/**
 * 매주 월요일 00:00 KST (일요일 15:00 UTC) 자동 실행
 * 지난 7일간 채굴량을 평가하고 온체인 교환 비율을 갱신합니다.
 */
exports.adjustMiningRate = onSchedule(
    {
        schedule: "0 15 * * 0",  // 매주 일요일 15:00 UTC = 월요일 00:00 KST
        timeZone: "UTC",
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",
        timeoutSeconds: 120,
        maxInstances: 1
    },
    async (event) => {
        console.log("⛏️ 주간 채굴 난이도 조절 시작...");
        const currentWeekId = getKstIsoWeekId();
        const decisionContext = {};

        try {
            // 멱등성 보장: Firestore mining_rate_history에 이번 주(weekId) 기록이 이미 있으면 스킵
            const existingRecord = await db.collection("mining_rate_history").doc(currentWeekId).get();
            if (existingRecord.exists && isCompletedRateDecision(existingRecord.data()?.status)) {
                console.log(`⏭️ 이미 이번 주(${currentWeekId}) 비율 조정 완료, 건너뜁니다.`);
                return;
            }

            await db.collection("mining_rate_history").doc(currentWeekId).set({
                weekId: currentWeekId,
                timestamp: FieldValue.serverTimestamp(),
                status: "evaluating",
                source: "scheduled",
                reason: "주간 마이닝 레이트 검토 중"
            }, { merge: true });

            // 1. 온체인 현재 상태 조회
            const { wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
            const habitContract = getHabitContract(wallet);

            const currentRateRaw = await habitContract.currentRate();
            const totalMintedRaw = await habitContract.totalMintedFromMining();
            const decimals = await habitContract.decimals();

            const currentRateNumber = Number(currentRateRaw) / RATE_SCALE; // HBT per P
            const totalMinedHbt = parseFloat(ethers.formatUnits(totalMintedRaw, decimals));
            decisionContext.previousRate = currentRateNumber;
            decisionContext.totalMinedHbt = totalMinedHbt;

            console.log(`📊 현재 비율: ${currentRateNumber} HBT/P (raw: ${currentRateRaw})`);
            console.log(`📊 누적 채굴량: ${totalMinedHbt.toLocaleString()} HBT`);

            // 2. 지난 7일간 실제 채굴량 조회 (blockchain_transactions)
            // startDateStr: 7일 전 KST 날짜 (포함), endDateStr: 어제 KST 날짜 (포함, 오늘 제외)
            const now = new Date();
            const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
            const toKstDateStr = (d) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
            const startDateStr = toKstDateStr(sevenDaysAgo);
            const endDateStr = toKstDateStr(yesterday);

            const txQuery = db.collection("blockchain_transactions")
                .where("type", "==", "conversion")
                .where("status", "==", "success")
                .where("network", "==", ACTIVE_CHAIN.networkTag)
                .where("date", ">=", startDateStr)
                .where("date", "<=", endDateStr);

            let txSnap;
            try {
                txSnap = await txQuery.get();
            } catch (queryError) {
                if (Number(queryError?.code) !== 9) throw queryError;
                console.warn("⚠️ network 복합 인덱스 준비 중: 기본 주간 거래 쿼리로 재시도합니다.");
                txSnap = await db.collection("blockchain_transactions")
                    .where("type", "==", "conversion")
                    .where("status", "==", "success")
                    .where("date", ">=", startDateStr)
                    .where("date", "<=", endDateStr)
                    .get();
            }
            let last7DaysMinted = 0;
            let txCount = 0;
            txSnap.forEach(doc => {
                const txData = doc.data();
                if (txData.network !== ACTIVE_CHAIN.networkTag) return;
                last7DaysMinted += txData.hbtReceived || 0;
                txCount++;
            });
            decisionContext.last7DaysMinted = last7DaysMinted;
            decisionContext.transactionCount = txCount;

            console.log(`📊 7일간 채굴량: ${last7DaysMinted.toLocaleString()} HBT (${txCount}건)`);

            // 3. 새 비율 계산
            const result = calculateNewRate(currentRateNumber, last7DaysMinted, totalMinedHbt);

            console.log(`📊 Phase: ${result.phase}, 주간 목표: ${result.weeklyTarget.toLocaleString()} HBT`);
            console.log(`📊 조정 배수: ${result.adjustmentRatio}x${result.clamped ? ` (${result.clampReason})` : ""}`);
            console.log(`📊 새 비율: ${result.newRate} HBT/P (raw: ${result.newRateScaled})`);

            // 4. 비율 변경이 없으면 스킵
            if (result.newRateScaled === Number(currentRateRaw)) {
                console.log("⏭️ 비율 변경 없음, 스킵합니다.");
                await saveRateHistory(
                    result,
                    currentRateNumber,
                    last7DaysMinted,
                    totalMinedHbt,
                    txCount,
                    null,
                    "no_change",
                    null,
                    { weekId: currentWeekId, documentId: currentWeekId, source: "scheduled" }
                );
                return;
            }

            // 5. 온체인 updateRate() 호출 (RateChangeExceedsLimit 시 이분탐색 재시도)
            let txHash = null;
            let attemptRateScaled = result.newRateScaled;
            const currentRateScaled = Number(currentRateRaw);

            for (let attempt = 0; attempt < 4; attempt++) {
                try {
                    const tx = await habitContract.updateRate(BigInt(attemptRateScaled));
                    const receipt = await tx.wait();
                    txHash = receipt.hash;
                    console.log(`✅ 온체인 비율 업데이트 완료! TX: ${EXPLORER_URL}/tx/${txHash}`);
                    break;
                } catch (chainError) {
                    const chainErrorMsg = chainError.message || "";
                    const isLimitError = chainErrorMsg.includes("RateChangeExceedsLimit") ||
                        chainErrorMsg.includes("rate change exceeds");
                    console.error(`❌ 온체인 updateRate 시도 ${attempt + 1} 실패:`, chainErrorMsg);
                    if (isLimitError && attempt < 3) {
                        const mid = Math.round((currentRateScaled + attemptRateScaled) / 2);
                        if (mid === currentRateScaled || mid === attemptRateScaled) {
                            console.log("⚠️ 이분탐색 더 이상 불가, 업데이트 중단.");
                            break;
                        }
                        attemptRateScaled = mid;
                        console.log(`🔄 이분탐색 재시도 (${currentRateScaled} → ${attemptRateScaled})`);
                    } else {
                        await saveRateHistory(
                            result,
                            currentRateNumber,
                            last7DaysMinted,
                            totalMinedHbt,
                            txCount,
                            null,
                            "chain_error",
                            chainErrorMsg,
                            { weekId: currentWeekId, documentId: currentWeekId, source: "scheduled" }
                        );
                        return;
                    }
                }
            }
            if (!txHash) {
                await saveRateHistory(
                    result,
                    currentRateNumber,
                    last7DaysMinted,
                    totalMinedHbt,
                    txCount,
                    null,
                    "chain_error",
                    "RateChangeExceedsLimit: 이분탐색 실패",
                    { weekId: currentWeekId, documentId: currentWeekId, source: "scheduled" }
                );
                return;
            }

            // 6. Firestore에 이력 저장
            await saveRateHistory(
                result,
                currentRateNumber,
                last7DaysMinted,
                totalMinedHbt,
                txCount,
                txHash,
                "success",
                null,
                { weekId: currentWeekId, documentId: currentWeekId, source: "scheduled" }
            );

            console.log("✅ 주간 채굴 난이도 조절 완료!");

        } catch (error) {
            console.error("❌ 주간 난이도 조절 오류:", error);
            try {
                await saveRateDecisionFailure({
                    weekId: currentWeekId,
                    documentId: currentWeekId,
                    source: "scheduled",
                    error,
                    ...decisionContext,
                });
            } catch (historyError) {
                console.error("❌ 마이닝 레이트 실패 이력 저장 오류:", historyError);
            }
        }
    }
);

/**
 * 비율 조정 이력 Firestore 저장
 */
async function saveRateHistory(
    result,
    previousRate,
    last7DaysMinted,
    totalMinedHbt,
    txCount,
    txHash,
    status,
    errorMessage,
    options = {}
) {
    const weekId = options.weekId || getKstIsoWeekId();
    const documentId = options.documentId || weekId;
    const reasonByStatus = {
        success: "주간 검토 완료 · 레이트 조정",
        no_change: "주간 검토 완료 · 변동 없음",
        chain_error: "주간 검토 완료 · 온체인 반영 실패",
        manual: "관리자 수동 검토 완료",
    };

    await db.collection("mining_rate_history").doc(documentId).set({
        weekId,
        timestamp: FieldValue.serverTimestamp(),
        source: options.source || "scheduled",
        previousRate,
        newRate: result.newRate,
        newRateScaled: result.newRateScaled,
        phase: result.phase,
        weeklyTarget: result.weeklyTarget,
        last7DaysMinted,
        totalMinedHbt,
        transactionCount: txCount,
        adjustmentRatio: result.adjustmentRatio,
        rawRatio: result.rawRatio,
        clamped: result.clamped,
        clampReason: result.clampReason || "",
        txHash: txHash || null,
        status,
        reason: reasonByStatus[status] || "마이닝 레이트 검토",
        errorMessage: errorMessage || null
    }, { merge: true });
}

async function saveRateDecisionFailure({
    weekId = getKstIsoWeekId(),
    documentId = weekId,
    source = "scheduled",
    error,
    previousRate = null,
    totalMinedHbt = null,
    last7DaysMinted = null,
    transactionCount = null,
}) {
    const errorMessage = String(error?.message || error || "Unknown error").slice(0, 1500);
    await db.collection("mining_rate_history").doc(documentId).set({
        weekId,
        timestamp: FieldValue.serverTimestamp(),
        source,
        status: "error",
        reason: "주간 검토 실패",
        errorMessage,
        previousRate,
        totalMinedHbt,
        last7DaysMinted,
        transactionCount,
    }, { merge: true });
}

/**
 * 수동 채굴 난이도 조절 (관리자용)
 * adjustMiningRate 스케줄러와 동일한 로직을 즉시 실행합니다.
 */
exports.adjustMiningRateManual = onCall(
    {
        secrets: [SERVER_MINTER_KEY],
        region: "asia-northeast3",
        maxInstances: 1,
        timeoutSeconds: 120
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        // 관리자 확인
        const adminDoc = await db.doc("admins/" + request.auth.uid).get();
        if (!adminDoc.exists) {
            throw new HttpsError("permission-denied", "관리자 권한이 필요합니다.");
        }

        try {
            const { wallet } = getProviderAndWallet(SERVER_MINTER_KEY.value());
            const habitContract = getHabitContract(wallet);

            const currentRateRaw = await habitContract.currentRate();
            const totalMintedRaw = await habitContract.totalMintedFromMining();
            const decimals = await habitContract.decimals();

            const currentRateNumber = Number(currentRateRaw) / RATE_SCALE;
            const totalMinedHbt = parseFloat(ethers.formatUnits(totalMintedRaw, decimals));

            // 7일간 채굴량 조회
            const now = new Date();
            const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
            const toKstDateStr = (d) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
            const startDateStr = toKstDateStr(sevenDaysAgo);
            const endDateStr = toKstDateStr(now);

            const txQuery = db.collection("blockchain_transactions")
                .where("type", "==", "conversion")
                .where("status", "==", "success")
                .where("network", "==", ACTIVE_CHAIN.networkTag)
                .where("date", ">=", startDateStr)
                .where("date", "<=", endDateStr);

            let txSnap;
            try {
                txSnap = await txQuery.get();
            } catch (queryError) {
                if (Number(queryError?.code) !== 9) throw queryError;
                txSnap = await db.collection("blockchain_transactions")
                    .where("type", "==", "conversion")
                    .where("status", "==", "success")
                    .where("date", ">=", startDateStr)
                    .where("date", "<=", endDateStr)
                    .get();
            }

            let last7DaysMinted = 0;
            let txCount = 0;
            txSnap.forEach(doc => {
                const txData = doc.data();
                if (txData.network !== ACTIVE_CHAIN.networkTag) return;
                last7DaysMinted += txData.hbtReceived || 0;
                txCount++;
            });

            const result = calculateNewRate(currentRateNumber, last7DaysMinted, totalMinedHbt);

            // dryRun 모드: 계산만 하고 실제 온체인 갱신은 안 함
            if (request.data?.dryRun) {
                return {
                    dryRun: true,
                    currentRate: currentRateNumber,
                    ...result,
                    last7DaysMinted,
                    totalMinedHbt,
                    transactionCount: txCount
                };
            }

            // 온체인 비율 갱신 (RateChangeExceedsLimit 시 이분탐색 재시도)
            if (result.newRateScaled !== Number(currentRateRaw)) {
                let txHash = null;
                let attemptRateScaled = result.newRateScaled;
                const currentRateScaled = Number(currentRateRaw);

                for (let attempt = 0; attempt < 4; attempt++) {
                    try {
                        const tx = await habitContract.updateRate(BigInt(attemptRateScaled));
                        const receipt = await tx.wait();
                        txHash = receipt.hash;
                        break;
                    } catch (chainError) {
                        const chainErrorMsg = chainError.message || "";
                        const isLimitError = chainErrorMsg.includes("RateChangeExceedsLimit") ||
                            chainErrorMsg.includes("rate change exceeds");
                        if (isLimitError && attempt < 3) {
                            const mid = Math.round((currentRateScaled + attemptRateScaled) / 2);
                            if (mid === currentRateScaled || mid === attemptRateScaled) break;
                            attemptRateScaled = mid;
                        } else {
                            throw chainError;
                        }
                    }
                }
                await saveRateHistory(
                    result,
                    currentRateNumber,
                    last7DaysMinted,
                    totalMinedHbt,
                    txCount,
                    txHash,
                    "manual",
                    null,
                    {
                        weekId: getKstIsoWeekId(),
                        documentId: `manual_${Date.now()}`,
                        source: "manual",
                    }
                );
                return {
                    success: true,
                    txHash,
                    currentRate: currentRateNumber,
                    ...result,
                    last7DaysMinted,
                    totalMinedHbt,
                    transactionCount: txCount
                };
            }

            await saveRateHistory(
                result,
                currentRateNumber,
                last7DaysMinted,
                totalMinedHbt,
                txCount,
                null,
                "no_change",
                null,
                {
                    weekId: getKstIsoWeekId(),
                    documentId: `manual_${Date.now()}`,
                    source: "manual",
                }
            );
            return {
                success: true,
                noChange: true,
                currentRate: currentRateNumber,
                ...result,
                last7DaysMinted,
                totalMinedHbt,
                transactionCount: txCount
            };

        } catch (error) {
            console.error("수동 난이도 조절 오류:", error);
            throw new HttpsError("internal", "난이도 조절 중 오류가 발생했습니다: " + error.message);
        }
    }
);

/**
 * 커뮤니티 통계를 수동으로 새로고침 (관리자 전용)
 */
exports.refreshCommunityStats = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인 필요");
        const adminDoc = await db.doc(`admins/${request.auth.uid}`).get();
        if (!adminDoc.exists) throw new HttpsError("permission-denied", "관리자만 가능");
        await computeCommunityStatsLogic();
        return { success: true };
    }
);

async function computeCommunityStatsLogic() {
    const now = new Date();
    const kstOffset = 9 * 60 * 60 * 1000;
    const kst = new Date(now.getTime() + kstOffset);
    const year = kst.getUTCFullYear();
    const month = String(kst.getUTCMonth() + 1).padStart(2, "0");
    const monthStart = `${year}-${month}-01`;
    const monthEnd = `${year}-${month}-31`;
    const todayKst = getCurrentKstDateString();

    const snap = await db.collection("daily_logs")
        .where("date", ">=", monthStart)
        .where("date", "<=", monthEnd)
        .get();

    const dailyLogs = [];
    const userStats = {};
    const userDates = {};
    const touch = (uid, name) => {
        if (!userStats[uid]) {
            userStats[uid] = { days: 0, points: 0, comments: 0, reactions: 0, diet: 0, exercise: 0, mind: 0, name: name || "익명" };
        }
        return userStats[uid];
    };

    snap.forEach(d => {
        const log = d.data();
        dailyLogs.push({ id: d.id, data: log });
        if (!log.userId) return;
        const uid = log.userId;
        const logName = cleanPublicName(log.userName);
        const stat = touch(uid, logName);
        stat.days++;
        stat.points += sumActivityPoints(log.awardedPoints);
        if (logName) stat.name = logName;
        if (log.awardedPoints?.diet) stat.diet++;
        if (log.awardedPoints?.exercise) stat.exercise++;
        if (log.awardedPoints?.mind) stat.mind++;
        noteTodayCategories(stat, log, todayKst);
        if (!userDates[uid]) userDates[uid] = new Set();
        userDates[uid].add(log.date);
    });

    // 댓글·리액션의 실제 저장 위치는 gallery_posts 다. daily_logs 만 읽으면 0이 된다.
    const social = await collectSocialCounts(db, dailyLogs);
    for (const [uid, count] of social.comments) touch(uid, "익명").comments = count;
    for (const [uid, count] of social.reactions) touch(uid, "회원").reactions = count;

    let bestStreak = 0, bestStreakName = "";
    Object.entries(userDates).forEach(([uid, dates]) => {
        const sorted = [...dates].sort();
        let streak = 1, maxS = 1;
        for (let i = 1; i < sorted.length; i++) {
            const diff = (new Date(sorted[i] + "T12:00:00Z") - new Date(sorted[i - 1] + "T12:00:00Z")) / 86400000;
            streak = diff === 1 ? streak + 1 : 1;
            if (streak > maxS) maxS = streak;
        }
        if (maxS > bestStreak) { bestStreak = maxS; bestStreakName = userStats[uid]?.name || "익명"; }
    });

    const active = Object.values(userStats).filter(u => u.days > 0);
    const pick = (field) => active.reduce((best, u) => u[field] > (best?.[field] || 0) ? u : best, null);
    const dietKing = pick("diet");
    const exerciseKing = pick("exercise");
    const mindKing = pick("mind");

    const ranked = rankUsers(userStats, `${year}-${month}`, 3);

    // 매일 기록하는 사람이 많아지면 "누가 제일 오래" 는 전부 같은 숫자가 된다.
    // 이름 대신 인원을 센다 — 그래야 사람이 늘수록 숫자에 뜻이 생긴다.
    const activeUserIds = Object.keys(userStats).filter(uid => userStats[uid].days > 0);
    const streakTier = pickStreakTier(await collectCurrentStreaks(db, activeUserIds, todayKst));
    // 개근은 어제까지로 센다(오늘 기록은 없어도 빠지지 않는다).
    const perfectAttendance = countPerfectAttendance(
        userStats,
        getElapsedDaysInMonth(`${year}-${month}`, todayKst),
        { includesToday: true }
    );

    const totalUsers = activeUserIds.length;
    const totalDays = Object.values(userStats).reduce((s, u) => s + u.days, 0);
    const totalComments = Object.values(userStats).reduce((s, u) => s + u.comments, 0);
    const totalReactions = Object.values(userStats).reduce((s, u) => s + u.reactions, 0);

    let newMemberCount = 0;
    try {
        const prevUsers = await loadMonthUserIds(
            db,
            adminCacheRef("communityPrevMonthUsers"),
            getPreviousMonthKey(`${year}-${month}`),
            todayKst
        );
        newMemberCount = activeUserIds.filter(uid => !prevUsers.has(uid)).length;
    } catch (error) {
        console.error("[communityStats] 신규 회원 집계 실패, 0명으로 적는다:", error?.message || error);
    }

    const currentMonth = `${year}-${month}`;
    const newStats = {
        month: currentMonth,
        totalUsers, totalDays, totalComments, totalReactions,
        newMemberCount, bestStreak, bestStreakName,
        // 옛 필드는 계속 쓴다. 새 화면은 아래 두 필드를 보지만, 아직 예전 JS 를 들고
        // 있는 사람에게는 이것뿐이고 지난 달 아카이브도 이 모양으로 저장돼 있다.
        dietKing: dietKing ? { name: dietKing.name, count: dietKing.diet } : null,
        exerciseKing: exerciseKing ? { name: exerciseKing.name, count: exerciseKing.exercise } : null,
        mindKing: mindKing ? { name: mindKing.name, count: mindKing.mind } : null,
        // 화면이 "옛 표시로 돌아갈지" 를 이 값으로 정한다. 새 필드가 비었다는 것과
        // 애초에 없다는 것은 다르다 — 달 초에는 개근 인원을 일부러 비워 두는데,
        // 그때 옛 표시로 돌아가면 방금 없앤 "누가 1일" 이 며칠간 되살아난다.
        statsVersion: 2,
        streakTier: streakTier || null,
        perfectAttendance: perfectAttendance || null,
        ranked: ranked.map(r => ({ name: r.name, days: r.days, points: r.points, comments: r.comments, reactions: r.reactions, score: r.score })),
        updatedAt: FieldValue.serverTimestamp()
    };

    // 월이 바뀌면 기존 데이터를 아카이브에 저장
    try {
        const existing = await db.doc("meta/communityStats").get();
        if (existing.exists) {
            const prevData = existing.data();
            if (prevData.month && prevData.month !== currentMonth) {
                await db.doc(`communityStats_archive/${prevData.month}`).set(prevData);
                console.log(`📦 커뮤니티 통계 아카이브 저장: ${prevData.month}`);
            }
        }
    } catch (e) {
        console.warn("아카이브 저장 실패 (무시):", e.message);
    }

    await db.doc("meta/communityStats").set(newStats);
    console.log(`✅ communityStats ${currentMonth} 업데이트 완료: ${totalUsers}명, ${snap.size}건 처리`);
}

/**
 * 커뮤니티 월간 통계 사전 계산 (1시간마다)
 * 결과를 meta/communityStats 문서에 저장하여 클라이언트가 문서 1개만 읽으면 됨
 */
exports.computeCommunityStats = onSchedule(
    { schedule: "every 1 hours", region: "asia-northeast3", timeoutSeconds: 120 },
    async () => { await computeCommunityStatsLogic(); }
);

/**
 * 특정 달의 커뮤니티 통계를 communityStats_archive에 백필 (관리자 전용, 1회성)
 */
exports.backfillCommunityStatsArchive = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인 필요");
        const adminDoc = await db.doc(`admins/${request.auth.uid}`).get();
        if (!adminDoc.exists) throw new HttpsError("permission-denied", "관리자만 가능");

        const { targetMonth } = request.data;
        if (!targetMonth || !/^\d{4}-\d{2}$/.test(targetMonth)) {
            throw new HttpsError("invalid-argument", "유효하지 않은 월 형식 (YYYY-MM)");
        }

        const [year, mon] = targetMonth.split("-").map(Number);
        const monthStart = `${targetMonth}-01`;
        const monthEnd = `${targetMonth}-31`;
        const todayKst = getCurrentKstDateString();

        const snap = await db.collection("daily_logs")
            .where("date", ">=", monthStart)
            .where("date", "<=", monthEnd)
            .get();

        const dailyLogs = [];
        const userStats = {};
        const userDates = {};
        const touch = (uid, name) => {
            if (!userStats[uid]) {
                userStats[uid] = { days: 0, points: 0, comments: 0, reactions: 0, diet: 0, exercise: 0, mind: 0, name: name || "익명" };
            }
            return userStats[uid];
        };

        snap.forEach(d => {
            const log = d.data();
            dailyLogs.push({ id: d.id, data: log });
            if (!log.userId) return;
            const uid = log.userId;
            const logName = cleanPublicName(log.userName);
            const stat = touch(uid, logName);
            stat.days++;
            stat.points += sumActivityPoints(log.awardedPoints);
            if (logName) stat.name = logName;
            if (log.awardedPoints?.diet) stat.diet++;
            if (log.awardedPoints?.exercise) stat.exercise++;
            if (log.awardedPoints?.mind) stat.mind++;
            noteTodayCategories(stat, log, todayKst);
            if (!userDates[uid]) userDates[uid] = new Set();
            userDates[uid].add(log.date);
        });

        // 댓글·리액션의 실제 저장 위치는 gallery_posts 다. daily_logs 만 읽으면 0이 된다.
        const social = await collectSocialCounts(db, dailyLogs);
        for (const [uid, count] of social.comments) touch(uid, "익명").comments = count;
        for (const [uid, count] of social.reactions) touch(uid, "회원").reactions = count;

        let bestStreak = 0, bestStreakName = "";
        Object.entries(userDates).forEach(([uid, dates]) => {
            const sorted = [...dates].sort();
            let streak = 1, maxS = 1;
            for (let i = 1; i < sorted.length; i++) {
                const diff = (new Date(sorted[i] + "T12:00:00Z") - new Date(sorted[i - 1] + "T12:00:00Z")) / 86400000;
                streak = diff === 1 ? streak + 1 : 1;
                if (streak > maxS) maxS = streak;
            }
            if (maxS > bestStreak) { bestStreak = maxS; bestStreakName = userStats[uid]?.name || "익명"; }
        });

        const active = Object.values(userStats).filter(u => u.days > 0);
        const pick = (field) => active.reduce((best, u) => u[field] > (best?.[field] || 0) ? u : best, null);
        const dietKing = pick("diet");
        const exerciseKing = pick("exercise");
        const mindKing = pick("mind");

        const ranked = rankUsers(userStats, targetMonth, 3);

        // 매시간 집계와 같은 기준을 써야 한다. 갈라지면 이번 달과 지난 달의
        // "꾸준함" 이 서로 다른 뜻이 된다.
        const activeUserIds = Object.keys(userStats).filter(uid => userStats[uid].days > 0);
        // 연속 기록은 '지금' 값만 알 수 있다(users/{uid}.currentStreak). 지난 달을
        // 다시 집계하면서 오늘의 연속 기록을 그 달의 것처럼 적으면 없던 기록을
        // 지어내는 셈이라, 지난 달에는 아예 넣지 않는다. 화면은 옛 표시로 돌아간다.
        const streakTier = targetMonth === todayKst.slice(0, 7)
            ? pickStreakTier(await collectCurrentStreaks(db, activeUserIds, todayKst))
            : null;
        // 개근 인원은 그 달의 기록만으로 셀 수 있으므로 지난 달도 정확하다.
        const perfectAttendance = countPerfectAttendance(
            userStats,
            getElapsedDaysInMonth(targetMonth, todayKst),
            { includesToday: targetMonth === todayKst.slice(0, 7) }
        );

        const totalUsers = Object.keys(userStats).filter(uid => userStats[uid].days > 0).length;
        const totalDays = Object.values(userStats).reduce((s, u) => s + u.days, 0);
        const totalComments = Object.values(userStats).reduce((s, u) => s + u.comments, 0);
        const totalReactions = Object.values(userStats).reduce((s, u) => s + u.reactions, 0);

        // 이전 달 신규 회원 계산
        let newMemberCount = 0;
        try {
            const firstOfThisMonth = new Date(Date.UTC(year, mon - 1, 1));
            const lastMonthDate = new Date(firstOfThisMonth.getTime() - 24 * 60 * 60 * 1000);
            const pYear = lastMonthDate.getUTCFullYear();
            const pMonth = String(lastMonthDate.getUTCMonth() + 1).padStart(2, "0");
            const prevSnap = await db.collection("daily_logs")
                .where("date", ">=", `${pYear}-${pMonth}-01`)
                .where("date", "<=", `${pYear}-${pMonth}-31`)
                .get();
            const prevUsers = new Set();
            prevSnap.forEach(d => { if (d.data().userId) prevUsers.add(d.data().userId); });
            const thisUsers = new Set(Object.keys(userStats).filter(uid => userStats[uid].days > 0));
            newMemberCount = [...thisUsers].filter(uid => !prevUsers.has(uid)).length;
        } catch (_) {}

        const archiveData = {
            month: targetMonth,
            totalUsers, totalDays, totalComments, totalReactions,
            newMemberCount, bestStreak, bestStreakName,
            dietKing: dietKing ? { name: dietKing.name, count: dietKing.diet } : null,
            exerciseKing: exerciseKing ? { name: exerciseKing.name, count: exerciseKing.exercise } : null,
            mindKing: mindKing ? { name: mindKing.name, count: mindKing.mind } : null,
            statsVersion: 2,
            streakTier: streakTier || null,
            perfectAttendance: perfectAttendance || null,
            ranked: ranked.map(r => ({ name: r.name, days: r.days, points: r.points, comments: r.comments, reactions: r.reactions, score: r.score })),
            updatedAt: FieldValue.serverTimestamp()
        };

        await db.doc(`communityStats_archive/${targetMonth}`).set(archiveData);
        console.log(`✅ 백필 완료: communityStats_archive/${targetMonth} (${totalUsers}명, ${snap.size}건)`);
        return { success: true, totalUsers, totalDays };
    }
);

// 대시보드 데이터 일괄 조회 (모바일 로딩 최적화: 4개 쿼리 → 1 HTTP 호출)
exports.getDashboardData = onCall(
    { region: "asia-northeast3", timeoutSeconds: 10 },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인 필요");
        const uid = request.auth.uid;
        const { weekStart, weekEnd } = request.data || {};
        if (!weekStart || !weekEnd) throw new HttpsError("invalid-argument", "weekStart, weekEnd 필수");

        const [userSnap, weekSnap, streakSnap, statsSnap, unlockSnap] = await Promise.all([
            db.doc(`users/${uid}`).get(),
            db.collection("daily_logs")
                .where("userId", "==", uid)
                .where("date", ">=", weekStart)
                .where("date", "<=", weekEnd)
                .get(),
            db.collection("daily_logs")
                .where("userId", "==", uid)
                .orderBy("date", "desc")
                .limit(30)
                .get(),
            db.doc("meta/communityStats").get(),
            // 단계별 기능 잠금 스위치(functions/feature-badges.js). 못 읽으면 앱이 잠그지 않는다.
            db.doc(FEATURE_UNLOCK_SETTINGS_PATH).get().catch((error) => {
                console.warn("featureUnlock 설정 읽기 실패:", error?.message || error);
                return null;
            })
        ]);

        const user = userSnap.exists ? userSnap.data() : {};
        const weekLogs = [];
        weekSnap.forEach(d => {
            const dd = d.data();
            weekLogs.push({ date: dd.date, awardedPoints: dd.awardedPoints || {} });
        });
        const streakLogs = [];
        streakSnap.forEach(d => {
            const dd = d.data();
            streakLogs.push({ date: dd.date, awardedPoints: dd.awardedPoints || {} });
        });
        const communityStats = statsSnap.exists ? statsSnap.data() : null;
        const featureUnlock = unlockSnap
            ? normalizeFeatureUnlockSettings(unlockSnap.exists ? unlockSnap.data() : null)
            : null;

        return { user, weekLogs, streakLogs, communityStats, featureUnlock };
    }
);

// ========================================
// 미활동 유저 재참여 이메일 발송
// ========================================
exports.sendReEngagementEmails = onCall(
    {
        secrets: [GMAIL_USER, GMAIL_APP_PASSWORD],
        region: "asia-northeast3",
        maxInstances: 1,
        timeoutSeconds: 300,
        invoker: "public"
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        // 관리자 권한 확인
        const adminSnap = await db.collection("admins").doc(request.auth.uid).get();
        if (!adminSnap.exists) {
            throw new HttpsError("permission-denied", "관리자 권한이 필요합니다.");
        }

        const { days, preview } = request.data;
        if (![3, 7].includes(days)) {
            throw new HttpsError("invalid-argument", "days는 3 또는 7이어야 합니다.");
        }

        // 기준 날짜 계산 (KST)
        const now = new Date();
        const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
        const cutoffDate = new Date(kst);
        cutoffDate.setDate(cutoffDate.getDate() - days);
        const cutoffStr = cutoffDate.toISOString().slice(0, 10); // YYYY-MM-DD

        // 전체 유저 목록 조회
        const usersSnap = await db.collection("users").get();
        const allUids = usersSnap.docs.map(d => d.id);

        // 각 유저의 최근 daily_log 날짜 조회
        const inactiveUids = [];
        await Promise.all(allUids.map(async (uid) => {
            const logSnap = await db.collection("daily_logs")
                .where("userId", "==", uid)
                .orderBy("date", "desc")
                .limit(1)
                .get();

            let lastDate = null;
            if (!logSnap.empty) {
                lastDate = logSnap.docs[0].data().date;
            }

            // 한 번도 기록 없거나 기준일 이전이면 대상
            if (!lastDate || lastDate < cutoffStr) {
                inactiveUids.push(uid);
            }
        }));

        // 각 유저의 이메일 + 이름 조회
        const targets = [];
        await Promise.all(inactiveUids.map(async (uid) => {
            try {
                // Firestore에서 먼저 시도 (로그인한 적 있는 유저)
                const userDoc = usersSnap.docs.find(d => d.id === uid);
                const userData = userDoc ? userDoc.data() : {};
                const name = userData.customDisplayName || userData.displayName || '회원';
                let email = userData.email || '';

                // email이 없으면 Firebase Auth에서 조회
                if (!email) {
                    try {
                        const authUser = await admin.auth().getUser(uid);
                        email = authUser.email || '';
                    } catch (_) {}
                }

                if (email) {
                    targets.push({ uid, name, email });
                }
            } catch (_) {}
        }));

        // preview 모드: 발송 안 하고 대상자 목록만 반환
        if (preview) {
            return {
                count: targets.length,
                targets: targets.map(t => ({ name: t.name, email: t.email }))
            };
        }

        // 이메일 발송
        const nodemailer = require("nodemailer");
        const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: {
                user: GMAIL_USER.value(),
                pass: GMAIL_APP_PASSWORD.value()
            }
        });

        const sendResults = await Promise.allSettled(targets.map(async (t) => {
            const subject = days === 3
                ? `[해빛스쿨] ${t.name}님, 오늘 건강 기록은 어떠세요? 🌟`
                : `[해빛스쿨] ${t.name}님이 보고 싶어요 💙`;

            const html = days === 3 ? `
<div style="font-family:Apple SD Gothic Neo,Malgun Gothic,sans-serif;max-width:480px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #f0f0f0;">
  <div style="background:linear-gradient(135deg,#f9a825,#ff7043);padding:32px 24px;text-align:center;">
    <img src="${APP_ICON_URL}" width="60" style="border-radius:12px;" alt="해빛스쿨"/>
    <h2 style="color:#fff;margin:16px 0 4px;font-size:22px;">오늘의 건강 기록 🌟</h2>
    <p style="color:rgba(255,255,255,0.9);margin:0;font-size:15px;">작은 기록이 큰 변화를 만들어요</p>
  </div>
  <div style="padding:28px 24px;">
    <p style="font-size:16px;color:#333;line-height:1.6;"><strong>${t.name}</strong>님, 안녕하세요 👋</p>
    <p style="font-size:15px;color:#555;line-height:1.7;">최근 3일간 해빛스쿨에 기록이 없으셨어요.<br>오늘 식단, 운동, 수면 기록 한 번만 해도 스트릭이 이어져요!</p>
    <div style="text-align:center;margin:28px 0;">
      <a href="${APP_BASE_URL}" style="background:linear-gradient(135deg,#f9a825,#ff7043);color:#fff;text-decoration:none;padding:14px 36px;border-radius:50px;font-size:16px;font-weight:600;display:inline-block;">지금 기록하러 가기 →</a>
    </div>
    <p style="font-size:13px;color:#aaa;text-align:center;">꾸준한 기록이 건강한 습관을 만듭니다 💪</p>
  </div>
</div>` : `
<div style="font-family:Apple SD Gothic Neo,Malgun Gothic,sans-serif;max-width:480px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #f0f0f0;">
  <div style="background:linear-gradient(135deg,#1565c0,#42a5f5);padding:32px 24px;text-align:center;">
    <img src="${APP_ICON_URL}" width="60" style="border-radius:12px;" alt="해빛스쿨"/>
    <h2 style="color:#fff;margin:16px 0 4px;font-size:22px;">${t.name}님이 보고 싶어요 💙</h2>
    <p style="color:rgba(255,255,255,0.9);margin:0;font-size:15px;">함께하는 건강 여정을 기다리고 있어요</p>
  </div>
  <div style="padding:28px 24px;">
    <p style="font-size:16px;color:#333;line-height:1.6;"><strong>${t.name}</strong>님, 잘 지내고 계신가요? 💙</p>
    <p style="font-size:15px;color:#555;line-height:1.7;">7일 이상 기록이 없으셨네요. 바쁘셨던 거 알아요.<br>오늘 다시 시작해도 늦지 않아요. 해빛스쿨이 응원합니다!</p>
    <div style="background:#f8f9ff;border-radius:12px;padding:16px;margin:20px 0;text-align:center;">
      <p style="margin:0;font-size:14px;color:#666;">다시 시작하면 <strong style="color:#1565c0;">복귀 보너스 포인트</strong>가 기다려요 🎁</p>
    </div>
    <div style="text-align:center;margin:28px 0;">
      <a href="${APP_BASE_URL}" style="background:linear-gradient(135deg,#1565c0,#42a5f5);color:#fff;text-decoration:none;padding:14px 36px;border-radius:50px;font-size:16px;font-weight:600;display:inline-block;">해빛스쿨로 돌아가기 →</a>
    </div>
    <p style="font-size:13px;color:#aaa;text-align:center;">당신의 건강한 하루를 함께 만들어가고 싶어요 🌱</p>
  </div>
</div>`;

            const outcome = await sendGuardedMemberEmail({
                db, transporter, uid: t.uid, locale: "ko", kind: `reEngagementV1_day${days}`,
                appBaseUrl: APP_BASE_URL,
                mail: { from: `"해빛스쿨" <${GMAIL_USER.value()}>`, to: t.email, subject, html },
            });
            if (!outcome.sent) return outcome;

            // 발송 이력 저장
            await db.collection("emailLogs").doc(t.uid).set({
                lastSentAt: FieldValue.serverTimestamp(),
                lastSentDays: days,
                sentCount: FieldValue.increment(1)
            }, { merge: true });

            console.log(`✅ 이메일 발송: ${t.email} (${t.name})`);
            return outcome;
        }));

        const sentCount = sendResults.filter(r => r.status === "fulfilled" && r.value?.sent).length;
        const guardSkipped = sendResults.filter(r => r.status === "fulfilled" && r.value && !r.value.sent).length;
        const errors = sendResults
            .map((r, i) => r.status === "rejected" ? { email: targets[i].email, error: r.reason?.message } : null)
            .filter(Boolean);
        sendResults.forEach((r, i) => {
            if (r.status === "rejected") console.error(`❌ 이메일 실패: ${targets[i].email}`, r.reason?.message);
        });

        return { sentCount, guardSkipped, totalTargets: targets.length, errors };
    }
);

// ========================================
// 푸시 알림 — 일일 기록 알림 + 연속 습관 달성 위기 알림
// ========================================

/**
 * KST 기준 오늘 날짜 문자열 (YYYY-MM-DD)
 */
function getTodayKST() {
    const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return kstNow.toISOString().slice(0, 10);
}

/**
 * 날짜별로 그날 기록한 회원 → Map<uid, Set<date>>. 회원마다 오늘이 다르므로(시간대) 여러 날짜를 읽는다.
 *
 * '기록한 날' 은 포인트 받은 날이다(isActiveLog, 대표 결정 2026-11-30). 문서가 있는 것만으로는 세지 않는다.
 * 2026-12-02: 문서만 보고 골랐더니 연속 알림이 연속이 없는 회원에게 갔다. 11월 한 달 한국 밤 10시를
 * 다시 골라 보니 102명이 어제 포인트 없이 문서만 있는 날 때문에 대상이 됐고(명상 기본값만 저장된 문서,
 * 8,000보 미만 걸음, 체중·혈압만 적은 날), 마지막 연속 메일 322통 중 78통은 어제 기록이 없는 분께 갔다.
 * 거꾸로 오늘 그런 문서가 먼저 생긴 18명은 연속이 걸렸는데도 알림을 못 받았다.
 * 습관 알림(sendDailyReminder)도 같은 기준이다 — 앱만 열었거나 걸음만 동기화된 날은 아직 기록 전이다.
 */
async function getLoggedDatesByUid(dates = []) {
    const uniqueDates = [...new Set((dates || []).filter(Boolean))];
    const snapshots = await Promise.all(uniqueDates.map((date) => db.collection("daily_logs")
        .where("date", "==", date)
        .select("userId", "awardedPoints", "awarded")
        .get()));
    const loggedDatesByUid = new Map();
    snapshots.forEach((snap, index) => {
        snap.docs.forEach((docSnap) => {
            const data = docSnap.data() || {};
            const uid = data.userId;
            if (!uid || !isActiveLog(data)) return;
            if (!loggedDatesByUid.has(uid)) loggedDatesByUid.set(uid, new Set());
            loggedDatesByUid.get(uid).add(uniqueDates[index]);
        });
    });
    return loggedDatesByUid;
}

/**
 * 시간대를 저장한 회원(해외 회원)만. 나머지 회원은 모두 한국 시간이다.
 * 필드가 있는 문서만 돌려주는 단일 필드 조건이라 새 색인이 필요 없다.
 */
async function getMembersWithTimeZone() {
    const snapshot = await db.collection("users")
        .where("timeZone", ">", "")
        .select("timeZone", "timeZoneChangedAt")
        .get();
    return new Map(snapshot.docs.map((docSnap) => [docSnap.id, docSnap.data() || {}]));
}

/** 회원마다 다른 날짜로 중복 방지 장부를 잡는다. todayByUid 에 없는 회원은 한국 오늘. */
async function reserveNotificationDeliveriesByMemberDate(targets = [], todayByUid = new Map(), kind = "habit-reminder") {
    const fallbackToday = getTodayKST();
    const targetsByDate = new Map();
    (targets || []).forEach((target) => {
        const date = todayByUid.get(target?.uid) || fallbackToday;
        if (!targetsByDate.has(date)) targetsByDate.set(date, []);
        targetsByDate.get(date).push(target);
    });
    const reserved = [];
    for (const [dateStr, dateTargets] of targetsByDate) {
        reserved.push(...await reserveNotificationDeliveries(dateTargets, { dateStr, kind }));
    }
    return reserved;
}

/** 회원이 최근 28일 안에 마지막으로 기록한 날. 없으면 "". 읽지 못하면 오늘 — 모를 때는 줄이지 않는다. */
async function getLastRecordedDate(uid, today) {
    try {
        const snapshot = await db.collection("daily_logs")
            .where("userId", "==", uid)
            .where("date", ">=", addDaysToDateString(today, -ROUTINE_REMINDER_LAST_DAY))
            .orderBy("date", "desc")
            .select("date", "awardedPoints", "awarded")
            .get();
        const latest = snapshot.docs.map((docSnap) => docSnap.data() || {}).find(isActiveLog);
        return latest?.date || "";
    } catch (error) {
        console.warn(`[routineReminder] 마지막 기록 조회 실패 (${uid}):`, error?.message || error);
        return today;
    }
}

/**
 * 매일 가는 알림에서 오래 앱을 열지 않은 회원을 뺀다(shouldSendRoutineReminder).
 * 앱을 연 날은 기기 문서의 updatedAt 이다 — 앱을 열 때마다 다시 적힌다(auth.js registerFCMToken).
 * settings.lastAppOpenDate 는 플레이 앱에서만 적혀 웹 회원이 빠지므로 쓰지 않는다.
 * 알림 연결이 실패해 그 날짜가 멈춘 회원이 있어(12월 72명 중 2명), 빼기 전에 마지막 기록을 한 번 더 본다.
 * 장부를 잡기 전에 불러야 한다. 나중에 거르면 보내지 않은 회원이 보낸 것으로 남는다.
 */
async function dropQuietMembers(targets = [], { todayByUid = new Map(), memberByUid = new Map(), label = "" } = {}) {
    const decisions = await Promise.all((targets || []).map(async (target) => {
        const member = memberByUid.get(target.uid) || {};
        const today = todayByUid.get(target.uid) || getMemberToday(member);
        const seenDate = target.lastSeenMs > 0 ? getDateStringInZone(target.lastSeenMs, getMemberTimeZone(member)) : "";
        if (shouldSendRoutineReminder(seenDate, today)) return true;
        const recordedDate = await getLastRecordedDate(target.uid, today);
        return recordedDate > seenDate && shouldSendRoutineReminder(recordedDate, today);
    }));
    const kept = (targets || []).filter((_, index) => decisions[index]);
    if (kept.length < decisions.length) {
        console.log(`[routineReminder] ${label}: 오래 열지 않은 ${decisions.length - kept.length}명 쉼 / ${decisions.length}명 중`);
    }
    return kept;
}

async function reserveNotificationDeliveries(targets = [], {
    dateStr = getTodayKST(),
    kind = "habit-reminder",
} = {}) {
    const uniqueUserIds = [...new Set((targets || []).map((target) => target?.uid).filter(Boolean))];
    const decisions = await Promise.all(uniqueUserIds.map(async (uid) => {
        const ledgerId = buildNotificationLedgerId(uid, dateStr, kind);
        const ledgerRef = db.doc(`notification_delivery_ledger/${ledgerId}`);
        try {
            return await db.runTransaction(async (tx) => {
                const snapshot = await tx.get(ledgerRef);
                if (snapshot.exists) return false;
                tx.create(ledgerRef, {
                    userId: uid,
                    date: dateStr,
                    kind,
                    status: "reserved",
                    reservedAt: FieldValue.serverTimestamp(),
                });
                return true;
            });
        } catch (error) {
            console.warn(`notification ledger reservation skipped (${kind}/${uid}):`, error.message);
            return false;
        }
    }));
    const reservedUserIds = new Set(uniqueUserIds.filter((_, index) => decisions[index] === true));
    return (targets || []).filter((target) => reservedUserIds.has(target?.uid));
}

// 습관 알림을 켠 회원 전부. 시각 비교는 회원 시간대로 하므로(selectHabitReminderRecipients)
// 시간대 필드도 함께 읽는다.
async function getReminderEnabledUsers() {
    const snapshot = await db.collection("users")
        .where("settings.reminderPreference.enabled", "==", true)
        .select("settings", "timeZone", "timeZoneChangedAt")
        .get();
    return snapshot.docs.map((docSnapshot) => ({ uid: docSnapshot.id, data: docSnapshot.data() || {} }));
}

function buildFirstRecordReminderPayload(locale) {
    const target = getReminderTarget("diet");
    const url = buildLocalizedAppPath(locale, target.tab, { focus: target.focus, source: "first-record-reminder" });
    const english = normalizeLocale(locale) === "en";
    return {
        title: english ? "Time for your first log 📸" : "약속한 시간이에요 📸",
        body: english
            ? "One photo of the food or coffee in front of you is enough. Your 200P first-log gift is waiting."
            : "지금 앞에 있는 음식이나 커피, 한 장이면 첫 기록이에요. 첫 기록 선물 200P도 들어와요.",
        tag: "first-record-reminder",
        url,
        actions: buildNotificationActions([
            { action: "record-now", title: english ? "Take a photo" : "지금 찍기", url }
        ]),
    };
}

/**
 * 가입할 때 「나중에 할게요」를 누르고 시각을 고른 회원을 부른다(settings.firstRecordReminder, 2026-12-11).
 * 고른 날부터 사흘, 하루 한 번, 첫 기록이 없을 때만. 기록했거나 사흘이 지나면 꺼서 다음부터 읽지 않는다.
 */
async function sendFirstRecordReminders(now = Date.now()) {
    const snapshot = await db.collection("users")
        .where("settings.firstRecordReminder.active", "==", true)
        .select("settings.firstRecordReminder", "timeZone", "timeZoneChangedAt")
        .get();
    const { due, expired } = selectFirstRecordReminders(
        snapshot.docs.map((docSnap) => ({ uid: docSnap.id, data: docSnap.data() || {} })),
        { now }
    );
    // 가입한 지 며칠 안 된 분들이라 기록 문서가 몇 개 없다.
    const recorded = await Promise.all(due.map(async ({ uid }) => {
        const logs = await db.collection("daily_logs").where("userId", "==", uid)
            .select("awardedPoints", "awarded").limit(10).get();
        return logs.docs.some((docSnap) => isActiveLog(docSnap.data()));
    }));
    const waiting = due.filter((_, index) => !recorded[index]);
    const finished = [...expired, ...due.filter((_, index) => recorded[index]).map(({ uid }) => uid)];
    await Promise.all(finished.map((uid) => db.doc(`users/${uid}`)
        .update({ "settings.firstRecordReminder.active": false })
        .catch((error) => console.warn(`[firstRecordReminder] 끄기 실패 (${uid}):`, error?.message || error))));

    let targets = await collectPushTargetsForUsers(waiting.map(({ uid }) => uid));
    targets = await reserveNotificationDeliveriesByMemberDate(
        targets, new Map(waiting.map(({ uid, today }) => [uid, today])), "first-record-reminder"
    );
    if (targets.length > 0) await sendLocalizedMulticast(targets, buildFirstRecordReminderPayload);
    console.log(`[firstRecordReminder] 켜 둔 분 ${snapshot.size} / 지금 ${due.length} / 보냄 ${targets.length} / 끔 ${finished.length}`);
}

function buildPersonalizedReminderPayload(locale, category) {
    const target = getReminderTarget(category);
    const url = buildLocalizedAppPath(locale, target.tab, { focus: target.focus, source: "habit-reminder" });
    const english = normalizeLocale(locale) === "en";
    const copy = {
        diet: english
            ? ["Ready for today’s meal record?", "One food photo is enough to keep the habit going."]
            : ["오늘 식단을 기록할 시간이에요", "음식 사진 한 장이면 건강 습관을 이어갈 수 있어요."],
        exercise: english
            ? ["Ready for today’s movement record?", "Add your steps or one workout photo to keep going."]
            : ["오늘 움직임을 기록할 시간이에요", "걸음수나 운동 사진 하나로 흐름을 이어가세요."],
        sleep: english
            ? ["Ready for today’s mind record?", "A sleep capture or five-minute meditation is enough."]
            : ["오늘 마음을 돌볼 시간이에요", "수면 캡처나 5분 명상 하나면 충분해요."],
    }[category] || null;
    return {
        title: copy?.[0] || (english ? "Ready for today’s record?" : "오늘 기록할 시간이에요"),
        body: copy?.[1] || (english ? "A small record keeps the habit going." : "작은 기록 하나로 습관을 이어가세요."),
        tag: "habit-reminder",
        url,
        actions: buildNotificationActions([
            { action: "record-now", title: english ? "Record now" : "지금 기록", url }
        ]),
    };
}

const DIET_PROGRAM_METHOD_IDS = Object.freeze({
    NONE: "none",
    INTERMITTENT_FASTING: "intermittent_fasting"
});

function normalizeDietProgramPreference(userData = {}) {
    const rawDietPreference = userData?.programPreferences?.diet || {};
    const methodId = typeof rawDietPreference.methodId === "string"
        ? rawDietPreference.methodId.trim()
        : "";
    const normalizedMethodId = methodId || DIET_PROGRAM_METHOD_IDS.NONE;
    return {
        methodId: normalizedMethodId,
        remindersEnabled: rawDietPreference.remindersEnabled === true,
        fastingPreset: typeof rawDietPreference.fastingPreset === "string"
            ? rawDietPreference.fastingPreset.trim()
            : ""
    };
}

function isLoggedDietSlot(dailyLog = {}, slot = "") {
    const url = dailyLog?.diet?.[`${slot}Url`];
    return typeof url === "string" && url.trim().length > 0;
}

async function getDailyLogMapForUsers(userIds = [], dateStr = "") {
    const uniqueUserIds = [...new Set((userIds || []).filter(Boolean))];
    if (uniqueUserIds.length === 0 || !dateStr) return new Map();

    const refs = uniqueUserIds.map((uid) => db.doc(`daily_logs/${uid}_${dateStr}`));
    const snaps = await db.getAll(...refs);
    const logMap = new Map();
    snaps.forEach((snap, index) => {
        logMap.set(uniqueUserIds[index], snap.exists ? (snap.data() || {}) : {});
    });
    return logMap;
}

// 알림을 켠 모든 방법 사용자를 한 번에 가져온다(창 계산은 사용자별로 한다).
async function getDietReminderEligibleUsers() {
    const usersSnap = await db.collection("users")
        .where("programPreferences.diet.remindersEnabled", "==", true)
        .select("programPreferences", "timeZone", "timeZoneChangedAt")
        .get();

    return usersSnap.docs
        .map((snap) => {
            const data = snap.data() || {};
            return {
                uid: snap.id,
                preference: normalizeDietProgramPreference(data),
                member: { timeZone: data.timeZone, timeZoneChangedAt: data.timeZoneChangedAt },
            };
        })
        .filter(({ preference }) => preference.remindersEnabled
            && preference.methodId !== DIET_PROGRAM_METHOD_IDS.NONE);
}

async function sendDietProgramReminder({
    userIds = [],
    todayByUid = new Map(),
    memberByUid = new Map(),
    slot = "",
    title = "",
    titleEn = "",
    body = "",
    bodyEn = "",
    tag = "diet-program",
    focus = "upload"
} = {}) {
    const fallbackToday = getTodayKST();
    const eligibleUserIds = [...new Set((userIds || []).filter(Boolean))];
    if (eligibleUserIds.length === 0) {
        console.log(`${tag}: no eligible users`);
        return 0;
    }

    // 회원마다 오늘이 다르다(시간대). 같은 오늘끼리 그날 기록을 읽는다.
    const userIdsByToday = new Map();
    eligibleUserIds.forEach((uid) => {
        const today = todayByUid.get(uid) || fallbackToday;
        if (!userIdsByToday.has(today)) userIdsByToday.set(today, []);
        userIdsByToday.get(today).push(uid);
    });
    const targetUserIds = [];
    for (const [today, uids] of userIdsByToday) {
        const logMap = await getDailyLogMapForUsers(uids, today);
        uids.forEach((uid) => {
            if (!slot || !isLoggedDietSlot(logMap.get(uid), slot)) targetUserIds.push(uid);
        });
    }

    if (targetUserIds.length === 0) {
        console.log(`${tag}: no remaining users after slot filter`);
        return 0;
    }

    let targets = await collectPushTargetsForUsers(targetUserIds);
    if (targets.length === 0) {
        console.log(`${tag}: no push targets`);
        return 0;
    }

    targets = await dropQuietMembers(targets, { todayByUid, memberByUid, label: tag });
    targets = await reserveNotificationDeliveriesByMemberDate(targets, todayByUid, `diet-program-${tag}`);
    if (targets.length === 0) {
        console.log(`${tag}: nobody left (already reserved today or quiet)`);
        return 0;
    }

    await sendLocalizedMulticast(targets, (locale) => {
        const reminderUrl = buildLocalizedAppPath(locale, "diet", { focus, source: tag });
        const en = normalizeLocale(locale) === "en";
        return {
            title: en ? (titleEn || title) : title,
            body: en ? (bodyEn || body) : body,
            tag,
            url: reminderUrl,
            actions: buildNotificationActions([
                { action: "record-now", title: en ? "Record now" : "지금 기록", url: reminderUrl }
            ])
        };
    });
    console.log(`${tag}: ${targets.length} targets`);
    return targets.length;
}

/**
 * FCM 일괄 발송 (500개 청크 분할)
 * 유효하지 않은 토큰은 Firestore에서 자동 삭제
 */
async function sendMulticast(targets, payload) {
    if (!Array.isArray(targets) || targets.length === 0) return;
    const {
        title = "",
        body = "",
        tag = "general",
        url = "/",
        icon = APP_ICON_URL,
        actions = [],
        requireInteraction = false,
        badgeCount = null
    } = payload || {};
    const normalizedActions = buildNotificationActions(actions);
    const actionUrls = normalizedActions.reduce((acc, action) => {
        if (action.url) acc[action.action] = action.url;
        return acc;
    }, {});
    const CHUNK = 500;
    for (let i = 0; i < targets.length; i += CHUNK) {
        const chunkTargets = targets.slice(i, i + CHUNK);
        const chunkTokens = chunkTargets.map((target) => target.token);
        const res = await admin.messaging().sendEachForMulticast({
            tokens: chunkTokens,
            data: {
                title,
                body,
                tag,
                url,
                icon,
                actions: JSON.stringify(normalizedActions.map(({ action, title }) => ({ action, title }))),
                actionUrls: JSON.stringify(actionUrls),
                requireInteraction: requireInteraction ? "true" : "false",
                badgeCount: badgeCount == null ? "" : String(badgeCount)
            },
            webpush: {
                fcmOptions: {
                    link: url.startsWith("http") ? url : `${APP_BASE_URL}${url}`
                }
            }
        });
        // 유효하지 않은 토큰 정리
        const deletes = [];
        res.responses.forEach((r, idx) => {
            if (!r.success && r.error?.code === 'messaging/registration-token-not-registered') {
                const target = chunkTargets[idx];
                (target?.tokenDocRefs || []).forEach((ref) => {
                    deletes.push(ref.delete());
                });
                (target?.legacyUserRefs || []).forEach((ref) => {
                    deletes.push(ref.set({ fcmToken: FieldValue.delete() }, { merge: true }));
                });
            }
        });
        if (deletes.length) await Promise.allSettled(deletes);
        console.log(`FCM chunk ${i / CHUNK + 1}: ${res.successCount} 성공, ${res.failureCount} 실패`);
    }
}

/**
 * 매일 저녁 8시 KST (UTC 11:00) — 오늘 기록 없는 유저에게 알림
 */
exports.sendReEngagementEmailsV2 = onCall(
    {
        secrets: [GMAIL_USER, GMAIL_APP_PASSWORD],
        region: "asia-northeast3",
        maxInstances: 1,
        // 한 통씩 보내므로 사람 수만큼 시간이 든다. 한 통에 3~5초(메일 + 기록
        // 두 번)라, 300초로는 66명(91~180일 구간)을 끝내지 못하고 중간에 잘린다.
        // 잘리면 절반만 받고 나머지는 아무 표시 없이 사라진다.
        timeoutSeconds: 540,
        invoker: "public"
    },
    async (request) => {
        await assertAdminRequest(request);

        const { days, preview, minGapDays = null, maxGapDays = null, template: templateName = "" } = request.data || {};
        // 2026-09-30: 오래 쉰 분께는 "보고 싶어요" 대신 그동안 달라진 것을 적은 편지를
        // 보낸다(functions/reengagement-email.js). 구간을 준 캠페인에서만 쓴다.
        const useNewsLetter = templateName === "news";
        if (![3, 7].includes(days)) {
            throw new HttpsError("invalid-argument", "days는 3 또는 7이어야 합니다.");
        }

        // 공백 구간을 지정할 수 있다.
        //
        // 2026-09-23: 이 함수는 "days 일 이상 쉰 사람 전부" 를 대상으로 삼았다.
        // days=7 로 누르면 자동 메일이 이미 맡고 있는 7~45일 구간까지 다시 받고,
        // **기록이 한 번도 없는 449명까지 들어온다**(아래 lastDate 없음 분기).
        // 회원 623명 중 600명 가까이에게 "돌아와 주세요" 가 나갈 수 있었다.
        //
        // 오래 쉰 분들께 보내는 캠페인은 구간을 좁혀서 한 번만 보내는 일이다.
        // 그래서 범위를 받는다. 주지 않으면 예전처럼 동작한다.
        const hasRange = Number.isFinite(minGapDays);
        if (hasRange && Number.isFinite(maxGapDays) && maxGapDays < minGapDays) {
            throw new HttpsError("invalid-argument", "maxGapDays는 minGapDays보다 커야 합니다.");
        }

        const now = new Date();
        const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
        const cutoffDate = new Date(kst);
        cutoffDate.setDate(cutoffDate.getDate() - days);
        const cutoffStr = cutoffDate.toISOString().slice(0, 10);

        const todayKstStr = kst.toISOString().slice(0, 10);
        const usersSnap = await db.collection("users").get();
        const allUids = usersSnap.docs.map((docSnap) => docSnap.id);

        const inactiveUids = [];
        await Promise.all(allUids.map(async (uid) => {
            const logSnap = await db.collection("daily_logs")
                .where("userId", "==", uid)
                .orderBy("date", "desc")
                .limit(1)
                .get();

            const lastDate = logSnap.empty ? null : logSnap.docs[0].data().date;

            // 기록이 한 번도 없는 사람은 "돌아올" 자리가 없다. 재참여 메일이 아니라
            // 가입 안내가 필요한 분들이고, 623명 중 449명이 여기 해당한다.
            if (!lastDate) return;

            if (hasRange) {
                const gap = daysBetweenDateStrings(lastDate, todayKstStr);
                if (!Number.isFinite(gap)) return;
                if (gap < minGapDays) return;
                if (Number.isFinite(maxGapDays) && gap > maxGapDays) return;
                inactiveUids.push({ uid, lastDate });
                return;
            }

            if (lastDate < cutoffStr) {
                // 마지막 기록일을 버리지 않는다. 이 경로는 오래 쉰 분들께 보내는
                // 캠페인에 쓰이는데, 공백을 모르면 60일 쉰 분께 "최근 7일간" 이라고
                // 적게 된다. 문구는 tier 가 아니라 실제 공백이 말해야 한다.
                inactiveUids.push({ uid, lastDate });
            }
        }));

        const userDocMap = new Map(usersSnap.docs.map((docSnap) => [docSnap.id, docSnap.data() || {}]));
        const targets = [];
        await Promise.all(inactiveUids.map(async ({ uid, lastDate }) => {
            try {
                const userData = userDocMap.get(uid) || {};
                const gapDays = lastDate ? daysBetweenDateStrings(lastDate, todayKstStr) : null;
                const name = userData.customDisplayName || userData.displayName || "회원";
                const locale = normalizeLocale(userData.locale);
                let email = String(userData.email || "").trim();
                if (!email) {
                    try {
                        const authUser = await admin.auth().getUser(uid);
                        email = String(authUser.email || "").trim();
                    } catch (_) {}
                }

                if (email) {
                    targets.push({ uid, name, email, locale, gapDays });
                }
            } catch (_) {}
        }));

        if (preview) {
            return {
                count: targets.length,
                targets: targets.map((target) => ({
                    name: target.name, email: target.email, locale: target.locale, gapDays: target.gapDays,
                })),
            };
        }

        const nodemailer = require("nodemailer");
        const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: {
                user: GMAIL_USER.value(),
                pass: GMAIL_APP_PASSWORD.value(),
            }
        });

        // 2026-09-23: 47명 캠페인을 눌렀더니 22통만 나갔다. 실패한 25명의 공백
        // 분포가 성공한 쪽과 똑같이 46~89일에 고르게 퍼져 있었다 — 조건이 아니라
        // **한꺼번에 던진 것**이 원인이다. Promise.allSettled 로 47개를 동시에
        // 열면 Gmail 이 연결을 끊는다. 자동 발송 경로는 for 루프로 한 통씩 보내서
        // 이 문제가 없었고, 수동 경로만 병렬이었다.
        //
        // 한 통씩, 사이를 조금 띄우고 보낸다. 47통이면 1분이 안 걸리고
        // timeoutSeconds 는 300 이다.
        async function sendOneReEngagementMail(target, days, todayStamp) {
            const appBaseUrl = target.locale === "en" ? `${APP_BASE_URL}/en` : APP_BASE_URL;
            const campaign = useNewsLetter ? `comeback_${minGapDays}_${maxGapDays ?? "plus"}` : "";
            const template = useNewsLetter
                ? buildComebackNewsEmailTemplate({
                    gapDays: target.gapDays,
                    name: target.name,
                    appBaseUrl,
                    locale: target.locale,
                    campaign,
                })
                : buildReEngagementEmailTemplate({
                    days,
                    gapDays: target.gapDays,
                    name: target.name,
                    appBaseUrl,
                    appIconUrl: APP_ICON_URL,
                    locale: target.locale,
                });
            const sentAtIso = new Date().toISOString();
            const emailLogRef = db.collection("emailLogs").doc(target.uid);
            const emailLogSnap = await emailLogRef.get();
            const existingLog = emailLogSnap.exists ? (emailLogSnap.data() || {}) : {};
            const existingHistory = Array.isArray(existingLog.reEngagementHistory)
                ? existingLog.reEngagementHistory
                : [];

            // 오늘 이미 받은 분께 또 보내지 않는다.
            //
            // 이게 있어야 실패한 사람만 골라 다시 보낼 수 있다. 없으면 재시도가
            // 이미 받은 분께 같은 메일을 한 통 더 보내는 일이 된다.
            const gotItToday = existingHistory.some((entry) => (
                String(entry?.sentAt || "").slice(0, 10) === todayStamp
            ));
            if (gotItToday) {
                console.log(`[sendReEngagementEmailsV2] skip (already today): ${target.email}`);
                return;
            }

            const historyEntry = {
                days,
                // 며칠째에 보냈는지. tier 숫자로는 알 수 없다 — 시점을 옮겨도
                // tier 는 그대로이기 때문이다. 효과를 시점별로 재려면 이 값이 필요하다.
                gapDays: target.gapDays,
                trigger: "manual",
                ...(campaign ? { campaign } : {}),
                sentAt: sentAtIso,
                recipientEmail: target.email,
                locale: target.locale,
                method: template.method,
                subject: template.subject,
                summary: template.summary,
                html: template.html,
            };

            // 편지는 만든 사람 이름으로 보낸다. 받은편지함에서 먼저 보이는 것이 이 이름이다.
            const senderName = useNewsLetter
                ? (target.locale === "en" ? "Seokjae Choi (Habit School)" : "최석재 (해빛스쿨)")
                : (target.locale === "en" ? "Habit School" : "해빛스쿨");
            const outcome = await sendGuardedMemberEmail({
                db, transporter, uid: target.uid, locale: target.locale,
                kind: campaign || `reEngagementManual_day${days}`,
                appBaseUrl: APP_BASE_URL,
                todayKst: todayStamp,
                mail: {
                    from: `"${senderName}" <${GMAIL_USER.value()}>`,
                    to: target.email,
                    subject: template.subject,
                    html: template.html,
                },
            });
            if (!outcome.sent) {
                console.log(`[sendReEngagementEmailsV2] skip (${outcome.reason}): ${target.email}`);
                return outcome;
            }

            await emailLogRef.set({
                lastSentAt: FieldValue.serverTimestamp(),
                lastSentDays: days,
                sentCount: FieldValue.increment(1),
                lastSentRecipient: target.email,
                lastSentMethod: template.method,
                lastSentSubject: template.subject,
                lastSentSummary: template.summary,
                lastSentHtml: template.html,
                reEngagementByDays: {
                    [`day${days}`]: historyEntry,
                },
                reEngagementHistory: [historyEntry, ...existingHistory].slice(0, 12),
            }, { merge: true });

            console.log(`[sendReEngagementEmailsV2] ${target.email} (${target.name}) days=${days}`);
            return outcome;
        }

        const sendResults = [];
        const todayStamp = todayKstStr;
        for (const target of targets) {
            try {
                const outcome = await sendOneReEngagementMail(target, days, todayStamp);
                sendResults.push({ status: "fulfilled", value: outcome });
            } catch (error) {
                sendResults.push({ status: "rejected", reason: error });
            }
            // 연속으로 열지 않는다. 이게 없으면 뒤쪽이 통째로 거절당한다.
            await new Promise((resolve) => setTimeout(resolve, REENGAGEMENT_SEND_GAP_MS));
        }


        // 오늘 이미 받았거나(값 없음), 관문에서 막힌 분은 보낸 수에 넣지 않는다.
        const sentCount = sendResults.filter((result) => result.status === "fulfilled" && result.value?.sent).length;
        const guardSkipped = sendResults.filter((result) => result.status === "fulfilled" && result.value && !result.value.sent).length;
        const errors = sendResults
            .map((result, index) => result.status === "rejected"
                ? { email: targets[index].email, error: result.reason?.message }
                : null)
            .filter(Boolean);

        sendResults.forEach((result, index) => {
            if (result.status === "rejected") {
                console.error(`[sendReEngagementEmailsV2] failed: ${targets[index].email}`, result.reason?.message);
            }
        });

        return {
            sentCount,
            guardSkipped,
            totalTargets: targets.length,
            errors,
        };
    }
);


// ── 첫 기록 안내 (관리자 수동, 2026-09-30) ──────────────────────────────────
//
// 9/19~9/26 가입자 15명 중 기록을 남긴 분이 0명이었다. 재참여 메일은 "마지막
// 기록일" 로 대상을 고르므로 기록이 한 번도 없는 분은 어디에도 걸리지 않았다.
// 최근 가입했는데 기록이 없는 분께 한 번만 보낸다(emailLogs.firstRecordNudge).
// 가입 직후 하루는 스스로 시작할 시간으로 두고, 오래된 가입자(수백 명)는 넣지 않는다.
const FIRST_RECORD_NUDGE_MIN_DAYS = 1;
const FIRST_RECORD_NUDGE_MAX_DAYS = 30;
// 자동 발송은 가입 다음 날 아침에 간다 — 어제(KST) 이전에 가입하고 아직 기록이 없는 분.
// 2026-11-11: 이틀째에 보내던 때는 26명 중 1명이 기록했다. 기록이 끊긴 분께 가는 안내도
// 이틀째 56%, 7일째 23% 로, 늦을수록 안 돌아온다. 그래서 하루를 당긴다.
// (24시간이 아니라 날짜로 자른다. 24시간이면 오후 가입자는 사흘째 아침에야 받는다.)
// 하루에 이보다 많이 가면 무언가 잘못 고른 것이다. 나머지는 다음 날로 미룬다.
const FIRST_RECORD_NUDGE_MAX_PER_RUN = 40;

function startOfTodayKstMs() {
    return Date.parse(`${getCurrentKstDateString()}T00:00:00+09:00`);
}

async function collectFirstRecordNudgeTargets({ minDays = FIRST_RECORD_NUDGE_MIN_DAYS, signedUpBeforeMs = null } = {}) {
    const nowMs = Date.now();
    const oldestMs = nowMs - FIRST_RECORD_NUDGE_MAX_DAYS * 86400000;
    const newestMs = Number.isFinite(signedUpBeforeMs) ? signedUpBeforeMs : nowMs - minDays * 86400000;
    const usersSnap = await db.collection("users")
        .where("createdAt", ">=", new Date(oldestMs))
        .get();

    const targets = [];
    const skipped = { tooNew: 0, hasRecord: 0, noEmail: 0, alreadySent: 0 };
    for (const docSnap of usersSnap.docs) {
        const uid = docSnap.id;
        const userData = docSnap.data() || {};
        const createdMs = userData.createdAt?.toMillis?.() ?? NaN;
        if (!Number.isFinite(createdMs) || createdMs > newestMs) {
            skipped.tooNew += 1;
            continue;
        }
        const logSnap = await db.collection("daily_logs").where("userId", "==", uid).limit(1).get();
        if (!logSnap.empty) {
            skipped.hasRecord += 1;
            continue;
        }
        const logDoc = await db.collection("emailLogs").doc(uid).get();
        if (logDoc.exists && logDoc.data()?.firstRecordNudge?.sentAt) {
            skipped.alreadySent += 1;
            continue;
        }
        let email = String(userData.email || "").trim();
        if (!email) {
            try {
                email = String((await admin.auth().getUser(uid)).email || "").trim();
            } catch (_) {}
        }
        if (!email) {
            skipped.noEmail += 1;
            continue;
        }
        targets.push({
            uid,
            email,
            name: userData.customDisplayName || userData.displayName || "회원",
            locale: normalizeLocale(userData.locale),
            welcomeBonusGiven: userData.welcomeBonusGiven === true,
            signupDate: new Date(createdMs + 9 * 3600000).toISOString().slice(0, 10),
        });
    }
    targets.sort((a, b) => (a.signupDate < b.signupDate ? -1 : 1));
    return { targets, skipped };
}

async function sendFirstRecordNudgeMails(targets, trigger = "manual") {
    const nodemailer = require("nodemailer");
    const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: { user: GMAIL_USER.value(), pass: GMAIL_APP_PASSWORD.value() },
    });

    let sentCount = 0;
    let guardSkipped = 0;
    const errors = [];
    for (const target of targets) {
        try {
            const template = buildFirstRecordEmailTemplate({
                name: target.name,
                welcomeBonusGiven: target.welcomeBonusGiven,
                appBaseUrl: target.locale === "en" ? `${APP_BASE_URL}/en` : APP_BASE_URL,
                locale: target.locale,
            });
            const outcome = await sendGuardedMemberEmail({
                db, transporter, uid: target.uid, locale: target.locale, kind: "firstRecordNudge",
                appBaseUrl: APP_BASE_URL,
                mail: {
                    from: `"${target.locale === "en" ? "Seokjae Choi (Habit School)" : "최석재 (해빛스쿨)"}" <${GMAIL_USER.value()}>`,
                    to: target.email,
                    subject: template.subject,
                    html: template.html,
                },
            });
            if (!outcome.sent) {
                guardSkipped += 1;
                continue;
            }
            await db.collection("emailLogs").doc(target.uid).set({
                firstRecordNudge: {
                    sentAt: new Date().toISOString(),
                    recipientEmail: target.email,
                    locale: target.locale,
                    welcomeBonusGiven: target.welcomeBonusGiven,
                    subject: template.subject,
                    summary: template.summary,
                    trigger,
                },
                lastSentAt: FieldValue.serverTimestamp(),
                sentCount: FieldValue.increment(1),
            }, { merge: true });
            sentCount += 1;
            console.log(`[firstRecordNudge:${trigger}] ${target.email}`);
        } catch (error) {
            errors.push({ email: target.email, error: error?.message || String(error) });
            console.error(`[firstRecordNudge:${trigger}] failed: ${target.email}`, error?.message || error);
        }
        // 한꺼번에 보내면 Gmail 이 연결을 끊는다(9/23 복귀 캠페인).
        await new Promise((resolve) => setTimeout(resolve, REENGAGEMENT_SEND_GAP_MS));
    }
    return { sentCount, guardSkipped, totalTargets: targets.length, errors };
}

exports.sendFirstRecordNudge = onCall(
    {
        secrets: [GMAIL_USER, GMAIL_APP_PASSWORD],
        region: "asia-northeast3",
        maxInstances: 1,
        timeoutSeconds: 540,
        invoker: "public"
    },
    async (request) => {
        await assertAdminRequest(request);
        const preview = request.data?.preview !== false;
        const { targets, skipped } = await collectFirstRecordNudgeTargets();

        if (preview) {
            return {
                count: targets.length,
                skipped,
                targets: targets.map(({ name, email, locale, welcomeBonusGiven, signupDate }) => ({
                    name, email, locale, welcomeBonusGiven, signupDate,
                })),
            };
        }
        return sendFirstRecordNudgeMails(targets, "manual");
    }
);

// 매일 아침 — 가입 다음 날이 됐는데 아직 기록이 없는 분께 한 번 (2026-09-30 사용자 승인,
// 2026-11-11 이틀째 → 다음 날).
// 수동 버튼과 같은 대상·같은 편지·같은 "한 번만" 표식을 쓴다.
exports.sendFirstRecordNudgeScheduled = onSchedule(
    {
        schedule: "30 10 * * *",
        timeZone: "Asia/Seoul",
        region: "asia-northeast3",
        secrets: [GMAIL_USER, GMAIL_APP_PASSWORD],
        maxInstances: 1,
        timeoutSeconds: 540,
    },
    async () => {
        const { targets, skipped } = await collectFirstRecordNudgeTargets({
            signedUpBeforeMs: startOfTodayKstMs(),
        });
        const batch = targets.slice(0, FIRST_RECORD_NUDGE_MAX_PER_RUN);
        const result = await sendFirstRecordNudgeMails(batch, "scheduled");
        console.log("[firstRecordNudgeScheduled]", JSON.stringify({
            ...skipped,
            candidates: targets.length,
            deferred: targets.length - batch.length,
            sent: result.sentCount,
            guardSkipped: result.guardSkipped,
            failed: result.errors.length,
        }));
    }
);

// ── 오래 쉰 단골께 개인 편지 (관리자 수동, 2026-11-11) ─────────────────────────
//
// 마지막 기록이 45일 넘게 지났고 기록한 날이 10일 이상인 분께, 그분 기록으로 시작하는
// 편지를 한 번 보낸다(reengagement-email.js buildDormantWinbackEmailTemplate).
// 자동으로 돌지 않는다. 기본은 미리보기이고, preview:false 를 줘야 나간다.
// 보낸 기록은 emailLogs 의 reEngagementHistory 에 trigger = 캠페인 이름으로 남긴다 —
// 14일 안에 돌아왔는지는 이 sentAt 과 daily_logs 를 맞춰 센다.
// 링크의 utm_medium=winback&utm_campaign=dormant_personal_v1 은 GA 에서 들어온 수를 센다.
function buildWinbackLink(locale) {
    // 대시보드의 소모임 카드를 바로 강조한다(친구 챌린지 알림이 쓰는 주소와 같다).
    return `${APP_BASE_URL}${buildLocalizedAppPath(locale, "dashboard", {
        panel: "challenge",
        utm_source: "email",
        utm_medium: "winback",
        utm_campaign: WINBACK_CAMPAIGN,
    })}`;
}

function alreadyGotWinback(emailLog = {}) {
    if (emailLog?.winbackLetters?.[WINBACK_CAMPAIGN]?.sentAt) return true;
    const history = Array.isArray(emailLog?.reEngagementHistory) ? emailLog.reEngagementHistory : [];
    return history.some((entry) => entry?.campaign === WINBACK_CAMPAIGN || entry?.trigger === WINBACK_CAMPAIGN);
}

async function collectDormantWinbackTargets({ todayStr }) {
    // shiftDateString 은 빼는 쪽이다(오늘 - 45일). 이날 이후 기록이 있으면 공백이 45일 이하다.
    const cutoffStr = shiftDateString(todayStr, WINBACK_MIN_GAP_DAYS);
    const [usersSnap, recentLogsSnap, adminSnap, exclusionSnap] = await Promise.all([
        db.collection("users").select("lastLogDate", "comebackBonusDate", "coins", "email", "customDisplayName", "displayName", "locale").get(),
        // 최근 45일 안에 기록한 분은 한 번에 빼 둔다 — 회원마다 질의하지 않게.
        db.collection("daily_logs").where("date", ">=", cutoffStr).select("userId").get(),
        db.collection("admins").select().get(),
        db.collection("stats_exclusions").select().get(),
    ]);
    const recentUids = new Set(recentLogsSnap.docs.map((docSnap) => docSnap.get("userId")));
    const adminUids = new Set(adminSnap.docs.map((docSnap) => docSnap.id));
    const excludedUids = new Set(exclusionSnap.docs.map((docSnap) => docSnap.id));

    const targets = [];
    const skipped = { recent: 0, fewDays: 0, staff: 0, noEmail: 0, pendingDeletion: 0, alreadySent: 0 };
    for (const docSnap of usersSnap.docs) {
        const uid = docSnap.id;
        const userData = docSnap.data() || {};
        // lastLogDate 는 포인트를 받은 기록만 민다. 체중만 적은 날은 반영되지 않아 실제보다
        // 이를 수 있으므로(2026-11-11 운영 3명) 거르는 데만 쓰고, 공백은 아래 daily_logs 로 다시 잰다.
        if (!userData.lastLogDate || userData.lastLogDate >= cutoffStr || recentUids.has(uid)) continue;
        if (adminUids.has(uid) || excludedUids.has(uid)) {
            skipped.staff += 1;
            continue;
        }
        const logsSnap = await db.collection("daily_logs")
            .where("userId", "==", uid)
            .select("date", "awardedPoints", "metrics.weight", "metrics.glucose", "metrics.bpSystolic", "metrics.bpDiastolic")
            .get();
        const history = summarizeWinbackHistory(logsSnap.docs.map((logSnap) => logSnap.data() || {}), todayStr);
        const decision = decideWinbackTarget(history);
        if (!decision.eligible) {
            if (decision.reason === "recent") skipped.recent += 1;
            else skipped.fewDays += 1;
            continue;
        }

        let email = String(userData.email || "").trim();
        let authUser = null;
        try {
            authUser = await admin.auth().getUser(uid);
        } catch (_) {}
        if (authUser?.customClaims?.accountDeletionPending || authUser?.disabled) {
            skipped.pendingDeletion += 1;
            continue;
        }
        if (!email) email = String(authUser?.email || "").trim();
        if (!email) {
            skipped.noEmail += 1;
            continue;
        }
        const emailLogSnap = await db.collection("emailLogs").doc(uid).get();
        if (emailLogSnap.exists && alreadyGotWinback(emailLogSnap.data())) {
            skipped.alreadySent += 1;
            continue;
        }

        const locale = normalizeLocale(userData.locale);
        const name = userData.customDisplayName || userData.displayName || "";
        const bonus = decideComebackBonus({
            // 편지는 오늘 바로 돌아오자고 한다. 오늘 기록하면 받는지로 정한다.
            logDate: todayStr,
            previousLogDate: String(userData.lastLogDate || ""),
            lastBonusDate: String(userData.comebackBonusDate || ""),
        });
        const coins = Number(userData.coins || 0) || 0;
        const updates = pickWinbackUpdates(history.lastDate);
        const template = buildDormantWinbackEmailTemplate({
            name,
            history,
            updates,
            todayStr,
            coins,
            comebackBonusPoints: bonus.earned ? bonus.points : 0,
            link: buildWinbackLink(locale),
            locale,
        });
        targets.push({ uid, name, email, locale, coins, history, updates, comebackBonus: bonus.earned ? bonus.points : 0, template });
    }
    targets.sort((a, b) => (a.history.lastDate < b.history.lastDate ? 1 : -1));
    return { targets, skipped };
}

function winbackPreviewText(html = "") {
    return String(html)
        .replace(/<li[^>]*>/g, "· ")
        .replace(/<\/(p|li)>/g, "\n")
        .replace(/<[^>]+>/g, "")
        .replace(/\n\s*\n/g, "\n")
        .split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
}

exports.sendDormantWinbackLetters = onCall(
    {
        secrets: [GMAIL_USER, GMAIL_APP_PASSWORD],
        region: "asia-northeast3",
        maxInstances: 1,
        timeoutSeconds: 540,
        invoker: "public"
    },
    async (request) => {
        await assertAdminRequest(request);
        const preview = request.data?.preview !== false;
        const todayStr = getCurrentKstDateString();
        const { targets, skipped } = await collectDormantWinbackTargets({ todayStr });

        if (preview) {
            return {
                campaign: WINBACK_CAMPAIGN,
                count: targets.length,
                skipped,
                targets: targets.map(({ name, email, locale, coins, history, updates, comebackBonus, template }) => ({
                    name,
                    email,
                    locale,
                    coins,
                    recordDays: history.recordDays,
                    firstDate: history.firstDate,
                    lastDate: history.lastDate,
                    gapDays: history.gapDays,
                    highlight: history.highlight,
                    updates: updates.map((update) => update.version),
                    comebackBonus,
                    subject: template.subject,
                    text: winbackPreviewText(template.html),
                })),
            };
        }

        const nodemailer = require("nodemailer");
        const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: { user: GMAIL_USER.value(), pass: GMAIL_APP_PASSWORD.value() },
        });
        let sentCount = 0;
        let guardSkipped = 0;
        const errors = [];
        for (const target of targets) {
            try {
                const emailLogRef = db.collection("emailLogs").doc(target.uid);
                const existingLog = (await emailLogRef.get()).data() || {};
                // 다시 눌러도 받은 분께 또 가지 않는다(실패한 분만 다시 보내는 길).
                if (alreadyGotWinback(existingLog)) continue;
                const { template } = target;
                const outcome = await sendGuardedMemberEmail({
                    db, transporter, uid: target.uid, locale: target.locale, kind: WINBACK_CAMPAIGN,
                    appBaseUrl: APP_BASE_URL,
                    todayKst: todayStr,
                    mail: {
                        from: `"${target.locale === "en" ? "Seokjae Choi (Habit School)" : "최석재 (해빛스쿨)"}" <${GMAIL_USER.value()}>`,
                        to: target.email,
                        subject: template.subject,
                        html: template.html,
                    },
                });
                if (!outcome.sent) {
                    guardSkipped += 1;
                    continue;
                }
                const historyEntry = {
                    trigger: WINBACK_CAMPAIGN,
                    campaign: WINBACK_CAMPAIGN,
                    gapDays: target.history.gapDays,
                    lastRecordDate: target.history.lastDate,
                    recordDays: target.history.recordDays,
                    highlight: target.history.highlight?.kind || null,
                    sentAt: new Date().toISOString(),
                    recipientEmail: target.email,
                    locale: target.locale,
                    method: template.method,
                    subject: template.subject,
                    summary: template.summary,
                };
                const existingHistory = Array.isArray(existingLog.reEngagementHistory) ? existingLog.reEngagementHistory : [];
                await emailLogRef.set({
                    lastSentAt: FieldValue.serverTimestamp(),
                    lastSentRecipient: target.email,
                    lastSentMethod: template.method,
                    lastSentSubject: template.subject,
                    lastSentSummary: template.summary,
                    sentCount: FieldValue.increment(1),
                    winbackLetters: { [WINBACK_CAMPAIGN]: historyEntry },
                    reEngagementHistory: [historyEntry, ...existingHistory].slice(0, 12),
                }, { merge: true });
                sentCount += 1;
                console.log(`[${WINBACK_CAMPAIGN}] ${target.email}`);
            } catch (error) {
                errors.push({ email: target.email, error: error?.message || String(error) });
                console.error(`[${WINBACK_CAMPAIGN}] failed: ${target.email}`, error?.message || error);
            }
            // 한꺼번에 보내면 Gmail 이 연결을 끊는다(9/23 복귀 캠페인).
            await new Promise((resolve) => setTimeout(resolve, REENGAGEMENT_SEND_GAP_MS));
        }
        return { campaign: WINBACK_CAMPAIGN, sentCount, guardSkipped, totalTargets: targets.length, errors };
    }
);

// ── 미활동 안내 메일 자동 발송 ──────────────────────────────────────────────
//
// 관제탑의 "3일 미활동 발송" 버튼은 사람이 누를 때만 나간다. 누르는 걸 잊으면 안 나가고,
// 매일 누르면 같은 사람에게 매일 나간다. 발송 대상이 "3일 이상 기록이 없는 사람" 이라
// 한 번 멀어진 사람은 돌아오기 전까지 매일 대상에 남기 때문이다.
//
// 자동 발송은 그래서 두 가지를 지킨다.
//   1. 단계는 구간으로 본다. 공백 3~6일이면 3일 안내, 7일 이상이면 7일 안내.
//      "이상" 으로 두면 8일째인 사람이 하루 아침에 두 통을 받는다.
//   2. 한 공백에 같은 단계는 한 번만. 마지막 기록일 이후에 보낸 적이 있으면 건너뛴다
//      (alreadyNudgedForGap). 다시 기록하면 그 다음 공백에는 다시 보낸다.
//
// 대상을 고를 때 회원마다 daily_logs 를 한 번씩 조회하면 회원 수만큼 질의가 나간다
// (지금 606명). 최근 열흘치 기록을 한 번에 읽어 마지막 기록일을 만들면 질의 한 번이면
// 된다. 열흘 밖은 어차피 전부 7일 단계라 더 볼 필요가 없다.
// 최근 이만큼의 기록을 한 번에 읽어 마지막 기록일을 만든다. 이 창 밖에 있는 사람은
// 공백이 이보다 길다는 뜻이고, 아래 규칙에 따라 대상에서 빠진다.
const REENGAGEMENT_LOOKBACK_DAYS = 45;

// 이보다 오래 조용한 사람은 "잠시 멀어진" 게 아니라 떠난 것이다. 자동 안내가 쫓아갈
// 대상이 아니고, 그렇게 두지 않으면 자동 발송을 켜는 첫날 수백 통이 한꺼번에 나간다
// (회원 606명 중 매일 기록하는 사람은 한 자릿수다). 오래 쉰 분들께 보내는 건 캠페인이지
// 자동화가 할 판단이 아니므로, 관제탑의 수동 발송으로 남긴다.
const REENGAGEMENT_MAX_GAP_DAYS = 45;

// 한 번에 나가는 통수 상한. Gmail 계정의 일일 발송 한도에 걸리면 그날 나머지 메일
// (쿠폰 안내 같은 것)까지 같이 막힌다. 남은 사람은 다음 날 이어서 받는다.
const REENGAGEMENT_MAX_PER_RUN = 120;

// 한 통과 다음 통 사이. 한꺼번에 열면 Gmail 이 연결을 끊는다(2026-09-23, 47통 중 25통 실패).
const REENGAGEMENT_SEND_GAP_MS = 400;

function toKstDateString(date) {
    return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function daysBetweenDateStrings(fromDateStr, toDateStr) {
    const from = new Date(`${fromDateStr}T12:00:00Z`).getTime();
    const to = new Date(`${toDateStr}T12:00:00Z`).getTime();
    if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
    return Math.round((to - from) / 86400000);
}

/** 공백 길이 -> 보낼 단계. 어느 단계에도 안 들면 null. */
// 첫 안내를 며칠째에 보낼 것인가.
//
// 2026-09-23 에 지금까지 나간 메일의 결과를 셌다.
//
//   3일 메일  61통 → 18명 복귀 (30%)
//   7일 메일 140통 →  5명 복귀 ( 4%)
//
// 나흘 차이로 서른 명 중 아홉이 한 명으로 줄어든다. 늦게 말을 걸수록 안 돌아온다는
// 뜻이고, 그렇다면 더 일찍 걸어야 한다. 이틀째는 **어제 하루를 통째로 빠뜨린 날**
// 이라 신호가 분명하면서도 습관이 아직 살아 있다.
//
// 하루째는 보내지 않는다. 어제 기록한 사람은 아직 멀어진 것이 아니고, 그 자리는
// 이미 sendDailyReminder 가 맡고 있다.
const REENGAGEMENT_FIRST_NUDGE_GAP_DAYS = 2;

// tier 이름. 저장된 기록(reEngagementByDays.day3 / day7)과 맞추려고 숫자를 그대로
// 둔다 — **보내는 시점은 이 숫자가 아니라 위 GAP 상수가 정한다.** 이름을 바꾸면
// 예전에 안내받은 사람이 한 번 더 받게 되므로 그대로 둔다.
const REENGAGEMENT_TIER_EARLY = 3;
const REENGAGEMENT_TIER_LATE = 7;

function reEngagementTierForGap(gapDays) {
    // 창 밖(= 45일 넘게 조용) 은 자동 안내 대상이 아니다.
    if (!Number.isFinite(gapDays)) return null;
    if (gapDays > REENGAGEMENT_MAX_GAP_DAYS) return null;
    if (gapDays >= 7) return REENGAGEMENT_TIER_LATE;
    if (gapDays >= REENGAGEMENT_FIRST_NUDGE_GAP_DAYS) return REENGAGEMENT_TIER_EARLY;
    return null;
}

/**
 * 기록한 날이 하루뿐인 회원인가(2026-11-23 설계 4-2). 메일 대상은 최근 45일 기록만 읽으므로,
 * 그 창이 열리기 전에 가입한 회원은 창 밖에 기록이 있을 수 있다 — 그런 회원은 아니라고 본다.
 * 가입 시각을 모르면 역시 아니다(오래 기록한 회원께 "첫 기록" 편지가 가면 안 된다).
 */
function isFirstRecordOnlyMember({ logDates, createdAt, windowStartMs } = {}) {
    const size = logDates instanceof Set ? logDates.size : (Array.isArray(logDates) ? new Set(logDates).size : 0);
    if (size !== 1) return false;
    const createdMs = createdAt?.toMillis?.() ?? (createdAt instanceof Date ? createdAt.getTime() : NaN);
    return Number.isFinite(createdMs) && Number.isFinite(windowStartMs) && createdMs >= windowStartMs;
}

async function runScheduledReEngagementSweep() {
    const todayKst = getCurrentKstDateString();
    const windowStart = new Date(Date.now() - REENGAGEMENT_LOOKBACK_DAYS * 86400000);
    const windowStartStr = toKstDateString(windowStart);

    // 최근 기록 한 번에 읽어 uid -> 마지막 기록일, 기록한 날들
    const lastLogByUid = new Map();
    const logDatesByUid = new Map();
    const logsSnap = await db.collection("daily_logs").where("date", ">=", windowStartStr).get();
    logsSnap.forEach((docSnap) => {
        const log = docSnap.data() || {};
        const uid = log.userId;
        const date = String(log.date || "");
        if (!uid || !date) return;
        const known = lastLogByUid.get(uid);
        if (!known || date > known) lastLogByUid.set(uid, date);
        if (!logDatesByUid.has(uid)) logDatesByUid.set(uid, new Set());
        logDatesByUid.get(uid).add(date);
    });

    const usersSnap = await db.collection("users").get();
    const candidates = [];
    for (const docSnap of usersSnap.docs) {
        const uid = docSnap.id;
        const userData = docSnap.data() || {};
        const lastLogDate = lastLogByUid.get(uid) || null;
        const gapDays = lastLogDate ? daysBetweenDateStrings(lastLogDate, todayKst) : Infinity;
        const days = reEngagementTierForGap(gapDays);
        if (!days) continue;
        candidates.push({ uid, userData, lastLogDate, days, gapDays });
    }

    const nodemailer = require("nodemailer");
    const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: { user: GMAIL_USER.value(), pass: GMAIL_APP_PASSWORD.value() }
    });

    // 공백이 짧은 사람부터. 상한에 걸려 다음 날로 밀리는 건 오래 쉰 쪽이어야 한다.
    candidates.sort((a, b) => String(b.lastLogDate || '').localeCompare(String(a.lastLogDate || '')));

    const stats = { day3: 0, day7: 0, skipped: 0, guardSkipped: 0, noEmail: 0, failed: 0, deferred: 0 };

    for (const candidate of candidates) {
        const { uid, userData, lastLogDate, days, gapDays } = candidate;
        if (stats.day3 + stats.day7 >= REENGAGEMENT_MAX_PER_RUN) {
            stats.deferred += 1;
            continue;
        }
        try {
            const emailLogRef = db.collection("emailLogs").doc(uid);
            const emailLogSnap = await emailLogRef.get();
            const existingLog = emailLogSnap.exists ? (emailLogSnap.data() || {}) : {};
            const byDays = existingLog.reEngagementByDays || {};
            if (alreadyNudgedForGap(byDays[`day${days}`], lastLogDate)) {
                stats.skipped += 1;
                continue;
            }

            let email = String(userData.email || "").trim();
            if (!email) {
                try {
                    const authUser = await admin.auth().getUser(uid);
                    email = String(authUser.email || "").trim();
                } catch (_) {}
            }
            if (!email) {
                stats.noEmail += 1;
                continue;
            }

            const name = userData.customDisplayName || userData.displayName || "회원";
            const locale = normalizeLocale(userData.locale);
            const template = buildReEngagementEmailTemplate({
                days,
                gapDays,
                name,
                appBaseUrl: locale === "en" ? `${APP_BASE_URL}/en` : APP_BASE_URL,
                appIconUrl: APP_ICON_URL,
                locale,
                firstTimer: isFirstRecordOnlyMember({
                    logDates: logDatesByUid.get(uid),
                    createdAt: userData.createdAt,
                    windowStartMs: windowStart.getTime(),
                }),
            });

            const outcome = await sendGuardedMemberEmail({
                db, transporter, uid, locale, kind: `reEngagementScheduled_day${days}`,
                appBaseUrl: APP_BASE_URL,
                todayKst,
                mail: {
                    from: `"${locale === "en" ? "Habit School" : "해빛스쿨"}" <${GMAIL_USER.value()}>`,
                    to: email,
                    subject: template.subject,
                    html: template.html,
                },
            });
            if (!outcome.sent) {
                // 빈도 상한에 걸린 분은 공백 구간 안에 있는 한 다음 날 다시 대상이 된다.
                stats.guardSkipped += 1;
                continue;
            }

            const historyEntry = {
                days,
                // 며칠째에 보냈는지. tier 숫자로는 알 수 없다 — 시점을 옮겨도
                // tier 는 그대로이기 때문이다. 효과를 시점별로 재려면 이 값이 필요하다.
                gapDays,
                sentAt: new Date().toISOString(),
                recipientEmail: email,
                locale,
                method: template.method,
                subject: template.subject,
                summary: template.summary,
                // 첫 기록만 남긴 새 회원께 간 다른 편지인지. 문구별 복귀율을 가르려고(2026-11-23 설계 4-2).
                variant: template.variant || "default",
                trigger: "scheduled",
            };
            const existingHistory = Array.isArray(existingLog.reEngagementHistory)
                ? existingLog.reEngagementHistory
                : [];
            await emailLogRef.set({
                lastSentAt: FieldValue.serverTimestamp(),
                lastSentDays: days,
                lastSentRecipient: email,
                lastSentMethod: template.method,
                lastSentSubject: template.subject,
                lastSentSummary: template.summary,
                // 본문 HTML 은 아무 화면도 읽지 않는데 회원마다 쌓인다. 관제탑은
                // emailLogs 를 통째로 읽으므로, 안 읽는 것을 저장하면 그만큼 매번 내려받는다.
                sentCount: FieldValue.increment(1),
                reEngagementByDays: { [`day${days}`]: historyEntry },
                reEngagementHistory: [historyEntry, ...existingHistory].slice(0, 12),
            }, { merge: true });

            stats[`day${days}`] += 1;
        } catch (error) {
            stats.failed += 1;
            console.error(`[reEngagementScheduled] ${uid} 실패:`, error?.message || error);
        }
    }

    return { ...stats, candidates: candidates.length, scannedUsers: usersSnap.size };
}

exports.sendReEngagementEmailsScheduled = onSchedule(
    {
        schedule: "0 10 * * *",
        timeZone: "Asia/Seoul",
        region: "asia-northeast3",
        secrets: [GMAIL_USER, GMAIL_APP_PASSWORD],
        maxInstances: 1,
        timeoutSeconds: 540,
    },
    async () => {
        const result = await runScheduledReEngagementSweep();
        console.log("[reEngagementScheduled]", JSON.stringify(result));
    }
);

// ── 새 오류 제보 알림 ──────────────────────────────────────────────────────
//
// 제보는 관제탑을 직접 열어야만 보였다. 하루에 몇 건씩 들어오는데 여는 걸 잊으면
// 그만큼 늦어진다. 들어오는 즉시 관리자에게 메일로 알린다.
//
// 알림이 실패해도 제보 자체는 이미 저장돼 있다. 여기서 던지면 재시도가 돌면서 같은
// 메일이 여러 통 갈 뿐이라, 삼키고 로그만 남긴다.
async function collectAdminEmails() {
    const snap = await db.collection("admins").get();
    const emails = new Set();
    snap.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const fromField = String(data.email || "").trim();
        // 옛 문서는 문서 ID 자체가 이메일이다.
        const fromId = docSnap.id.includes("@") ? docSnap.id.trim() : "";
        const email = fromField || fromId;
        if (email) emails.add(email.toLowerCase());
    });
    return [...emails];
}

function buildBugReportNotification(report) {
    const device = report?.device || {};
    const consoleEntries = Array.isArray(report?.consoleEntries) ? report.consoleEntries : [];
    const pending = Array.isArray(report?.pendingUploads) ? report.pendingUploads : [];
    const reporter = String(report?.email || report?.displayName || "알 수 없음");
    const message = String(report?.message || "").trim() || "(내용 없음)";

    const lines = [
        `제보자: ${reporter}`,
        `화면: ${device.activeTab || "-"} · v${device.assetVersion || "-"} · ${device.appEnv || "-"}`,
        `기기: ${device.platform || "-"} · ${device.mobile ? "모바일" : "데스크톱"} · ${device.isAndroidApp ? "앱" : "브라우저"}`,
        `네트워크: ${device.connection?.effectiveType || "-"} · ${device.connection?.downlinkMbps ?? "-"}Mbps · ${device.online === false ? "오프라인" : "온라인"}`,
        `직전 콘솔 오류: ${consoleEntries.length}건`,
        `진행 중이던 업로드: ${pending.length}건`,
    ];

    const escapeHtml = (value) => String(value == null ? "" : value)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    const errorList = consoleEntries.slice(0, 5)
        .map((entry) => `<li><code>${escapeHtml(String(entry?.text || "").slice(0, 200))}</code></li>`)
        .join("");

    return {
        subject: `[해빛스쿨] 새 오류 제보 — ${reporter}`,
        html: `
            <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:620px">
                <h2 style="margin:0 0 12px;font-size:17px;color:#9C27B0">🐞 새 오류 제보</h2>
                <p style="white-space:pre-wrap;font-size:15px;background:#F3E5F5;padding:12px 14px;border-radius:10px;margin:0 0 14px">${escapeHtml(message)}</p>
                <ul style="font-size:13px;color:#555;line-height:1.8;padding-left:18px;margin:0 0 14px">
                    ${lines.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}
                </ul>
                ${errorList ? `<div style="font-size:12px;color:#888;margin-bottom:6px">직전 콘솔 오류 (최대 5건)</div><ul style="font-size:12px;color:#C62828;line-height:1.7;padding-left:18px;margin:0 0 14px">${errorList}</ul>` : ""}
                <a href="${APP_BASE_URL}/admin" style="display:inline-block;padding:10px 18px;background:#9C27B0;color:#fff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px">관제탑에서 보기</a>
            </div>
        `,
    };
}

exports.notifyNewBugReport = onDocumentCreated(
    {
        document: "bug_reports/{reportId}",
        region: "asia-northeast3",
        secrets: [GMAIL_USER, GMAIL_APP_PASSWORD],
        maxInstances: 3,
    },
    async (event) => {
        try {
            const report = event.data?.data();
            if (!report) return;

            const recipients = await collectAdminEmails();
            if (recipients.length === 0) {
                console.warn("[notifyNewBugReport] 받을 관리자 이메일이 없습니다.");
                return;
            }

            const { subject, html } = buildBugReportNotification(report);
            const nodemailer = require("nodemailer");
            const transporter = nodemailer.createTransport({
                service: "gmail",
                auth: { user: GMAIL_USER.value(), pass: GMAIL_APP_PASSWORD.value() }
            });
            await transporter.sendMail({
                from: `"해빛스쿨 관제탑" <${GMAIL_USER.value()}>`,
                to: recipients.join(", "),
                subject,
                html,
            });
            console.log(`[notifyNewBugReport] ${event.params.reportId} -> ${recipients.length}명`);
        } catch (error) {
            // 제보는 이미 저장됐다. 알림 실패로 재시도가 돌면 같은 메일만 여러 통 간다.
            console.error("[notifyNewBugReport] 알림 실패:", error?.message || error);
        }
    }
);



// ── 관제탑: 회원 목록 한 번에 ─────────────────────────────────────────────
//
// 관제탑은 열 때마다 users 컬렉션을 통째로 읽었다. 회원 606명이면 606건이고, 소비처가
// 다섯 곳(회원 목록·자산 TOP20·차단 현황·초대 현황·상세 모달)이라 회원이 늘면 그대로
// 늘어난다. 서버가 필요한 필드만 추려 한 번에 준다.
//
// healthProfile 전체와 blockedUsers 원본 배열은 담지 않는다. 목록에 필요 없고, 담으면
// 606배가 된다. 상세 모달은 그 회원 문서 하나만 따로 읽는다.
const ADMIN_MEMBERS_CACHE_MS = 10 * 60 * 1000;

/** 보낸 메일 기록에서 본문을 걷어낸다. 목록에 필요한 건 언제·무엇을 보냈나뿐이다. */
function trimEmailEntry(entry) {
    if (!entry || typeof entry !== "object") return null;
    const { html, ...rest } = entry;
    return rest;
}

function compactEmailLog(rawLog) {
    if (!rawLog || typeof rawLog !== "object") return null;
    const byDays = rawLog.reEngagementByDays || {};
    const history = Array.isArray(rawLog.reEngagementHistory) ? rawLog.reEngagementHistory : [];
    return {
        lastSentAt: rawLog.lastSentAt || null,
        lastSentDays: rawLog.lastSentDays || null,
        lastSentRecipient: rawLog.lastSentRecipient || "",
        lastSentSubject: rawLog.lastSentSubject || "",
        lastSentSummary: rawLog.lastSentSummary || "",
        sentCount: rawLog.sentCount || 0,
        reEngagementByDays: {
            day3: trimEmailEntry(byDays.day3),
            day7: trimEmailEntry(byDays.day7),
        },
        reEngagementHistory: history.slice(0, 12).map(trimEmailEntry).filter(Boolean),
    };
}

// 목록에 실제로 쓰는 필드만 읽는다.
//
// 회원 문서에는 healthProfile·milestones·weeklyMissionData·missionHistory·friends·
// encryptedKey 처럼 목록이 한 번도 보지 않는 것들이 들어 있다. 606개를 통째로 읽으면
// 그게 전부 따라온다 — 관제탑을 처음 열 때 15초가 걸린 이유의 큰 몫이었다.
// select() 는 Firestore 가 필요한 필드만 보내게 한다.
const ADMIN_MEMBER_FIELDS = [
    "customDisplayName", "displayName", "email", "currentStreak",
    "coins", "totalHbtEarned", "hbtBalance", "feedbackDate", "adminFeedback",
    "referralCode", "referredBy", "lastLogDate", "locale", "blockedUsers",
];

// 발송 이력도 마찬가지. lastSentHtml 은 보낸 메일 본문 전체라 문서에서 가장 크고,
// 목록도 모달도 읽지 않는다.
const ADMIN_EMAIL_LOG_FIELDS = [
    "lastSentAt", "lastSentDays", "lastSentRecipient", "lastSentSubject",
    "lastSentSummary", "sentCount", "reEngagementByDays", "reEngagementHistory",
];

// 목록의 공복혈당·혈압 두 칸에 필요한 최소한. metrics 하위만 읽고, 본문·사진·식단
// 분석은 건드리지 않는다.
const ADMIN_MEMBER_LOG_FIELDS = [
    "userId", "date", "userName",
    "metrics.glucose", "metrics.bpSystolic", "metrics.bpDiastolic",
];

function buildAdminLatestMetrics(logRow) {
    const metrics = logRow?.metrics || null;
    if (!metrics) return null;
    const num = (value) => {
        const parsed = Number.parseInt(value, 10);
        return Number.isFinite(parsed) ? parsed : 0;
    };
    return {
        glucose: num(metrics.glucose),
        bpSystolic: num(metrics.bpSystolic),
        bpDiastolic: num(metrics.bpDiastolic),
    };
}

async function buildAdminMemberList() {
    const [usersSnap, emailLogsSnap, logsSnap] = await Promise.all([
        db.collection("users").select(...ADMIN_MEMBER_FIELDS).get(),
        db.collection("emailLogs").select(...ADMIN_EMAIL_LOG_FIELDS).get(),
        // 관제탑이 브라우저에서 직접 읽던 조회다. 500건 1.6MB 를 회선으로 내려받느라
        // 느린 회선에서는 20~30초가 걸렸고, 그동안 같은 채널을 쓰는 다른 읽기(신고·
        // 보상마켓)가 전부 그 뒤에 줄을 섰다. 서버에서 읽어 uid 당 숫자 세 개만 싣는다.
        db.collection("daily_logs").orderBy("date", "desc").limit(500)
            .select(...ADMIN_MEMBER_LOG_FIELDS).get(),
    ]);

    const emailLogs = new Map();
    emailLogsSnap.forEach((docSnap) => emailLogs.set(docSnap.id, compactEmailLog(docSnap.data())));

    // 날짜 내림차순이라 uid 마다 처음 만난 것이 가장 최근이다.
    const latestLogByUid = new Map();
    logsSnap.forEach((docSnap) => {
        const row = docSnap.data() || {};
        if (row.userId && !latestLogByUid.has(row.userId)) latestLogByUid.set(row.userId, row);
    });

    // 관제탑의 모든 스트릭 표시(목록·TOP20·추천·회원 모달·처방 재료)가 이 하나를
    // 본다. 여기서 한 번 환산하면 화면 쪽은 고칠 것이 없다.
    const todayKstForStreak = getCurrentKstDateString();

    const members = usersSnap.docs.map((docSnap) => {
        const data = docSnap.data() || {};
        const blocked = Array.isArray(data.blockedUsers) ? data.blockedUsers : [];
        return {
            uid: docSnap.id,
            customDisplayName: data.customDisplayName || "",
            displayName: data.displayName || "",
            email: data.email || "",
            // 저장된 값이 아니라 오늘의 값. 2026-09-23 측정에서 121명 중 107명이
            // 낡아 있었고, 관제탑은 그 숫자로 회원을 판단하고 있었다.
            currentStreak: resolveStoredStreak(data, todayKstForStreak),
            coins: data.coins || 0,
            totalHbtEarned: data.totalHbtEarned ?? null,
            hbtBalance: data.hbtBalance ?? null,
            feedbackDate: data.feedbackDate || "",
            adminFeedback: data.adminFeedback || "",
            referralCode: data.referralCode || "",
            referredBy: data.referredBy || "",
            lastLogDate: data.lastLogDate || "",
            locale: data.locale || "",
            blockedCount: blocked.length,
            blockedUsers: blocked.slice(0, 3),
            emailLog: emailLogs.get(docSnap.id) || null,
            latestMetrics: buildAdminLatestMetrics(latestLogByUid.get(docSnap.id)),
            latestLogUserName: String(latestLogByUid.get(docSnap.id)?.userName || ""),
        };
    });

    return { members, total: members.length };
}

// 자산&HBT 탭이 브라우저에서 직접 읽던 두 조회다. daily_logs 500건과
/** 포인트만 오간 거래의 증감. 포인트 거래가 아니면 null. */
function adminTxPointsDelta(row = {}) {
    const num = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : null);
    if (row.type === "exercise_group_entry") {
        const used = num(row.pointsUsed ?? row.entryFeePoints);
        return used === null ? null : -used;
    }
    if (row.type === "exercise_group_entry_refund") return num(row.refundPoints);
    if (row.type === "exercise_group_reward") return num(row.rewardPoints);
    // 포인트로 산 것(해빛 배지·해빛 코칭). 금액이 "-" 로만 나왔다(2026-11-24).
    if (row.type === "feature_badge" || row.type === "monthly_coaching") {
        const used = num(row.pointsUsed);
        return used === null ? null : -used;
    }
    return null;
}

// blockchain_transactions 500건 — 화면에 쓰는 건 문서마다 필드 몇 개뿐인데
// 클라이언트 SDK 에는 필드 마스크가 없어 문서를 통째로 내려받아야 했다.
// 서버에서 select 로 추려 보낸다.
const ADMIN_ECONOMY_LOG_FIELDS = ["userId", "date", "userName", "awardedPoints"];
const ADMIN_ECONOMY_TX_FIELDS = [
    "userId", "userName", "type", "timestamp", "updatedAt", "date",
    "txHash", "stakeTxHash", "resolveTxHash", "refundTxHash",
    "details", "hbtReceived", "amount", "rewardPoints", "challengeId",
    // 소모임 포인트 거래의 금액(adminTxPointsDelta). 여기 없으면 select 가 걸러서 늘 null 이다.
    "pointsUsed", "entryFeePoints", "refundPoints",
    // 챌린지 실패로 소각된 HBT. 표에 "-" 로만 나와 얼마를 잃었는지 볼 수 없었다.
    "burned", "staked",
];

/** Firestore Timestamp 를 콜러블이 실어 나를 수 있는 밀리초로 바꾼다. */
function toMillisOrNull(value) {
    if (!value) return null;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (typeof value._seconds === "number") return value._seconds * 1000;
    if (typeof value.seconds === "number") return value.seconds * 1000;
    return null;
}

// 라벨(🥗 식단 +30P 같은 것)은 서버가 만들지 않는다. 화면 문구를 functions 에
// 복제하면 두 벌이 되고, 조용히 갈라진다. 서버는 숫자와 식별자만 보낸다.
async function buildAdminEconomy() {
    const [logsSnap, mvpSnap, challengeSnap, txSnap] = await Promise.all([
        db.collection("daily_logs").orderBy("date", "desc").limit(500)
            .select(...ADMIN_ECONOMY_LOG_FIELDS).get(),
        db.collection("monthly_rewards").orderBy("distributedAt", "desc").limit(24)
            .select("distributedAt", "month", "winners").get(),
        db.collection("blockchain_transactions")
            .where("type", "==", "challenge_settlement").limit(200)
            .select(...ADMIN_ECONOMY_TX_FIELDS).get(),
        db.collection("blockchain_transactions").orderBy("timestamp", "desc").limit(500)
            .select(...ADMIN_ECONOMY_TX_FIELDS).get(),
    ]);

    const dailyRows = [];
    logsSnap.forEach((docSnap) => {
        const row = docSnap.data() || {};
        const awarded = row.awardedPoints || {};
        const diet = Number(awarded.dietPoints) || 0;
        const exercise = Number(awarded.exercisePoints) || 0;
        const mind = Number(awarded.mindPoints) || 0;
        if (diet + exercise + mind <= 0) return;
        dailyRows.push({
            date: row.date || "",
            userId: row.userId || "",
            userName: row.userName || "",
            diet, exercise, mind,
        });
    });

    const mvpRows = [];
    mvpSnap.forEach((docSnap) => {
        const row = docSnap.data() || {};
        const distributedAtMs = toMillisOrNull(row.distributedAt);
        (Array.isArray(row.winners) ? row.winners : []).forEach((winner, index) => {
            mvpRows.push({
                distributedAtMs,
                month: row.month || "",
                rank: index,
                userId: winner?.userId || "",
                name: winner?.name || "",
                points: Number(winner?.reward) || 0,
            });
        });
    });

    const challengeRows = [];
    challengeSnap.forEach((docSnap) => {
        const row = docSnap.data() || {};
        const points = Number(row.rewardPoints) || 0;
        if (points <= 0) return;
        challengeRows.push({
            date: row.date || "",
            updatedAtMs: toMillisOrNull(row.updatedAt),
            userId: row.userId || "",
            challengeId: row.challengeId || "",
            points,
        });
    });

    const txRows = txSnap.docs.map((docSnap) => {
        const row = docSnap.data() || {};
        const amount = row.details?.hbtAmount ?? row.hbtReceived ?? row.amount ?? null;
        return {
            timestampMs: toMillisOrNull(row.timestamp) ?? toMillisOrNull(row.updatedAt),
            date: row.date || "",
            userId: row.userId || "",
            userName: row.userName || "",
            type: row.type || "",
            amount: typeof amount === "number" ? amount : (amount === null ? null : String(amount)),
            // 소모임 참가비·환불·완주 보상은 포인트 거래라 HBT 금액이 없다. 관제탑 표에 "-" 로만
            // 나와서 얼마가 오갔는지 알 수 없었다(2026-11-12). 부호를 붙여 따로 보낸다.
            points: adminTxPointsDelta(row),
            burned: row.type === "challenge_failure" && Number(row.burned ?? row.staked) > 0
                ? Number(row.burned ?? row.staked) : null,
            txHash: row.txHash || row.stakeTxHash || row.resolveTxHash || row.refundTxHash || "",
        };
    });

    return { dailyRows, mvpRows, challengeRows, txRows };
}

exports.getAdminEconomy = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        await assertAdminRequest(request);
        return await buildAdminEconomy();
    }
);

// ── 관제탑: 주간 처방 대기열 ──────────────────────────────────────────────
//
// 회원 상세에 한 명씩 들어가야만 처방을 보낼 수 있었다. 562명을 그렇게 훑을 수는
// 없다. 여기서는 전원의 '초안 재료' 를 한 번에 모아 준다.
//
// **문장과 순위는 여기서 만들지 않는다.** buildAdminPrescriptionDrafts 는
// js/admin-utils.js 에 있고 functions 는 js 를 참조하지 않는다(hosting 이
// functions/** 를 무시한다). 서버에서 문장까지 만들면 같은 로직이 두 벌이 되고,
// 문구를 고칠 때 한쪽만 고쳐진다 — 바로 그 문구를 오늘 고쳤다. 그래서 비싼 읽기만
// 서버가 하고, 문장과 점수는 관제탑이 회원 상세와 **똑같은 코드**로 만든다.
const PRESCRIPTION_QUEUE_CACHE_MS = 30 * 60 * 1000;
// 4주 대 4주 비교라 8주치가 필요하다. 13주까지 갈 이유는 없다 — 그만큼 읽기가 는다.
//
// 다만 56일이 아니라 63일이다. 주차 키는 **이번 주 시작일** 기준으로 잡히므로
// (recentWeekKeys), 비교 구간에서 가장 오래된 주의 첫날은 오늘로부터 최대
// 56 + 6 = 62일 전이다. 56일만 읽으면 오늘이 주 중반일 때 그 주가 잘려서,
// 적은 날수로 낸 평균이 '직전 4주' 로 쓰인다 — 비교가 조용히 기울어진다.
const PRESCRIPTION_QUEUE_WINDOW_DAYS = 63;
// 기록 유무(식단·운동·수면)는 '빈 자리' 초안에만 쓰이고 그건 최근 7일만 본다.
// 운동 목록은 항목이 커서 이 7일에만 실어 온다.
const PRESCRIPTION_QUEUE_PRESENCE_DAYS = 7;
// 이 기간 안에 같은 종류를 보냈으면 다시 올리지 않는다.
const PRESCRIPTION_QUEUE_COOLDOWN_DAYS = 28;
// 방금 메시지를 받은 분께 또 보내지 않는다. 종류가 달라도 마찬가지다 —
// 받는 쪽에서는 사흘 내리 알림이 오는 것으로만 보인다.
// 위의 28일은 '같은 종류' 를, 이 3일은 '같은 사람' 을 막는다.
const PRESCRIPTION_SEND_COOLDOWN_DAYS = 3;
// 이만큼 기록이 없으면 대기열에서 뺀다. 복귀 권유는 재참여 메일이 담당한다.
const PRESCRIPTION_QUEUE_INACTIVE_DAYS = 14;

// 숫자 지표만. 사진 URL·운동 목록은 무거워서 아래 최근 7일 조회에만 넣는다.
const PRESCRIPTION_QUEUE_NUMERIC_FIELDS = [
    "userId", "date",
    "metrics.weight", "metrics.glucose", "metrics.bpSystolic", "metrics.bpDiastolic",
    "steps.count", "sleepAndMind.sleepHours", "dietAnalysis",
];
const PRESCRIPTION_QUEUE_PRESENCE_FIELDS = [
    "userId", "date",
    ...DIET_URL_KEYS.map((key) => `diet.${key}`),
    "exercise.cardioList", "exercise.strengthList",
    "sleepAndMind.sleepImageUrl", "sleepAndMind.sleepAnalysis",
];

function shiftDateString(todayStr, days) {
    return new Date(new Date(`${todayStr}T12:00:00Z`).getTime() - days * 86400000)
        .toISOString().slice(0, 10);
}

/** 초안이 실제로 읽는 것만 남긴다. 나머지를 회선으로 내려보낼 이유가 없다. */
function slimPrescriptionLog(row) {
    const log = { date: row.date };
    const metrics = row.metrics || {};
    const picked = {};
    for (const key of ["weight", "glucose", "bpSystolic", "bpDiastolic"]) {
        if (metrics[key] !== undefined && metrics[key] !== null) picked[key] = metrics[key];
    }
    if (Object.keys(picked).length) log.metrics = picked;
    if (row.steps && row.steps.count !== undefined && row.steps.count !== null) {
        log.steps = { count: row.steps.count };
    }
    if (row.sleepAndMind && row.sleepAndMind.sleepHours !== undefined && row.sleepAndMind.sleepHours !== null) {
        log.sleepAndMind = { sleepHours: row.sleepAndMind.sleepHours };
    }
    if (row.dietAnalysis && typeof row.dietAnalysis === "object") {
        // 등급만 쓴다. 분석 본문까지 실을 이유가 없다.
        const grades = {};
        for (const [slot, entry] of Object.entries(row.dietAnalysis)) {
            if (!entry || !entry.grade) continue;
            grades[slot] = { grade: entry.grade };
            // 식단 2판은 체크 수로 점수를 매긴다(health-trends.js). 체크까지 함께 싣는다.
            if (Number(entry.version) === 2 && entry.checks && typeof entry.checks === "object") {
                grades[slot].version = 2;
                grades[slot].mealType = entry.mealType;
                grades[slot].checks = entry.checks;
            }
        }
        if (Object.keys(grades).length) log.dietAnalysis = grades;
    }
    return log;
}

/** 최근 7일 문서에서 '무엇을 남겼는가' 만 추려 덧댄다. */
function mergePresenceIntoLog(log, row) {
    const diet = row.diet || {};
    const dietUrls = {};
    for (const slot of DIET_SLOTS) {
        if (diet[`${slot}Url`]) dietUrls[`${slot}Url`] = true;
    }
    if (Object.keys(dietUrls).length) log.diet = dietUrls;

    // 초안은 목록의 길이만 본다(hasExerciseRecord). 항목을 그대로 실어 보내면
    // 문서 하나가 수 KB 라 562명 × 7일이 감당이 안 된다. 길이만 남긴다.
    const exercise = row.exercise || {};
    const cardio = Array.isArray(exercise.cardioList) ? exercise.cardioList.length : 0;
    const strength = Array.isArray(exercise.strengthList) ? exercise.strengthList.length : 0;
    if (cardio > 0) (log.exercise = log.exercise || {}).cardioList = new Array(cardio).fill(1);
    if (strength > 0) (log.exercise = log.exercise || {}).strengthList = new Array(strength).fill(1);

    const sleep = row.sleepAndMind || {};
    if (sleep.sleepImageUrl) (log.sleepAndMind = log.sleepAndMind || {}).sleepImageUrl = true;
    if (sleep.sleepAnalysis) (log.sleepAndMind = log.sleepAndMind || {}).sleepAnalysis = true;
    return log;
}

async function buildAdminPrescriptionQueue(todayStr) {
    const windowStart = shiftDateString(todayStr, PRESCRIPTION_QUEUE_WINDOW_DAYS);
    const presenceStart = shiftDateString(todayStr, PRESCRIPTION_QUEUE_PRESENCE_DAYS);
    const inactiveCut = shiftDateString(todayStr, PRESCRIPTION_QUEUE_INACTIVE_DAYS);

    const [usersSnap, numericSnap, presenceSnap, cohortSnap] = await Promise.all([
        db.collection("users")
            .select("customDisplayName", "displayName", "currentStreak",
                // currentStreak 하나만으로는 오늘의 연속을 알 수 없다. 짝이 되는 날짜.
                "lastLogDate",
                "settings", "healthProfile")
            .get(),
        db.collection("daily_logs").where("date", ">=", windowStart)
            .select(...PRESCRIPTION_QUEUE_NUMERIC_FIELDS).get(),
        db.collection("daily_logs").where("date", ">=", presenceStart)
            .select(...PRESCRIPTION_QUEUE_PRESENCE_FIELDS).get(),
        adminCacheRef("healthTrends").get(),
    ]);

    const logsByUid = new Map();
    numericSnap.forEach((docSnap) => {
        const row = docSnap.data() || {};
        if (!row.userId || !row.date) return;
        if (!logsByUid.has(row.userId)) logsByUid.set(row.userId, new Map());
        logsByUid.get(row.userId).set(row.date, slimPrescriptionLog(row));
    });
    presenceSnap.forEach((docSnap) => {
        const row = docSnap.data() || {};
        if (!row.userId || !row.date) return;
        if (!logsByUid.has(row.userId)) logsByUid.set(row.userId, new Map());
        const byDate = logsByUid.get(row.userId);
        const log = byDate.get(row.date) || { date: row.date };
        byDate.set(row.date, mergePresenceIntoLog(log, row));
    });

    let cohortValues = null;
    const cohortMetrics = cohortSnap.exists ? (cohortSnap.data() || {}).metrics : null;
    if (Array.isArray(cohortMetrics)) {
        cohortValues = new Map(cohortMetrics.map((metric) => [metric.key, metric.recentValues || []]));
    }

    const weekKeys = recentWeekKeys(todayStr);
    const members = [];
    const skipped = { optedOut: 0, inactive: 0, noRecord: 0 };

    usersSnap.forEach((docSnap) => {
        const user = docSnap.data() || {};
        const uid = docSnap.id;
        const byDate = logsByUid.get(uid);
        if (!byDate || byDate.size === 0) { skipped.noRecord += 1; return; }
        // 회원이 껐으면 여기서 끝이다. settings 안에 두는 이유는 users/ 의 필드
        // 화이트리스트(firestore.rules isAllowedUserField) 때문이다 — 새 최상위
        // 필드는 규칙을 함께 배포해야 하고, 빠뜨리면 쓰기가 조용히 거부된다.
        if (user.settings && user.settings.coachMessagesOptOut === true) {
            skipped.optedOut += 1;
            return;
        }

        const logs = [...byDate.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
        // 여기는 '포인트 받은 날'이 아니라 문서로 본다(2026-11-30 검토). 혈압·혈당만 적는 분은
        // 포인트가 없지만, 이 대기열의 '사람 확인' 경보가 바로 그 수치에서 나온다. 빼면 경보가 조용히 사라진다.
        const latestDate = logs[0] ? logs[0].date : "";
        // 이탈한 분께 주간 메시지를 계속 보내면 스팸이다. 복귀 권유는 재참여 메일의 몫.
        if (latestDate < inactiveCut) { skipped.inactive += 1; return; }

        const heightCm = user.healthProfile ? user.healthProfile.heightCm : null;
        const daily = logs.map((log) => ({ date: log.date, values: extractDailyValues(log, { heightCm }) }));

        // daily_logs 로 읽히는 지표만. 체지방·골격근량·당화혈색소 등은 회원마다 하위
        // 컬렉션을 따로 읽어야 해서 이 화면에서는 빠진다 — 회원 상세는 그대로 다 본다.
        const trendMetrics = METRIC_SPECS
            .filter((spec) => spec.scope === "both")
            .map((spec) => {
                // 잰 날 수도 함께 센다. 적게 잰 분은 더 크게 움직여야 칭찬·경고가 된다(2026-12-01).
                const { weekly, readings } = aggregateWeeklyWithReadings(
                    daily.map((day) => ({ date: day.date, value: day.values[spec.key] })),
                    weekKeys
                );
                const summary = summarizeChange(weekly, spec, { weeklyReadings: readings });
                const pool = cohortValues ? cohortValues.get(spec.key) : null;
                return {
                    key: spec.key, label: spec.label, unit: spec.unit, decimals: spec.decimals,
                    summary,
                    percentile: pool ? percentileOf(pool, summary.recent, spec.better) : null,
                };
            })
            // 방향이 없는 지표는 초안을 만들지 않는다. 실어 보낼 이유가 없다.
            .filter((metric) => metric.summary.direction === "improved" || metric.summary.direction === "worsened");

        members.push({
            uid,
            name: user.customDisplayName || user.displayName || "",
            // 이 숫자는 회원에게 보내는 축하 문장이 된다. 저장된 값은 마지막 기록일의
            // 것이라, 그대로 쓰면 오래 쉰 분께 "30일 연속 축하" 가 나간다.
            // (문장을 만드는 buildAdminPrescriptionDrafts 도 기록으로 한 번 더 본다.)
            streak: resolveStoredStreak(user, todayStr),
            latestDate,
            logs,
            trendMetrics,
            // 초안은 한국어다. 영어 앱 회원에게 그대로 보내지 않도록 관제탑이 표시한다(해외 3단계 E4-2).
            locale: normalizeLocale(user.locale),
        });
    });

    return { members, total: members.length, skipped, todayStr };
}

/**
 * 최근 발송 이력. **캐시하지 않는다.**
 *
 * 30분 캐시된 재료에는 방금 보낸 것이 없다. 그래서 보내고 새로고침하면 보내기 전
 * 목록이 그대로 나왔다 — 같은 회원에게 같은 말을 또 보내기 딱 좋은 자리였다.
 * 무거운 것(63일치 로그·추이)만 캐시하고 이 조회는 매번 새로 한다. 색인 하나로
 * 끝나는 조회라 비싸지 않다.
 */
async function readRecentPrescriptionFeedback(todayStr) {
    const cooldownStart = shiftDateString(todayStr, PRESCRIPTION_QUEUE_COOLDOWN_DAYS);
    const [snap, skipSnap] = await Promise.all([
        db.collection("admin_feedback")
            .where("feedbackDate", ">=", cooldownStart)
            .select("targetUserId", "draftKey", "feedbackDate", "summary")
            .get(),
        // 건너뛴 초안. 보낸 것과 같은 창으로 읽어 같은 자리에서 걸러진다.
        db.collection("prescription_skips")
            .where("skippedDate", ">=", cooldownStart)
            .select("targetUserId", "draftKey", "skippedDate")
            .get(),
    ]);

    const sentKeysByUid = {};
    const lastSentByUid = {};
    const sentLog = [];
    snap.forEach((docSnap) => {
        const row = docSnap.data() || {};
        if (!row.targetUserId) return;
        const date = String(row.feedbackDate || "");
        // 회원 단위 쿨다운은 종류를 가리지 않는다. 직접 쓴 메시지도 한 통이다.
        if (!lastSentByUid[row.targetUserId] || date > lastSentByUid[row.targetUserId]) {
            lastSentByUid[row.targetUserId] = date;
        }
        sentLog.push({
            uid: row.targetUserId,
            draftKey: String(row.draftKey || ""),
            summary: String(row.summary || ""),
            feedbackDate: date,
        });
        // 종류가 없는 것(직접 쓴 메시지)은 쿨다운에 세지 않는다.
        if (!row.draftKey) return;
        if (!sentKeysByUid[row.targetUserId]) sentKeysByUid[row.targetUserId] = {};
        const bucket = sentKeysByUid[row.targetUserId];
        if (!bucket[row.draftKey] || date > bucket[row.draftKey]) bucket[row.draftKey] = date;
    });
    sentLog.sort((a, b) => (a.feedbackDate < b.feedbackDate ? 1 : -1));

    // 건너뛴 것은 보낸 것과 따로 둔다. 섞으면 보낸 메시지함에 보내지도 않은 것이
    // 올라오고, 회원 단위 3일 쿨다운도 잘못 걸린다.
    const skippedKeysByUid = {};
    skipSnap.forEach((docSnap) => {
        const row = docSnap.data() || {};
        if (!row.targetUserId || !row.draftKey) return;
        if (!skippedKeysByUid[row.targetUserId]) skippedKeysByUid[row.targetUserId] = {};
        skippedKeysByUid[row.targetUserId][row.draftKey] = String(row.skippedDate || "");
    });

    return { sentKeysByUid, skippedKeysByUid, lastSentByUid, sentLog };
}

exports.skipAdminPrescription = onCall(
    { region: "asia-northeast3", maxInstances: 10, timeoutSeconds: 30 },
    async (request) => {
        const adminUid = await assertAdminRequest(request);
        const targetUid = String(request.data?.targetUid || "").trim();
        // 초안 종류를 문서 id 에 쓰므로 경로를 깨뜨릴 글자는 받지 않는다.
        const draftKey = String(request.data?.draftKey || "").trim().slice(0, 64);
        if (!targetUid) {
            throw new HttpsError("invalid-argument", "대상 회원을 선택해 주세요.");
        }
        if (!draftKey || /[/.[\]*~]/.test(draftKey)) {
            throw new HttpsError("invalid-argument", "초안 종류가 올바르지 않습니다.");
        }

        const skippedDate = getCurrentKstDateString();
        await db.doc(`prescription_skips/${targetUid}__${draftKey}`).set({
            targetUserId: targetUid,
            draftKey,
            skippedDate,
            adminUid,
            skippedAt: FieldValue.serverTimestamp(),
        });
        return { success: true, skippedDate, days: PRESCRIPTION_QUEUE_COOLDOWN_DAYS };
    }
);

// ── 관제탑: 안드로이드 앱 실행 현황 ──────────────────────────────────────
//
// Play 프로덕션 액세스가 두 번 반려됐고, 두 번 다 첫 사유가 "비공개 테스트 중에
// 테스터가 앱에 참여하지 않았습니다" 였다. 그런데 몇 명이 앱을 실제로 여는지
// 볼 방법이 없어서, 두 번 다 모르는 채로 신청하고 2주씩 잃었다.
//
// 회원 앱이 ?native=... 로 열릴 때 settings.lastAppOpenDate 를 남기고(하루 한 번),
// 여기서 그걸 세어 준다. 비공개 테스트 때는 12명 요건을 보려고 만들었고,
// 2026-10-07 스토어 공개 뒤로는 "앱을 얼마나 쓰는가, 웹에서 얼마나 넘어오는가" 를 본다.
const APP_USAGE_DEFAULT_WINDOW_DAYS = 30;
// 1.0.9 가 Play 스토어에 공개된 날. 이 날 이후 처음 앱을 연 회원 = 스토어로 들어온 회원.
const PLAY_PUBLIC_RELEASE_DATE = "2026-10-07";

exports.getAdminAppUsage = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        await assertAdminRequest(request);
        const todayStr = getCurrentKstDateString();
        const windowDays = Number(request.data?.days) > 0
            ? Math.min(90, Math.round(Number(request.data.days)))
            : APP_USAGE_DEFAULT_WINDOW_DAYS;
        const since = shiftDateString(todayStr, windowDays - 1);
        const since7 = shiftDateString(todayStr, 6);

        // settings.* 는 중첩 필드라 단일 필드 색인이 자동으로 붙는다. 복합 색인이 필요 없다.
        const [appSnap, webSnap] = await Promise.all([
            db.collection("users")
                .where("settings.lastAppOpenDate", ">=", since)
                .select("customDisplayName", "displayName", "email", "settings")
                .get(),
            db.collection("users")
                .where("settings.lastWebOpenDate", ">=", since)
                .select("settings")
                .get(),
        ]);

        const members = [];
        const appUids = new Set();
        appSnap.forEach((docSnap) => {
            const data = docSnap.data() || {};
            const settings = data.settings || {};
            const openDates = (Array.isArray(settings.appOpenDates) ? settings.appOpenDates : [])
                .map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
            appUids.add(docSnap.id);
            members.push({
                uid: docSnap.id,
                name: data.customDisplayName || data.displayName || "",
                email: data.email || "",
                lastAppOpenDate: String(settings.lastAppOpenDate || ""),
                source: String(settings.lastAppOpenSource || ""),
                // Android 셸의 versionCode. 1.0.6(9)부터 셸이 알려 준다 — 비어 있으면 그 전 버전.
                appVersion: String(settings.lastAppVersion || ""),
                // 창 안에서 앱을 연 날 수. appOpenDates 는 2026-09-22 부터 쌓였다.
                openDaysInWindow: openDates.filter((d) => d >= since).length,
                firstAppOpenDate: openDates[0] || "",
            });
        });
        members.sort((a, b) => (a.lastAppOpenDate < b.lastAppOpenDate ? 1 : -1));

        // 안드로이드 폰에서 웹으로만 쓰는 회원 = 앱 권유 배너가 닿는 사람.
        let androidWebOnly = 0;
        let inviteTapped = 0;
        webSnap.forEach((docSnap) => {
            const settings = (docSnap.data() || {}).settings || {};
            if (String(settings.lastAppInviteTapDate || "") >= since) inviteTapped += 1;
            if (appUids.has(docSnap.id)) return;
            if (settings.lastWebPlatform === "android") androidWebOnly += 1;
        });

        return {
            members,
            total: members.length,
            active7: members.filter((m) => m.lastAppOpenDate >= since7).length,
            todayCount: members.filter((m) => m.lastAppOpenDate === todayStr).length,
            newSinceRelease: members.filter((m) => m.firstAppOpenDate >= PLAY_PUBLIC_RELEASE_DATE).length,
            androidWebOnly,
            inviteTapped,
            releaseDate: PLAY_PUBLIC_RELEASE_DATE,
            todayStr,
            since,
            windowDays,
        };
    }
);

exports.getAdminPrescriptionQueue = onCall(
    { region: "asia-northeast3", timeoutSeconds: 300, memory: "1GiB" },
    async (request) => {
        await assertAdminRequest(request);
        const force = request.data && request.data.force === true;
        const todayStr = getCurrentKstDateString();
        await retireLegacyMetaAdminCache("adminPrescriptionQueue");
        const cacheRef = adminCacheRef("adminPrescriptionQueue");

        if (!force) {
            try {
                const cached = await cacheRef.get();
                const data = cached.exists ? cached.data() : null;
                const builtAt = data && data.builtAt && data.builtAt.toMillis ? data.builtAt.toMillis() : 0;
                if (data && data.members && data.todayStr === todayStr
                    && Date.now() - builtAt < PRESCRIPTION_QUEUE_CACHE_MS) {
                    // 재료는 캐시에서, 발송 이력은 새로. 이 한 줄이 "보내고 새로고침하면
                    // 그대로 뜨는" 문제를 막는다.
                    const fresh = await readRecentPrescriptionFeedback(todayStr);
                    return {
                        ...data, ...fresh,
                        cooldownDays: PRESCRIPTION_QUEUE_COOLDOWN_DAYS,
                        sendCooldownDays: PRESCRIPTION_SEND_COOLDOWN_DAYS,
                        inactiveDays: PRESCRIPTION_QUEUE_INACTIVE_DAYS,
                        builtAt, cached: true,
                    };
                }
            } catch (error) {
                console.warn("[getAdminPrescriptionQueue] 캐시 읽기 실패:", error && error.message);
            }
        }

        const [built, fresh] = await Promise.all([
            buildAdminPrescriptionQueue(todayStr),
            readRecentPrescriptionFeedback(todayStr),
        ]);
        try {
            // 발송 이력은 캐시에 넣지 않는다 — 넣으면 다시 낡는다.
            await cacheRef.set({ ...built, builtAt: FieldValue.serverTimestamp() });
        } catch (error) {
            // 1MB 를 넘길 수 있다. 캐시를 포기하고 계산 결과만 준다 — getAdminMembers 와 같은 판단.
            console.warn("[getAdminPrescriptionQueue] 캐시 저장 건너뜀:", error && error.message);
        }
        return {
            ...built, ...fresh,
            cooldownDays: PRESCRIPTION_QUEUE_COOLDOWN_DAYS,
            sendCooldownDays: PRESCRIPTION_SEND_COOLDOWN_DAYS,
            inactiveDays: PRESCRIPTION_QUEUE_INACTIVE_DAYS,
            builtAt: Date.now(), cached: false,
        };
    }
);

exports.getAdminMembers = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        await assertAdminRequest(request);
        const force = request.data?.force === true;
        await retireLegacyMetaAdminCache("adminMembers");
        const cacheRef = adminCacheRef("adminMembers");

        if (!force) {
            try {
                const cached = await cacheRef.get();
                const data = cached.exists ? cached.data() : null;
                const builtAt = data?.builtAt?.toMillis ? data.builtAt.toMillis() : 0;
                if (data?.packed && Date.now() - builtAt < ADMIN_MEMBERS_CACHE_MS) {
                    return { ...unpackAdminCache(data.packed), cached: true, builtAt };
                }
            } catch (error) {
                console.warn("[getAdminMembers] 캐시 읽기 실패:", error?.message || error);
            }
        }

        const built = await buildAdminMemberList();
        try {
            // 그대로 담으면 1MB 를 넘는다(회원 1,510명에 1.6MB). 눌러 담으면 0.16MB.
            // 그래도 실패하면 캐시 없이 계산 결과만 준다.
            await cacheRef.set({ packed: packAdminCache(built), builtAt: FieldValue.serverTimestamp() });
        } catch (error) {
            console.warn("[getAdminMembers] 캐시 저장 건너뜀:", error?.message || error);
        }
        return { ...built, cached: false, builtAt: Date.now() };
    }
);

// ── 관제탑: 대시보드 「성장」 ───────────────────────────────────────────────
//
// 들어오고(가입) · 시작하고(첫 기록) · 붙고(첫 주) · 돌아오고(안내 메일) · 알려지는가(초대·앱).
// 계산은 functions/admin-growth.js 에 있고 여기서는 자료만 모은다. 합계만 돌려준다.
// 기록은 최근 45일만 읽는다 — 가장 긴 창(메일 37일 전 + 7일)이 그 안에 든다.
const ADMIN_GROWTH_LOG_WINDOW_DAYS = 45;

// settings.firstRecordReturn (앱이 첫 기록 결과 창에서 남김) → 계산에 쓰는 모양. 본 시각(at)이 없으면 세지 않는다.
function readFirstRecordReturnForGrowth(value) {
    const shownMs = value?.at?.toMillis?.();
    if (!value || !Number.isFinite(shownMs)) return null;
    return {
        path: String(value.path || ""),
        choice: String(value.choice || ""),
        result: String(value.result || ""),
        shownDate: toKstDateString(new Date(shownMs)),
    };
}

// settings.firstRecordReminder (「나중에 할게요」 다음에 고른 시각, 2026-12-11) → 계산에 쓰는 모양.
function readFirstRecordReminderForGrowth(value) {
    const shownMs = value?.at?.toMillis?.();
    if (!value || !Number.isFinite(shownMs)) return null;
    return {
        choice: String(value.choice || ""),
        result: String(value.result || ""),
        shownDate: toKstDateString(new Date(shownMs)),
    };
}

exports.getAdminGrowth = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        await assertAdminRequest(request);
        const todayStr = getCurrentKstDateString();
        const windowStart = shiftDateString(todayStr, ADMIN_GROWTH_LOG_WINDOW_DAYS);

        const [usersSnap, logsSnap, emailSnap, pushSnap] = await Promise.all([
            db.collection("users").select("createdAt", "referredBy", "settings.lastAppOpenDate", "settings.firstRecordReturn", "settings.firstRecordReminder").get(),
            db.collection("daily_logs").where("date", ">=", windowStart).select("userId", "date", "awardedPoints").get(),
            db.collection("emailLogs").select("reEngagementHistory", "firstRecordNudge").get(),
            db.collectionGroup("pushTokens").select("token", "enabled").get(),
        ]);

        const users = usersSnap.docs.map((docSnap) => {
            const row = docSnap.data() || {};
            const createdMs = row.createdAt?.toMillis?.();
            return {
                uid: docSnap.id,
                createdDate: Number.isFinite(createdMs) ? toKstDateString(new Date(createdMs)) : "",
                referred: !!row.referredBy,
                lastAppOpenDate: String(row.settings?.lastAppOpenDate || ""),
                firstRecordReturn: readFirstRecordReturnForGrowth(row.settings?.firstRecordReturn),
                firstRecordReminder: readFirstRecordReminderForGrowth(row.settings?.firstRecordReminder),
            };
        });

        // 기록한 날 = 포인트를 받은 날(대표 결정 2026-11-30). 문서만 있는 날(자동 동기화·앱 열기)은 세지 않는다.
        const logDatesByUid = {};
        logsSnap.forEach((docSnap) => {
            const row = docSnap.data() || {};
            if (!row.userId || !row.date || !isActiveLog(row)) return;
            (logDatesByUid[row.userId] = logDatesByUid[row.userId] || []).push(String(row.date));
        });

        // 자동 안내만 센다. 관제탑에서 손으로 보낸 캠페인은 대상이 달라 섞으면 비율이 흐려진다.
        const emailSends = [];
        const sentDate = (iso) => (iso ? toKstDateString(new Date(iso)) : "");
        emailSnap.forEach((docSnap) => {
            const row = docSnap.data() || {};
            (Array.isArray(row.reEngagementHistory) ? row.reEngagementHistory : []).forEach((entry) => {
                if (entry?.trigger !== "scheduled" || !entry.sentAt) return;
                const kind = Number(entry.days) === REENGAGEMENT_TIER_LATE ? "lapse7" : "lapse2";
                emailSends.push({ uid: docSnap.id, kind, date: sentDate(entry.sentAt) });
            });
            if (row.firstRecordNudge?.sentAt) {
                emailSends.push({ uid: docSnap.id, kind: "firstRecord", date: sentDate(row.firstRecordNudge.sentAt) });
            }
        });

        const pushUids = new Set();
        pushSnap.forEach((docSnap) => {
            const row = docSnap.data() || {};
            const uid = docSnap.ref.parent?.parent?.id;
            if (uid && row.token && row.enabled !== false) pushUids.add(uid);
        });

        return buildAdminGrowth({ todayStr, users, logDatesByUid, emailSends, pushUids: [...pushUids] });
    }
);

// ── 관제탑: 「성장」 첫 기록 새 회원 — 아직 댓글 없음 (2026-12-18) ─────────────────
//
// 대표가 새 회원의 첫 글에 직접 댓글을 달 수 있게 대상만 골라 준다.
// 계산은 functions/admin-first-comment.js. 최근 가입자의 기록과 첫 기록 날의 갤러리 글만 읽는다.
async function collectFirstRecordCommentInput() {
    const todayStr = getCurrentKstDateString();
    // 가입 창보다 하루 넉넉히 읽고, 날짜는 계산 쪽에서 KST 로 다시 자른다.
    const since = new Date(Date.now() - (FIRST_COMMENT_SIGNUP_DAYS + 1) * 86400000);

    const [usersSnap, adminSnap, exclusionSnap] = await Promise.all([
        db.collection("users")
            .where("createdAt", ">=", since)
            .select("createdAt", "name", "customDisplayName", "displayName")
            .get(),
        db.collection("admins").select().get(),
        // 테스트 계정 표식(가입 통계와 같은 것). 운영진·테스트 계정은 목록에 올리지 않는다.
        db.collection("stats_exclusions").select().get(),
    ]);
    const staffUids = new Set([...adminSnap.docs, ...exclusionSnap.docs].map((docSnap) => docSnap.id));
    const users = usersSnap.docs.filter((docSnap) => !staffUids.has(docSnap.id)).map((docSnap) => {
        const row = docSnap.data() || {};
        const createdMs = row.createdAt?.toMillis?.();
        return {
            uid: docSnap.id,
            createdDate: Number.isFinite(createdMs) ? toKstDateString(new Date(createdMs)) : "",
            name: String(row.customDisplayName || row.displayName || row.name || "").trim(),
        };
    });

    // 새 회원의 기록은 많아야 보름치라 회원별로 읽는다(in 은 한 번에 30명).
    const logDatesByUid = {};
    const uids = users.map((u) => u.uid);
    for (let i = 0; i < uids.length; i += 30) {
        const snap = await db.collection("daily_logs")
            .where("userId", "in", uids.slice(i, i + 30))
            .select("userId", "date", "awardedPoints")
            .get();
        snap.forEach((docSnap) => {
            const row = docSnap.data() || {};
            if (!row.userId || !row.date || !isActiveLog(row)) return;
            (logDatesByUid[row.userId] = logDatesByUid[row.userId] || []).push(String(row.date));
        });
    }

    // 첫 기록 날의 글만 읽는다. 글 id = 기록 문서 id = `${uid}_${날짜}`.
    const postIds = [];
    users.forEach((u) => {
        const dates = (logDatesByUid[u.uid] || []).filter((d) => u.createdDate && d >= firstRecordFromDate(u.createdDate)).sort();
        if (dates.length) postIds.push(`${u.uid}_${dates[0]}`);
    });
    const posts = {};
    for (let i = 0; i < postIds.length; i += 100) {
        const refs = postIds.slice(i, i + 100).map((id) => db.doc(`gallery_posts/${id}`));
        const snaps = refs.length ? await db.getAll(...refs) : [];
        snaps.forEach((snap) => {
            if (snap.exists) posts[snap.id] = summarizeFirstPost(snap.data());
        });
    }

    return { todayStr, users, logDatesByUid, posts };
}

exports.getAdminFirstRecordComments = onCall(
    { region: "asia-northeast3", timeoutSeconds: 60 },
    async (request) => {
        await assertAdminRequest(request);
        return buildFirstRecordCommentQueue(await collectFirstRecordCommentInput());
    }
);

// ── 첫 기록 환영 댓글 (2026-12-18) ─────────────────────────────────────────
//
// 대표: "첫 기록 새 회원께는 어차피 같은 멘트를 달게 되니 자동으로 달아줘."
// 관제탑 목록과 같은 대상(첫 기록이 오늘·어제, 다른 회원 댓글 없음)에 대표 계정 이름으로 정해 둔 문장을 단다.
// 앱의 댓글과 같은 함수로 달아 회원에게 댓글 알림이 가고 포인트도 같다.
// 4시간마다 낮에만 돈다(8·12·16·20시, 대표 "4시간에 한 번 정도"). 밤(22~8시)에는 댓글 알림이 가지 않아 밤에 남긴 첫 기록은 아침 8시에 단다.
// 회원마다 한 번만: first_record_welcome/{uid} 를 먼저 만들고, 이미 있으면 건너뛴다.
// 끄려면 meta/firstRecordWelcome 에 enabled: false.
exports.welcomeFirstRecords = onSchedule(
    {
        region: "asia-northeast3",
        schedule: "0 8,12,16,20 * * *",
        timeZone: "Asia/Seoul",
        timeoutSeconds: 120,
        memory: "256MiB",
    },
    async () => {
        const switchSnap = await db.doc("meta/firstRecordWelcome").get();
        if (switchSnap.exists && switchSnap.data()?.enabled === false) {
            console.log("welcomeFirstRecords: 꺼져 있음");
            return;
        }
        let authorUid = "";
        try {
            authorUid = (await admin.auth().getUserByEmail(ADMIN_EMAILS[0])).uid;
        } catch (error) {
            console.error("welcomeFirstRecords: 대표 계정을 찾지 못함:", error?.message || error);
            return;
        }
        const { queue } = buildFirstRecordCommentQueue(await collectFirstRecordCommentInput());
        const { addGalleryCommentHandler } = require("./gallery-comments");
        let sent = 0;
        let skipped = 0;
        for (const row of queue) {
            if (row.uid === authorUid) continue;
            const markerRef = db.doc(`first_record_welcome/${row.uid}`);
            try {
                await markerRef.create({ uid: row.uid, postId: row.postId, authorUid, createdAt: FieldValue.serverTimestamp() });
            } catch (error) {
                skipped += 1; // 이미 환영했다(또는 다른 실행이 막 만들었다).
                continue;
            }
            try {
                const text = buildFirstRecordWelcomeText(row.kinds);
                const result = await addGalleryCommentHandler({ auth: { uid: authorUid }, data: { postId: row.postId, text } });
                await markerRef.set({ commentId: result?.comment?.id || "", sentAt: FieldValue.serverTimestamp() }, { merge: true });
                sent += 1;
            } catch (error) {
                console.error(`welcomeFirstRecords: ${row.postId} 댓글 실패:`, error?.message || error);
                await markerRef.set({ error: String(error?.message || error).slice(0, 200) }, { merge: true });
            }
        }
        console.log(`welcomeFirstRecords: 대상 ${queue.length}명 → 댓글 ${sent}개, 이미 환영 ${skipped}명`);
    }
);

// ── 관제탑: 가입 통계 ─────────────────────────────────────────────────────
//
// 기간(KST, 포함 구간)에 Auth 에서 만들어진 계정의 수와 출처 단서를 합계로만 돌려준다.
// 계산은 functions/admin-signup-cohort.js 에 있고 여기서는 자료만 모은다.
// 대시보드에 붙이지 않는다 — 열 때마다 Auth 전체를 읽게 된다.
exports.getAdminSignupCohort = onCall(
    { region: "asia-northeast3", timeoutSeconds: 120 },
    async (request) => {
        await assertAdminRequest(request);
        const startDate = String(request.data?.startDate || "");
        const endDate = String(request.data?.endDate || "");
        const rangeError = validateSignupCohortRange(startDate, endDate);
        if (rangeError) throw new HttpsError("invalid-argument", rangeError);

        const authUsers = [];
        let pageToken;
        do {
            const page = await admin.auth().listUsers(1000, pageToken);
            page.users.forEach((user) => authUsers.push({
                uid: user.uid,
                createdMs: Date.parse(user.metadata.creationTime),
                pendingDeletion: !!user.customClaims?.accountDeletionPending,
            }));
            pageToken = page.pageToken;
        } while (pageToken);

        const [adminSnap, exclusionSnap] = await Promise.all([
            db.collection("admins").select().get(),
            // 테스트 계정 표식. 서버만 읽는다(클라이언트 규칙 없음 = 기본 거부). 콘솔에서 문서를 만든다.
            db.collection("stats_exclusions").select().get(),
        ]);
        const adminUids = new Set(adminSnap.docs.map((docSnap) => docSnap.id));
        const excludedUids = new Set(exclusionSnap.docs.map((docSnap) => docSnap.id));

        // 기간 안의 계정만 users 문서를 읽는다. 필요한 세 칸만.
        const startMs = Date.parse(`${startDate}T00:00:00+09:00`);
        const endMs = Date.parse(`${endDate}T00:00:00+09:00`) + 86400000;
        const inRange = authUsers.filter((user) => user.createdMs >= startMs && user.createdMs < endMs
            && !adminUids.has(user.uid) && !excludedUids.has(user.uid) && !user.pendingDeletion);
        const userDocs = new Map();
        const fieldMask = ["createdAt", "referredBy", "settings.signupSource"];
        for (let i = 0; i < inRange.length; i += 300) {
            const refs = inRange.slice(i, i + 300).map((user) => db.doc(`users/${user.uid}`));
            const snaps = await db.getAll(...refs, { fieldMask });
            snaps.forEach((snap) => {
                if (!snap.exists) return;
                const data = snap.data() || {};
                const createdAt = data.createdAt;
                userDocs.set(snap.id, {
                    createdAtMs: createdAt?.toMillis ? createdAt.toMillis() : NaN,
                    referredBy: !!data.referredBy,
                    signupSource: data.settings?.signupSource || null,
                });
            });
        }

        return buildSignupCohortSummary({
            authUsers, userDocs, adminUids, excludedUids, startDate, endDate, observedAtMs: Date.now(),
        });
    }
);

// ── 관제탑: 건강 지표 추이 ────────────────────────────────────────────────
//
// uid 를 주면 그 회원 한 명, 안 주면 꾸준히 기록하는 분들 전체.
// 계산은 functions/health-trends.js 한 곳에 있고 여기서는 데이터만 모은다.
const HEALTH_TRENDS_CACHE_MS = 6 * 60 * 60 * 1000;

function trendWindowStart(todayStr) {
    const today = new Date(`${todayStr}T12:00:00Z`).getTime();
    // 13주 + 이번 주 여유 하루
    return new Date(today - (TREND_WEEKS * 7 + 1) * 86400000).toISOString().slice(0, 10);
}

async function loadMemberHealthTrends(uid, todayStr) {
    const since = trendWindowStart(todayStr);
    const [logsSnap, bloodSnap, inbodySnap, userSnap] = await Promise.all([
        db.collection("daily_logs").where("userId", "==", uid).where("date", ">=", since).get(),
        db.collection("users").doc(uid).collection("bloodTests").get(),
        db.collection("users").doc(uid).collection("inbodyHistory").get(),
        db.doc(`users/${uid}`).get(),
    ]);

    const logs = logsSnap.docs.map((docSnap) => docSnap.data() || {});
    const bloodTests = bloodSnap.docs.map((docSnap) => ({ date: docSnap.id, ...(docSnap.data() || {}) }));
    const inbodyHistory = inbodySnap.docs.map((docSnap) => ({ date: docSnap.id, ...(docSnap.data() || {}) }));
    const profile = (userSnap.exists ? userSnap.data() : {})?.healthProfile || {};

    const trends = buildMemberTrends({ logs, profile, bloodTests, inbodyHistory, todayStr });

    // 방향(좋아지는가)만으로는 "그래서 지금 위험한가" 를 알 수 없다. 이미 계산해 둔
    // 코호트 분포가 있으면 그 안에서의 위치를 함께 준다. 없으면 조용히 생략한다 —
    // 이것 때문에 13주치를 다시 집계할 일은 아니다.
    let cohortValues = null;
    try {
        const cached = await adminCacheRef("healthTrends").get();
        const metrics = cached.exists ? (cached.data() || {}).metrics : null;
        if (Array.isArray(metrics)) {
            cohortValues = new Map(metrics.map((metric) => [metric.key, metric.recentValues || []]));
        }
    } catch (error) {
        console.warn("[getHealthTrends] 코호트 분포 없음:", error?.message || error);
    }

    if (cohortValues) {
        for (const metric of trends.metrics) {
            metric.percentile = percentileOf(cohortValues.get(metric.key), metric.summary?.recent, metric.better);
        }
    }

    // 총콜레스테롤·HDL 은 표의 행이 없다(non-HDL 하나로 본다). 프로필 칸을 최신
    // 검사값으로 채울 수 있게 마지막 검사 한 건을 그대로 딸려 보낸다.
    const latestLab = bloodTests
        .filter((row) => row && row.date)
        .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;

    return { ...trends, profile, latestLab: latestLab ? { date: latestLab.date, metrics: latestLab.metrics || {} } : null };
}

async function loadCohortHealthTrends(todayStr) {
    const since = trendWindowStart(todayStr);
    // 회원마다 질의하면 606번이 된다. 기간으로 한 번 읽고 uid 로 묶는다.
    const logsSnap = await db.collection("daily_logs").where("date", ">=", since).get();
    const logsByUid = {};
    logsSnap.forEach((docSnap) => {
        const log = docSnap.data() || {};
        if (!log.userId) return;
        (logsByUid[log.userId] = logsByUid[log.userId] || []).push(log);
    });

    const usersSnap = await db.collection("users").get();
    const profiles = {};
    usersSnap.forEach((docSnap) => {
        const profile = (docSnap.data() || {}).healthProfile;
        if (profile) profiles[docSnap.id] = { heightCm: profile.heightCm };
    });

    return buildCohortTrends({ logsByUid, profiles, todayStr, minActiveDays: COHORT_MIN_ACTIVE_DAYS });
}

exports.getHealthTrends = onCall(
    { region: "asia-northeast3", timeoutSeconds: 180 },
    async (request) => {
        await assertAdminRequest(request);
        const todayStr = getCurrentKstDateString();
        const uid = String(request.data?.uid || "").trim();

        // 한 명분은 싸다. 캐시하지 않는다 — 방금 들어온 기록이 안 보이는 편이 더 나쁘다.
        if (uid) {
            return { scope: "member", uid, todayStr, specs: METRIC_SPECS, ...(await loadMemberHealthTrends(uid, todayStr)) };
        }

        await retireLegacyMetaAdminCache("healthTrends");
        const cacheRef = adminCacheRef("healthTrends");
        const force = request.data?.force === true;
        if (!force) {
            try {
                const cached = await cacheRef.get();
                const data = cached.exists ? cached.data() : null;
                const builtAt = data?.builtAt?.toMillis ? data.builtAt.toMillis() : 0;
                if (data?.metrics && Date.now() - builtAt < HEALTH_TRENDS_CACHE_MS) {
                    return { scope: "cohort", todayStr: data.todayStr, specs: METRIC_SPECS, ...data, cached: true, builtAt };
                }
            } catch (error) {
                console.warn("[getHealthTrends] 캐시 읽기 실패:", error?.message || error);
            }
        }

        const cohort = await loadCohortHealthTrends(todayStr);
        try {
            await cacheRef.set({ ...cohort, todayStr, builtAt: FieldValue.serverTimestamp() });
        } catch (error) {
            console.warn("[getHealthTrends] 캐시 저장 건너뜀:", error?.message || error);
        }
        return { scope: "cohort", todayStr, specs: METRIC_SPECS, ...cohort, cached: false, builtAt: Date.now() };
    }
);



exports.refreshGuestActivity = onSchedule(
    { schedule: "0 * * * *", region: "asia-northeast3", timeZone: "Asia/Seoul" },
    async () => {
        const payload = await updateGuestActivity({ db, FieldValue });
        console.log("refreshGuestActivity:", {
            windowDays: payload.windowDays,
            recordCountBucket: payload.recordCountBucket,
            activeUserCountBucket: payload.activeUserCountBucket,
            memberCountFloor: payload.memberCountFloor,
        });
    }
);

exports.sendDailyReminder = onSchedule(
    { schedule: "0 * * * *", region: "asia-northeast3", timeZone: "Asia/Seoul" },
    async () => {
        // 회원이 고른 시각(회원 시각)에 보낸다. 시간대가 없는 회원은 한국 시각 — 바꾸기 전과 같다.
        const now = Date.now();
        const enabledUsers = await getReminderEnabledUsers();
        // 지금 시각이 맞는 회원의 '오늘' 기록만 읽는다(보통 한 날짜).
        const dueNow = selectHabitReminderRecipients(enabledUsers, { now, loggedDatesByUid: new Map() });
        const loggedDatesByUid = await getLoggedDatesByUid(dueNow.map(({ today }) => today));
        const reminderUsers = selectHabitReminderRecipients(enabledUsers, { now, loggedDatesByUid });
        const todayByUid = new Map(reminderUsers.map(({ uid, today }) => [uid, today]));
        const memberByUid = new Map(enabledUsers.map(({ uid, data }) => [uid, data]));
        let sentTargetCount = 0;

        for (const category of ["diet", "exercise", "sleep"]) {
            const userIds = reminderUsers
                .filter(({ preference }) => preference.category === category)
                .map(({ uid }) => uid);
            if (userIds.length === 0) continue;
            let targets = await collectPushTargetsForUsers(userIds);
            targets = await dropQuietMembers(targets, { todayByUid, memberByUid, label: `habit-reminder/${category}` });
            targets = await reserveNotificationDeliveriesByMemberDate(targets, todayByUid, "habit-reminder");
            if (targets.length === 0) continue;
            await sendLocalizedMulticast(targets, (locale) => buildPersonalizedReminderPayload(locale, category));
            sentTargetCount += targets.length;
        }

        console.log(`sendDailyReminder: ${sentTargetCount} targets / ${dueNow.length} due now / ${dueNow.length - reminderUsers.length} already logged`);

        // 습관 알림과 따로 실패한다 — 한쪽이 넘어져도 다른 쪽은 간다.
        try {
            await sendFirstRecordReminders(now);
        } catch (error) {
            console.error("[firstRecordReminder] 실패:", error?.message || error);
        }
    }
);

// 연속이 끊기기 직전에만 말을 건다. 한 주에 한 번까지.
//
// 메일은 푸시와 달리 한 번 보내면 받은 쪽에 남는다. 이틀에 한 번 기록하는 분께
// 매일 밤 "끊긴다" 고 보내면 그건 응원이 아니라 잔소리다.
const STREAK_ALERT_EMAIL_COOLDOWN_DAYS = 7;

function shiftKstDateString(dateStr, days) {
    const at = new Date(`${dateStr}T00:00:00Z`);
    at.setUTCDate(at.getUTCDate() - days);
    return at.toISOString().slice(0, 10);
}

/**
 * 푸시가 닿지 않는 분께 연속 알림을 메일로 보낸다.
 *
 * 푸시 토큰을 가진 회원이 전체 19명뿐이라, 푸시만 쓰면 연속을 지키려는 대부분에게
 * 아무 말도 못 건다. 메일은 닿는다 — 대신 남으므로 한 주에 한 번까지만 보낸다.
 */
async function sendStreakAlertEmails(uids = [], todayKST = getTodayKST()) {
    if (!Array.isArray(uids) || uids.length === 0) return { sent: 0, skipped: 0, noEmail: 0 };

    const stats = { sent: 0, skipped: 0, guardSkipped: 0, noEmail: 0, failed: 0 };
    const cooldownStart = shiftKstDateString(todayKST, STREAK_ALERT_EMAIL_COOLDOWN_DAYS);

    const candidates = [];
    for (const uid of uids) {
        const logRef = db.collection("emailLogs").doc(uid);
        const logSnap = await logRef.get();
        const lastSent = String((logSnap.exists ? (logSnap.data() || {}) : {}).streakAlertSentAt || "").slice(0, 10);
        // 최근에 보냈으면 이번 밤은 건너뛴다. 이틀에 한 번 기록하는 분께 매일 밤
        // 같은 말을 보내면 응원이 아니라 잔소리가 된다.
        if (lastSent && lastSent > cooldownStart) {
            stats.skipped += 1;
            continue;
        }
        const userSnap = await db.collection("users").doc(uid).get();
        const userData = userSnap.exists ? (userSnap.data() || {}) : {};
        const email = String(userData.email || "").trim();
        if (!email) {
            stats.noEmail += 1;
            continue;
        }
        candidates.push({ uid, email, logRef, userData });
    }
    if (candidates.length === 0) {
        console.log("[streakAlertEmail]", JSON.stringify(stats));
        return stats;
    }

    const nodemailer = require("nodemailer");
    const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: { user: GMAIL_USER.value(), pass: GMAIL_APP_PASSWORD.value() },
    });

    for (const { uid, email, logRef, userData } of candidates) {
        const locale = normalizeLocale(userData.locale);
        const isEnglish = locale === "en";
        const name = userData.customDisplayName || userData.displayName || (isEnglish ? "there" : "회원");
        const url = `${isEnglish ? `${APP_BASE_URL}/en` : APP_BASE_URL}?focus=upload&source=streak-alert`;
        const subject = isEnglish
            ? `Your streak is still alive, ${name}`
            : `${name}님, 오늘 기록하면 이어집니다`;
        const html = `
<div style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;max-width:480px;margin:0 auto;padding:28px 24px;">
  <p style="font-size:16px;color:#333;margin:0 0 12px;">${isEnglish
        ? `Yesterday you recorded. Today is still open.`
        : `어제 기록하셨어요. 오늘도 아직 시간이 있습니다.`}</p>
  <p style="font-size:14px;color:#666;line-height:1.7;margin:0 0 20px;">${isEnglish
        ? "One record keeps it going. It does not have to be a big one."
        : "한 번만 기록하면 이어집니다. 대단한 걸 적지 않으셔도 돼요."}</p>
  <a href="${url}" style="display:inline-block;background:#FF8C00;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;">${isEnglish ? "Record now" : "지금 기록하기"}</a>
</div>`;

        try {
            const outcome = await sendGuardedMemberEmail({
                db, transporter, uid, locale, kind: "streakAlert",
                appBaseUrl: APP_BASE_URL,
                todayKst: todayKST,
                mail: {
                    from: `"${isEnglish ? "Habit School" : "해빛스쿨"}" <${GMAIL_USER.value()}>`,
                    to: email,
                    subject,
                    html,
                },
            });
            if (!outcome.sent) {
                stats.guardSkipped += 1;
                continue;
            }
            await logRef.set({
                streakAlertSentAt: new Date().toISOString(),
                lastSentAt: FieldValue.serverTimestamp(),
            }, { merge: true });
            stats.sent += 1;
        } catch (error) {
            // 삼키면 아무도 못 받은 밤을 성공으로 읽게 된다.
            stats.failed += 1;
            console.error(`[streakAlertEmail] ${uid} 발송 실패:`, error?.message || error);
        }
    }

    console.log("[streakAlertEmail]", JSON.stringify(stats));
    return stats;
}

// 안내 메일의 수신 거부 링크와 Gmail 원클릭 구독 취소가 오는 곳(/unsubscribe, firebase.json).
exports.emailUnsubscribe = onRequest(
    { region: "asia-northeast3", cors: false, maxInstances: 5 },
    async (req, res) => {
        try {
            await handleUnsubscribeRequest(db, req, res);
        } catch (error) {
            console.error("[emailUnsubscribe] 실패:", error?.message || error);
            res.status(500).send("잠시 후 다시 시도해 주세요. Please try again later.");
        }
    }
);

/**
 * 회원 시각 밤 10시 — 오늘 기록하면 이어지는 연속이 걸린 사람에게.
 * 한국 회원(시간대 없음)은 지금까지처럼 UTC 13:00 에 받는다. 2026-10-16 부터 매시간 돌며
 * 그 시각에 밤 10시인 회원을 찾는다(해외 회원). 밤 10시인 회원이 없는 시각에는 기록을 읽지 않는다.
 *
 * 2026-09-23: 대상을 users.currentStreak 으로 고르고 있었는데 **그 값이 낡아 있었다.**
 * 0 보다 큰 사람 121명 중 81명은 마지막 기록이 46일 넘게 지났고, 180일 전에 멈춘
 * 사람이 currentStreak=2 로 남아 있었다. 매일 밤 121명이 대상이 되고 그중 연속이
 * 진짜로 살아 있는 사람은 14명이었다.
 *
 * 푸시 토큰을 가진 사람이 12명뿐이라 이 낭비가 드러나지 않았다. 여기에 메일을
 * 그대로 붙였으면 **매일 밤 100명 넘는 분께 틀린 메일이 나갔을 것이다.**
 *
 * 그래서 저장된 값을 믿지 않고 기록으로 판단한다 — 어제 기록했고 오늘은 아직
 * 안 한 사람. 그 사람만이 오늘 밤 실제로 무언가를 잃는다.
 */
exports.sendStreakAlert = onSchedule(
    {
        schedule: "0 * * * *",
        region: "asia-northeast3",
        timeZone: "UTC",
        // 메일도 보내므로 시크릿이 있어야 한다. 없으면 GMAIL_USER.value() 가
        // 그 자리에서 터지고, 푸시까지 같이 못 나간다.
        secrets: [GMAIL_USER, GMAIL_APP_PASSWORD],
    },
    async () => {
        const now = Date.now();
        const membersByUid = await getMembersWithTimeZone();
        const zones = new Set([DEFAULT_TIME_ZONE, ...[...membersByUid.values()].map((member) => getMemberTimeZone(member))]);
        if (![...zones].some((zone) => getHourInZone(now, zone) === STREAK_ALERT_LOCAL_HOUR)) return;

        // 회원의 어제 기록했고 회원의 오늘은 아직 안 한 사람. 연속이 오늘 밤에 끊긴다.
        const loggedDatesByUid = await getLoggedDatesByUid(getPossibleMemberDates(now));
        const recipients = selectStreakAlertRecipients({ now, loggedDatesByUid, membersByUid });
        const eligibleUserIds = recipients.map(({ uid }) => uid);
        const todayByUid = new Map(recipients.map(({ uid, today }) => [uid, today]));
        console.log(`sendStreakAlert: ${eligibleUserIds.length} live streaks at risk`);

        const pushTargets = await collectPushTargetsForUsers(eligibleUserIds);
        // 장부에 막혀 빠지는 회원도 푸시가 닿는 사람이다 — 오늘 이미 습관 알림 푸시를 보냈다(같은 장부).
        // 그래서 메일 대상은 장부를 거치기 전 목록으로 가른다(아래 mailUids, 2026-12-02 검토).
        // 그 푸시가 실패했어도(낡은 토큰 등) 메일로 다시 보내지는 않는다 — 장부는 보낸 것만 안다.
        const pushableUids = new Set(pushTargets.map((target) => target?.uid).filter(Boolean));
        const targets = await reserveNotificationDeliveriesByMemberDate(pushTargets, todayByUid, "habit-reminder");
        console.log(`sendStreakAlert: ${targets.length} targets / ${pushTargets.length - targets.length} already pushed today (no mail)`);
        await sendLocalizedMulticast(targets, (locale) => {
            const streakUrl = buildLocalizedAppPath(locale, "diet", { focus: "upload", source: "streak-alert" });
            if (normalizeLocale(locale) === "en") {
                return {
                    title: "Time to keep your streak alive",
                    body: "Record now to protect the momentum you have built.",
                    tag: "streak-alert",
                    url: streakUrl,
                    actions: buildNotificationActions([
                        { action: "record-now", title: "Record now", url: streakUrl }
                    ])
                };
            }
            return {
                title: "연속 기록을 이어갈 시간이에요",
                body: "지금 기록하면 이어온 흐름을 지킬 수 있어요.",
                tag: "streak-alert",
                url: streakUrl,
                actions: buildNotificationActions([
                    { action: "record-now", title: "지금 기록", url: streakUrl }
                ])
            };
        });

        // 푸시가 닿는 사람은 여기서 뺀다. 같은 밤에 두 번 말을 걸지 않는다.
        // 오늘 습관 알림 푸시를 먼저 받은 회원도 뺀다 — 예전에는 장부에 막혀 푸시 목록에서 빠진 그 회원에게
        // 메일이 한 번 더 갔다.
        const mailUids = eligibleUserIds.filter((uid) => !pushableUids.has(uid));
        // 메일의 '7일에 한 번' 창은 한국 날짜로 센다. 하루 차이는 7일 창에서 두 번 보내거나
        // 빠뜨리는 일을 만들지 않는다. 같은 날 두 번은 위의 회원 날짜 장부가 막는다.
        await sendStreakAlertEmails(mailUids, getTodayKST());
        /*
            sendJobs.map(j => j.token),
            sendJobs.map(j => j.uid),
            "🔥 연속 습관 달성이 끊길 위기!",
            "지금 기록하면 연속 달성을 지킬 수 있어요",
            "streak-alert"
        ); */
    }
);

// 식단 방법 알림 — 고정 시각 cron 4개를 대체한다.
// 30분마다 돌면서 각 사용자가 설정한 식사 창에 맞춰 보낸다(시작 / 종료 30분 전).
// 창을 설정하지 않은 사용자는 메서드 기본값이 적용되어 기존과 같은 시각에 받는다
// (간헐적 단식 12:00·19:30, 그 외 11:30·17:30).
exports.sendDietProgramWindowReminders = onSchedule(
    { schedule: "0,30 * * * *", region: "asia-northeast3", timeZone: "UTC" },
    async () => {
        const now = Date.now();
        // 로그에 남기는 한국 시각 버킷. 알림 판단은 회원 시각으로 한다(resolveDietReminderKindForMember).
        const bucketMinutes = toReminderBucketMinutes(getMemberMinutesOfDay({}, now));

        const eligibleUsers = await getDietReminderEligibleUsers();
        if (eligibleUsers.length === 0) {
            console.log(`diet-program-window[${bucketMinutes}]: no eligible users`);
            return;
        }

        const memberByUid = new Map(eligibleUsers.map(({ uid, member }) => [uid, member]));
        const startUsers = [];
        const closeUsers = [];
        const todayByUid = new Map();
        eligibleUsers.forEach((entry) => {
            if (isWithinTimeZoneChangeQuietPeriod(entry.member, now)) return;
            const kind = resolveDietReminderKindForMember(entry.preference, entry.member, now);
            if (!kind) return;
            todayByUid.set(entry.uid, getMemberToday(entry.member, now));
            if (kind === "start") startUsers.push(entry);
            else if (kind === "close") closeUsers.push(entry);
        });

        if (startUsers.length === 0 && closeUsers.length === 0) {
            console.log(`diet-program-window[${bucketMinutes}]: nothing scheduled`);
            return;
        }

        // 창 값이 사용자마다 다르므로 본문 시각도 사용자별로 만든다 → 같은 창끼리 묶어 발송.
        const groupByWindow = (entries) => {
            const groups = new Map();
            entries.forEach((entry) => {
                const window = resolveDietEatingWindow(entry.preference);
                const key = `${window.startMinutes}_${window.endMinutes}`;
                if (!groups.has(key)) groups.set(key, { window, uids: [] });
                groups.get(key).uids.push(entry.uid);
            });
            return [...groups.values()];
        };

        for (const { window, uids } of groupByWindow(startUsers)) {
            const startLabel = formatDietWindowLabel(window.startMinutes);
            const endLabel = formatDietWindowLabel(window.endMinutes);
            await sendDietProgramReminder({
                userIds: uids,
                todayByUid,
                memberByUid,
                title: "식사 시간이 열렸어요",
                titleEn: "Your eating window is open",
                body: `${startLabel}부터 ${endLabel}까지 식사할 수 있어요. 첫 식사는 단백질과 채소부터 시작해보세요.`,
                bodyEn: `You can eat from ${startLabel} to ${endLabel}. Try starting with protein and vegetables.`,
                tag: "diet-program-window-start",
                focus: "lunch"
            });
        }

        for (const { window, uids } of groupByWindow(closeUsers)) {
            const endLabel = formatDietWindowLabel(window.endMinutes);
            await sendDietProgramReminder({
                userIds: uids,
                todayByUid,
                memberByUid,
                slot: "dinner",
                title: "오늘 식사 마감이 가까워졌어요",
                titleEn: "Your eating window is closing soon",
                body: `${endLabel} 전에 식사를 마무리해보세요.`,
                bodyEn: `Try to finish eating before ${endLabel}.`,
                tag: "diet-program-window-close",
                focus: "dinner"
            });
        }
    }
);

/**
 * 전체 푸시 알림 발송 (관리자 전용)
 */
exports.sendBroadcastNotification = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");
        const adminDoc = await db.doc(`admins/${uid}`).get();
        if (!adminDoc.exists) throw new HttpsError("permission-denied", "관리자 권한 필요");

        const { title, body } = request.data;
        if (!title || !body) throw new HttpsError("invalid-argument", "제목과 내용 필요");
        // 영어 회원에게는 영어 칸으로 보낸다. 영어 칸이 비면 영어 회원에게는 보내지 않는다
        // (2026-10-23 대표 결정, 해외 3단계 E6-1). 제목·내용 중 하나만 쓴 영어는 받지 않는다.
        const titleEn = String(request.data?.titleEn || "").trim();
        const bodyEn = String(request.data?.bodyEn || "").trim();
        if (Boolean(titleEn) !== Boolean(bodyEn)) {
            throw new HttpsError("invalid-argument", "영어 제목과 내용을 둘 다 쓰거나 둘 다 비워 주세요");
        }

        const targets = await collectAllPushTargets();
        if (targets.length === 0) return { sentCount: 0, koCount: 0, enCount: 0, skippedEnCount: 0 };
        const grouped = groupPushTargetsByLocale(await hydratePushTargetLocales(targets));
        const sendEnglish = Boolean(titleEn && bodyEn);
        if (grouped.ko.length) {
            await sendMulticast(grouped.ko, { title, body, tag: "broadcast", url: buildAppPath("dashboard") });
        }
        if (sendEnglish && grouped.en.length) {
            await sendMulticast(grouped.en, { title: titleEn, body: bodyEn, tag: "broadcast", url: buildLocalizedAppPath("en", "dashboard") });
        }
        const koCount = grouped.ko.length;
        const enCount = sendEnglish ? grouped.en.length : 0;
        const skippedEnCount = sendEnglish ? 0 : grouped.en.length;
        console.log(`sendBroadcastNotification: ko ${koCount}, en ${enCount}, en skipped ${skippedEnCount}`);
        return { sentCount: koCount + enCount, koCount, enCount, skippedEnCount };
    }
);

/**
 * 포인트 수동 지급/차감 (관리자 전용)
 */
exports.adjustUserCoins = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인 필요");
        const adminDoc = await db.doc(`admins/${uid}`).get();
        if (!adminDoc.exists) throw new HttpsError("permission-denied", "관리자 권한 필요");

        const { targetUid, amount, reason } = request.data;
        if (!targetUid) throw new HttpsError("invalid-argument", "대상 유저 필요");
        if (!amount || typeof amount !== "number") throw new HttpsError("invalid-argument", "유효한 포인트 값 필요");
        if (!reason) throw new HttpsError("invalid-argument", "사유 필요");

        const targetRef = db.doc(`users/${targetUid}`);
        const targetSnap = await targetRef.get();
        if (!targetSnap.exists) throw new HttpsError("not-found", "유저를 찾을 수 없음");

        await targetRef.set({ coins: FieldValue.increment(amount) }, { merge: true });

        // 조정 이력 기록
        await db.collection("pointAdjustments").add({
            targetUid,
            amount,
            reason,
            adjustedBy: uid,
            adjustedAt: FieldValue.serverTimestamp()
        });

        console.log(`adjustUserCoins: ${targetUid} ${amount > 0 ? '+' : ''}${amount}P (${reason}) by ${uid}`);
        return { success: true };
    }
);

// ========================================
// EXERCISE HABIT GROUPS
// ========================================

// 2026-11-08 대표: "두개면 한달에 2000p씩 더 줘야하니 부담스러워." 한 번에 한 모임.
// 이미 두 모임에 든 회원(8명)은 그대로 두고, 새로 들어가는 것부터 막는다.
const MAX_HABIT_GROUP_MEMBERSHIPS = 1;
const EXERCISE_GROUP_ENTRY_FEE_POINTS = 200;
// 2026-11-08 대표 결정: 모든 소모임을 런비커스 모임과 같은 4주 규칙으로 (예전 120일 안에 100번, 3,000P).
// 2026-11-23 대표: 회원이 빠르게 늘어 완주 보상을 1,000P → 500P 로. 런비커스는 제휴 약속이라 1,000P 그대로
// (아래 rules). 이미 시작한 바퀴는 시작할 때 적어 둔 금액으로 준다(getHabitGroupRoundRewardPoints).
const EXERCISE_GROUP_REWARD_TARGET = 14;
const EXERCISE_GROUP_REWARD_POINTS = 500;
const EXERCISE_GROUP_REWARD_WINDOW_DAYS = 28;
const EXERCISE_GROUP_DEFAULT_RULES = Object.freeze({
    entryFeePoints: EXERCISE_GROUP_ENTRY_FEE_POINTS,
    rewardTarget: EXERCISE_GROUP_REWARD_TARGET,
    rewardPoints: EXERCISE_GROUP_REWARD_POINTS,
    windowDays: EXERCISE_GROUP_REWARD_WINDOW_DAYS,
});
const EXERCISE_HABIT_GROUPS = Object.freeze([
    {
        // 2026-11-07 대표 결정: 4주에 14번, 참가비 200P, 완주 1,000P. 달리기만 인정한다.
        // 인증은 회원이 쓰지 않고 서버가 기록을 보고 쓴다(syncRunningGroupCheckin).
        id: "exercise-runbickers",
        type: "exercise",
        title: "런비커스 모임",
        requirement: { kind: "running", minKm: 1, maxPaceMinPerKm: 12 },
        rules: { entryFeePoints: 200, rewardTarget: 14, rewardPoints: 1000, windowDays: 28 },
    },
    {
        id: "exercise-walking-10000",
        type: "exercise",
        title: "만보 걷기",
        requirement: { kind: "steps", minSteps: 10000 },
    },
    {
        id: "exercise-home-training",
        type: "exercise",
        title: "홈트 인증방",
        requirement: { kind: "exercise_record" },
    },
    {
        id: "exercise-gym-checkin",
        type: "exercise",
        title: "헬스장 출석",
        requirement: { kind: "exercise_record" },
    },
    {
        id: "exercise-running-club",
        type: "exercise",
        title: "러닝 클럽",
        requirement: { kind: "exercise_record" },
    },
]);
const EXERCISE_HABIT_GROUP_IDS = new Set(EXERCISE_HABIT_GROUPS.map(group => group.id));
const HABIT_GROUP_REVIEW_STATUSES = new Set(["pending", "approved", "rejected"]);
const HABIT_GROUP_LEADER_ROLES = new Set(["leader", "owner"]);

function getExerciseHabitGroup(groupId = "") {
    const normalizedId = String(groupId || "").trim();
    return EXERCISE_HABIT_GROUPS.find(group => group.id === normalizedId) || null;
}

function getHabitGroupRules(groupId = "") {
    return { ...EXERCISE_GROUP_DEFAULT_RULES, ...(getExerciseHabitGroup(groupId)?.rules || {}) };
}

// 한 바퀴의 완주 보상. 바퀴를 시작할 때 progress 에 적어 둔 금액이 그 바퀴의 약속이다.
// 규칙 금액이 바뀌어도(2026-11-23 1,000P → 500P) 이미 시작한 바퀴는 처음 금액으로 받는다.
//
// 단 1,000P 를 넘지 않는다. 11/8 이전 120일 규칙 때 적힌 3,000P 가 아직 진행 중인 문서에
// 남아 있다(운영 7건, 2026-11-23 확인). 11/8 결정으로 그 바퀴들도 1,000P 였으니 그대로 둔다.
const HABIT_GROUP_ROUND_REWARD_MAX_POINTS = 1000;
function getHabitGroupRoundRewardPoints(progress = {}, rules = {}) {
    const stored = Number(progress?.rewardPoints);
    if (!Number.isFinite(stored) || stored <= 0) return rules.rewardPoints;
    return Math.min(stored, HABIT_GROUP_ROUND_REWARD_MAX_POINTS);
}

function getHabitGroupMemberDocId(groupId = "", uid = "") {
    return `${String(groupId || "").trim()}_${String(uid || "").trim()}`;
}

function getHabitGroupCheckinDocId(groupId = "", dateStr = "", uid = "") {
    return `${String(groupId || "").trim()}_${String(dateStr || "").trim()}_${String(uid || "").trim()}`;
}

function getExerciseGroupRewardProgressDocId(groupId = "", uid = "") {
    return getHabitGroupMemberDocId(groupId, uid);
}

function normalizeDateArray(values = []) {
    return [...new Set((Array.isArray(values) ? values : [])
        .map(value => String(value || "").trim())
        .filter(Boolean))]
        .sort();
}

function isKstDateString(value = "") {
    return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(value || "").trim());
}

function getHabitGroupDisplayName(request) {
    // 모임장에게 보이는 이름이라 메일 주소로 대신하지 않는다.
    return (cleanPublicName(request.data?.displayName)
        || cleanPublicName(request.auth?.token?.name)
        || "회원").slice(0, 40);
}

function getHabitGroupPhotoUrl(request) {
    const url = String(request.data?.photoURL || request.auth?.token?.picture || "").trim();
    return url.startsWith("https://") ? url.slice(0, 500) : null;
}

function normalizeHabitGroupReviewStatus(status = "pending") {
    const normalized = String(status || "pending").trim();
    return HABIT_GROUP_REVIEW_STATUSES.has(normalized) ? normalized : "pending";
}

function normalizeHabitGroupCheckinForProgress(data = null) {
    if (!data || typeof data !== "object") return null;
    const groupId = String(data.groupId || "").trim();
    const uid = String(data.uid || "").trim();
    const date = String(data.date || "").trim();
    if (!EXERCISE_HABIT_GROUP_IDS.has(groupId) || !uid || !isKstDateString(date)) return null;
    return {
        groupId,
        uid,
        date,
        reviewStatus: normalizeHabitGroupReviewStatus(data.reviewStatus),
        countsTowardReward: data.countsTowardReward !== false,
    };
}

function removeHabitGroupDate(progress, date) {
    if (!date) return;
    ["submittedDates", "approvedDates", "pendingDates", "rejectedDates"].forEach(key => {
        progress[key] = normalizeDateArray(progress[key]).filter(item => item !== date);
    });
}

function addHabitGroupDate(progress, key, date) {
    if (!date) return;
    progress[key] = normalizeDateArray([...normalizeDateArray(progress[key]), date]);
}

function isHabitGroupDateInWindow(date, progress) {
    if (!date) return false;
    const startedDate = String(progress.startedDate || "").trim();
    const windowEndDate = String(progress.windowEndDate || "").trim();
    if (startedDate && date < startedDate) return false;
    if (windowEndDate && date > windowEndDate) return false;
    return true;
}

function applyHabitGroupProgressMutation(progress = {}, previousCheckin = null, nextCheckin = null) {
    const next = {
        ...progress,
        submittedDates: normalizeDateArray(progress.submittedDates),
        approvedDates: normalizeDateArray(progress.approvedDates),
        pendingDates: normalizeDateArray(progress.pendingDates),
        rejectedDates: normalizeDateArray(progress.rejectedDates),
    };

    if (previousCheckin?.date) {
        removeHabitGroupDate(next, previousCheckin.date);
    }

    if (nextCheckin?.date && isHabitGroupDateInWindow(nextCheckin.date, next)) {
        const reviewStatus = normalizeHabitGroupReviewStatus(nextCheckin.reviewStatus);
        if (nextCheckin.countsTowardReward !== false && (reviewStatus === "pending" || reviewStatus === "approved")) {
            addHabitGroupDate(next, "submittedDates", nextCheckin.date);
            addHabitGroupDate(next, reviewStatus === "approved" ? "approvedDates" : "pendingDates", nextCheckin.date);
        } else if (reviewStatus === "rejected") {
            addHabitGroupDate(next, "rejectedDates", nextCheckin.date);
        }
    }

    next.submittedDates = normalizeDateArray(next.submittedDates);
    next.approvedDates = normalizeDateArray(next.approvedDates);
    next.pendingDates = normalizeDateArray(next.pendingDates);
    next.rejectedDates = normalizeDateArray(next.rejectedDates);
    next.submittedCount = next.submittedDates.length;
    next.approvedCount = next.approvedDates.length;
    next.pendingCount = next.pendingDates.length;
    next.rejectedCount = next.rejectedDates.length;
    return next;
}

// ── 소모임 한 바퀴(round) ─────────────────────────────────────────────────
//
// 2026-10-03 제보: "소모임 기간 종료가 지났는데 계속 떠있네? 마무리하고 결과 알려주고
// 리워드 확인하는 절차가 나오고, 새로 소모임을 시작하는 절차가 필요하겠어."
//
// 진행 문서와 참가비·보상 원장은 회원·모임마다 하나뿐이었다. 그래서 기간이 끝나도
// 마무리할 길이 없었고(모임 칸 2개 중 하나를 계속 차지), 나갔다 다시 들어와도 끝난
// 창이 그대로였으며, 두 번째 바퀴의 보상은 원장 id 가 이미 있어 줄 수가 없었다.
//
// 이제 한 번 참여를 한 바퀴로 본다. 첫 바퀴의 원장 id 는 예전 그대로 두고(이미
// 지급된 기록과 이어진다), 두 번째부터는 바퀴 시작일을 붙인다.
function getHabitGroupRoundLedgerId(kind, groupId, uid, progress = {}) {
    const base = `exercise_group_${kind}_${groupId}_${uid}`;
    const round = Number(progress.round || 1) || 1;
    return round > 1 ? `${base}_${progress.startedDate}` : base;
}

// 이 바퀴가 끝났는가 — 기간이 지났거나, 보상을 이미 받았다.
function isHabitGroupRoundOver(progress = {}, todayStr = getCurrentKstDateString()) {
    if (!progress || typeof progress !== "object") return false;
    if (progress.finishedAt) return true;
    if (String(progress.rewardStatus || "") === "paid") return true;
    const windowEndDate = String(progress.windowEndDate || "").trim();
    return !!windowEndDate && todayStr > windowEndDate;
}

// 이 바퀴의 4주가 아직 진행 중인가(2026-11-22 대표: "4주 끝날 때까지 소모임 탈퇴 안 되게").
// 14번을 일찍 채워 보상을 받았어도 4주가 끝날 때까지는 마무리를 받지 않는다 —
// 나간 뒤 다른 모임에 들어가려다 "보상 받은 4주가 끝나야" 로 막히는 일이 생기지 않게.
// 나가기는 2026-12-09 대표 결정으로 보상 전이면 된다 — getHabitGroupLeaveLock 이 이 4주 안에서 두 경우만 잠근다.
function isHabitGroupWindowOpen(progress = {}, todayStr = getCurrentKstDateString()) {
    if (!progress || typeof progress !== "object" || progress.finishedAt) return false;
    const windowEndDate = String(progress.windowEndDate || "").trim();
    return !!windowEndDate && todayStr <= windowEndDate;
}

// 보상을 받은 바퀴 가운데 오늘 아직 끝나지 않은 것의 마지막 날. 없으면 "".
function findPaidHabitGroupWindowEnd(progressList = [], todayStr = getCurrentKstDateString()) {
    return (Array.isArray(progressList) ? progressList : [])
        .filter((progress) => String(progress?.rewardStatus || "") === "paid")
        .map((progress) => String(progress?.windowEndDate || "").trim())
        .filter((windowEndDate) => isKstDateString(windowEndDate) && windowEndDate >= todayStr)
        .sort()
        .pop() || "";
}

// 다른 모임에서 보상을 받은 4주와 기간이 겹치는, 아직 마무리하지 않은 바퀴인가.
// 보상 전에 나갈 수 있게 되면서(2026-12-09) 나간 모임의 4주가 열린 채 남는다. 그 바퀴를 그대로 이어 하면
// 같은 4주의 운동으로 보상을 또 받는다 — 모임 넷을 걸어 두면 14일 운동으로 2,500P (2026-12-10 운영 전 검토에서 재현).
// 오늘 날짜는 보지 않는다: 같은 날 끝난 바퀴도 닫아 두지 않으면 시간대를 바꿔 하루 되돌아갔을 때 다시 열린다.
function overlapsPaidHabitGroupWindow(progress = {}, paidList = []) {
    const windowEndDate = String(progress?.windowEndDate || "").trim();
    if (!windowEndDate || progress.finishedAt || String(progress.rewardStatus || "") === "paid") return false;
    const startedDate = String(progress.startedDate || "").trim();
    return (Array.isArray(paidList) ? paidList : []).some((paid) => {
        const paidEnd = String(paid?.windowEndDate || "").trim();
        return String(paid?.rewardStatus || "") === "paid"
            && isKstDateString(paidEnd)
            && startedDate <= paidEnd
            && windowEndDate >= String(paid.startedDate || "").trim();
    });
}

// 마무리를 누르지 않은 바퀴를 닫을 때 rounds/ 에 남기는 기록.
function buildClosedHabitGroupRound(progress = {}, group, rules, finishedAt) {
    const rewardPaid = String(progress.rewardStatus || "") === "paid";
    return {
        groupId: group.id,
        groupTitle: group.title,
        round: Number(progress.round || 1) || 1,
        startedDate: progress.startedDate || null,
        windowEndDate: progress.windowEndDate || null,
        submittedCount: Number(progress.submittedCount || 0) || 0,
        approvedCount: Number(progress.approvedCount || 0) || 0,
        approvedDates: Array.isArray(progress.approvedDates) ? progress.approvedDates : [],
        target: rules.rewardTarget,
        rewardPaid,
        rewardPoints: rewardPaid ? getHabitGroupRoundRewardPoints(progress, rules) : 0,
        finishedAt,
    };
}

// 모임을 나갈 수 없는 까닭. "" 이면 나갈 수 있다.
// 2026-12-09 대표: 보상 전이면 어느 모임이든 참가비를 포기하고 나간다(참가비는 돌려주지 않는다 — 화면이 먼저 묻는다).
// 4주가 끝날 때까지 그대로 잠그는 경우 둘(tasks/2026-12-09_오류제보_대표결정_3건.md 3번):
//  - "rewarded": 14번을 채워 보상을 받은 4주 — 나가도 다른 모임에 못 들어간다(2026-11-08 "14일 채우고 탈퇴하고 다른 소모임 가입도 문제").
//  - "partner_cover": 런비커스 특별 초대(참가비 면제) 첫 4주 — 11-24 규칙(모임을 마쳐야 기본 앱으로)과 같은 까닭.
// 화면 js/habit-groups.js getHabitGroupLeaveLock 이 같은 규칙으로 단추를 잠근다.
function getHabitGroupLeaveLock(progress = null, member = null, groupId = "", todayStr = getCurrentKstDateString()) {
    if (!progress || !isHabitGroupWindowOpen(progress, todayStr)) return "";
    if (String(progress.rewardStatus || "") === "paid") return "rewarded";
    if (isPartnerCoverWaivedRound(member, groupId)) return "partner_cover";
    return "";
}

function buildInitialHabitGroupProgress({ groupId, uid, startDate = "" } = {}) {
    const startedDate = isKstDateString(startDate) ? startDate : getCurrentKstDateString();
    const rules = getHabitGroupRules(groupId);
    return {
        groupId,
        uid,
        startedDate,
        windowEndDate: addDaysToKstDateString(startedDate, rules.windowDays - 1),
        submittedDates: [],
        approvedDates: [],
        pendingDates: [],
        rejectedDates: [],
        submittedCount: 0,
        approvedCount: 0,
        pendingCount: 0,
        rejectedCount: 0,
        rewardStatus: "in_progress",
        entryFeePoints: rules.entryFeePoints,
        rewardPoints: rules.rewardPoints,
    };
}

async function assertHabitGroupReviewer(uid, email, groupId) {
    if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
    if (!getExerciseHabitGroup(groupId)) {
        throw new HttpsError("invalid-argument", "유효하지 않은 운동 소모임입니다.");
    }
    if (isBootstrapAdminEmail(email)) return true;

    const [adminSnap, memberSnap] = await Promise.all([
        db.doc(`admins/${uid}`).get(),
        db.doc(`habit_group_members/${getHabitGroupMemberDocId(groupId, uid)}`).get(),
    ]);
    if (adminSnap.exists) return true;

    const member = memberSnap.exists ? (memberSnap.data() || {}) : {};
    if (member.active !== false && HABIT_GROUP_LEADER_ROLES.has(String(member.role || "").trim())) {
        return true;
    }
    throw new HttpsError("permission-denied", "모임장 또는 관리자 권한이 필요합니다.");
}

exports.joinHabitGroup = onCall(
    { region: "asia-northeast3", maxInstances: 20, timeoutSeconds: 30 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const groupId = String(request.data?.groupId || "").trim();
        const group = getExerciseHabitGroup(groupId);
        if (!group) throw new HttpsError("invalid-argument", "유효하지 않은 운동 소모임입니다.");
        const rules = getHabitGroupRules(group.id);

        const email = normalizeEmail(request.auth?.token?.email);
        const memberRef = db.doc(`habit_group_members/${getHabitGroupMemberDocId(group.id, uid)}`);
        const progressRef = db.doc(`exercise_group_reward_progress/${getExerciseGroupRewardProgressDocId(group.id, uid)}`);
        const adminRef = db.doc(`admins/${uid}`);
        const userRef = db.doc(`users/${uid}`);
        const membershipQuery = db.collection("habit_group_members")
            .where("uid", "==", uid)
            .limit(20);
        const myProgressQuery = db.collection("exercise_group_reward_progress")
            .where("uid", "==", uid)
            .limit(20);
        const todayStr = await readMemberToday(uid);
        const now = FieldValue.serverTimestamp();
        const displayName = getHabitGroupDisplayName(request);
        const photoURL = getHabitGroupPhotoUrl(request);
        // 제휴 링크로 새로 가입한 회원(런비커스): 커버를 켜고 첫 4주 참가비를 면제한다(functions/partner-cover.js).
        const partnerCoverId = String(request.data?.partnerCover || "").trim();
        let accountCreatedMs = NaN;
        if (partnerCoverId) {
            try {
                accountCreatedMs = Date.parse((await admin.auth().getUser(uid)).metadata?.creationTime || "");
            } catch (error) {
                console.warn("[partnerCover] 계정 만든 때 읽기 실패:", error?.message || error);
            }
        }

        const result = await db.runTransaction(async (tx) => {
            const [membershipSnap, memberSnap, progressSnap, adminSnap, userSnap, myProgressSnap] = await Promise.all([
                tx.get(membershipQuery),
                tx.get(memberRef),
                tx.get(progressRef),
                tx.get(adminRef),
                tx.get(userRef),
                tx.get(myProgressQuery),
            ]);
            const previousProgress = progressSnap.exists ? (progressSnap.data() || {}) : null;

            const activeMemberships = [];
            membershipSnap.forEach(docSnap => {
                const data = docSnap.data() || {};
                if (data.active !== false && EXERCISE_HABIT_GROUP_IDS.has(String(data.groupId || "").trim())) {
                    activeMemberships.push({ id: docSnap.id, groupId: data.groupId });
                }
            });

            const alreadyActive = activeMemberships.some(item => item.groupId === group.id);
            if (!alreadyActive && activeMemberships.length >= MAX_HABIT_GROUP_MEMBERSHIPS) {
                throw new HttpsError(
                    "failed-precondition",
                    `운동 소모임은 최대 ${MAX_HABIT_GROUP_MEMBERSHIPS}개까지 동시에 참여할 수 있습니다.`
                );
            }

            // 보상을 받은 4주가 끝나기 전에는 어느 모임도 새로 시작하지 않는다. 14번을 일찍 채우고
            // 마무리한 뒤 다시 들어가거나 다른 모임으로 옮겨 한 달에 두 번 받는 길을 막는다(2026-11-08 대표).
            // 채우기 전에 나가 옮기는 것은 막지 않는다. 다만 보상을 받은 4주와 겹치는 다른 모임의 바퀴는
            // 이어 하지 못한다(overlapsPaidHabitGroupWindow) — 돌아오면 새 4주, 새 참가비다.
            const myProgressList = myProgressSnap.docs.map((docSnap) => docSnap.data() || {});
            if (!alreadyActive) {
                const waitUntil = findPaidHabitGroupWindowEnd(myProgressList, todayStr);
                if (waitUntil) {
                    throw new HttpsError(
                        "failed-precondition",
                        `보상을 받은 4주가 ${waitUntil}에 끝나요. 다음 소모임은 그다음 날부터 시작할 수 있어요.`
                    );
                }
            }

            const existingMember = memberSnap.exists ? (memberSnap.data() || {}) : {};
            const existingRole = String(existingMember.role || "").trim();
            const isAdminLeader = adminSnap.exists || isBootstrapAdminEmail(email);
            const role = HABIT_GROUP_LEADER_ROLES.has(existingRole) || isAdminLeader ? "leader" : "member";

            // 지난 바퀴가 끝났으면 새 바퀴다 — 새 4주, 새 참가비.
            const startsNewRound = !alreadyActive && !!previousProgress
                && (isHabitGroupRoundOver(previousProgress, todayStr)
                    || overlapsPaidHabitGroupWindow(previousProgress, myProgressList));
            // 보상을 받은 모임에 새 바퀴로 들어가면 그 보상 기록(기간)이 덮이므로, 겹치는 다른 바퀴는 지금 닫아 둔다.
            const spentProgressSnaps = alreadyActive ? [] : myProgressSnap.docs.filter((docSnap) => docSnap.id !== progressRef.id
                && overlapsPaidHabitGroupWindow(docSnap.data() || {}, myProgressList));
            const nextRound = startsNewRound
                ? (Number(previousProgress.round || 1) || 1) + 1
                : (Number(previousProgress?.round || 1) || 1);
            const roundProgress = startsNewRound
                ? { round: nextRound, startedDate: todayStr }
                : (previousProgress || { round: 1, startedDate: todayStr });
            const entryFeeRef = db.doc(`blockchain_transactions/${getHabitGroupRoundLedgerId("entry", group.id, uid, roundProgress)}`);
            const entryFeeSnap = await tx.get(entryFeeRef);
            const hasPaidEntryFee = entryFeeSnap.exists
                || (!startsNewRound && (existingMember.entryFeePaid === true
                    || Number(existingMember.entryFeePoints || 0) >= rules.entryFeePoints));
            const userData = userSnap.exists ? (userSnap.data() || {}) : {};
            const startsPartnerCover = !alreadyActive && shouldStartPartnerCover({
                partnerId: partnerCoverId,
                groupId: group.id,
                accountCreatedMs,
                existingCover: userData.partnerCover,
                hasPreviousProgress: !!previousProgress,
            });
            const shouldChargeEntryFee = !alreadyActive && !hasPaidEntryFee && !startsPartnerCover;
            // 「특별 초대 0P」로 눌렀는데 면제 조건이 아니면 참가비를 받지 않고 거절한다.
            if (partnerCoverId && shouldChargeEntryFee) {
                throw new HttpsError("failed-precondition", "특별 초대는 가입 3일 안에 처음 모임에 들어올 때만 받을 수 있어요.");
            }
            const currentCoins = Number(userData.coins || 0) || 0;

            if (shouldChargeEntryFee && currentCoins < rules.entryFeePoints) {
                throw new HttpsError(
                    "failed-precondition",
                    `소모임 참여에는 ${rules.entryFeePoints}P가 필요합니다. 현재 ${currentCoins}P예요.`
                );
            }

            if (shouldChargeEntryFee) {
                tx.set(userRef, {
                    coins: FieldValue.increment(-rules.entryFeePoints),
                }, { merge: true });
                tx.set(entryFeeRef, {
                    userId: uid,
                    uid,
                    type: "exercise_group_entry",
                    groupId: group.id,
                    groupTitle: group.title,
                    pointsUsed: rules.entryFeePoints,
                    entryFeePoints: rules.entryFeePoints,
                    round: nextRound,
                    date: todayStr,
                    timestamp: now,
                    status: "success",
                }, { merge: false });
            }

            const entryFeeStatus = shouldChargeEntryFee || hasPaidEntryFee
                ? "paid"
                : startsPartnerCover
                ? "partner_cover_waived"
                : String(existingMember.entryFeeStatus || "grandfathered").trim();

            if (startsPartnerCover) {
                tx.set(userRef, {
                    partnerCover: {
                        id: partnerCoverId,
                        groupId: group.id,
                        status: "active",
                        startedAt: now,
                        startedDate: todayStr,
                    },
                }, { merge: true });
            }

            tx.set(memberRef, {
                groupId: group.id,
                groupType: "exercise",
                groupTitle: group.title,
                uid,
                displayName,
                photoURL,
                active: true,
                role,
                joinedAt: alreadyActive && existingMember.joinedAt ? existingMember.joinedAt : now,
                leftAt: FieldValue.delete(),
                rewardProgressId: progressRef.id,
                entryFeePoints: shouldChargeEntryFee || hasPaidEntryFee
                    ? rules.entryFeePoints
                    : Number(existingMember.entryFeePoints || 0) || 0,
                entryFeePaid: shouldChargeEntryFee || hasPaidEntryFee,
                entryFeeStatus,
                entryFeePaidAt: shouldChargeEntryFee ? now : (existingMember.entryFeePaidAt || FieldValue.delete()),
                updatedAt: now,
            }, { merge: true });

            if (startsNewRound && !previousProgress.finishedAt) {
                // "마무리" 를 누르지 않고 나갔다가 다시 들어온 경우. 지난 바퀴 기록을 여기서 남긴다.
                tx.set(
                    progressRef.collection("rounds").doc(String(previousProgress.startedDate || nextRound - 1)),
                    buildClosedHabitGroupRound(previousProgress, group, rules, now)
                );
            }
            for (const spentSnap of spentProgressSnaps) {
                const spent = spentSnap.data() || {};
                const spentGroup = getExerciseHabitGroup(spent.groupId);
                if (spentGroup) {
                    tx.set(
                        spentSnap.ref.collection("rounds").doc(String(spent.startedDate || spent.round || 1)),
                        buildClosedHabitGroupRound(spent, spentGroup, getHabitGroupRules(spentGroup.id), now)
                    );
                }
                tx.set(spentSnap.ref, { rewardStatus: "expired", finishedAt: now, updatedAt: now }, { merge: true });
            }
            if (!progressSnap.exists || startsNewRound) {
                // 새 바퀴는 지난 바퀴의 날짜·횟수를 하나도 이어받지 않는다(덮어쓴다).
                // 지난 바퀴는 마무리할 때 rounds/ 아래에 남겨 두었다.
                tx.set(progressRef, {
                    ...buildInitialHabitGroupProgress({ groupId: group.id, uid, startDate: todayStr }),
                    round: nextRound,
                    startedAt: now,
                    createdAt: progressSnap.exists ? (previousProgress.createdAt || now) : now,
                    updatedAt: now,
                });
            } else {
                // 같은 바퀴에 다시 들어온 경우 — 보상 금액은 바퀴를 시작할 때 정해졌으니 덮지 않는다.
                tx.set(progressRef, {
                    groupId: group.id,
                    uid,
                    entryFeePoints: rules.entryFeePoints,
                    rewardPoints: getHabitGroupRoundRewardPoints(previousProgress, rules),
                    updatedAt: now,
                }, { merge: true });
            }

            return {
                groupId: group.id,
                round: nextRound,
                newRound: startsNewRound,
                activeCount: alreadyActive ? activeMemberships.length : activeMemberships.length + 1,
                role,
                entryFeeCharged: shouldChargeEntryFee,
                entryFeePoints: rules.entryFeePoints,
                rewardPoints: (!progressSnap.exists || startsNewRound)
                    ? rules.rewardPoints
                    : getHabitGroupRoundRewardPoints(previousProgress, rules),
                coins: shouldChargeEntryFee ? currentCoins - rules.entryFeePoints : currentCoins,
                partnerCoverStarted: startsPartnerCover ? partnerCoverId : null,
            };
        });

        // 달리고 나서 모임에 들어온 날도 그날 달리기를 인증으로 친다.
        if (group.requirement?.kind === "running") {
            const todayLogSnap = await db.doc(`daily_logs/${uid}_${todayStr}`).get();
            if (todayLogSnap.exists) {
                await writeRunningGroupCheckin(group, uid, todayStr, todayLogSnap.data()).catch((error) => {
                    console.error("[joinHabitGroup] 오늘 달리기 인증 실패:", error?.message || error);
                });
            }
        }

        return {
            success: true,
            ...result,
            target: rules.rewardTarget,
            maxMemberships: MAX_HABIT_GROUP_MEMBERSHIPS,
        };
    }
);

// 한 바퀴를 마무리한다. 기간이 지났거나 보상을 받은 바퀴만 — 진행 중인 바퀴를
// 그만두는 것은 "나가기" 다. 결과를 rounds/ 에 남기고 모임 칸을 비운다.
exports.finishHabitGroup = onCall(
    { region: "asia-northeast3", maxInstances: 20, timeoutSeconds: 30 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const groupId = String(request.data?.groupId || "").trim();
        const group = getExerciseHabitGroup(groupId);
        if (!group) throw new HttpsError("invalid-argument", "유효하지 않은 운동 소모임입니다.");
        const rules = getHabitGroupRules(group.id);

        const memberRef = db.doc(`habit_group_members/${getHabitGroupMemberDocId(group.id, uid)}`);
        const progressRef = db.doc(`exercise_group_reward_progress/${getExerciseGroupRewardProgressDocId(group.id, uid)}`);
        const todayStr = await readMemberToday(uid);
        const now = FieldValue.serverTimestamp();

        return db.runTransaction(async (tx) => {
            const [memberSnap, progressSnap] = await Promise.all([tx.get(memberRef), tx.get(progressRef)]);
            if (!progressSnap.exists) throw new HttpsError("failed-precondition", "마무리할 소모임 기록이 없어요.");
            const progress = progressSnap.data() || {};
            if (!isHabitGroupRoundOver(progress, todayStr)) {
                throw new HttpsError("failed-precondition", `아직 기간이 남아 있어요. 기간이 끝나거나 ${rules.rewardTarget}번을 채우면 마무리할 수 있어요.`);
            }
            if (isHabitGroupWindowOpen(progress, todayStr)) {
                throw new HttpsError("failed-precondition", `4주가 ${progress.windowEndDate}에 끝나면 마무리하고 다음 소모임을 시작할 수 있어요.`);
            }
            const payoutRef = db.doc(`blockchain_transactions/${getHabitGroupRoundLedgerId("reward", group.id, uid, progress)}`);
            const payoutSnap = await tx.get(payoutRef);

            const rewardPaid = String(progress.rewardStatus || "") === "paid" || payoutSnap.exists;
            const round = Number(progress.round || 1) || 1;
            const summary = {
                groupId: group.id,
                groupTitle: group.title,
                round,
                startedDate: progress.startedDate || null,
                windowEndDate: progress.windowEndDate || null,
                submittedCount: Number(progress.submittedCount || 0) || 0,
                approvedCount: Number(progress.approvedCount || 0) || 0,
                target: rules.rewardTarget,
                rewardPaid,
                rewardPoints: rewardPaid ? getHabitGroupRoundRewardPoints(progress, rules) : 0,
            };

            tx.set(progressRef.collection("rounds").doc(String(progress.startedDate || round)), {
                ...summary,
                approvedDates: Array.isArray(progress.approvedDates) ? progress.approvedDates : [],
                finishedAt: now,
            });
            tx.set(progressRef, {
                rewardStatus: rewardPaid ? "paid" : "expired",
                finishedAt: now,
                updatedAt: now,
            }, { merge: true });
            if (memberSnap.exists) {
                tx.set(memberRef, {
                    active: false,
                    leftAt: now,
                    finishedAt: now,
                    lastRound: summary,
                    updatedAt: now,
                }, { merge: true });
            }
            return { success: true, ...summary };
        });
    }
);

exports.leaveHabitGroup = onCall(
    { region: "asia-northeast3", maxInstances: 20, timeoutSeconds: 30 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const groupId = String(request.data?.groupId || "").trim();
        const group = getExerciseHabitGroup(groupId);
        if (!group) throw new HttpsError("invalid-argument", "유효하지 않은 운동 소모임입니다.");

        const memberRef = db.doc(`habit_group_members/${getHabitGroupMemberDocId(group.id, uid)}`);
        const progressRef = db.doc(`exercise_group_reward_progress/${getExerciseGroupRewardProgressDocId(group.id, uid)}`);
        const todayStr = await readMemberToday(uid);

        // 2026-12-09 대표: 보상 전이면 참가비를 포기하고 나간다. 보상을 받은 4주와 런비커스 특별 초대 첫 4주만
        // 끝날 때까지 잠근다(getHabitGroupLeaveLock). 4주 안에 다시 들어오면 그 바퀴를 이어 세고 참가비를 다시 받지
        // 않는다(joinHabitGroup — 그 사이 다른 모임에서 보상을 받았으면 새 바퀴). 보상 지급(onHabitGroupCheckinWritten)과 엇갈리지 않게 한 트랜잭션에서 읽고 쓴다.
        return db.runTransaction(async (tx) => {
            const [memberSnap, progressSnap] = await Promise.all([tx.get(memberRef), tx.get(progressRef)]);
            if (!memberSnap.exists) {
                return { success: true, groupId: group.id, active: false };
            }
            const progress = progressSnap.exists ? (progressSnap.data() || {}) : null;
            const lock = getHabitGroupLeaveLock(progress, memberSnap.data() || {}, group.id, todayStr);
            if (lock === "rewarded") {
                throw new HttpsError("failed-precondition", `보상을 받은 4주가 ${progress.windowEndDate}에 끝날 때까지는 모임을 나갈 수 없어요.`);
            }
            if (lock === "partner_cover") {
                throw new HttpsError("failed-precondition", `런비커스 첫 4주가 ${progress.windowEndDate}에 끝날 때까지는 모임을 나갈 수 없어요.`);
            }

            tx.set(memberRef, {
                groupId: group.id,
                groupType: "exercise",
                groupTitle: group.title,
                uid,
                active: false,
                leftAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
            }, { merge: true });

            return { success: true, groupId: group.id, active: false };
        });
    }
);

exports.reviewHabitGroupCheckin = onCall(
    { region: "asia-northeast3", maxInstances: 20, timeoutSeconds: 30 },
    async (request) => {
        const reviewerUid = request.auth?.uid;
        if (!reviewerUid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const groupId = String(request.data?.groupId || "").trim();
        const targetUid = String(request.data?.uid || request.data?.targetUid || "").trim();
        const date = String(request.data?.date || "").trim();
        const reviewStatus = normalizeHabitGroupReviewStatus(request.data?.reviewStatus);
        const reviewNote = String(request.data?.reviewNote || "").trim().slice(0, 500);
        const group = getExerciseHabitGroup(groupId);
        if (!group || !targetUid || !isKstDateString(date)) {
            throw new HttpsError("invalid-argument", "소모임, 회원, 날짜 정보가 필요합니다.");
        }
        if (reviewStatus === "pending") {
            throw new HttpsError("invalid-argument", "승인 또는 반려 상태만 선택할 수 있습니다.");
        }

        await assertHabitGroupReviewer(reviewerUid, request.auth?.token?.email, group.id);

        const checkinRef = db.doc(`habit_group_checkins/${getHabitGroupCheckinDocId(group.id, date, targetUid)}`);
        const checkinSnap = await checkinRef.get();
        if (!checkinSnap.exists) throw new HttpsError("not-found", "확인할 제출 기록이 없습니다.");

        const checkin = checkinSnap.data() || {};
        if (String(checkin.groupId || "") !== group.id || String(checkin.uid || "") !== targetUid) {
            throw new HttpsError("failed-precondition", "제출 기록 정보가 소모임과 일치하지 않습니다.");
        }

        const now = FieldValue.serverTimestamp();
        await checkinRef.set({
            reviewStatus,
            countsTowardReward: reviewStatus === "approved",
            reviewedBy: reviewerUid,
            reviewedAt: now,
            reviewNote: reviewNote || FieldValue.delete(),
            approvedAt: reviewStatus === "approved" ? now : FieldValue.delete(),
            rejectedAt: reviewStatus === "rejected" ? now : FieldValue.delete(),
            updatedAt: now,
        }, { merge: true });

        return { success: true, groupId: group.id, uid: targetUid, date, reviewStatus };
    }
);

exports.transferHabitGroupLeader = onCall(
    { region: "asia-northeast3", maxInstances: 10, timeoutSeconds: 30 },
    async (request) => {
        const currentLeaderUid = request.auth?.uid;
        if (!currentLeaderUid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");

        const groupId = String(request.data?.groupId || "").trim();
        const nextLeaderUid = String(request.data?.nextLeaderUid || request.data?.targetUid || "").trim();
        const group = getExerciseHabitGroup(groupId);
        if (!group || !nextLeaderUid) {
            throw new HttpsError("invalid-argument", "소모임과 새 모임장 정보가 필요합니다.");
        }

        await assertHabitGroupReviewer(currentLeaderUid, request.auth?.token?.email, group.id);

        const currentRef = db.doc(`habit_group_members/${getHabitGroupMemberDocId(group.id, currentLeaderUid)}`);
        const nextRef = db.doc(`habit_group_members/${getHabitGroupMemberDocId(group.id, nextLeaderUid)}`);
        const now = FieldValue.serverTimestamp();

        await db.runTransaction(async (tx) => {
            const [nextSnap, currentSnap] = await Promise.all([
                tx.get(nextRef),
                tx.get(currentRef),
            ]);
            if (!nextSnap.exists || nextSnap.data()?.active === false) {
                throw new HttpsError("failed-precondition", "새 모임장은 현재 참여 중인 회원이어야 합니다.");
            }

            tx.set(nextRef, {
                role: "leader",
                leaderGrantedAt: now,
                leaderGrantedBy: currentLeaderUid,
                updatedAt: now,
            }, { merge: true });

            if (currentSnap.exists && String(currentSnap.data()?.role || "") === "leader") {
                tx.set(currentRef, {
                    role: "member",
                    leaderTransferredAt: now,
                    leaderTransferredTo: nextLeaderUid,
                    updatedAt: now,
                }, { merge: true });
            }
        });

        return { success: true, groupId: group.id, nextLeaderUid };
    }
);

// 제휴 커버 완주 뒤 묻는 창의 답(functions/partner-cover.js). release = 해빛스쿨 전체 앱, keep = 커버 유지.
// 회원 문서의 partnerCover 는 규칙 화이트리스트에 없어 여기서만 바꾼다.
exports.decidePartnerCover = onCall(
    { region: "asia-northeast3", maxInstances: 10, timeoutSeconds: 15 },
    async (request) => {
        const uid = request.auth?.uid;
        if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        const userRef = db.doc(`users/${uid}`);
        return db.runTransaction(async (tx) => {
            const snap = await tx.get(userRef);
            const userData = snap.exists ? (snap.data() || {}) : {};
            const cover = userData.partnerCover || null;
            // 기본 앱에서 런비커스 앱으로 다시 들어가기(2026-11-24 대표: /run 으로 와도 이미 모임 회원이라 바꿀 길이 없었다).
            if (request.data?.choice === "enter") {
                const partnerId = String(request.data?.partnerCover || "").trim();
                const def = getPartnerCover(partnerId);
                const memberSnap = def ? await tx.get(db.doc(`habit_group_members/${getHabitGroupMemberDocId(def.groupId, uid)}`)) : null;
                const entry = resolvePartnerCoverEntry(cover, {
                    partnerId,
                    isGroupMember: !!memberSnap?.exists && (memberSnap.data() || {}).active !== false,
                    clinicLinked: !!String(userData.clinicId || "").trim(),
                });
                if (entry === "invalid") throw new HttpsError("invalid-argument", "바꿀 전용 앱이 없어요.");
                if (entry === "not-member") throw new HttpsError("failed-precondition", "런비커스 모임에 먼저 참여해 주세요.");
                if (entry === "clinic") throw new HttpsError("failed-precondition", "병원 건강수첩과 런비커스 앱은 한 번에 하나만 쓸 수 있어요. 병원 연결을 먼저 끊어 주세요.");
                if (entry === "noop") return { success: true, status: "active", partnerCover: def.id };
                const now = FieldValue.serverTimestamp();
                tx.set(userRef, {
                    partnerCover: {
                        id: def.id,
                        groupId: def.groupId,
                        status: "active",
                        enteredAt: now,
                        // 지난번에 이미 완주했으면 「전체 앱으로 바꿀까요」를 다시 묻지 않는다.
                        ...(cover?.id === def.id && cover?.completedAt ? { keptAt: now } : {}),
                    },
                }, { merge: true });
                return { success: true, status: "active", partnerCover: def.id };
            }
            // 기본 해빛스쿨로는 이벤트(4주 모임)를 마친 뒤에 바꾼다(2026-11-24 대표). 달리기 모임은 그대로 이어진다.
            const def = getPartnerCover(cover?.id);
            const [progressSnap, groupMemberSnap] = def
                ? await Promise.all([
                    tx.get(db.doc(`exercise_group_reward_progress/${getExerciseGroupRewardProgressDocId(def.groupId, uid)}`)),
                    tx.get(db.doc(`habit_group_members/${getHabitGroupMemberDocId(def.groupId, uid)}`)),
                ])
                : [null, null];
            const progress = progressSnap?.exists ? (progressSnap.data() || {}) : null;
            const todayStr = await readMemberToday(uid);
            // 모임 진행이 없으면(모임에 들어가지 않았으면) 마칠 이벤트도 없다.
            // 보상 전에 모임을 나갔어도 끝났다(2026-12-09 대표: 참가비를 내고 들어온 회원은 보상 전이면 나갈 수 있다) —
            // 모임 없이 런비커스 앱에 4주 끝까지 갇히지 않게. 특별 초대 첫 4주는 나갈 수 없으니 여기 들지 않는다.
            const leftGroup = !groupMemberSnap?.exists || (groupMemberSnap.data() || {}).active === false;
            const eventFinished = !progress || leftGroup || isHabitGroupRoundOver(progress, todayStr);
            const decision = resolvePartnerCoverDecision(cover, request.data?.choice, { eventFinished });
            if (decision === "invalid") throw new HttpsError("invalid-argument", "바꿀 전용 앱이 없어요.");
            if (decision === "locked") {
                const windowEndDate = String(progress?.windowEndDate || "").trim();
                throw new HttpsError("failed-precondition", windowEndDate
                    ? `런비커스 4주 모임이 ${windowEndDate}에 끝나요. 그다음 날부터 기본 해빛스쿨로 바꿀 수 있어요.`
                    : "런비커스 4주 모임을 마친 뒤에 기본 해빛스쿨로 바꿀 수 있어요.");
            }
            if (decision === "noop") return { success: true, status: cover.status };
            const now = FieldValue.serverTimestamp();
            tx.set(userRef, {
                partnerCover: decision === "release"
                    ? { status: "released", releasedAt: now }
                    : { keptAt: now },
            }, { merge: true });
            return { success: true, status: decision === "release" ? "released" : "active" };
        });
    }
);

exports.onHabitGroupCheckinWritten = onDocumentWritten(
    { document: "habit_group_checkins/{checkinId}", region: "asia-northeast3", maxInstances: 30, timeoutSeconds: 30 },
    async (event) => {
        const before = normalizeHabitGroupCheckinForProgress(event.data?.before?.data());
        const after = normalizeHabitGroupCheckinForProgress(event.data?.after?.data());
        const target = after || before;
        if (!target) return;
        // 대기로 들어온 인증은 그날 기록이 기준을 넘으면 서버가 승인한다. 승인 쓰기가 이 함수를
        // 다시 부르고, 진행·보상은 그때 센다.
        if (after?.reviewStatus === "pending") {
            const approved = await approveAutoGroupCheckin(event.data.after.ref).catch((error) => {
                console.error("[autoGroupCheckin] 승인 실패:", error?.message || error);
                return false;
            });
            if (approved) return;
        }
        const rules = getHabitGroupRules(target.groupId);

        const progressRef = db.doc(`exercise_group_reward_progress/${getExerciseGroupRewardProgressDocId(target.groupId, target.uid)}`);
        const memberRef = db.doc(`habit_group_members/${getHabitGroupMemberDocId(target.groupId, target.uid)}`);
        const userRef = db.doc(`users/${target.uid}`);
        const todayStr = await readMemberToday(target.uid);
        const now = FieldValue.serverTimestamp();

        await db.runTransaction(async (tx) => {
            const [progressSnap, memberSnap, userSnap] = await Promise.all([
                tx.get(progressRef),
                tx.get(memberRef),
                tx.get(userRef),
            ]);
            // 보상 원장 id 는 바퀴마다 다르다 (getHabitGroupRoundLedgerId).
            const payoutRef = db.doc(`blockchain_transactions/${getHabitGroupRoundLedgerId(
                "reward", target.groupId, target.uid, progressSnap.exists ? (progressSnap.data() || {}) : {}
            )}`);
            const payoutSnap = await tx.get(payoutRef);

            if (!progressSnap.exists && !after) return;
            const memberData = memberSnap.exists ? (memberSnap.data() || {}) : {};
            if (after && (!memberSnap.exists || memberData.active === false)) return;

            const baseProgress = progressSnap.exists
                ? (progressSnap.data() || {})
                : buildInitialHabitGroupProgress({ groupId: target.groupId, uid: target.uid, startDate: target.date });
            const progress = applyHabitGroupProgressMutation(baseProgress, before, after);
            const roundRewardPoints = getHabitGroupRoundRewardPoints(baseProgress, rules);
            const group = getExerciseHabitGroup(target.groupId);
            const windowEndDate = String(progress.windowEndDate || "").trim();
            const shouldPay = progress.approvedCount >= rules.rewardTarget
                && String(baseProgress.rewardStatus || "") !== "paid"
                && !payoutSnap.exists;

            let rewardStatus = String(baseProgress.rewardStatus || "in_progress").trim();
            if (rewardStatus === "paid" || payoutSnap.exists) {
                rewardStatus = "paid";
            } else if (shouldPay) {
                rewardStatus = "paid";
            } else if (progress.approvedCount >= rules.rewardTarget) {
                rewardStatus = "pending_review";
            } else if (progress.submittedCount >= rules.rewardTarget) {
                rewardStatus = "pending_review";
            } else if (windowEndDate && todayStr > windowEndDate) {
                rewardStatus = "expired";
            } else {
                rewardStatus = "in_progress";
            }

            const progressPayload = {
                groupId: target.groupId,
                groupTitle: group?.title || null,
                uid: target.uid,
                startedDate: progress.startedDate || target.date,
                windowEndDate: progress.windowEndDate || addDaysToKstDateString(progress.startedDate || target.date, rules.windowDays - 1),
                submittedDates: progress.submittedDates,
                approvedDates: progress.approvedDates,
                pendingDates: progress.pendingDates,
                rejectedDates: progress.rejectedDates,
                submittedCount: progress.submittedCount,
                approvedCount: progress.approvedCount,
                pendingCount: progress.pendingCount,
                rejectedCount: progress.rejectedCount,
                rewardStatus,
                entryFeePoints: Number(baseProgress.entryFeePoints || rules.entryFeePoints) || rules.entryFeePoints,
                rewardPoints: roundRewardPoints,
                updatedAt: now,
            };
            if (!progressSnap.exists) {
                progressPayload.startedAt = now;
                progressPayload.createdAt = now;
            }
            if (rewardStatus === "paid" && !baseProgress.paidAt) {
                progressPayload.paidAt = now;
            }

            tx.set(progressRef, progressPayload, { merge: true });

            if (memberSnap.exists) {
                tx.set(memberRef, {
                    submittedCount: progress.submittedCount,
                    approvedCount: progress.approvedCount,
                    pendingCount: progress.pendingCount,
                    lastCheckinDate: after?.date || memberData.lastCheckinDate || null,
                    updatedAt: now,
                }, { merge: true });
            }

            if (shouldPay) {
                // 제휴 커버(런비커스) 회원이 4주 14번을 채웠다 — 다음에 앱을 열면 전체 앱으로 바꿀지 묻는다.
                const partnerCover = userSnap.exists ? (userSnap.data() || {}).partnerCover : null;
                const coverCompleted = shouldMarkPartnerCoverCompleted(partnerCover, target.groupId);
                tx.set(userRef, {
                    coins: FieldValue.increment(roundRewardPoints),
                    ...(coverCompleted ? { partnerCover: { completedAt: now } } : {}),
                }, { merge: true });
                tx.set(payoutRef, {
                    userId: target.uid,
                    uid: target.uid,
                    type: "exercise_group_reward",
                    groupId: target.groupId,
                    groupTitle: group?.title || null,
                    progressId: progressRef.id,
                    round: Number(baseProgress.round || 1) || 1,
                    rewardPoints: roundRewardPoints,
                    submittedCount: progress.submittedCount,
                    approvedCount: progress.approvedCount,
                    date: todayStr,
                    timestamp: now,
                    status: "success",
                }, { merge: false });
            }
        });
    }
);

// ── 달리기 모임 인증 ──────────────────────────────────────────
//
// 회원이 올린 러닝 앱 캡처에서 AI 가 읽은 거리·시간으로 서버가 인증을 쓴다. 분석이 저장보다
// 늦게 붙는 경우가 있어(백그라운드 업로드) 앱이 아니라 기록이 바뀔 때마다 여기서 본다.
// 그날 기록을 고쳐 기준 아래로 내려가면 인증도 지운다.
async function writeRunningGroupCheckin(group, uid, date, log) {
    const memberRef = db.doc(`habit_group_members/${getHabitGroupMemberDocId(group.id, uid)}`);
    const progressRef = db.doc(`exercise_group_reward_progress/${getExerciseGroupRewardProgressDocId(group.id, uid)}`);
    const [memberSnap, progressSnap] = await Promise.all([memberRef.get(), progressRef.get()]);
    const member = memberSnap.exists ? (memberSnap.data() || {}) : null;
    if (!member || member.active === false || !progressSnap.exists) return { written: false, reason: "not_member" };

    const progress = progressSnap.data() || {};
    if (isHabitGroupRoundOver(progress, await readMemberToday(uid))) return { written: false, reason: "round_over" };
    if (!isHabitGroupDateInWindow(date, progress)) return { written: false, reason: "out_of_window" };

    const checkinRef = db.doc(`habit_group_checkins/${getHabitGroupCheckinDocId(group.id, date, uid)}`);
    const checkinSnap = await checkinRef.get();
    const evaluation = evaluateRunningRecord(log?.exercise || {}, group.requirement);

    if (!evaluation.qualified) {
        if (checkinSnap.exists) await checkinRef.delete();
        return { written: false, reason: evaluation.reason };
    }

    const existing = checkinSnap.exists ? (checkinSnap.data() || {}) : null;
    if (existing
        && existing.reviewStatus === "approved"
        && Number(existing.runKm) === evaluation.distanceKm
        && Number(existing.runMinutes) === evaluation.durationMinutes) {
        return { written: false, reason: "unchanged" };
    }

    const now = FieldValue.serverTimestamp();
    await checkinRef.set({
        groupId: group.id,
        groupType: "exercise",
        groupTitle: group.title,
        uid,
        displayName: cleanPublicName(member.displayName) || "회원",
        photoURL: member.photoURL || null,
        date,
        dailyLogId: getHabitGroupMemberDocId(uid, date),
        source: "running",
        recordTab: "exercise",
        recordSource: "running",
        mediaThumbUrl: evaluation.imageThumbUrl,
        exerciseSummary: `${evaluation.distanceKm}km · ${evaluation.durationMinutes}분`,
        runKm: evaluation.distanceKm,
        runMinutes: evaluation.durationMinutes,
        paceMinPerKm: evaluation.paceMinPerKm,
        reviewStatus: "approved",
        countsTowardReward: true,
        rewardProgressId: progressRef.id,
        reviewedBy: "auto_running_rule",
        approvedAt: now,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
    }, { merge: true });
    return { written: true, reason: "" };
}

// 대기 중인 인증을 그날 기록으로 다시 본다. 승인했으면 true. 사람이 정한 것(승인·거절)은 건드리지 않는다.
async function approveAutoGroupCheckin(checkinRef) {
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(checkinRef);
        if (!snap.exists) return false;
        const checkin = snap.data() || {};
        if (String(checkin.reviewStatus || "") !== "pending") return false;
        const group = getExerciseHabitGroup(checkin.groupId);
        if (!group || !isAutoApprovedGroup(group)) return false;
        const uid = String(checkin.uid || "").trim();
        const date = String(checkin.date || "").trim();
        if (!uid || !isKstDateString(date)) return false;
        const logSnap = await tx.get(db.doc(`daily_logs/${getHabitGroupMemberDocId(uid, date)}`));
        if (!logSnap.exists) return false;
        const evaluation = evaluateAutoGroupRecord(logSnap.data() || {}, group.requirement);
        if (!evaluation.qualified) return false;
        const now = FieldValue.serverTimestamp();
        tx.update(checkinRef, {
            reviewStatus: "approved",
            countsTowardReward: true,
            reviewedBy: "auto_group_rule",
            reviewedAt: now,
            approvedAt: now,
            updatedAt: now,
        });
        return true;
    });
}

exports.syncRunningGroupCheckin = onDocumentWritten(
    { document: "daily_logs/{logId}", region: "asia-northeast3", maxInstances: 30, timeoutSeconds: 30 },
    async (event) => {
        const before = event.data?.before?.data() || null;
        const after = event.data?.after?.data() || null;
        const log = after || before;
        const uid = String(log?.userId || "").trim();
        const date = String(log?.date || "").trim();
        if (!uid || !isKstDateString(date)) return;
        // 포인트·썸네일 갱신으로도 불린다. 운동·걸음 칸이 그대로면 볼 것이 없다.
        const exerciseChanged = !before || !after || JSON.stringify(before.exercise || null) !== JSON.stringify(after.exercise || null);
        const stepsChanged = !before || !after || JSON.stringify(before.steps || null) !== JSON.stringify(after.steps || null);
        if (!exerciseChanged && !stepsChanged) return;

        for (const group of EXERCISE_HABIT_GROUPS) {
            if (group.requirement?.kind === "running") {
                if (exerciseChanged) await writeRunningGroupCheckin(group, uid, date, after);
                continue;
            }
            // 다른 모임은 앱이 쓴 대기 인증이 있을 때만 본다. AI 분석이 저장보다 늦게 붙는 경우를 받는다.
            if (!after || !isAutoApprovedGroup(group)) continue;
            const checkinRef = db.doc(`habit_group_checkins/${getHabitGroupCheckinDocId(group.id, date, uid)}`);
            await approveAutoGroupCheckin(checkinRef).catch((error) => {
                console.error("[autoGroupCheckin] 기록 갱신 뒤 승인 실패:", error?.message || error);
            });
        }
    }
);

// ========================================
// SOCIAL CHALLENGES
// ========================================

const CHALLENGE_TYPES    = ['group_goal', 'competition'];
const CHALLENGE_DURATIONS = [3, 7, 14];
const MAX_STAKE          = 200;
const GROUP_GOAL_THRESHOLD   = 0.7;   // 70% 달성 기준
const GROUP_GOAL_BONUS_PCT   = 0.2;   // 단체 목표 달성 보너스 20%
const COMPETITION_WIN_BONUS_PCT = 0.3; // 경쟁 승리 보너스 30%
const MIN_ACTIVITY_DAYS  = 5;          // 최소 활동 이력 (30일 내)
const CHALLENGE_EXPIRE_HOURS = 48;     // 초대 만료 시간

/** KST 오늘 날짜 (YYYY-MM-DD) */
function todayKST() {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
}

/** dateStr + n일 (YYYY-MM-DD) */
function addDaysKST(dateStr, n) {
    const d = new Date(dateStr + 'T00:00:00+09:00');
    d.setDate(d.getDate() + n);
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
}

/** 지난 30일 내 최소 N일 활동 이력 확인 */
async function hasMinActivity(uid, minDays = MIN_ACTIVITY_DAYS) {
    const thirtyDaysAgo = addDaysKST(await readMemberToday(uid), -30);
    const snap = await db.collection('daily_logs')
        .where('userId', '==', uid)
        .where('date', '>=', thirtyDaysAgo)
        .limit(minDays)
        .get();
    return snap.size >= minDays;
}

/**
 * createSocialChallenge — 챌린지 생성
 */
exports.createSocialChallenge = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인 필요");
        throw new HttpsError(
            "failed-precondition",
            "친구 챌린지 신규 생성은 소모임 시스템으로 전환되어 종료되었습니다."
        );
        const uid = request.auth.uid;
        const { type, inviteeIds, durationDays, stakePoints } = request.data;

        // 입력 검증
        if (!CHALLENGE_TYPES.includes(type))
            throw new HttpsError("invalid-argument", "올바른 챌린지 유형을 선택해주세요.");
        if (!Array.isArray(inviteeIds) || inviteeIds.length === 0)
            throw new HttpsError("invalid-argument", "초대할 친구를 선택해주세요.");
        if (!CHALLENGE_DURATIONS.includes(durationDays))
            throw new HttpsError("invalid-argument", "기간은 3, 7, 14일 중 선택해주세요.");
        if (inviteeIds.includes(uid))
            throw new HttpsError("invalid-argument", "자기 자신을 초대할 수 없습니다.");
        if (type === 'competition' && inviteeIds.length !== 1)
            throw new HttpsError("invalid-argument", "1:1 경쟁은 상대 1명만 초대할 수 있습니다.");
        if (type === 'group_goal' && inviteeIds.length > 2)
            throw new HttpsError("invalid-argument", "함께 목표는 친구 2명까지만 초대할 수 있습니다.");
        if (type === 'competition') {
            if (!stakePoints || typeof stakePoints !== 'number' || stakePoints <= 0 || stakePoints > MAX_STAKE)
                throw new HttpsError("invalid-argument", `스테이크는 10~${MAX_STAKE}P 사이여야 합니다.`);
            if (stakePoints % 10 !== 0)
                throw new HttpsError("invalid-argument", "스테이크는 10P 단위로 설정해주세요.");
        }

        // 생성자 정보 + 포인트 확인
        const creatorSnap = await db.doc(`users/${uid}`).get();
        if (!creatorSnap.exists) throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
        const creatorData = creatorSnap.data();
        const creatorName = getUserLabel(creatorData, '회원');

        if (type === 'competition' && (creatorData.coins || 0) < stakePoints)
            throw new HttpsError("failed-precondition",
                `포인트가 부족합니다. 필요: ${stakePoints}P, 보유: ${creatorData.coins || 0}P`);

        // 생성자 최소 활동 확인
        if (!(await hasMinActivity(uid)))
            throw new HttpsError("failed-precondition",
                `챌린지 참가는 최근 30일 내 ${MIN_ACTIVITY_DAYS}일 이상 기록이 필요합니다.`);

        // 초대 대상 유효성 확인 (생성자와 초대 대상의 active friendship 필요)
        for (const inviteeId of inviteeIds) {
            const inviteeSnap = await db.doc(`users/${inviteeId}`).get();
            if (!inviteeSnap.exists)
                throw new HttpsError("not-found", "초대 대상 유저를 찾을 수 없습니다.");

            const friendshipSnap = await db.doc(`friendships/${buildFriendshipId(uid, inviteeId)}`).get();
            if (!friendshipSnap.exists || friendshipSnap.data()?.status !== "active")
                throw new HttpsError("failed-precondition",
                    "챌린지는 active friendship 상태인 친구와만 만들 수 있습니다.");
        }

        // 진행 중인 챌린지 중복 확인 (생성자 기준)
        const existingSnap = await db.collection('social_challenges')
            .where('creatorId', '==', uid)
            .where('status', 'in', ['pending', 'active'])
            .get();
        const openTypes = new Set();
        const busyFriendIds = new Set();
        existingSnap.forEach(docSnap => {
            const challenge = docSnap.data() || {};
            openTypes.add(challenge.type === 'competition' ? 'competition' : 'group_goal');
            const participants = Array.isArray(challenge.participants) ? challenge.participants : [];
            const invitees = Array.isArray(challenge.invitees) ? challenge.invitees : [];
            [...participants, ...invitees].forEach(participantId => {
                if (participantId && participantId !== uid) busyFriendIds.add(participantId);
            });
        });
        if (openTypes.has(type)) {
            throw new HttpsError(
                "already-exists",
                type === 'competition'
                    ? "이미 진행 중이거나 수락 대기 중인 1:1 경쟁이 있어요. 기존 경쟁을 정리한 뒤 다시 시도해 주세요."
                    : "이미 진행 중이거나 수락 대기 중인 단체 목표가 있어요. 기존 목표를 정리한 뒤 다시 시도해 주세요."
            );
        }

        if (inviteeIds.some(inviteeId => busyFriendIds.has(inviteeId))) {
            throw new HttpsError(
                "failed-precondition",
                "이미 진행 중이거나 수락 대기 중인 친구는 새 챌린지에 다시 초대할 수 없어요."
            );
        }

        // 경쟁 모드: 스테이크 락업
        if (type === 'competition') {
            await db.doc(`users/${uid}`).update({
                coins: FieldValue.increment(-stakePoints)
            });
        }

        // 챌린지 문서 생성
        const now = FieldValue.serverTimestamp();
        const expiresAt = new Date(Date.now() + CHALLENGE_EXPIRE_HOURS * 60 * 60 * 1000);
        const challengeData = {
            type,
            status: 'pending',
            creatorId: uid,
            creatorName,
            invitees: inviteeIds,
            participants: [uid],
            durationDays,
            startDate: null,
            endDate: null,
            expiresAt: admin.firestore.Timestamp.fromDate(expiresAt),
            createdAt: now,
            results: {},
            ...(type === 'competition'
                ? { stakePoints, stakes: { [uid]: stakePoints } }
                : { targetCompletionPct: GROUP_GOAL_THRESHOLD })
        };

        const challengeRef = await db.collection('social_challenges').add(challengeData);
        const challengeId = challengeRef.id;

        // 초대 알림 발송
        for (const inviteeId of inviteeIds) {
            await db.collection('notifications').add({
                postOwnerId: inviteeId,
                type: 'challenge_invite',
                fromUserId: uid,
                fromUserName: creatorName,
                challengeId,
                challengeType: type,
                durationDays,
                stakePoints: stakePoints || null,
                createdAt: now
            });
        }

        await sendPushToUsers(
            inviteeIds,
            buildChallengeInvitePushPayload({ challengeId, creatorName, type, durationDays, stakePoints })
        );

        console.log(`[createSocialChallenge] ${uid} → ${inviteeIds.join(',')} (${type}, ${durationDays}일)`);
        return { challengeId };
    }
);

/**
 * respondSocialChallenge — 초대 수락/거절
 */
exports.respondSocialChallenge = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인 필요");
        const uid = request.auth.uid;
        const { challengeId, accept } = request.data;

        if (!challengeId) throw new HttpsError("invalid-argument", "챌린지 ID 필요");
        if (typeof accept !== 'boolean') throw new HttpsError("invalid-argument", "수락 여부(accept) 필요");

        const challengeRef = db.doc(`social_challenges/${challengeId}`);
        const challengeSnap = await challengeRef.get();
        if (!challengeSnap.exists) throw new HttpsError("not-found", "챌린지를 찾을 수 없습니다.");

        const challenge = challengeSnap.data();
        if (challenge.status !== 'pending')
            throw new HttpsError("failed-precondition", "이미 시작되었거나 종료된 챌린지입니다.");
        if (!challenge.invitees.includes(uid))
            throw new HttpsError("permission-denied", "이 챌린지에 초대되지 않았습니다.");

        // 만료 확인
        if (challenge.expiresAt.toMillis() < Date.now()) {
            await challengeRef.update({ status: 'cancelled' });
            if (challenge.type === 'competition' && challenge.stakes?.[challenge.creatorId]) {
                await db.doc(`users/${challenge.creatorId}`).update({
                    coins: FieldValue.increment(challenge.stakes[challenge.creatorId])
                });
            }
            throw new HttpsError("deadline-exceeded", "챌린지 초대가 만료되었습니다.");
        }

        if (!accept) {
            // 거절: invitees에서 제거
            const newInvitees = challenge.invitees.filter(id => id !== uid);
            if (newInvitees.length === 0) {
                // 모든 초대 거절 → 취소, 생성자 스테이크 반환
                await challengeRef.update({ status: 'cancelled', invitees: [] });
                if (challenge.type === 'competition' && challenge.stakes?.[challenge.creatorId]) {
                    await db.doc(`users/${challenge.creatorId}`).update({
                        coins: FieldValue.increment(challenge.stakes[challenge.creatorId])
                    });
                }
            } else {
                await challengeRef.update({ invitees: newInvitees });
            }
            await sendPushToUsers(
                [challenge.creatorId],
                buildChallengeDeclinedPushPayload({ challengeId, responderName: null, type: challenge.type })
            );
            console.log(`[respondSocialChallenge] ${uid} 거절: ${challengeId}`);
            return { result: 'declined' };
        }

        // 수락: 최소 활동 이력 확인
        if (!(await hasMinActivity(uid)))
            throw new HttpsError("failed-precondition",
                `챌린지 참가는 최근 30일 내 ${MIN_ACTIVITY_DAYS}일 이상 기록이 필요합니다.`);

        const userSnap = await db.doc(`users/${uid}`).get();
        const userData = userSnap.data();
        const responderName = getUserLabel(userData, request.auth?.token?.name || "Friend");

        // 경쟁 모드: 포인트 락업
        if (challenge.type === 'competition') {
            if ((userData.coins || 0) < challenge.stakePoints)
                throw new HttpsError("failed-precondition",
                    `포인트가 부족합니다. 필요: ${challenge.stakePoints}P, 보유: ${userData.coins || 0}P`);
            await db.doc(`users/${uid}`).update({
                coins: FieldValue.increment(-challenge.stakePoints)
            });
        }

        const newInvitees = challenge.invitees.filter(id => id !== uid);
        const newParticipants = [...challenge.participants, uid];
        const updateData = {
            invitees: newInvitees,
            participants: newParticipants,
            ...(challenge.type === 'competition' ? { [`stakes.${uid}`]: challenge.stakePoints } : {})
        };

        // 모든 초대 수락 → active 전환
        if (newInvitees.length === 0) {
            // 참가자 중 가장 늦은 오늘 — 모두 한국 회원이면 한국 오늘(바꾸기 전과 같다).
            const participantSnaps = await db.getAll(...newParticipants.map((participantId) => db.doc(`users/${participantId}`)));
            const startDate = resolveSharedChallengeStartDate(
                participantSnaps.map((snap) => (snap.exists ? (snap.data() || {}) : {}))
            );
            const endDate = addDaysKST(startDate, challenge.durationDays - 1);
            updateData.status = 'active';
            updateData.startDate = startDate;
            updateData.endDate = endDate;

            const now = FieldValue.serverTimestamp();
            for (const participantId of newParticipants) {
                await db.collection('notifications').add({
                    postOwnerId: participantId,
                    type: 'challenge_started',
                    challengeId,
                    challengeType: challenge.type,
                    durationDays: challenge.durationDays,
                    startDate,
                    endDate,
                    createdAt: now
                });
            }
            await sendPushToUsers(
                newParticipants,
                buildChallengeStartedPushPayload({ challengeId, type: challenge.type, durationDays: challenge.durationDays })
            );
        } else {
            await sendPushToUsers(
                [challenge.creatorId],
                buildChallengePendingUpdatePushPayload({ challengeId, accepterName: responderName, type: challenge.type })
            );
        }

        await challengeRef.update(updateData);
        const newStatus = newInvitees.length === 0 ? 'active' : 'pending';
        console.log(`[respondSocialChallenge] ${uid} 수락: ${challengeId} → ${newStatus}`);
        return { result: 'accepted', status: newStatus };
    }
);

/**
 * cancelSocialChallenge — 생성자가 보낸 pending 챌린지 초대 취소
 */
exports.cancelSocialChallenge = onCall(
    { region: "asia-northeast3" },
    async (request) => {
        if (!request.auth) throw new HttpsError("unauthenticated", "로그인이 필요");
        const uid = request.auth.uid;
        const challengeId = typeof request.data?.challengeId === "string" ? request.data.challengeId.trim() : "";
        if (!challengeId) throw new HttpsError("invalid-argument", "챌린지 ID 필요");

        const challengeRef = db.doc(`social_challenges/${challengeId}`);
        const outcome = await db.runTransaction(async (tx) => {
            const challengeSnap = await tx.get(challengeRef);
            if (!challengeSnap.exists) {
                throw new HttpsError("not-found", "챌린지를 찾을 수 없습니다.");
            }

            const challenge = challengeSnap.data() || {};
            if (challenge.creatorId !== uid) {
                throw new HttpsError("permission-denied", "이 챌린지를 취소할 권한이 없습니다.");
            }
            if (challenge.status !== "pending") {
                throw new HttpsError("failed-precondition", "이미 시작되었거나 종료된 챌린지예요.");
            }

            const now = FieldValue.serverTimestamp();
            tx.update(challengeRef, {
                status: "cancelled",
                cancelledAt: now,
                updatedAt: now
            });

            const refundPoints = challenge.type === "competition"
                ? Number(challenge.stakes?.[uid] || challenge.stakePoints || 0)
                : 0;
            if (refundPoints > 0) {
                tx.update(db.doc(`users/${uid}`), {
                    coins: FieldValue.increment(refundPoints)
                });
            }

            return {
                result: "cancelled",
                challengeId,
                refundPoints,
                inviteeIds: Array.isArray(challenge.invitees) ? challenge.invitees : [],
                creatorName: challenge.creatorName || null,
                challengeType: challenge.type || "group_goal"
            };
        });

        if (outcome.inviteeIds?.length) {
            await sendPushToUsers(
                outcome.inviteeIds,
                buildChallengeCancelledPushPayload({
                    challengeId,
                    creatorName: outcome.creatorName,
                    type: outcome.challengeType
                })
            );
        }

        console.log(`[cancelSocialChallenge] ${uid} 취소: ${challengeId}`);
        return outcome;
    }
);

/**
 * 챌린지 결산 내부 헬퍼
 */
async function settleChallengeById(challengeId) {
    const challengeRef = db.doc(`social_challenges/${challengeId}`);
    const challengeSnap = await challengeRef.get();
    if (!challengeSnap.exists) return;
    const challenge = challengeSnap.data();
    if (challenge.status !== 'active') return;

    const { type, participants, startDate, endDate, stakePoints, stakes, durationDays } = challenge;
    const now = FieldValue.serverTimestamp();

    // 각 참가자 기간 내 daily_logs 집계
    const participantStats = {};
    for (const pid of participants) {
        const logsSnap = await db.collection('daily_logs')
            .where('userId', '==', pid)
            .where('date', '>=', startDate)
            .where('date', '<=', endDate)
            .get();
        let totalPoints = 0;
        let activeDays = 0;
        logsSnap.forEach(docSnap => {
            const d = docSnap.data();
            const ap = d.awardedPoints || {};
            totalPoints += (ap.dietPoints || 0) + (ap.exercisePoints || 0) + (ap.mindPoints || 0);
            activeDays++;
        });
        participantStats[pid] = { totalPoints, activeDays };
    }

    const results = {};

    if (type === 'group_goal') {
        let allAchieved = true;
        for (const [pid, stats] of Object.entries(participantStats)) {
            const completionPct = durationDays > 0 ? stats.activeDays / durationDays : 0;
            const achieved = completionPct >= GROUP_GOAL_THRESHOLD;
            results[pid] = {
                habitPoints: stats.totalPoints,
                activeDays: stats.activeDays,
                completionPct: Math.round(completionPct * 100) / 100,
                achieved,
                bonusPoints: 0,
                outcome: achieved ? 'achieved' : 'missed'
            };
            if (!achieved) allAchieved = false;
        }

        if (allAchieved) {
            for (const pid of participants) {
                const bonus = Math.floor(results[pid].habitPoints * GROUP_GOAL_BONUS_PCT);
                results[pid].bonusPoints = bonus;
                results[pid].outcome = 'success';
                if (bonus > 0) {
                    await db.doc(`users/${pid}`).update({
                        coins: FieldValue.increment(bonus)
                    });
                }
            }
        }

    } else if (type === 'competition') {
        const [pid0, pid1] = participants;
        const s0 = participantStats[pid0];
        const s1 = participantStats[pid1];

        if (s0.activeDays === 0 || s1.activeDays === 0) {
            // 어뷰징 방지: 한쪽 0일 → 스테이크 전액 반환, 무효
            for (const pid of participants) {
                const refund = stakes?.[pid] || stakePoints || 0;
                if (refund > 0) {
                    await db.doc(`users/${pid}`).update({
                        coins: FieldValue.increment(refund)
                    });
                }
            }
            results[pid0] = { habitPoints: s0.totalPoints, activeDays: s0.activeDays, bonusPoints: 0, outcome: 'void' };
            results[pid1] = { habitPoints: s1.totalPoints, activeDays: s1.activeDays, bonusPoints: 0, outcome: 'void' };
        } else if (s0.totalPoints === s1.totalPoints) {
            // 동점: 스테이크 반환
            for (const pid of participants) {
                const refund = stakes?.[pid] || stakePoints || 0;
                if (refund > 0) {
                    await db.doc(`users/${pid}`).update({
                        coins: FieldValue.increment(refund)
                    });
                }
            }
            results[pid0] = { habitPoints: s0.totalPoints, activeDays: s0.activeDays, bonusPoints: 0, outcome: 'draw' };
            results[pid1] = { habitPoints: s1.totalPoints, activeDays: s1.activeDays, bonusPoints: 0, outcome: 'draw' };
        } else {
            const winnerId = s0.totalPoints > s1.totalPoints ? pid0 : pid1;
            const loserId  = winnerId === pid0 ? pid1 : pid0;
            const winnerStake = stakes?.[winnerId] || stakePoints || 0;
            const loserStake  = stakes?.[loserId]  || stakePoints || 0;
            const winnerBonus = Math.floor(participantStats[winnerId].totalPoints * COMPETITION_WIN_BONUS_PCT);

            await db.doc(`users/${winnerId}`).update({
                coins: FieldValue.increment(winnerStake + loserStake + winnerBonus)
            });

            results[winnerId] = {
                habitPoints: participantStats[winnerId].totalPoints,
                activeDays: participantStats[winnerId].activeDays,
                bonusPoints: loserStake + winnerBonus,
                outcome: 'win'
            };
            results[loserId] = {
                habitPoints: participantStats[loserId].totalPoints,
                activeDays: participantStats[loserId].activeDays,
                bonusPoints: 0,
                outcome: 'loss'
            };
        }
    }

    await challengeRef.update({ status: 'settled', results, settledAt: now });

    // 결산 알림
    for (const pid of participants) {
        await db.collection('notifications').add({
            postOwnerId: pid,
            type: 'challenge_settled',
            challengeId,
            challengeType: type,
            outcome: results[pid]?.outcome || 'unknown',
            bonusPoints: results[pid]?.bonusPoints || 0,
            createdAt: now
        });
    }

    for (const pid of participants) {
        await sendPushToUsers(
            [pid],
            buildChallengeSettledPushPayload({
                challengeId,
                type,
                outcome: results[pid]?.outcome || "unknown",
                bonusPoints: results[pid]?.bonusPoints || 0
            })
        );
    }

    console.log(`[settleChallengeById] ${challengeId} settled (${type})`);
}

/**
 * settleDueSocialChallenges — 매일 00:10 KST 자동 결산
 * 00:10 KST = 15:10 UTC
 */
exports.settleDueSocialChallenges = onSchedule(
    { schedule: "10 15 * * *", timeZone: "UTC", region: "asia-northeast3" },
    async () => {
        // 만료된 pending 챌린지 취소 + 스테이크 반환
        const pendingSnap = await db.collection('social_challenges')
            .where('status', '==', 'pending')
            .get();
        for (const docSnap of pendingSnap.docs) {
            const data = docSnap.data();
            if (data.expiresAt?.toMillis() < Date.now()) {
                await docSnap.ref.update({ status: 'cancelled' });
                if (data.type === 'competition' && data.stakes?.[data.creatorId]) {
                    await db.doc(`users/${data.creatorId}`).update({
                        coins: FieldValue.increment(data.stakes[data.creatorId])
                    });
                }
                console.log(`[settleDue] pending 만료 취소: ${docSnap.id}`);
            }
        }

        // 종료된 active 챌린지 결산 — 모든 참가자에게 종료일이 지났을 때.
        // 지구의 누구의 오늘도 한국 내일을 넘지 않으므로, 종료일이 한국 오늘 이하인 것만 후보다.
        const latestPossibleEndDate = todayKST();
        const dueSnap = await db.collection('social_challenges')
            .where('status', '==', 'active')
            .where('endDate', '<=', latestPossibleEndDate)
            .get();
        console.log(`[settleDueSocialChallenges] 결산 후보: ${dueSnap.size}개`);
        for (const docSnap of dueSnap.docs) {
            try {
                const { endDate = '', participants = [] } = docSnap.data() || {};
                const participantSnaps = participants.length
                    ? await db.getAll(...participants.map((participantId) => db.doc(`users/${participantId}`)))
                    : [];
                const participantData = participantSnaps.map((snap) => (snap.exists ? (snap.data() || {}) : {}));
                if (!isSharedChallengeOverForAll(endDate, participantData)) continue;
                await settleChallengeById(docSnap.id);
            } catch (e) {
                console.error(`[settleDue] ${docSnap.id} 결산 실패:`, e.message);
            }
        }
    }
);

