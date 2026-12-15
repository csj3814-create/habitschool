// 아직 v2로 남은 앱 지갑을 서버에서 v3로 다시 암호화한다. 기본은 세기만 한다.
//
//   세기만 (아무것도 쓰지 않음, 비밀 불필요):
//     node scripts/migrate-wallet-keys-v2-to-v3.js <서비스계정키.json>
//
//   실제로 옮기기 (대표 승인 후에만):
//     WALLET_KEY_PEPPER=... node scripts/migrate-wallet-keys-v2-to-v3.js <서비스계정키.json> --apply
//
// 왜 필요한가.
// 2026-11-10 v3 수정은 회원이 **로그인할 때** 지갑을 v3로 올린다. 그 뒤로 들어오지 않은
// 회원의 지갑은 지금도 v2다. v2 암호문은 같은 문서의 uid(문서 id)와 email만으로 열리므로,
// 회원 문서를 읽을 수 있는 쪽(관리자 계정, 서비스 계정 키, Firestore 내보내기·백업)이
// 그대로 지갑을 열 수 있다. 서버는 그 둘을 이미 알고 있으니 회원이 들어오기를 기다리지
// 않고 여기서 한 번에 올릴 수 있다.
//
// 지키는 것.
// - 개인키·pepper·암호문을 출력하지 않는다. uid·이메일도 출력하지 않는다. 집계만 낸다.
// - 주소를 바꾸지 않는다. 푼 개인키의 주소가 문서의 walletAddress와 같을 때만 쓴다.
// - 새 암호문을 다시 풀어 보고 같은 개인키가 나올 때만 쓴다.
// - 트랜잭션 안에서 문서가 그사이 바뀌지 않았는지(버전·암호문) 확인하고 쓴다.
// - v2 암호문을 백업으로 남기지 않는다. 남기면 이 작업이 무의미해진다.
//
// 주의. 다시 암호화해도 **개인키 자체는 그대로다.** 이미 v2 문서를 가져간 쪽이 있다면
// 그 지갑은 여전히 열린다. 그런 경우는 새 지갑으로 HBT를 옮기는 것만이 답이다.

"use strict";

const path = require("path");
const nodeCrypto = require("crypto");

const PEPPER_CONTEXT = "habitschool-wallet-key:v3"; // functions/wallet-key-pepper.js와 같아야 한다
const subtle = (globalThis.crypto || nodeCrypto.webcrypto).subtle;

function b64ToBytes(b64) {
    return new Uint8Array(Buffer.from(b64, "base64"));
}

function bytesToB64(bytes) {
    return Buffer.from(bytes).toString("base64");
}

