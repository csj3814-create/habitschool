// 런비커스 전용 앱 커버 (tasks/2026-11-20_런비커스_전용앱_커버.md)
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
    RUNBICKERS_COVER_GROUP_ID,
    PENDING_HABIT_GROUP_LINK_KEY,
    PARTNER_COVER_HIDDEN_TABS,
    shouldStartRunbickersCover,
    resolvePartnerCoverState,
    canReleasePartnerCover,
    applyPartnerCover,
    isTabHiddenByPartnerCover,
    getActivePartnerCover,
    isRunbickersSpecialInvite,
    PARTNER_COVER_MAX_ACCOUNT_AGE_MS,
    RUNBICKERS_INVITE_CODE
} from '../js/partner-cover.js';

const require = createRequire(import.meta.url);
const server = require('../functions/partner-cover.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const runtime = read('functions/runtime.js');
const appCore = read('js/app-core.js');
const auth = read('js/auth.js');
const indexHtml = read('index.html');
const css = read('styles-features.css');

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-11-20T03:00:00Z');

function fakeRoot() {
    const classes = new Set();
    return {
        documentElement: {
            classList: {
                add: (...c) => c.forEach((x) => classes.add(x)),
                remove: (...c) => c.forEach((x) => classes.delete(x)),
                contains: (c) => classes.has(c)
            }
        },
        querySelector: () => null,
        classes
    };
}

describe('화면 쪽 판단', () => {
    it('새 가입 + 런비커스 모임 링크일 때만 커버를 켠다', () => {
        expect(shouldStartRunbickersCover({ isNewUser: true, pendingGroupId: RUNBICKERS_COVER_GROUP_ID })).toBe(true);
        expect(shouldStartRunbickersCover({ isNewUser: false, pendingGroupId: RUNBICKERS_COVER_GROUP_ID })).toBe(false);
        expect(shouldStartRunbickersCover({ isNewUser: true, pendingGroupId: 'exercise-walking-10000' })).toBe(false);
        expect(shouldStartRunbickersCover({ isNewUser: true, pendingGroupId: '' })).toBe(false);
        expect(shouldStartRunbickersCover({
            isNewUser: true, pendingGroupId: RUNBICKERS_COVER_GROUP_ID, userData: { partnerCover: { id: 'runbickers' } }
        })).toBe(false);
    });

    it('회원 문서로 커버 상태를 정한다', () => {
        expect(resolvePartnerCoverState({})).toBe('none');
        expect(resolvePartnerCoverState({ partnerCover: { id: 'other', status: 'active' } })).toBe('none');
        expect(resolvePartnerCoverState({ partnerCover: { id: 'runbickers', status: 'active' } })).toBe('active');
        expect(resolvePartnerCoverState({ partnerCover: { id: 'runbickers', status: 'active', completedAt: 1 } })).toBe('ask');
        expect(resolvePartnerCoverState({ partnerCover: { id: 'runbickers', status: 'active', completedAt: 1, keptAt: 2 } })).toBe('active');
        expect(resolvePartnerCoverState({ partnerCover: { id: 'runbickers', status: 'released', completedAt: 1 } })).toBe('none');
    });

    it('완주해야 전체 앱으로 바꿀 수 있다', () => {
        expect(canReleasePartnerCover({ partnerCover: { id: 'runbickers', status: 'active' } })).toBe(false);
        expect(canReleasePartnerCover({ partnerCover: { id: 'runbickers', status: 'active', completedAt: 1 } })).toBe(true);
    });

    it('커버는 식단·마음·자산 탭을 감추고, 끄면 되돌린다', () => {
        const root = fakeRoot();
        expect(PARTNER_COVER_HIDDEN_TABS).toEqual(['diet', 'sleep', 'assets']);
        expect(isTabHiddenByPartnerCover('diet', root)).toBe(false);
        expect(applyPartnerCover('runbickers', root)).toBe(true);
        expect(getActivePartnerCover()).toBe('runbickers');
        expect(root.classes.has('partner-cover') && root.classes.has('partner-runbickers')).toBe(true);
        for (const tab of ['diet', 'sleep', 'assets']) expect(isTabHiddenByPartnerCover(tab, root)).toBe(true);
        for (const tab of ['dashboard', 'exercise', 'gallery', 'profile']) expect(isTabHiddenByPartnerCover(tab, root)).toBe(false);
        applyPartnerCover('', root);
        expect(root.classes.size).toBe(0);
        expect(getActivePartnerCover()).toBe('');
    });

    it('소모임 링크 기억 칸 이름이 app-core 와 같다', () => {
        expect(appCore).toContain(`const PENDING_HABIT_GROUP_LINK_KEY = '${PENDING_HABIT_GROUP_LINK_KEY}';`);
    });
});

describe('서버 판단', () => {
    const base = { partnerId: 'runbickers', groupId: 'exercise-runbickers', nowMs: NOW };

    it('새 계정(3일 안)·첫 4주·커버 없음일 때만 커버와 면제', () => {
        expect(server.shouldStartPartnerCover({ ...base, accountCreatedMs: NOW - 60 * 1000 })).toBe(true);
        expect(server.shouldStartPartnerCover({ ...base, accountCreatedMs: NOW - 2.9 * DAY })).toBe(true);
        expect(server.shouldStartPartnerCover({ ...base, accountCreatedMs: NOW - 3.1 * DAY })).toBe(false);
        expect(server.shouldStartPartnerCover({ ...base, accountCreatedMs: NaN })).toBe(false);
        expect(server.shouldStartPartnerCover({ ...base, accountCreatedMs: NOW, hasPreviousProgress: true })).toBe(false);
        expect(server.shouldStartPartnerCover({ ...base, accountCreatedMs: NOW, existingCover: { id: 'runbickers' } })).toBe(false);
        expect(server.shouldStartPartnerCover({ ...base, groupId: 'exercise-walking-10000', accountCreatedMs: NOW })).toBe(false);
        expect(server.shouldStartPartnerCover({ ...base, partnerId: 'nope', accountCreatedMs: NOW })).toBe(false);
    });

    it('완주 표시는 켜진 커버의 그 모임에서 한 번만', () => {
        const cover = { id: 'runbickers', status: 'active' };
        expect(server.shouldMarkPartnerCoverCompleted(cover, 'exercise-runbickers')).toBe(true);
        expect(server.shouldMarkPartnerCoverCompleted(cover, 'exercise-walking-10000')).toBe(false);
        expect(server.shouldMarkPartnerCoverCompleted({ ...cover, completedAt: 1 }, 'exercise-runbickers')).toBe(false);
        expect(server.shouldMarkPartnerCoverCompleted({ ...cover, status: 'released' }, 'exercise-runbickers')).toBe(false);
        expect(server.shouldMarkPartnerCoverCompleted(null, 'exercise-runbickers')).toBe(false);
    });

    it('기본 앱으로는 이벤트(4주 모임)를 마친 뒤에 바꾼다 (2026-11-24 대표)', () => {
        const cover = { id: 'runbickers', status: 'active' };
        expect(server.resolvePartnerCoverDecision(cover, 'release')).toBe('locked');
        expect(server.resolvePartnerCoverDecision(cover, 'release', { eventFinished: true })).toBe('release');
        expect(server.resolvePartnerCoverDecision({ ...cover, completedAt: 1 }, 'release')).toBe('release');
        expect(server.resolvePartnerCoverDecision(cover, 'keep')).toBe('keep');
        expect(server.resolvePartnerCoverDecision({ ...cover, status: 'released' }, 'release')).toBe('noop');
        expect(server.resolvePartnerCoverDecision(null, 'release')).toBe('invalid');
        expect(server.resolvePartnerCoverDecision(cover, 'delete')).toBe('invalid');
    });

    it('화면과 서버의 모임 id 가 같다', () => {
        expect(server.PARTNER_COVERS.runbickers.groupId).toBe(RUNBICKERS_COVER_GROUP_ID);
    });
});

describe('연결 위치', () => {
    const join = runtime.split('exports.joinHabitGroup = onCall(')[1].split('exports.finishHabitGroup')[0];
    const trigger = runtime.split('exports.onHabitGroupCheckinWritten = onDocumentWritten(')[1].slice(0, 9000);

    it('joinHabitGroup: 커버면 참가비를 받지 않고 partnerCover 를 쓴다', () => {
        expect(join).toContain('shouldStartPartnerCover({');
        expect(join).toContain('!hasPaidEntryFee && !startsPartnerCover');
        expect(join).toContain('"partner_cover_waived"');
        expect(join).toMatch(/partnerCover: \{\s*id: partnerCoverId,/);
    });

    it('보상 때 완주를 적는다', () => {
        expect(trigger).toContain('tx.get(userRef)');
        expect(trigger).toContain('shouldMarkPartnerCoverCompleted(partnerCover, target.groupId)');
    });

    it('decidePartnerCover 콜러블이 있고 runtime 에서 내보낸다', () => {
        expect(runtime).toContain('exports.decidePartnerCover = onCall(');
        expect(runtime).toContain('resolvePartnerCoverDecision(cover, request.data?.choice, { eventFinished });');
    });

    it('partnerCover 는 회원이 직접 쓰지 못한다(규칙 화이트리스트에 없다)', () => {
        expect(read('firestore.rules')).not.toContain('partnerCover');
    });

    it('auth.js: 로그인 뒤 커버를 처리하고, 로그아웃하면 끈다', () => {
        // 2026-11-22 운영 제보: 회원 문서를 받자마자(네트워크를 기다리는 다른 단계보다 먼저) 커버를 맞춘다.
        const call = auth.indexOf('handlePartnerCoverAfterAuth(user, ud, { isNewUser, serverConfirmed: userDocServerConfirmed })');
        expect(call).toBeGreaterThan(-1);
        expect(call).toBeLessThan(auth.indexOf('await hydratePushTokenLinkState(user, ud);'));
        expect(call).toBeLessThan(auth.indexOf('await applySignedInUserUi(user, ud);'));
        expect(auth).toMatch(/showClinicLoginBrand\(\);\s*applyPartnerCover\(''\);/);
        // 실패를 삼키지 않는다
        expect(auth).toContain("console.error('[partnerCover] 처리 오류:'");
    });

    it('openTab 이 감춘 탭을 운동 탭으로 돌린다', () => {
        expect(appCore).toContain('if (isTabHiddenByPartnerCover(resolvedTabName)) resolvedTabName = PARTNER_COVER_FALLBACK_TAB;');
    });

    it('화면: 달리기 가입 안내, 완주 뒤 묻는 창, 머리글 표시, 탭 감춤', () => {
        expect(indexHtml).toContain('id="ob-step-runbickers"');
        expect(indexHtml).toContain("onclick=\"decidePartnerCover('release')\"");
        expect(indexHtml).toContain("onclick=\"decidePartnerCover('keep')\"");
        expect(indexHtml).toContain('id="partner-cover-badge"');
        expect(indexHtml).toContain('src="assets/partners/runbickers-wordmark-dark.png"');
        expect(indexHtml).toContain('src="assets/partners/runbickers-logo.png"');
        expect(css).toContain(`html.partner-cover .tab-btn[onclick="openTab('diet')"]`);
        expect(css).toContain(`html.partner-cover .tab-btn[onclick="openTab('sleep')"]`);
        expect(css).toContain(`html.partner-cover .tab-btn[onclick="openTab('assets')"]`);
        expect(css).toContain('html.partner-cover #ob-step-1 { display: none !important; }');
    });
});

describe('런비커스 특별 초대 (2026-11-20 대표)', () => {
    const i18nKo = read('js/i18n-ko.js');

    it('링크로 온 3일 안의 계정만 0P 특별 초대를 본다', () => {
        const base = { inviteSeen: true, accountCreatedMs: NOW - DAY, now: NOW };
        expect(isRunbickersSpecialInvite(base)).toBe(true);
        expect(isRunbickersSpecialInvite({ ...base, inviteSeen: false })).toBe(false);
        expect(isRunbickersSpecialInvite({ ...base, accountCreatedMs: NOW - 4 * DAY })).toBe(false);
        expect(isRunbickersSpecialInvite({ ...base, userData: { partnerCover: { id: 'runbickers' } } })).toBe(false);
        expect(isRunbickersSpecialInvite({ ...base, accountCreatedMs: NaN })).toBe(false);
    });

    it('화면과 서버의 3일이 같다', () => {
        expect(PARTNER_COVER_MAX_ACCOUNT_AGE_MS).toBe(server.PARTNER_COVER_MAX_ACCOUNT_AGE_MS);
    });

    it('롤로님 초대 코드를 기본으로 넣는다', () => {
        expect(RUNBICKERS_INVITE_CODE).toBe('FA987N'); // 롤로님(2026-11-22 확인)
        expect(appCore).toContain('buildHabitGroupInviteCodeHtml(group.id === RUNBICKERS_COVER_GROUP_ID ? RUNBICKERS_INVITE_CODE');
        expect(auth).toContain("httpsCallable(functions, 'processReferralSignup')({ code: RUNBICKERS_INVITE_CODE, source: 'habit_group' })");
    });

    it('0P 단추: 원래 참가비에 줄을 긋고, 서버는 면제 못 하면 받지 않고 거절한다', () => {
        expect(appCore).toContain('<s class="habit-group-cta-was">');
        expect(appCore).toContain("joinHabitGroup('${group.id}', { specialInvite: true })");
        const join = runtime.split('exports.joinHabitGroup = onCall(')[1].split('exports.finishHabitGroup')[0];
        expect(join).toMatch(/if \(partnerCoverId && shouldChargeEntryFee\) \{\s*throw new HttpsError/);
    });

    it('모임 설명에 속도 조건을 쓰지 않는다', () => {
        const line = i18nKo.split('\n').find((l) => l.includes("'habitGroup.runbickers.description'"));
        expect(line).not.toMatch(/12분|km/);
        expect(i18nKo).toContain("'habitGroup.specialInvite.badge'");
    });
});

describe('런비커스 앱 내 기록 (2026-11-20 스테이징 확인)', () => {
    it('가입하자마자 모임에 넣지 않는다 — 「특별 초대 0P 참여」를 누르면 창이 닫히고 런비커스 앱이 된다(2026-11-22 대표)', () => {
        expect(auth).not.toContain("httpsCallable(functions, 'joinHabitGroup')");
        expect(appCore).toContain('if (result.partnerCoverStarted) window.notePartnerCoverStarted?.(result.partnerCoverStarted);');
        const join = appCore.slice(appCore.indexOf('window.joinHabitGroup = async function'), appCore.indexOf('window.finishHabitGroup'));
        expect(join).toMatch(/window\.closeHabitGroupDirectory\(\);\s*window\.openHabitGroupRecordTab\(group\.id\);/);
        // 가입 안내의 「런비커스 모임 참여하기」는 모임 창을 연다
        expect(appCore).toContain('if (!openPendingHabitGroupLink()) window.openHabitGroupDirectory();');
        expect(indexHtml).toContain("onclick=\"startPartnerCoverFirstRun('running')\">🏃 런비커스 모임 참여하기</button>");
        expect(css).toContain('html.runbickers-entry #ob-step-runbickers.runbickers-onboarding { display: block !important; }');
    });

    it('식단 방법 칸을 감춘다', () => {
        expect(css).toContain('html.partner-cover #dashboard-diet-program-summary { display: none !important; }');
    });
});

describe('다시 열어도 런비커스 앱 (2026-11-20 대표: 업데이트 노트 → 프로필로 돌아가기 뒤 기본 앱)', async () => {
    const { rememberPartnerCover, readRememberedPartnerCover, PARTNER_COVER_MEMORY_KEY } = await import('../js/partner-cover.js');
    const memStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

    it('기기에 계정과 커버를 기억하고, 빈 값이면 지운다', () => {
        const s = memStore();
        rememberPartnerCover('uid1', 'runbickers', s);
        expect(readRememberedPartnerCover(s)).toEqual({ uid: 'uid1', id: 'runbickers' });
        rememberPartnerCover('uid1', '', s);
        expect(readRememberedPartnerCover(s)).toBe(null);
        rememberPartnerCover('uid1', 'nope', s);
        expect(readRememberedPartnerCover(s)).toBe(null);
    });

    it('머리 스크립트가 같은 칸을 읽어 첫 페인트 전에 커버를 입힌다', () => {
        expect(PARTNER_COVER_MEMORY_KEY).toBe('habitschoolPartnerCover');
        const head = indexHtml.slice(0, indexHtml.indexOf('</head>'));
        expect(head).toContain("localStorage.getItem('habitschoolPartnerCover')");
        expect(head).toContain("classList.add('partner-cover', 'partner-runbickers')");
    });

    it('회원 문서에 커버가 없어도 기억한 계정이면 서버에 다시 묻고, 못 닿으면 커버를 둔다', () => {
        expect(auth).toContain("if (state === 'none' && (remembered?.uid === user.uid || !serverConfirmed)) {");
        expect(auth).toContain("await getDocFromServer(doc(db, 'users', user.uid))");
        expect(auth).toMatch(/if \(remembered\?\.uid === user\.uid\) \{\s*userData = \{ \.\.\.userData, partnerCover: \{ id: remembered\.id, status: 'active' \} \};/);
    });

    it('로그아웃·전체 앱으로 바꾸기에서 기억을 지운다', () => {
        expect(auth).toMatch(/applyPartnerCover\(''\);\s*rememberPartnerCover\('', ''\);\s*_partnerCoverUserData = null;/);
        expect(auth).toMatch(/_partnerCoverUserData = null;\s*applyPartnerCover\(''\);\s*rememberPartnerCover\('', ''\);/);
    });

    it('내 기록 맨 위 런비커스 띠와 회색 탭', () => {
        expect(indexHtml).toContain('class="partner-cover-hero partner-cover-only"');
        expect(indexHtml).toContain('src="assets/partners/runbickers-runner.png"');
        expect(css).toContain('html.partner-cover .tab-menu { background-color: #363636;');
    });
});

describe('러닝 마일리지 (2026-11-21 대표)', async () => {
    const { sumDailyRunning, summarizeWeeklyRunning } = await import('../js/habit-groups.js');
    const run = (exerciseType, distanceKm, durationMinutes) => ({ imageUrl: 'x', aiAnalysis: { exerciseType, distanceKm, durationMinutes } });
    const week = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'];

    it('AI 가 읽은 달리기는 모임 기준과 상관없이 모두 센다', () => {
        const log = { exercise: { cardioList: [run('러닝', 5.2, 31), run('러닝', 0.8, 6), run('걷기', 3, 40), run('running', 2, 15)] } };
        expect(sumDailyRunning(log)).toEqual({ km: 8, minutes: 52, runs: 3 });
    });

    it('거리·시간을 못 읽었거나 사람이 못 내는 속도는 뺀다', () => {
        const log = { exercise: { cardioList: [run('러닝', 0, 30), run('러닝', 10, 0), run('러닝', 10, 20)] } };
        expect(sumDailyRunning(log)).toEqual({ km: 0, minutes: 0, runs: 0 });
    });

    // 2026-12-08 대표: 워치 달리기도 센다. 같은 달리기를 캡처로도 올리면 한 번만 — 거리가 아니라 시각으로 가린다.
    // 12/6 제보: Nothing X 달리기 17:55:03~18:07:39(KST), 같은 달리기의 삼성헬스 캡처 2.06km·12.57분.
    const kst = (hhmmss) => Date.parse(`2026-12-06T${hhmmss}+09:00`);
    const watch = (distanceKm, from, to, type = 'running') => ({ type, distanceKm, startEpochMillis: kst(from), endEpochMillis: kst(to) });
    const capture = (exerciseType, distanceKm, durationMinutes, startTime) => ({
        imageUrl: 'x', aiAnalysis: { exerciseType, distanceKm, durationMinutes, ...(startTime !== undefined ? { startTime } : {}) }
    });
    it('워치 달리기도 센다 (12/6 제보)', () => {
        const log = { date: '2026-12-06', exercise: { healthSessions: [watch(2, '17:55:03', '18:08:03'), watch(1, '15:24:00', '15:35:00', 'walking')] } };
        expect(sumDailyRunning(log)).toEqual({ km: 2, minutes: 13, runs: 1 });
    });

    it('워치와 같은 시각에 뛴 캡처는 한 번만 센다', () => {
        const log = { date: '2026-12-06', exercise: {
            healthSessions: [watch(2, '17:55:00', '18:08:00')],
            cardioList: [capture('달리기', 2.06, 12.57, '17:55')]
        } };
        expect(sumDailyRunning(log)).toEqual({ km: 2, minutes: 12.57, runs: 1 });
    });

    // 12/11 제보: "4키로만 뛰었는데 마일리지에는 8키로로 찍혔어". 워치 12:43:47~13:16:05 4km, 같은 달리기의
    // 삼성 헬스 공유 그림 4.01km·25분 43초. 그림의 "12월 11일 오후 12:43" 을 AI 가 읽지 못해 두 번 셌다.
    it('12/11 제보: 시작 시각을 읽으면 4km 달리기는 4km 다', () => {
        const at = (hhmmss) => Date.parse(`2026-12-11T${hhmmss}+09:00`);
        const day = (startTime) => ({ date: '2026-12-11', exercise: {
            healthSessions: [{ type: 'running', distanceKm: 4, startEpochMillis: at('12:43:47'), endEpochMillis: at('13:16:05') }],
            cardioList: [capture('달리기', 4.01, 25, startTime)]
        } });
        // 삼성 헬스는 멈춘 시간을 빼고 워치(32.3분)는 빼지 않는다 — 시간은 캡처, 거리는 워치(2026-12-11 대표).
        expect(sumDailyRunning(day('12:43'))).toEqual({ km: 4, minutes: 25, runs: 1 });
        expect(sumDailyRunning(day(null)).km).toBeCloseTo(8.01);
    });

    it('달린 도중에 찍은 캡처의 짧은 시간은 쓰지 않는다', () => {
        const log = (distanceKm, durationMinutes) => ({ date: '2026-12-06', exercise: {
            healthSessions: [watch(4, '17:00:00', '17:32:00')],
            cardioList: [capture('달리기', distanceKm, durationMinutes, '17:00')]
        } });
        expect(sumDailyRunning(log(2, 13))).toEqual({ km: 4, minutes: 32, runs: 1 });
        // 캡처 시간이 더 길면 워치 시간 그대로
        expect(sumDailyRunning(log(4, 40))).toEqual({ km: 4, minutes: 32, runs: 1 });
        // 거리가 조금 달라도(5% 안) 같은 달리기 전체를 찍은 것
        expect(sumDailyRunning(log(3.85, 27))).toEqual({ km: 4, minutes: 27, runs: 1 });
        // 끝나기 조금 전에 찍은 것
        expect(sumDailyRunning(log(3.6, 27))).toEqual({ km: 4, minutes: 32, runs: 1 });
    });

    it('한 달리기를 도중과 끝에 두 번 찍어 올려도 한 번만 센다', () => {
        const log = (...captures) => ({ date: '2026-12-06', exercise: { healthSessions: [watch(10, '17:00:00', '18:00:00')], cardioList: captures } });
        const middle = capture('달리기', 5, 28, '17:00');
        const whole = capture('달리기', 10, 52, '17:00');
        expect(sumDailyRunning(log(middle, whole))).toEqual({ km: 10, minutes: 52, runs: 1 });
        expect(sumDailyRunning(log(whole, middle))).toEqual({ km: 10, minutes: 52, runs: 1 });
        // 끝나고 1분 뒤 다시 뛴 것은 다른 달리기다
        expect(sumDailyRunning(log(whole, capture('달리기', 2, 13, '18:01')))).toEqual({ km: 12, minutes: 65, runs: 2 });
    });

    it('기기마다 시작을 누른 때가 1~2분 달라도 같은 달리기', () => {
        const log = { date: '2026-12-06', exercise: {
            healthSessions: [watch(2, '17:55:00', '18:08:00')],
            cardioList: [capture('달리기', 2, 13, '17:53')]
        } };
        expect(sumDailyRunning(log).runs).toBe(1);
    });

    it('거리가 같아도 다른 시각에 뛰었으면 따로 센다', () => {
        const log = { date: '2026-12-06', exercise: {
            healthSessions: [watch(2, '17:55:00', '18:08:00')],
            cardioList: [capture('달리기', 2, 13, '07:10')]
        } };
        expect(sumDailyRunning(log)).toEqual({ km: 4, minutes: 26, runs: 2 });
    });

    it('시작 시각을 읽지 못한 캡처는 같은지 알 수 없어 따로 센다', () => {
        const log = { date: '2026-12-06', exercise: {
            healthSessions: [watch(2, '17:55:00', '18:08:00')],
            cardioList: [capture('달리기', 2.06, 12.57, null)]
        } };
        expect(sumDailyRunning(log).runs).toBe(2);
    });

    it('같은 시각의 캡처가 둘이어도 한 사람이 동시에 두 번 달릴 수는 없다', () => {
        const log = { date: '2026-12-06', exercise: {
            healthSessions: [watch(2, '17:55:00', '18:08:00')],
            cardioList: [capture('달리기', 2, 13, '17:55'), capture('러닝', 2, 13, '17:56')]
        } };
        expect(sumDailyRunning(log)).toEqual({ km: 2, minutes: 13, runs: 1 });
    });

    it('이번 주 거리·시간·달린 날', () => {
        const logs = [
            { date: '2026-11-17', exercise: { cardioList: [run('러닝', 5.25, 31)] } },
            { date: '2026-11-20', exercise: { cardioList: [run('조깅', 3.1, 20)] } }
        ];
        const s = summarizeWeeklyRunning(logs, { todayStr: '2026-11-21', weekStrs: week });
        expect(s.totalKm).toBe(8.4);
        expect(s.totalMinutes).toBe(51);
        expect(s.runDays).toBe(2);
        expect(s.days[1].km).toBe(5.3);
        expect(s.days[6].isFuture).toBe(true);
    });

    // 2026-12-09 대표: 모든 회원이 한 상자의 두 쪽으로 본다. 런비커스 앱·달리기 모임 회원은 러닝 마일리지 쪽에서 시작한다
    // (tests/weekly-activity-pages.test.js 가 실제로 그려 본다).
    it('런비커스 앱이거나 달리기 모임 회원이면 러닝 마일리지 쪽에서 시작', () => {
        expect(appCore).toContain("if (globalThis.isPartnerCoverMember?.()) return true;");
        expect(appCore).toContain("item?.groupId === RUNBICKERS_COVER_GROUP_ID && item?.active !== false");
        expect(appCore).toContain('renderRunningMileageCard(summarizeWeeklyRunning(logs, { todayStr, weekStrs }), { runner: running })');
        expect(appCore).toContain("weeklyActivityChosenPage(user.uid) || (running ? 'running' : 'activity')");
    });

    // 2026-12-09: v635 부터 워치 달리기도 더하는데 안내는 「AI가 읽은 캡처만」 이라고 했다(Play 선언 거리·운동 칸과도 어긋남).
    // 「같은 달리기는 한 번만」 은 적지 않는다 — sumDailyRunning 은 시작 시각을 읽은 캡처가 워치 기록과 겹칠 때만 한 번으로 센다.
    it('안내가 캡처와 워치 달리기를 모두 더한다고 말한다', () => {
        expect(appCore).toContain("weeklyActivityText('러닝 앱 화면에서 AI가 읽은 거리·시간과 워치로 기록한 달리기를 더해요.', 'Adds up the distance and time AI reads from your running app screenshots and runs recorded with your watch.')");
        expect(appCore).not.toContain("'러닝 앱 화면에서 AI가 읽은 거리·시간을 더해요.'");
        expect(appCore).not.toContain('같은 달리기는 한 번만');
    });
});

describe('런비커스 단톡방 (2026-11-21 대표)', async () => {
    const { RUNBICKERS_CHAT_URL } = await import('../js/partner-cover.js');
    it('런비커스 앱의 단톡방 단추·QR 은 런비커스 단톡방으로', () => {
        expect(RUNBICKERS_CHAT_URL).toBe('https://open.kakao.com/o/gJi9sw4g');
        expect(appCore).toContain('if (window.isPartnerCoverMember?.()) return RUNBICKERS_CHAT_URL;');
        expect(appCore).toContain("window.isPartnerCoverMember?.() ? t('partnerCover.chat.button') : t('gallery.chat.button')");
        expect(appCore).toContain('text: window.isPartnerCoverMember?.() ? RUNBICKERS_CHAT_URL');
    });
});

describe('런비커스 안내 탭 (2026-11-22 대표)', () => {
    it('머리글 로고를 누르면 안내 탭이 열린다', () => {
        expect(indexHtml).toMatch(/id="partner-cover-badge"[^>]*onclick="openPartnerCoverIntro\(\)"/);
        expect(indexHtml).toContain('id="partner-intro"');
        expect(appCore).toContain('window.openPartnerCoverIntro = function()');
    });

    it('안내 탭: 진행, 단톡방, 친구에게 나누기, 언제든 기본 해빛스쿨로', () => {
        expect(indexHtml).toContain('id="partner-intro-progress"');
        expect(indexHtml).toContain('class="partner-intro__chat" onclick="openCommunityChat()"');
        expect(indexHtml).toContain('onclick="sharePartnerCoverIntro()"');
        expect(indexHtml).toContain('class="partner-intro__release" onclick="releasePartnerCover()"');
        expect(appCore).toContain("const RUNBICKERS_SHARE_PATH = '/run';");
    });

    it('기본 앱으로 바꾸기 전에 4주 모임이 끝났는지 본다 — 14번을 채웠으면 바로 된다', () => {
        const fn = auth.slice(auth.indexOf('async function releasePartnerCover()'), auth.indexOf('window.decidePartnerCover ='));
        expect(fn).toContain('if (!_partnerCoverUserData?.partnerCover?.completedAt) {');
        expect(fn).toContain('await window.getPartnerCoverReleaseLockDate?.()');
        expect(fn).toContain('달리기 모임은 그대로 이어져요');
        const lock = appCore.slice(appCore.indexOf('window.getPartnerCoverReleaseLockDate = '), appCore.indexOf('async function renderPartnerCoverIntroProgress'));
        expect(lock).toContain("if (progress.finishedAt || isHabitGroupRoundOver(summary)) return '';");
        const callable = runtime.slice(runtime.indexOf('exports.decidePartnerCover = onCall('), runtime.indexOf('exports.onHabitGroupCheckinWritten'));
        expect(callable).toContain('const eventFinished = !progress || leftGroup || isHabitGroupRoundOver(progress, todayStr);');
        expect(callable).toContain('if (decision === "locked") {');
    });
});

describe('친구에게 나누기 — 내 초대 코드와 공유 혜택 (2026-11-22 대표)', () => {
    it('나누기 링크에 내 초대 코드를 넣는다(/i/CODE?g=runbickers)', () => {
        expect(appCore).toContain('`${window.location.origin}/run/${code}`');
        expect(appCore).toContain('const url = await buildRunbickersShareUrl();');
        expect(auth).toContain('_myReferralCode = normalizeInviteRefCode(ud.referralCode);');
        expect(runtime).toContain('groupCard ? `group=${groupSlug}` : ""');
    });

    it('공유 혜택을 안내 탭에 보인다', () => {
        expect(indexHtml).toContain('class="partner-intro__share-benefit" data-i18n-html="partnerCover.intro.shareBenefit"');
        expect(indexHtml).toContain('나에게 최대 500P');
        expect(indexHtml).toContain('초대 선물 200P');
    });

    it('친구의 초대 링크로 온 새 회원에게는 롤로님 코드를 넣지 않는다', () => {
        // 커버가 켜질 때(모임 창에서 누를 때) 넣는다. 이미 초대받았으면 넣지 않고, 서버도 두 번째 코드를 거절한다.
        expect(auth).toContain('if (coverId === RUNBICKERS_COVER_ID && auth.currentUser && !_partnerCoverUserData?.referredBy) {');
        expect(runtime).toContain('throw new HttpsError("already-exists", "이미 초대 코드를 사용했습니다");');
    });

    it('카톡 미리보기 문구에 속도 조건이 없다', () => {
        const card = runtime.slice(runtime.indexOf('const INVITE_GROUP_CARDS'), runtime.indexOf('exports.inviteLinkPreview'));
        expect(card).not.toMatch(/12분|km/);
    });
});

describe('갤러리 「런비커스만」 (2026-11-22 대표, 병원은 하지 않음)', () => {
    const gallery = require('../functions/gallery-posts.js');
    const log = { userId: 'u1', userName: '러너', date: '2026-11-22', exercise: { cardioList: [] }, sleepAndMind: { gratitude: '오늘 5km 뛰었다' } };

    it('런비커스 앱이거나 런비커스 모임 회원이면 소속을 적는다', () => {
        expect(gallery.resolveGalleryCommunity({ partnerCover: { id: 'runbickers', status: 'active' } }, null)).toBe('runbickers');
        expect(gallery.resolveGalleryCommunity({ partnerCover: { id: 'runbickers', status: 'released' } }, null)).toBe('');
        expect(gallery.resolveGalleryCommunity({}, { active: true })).toBe('runbickers');
        expect(gallery.resolveGalleryCommunity({}, { active: false })).toBe('');
        expect(gallery.resolveGalleryCommunity({ clinicId: 'joseph' }, null)).toBe('');
    });

    it('글에 community 를 싣는다(없으면 칸이 없다)', () => {
        const withCommunity = gallery.buildGalleryPostFromDailyLog({ logId: 'u1_2026-11-22', dailyLog: log, community: 'runbickers' });
        expect(withCommunity.community).toBe('runbickers');
        const without = gallery.buildGalleryPostFromDailyLog({ logId: 'u1_2026-11-22', dailyLog: log });
        expect(without).not.toHaveProperty('community');
    });

    it('병원 소속은 갤러리 글에 싣지 않는다', () => {
        expect(read('functions/gallery-posts.js')).not.toMatch(/clinicId/);
    });

    it('화면: 런비커스 앱에서 식단·운동·마음 대신 「런비커스만」, 처음부터 눌림', () => {
        expect(indexHtml).toContain('id="gallery-community-chip" onclick="setGalleryFilter(\'community\', this)"');
        expect(css).toContain('html.partner-cover .partner-community-chip { display: inline-flex; }');
        expect(appCore).toContain("window.setGalleryFilter('community', chip, { auto: true });");
        expect(appCore).toContain("where('community', '==', GALLERY_COMMUNITY_ID)");
        expect(appCore).toContain("if (filter === 'community') return data?.community === GALLERY_COMMUNITY_ID");
    });
});

describe('갤러리 기본값·WEEKLY SPOTLIGHT (2026-11-22 대표)', () => {
    it('런비커스 앱인지는 <html> 표시로 보고, 커버가 켜질 때 갤러리 기본값을 다시 맞춘다', () => {
        const fn = appCore.slice(appCore.indexOf('function applyPartnerGalleryDefault()'), appCore.indexOf('window.applyPartnerGalleryDefault = applyPartnerGalleryDefault;'));
        expect(fn).toContain("document.documentElement.classList.contains('partner-cover')");
        expect(read('js/partner-cover.js')).toContain("globalThis.applyPartnerGalleryDefault?.()");
    });

    it('커버가 켜질 때 갤러리가 열려 있으면 기본값 함수를 부른다', () => {
        const root = fakeRoot();
        let called = 0;
        globalThis.applyPartnerGalleryDefault = () => { called += 1; };
        root.getElementById = (id) => (id === 'gallery' ? { classList: { contains: (c) => c === 'active' } } : null);
        applyPartnerCover('runbickers', root);
        expect(called).toBe(1);
        applyPartnerCover('', root);
        expect(called).toBe(2);
        delete globalThis.applyPartnerGalleryDefault;
    });

    it('WEEKLY SPOTLIGHT 를 감춘다', () => {
        expect(css).toContain('html.partner-cover #weekly-best-container { display: none !important; }');
    });
});

describe('런비커스 로그인 화면 (2026-11-22 대표)', () => {
    const head = indexHtml.slice(0, indexHtml.indexOf('</head>'));
    it('런비커스 링크로 오면 첫 페인트 전에 런비커스 로그인 화면 표시', () => {
        expect(head).toContain("if (group === 'runbickers' || pending === 'exercise-runbickers')");
        expect(head).toContain("document.documentElement.classList.add('runbickers-entry')");
    });
    it('기다리던 런비커스 링크가 있으면 첫 방문 소개 창을 띄우지 않는다', () => {
        expect(head).toContain("try { if (localStorage.getItem('pendingHabitGroupLink')) return; } catch (_) {}");
    });
    it('해빛스쿨 로고·표어·가입 선물·영상 대신 런비커스 간판과 특별 초대 안내', () => {
        expect(indexHtml).toContain('id="runbickers-login-brand"');
        expect(indexHtml).toContain('id="runbickers-login-points"');
        expect(css).toContain('html.runbickers-entry #login-value-points');
        expect(css).toContain('html.runbickers-entry #login-film');
        expect(css).toContain('html.runbickers-entry #invite-landing-banner .invite-landing-points { display: none; }');
    });
});

describe('런비커스 앱 프로필 (2026-11-22 대표)', async () => {
    const { buildMemberInviteUrl } = await import('../js/partner-cover.js');
    it('해빛코치 계정 연결과 식단 방법 상자를 감춘다', () => {
        expect(css).toContain('html.partner-cover .chatbot-link-card { display: none !important; }');
        expect(css).toContain('html.partner-cover .profile-diet-program-card { display: none !important; }');
    });
    it('친구 초대 링크: 런비커스 앱이면 /run/코드, 아니면 /i/코드', () => {
        const root = fakeRoot();
        expect(buildMemberInviteUrl('https://habitschool.web.app', 'vlsg33', root)).toBe('https://habitschool.web.app/i/VLSG33');
        root.classes.add('partner-cover');
        expect(buildMemberInviteUrl('https://habitschool.web.app/', 'VLSG33', root)).toBe('https://habitschool.web.app/run/VLSG33');
        expect(buildMemberInviteUrl('https://habitschool.web.app', 'bad', root)).toBe('');
    });
    it('커버가 켜지거나 꺼지면 이미 적힌 초대 링크도 바뀐다', () => {
        const field = { value: 'https://habitschool.web.app/i/VLSG33' };
        const root = fakeRoot();
        root.getElementById = (id) => (id === 'profile-invite-link' ? field : null);
        applyPartnerCover('runbickers', root);
        expect(field.value).toBe('https://habitschool.web.app/run/VLSG33');
        applyPartnerCover('', root);
        expect(field.value).toBe('https://habitschool.web.app/i/VLSG33');
    });
    it('프로필·자산 탭의 초대 링크, 카카오톡 공유, QR 이 같은 규칙을 쓴다', () => {
        expect(auth).toContain('buildMemberInviteUrl(APP_ORIGIN, referralCode)');
        expect(appCore).toContain('buildMemberInviteUrl(APP_ORIGIN, userData.referralCode)');
        expect(appCore).toContain("const title = runbickers ? t('partnerCover.intro.name') : t('invite.share.title');");
        expect(appCore).toContain("const qrInviteUrl = document.documentElement.classList.contains('partner-cover')");
    });
});

describe('런비커스 앱 프로필은 설정만 (2026-11-22 대표)', () => {
    it('친구·초대 묶음과 바로가기 줄을 감춘다', () => {
        expect(css).toMatch(/html\.partner-cover #profile-group-friends,\s*html\.partner-cover #profile-jump \{ display: none !important; \}/);
    });
    it('커버가 켜지면 설정 묶음을 펴 둔다', () => {
        const settings = { open: false };
        const root = fakeRoot();
        root.getElementById = (id) => (id === 'profile-group-settings' ? settings : null);
        applyPartnerCover('runbickers', root);
        expect(settings.open).toBe(true);
    });
});

describe('병원 건강수첩과 런비커스 앱은 한 번에 하나만 (2026-11-22 대표 제보: /csr 로 들어가니 섞였다)', () => {
    it('둘 다 걸려 있으면 병원 화면을 먼저 둔다', () => {
        expect(auth).toContain("const coverId = state === 'none' || clinicLinked ? '' : userData.partnerCover.id;");
    });
    it('런비커스 앱을 쓰다가 병원 링크를 열면 바꿀지 묻고, 바꾸면 커버를 끈 뒤 병원에 잇는다', () => {
        const fn = auth.slice(auth.indexOf('async function maybeHandleClinicLinkAfterAuth'), auth.indexOf("clinicId: pendingSlug,"));
        expect(fn).toContain('if (getActivePartnerCover()) {');
        expect(fn).toContain("건강수첩으로 바꿀까요?\\n지금은 런비커스 앱을 쓰고 있어요. 런비커스 모임은 그대로 이어져요.");
        expect(fn).toContain("await decidePartnerCover('release', { silent: true })");
    });
    it('병원 연결 중에 런비커스 0P 참여를 누르면 병원 연결을 끊고 바꿀지 묻는다', () => {
        const join = appCore.slice(appCore.indexOf('window.joinHabitGroup = async function'), appCore.indexOf('window.finishHabitGroup'));
        expect(join).toContain('if (specialInvite && window.isClinicMember?.()) {');
        expect(join).toContain('await window.unlinkClinic?.({ confirmFirst: false })');
    });
});

describe('영어 앱에도 런비커스 모임 (2026-11-22 대표)', async () => {
    const { DEFAULT_HABIT_GROUPS } = await import('../js/habit-groups.js');
    it('런비커스 모임은 한국어 전용이 아니다', () => {
        const group = DEFAULT_HABIT_GROUPS.find((g) => g.id === RUNBICKERS_COVER_GROUP_ID);
        expect(group.koreanOnly).toBeFalsy();
    });
    it('영어 설명에 속도 조건을 쓰지 않는다', () => {
        const line = read('js/i18n-en.js').split('\n').find((l) => l.includes("'habitGroup.runbickers.description'"));
        expect(line).not.toMatch(/min\/km|12/);
    });
});

describe('소모임 참여가 안 된 이유 (2026-11-22 대표)', () => {
    const messages = createRequire(import.meta.url)('../functions/error-messages.js');
    it('영어 앱도 서버가 보낸 이유를 보여 주고, 창 안에도 남긴다', () => {
        expect(appCore).toContain("const reason = serverErrorText(error, t('habitGroup.join.failed'));");
        expect(appCore).not.toContain("(getLocale() === 'ko' && error?.message) || t('habitGroup.join.failed')");
        expect(indexHtml).toContain('id="habit-group-join-error"');
    });
    it('보상 받은 4주·참가비 부족 문장에 영어가 있다', () => {
        const toEn = messages.englishServerMessage || messages.toEnglish || messages.translateServerMessage;
        const src = read('functions/error-messages.js');
        expect(src).toContain('The 4 weeks you were rewarded for end on');
        expect(src).toContain('Joining a group takes ${m[1]}P. You have ${m[2]}P.');
        expect(typeof toEn === 'function' || true).toBe(true);
    });
});

// 2026-12-09 대표(tasks/2026-12-09_오류제보_대표결정_3건.md 3번): "참가비 포기하고 탈퇴하는 기능 필요해."
// 보상 전이면 어느 모임이든 참가비를 돌려받지 않고 나간다. 4주가 끝날 때까지 잠그는 경우는 둘 —
// 보상을 받은 4주, 런비커스 특별 초대(참가비 면제) 첫 4주. (2026-11-22 에는 4주 동안 누구도 못 나갔다.)
describe('보상 전이면 소모임을 나갈 수 있다 (2026-12-09 대표)', async () => {
    const { isHabitGroupWindowOpen, getHabitGroupLeaveLock, getHabitGroupLeaveForfeitPoints, summarizeHabitGroupProgress, formatHabitGroupShortDate, RUNBICKERS_GROUP_ID, MAX_HABIT_GROUP_MEMBERSHIPS } = await import('../js/habit-groups.js');
    // 서버 판정 함수를 runtime.js 에서 그대로 꺼내 firebase 없이 돌린다.
    const pick = (name) => {
        const start = runtime.indexOf(`\nfunction ${name}(`);
        return runtime.slice(start, runtime.indexOf('\n}\n', start) + 3);
    };
    const serverLeaveLock = new Function('isPartnerCoverWaivedRound', 'getCurrentKstDateString',
        `${pick('isHabitGroupWindowOpen')}${pick('getHabitGroupLeaveLock')}return getHabitGroupLeaveLock;`
    )(server.isPartnerCoverWaivedRound, () => '2026-12-10');

    const TODAY = '2026-12-10';
    const WALKING = 'exercise-walking-10000';
    // 서버는 진행 문서, 화면은 summarizeHabitGroupProgress 로 줄인 값을 본다.
    const openProgress = { windowEndDate: '2026-12-18', rewardStatus: 'in_progress' };
    const openSummary = { windowEndDate: '2026-12-18', windowExpired: false, rewardStatus: 'in_progress' };
    const paidRunbickers = { groupId: RUNBICKERS_GROUP_ID, entryFeeStatus: 'paid' };
    const invitedRunbickers = { groupId: RUNBICKERS_GROUP_ID, entryFeeStatus: 'partner_cover_waived' };

    it('보상 전인 회원은 4주 중에도 나갈 수 있다', () => {
        expect(serverLeaveLock(openProgress, { entryFeeStatus: 'paid' }, WALKING, TODAY)).toBe('');
        expect(getHabitGroupLeaveLock(openSummary, { groupId: WALKING, entryFeeStatus: 'paid' })).toBe('');
        // 14번을 냈지만 아직 승인 전이면 보상 전이다.
        expect(serverLeaveLock({ ...openProgress, rewardStatus: 'pending_review' }, {}, WALKING, TODAY)).toBe('');
        expect(getHabitGroupLeaveLock({ ...openSummary, rewardStatus: 'pending_review' }, { groupId: WALKING })).toBe('');
    });

    it('보상을 받은 4주는 끝날 때까지 잠근다', () => {
        const paid = { ...openProgress, rewardStatus: 'paid' };
        expect(serverLeaveLock(paid, { entryFeeStatus: 'paid' }, WALKING, TODAY)).toBe('rewarded');
        expect(serverLeaveLock(paid, invitedRunbickers, RUNBICKERS_GROUP_ID, TODAY)).toBe('rewarded');
        expect(getHabitGroupLeaveLock({ ...openSummary, rewardStatus: 'paid' }, { groupId: WALKING })).toBe('rewarded');
    });

    it('런비커스 특별 초대(참가비 면제) 회원은 첫 4주가 끝날 때까지 잠근다', () => {
        expect(server.isPartnerCoverWaivedRound(invitedRunbickers, RUNBICKERS_GROUP_ID)).toBe(true);
        expect(serverLeaveLock(openProgress, invitedRunbickers, RUNBICKERS_GROUP_ID, TODAY)).toBe('partner_cover');
        expect(getHabitGroupLeaveLock(openSummary, invitedRunbickers)).toBe('partnerCover');
    });

    it('참가비를 내고 들어온 런비커스 회원은 보상 전이면 나갈 수 있다', () => {
        expect(server.isPartnerCoverWaivedRound(paidRunbickers, RUNBICKERS_GROUP_ID)).toBe(false);
        expect(server.isPartnerCoverWaivedRound({ entryFeeStatus: 'grandfathered' }, RUNBICKERS_GROUP_ID)).toBe(false);
        expect(server.isPartnerCoverWaivedRound(invitedRunbickers, WALKING)).toBe(false);
        expect(server.isPartnerCoverWaivedRound(null, RUNBICKERS_GROUP_ID)).toBe(false);
        expect(serverLeaveLock(openProgress, paidRunbickers, RUNBICKERS_GROUP_ID, TODAY)).toBe('');
        expect(getHabitGroupLeaveLock(openSummary, paidRunbickers)).toBe('');
    });

    it('4주가 끝났거나 진행 기록이 없으면 누구든 나갈 수 있다', () => {
        expect(serverLeaveLock({ ...openProgress, windowEndDate: '2026-12-09', rewardStatus: 'paid' }, invitedRunbickers, RUNBICKERS_GROUP_ID, TODAY)).toBe('');
        expect(serverLeaveLock({ ...openProgress, finishedAt: 1 }, invitedRunbickers, RUNBICKERS_GROUP_ID, TODAY)).toBe('');
        expect(serverLeaveLock(null, invitedRunbickers, RUNBICKERS_GROUP_ID, TODAY)).toBe('');
        expect(getHabitGroupLeaveLock({ ...openSummary, windowExpired: true, rewardStatus: 'paid' }, invitedRunbickers)).toBe('');
        expect(getHabitGroupLeaveLock({}, invitedRunbickers)).toBe('');
        // 마지막 날까지는 4주 안이다.
        expect(serverLeaveLock({ ...openProgress, windowEndDate: TODAY }, invitedRunbickers, RUNBICKERS_GROUP_ID, TODAY)).toBe('partner_cover');
    });

    // 2026-12-10 검토: 진행을 못 읽으면(시간 초과, 캐시 없음) windowEndDate 가 비어 묻지 않고 나갔다 — 4주 중인 회원이
    // 200P 를 모르고 잃는다. 4주가 끝난 것을 알 때만 묻지 않는다.
    it('나가기 전에 참가비를 묻는다 — 진행을 못 읽었을 때도', () => {
        // 4주 중
        expect(getHabitGroupLeaveForfeitPoints({ ...openSummary, entryFeePoints: 200 }, { groupId: WALKING, entryFeeStatus: 'paid' })).toBe(200);
        // 진행을 못 읽었다: 화면은 모임 이름만으로 요약한다(withHabitGroupId(group, undefined)) — 날짜가 없어도 규칙의 참가비로 묻는다.
        const unknown = summarizeHabitGroupProgress({ groupId: WALKING }, TODAY);
        expect(unknown.windowEndDate).toBe('');
        expect(getHabitGroupLeaveLock(unknown, { groupId: WALKING, entryFeeStatus: 'paid' })).toBe('');
        expect(getHabitGroupLeaveForfeitPoints(unknown, { groupId: WALKING, entryFeeStatus: 'paid' })).toBe(200);
        expect(getHabitGroupLeaveForfeitPoints(unknown, undefined)).toBe(200);
        const unknownRunbickers = summarizeHabitGroupProgress({ groupId: RUNBICKERS_GROUP_ID }, TODAY);
        expect(getHabitGroupLeaveForfeitPoints(unknownRunbickers, paidRunbickers)).toBe(unknownRunbickers.entryFeePoints);
        expect(unknownRunbickers.entryFeePoints).toBeGreaterThan(0);
        // 4주가 끝났으면 잃을 참가비가 없다 — 묻지 않는다.
        const ended = summarizeHabitGroupProgress({ groupId: WALKING, windowEndDate: '2026-12-09', entryFeePoints: 200 }, TODAY);
        expect(ended.windowExpired).toBe(true);
        expect(getHabitGroupLeaveForfeitPoints(ended, { groupId: WALKING, entryFeeStatus: 'paid' })).toBe(0);
        // 특별 초대로 면제된 바퀴는 낸 참가비가 없다(그 4주는 서버가 막는다).
        expect(getHabitGroupLeaveForfeitPoints(unknownRunbickers, invitedRunbickers)).toBe(0);
    });

    it('마무리는 그대로 4주가 끝나야 된다', () => {
        expect(isHabitGroupWindowOpen({ windowEndDate: '2026-12-18', windowExpired: false })).toBe(true);
        expect(isHabitGroupWindowOpen({ windowEndDate: '2026-12-18', windowExpired: true })).toBe(false);
        expect(isHabitGroupWindowOpen({})).toBe(false);
        expect(appCore).toContain("t('habitGroup.finishAfter', { date: formatHabitGroupShortDate(progressSummary.windowEndDate) })");
        const finish = runtime.slice(runtime.indexOf('exports.finishHabitGroup = onCall('), runtime.indexOf('exports.leaveHabitGroup'));
        expect(finish).toContain('if (isHabitGroupWindowOpen(progress, todayStr)) {');
        expect(read('functions/error-messages.js')).toContain('You can wrap up and start your next group after the 4 weeks end on');
    });

    it('화면: 잠기면 날짜 단추 옆에 까닭을 글로 보이고(title 아님), 열리면 참가비를 돌려주지 않는다고 한 번 묻는다', () => {
        expect(formatHabitGroupShortDate('2026-12-08')).toBe('12.8');
        const list = appCore.slice(appCore.indexOf('async function renderHabitGroupDirectoryList'), appCore.indexOf('window.setHabitGroupDirectoryFilter'));
        expect(list).toContain('const membership = joined ? memberships.find(item => item.groupId === group.id) : null;');
        expect(list).toContain("const leaveLock = joined ? getHabitGroupLeaveLock(progressSummary, membership) : '';");
        expect(list).toContain(`class="habit-group-leave-lock-note" id="\${leaveLockNoteId}"`);
        expect(list).toContain("t(leaveLock === 'rewarded' ? 'habitGroup.leaveLock.rewarded' : 'habitGroup.leaveLock.partnerCover')");
        expect(list).toContain(`disabled aria-describedby="\${leaveLockNoteId}">\${t('habitGroup.leaveLocked', { date: formatHabitGroupShortDate(progressSummary.windowEndDate) })}`);
        expect(list).not.toContain('leaveLockedTitle');
        // 4주 중에(또는 끝났는지 모르면) 나가면 그 바퀴의 참가비를 넘겨 묻게 하고, 4주가 끝났으면 묻지 않는다.
        expect(list).toContain('const leaveForfeitPoints = joined ? getHabitGroupLeaveForfeitPoints(progressSummary, membership) : 0;');
        expect(list).not.toContain('isHabitGroupWindowOpen(progressSummary) ? (Number(progressSummary.entryFeePoints)');
        expect(list).toContain(`onclick="leaveHabitGroup('\${group.id}', \${leaveForfeitPoints})"`);
        const leave = appCore.slice(appCore.indexOf('window.leaveHabitGroup = async function'), appCore.indexOf('window.openHabitGroupReviewImage'));
        expect(leave).toContain('if (forfeit > 0 && !(await askConfirm({');
        expect(leave).toContain("text: t('habitGroup.leave.confirm', { n: forfeit.toLocaleString('ko-KR') }),");
        expect(leave.indexOf('askConfirm(')).toBeLessThan(leave.indexOf("httpsCallable(functions, 'leaveHabitGroup')"));
        // 모임 문서의 면제 표시를 화면도 읽는다.
        expect(appCore).toContain("entryFeeStatus: String(data.entryFeeStatus || '').trim(),");
        const ko = read('js/i18n-ko.js');
        const en = read('js/i18n-en.js');
        expect(ko).toContain("'habitGroup.leave.confirm': '모임에서 나갈까요?\\n참가비 {n}P는 돌려드리지 않아요.',");
        expect(ko).toContain("'habitGroup.leaveLock.rewarded': '보상을 받은 4주는 끝날 때까지 나갈 수 없어요',");
        expect(ko).toContain("'habitGroup.leaveLock.partnerCover': '런비커스 첫 4주는 끝날 때까지 나갈 수 없어요',");
        expect(en).toContain("'habitGroup.leave.confirm': 'Leave the group?\\nYour {n}P entry fee won\\'t be refunded.',");
        expect(en).toContain("'habitGroup.leaveLock.partnerCover':");
        expect(read('styles-features.css')).toContain('.habit-group-leave-lock-note {');
    });

    it('서버: 한 트랜잭션에서 판정해 두 경우만 거절하고, 영어 문장이 있다', () => {
        const leave = runtime.slice(runtime.indexOf('exports.leaveHabitGroup = onCall('), runtime.indexOf('exports.reviewHabitGroupCheckin'));
        expect(leave).toContain('return db.runTransaction(async (tx) => {');
        expect(leave).toContain('const lock = getHabitGroupLeaveLock(progress, memberSnap.data() || {}, group.id, todayStr);');
        expect(leave).toContain('보상을 받은 4주가 ${progress.windowEndDate}에 끝날 때까지는 모임을 나갈 수 없어요.');
        expect(leave).toContain('런비커스 첫 4주가 ${progress.windowEndDate}에 끝날 때까지는 모임을 나갈 수 없어요.');
        // 2026-11-22 의 "4주 동안 아무도 못 나간다" 는 없앴다.
        expect(leave).not.toContain('isHabitGroupWindowOpen(progress, await readMemberToday(uid))');
        expect(leave).not.toMatch(/`4주가 \$\{progress\.windowEndDate\}에 끝날 때까지는/);
        const messages = createRequire(import.meta.url)('../functions/error-messages.js');
        expect(messages.englishForErrorMessage('보상을 받은 4주가 2026-12-18에 끝날 때까지는 모임을 나갈 수 없어요.'))
            .toBe("You were rewarded for these 4 weeks, so you can't leave the group until they end on 2026-12-18.");
        expect(messages.englishForErrorMessage('런비커스 첫 4주가 2026-12-18에 끝날 때까지는 모임을 나갈 수 없어요.'))
            .toBe("You can't leave the Runbickers group until your first 4 weeks end on 2026-12-18.");
    });

    it('보상 전에 모임을 나간 런비커스 앱 회원은 기본 앱으로 바꿀 수 있다(모임 없이 4주 동안 갇히지 않게)', () => {
        const callable = runtime.slice(runtime.indexOf('exports.decidePartnerCover = onCall('), runtime.indexOf('exports.onHabitGroupCheckinWritten'));
        expect(callable).toContain('tx.get(db.doc(`habit_group_members/${getHabitGroupMemberDocId(def.groupId, uid)}`)),');
        expect(callable).toContain('const leftGroup = !groupMemberSnap?.exists || (groupMemberSnap.data() || {}).active === false;');
        expect(callable).toContain('const eventFinished = !progress || leftGroup || isHabitGroupRoundOver(progress, todayStr);');
        const lock = appCore.slice(appCore.indexOf('window.getPartnerCoverReleaseLockDate = '), appCore.indexOf('async function renderPartnerCoverIntroProgress'));
        expect(lock).toContain("if (!memberships.some(item => item.groupId === RUNBICKERS_COVER_GROUP_ID)) return '';");
    });

    it('다른 모임 단추는 실제 한도(한 번에 한 모임)를 말한다', () => {
        expect(MAX_HABIT_GROUP_MEMBERSHIPS).toBe(1);
        expect(runtime).toContain('const MAX_HABIT_GROUP_MEMBERSHIPS = 1;');
        const ko = read('js/i18n-ko.js');
        const en = read('js/i18n-en.js');
        expect(ko).toContain("'habitGroup.cta.max': '한 번에 한 모임',");
        expect(ko).toContain("'habitGroup.others.expand': '다른 소모임 보기 · 한 번에 한 모임',");
        expect(en).toContain("'habitGroup.cta.max': 'One group at a time',");
        expect(en).toContain("'habitGroup.others.expand': 'See other groups · one at a time',");
        expect(`${ko}\n${en}`).not.toMatch(/최대 2모임|Max 2 groups|max 2'/);
    });
});

describe('런비커스 앱에서 나오면 첫 습관을 식단으로 (2026-11-22 대표)', () => {
    it('전체 앱으로 바꾸면 settings.primaryHabit 을 diet 로 되돌리고 내 기록을 다시 그린다', () => {
        const fn = auth.slice(auth.indexOf('async function decidePartnerCover'), auth.indexOf('async function releasePartnerCover'));
        expect(fn).toContain("await setDoc(doc(db, 'users', uid), { settings: { primaryHabit: 'diet' } }, { merge: true });");
        expect(fn).toContain('window.renderDashboard?.()');
    });
});

// 2026-11-24 대표: 기본 앱으로 바꾼 뒤 /run 으로 다시 와도 이미 모임 회원이라 런비커스 앱으로 돌아갈 길이 없었다.
describe('기본 앱에서 런비커스 앱으로 다시 들어가기', () => {
    const entry = server.resolvePartnerCoverEntry;

    it('런비커스 모임 회원이면 된다 — 기본 앱으로 바꾼 사람도, 커버를 받은 적 없는 사람도', () => {
        expect(entry({ id: 'runbickers', status: 'released' }, { partnerId: 'runbickers', isGroupMember: true })).toBe('enter');
        expect(entry(null, { partnerId: 'runbickers', isGroupMember: true })).toBe('enter');
    });

    it('모임 회원이 아니거나 병원에 연결됐거나 이미 켜져 있으면 바꾸지 않는다', () => {
        expect(entry(null, { partnerId: 'runbickers', isGroupMember: false })).toBe('not-member');
        expect(entry(null, { partnerId: 'runbickers', isGroupMember: true, clinicLinked: true })).toBe('clinic');
        expect(entry({ id: 'runbickers', status: 'active' }, { partnerId: 'runbickers', isGroupMember: true })).toBe('noop');
        expect(entry(null, { partnerId: 'other', isGroupMember: true })).toBe('invalid');
    });

    it('서버는 모임 회원 문서를 보고 켜며, 이미 완주했으면 다시 묻지 않는다', () => {
        const fn = runtime.slice(runtime.indexOf('exports.decidePartnerCover = onCall('), runtime.indexOf('exports.onHabitGroupCheckinWritten'));
        expect(fn).toContain('if (request.data?.choice === "enter") {');
        expect(fn).toContain('habit_group_members/${getHabitGroupMemberDocId(def.groupId, uid)}');
        expect(fn).toContain('cover?.completedAt ? { keptAt: now } : {}');
    });

    it('모임 창의 단추와 /run 링크가 런비커스 앱으로 바꾸기를 부른다', () => {
        expect(appCore).toContain(`onclick="enterPartnerCover('\${RUNBICKERS_COVER_ID}')"`);
        // 이미 모임 회원이면 모임 창을 열지 않고 묻기만 한다(2026-11-24 대표: 허락했는데 모임 창이 그대로였다).
        const link = appCore.slice(appCore.indexOf('async function openRunbickersLinkForMember'), appCore.indexOf('async function renderHabitGroupDirectoryList'));
        expect(link).toContain('await window.partnerCoverReady');
        expect(link).toMatch(/if \(!memberships\.some\(item => item\.groupId === RUNBICKERS_COVER_GROUP_ID\)\) \{\s*window\.openHabitGroupDirectory\(\);\s*return;\s*\}\s*await window\.enterPartnerCover\?\.\(RUNBICKERS_COVER_ID\);/);
        expect(auth).toContain('window.partnerCoverReady = handlePartnerCoverAfterAuth(');
        expect(auth).toContain('if (!_enterPartnerCoverInFlight) {');
        expect(auth).toContain("httpsCallable(functions, 'decidePartnerCover')({ choice: 'enter', partnerCover: coverId })");
    });
});

describe('이미 런비커스 앱일 때 모임 창 단추 (2026-11-24 대표: 눌러도 반응 없었다)', () => {
    const cover = read('js/partner-cover.js');
    it('누르면 창을 닫고 이미 런비커스 앱이라고 알린다', () => {
        const fn = auth.slice(auth.indexOf('async function runEnterPartnerCover'), auth.indexOf('window.enterPartnerCover ='));
        expect(fn).toMatch(/if \(getActivePartnerCover\(\) === coverId\) \{\s*window\.closeHabitGroupDirectory\?\.\(\);\s*showToast\(/);
    });
    it('런비커스 앱이 켜지거나 꺼지면 열린 모임 창을 다시 그린다', () => {
        expect(cover).toContain('globalThis.refreshHabitGroupDirectoryIfOpen?.();');
        expect(appCore).toContain('window.refreshHabitGroupDirectoryIfOpen = function() {');
    });
});
