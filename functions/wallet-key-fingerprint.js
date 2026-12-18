/**
 * 지갑 비밀(WALLET_KEY_PEPPER)이 회원 지갑을 잠근 바로 그 값인지 확인하는 지문.
 *
 * 왜 필요한가.
 * v3 지갑은 이 비밀 없이는 열리지 않는다. 그런데 Firebase는 배포할 때마다 비밀의
 * **최신 버전**을 함수에 붙인다. 누가 `firebase functions:secrets:set WALLET_KEY_PEPPER`
 * 로 새 값을 넣고 배포하면, 함수는 아무 오류 없이 새 값으로 pepper를 내려주고
 * 기존 지갑은 하나도 열리지 않게 된다. 그 사이 새로 만든 지갑은 새 값으로 잠겨
 * 두 값이 섞인다.
 *
 * 그래서 프로젝트마다 "올바른 비밀의 지문"을 여기에 적어 두고, 함수는 붙은 비밀의
 * 지문이 다르면 pepper를 내려주지 않고 멈춘다. 지갑 기능은 멈추지만 지갑이 섞이거나
 * 잘못 잠기는 일은 없다.
 *
 * 지문은 HMAC-SHA256(비밀, FINGERPRINT_CONTEXT) 이다. 비밀이 아니므로 저장소에 둬도 된다.
 * 회원 pepper 재료("habitschool-wallet-key:v3:<uid>")와 문자열이 달라 어떤 회원의
 * pepper와도 같아질 수 없다. 비밀은 무작위 32자 이상이어야 지문으로 되짚을 수 없다.
 *
 * 지문 계산: scripts/wallet-key-fingerprint.js (비밀을 화면에 내지 않는다).
 */

"use strict";

const crypto = require("crypto");

const FINGERPRINT_CONTEXT = "habitschool-wallet-key:fingerprint:v1";

// 프로젝트 id → 올바른 비밀의 지문(2026-12-18 등록, 실제 v3 지갑을 열어 확인). null 이면 아직 계산 전이라 확인 없이 내려준다(경고만 남김).
// 운영 값은 Secret Manager WALLET_KEY_PEPPER **버전 2** 의 지문이어야 한다(2026-12-15,
// 회원 지갑 509개 모두 버전 2로 잠김).
const EXPECTED_FINGERPRINTS = {
    "habitschool-8497b": "9d8cbb61cd3b0d1ed4f38d3367392f3e4887b9ba832de2d1250fbd1dc6d9b7ba",
    "habitschool-staging": "26915086a516f83cf3d34bf1d4e36e3b1e39414255a5b89069950d23624c7b42", // 스테이징 버전 1
};

function fingerprintOf(secret) {
    return crypto.createHmac("sha256", String(secret)).update(FINGERPRINT_CONTEXT).digest("hex");
}

function currentProjectId(env = process.env) {
    if (env.GCLOUD_PROJECT) return env.GCLOUD_PROJECT;
    try { return JSON.parse(env.FIREBASE_CONFIG || "{}").projectId || null; } catch (_) { return null; }
}

/**
 * @returns {{ ok: boolean, reason: string }}
 *   reason: "match" | "not-configured" | "too-short" | "mismatch"
 */
function checkWalletSecret(secret, projectId, expected = EXPECTED_FINGERPRINTS) {
    if (!secret || String(secret).length < 32) return { ok: false, reason: "too-short" };
    const want = expected[projectId] || null;
    if (!want) return { ok: true, reason: "not-configured" };
    const got = Buffer.from(fingerprintOf(secret), "hex");
    const ref = Buffer.from(String(want), "hex");
    if (got.length !== ref.length || !crypto.timingSafeEqual(got, ref)) return { ok: false, reason: "mismatch" };
    return { ok: true, reason: "match" };
}

module.exports = { FINGERPRINT_CONTEXT, EXPECTED_FINGERPRINTS, fingerprintOf, currentProjectId, checkWalletSecret };
