import { t } from './i18n.js?v=661';
import { isPlayModeActive } from './app-mode.js?v=661';

/**
 * 오늘 기록을 마친 회원에게 해빛 식당 한 판을 권하는 카드 (2026-12-22 대표).
 *
 * 기록이 먼저, 게임은 그다음이다 — 그날 첫 저장에서만 뜬다. 공유 권유·별점 창·첫 기록 창이 먼저 떴으면
 * 그날은 넘어간다(2026-12-23 대표). 「괜찮아요」를 누르면 일주일 쉰다.
 * 병원 연결 회원과 런비커스 앱에는 띄우지 않는다.
 *
 * 게임으로 포인트나 HBT 를 주지 않는다. HBT 는 사고팔 수 있어 게임 결과를 돈으로 바꿔 주는 길이 된다.
 * 카드 문구에도 보상 얘기를 넣지 않는다.
 *
 * 2026-12-23 운영에 열었다. 등급분류는 지금 규모에서 받지 않기로 했다(대표). 게임에 광고나 결제를 붙이면 다시 확인한다.
 * 급히 닫을 때는 아래 값을 false 로 — 카드와 「내 기록」의 식당 문이 함께 사라진다.
 */
export const GAME_CARD_OPEN_IN_PROD = true;
export const DINER_URL = 'https://game.habitschool.kr/diner';
/** 플레이 앱에서 열면 표시를 단다. 게임의 「해빛스쿨로 돌아가기」가 앱 화면(/app)으로 돌아오게 한다(2026-12-23). */
export const dinerUrl = (inApp = isPlayModeActive()) => (inApp ? `${DINER_URL}?from=app` : DINER_URL);

const STATE_KEY_PREFIX = 'habitschoolGameCard:';
const REST_MS = 7 * 86400000;
// 못 본 척 두면 스스로 물러난다. 별점 창은 이 카드가 닫힐 때까지 기다린다(isQuietForPlayReview).
const AUTO_HIDE_MS = 20000;

export function isGameCardOpen(env) {
    return env !== 'prod' || GAME_CARD_OPEN_IN_PROD;
}

/** state: { shownDate: 'yyyy-mm-dd', restUntil: ms } */
export function shouldShowGameCard({ env, uid, dateStr, today, isPartnerApp = false, state = {}, now = Date.now() } = {}) {
    if (!isGameCardOpen(env) || !uid || isPartnerApp) return false;
    // 지난 날짜를 고쳐 저장한 것은 "오늘 기록 끝" 이 아니다.
    if (!dateStr || dateStr !== today) return false;
    return state.shownDate !== today && !(Number(state.restUntil) > now);
}

/**
 * 「내 기록」 맨 위, 식단·운동·마음 칸 아래의 한 줄 — 게임으로 가는 문 (2026-12-23 대표).
 *
 * 오늘 기록하기 전에는 닫혀 있고 누르면 기록하러 간다. 기록하면 문이 열려 게임으로 간다.
 * openGarden 이 있으면 식당을 반으로 줄이고 옆에 해빛 정원을 붙인다. 정원은 처음에 동의를 받으므로
 * 주소로 바로 가지 않고 프로필 카드와 같은 길(js/garden-link.js)을 부른다.
 * 문 아래 한 줄은 게임 사이트의 도장판 얘기다(2026-12-25). 기록하고 이 문으로 들어온 날마다 그림 도장이 하나 찍힌다.
 * 도장은 그 사이트의 브라우저에만 남고 아무것과도 바꾸지 않는다. 포인트·HBT 와 상관없다.
 * 첫 기록도 아직 없는 회원에게는 보이지 않는다 — 그 화면은 할 일 하나만 남긴 자리다.
 * 병원 연결 회원과 런비커스 앱에서는 CSS 가 숨긴다(연결·해제가 화면을 다시 그리지 않아도 맞는다).
 */
