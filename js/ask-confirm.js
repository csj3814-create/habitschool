/**
 * 지우기·내리기·끊기처럼 되돌리기 어려운 일을 하기 전에 묻는 창(2026-12-30 대표).
 *
 * 브라우저 기본 창(window.confirm)은 앱과 모양이 다르고 단추가 「확인/취소」 뿐이라
 * 무엇을 누르는지 헷갈렸다. 여기서는 단추에 할 일을 그대로 적는다(「내리기 / 그대로 두기」).
 *
 *   if (!(await askConfirm({ text: t('...confirm'), okLabel: t('...ok') }))) return;
 *
 * - text 의 첫 줄이 제목, 나머지가 설명이다.
 * - 바깥을 누르거나 Esc, 뒤로 가기는 모두 「그대로 두기」 다.
 * - <dialog> 의 showModal 은 맨 위 층에 그려져 열려 있던 다른 창에 가리지 않는다.
 */
import { t } from './i18n.js?v=665';

/** 창을 띄운 손가락이 한 번 더 닿아도(두 번 누르기) 답으로 치지 않는 시간. */
export const ASK_CONFIRM_GUARD_MS = 350;

let openDialog = null;

export function splitConfirmText(text) {
    const [title = '', ...rest] = String(text ?? '').trim().split('\n');
    return { title: title.trim(), body: rest.join('\n').trim() };
}

export function askConfirm({ text, okLabel, keepLabel = t('common.keep') }) {
    // 이미 묻고 있으면 두 번째 물음은 하지 않은 것으로 친다.
    if (openDialog) return Promise.resolve(false);
    // showModal 이 없는 옛 브라우저(사파리 15.3 이하)는 기본 창으로 묻는다. 묻지 않고 지우는 일은 없다.
    if (typeof HTMLDialogElement === 'undefined' || !HTMLDialogElement.prototype.showModal) {
        return Promise.resolve(window.confirm(String(text)));
    }
    const { title, body } = splitConfirmText(text);

    const dialog = document.createElement('dialog');
    dialog.className = 'ask-confirm';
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
    const makeButton = (label, kind) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `wallet-modal-btn ${kind}`;
        button.textContent = label;
        actions.append(button);
        return button;
    };
    const keepButton = makeButton(keepLabel, 'cancel');
    const okButton = makeButton(okLabel, 'delete-confirm-btn');
    card.append(actions);
    dialog.append(card);

    openDialog = dialog;
    const openedAt = Date.now();

    return new Promise((resolve) => {
        const settle = (answer) => {
            if (openDialog !== dialog) return;
            openDialog = null;
            window.removeEventListener('popstate', keep);
            if (dialog.open) dialog.close();
            dialog.remove();
            resolve(answer);
        };
        const keep = () => settle(false);

        dialog.addEventListener('click', (event) => {
            if (Date.now() - openedAt < ASK_CONFIRM_GUARD_MS) return;
            if (event.target === okButton) settle(true);
            else if (event.target === keepButton || event.target === dialog) settle(false);
        });
        // 뒤에 열려 있는 창(크게 보기 등)의 Esc·Tab 처리까지 가지 않게 여기서 멈춘다.
        dialog.addEventListener('keydown', (event) => {
            event.stopPropagation();
            if (event.key !== 'Escape') return;
            event.preventDefault();
            settle(false);
        });
        // Esc 와 안드로이드 뒤로 가기. 뒤로 가기를 cancel 로 주지 않는 브라우저는 popstate 로 온다.
        dialog.addEventListener('cancel', keep);
        dialog.addEventListener('close', keep);
        window.addEventListener('popstate', keep);

        document.body.append(dialog);
        dialog.showModal();
        keepButton.focus();
    });
}
