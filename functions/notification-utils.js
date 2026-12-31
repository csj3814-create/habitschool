const {
    addDaysToDateString,
    getDateStringInZone,
    getMemberHour,
    getMemberToday,
    getMemberYesterday,
    toEpochMillis,
} = require("./member-time");

const REMINDER_CATEGORIES = Object.freeze(["diet", "exercise", "sleep"]);
// 연속 알림은 회원 시각 밤 10시에 보낸다(한국 회원은 13:00 UTC — 바꾸기 전과 같다).
const STREAK_ALERT_LOCAL_HOUR = 22;
// 시간대를 바꾼 직후에는 "회원 날짜" 가 바뀌어 같은 날 알림이 두 번 갈 수 있다. 하루 쉰다.
const TIME_ZONE_CHANGE_QUIET_MS = 24 * 60 * 60 * 1000;

function normalizeReminderPreference(userData = {}) {
    const raw = userData?.settings?.reminderPreference || {};
    const category = REMINDER_CATEGORIES.includes(raw.category) ? raw.category : "diet";
    const parsedHour = Number(raw.hourKst);
    const hourKst = Number.isInteger(parsedHour) && parsedHour >= 0 && parsedHour <= 23
        ? parsedHour
        : 20;
    return {
        enabled: raw.enabled === true,
        category,
        hourKst,
    };
}

function getKstHour(now = new Date()) {
    const value = now instanceof Date ? now : new Date(now);
    if (Number.isNaN(value.getTime())) throw new TypeError("A valid date is required");
    return new Date(value.getTime() + 9 * 60 * 60 * 1000).getUTCHours();
}

function isWithinTimeZoneChangeQuietPeriod(userData = {}, now = Date.now()) {
    const changedAtMs = toEpochMillis(userData?.timeZoneChangedAt);
    if (!Number.isFinite(changedAtMs)) return false;
    const nowMs = toEpochMillis(now);
    return nowMs >= changedAtMs && nowMs - changedAtMs < TIME_ZONE_CHANGE_QUIET_MS;
}

// 지구의 모든 회원의 어제·오늘은 한국 날짜 기준 그저께~내일 안에 있다
// (회원 오늘 ∈ 한국 어제~내일). 이 네 날짜의 기록을 읽으면 누구든 판단할 수 있다.
function getPossibleMemberDates(now = Date.now()) {
    const kstToday = getDateStringInZone(now, "Asia/Seoul");
    return [-2, -1, 0, 1].map((offset) => addDaysToDateString(kstToday, offset));
}

/**
 * 지금 습관 알림을 받을 회원. 회원이 고른 시각(회원 시각)이고, 회원의 오늘 아직 기록하지 않았다.
 * @param {{uid: string, data: object}[]} users 알림을 켠 회원(settings, timeZone 포함)
 * @param {{now?: number|Date, loggedDatesByUid: Map<string, Set<string>>}} options
 * @returns {{uid: string, preference: object, today: string}[]} today 는 중복 방지 장부의 날짜
 */
function selectHabitReminderRecipients(users = [], { now = Date.now(), loggedDatesByUid = new Map() } = {}) {
    const recipients = [];
    (users || []).forEach(({ uid, data } = {}) => {
        if (!uid) return;
        const userData = data || {};
        const preference = normalizeReminderPreference(userData);
        // 저장 필드 이름은 hourKst 그대로다. 뜻은 "회원 시각" — 시간대가 없으면 한국 시각.
        if (!preference.enabled || preference.hourKst !== getMemberHour(userData, now)) return;
        if (isWithinTimeZoneChangeQuietPeriod(userData, now)) return;
        const today = getMemberToday(userData, now);
        if (loggedDatesByUid.get(uid)?.has(today)) return;
        recipients.push({ uid, preference, today });
    });
    return recipients;
}

// 「나중에 할게요」를 고른 회원이 정한 시각에 부르는 날 수. 사흘이 지나면 그만 부른다(2026-12-11).
const FIRST_RECORD_REMINDER_DAYS = 3;

