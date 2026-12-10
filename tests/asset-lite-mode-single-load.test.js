import { describe, expect, it, vi } from 'vitest';
import { readAppSource } from './source-helpers.js';

// 2026-12-10: 플레이 앱(/app)은 블록체인 모듈을 싣지 않아 온체인 값이 늘 빈값이다. 자산 화면이
// 그것을 "늦는 중" 으로 읽고 2초마다 전체를 다시 불러, 한 번 열 때마다 네 번 돌았다.
// 화면 코드를 떼어 실제로 돌려 재시도 예약이 생기는지 센다. 웹(/)의 재시도는 그대로여야 한다.

const source = readAppSource();
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const quietConsole = { info() {}, warn() {}, error() {} };

function slice(startMarker, endMarker) {
    const start = source.indexOf(startMarker);
    const end = source.indexOf(endMarker, start);
    expect(start, startMarker).toBeGreaterThanOrEqual(0);
    expect(end, endMarker).toBeGreaterThan(start);
    return source.slice(start, end);
}

function createRefreshHarness(isLite) {
    const schedule = vi.fn();
    const fetchTokenStats = vi.fn(async () => null);
    const window = { fetchOnchainBalance: vi.fn(async () => null), _blockchainLoaded: false };
    const api = Function(
        '_playModeNoBlockchain', 'scheduleAssetRetry', 'fetchTokenStats', 'window',
        'withAsyncTimeout', 'getFiniteAssetNumber', 'markAssetHbtBalanceDelayed', 'console',
        `
        const ASSET_ONCHAIN_TIMEOUT_MS = 6000;
        let _assetTokenStatsPromise = null;
        ${slice('function refreshAssetTokenStats(', 'function ensureAssetInformationArchitecture(')}
        return { refreshAssetTokenStats, refreshAssetOnchainBalance };
        `
    )(isLite, schedule, fetchTokenStats, window, (task) => task, () => null, () => {}, quietConsole);
    return { api, schedule, fetchTokenStats, window };
}

// updateAssetDisplay 안의 잔액 조각
async function runInlineBalance(isLite) {
    const schedule = vi.fn();
    const window = { fetchOnchainBalance: vi.fn(async () => null), _blockchainLoaded: false };
    Function(
        '_playModeNoBlockchain', 'scheduleAssetRetry', 'window', 'withAsyncTimeout',
        'markAssetHbtBalanceDelayed', 'user', 'ASSET_ONCHAIN_TIMEOUT_MS', 'document', 'console',
        slice('// 온체인 잔액으로 메인 HBT 표시 업데이트', '// ========== 반감기 상태 UI 업데이트')
    )(isLite, schedule, window, (task) => task, () => {}, { uid: 'user-1' }, 6000, { getElementById: () => null }, quietConsole);
    await new Promise((resolve) => setTimeout(resolve, 0));
    return { schedule, window };
}

// updateAssetDisplay 안의 HBT 거래 기록 조각
async function runHbtHistory({ isLite, transfers = [], managerReady = false, firestoreDeferred = false }) {
    const schedule = vi.fn();
    const deferred = await new AsyncFunction(
        '_playModeNoBlockchain', 'scheduleAssetRetry', '_p_onchainHbtHistory', 'isBlockchainManagerReady',
        'hbtHistoryDeferred', 'appendOnchainHbtHistoryItems', 'user', 'console',
        `
        const hbtItems = [];
        let hbtOnchainHistoryDeferred = false;
        ${slice('if (hbtItems.length === 0 || hbtHistoryDeferred) {', 'hbtItems.sort(')}
        return hbtOnchainHistoryDeferred;
        `
    )(isLite, schedule, Promise.resolve(transfers), managerReady, firestoreDeferred, () => 0, { uid: 'user-1' }, quietConsole);
    return { schedule, deferred };
}

