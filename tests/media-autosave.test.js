import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
    applyMediaPatchToLog, applyMediaWriteToLog, buildExerciseMediaItem, buildPhotoRemovalPatch, buildPhotoSavePatch,
    describeMediaAutoSave, hasSavedRecordInTab, listUnsavedRecordFields, mediaAutoSaveKey, mergeExerciseMediaItem, nextUploadRetryDelay, normalizeQueuedMediaEntry, patchSetsMediaUrl, savedMediaUrl
} from '../js/media-autosave.js';
import * as ko from '../js/i18n-ko.js';
import * as en from '../js/i18n-en.js';

const APP = readFileSync('js/app-core.js', 'utf8');
const base = { uid: 'u1', dateStr: '2026-12-30' };
const breakfast = { kind: 'diet', slot: 'breakfast' };

describe('올린 사진 한 장만 쓴다', () => {
    it('식단: 규칙이 요구하는 userId·date 와 그 칸만 담는다', () => {
        expect(buildPhotoSavePatch({ ...base, job: breakfast, url: 'A' })).toEqual({
            userId: 'u1', date: '2026-12-30', diet: { breakfastUrl: 'A', breakfastThumbUrl: null }
        });
    });

    it('감사 일기·체중은 어떤 조각에도 들어가지 않는다', () => {
        const patch = buildPhotoSavePatch({ ...base, job: { kind: 'sleep' }, url: 'S', savedLog: { sleepAndMind: { gratitude: '쓰던 글' } } });
        expect(patch.sleepAndMind).toEqual({ sleepImageUrl: 'S', sleepImageThumbUrl: null });
        expect(patch.metrics).toBeUndefined();
    });

    it('저장된 사진을 다른 사진으로 바꾸면 앞 사진의 분석을 지운다', () => {
        const savedLog = { diet: { breakfastUrl: 'OLD' } };
        expect(buildPhotoSavePatch({ ...base, job: breakfast, url: 'NEW', savedLog }).dietAnalysis).toEqual({ breakfast: null });
        expect(buildPhotoSavePatch({ ...base, job: breakfast, url: 'OLD', savedLog }).dietAnalysis).toBeUndefined();
        expect(buildPhotoSavePatch({ ...base, job: { kind: 'sleep' }, url: 'N', savedLog: { sleepAndMind: { sleepImageUrl: 'O' } } })
            .sleepAndMind.sleepAnalysis).toBeNull();
    });

    it('이름·공개 설정은 그날 문서에 없을 때만 채운다', () => {
        const defaults = { userName: '홍', shareSettings: { hideDiet: true } };
        const patch = buildPhotoSavePatch({ ...base, job: breakfast, url: 'A', savedLog: { userName: '' }, defaults });
        expect(patch.userName).toBeUndefined();
        expect(patch.shareSettings).toEqual({ hideDiet: true });
    });
});

describe('지우기', () => {
    it('사진과 분석을 null 로 적는다(키를 빼면 서버에 남는다)', () => {
        expect(buildPhotoRemovalPatch({ ...base, job: breakfast })).toEqual({
            userId: 'u1', date: '2026-12-30',
            diet: { breakfastUrl: null, breakfastThumbUrl: null }, dietAnalysis: { breakfast: null }
        });
        expect(buildPhotoRemovalPatch({ ...base, job: { kind: 'sleep' } }).sleepAndMind)
            .toEqual({ sleepImageUrl: null, sleepImageThumbUrl: null, sleepAnalysis: null });
    });
});

