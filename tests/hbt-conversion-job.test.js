import { describe, expect, it } from 'vitest';
import {
    HBT_CONVERSION_JOB_MAX_AGE_MS,
    HBT_CONVERSION_JOB_STORAGE_KEY,
    clearPendingConversionJob,
    describeConversionBand,
    readPendingConversionJob,
    savePendingConversionJob
} from '../js/hbt-conversion-job.js';
import { readFunctionsSource, readRepoFile } from './source-helpers.js';

// HBT 전환을 뒤에서 돌린다 (2026-12-12 대표 제보: 전환이 150초 걸리는 동안 화면을 떠날 수 없었다).
const memoryStorage = () => {
    const map = new Map();
    return {
        getItem: (key) => (map.has(key) ? map.get(key) : null),
        setItem: (key, value) => map.set(key, String(value)),
        removeItem: (key) => map.delete(key)
    };
};
const NOW = 1_800_000_000_000;
const JOB = { uid: 'user1', attemptId: 'mint_user1_abc_def123', pointAmount: 500, startedAt: NOW };

describe('진행 중인 전환 기록', () => {
    it('적어 둔 전환을 같은 회원이 다시 열면 읽는다', () => {
        const storage = memoryStorage();
        savePendingConversionJob(storage, JOB);
        expect(readPendingConversionJob(storage, 'user1', NOW + 60_000)).toEqual(JOB);
    });

    it('다른 회원 것·오래된 것·깨진 것은 없는 것으로 본다', () => {
        const storage = memoryStorage();
        savePendingConversionJob(storage, JOB);
        expect(readPendingConversionJob(storage, 'user2', NOW)).toBeNull();
        expect(readPendingConversionJob(storage, 'user1', NOW + HBT_CONVERSION_JOB_MAX_AGE_MS + 1)).toBeNull();
        storage.setItem(HBT_CONVERSION_JOB_STORAGE_KEY, '{broken');
        expect(readPendingConversionJob(storage, 'user1', NOW)).toBeNull();
        storage.setItem(HBT_CONVERSION_JOB_STORAGE_KEY, JSON.stringify({ ...JOB, pointAmount: -100 }));
        expect(readPendingConversionJob(storage, 'user1', NOW)).toBeNull();
    });

    it('끝나면 지운다', () => {
        const storage = memoryStorage();
        savePendingConversionJob(storage, JOB);
        clearPendingConversionJob(storage);
        expect(readPendingConversionJob(storage, 'user1', NOW)).toBeNull();
    });

    it('저장소가 없어도 멈추지 않는다', () => {
        expect(() => savePendingConversionJob(null, JOB)).not.toThrow();
        expect(readPendingConversionJob(undefined, 'user1', NOW)).toBeNull();
    });
});

describe('자산 탭 위 띠 문장', () => {
    const tr = (key, params = {}) => `${key}${JSON.stringify(params)}`;

    it('진행 중에는 지난 초를 센다', () => {
        expect(describeConversionBand({ phase: 'running', pointAmount: 500, startedAt: NOW }, tr, NOW + 42_500))
            .toEqual({ title: 'hbt.job.runningTitle{"points":500}', detail: 'hbt.job.runningDetail{"seconds":42}' });
    });

    it('끝나면 받은 HBT 를 보인다', () => {
        expect(describeConversionBand({ phase: 'done', pointAmount: 500, hbtReceived: 250 }, tr).detail)
            .toBe('hbt.job.doneDetail{"points":500,"hbt":250}');
    });

    it('띠 문구가 두 언어 사전에 모두 있다', () => {
        const ko = readRepoFile('js/i18n-ko.js');
        const en = readRepoFile('js/i18n-en.js');
        for (const key of ['runningTitle', 'runningDetail', 'doneTitle', 'doneDetail', 'unconfirmedTitle', 'unconfirmedDetail']) {
            expect(ko).toContain(`'hbt.job.${key}'`);
            expect(en).toContain(`'hbt.job.${key}'`);
        }
    });
});

describe('전환 흐름', () => {
    const manager = readRepoFile('js/blockchain-manager.js');
    const conversion = manager.slice(
        manager.indexOf('export async function convertPointsToHBT(pointAmount)'),
        manager.indexOf('// 구간 번호 → 알파벳 라벨')
    );

    it('끝나지 않은 전환이 있으면 새 전환을 받지 않는다', () => {
        const guard = conversion.indexOf('const runningJob = readPendingConversionJob(');
        const callable = conversion.indexOf('const result = await mintHBTFunction({ pointAmount, attemptId });');
        expect(guard).toBeGreaterThan(-1);
        expect(callable).toBeGreaterThan(guard);
        expect(conversion.indexOf('savePendingConversionJob(conversionJobStorage(), job);')).toBeLessThan(callable);
    });

    it('응답만 끊기면 실패로 알리지 않고 뒤에서 결과를 찾는다', () => {
        expect(conversion).toContain('watchPendingConversion(job);');
        expect(manager).toContain('export async function resumePendingHbtConversion()');
        expect(readRepoFile('js/auth.js')).toContain('mod.resumePendingHbtConversion?.()');
    });

    it('앱은 서버 제한 시간보다 조금 더 기다린다', () => {
        expect(manager).toContain("httpsCallable(functions, 'mintHBT', { timeout: 190000 })");
        const server = readFunctionsSource();
        expect(server).toContain('const MINT_HBT_TIMEOUT_SECONDS = 180;');
        expect(server).toContain('timeoutSeconds: MINT_HBT_TIMEOUT_SECONDS,');
        expect(server).toContain('if (lockAge < MINT_LOCK_STALE_MS) {');
    });

    it('새 모듈을 서비스 워커가 미리 받아 둔다', () => {
        expect(readRepoFile('sw.js')).toMatch(/'\.\/js\/hbt-conversion-job\.js\?v=\d+'/);
    });
});
