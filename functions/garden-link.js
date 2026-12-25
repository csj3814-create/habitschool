"use strict";

/**
 * 해빛 정원 연결 — 게임 사이트(game.habitschool.kr)의 정원 게임에 "오늘 했는지"만 알려 준다.
 *
 * 약속 문서: project03/haebit-garden/docs/CONTRACT.md. 설계 메모: tasks/2026-12-22_해빛정원_연결.md.
 *
 *  - 회원이 동의하면 startGardenLink 가 1시간 동안 한 번 쓰는 것 두 개를 만든다. 버튼이 주소에 싣는 긴 표(ticket)와,
 *    버튼이 안 될 때 손으로 넣는 6자리 코드다. 게임 사이트 **서버**가 둘 중 하나를 gardenApi 의 link 로 열쇠와
 *    바꾸면 둘 다 끝난다. 표·코드·열쇠는 해시만 저장한다.
 *  - 6자리는 짧아서 찍어 맞힐 수 있으므로 모두 합쳐 시도 횟수를 센다. 누가 일부러 다 써 버려도 버튼은 그대로 된다.
 *  - 게임 사이트에 같은 이메일로 로그인했으면 묻지 않고 잇는다(linkSameEmail, 2026-12-23 대표). 다르면 표를 쓰지 않고
 *    거절해, 게임 사이트가 「연결하기」 단추를 보인다 — 남이 만든 연결 주소로 들어온 사람이 모르고 이어지지 않게 한다.
 *    게임 사이트가 이메일의 해시를 보내오고 여기서 견준다. 회원의 이메일은 나가지 않는다.
 *  - 나가는 것은 날짜별 식단·운동·마음 여부와 반 합계뿐이다. 이름·uid·점수·사진·내용은 보내지 않는다.
 *    워치(Health Connect)로 채워진 운동·걸음·잠도 "했음" 으로 센다. 두 사이트의 운영자가 같아 제3자 제공이 아니다(2026-12-22
 *    대표 결정). 워치에서 왔다는 것과 수치는 보내지 않는다.
 *  - garden_links/{uid} 하나에 동의·코드·열쇠·반이 모두 있다. 탈퇴하면 이 문서 하나로 연결도 반도 사라진다
 *    (account-deletion.js). 30일 보관 때는 보관함으로 옮겨 가 바로 멈춘다 — 그래서 여기서 account_holds 를
 *    따로 보지 않아도 된다.
 *  - 두 컬렉션 모두 firestore.rules 에 없다 = 클라이언트는 읽지도 쓰지도 못한다.
 */

const { onCall: baseOnCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { localizedOnCall } = require("./error-messages");
const onCall = localizedOnCall(baseOnCall);
const admin = require("firebase-admin");
const crypto = require("crypto");
const { getMemberToday, getDateStringInZone, addDaysToDateString, DEFAULT_TIME_ZONE } = require("./member-time");

const LINKS = "garden_links";
const GARDENS = "garden_classes";
/** 손으로 넣은 코드의 시도 횟수. 회원 정보는 없다. */
const CODE_TRIES_DOC = "garden_limits/link_code";

/** 동의 화면의 내용이 바뀌면 올린다. 옛 동의로는 새 코드를 만들지 않는다. */
const GARDEN_CONSENT_VERSION = 1;
/** 게임을 먼저 해 보고 나서 이을 수 있게 1시간(2026-12-26 대표). */
const CODE_TTL_MS = 60 * 60 * 1000;
const CODE_LENGTH = 6;
/** 10분 동안 모든 사람의 코드 시도를 합쳐 이만큼. 코드는 31^6(약 8억 8천만) 가지다. */
const CODE_TRIES = 300;
/** 시도를 세는 시간은 코드 수명과 따로 둔다. 늘리면 누가 다 써 버렸을 때 모두가 그만큼 막힌다. */
const CODE_TRIES_WINDOW_MS = 10 * 60 * 1000;
const TICKET = /^[\w-]{32}$/;
const RECORD_DAYS = 14;
const MAX_MEMBERS = 30;
/** 반 만들기·들어가기 시도. 초대 코드를 찍어 맞히지 못하게 한다. */
const CLASS_TRIES = 10;
const CLASS_TRIES_WINDOW_MS = 60 * 60 * 1000;
/** 반 합계는 최대 30명 × 14일을 읽으므로 1분 동안 다시 쓴다. */
const PULSE_TTL_MS = 60 * 1000;

const SEASON_EPOCH = "2026-12-21";
const SEASON_DAYS = 14;
const HABITS = Object.freeze(["diet", "exercise", "mind"]);
/** 헷갈리는 0·O·1·I·L 을 뺀 31글자. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function getDb() {
    if (!admin.apps.some((app) => app?.name === "[DEFAULT]")) admin.initializeApp();
    return admin.firestore();
}

const sha256 = (text) => crypto.createHash("sha256").update(String(text)).digest("hex");
/** 게임 사이트도 똑같이 만든다: 앞뒤 빈칸을 떼고 소문자로 바꾼 이메일의 sha256(16진수). */
const emailHash = (email) => sha256(String(email).trim().toLowerCase());
const cleanCode = (raw) => String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);