describe('운동 항목', () => {
    const job = { kind: 'strength', mediaId: 'm1' };
    it('늦게 온 작은 사진이 먼저 저장된 분석·시간을 지우지 않는다', () => {
        const saved = { mediaId: 'm1', videoUrl: 'V', videoThumbUrl: null, aiAnalysis: { a: 1 }, durationMinutes: 20 };
        expect(mergeExerciseMediaItem('strength', saved, buildExerciseMediaItem({ job, url: 'V', thumbUrl: 'T' })))
            .toEqual({ mediaId: 'm1', videoUrl: 'V', videoThumbUrl: 'T', aiAnalysis: { a: 1 }, durationMinutes: 20 });
    });
    it('다른 영상으로 바꾸면 앞 영상의 분석과 작은 사진은 버린다', () => {
        const saved = { mediaId: 'm1', videoUrl: 'V', videoThumbUrl: 'T', aiAnalysis: { a: 1 }, durationMinutes: 20 };
        expect(mergeExerciseMediaItem('strength', saved, buildExerciseMediaItem({ job, url: 'V2' })))
            .toEqual({ mediaId: 'm1', videoUrl: 'V2', videoThumbUrl: null, aiAnalysis: null, durationMinutes: 20 });
    });
    it('저장된 주소를 mediaId 로 찾는다', () => {
        expect(savedMediaUrl({ exercise: { strengthList: [{ mediaId: 'm1', videoUrl: 'V' }] } }, job)).toBe('V');
        expect(savedMediaUrl({}, job)).toBe('');
    });
});

describe('기록에 겹치기와 안내', () => {
    it('다른 칸은 그대로 둔다', () => {
        expect(applyMediaPatchToLog({ diet: { lunchUrl: 'L' }, awardedPoints: { diet: 10 } }, { diet: { breakfastUrl: 'A' } }))
            .toEqual({ diet: { lunchUrl: 'L', breakfastUrl: 'A' }, awardedPoints: { diet: 10 } });
    });
    it('같은 날 같은 칸만 같은 열쇠다', () => {
        expect(mediaAutoSaveKey('2026-12-30', breakfast)).toBe(mediaAutoSaveKey('2026-12-30', { ...breakfast, inputId: 'x' }));
        expect(mediaAutoSaveKey('2026-12-30', breakfast)).not.toBe(mediaAutoSaveKey('2026-12-31', breakfast));
    });
    it('모든 안내 문구가 두 언어에 있다', () => {
        const koText = JSON.stringify(ko); const enText = JSON.stringify(en);
        for (const points of [0, 10]) for (const dateStr of ['2026-12-30', '2026-12-29']) {
            const { key } = describeMediaAutoSave({ count: 2, points, dateStr, todayStr: '2026-12-30' });
            expect(koText).toContain(`"${key}"`);
            expect(enText).toContain(`"${key}"`);
        }
        for (const [, key] of APP.matchAll(/'(mediaAutoSave\.\w+)'/g)) {
            expect(koText).toContain(`"${key}"`);
            expect(enText).toContain(`"${key}"`);
        }
        expect(describeMediaAutoSave({ count: 0 })).toBeNull();
    });
    it('다시 올리기는 세 번까지다', () => {
        expect([0, 1, 2, 3].map(nextUploadRetryDelay)).toEqual([5000, 20000, 60000, null]);
    });
});

describe('app-core 연결', () => {
    it('회원이 고른 자리만 자동 저장을 켠다 — 저장 버튼과 배경 재시도는 스스로 저장한다', () => {
        const calls = [...APP.matchAll(/^\s+beginTrackedPendingUpload\((.*)\);$/gm)].map(([, args]) => args);
        expect(calls.filter((args) => args.includes('autoSaveDateStr'))).toHaveLength(3);
        expect(calls.filter((args) => !args.includes('autoSaveDateStr'))).toHaveLength(3);
    });
    it('X 는 묻지 않고 화면에서만 빼고, 서버에서는 저장하기를 누를 때 지운다', () => {
        const remove = APP.slice(APP.indexOf('window.removeStaticImage = function'), APP.indexOf('// 90° 시계방향 회전'));
        expect(APP).not.toContain('confirmRecordMediaRemoval');
        expect(remove).toContain('takeRecordMediaOffScreen(removal)');
        expect(remove).not.toContain('removeRecordMedia(removal)');
        // 저장 흐름이 쓰기 줄을 잡기 전에 지우기를 먼저 넣는다.
        const save = APP.slice(APP.indexOf('_recordSaveRunning = true;'));
        expect(save.indexOf('commitPendingMediaRemovals()')).toBeGreaterThan(-1);
        expect(save.indexOf('commitPendingMediaRemovals()')).toBeLessThan(save.indexOf('await holdRecordMediaWrites()'));
    });
    it('다른 날로 옮기는 중에 저장을 눌러도 떠난 날의 사진을 지우지 않는다', () => {
        const commit = APP.slice(APP.indexOf('function commitPendingMediaRemovals()'), APP.indexOf('function keepPendingMediaRemovals('));
        const guard = commit.indexOf('if (isDailyLogScreenForOtherDate(getSelectedRecordDateStr())) return;');
        expect(guard).toBeGreaterThan(-1);
        expect(guard).toBeLessThan(commit.indexOf('removeRecordMedia('));
        // 옮긴 날을 읽지 못해도 앞 날의 지우기는 잊는다.
        const load = APP.slice(APP.indexOf("console.error('데이터 로드 오류:', error);"));
        expect(load.slice(0, load.indexOf('} finally {'))).toContain('keepPendingMediaRemovals(`${user.uid}_${selectedDateStr}`);');
    });
    it('사진을 고른 직후 새로고침해도 운동 칸을 그린다', () => {
        const load = APP.slice(APP.indexOf('async function loadDataForSelectedDate('));
        expect(load).toContain("const keepExerciseBlocks = preserveLocalMediaUi && !!document.querySelector('.exercise-block');");
        expect(load).toContain('if (!keepExerciseBlocks && data.exercise) {');
    });
    it('자동 저장은 화면을 다시 불러오지 않는다', () => {
        const block = APP.slice(APP.indexOf('// ── 사진·영상 자동 저장'), APP.indexOf('// ── 저장 버튼과 자동 저장이 같이 쓰는 뒷일'));
        expect(block).not.toContain('loadDataForSelectedDate(');
    });
});

