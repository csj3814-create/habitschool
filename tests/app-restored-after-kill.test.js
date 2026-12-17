import { describe, expect, it } from 'vitest';
import { runHead, TWA_REFERRER } from './head-script-harness.mjs';

// 2026-12-17 대표: "구글 플레이 앱으로 열기 했는데 왜 이런 화면이 나오지?" — 앱 안에 "구글 플레이에서 앱 받기" 창이 떴다.
// 앱이 뒤에 있는 동안 폰이 크롬을 정리하면, 다시 열 때 크롬이 마지막 주소를 되살린다. 앱 표시(?native=)는 이미 지운 주소이고
// sessionStorage·referrer 도 없다. 남는 것은 설치된 앱 창(standalone)과 back_forward 뿐이다(에뮬레이터 크롬 147 에서 잰 값).
const CONTEXT_KEY = 'habitschool-app-context-v1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36';
const opened = () => runHead({ search: '?native=android-shell&nativeVersion=24&mhReady=1', referrer: TWA_REFERRER, userAgent: ANDROID, standalone: true });
const restored = { hash: '#sleep', userAgent: ANDROID, standalone: true, navType: 'back_forward' };

describe('폰이 정리했다가 되살린 앱 화면', () => {
    it('앱으로 열면 이 기기에 적어 둔다', () => {
        expect(JSON.parse(opened().local[CONTEXT_KEY])).toEqual({ version: '24', mhReady: '1' });
    });

    it.each(['index.html', 'en/index.html'])('%s: 되살리면 앱으로 알아본다 — 앱 받기 창이 없고 HBT 는 숨는다', (file) => {
        const result = runHead({ ...restored, file, path: file === 'index.html' ? '/' : '/en', local: opened().local });
        expect(result.classes).not.toContain('show-intro');
        expect(result.classes).toContain('play-mode');
        expect(result.playFlag).toBe(true);
        expect(result.session).toMatchObject({
            hs_play_context: '1', habitschoolNativeAppSource: 'android-shell', habitschoolNativeAppVersion: '24', habitschoolMeditationHrReady: '1',
            habitschoolTabBroughtBack: '1'
        });
        expect(opened().session.habitschoolTabBroughtBack).toBeUndefined();
    });

    it('되살린 주소에 앱 표시는 있고 심박 허락 표시만 없어도 채운다', () => {
        const result = runHead({ ...restored, search: '?native=android-shell&nativeVersion=24', referrer: TWA_REFERRER, local: opened().local });
        expect(result.session).toMatchObject({ habitschoolNativeAppVersion: '24', habitschoolMeditationHrReady: '1', habitschoolTabBroughtBack: '1' });
    });

    it('심박 권한을 거두면 다음에 앱으로 열 때 그대로 바뀐다', () => {
        const again = runHead({ search: '?native=android-shell&nativeVersion=24&mhReady=0', referrer: TWA_REFERRER, local: opened().local });
        expect(JSON.parse(again.local[CONTEXT_KEY]).mhReady).toBe('0');
    });

    // 한국어 주소에서는 되살릴 때 referrer 가 남았다. 앱인 것은 알지만 버전을 몰라 헬스커넥트 단추가 사라졌다.
    it('referrer 만 남은 되살린 화면도 앱 버전을 되찾는다', () => {
        const again = runHead({ ...restored, referrer: TWA_REFERRER, local: opened().local });
        expect(again.session).toMatchObject({ habitschoolNativeAppVersion: '24', habitschoolMeditationHrReady: '1' });
    });

    it('같은 폰의 크롬 탭과, 새로 연 홈 화면 웹앱은 웹 그대로다', () => {
        const tab = runHead({ ...restored, standalone: false, local: opened().local });
        const webApp = runHead({ ...restored, navType: 'navigate', local: opened().local });
        [tab, webApp].forEach((result) => {
            expect(result.playFlag).toBe(false);
            expect(result.session.habitschoolNativeAppSource).toBeUndefined();
        });
    });

    it('한 번도 앱으로 연 적이 없으면 되살린 화면도 웹이다. 다만 설치된 앱 창에는 앱 받기 창을 띄우지 않는다', () => {
        const result = runHead(restored);
        expect(result.session.habitschoolNativeAppSource).toBeUndefined();
        expect(result.classes).not.toContain('show-intro');
        expect(runHead({ userAgent: ANDROID }).classes).toContain('show-intro');
    });

    it('앱 안에서 뒤로 가기로 돌아온 화면은 되살린 탭이 아니다', () => {
        const back = runHead({ ...restored, session: { habitschoolNativeAppSource: 'android-shell' }, local: opened().local });
        expect(back.session.habitschoolTabBroughtBack).toBeUndefined();
    });

    it('저장소가 막혀 있어도 첫 화면을 막지 않는다', () => {
        expect(() => runHead({ ...restored, storageThrows: true })).not.toThrow();
    });
});