/**
 * 첫 기록 알림(settings.firstRecordReminder)을 켠 회원을 나눈다.
 *  - due: 지금이 고른 시각(회원 시각)이고 시작 날부터 사흘 안이다. 이미 기록했는지는 부르는 쪽이 본다.
 *  - expired: 사흘이 지났거나 값이 망가졌다. 부르는 쪽이 꺼서 다음부터 읽지 않게 한다.
 * @param {{uid: string, data: object}[]} users
 * @returns {{due: {uid: string, today: string}[], expired: string[]}}
 */
function selectFirstRecordReminders(users = [], { now = Date.now() } = {}) {
    const due = [];
    const expired = [];
    (users || []).forEach(({ uid, data } = {}) => {
        const reminder = data?.settings?.firstRecordReminder;
        if (!uid || reminder?.active !== true) return;
        const startDate = String(reminder.startDate || "");
        const hour = Number(reminder.hour);
        const today = getMemberToday(data, now);
        const valid = /^\d{4}-\d{2}-\d{2}$/.test(startDate) && Number.isInteger(hour) && hour >= 0 && hour <= 23;
        if (!valid || today >= addDaysToDateString(startDate, FIRST_RECORD_REMINDER_DAYS)) {
            expired.push(uid);
            return;
        }
        if (today < startDate || hour !== getMemberHour(data, now)) return;
        if (isWithinTimeZoneChangeQuietPeriod(data, now)) return;
        due.push({ uid, today });
    });
    return { due, expired };
}

/**
 * 지금 연속 알림을 받을 회원. 회원 시각이 밤 10시이고, 회원의 어제 기록했고 오늘은 아직이다.
 * 오늘 밤 실제로 연속을 잃는 사람만이다(2026-09-23 — 저장된 currentStreak 를 믿지 않는다).
 * loggedDatesByUid 에는 포인트 받은 날만 들어 있어야 한다(runtime.js getLoggedDatesByUid, 2026-12-02).
 * @param {{now?: number|Date, loggedDatesByUid: Map<string, Set<string>>, membersByUid?: Map<string, object>}} options
 *   membersByUid: 시간대를 저장한 회원의 {timeZone, timeZoneChangedAt}. 없는 회원은 한국 시간.
 * @returns {{uid: string, today: string}[]}
 */
function selectStreakAlertRecipients({
    now = Date.now(),
    loggedDatesByUid = new Map(),
    membersByUid = new Map(),
    alertHour = STREAK_ALERT_LOCAL_HOUR,
} = {}) {
    const recipients = [];
    loggedDatesByUid.forEach((dates, uid) => {
        const member = membersByUid.get(uid) || {};
        if (getMemberHour(member, now) !== alertHour) return;
        if (isWithinTimeZoneChangeQuietPeriod(member, now)) return;
        const today = getMemberToday(member, now);
        if (!dates?.has(getMemberYesterday(member, now)) || dates.has(today)) return;
        recipients.push({ uid, today });
    });
    return recipients;
}

// 매일 가는 알림(습관 알림·식사 시간 알림)을 오래 앱을 열지 않은 회원에게는 줄인다(대표 결정 2026-12-31).
// 7~12월 습관 알림 3,922건을 세어 보니, 기록 없이 여덟 번째부터 받은 2,517건에 그날 기록은 9건(0.4%)이었다.
// 7일까지 매일, 14·21·28일째 한 번씩, 그 뒤로는 멈춘다. 앱을 열면 그날부터 다시 매일이다 — 설정은 끄지 않는다.
const ROUTINE_REMINDER_DAILY_DAYS = 7;
const ROUTINE_REMINDER_LAST_DAY = 28;

/**
 * 오늘 매일 알림을 보낼지. 날짜는 둘 다 회원 날짜(YYYY-MM-DD)다.
 * 마지막으로 앱을 연 날을 모르면 보낸다 — 줄일 근거가 없는 회원은 바꾸기 전과 같다.
 */