// js/blockchain-manager.js deriveEncryptionKey 와 같은 파생 (v2)
async function deriveKeyV2(uid, email) {
    const enc = new TextEncoder();
    const material = await subtle.importKey("raw", enc.encode(uid), "PBKDF2", false, ["deriveKey"]);
    return subtle.deriveKey(
        { name: "PBKDF2", salt: enc.encode(email + "_hbt_wallet_v2"), iterations: 100000, hash: "SHA-256" },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
}

// functions/wallet-key-pepper.js derivePepper 와 같다
function derivePepper(secret, uid) {
    return nodeCrypto.createHmac("sha256", secret).update(`${PEPPER_CONTEXT}:${uid}`).digest("hex");
}

// js/blockchain-manager.js deriveEncryptionKeyV3 와 같은 파생
async function deriveKeyV3(pepper, uid, email) {
    const enc = new TextEncoder();
    const material = await subtle.importKey("raw", enc.encode(pepper), "PBKDF2", false, ["deriveKey"]);
    return subtle.deriveKey(
        { name: "PBKDF2", salt: enc.encode(`${uid}:${email || ""}:hbt_wallet_v3`), iterations: 210000, hash: "SHA-256" },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
}

async function decryptWith(key, encryptedB64, ivB64) {
    const plain = await subtle.decrypt({ name: "AES-GCM", iv: b64ToBytes(ivB64) }, key, b64ToBytes(encryptedB64));
    return new TextDecoder().decode(plain);
}

async function encryptWith(key, text) {
    const iv = nodeCrypto.randomBytes(12);
    const cipher = await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(text));
    return { encrypted: bytesToB64(new Uint8Array(cipher)), iv: bytesToB64(iv) };
}

/**
 * v2 문서 하나를 v3 필드로 바꾼다. 쓰지는 않는다.
 * addressOf(privateKeyHex) 는 개인키의 주소를 돌려주는 함수(ethers).
 * 성공하면 { encryptedKey, walletIv, walletVersion: 3 }, 아니면 { skip: '이유' }.
 */
async function reencryptV2Wallet({ uid, email, userData, secret, addressOf }) {
    if (Number(userData?.walletVersion) !== 2) return { skip: "not-v2" };
    if (!userData.encryptedKey || !userData.walletIv) return { skip: "no-ciphertext" };

    let privateKeyHex;
    try {
        privateKeyHex = await decryptWith(await deriveKeyV2(uid, email), userData.encryptedKey, userData.walletIv);
    } catch (_) {
        return { skip: "v2-decrypt-failed" }; // 이메일이 바뀐 회원 등. 건드리지 않는다.
    }

    const address = addressOf(privateKeyHex);
    if (!userData.walletAddress || address.toLowerCase() !== String(userData.walletAddress).toLowerCase()) {
        return { skip: "address-mismatch" };
    }

    const keyV3 = await deriveKeyV3(derivePepper(secret, uid), uid, email);
    const next = await encryptWith(keyV3, privateKeyHex);
    const roundTrip = await decryptWith(keyV3, next.encrypted, next.iv);
    if (roundTrip !== privateKeyHex) return { skip: "roundtrip-failed" };

    return { encryptedKey: next.encrypted, walletIv: next.iv, walletVersion: 3 };
}

async function main() {
    const keyPath = process.argv[2];
    const apply = process.argv.includes("--apply");
    if (!keyPath) {
        console.error("사용법: node scripts/migrate-wallet-keys-v2-to-v3.js <서비스계정키.json> [--apply]");
        process.exit(1);
    }

    const secret = process.env.WALLET_KEY_PEPPER || "";
    if (apply && secret.length < 32) {
        console.error("--apply 에는 WALLET_KEY_PEPPER 환경 변수가 필요합니다(운영 함수가 쓰는 값과 같아야 함).");
        process.exit(1);
    }

    const load = (name) => {
        try { return require(name); } catch (_) {
            return require(path.join(__dirname, "..", "functions", "node_modules", name));
        }
    };
    const admin = load("firebase-admin");
    const { ethers } = load("ethers");

    admin.initializeApp({ credential: admin.credential.cert(require(path.resolve(keyPath))) });
    const db = admin.firestore();

    const snap = await db.collection("users").select("walletVersion", "walletAddress", "encryptedKey", "walletIv").get();
    const counts = { total: snap.size, v2: 0, v3: 0, other: 0 };
    const v2Docs = [];
    snap.forEach((doc) => {
        const data = doc.data();
        const version = Number(data.walletVersion) || 0;
        if (version === 2 && data.encryptedKey) { counts.v2 += 1; v2Docs.push(doc); }
        else if (version >= 3) counts.v3 += 1;
        else counts.other += 1;
    });
    console.log(`회원 문서 ${counts.total}개: v2 ${counts.v2}, v3 ${counts.v3}, 앱 지갑 없음·기타 ${counts.other}`);

    if (!apply) {
        console.log("세기만 했습니다. 아무것도 쓰지 않았습니다.");
        return;
    }

    const result = { migrated: 0, skipped: {} };
    for (const doc of v2Docs) {
        const uid = doc.id;
        let email = null;
        try { email = (await admin.auth().getUser(uid)).email || null; } catch (_) { /* 계정이 없으면 아래에서 실패 */ }
        // 앱은 Firebase Auth 의 currentUser.email 로 암호화했다. 같은 값을 쓴다.
        const userData = doc.data();
        const next = await reencryptV2Wallet({
            uid, email, userData, secret,
            addressOf: (pk) => new ethers.Wallet(pk).address,
        });
        if (next.skip) {
            result.skipped[next.skip] = (result.skipped[next.skip] || 0) + 1;
            continue;
        }
        const written = await db.runTransaction(async (tx) => {
            const latest = (await tx.get(doc.ref)).data() || {};
            if (Number(latest.walletVersion) !== 2 || latest.encryptedKey !== userData.encryptedKey) return false;
            tx.update(doc.ref, next);
            return true;
        });
        if (written) result.migrated += 1;
        else result.skipped["changed-meanwhile"] = (result.skipped["changed-meanwhile"] || 0) + 1;
    }
    console.log(`v3로 옮김 ${result.migrated}개, 건너뜀:`, result.skipped);
}

module.exports = { reencryptV2Wallet, derivePepper, deriveKeyV2, deriveKeyV3, encryptWith, decryptWith, PEPPER_CONTEXT };

if (require.main === module) {
    main().catch((error) => {
        console.error("실패:", error?.message || error);
        process.exit(1);
    });
}