function randomCode(length) {
    let code = "";
    for (let i = 0; i < length; i += 1) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    return code;
}

/** 그날 한 항목. 서버가 계산한 점수만 믿는다(옛 기록은 true 로 적혀 있다). */
function doneHabits(log) {
    const awarded = log?.awardedPoints || log?.awarded || {};
    return HABITS.filter((habit) => Number(awarded[`${habit}Points`] || 0) > 0 || awarded[habit] === true);
}

const SEASONS = Object.freeze([
    ["겨울 해빛 정원", "추운 날에도 우리 반이 함께 정원을 돌봐요."],
    ["봄맞이 해빛 정원", "우리 반이 함께 빈 터에 봄 정원을 완성해요."],
    ["여름 해빛 정원", "우리 반이 함께 싱그러운 여름 정원을 가꿔요."],
    ["가을 해빛 정원", "우리 반이 함께 가을빛 정원을 물들여요."],
]);

/** 한국 날짜로 14일씩 이어지는 시즌. */
function seasonFor(koreaDate) {
    const age = Math.max(0, Math.round((Date.parse(`${koreaDate}T00:00:00Z`) - Date.parse(`${SEASON_EPOCH}T00:00:00Z`)) / 86400000));
    const round = Math.floor(age / SEASON_DAYS);
    const start = addDaysToDateString(SEASON_EPOCH, round * SEASON_DAYS);
    const [name, tagline] = SEASONS[Math.floor((Number(start.slice(5, 7)) % 12) / 3)];
    return { start, id: `s${round + 1}`, name, tagline, totalDays: SEASON_DAYS, dayIndex: (age % SEASON_DAYS) + 1 };
}

/** 2~12글자. 다른 회원에게 보이는 이름이라 꺾쇠와 보이지 않는 글자는 받지 않는다. */
function cleanClassName(raw) {
    const name = String(raw ?? "").normalize("NFC").trim().replace(/\s+/g, " ");
    const length = [...name].length;
    return length >= 2 && length <= 12 && !/[<>\p{C}]/u.test(name) ? name : null;
}

const fail = (status, error) => ({ status, body: { error } });

async function readLogs(db, pairs) {
    if (!pairs.length) return [];
    const refs = pairs.map(([uid, date]) => db.doc(`daily_logs/${uid}_${date}`));
    const snaps = await db.getAll(...refs, { fieldMask: ["awardedPoints", "awarded"] });
    return snaps.map((snap, i) => ({ uid: pairs[i][0], date: pairs[i][1], done: snap.exists ? doneHabits(snap.data()) : [] }));
}

