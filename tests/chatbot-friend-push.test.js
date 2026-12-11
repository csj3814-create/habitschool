// 단톡방 챗봇 !친구 로 생긴 친구 요청·연결 푸시 (functions/chatbot-friend-push.js).
// 실제 트리거까지 도는 확인은 scripts/emulator-chatbot-friend-push.mjs.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const push = require('../functions/chatbot-friend-push.js');
const ROOT = resolve(__dirname, '..');

// 챗봇 commands/addFriend.js 가 쓰는 모양: asker 가 먼저 요청하고 answerer 가 방에서 마저 잇는다.
const pending = {
    users: ['answerer', 'asker'], userNames: { asker: '민지', answerer: '준호' },
    status: 'pending', requesterUid: 'asker', pendingForUid: 'answerer',
};
const active = { ...pending, status: 'active', pendingForUid: null };
const request = { source: 'chatbot', type: 'friend_request', postOwnerId: 'answerer', friendshipId: 'answerer__asker', fromUserName: '적힌 이름' };
const connected = { source: 'chatbot', type: 'friend_connected', postOwnerId: 'asker', friendshipId: 'answerer__asker', fromUserName: '적힌 이름' };
const decide = (notification, friendship) => push.decideChatbotFriendPush({ notification, friendship });

describe('보내는 경우', () => {
    it('요청을 받은 사람에게, 요청한 사람 이름으로', () => {
        expect(decide(request, pending)).toEqual({ send: true, reason: '', friendName: '민지' });
    });
    it('먼저 요청한 사람에게, 마저 이은 사람 이름으로', () => {
        expect(decide(connected, active)).toEqual({ send: true, reason: '', friendName: '준호' });
    });
});

describe('보내지 않는 경우', () => {
    it('앱이 만든 알림(source 없음)은 앱이 이미 푸시했다', () => {
        for (const note of [request, connected]) {
            const { source, ...fromApp } = note;
            expect(push.isChatbotFriendNotification(fromApp)).toBe(false);
            expect(decide(fromApp, note.type === 'friend_request' ? pending : active).send).toBe(false);
        }
    });
    it('챗봇이 적었다고 해도 친구 요청·연결이 아니면', () => {
        for (const type of ['friend_declined', 'gallery_comment', 'challenge_settled', undefined]) {
            expect(push.isChatbotFriendNotification({ ...request, type })).toBe(false);
        }
        expect(push.isChatbotFriendNotification(undefined)).toBe(false);
    });
    it('방에서 방금 연결을 끝낸 사람의 알림', () => {
        expect(decide({ ...connected, postOwnerId: 'answerer' }, active).reason).toBe('friendship-mismatch');
    });
    it('friendships 와 맞지 않는 알림', () => {
        expect(decide(request, null).reason).toBe('no-friendship');
        expect(decide(request, active).reason).toBe('friendship-mismatch');
        expect(decide(connected, pending).reason).toBe('friendship-mismatch');
        expect(decide({ ...request, postOwnerId: 'stranger' }, pending).reason).toBe('friendship-mismatch');
        expect(decide({ ...connected, postOwnerId: 'stranger' }, active).reason).toBe('friendship-mismatch');
        expect(decide(request, { ...pending, status: 'declined' }).reason).toBe('friendship-mismatch');
        expect(decide({ ...request, postOwnerId: '' }, { ...pending, pendingForUid: '' }).reason).toBe('no-recipient');
    });
    it('문서 이름으로 쓸 수 없는 friendshipId 는 읽지 않는다', () => {
        for (const friendshipId of ['a/b', '', undefined, 7]) {
            expect(push.getNotificationFriendshipId({ friendshipId })).toBe('');
        }
        expect(push.getNotificationFriendshipId(request)).toBe('answerer__asker');
    });
});

it('알림 트리거는 하나이고, 챗봇 알림을 댓글 알림보다 먼저 가른다', () => {
    const runtime = readFileSync(resolve(ROOT, 'functions/runtime.js'), 'utf8');
    expect(runtime.match(/document: "notifications\//g)).toHaveLength(1);
    const trigger = runtime.slice(runtime.indexOf('exports.sendGalleryCommentPush = onDocumentCreated('));
    expect(trigger.indexOf('isChatbotFriendNotification(notification)')).toBeGreaterThan(0);
    expect(trigger.indexOf('isChatbotFriendNotification(notification)')).toBeLessThan(trigger.indexOf('GALLERY_COMMENT_NOTIFICATION_TYPES.includes'));
});