function shouldSendRoutineReminder(lastSeenDate, today) {
    const quietDays = Math.round((Date.parse(today) - Date.parse(lastSeenDate)) / (24 * 60 * 60 * 1000));
    if (!Number.isFinite(quietDays) || quietDays <= ROUTINE_REMINDER_DAILY_DAYS) return true;
    return quietDays <= ROUTINE_REMINDER_LAST_DAY && quietDays % 7 === 0;
}

function normalizeLedgerPart(value = "") {
    return String(value || "")
        .trim()
        .replace(/[^A-Za-z0-9_-]+/g, "_")
        .slice(0, 120);
}

function buildNotificationLedgerId(uid, dateStr, kind) {
    const safeUid = normalizeLedgerPart(uid);
    const safeDate = normalizeLedgerPart(dateStr);
    const safeKind = normalizeLedgerPart(kind);
    if (!safeUid || !/^\d{4}-\d{2}-\d{2}$/.test(safeDate) || !safeKind) {
        throw new TypeError("uid, KST date, and kind are required");
    }
    return `${safeUid}_${safeDate}_${safeKind}`;
}

// 한 회원에게 가는 푸시는 기기 한 대에만 보낸다 — 가장 최근에 앱을 연 기기.
//
// 2026-11-08 대표: "알림은 한번만 띄워줘. 컴마다 다 다시뜨고 있어. 식사시간 알림,
// 친구연결 알림도 마찬가지." 그날 대표 계정에는 기기 넷(PC 셋·폰 하나)이 걸려 있었고,
// 모든 푸시가 네 곳에 한꺼번에 떴다. 앱은 열 때마다 그 기기의 토큰 문서에
// updatedAt 을 다시 적는다(auth.js registerFCMToken). 그래서 updatedAt 이 가장 늦은
// 기기가 지금 쓰는 기기다. 시각이 없는 옛 문서는 맨 뒤로 간다.
//
// docs: [{ uid, token, updatedAtMs, ... }] → 회원마다 하나씩 남긴 같은 모양의 배열.
function pickLatestPushDevicePerUser(docs = []) {
    const latest = new Map();
    (Array.isArray(docs) ? docs : []).forEach((entry) => {
        const uid = String(entry?.uid || "").trim();
        const token = String(entry?.token || "").trim();
        if (!uid || !token) return;
        const at = Number(entry.updatedAtMs) || 0;
        const current = latest.get(uid);
        if (!current || at > (Number(current.updatedAtMs) || 0)) latest.set(uid, entry);
    });
    return Array.from(latest.values());
}

// 기기 토큰 문서가 푸시를 받는지. enabled 를 끈 문서만 뺀다 — 필드가 없는 옛 문서도 받는다.
// 회원별 조회(collectPushTargetsForUsers)와 전체 조회(collectAllPushTargets)가 같은 기준을 쓴다.
// 전체 조회는 Firestore 의 where("enabled", "==", true) 대신 이 함수로 거른다:
// 그 where 는 컬렉션 그룹 색인이 있어야 하는데 색인이 없어 2026-11-22 까지 운영에서
// FAILED_PRECONDITION 으로 실패했고, 전체 공지가 옛 users.fcmToken 회원에게만 갔다.
function isPushTokenEnabled(data = {}) {
    return data?.enabled !== false;
}

function getReminderTarget(category = "diet") {
    if (category === "exercise") return { tab: "exercise", focus: "record" };
    if (category === "sleep") return { tab: "sleep", focus: "record" };
    return { tab: "diet", focus: "upload" };
}

module.exports = {
    REMINDER_CATEGORIES,
    STREAK_ALERT_LOCAL_HOUR,
    normalizeReminderPreference,
    isWithinTimeZoneChangeQuietPeriod,
    getPossibleMemberDates,
    selectHabitReminderRecipients,
    FIRST_RECORD_REMINDER_DAYS,
    selectFirstRecordReminders,
    selectStreakAlertRecipients,
    ROUTINE_REMINDER_LAST_DAY,
    shouldSendRoutineReminder,
    getKstHour,
    buildNotificationLedgerId,
    getReminderTarget,
    pickLatestPushDevicePerUser,
    isPushTokenEnabled,
};
