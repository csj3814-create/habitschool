// 에뮬레이터 전용: 알림 문서를 만들었을 때 sendGalleryCommentPush 가 챗봇 친구 알림만 한 번 푸시하는지 본다.
// 실제 FCM 은 부르지 않고 emulator-fcm-capture.cjs 가 파일에 적는다. 운영·스테이징 데이터는 건드리지 않는다.
//
//   FCM_CAPTURE_FILE=<빈 파일> NODE_OPTIONS="--require ./scripts/emulator-fcm-capture.cjs" \
//   firebase emulators:exec --only firestore,functions --project demo-habitschool "node scripts/emulator-chatbot-friend-push.mjs"
import fs from 'node:fs';

const PROJECT = process.env.GCLOUD_PROJECT || 'demo-habitschool';
const CAPTURE = process.env.FCM_CAPTURE_FILE;
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
if (!CAPTURE) throw new Error('FCM_CAPTURE_FILE 이 필요하다(머리말 참고)');

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? '통과' : '실패'}  ${name} ${extra}`); if (!ok) failed++; };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const val = (v) => v === null ? { nullValue: null }
    : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
    : typeof v === 'object' ? { mapValue: { fields: fields(v) } }
    : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) };
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
async function put(path, data) {
    const res = await fetch(`${FS}/${path}`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ fields: fields(data) }) });
    if (!res.ok) throw new Error(`${path} ${res.status} ${await res.text()}`);
}
const sentTo = (uid) => (fs.existsSync(CAPTURE) ? fs.readFileSync(CAPTURE, 'utf8') : '').split('\n').filter(Boolean)
    .map((line) => JSON.parse(line)).filter((message) => message.tokens.includes(`token-${uid}`));

let n = 0;
/** asker 가 먼저 요청하고 answerer 가 답하는 두 사람. 회원·기기·친구 문서를 만든다. */
async function pair(status, { locale = 'ko' } = {}) {
    const [asker, answerer] = [`asker${++n}`, `answerer${n}`];
    for (const uid of [asker, answerer]) {
        await put(`users/${uid}`, { locale });
        await put(`users/${uid}/pushTokens/device`, { token: `token-${uid}`, enabled: true });
    }
    const id = [asker, answerer].sort().join('__');
    if (status) {
        await put(`friendships/${id}`, {
            users: [asker, answerer].sort(), userNames: { [asker]: '민지', [answerer]: '준호' }, status,
            requesterUid: asker, requesterName: '민지', pendingForUid: status === 'pending' ? answerer : null, source: 'chatbot',
        });
    }
    return { asker, answerer, id };
}
const notify = (postOwnerId, type, friendshipId, extra = { source: 'chatbot' }) =>
    put(`notifications/note-${postOwnerId}-${type}`, { postOwnerId, type, friendshipId, fromUserId: 'someone', fromUserName: '알림에 적힌 이름', ...extra });

const asked = await pair('pending');
await notify(asked.answerer, 'friend_request', asked.id);

const linked = await pair('active', { locale: 'en' });
await notify(linked.asker, 'friend_connected', linked.id);
await notify(linked.answerer, 'friend_connected', linked.id);

const fromApp = await pair('pending');
await notify(fromApp.answerer, 'friend_request', fromApp.id, {});
const fromAppLinked = await pair('active');
await notify(fromAppLinked.asker, 'friend_connected', fromAppLinked.id, {});

const noDoc = await pair(null);
await notify(noDoc.answerer, 'friend_request', noDoc.id);
const alreadyLinked = await pair('active');
await notify(alreadyLinked.answerer, 'friend_request', alreadyLinked.id);
const notYet = await pair('pending');
await notify(notYet.asker, 'friend_connected', notYet.id);
const other = await pair(null);
await notify(other.answerer, 'friend_request', asked.id);
const badId = await pair(null);
await notify(badId.answerer, 'friend_request', 'a/b');

// 트리거가 모두 돌 때까지. 마지막에 만든 요청이 푸시되면 앞의 것도 끝났다고 보고 조금 더 기다린다.
const last = await pair('pending');
await notify(last.answerer, 'friend_request', last.id);
for (let i = 0; i < 60 && !sentTo(last.answerer).length; i++) await wait(1000);
await wait(5000);

const request = sentTo(asked.answerer);
check('챗봇 친구 요청: 받은 사람에게 1회', request.length === 1, `${request.length}회`);
check('요청 글은 friendships 의 이름', request[0]?.data.body === '민지님이 친구 요청을 보냈어요.', request[0]?.data.body);
check('누르면 프로필 친구 칸', request[0]?.data.url === `/?tab=profile&panel=friends&friendshipId=${asked.id}`, request[0]?.data.url);
check('요청한 사람에게는 없음', sentTo(asked.asker).length === 0);
const connected = sentTo(linked.asker);
check('챗봇 친구 연결: 먼저 요청한 사람에게 1회', connected.length === 1, `${connected.length}회`);
check('영어 회원에게는 영어로', connected[0]?.data.body === 'You and 준호 can now log together.', connected[0]?.data.body);
check('방에서 연결을 끝낸 사람에게는 없음', sentTo(linked.answerer).length === 0);
check('source 없는 요청은 없음', sentTo(fromApp.answerer).length === 0);
check('source 없는 연결은 없음', sentTo(fromAppLinked.asker).length === 0);
check('friendships 문서가 없으면 없음', sentTo(noDoc.answerer).length === 0);
check('이미 이어진 사이의 요청은 없음', sentTo(alreadyLinked.answerer).length === 0);
check('아직 답하지 않은 사이의 연결은 없음', sentTo(notYet.asker).length === 0);
check('남의 요청 번호를 적으면 없음', sentTo(other.answerer).length === 0);
check('문서 이름이 아닌 번호면 없음', sentTo(badId.answerer).length === 0);

console.log(`실패 ${failed}건`);
process.exit(failed ? 1 : 0);
