import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 2026-12-03 스테이징: 명상 바로 저장 뒤 저장 버튼이 "저장 중..." 으로 오래 멈추고 "연결이 멈췄어요" 가 떴다.
// 저장 뒤 정산 확인(reconcileSettlementAfterSave)이 방금 쓴 문서를 SDK 로 2.5초마다 다시 읽고, 끝나면 그 날
// 기록을 통째로 다시 불러왔다. 같은 문서를 SDK 실시간 연결로 거듭 읽는 것이 SDK 내부 오류가 나는 자리이고,
// 통째로 다시 불러오면 입력 칸을 비운다 — 저장하지 않은 감사 일기가 지워진다.
// 그래서 정산 확인은 REST 로 읽고, 화면은 점수 칸만 고친다.
const app = readRepoFile('js/app-core.js');

const slice = (header, endMarker) => {
    const start = app.indexOf(header);
    expect(start).toBeGreaterThan(-1);
    const end = app.indexOf(endMarker, start + header.length);
    expect(end).toBeGreaterThan(start);
    return app.slice(start, end);
};

const DATE = '2026-12-03';
const DOC_ID = `u1_${DATE}`;
// readRepoFile 이 t('quest.notYet') 을 한국어 값으로 펼친다.
const NOT_YET = '미달성';

function element(props = {}) {
    // 점수 칸이 거쳐 간 글을 모두 남긴다 — 잠깐이라도 틀린 점수를 그렸는지 본다.
    let text = props.innerText ?? '';
    const el = {
        value: '', className: '', history: [],
        get innerText() { return text; },
        set innerText(next) { text = next; el.history.push(next); }
    };
    if (props.value !== undefined) el.value = props.value;
    if (props.className !== undefined) el.className = props.className;
    return el;
}