describe('하루를 통째로 든 사본에 그 사이의 저장·지우기를 되풀이한다', () => {
    const cardio = (mediaId) => ({ kind: 'cardio', mediaId });
    const log = { metrics: { weight: '70' }, diet: { breakfastUrl: 'A', lunchUrl: 'L' }, exercise: { cardioList: [{ mediaId: 'a', imageUrl: '1' }], strengthList: [{ mediaId: 's' }] } };

    it('다른 칸·다른 운동은 그대로 둔다', () => {
        const next = applyMediaWriteToLog(log, { job: cardio('b'), item: { mediaId: 'b', imageUrl: '2' } });
        expect(next.exercise.cardioList.map((item) => item.mediaId)).toEqual(['a', 'b']);
        expect(next.exercise.strengthList).toEqual([{ mediaId: 's' }]);
        expect(next.metrics).toEqual({ weight: '70' });
        expect(log.exercise.cardioList).toHaveLength(1);
    });
    it('지운 사진은 빠진다', () => {
        expect(applyMediaWriteToLog(log, { job: cardio('a'), removed: true }).exercise.cardioList).toEqual([]);
        const patch = { diet: { breakfastUrl: null } };
        expect(applyMediaWriteToLog(log, { job: breakfast, removed: true, patch }).diet).toEqual({ breakfastUrl: null, lunchUrl: 'L' });
    });
    it('모르는 시간은 두고, 회원이 비운 시간은 비운다', () => {
        const saved = { mediaId: 'm', imageUrl: 'I', durationMinutes: 30 };
        const build = (durationMinutes) => buildExerciseMediaItem({ job: cardio('m'), url: 'I', durationMinutes });
        expect(mergeExerciseMediaItem('cardio', saved, build(undefined)).durationMinutes).toBe(30);
        expect(mergeExerciseMediaItem('cardio', saved, build(null)).durationMinutes).toBeNull();
        expect(mergeExerciseMediaItem('cardio', null, build(undefined)).durationMinutes).toBeNull();
    });
    it('분석만 담은 조각은 사진 주소를 정하지 않는다', () => {
        expect(patchSetsMediaUrl({ sleepAndMind: { sleepAnalysis: {} } }, { kind: 'sleep' })).toBe(false);
        expect(patchSetsMediaUrl({ sleepAndMind: { sleepImageUrl: null } }, { kind: 'sleep' })).toBe(true);
    });
});