async function readGarden(db, gardenId, season, koreaToday, now) {
    const ref = db.doc(`${GARDENS}/${gardenId}`);
    const snap = await ref.get();
    if (!snap.exists) return null;
    const data = snap.data();
    let pulse = data.pulse;
    if (!pulse || pulse.date !== koreaToday || !(now - pulse.at < PULSE_TTL_MS)) {
        const members = await db.collection(LINKS).where("gardenId", "==", gardenId).get();
        const uids = members.docs.map((doc) => doc.id);
        const pairs = [];
        for (let i = 0; i < season.dayIndex; i += 1) {
            for (const uid of uids) pairs.push([uid, addDaysToDateString(season.start, i)]);
        }
        const logs = await readLogs(db, pairs);
        pulse = {
            at: now,
            date: koreaToday,
            memberCount: uids.length,
            activeToday: logs.filter((log) => log.date === koreaToday && log.done.length).length,
            light: logs.reduce((sum, log) => sum + log.done.length, 0),
        };
        await ref.set({ pulse }, { merge: true });
    }
    return {
        id: gardenId,
        name: data.name,
        inviteCode: data.inviteCode,
        memberCount: pulse.memberCount,
        activeToday: pulse.activeToday,
        light: pulse.light,
        goal: Math.max(1, Math.round(pulse.memberCount * SEASON_DAYS * 1.2)),
    };
}

async function buildSnapshot(db, uid, gardenId, now) {
    const user = await db.doc(`users/${uid}`).get();
    if (!user.exists) return fail(401, "unlinked");
    const today = getMemberToday(user.data(), now);
    const koreaToday = getDateStringInZone(now, DEFAULT_TIME_ZONE);
    const { start, ...season } = seasonFor(koreaToday);
    const dates = Array.from({ length: RECORD_DAYS }, (_, i) => addDaysToDateString(today, i - RECORD_DAYS + 1));
    const [mine, garden] = await Promise.all([
        readLogs(db, dates.map((date) => [uid, date])),
        gardenId ? readGarden(db, gardenId, { ...season, start }, koreaToday, now) : null,
    ]);
    const days = mine
        .filter((log) => log.done.length)
        .map((log) => ({ date: log.date, ...Object.fromEntries(HABITS.map((habit) => [habit, log.done.includes(habit)])) }));
    return { status: 200, body: { v: 1, today, days, garden, season } };
}

/** 찾아보기 **전에** 센다. 세지 못하면 던져서, 세지 않은 시도가 맞을 수 없게 한다. */
async function takeCodeTry(db, now) {
    const ref = db.doc(CODE_TRIES_DOC);
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const tries = snap.exists ? snap.data() : null;
        const fresh = !tries || now - tries.since >= CODE_TRIES_WINDOW_MS;
        if (!fresh && tries.count >= CODE_TRIES) return false;
        tx.set(ref, fresh ? { since: now, count: 1 } : { since: tries.since, count: tries.count + 1 });
        return true;
    });
}

/** 확인된 이메일만. 없으면 null. */
async function readVerifiedEmail(uid) {
    const user = await admin.auth().getUser(uid);
    return user.emailVerified && user.email ? user.email : null;
}

/** raw 는 버튼이 실어 온 표이거나 손으로 넣은 6자리 코드다. mayLink(uid) 가 거짓이면 표를 쓰지 않고 거절한다. */
async function redeemCode(db, raw, now, mayLink = null) {
    const ticket = typeof raw === "string" && TICKET.test(raw);
    const code = ticket ? raw : cleanCode(raw);
    if (!ticket && code.length !== CODE_LENGTH) return fail(400, "bad_code");
    if (!ticket && !(await takeCodeTry(db, now))) return fail(429, "too_many");
    const field = ticket ? "ticketHash" : "codeHash";
    const hash = sha256(code);
    const found = await db.collection(LINKS).where(field, "==", hash).limit(1).get();
    if (found.empty) return fail(400, "bad_code");
    const ref = found.docs[0].ref;
    if (mayLink && !(await mayLink(ref.id))) return fail(409, "other_account");
    const token = crypto.randomBytes(32).toString("base64url");
    // 같은 것이 동시에 두 번 와도, 표와 코드가 함께 와도 한 번만 바뀐다.
    const ok = await db.runTransaction(async (tx) => {
        const link = await tx.get(ref);
        const data = link.exists ? link.data() : {};
        if (data[field] !== hash || !(data.codeExpiresAt > now)) return false;
        tx.set(ref, { codeHash: null, ticketHash: null, codeExpiresAt: 0, tokenHash: sha256(token), linkedAt: now }, { merge: true });
        return true;
    });
    return ok ? { status: 200, body: { token } } : fail(400, "bad_code");
}