function loadReconcile({
    dailyLogResponses = [{ rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 10 } }],
    userData = { coins: 1234 },
    visibleDate = DATE,
    appEnv = 'staging',
    cachedLog = { userId: 'u1', date: DATE, sleepAndMind: { gratitude: '저장한 글' }, awardedPoints: {} },
    syncState = { dateStr: DATE, state: 'ok' },
    hiddenGratitudeUnreadDocId = '',
    milestoneCheckOk = () => true
} = {}) {
    const source = slice('const SETTLEMENT_READ_TIMEOUT_MS', '\nfunction reconcileSettlementAfterBackgroundSave(');
    const elements = {
        'selected-date': element({ value: visibleDate }),
        'point-balance': element({ innerText: '1224' }),
        'quest-diet': element({ className: 'quest-check', innerText: NOT_YET }),
        'quest-exercise': element({ className: 'quest-check', innerText: NOT_YET }),
        'quest-mind': element({ className: 'quest-check', innerText: NOT_YET }),
        // 저장하지 않고 적고 있던 감사 일기
        'gratitude-journal': element({ value: '아직 저장 안 한 감사' })
    };
    const calls = { milestoneChecks: [], milestoneRenders: 0, reviewPrompts: [], rest: [], sdkReads: 0, reload: 0, cache: [], info: [], dashboard: 0, profile: [] };
    const responses = [...dailyLogResponses];
    const env = {
        APP_ENV: appEnv,
        app: { options: { projectId: 'habitschool-staging' } },
        auth: { currentUser: { uid: 'u1', getIdToken: async () => 'TOKEN' } },
        db: {},
        doc: (_db, col, id) => `${col}/${id}`,
        getDocFromServer: async (ref) => {
            calls.sdkReads += 1;
            const data = ref.startsWith('users/') ? userData : responses.shift();
            return { exists: () => !!data, data: () => data };
        },
        // 응답 자리에 함수를 두면 그 읽기 도중에 일어나는 일(새 저장 등)을 흉내 낼 수 있다.
        getFirestoreDocViaRest: async ({ path, idToken, projectId }) => {
            calls.rest.push({ path, idToken, projectId });
            if (path.startsWith('users/')) return userData;
            const next = responses.length ? responses.shift() : null;
            return typeof next === 'function' ? next(api) : next;
        },
        withRejectingTimeout: (promise) => promise,
        getCachedDailyLog: () => (cachedLog ? JSON.parse(JSON.stringify(cachedLog)) : null),
        updateDailyLogCache: (docId, data) => calls.cache.push({ docId, data }),
        document: { getElementById: (id) => elements[id] || null },
        getVisibleTabName: () => 'sleep',
        updateRecordFlowGuides: () => {},
        renderDietProgramDashboardSummary: () => {},
        renderDashboard: async () => { calls.dashboard += 1; },
        renderSimpleProfilePanel: async (payload) => { calls.profile.push(payload); },
        onRefreshFailure: () => () => {},
        checkMilestones: async (uid) => { calls.milestoneChecks.push(uid); return milestoneCheckOk(); },
        renderMilestones: async () => { calls.milestoneRenders += 1; return { streak3: { achieved: true } }; },
        promptPlayReviewAfterRecord: async (args) => { calls.reviewPrompts.push(args); return null; },
        isQuietForPlayReview: () => true,
        getRememberedNativeAppSource: () => 'android-shell',
        getRememberedNativeAppVersion: () => '22',
        loadDataForSelectedDate: async () => { calls.reload += 1; },
        // 2.5초 기다림을 바로 넘긴다.
        setTimeout: (fn) => { fn(); return 0; },
        console: { ...console, info: (...args) => calls.info.push(args.join(' ')) },
        _dailyLogSyncState: syncState,
        hiddenGratitudeUnreadDocId
    };
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const reconcile = new Function(...names, `
        ${source}
        return reconcileSettlementAfterSave;
    `)(...names.map((name) => env[name]));
    // 끝에서 이어 도는 확인(다음 저장 몫)까지 다 끝나기를 기다린다.
    const settle = async () => {
        for (let i = 0; i < 20; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    };
    const api = { reconcile, calls, elements, settle };
    return api;
}

describe('저장 뒤 정산 확인', () => {
    it('SDK 가 아니라 REST 로 읽는다 — 방금 쓴 문서를 실시간 연결로 거듭 읽지 않는다', async () => {
        const r = loadReconcile({
            dailyLogResponses: [
                { rewardLedgerVersion: 2, awardedPoints: {} },
                { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 10 } }
            ]
        });
        await r.reconcile('u1', DOC_ID, DATE);
        expect(r.calls.sdkReads).toBe(0);
        expect(r.calls.rest.map((c) => c.path)).toEqual([
            `daily_logs/${DOC_ID}`,
            `daily_logs/${DOC_ID}`,
            'users/u1'
        ]);
        expect(r.calls.rest.every((c) => c.idToken === 'TOKEN' && c.projectId === 'habitschool-staging')).toBe(true);
    });

    it('그 날 기록을 통째로 다시 불러오지 않아 적고 있던 감사 일기가 남는다', async () => {
        const r = loadReconcile();
        await r.reconcile('u1', DOC_ID, DATE);
        expect(r.calls.reload).toBe(0);
        expect(r.elements['gratitude-journal'].value).toBe('아직 저장 안 한 감사');
    });

    it('서버가 확정한 점수를 점수 칸·잔액·기기 안 사본에 옮긴다', async () => {
        const r = loadReconcile();
        await r.reconcile('u1', DOC_ID, DATE);
        expect(r.elements['quest-mind']).toMatchObject({ className: 'quest-check done', innerText: '+10P' });
        expect(r.elements['quest-diet']).toMatchObject({ className: 'quest-check', innerText: NOT_YET });
        expect(r.elements['point-balance'].innerText).toBe(1234);
        expect(r.calls.profile).toEqual([{ coins: 1234 }]);
        // 사본은 점수만 바꾸고 나머지(저장한 감사 일기)는 그대로 둔다.
        expect(r.calls.cache).toEqual([{
            docId: DOC_ID,
            data: {
                userId: 'u1',
                date: DATE,
                sleepAndMind: { gratitude: '저장한 글' },
                awardedPoints: { mind: true, mindPoints: 10 }
            }
        }]);
    });

    it('서버가 점수를 주지 않았으면 낙관적으로 켠 칸을 끈다', async () => {
        const r = loadReconcile({ dailyLogResponses: [{ rewardLedgerVersion: 3, awardedPoints: {} }] });
        r.elements['quest-mind'].className = 'quest-check done';
        r.elements['quest-mind'].innerText = '+10P';
        await r.reconcile('u1', DOC_ID, DATE);
        expect(r.elements['quest-mind']).toMatchObject({ className: 'quest-check', innerText: NOT_YET });
    });

    it('다른 날을 보고 있으면 점수 칸은 건드리지 않는다', async () => {
        const r = loadReconcile({ visibleDate: '2026-12-02' });
        await r.reconcile('u1', DOC_ID, DATE);
        expect(r.elements['quest-mind']).toMatchObject({ className: 'quest-check', innerText: NOT_YET });
        expect(r.calls.cache).toHaveLength(1);
    });

    it('네 번 다 정산 전이면 아무것도 바꾸지 않는다(fail-open)', async () => {
        const pending = { rewardLedgerVersion: 2, awardedPoints: {} };
        const r = loadReconcile({ dailyLogResponses: [pending, pending, pending, pending, pending] });
        await r.reconcile('u1', DOC_ID, DATE);
        expect(r.calls.rest).toHaveLength(4);
        expect(r.calls.cache).toHaveLength(0);
        expect(r.elements['point-balance'].innerText).toBe('1224');
    });

    it('이미 정산된 문서여도 이번 저장의 점수가 보일 때까지 기다린다(버전 3 은 처음부터 3)', async () => {
        const r = loadReconcile({
            dailyLogResponses: [
                // 2.5초: 명상 정산 전 — 문서는 오래전부터 버전 3
                { rewardLedgerVersion: 3, awardedPoints: { diet: true, dietPoints: 10 } },
                // 5초: 정산 끝
                { rewardLedgerVersion: 3, awardedPoints: { diet: true, dietPoints: 10, mind: true, mindPoints: 10 } }
            ]
        });
        await r.reconcile('u1', DOC_ID, DATE, { expected: { mindPoints: 10 } });
        expect(r.calls.rest.filter((c) => c.path.startsWith('daily_logs/'))).toHaveLength(2);
        expect(r.elements['quest-mind'].history).toEqual(['+10P']);
        expect(r.calls.cache.at(-1).data.awardedPoints.mindPoints).toBe(10);
    });

    it('끝까지 기대에 못 미치면 서버 값이 맞다 — 마지막으로 본 정산 값을 그린다', async () => {
        const seen = { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 10 } };
        const r = loadReconcile({ dailyLogResponses: [seen, seen, seen, seen] });
        // 수면 사진이 검증을 통과하지 못해 서버는 20 이 아니라 10 을 준 경우
        await r.reconcile('u1', DOC_ID, DATE, { expected: { mindPoints: 20 } });
        expect(r.calls.rest.filter((c) => c.path.startsWith('daily_logs/'))).toHaveLength(4);
        expect(r.elements['quest-mind'].history).toEqual(['+10P']);
        expect(r.elements['point-balance'].innerText).toBe(1234);
    });

    it('확인이 도는 중에 저장 버튼을 누르면 버리지 않고, 옛 값을 그리지 않고, 새 저장 기준으로 다시 본다', async () => {
        const beforeSave = { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 10 } };
        const afterSave = { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 20 } };
        const r = loadReconcile({
            dailyLogResponses: [
                // 명상 바로 저장의 확인(R1)이 읽는 도중에 회원이 수면 사진과 함께 저장 버튼을 누른다.
                (api) => {
                    api.reconcile('u1', DOC_ID, DATE, { expected: { mindPoints: 20 }, refreshIfUnconfirmed: true });
                    return beforeSave;
                },
                beforeSave, // 새 확인(R2)의 첫 읽기: 저장 버튼 정산 전
                afterSave // 그다음: 정산 끝
            ]
        });
        await r.reconcile('u1', DOC_ID, DATE, { expected: { mindPoints: 10 } });
        await r.settle();
        // 저장 전 점수(+10P)를 한 번도 그리지 않고 서버 확정값(+20P)으로 끝난다.
        expect(r.elements['quest-mind'].history).toEqual(['+20P']);
        expect(r.calls.cache.at(-1).data.awardedPoints.mindPoints).toBe(20);
        expect(r.calls.rest.filter((c) => c.path.startsWith('daily_logs/'))).toHaveLength(3);
    });

    it('저장 버튼 뒤, 서버 확인 없이 그린 화면이었으면 그 날 기록을 다시 불러온다', async () => {
        const stale = loadReconcile({ syncState: { dateStr: DATE, state: 'stale' } });
        await stale.reconcile('u1', DOC_ID, DATE, { refreshIfUnconfirmed: true });
        expect(stale.calls.reload).toBe(1);

        const hiddenUnread = loadReconcile({ hiddenGratitudeUnreadDocId: DOC_ID });
        await hiddenUnread.reconcile('u1', DOC_ID, DATE, { refreshIfUnconfirmed: true });
        expect(hiddenUnread.calls.reload).toBe(1);
    });

    it('서버가 확인한 화면이거나 배경 저장이면 다시 불러오지 않는다', async () => {
        const confirmed = loadReconcile();
        await confirmed.reconcile('u1', DOC_ID, DATE, { refreshIfUnconfirmed: true });
        expect(confirmed.calls.reload).toBe(0);

        // 명상 바로 저장 같은 배경 저장은 화면이 어떻든 입력 칸을 다시 그리지 않는다.
        const background = loadReconcile({ syncState: { dateStr: DATE, state: 'stale' } });
        await background.reconcile('u1', DOC_ID, DATE, { expected: { mindPoints: 10 } });
        expect(background.calls.reload).toBe(0);
        expect(background.elements['gratitude-journal'].value).toBe('아직 저장 안 한 감사');
    });

    // 2026-12-11: 저장 직후에 물으면 포인트가 붙기 전이라 오늘이 빠져, 달성한 날 「받기」가 다음 저장 때야 떴다.
    it('이번 저장의 포인트가 붙은 것을 본 뒤에 마일스톤을 묻는다', async () => {
        const r = loadReconcile({
            dailyLogResponses: [
                (api) => {
                    expect(api.calls.milestoneChecks).toHaveLength(0);
                    return { rewardLedgerVersion: 3, awardedPoints: {} };
                },
                (api) => {
                    expect(api.calls.milestoneChecks).toHaveLength(0);
                    return { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 10 } };
                }
            ]
        });
        await r.reconcile('u1', DOC_ID, DATE, { expected: { mindPoints: 10 } });
        await r.settle();
        expect(r.calls.rest.filter((c) => c.path.startsWith('daily_logs/'))).toHaveLength(2);
        expect(r.calls.milestoneChecks).toEqual(['u1']);
        expect(r.calls.milestoneRenders).toBe(1);
        // 달성한 마일스톤을 그대로 넘겨 평점을 부탁한다(2026-12-16). 대상인지는 play-review.js 가 정한다.
        expect(r.calls.reviewPrompts).toHaveLength(1);
        expect(r.calls.reviewPrompts[0]).toMatchObject({ uid: 'u1', milestones: { streak3: { achieved: true } }, nativeSource: 'android-shell', nativeVersion: '22' });
    });

    it('점수 받은 분야가 그대로면 다시 묻지 않고, 늘면 다시 묻는다', async () => {
        const mindOnly = { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 10 } };
        const mindMore = { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 20 } };
        const withDiet = { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 20, diet: true, dietPoints: 10 } };
        const r = loadReconcile({ dailyLogResponses: [mindOnly, mindMore, withDiet] });
        for (let i = 0; i < 2; i += 1) { await r.reconcile('u1', DOC_ID, DATE); await r.settle(); }
        expect(r.calls.milestoneChecks).toHaveLength(1);
        await r.reconcile('u1', DOC_ID, DATE);
        await r.settle();
        expect(r.calls.milestoneChecks).toHaveLength(2);
    });

    it('마일스톤을 묻지 못했으면 다음 저장에서 다시 묻는다', async () => {
        const settled = { rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 10 } };
        let ok = false;
        const r = loadReconcile({ dailyLogResponses: [settled, settled], milestoneCheckOk: () => ok });
        await r.reconcile('u1', DOC_ID, DATE);
        await r.settle();
        expect(r.calls.milestoneRenders).toBe(0);
        ok = true;
        await r.reconcile('u1', DOC_ID, DATE);
        await r.settle();
        expect(r.calls.milestoneChecks).toHaveLength(2);
        expect(r.calls.milestoneRenders).toBe(1);
    });

    it('정산을 끝내 확인하지 못해도 마일스톤은 한 번 묻는다', async () => {
        const pending = { rewardLedgerVersion: 2, awardedPoints: {} };
        const r = loadReconcile({ dailyLogResponses: [pending, pending, pending, pending] });
        await r.reconcile('u1', DOC_ID, DATE);
        await r.settle();
        expect(r.calls.milestoneChecks).toEqual(['u1']);
    });

    it('로컬(에뮬레이터)에서는 REST 주소가 없어 SDK 로 읽는다', async () => {
        const r = loadReconcile({ appEnv: 'local' });
        await r.reconcile('u1', DOC_ID, DATE);
        expect(r.calls.rest).toHaveLength(0);
        expect(r.calls.sdkReads).toBe(2);
        expect(r.elements['quest-mind'].innerText).toBe('+10P');
    });
});
