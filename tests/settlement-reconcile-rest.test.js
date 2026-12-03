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
    return { value: '', innerText: '', className: '', ...props };
}

function loadReconcile({
    dailyLogResponses = [{ rewardLedgerVersion: 3, awardedPoints: { mind: true, mindPoints: 10 } }],
    userData = { coins: 1234 },
    visibleDate = DATE,
    appEnv = 'staging',
    cachedLog = { userId: 'u1', date: DATE, sleepAndMind: { gratitude: '저장한 글' }, awardedPoints: {} }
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
    const calls = { rest: [], sdkReads: 0, reload: 0, cache: [], info: [], dashboard: 0, profile: [] };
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
        getFirestoreDocViaRest: async ({ path, idToken, projectId }) => {
            calls.rest.push({ path, idToken, projectId });
            if (path.startsWith('users/')) return userData;
            return responses.length ? responses.shift() : null;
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
        loadDataForSelectedDate: async () => { calls.reload += 1; },
        // 2.5초 기다림을 바로 넘긴다.
        setTimeout: (fn) => { fn(); return 0; },
        console: { ...console, info: (...args) => calls.info.push(args.join(' ')) }
    };
    const names = Object.keys(env);
    // eslint-disable-next-line no-new-func
    const reconcile = new Function(...names, `
        ${source}
        return reconcileSettlementAfterSave;
    `)(...names.map((name) => env[name]));
    return { reconcile, calls, elements };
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

    it('로컬(에뮬레이터)에서는 REST 주소가 없어 SDK 로 읽는다', async () => {
        const r = loadReconcile({ appEnv: 'local' });
        await r.reconcile('u1', DOC_ID, DATE);
        expect(r.calls.rest).toHaveLength(0);
        expect(r.calls.sdkReads).toBe(2);
        expect(r.elements['quest-mind'].innerText).toBe('+10P');
    });
});
