"use strict";

const { resolveStoredStreak } = require("./streak-freshness");

/**
 * 커뮤니티 현황의 "꾸준함" 칸 — 단일 진실 공급원.
 *
 * 이 파일이 생긴 이유:
 * 원래 이 칸은 "누가 제일 오래 했나" 였다. 31일짜리 달에서 매일 기록한 사람은 전부
 * 31일이라 한 명을 뽑을 수가 없다. 옛 코드는 `>` 비교여서 동점이면 먼저 스캔된
 * 사람이 뽑혔고, 매시간 재집계에서 이름이 바뀔 수 있었다 — mvp-score.js 가 MVP
 * 순위에 대해 고쳐 놓은 그 문제가 이 칸에는 그대로 남아 있었다.
 *
 * 매일 기록하는 사람이 많아진 커뮤니티에서 1등 이름은 정보가 아니다.
 * 그래서 "누가" 를 버리고 "몇 명" 을 센다. 동점이라는 개념 자체가 사라지고,
 * 사람이 늘수록 숫자가 커져 오히려 자랑이 된다.
 *
 * 식을 고칠 일이 있으면 여기만 고친다. 집계는 두 곳(매시간·아카이브 백필)에서
 * 도는데, 그 둘이 갈라지면 이번 달과 지난 달의 기준이 달라진다.
 */

/**
 * 연속 기록 자랑 칸. 위에서부터 인원이 충분한 첫 단계를 쓴다.
 * 최장 기록자 한 명을 세우면 같은 사람이 계속 1등이라 화면이 굳는다.
 */
const STREAK_TIERS = Object.freeze([
    Object.freeze({ days: 100, label: "100일 이상" }),
    Object.freeze({ days: 30, label: "한 달 이상" }),
]);

/** "2명" 은 자랑이 아니라 두 사람 이야기다. 이보다 적으면 아래 단계로 내려간다. */
const STREAK_TIER_MIN_PEOPLE = 3;

/** 달 초에는 "개근" 이 "오늘 했다" 와 같은 말이다. 며칠은 지나야 뜻이 생긴다. */
const PERFECT_ATTENDANCE_MIN_DAYS = 5;

/**
 * 몇 명이 얼마나 오래 이어왔는지 한 줄로 고른다.
 *
 * @param {Array<number>} streakDays 회원별 현재 연속 기록 일수
 * @returns {{days: number, label: string, count: number}|null} 보여줄 게 없으면 null
 */
function pickStreakTier(streakDays) {
    const days = (Array.isArray(streakDays) ? streakDays : [])
        .map((value) => Number(value) || 0)
        .filter((value) => value > 0);

    // 인원을 채운 단계가 없으면, 그래도 사람이 있는 가장 낮은 단계를 쓴다.
    // 단계는 위에서 아래로 내려가므로 마지막에 남는 값이 곧 가장 낮은 단계다.
    let fallback = null;
    for (const tier of STREAK_TIERS) {
        const count = days.filter((value) => value >= tier.days).length;
        if (count >= STREAK_TIER_MIN_PEOPLE) {
            return { days: tier.days, label: tier.label, count };
        }
        if (count > 0) fallback = { days: tier.days, label: tier.label, count };
    }
    return fallback;
}

/**
 * 이 달이 며칠째인지. 지난 달이면 그 달의 전체 일수.
 *
 * @param {string} month 'YYYY-MM'
 * @param {string} todayKst 'YYYY-MM-DD' (KST 기준 오늘)
 */
