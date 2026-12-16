import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { packAdminCache, unpackAdminCache } = require('../functions/admin-cache-pack.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const RUNTIME = read('functions/runtime.js');
const ADMIN = read('admin.html');

const FIRESTORE_DOC_LIMIT = 1024 * 1024;

// 실제 명단과 비슷한 모양: 회원마다 다른 값 + 되풀이되는 메일 이력.
function fakeMembers(count) {
    return Array.from({ length: count }, (_, i) => {
        const id = (i * 2654435761 % 4294967296).toString(36) + (i * 40503 % 65536).toString(36);
        const entry = (days) => ({
            days, gapDays: days, method: 'gmail_nodemailer', locale: 'ko', variant: 'record',
            sentAt: new Date(1780000000000 + i * 7919000).toISOString(),
            recipientEmail: `${id}@example.com`,
            subject: `${days}일 동안 기록이 없으셨어요. 오늘 한 장만 남겨 보세요`,
            summary: `${days}일 미활동 안내: 지난 기록을 이어 가도록 사진 한 장을 권하는 메일입니다.`.repeat(2),
        });
        return {
            uid: `${id}${id}`, displayName: `회원${id}`, email: `${id}@example.com`, currentStreak: i % 40, coins: i * 5,
            emailLog: {
                lastSentAt: entry(7).sentAt,
                reEngagementByDays: { day3: entry(3), day7: entry(7) },
                reEngagementHistory: [entry(7), entry(3)],
            },
        };
    });
}

describe('관제탑 회원 명단 캐시는 눌러 담는다', () => {
    it('그대로는 1MB 를 넘는 명단도 문서 하나에 여유 있게 들어간다', () => {
        const built = { members: fakeMembers(3000), total: 3000 };
        expect(Buffer.byteLength(JSON.stringify(built))).toBeGreaterThan(FIRESTORE_DOC_LIMIT);
        expect(packAdminCache(built).length).toBeLessThan(FIRESTORE_DOC_LIMIT / 2);
    });

    it('풀면 넣은 그대로다', () => {
        const built = { members: fakeMembers(20), total: 20 };
        expect(unpackAdminCache(packAdminCache(built))).toEqual(built);
    });

    it('깨진 자료는 예외가 난다 — 부르는 쪽이 새로 만든다', () => {
        expect(() => unpackAdminCache(Buffer.from('not gzip'))).toThrow();
    });

    it('명단을 읽고 쓰는 자리가 둘 다 눌러 담은 모양을 쓴다', () => {
        const fn = RUNTIME.split('exports.getAdminMembers = onCall(')[1].split('\n);\n')[0];
        expect(fn).toContain('packed: packAdminCache(built)');
        expect(fn).toContain('...unpackAdminCache(data.packed)');
        expect(fn).not.toContain('cacheRef.set({ ...built');
    });
});

// 저장이 되기 시작하면 서버가 10분 동안 같은 명단을 준다. 메일을 보내고 새로고침했는데
// 그대로 보이면 안 된다.
describe('새로고침은 서버 캐시도 건너뛴다', () => {
    it('새로고침 버튼 두 곳이 새로 읽으라고 표시한다', () => {
        for (const name of ['window.refreshTab = function() {', 'window.reloadMemberList = function() {']) {
            expect(ADMIN.split(name)[1].split('\n    };')[0]).toContain('adminMemberSnapshotStale = true;');
        }
    });

    it('그 표시를 서버에 전하고, 받은 뒤에 지운다', () => {
        const fn = ADMIN.split('async function fetchAdminMemberSnapshot(')[1].split('\n    }\n')[0];
        expect(fn).toContain('force: force || adminMemberSnapshotStale');
        expect(fn.indexOf('adminMemberSnapshotStale = false;')).toBeGreaterThan(fn.indexOf('.then('));
    });
});
