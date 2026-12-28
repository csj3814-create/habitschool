"use strict";

/**
 * 관제탑 「성장」 — 첫 기록 새 회원, 아직 댓글 없음 (2026-12-18).
 *
 * 첫 기록을 남긴 앱 회원 251명 중 다음 날까지 다른 회원 댓글을 받은 사람은 7명이었고,
 * 7명 모두 3일 안에 다시 기록했다(못 받은 사람은 31%). 그래서 대표가 새 회원의 첫 글에
 * 직접 댓글을 단다. 이 목록은 그 대상을 하루치씩 보여 준다.
 * 설계: tasks/2026-12-18_첫기록_다음_복귀_설계.md
 *
 * 여기는 계산만 한다. 자료는 runtime.js 의 getAdminFirstRecordComments 가 모아 넘긴다.
 * 성장 숫자(admin-growth.js)와 달리 이름을 내보낸다 — 대표가 글을 찾아 댓글을 달아야 해서다.
 * AI 가 사람인 척 다는 댓글은 만들지 않는다. 목록만 보여 주고 댓글은 사람이 쓴다.
 */

const { DIET_SLOTS } = require("./diet-slots");

const DAY_MS = 86400000;
const KST_OFFSET_MS = 9 * 3600000;
/** 가입한 지 이 날수 안의 회원만 본다. 오늘이 0일째. */
const SIGNUP_WINDOW_DAYS = 14;
/**
 * 첫 기록이 오늘·어제·그제인 분만 목록에 올린다. 그보다 오래되면 댓글이 늦다.
 * 그제까지 보는 까닭: 첫 기록은 어제 사진도 받는다(2026-12-28). 저녁 8시 뒤에 어제 사진을 올리면
 * 다음 환영 댓글(아침 8시) 때 그 기록은 이미 그제 것이다. 회원마다 한 번만 다니 두 번 달리지 않는다.
 */
const QUEUE_DAYS = 3;
/** 첫 기록 뒤 이 날수 안에 다른 날 기록이 있으면 "다시 왔다". 설계 5절의 3일. */
const RETURN_DAYS = 3;

