// HBT 온체인 거래 내역 — 계약 전송을 한 곳에 모아 두고 새 블록만 이어 읽기 (2026-12-09).
// 예전에는 회원이 화면을 열 때마다 그 지갑으로 최신 블록부터 거꾸로 훑었다(중간값 13.8초, 화면은 4.5초만 기다림).
// 이제 hbt_transfer_index/{체인} 에 계약 전송과 scannedToBlock 을 두고, 다음 호출은 그 다음 블록부터만 읽는다.

import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { readRawRepoFile } from './source-helpers.js';

const require = createRequire(import.meta.url);
const history = require('../functions/hbt-transfer-history.js');
const { ethers } = createRequire(new URL('../functions/package.json', import.meta.url))('ethers');

const WALLET = ethers.getAddress('0x1111111111111111111111111111111111111111');
const OTHER = ethers.getAddress('0x2222222222222222222222222222222222222222');
const THIRD = ethers.getAddress('0x4444444444444444444444444444444444444444');
const STAKING = ethers.getAddress('0x5555555555555555555555555555555555555555');
const HABIT = ethers.getAddress('0x3333333333333333333333333333333333333333');
const ZERO = '0x0000000000000000000000000000000000000000';

const SCAN = {
    habitAddress: HABIT,
    chunkSize: 1000,
    minChunkSize: 250,
    maxChunks: 20,
    logger: { warn() {} },
};
const VIEW = { stakingAddress: STAKING, networkTag: 'bsc', decimals: 8, limit: 50 };

function makeLog({ from, to, value = 150000000n, blockNumber, index = 0, tx }) {
    const iface = history.HBT_TRANSFER_INTERFACE;
    const { data, topics } = iface.encodeEventLog(iface.getEvent('Transfer'), [from, to, value]);
    return { blockNumber, transactionHash: tx, index, topics, data };
}

function makeProvider({ latest, logs, rateLimited = () => false }) {
    const calls = { getLogs: [], getBlock: [] };
    return {
        calls,
        async getBlockNumber() { return latest; },
        async getLogs({ address, topics, fromBlock, toBlock }) {
            calls.getLogs.push({ address, topics, fromBlock, toBlock });
            if (rateLimited({ fromBlock, toBlock })) {
                throw new Error('exceed maximum block range: 500');
            }
            return logs.filter((log) => log.blockNumber >= fromBlock && log.blockNumber <= toBlock);
        },
        async getBlock(blockNumber) {
            calls.getBlock.push(blockNumber);
            return { timestamp: 1_765_000_000 + blockNumber };
        },
    };
}

const MINT = makeLog({ from: ZERO, to: WALLET, blockNumber: 100, tx: '0xaa' });
const SENT = makeLog({ from: WALLET, to: OTHER, blockNumber: 3000, tx: '0xbb' });
const UNRELATED = makeLog({ from: OTHER, to: THIRD, blockNumber: 4000, tx: '0xdd' });
const RECEIVED = makeLog({ from: OTHER, to: WALLET, blockNumber: 4900, tx: '0xcc' });
const STAKED = makeLog({ from: WALLET, to: STAKING, blockNumber: 4950, index: 2, tx: '0xee' });
const LOGS = [MINT, SENT, UNRELATED, RECEIVED];

