/**
 * 해빛 정원 가기 — 게임 사이트의 정원 게임과 계정을 잇는 프로필 카드(2026-12-22 대표 결정: 버튼 연결).
 *
 * 처음 한 번 동의를 받고, 서버가 만든 1시간짜리 표를 주소의 # 뒤에 실어 게임 사이트로 보낸다.
 * # 뒤는 서버 기록과 이전 주소(referrer)에 남지 않는다. 서버 쪽은 functions/garden-link.js.
 *
 * 2026-12-23 v657 부터 운영에 열려 있다. 문제가 생기면 아래 GARDEN_LINK_OPEN_IN_PROD 를 false 로 되돌려 배포하면 카드와 문이 숨는다.
 */
import { isPlayModeActive } from './app-mode.js?v=666';

/** 운영에서 카드를 보일지. true 로 바꾸기 전에 개인정보처리방침을 먼저 고친다(tests/garden-link-card.test.js 가 본다). */
export const GARDEN_LINK_OPEN_IN_PROD = true;
/** functions/garden-link.js 의 값과 같아야 한다. 동의 화면의 내용이 바뀌면 둘 다 올린다. */
export const GARDEN_CONSENT_VERSION = 1;

const GAME_ORIGINS = { prod: 'https://game.habitschool.kr', staging: 'https://game.habitschool.kr', local: 'http://localhost:3000' };

export function isGardenLinkOpen(env) {
    return env !== 'prod' || GARDEN_LINK_OPEN_IN_PROD;
}

/** 게임 사이트의 연결 화면. 이미 이어졌으면 표 없이 보내고, 그 화면이 정원을 바로 연다. 앱에서 열면 from=app 을 단다(game-card.js dinerUrl 과 같은 뜻).
 * recorded 는 오늘 기록해야 열리는 문으로 갔다는 표시다. 게임 사이트가 오늘의 도장을 찍는다. 무엇을 기록했는지는 싣지 않고, # 뒤라 서버로 가지 않는다.
 */
export function gardenUrl(env, ticket = '', inApp = isPlayModeActive(), recorded = false) {
    const page = `${GAME_ORIGINS[env] || GAME_ORIGINS.prod}/connect/habitschool${inApp ? '?from=app' : ''}`;
    const notes = [ticket && `code=${encodeURIComponent(ticket)}`, recorded && 'rec=1'].filter(Boolean).join('&');
    return notes ? `${page}#${notes}` : page;
}

/**
 * 게임은 새 창에서 연다(2026-12-23 대표). 서버에 물은 뒤라 브라우저가 새 창을 막을 수 있다 — 그때는 지금 창에서 연다.
 * 'noopener' 를 주면 막혔는지 알 수 없어, 열고 나서 opener 를 끊는다.
 */
export function openGameWindow(url, win = window) {
    const opened = win.open(url, '_blank');
    if (opened) opened.opener = null;
    else win.location.assign(url);
}

/**
 * call(이름, 자료) 는 서버 함수를 부르고 data 를 돌려준다. go(주소) 는 게임을 연다.
 * 돌려주는 함수는 누른 단추를 받아 카드의 「해빛 정원 가기」와 같은 일을 한다(내 기록의 정원 문). 닫혀 있으면 null.
 */
export function initGardenLink({ env, call, go, isSignedIn, askLogin, toast, errorText, confirmEnd, doc = document }) {
    const $ = (id) => doc.getElementById(id);
    const card = $('garden-link-card');
    if (!card || !isGardenLinkOpen(env)) return null;
    card.hidden = false;

    // null 은 아직 모름
    let linked = null;
    // 내 기록의 문(오늘 기록해야 열린다)으로 왔는지. 동의 창을 거쳐도 남아 있어야 한다.
    let recorded = false;

    const show = () => {
        $('garden-link-end').hidden = linked !== true;
        $('garden-link-state').textContent = linked ? '연결되어 있어요.' : '';
    };

    const readStatus = async () => {
        linked = (await call('getGardenLink')).linked === true;
        show();
    };

    const busy = async (button, work) => {
        if (button.disabled) return;
        button.disabled = true;
        try {
            await work();
        } catch (error) {
            console.error('garden link error:', error);
            toast(`⚠️ ${errorText(error, '연결하지 못했어요. 잠시 뒤에 다시 해 주세요.')}`);
        } finally {
            button.disabled = false;
        }
    };

    // 새 창에서 연결을 마치고 이 화면으로 돌아오면 카드를 맞춘다.
    const refreshOnReturn = () => {
        if (doc.visibilityState !== 'visible') return;
        doc.removeEventListener('visibilitychange', refreshOnReturn);
        readStatus()
            .then(() => { if (linked) $('garden-link-code-box').hidden = true; })
            .catch((error) => console.warn('garden link status error:', error?.message || error));
    };

    const closeModal = () => { $('garden-link-modal').style.display = 'none'; };

    const open = (button, fromDoor = false) => {
        recorded = fromDoor;
        if (!isSignedIn()) return askLogin();
        return busy(button, async () => {
            // 끊긴 것을 모르고 보내지 않게 누를 때마다 다시 묻는다.
            await readStatus();
            if (linked) go(gardenUrl(env, '', undefined, recorded));
            else $('garden-link-modal').style.display = 'flex';
        });
    };
    $('garden-link-open').addEventListener('click', (event) => open(event.currentTarget));

    $('garden-link-agree').addEventListener('click', (event) => busy(event.currentTarget, async () => {
        const { code, ticket } = await call('startGardenLink', { consentVersion: GARDEN_CONSENT_VERSION });
        // 게임 사이트가 표를 받지 못했을 때 돌아와서 보고 직접 넣을 6자리 코드를 남겨 둔다.
        $('garden-link-code').textContent = code;
        $('garden-link-code-box').hidden = false;
        closeModal();
        doc.addEventListener('visibilitychange', refreshOnReturn);
        go(gardenUrl(env, ticket, undefined, recorded));
    }));

    $('garden-link-cancel').addEventListener('click', closeModal);
    $('garden-link-modal').addEventListener('click', (event) => {
        if (event.target === event.currentTarget) closeModal();
    });

    $('garden-link-end').addEventListener('click', async (event) => {
        const button = event.currentTarget; // 기다린 뒤에는 비어 있다
        if (!(await confirmEnd('해빛 정원과 연결을 끊을까요?\n들어간 반에서도 나가게 돼요. 게임 속 내 화단은 그대로 있어요.'))) return undefined;
        return busy(button, async () => {
            await call('endGardenLink');
            linked = false;
            $('garden-link-code-box').hidden = true;
            show();
            toast('해빛 정원과 연결을 끊었어요.');
        });
    });

    // 카드가 처음 보일 때 한 번만 상태를 묻는다. 앱을 열 때마다 서버를 부르지 않는다.
    if (typeof IntersectionObserver === 'function') {
        const observer = new IntersectionObserver((entries) => {
            if (!entries.some((entry) => entry.isIntersecting) || !isSignedIn()) return;
            observer.disconnect();
            readStatus().catch((error) => console.warn('garden link status error:', error?.message || error));
        });
        observer.observe(card);
    }
    return (button) => open(button, true);
}