export function renderGameDoor(slot, { env, hasAnyRecord = false, recordedToday = false, onRecord = () => {}, openGarden = null, track = () => {} } = {}) {
    if (!slot) return;
    slot.hidden = !isGameCardOpen(env) || !hasAnyRecord;
    if (slot.hidden) {
        slot.replaceChildren();
        return;
    }
    const make = (tag, className, text = '') => {
        const el = document.createElement(tag);
        el.className = className;
        if (text) el.textContent = text;
        return el;
    };
    const door = ({ picture, lines, event, href = '', onOpen = () => {} }) => {
        const link = recordedToday && href;
        const row = make(link ? 'a' : 'button', recordedToday ? 'game-door-row is-open' : 'game-door-row');
        if (link) {
            row.href = href;
            row.target = '_blank';
            row.rel = 'noopener';
        } else {
            row.type = 'button';
        }
        row.addEventListener('click', () => {
            track(recordedToday ? event : 'game_door_locked');
            if (recordedToday) onOpen(row);
            else onRecord();
        });
        const image = make('img', 'game-door-picture');
        image.src = picture;
        image.alt = '';
        image.width = 32;
        image.height = 32;
        const words = make('span', 'game-door-words');
        words.append(...lines.map((text, i) => make('span', i ? 'game-door-sub' : 'game-door-name', text)));
        const arrow = make('span', 'game-door-arrow', '›');
        arrow.setAttribute('aria-hidden', 'true');
        // 잠긴 두 칸에서는 화살표를 빼야 「기록하면 열림」이 한 줄에 들어간다.
        row.append(...(recordedToday || lines.length === 1 ? [image, words, arrow] : [image, words]));
        return row;
    };
    const diner = { picture: '/assets/games/diner.webp', event: 'game_door_open', href: dinerUrl() };
    const stamp = make('p', 'game-door-note', t(recordedToday ? 'gameCard.stampOpen' : 'gameCard.stampWait'));
    if (!openGarden) {
        slot.replaceChildren(door({ ...diner, lines: [t(recordedToday ? 'gameCard.doorOpen' : 'gameCard.doorLocked')] }), stamp);
        return;
    }
    const sub = (key) => t(recordedToday ? key : 'gameCard.doorWait');
    slot.replaceChildren(
        door({ ...diner, lines: [t('gameCard.dinerName'), sub('gameCard.dinerGo')] }),
        door({ picture: '/assets/games/garden.webp', event: 'garden_door_open', onOpen: openGarden, lines: [t('gameCard.gardenName'), sub('gameCard.gardenGo')] }),
        stamp
    );
}

function readState(uid) {
    try {
        return JSON.parse(localStorage.getItem(STATE_KEY_PREFIX + uid) || 'null') || {};
    } catch (_) {
        return {};
    }
}

function writeState(uid, state) {
    try { localStorage.setItem(STATE_KEY_PREFIX + uid, JSON.stringify(state)); } catch (_) { }
}

/** 띄웠으면 true. track(이름) 은 본 수·간 수·쉬기로 한 수를 센다. */
export function maybeShowGameCard({ env, uid, dateStr, today, isPartnerApp, isQuiet = () => true, track = () => {}, now = Date.now() } = {}) {
    const state = readState(uid);
    if (!shouldShowGameCard({ env, uid, dateStr, today, isPartnerApp, state, now })) return false;
    writeState(uid, { ...state, shownDate: today });
    if (!isQuiet()) return false;

    document.querySelector('.game-card')?.remove();
    const make = (tag, className, text = '') => {
        const el = document.createElement(tag);
        el.className = className;
        if (text) el.textContent = text;
        return el;
    };
    const card = make('div', 'game-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-labelledby', 'game-card-title');

    const picture = make('img', 'game-card-picture');
    picture.src = '/assets/games/diner.webp';
    picture.alt = '';
    picture.width = 72;
    picture.height = 72;
    const title = make('div', 'game-card-title', t('gameCard.title'));
    title.id = 'game-card-title';
    const words = make('div', 'game-card-words');
    words.append(title, make('p', 'game-card-body', t('gameCard.body')));
    const top = make('div', 'game-card-top');
    top.append(picture, words);

    const timer = setTimeout(() => card.remove(), AUTO_HIDE_MS);
    const close = () => { clearTimeout(timer); card.remove(); };

    const later = make('button', 'game-card-later', t('gameCard.later'));
    later.type = 'button';
    later.addEventListener('click', () => {
        close();
        writeState(uid, { shownDate: today, restUntil: Date.now() + REST_MS });
        track('game_card_dismiss');
    });
    // 새 창으로 연다. 앱에서는 게임을 닫으면 보던 기록 화면으로 돌아온다.
    const open = make('a', 'game-card-open', t('gameCard.open'));
    open.href = dinerUrl();
    open.target = '_blank';
    open.rel = 'noopener';
    open.addEventListener('click', () => {
        close();
        track('game_card_open');
    });
    const actions = make('div', 'game-card-actions');
    actions.append(later, open);

    card.append(top, actions);
    document.body.appendChild(card);
    track('game_card_view');
    return true;
}