// app-core 의 함수들을 떼어 가짜 localStorage 위에서 돌린다.
function loadQueue() {
    const pick = (name) => {
        const at = APP.indexOf(`\nfunction ${name}(`);
        if (at < 0) throw new Error(`없는 함수: ${name}`);
        return APP.slice(at, APP.indexOf('\n}', at) + 2).replace(/\r/g, '');
    };
    const names = ['cloneJsonPayload', 'readBackgroundMediaPatchEntries', 'writeBackgroundMediaPatchEntries', 'buildBackgroundMediaPatchKey',
        'getQueuedMediaJob', 'getQueuedMediaUrl', 'dropQueuedMediaPatch', 'dropMediaPatchesCoveredBySave', 'queueBackgroundMediaPatchRetry',
        'getRecordMediaSlotKey', 'noteRecordMediaChanged', 'isRecordMediaChangedSince', 'overlayRecordMediaWrites', 'getExerciseListKey',
        'rememberRecordMediaWrite', 'readOfflineOutboxEntries', 'writeOfflineOutboxEntries', 'findOfflineOutboxEntry', 'isOutboxItemForJob',
        'dropOutboxMediaItem', 'applyMediaWriteToOutbox'];
    const store = {};
    const deps = {
        localStorage: { getItem: (key) => store[key] ?? null, setItem: (key, value) => { store[key] = value; } },
        createClientMediaId: () => 'id1', buildPersistableSaveData: (value) => value,
        clearOfflineOutboxFiles: async () => {}, cancelOfflineOutboxRetry: () => {}, scheduleOfflineOutboxFlush: () => {},
        applyMediaPatchToLog, applyMediaWriteToLog, mediaAutoSaveKey, mergeExerciseMediaItem, normalizeQueuedMediaEntry, patchSetsMediaUrl, savedMediaUrl,
        isExerciseMediaKind: (kind) => kind === 'cardio' || kind === 'strength'
    };
    return new Function(...Object.keys(deps), `
        const BACKGROUND_MEDIA_PATCH_STORAGE_KEY='q', BACKGROUND_MEDIA_PATCH_MAX_ENTRIES=40, OFFLINE_OUTBOX_STORAGE_KEY='o', OFFLINE_OUTBOX_MAX_ENTRIES=10;
        const _recordMediaChangedAt=new Map(), _recordMediaWrites=new Map(), _mediaAutoSaveTickets=new Map();
        ${names.map(pick).join('\n')}
        return { ${names.join(', ')}, tickets: _mediaAutoSaveTickets };`)(...Object.values(deps));
}

describe('미뤄 둔 쓰기와 저장 버튼', () => {
    const id = { userId: 'u1', docId: 'u1_2026-12-30' };
    const photo = (url) => buildPhotoSavePatch({ ...base, job: breakfast, url });

    it('저장에 담기지 않은 사진은 버리지 않고, 담긴 사진만 버린다', () => {
        const q = loadQueue();
        q.queueBackgroundMediaPatchRetry({ ...id, job: breakfast, patchBody: photo('A'), committedData: null, autoSave: true });
        q.dropMediaPatchesCoveredBySave('u1', id.docId, { diet: {} });
        expect(q.readBackgroundMediaPatchEntries()).toHaveLength(1);
        q.dropMediaPatchesCoveredBySave('u1', id.docId, { diet: { breakfastUrl: 'A' } });
        expect(q.readBackgroundMediaPatchEntries()).toHaveLength(0);
    });
    it('저장이 되살려 적은 사진의 지우기는 남긴다', () => {
        const q = loadQueue();
        q.queueBackgroundMediaPatchRetry({ ...id, job: breakfast, patchBody: buildPhotoRemovalPatch({ ...base, job: breakfast }), committedData: null });
        q.dropMediaPatchesCoveredBySave('u1', id.docId, { diet: { breakfastUrl: 'A' } });
        expect(q.readBackgroundMediaPatchEntries()).toHaveLength(1);
    });
    it('분석이 앞의 사진 쓰기를 밀어내지 않고, 지우기는 밀어낸다', () => {
        const q = loadQueue();
        const sleep = { kind: 'sleep' };
        q.queueBackgroundMediaPatchRetry({ ...id, job: sleep, patchBody: buildPhotoSavePatch({ ...base, job: sleep, url: 'S' }), committedData: null, autoSave: true });
        q.queueBackgroundMediaPatchRetry({ ...id, job: sleep, patchBody: { ...base, sleepAndMind: { sleepAnalysis: { ok: 1 } } }, committedData: null });
        expect(q.readBackgroundMediaPatchEntries()[0]).toMatchObject({ autoSave: true, patchBody: { sleepAndMind: { sleepImageUrl: 'S', sleepAnalysis: { ok: 1 } } } });
        q.queueBackgroundMediaPatchRetry({ ...id, job: sleep, patchBody: buildPhotoRemovalPatch({ ...base, job: sleep }), committedData: null });
        expect(q.readBackgroundMediaPatchEntries()[0]).toMatchObject({ autoSave: false, patchBody: { sleepAndMind: { sleepImageUrl: null } } });
    });
    it('앱을 다시 열어도 못 보낸 사진은 보이고 지운 사진은 보이지 않는다', () => {
        const q = loadQueue();
        const run = { kind: 'cardio', mediaId: 'a' };
        q.queueBackgroundMediaPatchRetry({ ...id, job: breakfast, patchBody: photo('A'), committedData: null });
        q.queueBackgroundMediaPatchRetry({ ...id, job: run, patchBody: base, committedData: null, exerciseOp: { type: 'cardio', removedMediaId: 'a' } });
        const shown = q.overlayRecordMediaWrites('u1', id.docId, { exercise: { cardioList: [{ mediaId: 'a' }, { mediaId: 'b' }] } });
        expect(shown.diet.breakfastUrl).toBe('A');
        expect(shown.exercise.cardioList).toEqual([{ mediaId: 'b' }]);
        expect(loadQueue().overlayRecordMediaWrites('u1', id.docId, null)).toBeNull();
    });
    it('저장에 담긴 사진은 자동 저장이 다시 알리지 않는다', () => {
        const q = loadQueue();
        const ticket = { uid: 'u1', docId: id.docId, job: breakfast, url: 'A', state: 'uploading' };
        q.tickets.set('k', ticket);
        q.dropMediaPatchesCoveredBySave('u1', id.docId, { diet: { breakfastUrl: 'A' } });
        expect(ticket.state).toBe('saved');
    });
});