describe('scanHbtContractTransfers — 계약 전송 읽기', () => {
    it('처음에는 0번 블록까지 거꾸로 훑어 계약 전송을 모두 최신순으로 모은다', async () => {
        const provider = makeProvider({ latest: 5000, logs: LOGS });
        const result = await history.scanHbtContractTransfers(provider, { ...SCAN, minBlock: 0 });

        expect(result.complete).toBe(true);
        expect(result.latestBlock).toBe(5000);
        expect(result.transfers.map((t) => t.txHash)).toEqual(['0xcc', '0xdd', '0xbb', '0xaa']);
        expect(result.transfers[0]).toEqual({
            txHash: '0xcc', logIndex: 0, blockNumber: 4900, from: OTHER, to: WALLET,
            amountRaw: '150000000', timestampMs: (1_765_000_000 + 4900) * 1000,
        });
        expect(Math.min(...provider.calls.getLogs.map((c) => c.fromBlock))).toBe(0);
    });

    it('조각마다 한 번만, 지갑이 아니라 HBT 계약과 Transfer 로만 묻는다', async () => {
        const provider = makeProvider({ latest: 5000, logs: LOGS });
        await history.scanHbtContractTransfers(provider, { ...SCAN, minBlock: 0 });

        // 0~5000 블록, 1000 블록씩 → 6조각(마지막 조각은 0번 블록 하나)
        expect(provider.calls.getLogs).toHaveLength(6);
        provider.calls.getLogs.forEach((c) => {
            expect(c.address).toBe(HABIT);
            expect(c.topics).toEqual([history.HBT_TRANSFER_TOPIC]);
        });
    });

    it('이어 읽을 때는 minBlock 아래로 내려가지 않고 새 전송의 블록 시각만 묻는다', async () => {
        const provider = makeProvider({ latest: 5000, logs: LOGS });
        const result = await history.scanHbtContractTransfers(provider, { ...SCAN, minBlock: 4001 });

        expect(result.complete).toBe(true);
        expect(result.transfers.map((t) => t.txHash)).toEqual(['0xcc']);
        expect(provider.calls.getLogs).toHaveLength(1);
        expect(provider.calls.getLogs[0]).toMatchObject({ fromBlock: 4001, toBlock: 5000 });
        expect(provider.calls.getBlock).toEqual([4900]);
    });

    it('읽을 새 블록이 없으면(minBlock > 최신 블록) getLogs 를 부르지 않는다', async () => {
        const provider = makeProvider({ latest: 5000, logs: LOGS });
        const result = await history.scanHbtContractTransfers(provider, { ...SCAN, minBlock: 5001 });

        expect(result).toEqual({ transfers: [], latestBlock: 5000, complete: true });
        expect(provider.calls.getLogs).toEqual([]);
    });

    it('가장 작은 조각에서도 요청 제한에 걸리면 다 읽지 못했다고 알린다', async () => {
        const provider = makeProvider({ latest: 5000, logs: LOGS, rateLimited: () => true });
        const result = await history.scanHbtContractTransfers(provider, { ...SCAN, minBlock: 0 });

        expect(result.complete).toBe(false);
        expect(result.transfers).toEqual([]);
    });

    it('조각을 줄여서 요청 제한이 풀리면 끝까지 읽는다', async () => {
        const provider = makeProvider({
            latest: 5000,
            logs: LOGS,
            rateLimited: ({ fromBlock, toBlock }) => toBlock - fromBlock + 1 > 500,
        });
        const result = await history.scanHbtContractTransfers(provider, { ...SCAN, minBlock: 0 });

        expect(result.complete).toBe(true);
        expect(result.transfers.map((t) => t.txHash)).toEqual(['0xcc', '0xdd', '0xbb', '0xaa']);
    });

    it('최대 조각 수를 다 쓰면 거기서 멈춘다(아무도 오래 안 열었으면 중간을 건너뛴다)', async () => {
        const provider = makeProvider({ latest: 5000, logs: LOGS });
        const result = await history.scanHbtContractTransfers(provider, { ...SCAN, maxChunks: 2, minBlock: 0 });

        expect(result.complete).toBe(true);
        expect(result.transfers.map((t) => t.txHash)).toEqual(['0xcc', '0xdd']);
        expect(Math.min(...provider.calls.getLogs.map((c) => c.fromBlock))).toBe(3001);
    });

    it('요청 제한이 아닌 오류는 그대로 던져 다른 RPC 로 넘어가게 한다', async () => {
        const provider = makeProvider({ latest: 5000, logs: LOGS });
        provider.getLogs = async () => { throw new Error('connection refused'); };
        await expect(history.scanHbtContractTransfers(provider, SCAN)).rejects.toThrow('connection refused');
    });

    it('RPC 들이 실제로 돌려준 거절 문구를 요청 제한으로 알아본다(2026-12-09 실측)', () => {
        const rpcError = (code, message) => ({ message: 'could not coalesce error', error: { code, message } });
        expect(history.isRpcRateLimitError(rpcError(-32602, 'query exceeds max block range 10000'))).toBe(true);
        expect(history.isRpcRateLimitError(rpcError(-32602, 'eth_getLogs is limited to 0 - 50 blocks range'))).toBe(true);
        expect(history.isRpcRateLimitError(rpcError(-32005, 'limit exceeded'))).toBe(true);
        expect(history.isRpcRateLimitError(new Error('query returned more than 10000 results'))).toBe(true);
        expect(history.isRpcRateLimitError(new Error('connection refused'))).toBe(false);
    });
});

