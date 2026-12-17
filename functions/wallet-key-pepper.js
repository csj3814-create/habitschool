/**
 * 앱 지갑 암호화 키의 서버 비밀 조각(pepper)을 내려주는 함수.
 *
 * 왜 필요한가.
 * v2 지갑은 개인키를 AES로 암호화해 users/{uid}에 넣으면서, 그 암호를 만드는 재료로
 * uid(문서 id)와 email(같은 문서의 필드)을 썼다. 둘 다 암호문 바로 옆에 있으므로
 * 그 문서를 읽을 수 있는 쪽은 키를 다시 계산해 지갑을 열 수 있었다. 암호화가
 * Firestore 접근 통제 이상의 보호를 주지 못했다(2026-11-10 외부 제보로 확인).
 *
 * v3는 Secret Manager에 있는 비밀로 사용자별 pepper를 만들어 내려준다. pepper는
 * 어디에도 저장하지 않는다. Firestore를 통째로 유출해도 이 비밀이 없으면 열지 못한다.
 *
 * 비밀을 잃어버리면 v3로 옮긴 지갑은 복구할 수 없다. 값을 안전한 곳에 따로 보관해야 한다.
 *
 * **이 비밀을 새로 넣거나 지우지 말 것.** 운영은 Secret Manager 버전 2로 회원 지갑 전부가
 * 잠겨 있다(2026-12-15). 아래는 모두 금지다.
 *   - firebase functions:secrets:set WALLET_KEY_PEPPER   (새 버전이 생기고 다음 배포부터 그 값을 쓴다.
 *     예전 버전을 지울지 물으면 반드시 No — Yes면 버전 2가 영구 삭제된다)
 *   - firebase functions:secrets:prune / secrets:destroy, 콘솔의 버전 "Destroy"
 * 새 값이 붙어 배포되면 아래 지문 확인이 pepper를 내주지 않고 멈춘다(wallet-key-fingerprint.js).
 * 되돌리려면 보관해 둔 버전 2 값을 그대로 새 버전으로 넣고 다시 배포한다.
 */

const crypto = require("crypto");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { checkWalletSecret, currentProjectId } = require("./wallet-key-fingerprint");

const WALLET_KEY_PEPPER = defineSecret("WALLET_KEY_PEPPER");

// 버전을 재료에 넣는다. 나중에 파생 방식을 바꾸면 이 문자열만 올린다.
const PEPPER_CONTEXT = "habitschool-wallet-key:v3";

let warnedNotConfigured = false;

function derivePepper(secret, uid) {
    return crypto.createHmac("sha256", secret).update(`${PEPPER_CONTEXT}:${uid}`).digest("hex");
}

exports.getWalletKeyPepper = onCall(
    {
        region: "asia-northeast3",
        maxInstances: 20,
        secrets: [WALLET_KEY_PEPPER],
        invoker: "public"  // Firebase Auth는 아래에서 직접 검증한다
    },
    async (request) => {
        if (!request.auth) {
            throw new HttpsError("unauthenticated", "로그인이 필요합니다.");
        }

        // **자기 것만 내려준다.** 관리자라도 남의 pepper는 받을 수 없다.
        // 받는 순간 그 사람 지갑을 열 수 있기 때문이다.
        const uid = request.auth.uid;

        const secret = WALLET_KEY_PEPPER.value();
        const check = checkWalletSecret(secret, currentProjectId());
        if (check.reason === "too-short") {
            console.error("WALLET_KEY_PEPPER 비밀이 없거나 너무 짧습니다.");
            throw new HttpsError("failed-precondition", "지갑 키 설정이 준비되지 않았습니다.");
        }
        if (check.reason === "mismatch") {
            // 다른 값으로 pepper를 내주면 기존 지갑은 안 열리고 새 지갑은 다른 값으로 잠긴다.
            console.error("WALLET_KEY_PEPPER 지문이 다릅니다. 회원 지갑을 잠근 비밀이 아닌 값이 배포됐습니다. pepper를 내주지 않습니다.");
            throw new HttpsError("failed-precondition", "지갑 키 설정을 확인하는 중입니다. 잠시 후 다시 시도해 주세요.");
        }
        if (check.reason === "not-configured" && !warnedNotConfigured) {
            warnedNotConfigured = true;
            console.warn("WALLET_KEY_PEPPER 지문이 아직 등록되지 않아 확인 없이 내려줍니다(functions/wallet-key-fingerprint.js).");
        }

        return { pepper: derivePepper(secret, uid), walletVersion: 3 };
    }
);

exports._test = { derivePepper, PEPPER_CONTEXT };