function shift(dateStr, days) {
    return new Date(Date.parse(`${dateStr}T12:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * 새 회원의 첫 기록으로 볼 수 있는 가장 이른 날 — 가입 전날(2026-12-28).
 * 자정 넘어 가입한 분이 어제저녁 사진으로 첫 기록을 남기면 기록 날짜가 가입일보다 하루 앞선다.
 */
function firstRecordFromDate(createdDate) {
    return createdDate ? shift(createdDate, -1) : "";
}

function ratio(part, whole) {
    return whole > 0 ? Math.round((part / whole) * 100) : null;
}

function within(dateStr, from, to) {
    return !!dateStr && dateStr >= from && dateStr <= to;
}

/** 관제탑에 보여 줄 사진 수. 대표가 무엇을 찍었는지 보고 댓글을 쓰게 한다. */
const MAX_PHOTOS = 4;

/**
 * 갤러리 글(gallery_posts) 하나 → 목록에 필요한 것만.
 * 사진은 작은 그림(thumb)과 원본(full)을 함께 준다. 작은 그림이 없으면 원본을 쓴다.
 * firstOtherCommentDate — 다른 회원의 첫 댓글이 달린 날(KST). 시각이 없는 옛 댓글이면 "".
 * @returns {{commentedByOthers:boolean, firstOtherCommentDate:string, kinds:string[], thumbUrl:string,
 *   photos:Array<{thumb:string, full:string}>, gratitude:string}}
 */
function summarizeFirstPost(post) {
    const ownerId = String(post?.userId || "");
    const comments = Array.isArray(post?.comments) ? post.comments : [];
    const others = comments.filter((c) => c && c.userId && String(c.userId) !== ownerId);
    const commentedByOthers = others.length > 0;
    const times = others.map((c) => Number(c.timestamp)).filter((ms) => Number.isFinite(ms) && ms > 0);
    const firstOtherCommentDate = times.length
        ? new Date(Math.min(...times) + KST_OFFSET_MS).toISOString().slice(0, 10)
        : "";

    const kinds = [];
    const photos = [];
    const addPhoto = (thumb, full) => {
        const original = String(full || thumb || "");
        if (original && photos.length < MAX_PHOTOS) photos.push({ thumb: String(thumb || original), full: original });
    };
    const diet = post?.diet || {};
    const dietSlots = DIET_SLOTS.filter((slot) => diet[`${slot}Url`]);
    if (dietSlots.length) kinds.push("식단");
    dietSlots.forEach((slot) => addPhoto(diet[`${slot}ThumbUrl`], diet[`${slot}Url`]));

    const exercise = post?.exercise || {};
    const list = (key) => (Array.isArray(exercise[key]) ? exercise[key] : []);
    if (["cardioList", "strengthList", "healthSessions"].some((key) => list(key).length > 0)) kinds.push("운동");
    list("cardioList").forEach((item) => addPhoto(item?.imageThumbUrl, item?.imageUrl));
    list("strengthList").forEach((item) => { if (item?.videoThumbUrl) addPhoto(item.videoThumbUrl, item.videoThumbUrl); });

    const sleep = post?.sleepAndMind || {};
    if (sleep.sleepImageUrl || sleep.sleepSync || sleep.sleepAnalysis) kinds.push("수면");
    addPhoto(sleep.sleepImageThumbUrl, sleep.sleepImageUrl);
    if (sleep.gratitude || sleep.meditationDone) kinds.push("마음");

    return {
        commentedByOthers,
        firstOtherCommentDate,
        kinds,
        thumbUrl: photos[0]?.thumb || "",
        photos,
        gratitude: typeof sleep.gratitude === "string" ? sleep.gratitude.trim().slice(0, 200) : "",
    };
}

/**
 * @param {object} input
 * @param {string} input.todayStr 오늘(KST) 'YYYY-MM-DD'
 * @param {Array<{uid:string, createdDate:string, name:string}>} input.users 최근 가입자
 * @param {Object<string,string[]>} input.logDatesByUid 기록한 날(포인트 받은 날)
 * @param {Object<string,{commentedByOthers:boolean, firstOtherCommentDate:string, kinds:string[], thumbUrl:string}>} input.posts
 *   첫 기록 날의 갤러리 글 요약. 열쇠는 글 id(`${uid}_${date}`). 글이 없으면 빠져 있다.
 */
function buildFirstRecordCommentQueue({ todayStr, users = [], logDatesByUid = {}, posts = {} } = {}) {
    const signupFrom = shift(todayStr, -(SIGNUP_WINDOW_DAYS - 1));
    const queueFrom = shift(todayStr, -(QUEUE_DAYS - 1));

    const firstRecorders = [];
    for (const user of users) {
        if (!within(user.createdDate, signupFrom, todayStr)) continue;
        const dates = [...new Set((logDatesByUid[user.uid] || [])
            .filter((d) => within(d, firstRecordFromDate(user.createdDate), todayStr)))].sort();
        if (dates.length === 0) continue;
        const firstDate = dates[0];
        const postId = `${user.uid}_${firstDate}`;
        const returned = dates.some((d) => d > firstDate && d <= shift(firstDate, RETURN_DAYS));
        firstRecorders.push({ user, firstDate, postId, post: posts[postId] || null, recordedDays: dates.length, returned });
    }

    const queue = firstRecorders
        .filter((r) => r.post && !r.post.commentedByOthers && within(r.firstDate, queueFrom, todayStr))
        .sort((a, b) => (a.firstDate === b.firstDate ? a.user.uid.localeCompare(b.user.uid) : a.firstDate.localeCompare(b.firstDate)))
        .map((r) => ({
            uid: r.user.uid,
            name: String(r.user.name || ""),
            createdDate: r.user.createdDate,
            firstDate: r.firstDate,
            postId: r.postId,
            kinds: r.post.kinds,
            thumbUrl: r.post.thumbUrl,
            photos: r.post.photos || [],
            gratitude: r.post.gratitude || "",
            recordedDays: r.recordedDays,
        }));

    // 2주 뒤 판단(설계 5절): 다음 날까지 댓글을 받은 분과 못 받은 분의 3일 안 복귀.
    // 늦게 달린 댓글은 "못 받음" 으로 센다 — 돌아온 뒤에 받은 댓글은 복귀의 이유가 될 수 없다.
    // 첫 기록 뒤 3일을 다 지켜본 분만 센다(첫 기록이 4~14일 전).
    const judged = firstRecorders.filter((r) => r.post && r.firstDate <= shift(todayStr, -(RETURN_DAYS + 1)));
    const commentedInTime = (r) => !!r.post.firstOtherCommentDate && r.post.firstOtherCommentDate <= shift(r.firstDate, 1);
    const group = (list) => {
        const back = list.filter((r) => r.returned).length;
        return { people: list.length, back, rate: ratio(back, list.length) };
    };
    const commentedCount = firstRecorders.filter((r) => r.post?.commentedByOthers).length;
    const withPost = firstRecorders.filter((r) => r.post).length;

    return {
        todayStr,
        queue,
        summary: {
            firstRecorders: firstRecorders.length,
            withPost,
            commented: commentedCount,
            commentedRate: ratio(commentedCount, withPost),
            returnCommented: group(judged.filter(commentedInTime)),
            returnNotCommented: group(judged.filter((r) => !commentedInTime(r))),
        },
    };
}

/**
 * 첫 기록 환영 댓글(2026-12-18 대표 결정: "어차피 같은 멘트를 달게 되니 자동으로").
 * 대표가 정한 문장을 대표 계정 이름으로 단다. 식단이 없는 첫 기록(운동·수면만)이면 "식사" 를 뺀다.
 */
function buildFirstRecordWelcomeText(kinds = []) {
    const what = Array.isArray(kinds) && kinds.includes("식단") ? "첫 식사 기록" : "첫 기록";
    return `${what}을 남겨주셨네요 ^^ 환영합니다. 해빛스쿨에서 함께 건강 습관 만들어 봅시다!`;
}

module.exports = {
    buildFirstRecordWelcomeText,
    SIGNUP_WINDOW_DAYS,
    QUEUE_DAYS,
    RETURN_DAYS,
    firstRecordFromDate,
    summarizeFirstPost,
    buildFirstRecordCommentQueue,
};