describe('hbtHistoryForWallet — 회원 화면에 보낼 것', () => {
    it('이 지갑이 받거나 보낸 것만, 방향·종류·상대·금액·날짜를 붙여 최신순으로', async () => {
        const provider = makeProvider({ latest: 5000, logs: [...LOGS, STAKED] });
        const { transfers } = await history.scanHbtContractTransfers(provider, { ...SCAN, minBlock: 0 });
        const view = history.hbtHistoryForWallet(transfers, WALLET.toLowerCase(), VIEW);

        expect(view.map((t) => t.txHash)).toEqual(['0xee', '0xcc', '0xbb', '0xaa']);
        expect(view.map((t) => t.direction)).toEqual(['out', 'in', 'out', 'in']);
        expect(view.map((t) => t.kind)).toEqual(['staking', 'external', 'external', 'mint']);
        expect(view[1]).toMatchObject({
            amount: '1.5', amountRaw: '150000000', counterparty: OTHER, network: 'bsc',
            timestampMs: (1_765_000_000 + 4900) * 1000,
        });
        expect(view[1].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('limit 개까지만, 지갑이 없으면 빈 목록', async () => {
        const provider = makeProvider({ latest: 5000, logs: LOGS });
        const { transfers } = await history.scanHbtContractTransfers(provider, { ...SCAN, minBlock: 0 });

        expect(history.hbtHistoryForWallet(transfers, WALLET, { ...VIEW, limit: 1 }).map((t) => t.txHash)).toEqual(['0xcc']);
        expect(history.hbtHistoryForWallet(transfers, '', VIEW)).toEqual([]);
        expect(history.hbtHistoryForWallet(transfers, THIRD, VIEW).map((t) => t.txHash)).toEqual(['0xdd']);
    });
});

describe('모아 둔 값 다루기', () => {
    const stored = (overrides = {}) => ({
        chainKey: 'mainnet',
        scannedToBlock: 4000,
        transfers: [{ txHash: '0xbb', logIndex: 0, blockNumber: 3000, from: WALLET, to: OTHER, amountRaw: '1' }, { nope: true }],
        updatedAtMs: 1_000_000,
        ...overrides,
    });

    it('같은 체인의 것만 쓰고, 깨진 전송은 버린다', () => {
        const index = history.readHbtTransferIndex(stored(), { chainKey: 'mainnet' });
        expect(index.transfers).toHaveLength(1);
        expect(index).toMatchObject({ scannedToBlock: 4000, updatedAtMs: 1_000_000 });
        expect(history.readHbtTransferIndex(stored(), { chainKey: 'testnet' })).toBeNull();
        expect(history.readHbtTransferIndex(null, { chainKey: 'mainnet' })).toBeNull();
        expect(history.readHbtTransferIndex(stored({ scannedToBlock: null }), { chainKey: 'mainnet' }).scannedToBlock).toBeNull();
    });

    it('2분 안에 끝까지 읽은 것만 바로 쓴다', () => {
        const index = { transfers: [], scannedToBlock: 4000, updatedAtMs: 1_000_000 };
        expect(history.isHbtTransferIndexFresh(index, 1_000_000 + 60_000)).toBe(true);
        expect(history.isHbtTransferIndexFresh(index, 1_000_000 + 3 * 60_000)).toBe(false);
        expect(history.isHbtTransferIndexFresh({ ...index, scannedToBlock: null }, 1_000_000 + 1000)).toBe(false);
        expect(history.isHbtTransferIndexFresh(index, 1_000_000 - 1000)).toBe(false);
        expect(history.isHbtTransferIndexFresh(null, 1_000_000)).toBe(false);
    });

    it('저장한 블록의 다음부터 읽고, 저장값이 없으면 처음부터 읽는다', () => {
        expect(history.hbtTransferScanStartBlock(null)).toBe(0);
        expect(history.hbtTransferScanStartBlock({ scannedToBlock: null })).toBe(0);
        expect(history.hbtTransferScanStartBlock({ scannedToBlock: 4000 })).toBe(4001);
    });

    it('합칠 때 같은 거래는 하나로, 최신순으로, 정한 개수까지', () => {
        const t = (txHash, blockNumber, extra = {}) => ({ txHash, logIndex: 0, blockNumber, from: WALLET, to: OTHER, amountRaw: '1', ...extra });
        expect(history.mergeHbtTransfers([t('0xAA', 100), t('0xbb', 3000)], [t('0xaa', 100), t('0xcc', 4900)], 2)
            .map((x) => x.txHash)).toEqual(['0xcc', '0xbb']);
        expect(history.mergeHbtTransfers([t('0xAA', 100, { amountRaw: '1' })], [t('0xaa', 100, { amountRaw: '2' })]))
            .toEqual([t('0xaa', 100, { amountRaw: '2' })]);
        expect(history.HBT_TRANSFER_INDEX_MAX).toBeGreaterThanOrEqual(1000);
    });

    it('끝까지 읽었으면 최신 블록으로, 요청 제한으로 멈췄으면 이전 값 그대로 둔다', () => {
        expect(history.nextHbtScannedToBlock({ previous: 4000, latestBlock: 5000, complete: true })).toBe(5000);
        expect(history.nextHbtScannedToBlock({ previous: null, latestBlock: 5000, complete: true })).toBe(5000);
        expect(history.nextHbtScannedToBlock({ previous: 4000, latestBlock: 5000, complete: false })).toBe(4000);
        expect(history.nextHbtScannedToBlock({ previous: null, latestBlock: 5000, complete: false })).toBeNull();
        // 뒤처진 RPC 가 더 낮은 번호를 줘도 거꾸로 가지 않는다.
        expect(history.nextHbtScannedToBlock({ previous: 5000, latestBlock: 4990, complete: true })).toBe(5000);
        // RPC 가 하나도 없어 최신 블록을 모르면 그대로.
        expect(history.nextHbtScannedToBlock({ previous: 4000, latestBlock: null, complete: true })).toBe(4000);
        expect(history.nextHbtScannedToBlock({ previous: null, latestBlock: null, complete: true })).toBeNull();
    });

    it('같이 읽은 두 호출 중 늦게 끝난 쪽이 먼저 저장된 블록·전송을 지우지 않는다', () => {
        const t = (txHash, blockNumber) => ({ txHash, logIndex: 0, blockNumber, from: WALLET, to: OTHER, amountRaw: '1' });
        const seen = { transfers: [t('0xaa', 100)], scannedToBlock: 4000 };
        // B 가 먼저 5010 까지 읽어 저장했다(5005 에 전송). A 는 5000 까지 읽고 이제 저장한다.
        const current = { transfers: [t('0xbb', 5005), t('0xaa', 100)], scannedToBlock: 5010 };
        const late = history.combineHbtTransferIndex({ seen, current, scan: { transfers: [t('0xcc', 4500)], latestBlock: 5000, complete: true } });
        expect(late.scannedToBlock).toBe(5010);
        expect(late.transfers.map((x) => x.txHash)).toEqual(['0xbb', '0xcc', '0xaa']);

        // 요청 제한으로 멈췄어도 먼저 저장된 블록은 그대로, 찾은 전송은 더한다.
        const partial = history.combineHbtTransferIndex({ seen, current, scan: { transfers: [t('0xdd', 4900)], latestBlock: 5000, complete: false } });
        expect(partial.scannedToBlock).toBe(5010);
        expect(partial.transfers.map((x) => x.txHash)).toEqual(['0xbb', '0xdd', '0xaa']);

        // 아무도 저장하지 않았으면 읽기 전 값과 읽은 값만으로.
        expect(history.combineHbtTransferIndex({ seen: null, current: null, scan: { transfers: [], latestBlock: 5000, complete: true } }))
            .toEqual({ transfers: [], scannedToBlock: 5000 });
        expect(history.combineHbtTransferIndex({ seen: null, current: null, scan: { transfers: [], latestBlock: 5000, complete: false } }).scannedToBlock)
            .toBeNull();
    });

    it('두 번 읽으면 두 번째는 저장한 블록 뒤만 읽고, 앞서 모은 전송은 그대로 남는다', async () => {
        const first = makeProvider({ latest: 4000, logs: [MINT, SENT] });
        const scan1 = await history.scanHbtContractTransfers(first, { ...SCAN, minBlock: history.hbtTransferScanStartBlock(null) });
        const saved = {
            chainKey: 'mainnet',
            scannedToBlock: history.nextHbtScannedToBlock({ previous: null, latestBlock: scan1.latestBlock, complete: scan1.complete }),
            transfers: history.mergeHbtTransfers([], scan1.transfers),
            updatedAtMs: 1_000_000,
        };

        // 3분 뒤 다른 회원이 연다: 새 블록에 이 지갑이 받은 전송 하나
        const index = history.readHbtTransferIndex(saved, { chainKey: 'mainnet' });
        expect(history.isHbtTransferIndexFresh(index, 1_000_000 + 3 * 60_000)).toBe(false);
        const second = makeProvider({ latest: 5000, logs: LOGS });
        const scan2 = await history.scanHbtContractTransfers(second, { ...SCAN, minBlock: history.hbtTransferScanStartBlock(index) });

        expect(second.calls.getLogs).toEqual([expect.objectContaining({ fromBlock: 4001, toBlock: 5000 })]);
        const merged = history.mergeHbtTransfers(index.transfers, scan2.transfers);
        expect(history.hbtHistoryForWallet(merged, WALLET, VIEW).map((t) => t.txHash)).toEqual(['0xcc', '0xbb', '0xaa']);
    });
});

describe('서버 연결', () => {
    const runtime = readRawRepoFile('functions/runtime.js');
    const load = runtime.split('async function loadHbtTransferIndex(')[1]?.split('\nexports.')[0] || '';
    const handler = runtime.split('exports.getHbtTransferHistory = onCall(')[1]?.split('\nexports.')[0] || '';

    it('호출 함수는 모아 둔 전송에서 이 지갑 것만 골라 돌려준다', () => {
        expect(handler).toContain('loadHbtTransferIndex()');
        expect(handler).toMatch(/hbtHistoryForWallet\(indexTransfers, walletAddress, \{[\s\S]*?limit: safeLimit/);
    });

    it('2분 안이면 블록체인을 읽지 않고, 아니면 저장한 블록 다음부터 읽는다', () => {
        expect(load.indexOf('isHbtTransferIndexFresh(')).toBeGreaterThan(-1);
        expect(load.indexOf('isHbtTransferIndexFresh(')).toBeLessThan(load.indexOf('scanHbtContractTransfersWithFallbacks('));
        expect(load).toContain('scanHbtContractTransfersWithFallbacks(hbtTransferScanStartBlock(index))');
        expect(load).toContain('.doc(ACTIVE_CHAIN.key)');
    });

    it('저장은 트랜잭션 안에서 지금 값과 합쳐서 한다', () => {
        expect(load).toMatch(/db\.runTransaction\(async \(tx\) => \{[\s\S]*?tx\.get\(indexRef\)[\s\S]*?combineHbtTransferIndex\(\{ seen: index, current, scan \}\)[\s\S]*?tx\.set\(indexRef/);
    });

    it('읽기가 모두 실패해도 모아 둔 전송이 있으면 그것을 쓴다', () => {
        expect(load).toMatch(/catch \(error\) \{\s*if \(index && index\.transfers\.length\)[\s\S]*?return index\.transfers;/);
    });

    it('메인넷 조각은 내역 RPC 가 받는 1만 블록을 넘지 않고, 한 번에 그 RPC 가 가진 45시간(약 36만 블록)까지만 읽는다', () => {
        const chunk = Number(runtime.match(/const HBT_TRANSFER_SCAN_CHUNK = ACTIVE_CHAIN_KEY === "mainnet" \? (\d+)/)?.[1]);
        const chunks = Number(runtime.match(/const HBT_TRANSFER_MAX_CHUNKS = ACTIVE_CHAIN_KEY === "mainnet" \? (\d+)/)?.[1]);
        expect(chunk).toBeLessThanOrEqual(10000);
        expect(chunk * chunks).toBeLessThanOrEqual(362500);
        expect(chunk * chunks).toBeGreaterThanOrEqual(300000);
        expect(runtime).toMatch(/HISTORY_RPC_URLS = ACTIVE_CHAIN_KEY === "mainnet"\s*\?\s*\[\s*"https:\/\/bsc-rpc\.publicnode\.com"/);
    });

    it('모음 문서는 서버만 읽고 쓴다(클라이언트 규칙 없음 → 기본 거부)', () => {
        const rules = readRawRepoFile('firestore.rules');
        expect(rules).not.toContain(history.HBT_TRANSFER_INDEX_COLLECTION);
        expect(rules).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
    });
});
