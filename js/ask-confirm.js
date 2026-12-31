/**
 * 앱 안에서 묻고 알리는 창(2026-12-30, 2026-12-31 대표).
 *
 * 브라우저 기본 창(confirm·alert·prompt)은 앱과 모양이 다르고 단추가 「확인/취소」 뿐이라
 * 무엇을 누르는지 헷갈렸다. 여기서는 단추에 할 일을 그대로 적는다(「내리기 / 그대로 두기」).
 *
 *   if (!(await askConfirm({ text: t('...confirm'), okLabel: t('...ok') }))) return;
 *   await showNotice({ text: '...' });
 *   const reason = await askChoice({ text: '...', choices: [{ label, value }] });
 *
 * - text 의 첫 줄이 제목, 나머지가 설명이다.
 * - 되돌리기 어려운 일은 빨간 단추, 받기·동의·바꾸기처럼 지우지 않는 일은 tone: 'go' 로 주황 단추(옆은 「취소」).
 * - 바깥을 누르거나 Esc, 뒤로 가기는 모두 하지 않는 쪽이다.
 * - 기본 창과 달리 묻는 동안 화면이 멈추지 않는다. 답을 받은 뒤에는 회원·날짜·고른 파일이 그대로인지 다시 본다.
 * - <dialog> 의 showModal 은 맨 위 층에 그려져 열려 있던 다른 창에 가리지 않는다.
 */
import { t } from './i18n.js?v=668';

/** 창을 띄운 손가락이 한 번 더 닿아도(두 번 누르기) 답으로 치지 않는 시간. */
export const ASK_CONFIRM_GUARD_MS = 350;

/** 지금 떠 있는 창: { closed } 또는 null. closed 는 닫히면 끝나는 약속. */
let current = null;
/** 떠 있거나 차례를 기다리는 물음. 같은 단추를 두 번 눌러도 같은 물음이 또 뜨지 않게 한다. */
const asking = new Set();

/** 답을 기다리는 창이 떠 있는지. 시간을 재는 쪽이 읽는 시간을 빼는 데 쓴다. */
export function isAskOpen() {
    return Boolean(current);
}

export function splitConfirmText(text) {
    const [title = '', ...rest] = String(text ?? '').trim().split('\n');
    return { title: title.trim(), body: rest.join('\n').trim() };
}

// showModal 이 없는 옛 브라우저(사파리 15.3 이하)는 기본 창으로 묻는다. 묻지 않고 지우는 일은 없다.
function canShowDialog() {
    return typeof HTMLDialogElement !== 'undefined' && Boolean(HTMLDialogElement.prototype.showModal);
}

/** 창 하나를 띄우고 누른 단추의 value 를 돌려준다. 그냥 닫으면 dismissValue. */
function openWindow({ text, buttons, dismissValue, stacked = false }) {
    const { title, body } = splitConfirmText(text);

    const dialog = document.createElement('dialog');
    dialog.className = stacked ? 'ask-confirm is-stacked' : 'ask-confirm';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'ask-confirm-title');

    const card = document.createElement('div');
    card.className = 'wallet-modal';
    const titleEl = document.createElement('div');
    titleEl.className = 'ask-confirm-title';
    titleEl.id = 'ask-confirm-title';
    titleEl.textContent = title;
    card.append(titleEl);
    if (body) {
        const bodyEl = document.createElement('p');
        bodyEl.className = 'ask-confirm-body';
        bodyEl.id = 'ask-confirm-body';
        bodyEl.textContent = body;
        dialog.setAttribute('aria-describedby', 'ask-confirm-body');
        card.append(bodyEl);
    }
    const actions = document.createElement('div');
    actions.className = 'wallet-modal-actions';
    const answers = new Map();
    let focusTarget = null;
    buttons.forEach(({ label, kind, value, focus }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `wallet-modal-btn ${kind}`;
        button.textContent = label;
        answers.set(button, value);
        if (focus) focusTarget = button;
        actions.append(button);
    });
    card.append(actions);
    dialog.append(card);

    const openedAt = Date.now();
    const mine = { closed: null };
    current = mine;
    mine.closed = new Promise((resolve) => {
        const settle = (answer) => {
            if (current !== mine) return;
            current = null;
            window.removeEventListener('popstate', dismiss);
            if (dialog.open) dialog.close();
            dialog.remove();
            resolve(answer);
        };
        const dismiss = () => settle(dismissValue);

        dialog.addEventListener('click', (event) => {
            if (Date.now() - openedAt < ASK_CONFIRM_GUARD_MS) return;
            if (answers.has(event.target)) settle(answers.get(event.target));
            else if (event.target === dialog) dismiss();
        });
        // 뒤에 열려 있는 창(크게 보기 등)의 Esc·Tab 처리까지 가지 않게 여기서 멈춘다.
        dialog.addEventListener('keydown', (event) => {
            event.stopPropagation();
            if (event.key !== 'Escape') return;
            event.preventDefault();
            dismiss();
        });
        // Esc 와 안드로이드 뒤로 가기. 뒤로 가기를 cancel 로 주지 않는 브라우저는 popstate 로 온다.
        dialog.addEventListener('cancel', dismiss);
        dialog.addEventListener('close', dismiss);
        window.addEventListener('popstate', dismiss);

        document.body.append(dialog);
        dialog.showModal();
        focusTarget?.focus();
    });
    return mine.closed;
}

/**
 * 창은 하나씩만. 다른 물음이 떠 있으면 차례를 기다렸다가 묻는다(저절로 뜨는 물음이 답 없이 거절되지 않게).
 * 같은 물음이 이미 떠 있거나 기다리는 중이면 repeatValue(하지 않은 것).
 */
async function askInTurn(options, repeatValue) {
    const key = String(options.text);
    if (asking.has(key)) return repeatValue;
    asking.add(key);
    try {
        while (current) await current.closed;
        return await openWindow(options);
    } finally {
        asking.delete(key);
    }
}

/** 할지 말지 묻는다. 할 때만 true. */
export async function askConfirm({ text, okLabel, tone = 'danger', keepLabel = t(tone === 'go' ? 'common.cancel' : 'common.keep') }) {
    if (!canShowDialog()) return window.confirm(String(text));
    return askInTurn({
        text,
        dismissValue: false,
        buttons: [
            { label: keepLabel, kind: 'cancel', value: false, focus: true },
            { label: okLabel, kind: tone === 'go' ? 'confirm' : 'delete-confirm-btn', value: true }
        ]
    }, false);
}

/** 알리기만 한다. 다른 창이 떠 있으면 닫힌 뒤에 보여 준다(알림은 버리지 않는다). */
export async function showNotice({ text, okLabel = t('common.gotIt') }) {
    if (!canShowDialog()) {
        window.alert(String(text));
        return;
    }
    await askInTurn({
        text,
        dismissValue: undefined,
        buttons: [{ label: okLabel, kind: 'confirm', value: undefined, focus: true }]
    });
}

/** 여러 개 중 하나를 고르게 한다. 고른 value, 고르지 않으면 null. */
export async function askChoice({ text, choices, cancelLabel = t('common.cancel') }) {
    if (!canShowDialog()) {
        const list = choices.map(({ label }, index) => `${index + 1}. ${label}`).join('\n');
        const picked = window.prompt(`${text}\n\n${list}`);
        return choices[Number(picked) - 1]?.value ?? null;
    }
    return askInTurn({
        text,
        dismissValue: null,
        stacked: true,
        buttons: [
            ...choices.map(({ label, value }) => ({ label, kind: 'choice', value })),
            { label: cancelLabel, kind: 'cancel', value: null, focus: true }
        ]
    }, null);
}