describe('오프라인 보관함', () => {
    const docId = 'u1_2026-12-30';
    const entry = (extra) => ({ id: 'e', userId: 'u1', docId, updatedAt: 5, saveData: { diet: { breakfastUrl: 'A' }, sleepAndMind: { sleepImageUrl: null } }, ...extra });

    it('나중에 저장·삭제한 사진이 보관한 기록에도 반영된다', () => {
        const q = loadQueue();
        q.writeOfflineOutboxEntries([entry({ mediaItems: [{ kind: 'sleep', slot: '', blobId: 'b' }] })]);
        q.rememberRecordMediaWrite('u1', docId, { kind: 'sleep' }, { patchBody: { sleepAndMind: { sleepImageUrl: 'S' } } });
        q.rememberRecordMediaWrite('u1', docId, breakfast, { patchBody: buildPhotoRemovalPatch({ ...base, job: breakfast }), removed: true });
        const [kept] = q.readOfflineOutboxEntries();
        expect(kept).toMatchObject({ updatedAt: 5, mediaItems: [], saveData: { diet: { breakfastUrl: null }, sleepAndMind: { sleepImageUrl: 'S' } } });
    });
    it('이미 서버에 저장된 기록의 예비는 맡긴 사진이 다 저장되면 치운다', () => {
        const q = loadQueue();
        q.writeOfflineOutboxEntries([entry({ savedOnServer: true, mediaItems: [{ kind: 'sleep', slot: '', blobId: 'b' }] })]);
        q.rememberRecordMediaWrite('u1', docId, { kind: 'sleep' }, { patchBody: { sleepAndMind: { sleepImageUrl: 'S' } } });
        expect(q.readOfflineOutboxEntries()).toEqual([]);
    });
});

describe('보관함에 맡긴 사진을 잃지 않는다', () => {
    const docId = 'u1_2026-12-30';
    it('분석만 저장했으면 사진은 보관함에 남긴다', () => {
        const q = loadQueue();
        q.writeOfflineOutboxEntries([{ id: 'e', userId: 'u1', docId, savedOnServer: true, saveData: {}, mediaItems: [{ kind: 'sleep', slot: '', blobId: 'b' }] }]);
        q.rememberRecordMediaWrite('u1', docId, { kind: 'sleep' }, { patchBody: { sleepAndMind: { sleepAnalysis: { ok: 1 } } } });
        expect(q.readOfflineOutboxEntries()[0].mediaItems).toHaveLength(1);
    });
    it('같은 사진을 다시 올리는 것을 바꾼 것으로 적지 않는다', () => {
        expect(APP.split('function openMediaAutoSave(')[1].split('\nfunction ')[0]).toContain('if (!retried) noteRecordMediaChanged(docId, job);');
    });
});

