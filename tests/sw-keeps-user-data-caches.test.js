import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// 새 서비스워커가 켜질 때 지난 버전 화면 캐시는 지우되, 회원 데이터를 담은 캐시
// (오프라인 보관함 사진·아직 못 올린 운동 영상 썸네일)는 남겨야 한다.
// 2026-11-30 전에는 배포할 때마다 지워져서 보관함 기록이 서버에 오르지 못했다.

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(ROOT_DIR, p), 'utf8');
const SW = read('sw.js');
const APP_CORE = read('js/app-core.js');

function loadIsUserDataCache() {
    const start = SW.indexOf('const USER_DATA_CACHE_PREFIXES');
    const end = SW.indexOf("self.addEventListener('activate'", start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return new Function(`${SW.slice(start, end)}\nreturn isUserDataCache;`)();
}

function cacheNameFromAppCore(constName) {
    const match = APP_CORE.match(new RegExp(`const ${constName} = '([^']+)';`));
    expect(match, constName).not.toBeNull();
    return match[1];
}

describe('서비스워커는 회원 데이터 캐시를 지우지 않는다', () => {
    const isUserDataCache = loadIsUserDataCache();

    it('앱이 실제로 쓰는 보관함·썸네일 캐시 이름을 남긴다', () => {
        expect(isUserDataCache(cacheNameFromAppCore('OFFLINE_OUTBOX_CACHE_NAME'))).toBe(true);
        expect(isUserDataCache(cacheNameFromAppCore('LOCAL_EXERCISE_VIDEO_THUMB_CACHE_NAME'))).toBe(true);
    });

    it('이름 끝 버전이 바뀌어도 남긴다', () => {
        expect(isUserDataCache('habitschool-offline-outbox-v2')).toBe(true);
        expect(isUserDataCache('habitschool-local-video-thumbs-v9')).toBe(true);
    });

    it('지난 화면 캐시는 여전히 지운다', () => {
        expect(isUserDataCache('habitschool-v623')).toBe(false);
        expect(isUserDataCache('habitschool-static-v1')).toBe(false);
    });

    it('activate 의 삭제 목록이 회원 데이터 캐시를 거른다', () => {
        const activate = SW.slice(SW.indexOf("self.addEventListener('activate'"), SW.indexOf("self.addEventListener('fetch'"));
        expect(activate).toContain('.filter((name) => !isUserDataCache(name))');
        expect(activate.indexOf('!isUserDataCache(name)')).toBeLessThan(activate.indexOf('caches.delete(name)'));
    });
});
