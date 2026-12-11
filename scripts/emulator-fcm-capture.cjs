// 에뮬레이터 전용: 함수가 FCM 으로 보내려던 푸시를 보내지 않고 파일(FCM_CAPTURE_FILE)에 한 줄씩 적는다.
// NODE_OPTIONS=--require 로 끼운다. scripts/emulator-chatbot-friend-push.mjs 머리말 참고.
const fs = require('node:fs');
const path = require('node:path');

if (process.env.FCM_CAPTURE_FILE && process.env.FUNCTIONS_EMULATOR === 'true') {
    const { Messaging } = require(path.join(__dirname, '../functions/node_modules/firebase-admin/lib/messaging/messaging.js'));
    Messaging.prototype.sendEachForMulticast = async (message) => {
        fs.appendFileSync(process.env.FCM_CAPTURE_FILE, `${JSON.stringify(message)}\n`);
        return { responses: message.tokens.map(() => ({ success: true })), successCount: message.tokens.length, failureCount: 0 };
    };
}
