import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readRepoFile } from './source-helpers.js';

const require = createRequire(import.meta.url);
const fp = require('../functions/wallet-key-fingerprint.js');
const { _test: pepperFn } = require('../functions/wallet-key-pepper.js');

const SECRET = 'x'.repeat(48);
const OTHER = 'y'.repeat(48);
const PROJECT = 'habitschool-8497b';

describe('지갑 비밀 지문 확인', () => {
    it('지문이 맞으면 내려준다', () => {
        const expected = { [PROJECT]: fp.fingerprintOf(SECRET) };
        expect(fp.checkWalletSecret(SECRET, PROJECT, expected)).toEqual({ ok: true, reason: 'match' });
    });

    it('다른 비밀이 붙으면 멈춘다', () => {
        const expected = { [PROJECT]: fp.fingerprintOf(SECRET) };
        expect(fp.checkWalletSecret(OTHER, PROJECT, expected)).toEqual({ ok: false, reason: 'mismatch' });
    });

    it('지문이 아직 없으면 지금처럼 내려준다', () => {
        expect(fp.checkWalletSecret(SECRET, PROJECT, { [PROJECT]: null })).toEqual({ ok: true, reason: 'not-configured' });
        expect(fp.checkWalletSecret(SECRET, 'unknown-project', {})).toEqual({ ok: true, reason: 'not-configured' });
    });

    it('비밀이 없거나 짧으면 멈춘다', () => {
        expect(fp.checkWalletSecret('', PROJECT, {}).reason).toBe('too-short');
        expect(fp.checkWalletSecret('short', PROJECT, {}).reason).toBe('too-short');
    });

    it('잘못 적힌 지문도 불일치로 본다', () => {
        expect(fp.checkWalletSecret(SECRET, PROJECT, { [PROJECT]: 'abcd' }).reason).toBe('mismatch');
    });

    it('지문은 어떤 회원의 pepper와도 같지 않다', () => {
        const print = fp.fingerprintOf(SECRET);
        expect(print).not.toBe(pepperFn.derivePepper(SECRET, ''));
        expect(print).not.toBe(pepperFn.derivePepper(SECRET, 'fingerprint:v1'));
        expect(fp.FINGERPRINT_CONTEXT.startsWith(`${pepperFn.PEPPER_CONTEXT}:`)).toBe(false);
    });

    it('함수 프로젝트 id를 읽는다', () => {
        expect(fp.currentProjectId({ GCLOUD_PROJECT: PROJECT })).toBe(PROJECT);
        expect(fp.currentProjectId({ FIREBASE_CONFIG: JSON.stringify({ projectId: 'habitschool-staging' }) })).toBe('habitschool-staging');
        expect(fp.currentProjectId({})).toBe(null);
    });

    it('등록된 지문은 64자리 16진수거나 아직 null이다', () => {
        for (const value of Object.values(fp.EXPECTED_FINGERPRINTS)) {
            if (value !== null) expect(value).toMatch(/^[0-9a-f]{64}$/);
        }
    });
});

describe('getWalletKeyPepper가 지문을 확인한다', () => {
    const source = readRepoFile('functions/wallet-key-pepper.js');

    it('pepper를 만들기 전에 지문을 본다', () => {
        const checkAt = source.indexOf('checkWalletSecret(secret');
        const deriveAt = source.indexOf('derivePepper(secret, uid)', checkAt);
        expect(checkAt).toBeGreaterThan(0);
        expect(deriveAt).toBeGreaterThan(checkAt);
        expect(source).toContain('check.reason === "mismatch"');
    });

    it('비밀을 새로 넣으라는 안내를 남기지 않는다', () => {
        expect(source).not.toMatch(/^\s*\*\s+firebase functions:secrets:set WALLET_KEY_PEPPER\s*$/m);
    });
});

describe('지문 스크립트는 비밀을 출력하지 않는다', () => {
    const script = readRepoFile('scripts/wallet-key-fingerprint.js');
    it('console 출력에 secret 변수를 넣지 않는다', () => {
        const logs = script.match(/console\.(log|error)\([^;]*\);/g) || [];
        for (const line of logs) expect(line).not.toMatch(/\$\{secret\}|,\s*secret\b/);
    });
    it('v3 지갑이 안 열리면 지문을 내지 않는다', () => {
        const refuse = script.indexOf('opened === 0');
        const print = script.indexOf('fingerprintOf(secret)');
        expect(refuse).toBeGreaterThan(0);
        expect(print).toBeGreaterThan(refuse);
    });
});
