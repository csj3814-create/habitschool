import { t } from './i18n.js?v=650';

/**
 * 플레이 앱 회원에게 평점을 부탁한다 (2026-10-30).
 *
 * 최근 30일 가입 31명 중 12명이 플레이 앱으로 왔는데 스토어 평점은 아직 비어 있다.
 * 기분 좋은 순간 — 연속 기록(3·7·14·30일)을 달성한 순간 — 에 부탁한다.
 *
 * 부르는 자리: **저장 단추를 눌러 저장이 끝난 직후** (2026-12-17 대표). 처음에는 「받기」를 눌러 보상을
 * 받은 직후에만 불러 한 달 반 동안 최대 7명에게만 닿았다(평점 0개). 이미 달성해 둔 회원도 다음 저장 때
 * 가장 높은 단계로 한 번 부탁받는다.
 *
 * - 1.0.12(15) 이상 셸: 앱 안 별점 창 (habitschool://review/request → ReviewActivity). 앱을 떠나지 않고
 *   별점을 바로 찍는다. 띄울지는 구글이 정하고(횟수 제한, 이미 남긴 회원), 떴는지 알려 주지 않는다.
 *   구글 안내대로 "평가하기" 단추에는 걸지 않는다 — 눌렀는데 아무 일도 안 일어날 수 있다.
 * - **누르지 않은 때에 앱 주소를 부르면 크롬이 앱 화면(CustomTabActivity)을 닫아 앱이 꺼진다**
 *   (2026-12-16 v647 사고). 크롬이 "방금 눌렀다" 로 보는 시간은 5초다. 그래서 마지막으로 누른 지 4초가
 *   안 됐을 때만 부르고, 저장이 오래 걸려 지났으면 1분 동안 다음 누름을 기다린다.
 * - 그 전 셸: 앱 안 창이 없으니 스토어로 보내는 카드를 보여 준다.
 * - 웹·아이폰(셸 밖)에서는 아무것도 하지 않는다.
 *
 * 다시 부탁하기 (2026-10-30 대표): 실수로 넘기거나 나중에 추천하고 싶어질 수 있으니,
 * 반응하지 않은 회원에게는 다음 연속 기록 때 한 번 더 부탁한다.
 * - 앱 안 창은 회원이 남겼는지 알 수 없어 단계마다 부르고, 이미 남긴 사람은 구글이 걸러 준다.
 * - 카드에서 "평가하기"를 눌러 스토어로 간 회원에게는 더 부탁하지 않는다.
 *   (스토어에서 실제로 남겼는지는 알 수 없다 — 간 것을 반응으로 본다.)
 * - 같은 단계로는 한 번만, 하루에는 한 번만. 높은 단계로 부탁했으면 그 아래 단계로는 다시
 *   부탁하지 않는다 — 밀린 보상(3일·7일)을 며칠에 나눠 받아도 부탁이 겹치지 않는다.
 *
 * 플레이 정책: 평점의 대가로 포인트를 주지 않는다. "앱이 마음에 드세요?" 처럼 먼저
 * 물어 좋다는 사람만 보내지도 않는다. 카드 문구에 보상 얘기를 넣지 않는 것도 그래서다.
 *
 * 부탁한 기록은 그 기기에만 남긴다(규칙 변경 없이).
 */

export const IN_APP_REVIEW_MIN_NATIVE_VERSION = 15;
export const IN_APP_REVIEW_URL = 'habitschool://review/request?source=after-save';
export const PLAY_REVIEW_MILESTONE_IDS = ['streak3', 'streak7', 'streak14', 'streak30'];
const PLAY_PACKAGE = 'com.habitschool.app';
export const PLAY_STORE_LISTING_URL = `https://play.google.com/store/apps/details?id=${PLAY_PACKAGE}`;
// 브라우저가 플레이 스토어 앱으로 넘기고, 못 넘기면 스토어 웹 페이지를 연다.
export function buildPlayStoreIntentUrl(listingUrl) {
    return `intent://details${new URL(listingUrl).search}#Intent;scheme=market;package=com.android.vending;S.browser_fallback_url=${encodeURIComponent(listingUrl)};end`;
}
export const PLAY_STORE_INTENT_URL = buildPlayStoreIntentUrl(PLAY_STORE_LISTING_URL);
const STATE_KEY_PREFIX = 'habitschoolPlayReviewSheet:';
// v647(앱이 꺼짐)·v648(카드) 때의 기록. "부탁했음" 은 잇지 않고 스토어에 간 것만 잇는다.
const OLD_STATE_KEY_PREFIXES = ['habitschoolPlayReviewCard:', 'habitschoolPlayReview:'];
// 저장한 뒤 이만큼마다 보고, 1분 안에 틈이 없으면 다음 저장으로 미룬다.
const CHECK_INTERVAL_MS = 400;
const CHECK_ATTEMPTS = 150;
// 누른 직후에는 카메라·사진 고르기·다른 창이 막 열리는 중일 수 있어 잠깐 두고 본다.
const TAP_SETTLE_MS = 600;
const TAP_FRESH_MS = 4000;

let lastTapAt = 0;
if (typeof document !== 'undefined') {
    document.addEventListener?.('click', (event) => { if (event.isTrusted) lastTapAt = Date.now(); }, { capture: true, passive: true });
}

/** 지금 앱 주소를 불러도 앱이 꺼지지 않는가 — 방금 누른 것이 아직 유효한가. */
export function canOpenNativeUrl({ tapAt = lastTapAt, now = Date.now(), activation = navigator.userActivation, doc = document } = {}) {
    const age = now - tapAt;
    return activation?.isActive === true && age >= TAP_SETTLE_MS && age <= TAP_FRESH_MS && doc.hasFocus();
}

