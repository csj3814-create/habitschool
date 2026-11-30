import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 관제탑 신고 조치는 회원의 하루 기록(daily_logs)을 지우지 않는다.
// 2026-11-30 전에는 신고 줄 「삭제」가 신고 대상 id 로 daily_logs 를 지워서,
// 댓글 신고에도 글 주인의 하루 기록 전체(사진·수치·포인트 근거)가 사라졌다.

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');
const ADMIN = read('admin.html');
const RUNTIME = read('functions/runtime.js');
const MODERATE = RUNTIME.slice(
    RUNTIME.indexOf('exports.adminModerateReport'),
    RUNTIME.indexOf('\n);', RUNTIME.indexOf('exports.adminModerateReport')),
);

describe('관제탑 신고 조치', () => {
    it('관제탑은 신고 화면에서 daily_logs 를 직접 지우지 않는다', () => {
        expect(ADMIN).not.toContain("deleteDoc(doc(db,'daily_logs'");
        expect(ADMIN).not.toContain('window.deletePost');
        expect(ADMIN).toContain("httpsCallable(fns, 'adminModerateReport')");
    });

    it('댓글 신고에는 「댓글 삭제」, 글 신고에는 「갤러리에서 내리기」를 단다', () => {
        expect(ADMIN).toContain("moderateReport('${rid}','deleteComment')");
        expect(ADMIN).toContain("moderateReport('${rid}','takedown')");
    });

    it('서버 함수는 관리자만 부른다', () => {
        expect(MODERATE.length).toBeGreaterThan(0);
        expect(MODERATE).toContain('await assertAdminRequest(request);');
    });

    it('서버 함수는 회원 기록을 지우지 않고 공개만 끈다', () => {
        expect(MODERATE).not.toMatch(/daily_logs[^;]*\.delete\(/);
        expect(MODERATE).toMatch(/logRef\.set\(\{\s*shareSettings:/);
        for (const key of ['hideDiet', 'hideExercise', 'hideMind', 'hideMindText']) {
            expect(MODERATE).toContain(`${key}: true`);
        }
        expect(MODERATE).toContain('{ merge: true }');
    });

    it('댓글 삭제는 신고된 그 댓글 하나만 빼고 번역도 함께 정리한다', () => {
        expect(MODERATE).toContain('comments.filter((_, index) => index !== targetIndex)');
        expect(MODERATE).toContain('pruneGalleryTranslations');
        expect(MODERATE).toContain('report.type !== "comment"');
    });
});
