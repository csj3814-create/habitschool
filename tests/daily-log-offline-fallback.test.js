import { describe, expect, it } from 'vitest';
import { readAppSource } from './source-helpers.js';

describe('daily log offline fallback', () => {
    it('keeps cached media visible when Firestore daily log reads are delayed', () => {
        const appSource = readAppSource();

        expect(appSource).toContain("const DAILY_LOG_LS_PREFIX = 'hs_daily_log_';");
        expect(appSource).toContain('const DAILY_LOG_SDK_TIMEOUT_MS = 3000;');
        expect(appSource).toContain('function createDeferredDailyLogSnap');
        expect(appSource).toContain('function scheduleDailyLogRetry');
        expect(appSource).toContain('async function _fetchDailyLogViaRest(docId)');
        expect(appSource).toContain("noteFirestoreConnectivityFailure(error, 'loadDataForSelectedDate')");
        expect(appSource).toContain("if (myLogDoc.__deferred)");
        expect(appSource).toContain("console.info('[daily-log] keeping current UI while Firestore reconnects');");
        expect(appSource).toContain('let effectiveLogDoc = myLogDoc;');
        // 보관함과, 아직 못 보낸 자동 저장·지우기까지 겹친 것을 그린다.
        expect(appSource).toContain('mergePendingOutboxEntry(effectiveLogDoc.exists() ? effectiveLogDoc.data() : null, pendingOutboxEntry)');
        expect(appSource).toContain('const savedLog = overlayRecordMediaWrites(user.uid, docId, loadedLog, loadStartedAt);');
        expect(appSource).not.toContain('getDoc(doc(db, "daily_logs", docId)).catch(() => _empty)');
    });

    it('does not mark a daily log save as acknowledged when the Firestore write times out', () => {
        const appSource = readAppSource();

        expect(appSource).toContain('daily_log_primary_save_timeout');
        expect(appSource).toContain('const DAILY_LOG_PRIMARY_SAVE_TIMEOUT_MS = 25000;');
        // 시도마다 상한이 다르다(첫 시도는 멈춤 감지용으로 짧게). 상한을 넘기면
        // 여전히 reject 이고, 여전히 acknowledged 로 치지 않는다 — 그게 이 테스트의 요지다.
        expect(appSource).toContain('const doSetDoc = (timeoutMs = DAILY_LOG_PRIMARY_SAVE_TIMEOUT_MS) => withRejectingTimeout');
        expect(appSource).toContain('DAILY_LOG_PRIMARY_SAVE_TIMEOUT_MS');
        expect(appSource).toContain('setDoc(doc(db, "daily_logs", docId), getClientWritableDailyLogData(saveData), { merge: true })');
        expect(appSource).toContain('let primarySaveAcknowledged = false;');
        expect(appSource).toContain('await doSetDoc(DAILY_LOG_PRIMARY_SAVE_STALL_TIMEOUT_MS);\n                primarySaveAcknowledged = true;');
        expect(appSource).toContain('if (primarySaveAcknowledged && latestSaveData && docId)');
        expect(appSource).toContain('if (isOfflineSaveCandidateError(e))');
        expect(appSource).toContain('if (latestSaveData && docId && isOfflineSaveCandidateError(e))');
        expect(appSource).toContain('queueOfflineOutboxEntry({');
        expect(appSource).toContain('mediaItems: offlineOutboxMediaItems');
        expect(appSource).not.toContain('const doSetDoc = () => withTimeout(');
    });
});
