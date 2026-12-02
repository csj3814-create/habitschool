import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';
import { calcLifestyleScore } from '../js/metabolic-score.js';

const require = createRequire(import.meta.url);
const { calculateServerAwardedPoints } = require('../functions/points-utils.js');
const { buildGalleryPostFromDailyLog } = require('../functions/gallery-posts.js');
const { summarizeCoachingLogs } = require('../functions/monthly-coaching.js')._test;

// 2026-12-02: 마음 공유를 끈 회원(shareSettings.hideMind)의 감사 일기는 기록 문서에 빈 글로 저장되고
// 원문은 소유자만 읽는 daily_logs/{id}/private/mind 에만 있다. 서버는 기록 문서의 글만 봐서
// 그날 명상을 하지 않았으면 마음 10P 를 주지 않았다. 앱은 원문으로 계산해 "10P 획득" 이라고 보여 줬다.
// 9월 이후 그런 날 2건. 앱이 맨 위 칸 gratitudeWritten 으로 '썼다' 는 것만 알려 준다.

const APP = readRepoFile('js/app-core.js');
const RUNTIME = readRepoFile('functions/runtime.js');

const hiddenDay = (extra = {}) => ({
    userId: 'u1',
    date: '2026-12-02',
    shareSettings: { hideMind: true },
    sleepAndMind: { gratitude: '', meditationDone: false },
    gratitudeWritten: true,
    ...extra,
});

describe('the server pays the gratitude written with mind sharing off', () => {
    it('gives 10P when the text is kept private', async () => {
        const result = await calculateServerAwardedPoints(hiddenDay());
        expect(result.awardedPoints).toMatchObject({ mindPoints: 10, mind: true });
        expect(result.ledgerUnits.map((unit) => [unit.key, unit.evidenceType])).toEqual([['mind_reflection', 'gratitude']]);
    });

    it('gives nothing when nothing was written', async () => {
        const result = await calculateServerAwardedPoints(hiddenDay({ gratitudeWritten: false }));
        expect(result.awardedPoints.mindPoints).toBe(0);
        const legacy = await calculateServerAwardedPoints(hiddenDay({ gratitudeWritten: undefined }));
        expect(legacy.awardedPoints.mindPoints).toBe(0);
    });

    it('takes only a real true, not a truthy string', async () => {
        const result = await calculateServerAwardedPoints(hiddenDay({ gratitudeWritten: 'yes' }));
        expect(result.awardedPoints.mindPoints).toBe(0);
    });

    it('still counts meditation and gratitude as one 10P slot', async () => {
        const result = await calculateServerAwardedPoints(hiddenDay({
            sleepAndMind: { gratitude: '', meditationDone: true },
        }));
        expect(result.awardedPoints.mindPoints).toBe(10);
    });

    it('re-settles when only the hidden gratitude is added', () => {
        // 사진을 먼저 올린 날 나중에 감사 일기만 더하면 sleepAndMind 는 그대로다(gratitude 는 빈 글).
        // 정산 지문이 이것을 보지 않으면 awardPoints 가 '바뀐 것 없음' 으로 건너뛴다.
        const body = RUNTIME.split('function getDailyRewardEvidenceFingerprint(log = {}) {')[1].split('\n}\n')[0];
        // eslint-disable-next-line no-new-func
        const fingerprint = new Function('log', body);
        const before = hiddenDay({ gratitudeWritten: false });
        expect(fingerprint(before)).not.toBe(fingerprint(hiddenDay()));
        expect(fingerprint(hiddenDay())).toBe(fingerprint({ ...hiddenDay(), timestamp: 'later' }));
    });
});

