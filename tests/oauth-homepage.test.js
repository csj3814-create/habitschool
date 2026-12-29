import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 구글 로그인 동의 화면의 홈페이지(https://habitschool.kr/about).
// 2026-12-30 구글이 돌려보낸 이유: 홈페이지가 직접 소유한 도메인에 없었고, 방침 링크를 찾지 못했다.
const ABOUT = readRepoFile('about.html');
const BODY = ABOUT.replace(/<!--[\s\S]*?-->/g, '');

describe('the OAuth consent screen homepage', () => {
    it('stays on the owned domain: no script, no redirect', () => {
        // index.html 은 habitschool.kr 을 web.app 으로 넘긴다. 이 페이지가 넘기면 심사에서 다시 떨어진다.
        expect(BODY).not.toMatch(/<script|http-equiv\s*=\s*["']?refresh|\son\w+\s*=/i);
        expect(BODY).toContain('<link rel="canonical" href="https://habitschool.kr/about">');
        const hosting = [].concat(JSON.parse(readRepoFile('firebase.json')).hosting);
        for (const { redirects = [], rewrites = [], ignore = [] } of hosting) {
            for (const rule of [...redirects, ...rewrites]) expect(rule.source).not.toBe('/about');
            expect(ignore).not.toContain('about.html');
        }
    });

    it('links the privacy policy on the same domain, before anything else', () => {
        expect(BODY.match(/<a [^>]*href="([^"]+)"/)[1]).toBe('/privacy');
        expect(BODY).toContain('href="/en/privacy"');
        expect(BODY).not.toMatch(/href="https:\/\/habitschool\.web\.app\/(privacy|terms)/);
    });

    it('shows the same app name as the consent screen', () => {
        expect(BODY).toContain('<h1>해빛스쿨</h1>');
    });

    it('describes Google account data the way the policy does', () => {
        expect(readRepoFile('privacy.html')).toContain('Google 계정 이메일 주소, 표시 이름, 프로필 사진 URL');
        expect(BODY).toContain('이메일 주소, 표시 이름, 프로필 사진 주소');
        expect(BODY).toContain('email address, display name and profile photo URL');
        // 로그인에 권한을 더하면 "지메일, 드라이브, 캘린더 권한은 요청하지 않는다"가 거짓말이 된다.
        expect(readRepoFile('js/auth.js')).not.toContain('addScope(');
    });
});
