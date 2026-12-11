import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 에뮬레이터 없이도 늘 도는 확인. 새 경로를 남에게 열어 둔 채 넣는 일을 막는다(2026-12-11).
const storageRules = readFileSync('storage.rules', 'utf8').replace(/\r\n/g, '\n');
const firestoreRules = readFileSync('firestore.rules', 'utf8').replace(/\r\n/g, '\n');
const deployScripts = JSON.parse(readFileSync('package.json', 'utf8')).scripts;

describe('storage paths belong to the member who uploaded them', () => {
    const blocks = [...storageRules.matchAll(/^ {4}match \/([a-z_]+)\/\{userId\}[^\n]*\{\n([\s\S]*?)^ {4}\}/gm)]
        .map((m) => ({ name: m[1], body: m[2] }));

    it('finds every path', () => {
        expect(blocks.length).toBe((storageRules.match(/^ {4}match \/[a-z_]+\//gm) || []).length);
        expect(blocks.map((b) => b.name)).toEqual(expect.arrayContaining(['diet_images', 'exercise_videos', 'sleep_images', 'step_screenshots', 'blood_tests']));
    });

    it('lets only the owner read or list, on every path', () => {
        for (const { name, body } of blocks) {
            const reads = [...body.matchAll(/allow ([a-z, ]+): if ([^;]+);/g)].filter((m) => /\b(read|get|list)\b/.test(m[1]));
            expect(reads.length, name).toBe(1);
            expect(['isOwner(userId)', 'request.auth != null && request.auth.uid == userId'], name).toContain(reads[0][2].trim());
        }
    });
});

describe('notifications are written by the server', () => {
    const block = firestoreRules.slice(firestoreRules.indexOf('match /notifications/{notifId} {'), firestoreRules.indexOf('// ===== Bug Reports Collection'));

    it('has no member create, and an update limited to the seen marks', () => {
        expect(block).toContain('allow create: if false;');
        expect(block).toContain(".hasOnly(['clientSeenAt', 'clientSeenBy', 'clientSeenReason'])");
        expect(block).not.toMatch(/allow (write|update, delete|create, update)/);
    });

    it('matches what the app writes', () => {
        const source = readFileSync('js/app-core.js', 'utf8');
        expect(source).not.toMatch(/(addDoc|setDoc)\(\s*(collection|doc)\(db, ['"]notifications['"]/);
        const write = source.slice(source.indexOf("updateDoc(doc(db, 'notifications'"));
        const keys = [...write.slice(0, write.indexOf('})')).matchAll(/^\s+([a-zA-Z]+):/gm)].map((m) => m[1]);
        expect(keys).toEqual(['clientSeenAt', 'clientSeenBy', 'clientSeenReason']);
        expect(source.match(/updateDoc\(doc\(db, 'notifications'/g)).toHaveLength(1);
    });
});

describe('a plain deploy does not carry rules along', () => {
    it('keeps rules and indexes out of the everyday commands', () => {
        // CLAUDE.md: 규칙·인덱스는 별도 승인이 필요하다.
        for (const name of ['deploy:staging', 'deploy:prod', 'deploy:staging:hosting', 'deploy:prod:hosting']) {
            expect(deployScripts[name], name).not.toMatch(/firestore|storage/);
        }
    });
});
