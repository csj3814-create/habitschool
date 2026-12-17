import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { buildSleepSyncRecord, carrySleepHeartRate, parseHealthConnectActivity } from '../js/health-connect-activity.js';
import { buildHealthConnectAutoSavePatch } from '../js/health-connect-autosave.js';
import { buildHealthSleepCardHtml } from '../js/health-cards.js';
import { buildSleepAnalysisText, sleepBasis } from '../js/health-ai-text.js';
import { readRepoFile } from './source-helpers.js';

// 2026-12-17 대표: "수면 중 심박도 넣고 한 번에 확인하자" (Android 1.0.20).
const TODAY = '2026-12-16';
const kst = (day, hour, minute) => Date.UTC(2026, 11, day, hour - 9, minute);
const session = (extra = {}) => ({
    start: kst(15, 23, 10), end: kst(16, 6, 40), asleep: 420, awake: 30, deep: 65, rem: 90, light: 265,
    staged: true, origin: 'com.nothing.smartcenter', hrAvg: 58, hrMin: 49, hrN: 88, ...extra
});
const parse = (...sleep) => parseHealthConnectActivity(
    JSON.stringify({ v: 1, syncedAt: kst(16, 7, 0), sleepOk: true, exerciseOk: false, sleep, exercise: [] }),
    { todayStr: TODAY }
);

describe('자는 동안 심박을 밤 하나로', () => {
    it('평균과 최저를 그날 수면 기록에 남긴다', () => {
        const { sleep } = parse(session());
        expect(sleep).toMatchObject({ hrAvg: 58, hrMin: 49 });
        expect(buildSleepSyncRecord(sleep)).toMatchObject({ hrAvg: 58, hrMin: 49 });
    });

    it('두 조각 밤은 잰 시간만큼 평균 내고, 최저는 둘 중 낮은 쪽', () => {
        const { sleep } = parse(
            session({ end: kst(16, 2, 10), asleep: 170, hrAvg: 60, hrMin: 52, hrN: 30 }),
            session({ start: kst(16, 2, 40), end: kst(16, 7, 40), asleep: 290, hrAvg: 54, hrMin: 47, hrN: 60 })
        );
        expect(sleep).toMatchObject({ hrAvg: 56, hrMin: 47 });
    });

    it('거의 재지 않은 밤은 보여 주지 않는다 (7시간 30분에 1시간)', () => {
        expect(parse(session({ hrN: 12 })).sleep.hrAvg).toBeUndefined();
    });

    it('10분마다 재는 워치(칸이 절반)는 쓴다', () => {
        expect(parse(session({ hrN: 45 })).sleep.hrAvg).toBe(58);
    });

    it('말이 안 되는 값은 심박만 버리고 수면은 그대로', () => {
        [{ hrAvg: 400 }, { hrMin: 70 }, { hrMin: 5 }, { hrN: 9999 }, { hrAvg: '<b>' }, { hrN: undefined }].forEach((bad) => {
            const { sleep } = parse(session(bad));
            expect(sleep.asleepMinutes).toBe(420);
            expect(sleep.hrAvg).toBeUndefined();
        });
    });

    it('심박을 보내지 않는 앱(1.0.19 이하)의 기록 모양은 전과 같다', () => {
        const record = buildSleepSyncRecord(parse(session({ hrAvg: undefined, hrMin: undefined, hrN: undefined })).sleep);
        expect(Object.keys(record)).not.toContain('hrAvg');
        expect(Object.keys(record)).not.toContain('hrMin');
    });
});