function renderHistory(isLite, state) {
    const container = { innerHTML: '' };
    Function(
        '_playModeNoBlockchain', '_assetHistoryState', 'document',
        'ACTIVE_WALLET_CHAIN_KEY', 'renderAssetHistorySection',
        `${slice('function renderAssetHistory() {', 'window.changeAssetHistoryPage = ')} renderAssetHistory();`
    )(isLite, { hbtItems: [], pointItems: [], ...state }, { getElementById: () => container }, 'mainnet', () => '');
    return container.innerHTML;
}

describe('플레이 앱의 자산 화면은 없는 온체인 값을 기다리지 않는다', () => {
    it('토큰 통계와 온체인 잔액을 묻지도, 다시 부르지도 않는다', async () => {
        const { api, schedule, fetchTokenStats, window } = createRefreshHarness(true);
        await expect(api.refreshAssetTokenStats('user-1')).resolves.toBeNull();
        await expect(api.refreshAssetOnchainBalance('user-1')).resolves.toBeNull();
        expect(fetchTokenStats).not.toHaveBeenCalled();
        expect(window.fetchOnchainBalance).not.toHaveBeenCalled();
        expect(schedule).not.toHaveBeenCalled();
    });

    it('화면 갱신 안의 잔액 조각도 예약하지 않는다', async () => {
        const { schedule, window } = await runInlineBalance(true);
        expect(window.fetchOnchainBalance).not.toHaveBeenCalled();
        expect(schedule).not.toHaveBeenCalled();
    });

    it('HBT 거래가 없는 회원도 "확인 중" 이 아니라 끝난 상태가 된다', async () => {
        const { schedule, deferred } = await runHbtHistory({ isLite: true });
        expect(deferred).toBe(false);
        expect(schedule).not.toHaveBeenCalled();
    });

    it('기록이 하나도 없는 새 회원에게 HBT 변환 단추나 HBT 문구를 내지 않는다', () => {
        const html = renderHistory(true, { hbtDeferred: false, pointDeferred: false });
        expect(html).toContain('아직 거래 기록이 없습니다');
        expect(html).toContain('기록을 남기면 포인트 적립 내역이 여기에 쌓여요');
        expect(html).not.toContain('HBT');
        expect(html).not.toContain('<button');
    });

    it('기록 조회가 정말 늦으면 앱에서도 다시 확인 단추를 낸다', () => {
        const html = renderHistory(true, { hbtDeferred: false, pointDeferred: true });
        expect(html).toContain('거래 기록을 다시 확인하고 있어요');
        expect(html).toContain('updateAssetDisplay?.(true)');
    });
});

describe('웹의 재시도는 그대로다', () => {
    it('토큰 통계와 잔액이 비면 다시 부른다', async () => {
        const { api, schedule } = createRefreshHarness(false);
        await api.refreshAssetTokenStats('user-1');
        await api.refreshAssetOnchainBalance('user-1');
        expect(schedule.mock.calls).toEqual([
            ['user-1', 'token-stats-empty'],
            ['user-1', 'onchain-empty'],
        ]);
    });

    it('화면 갱신 안의 잔액 조각도 비면 다시 부른다', async () => {
        const { schedule } = await runInlineBalance(false);
        expect(schedule).toHaveBeenCalledWith('user-1', 'onchain-empty');
    });

    it('블록체인 모듈이 아직이거나 조회가 늦으면 다시 부르고, 준비된 뒤의 빈 목록은 끝으로 본다', async () => {
        expect((await runHbtHistory({ isLite: false })).schedule)
            .toHaveBeenCalledWith('user-1', 'hbt-transfer-history-timeout');
        expect((await runHbtHistory({ isLite: false, transfers: null, managerReady: true })).schedule)
            .toHaveBeenCalledTimes(1);
        const ready = await runHbtHistory({ isLite: false, managerReady: true });
        expect(ready.deferred).toBe(false);
        expect(ready.schedule).not.toHaveBeenCalled();
    });

    it('기록이 없는 회원에게는 변환 단추를 그대로 낸다', () => {
        const html = renderHistory(false, { hbtDeferred: false, pointDeferred: false });
        expect(html).toContain('첫 HBT 변환하기 →');
        expect(html).toContain('HBT 거래와 포인트 적립 내역을 박스별로 볼 수 있어요');
    });
});