function getElapsedDaysInMonth(month, todayKst) {
    const target = String(month || "");
    if (!/^\d{4}-\d{2}$/.test(target)) return 0;

    const today = String(todayKst || "");
    if (/^\d{4}-\d{2}-\d{2}$/.test(today) && today.slice(0, 7) === target) {
        return Number(today.slice(8, 10)) || 0;
    }

    const [year, month1] = target.split("-").map(Number);
    // UTC 기준 '다음 달 0일' = 이번 달 마지막 날
    return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

const PERFECT_ATTENDANCE_FIELDS = Object.freeze(["diet", "exercise", "mind"]);

/**
 * 오늘 기록한 카테고리를 표시해 둔다. 개근은 어제까지로 세므로 오늘 몫을 덜어 내야 한다.
 *
 * @param {object} stat 회원 한 명의 집계 { diet, exercise, mind, ... }
 * @param {object} log daily_logs 문서
 * @param {string} todayKst 'YYYY-MM-DD'
 */
function noteTodayCategories(stat, log, todayKst) {
    if (!stat || !log || !todayKst || log.date !== todayKst) return;
    const today = stat.today || {};
    for (const field of PERFECT_ATTENDANCE_FIELDS) {
        if (log.awardedPoints?.[field]) today[field] = true;
    }
    stat.today = today;
}

/**
 * 카테고리별로 하루도 빠지지 않은 사람이 몇 명인지. 이번 달 1일부터 센다.
 *
 * 2026-10-22 대표 결정: **어제까지 하루도 안 빠진 사람** 을 센다. 오늘 기록은 있으면
 * 좋고 없어도 빠지지 않는다. 그 전에는 오늘까지 요구해서, 매시간 집계 때 아직 오늘
 * 운동을 안 한 사람이 모두 빠졌다 — 저녁에 운동하는 사람은 낮 동안 개근에서 사라졌다.
 *
 * @param {object} userStats uid -> { diet, exercise, mind, today? } (카테고리별 기록 일수, 오늘 기록 표시)
 * @param {number} elapsedDays 이 달이 며칠째인지(지난 달이면 그 달의 전체 일수)
 * @param {{includesToday?: boolean}} [options] elapsedDays 에 오늘이 들어 있는지(이번 달 집계)
 * @returns {{days: number, diet: number, exercise: number, mind: number}|null}
 */
function countPerfectAttendance(userStats, elapsedDays, { includesToday = false } = {}) {
    const elapsed = Math.max(0, Math.floor(Number(elapsedDays) || 0));
    const days = includesToday ? Math.max(0, elapsed - 1) : elapsed;
    if (days < PERFECT_ATTENDANCE_MIN_DAYS) return null;

    const users = Object.values(userStats || {});
    const daysBeforeToday = (user, field) => {
        const total = Number(user && user[field]) || 0;
        return includesToday && user?.today?.[field] ? total - 1 : total;
    };
    // `>=` 로 세는 이유: 자정 근처 시차로 기록 일수가 경과일을 한 칸 넘을 수 있다.
    // 그때 `===` 로 세면 가장 성실한 사람이 오히려 빠진다.
    const count = (field) => users.filter((user) => daysBeforeToday(user, field) >= days).length;

    return { days, diet: count("diet"), exercise: count("exercise"), mind: count("mind") };
}

/**
 * 이 달에 기록한 회원들의 현재 연속 기록 일수를 모은다.
 *
 * 이 달 참여자만 보는 이유: `users/{uid}.currentStreak` 은 기록을 쓸 때만 갱신된다.
 * 석 달 전에 그만둔 사람의 문서에는 그때의 120일이 그대로 남아 있어서, 전체를 세면
 * "100일 이상 N명" 이 떠난 사람까지 세는 숫자가 된다.
 *
 * 2026-09-23: **이 달로 좁히는 것만으로는 모자랐다.** `currentStreak > 0` 인 121명
 * 중 어제·오늘 기록한 사람은 14명뿐이었다. 이 달 1일에 30일 연속으로 멈춘 사람도
 * 이 달 참여자라, 3주 뒤까지 "30일" 로 세어진다. 저장값과 `lastLogDate` 를 함께
 * 읽어 오늘의 값으로 환산한다 — 살아 있지 않은 연속은 0 이 되어 빠진다.
 *
 * @param {object} db Firestore 인스턴스
 * @param {Array<string>} userIds 이 달에 기록이 있는 회원
 * @param {string} todayKst 'YYYY-MM-DD' (KST 기준 오늘)
 * @returns {Promise<Array<number>>}
 */
async function collectCurrentStreaks(db, userIds, todayKst) {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : []).filter(Boolean))];
    const streaks = [];

    for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200).map((uid) => db.doc(`users/${uid}`));
        if (chunk.length === 0) continue;
        const snaps = await db.getAll(...chunk, { fieldMask: ["currentStreak", "lastLogDate"] });
        for (const snap of snaps) {
            if (!snap.exists) continue;
            const value = resolveStoredStreak(snap.data() || {}, todayKst);
            if (value > 0) streaks.push(value);
        }
    }

    return streaks;
}

