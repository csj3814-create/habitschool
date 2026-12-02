"use strict";

// 연속 기록(스트릭)을 서버에서 세는 곳은 이 파일 하나다(2026-12-02).
//
// 예전에는 두 곳이 따로 셌다. 기록 트리거의 calculateStreak 는 하루씩 최대 100번 거슬러 올라가
// 101 에서 멈췄고, refreshMilestones 는 최근 기록 400개로 셌다. 둘 다 users.currentStreak 를 쓰고
// 나중에 쓴 값이 남았다. 2026-12-01 운영: 100일 넘게 이어 온 4명 중 3명이 관제탑에 101 로 보였다
// (실제 109·143·276일). 234일인 한 명은 refreshMilestones 가 나중에 써서 맞게 보였을 뿐이다.
//
// 그래서 끊기는 날이 나올 때까지 기록을 한 번에 여러 개씩(날짜 역순) 읽는다. 상한은 없다.
// 첫 묶음은 작게(32개) 잡고 연속이 이어질 때만 두 배씩 키운다 — 대부분의 연속은 한 달이 안 되고,
// 기록 저장·자동 동기화마다 도는 길이라 처음부터 100개를 읽으면 읽기가 2.7배가 됐다(2026-12-02 검토).
// '기록한 날' 은 어디서나 같은 하나, 포인트 받은 날이다(activity-days.js isActiveLog).

const { isActiveLog } = require("./activity-days");

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const FIRST_PAGE_SIZE = 32;
const MAX_PAGE_SIZE = 256;
// 10년. 끝없는 반복을 막는 둑일 뿐 실제로 닿을 값이 아니다(친구 목록도 3650 에서 자른다).
const MAX_STREAK_DAYS = 3650;

function shiftDateString(dateStr, days) {
    const at = new Date(`${dateStr}T00:00:00Z`);
    if (Number.isNaN(at.getTime())) return "";
    at.setUTCDate(at.getUTCDate() + Number(days || 0));
    return at.toISOString().slice(0, 10);
}

/**
 * 한 회원의 '기록한 날' 을 날짜 역순으로 필요한 만큼만 읽어 온다.
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} userId
 * @param {object} [options]
 * @param {number} [options.pageSize] 첫 묶음 크기. 더 읽을 때마다 두 배(최대 MAX_PAGE_SIZE)
 * @param {{snapshot: FirebaseFirestore.QuerySnapshot, limit: number}} [options.firstPage]
 *        이미 같은 모양(userId ==, date 내림차순)으로 읽어 둔 첫 묶음. 다시 읽지 않고 그 뒤부터 잇는다.
 * @param {string[]} [options.alsoActive] 방금 정산해 기록한 날로 확정된 날짜(트리거의 그날)
 */
function createActiveDayReader(db, userId, { pageSize = FIRST_PAGE_SIZE, firstPage = null, alsoActive = [] } = {}) {
    // 판정에 쓰는 필드만 받는다(식단·운동 내용이 통째로 오지 않게). 이어 읽는 커서는 date 와 문서 이름만 쓴다.
    const baseQuery = db.collection("daily_logs")
        .where("userId", "==", userId)
        .orderBy("date", "desc")
        .select("date", "awardedPoints", "awarded");
    const active = new Set((alsoActive || []).filter((date) => DATE_PATTERN.test(String(date || ""))));
    let oldestRead = null;
    let lastDoc = null;
    let exhausted = false;
    let nextPageSize = Math.max(1, Math.floor(Number(pageSize) || FIRST_PAGE_SIZE));

    function take(snapshot, limit) {
        const docs = snapshot?.docs || [];
        for (const docSnapshot of docs) {
            const data = docSnapshot.data() || {};
            const date = String(data.date || "");
            if (!DATE_PATTERN.test(date)) continue;
            if (isActiveLog(data)) active.add(date);
            if (oldestRead === null || date < oldestRead) oldestRead = date;
        }
        if (docs.length < limit) exhausted = true;
        else lastDoc = docs[docs.length - 1];
    }

    if (firstPage) take(firstPage.snapshot, firstPage.limit);

    return {
        /** 그날 포인트를 받았나. 그 날짜까지 아직 안 읽었으면 더 읽는다. */
        async has(date) {
            // 같은 날짜 문서가 묶음 경계에 걸칠 수 있어 '같은 날' 까지 읽혔어도 한 묶음 더 본다.
            while (!exhausted && (oldestRead === null || oldestRead >= date)) {
                const limit = nextPageSize;
                let query = baseQuery.limit(limit);
                if (lastDoc) query = query.startAfter(lastDoc);
                take(await query.get(), limit);
                nextPageSize = Math.min(limit * 2, MAX_PAGE_SIZE);
            }
            return active.has(date);
        },
    };
}

/**
 * endDate 로 끝나는 연속 일수.
 *
 * @param {{has: (date: string) => Promise<boolean>}} reader
 * @param {string} endDate 'YYYY-MM-DD'
 * @param {object} [options]
 * @param {boolean} [options.allowEndDayMissing] endDate 에 아직 기록이 없으면 그 전날부터 센다
 *        ('오늘의 연속' — 어제까지 이어 왔고 오늘은 아직 남았다).
 */
async function countActivityStreak(reader, endDate, { allowEndDayMissing = false } = {}) {
    if (!DATE_PATTERN.test(String(endDate || ""))) return 0;
    let cursor = endDate;
    if (allowEndDayMissing && !(await reader.has(cursor))) cursor = shiftDateString(cursor, -1);
    let streak = 0;
    while (streak < MAX_STREAK_DAYS && cursor && await reader.has(cursor)) {
        streak += 1;
        cursor = shiftDateString(cursor, -1);
    }
    return streak;
}

module.exports = { createActiveDayReader, countActivityStreak, MAX_STREAK_DAYS };
