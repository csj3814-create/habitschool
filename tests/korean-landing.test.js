import { describe, expect, it } from 'vitest';
import { getRouteContext } from '../js/app-mode.js';
import { readAppSource, readRepoFile } from './source-helpers.js';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HTML = readRepoFile('index.html');
const CSS = readRepoFile('styles-base.css');
const APP = readAppSource();
const FIREBASE = JSON.parse(readRepoFile('firebase.json'));
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function koreanLandingPage() {
    const at = HTML.indexOf('id="korean-public-page"');
    expect(at).toBeGreaterThan(-1);
    return HTML.slice(at, HTML.indexOf('<footer class="ko-public-footer">', at));
}

// 실제 사용자는 전부 한국어인데 소개 페이지는 영어에만 있었다. 유튜브에서 온 사람이
// 곧바로 로그인 화면을 만났고, 그 화면은 무엇을 얻는지 말하지 않는다.
describe('Korean landing page', () => {
    it('is served at /welcome', () => {
        const rewrites = FIREBASE.hosting?.[0]?.rewrites || FIREBASE.hosting?.rewrites || [];
        const match = rewrites.find((r) => r.source === '/welcome');
        expect(match, '/welcome rewrite missing').toBeTruthy();
        expect(match.destination).toBe('/index.html');
    });

    it('is decided before first paint, like the English one', () => {
        // 모듈 로드 뒤로 밀면 로그인 화면이 잠깐 비쳤다가 바뀌어 깜빡인다.
        const headScript = HTML.slice(0, HTML.indexOf('</head>'));
        expect(headScript).toContain("normalizedPath === '/welcome'");
        expect(headScript).toContain("classList.add('ko-landing')");
    });

    it('does not rely on the hidden attribute nothing removes', () => {
        // 영어 랜딩은 auth.js 가 hidden 을 벗겨 준다. 한국어에는 그 경로가 없어서
        // 속성을 붙여 두면 CSS 가 켜도 화면에 나오지 않는다.
        const at = HTML.indexOf('id="korean-public-page"');
        const tag = HTML.slice(at, HTML.indexOf('>', at) + 1);
        expect(tag).not.toContain('hidden');
    });

    it('hides the app shell while the landing shows', () => {
        expect(CSS).toContain('html.ko-landing .ko-public-page');
        expect(CSS).toMatch(/html\.ko-landing[^{]*#login-modal/);
        expect(CSS).toContain('html:not(.ko-landing) .ko-public-page');
    });

    // 2026-11-02 대표: "내용이 아주 AI 티가 많이 나고 가입하고 싶은 느낌이 전혀 들지 않아".
    // 글은 marketing/WRITING_VOICE.md 대로 교수님이 영상에서 실제로 한 말을 재료로 다시 썼다.
    it("opens in the founder's own words, without rewards in the hero", () => {
        const page = koreanLandingPage().replace(/<!--[\s\S]*?-->/g, '');
        const hero = page.slice(0, page.indexOf('ko-story'));
        expect(hero).toContain('혼자 하면 잘 안 되더라고요.');
        expect(hero).toContain('응급의학과 전문의 최석재');
        // 포인트·쿠폰을 앞세우지 않는다. 보상으로 온 사람은 보상이 끊기면 떠난다(2026-08-31).
        expect(hero).not.toContain('포인트');
        expect(hero).not.toContain('쿠폰');
    });

    it('quotes the video it took the story from', () => {
        const page = koreanLandingPage();
        expect(page).toContain('class="ko-story-quote"');
        expect(page).toContain('https://www.youtube.com/watch?v=YBVmArT3y2c');
        expect(page).toContain('황성수 힐링스쿨');
    });

    it('speaks like the videos: no "~습니다" outside the disclaimer', () => {
        const text = koreanLandingPage()
            .replace(/<!--[\s\S]*?-->/g, '')
            .replace(/<p class="ko-disclaimer">[\s\S]*?<\/p>/, '')
            .replace(/<[^>]+>/g, ' ');
        expect(text).not.toMatch(/니다[.!]/);
    });

    it('shows the real app with images that exist and describe themselves', () => {
        const page = koreanLandingPage();
        const images = [...page.matchAll(/<img src="(img\/welcome\/[^"]+)"[^>]*>/g)];
        expect(images.length).toBeGreaterThanOrEqual(3);
        images.forEach(([tag, src]) => {
            expect(existsSync(resolve(ROOT, src)), src).toBe(true);
            expect(tag).toMatch(/alt="[^"]{10,}"/);
            expect(tag).toMatch(/width="\d+" height="\d+"/);
        });
    });

    it('still names what the app does beyond the daily log', () => {
        const page = koreanLandingPage();
        ['건강검진 결과지', '대사건강 점수', '초가공식품은 아닌지 다섯 가지']
            .forEach((h) => expect(page).toContain(h));
    });

    it('keeps the medical disclaimer on the page that makes the claim', () => {
        const page = koreanLandingPage();
        expect(page).toContain('의학적 진단이나 치료를');
    });

    it('honours the "look around first" link instead of dropping people at a login', () => {
        const page = koreanLandingPage();
        expect(page).toContain('/?guest=1');
        expect(APP).toContain('startGuestDemoFromQuery');
        const fn = APP.slice(APP.indexOf('startGuestDemoFromQuery'), APP.indexOf('startGuestDemoFromQuery') + 700);
        expect(fn).toContain("params.get('guest') !== '1'");
        // 이미 로그인한 사람에게 데모를 씌우지 않는다.
        expect(fn).toContain('auth.currentUser');
    });

    it('does not disturb the existing routes', () => {
        expect(getRouteContext('/').locale).toBe('ko');
        expect(getRouteContext('/app').isPlay).toBe(true);
        expect(getRouteContext('/en').isEnglish).toBe(true);
        expect(getRouteContext('/welcome').isKoreanLanding).toBe(true);
        expect(getRouteContext('/').isKoreanLanding).toBe(false);
    });
});

// 2026-11-03 설계(tasks/2026-11-03_입구_합치기_설계.md). 골든타임 영상 링크는 `/` 그대로다(대표: 주소 뒤에 뭘 붙이면
// 피싱 걱정을 만든다). 그 링크로 처음 온 사람은 로그인 화면이 아니라 소개 페이지를 본다.
import vm from 'node:vm';

const ENTRY_SCRIPT = HTML.split('</head>')[0]
    .split('<script>')
    .map((chunk) => chunk.split('</script>')[0])
    .find((chunk) => chunk.includes("classList.add('ko-landing')"));

function entryClasses({ path = '/', search = '', hint = null, playSticky = false, referrer = '', introSeen = false, pendingClinic = false, userAgent = '' } = {}) {
    const classes = new Set();
    const local = {
        'habitschool-signed-in-hint-v1': hint ? JSON.stringify(hint) : null,
        'habitschool-intro-seen-v1': introSeen ? String(Date.now()) : null,
        habitschoolPendingClinic: pendingClinic ? JSON.stringify({ slug: 'joseph', at: Date.now() }) : null,
    };
    const session = { hs_play_context: playSticky ? '1' : null };
    vm.runInNewContext(ENTRY_SCRIPT, {
        document: {
            documentElement: { classList: { add: (...n) => n.forEach((c) => classes.add(c)), contains: (c) => classes.has(c) }, lang: '' },
            referrer,
        },
        location: { pathname: path, search, hostname: 'habitschool.web.app', replace: () => {}, href: '' },
        localStorage: { getItem: (k) => local[k] ?? null, setItem: () => {} },
        sessionStorage: { getItem: (k) => session[k] ?? null, setItem: () => {} },
        window: {},
        navigator: { languages: ['ko-KR'], language: 'ko-KR', userAgent },
        history: { replaceState: () => {} },
        URLSearchParams,
        Date,
        JSON,
        Number,
    });
    return classes;
}

// 2026-11-21 대표: "앱의 취지를 더 알고 싶은 사람만 클릭해서 웰컴 페이지를 볼 수 있게 하고 아니면 간단하게 닫을 수 있게 하자."
// `/` 로 처음 온 사람은 소개 페이지 대신 로그인 화면 위 소개 창을 본다(tasks/2026-11-21_소개페이지_대신_로그인위_소개레이어_설계.md).
const intro = (options) => entryClasses(options).has('show-intro');

describe('first-time visitors at / see the login screen with a short intro layer (the YouTube link)', () => {
    it('shows the layer, not the landing page, to someone who never signed in here and came with a bare link', () => {
        expect(intro()).toBe(true);
        expect(entryClasses().has('ko-landing')).toBe(false);
        expect(intro({ path: '/index.html' })).toBe(true);
        // 광고·SNS 가 붙이는 추적 꼬리는 처음 온 사람이다.
        expect(intro({ search: '?utm_source=youtube&utm_medium=video' })).toBe(true);
        expect(intro({ search: '?fbclid=abc' })).toBe(true);
    });

    it('shows it once — not again after it was closed on this device', () => {
        expect(intro({ introSeen: true })).toBe(false);
    });

    it('keeps the bare login screen for someone who signed in here before', () => {
        expect(intro({ hint: { at: Date.now() - 1000 } })).toBe(false);
    });

    it('keeps the bare login screen when the link says what they came for', () => {
        ['?ref=ABC123', '?focus=shared-upload', '?tab=diet', '?guest=1', '?start=1', '?clinic=joseph',
            '?utm_source=email&utm_medium=email', '?utm_medium=push']
            .forEach((search) => expect(intro({ search }), search).toBe(false));
        // 병원 QR 로 왔던 사람은 병원 간판 화면을 본다.
        expect(intro({ pendingClinic: true })).toBe(false);
    });

    it('stays out of the Play app', () => {
        expect(intro({ path: '/app' })).toBe(false);
        expect(intro({ playSticky: true })).toBe(false);
        expect(intro({ referrer: 'android-app://com.habitschool.app' })).toBe(false);
    });

    it('shows the same layer on the English app /en, but not on the landing pages', () => {
        expect(intro({ path: '/en' })).toBe(true);
        expect(intro({ path: '/en', search: '?ref=AB12' })).toBe(false);
        expect(intro({ path: '/welcome' })).toBe(false);
        expect(intro({ path: '/en/welcome' })).toBe(false);
    });

    it('still shows /welcome to everyone, as before', () => {
        expect(entryClasses({ path: '/welcome', hint: { at: Date.now() } }).has('ko-landing')).toBe(true);
    });

    it('sends the landing page start and login buttons to the login screen with ?start=1 (no layer there)', () => {
        const page = koreanLandingPage();
        const footer = HTML.slice(HTML.indexOf('<footer class="ko-public-footer">'));
        const header = HTML.slice(HTML.indexOf('<section id="korean-public-page"'), HTML.indexOf('<main class="ko-public-main">'));
        expect(page).not.toMatch(/class="ko-cta-primary" href="\/"/);
        expect((page.match(/class="ko-cta-primary" href="\/\?start=1"/g) || []).length).toBe(2);
        expect(header).toContain('<a class="ko-public-login" href="/?start=1">');
        expect(footer.length).toBeGreaterThan(0);
    });

    it('counts how many see the landing page', () => {
        expect(APP).toContain("trackProductEvent('landing_view'");
    });
});

describe('the login screen speaks like the landing page', () => {
    it('opens with the same line', () => {
        const login = HTML.slice(HTML.indexOf('<div id="login-modal"'), HTML.indexOf('<div id="login-modal"') + 3000);
        expect(login).toContain('혼자 하면 잘 안 되더라고요.<br>그래서 좋은 습관 같이 하는 앱을 만들었어요.');
        expect(login).not.toContain('병원과 의사는 큰 위기만 막을 뿐');
    });
});

describe('someone already signed in is never stuck on the landing page or the intro layer at /', () => {
    it('steps the landing aside once sign-in is confirmed, except at /welcome', () => {
        const auth = readRepoFile('js/auth.js');
        const fn = auth.split('function applySignedInShellUi(user) {')[1].split('\n}\n')[0];
        expect(fn).toContain("!== '/welcome'");
        expect(fn).toContain("document.documentElement.classList.remove('ko-landing');");
        expect(fn).toContain("document.documentElement.classList.remove('show-intro');");
    });
});

// 2026-11-21 대표: "현재 가입자 수 알아서 증가 되게 해줘". 서버가 매시간 세어 50명 단위로 내린 값(functions/guest-activity.js).
describe('the member count on the landing page follows the server', () => {
    it('keeps a written fallback and replaces it with the public floor', () => {
        expect(koreanLandingPage()).toContain('지금까지 <span id="ko-member-count">1,650</span>명 넘는 분들이 가입했어요');
        const block = APP.slice(APP.indexOf("trackProductEvent('landing_view'"), APP.indexOf("trackProductEvent('landing_view'") + 900);
        expect(block).toContain("getDoc(doc(db, 'public_stats', 'guest_activity'))");
        expect(block).toContain('memberCountFloor');
        expect(block).toContain("getElementById('ko-member-count')");
    });
});