/** 반 만들기·들어가기 횟수. 넘으면 null, 아니면 저장할 새 값. */
function nextTries(link, now) {
    const tries = link.classTries;
    if (!tries || now - tries.since >= CLASS_TRIES_WINDOW_MS) return { since: now, count: 1 };
    return tries.count >= CLASS_TRIES ? null : { since: tries.since, count: tries.count + 1 };
}

/** 초대 코드가 겹치지 않는 새 반의 자리. */
async function freeInviteCode(db) {
    for (let i = 0; i < 5; i += 1) {
        const inviteCode = randomCode(6);
        const same = await db.collection(GARDENS).where("inviteCode", "==", inviteCode).limit(1).get();
        if (same.empty) return inviteCode;
    }
    throw new Error("no free invite code");
}

/** 반에 넣는다. pick 은 트랜잭션 안에서 { gardenId, create? } 또는 { error } 를 준다. */
async function enterGarden(db, linkRef, now, pick) {
    return db.runTransaction(async (tx) => {
        const snap = await tx.get(linkRef);
        if (!snap.exists) return fail(401, "unlinked");
        const link = snap.data();
        if (link.gardenId) return fail(409, "already_in_garden");
        const classTries = nextTries(link, now);
        if (!classTries) return fail(429, "too_many");
        const picked = await pick(tx);
        if (picked.error) {
            // 틀린 시도도 세어야 하므로 던지지 않고 저장한다.
            tx.set(linkRef, { classTries }, { merge: true });
            return picked.error;
        }
        const gardenRef = db.doc(`${GARDENS}/${picked.gardenId}`);
        tx.set(gardenRef, picked.create || { pulse: null }, { merge: true });
        tx.set(linkRef, { classTries, gardenId: picked.gardenId }, { merge: true });
        return { gardenId: picked.gardenId };
    });
}

async function createGarden(db, linkRef, rawName, now) {
    const name = cleanClassName(rawName);
    if (!name) return fail(400, "bad_name");
    const inviteCode = await freeInviteCode(db);
    const gardenId = `g_${crypto.randomBytes(9).toString("hex")}`;
    return enterGarden(db, linkRef, now, async () => ({ gardenId, create: { name, inviteCode, createdAt: now, pulse: null } }));
}

async function joinGarden(db, linkRef, rawCode, now) {
    const inviteCode = cleanCode(rawCode);
    return enterGarden(db, linkRef, now, async (tx) => {
        const found = await tx.get(db.collection(GARDENS).where("inviteCode", "==", inviteCode).limit(1));
        if (!inviteCode || found.empty) return { error: fail(404, "no_such_garden") };
        const gardenId = found.docs[0].id;
        const members = await tx.get(db.collection(LINKS).where("gardenId", "==", gardenId));
        if (members.size >= MAX_MEMBERS) return { error: fail(409, "garden_full") };
        return { gardenId };
    });
}

async function leaveGarden(db, linkRef, gardenId) {
    await linkRef.set({ gardenId: null }, { merge: true });
    if (gardenId) await db.doc(`${GARDENS}/${gardenId}`).set({ pulse: null }, { merge: true });
}

/** 연결 끊기 = 동의 철회. 문서를 통째로 지우고 반에서도 빠진다. */
async function removeLink(db, uid) {
    const ref = db.doc(`${LINKS}/${uid}`);
    const snap = await ref.get();
    if (!snap.exists) return;
    const { gardenId } = snap.data();
    await ref.delete();
    if (gardenId) await db.doc(`${GARDENS}/${gardenId}`).set({ pulse: null }, { merge: true });
}

