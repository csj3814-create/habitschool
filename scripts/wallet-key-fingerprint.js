// 지갑 비밀(WALLET_KEY_PEPPER)의 지문을 계산한다. 비밀 자체는 출력하지 않는다.
//
//   bash:
//     WALLET_KEY_PEPPER="$(gcloud secrets versions access 2 --secret=WALLET_KEY_PEPPER --project=habitschool-8497b)" \
//       node scripts/wallet-key-fingerprint.js <서비스계정키.json>
//   PowerShell:
//     $env:WALLET_KEY_PEPPER = gcloud secrets versions access 2 --secret=WALLET_KEY_PEPPER --project=habitschool-8497b
//     node scripts/wallet-key-fingerprint.js <서비스계정키.json>
//     Remove-Item Env:WALLET_KEY_PEPPER
//
// 지문을 내기 전에 이미 v3인 회원 지갑을 그 비밀로 열어 본다. 열리지 않으면 지문을 내지 않는다.
// 잘못된 값의 지문을 등록하면 함수가 올바른 값을 거부하게 되기 때문이다.
// 확인할 v3 지갑이 하나도 없는 프로젝트(스테이징 등)에서는 그렇다고 알리고 지문만 낸다.
//
// 나온 지문을 functions/wallet-key-fingerprint.js 의 EXPECTED_FINGERPRINTS 에 넣고 배포한다.

"use strict";

const path = require("path");
const { fingerprintOf } = require("../functions/wallet-key-fingerprint");
const { verifySecretAgainstV3 } = require("./migrate-wallet-keys-v2-to-v3");

async function main() {
    const keyPath = process.argv[2];
    if (!keyPath) {
        console.error("사용법: WALLET_KEY_PEPPER=... node scripts/wallet-key-fingerprint.js <서비스계정키.json>");
        process.exit(1);
    }
    const secret = process.env.WALLET_KEY_PEPPER || "";
    if (secret.length < 32) {
        console.error("WALLET_KEY_PEPPER 환경 변수가 없거나 너무 짧습니다.");
        process.exit(1);
    }

    const load = (name) => {
        try { return require(name); } catch (_) {
            return require(path.join(__dirname, "..", "functions", "node_modules", name));
        }
    };
    const admin = load("firebase-admin");
    const { ethers } = load("ethers");
    const serviceAccount = require(path.resolve(keyPath));
    admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
    const db = admin.firestore();
    const addressOf = (pk) => new ethers.Wallet(pk).address;

    const snap = await db.collection("users").where("walletVersion", ">=", 3)
        .select("walletVersion", "walletAddress", "encryptedKey", "walletIv").limit(20).get();
    const v3Docs = snap.docs.filter((doc) => doc.data().encryptedKey);

    let opened = 0;
    for (const doc of v3Docs) {
        let email = null;
        try { email = (await admin.auth().getUser(doc.id)).email || null; } catch (_) { continue; }
        if (await verifySecretAgainstV3({ uid: doc.id, email, userData: doc.data(), secret, addressOf })) opened += 1;
        if (opened >= 3) break;
    }

    if (v3Docs.length > 0 && opened === 0) {
        console.error("이 비밀로는 이미 v3인 지갑이 하나도 열리지 않습니다. 회원 지갑을 잠근 값이 아니므로 지문을 내지 않습니다.");
        process.exit(1);
    }
    if (v3Docs.length === 0) {
        console.log("확인할 v3 지갑이 없어 대조하지 못했습니다(스테이징이면 정상).");
    } else {
        console.log(`비밀 확인: v3 지갑 ${opened}개가 이 비밀로 열립니다.`);
    }
    console.log(`프로젝트 ${serviceAccount.project_id}`);
    console.log(`지문 ${fingerprintOf(secret)}`);
}

if (require.main === module) {
    main().catch((error) => {
        console.error("실패:", error.message);
        process.exit(1);
    });
}
