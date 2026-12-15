import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const migration = require('../scripts/migrate-wallet-keys-v2-to-v3.js');
const { _test: pepperFn } = require('../functions/wallet-key-pepper.js');
const managerSource = readRepoFile('js/blockchain-manager.js');

function extractFunctionSource(source, functionName) {
    let start = source.indexOf(`function ${functionName}(`);
    if (start < 0) throw new Error(`Missing function: ${functionName}`);
    if (source.slice(start - 6, start) === 'async ') start -= 6;
    const bodyStart = source.indexOf(') {', start) + 2;
    let depth = 0;
    for (let index = bodyStart; index < source.length; index += 1) {
        if (source[index] === '{') depth += 1;
        if (source[index] === '}') depth -= 1;
        if (depth === 0) return source.slice(start, index + 1);
    }
    throw new Error(`Unclosed function: ${functionName}`);
}
const load = (names, target) => Function(
    names.map((n) => extractFunctionSource(managerSource, n)).join(';') + '; return ' + target + ';'
)();

// 앱이 실제로 쓰는 함수 그대로
const appDeriveV2 = load(['deriveEncryptionKey'], 'deriveEncryptionKey');
const appDeriveV3 = load(['deriveEncryptionKeyV3'], 'deriveEncryptionKeyV3');
const appEncrypt = load(['encryptWithKey'], 'encryptWithKey');
const appDecryptV2 = load(['deriveEncryptionKey', 'decryptPrivateKey'], 'decryptPrivateKey');

const UID = 'migrateUID42';
const EMAIL = 'member@example.com';
const PRIVATE_KEY = '0x' + '1f'.repeat(32); // 시험용 값
const ADDRESS = '0xAbC0000000000000000000000000000000000001';
const SECRET = 'production-like-secret-0123456789abcdef';
const addressOf = (pk) => (pk === PRIVATE_KEY ? ADDRESS : '0x0');

async function appV2Doc() {
    const { encrypted, iv } = await appEncrypt(PRIVATE_KEY, await appDeriveV2(UID, EMAIL));
    return { walletVersion: 2, walletAddress: ADDRESS, encryptedKey: encrypted, walletIv: iv };
}

describe('남은 v2 지갑을 서버에서 v3로 옮기는 스크립트', () => {
    it('서버 함수와 같은 pepper 문맥을 쓴다', () => {
        expect(migration.PEPPER_CONTEXT).toBe(pepperFn.PEPPER_CONTEXT);
        expect(migration.derivePepper(SECRET, UID)).toBe(pepperFn.derivePepper(SECRET, UID));
    });

    it('앱이 만든 v2 암호문을 풀어, 앱이 열 수 있는 v3 암호문으로 바꾼다', async () => {
        const userData = await appV2Doc();
        const next = await migration.reencryptV2Wallet({ uid: UID, email: EMAIL, userData, secret: SECRET, addressOf });
        expect(next.walletVersion).toBe(3);
        expect(next).not.toHaveProperty('walletAddress');

        // 앱 쪽 v3 경로로 연다
        const key = await appDeriveV3(pepperFn.derivePepper(SECRET, UID), UID, EMAIL);
        const opened = await migration.decryptWith(key, next.encryptedKey, next.walletIv);
        expect(opened).toBe(PRIVATE_KEY);

        // uid·email만으로는 더 이상 열리지 않는다
        await expect(appDecryptV2(next.encryptedKey, next.walletIv, UID, EMAIL)).rejects.toThrow();
    });

    it('개인키 주소가 문서 주소와 다르면 쓰지 않는다', async () => {
        const userData = { ...(await appV2Doc()), walletAddress: '0xDifferent' };
        const next = await migration.reencryptV2Wallet({ uid: UID, email: EMAIL, userData, secret: SECRET, addressOf });
        expect(next).toEqual({ skip: 'address-mismatch' });
    });

    it('이메일이 달라 v2를 못 풀면 건드리지 않는다', async () => {
        const userData = await appV2Doc();
        const next = await migration.reencryptV2Wallet({ uid: UID, email: 'other@example.com', userData, secret: SECRET, addressOf });
        expect(next).toEqual({ skip: 'v2-decrypt-failed' });
    });

    it('v3 문서는 그대로 둔다', async () => {
        const next = await migration.reencryptV2Wallet({ uid: UID, email: EMAIL, userData: { walletVersion: 3 }, secret: SECRET, addressOf });
        expect(next).toEqual({ skip: 'not-v2' });
    });

    it('운영과 다른 비밀이면 옮기기 전에 멈춘다', async () => {
        // 이미 v3인 회원 문서를 앱 경로로 만든다
        const key = await appDeriveV3(pepperFn.derivePepper(SECRET, UID), UID, EMAIL);
        const { encrypted, iv } = await appEncrypt(PRIVATE_KEY, key);
        const v3Doc = { walletVersion: 3, walletAddress: ADDRESS, encryptedKey: encrypted, walletIv: iv };
        const args = { uid: UID, email: EMAIL, userData: v3Doc, addressOf };
        expect(await migration.verifySecretAgainstV3({ ...args, secret: SECRET })).toBe(true);
        expect(await migration.verifySecretAgainstV3({ ...args, secret: 'a-wrong-secret-0123456789abcdefgh' })).toBe(false);

        const source = readRepoFile('scripts/migrate-wallet-keys-v2-to-v3.js');
        expect(source.indexOf('if (!secretVerified)')).toBeLessThan(source.indexOf('tx.update(doc.ref, next)'));
    });

    it('개인키·pepper를 출력하지 않는다', () => {
        const source = readRepoFile('scripts/migrate-wallet-keys-v2-to-v3.js');
        const logLines = source.split('\n').filter((l) => /console\.(log|error|warn)/.test(l));
        for (const line of logLines) {
            expect(line).not.toMatch(/privateKey|pepper\b|secret\b|encryptedKey|uid\b|email\b/);
        }
    });
});
