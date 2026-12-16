import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(`${ROOT}/${path}`, 'utf8'));

// 서버 부품 버전은 functions/package-lock.json 이 정한다.
// 저장소에 없으면 배포하는 폴더마다 서버에 다른 버전이 깔린다.
describe('서버 부품 버전 파일', () => {
    it('git 이 무시하지 않는다', () => {
        let ignored = true;
        try {
            execFileSync('git', ['check-ignore', '--no-index', '-q', 'functions/package-lock.json'], { cwd: ROOT });
        } catch (error) {
            if (error.status !== 1) throw error;
            ignored = false;
        }
        expect(ignored).toBe(false);
    });

    it('package.json 과 같은 부품 목록을 담는다 (다르면 배포의 npm ci 가 실패한다)', () => {
        const manifest = readJson('functions/package.json');
        const lock = readJson('functions/package-lock.json');
        expect(lock.packages[''].dependencies).toEqual(manifest.dependencies);
        for (const name of Object.keys(manifest.dependencies)) {
            expect(lock.packages[`node_modules/${name}`]?.version, name).toMatch(/^\d+\.\d+\.\d+/);
        }
    });

    it('배포할 때 빠지지 않는다', () => {
        for (const codebase of readJson('firebase.json').functions) {
            expect(codebase.ignore).not.toContain('package-lock.json');
        }
    });
});