describe('다시 읽을 때', () => {
    const withHr = parse(session()).sleep;
    const without = parse(session({ hrAvg: undefined, hrMin: undefined, hrN: undefined })).sleep;
    const patch = (saved, night) => buildHealthConnectAutoSavePatch({
        savedLog: saved ? { sleepAndMind: { sleepHours: saved.sleepHours, sleepSync: buildSleepSyncRecord(saved) } } : {},
        activity: { sleep: night, exercisePermitted: false, syncedAtEpochMillis: 1 }, todayStr: TODAY
    });

    it('심박이 늦게 오면 같은 밤이라도 다시 저장한다', () => {
        expect(patch(without, withHr).patch.sleepAndMind.sleepSync).toMatchObject({ hrAvg: 58, hrMin: 49 });
    });

    it('같은 밤이 심박 없이 오면 저장된 심박을 지키고 다시 쓰지 않는다', () => {
        expect(patch(withHr, without)).toBeNull();
        expect(carrySleepHeartRate(without, buildSleepSyncRecord(withHr))).toMatchObject({ hrAvg: 58, hrMin: 49 });
    });

    it('밤이 달라졌는데 심박이 없으면 지난 심박을 지운다 (저장이 merge 라 null 로)', () => {
        const longer = parse(session({ end: kst(16, 7, 40), asleep: 480, hrAvg: undefined, hrMin: undefined, hrN: undefined })).sleep;
        expect(patch(withHr, longer).patch.sleepAndMind.sleepSync).toMatchObject({ hrAvg: null, hrMin: null });
    });
});

describe('보이는 곳', () => {
    const sync = buildSleepSyncRecord(parse(session()).sleep);

    it('본인 기록 카드에만 보인다', () => {
        const mine = buildHealthSleepCardHtml(sync, { showHeartRate: true });
        expect(mine).toContain('자는 동안 평균 심박');
        expect(mine).toContain('58bpm');
        expect(mine).toContain('49bpm');
        expect(buildHealthSleepCardHtml(sync)).not.toContain('bpm');
        expect(buildHealthSleepCardHtml(sync, { showHeartRate: true, english: true })).not.toMatch(/[가-힣]/);
        expect(buildHealthSleepCardHtml({ ...sync, hrAvg: null, hrMin: null }, { showHeartRate: true })).not.toContain('bpm');
    });

    it('갤러리 글과 AI 분석에는 나가지 않는다', () => {
        const { buildGalleryPostFromDailyLog } = createRequire(import.meta.url)('../functions/gallery-posts.js');
        const post = buildGalleryPostFromDailyLog({
            logId: 'u1_2026-12-16',
            dailyLog: { userId: 'u1', date: TODAY, userName: '회원', sleepAndMind: { sleepHours: sync.sleepHours, sleepSync: sync } },
            updatedAt: 'now'
        });
        expect(post.sleepAndMind.sleepSync.asleepMinutes).toBe(420);
        expect(JSON.stringify(post)).not.toMatch(/hrAvg|hrMin/);
        expect(buildSleepAnalysisText(sync)).not.toMatch(/심박|58/);
        expect(sleepBasis(sync)).toBe(sleepBasis({ ...sync, hrAvg: undefined }));
    });
});

describe('Android 셸', () => {
    const base = 'android/app/src/main/java/com/habitschool/app';
    const MANAGER = readRepoFile(`${base}/health/HealthConnectManager.kt`);

    it('웹과 같은 이름으로 보낸다', () => {
        const codec = readRepoFile(`${base}/health/HealthConnectActivity.kt`);
        ['hrAvg', 'hrMin', 'hrN'].forEach((key) => expect(codec).toContain(`put("${key}"`));
        expect(readRepoFile(`${base}/health/SleepHeartRateCodec.kt`)).toContain('const val BUCKET_MILLIS = 5 * 60_000L');
    });

    it('앱을 열 때는 짧게만 기다리고, 늦으면 심박만 뺀다', () => {
        expect(MANAGER).toContain('withTimeoutOrNull(budgetMillis)');
        expect(MANAGER).toContain('const val LAUNCH_SLEEP_HEART_RATE_BUDGET_MILLIS = 600L');
        expect(readRepoFile(`${base}/HabitschoolLauncherActivity.kt`))
            .toContain('sleepHeartRateBudgetMillis = HealthConnectManager.LAUNCH_SLEEP_HEART_RATE_BUDGET_MILLIS');
    });
});