describe('the app says whether a gratitude was written, never what', () => {
    const SAVE = APP.split("const gratitudeText = sanitizeText(document.getElementById('gratitude-journal').value, 500);")[1]
        .split('offlineOutboxMediaItems = collectOfflineOutboxMediaItems(saveData, backgroundJobs);')[0];

    it('writes the flag from the text on every save', () => {
        expect(SAVE).toContain(": !!(gratitudeText || '').trim();");
        const saveData = SAVE.split('const saveData = sanitize({')[1].split('});')[0];
        expect(saveData).toContain('gratitudeWritten,');
    });

    it('recounts with the flag of this save, not the one left from the last save', () => {
        // provisionalLogData 는 ...oldData 를 편다. 표시를 다시 정하지 않으면 이미 받은 감사 일기를 지우고
        // 수면 사진을 더한 저장에서 앱만 "10P 획득" 이라고 했다(서버는 0P) — 2026-12-02 검토에서 재현.
        const provisional = SAVE.split('const provisionalLogData = {')[1].split('};')[0];
        expect(provisional).toContain('...oldData,');
        expect(provisional.indexOf('gratitudeWritten')).toBeGreaterThan(provisional.indexOf('...oldData,'));
    });

    it('does not wipe a hidden journal it could not read', () => {
        // 원문(private/mind)을 못 읽으면 칸이 비어 보인다. 그대로 저장하면 하나뿐인 원문이 빈 글로 덮였다.
        const LOAD = APP.split('async function loadDataForSelectedDate(dateStr) {')[1].split('\n}\n')[0];
        const hydrate = LOAD.split('let ownerGratitude = data.sleepAndMind.gratitude ||')[1].split('setGratitudeJournalValue(ownerGratitude')[0];
        expect(hydrate).not.toContain('catch (_) {}');
        expect(hydrate).toContain('hiddenGratitudeUnreadDocId = docId;');
        expect(hydrate).toContain("console.warn('[감사일기] 숨긴 감사 일기 불러오기 실패:'");
        expect(SAVE).toContain("const keepUnreadHiddenGratitude = hiddenGratitudeUnreadDocId === docId && !(gratitudeText || '').trim();");
        expect(SAVE).toContain('? oldData.gratitudeWritten === true');
        const privateWrite = SAVE.split('if (keepUnreadHiddenGratitude) {')[1];
        expect(privateWrite.indexOf('} else setDoc(')).toBeGreaterThan(-1);
        expect(privateWrite.indexOf('} else setDoc(')).toBeLessThan(privateWrite.indexOf('doc(db, "daily_logs", docId, "private", "mind"),'));
    });

    it('keeps the text off the record when mind sharing is off', () => {
        // 원문은 지금처럼 private/mind 에만 — 관리자도 못 읽는 자리다.
        expect(APP).toContain("const publicGratitude = shareSettings.hideMind ? '' : gratitudeText;");
        expect(APP).toContain('gratitude: publicGratitude');
        expect(APP).toContain('doc(db, "daily_logs", docId, "private", "mind"),');
    });

    it('counts it the same way when the app recounts points itself', () => {
        // 사진이 뒤늦게 올라가면 앱이 기록 문서 모양(빈 글)으로 다시 센다(applyBackgroundMediaPatch).
        const calc = APP.split('function calculateAwardedPointsFromLogData(')[1].split('\n}\n')[0];
        expect(calc).toContain("logData.gratitudeWritten === true");
    });

    it('counts it in the 4-week report', () => {
        expect(APP).toContain('if (log.sleepAndMind?.gratitude || log.gratitudeWritten === true) gratitudeCount++;');
    });
});

describe('other counts of mind days see it too', () => {
    it('the health score counts the day', () => {
        const withFlag = calcLifestyleScore([hiddenDay()]);
        const without = calcLifestyleScore([hiddenDay({ gratitudeWritten: false })]);
        expect(withFlag.mind).toBeGreaterThan(without.mind);
    });

    it('the monthly coaching letter counts the day', () => {
        const logs = [
            { ...hiddenDay({ date: '2026-11-22' }), awardedPoints: { mindPoints: 10 } },
            { ...hiddenDay({ date: '2026-11-21', gratitudeWritten: false }), awardedPoints: { dietPoints: 10 } },
        ];
        const summary = summarizeCoachingLogs(logs, { todayStr: '2026-11-23' });
        expect(summary.weekly.reduce((sum, week) => sum + week.mindDays, 0)).toBe(1);
    });
});

describe('the flag does not leak into the gallery', () => {
    it('projects neither the flag nor the mind points of a hidden day', () => {
        const post = buildGalleryPostFromDailyLog({
            logId: 'u1_2026-12-02',
            dailyLog: {
                ...hiddenDay(),
                userName: '해빛',
                awardedPoints: { mindPoints: 10, mind: true },
                shareSettings: { hideMind: true, hidePoints: false },
                diet: { breakfastUrl: `https://firebasestorage.googleapis.com/v0/b/habitschool.appspot.com/o/${encodeURIComponent('diet_images/u1/breakfast.jpg')}?alt=media&token=test` },
            },
            updatedAt: 'server-time',
        });
        expect(post?.diet?.breakfastUrl).toBeTruthy();
        expect(post).not.toHaveProperty('gratitudeWritten');
        expect(post).not.toHaveProperty('sleepAndMind');
        expect(post?.awardedPoints?.mindPoints || 0).toBe(0);
    });
});