describe('예전 앱이 남긴 미뤄 둔 쓰기', () => {
    const old = (extra) => ({ id: 'i', key: 'k', userId: 'u1', docId: 'u1_2026-12-30', updatedAt: 3, committedData: { a: 1 }, ...extra });
    it('자기 칸만 남긴다', () => {
        expect(normalizeQueuedMediaEntry(old({ kind: 'diet', target: 'lunch', patchBody: { diet: { breakfastUrl: 'B', lunchUrl: 'L' } } })))
            .toMatchObject({ committedData: null, patchBody: { userId: 'u1', date: '2026-12-30', diet: { lunchUrl: 'L' } } });
        const run = normalizeQueuedMediaEntry(old({ kind: 'cardio', target: 'a', patchBody: { exercise: { cardioList: [{ mediaId: 'a', imageUrl: '1' }, { mediaId: 'b' }] } } }));
        expect(run.patchBody).toEqual({ userId: 'u1', date: '2026-12-30' });
        expect(run.exerciseOp).toEqual({ type: 'cardio', incomingItem: { mediaId: 'a', imageUrl: '1' } });
        const empty = normalizeQueuedMediaEntry(old({ kind: 'cardio', target: 'a', patchBody: { exercise: { cardioList: [{ mediaId: 'a', imageUrl: '1', durationMinutes: null }] } } }));
        expect(mergeExerciseMediaItem('cardio', { mediaId: 'a', imageUrl: '1', durationMinutes: 30 }, empty.exerciseOp.incomingItem).durationMinutes).toBe(30);
        expect(normalizeQueuedMediaEntry(old({ kind: 'cardio', target: 'x', patchBody: { exercise: { cardioList: [] } } }))).toBeNull();
    });
    it('지금 앱이 남긴 것은 그대로 둔다', () => {
        const entry = old({ queuedAt: 4, kind: 'diet', target: 'lunch', patchBody: { diet: { lunchUrl: null } } });
        expect(normalizeQueuedMediaEntry(entry)).toBe(entry);
    });
});

describe('저장 버튼이 쓰는 동안 끼어들지 않는다', () => {
    const save = APP.slice(APP.indexOf('const releaseRecordMediaWrites = await holdRecordMediaWrites();'));
    it('읽기 전에 줄을 잡고 finally 에서 푼다', () => {
        expect(save.indexOf('let oldData = getCachedDailyLog(docId)')).toBeGreaterThan(0);
        expect(save).toContain('finally { _recordSaveRunning = false; releaseRecordMediaWrites();');
    });
    it('사진을 지운 빈 운동 칸에 새 번호를 만들지 않는다', () => {
        for (const kind of ['cardio', 'strength']) {
            const at = save.indexOf(`ensureExerciseBlockMediaId(block, '${kind}')`);
            expect(save.slice(at - 120, at)).toContain("if (block.hasAttribute('data-user-removed'))");
        }
    });
    it('자동 저장은 화면을 다시 불러오지 않는다(적던 글이 지워진다)', () => {
        const commit = APP.split('function commitMediaAutoSave(')[1].split('\nfunction ')[0];
        expect(commit).not.toContain('refreshIfUnconfirmed');
    });
});