function todayKst() {
    return new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
}

/**
 * state: { asked: { [milestoneId]: 'yyyy-mm-dd' }, lastAskedDate, wentToStore }
 * 돌려주는 값: 'in-app' | 'store-card' | null
 */
export function decidePlayReviewPrompt({ milestoneId, nativeSource, nativeVersion, state = {}, today = todayKst() } = {}) {
    const id = String(milestoneId || '');
    if (!PLAY_REVIEW_MILESTONE_IDS.includes(id)) return null;
    if (!String(nativeSource || '').trim()) return null;
    if (state.asked?.[id]) return null;
    if (state.lastAskedDate === today) return null;
    if (Number.parseInt(nativeVersion, 10) >= IN_APP_REVIEW_MIN_NATIVE_VERSION) return 'in-app';
    return state.wentToStore ? null : 'store-card';
}

export function recordPlayReviewAsked(state = {}, milestoneId, today = todayKst()) {
    const asked = { ...(state.asked || {}) };
    PLAY_REVIEW_MILESTONE_IDS
        .slice(0, PLAY_REVIEW_MILESTONE_IDS.indexOf(milestoneId) + 1)
        .forEach((id) => { asked[id] = asked[id] || today; });
    return { ...state, asked, lastAskedDate: today };
}

/** 달성한 연속 기록 가운데 가장 높은 단계. 없으면 null. milestones 는 회원 문서의 milestones. */
export function highestReachedStreakMilestone(milestones = {}) {
    return [...PLAY_REVIEW_MILESTONE_IDS].reverse().find((id) => milestones?.[id]?.achieved === true) || null;
}

/** 글을 쓰는 중이거나, 다른 창이 떠 있거나, 화면을 떠나 있으면(카메라·사진 고르기) 부탁하지 않는다. */
export function isQuietForPlayReview(doc = document) {
    if (doc.visibilityState !== 'visible') return false;
    if (doc.activeElement?.matches?.('input, textarea, select, [contenteditable="true"]')) return false;
    return ![...doc.querySelectorAll('[role="dialog"], .modal-overlay, [id$="-modal"]')]
        .some((el) => el.getClientRects().length > 0);
}

function readStored(key) {
    try {
        const parsed = JSON.parse(localStorage.getItem(key) || 'null');
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
        return null;
    }
}

function readState(uid) {
    return readStored(STATE_KEY_PREFIX + uid)
        || (OLD_STATE_KEY_PREFIXES.some((prefix) => readStored(prefix + uid)?.wentToStore) ? { wentToStore: true } : {});
}

function writeState(uid, state) {
    try { localStorage.setItem(STATE_KEY_PREFIX + uid, JSON.stringify(state)); } catch (_) { }
}

function showStoreCard(uid) {
    document.querySelector('.play-review-card')?.remove();
    const card = document.createElement('div');
    card.className = 'play-review-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-labelledby', 'play-review-title');

    const title = document.createElement('div');
    title.className = 'play-review-title';
    title.id = 'play-review-title';
    title.textContent = t('playReview.title');

    const body = document.createElement('p');
    body.className = 'play-review-body';
    body.textContent = t('playReview.body');

    const actions = document.createElement('div');
    actions.className = 'play-review-actions';
    const later = document.createElement('button');
    later.type = 'button';
    later.className = 'play-review-later';
    later.textContent = t('playReview.later');
    later.addEventListener('click', () => card.remove());
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'play-review-open';
    open.textContent = t('playReview.open');
    open.addEventListener('click', () => {
        card.remove();
        writeState(uid, { ...readState(uid), wentToStore: true });
        window.location.href = PLAY_STORE_INTENT_URL;
    });
    actions.append(later, open);

    card.append(title, body, actions);
    document.body.appendChild(card);
    open.focus({ preventScroll: true });
}

let latestRequest = 0;

/**
 * 저장이 끝난 직후에 부른다. 대상이면 앱 안 별점 창(옛 셸은 카드)을 띄우고 무엇을 띄웠는지 돌려준다.
 * 띄우지 못한 부탁은 기억하지 않으므로 다음 저장 때 다시 본다.
 * getMilestones 는 볼 때마다 부른다 — 이번 저장으로 달성한 단계는 정산 뒤에야 들어온다.
 */
export async function askPlayReviewAfterSave({
    uid, getMilestones, nativeSource, nativeVersion,
    isStillCurrent = () => true,
    isQuiet = isQuietForPlayReview,
    canOpen = canOpenNativeUrl,
    wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
    if (!uid || !String(nativeSource || '').trim()) return null;
    latestRequest += 1;
    const request = latestRequest;
    for (let attempt = 0; attempt < CHECK_ATTEMPTS; attempt += 1) {
        await wait(CHECK_INTERVAL_MS);
        if (request !== latestRequest || !isStillCurrent()) return null;
        const milestoneId = highestReachedStreakMilestone(getMilestones());
        const state = readState(uid);
        const how = decidePlayReviewPrompt({ milestoneId, nativeSource, nativeVersion, state });
        if (!how || !isQuiet() || (how === 'in-app' && !canOpen())) continue;
        writeState(uid, recordPlayReviewAsked(state, milestoneId));
        if (how === 'in-app') window.location.href = IN_APP_REVIEW_URL;
        else showStoreCard(uid);
        return how;
    }
    return null;
}
