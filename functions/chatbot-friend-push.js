/**
 * 단톡방 챗봇 `!친구` 로 생긴 친구 요청·연결 푸시 (2026-12-11).
 *
 * 챗봇은 관리자 SDK 로 friendships 와 notifications 를 쓰지만 푸시는 보내지 못한다. 그래서 챗봇이 남긴
 * 알림 문서(source:'chatbot')를 보고 앱 서버가 대신 보낸다. 앱에서 보낸 요청·수락은 requestFriend 와
 * respondFriendRequest 가 이미 푸시하므로 source 로 가려 두 번 보내지 않는다.
 *
 * 알림 문서의 source 만 믿지 않는다. 서버만 쓰는 friendships 문서가 그 말과 맞을 때만 보내고,
 * 푸시에 적는 이름도 알림이 아니라 friendships 에서 읽는다.
 *  - friend_request: 아직 답하지 않은 요청이고, 답할 사람이 이 알림을 받는 사람이다.
 *  - friend_connected: 이어진 친구이고, 받는 사람이 먼저 요청한 사람이다. 방에서 방금 연결을 끝낸
 *    사람은 챗봇 답을 이미 봤으므로 보내지 않는다(앱의 수락 푸시와 같다).
 */

const { cleanPublicName } = require("./public-name");

const CHATBOT_FRIEND_NOTIFICATION_TYPES = Object.freeze(["friend_request", "friend_connected"]);

function isChatbotFriendNotification(notification) {
    return notification?.source === "chatbot" && CHATBOT_FRIEND_NOTIFICATION_TYPES.includes(notification.type);
}

/** friendships 에서 읽을 문서 id. 문서 이름으로 쓸 수 없는 값이면 빈 글자. */
function getNotificationFriendshipId(notification) {
    const id = typeof notification?.friendshipId === "string" ? notification.friendshipId.trim() : "";
    return id.includes("/") ? "" : id;
}

/** @returns {{ send: boolean, reason: string, friendName: string }} */
function decideChatbotFriendPush({ notification, friendship }) {
    const skip = (reason) => ({ send: false, reason, friendName: "" });
    if (!isChatbotFriendNotification(notification)) return skip("not-chatbot-friend");
    const recipientId = String(notification.postOwnerId || "");
    if (!recipientId) return skip("no-recipient");
    if (!friendship) return skip("no-friendship");

    const isRequest = notification.type === "friend_request";
    const matches = isRequest
        ? friendship.status === "pending" && friendship.pendingForUid === recipientId
        : friendship.status === "active" && friendship.requesterUid === recipientId;
    if (!matches) return skip("friendship-mismatch");

    const friendUid = (Array.isArray(friendship.users) ? friendship.users : []).find((uid) => uid !== recipientId);
    return { send: true, reason: "", friendName: cleanPublicName(friendship.userNames?.[friendUid]) };
}

module.exports = {
    isChatbotFriendNotification,
    getNotificationFriendshipId,
    decideChatbotFriendPush,
};
