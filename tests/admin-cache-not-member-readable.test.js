import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 관제탑 캐시(회원 이메일·최근 건강 수치·처방 재료)는 회원이 읽을 수 없는 자리에 둔다.
// meta 컬렉션은 로그인한 회원 누구나 읽는다(communityStats·featureUnlock 처럼 회원이 봐도 되는 값만).
// 2026-11-30: 관제탑 캐시 4개가 meta 에 있어서 회원 누구나 읽을 수 있었다.

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');
const RULES = read('firestore.rules');
const RUNTIME = read('functions/runtime.js');
const FUNCTION_SOURCES = readdirSync(resolve(ROOT_DIR, 'functions'))
    .filter((name) => name.endsWith('.js'))
    .map((name) => ({ name, source: read(`functions/${name}`) }));

const ADMIN_CACHES = ['adminMembers', 'adminPrescriptionQueue', 'healthTrends', 'adminDailySeries'];

describe('관제탑 캐시는 회원이 읽을 수 없는 자리에 있다', () => {
    it('meta 는 로그인 회원 누구나 읽는다 — 그래서 관제탑 캐시를 두면 안 된다', () => {
        expect(RULES).toMatch(/match \/meta\/\{docId\} \{\s*allow read: if isSignedIn\(\);/);
    });

    it('admin_cache 는 규칙에 없어 기본 거부로 떨어진다', () => {
        expect(RULES).not.toContain('admin_cache');
        expect(RULES).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
    });

    it('서버는 관제탑 캐시를 admin_cache 로만 읽고 쓴다', () => {
        expect(RUNTIME).toContain('const ADMIN_CACHE_COLLECTION = "admin_cache";');
        for (const name of ADMIN_CACHES) {
            expect(RUNTIME).toContain(`adminCacheRef("${name}")`);
        }
    });

    it('어느 함수 파일도 관제탑 캐시를 meta 에 쓰지 않는다', () => {
        for (const { name, source } of FUNCTION_SOURCES) {
            for (const cache of ADMIN_CACHES) {
                const legacyRefs = source.match(new RegExp(`db\\.doc\\("meta/${cache}"\\)[^;]*`, 'g')) || [];
                // 남아도 되는 것은 예전 자리를 한 번 읽어 옮겨 담는 일(일별 시계열)뿐이다.
                const writes = legacyRefs.filter((ref) => /\.(set|update|create)\(/.test(ref));
                expect(writes, `${name}: meta/${cache} 쓰기`).toEqual([]);
            }
            expect(source, `${name}: meta 컬렉션에 admin 캐시`).not.toMatch(/collection\("meta"\)\.doc\("admin/);
        }
    });

    it('예전 meta 자리의 캐시는 서버가 지운다', () => {
        expect(RUNTIME).toContain('await db.doc(`meta/${name}`).delete();');
        for (const name of ['adminMembers', 'adminPrescriptionQueue', 'healthTrends', 'adminDailySeries']) {
            expect(RUNTIME).toContain(`retireLegacyMetaAdminCache("${name}")`);
        }
    });

    it('삭제 실패를 삼키지 않고 로그를 남긴다', () => {
        const fn = RUNTIME.split('async function retireLegacyMetaAdminCache(name) {')[1].split('\n}\n')[0];
        expect(fn).toContain('console.error');
    });
});