/** 'YYYY-MM' 의 앞 달. 1월이면 앞 해 12월. */
function getPreviousMonthKey(monthKey) {
    const [year, month] = String(monthKey || "").split("-").map(Number);
    if (!(year > 0) || !(month >= 1 && month <= 12)) throw new Error(`월 형식이 아님: ${monthKey}`);
    return month === 1
        ? `${year - 1}-12`
        : `${year}-${String(month - 1).padStart(2, "0")}`;
}

/**
 * 그 달에 기록한 회원 uid 모음. "이번 달에 새로 온 회원" 을 셀 때만 쓴다.
 *
 * 저장해 두고 다시 쓰는 이유(2026-12-10): 매시간 집계가 지난달 기록을 통째로(약 1,300건)
 * 다시 읽어서 하루 3만 건, Firestore 전체 읽기의 10% 를 넘게 썼다. 지난달 명단은 거의
 * 바뀌지 않으니 하루에 한 번만 새로 읽는다. 아예 한 번만 읽고 말지 않는 것은 늦게 올라온
 * 지난달 기록과 그사이 탈퇴한 회원을 다음 날에는 반영하기 위해서다.
 *
 * 저장한 명단을 읽거나 쓰는 데 실패해도 집계는 그대로 간다(그 시간만 원본을 읽는다).
 * cacheRef 는 회원이 읽을 수 없는 자리여야 한다 — uid 가 그대로 들어 있다.
 *
 * @param {object} db Firestore 인스턴스
 * @param {object} cacheRef 명단을 저장할 문서
 * @param {string} monthKey 'YYYY-MM'
 * @param {string} todayKst 'YYYY-MM-DD' (KST 기준 오늘)
 * @returns {Promise<Set<string>>}
 */
async function loadMonthUserIds(db, cacheRef, monthKey, todayKst) {
    try {
        const snap = await cacheRef.get();
        const cached = snap.exists ? snap.data() || {} : {};
        if (cached.month === monthKey && cached.readOn === todayKst && Array.isArray(cached.userIds)) {
            return new Set(cached.userIds);
        }
    } catch (error) {
        console.warn("[communityStats] 저장한 지난달 명단 읽기 실패, 원본을 읽는다:", error?.message || error);
    }

    const logs = await db.collection("daily_logs")
        .where("date", ">=", `${monthKey}-01`)
        .where("date", "<=", `${monthKey}-31`)
        .select("userId")
        .get();
    const userIds = new Set();
    logs.forEach((doc) => {
        const uid = doc.data().userId;
        if (uid) userIds.add(uid);
    });

    try {
        await cacheRef.set({ month: monthKey, readOn: todayKst, userIds: [...userIds] });
    } catch (error) {
        console.warn("[communityStats] 지난달 명단 저장 실패, 다음 집계가 다시 읽는다:", error?.message || error);
    }
    return userIds;
}

module.exports = {
    STREAK_TIERS,
    STREAK_TIER_MIN_PEOPLE,
    PERFECT_ATTENDANCE_MIN_DAYS,
    pickStreakTier,
    getElapsedDaysInMonth,
    noteTodayCategories,
    countPerfectAttendance,
    collectCurrentStreaks,
    getPreviousMonthKey,
    loadMonthUserIds,
};