describe('저장 버튼은 할 일이 남았을 때만 「저장하기」다 (2026-12-30)', () => {
    const log = {
        metrics: { weight: '70.0', glucose: '', bpSystolic: '', bpDiastolic: '' },
        steps: { count: 8000 },
        sleepAndMind: { sleepHours: 7.5, meditationCompletedAt: 'A', meditationDone: true }
    };
    const saved = { metrics: { weight: '70' }, sleepHours: '7.5', stepCount: 8000, meditationCompletedAt: 'A', gratitudeChanged: false, mediaLeft: false };

    it('기록과 같으면 남은 것이 없다. 숫자는 값으로 견준다', () => {
        expect(listUnsavedRecordFields(log, saved)).toEqual([]);
        expect(listUnsavedRecordFields({ awardedPoints: {} }, { metrics: {}, sleepHours: '', stepCount: 0 })).toEqual([]);
    });

    it('운동 시간·분석을 못 넣었으면 다 저장됐다고 하지 않는다', () => {
        expect(listUnsavedRecordFields(log, { ...saved, exerciseDetailLeft: true })).toEqual(['exerciseDetail']);
    });

    it('적었거나 지운 칸을 이름으로 짚는다', () => {
        expect(listUnsavedRecordFields(log, { ...saved, metrics: { weight: '', bpSystolic: '120' } })).toEqual(['weight', 'bloodPressure']);
        expect(listUnsavedRecordFields(log, { ...saved, stepCount: 9000, sleepHours: '6', meditationCompletedAt: 'B', gratitudeChanged: true, mediaLeft: true }))
            .toEqual(['media', 'steps', 'sleepHours', 'meditation', 'gratitude']);
    });

    it('X 만 누르고 저장하지 않은 사진이 있으면 다 저장됐다고 하지 않는다', () => {
        expect(listUnsavedRecordFields(log, { ...saved, mediaRemoved: true })).toEqual(['removedMedia']);
    });

    it('짚는 이름마다 두 언어의 글이 있다', () => {
        const all = ['media', 'removedMedia', 'weight', 'glucose', 'bloodPressure', 'steps', 'sleepHours', 'meditation', 'gratitude'];
        for (const messages of [Object.values(ko)[0], Object.values(en)[0]]) {
            for (const key of [...all.map((name) => `record.saveBar.field.${name}`), 'record.saveBar.save', 'record.saveBar.saving', 'record.saveBar.allSaved', 'record.saveBar.unsaved', 'record.saveBar.savedHelper', 'steps.manual.done', 'steps.manual.donePoints', 'steps.manual.saveFailed']) {
                expect(messages[key], key).toBeTruthy();
            }
        }
    });

    it('아무것도 없는 탭에서는 모두 저장됐다고 하지 않는다', () => {
        for (const tab of ['diet', 'exercise', 'sleep']) expect(hasSavedRecordInTab({ awardedPoints: {} }, tab)).toBe(false);
        expect(hasSavedRecordInTab({ diet: { lunchUrl: null, lunchThumbUrl: null }, metrics: { weight: '' } }, 'diet')).toBe(false);
        expect(hasSavedRecordInTab({ diet: { lunchUrl: 'u' } }, 'diet')).toBe(true);
        expect(hasSavedRecordInTab({ exercise: { cardioList: [], strengthList: [{}] } }, 'exercise')).toBe(true);
        expect(hasSavedRecordInTab({ gratitudeWritten: true }, 'sleep')).toBe(true);
    });

    it('걸음수만 넣었으면 걸음수를 말한다', () => {
        expect(describeMediaAutoSave({ steps: 8500, points: 10 })).toEqual({ key: 'steps.manual.donePoints', params: { count: '8,500', points: 10 } });
        expect(describeMediaAutoSave({ steps: 500 }).key).toBe('steps.manual.done');
        expect(describeMediaAutoSave({ count: 1, steps: 500 }).key).toBe('mediaAutoSave.toast');
    });

    it('걸음수도 사진과 같은 줄에서 쓰고, 읽는 중이던 기록에 겹친다', () => {
        const fn = APP.slice(APP.indexOf('function saveManualStepsNow()'), APP.indexOf('async function handleStepScreenshot'));
        expect(fn).toContain('enqueueRecordMediaWrite(');
        expect(fn).toContain("t('steps.manual.saveFailed')");
        expect(applyMediaWriteToLog({ steps: { count: 1 } }, { job: { kind: 'steps' }, patch: { steps: { count: 9 } } }).steps.count).toBe(9);
        expect(APP).toContain('const { diet, dietAnalysis, sleepAndMind, steps } = patchBody;');
    });

    it('지우는 버튼은 사진·영상마다 X 하나다', () => {
        const block = APP.slice(APP.indexOf('function addExerciseBlock('), APP.indexOf('window.removeExerciseBlock'));
        expect(block.match(/removeExerciseMedia\(event, this\)/g)).toHaveLength(2);
        expect(block).not.toContain('block-remove-btn');
    });
});
