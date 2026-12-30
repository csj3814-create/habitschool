/**
 * 챌린지 보상 수령.
 *
 * 예전에는 blockchain-manager 안에만 있었다. 그런데 이 동작은 Cloud Function 하나를
 * 부르는 게 전부다 — ethers도, 지갑 서명도, 온체인 호출도 쓰지 않는다.
 * 그 결과 라이트(플레이) 모드에서는 블록체인 모듈을 아예 안 불러오므로
 * window.claimChallengeReward 가 undefined 로 남았고, 완주한 무료 3일 챌린지의
 * '탭하여 보상 수령'을 눌러도 아무 일도 일어나지 않았다.
 *
 * 그래서 모듈을 따로 뺐다. 라이트 모드에서도 그대로 쓸 수 있고,
 * blockchain-manager 는 이 함수를 그대로 부른다(구현이 두 벌이 되지 않게).
 */

import { auth, db, functions, noteFirestoreConnectivityFailure } from './firebase-config.js?v=666';
import { doc, getDoc } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import { CHALLENGES, CHALLENGE_ID_MAP, formatChallengeQualificationLabel } from './blockchain-config.js?v=666';
import { httpsCallable } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js';
import { showToast, hideToast, onRefreshFailure } from './ui-helpers.js?v=666';
// 화면 문구는 사전(challenge.*)에 있다(해외 3단계 E3-1).
import { t, getLocale, serverErrorText } from './i18n.js?v=666';
import { askConfirm } from './ask-confirm.js?v=666';

let claimChallengeFunction = null;
const _claimInFlight = new Set();

// Firebase 콜러블의 기본 대기 시간은 70초다. 그런데 서버의 claimChallengeReward 는
// timeoutSeconds: 300 으로 선언돼 있다. 온체인 발행이 70초를 넘기면 클라이언트만 먼저
// 포기하고 서버는 끝까지 가서 보상을 지급한다. 실제로 30,000 HBT 를 받은 사람에게
// "보상 수령에 실패했습니다" 라고 말한 적이 있다. 서버와 같은 상한을 쓴다.
const CLAIM_CALL_TIMEOUT_MS = 300_000;

// 발행이 끝난 직후에는 잔액·거래 기록이 아직 안 보일 수 있다. 한 번만 새로 읽고 마는
// 대신 몇 번 더 확인해, 사용자가 앱을 나갔다 들어오지 않아도 반영되게 한다.
const CLAIM_REFRESH_DELAYS_MS = [0, 15_000, 45_000];

function refreshAfterClaim() {
    if (!window.updateAssetDisplay) return Promise.resolve();
    const runAt = (delayMs) => new Promise((resolve) => {
        setTimeout(() => {
            if (!auth.currentUser || !window.updateAssetDisplay) return resolve();
            Promise.resolve(window.updateAssetDisplay(true)).catch((error) => {
                console.warn('[challenge] asset refresh skipped after claim:', error?.message || error);
            }).then(resolve, resolve);
        }, delayMs);
    });
    // 첫 번째만 기다리고 나머지는 뒤에서 돌게 둔다.
    const [first, ...rest] = CLAIM_REFRESH_DELAYS_MS;
    rest.forEach((delayMs) => { runAt(delayMs); });
    return runAt(first);
}

// 온체인 정산이 걸린 유료 티어는 오래 걸리지만, 무료 미니 챌린지는 포인트만 주므로
// 금방 끝난다. 같은 문구로 '블록체인에서 발행 중'이라고 하면 라이트 모드에서는 거짓말이 된다.
function isOnchainTier(tier) {
    return tier !== 'mini';
}