/** 게임 사이트 서버가 부르는 한 곳. { status, body } 를 돌려준다. */
async function handleGardenRequest({ db, body, token, now = Date.now(), emailOf = readVerifiedEmail }) {
    const action = body && typeof body === "object" ? body.action : null;
    if (action === "link") return redeemCode(db, body.code, now);
    if (action === "linkSameEmail") {
        // 버튼이 실어 온 표만 받는다. 손으로 넣은 코드는 이미 본인이 누른 것이라 link 로 온다.
        if (typeof body.code !== "string" || !TICKET.test(body.code)) return fail(400, "bad_code");
        return redeemCode(db, body.code, now, async (uid) => {
            const email = await emailOf(uid);
            return Boolean(email) && body.emailHash === emailHash(email);
        });
    }

    if (!token) return fail(401, "unlinked");
    const found = await db.collection(LINKS).where("tokenHash", "==", sha256(token)).limit(1).get();
    if (found.empty) return fail(401, "unlinked");
    const { ref, id: uid } = found.docs[0];
    const link = found.docs[0].data();

    let gardenId = link.gardenId || null;
    switch (action) {
        case "snapshot":
            break;
        case "createGarden":
        case "joinGarden": {
            const entered = action === "createGarden"
                ? await createGarden(db, ref, body.name, now)
                : await joinGarden(db, ref, body.inviteCode, now);
            if (!entered.gardenId) return entered;
            gardenId = entered.gardenId;
            break;
        }
        case "leaveGarden":
            await leaveGarden(db, ref, gardenId);
            gardenId = null;
            break;
        case "unlink":
            await removeLink(db, uid);
            return { status: 200, body: { ok: true } };
        default:
            return fail(400, "server");
    }
    return buildSnapshot(db, uid, gardenId, now);
}

/** 앱의 카드가 쓰는 상태. */
async function readLinkStatus(db, uid) {
    const snap = await db.doc(`${LINKS}/${uid}`).get();
    return { linked: Boolean(snap.exists && snap.data().tokenHash) };
}

async function startLink({ db, uid, consentVersion, now = Date.now() }) {
    if (consentVersion !== GARDEN_CONSENT_VERSION) {
        throw new HttpsError("failed-precondition", "해빛 정원 연결에 동의해 주세요.");
    }
    const user = await db.doc(`users/${uid}`).get();
    if (!user.exists) throw new HttpsError("not-found", "사용자를 찾을 수 없습니다.");
    const code = randomCode(CODE_LENGTH);
    const ticket = crypto.randomBytes(24).toString("base64url");
    // 이미 이어진 회원이 새 코드를 만들어도 게임에서 새로 잇기 전까지는 예전 연결이 그대로다.
    await db.doc(`${LINKS}/${uid}`).set({
        consent: { version: GARDEN_CONSENT_VERSION, at: now },
        codeHash: sha256(code),
        ticketHash: sha256(ticket),
        codeExpiresAt: now + CODE_TTL_MS,
    }, { merge: true });
    return { code, ticket, expiresAt: new Date(now + CODE_TTL_MS).toISOString() };
}

exports.gardenApi = onRequest(
    { region: "asia-northeast3", cors: false, maxInstances: 10, timeoutSeconds: 30 },
    async (req, res) => {
        res.set("Cache-Control", "no-store");
        if (req.method !== "POST" || (req.rawBody?.length || 0) > 2000) {
            res.status(400).json({ error: "server" });
            return;
        }
        try {
            const token = /^Bearer ([\w-]{20,100})$/.exec(req.get("authorization") || "")?.[1] || null;
            const { status, body } = await handleGardenRequest({ db: getDb(), body: req.body, token });
            res.status(status).json(body);
        } catch (error) {
            console.error("[gardenApi] 실패:", error?.message || error);
            res.status(500).json({ error: "server" });
        }
    }
);

const CALL_OPTIONS = { region: "asia-northeast3", maxInstances: 10, timeoutSeconds: 30 };

function requireUid(request) {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
    return uid;
}

exports.getGardenLink = onCall(CALL_OPTIONS, async (request) => readLinkStatus(getDb(), requireUid(request)));

exports.startGardenLink = onCall(CALL_OPTIONS, async (request) => startLink({
    db: getDb(),
    uid: requireUid(request),
    consentVersion: request.data?.consentVersion,
}));

exports.endGardenLink = onCall(CALL_OPTIONS, async (request) => {
    await removeLink(getDb(), requireUid(request));
    return { linked: false };
});

exports._test = {
    GARDEN_CONSENT_VERSION, MAX_MEMBERS, CLASS_TRIES, CODE_TRIES, CODE_TRIES_DOC,
    cleanClassName, doneHabits, seasonFor, handleGardenRequest, startLink, readLinkStatus, removeLink,
};