export async function claimChallengeReward(tier) {
    // 온체인 정산은 30초~1분 걸려 사용자가 카드를 여러 번 누르기 쉽다. 중복 실행 차단
    // (서버에도 원자적 잠금이 있지만 UI에서도 막아 토스트 겹침·혼란을 없앤다).
    if (_claimInFlight.has(tier)) return false;
    _claimInFlight.add(tier);

    const onchain = isOnchainTier(tier);
    let elapsed = 0;
    let progressTimer = null;
    if (onchain) {
        progressTimer = setInterval(() => {
            elapsed += 1;
            // 1분 반을 넘기면 "보통 30초~1분"은 도움이 안 되고 불안만 준다. 오래 걸릴
            // 수는 있어도 나가도 안전하다는 것이 그 시점에 필요한 정보다.
            const body = elapsed <= 90
                ? t('challenge.claim.onchainProgress', { sec: elapsed })
                : t('challenge.claim.onchainSlow', { sec: elapsed });
            showToast(body, { durationMs: 0 });
        }, 1000);
    }
    const stopProgress = () => { if (progressTimer) clearInterval(progressTimer); };

    try {
        const currentUser = auth.currentUser;
        if (!currentUser) {
            stopProgress();
            hideToast();
            showToast(t('challenge.loginRequired'));
            return false;
        }

        showToast(onchain
            ? t('challenge.claim.issuing')
            : t('challenge.claim.receiving'), { durationMs: 0 });

        // Cloud Function lazy init
        if (!claimChallengeFunction) {
            claimChallengeFunction = httpsCallable(functions, 'claimChallengeReward', {
                timeout: CLAIM_CALL_TIMEOUT_MS
            });
        }

        const result = await claimChallengeFunction({ tier });
        const data = result.data;
        stopProgress();

        const resultParts = [];
        if (data.rewardHbt > 0) resultParts.push(`+${data.rewardHbt} HBT`);
        if (data.rewardPoints > 0) resultParts.push(`+${data.rewardPoints}P`);
        const policySuffix = data.bonusRateLabel ? t('challenge.claim.bonusSuffix', { rate: data.bonusRateLabel }) : '';
        showToast(t('challenge.claim.done', { parts: resultParts.join(' '), suffix: policySuffix }));

        window.applyOptimisticChallengeSettlement?.(data);
        // 자산 화면은 라이트 모드에 없다. 있을 때만 갱신한다.
        await refreshAfterClaim();
        // 챌린지 카드 UI 갱신 (카드가 그대로 남아 재시도 방지)
        if (window.loadDashboard) window.loadDashboard();
        // 축하 화면이 서버가 실제로 준 금액을 보여줄 수 있게 결과를 그대로 돌려준다.
        // 객체도 참이라 기존의 진위값 사용처는 그대로 동작한다.
        return data;
    } catch (error) {
        stopProgress();
        console.error('❌ 보상 수령 오류:', error);
        // Firebase 콜러블 에러 코드는 'functions/failed-precondition'처럼 접두사가 붙어
        // 올 수 있으므로 벗겨서 비교한다(그래야 서버 안내 메시지 노출 분기가 걸린다).
        const code = String(error?.code || '').replace(/^functions\//, '');
        const serverMsg = serverErrorText(error, '');

        // deadline-exceeded 는 서버가 실패했다는 뜻이 아니다. 클라이언트가 기다리기를
        // 그만뒀다는 뜻이고, 서버는 계속 돌아 대개 성공한다. 실제로 이 경우에 보상은
        // 지급됐는데 화면만 "실패했습니다" 라고 말한 적이 있다. 돈이 오가는 동작에서
        // 하면 안 되는 거짓말이라, 여기서는 단정하지 않고 확인 결과로 대신한다.
        if (code === 'deadline-exceeded') {
            hideToast();
            showToast(t('challenge.claim.stillRunning'), { durationMs: 7000 });
            await refreshAfterClaim();
            if (window.loadDashboard) window.loadDashboard();
            return false;
        }
        // 서버가 사용자용 구체 안내를 주는 코드(일일 한도 초과, 조건 미충족 등)는
        // 하드코딩 문구로 덮지 말고 서버 메시지를 그대로 사용자에게 보여준다.
        const msg = (serverMsg && (code === 'failed-precondition' || code === 'resource-exhausted'))
            ? `❌ ${serverMsg}`
            : code === 'internal'
            ? t('challenge.claim.settleFailed')
            : code === 'unauthenticated'
            ? t('challenge.loginRequired')
            : t('challenge.claim.failed', { reason: code || serverMsg || t('challenge.unknownError') });
        showToast(msg);
        return false;
    } finally {
        stopProgress();
        _claimInFlight.delete(tier);
    }
}

// ── 무료 챌린지 시작 ───────────────────────────────────────────────────────────
//
// 보상 수령과 같은 이유로 여기에 있다. 무료 티어(3일 미니)의 시작은 Cloud Function
// 하나를 부르는 게 전부다 — 예치가 0이라 blockchain-manager 의 온체인 분기를 아예
// 타지 않는다. 그런데 window.startChallenge30D 는 main.js 에서 '블록체인 모듈 로딩
// 중입니다' 를 띄우는 자리표시자로 시작하고, 라이트 모드는 그 모듈을 영영 안 싣는다.
// 그래서 라이트에서 3일 미니 챌린지를 누르면 오지 않을 '잠시 후'를 기다리라는 말만
// 나왔다. 유료 티어는 라이트에서 CSS로 감춰져 있어(styles-base.css 의 .play-mode)
// 여기로 오는 것은 무료뿐이다.

let startChallengeFunction = null;
const _startInFlight = new Set();

export function resolveChallengeDefinition(challengeId) {
    const resolvedId = CHALLENGE_ID_MAP[challengeId] || challengeId;
    return { resolvedId, def: CHALLENGES[resolvedId] || null };
}

export function isFreeChallenge(challengeId) {
    const { def } = resolveChallengeDefinition(challengeId);
    return !!def && Number(def.hbtStake || 0) === 0;
}

export async function startFreeChallenge(challengeId) {
    const { resolvedId, def } = resolveChallengeDefinition(challengeId);
    if (!def) {
        showToast(t('challenge.start.unknown'));
        return false;
    }
    if (Number(def.hbtStake || 0) > 0) {
        // 예치가 필요한 티어를 여기로 보내면 예치 없이 시작되는 것처럼 보인다.
        // 조용히 실패하지 말고 부른 쪽이 알아채게 한다.
        console.error('[challenge] 유료 티어는 무료 시작 경로로 처리할 수 없습니다:', resolvedId);
        showToast(t('challenge.start.notHere'));
        return false;
    }

    const tier = def.tier || 'mini';
    if (_startInFlight.has(tier)) {
        showToast(t('challenge.start.preparing'));
        return false;
    }
    _startInFlight.add(tier);

    try {
        if (!auth.currentUser) {
            showToast(t('challenge.loginRequired'));
            return false;
        }

        showToast(t('challenge.start.starting', { n: def.duration || 3 }), { durationMs: 0 });

        if (!startChallengeFunction) {
            startChallengeFunction = httpsCallable(functions, 'startChallenge');
        }
        const result = await startChallengeFunction({
            challengeId: resolvedId,
            hbtAmount: 0,
            stakeFlowVersion: 2
        });
        const data = result.data || {};

        const duration = data.duration || def.duration || 3;
        // 서버가 주는 인정 기준 문구는 한국어다. 영어 화면은 같은 기준을 화면 사전으로 만든다.
        const qualification = (getLocale() === 'ko' && data.qualificationLabel)
            || formatChallengeQualificationLabel(data.qualificationPolicy || tier);
        const todayCredit = !data.deferredStart && data.initialCompletedDays > 0
            ? t('challenge.start.todayCounted')
            : '';
        const deferred = data.deferredStart && data.startDate
            ? t('challenge.start.deferred', { date: data.startDate })
            : '';
        hideToast();
        showToast(t('challenge.start.started', { n: duration, qualification, todayCredit, deferred, points: def.rewardPoints }));

        window.applyOptimisticChallengeStart?.({
            ...data,
            challengeId: resolvedId,
            tier,
            hbtStaked: 0
        });
        // 자산 화면은 라이트 모드에 없다. 있을 때만 갱신한다.
        if (window.updateAssetDisplay) {
            await Promise.resolve(window.updateAssetDisplay(true)).catch(onRefreshFailure('자산 화면'));
        }
        if (window.loadDashboard) window.loadDashboard();
        return true;
    } catch (error) {
        console.error('❌ 챌린지 시작 오류:', error);
        const code = String(error?.code || '').replace(/^functions\//, '');
        const serverMsg = serverErrorText(error, '');
        hideToast();
        // 서버가 사용자용 구체 안내를 주는 코드는 하드코딩 문구로 덮지 않는다.
        showToast((serverMsg && (code === 'failed-precondition' || code === 'resource-exhausted'))
            ? `❌ ${serverMsg}`
            : code === 'unauthenticated'
            ? '❌ 로그인이 필요합니다.'
            : t('challenge.start.failed', { reason: code || serverMsg || t('challenge.unknownError') }));
        return false;
    } finally {
        _startInFlight.delete(tier);
    }
}

// ── 만료 정산·포기 (2026-10-30) ────────────────────────────────────────────
// 보상 수령과 같은 사정이다. 둘 다 Cloud Function 을 부르는 것뿐인데 blockchain-manager
// 안에만 있어서, 그 모듈을 싣지 않는 플레이 앱에서는 window.settleExpiredChallenges 와
// window.forfeitChallenge 가 없었다. 그래서 플레이 앱에서는
// - 3일 챌린지의 '포기' 를 눌러도 아무 일도 없었고(onclick 이 없는 함수를 불렀다),
// - 실패한 챌린지가 정산되지 않아 'expired' 로 남았다. 서버는 정산할 챌린지가 남아
//   있으면 새 챌린지를 시작하지 못하게 하므로, 한 번 실패한 회원은 다시 시작할 수 없었다.
// 이제 여기 한 벌만 두고 blockchain-manager 는 이것을 이어 준다.

async function refreshAssetDisplayAfterChallengeMutation(reason = 'challenge-mutation') {
    if (window.loadDashboard) window.loadDashboard();
    if (!window.updateAssetDisplay) return;
    await Promise.resolve(window.updateAssetDisplay(true)).catch((error) => {
        console.warn(`[challenge] asset refresh skipped after ${reason}:`, error?.message || error);
    });
    // 서버 쓰기가 바로 안 보일 때가 있어 한 번 더 읽는다(예전 blockchain-manager 와 같다).
    setTimeout(() => {
        if (!auth.currentUser || !window.updateAssetDisplay) return;
        Promise.resolve(window.updateAssetDisplay(true)).catch((error) => {
            console.warn(`[challenge] delayed asset refresh skipped after ${reason}:`, error?.message || error);
        });
    }, 1200);
}

/**
 * 만료된 챌린지 확인 (로그인·자산 탭에서 부른다)
 * 성공 챌린지 → 서버가 status:'claimable' 로 바꾼다 (회원이 직접 수령)
 * 실패 챌린지 → 즉시 정산 (예치금 소멸)
 */
export async function settleExpiredChallenges() {
    try {
        if (!auth.currentUser) return;
        const refreshProgressFn = httpsCallable(functions, 'refreshChallengeProgress');
        const refreshResult = await refreshProgressFn({});
        const activeChallenges = refreshResult.data?.activeChallenges || {};
        const expiredTiers = Object.entries(activeChallenges)
            .filter(([, challenge]) => challenge?.status === 'expired')
            .map(([tier]) => tier);
        const claimableTiers = Object.entries(activeChallenges)
            .filter(([, challenge]) => challenge?.status === 'claimable')
            .map(([tier]) => tier);
        for (const tier of expiredTiers) {
            const settleFn = httpsCallable(functions, 'settleChallengeFailure');
            await settleFn({ tier });
        }
        // 성공해서 claimable 이 된 챌린지도 화면을 고쳐야 한다. 예전에는 실패가 있을 때만
        // 다시 그려서, 마지막 날을 채워 완주해도 앱을 나갔다 들어와야 100% 가 됐다.
        if (expiredTiers.length > 0 || claimableTiers.length > 0) {
            await refreshAssetDisplayAfterChallengeMutation(expiredTiers.length > 0 ? 'challenge-expiry' : 'challenge-claimable');
        }
        return refreshResult.data || null;
    } catch (error) {
        const connectivityIssue = noteFirestoreConnectivityFailure(error, 'settleExpiredChallenges');
        if (connectivityIssue) {
            console.info('[challenge-settlement] deferred while Firestore reconnects:', error.message);
        } else {
            console.warn('⚠️ 만료 챌린지 처리 오류:', error.message);
        }
    }
}

/**
 * 챌린지 포기
 * @param {string} tier - 'mini' | 'weekly' | 'master'
 */
export async function forfeitChallenge(tier) {
    try {
        const currentUser = auth.currentUser;
        if (!currentUser) {
            showToast(t('hbt.loginRequired'));
            return false;
        }

        const userSnap = await getDoc(doc(db, 'users', currentUser.uid));
        const challenge = (userSnap.data()?.activeChallenges || {})[tier];
        if (!challenge || challenge.status !== 'ongoing') {
            showToast(t('hbt.forfeit.none'));
            return false;
        }

        const staked = challenge.hbtStaked || 0;
        const msg = staked > 0
            ? t('hbt.forfeit.confirmStaked', { hbt: staked })
            : t('hbt.forfeit.confirm');
        if (!(await askConfirm({ text: msg, okLabel: t('hbt.forfeit.ok') }))) return false;
        if (auth.currentUser?.uid !== currentUser.uid) return false;

        const forfeitFn = httpsCallable(functions, 'settleChallengeFailure');
        const forfeitResult = await forfeitFn({ tier, forceForfeit: true });
        const burned = Number(forfeitResult.data?.burned || 0);
        const returned = Number(forfeitResult.data?.returned || 0);
        showToast(staked > 0
            ? t('hbt.forfeit.doneStaked', { returned, burned })
            : t('hbt.forfeit.done'));
        await refreshAssetDisplayAfterChallengeMutation('challenge-forfeit');
        return true;
    } catch (error) {
        console.error('❌ 챌린지 포기 오류:', error);
        showToast(t('hbt.genericError'));
        return false;
    }
}
