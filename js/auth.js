// 인증 관리 모듈
import { auth, db, functions, FCM_PUBLIC_VAPID_KEY, APP_ORIGIN, IS_LOCAL_ENV, IS_PROD_ENV, noteFirestoreConnectivityFailure, forceFirestoreReconnect } from './firebase-config.js?v=666';
import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, signInWithCredential, getRedirectResult, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import { doc, getDoc, getDocFromServer, setDoc, deleteDoc, deleteField, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-functions.js";
import { showToast, onRefreshFailure, withAsyncTimeout } from './ui-helpers.js?v=666';
import { getDatesInfo } from './ui-helpers.js?v=666';
import { cleanPublicName, escapeHtml } from './security.js?v=666';
import { applyDomTranslations, buildLocalizedUrl, formatDate, getLocale, isEnglishLocale, serverErrorText, t } from './i18n.js?v=666';
import {
    GOOGLE_LOGIN_MODE_OVERRIDE_KEY,
    GOOGLE_LOGIN_PENDING_STATE_KEY,
    GOOGLE_LOGIN_PENDING_PERSISTENT_STATE_KEY,
    createPendingGoogleLoginState,
    createPendingSignupOnboardingState,
    getPendingGoogleRedirectRecoveryRemainingMs,
    isNewUserCredential,
    normalizeGoogleLoginMode,
    resolveGoogleLoginMode,
    resolvePendingGoogleLoginState,
    shouldKeepPendingGoogleRedirectRecovery,
    shouldTryGoogleOneTap,
    classifyOneTapMoment,
    ONE_TAP_SILENCE_LIMIT_MS
} from './auth-login-helpers.js?v=666';
import { getAllowedTabsForMode, getDefaultTabForMode, getAppModeFromPath, getRouteContext, normalizeTabForRoute, rememberLocaleChoice } from './app-mode.js?v=666';
import { askConfirm, showNotice } from './ask-confirm.js?v=666';
import { trackProductEvent } from './product-events.js?v=666';
import { getFirestoreDocViaRest } from './firestore-rest.js?v=666';
import { currentAge } from './heart-zones.js?v=666';
import {
    clearPendingClinic,
    decideClinicLink,
    normalizeClinicSlug,
    persistPendingClinic,
    readClinicSlugFromSearch,
    getCurrentClinic,
    openClinicIntro,
    readPendingClinic,
    renderClinicBanner,
    renderClinicLogin,
    shareClinicIntro,
    CLINIC_URL_PARAM
} from './clinic-link.js?v=666';
import {
    RUNBICKERS_COVER_ID,
    RUNBICKERS_INVITE_CODE,
    applyPartnerCover,
    buildMemberInviteUrl,
    getActivePartnerCover,
    readRememberedPartnerCover,
    rememberPartnerCover,
    resolvePartnerCoverState
} from './partner-cover.js?v=666';
// blockchain-manager는 동적 import한다. 로드 실패가 인증 흐름에 영향을 주지 않게 분리한다.

const BLOCKCHAIN_MANAGER_MODULE_PATH = './blockchain-manager.js?v=666';

const PENDING_REFERRAL_CODE_KEY = 'pendingReferralCode';
const PENDING_SIGNUP_ONBOARDING_KEY = 'habitschoolPendingSignupOnboarding';
const PUSH_TOKEN_SUBCOLLECTION = 'pushTokens';
const PUSH_DEVICE_ID_STORAGE_KEY = 'habitschoolPushDeviceId';
const AUTH_POINT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
// 계정이 만들어진 지 이만큼 안이면 가입일이 비어 있을 때 새 회원으로 본다.
const NEW_ACCOUNT_WINDOW_MS = 24 * 60 * 60 * 1000;
const DASHBOARD_LS_KEY = 'dashboardData_v1';
const MEDIA_PICKER_RECOVERY_STORAGE_KEY = 'habitschool-media-picker-recovery-v1';
let _messagingPromise = null;
let _foregroundPushListenerBound = false;
let _pushTokenLinked = false;
let _pushTokenValue = '';
let _ensureReferralCodeCallable = null;
let _googleLoginRecoveryBound = false;
let _pendingGoogleLoginResetTimer = null;
let _mediaPickerSignedOutRecoveryTimer = null;
const GOOGLE_LOGIN_RECOVERY_POLL_MS = 1500;

function setEnglishAuthShellState(state = 'pending') {
    if (!isEnglishLocale()) return;
    const root = document.documentElement;
    const signedIn = state === 'signed-in';
    const signedOut = state === 'signed-out';
    root.classList.toggle('signed-in', signedIn);
    root.classList.toggle('signed-out', signedOut);
    root.classList.toggle('auth-pending', !signedIn && !signedOut);

    // 랜딩은 로그인 여부가 아니라 주소로 정해진다(/en/welcome).
    // /en 은 한글판과 같은 로그인 화면을 띄운다 — 동의 체크박스가 거기 있다.
    const isLanding = root.classList.contains('en-landing');
    const landing = document.getElementById('english-public-page');
    if (landing) landing.hidden = !isLanding;
    const loginModal = document.getElementById('login-modal');
    if (loginModal) loginModal.style.display = (!isLanding && signedOut) ? 'flex' : 'none';
    applyDomTranslations();
}

// 프로필 맨 위 언어 카드(한국어·영어 앱 모두). 글자는 키가 넣고, 여기서는 지금 언어 단추만 눌린 것으로 표시한다.
function updateProfileLanguagePanel() {
    const locale = getLocale();
    document.querySelectorAll('.profile-language-card [data-locale-choice]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.localeChoice === locale));
    });
}

window.switchHabitSchoolLocale = function (locale = 'ko') {
    const nextLocale = locale === 'en' ? 'en' : 'ko';
    rememberLocaleChoice(nextLocale);
    const tabName = typeof getVisibleAuthTabName === 'function' ? getVisibleAuthTabName() : '';
    window.location.assign(buildLocalizedUrl(nextLocale, tabName));
};

function parseCachedPointNumber(value) {
    const numeric = Number.parseInt(String(value ?? '').replace(/[^\d-]/g, ''), 10);
    return Number.isFinite(numeric) ? numeric : null;
}

function readCachedSignedInPointBalance(uid = '') {
    const normalizedUid = String(uid || '').trim();
    if (!normalizedUid) return null;

    try {
        const wallet = JSON.parse(localStorage.getItem(`hs_wallet_${normalizedUid}`) || 'null');
        const walletAge = Date.now() - Number(wallet?.ts || 0);
        const walletPoints = parseCachedPointNumber(wallet?.coins);
        if (walletPoints != null && walletAge >= 0 && walletAge < AUTH_POINT_CACHE_TTL_MS) {
            return walletPoints;
        }
    } catch (_) {}

    try {
        const dashboard = JSON.parse(localStorage.getItem(DASHBOARD_LS_KEY) || 'null');
        if (dashboard?.uid === normalizedUid) {
            const dashboardAge = Date.now() - Number(dashboard?.ts || 0);
            const dashboardPoints = parseCachedPointNumber(dashboard?.ud?.coins);
            if (dashboardPoints != null && dashboardAge >= 0 && dashboardAge < AUTH_POINT_CACHE_TTL_MS) {
                return dashboardPoints;
            }
        }
    } catch (_) {}

    return null;
}

function applyCachedSignedInPointBalance(uid = '') {
    const cachedPoints = readCachedSignedInPointBalance(uid);
    if (cachedPoints == null) return null;

    const pointBalanceEl = document.getElementById('point-balance');
    if (pointBalanceEl) pointBalanceEl.innerText = cachedPoints;

    const simpleProfilePointsEl = document.getElementById('simple-profile-points');
    if (simpleProfilePointsEl) simpleProfilePointsEl.textContent = `${Number(cachedPoints || 0).toLocaleString()}P`;

    window.applyCachedPointBalanceFromStorage?.(uid);
    return cachedPoints;
}

function readGoogleLoginModeOverride() {
    try {
        return normalizeGoogleLoginMode(localStorage.getItem(GOOGLE_LOGIN_MODE_OVERRIDE_KEY));
    } catch (_) {
        return '';
    }
}

function persistGoogleLoginModeOverride(mode = '') {
    const normalizedMode = normalizeGoogleLoginMode(mode);
    try {
        if (normalizedMode) {
            localStorage.setItem(GOOGLE_LOGIN_MODE_OVERRIDE_KEY, normalizedMode);
        } else {
            localStorage.removeItem(GOOGLE_LOGIN_MODE_OVERRIDE_KEY);
        }
    } catch (_) {}
}

function shouldKeepGoogleRedirectAsPrimary() {
    return resolveGoogleLoginMode({
        userAgent: navigator.userAgent || navigator.vendor || '',
        isStandalone: isStandalonePushMode(),
        overrideMode: ''
    }) === 'redirect';
}

function rememberPopupLoginFallback() {
    if (shouldKeepGoogleRedirectAsPrimary()) {
        persistGoogleLoginModeOverride('');
        return;
    }
    persistGoogleLoginModeOverride('popup');
}

// 로그인 결과를 남긴다. 실패는 원인을 함께 남겨야 "안 됐다" 와 "안 했다" 가 갈린다.
function trackGoogleLoginResult(loginMode, status, errorKind = '') {
    try {
        trackProductEvent('auth_result', Object.assign({
            login_mode: loginMode === 'onetap' ? 'onetap' : (normalizeGoogleLoginMode(loginMode) || 'popup'),
            status,
            auth_method: 'google',
            entry_point: 'login_modal'
        }, errorKind ? { error_kind: errorKind } : {}));
    } catch (_) {}
}

// Firebase 오류 코드를 계측 허용값으로 접는다. 자유 문자열은 보내지 않는다.
function resolveGoogleLoginErrorKind(error) {
    const code = String(error?.code || '').toLowerCase();
    if (code.includes('network')) return 'network';
    if (code.includes('popup-blocked')) return 'popup_blocked';
    if (code.includes('popup-closed') || code.includes('cancelled')) return 'user_cancelled';
    if (code.includes('unauthorized-domain') || code.includes('operation-not-allowed')) return 'permission_denied';
    if (code.includes('timeout') || code.includes('deadline')) return 'timeout';
    if (code.includes('web-storage-unsupported') || code.includes('disallowed_useragent')) return 'invalid_state';
    return 'unknown';
}

function getPreferredGoogleLoginMode() {
    return resolveGoogleLoginMode({
        userAgent: navigator.userAgent || navigator.vendor || '',
        isStandalone: isStandalonePushMode(),
        overrideMode: readGoogleLoginModeOverride()
    });
}

// ===== 구글 원탭 (안드로이드 웹) =====
// 이유는 auth-login-helpers.js 의 shouldTryGoogleOneTap 설명 참고. 원탭이 뜨지 않으면
// 호출한 쪽이 기존 redirect 로 넘어간다. 클라이언트 ID 는 Firebase 구글 제공업체의
// 웹 클라이언트다(identitytoolkit defaultSupportedIdpConfigs/google.com).
const GOOGLE_WEB_CLIENT_ID = IS_PROD_ENV
    ? '628617480821-u5ap3p945js8ff9bc8gqr99bi9pakql6.apps.googleusercontent.com'
    : '227563724498-jq374vjc0f4cbvvm7aogd68lsn0sr6lo.apps.googleusercontent.com';
const GOOGLE_ONE_TAP_LOAD_TIMEOUT_MS = 4000;
let _googleIdentityLoad = null;

function loadGoogleIdentityServices() {
    if (window.google?.accounts?.id) return Promise.resolve();
    if (!_googleIdentityLoad) {
        _googleIdentityLoad = new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://accounts.google.com/gsi/client';
            script.async = true;
            script.onload = () => resolve();
            script.onerror = () => {
                _googleIdentityLoad = null;
                reject(new Error('gis_load_failed'));
            };
            document.head.appendChild(script);
        });
    }
    return withAsyncTimeout(_googleIdentityLoad, GOOGLE_ONE_TAP_LOAD_TIMEOUT_MS, 'gis_load_timeout');
}

// 결과: { ok:true, result } | { ok:false, cancelled:boolean, reason }
function tryGoogleOneTapSignIn() {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };
        loadGoogleIdentityServices().then(() => {
            const gid = window.google.accounts.id;
            let silenceTimer = null;
            gid.initialize({
                client_id: GOOGLE_WEB_CLIENT_ID,
                auto_select: false,
                cancel_on_tap_outside: true,
                context: 'signin',
                use_fedcm_for_prompt: true,
                callback: (response) => {
                    // 계정을 골랐다. 이제부터는 기다림 한도로 끊지 않는다.
                    clearTimeout(silenceTimer);
                    const credential = GoogleAuthProvider.credential(response?.credential || '');
                    signInWithCredential(auth, credential)
                        .then((result) => finish({ ok: true, result }))
                        .catch((error) => {
                            console.warn('[원탭] 구글 토큰으로 로그인하지 못했다:', error?.code || error?.message || error);
                            finish({ ok: false, cancelled: false, reason: 'credential' });
                        });
                }
            });
            // FedCM 에서 남는 신호는 "건너뜀" 과 "닫힘(이유)" 뿐이다. 못 떴는지는 시간으로
            // 가른다(classifyOneTapMoment). 폐지된 표시 여부·건너뜀 이유 메서드는 부르지 않는다.
            const promptStartedAt = Date.now();
            // 어떤 신호도 오지 않는 경우까지 막는다. 버튼이 영원히 잠기면 로그인할 길이 없다.
            silenceTimer = setTimeout(() => {
                finish({ ok: false, cancelled: false, reason: 'no_signal' });
            }, ONE_TAP_SILENCE_LIMIT_MS);
            gid.prompt((notification) => {
                const outcome = classifyOneTapMoment({
                    notDisplayed: notification.isNotDisplayed?.() === true,
                    skipped: notification.isSkippedMoment?.() === true,
                    dismissed: notification.isDismissedMoment?.() === true,
                    dismissedReason: notification.getDismissedReason?.() || '',
                    elapsedMs: Date.now() - promptStartedAt
                });
                if (!outcome) return;
                clearTimeout(silenceTimer);
                finish({ ok: false, ...outcome });
            });
        }).catch((error) => {
            finish({ ok: false, cancelled: false, reason: error?.message || 'gis_load_failed' });
        });
    });
}

let _getMyConsentsCallable = null;
function getMyConsentsCallable() {
    if (!_getMyConsentsCallable) {
        _getMyConsentsCallable = httpsCallable(functions, 'getMyConsents');
    }
    return _getMyConsentsCallable;
}

function getEnsureReferralCodeCallable() {
    if (!_ensureReferralCodeCallable) {
        _ensureReferralCodeCallable = httpsCallable(functions, 'ensureReferralCode');
    }
    return _ensureReferralCodeCallable;
}

function rememberPendingSignupOnboarding(user) {
    try {
        const pendingState = createPendingSignupOnboardingState(user?.uid);
        if (!pendingState) return;
        sessionStorage.setItem(PENDING_SIGNUP_ONBOARDING_KEY, JSON.stringify(pendingState));
    } catch (_) {}
}

function clearPendingSignupOnboarding() {
    try {
        sessionStorage.removeItem(PENDING_SIGNUP_ONBOARDING_KEY);
    } catch (_) {}
}

function persistPendingGoogleLoginState(mode = 'popup') {
    const serializedState = JSON.stringify(createPendingGoogleLoginState(mode));
    try {
        sessionStorage.setItem(GOOGLE_LOGIN_PENDING_STATE_KEY, serializedState);
    } catch (_) {}
    try {
        if (mode === 'redirect') {
            localStorage.setItem(GOOGLE_LOGIN_PENDING_PERSISTENT_STATE_KEY, serializedState);
        } else {
            localStorage.removeItem(GOOGLE_LOGIN_PENDING_PERSISTENT_STATE_KEY);
        }
    } catch (_) {}
}

function readPendingGoogleLoginStateWithSource() {
    let sessionValue = null;
    let persistentValue = null;
    try {
        sessionValue = sessionStorage.getItem(GOOGLE_LOGIN_PENDING_STATE_KEY);
    } catch (_) {
        sessionValue = null;
    }
    try {
        persistentValue = localStorage.getItem(GOOGLE_LOGIN_PENDING_PERSISTENT_STATE_KEY);
    } catch (_) {
        persistentValue = null;
    }

    const resolved = resolvePendingGoogleLoginState({ sessionValue, persistentValue });
    if (resolved.state && resolved.source === 'persistent') {
        try {
            sessionStorage.setItem(GOOGLE_LOGIN_PENDING_STATE_KEY, JSON.stringify(resolved.state));
        } catch (_) {}
    }
    return resolved;
}

function readPendingGoogleLoginState() {
    return readPendingGoogleLoginStateWithSource().state;
}

function clearPendingGoogleLoginState() {
    try {
        sessionStorage.removeItem(GOOGLE_LOGIN_PENDING_STATE_KEY);
    } catch (_) {}
    try {
        localStorage.removeItem(GOOGLE_LOGIN_PENDING_PERSISTENT_STATE_KEY);
    } catch (_) {}
}

function setGoogleLoginPendingUi(loginBtn, isPending) {
    if (!loginBtn) return;
    if (!loginBtn.dataset.originalHtml) {
        loginBtn.dataset.originalHtml = loginBtn.innerHTML;
    }

    if (isPending) {
        loginBtn.disabled = true;
        loginBtn.setAttribute('aria-busy', 'true');
        loginBtn.innerHTML = isEnglishLocale() ? 'Checking sign-in...' : '로그인 확인 중...';
        return;
    }

    // 잠근 쪽이 푼다. 예전에는 이 자리에서 syncSignupConsentState() 가 동의 상태를
    // 보고 disabled 를 풀어 줬는데, 동의를 로그인 뒤로 옮기며 그 함수를 지우자
    // 푸는 곳이 사라졌다. 그래서 로그아웃한 뒤 새로고침 전까지 시작 버튼이 잠겨 있었다.
    // 대기 표시를 세운 함수가 직접 거두는 것이 맞다.
    loginBtn.disabled = false;
    loginBtn.removeAttribute('aria-busy');
    if (loginBtn.dataset.originalHtml) {
        loginBtn.innerHTML = loginBtn.dataset.originalHtml;
    }
}

function clearPendingGoogleLoginResetTimer() {
    if (_pendingGoogleLoginResetTimer) {
        clearTimeout(_pendingGoogleLoginResetTimer);
        _pendingGoogleLoginResetTimer = null;
    }
}

function schedulePendingGoogleLoginReset(loginBtn, delayMs = GOOGLE_LOGIN_RECOVERY_POLL_MS) {
    clearPendingGoogleLoginResetTimer();
    const pendingState = readPendingGoogleLoginState();
    const remainingMs = getPendingGoogleRedirectRecoveryRemainingMs(pendingState);
    if (auth.currentUser || remainingMs <= 0) {
        if (!auth.currentUser && pendingState?.mode === 'redirect') {
            rememberPopupLoginFallback();
        }
        clearPendingGoogleLoginState();
        window._isPopupLogin = false;
        setGoogleLoginPendingUi(loginBtn, false);
        return;
    }

    _pendingGoogleLoginResetTimer = setTimeout(() => {
        _pendingGoogleLoginResetTimer = null;
        if (auth.currentUser) {
            clearPendingGoogleLoginState();
            window._isPopupLogin = false;
            setGoogleLoginPendingUi(loginBtn, false);
            return;
        }

        const latestPendingState = readPendingGoogleLoginState();
        if (shouldKeepPendingGoogleRedirectRecovery(latestPendingState)) {
            schedulePendingGoogleLoginReset(loginBtn, delayMs);
            return;
        }

        if (latestPendingState?.mode === 'redirect') {
            rememberPopupLoginFallback();
        }
        clearPendingGoogleLoginState();
        window._isPopupLogin = false;
        setGoogleLoginPendingUi(loginBtn, false);
    }, Math.max(250, Math.min(delayMs, remainingMs)));
}

function generatePushDeviceId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `push-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getPushDeviceId() {
    try {
        let deviceId = String(localStorage.getItem(PUSH_DEVICE_ID_STORAGE_KEY) || '').trim();
        if (!deviceId) {
            deviceId = generatePushDeviceId();
            localStorage.setItem(PUSH_DEVICE_ID_STORAGE_KEY, deviceId);
        }
        return deviceId;
    } catch (_) {
        return generatePushDeviceId();
    }
}

function getPushTokenDocRef(userId, deviceId = getPushDeviceId()) {
    return doc(db, 'users', userId, PUSH_TOKEN_SUBCOLLECTION, deviceId);
}

function getPushPlatformLabel() {
    if (isIOSPushDevice()) return 'ios';
    if (isAndroidPushDevice()) return 'android';
    return 'desktop';
}

function getPushBrowserLabel() {
    const ua = navigator.userAgent || navigator.vendor || '';
    if (/SamsungBrowser/i.test(ua)) return 'samsung-internet';
    if (/Whale/i.test(ua)) return 'whale';
    if (/EdgA|Edg\//i.test(ua)) return 'edge';
    if (/Firefox|FxiOS/i.test(ua)) return 'firefox';
    if (/CriOS|Chrome/i.test(ua)) return 'chrome';
    if (/Safari/i.test(ua)) return 'safari';
    return 'unknown';
}

function getPushDisplayModeLabel() {
    return isStandalonePushMode() ? 'standalone' : 'browser';
}

async function hydratePushTokenLinkState(user, legacyUserData = null) {
    if (!user) {
        _pushTokenLinked = false;
        _pushTokenValue = '';
        return { linked: false, token: '' };
    }

    try {
        const tokenDoc = await getDoc(getPushTokenDocRef(user.uid));
        const tokenData = tokenDoc.data() || {};
        const storedToken = typeof tokenData.token === 'string' ? tokenData.token.trim() : '';
        if (tokenDoc.exists() && tokenData.enabled !== false && storedToken) {
            _pushTokenLinked = true;
            _pushTokenValue = storedToken;
            return { linked: true, token: storedToken };
        }
    } catch (error) {
        const connectivityIssue = noteFirestoreConnectivityFailure(error, 'hydratePushTokenLinkState');
        if (connectivityIssue) {
            console.info('[FCM] token link state deferred while Firestore reconnects:', error.message);
        } else {
            console.warn('[FCM] 현재 기기 토큰 상태 확인 실패:', error.message);
        }
    }

    _pushTokenLinked = false;
    _pushTokenValue = '';
    return { linked: false, token: '' };
}

function normalizeInviteRefCode(rawCode) {
    const normalized = String(rawCode || '').trim().toUpperCase();
    return /^[A-Z0-9]{6}$/.test(normalized) ? normalized : '';
}

function getInviteRefFromUrl() {
    return normalizeInviteRefCode(new URLSearchParams(window.location.search).get('ref'));
}

function persistPendingInviteRef(code) {
    const normalized = normalizeInviteRefCode(code);
    if (!normalized) return '';
    localStorage.setItem(PENDING_REFERRAL_CODE_KEY, normalized);
    return normalized;
}

async function readUserDocViaRest(uid = '') {
    const currentUser = auth.currentUser;
    if (!uid || !currentUser || currentUser.uid !== uid) return null;
    try {
        const idToken = await currentUser.getIdToken();
        return await getFirestoreDocViaRest({
            projectId: auth.app?.options?.projectId,
            idToken,
            path: `users/${encodeURIComponent(uid)}`,
            timeoutMs: 8000
        });
    } catch (error) {
        console.warn('[auth] 회원 문서를 보통 요청으로도 읽지 못했다:', error?.message || error);
        return null;
    }
}

async function resolveLatestUserDocData(userRef, initialSnap) {
    let resolvedSnap = initialSnap;
    let resolvedData = initialSnap.exists() ? (initialSnap.data() || {}) : {};
    const cachedPoints = readCachedSignedInPointBalance(userRef?.id);
    const needsServerRefresh = !initialSnap.exists()
        || resolvedData.coins == null
        || (initialSnap.metadata?.fromCache && Number(resolvedData.coins || 0) === 0 && cachedPoints != null && cachedPoints > 0)
        || !normalizeInviteRefCode(resolvedData.referralCode)
        // 동의를 다시 받아야 할 것처럼 보이면 그것만으로 서버에 한 번 더 묻는다.
        // 이 답에 따라 동의 창을 띄울지가 갈린다 — 이미 동의한 사람에게 그 창을
        // 다시 내미는 것은 가장 하기 싫은 실수다.
        //
        // 2026-09-21 제보: "앱을 열자마자 약관 동의가 뜨는데 새로고침하면 안 떠."
        // 예전에는 **기록이 아예 없을 때만**(hasNoConsentRecord) 다시 물었다.
        // 캐시가 낡은 기록으로 답하면 "판본이 바뀌었으니 다시 동의받아야 한다" 가
        // 되는데, 그 경우는 이 조건에 걸리지 않아 서버에 묻지도 않고 창을 띄웠다.
        || needsConsentRefresh(resolvedData);

    // 서버에 직접 물어 답을 들었는가. 스냅샷의 metadata.fromCache 는 믿지 않는다.
    //
    // 2026-09-24 제보: "또 떴어 또. 동의창 좀 자꾸 뜨지 않게." 그 시각 서버의 동의
    // 기록은 네 항목 모두 멀쩡했다(읽기 시점 조회로 확인). 그런데 창은 "가입 전 확인"
    // — 기록이 **아예 없다** 는 판정으로 떴다. 서버 조회가 실패한 채 남은 스냅샷이
    // 동의가 빠진 부분 문서였고, 그 스냅샷이 fromCache:false 로 표시돼 있어서
    // "캐시라면 미룬다" 는 방어를 지나쳤다. 그날 같은 기기에서 Firestore SDK 가
    // INTERNAL ASSERTION 으로 무너졌다 — 상태 표시를 믿을 수 없는 순간이 있다.
    let serverConfirmed = false;
    if (needsServerRefresh) {
        try {
            const serverSnap = await getDocFromServer(userRef);
            if (serverSnap.exists()) {
                resolvedSnap = serverSnap;
                resolvedData = serverSnap.data() || {};
            }
            serverConfirmed = true;
        } catch (error) {
            const connectivityIssue = noteFirestoreConnectivityFailure(error, 'resolveLatestUserDocData');
            if (connectivityIssue) {
                console.info('[auth] latest user document refresh deferred while Firestore reconnects:', error.message);
            } else {
                console.warn('사용자 최신 정보 서버 조회 실패:', error.message);
            }
            // SDK 가 서버에 닿지 못해도 보통 요청은 닿는다 (js/firestore-rest.js 머리말).
            //
            // 2026-10-05·06 제보: "닉네임이 자주 풀려 다시 재설정해야" · "식단 조언이
            // 나와야 하는데 '가이드와 알림이 바뀌어요' 로 나와". 서버에는 닉네임도
            // 고른 식단 방법도 그대로 있었다. 휴대폰에 남은 회원 문서는 앱이 merge 로
            // 적은 몇 칸(알림 토큰·설정 등)만 든 반쪽이었고 — 그래서 coins·동의가 비어
            // 이 자리에서 서버에 다시 물었는데 — 그 물음이 실패하면 반쪽을 그대로 썼다.
            // 반쪽에는 닉네임도 식단 방법도 없다. 같은 제보마다 "[consent] 기기가 본
            // 동의 기록이 서버와 달라" 가 찍혀 있었던 것도 이 반쪽 때문이다.
            const restData = await readUserDocViaRest(userRef?.id);
            if (restData) {
                resolvedData = restData;
                resolvedSnap = {
                    id: userRef?.id,
                    exists: () => true,
                    data: () => restData,
                    metadata: { fromCache: false, hasPendingWrites: false }
                };
                serverConfirmed = true;
            }
        }
    }

    // 이 답을 서버에서 들었는가. 캐시로만 답한 조회에 대고 "동의한 적 없는
    // 사람" 이라고 단정하지 않기 위해 함께 보낸다.
    return {
        snap: resolvedSnap,
        data: resolvedData,
        fromCache: resolvedSnap.metadata?.fromCache !== false,
        serverConfirmed
    };
}

async function ensureSignedInUserReferralCode(userData = {}) {
    const existingCode = normalizeInviteRefCode(userData?.referralCode);
    if (existingCode) return existingCode;
    try {
        const result = await getEnsureReferralCodeCallable()({});
        return normalizeInviteRefCode(result?.data?.referralCode);
    } catch (error) {
        console.warn('초대 코드 보장 실패:', error?.message || error);
        return '';
    }
}

async function applySignedInUserUi(user, userData = {}) {
    const nextDisplayName = cleanPublicName(userData.customDisplayName) || cleanPublicName(user.displayName) || '사용자';
    window._userDisplayName = nextDisplayName;
    // 해빛 배지: 내 글을 서버 투영이 오기 전에 그릴 때 이름 앞에 붙인다(js/app-core.js 갤러리 카드).
    window._userDisplayBadgeEmoji = String(userData.displayBadgeEmoji || '');

    const greetingEl = document.getElementById('user-greeting');
    if (greetingEl) {
        greetingEl.innerHTML = `<img src="icons/app-icon.svg" alt="" style="width:24px;height:24px;vertical-align:middle;margin-right:4px;">${escapeHtml(nextDisplayName)}`;
        // 이름은 프로필로 가는 버튼이다. 버튼처럼 보이게 하고 처음 몇 번은 말풍선으로 알린다.
        greetingEl.classList.add('profile-entry');
        window.scheduleProfileEntryHint?.();
    }

    const nicknameInput = document.getElementById('profile-nickname');
    if (nicknameInput) nicknameInput.value = nextDisplayName;

    window._blockedUsers = Array.isArray(userData.blockedUsers) ? userData.blockedUsers : [];
    window.applyDietProgramUserData?.(userData);

    const pointBalanceEl = document.getElementById('point-balance');
    const cachedPoints = readCachedSignedInPointBalance(user.uid);
    const incomingPoints = parseCachedPointNumber(userData.coins);
    const resolvedPoints = (userData.__preferCachedPoints && cachedPoints != null)
        ? cachedPoints
        : (incomingPoints ?? cachedPoints);
    if (userData.__preferCachedPoints && resolvedPoints != null) {
        userData.coins = resolvedPoints;
    }
    if (pointBalanceEl && resolvedPoints != null) {
        pointBalanceEl.innerText = resolvedPoints;
    }

    const referralCode = normalizeInviteRefCode(userData.referralCode);
    // 공유 카드가 프로필 화면을 그리기 전에도 초대 코드를 실을 수 있게 전역에 둔다.
    window.__HABITSCHOOL_REFERRAL_CODE = referralCode;
    // 런비커스 앱이면 /run/코드(js/partner-cover.js buildMemberInviteUrl).
    const referralUrl = referralCode ? buildMemberInviteUrl(APP_ORIGIN, referralCode) : '';
    const profileLinkBox = document.getElementById('profile-invite-link-box');
    const profileLinkEl = document.getElementById('profile-invite-link');
    const profileCodeEl = document.getElementById('profile-invite-code');
    if (profileLinkBox) profileLinkBox.style.display = referralUrl ? 'block' : 'none';
    if (profileLinkEl) profileLinkEl.value = referralUrl;
    if (profileCodeEl) profileCodeEl.textContent = referralCode || '-';

    if (window.refreshSimpleProfilePanel) {
        await window.refreshSimpleProfilePanel(userData).catch(error => {
            console.warn('간편 프로필 후속 갱신 실패:', error.message);
        });
    }
}

function readPendingInviteRef() {
    return normalizeInviteRefCode(localStorage.getItem(PENDING_REFERRAL_CODE_KEY));
}

function clearPendingInviteRef() {
    localStorage.removeItem(PENDING_REFERRAL_CODE_KEY);
}

function clearInviteRefFromUrl() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('ref') && !url.searchParams.has('card')) return;
    url.searchParams.delete('ref');
    url.searchParams.delete('card');
    url.searchParams.delete('src');
    window.history.replaceState({}, '', url.toString());
}

function normalizeCallableErrorCode(rawCode) {
    return String(rawCode || '').trim().toLowerCase();
}

function shouldClearInviteRefError(rawCode) {
    const code = normalizeCallableErrorCode(rawCode);
    return [
        'functions/not-found',
        'functions/invalid-argument',
        'functions/already-exists',
        'functions/failed-precondition',
        'functions/permission-denied'
    ].includes(code);
}

function getInviteLinkErrorMessage(rawCode) {
    const code = normalizeCallableErrorCode(rawCode);
    if (code === 'functions/not-found') return isEnglishLocale() ? 'We could not find a valid invite link.' : '유효한 초대 링크를 찾지 못했어요.';
    if (code === 'functions/invalid-argument') return isEnglishLocale() ? 'This is your own link, or the invite link cannot be used.' : '내 링크이거나 사용할 수 없는 초대 링크예요.';
    if (code === 'functions/already-exists') return isEnglishLocale() ? 'You have already used this invite link.' : '이미 이 초대 링크를 사용했어요.';
    if (code === 'functions/failed-precondition') return isEnglishLocale() ? 'This friend connection was already handled.' : '이미 처리된 친구 연결이에요.';
    if (code === 'functions/permission-denied') return isEnglishLocale() ? 'You do not have permission to use this invite link.' : '이 초대 링크를 처리할 권한이 없어요.';
    return isEnglishLocale() ? 'Something went wrong with the invite link. Please try again shortly.' : '초대 링크 처리 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.';
}

async function maybePromptExistingMemberInviteFriendship(code) {
    const uid = auth.currentUser?.uid;
    const fn = httpsCallable(functions, 'acceptInviteLinkFriendship');

    try {
        const preview = await fn({ referralCode: code, previewOnly: true });
        const previewData = preview.data || {};
        const inviterName = previewData.inviterName || (isEnglishLocale() ? 'your friend' : '친구');

        if (previewData.status === 'self') {
            showToast(isEnglishLocale() ? 'This is your own invite link. Send it to a friend.' : '내 초대 링크예요. 친구에게 보내보세요.');
            clearPendingInviteRef();
            clearInviteRefFromUrl();
            return false;
        }

        if (previewData.status === 'already_active') {
            showToast(isEnglishLocale() ? 'You are already connected as friends.' : '이미 친구로 연결되어 있어요.');
            clearPendingInviteRef();
            clearInviteRefFromUrl();
            return true;
        }

        const confirmMessage = previewData.status === 'pending_to_active'
            ? (isEnglishLocale()
                ? `Connect with ${inviterName} as friends now?\nAny pending request will be turned into a connection.`
                : `${inviterName}님과 바로 친구로 연결할까요?\n기존 요청이 있으면 바로 연결로 바뀝니다.`)
            : (isEnglishLocale()
                ? `Connect with ${inviterName} as friends?\nThe invite link connects you right away.`
                : `${inviterName}님과 친구로 연결할까요?\n초대 링크로 바로 친구 연결이 완료됩니다.`);

        const confirmed = await askConfirm({
            text: confirmMessage,
            okLabel: isEnglishLocale() ? 'Connect' : '친구로 연결',
            tone: 'go'
        });
        // 창을 보는 사이 다른 계정으로 바뀌었으면 연결하지 않는다.
        if (auth.currentUser?.uid !== uid) return false;
        if (!confirmed) {
            clearPendingInviteRef();
            clearInviteRefFromUrl();
            return false;
        }

        const result = await fn({ referralCode: code });
        const resultData = result.data || {};
        showToast(resultData.status === 'already_active'
            ? (isEnglishLocale() ? 'You are already connected as friends.' : '이미 친구로 연결되어 있어요.')
            : (isEnglishLocale() ? `You are now friends with ${inviterName}.` : `${inviterName}님과 친구 연결이 완료됐어요.`));

        clearPendingInviteRef();
        clearInviteRefFromUrl();

        try {
            if (window.loadMyFriendships) await window.loadMyFriendships(true);
            if (window.loadGalleryData) await window.loadGalleryData(true);
            if (window.updateAssetDisplay) window.updateAssetDisplay();
            if (window.renderDashboard) window.renderDashboard();
        } catch (_) {}

        return true;
    } catch (error) {
        console.error('existing member invite-link error:', error);
        showToast(getInviteLinkErrorMessage(error.code || error.message));
        if (shouldClearInviteRefError(error.code || error.message)) {
            clearPendingInviteRef();
            clearInviteRefFromUrl();
        }
        return false;
    }
}

async function maybeHandleInviteLinkAfterAuth(user, userData = {}, options = {}) {
    const code = readPendingInviteRef();
    if (!code) return false;

    const ownCode = normalizeInviteRefCode(userData?.referralCode);
    if (ownCode && ownCode === code) {
        showToast(isEnglishLocale() ? 'This is your own invite link. Send it to a friend.' : '내 초대 링크예요. 친구에게 보내보세요.');
        clearPendingInviteRef();
        clearInviteRefFromUrl();
        return false;
    }

    const isNewUser = options.isNewUser === true;
    if (isNewUser && !userData?.referredBy) {
        try {
            const processReferral = httpsCallable(functions, 'processReferralSignup');
            const result = await processReferral({ code });
            const bonus = Number(result.data?.bonus || 0);
            showToast(bonus > 0
                ? `초대 보너스 ${bonus}P와 친구 연결이 완료됐어요.`
                : '초대 링크가 적용되고 친구 연결이 완료됐어요.');
            clearPendingInviteRef();
            clearInviteRefFromUrl();
            try {
                if (window.loadMyFriendships) await window.loadMyFriendships(true);
                if (window.loadGalleryData) await window.loadGalleryData(true);
                if (window.updateAssetDisplay) window.updateAssetDisplay();
                if (window.renderDashboard) window.renderDashboard();
            } catch (_) {}
            return true;
        } catch (error) {
            console.error('new member invite-link error:', error);
            showToast(getInviteLinkErrorMessage(error.code || error.message));
            if (shouldClearInviteRefError(error.code || error.message)) {
                clearPendingInviteRef();
                clearInviteRefFromUrl();
            }
            return false;
        }
    }

    return maybePromptExistingMemberInviteFriendship(code);
}

// 페이지 로드 시 ref 파라미터 저장(초대 링크)
const _refCode = getInviteRefFromUrl();
if (_refCode) {
    persistPendingInviteRef(_refCode);
}

// ===== 제휴 전용 앱 커버 — 런비커스 (2026-11-20, js/partner-cover.js) =====
//
// 런비커스 모임 링크로 새로 가입하면 커버를 켜고 서버가 모임에 넣는다(첫 4주 참가비 면제).
// 앞부분(커버 켜기)은 기다리지 않고 바로 해서, 곧이어 뜨는 가입 안내가 달리기판으로 보이게 한다.
let _partnerCoverUserData = null;
// 내 초대 코드. 런비커스 안내 탭의 「친구에게 나누기」 링크(/i/CODE?g=runbickers)에 넣는다(2026-11-22 대표).
let _myReferralCode = '';
window.getMyReferralCode = async () => {
    if (_myReferralCode) return _myReferralCode;
    _myReferralCode = await ensureSignedInUserReferralCode({});
    return _myReferralCode;
};

// 2026-11-22 대표: 가입하자마자 모임에 넣지 않는다. 가입 안내 → 모임 창의 「특별 초대 0P 참여」를 누르게 하고,
// 누르면 서버가 모임에 넣고 커버를 켠다(js/app-core.js joinHabitGroup → notePartnerCoverStarted). 여기서는 커버 상태만 맞춘다.
async function handlePartnerCoverAfterAuth(user, userData = {}, { serverConfirmed = true } = {}) {
    _partnerCoverUserData = userData;
    {
        let state = resolvePartnerCoverState(userData);
        const remembered = readRememberedPartnerCover();
        // 서버에서 확인하지 못한 회원 문서(기기 쪽 사본)에는 서버가 적은 partnerCover 가 빠져 있을 수 있다.
        if (state === 'none' && (remembered?.uid === user.uid || !serverConfirmed)) {
            // 이 기기는 이 계정이 커버를 쓴다고 기억한다. 기기 캐시의 회원 문서가 서버가 적은 partnerCover 보다
            // 오래됐을 수 있으니 서버에 다시 묻는다. 서버에 닿지 않으면 커버를 그대로 둔다(기본 앱으로 바꾸지 않는다).
            try {
                const fresh = await getDocFromServer(doc(db, 'users', user.uid));
                if (auth.currentUser?.uid !== user.uid) return 'none';
                userData = fresh.exists() ? (fresh.data() || {}) : {};
                state = resolvePartnerCoverState(userData);
            } catch (error) {
                // 이 기기가 기억하는 커버가 있으면 그대로 두고(기본 앱으로 바꾸지 않는다), 없으면 받은 문서대로 둔다.
                console.warn('[partnerCover] 서버 확인 실패:', error?.code || error?.message || error);
                if (remembered?.uid === user.uid) {
                    userData = { ...userData, partnerCover: { id: remembered.id, status: 'active' } };
                    state = 'active';
                }
            }
            _partnerCoverUserData = userData;
        }
        // 병원 건강수첩과 런비커스 앱은 한 번에 하나만(2026-11-22 대표 제보: /csr 로 들어가니 둘이 섞였다).
        // 둘 다 걸려 있으면 병원 화면을 먼저 둔다. 병원 연결을 끊으면 다음에 열 때 런비커스 앱으로 돌아온다.
        const clinicLinked = !!normalizeClinicSlug(userData?.clinicId);
        const coverId = state === 'none' || clinicLinked ? '' : userData.partnerCover.id;
        applyPartnerCover(coverId);
        rememberPartnerCover(user.uid, coverId);
        if (clinicLinked && state !== 'none') return 'clinic';
        if (state === 'ask') setTimeout(() => openPartnerCoverAsk(), 1200);
        return state;
    }
}

// 커버가 막 켜졌다(모임 창의 「특별 초대 0P 참여」).
function notePartnerCoverStarted(coverId) {
    console.info('[partnerCover] 커버 시작:', coverId);
    _partnerCoverUserData = { ...(_partnerCoverUserData || {}), partnerCover: { id: coverId, status: 'active' } };
    applyPartnerCover(coverId);
    rememberPartnerCover(auth.currentUser?.uid || '', coverId);
}
window.notePartnerCoverStarted = (coverId) => {
    notePartnerCoverStarted(coverId);
    if (coverId === RUNBICKERS_COVER_ID && auth.currentUser && !_partnerCoverUserData?.referredBy) {
        applyRunbickersInviteCode(auth.currentUser);
    }
};

// 런비커스 운영진(롤로님) 초대 코드를 넣는다. 이미 초대받았거나 코드가 없으면 서버가 거절한다 — 로그만 남긴다.
async function applyRunbickersInviteCode(user) {
    try {
        await httpsCallable(functions, 'processReferralSignup')({ code: RUNBICKERS_INVITE_CODE, source: 'habit_group' });
        console.info('[partnerCover] 런비커스 초대 코드 적용');
        window.updateAssetDisplay?.();
    } catch (error) {
        console.warn('[partnerCover] 런비커스 초대 코드 적용 안 됨:', error?.code || '', error?.message || error);
    }
}

function openPartnerCoverAsk() {
    const modal = document.getElementById('partner-cover-ask');
    if (!modal || !getActivePartnerCover()) return false;
    modal.style.display = 'flex';
    setTimeout(() => modal.querySelector('.first-record-primary')?.focus(), 0);
    return true;
}

async function decidePartnerCover(choice, { silent = false } = {}) {
    const modal = document.getElementById('partner-cover-ask');
    try {
        const response = await httpsCallable(functions, 'decidePartnerCover')({ choice });
        const status = response?.data?.status;
        if (modal) modal.style.display = 'none';
        if (status === 'released') {
            _partnerCoverUserData = null;
            applyPartnerCover('');
            rememberPartnerCover('', '');
            // 런비커스 가입 안내가 첫 습관을 「운동」으로 정해 두었다. 기본 앱·병원 앱에서는 기본값 「식단」으로 되돌린다
            // (2026-11-22 대표: 런비커스 앱에서 나와 병원에 가입했더니 「첫 기록」에 운동만 보였다).
            const uid = auth.currentUser?.uid;
            if (uid) {
                try {
                    await setDoc(doc(db, 'users', uid), { settings: { primaryHabit: 'diet' } }, { merge: true });
                } catch (error) {
                    console.warn('[partnerCover] 첫 습관 되돌리기 실패:', error?.code || error?.message || error);
                }
            }
            window._invalidateDashboardCache?.();
            if (document.getElementById('dashboard')?.classList.contains('active')) window.renderDashboard?.();
            if (!silent) {
                window.openTab?.('dashboard');
                showToast('🎉 해빛스쿨 전체 앱이 열렸어요. 식단·마음 기록도 해 보세요!');
            }
        } else if (choice === 'keep') {
            if (_partnerCoverUserData?.partnerCover) _partnerCoverUserData.partnerCover.keptAt = true;
            showToast('런비커스 앱 그대로 둘게요. 프로필의 「기본형」 에서 언제든 바꿀 수 있어요.');
        }
        return status || '';
    } catch (error) {
        console.error('[partnerCover] 선택 저장 실패:', error?.code || '', error?.message || error);
        showToast((error?.message && getLocale() === 'ko') ? error.message : '저장하지 못했어요. 잠시 뒤 다시 해 주세요.');
        return '';
    }
}

/**
 * 런비커스 안내 탭의 「기본 해빛스쿨로」와 프로필 「기본형」. 언제든 된다(2026-11-22 대표, 병원 앱처럼).
 * 달리기 모임은 그대로 이어진다. 바꿨으면 true.
 */
async function releasePartnerCover() {
    if (!getActivePartnerCover()) return true;
    // 이벤트(4주 모임)를 마친 뒤에 바꾼다(2026-11-24 대표). 14번을 채웠으면 바로 된다. 서버도 같은 규칙으로 막는다.
    if (!_partnerCoverUserData?.partnerCover?.completedAt) {
        let lockDate = '';
        try {
            lockDate = await window.getPartnerCoverReleaseLockDate?.() || '';
        } catch (error) {
            console.warn('[partnerCover] 4주 진행 확인 실패:', error?.code || error?.message || error);
        }
        if (lockDate) {
            const [, m, d] = lockDate.split('-');
            const day = `${Number(m)}.${Number(d)}`;
            await showNotice({ text: isEnglishLocale()
                ? `The Runbickers 4-week group runs until ${day}.\nKeep running with us — you can switch to the full Habit School app after it ends (or as soon as you complete 14 check-ins).`
                : `런비커스 4주 모임이 ${day}까지 진행 중이에요.
모임을 마친 뒤(또는 14번을 채우면 바로) 기본 해빛스쿨로 바꿀 수 있어요.` });
            return false;
        }
    }
    const question = isEnglishLocale()
        ? 'Switch to the full Habit School app?\nYou get the meals, mind and assets tabs. Your running group continues.'
        : '해빛스쿨 전체 앱으로 바꿀까요?\n식단·마음·자산 탭도 보여요. 달리기 모임은 그대로 이어져요.';
    const uid = auth.currentUser?.uid;
    if (!(await askConfirm({ text: question, okLabel: isEnglishLocale() ? 'Switch' : '바꾸기', tone: 'go' }))) return false;
    if (auth.currentUser?.uid !== uid) return false;
    return (await decidePartnerCover('release')) === 'released';
}
/**
 * 기본 앱에서 런비커스 앱으로 다시 들어간다(2026-11-24 대표: /run 으로 왔는데 이미 모임 회원이라 바꿀 길이 없었다).
 * 런비커스 모임에 참여 중인 회원만 된다(서버가 본다). 바꿨으면 true.
 */
// 같은 순간 두 번 불리면(링크 안내 + 단추) 하나만 서버에 보낸다(2026-11-24 운영: 0.5초 사이 두 번 불렸다).
let _enterPartnerCoverInFlight = null;
function enterPartnerCover(coverId = RUNBICKERS_COVER_ID, options = {}) {
    if (!_enterPartnerCoverInFlight) {
        _enterPartnerCoverInFlight = runEnterPartnerCover(coverId, options)
            .finally(() => { _enterPartnerCoverInFlight = null; });
    }
    return _enterPartnerCoverInFlight;
}
async function runEnterPartnerCover(coverId = RUNBICKERS_COVER_ID, { ask = true } = {}) {
    // 이미 런비커스 앱이면 창을 닫고 알려 준다 — 아무 반응이 없으면 고장 난 것 같다(2026-11-24 대표).
    if (getActivePartnerCover() === coverId) {
        window.closeHabitGroupDirectory?.();
        showToast(isEnglishLocale() ? 'You are already using the Runbickers app.' : '이미 런비커스 앱을 쓰고 있어요.');
        return true;
    }
    if (!auth.currentUser) return false;
    if (ask) {
        const question = isEnglishLocale()
            ? 'Switch to the Runbickers app?\nIt shows only the records, exercise and gallery tabs. You can switch back anytime.'
            : '런비커스 앱으로 바꿀까요?\n내 기록·운동·갤러리 탭만 보여요. 언제든 기본 해빛스쿨로 돌아올 수 있어요.';
        const askedUid = auth.currentUser.uid;
        if (!(await askConfirm({ text: question, okLabel: isEnglishLocale() ? 'Switch' : '바꾸기', tone: 'go' }))) return false;
        if (auth.currentUser?.uid !== askedUid) return false;
    }
    try {
        const response = await httpsCallable(functions, 'decidePartnerCover')({ choice: 'enter', partnerCover: coverId });
        if (response?.data?.status !== 'active') return false;
        notePartnerCoverStarted(coverId);
        // 기본 앱으로 바꿀 때 첫 습관을 「식단」으로 돌렸다. 런비커스 앱에서는 「운동」이다.
        const uid = auth.currentUser?.uid;
        if (uid) {
            try {
                await setDoc(doc(db, 'users', uid), { settings: { primaryHabit: 'exercise' } }, { merge: true });
            } catch (error) {
                console.warn('[partnerCover] 첫 습관 바꾸기 실패:', error?.code || error?.message || error);
            }
        }
        window._invalidateDashboardCache?.();
        window.closeHabitGroupDirectory?.();
        window.openTab?.('dashboard');
        showToast(isEnglishLocale() ? '🏃 Switched to the Runbickers app.' : '🏃 런비커스 앱으로 바꿨어요.');
        return true;
    } catch (error) {
        console.error('[partnerCover] 런비커스 앱으로 바꾸기 실패:', error?.code || '', error?.message || error);
        showToast((error?.message && getLocale() === 'ko') ? error.message : '바꾸지 못했어요. 잠시 뒤 다시 해 주세요.');
        return false;
    }
}
window.enterPartnerCover = (coverId, options) => enterPartnerCover(coverId, options);
window.decidePartnerCover = (choice) => decidePartnerCover(choice);
window.releasePartnerCover = () => releasePartnerCover();
window.isPartnerCoverMember = () => !!getActivePartnerCover();

// ===== 병원 링크 (병원 시범 운영, 2026-11-17) =====
//
// 병원 QR(`/app?clinic=joseph`)로 들어오면 초대 링크처럼 이 기기에 적어 두고, 로그인 뒤 회원 문서에
// clinicId·clinicLinkedAt 을 적는다. 새 가입·기존 회원 모두 같은 길이다. 병원은 이 기록을 보지 않는다
// (회원 문서는 본인과 관리자만 읽는다). 포인트·알림은 병원 연결과 묶지 않는다.
const _clinicSlugFromUrl = readClinicSlugFromSearch(window.location.search);
if (_clinicSlugFromUrl) {
    persistPendingClinic(_clinicSlugFromUrl);
}

function clearClinicFromUrl() {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(CLINIC_URL_PARAM)) return;
    url.searchParams.delete(CLINIC_URL_PARAM);
    window.history.replaceState(window.history.state, '', url.toString());
}

async function readClinicDoc(slug) {
    const id = normalizeClinicSlug(slug);
    if (!id) return null;
    const snap = await getDoc(doc(db, 'clinics', id));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

// 머리글 병원 이름 → 병원 소개, 소개 화면의 공유 단추 (index.html onclick).
window.openClinicIntro = () => openClinicIntro();
window.shareClinicIntro = () => shareClinicIntro({ toast: showToast });

/**
 * 병원 연결을 끊고 기본 해빛스쿨로 돌아간다(2026-11-18 대표).
 * 병원 소개 화면의 「병원 연결 끊고 기본 해빛스쿨로」 와 프로필 「기본형」 이 부른다.
 * 규칙은 clinicId·clinicLinkedAt 을 함께 지우는 것을 허용한다(isValidClinicLink). 병원 QR 을 다시 찍으면 다시 이어진다.
 * 끊었으면 true, 병원 회원이 아니거나 거절·실패하면 false.
 */
async function unlinkClinic({ confirmFirst = true } = {}) {
    const user = auth.currentUser;
    const clinic = getCurrentClinic();
    if (!user || !clinic) return false;
    if (confirmFirst) {
        const message = isEnglishLocale()
            ? `Leave ${clinic.name} and go back to regular Habit School?
Scan the clinic QR again to reconnect.`
            : `${clinic.name} 연결을 끊고 기본 해빛스쿨로 돌아갈까요?
병원 QR 을 다시 찍으면 다시 연결돼요.`;
        if (!(await askConfirm({ text: message, okLabel: t('clinic.unlink.ok') }))) return false;
    }
    try {
        await setDoc(doc(db, 'users', user.uid), {
            clinicId: deleteField(),
            clinicLinkedAt: deleteField()
        }, { merge: true });
    } catch (error) {
        console.error('[clinic] 병원 연결 끊기 실패:', error?.code || '', error?.message || error);
        showToast(isEnglishLocale() ? 'Could not leave the clinic. Please try again.' : '병원 연결을 끊지 못했어요. 잠시 뒤 다시 해 주세요.');
        return false;
    }
    console.info('[clinic] 병원 연결 끊음:', clinic.id);
    clearPendingClinic();
    renderClinicBanner(null);
    // 병원 칸(결과지·소개)에 있었다면 내 기록으로 돌아온다. 숨겼던 탭·소모임·친구 초대는 CSS 가 다시 보인다.
    window.openTab?.('dashboard');
    showToast(isEnglishLocale() ? 'Back to regular Habit School.' : '기본 해빛스쿨로 돌아왔어요.');
    return true;
}
window.unlinkClinic = (options) => unlinkClinic(options);
window.isClinicMember = () => !!getCurrentClinic();

// 병원 QR 로 들어왔는데 아직 로그인 전이면 로그인 화면을 병원 화면으로 바꾼다.
// 병원 문서는 공개 정보라 로그인 없이 읽힌다(firestore.rules clinics).
async function showClinicLoginBrand() {
    const slug = readPendingClinic();
    if (!slug) return;
    try {
        const clinic = await readClinicDoc(slug);
        if (auth.currentUser) return;
        renderClinicLogin(clinic);
    } catch (error) {
        console.warn('[clinic] 로그인 화면에 병원을 싣지 못했어요:', slug, error?.code || error?.message || error);
    }
}

// 로그인 여부가 정해지기를 기다리지 않는다. 처음 연 휴대폰은 "로그인 안 됨" 이 정해지기까지
// 길게는 20초가 넘게 걸리고(스테이징 실측 26초), 그동안 해빛스쿨 가입 선물 화면이 먼저 보였다.
// 로그인한 회원에게는 로그인 화면이 뜨지 않으므로 미리 칠해 두어도 보이지 않는다.
showClinicLoginBrand();

/**
 * 기다리는 병원 링크가 있으면 이 회원을 그 병원과 잇는다. 이 회원의 병원 id 를 돌려준다.
 * 다른 병원과 이미 이어져 있으면 바꿀지 먼저 묻는다.
 */
// 지금 연결된 병원은 서버에 직접 묻는다. 로그인 때 읽은 회원 문서는 이 기기의 캐시일 수 있다.
//
// 2026-11-18 대표: 요셉의원에 연결된 계정으로 참사랑 링크를 열었는데 "바꿀까요?" 없이 바뀌었다.
// 요셉의원 연결은 다른 기기(PC)에서 했고, 링크를 연 기기의 캐시에는 clinicId 가 없었다 — 그래서
// "연결 없음 → 바로 연결" 로 갔다. 서버 답을 못 들으면 정하지 않는다(undefined).
async function readServerClinicId(user) {
    try {
        const snap = await getDocFromServer(doc(db, 'users', user.uid));
        return normalizeClinicSlug(snap.exists() ? snap.data()?.clinicId : '');
    } catch (error) {
        console.warn('[clinic] 지금 연결된 병원을 서버에서 읽지 못했어요(보통 요청으로 다시):', error?.code || error?.message || error);
    }
    const viaRest = await readUserDocViaRest(user.uid);
    if (viaRest) return normalizeClinicSlug(viaRest.clinicId);
    return undefined;
}

async function maybeHandleClinicLinkAfterAuth(user, userData = {}) {
    const cachedClinicId = normalizeClinicSlug(userData?.clinicId);
    const pendingSlug = readPendingClinic();
    if (!pendingSlug) {
        clearPendingClinic();
        return cachedClinicId;
    }

    const currentClinicId = await readServerClinicId(user);
    if (currentClinicId === undefined) {
        // 지금 연결을 모르면 묻지도 쓰지도 않는다. 기다리는 링크는 남겨 다음에 다시 본다.
        console.warn('[clinic] 지금 연결된 병원을 몰라 병원 연결을 미룹니다:', pendingSlug);
        return cachedClinicId;
    }

    let clinic = null;
    try {
        clinic = await readClinicDoc(pendingSlug);
    } catch (error) {
        // 연결이 불안해 못 읽은 것이다. 기다리는 링크는 지우지 않고 다음 로그인에 다시 본다.
        console.warn('[clinic] 병원 정보를 읽지 못했어요:', pendingSlug, error?.code || error?.message || error);
        return currentClinicId;
    }

    const decision = decideClinicLink({ pendingSlug, currentClinicId, clinic });
    // 기다리는 링크는 답이 정해졌을 때만 지운다(없는 병원·이미 연결·거절·저장 성공).
    // 저장이 실패하면 남겨 두어 다음에 앱을 열 때 다시 시도한다 — QR 을 다시 찍으러 병원에 갈 일이 없게.
    const finishPending = () => {
        clearPendingClinic();
        clearClinicFromUrl();
    };

    if (decision === 'invalid') {
        finishPending();
        console.warn('[clinic] 없는 병원 링크:', pendingSlug);
        showToast(isEnglishLocale()
            ? 'We could not find that clinic link. Please ask the clinic for the QR again.'
            : '병원 링크를 찾지 못했어요. 병원에서 받은 QR 을 다시 찍어 주세요.');
        return currentClinicId;
    }
    if (decision !== 'link' && decision !== 'confirm') {
        finishPending();
        return currentClinicId;
    }

    if (decision === 'confirm') {
        const currentClinic = await readClinicDoc(currentClinicId).catch(() => null);
        const currentName = String(currentClinic?.name || currentClinicId);
        const message = isEnglishLocale()
            ? `Switch to ${clinic.name}?\nYou are linked to ${currentName} now.`
            : `${clinic.name}(으)로 바꿀까요?\n지금 연결된 병원은 ${currentName}이에요.`;
        if (!(await askConfirm({ text: message, okLabel: isEnglishLocale() ? 'Switch' : '바꾸기', tone: 'go' }))) {
            finishPending();
            return currentClinicId;
        }
    }

    // 런비커스 앱을 쓰고 있으면 병원 건강수첩으로 바꿀지 먼저 묻는다(한 번에 하나만, 2026-11-22).
    if (getActivePartnerCover()) {
        const message = isEnglishLocale()
            ? `Switch to the ${clinic.name} Health Notebook?\nYou are using the Runbickers app now. Your running group continues.`
            : `${clinic.name} 건강수첩으로 바꿀까요?\n지금은 런비커스 앱을 쓰고 있어요. 런비커스 모임은 그대로 이어져요.`;
        if (!(await askConfirm({ text: message, okLabel: isEnglishLocale() ? 'Switch' : '바꾸기', tone: 'go' }))) {
            finishPending();
            return currentClinicId;
        }
        if (auth.currentUser?.uid !== user.uid) return currentClinicId;
        if ((await decidePartnerCover('release', { silent: true })) !== 'released') return currentClinicId;
    }

    // 확인 창을 보는 사이 다른 계정으로 바뀌었으면 쓰지 않는다.
    if (auth.currentUser?.uid !== user.uid) return currentClinicId;

    try {
        await setDoc(doc(db, 'users', user.uid), {
            clinicId: pendingSlug,
            clinicLinkedAt: serverTimestamp()
        }, { merge: true });
    } catch (error) {
        // 삼키지 않는다. 규칙에 clinicId 가 없거나 배포되지 않았으면 여기서 거부된다(2026-08 동의 기록 사고).
        console.error('[clinic] 병원 연결 저장 실패 — firestore.rules 의 clinicId 허용과 규칙 배포를 확인하세요:',
            error?.code || '', error?.message || error);
        showToast(isEnglishLocale()
            ? 'Could not save the clinic link. We will try again next time you open the app.'
            : '병원 연결을 저장하지 못했어요. 다음에 앱을 열면 다시 시도할게요.');
        return currentClinicId;
    }
    finishPending();

    console.info('[clinic] 병원 연결 저장:', pendingSlug);
    showToast(isEnglishLocale() ? `Linked to ${clinic.name}.` : `${clinic.name} 연결이 끝났어요.`);
    renderClinicBanner(clinic);
    return pendingSlug;
}

/** 앱 위쪽 병원 띠. 연결된 병원이 없으면 숨긴다. */
async function applyClinicBanner(user, clinicId) {
    const id = normalizeClinicSlug(clinicId);
    if (!id) {
        renderClinicBanner(null);
        return;
    }
    try {
        const clinic = await readClinicDoc(id);
        if (auth.currentUser?.uid !== user.uid) return;
        renderClinicBanner(clinic);
    } catch (error) {
        console.warn('[clinic] 병원 띠를 그리지 못했어요:', id, error?.code || error?.message || error);
    }
}

// ===== 처음 어디서 왔는가 =====
//
// 2026-09-27: 가입 기록에 남는 출처가 초대자(referredBy) 하나뿐이라, 틱톡·유튜브·
// 블로그 중 무엇이 사람을 데려오는지 알 수 없었다. 이 기기로 처음 들어온 순간의
// 꼬리표·이전 사이트·인앱 브라우저를 한 번만 적어 두고, 가입할 때 회원 문서
// settings.signupSource 에 옮긴다. 이름·이메일 같은 개인 정보는 담지 않는다.
const FIRST_TOUCH_KEY = 'habitschoolFirstTouch';

// 인앱 판별은 browser-detect.js 한 곳에서만 한다.
function detectInAppSource(ua = navigator.userAgent || '') {
    return window.HabitSchoolBrowserDetect?.inAppSource?.(ua) || '';
}

function buildFirstTouch(loc = window.location, referrer = document.referrer, ua = navigator.userAgent) {
    const params = new URLSearchParams(loc.search);
    const clip = (value, max) => String(value || '').toLowerCase().replace(/[^a-z0-9._:/-]/g, '').slice(0, max);
    let referrerHost = '';
    try {
        referrerHost = referrer ? new URL(referrer).hostname : '';
    } catch (_) { }
    if (referrerHost === loc.hostname) referrerHost = '';
    const record = {
        src: clip(params.get('src') || params.get('utm_source'), 20),
        medium: clip(params.get('utm_medium'), 20),
        campaign: clip(params.get('utm_campaign'), 40),
        ref: normalizeInviteRefCode(params.get('ref')),
        referrer: clip(referrerHost, 60),
        app: detectInAppSource(ua),
        path: clip(loc.pathname, 30),
        at: new Date().toISOString()
    };
    Object.keys(record).forEach((key) => { if (!record[key]) delete record[key]; });
    return record;
}

function rememberFirstTouch() {
    try {
        if (localStorage.getItem(FIRST_TOUCH_KEY)) return;
        localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(buildFirstTouch()));
    } catch (_) { }
}

function readFirstTouch() {
    try {
        const parsed = JSON.parse(localStorage.getItem(FIRST_TOUCH_KEY) || 'null');
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
        return null;
    }
}

rememberFirstTouch();

// 초대 링크로 들어왔는지는 URL을 정리한 뒤에도 알아야 하므로 따로 기억한다.
const _arrivedViaInviteLink = !!_refCode;
let _inviteLandingTracked = false;

function trackInviteLinkLanding(isSignedIn) {
    if (!_arrivedViaInviteLink || _inviteLandingTracked) return;
    _inviteLandingTracked = true;
    // status로 회원/비회원 유입을 나눈다. 자유 텍스트나 코드 자체는 보내지 않는다.
    trackProductEvent('invite_link_landing', {
        status: isSignedIn ? 'success' : 'empty',
        entry_point: 'invite_link',
        locale: isEnglishLocale() ? 'en' : 'ko',
        app_mode: getAppModeFromPath(window.location.pathname) === 'simple' ? 'simple' : 'default'
    });
}

// 초대 링크로 들어온 비로그인 방문자에게만 안내를 띄운다. 이미 회원이면
// 기존 친구 연결 흐름이 처리하므로 배너는 필요 없다.
function applyInviteLandingBanner(isSignedIn) {
    const banner = document.getElementById('invite-landing-banner');
    if (!banner) return;
    const shouldShow = _arrivedViaInviteLink && !isSignedIn;
    banner.hidden = !shouldShow;
    // 초대 배너가 같은 세 줄을 말한다. 두 번 보이지 않게 일반 안내를 접는다.
    const valuePoints = document.getElementById('login-value-points');
    if (valuePoints) valuePoints.hidden = shouldShow;
    if (shouldShow) {
        showInvitedCardOnLanding();
        showInviterOnLanding();
    }
}

// 누가 초대했는지 보여 준다. 카톡 미리보기에는 "○○님이 초대했어요" 가 있는데
// 들어오면 "친구가 초대했어요" 만 남아, 방금 본 사람과의 연결이 끊겼다(2026-10-01).
let _inviterRequested = false;

async function showInviterOnLanding() {
    if (_inviterRequested || !_refCode) return;
    _inviterRequested = true;
    try {
        const fn = httpsCallable(functions, 'getInviteLandingInfo');
        const result = await fn({ code: _refCode });
        const info = result?.data || {};
        const name = String(info.inviterName || '').trim();
        if (!info.found || !name) return;
        const en = isEnglishLocale();
        const titleEl = document.querySelector('#invite-landing-banner .invite-landing-title');
        if (titleEl) titleEl.textContent = en ? `🎁 ${name} invited you` : `🎁 ${name}님이 초대했어요`;
        const days = Number(info.recordDays) || 0;
        const inviterEl = document.getElementById('invite-landing-inviter');
        if (inviterEl && days > 0) {
            inviterEl.textContent = en
                ? `${name} has recorded ${days} days on Habit School.`
                : `${name}님은 해빛스쿨에서 ${days}일을 기록했어요.`;
            inviterEl.hidden = false;
        }
        const pointEl = document.querySelector('#invite-landing-banner [data-i18n="invite.point3"]');
        if (pointEl) {
            pointEl.textContent = en
                ? `🤝 Cheer each other on with ${name}`
                : `🤝 ${name}님과 서로 기록을 보며 응원해요`;
        }
    } catch (error) {
        // 이름을 못 불러와도 초대는 그대로 성립한다. 기본 문구가 남는다.
        console.warn('초대한 사람 정보 로드 실패:', error?.message || error);
    }
}

// 카톡에서 카드를 보고 눌러 들어왔는데 로그인 화면만 덩그러니 나오면, 방금 본
// 그 카드와의 연결이 끊긴다. 미리보기 함수가 주소에 실어 준 토큰으로 같은
// 이미지를 한 번 더 보여 준다. 토큰은 방문자가 이미 들고 있던 값이다.
let _invitedCardRequested = false;

async function showInvitedCardOnLanding() {
    if (_invitedCardRequested) return;
    const cardEl = document.getElementById('invite-landing-card');
    if (!cardEl) return;

    const token = String(new URLSearchParams(window.location.search).get('card') || '').trim();
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return;
    _invitedCardRequested = true;

    try {
        const fn = httpsCallable(functions, 'getSharedCardImage');
        const result = await fn({ token });
        const imageUrl = String(result?.data?.imageUrl || '').trim();
        if (!imageUrl) return;
        // 이미지가 실제로 뜨는 걸 확인한 뒤에 보인다. 깨진 아이콘이 뜨느니 없는 게 낫다.
        cardEl.onload = () => { cardEl.hidden = false; };
        cardEl.onerror = () => { cardEl.hidden = true; };
        cardEl.src = imageUrl;
    } catch (error) {
        console.warn('초대 카드 미리보기 로드 실패:', error?.message || error);
    }
}

const CHATBOT_CONNECT_PENDING_KEY = 'pendingChatbotConnectToken';
const _chatbotConnectTokenFromUrl = String(new URLSearchParams(window.location.search).get('chatbotConnectToken') || '').trim();
if (_chatbotConnectTokenFromUrl) {
    localStorage.setItem(CHATBOT_CONNECT_PENDING_KEY, _chatbotConnectTokenFromUrl);
}

// WebView(인앱 브라우저) 감지 — 판정은 js/browser-detect.js 한 곳에서만 한다.
//
// 예전에는 이 파일이 패턴 목록을 따로 들고 있었고, pwa-install.js·webview-detect.js
// 에도 각각 다른 사본이 있었다. 2026-09-08 에 웨일을 한 목록에서만 빼는 바람에
// 남은 패턴이 계속 웨일을 잡았고, 사용자는 여전히 로그인 버튼을 보지 못했다.
function isWebView() {
    const detect = window.HabitSchoolBrowserDetect;
    // 공용 판정을 못 읽으면 **막지 않는다.** 잘못 막으면 로그인 버튼이 사라져
    // 되돌아올 방법이 없고, 잘못 통과시키면 팝업이 한 번 실패할 뿐이다.
    if (!detect || typeof detect.isInAppBrowser !== 'function') return false;
    return detect.isInAppBrowser();
}

// 로그인 화면의 30초 이야기 「아침 식탁」. 누를 때만 받고(preload=none), 끝나면
// 시작 버튼으로 눈을 보낸다. 한국어/영어 화면에 맞는 판을 고른다.
// 배경음악이 들어 있다. 소리는 꺼진 채 시작하고, 영상 오른쪽 위 단추를
// 누르면 켜진다(2026-09-30). 무음 판과 같은 주소를 쓰면 휴대폰이 받아 둔 무음 판을
// 그대로 틀어 단추를 눌러도 소리가 안 났다 — 음악 판은 파일 이름을 따로 쓴다.
// 2026-11-03: 이야기 영상이 로그인 화면과 소개 페이지 두 곳에 있다. 자리(place)마다 무대가 따로다 —
// 'login' 은 login-film-*, 'landing' 은 landing-film-*.
function syncLoginFilmSoundButton(video, place = 'login') {
    const button = document.getElementById(`${place}-film-sound`);
    if (!button || !video) return;
    const en = isEnglishLocale();
    button.textContent = video.muted ? '🔇' : '🔊';
    button.setAttribute('aria-pressed', video.muted ? 'true' : 'false');
    button.setAttribute('aria-label', video.muted
        ? (en ? 'Turn sound on' : '소리 켜기')
        : (en ? 'Turn sound off' : '소리 끄기'));
}

window.toggleLoginFilmSound = function toggleLoginFilmSound(place = 'login') {
    const video = document.getElementById(`${place}-film-video`);
    if (!video) return;
    video.muted = !video.muted;
    if (!video.muted) {
        video.volume = 1;
        if (video.paused) video.play().catch(() => {});
    }
    syncLoginFilmSoundButton(video, place);
};

// 이야기 두 편이 무대 하나(같은 <video>)를 나눠 쓴다. 「아빠의 자전거」(2026-10-01)는
// 내레이션·자막이 영상에 들어 있어 언어별 판을 따로 둔다(영어판 2026-10-02).
const LOGIN_FILMS = {
    breakfast: {
        src: () => `assets/film/breakfast_table_music_${isEnglishLocale() ? 'en' : 'ko'}.mp4`,
        poster: 'assets/film/breakfast_poster.jpg'
    },
    dad_bike: {
        // v7 (2026-10-02): new cut under a new name so phones never replay the cached older one
        src: () => `assets/film/dad_bike_v7_${isEnglishLocale() ? 'en' : 'ko'}.mp4`,
        poster: 'assets/film/dad_bike_poster.jpg'
    },
    mom_blood_sugar: {
        src: () => `assets/film/mom_blood_sugar_${isEnglishLocale() ? 'en' : 'ko'}.mp4`,
        poster: 'assets/film/mom_blood_sugar_poster.jpg'
    }
};

function showLoginFilmShelf(place = 'login') {
    const shelf = document.getElementById(`${place}-film-shelf`);
    const stage = document.getElementById(`${place}-film-stage`);
    if (stage) stage.hidden = true;
    if (shelf) shelf.hidden = false;
}

window.closeLoginFilm = function closeLoginFilm(place = 'login') {
    const video = document.getElementById(`${place}-film-video`);
    if (video) video.pause();
    showLoginFilmShelf(place);
};

window.playLoginFilm = function playLoginFilm(film = 'breakfast', place = 'login') {
    const shelf = document.getElementById(`${place}-film-shelf`);
    const stage = document.getElementById(`${place}-film-stage`);
    const video = document.getElementById(`${place}-film-video`);
    const spec = LOGIN_FILMS[film] || LOGIN_FILMS.breakfast;
    if (!shelf || !stage || !video) return;
    if (!video.dataset.bound) {
        video.dataset.bound = '1';
        video.muted = true;
        video.addEventListener('volumechange', () => syncLoginFilmSoundButton(video, place));
        video.addEventListener('ended', () => {
            showLoginFilmShelf(place);
            // 끝나면 그 자리의 시작 단추로 눈을 보낸다 — 소개 페이지는 맨 아래 "구글 계정으로 시작하기".
            const cta = place === 'landing'
                ? document.querySelector('.ko-final .ko-cta-primary')
                : document.getElementById('loginBtn');
            if (cta) {
                cta.scrollIntoView({ block: 'center', behavior: 'smooth' });
                cta.classList.remove('login-cta-pulse');
                void cta.offsetWidth;
                cta.classList.add('login-cta-pulse');
            }
        });
    }
    if (video.dataset.film !== film) {
        video.dataset.film = film;
        video.src = spec.src();
        video.poster = spec.poster;
    }
    shelf.hidden = true;
    stage.hidden = false;
    video.currentTime = 0;
    syncLoginFilmSoundButton(video, place);
    video.play().catch((error) => {
        // 자동 재생이 막힌 브라우저면 컨트롤을 보여 직접 누르게 한다.
        console.warn('[login film] 재생이 막혔다:', error?.message || error);
        video.controls = true;
    });
    try { trackProductEvent('login_film_play', { locale: isEnglishLocale() ? 'en' : 'ko', film, place }); } catch (_) {}
};

// 외부 브라우저로 열기(Android intent, iOS Safari fallback)
function openInExternalBrowser() {
    const currentUrl = window.location.href;
    const ua = navigator.userAgent || '';

    if (/android/i.test(ua)) {
        // Android: Chrome intent로 열기
        window.location.href = 'intent://' + currentUrl.replace(/https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;end;';
    } else if (/iphone|ipad|ipod/i.test(ua)) {
        // iOS: Safari로 열기 시도
        window.location.href = currentUrl;
    } else {
        window.open(currentUrl, '_system');
    }
}

// 구글 로그인
export function initAuth() {
    const loginBtn = document.getElementById('loginBtn');
    const webviewWarning = document.getElementById('webview-warning');

    window.startEnglishGoogleSignIn = function () {
        if (window._isPopupLogin) return;
        loginBtn?.click();
    };

    if (!loginBtn) {
        console.error('로그인 버튼을 찾을 수 없습니다.');
        return;
    }

    // 시작 상자 어디를 눌러도 로그인한다(2026-10-01). 버튼 자체와 링크는 제 일을 한다.
    const startCard = document.getElementById('login-start-card');
    if (startCard && !startCard.dataset.bound) {
        startCard.dataset.bound = '1';
        startCard.addEventListener('click', (event) => {
            if (event.target.closest('#loginBtn, a, button, input, label')) return;
            loginBtn.click();
        });
    }

    // WebView 감지 시 경고 표시
    if (isWebView()) {
        // 이 분기는 로그인 자체를 없앤다. 몇 명이 여기서 돌아가는지 모르면
        // 다음에도 원인을 추측하게 된다(2026-09-08 웨일 건).
        trackProductEvent('auth_browser_blocked');
        loginBtn.style.display = 'none';
        if (webviewWarning) {
            webviewWarning.style.display = 'block';
            const openBrowserBtn = document.getElementById('openExternalBrowser');
            if (openBrowserBtn) {
                openBrowserBtn.addEventListener('click', openInExternalBrowser);
            }
            const copyLinkBtn = document.getElementById('copyLinkBtn');
            if (copyLinkBtn) {
                copyLinkBtn.addEventListener('click', () => {
                    navigator.clipboard.writeText(window.location.href).then(() => {
                        showToast(isEnglishLocale() ? 'Link copied. Paste it into your browser!' : '링크가 복사되었습니다. 브라우저에 붙여넣기 해주세요!');
                    }).catch(() => {
                        // clipboard API ?ㅽ뙣 ???대갚
                        const textArea = document.createElement('textarea');
                        textArea.value = window.location.href;
                        document.body.appendChild(textArea);
                        textArea.select();
                        document.execCommand('copy');
                        document.body.removeChild(textArea);
                        showToast(isEnglishLocale() ? 'Link copied. Paste it into your browser!' : '링크가 복사되었습니다. 브라우저에 붙여넣기 해주세요!');
                    });
                });
            }
        }
        return;
    }

    if (shouldDeferLoggedOutShellForMediaPicker()) {
        window._isPopupLogin = true;
        applyMediaPickerAuthRecoveryShellUi(loginBtn);
    }

    bindPendingGoogleLoginRecovery();
    if (readPendingGoogleLoginState()) {
        setGoogleLoginPendingUi(loginBtn, true);
    }
    handleGoogleRedirectLoginResult(loginBtn).catch(() => {});

    // 원탭 창을 보고 닫은 사람이 다시 누르면 원탭을 또 띄우지 않고 예전 방식으로 간다.
    // 원탭이 마음에 안 들었던 사람에게 같은 창을 되풀이하지 않는다.
    let oneTapDeclined = false;

    loginBtn.addEventListener('click', async () => {
        if (window._isPopupLogin) {
            return;
        }
        const userAgent = navigator.userAgent || navigator.vendor || '';
        if (!oneTapDeclined && shouldTryGoogleOneTap({ userAgent, isStandalone: isStandalonePushMode(), overrideMode: readGoogleLoginModeOverride() })) {
            window._isPopupLogin = true;
            setGoogleLoginPendingUi(loginBtn, true);
            trackProductEvent('auth_start', {
                login_mode: 'onetap',
                entry_point: 'login_modal',
                locale: getLocale() === 'en' ? 'en' : 'ko',
                app_mode: 'default'
            });
            const oneTap = await tryGoogleOneTapSignIn();
            if (oneTap.ok) {
                trackGoogleLoginResult('onetap', 'success');
                bridgePopupLoginSuccess(oneTap.result?.user || null);
                if (isNewUserCredential(oneTap.result)) {
                    rememberPendingSignupOnboarding(oneTap.result.user);
                } else {
                    clearPendingSignupOnboarding();
                }
                return;
            }
            window._isPopupLogin = false;
            setGoogleLoginPendingUi(loginBtn, false);
            if (oneTap.cancelled) {
                oneTapDeclined = true;
                trackGoogleLoginResult('onetap', 'cancelled', oneTap.reason === 'skipped_after_view' ? 'onetap_closed' : 'user_cancelled');
                window.handleGuestAuthenticationFailure?.();
                return;
            }
            // 원탭을 못 띄웠다(브라우저에 구글 로그인이 없음, 쿨다운 등). 기존 방식으로.
            console.info('[원탭] 기존 로그인으로 넘어간다:', oneTap.reason);
            trackGoogleLoginResult('onetap', 'error', ['skipped_quick', 'not_displayed', 'no_signal'].includes(oneTap.reason) ? 'onetap_unavailable' : 'unknown');
            startFirebaseGoogleLogin(loginBtn, { forceRedirect: true });
            return;
        }
        startFirebaseGoogleLogin(loginBtn);
    });

    function startFirebaseGoogleLogin(loginBtn, { forceRedirect = false } = {}) {
        window._isPopupLogin = true;
        setGoogleLoginPendingUi(loginBtn, true);
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        // 원탭을 기다린 뒤라 사용자 동작이 끝났다. 팝업은 막히므로 redirect 로 간다.
        const loginMode = forceRedirect ? 'redirect' : getPreferredGoogleLoginMode();
        const useRedirectLogin = loginMode === 'redirect';
        persistPendingGoogleLoginState(loginMode);
        // 2026-09-07: 여기까지가 계측 공백이었다. auth_result 는 게스트 데모에서만
        // 나가고 있어서, 일반 로그인의 성공·실패·이탈을 아무도 볼 수 없었다.
        // auth_start 를 세고 auth_result 를 빼면 구글에 갔다가 돌아오지 않은
        // 사람이 남는다 — 어떤 지표에도 안 잡히던 손실이 그것이다.
        trackProductEvent('auth_start', {
            login_mode: loginMode,
            entry_point: 'login_modal',
            locale: getLocale() === 'en' ? 'en' : 'ko',
            app_mode: isStandalonePushMode() ? 'pwa' : 'default'
        });

        if (useRedirectLogin) {
            signInWithRedirect(auth, provider).catch(error => {
                trackGoogleLoginResult(loginMode, 'error', resolveGoogleLoginErrorKind(error));
                console.error('리디렉트 로그인 오류:', error.code, error.message, error);
                clearPendingGoogleLoginState();
                clearPendingGoogleLoginResetTimer();
                window._isPopupLogin = false;
                setGoogleLoginPendingUi(loginBtn, false);
                window.handleGuestAuthenticationFailure?.();

                let errorMsg = isEnglishLocale() ? 'Sign-in failed.' : '로그인에 실패했습니다.';
                if (error.code === 'auth/network-request-failed') {
                    errorMsg = isEnglishLocale() ? 'Network error. Please check your internet connection.' : '네트워크 오류가 발생했습니다. 인터넷 연결을 확인해주세요.';
                } else if (error.code === 'auth/unauthorized-domain') {
                    errorMsg = isEnglishLocale() ? 'This domain is not authorized. Please contact support.' : '이 도메인은 승인되지 않았습니다. 관리자에게 문의하세요.';
                }
                showToast(isEnglishLocale() ? `Error: ${errorMsg} [${error.code || 'unknown'}]` : `오류: ${errorMsg} [${error.code || 'unknown'}]`);
            });
            return;
        }

        signInWithPopup(auth, provider).then((result) => {
            trackGoogleLoginResult(loginMode, 'success');
            bridgePopupLoginSuccess(result?.user || null);
            if (isNewUserCredential(result)) {
                rememberPendingSignupOnboarding(result.user);
            } else {
                clearPendingSignupOnboarding();
            }
        }).catch(error => {
            console.error('로그인 오류:', error.code, error.message, error);

            if (error.message && (error.message.includes('disallowed_useragent') || error.message.includes('web-storage-unsupported'))) {
                clearPendingGoogleLoginState();
                clearPendingGoogleLoginResetTimer();
                setGoogleLoginPendingUi(loginBtn, false);
                showWebViewWarning();
                return;
            }

            if (error.code === 'auth/popup-closed-by-user') {
                trackGoogleLoginResult(loginMode, 'cancelled', 'user_cancelled');
                clearPendingGoogleLoginState();
                clearPendingGoogleLoginResetTimer();
                window._isPopupLogin = false;
                setGoogleLoginPendingUi(loginBtn, false);
                window.handleGuestAuthenticationFailure?.();
                return;
            }
            trackGoogleLoginResult(loginMode, 'error', resolveGoogleLoginErrorKind(error));
            clearPendingGoogleLoginState();
            clearPendingGoogleLoginResetTimer();
            window._isPopupLogin = false;
            setGoogleLoginPendingUi(loginBtn, false);
            window.handleGuestAuthenticationFailure?.();

            let errorMsg = isEnglishLocale() ? 'Sign-in failed.' : '로그인에 실패했습니다.';
            if (error.code === 'auth/popup-blocked') {
                errorMsg = isEnglishLocale() ? 'The pop-up was blocked. Please allow pop-ups in your browser settings.' : '팝업이 차단되었습니다. 브라우저 설정에서 팝업을 허용해주세요.';
            } else if (error.code === 'auth/network-request-failed') {
                errorMsg = isEnglishLocale() ? 'Network error. Please check your internet connection.' : '네트워크 오류가 발생했습니다. 인터넷 연결을 확인해주세요.';
            } else if (error.code === 'auth/unauthorized-domain') {
                errorMsg = isEnglishLocale() ? 'This domain is not authorized. Please contact support.' : '이 도메인은 승인되지 않았습니다. 관리자에게 문의하세요.';
            }
            showToast(isEnglishLocale() ? `Error: ${errorMsg} [${error.code || 'unknown'}]` : `오류: ${errorMsg} [${error.code || 'unknown'}]`);
        });
    }
}

// WebView寃쎄퀬 UI ?쒖떆 (?대갚??
function showWebViewWarning() {
    const loginBtn = document.getElementById('loginBtn');
    const webviewWarning = document.getElementById('webview-warning');
    if (loginBtn) loginBtn.style.display = 'none';
    if (webviewWarning) {
        webviewWarning.style.display = 'block';
        const openBrowserBtn = document.getElementById('openExternalBrowser');
        if (openBrowserBtn) {
            openBrowserBtn.addEventListener('click', openInExternalBrowser);
        }
        const copyLinkBtn = document.getElementById('copyLinkBtn');
        if (copyLinkBtn) {
            copyLinkBtn.addEventListener('click', () => {
                navigator.clipboard.writeText(window.location.href).then(() => {
                    showToast(isEnglishLocale() ? 'Link copied.' : '링크가 복사되었습니다.');
                }).catch(() => {
                    const ta = document.createElement('textarea');
                    ta.value = window.location.href;
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    document.body.removeChild(ta);
                    showToast(isEnglishLocale() ? 'Link copied.' : '링크가 복사되었습니다.');
                });
            });
        }
    }
}

// 이 기기에서 로그인했던 표시. index.html head 가 첫 화면 전에 읽어, 로그인 확인이 끝날
// 때까지 로그인 화면 대신 앱 화면을 보인다(html.auth-restoring). 화면만 정한다 —
// 권한은 하나도 주지 않는다. 로그아웃 판정이 나면 지워서 다음 사람에게는 로그인 화면이 바로 보인다.
const SIGNED_IN_HINT_STORAGE_KEY = 'habitschool-signed-in-hint-v1';

function rememberSignedInHint() {
    try {
        localStorage.setItem(SIGNED_IN_HINT_STORAGE_KEY, JSON.stringify({ at: Date.now() }));
    } catch (error) {
        console.warn('[auth] 로그인 표시를 남기지 못했다(다음에 열 때 로그인 화면이 잠깐 보인다):', error?.message || error);
    }
}

function forgetSignedInHint() {
    try {
        localStorage.removeItem(SIGNED_IN_HINT_STORAGE_KEY);
    } catch (error) {
        console.warn('[auth] 로그인 표시를 지우지 못했다:', error?.message || error);
    }
}

function endAuthRestoringShell({ signedOut = false } = {}) {
    const root = document.documentElement;
    root.classList.remove('auth-restoring');
    // 로그아웃이면 공유 사진을 받으러 가지 않는다(로그인 화면이 대신 뜬다).
    if (signedOut) {
        root.classList.remove('shared-import-waiting');
        // 대문(index.html head)을 걷어 로그인 화면이 바로 보이게 한다.
        window.__hideAppSplash?.('signed-out');
    }
}

// 로그인됐는데 내 기록 숫자가 늦게 올 때(새 기기라 저장해 둔 값이 없는 등) 대문을 붙잡아 두지 않는다.
// 숫자를 그리면 app-core.js 가 먼저 걷는다.
const APP_SPLASH_SIGNED_IN_FALLBACK_MS = 2500;

function applySignedInShellUi(user) {
    rememberSignedInHint();
    endAuthRestoringShell();
    // `/` 의 소개 페이지는 처음 온 사람 몫이다(index.html head). 로그인 표시가 지워졌을 뿐 로그인돼 있던
    // 사람이면 앱을 보여 준다. /welcome 은 주소가 소개 페이지라 그대로 둔다.
    if ((location.pathname.replace(/\/+$/, '') || '/') !== '/welcome') {
        document.documentElement.classList.remove('ko-landing');
    }
    // 로그인 창 위 소개 창도 처음 온 사람 몫이다(2026-11-21). 로그인 표시만 지워진 회원이면 걷고, 다시 띄우지 않게 적는다.
    if (document.documentElement.classList.contains('show-intro')) {
        document.documentElement.classList.remove('show-intro');
        try { localStorage.setItem('habitschool-intro-seen-v1', String(Date.now())); } catch (_) {}
    }
    setTimeout(() => window.__hideAppSplash?.('signed-in-fallback'), APP_SPLASH_SIGNED_IN_FALLBACK_MS);
    setEnglishAuthShellState('signed-in');
    setMediaPickerAuthRecoveryClass(false);
    const loginBtn = document.getElementById('loginBtn');
    setGoogleLoginPendingUi(loginBtn, false);

    const loginModal = document.getElementById('login-modal');
    if (loginModal) loginModal.style.display = 'none';

    const pointBadgeUi = document.getElementById('point-badge-ui');
    if (pointBadgeUi) pointBadgeUi.style.display = 'block';

    const dateUi = document.getElementById('date-ui');
    if (dateUi) dateUi.style.display = 'flex';
    // 기기 시간대가 한국이 아니면 날짜 옆에 KST 기준을 표시한다.
    if (typeof window.updateKstBasisBadge === 'function') window.updateKstBasisBadge();

    window._wasLoggedIn = true;
    window._userDisplayName = cleanPublicName(user?.displayName) || '사용자';

    const greetingEl = document.getElementById('user-greeting');
    if (greetingEl) {
        greetingEl.innerHTML = `<img src="icons/app-icon.svg" alt="" style="width:24px;height:24px;vertical-align:middle;margin-right:4px;">${escapeHtml(window._userDisplayName)}`;
        greetingEl.classList.add('profile-entry');
    }
}

function bridgePopupLoginSuccess(user) {
    applySignedInShellUi(user);

    let attempts = 0;
    const maxAttempts = 10;
    const tick = () => {
        if (auth.currentUser) return;
        attempts += 1;
        applySignedInShellUi(user);
        if (attempts < maxAttempts) {
            setTimeout(tick, 120);
        }
    };

    setTimeout(tick, 120);
}

function recoverPendingGoogleLoginUi() {
    const pendingState = readPendingGoogleLoginState();
    if (!pendingState || !auth.currentUser) return false;
    bridgePopupLoginSuccess(auth.currentUser);
    return true;
}

function bindPendingGoogleLoginRecovery() {
    if (_googleLoginRecoveryBound) return;
    _googleLoginRecoveryBound = true;

    const recover = () => {
        recoverPendingGoogleLoginUi();
    };

    window.addEventListener('pageshow', recover);
    window.addEventListener('focus', recover);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) recover();
    });
}

async function handleGoogleRedirectLoginResult(loginBtn) {
    const pendingState = readPendingGoogleLoginState();
    try {
        const result = await getRedirectResult(auth);
        if (result?.user) {
            trackGoogleLoginResult('redirect', 'success');
            clearPendingGoogleLoginResetTimer();
            bridgePopupLoginSuccess(result.user);
            if (isNewUserCredential(result)) {
                rememberPendingSignupOnboarding(result.user);
            } else {
                clearPendingSignupOnboarding();
            }
            clearPendingGoogleLoginState();
            return;
        }

        if (pendingState?.mode === 'redirect') {
            if (getPreferredGoogleLoginMode() !== 'redirect') {
                rememberPopupLoginFallback();
                clearPendingGoogleLoginState();
                clearPendingGoogleLoginResetTimer();
                window._isPopupLogin = false;
                setGoogleLoginPendingUi(loginBtn, false);
                return;
            }
            schedulePendingGoogleLoginReset(loginBtn);
            return;
        }
    } catch (error) {
        console.error('리디렉트 로그인 오류:', error.code, error.message, error);
        if (pendingState?.mode === 'redirect') {
            trackGoogleLoginResult('redirect', 'error', resolveGoogleLoginErrorKind(error));
            clearPendingGoogleLoginResetTimer();
            rememberPopupLoginFallback();
            clearPendingGoogleLoginState();
            let errorMsg = isEnglishLocale() ? 'Sign-in failed.' : '로그인에 실패했습니다.';
            if (error.code === 'auth/network-request-failed') {
                errorMsg = isEnglishLocale() ? 'Network error. Please check your internet connection.' : '네트워크 오류가 발생했습니다. 인터넷 연결을 확인해주세요.';
            } else if (error.code === 'auth/unauthorized-domain') {
                errorMsg = isEnglishLocale() ? 'This domain is not authorized. Please contact support.' : '이 도메인은 승인되지 않았습니다. 관리자에게 문의하세요.';
            }
            window._isPopupLogin = false;
            setGoogleLoginPendingUi(loginBtn, false);
            showToast(isEnglishLocale() ? `Error: ${errorMsg} [${error.code || 'unknown'}]` : `오류: ${errorMsg} [${error.code || 'unknown'}]`);
        }
    } finally {
        if (!auth.currentUser && pendingState?.mode !== 'redirect') {
            window._isPopupLogin = false;
            setGoogleLoginPendingUi(loginBtn, false);
        }
        if (pendingState && (!shouldKeepPendingGoogleRedirectRecovery(pendingState) || auth.currentUser)) {
            if (!auth.currentUser && pendingState.mode === 'redirect') {
                rememberPopupLoginFallback();
            }
            clearPendingGoogleLoginState();
        }
    }
}

function getVisibleAuthTabName() {
    const appMode = getAppModeFromPath(window.location.pathname);
    const validTabs = getAllowedTabsForMode(appMode);
    return validTabs.find(tabName => {
        const el = document.getElementById(tabName);
        return el && (el.style.display === 'block' || el.classList.contains('active'));
    }) || getDefaultTabForMode(appMode);
}

function scheduleVisibleTabBackgroundRefresh(user, initialDailyLoadPromise = Promise.resolve()) {
    const schedule = (delayMs, task) => {
        Promise.resolve(initialDailyLoadPromise).finally(() => {
            setTimeout(() => {
                if (auth.currentUser?.uid !== user.uid) return;
                task();
            }, delayMs);
        });
    };

    schedule(1200, () => {
        if (getVisibleAuthTabName() === 'gallery') {
            window.loadGalleryData?.();
        }
    });

    schedule(1800, () => {
        if (getVisibleAuthTabName() === 'assets') {
            window.updateAssetDisplay?.();
        }
    });
}

function getMediaPickerAuthRecoveryRemainingMs() {
    const storageRemaining = getStoredMediaPickerAuthRecoveryRemainingMs();
    try {
        const appCoreRemaining = Number(window.getHabitschoolMediaPickerRecoveryRemainingMs?.() || 0);
        return Math.max(0, appCoreRemaining, storageRemaining);
    } catch (_) {
        return storageRemaining;
    }
}

function shouldDeferLoggedOutShellForMediaPicker() {
    return getMediaPickerAuthRecoveryRemainingMs() > 0;
}

function getStoredMediaPickerAuthRecoveryRemainingMs(now = Date.now()) {
    const safeNow = Number(now) || Date.now();
    const stores = [];
    try {
        if (window.sessionStorage) stores.push(window.sessionStorage);
    } catch (_) {}
    try {
        if (window.localStorage) stores.push(window.localStorage);
    } catch (_) {}

    let remainingMs = 0;
    for (const store of stores) {
        try {
            const raw = store.getItem(MEDIA_PICKER_RECOVERY_STORAGE_KEY);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            const expiresAt = Number(parsed?.expiresAt || 0);
            if (!Number.isFinite(expiresAt) || expiresAt <= safeNow) {
                store.removeItem(MEDIA_PICKER_RECOVERY_STORAGE_KEY);
                continue;
            }
            remainingMs = Math.max(remainingMs, expiresAt - safeNow);
        } catch (_) {}
    }
    return remainingMs;
}

function setMediaPickerAuthRecoveryClass(isActive) {
    try {
        document.documentElement.classList.toggle('media-picker-auth-recovery', !!isActive);
    } catch (_) {}
}

function applyMediaPickerAuthRecoveryShellUi(loginBtn) {
    setMediaPickerAuthRecoveryClass(true);
    const loginModal = document.getElementById('login-modal');
    if (loginModal) loginModal.style.display = 'none';
    setGoogleLoginPendingUi(loginBtn, true);
}

function clearMediaPickerSignedOutRecoveryTimer() {
    if (_mediaPickerSignedOutRecoveryTimer) {
        clearTimeout(_mediaPickerSignedOutRecoveryTimer);
        _mediaPickerSignedOutRecoveryTimer = null;
    }
}

function scheduleMediaPickerSignedOutRecovery(callbacks) {
    clearMediaPickerSignedOutRecoveryTimer();
    const delayMs = Math.max(300, getMediaPickerAuthRecoveryRemainingMs() + 80);
    _mediaPickerSignedOutRecoveryTimer = setTimeout(() => {
        _mediaPickerSignedOutRecoveryTimer = null;
        if (auth.currentUser) return;
        handleSignedOutAuthState(callbacks);
    }, delayMs);
}

function handleSignedOutAuthState(callbacks) {
    forgetSignedInHint();
    endAuthRestoringShell({ signedOut: true });
    const loginBtn = document.getElementById('loginBtn');
    const pendingGoogleLoginState = readPendingGoogleLoginState();
    if (getPreferredGoogleLoginMode() !== 'redirect' && pendingGoogleLoginState?.mode === 'redirect') {
        rememberPopupLoginFallback();
        clearPendingGoogleLoginState();
    } else if (shouldKeepPendingGoogleRedirectRecovery(pendingGoogleLoginState)) {
        window._isPopupLogin = true;
        setGoogleLoginPendingUi(loginBtn, true);
        schedulePendingGoogleLoginReset(loginBtn);
        return;
    }

    if (shouldDeferLoggedOutShellForMediaPicker()) {
        window._isPopupLogin = true;
        applyMediaPickerAuthRecoveryShellUi(loginBtn);
        scheduleMediaPickerSignedOutRecovery(callbacks);
        return;
    }

    setMediaPickerAuthRecoveryClass(false);
    clearPendingGoogleLoginResetTimer();
    clearMediaPickerSignedOutRecoveryTimer();
    window._isPopupLogin = false;
    setGoogleLoginPendingUi(loginBtn, false);

    if (window.cleanupGalleryResources) {
        window.cleanupGalleryResources();
    }
    if (!isEnglishLocale() && window.restoreGuestDemoIfAvailable?.()) {
        window._wasLoggedIn = false;
        _pushTokenLinked = false;
        _pushTokenValue = '';
        window.clearPwaActionableBadge?.();
        if (callbacks && callbacks.onLogout) callbacks.onLogout();
        updateNotificationPermissionCard(null);
        return;
    }

    applyInviteLandingBanner(false);
    trackInviteLinkLanding(false);
    renderClinicBanner(null);
    showClinicLoginBrand();
    applyPartnerCover('');
    rememberPartnerCover('', '');
    _partnerCoverUserData = null;
    window.setAccountShareSettings?.(null);

    if (isEnglishLocale()) {
        setEnglishAuthShellState('signed-out');
    } else {
        document.getElementById('login-modal').style.display = 'flex';
    }
    document.getElementById('point-badge-ui').style.display = 'none';
    document.getElementById('date-ui').style.display = 'none';
    document.getElementById('user-greeting').innerHTML = '';
    document.getElementById('user-greeting').classList.remove('profile-entry');
    window._userDisplayName = null;
    window._blockedUsers = [];
    window.applyDietProgramUserData?.(null);

    // 로그아웃한 경우에만 갤러리 탭으로 이동(초기 cold start는 로그인 모달만 표시)
    if (window._wasLoggedIn && window.openTab) {
        window.openTab('gallery', false);
    }
    window._wasLoggedIn = false;
    _pushTokenLinked = false;
    _pushTokenValue = '';
    window.clearPwaActionableBadge?.();
    const pendingChatbotToken = String(localStorage.getItem(CHATBOT_CONNECT_PENDING_KEY) || '').trim();
    if (pendingChatbotToken && window.handleLoggedOutChatbotConnect) {
        setTimeout(() => {
            window.handleLoggedOutChatbotConnect();
        }, 80);
    }

    // 콜백 실행
    if (callbacks && callbacks.onLogout) {
        callbacks.onLogout();
    }
    updateNotificationPermissionCard(null);
}

// 보관 중이 아님을 확인한 계정. 같은 세션에서 다시 묻지 않는다.
const heldAccountGateCleared = new Set();

const formatHoldDate = (millis) => formatDate(new Date(millis), { month: 'long', day: 'numeric' });

/**
 * 탈퇴하며 30일 보관을 고른 계정이 다시 로그인했을 때 묻는다 — 되살리기, 지금 완전 삭제, 로그아웃.
 * 한국어·영어 앱이 같이 쓰므로 화면을 HTML 에 두지 않고 여기서 만든다.
 */
function showHeldAccountPrompt(user, purgeAtMillis) {
    // 대문이 이 질문 창을 덮지 않게 한다.
    window.__hideAppSplash?.('held-account');
    document.getElementById('held-account-modal')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'held-account-modal';
    overlay.className = 'wallet-modal-overlay';
    overlay.style.display = 'flex';
    overlay.innerHTML = `
        <div class="wallet-modal" role="dialog" aria-modal="true" aria-labelledby="held-account-title">
            <div class="wallet-modal-title" id="held-account-title"></div>
            <div class="wallet-modal-body"><p class="held-account-body"></p></div>
            <div class="wallet-modal-actions">
                <button type="button" class="wallet-modal-btn cancel" data-act="signout"></button>
                <button type="button" class="wallet-modal-btn confirm" data-act="restore"></button>
            </div>
            <button type="button" class="held-account-delete-now" data-act="delete"></button>
        </div>`;
    overlay.querySelector('.wallet-modal-title').textContent = t('profile.held.title');
    overlay.querySelector('.held-account-body').textContent = t('profile.held.body', { date: formatHoldDate(purgeAtMillis) });
    const restoreBtn = overlay.querySelector('[data-act="restore"]');
    const signOutBtn = overlay.querySelector('[data-act="signout"]');
    const deleteBtn = overlay.querySelector('[data-act="delete"]');
    restoreBtn.textContent = t('profile.held.restore');
    signOutBtn.textContent = t('profile.held.signOut');
    deleteBtn.textContent = t('profile.held.deleteNow');
    const setBusy = (busy) => [restoreBtn, signOutBtn, deleteBtn].forEach((btn) => { btn.disabled = busy; });

    restoreBtn.addEventListener('click', async () => {
        setBusy(true);
        restoreBtn.textContent = t('profile.held.restoring');
        try {
            await httpsCallable(functions, 'restoreMyAccount')({});
            // 보관 표시가 빠진 새 토큰을 받아야 다음 로그인에서 다시 묻지 않는다.
            await user.getIdToken(true);
            showToast(t('profile.held.restored'));
            setTimeout(() => location.reload(), 800);
        } catch (err) {
            console.error('계정 복구 오류:', err);
            showToast(t('profile.held.restoreFailed', { reason: serverErrorText(err, err) }));
            restoreBtn.textContent = t('profile.held.restore');
            setBusy(false);
        }
    });

    signOutBtn.addEventListener('click', async () => {
        setBusy(true);
        try { await signOut(auth); } catch (_) { }
        overlay.remove();
    });

    deleteBtn.addEventListener('click', async () => {
        if (!(await askConfirm({ text: t('profile.held.deleteNowConfirm'), okLabel: t('profile.held.deleteNowOk') }))) return;
        // 묻는 동안 다른 창에서 계정이 바뀌었으면 엉뚱한 계정을 지우지 않는다.
        if (auth.currentUser?.uid !== user.uid) { location.reload(); return; }
        setBusy(true);
        deleteBtn.textContent = t('profile.delete.inProgress');
        try {
            await httpsCallable(functions, 'deleteMyAccount')({ mode: 'now' });
            try { await signOut(auth); } catch (_) { }
            localStorage.clear();
            showToast(t('profile.delete.done'));
            setTimeout(() => location.reload(), 1500);
        } catch (err) {
            console.error('계정 삭제 오류:', err);
            showToast(t('profile.delete.failed', { reason: serverErrorText(err, err) }));
            deleteBtn.textContent = t('profile.held.deleteNow');
            setBusy(false);
        }
    });

    document.body.appendChild(overlay);
}

// 인증 상태 변경 리스너
export function setupAuthListener(callbacks) {
    const { todayStr } = getDatesInfo();

    const handleAuthState = (user) => {
        if (user) {
            // 로그인 전에 고른 앱 버전(기본형·라이트·English)이 있으면 그 주소로 옮긴다.
            // 화면을 더 그리기 전에 처리해야 잠깐 다른 버전이 비쳤다가 바뀌는 일이 없다.
            const pendingVersion = window.getPendingAppVersion?.();
            if (pendingVersion) {
                const targetPath = { ko: '/', en: '/en', app: '/app' }[pendingVersion];
                const here = String(location.pathname || '/').replace(/\/+$/, '') || '/';
                window.clearPendingAppVersion?.();
                if (targetPath && targetPath !== here && !(targetPath === '/en' && here === '/en/index.html')) {
                    location.replace(targetPath);
                    return;
                }
            }
            clearPendingGoogleLoginResetTimer();
            clearMediaPickerSignedOutRecoveryTimer();
            if (window._isPopupLogin) {
                window._isPopupLogin = false;
            }
            clearPendingGoogleLoginState();
            const guestAuthIntent = window.finishGuestDemoAuthentication?.(true)
                || window.getPendingGuestAuthIntent?.()
                || null;
            // 회원 문서를 읽기 전에도 '오늘' 이 맞도록, 이 기기에 기억한 회원 시간대부터 쓴다
            // (없으면 한국 시간). 아래에서 회원 문서가 오면 그 값으로 다시 맞춘다.
            window.restoreMemberTimeZone?.(user.uid);
            applySignedInShellUi(user);
            applyCachedSignedInPointBalance(user.uid);
            applyInviteLandingBanner(true);
            trackInviteLinkLanding(true);

            // 즉시 대시보드 열기(renderDashboard가 자체 데이터 로딩 수행)
            const params = new URLSearchParams(window.location.search);
            const urlTab = params.get('tab');
            const appEntryFocus = params.get('focus');
            const hashTab = window.location.hash.replace('#', '');
            const routeContext = getRouteContext(window.location.pathname);
            const appMode = routeContext.mode;
            const validTabs = getAllowedTabsForMode(appMode);
            const pendingChatbotToken = String(localStorage.getItem(CHATBOT_CONNECT_PENDING_KEY) || '').trim();
            const requestedTab = (guestAuthIntent?.tab && validTabs.includes(guestAuthIntent.tab))
                ? guestAuthIntent.tab
                : (urlTab && validTabs.includes(urlTab))
                ? urlTab
                : (hashTab && validTabs.includes(hashTab))
                    ? hashTab
                    : getDefaultTabForMode(appMode);
            const targetTab = normalizeTabForRoute(requestedTab, routeContext);
            if (window.openTab) {
                window.openTab(targetTab, false);
            }
            const initialDailyLoadPromise = window.loadDataForSelectedDate
                ? Promise.resolve(window.loadDataForSelectedDate(todayStr)).catch(onRefreshFailure('선택한 날짜 기록'))
                : Promise.resolve();
            // 지난 세션에서 서버까지 못 간 저장이 남아 있으면 여기서 이어서 올린다.
            setTimeout(() => {
                window.resumePendingOfflineSaves?.();
            }, 1200);
            if (window.refreshPwaActionableBadgeFromServer) {
                setTimeout(() => {
                    window.refreshPwaActionableBadgeFromServer(user).catch(onRefreshFailure('앱 배지'));
                }, 180);
            }
            if (window.flushOfflineOutbox) {
                initialDailyLoadPromise.finally(() => {
                    setTimeout(() => {
                        window.flushOfflineOutbox({ quiet: true }).catch(() => {});
                    }, 220);
                });
            }
            if (pendingChatbotToken || !window.handleAppEntryDeepLink) {
                // 공유 처리가 돌지 않는 길이다. head 가 켠 "가져오는 중" 이 남지 않게 끈다.
                document.documentElement.classList.remove('shared-import-waiting');
            }
            if (!pendingChatbotToken && window.handleAppEntryDeepLink) {
                const runAppEntryDeepLink = () => {
                    window.handleAppEntryDeepLink({ initialTab: targetTab }).catch(() => {});
                };
                if (appEntryFocus === 'health-connect-steps') {
                    initialDailyLoadPromise.finally(() => {
                        setTimeout(runAppEntryDeepLink, 80);
                    });
                } else if (appEntryFocus === 'shared-upload') {
                    // 회원이 공유한 사진을 기다리고 있다. 위에서 시작한 기록 읽기를 그대로 쓴다.
                    setTimeout(runAppEntryDeepLink, 0);
                } else {
                    setTimeout(runAppEntryDeepLink, 120);
                }
            }
            if (pendingChatbotToken && window.maybeHandleChatbotConnect) {
                setTimeout(() => {
                    window.maybeHandleChatbotConnect().catch(() => {});
                }, 120);
            }

            // 갤러리 + 지갑 데이터는 백그라운드 pre-fetch로 미리 로드
            scheduleVisibleTabBackgroundRefresh(user, initialDailyLoadPromise);

            // 백그라운드 사용자 문서 로드(닉네임, 코인, 프로필 업데이트)
            const userRef = doc(db, "users", user.uid);
            getDoc(userRef).then(async userDoc => {
                const { snap: resolvedUserDoc, data: resolvedUserData, serverConfirmed: userDocServerConfirmed } = await resolveLatestUserDocData(userRef, userDoc);
                // 회원 시간대(서버만 쓴다 — setMemberTimeZone). 없으면 한국 시간.
                window.applyMemberTimeZone?.(user.uid, resolvedUserData?.timeZone);
                // 새 회원인지는 "문서가 있는가" 가 아니라 "가입일이 적혀 있는가" 로 가른다.
                //
                // 2026-09-27: 9/21 이후 가입한 11명 모두 createdAt 도 referredBy 도 없었다.
                // 앱을 열자마자 도는 웹 기기 기록(recordWebPlatform, 9/20)이 이 자리보다
                // 먼저 회원 문서를 merge 로 만들었고, 여기서는 "문서가 있다 → 기존 회원" 이
                // 되어 가입일·초대 연결·첫 기록 축하를 모두 건너뛰었다. 초대 링크 클릭은
                // 늘었는데 초대 가입은 9/19 이후 0명이었다.
                // 가입 직후 문서에 다른 필드가 먼저 적히는 일은 또 생긴다. 그래서 문서의
                // 유무 대신, Firebase 계정이 막 만들어졌고 가입일이 비어 있는지를 본다.
                const accountCreatedMs = Date.parse(user.metadata?.creationTime || '');
                const isFreshAccount = Number.isFinite(accountCreatedMs)
                    && Date.now() - accountCreatedMs < NEW_ACCOUNT_WINDOW_MS;
                const missingSignupRecord = !resolvedUserData?.createdAt;
                const isNewUser = !resolvedUserDoc.exists() || (missingSignupRecord && isFreshAccount);
                // 이미 확인한 축하는 계정에 적혀 있다. 화면이 그려지기 전에
                // 알려 줘야 폰에서 확인한 배지가 새 기기에서 다시 뜨지 않는다.
                // 이 문서는 어차피 읽으므로 조회가 늘지 않는다.
                window.primeCelebratedAchievements?.(
                    user.uid,
                    resolvedUserData?.settings?.celebratedAchievements || []
                );
                const updateData = {
                    email: user.email || '',
                    displayName: cleanPublicName(user.displayName) || '사용자',
                    locale: getLocale()
                };
                if (isNewUser) {
                    updateData.createdAt = serverTimestamp();
                    // consents 는 여기서 만들지 않는다. 동의는 로그인 뒤에
                    // 계정 기준으로 받고(#reconsent-modal), 그 화면이 직접 쓴다.
                    // 로그인 화면에서 받으면 브라우저 단위가 되어, 로그아웃한
                    // 기기에서 다음 사람이 앞사람의 동의를 물려받는다.
                    // 동의는 받은 사실만으로는 증명이 안 된다. 무엇에, 언제,
                    // 어느 문서 버전에 동의했는지 남겨야 나중에 확인할 수 있다.
                    // 첫 기록 축하 화면의 표식은 가입 시점에 심는다. 예전에는
                    // 온보딩 완료 핸들러에서만 썼는데, 온보딩을 건너뛴 회원은
                    // 나중에 기록을 해도 이 화면을 못 봤다 — 200P 선물도,
                    // 2,000P 쿠폰까지 남은 거리도 보이지 않았다. 온보딩이
                    // 떴는지와 무관하게 첫 기록은 축하받아야 한다.
                    updateData.settings = {
                        firstRewardPending: true,
                        // 첫 방문 기록이 없으면(다른 기기에서 처음 본 경우 등) 지금 들어온 길을 적는다.
                        signupSource: readFirstTouch() || { ...buildFirstTouch(), late: true }
                    };
                } else if (missingSignupRecord && Number.isFinite(accountCreatedMs)) {
                    // 위 사고로 가입일이 빠진 회원. 계정이 만들어진 실제 시각으로 채운다.
                    updateData.createdAt = new Date(accountCreatedMs);
                }
                // 이 쓰기를 통째로 삼키면 안 된다. 여기에 신규 회원의 동의 기록이 실려
                // 있는데, Firestore 규칙에 consents 가 없던 동안 계속 거부됐고 아무도
                // 몰랐다. 562명 중 동의 기록을 가진 사람이 0명이 되고서야 드러났다.
                // 로그인 자체는 막지 않되, 실패했다는 사실은 남긴다.
                await setDoc(userRef, updateData, { merge: true }).catch((error) => {
                    console.error('회원 문서 저장 실패:', error?.code || '', error?.message || error);
                    if (updateData.consents) {
                        console.error('동의 기록이 저장되지 않았습니다. Firestore 규칙에 consents 가 있는지 확인하세요.');
                    }
                });
                // 신규든 기존이든 같은 관문을 지난다. 동의 여부는 이 계정의
                // Firestore 기록으로만 판단하므로, 브라우저를 바꾸거나 로그아웃해도
                // 한 번 동의한 사람에게 다시 묻지 않는다.
                if (needsConsentRefresh({ ...resolvedUserData, ...updateData })) {
                    // 서버 확인이 끝날 때까지 가입 안내(첫 식단 사진)는 기다린다 — 아래 설명.
                    holdOnboardingForConsentCheck();
                    setTimeout(() => {
                        if (auth.currentUser?.uid !== user.uid) {
                            releaseOnboardingAfterConsentCheck({ gateOpened: false });
                            return;
                        }
                        // 2026-09-21 제보: "앱을 열자마자 약관 동의 뜨는데 새로고침
                        // 하니까 안 떠." 정확한 관찰이다. 앱을 처음 열 때는 연결이
                        // 아직 덜 서서 캐시가 답하고, 새로고침 때는 이미 선 연결로
                        // 서버가 답한다. **동의 여부를 캐시에 물으면 안 된다.**
                        //
                        // 예전에는 이 검사가 firstTime 일 때만 걸렸다. 그래서
                        // "기록이 아예 없다" 는 캐시 답은 막았지만 "판본이 낡았다" 는
                        // 캐시 답은 그대로 통과해 창을 띄웠다. 둘 다 모르는 것이다.
                        // 동의가 빠져 보이면 resolveLatestUserDocData 가 반드시 서버에 직접
                        // 묻는다. 그 물음이 답을 받았을 때만 창을 띄운다 (위 설명).
                        // 서버 답을 받았다는 표시도 틀린 적이 있다(9/24, 9/26). 창을
                        // 열지는 서버 함수가 직접 읽은 기록으로 정한다.
                        openConsentGateIfServerAgrees(user, userDocServerConfirmed ? 'login' : 'login-unconfirmed');
                    }, 900);
                }
                const ud = {
                    ...resolvedUserData,
                    ...updateData
                };
                // 런비커스 전용 앱 커버. 회원 문서를 받자마자 한다 — 예전에는 알림·초대 코드·화면 준비처럼 네트워크를
                // 기다리는 단계 뒤에 있어, 그중 하나가 늦거나 실패하면 커버가 켜지지 않았다(2026-11-22 운영 제보).
                // /run 링크 안내(js/app-core.js openRunbickersLinkForMember)가 이 일을 기다렸다가 묻는다.
                window.partnerCoverReady = handlePartnerCoverAfterAuth(user, ud, { isNewUser, serverConfirmed: userDocServerConfirmed })
                    .catch((error) => console.error('[partnerCover] 처리 오류:', error?.message || error));
                if (isNewUser) {
                    rememberPendingSignupOnboarding(user);
                    window.prepareGuestOnboarding?.();
                }
                const ensuredReferralCode = await ensureSignedInUserReferralCode(ud);
                if (ensuredReferralCode) {
                    ud.referralCode = ensuredReferralCode;
                }
                _myReferralCode = normalizeInviteRefCode(ud.referralCode);
                const cachedPoints = readCachedSignedInPointBalance(user.uid);
                if (resolvedUserDoc.metadata?.fromCache && Number(resolvedUserData.coins || 0) === 0 && cachedPoints != null && cachedPoints > 0) {
                    ud.__preferCachedPoints = true;
                }

                await hydratePushTokenLinkState(user, ud);
                updateNotificationPermissionCard(user);
                if (Notification.permission === 'granted') {
                    setTimeout(() => {
                        syncCurrentPushState(user).catch(onRefreshFailure('푸시 상태'));
                    }, 400);
                }

                // 복귀 보너스는 서버 트리거가 조용히 넣는다. 알리지 않으면 받은 줄도
                // 모르고, 그러면 그 포인트는 돌아오게 만드는 힘을 하나도 갖지 못한다.
                // 한 번 알리고 표시를 지운다.
                announceComebackBonus(user, ud?.comebackBonusNotice);

                // 건강정보(민감정보) 동의 상태를 화면에 반영한다.
                // 기존 가입자는 consents가 아예 없으므로 동의하지 않은 것으로 본다 —
                // 받은 적 없는 동의를 있다고 보면 안 된다.
                window._sensitiveConsentAgreed = ud?.consents?.sensitive?.agreed === true;
                window.applySensitiveConsentGate?.();

                // 회원 공개 설정(갤러리). 한 번 고르면 지난·앞으로의 기록 모두에 쓴다(2026-11-18).
                window.setAccountShareSettings?.(ud?.settings?.shareSettings);
                await applySignedInUserUi(user, ud);
                updateProfileLanguagePanel();

                if (isNewUser) {
                    // 동의를 받아야 하는 계정이면 온보딩은 동의 뒤로 미룬다.
                    // submitReconsent 가 끝나면 다시 부른다.
                    setTimeout(() => {
                        if (window.__HABITSCHOOL_CONSENT_GATE_OPEN__ || window.__HABITSCHOOL_CONSENT_CHECK_PENDING__) return;
                        window.checkOnboarding?.();
                    }, 0);
                } else if (guestAuthIntent) {
                    setTimeout(() => window.resumeGuestIntentForExistingUser?.(), 80);
                }

                // 가입일이 빠진 회원은 위 사고로 초대 연결을 못 받은 사람이다. 그 기기에
                // 초대 코드가 남아 있으면 지금이라도 이어 준다(서버가 중복은 막는다).
                await maybeHandleInviteLinkAfterAuth(user, ud, {
                    isNewUser: isNewUser || missingSignupRecord
                }).catch(() => {});

                // 병원 QR 로 들어왔으면 잇고, 이어진 병원이 있으면 앱 위쪽에 띠를 보여 준다.
                maybeHandleClinicLinkAfterAuth(user, ud)
                    .then((clinicId) => applyClinicBanner(user, clinicId))
                    .catch((error) => console.error('[clinic] 병원 연결 처리 오류:', error?.message || error));

                if (ud.adminFeedback && ud.feedbackDate) {
                    const fbDate = new Date(ud.feedbackDate);
                    const now = new Date(todayStr);
                    const diffDays = (now - fbDate) / (1000 * 60 * 60 * 24);
                    // 닫기 표식에 메시지 날짜를 넣는다. 예전에는 uid 만 썼던 탓에
                    // 한 번 X 를 누른 회원은 그 뒤 어떤 코치 메시지도 못 봤다 —
                    // 보낸 쪽은 '3일간 노출됩니다' 를 보고 전달된 줄 알았다.
                    const isCollapsed = localStorage.getItem(`hide_fb_${user.uid}_${ud.feedbackDate}`);
                    // 7일. 보관함이 생겨 놓쳐도 다시 볼 수 있으니 짧게 둘 이유가 없다.
                    if (diffDays <= 7) {
                        window.showCoachMessage?.({
                            summary: ud.adminFeedbackSummary || '',
                            body: ud.adminFeedback,
                            feedbackDate: ud.feedbackDate,
                            collapsed: !!isCollapsed,
                        });
                    }
                }

                // 심박 존에 쓰는 나이. 저장된 나이를 칸에 적어 두고(savedAge), 그사이 그려진 운동 카드를 다시 그린다.
                // 건강 정보가 없는 회원이면 비운다 — 같은 기기에서 앞사람의 나이로 존을 나누면 안 된다.
                const ageInput = document.getElementById('prof-age');
                if (ageInput) {
                    const age = currentAge(ud.healthProfile, getDatesInfo().todayStr) ?? '';
                    ageInput.value = age;
                    ageInput.dataset.savedAge = age;
                    window.refreshWorkoutCards?.();
                }
                if (ud.healthProfile) {
                    const prof = ud.healthProfile;
                    const el = (id) => document.getElementById(id);
                    if (el('prof-smm')) el('prof-smm').value = prof.smm || '';
                    if (el('prof-fat')) el('prof-fat').value = prof.fat || '';
                    if (el('prof-visceral')) el('prof-visceral').value = prof.visceral || '';
                    if (el('prof-bmr')) el('prof-bmr').value = prof.bmr || '';
                    if (el('prof-weight')) el('prof-weight').value = prof.weight || '';
                    // 체성분 저장이 "새로 잰 체중인가" 를 가르는 기준 (pickBodyWeightForDailyLog)
                    if (el('prof-weight')) el('prof-weight').dataset.savedWeight = prof.weight ?? '';
                    if (el('prof-body-fat-pct')) el('prof-body-fat-pct').value = prof.bodyFatPct || '';
                    if (el('prof-waist')) el('prof-waist').value = prof.waistCm || '';
                    if (prof.sex === 'male' || prof.sex === 'female') {
                        const sexEl = document.querySelector(`input[name="prof-sex"][value="${prof.sex}"]`);
                        if (sexEl) sexEl.checked = true;
                    }
                    if (el('prof-height')) el('prof-height').value = prof.heightCm || '';
                    window.refreshFastingChart?.();
                    // Health Connect 에서 방금 가져온 값이 있으면 저장된 값으로 덮지 않는다.
                    // 키는 저장된 키가 없을 때만 채우므로 키 칸을 먼저 채워 둔다.
                    window.applyAutoSavedBodyInputs?.();
                    window.applyPendingBodyCompositionImport?.();
                    if (el('prof-med-other')) el('prof-med-other').value = prof.medOther || '';
                    if (el('prof-total-chol')) el('prof-total-chol').value = prof.totalCholesterol || '';
                    if (el('prof-hdl')) el('prof-hdl').value = prof.hdl || '';
                    if (el('prof-secondhand')) el('prof-secondhand').checked = !!prof.secondhandSmoke;
                    if (prof.smokingStatus) {
                        const smokeEl = document.querySelector(
                            `input[name="smoking-status"][value="${prof.smokingStatus}"]`
                        );
                        if (smokeEl) smokeEl.checked = true;
                    }
                    if (prof.meds) {
                        document.querySelectorAll('input[name="med-chk"]').forEach(chk => {
                            if (prof.meds.includes(chk.value)) chk.checked = true;
                        });
                    }
                    if (prof.updatedAt) {
                        const dateEl = el('prof-last-date');
                        if (dateEl) dateEl.textContent = `마지막 측정: ${prof.updatedAt.slice(0, 10)}`;
                    }
                }
                // 값이 있는 기본 정보·약물 카드는 한 줄로 접는다 (js/health-card-folds.js).
                window.applyHealthCardFoldDefaults?.();
                // 저장하다 연결이 무너져 새로고침했으면, 그때 입력한 값을 저장된 값 위에 다시 채운다.
                window.restorePendingHealthProfileDraft?.(user.uid);
            }).catch(() => {});

            updateNotificationPermissionCard(user);

            // 5초 뒤 부가 기능 초기화(대시보드 우선 표시)
            setTimeout(() => {
                if (window.checkOnboarding) window.checkOnboarding();
                if (window.updateMetabolicScoreUI) window.updateMetabolicScoreUI();
                if (window.loadInbodyHistory) window.loadInbodyHistory();
                if (window.loadBloodTestHistory) window.loadBloodTestHistory();
                syncCurrentPushState(user).catch(onRefreshFailure('푸시 상태'));
            }, 5000);

            const bootstrapBlockchainWallet = () => {
                if (!window._loadBlockchainModule) return;
                // 라이트(플레이) 모드에서는 온체인 기능이 꺼져 있어 이 로더가 거절한다.
                // 그건 오류가 아니라 정상 상태인데, catch가 없어 콘솔에 붉은 줄로 쌓였다.
                window._loadBlockchainModule().then(() => {
                    import(BLOCKCHAIN_MANAGER_MODULE_PATH).then(mod => {
                        const initWallet = mod.initializeWalletExternalFirst || mod.initializeUserWallet;
                        initWallet?.().catch(() => {});
                        // 앱을 닫는 사이 끝난 HBT 전환이 있으면 자산 탭 띠를 되살리고 결과를 찾는다.
                        mod.resumePendingHbtConversion?.().catch?.(() => {});
                    }).catch(() => {});
                }).catch(() => {});
            };

            setTimeout(bootstrapBlockchainWallet, 1200);

            // 10초 뒤 챌린지 정산 점검
            // 블록체인 모듈을 거치지 않는다 — 서버 호출뿐이고, 그 모듈을 싣지 않는 플레이
            // 앱에서는 정산이 아예 안 돌아 실패한 챌린지가 새 시작을 막고 있었다(2026-10-30).
            setTimeout(() => {
                if (!window.settleExpiredChallenges) return;
                Promise.resolve(window.settleExpiredChallenges()).then(() => {
                    getDoc(userRef).then(snap => {
                        const ac = snap.data()?.activeChallenges || {};
                        const claimable = Object.keys(ac).filter(t => ac[t]?.status === 'claimable');
                        if (claimable.length > 0) {
                            showToast(isEnglishLocale() ? 'You have a completed challenge. Claim the reward in the Korean app.' : '완료된 챌린지가 있습니다. 내 지갑에서 보상을 수령해 주세요.');
                        }
                    }).catch(() => {});
                }).catch(() => {});
            }, 10000);

            if (callbacks && callbacks.onLogin) callbacks.onLogin(user);
        } else {
            // 로그아웃하면 기준은 한국 시간으로 돌아간다(같은 기기의 다음 사람·체험 화면).
            window.restoreMemberTimeZone?.(null);
            handleSignedOutAuthState(callbacks);
        }
    };

    onAuthStateChanged(auth, (user) => {
        if (!user || heldAccountGateCleared.has(user.uid)) {
            handleAuthState(user);
            return;
        }
        // 탈퇴하며 30일 보관을 고른 계정이면 화면을 그리기 전에 묻는다. 회원 문서가 보관함에
        // 가 있어서 그대로 들어가면 새 회원으로 보고 문서를 새로 만든다.
        user.getIdTokenResult().then((result) => {
            const purgeAtMillis = Number(result?.claims?.accountDeletionPending || 0);
            if (purgeAtMillis) {
                showHeldAccountPrompt(user, purgeAtMillis);
                return;
            }
            heldAccountGateCleared.add(user.uid);
            handleAuthState(user);
        }).catch(() => {
            // 토큰을 못 읽으면(오프라인 등) 막지 않는다. 보관 중인 계정은 서버가 이미 세션을 끊었다.
            heldAccountGateCleared.add(user.uid);
            handleAuthState(user);
        });
    });
}

// 로그아웃 후 로그인 화면으로 복귀
window.logoutAndReset = async function () {
    // 로그아웃하면 로그인 화면으로 돌아간다. "로그인 확인 중..." 대기 표시가
    // 남아 있으면 시작 버튼이 잠긴 채로 보이고, 새로고침 전에는 풀리지 않는다.
    // 비로그인 셸이 그려질 때도 거두지만, 그건 onAuthStateChanged 가 돌아야 하는
    // 일이라 여기서 먼저 거둔다 — 동의 창의 '그만두기' 도 이 길로 온다.
    setGoogleLoginPendingUi(document.getElementById('loginBtn'), false);
    try {
        await signOut(auth);
    } catch (e) {
        console.warn('로그아웃 오류:', e.message);
        location.reload();
    }
};

// 계정 삭제(Firestore 데이터 + Storage 파일 + Auth 계정)
// 동의 문서가 실질적으로 바뀌면 이 값을 올린다. 그래야 어느 판본에 동의했는지
// 구분되고, 재동의를 받아야 하는 이용자를 골라낼 수 있다.
// 개인정보처리방침의 「최근 변경」 날짜와 같다(tests/policy-documents-match-code.test.js).
const CONSENT_DOC_VERSION = '2026-12-17';

const CONSENT_IDS = ['consent-terms', 'consent-privacy', 'consent-age', 'consent-sensitive'];

function readConsentCheckbox(id) {
    return document.getElementById(id)?.checked === true;
}

function readStoredJson(key) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
    } catch (_) {
        return null;
    }
}

function collectConsentSelection() {
    const selection = {};
    CONSENT_IDS.forEach((id) => { selection[id] = readConsentCheckbox(id); });
    return selection;
}

// 가입 때든 개정 재동의 때든 같은 모양으로 남겨야 한다. 두 벌로 만들면 언젠가 갈라진다.
//
// firstAgreedAt 은 한 번만 찍고 그대로 둔다. at 은 제출할 때마다 덮이기 때문에,
// 그것만으로는 "언제 동의를 받았는가" 를 답할 수 없다 — 동의 기록에서 가장
// 중요한 것이 시각인데 매번 오늘로 지워진다.
//
// 2026-09-18 에 "동의 화면이 왜 계속 뜨지?" 를 조사할 때 이것 때문에 막혔다.
// 기록의 at 이 그날이어서 "오늘 처음 동의했다" 로 읽었는데, 사실은 이미 동의한
// 사람이 다시 제출한 것일 수도 있었다. 둘을 가릴 방법이 없었다.
function buildConsentRecordFromSelection(selection = {}, previous = {}) {
    const at = new Date().toISOString();
    const entry = (agreed, key) => {
        const prior = previous?.[key];
        // 이미 동의한 사람이면 그때 시각을 지킨다. 없으면(예전 기록) at 이 그 자리다.
        const firstAgreedAt = agreed
            ? (prior?.agreed === true ? (prior.firstAgreedAt || prior.at || at) : at)
            : null;
        return { agreed, at: agreed ? at : null, firstAgreedAt, version: CONSENT_DOC_VERSION };
    };
    return {
        terms: entry(selection['consent-terms'] === true, 'terms'),
        privacy: entry(selection['consent-privacy'] === true, 'privacy'),
        // 만 14세 미만은 법정대리인 동의가 필요해(개인정보 보호법 제22조의2) 아예 받지 않는다.
        // 약관에 나이 기준만 적어두고 확인하지 않으면 지킬 수 없는 약속이 된다.
        age14: entry(selection['consent-age'] === true, 'age14'),
        // 건강정보는 개인정보 보호법 제23조 민감정보라 따로 받는다.
        sensitive: entry(selection['consent-sensitive'] === true, 'sensitive')
    };
}

// ===== 약관 개정 재동의 =====
//
// 문서가 바뀌면 기존 회원은 새 문서에 동의한 적이 없는 상태가 된다. 버전만 올리고
// 넘어가면 "동의를 받았다"고 말할 근거가 그 사람들에게는 없다. 필수 항목의 동의 버전이
// 현재 문서와 다르면 로그인 후 한 번 다시 받는다.
const RECONSENT_REQUIRED_KEYS = ['terms', 'privacy', 'age14'];
// 서버가 받았다는 답을 이만큼 기다린다. 넘으면 저장된 척하지 않는다.
const CONSENT_SAVE_TIMEOUT_MS = 8000;
const RECONSENT_ID_BY_KEY = {
    'consent-terms': 'reconsent-terms',
    'consent-privacy': 'reconsent-privacy',
    'consent-age': 'reconsent-age',
    'consent-sensitive': 'reconsent-sensitive'
};
let _reconsentUser = null;
// 창을 열 때 보고 있던 동의 기록. 제출할 때 처음 동의한 시각을 지키는 데 쓴다.
let _reconsentPriorConsents = {};
// 건강정보에 이미 동의한 회원에게는 그 칸을 묻지 않고, 기록도 건드리지 않는다(2026-12-11 대표 결정).
// 미리 체크해 두고 묻던 때는 누르지 않은 칸에 새 시각과 새 판본이 찍혔고, 실수로 풀면 혈액검사가 잠겼다.
const keepsSensitiveConsent = () => _reconsentPriorConsents.sensitive?.agreed === true;

// 서버가 답하지 않아 동의 확인을 미뤘을 때, 연결을 다시 세우고 한 번 더 묻는다.
//
// 미루기만 하면 다음 로그인까지 기다리게 된다. 동의를 정말 받아야 하는 사람은
// 그동안 관문을 그냥 지나가고, 우리는 받지 않은 동의를 받은 것처럼 두게 된다.
// 한 번은 더 확인해야 미루기가 봐주기로 변하지 않는다.
const CONSENT_RECHECK_DELAY_MS = 4000;
let _consentRecheckScheduled = false;

function scheduleConsentRecheck(user) {
    if (_consentRecheckScheduled || !user?.uid) return;
    _consentRecheckScheduled = true;
    setTimeout(async () => {
        if (auth.currentUser?.uid !== user.uid) return;
        // 그사이 다른 길로 창이 떴으면 두 번 띄우지 않는다.
        if (window.__HABITSCHOOL_CONSENT_GATE_OPEN__) return;
        try {
            await openConsentGateIfServerAgrees(user, 'recheck');
        } catch (error) {
            // 여기까지 실패하면 다음 로그인에 다시 본다. 모르는 채로 묻지는 않는다.
            console.warn('[consent] 다시 확인하지 못했다:', error?.message || error);
        }
    }, CONSENT_RECHECK_DELAY_MS);
}

// 동의 창은 서버 함수가 읽은 기록으로만 연다.
//
// 기기의 Firestore SDK 는 "서버에서 읽었다" 고 표시한 스냅샷에서도 동의가 빠진
// 문서를 내놓은 적이 있다(9/24, 9/26 제보 — 그 시각 서버 기록은 멀쩡했다).
// 그래서 기기 쪽 판단은 "확인이 필요하다" 까지만 믿고, 창을 열지는 여기서 정한다.
// 서버 함수가 답하지 못하면 열지 않는다. 모르는 채로 이미 동의한 사람에게 묻는 것이
// 가장 하기 싫은 실수다 — 정말 동의가 없는 사람은 다음 확인에서 다시 걸린다.
//
// 2026-11-02 대표: "동의 화면을 먼저 해결하고 다음으로 첫 식단 올리기를 안내해야 하겠는데?"
// 이 창은 서버 답을 받은 뒤(900ms + 함수 왕복)에야 열리는데, 신규 회원의 checkOnboarding 은
// 거의 바로 돌아 가입 안내가 먼저 떴다. 9/8 에 둔 관문(__HABITSCHOOL_CONSENT_GATE_OPEN__)은
// 창이 열린 뒤에만 서므로 그 틈을 못 막았다. 그래서 "확인 중" 에도 안내를 붙잡아 두고,
// 확인이 끝나 창을 열지 않기로 했으면 그때 안내를 부른다(열었으면 submitReconsent 가 부른다).
const CONSENT_CHECK_HOLD_MAX_MS = 20000;
let _consentCheckHoldTimer = null;

function holdOnboardingForConsentCheck() {
    window.__HABITSCHOOL_CONSENT_CHECK_PENDING__ = true;
    clearTimeout(_consentCheckHoldTimer);
    // 서버 함수가 끝내 답하지 않아도 안내를 영영 막지는 않는다.
    _consentCheckHoldTimer = setTimeout(() => {
        if (!window.__HABITSCHOOL_CONSENT_CHECK_PENDING__) return;
        console.warn('[consent] 동의 확인이 늦어 가입 안내를 먼저 보여 줍니다.');
        releaseOnboardingAfterConsentCheck({ gateOpened: false });
    }, CONSENT_CHECK_HOLD_MAX_MS);
}

function releaseOnboardingAfterConsentCheck({ gateOpened = false } = {}) {
    if (!window.__HABITSCHOOL_CONSENT_CHECK_PENDING__) return;
    window.__HABITSCHOOL_CONSENT_CHECK_PENDING__ = false;
    clearTimeout(_consentCheckHoldTimer);
    if (!gateOpened) window.checkOnboarding?.();
}

async function openConsentGateIfServerAgrees(user, source) {
    let gateOpened = false;
    try {
        gateOpened = await tryOpenConsentGateIfServerAgrees(user, source);
        return gateOpened;
    } finally {
        releaseOnboardingAfterConsentCheck({ gateOpened });
    }
}

async function tryOpenConsentGateIfServerAgrees(user, source) {
    if (!user?.uid || auth.currentUser?.uid !== user.uid) return false;
    if (window.__HABITSCHOOL_CONSENT_GATE_OPEN__) return false;
    let serverData;
    try {
        const result = await getMyConsentsCallable()({});
        serverData = { consents: result?.data?.consents || {} };
    } catch (error) {
        console.warn('[consent] 서버에서 동의 기록을 확인하지 못해 창을 미룬다:', error?.code || '', error?.message || error);
        if (source !== 'recheck') scheduleConsentRecheck(user);
        return false;
    }
    if (auth.currentUser?.uid !== user.uid) return false;
    if (!needsConsentRefresh(serverData)) {
        // 기기는 "없다", 서버는 "있다". 오류 제보의 콘솔 기록에 남도록 적어 둔다.
        console.warn(`[consent] 기기가 본 동의 기록이 서버와 달라 창을 띄우지 않았다 (${source})`);
        return false;
    }
    openReconsentModal(user, serverData, { firstTime: hasNoConsentRecord(serverData) });
    return true;
}

// 동의 기록이 아예 없는가. "처음 온 사람" 과 "예전에 동의했는데 문서가 바뀐 사람" 을
// 가르는 기준이다. isNewUser 로 가르면 안 된다 — 첫 동의 창에서 '그만두기' 를 누른
// 사람은 회원 문서가 이미 만들어져 있어서 다음 로그인에 isNewUser 가 거짓이 되고,
// 아무것도 동의한 적 없는데 "약관이 바뀌었어요" 를 보게 된다.
function hasNoConsentRecord(userData = {}) {
    const consents = userData?.consents;
    return !consents || typeof consents !== 'object' || Object.keys(consents).length === 0;
}

function needsConsentRefresh(userData = {}) {
    const consents = userData?.consents;
    if (!consents || typeof consents !== 'object') return true;
    return RECONSENT_REQUIRED_KEYS.some((key) => {
        const entry = consents[key];
        return !entry || entry.agreed !== true || entry.version !== CONSENT_DOC_VERSION;
    });
}

function collectReconsentSelection() {
    const selection = {};
    Object.entries(RECONSENT_ID_BY_KEY).forEach(([key, id]) => {
        selection[key] = document.getElementById(id)?.checked === true;
    });
    return selection;
}

function syncReconsentState() {
    const box = document.getElementById('reconsent-box');
    const submit = document.getElementById('reconsent-submit');
    if (!box || !submit) return;
    const all = [...box.querySelectorAll('input[type="checkbox"]')].filter(el => el.id !== 'reconsent-all' && !el.disabled);
    const required = [...box.querySelectorAll('input[data-consent-required="true"]')];
    const allBox = document.getElementById('reconsent-all');
    if (allBox) allBox.checked = all.length > 0 && all.every(el => el.checked);
    // disabled 로 잠그면 클릭 이벤트가 아예 안 와서 왜 잠겼는지 말할 기회가 없다.
    // 모바일에는 툴팁도 없다. 모양만 잠그고 클릭은 받는다.
    const ready = required.every(el => el.checked);
    submit.disabled = false;
    submit.setAttribute('aria-disabled', ready ? 'false' : 'true');
    submit.classList.toggle('is-consent-locked', !ready);
    document.querySelectorAll('#reconsent-box .consent-row.consent-missing').forEach(row => {
        const input = row.querySelector('input[type="checkbox"]');
        if (!input || input.checked) row.classList.remove('consent-missing');
    });
}

// 잠긴 동의 버튼을 눌렀을 때. 빠진 줄을 빨갛게 짚고, 문구로 말하고, 세어 둔다.
function reportMissingReconsent() {
    const box = document.getElementById('reconsent-box');
    if (!box) return false;
    const missing = [...box.querySelectorAll('input[data-consent-required="true"]')].filter(el => !el.checked);
    if (!missing.length) return false;

    box.querySelectorAll('.consent-row.consent-missing').forEach(row => row.classList.remove('consent-missing'));
    missing.forEach(el => {
        const row = el.closest('.consent-row');
        if (!row) return;
        void row.offsetWidth;
        row.classList.add('consent-missing');
    });

    const isEn = document.documentElement.classList.contains('locale-en');
    showToast(isEn
        ? `Please agree to the ${missing.length} required item(s) marked in red.`
        : `빨갛게 표시된 필수 항목 ${missing.length}개에 동의해 주세요.`);
    try {
        missing[0].closest('.consent-row')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        missing[0].focus({ preventScroll: true });
    } catch (_) {}

    // 여기서 돌아선 사람은 로그인은 했지만 앱에 들어오지 못한다.
    // 따로 세지 않으면 이 이탈은 어떤 지표에도 안 남는다.
    try {
        trackProductEvent('auth_consent_blocked', {
            entry_point: 'login_modal',
            locale: isEn ? 'en' : 'ko',
            app_mode: isStandalonePushMode() ? 'pwa' : 'default'
        });
    } catch (_) {}
    return true;
}

function bindReconsentListeners() {
    const box = document.getElementById('reconsent-box');
    if (!box || box.dataset.consentBound === 'true') return;
    box.dataset.consentBound = 'true';
    const allBox = document.getElementById('reconsent-all');
    if (allBox) {
        allBox.addEventListener('change', () => {
            box.querySelectorAll('input[type="checkbox"]').forEach(el => {
                if (el.id !== 'reconsent-all' && !el.disabled) el.checked = allBox.checked;
            });
            syncReconsentState();
        });
    }
    box.querySelectorAll('input[type="checkbox"]').forEach(el => {
        if (el.id === 'reconsent-all') return;
        el.addEventListener('change', syncReconsentState);
    });
}

// 화면(index.html)은 휴대폰에 남은 옛것인데 이 파일만 새것일 수 있다. 그러면 지난번 바뀐 점을 보여 주고
// 새 판본에 동의한 것으로 적는다(2026-12-11 스테이징에서 실제로 봤다). 화면에 적힌 판본이 다르면 옛 목록을
// 먼저 감추고, 새 화면에서 그 자리만 가져온다. 못 가져오면 옛 목록 대신 방침 링크만 남는다.
const hasCurrentReconsentNotice = (root) =>
    root?.querySelector('.reconsent-changes')?.getAttribute('data-doc-version') === CONSENT_DOC_VERSION;

async function refreshStaleReconsentNotice(modal) {
    if (hasCurrentReconsentNotice(modal)) return;
    const changes = modal.querySelector('.reconsent-changes');
    if (changes) changes.hidden = true;
    try {
        const response = await fetch(isEnglishLocale() ? '/en' : '/', { cache: 'reload' });
        const fresh = new DOMParser().parseFromString(await response.text(), 'text/html').getElementById('reconsent-modal');
        if (!hasCurrentReconsentNotice(fresh)) throw new Error('받은 화면도 옛 판본이다');
        for (const selector of ['#reconsent-head-refresh', '.reconsent-changes']) {
            modal.querySelector(selector)?.replaceWith(document.importNode(fresh.querySelector(selector), true));
        }
        applyDomTranslations();
    } catch (error) {
        console.warn('[동의] 바뀐 점을 새로 읽지 못해 목록을 감췄다:', error?.message || error);
    }
}

function openReconsentModal(user, userData = {}, { firstTime = false } = {}) {
    const modal = document.getElementById('reconsent-modal');
    if (!modal || modal.style.display === 'flex') return;
    // 온보딩(습관 고르기)이 이 위를 덮으면 동의 창이 잠깐 보였다 가려진다.
    // 동의가 먼저다 — 끝나면 여기서 온보딩을 다시 부른다.
    window.__HABITSCHOOL_CONSENT_GATE_OPEN__ = true;
    _reconsentUser = user;
    _reconsentPriorConsents = userData?.consents || {};
    bindReconsentListeners();

    // 처음 온 사람에게 "약관이 바뀌었어요"는 무슨 소린지 알 수 없다.
    // 바뀐 내용 목록도 첫 가입에는 의미가 없으므로 감춘다.
    const signupHead = document.getElementById('reconsent-head-signup');
    const refreshHead = document.getElementById('reconsent-head-refresh');
    const changes = modal.querySelector('.reconsent-changes');
    if (signupHead) signupHead.hidden = !firstTime;
    if (refreshHead) refreshHead.hidden = !!firstTime;
    if (changes) changes.hidden = !!firstTime;
    if (!firstTime) refreshStaleReconsentNotice(modal);
    // 첫 가입이면 나가는 버튼 문구도 "로그아웃"이 아니라 그만두기에 가깝다.
    const declineBtn = modal.querySelector('.reconsent-actions .cancel');
    if (declineBtn) {
        declineBtn.textContent = firstTime ? t('reconsent.signup.later') : t('common.logout');
    }
    // 건강정보는 아직 동의하지 않은 사람에게만 빈칸으로 묻는다. 개정을 빌미로 거부를
    // 동의로 바꾸면 안 된다.
    const keepSensitive = keepsSensitiveConsent();
    const sensitiveBox = document.getElementById('reconsent-sensitive');
    if (sensitiveBox) {
        sensitiveBox.checked = keepSensitive;
        sensitiveBox.disabled = keepSensitive;
        const row = sensitiveBox.closest('.consent-row');
        if (row) row.hidden = keepSensitive;
    }
    const optionalNote = modal.querySelector('.consent-note');
    if (optionalNote) optionalNote.hidden = keepSensitive;
    ['reconsent-terms', 'reconsent-privacy', 'reconsent-age', 'reconsent-all'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.checked = false;
    });
    syncReconsentState();
    modal.style.display = 'flex';
}

function closeReconsentModal() {
    const modal = document.getElementById('reconsent-modal');
    if (modal) modal.style.display = 'none';
    window.__HABITSCHOOL_CONSENT_GATE_OPEN__ = false;
    _reconsentUser = null;
}

window.submitReconsent = async function submitReconsent() {
    // 필수 동의가 비어 있으면 저장하지 않고 무엇이 빠졌는지 알린다.
    if (reportMissingReconsent()) return;
    const user = _reconsentUser || auth.currentUser;
    if (!user?.uid) return;
    const submit = document.getElementById('reconsent-submit');
    if (submit) submit.disabled = true;

    const record = buildConsentRecordFromSelection(collectReconsentSelection(), _reconsentPriorConsents);
    // 묻지 않은 것은 적지 않는다. merge 로 쓰므로 예전 건강정보 동의가 그대로 남는다.
    const keepSensitive = keepsSensitiveConsent();
    if (keepSensitive) delete record.sensitive;
    try {
        // 2026-09-18 제보: "동의 화면이 왜 계속 뜨지? 업데이트마다 다시 받나?"
        //
        // 매일 쓰는 계정인데 동의 기록이 없었다. 지우는 경로는 없었다 — 애초에
        // 저장이 닿은 적이 없었던 것이다.
        //
        // Firestore 쓰기는 **서버가 받았을 때** 약속이 풀린다. 연결이 끊긴 동안에는
        // 로컬에만 적고 약속을 붙들고 있으므로, 이 await 는 거부되지도 끝나지도
        // 않는다. 버튼은 잠긴 채, 토스트도 없이, 창만 떠 있다. 사람은 새로고침으로
        // 빠져나가고 기록은 남지 않는다. 다음 로그인에 같은 창이 또 뜬다.
        //
        // 같은 날 다른 제보(이번 주 운동 0분)가 이 기기의 연결이 실제로 끊기고
        // 있었음을 보여 준다. 침묵을 오래 기다리지 않는다.
        await withAsyncTimeout(
            setDoc(doc(db, 'users', user.uid), { consents: record }, { merge: true }),
            CONSENT_SAVE_TIMEOUT_MS,
            'consent_save_timeout'
        );
    } catch (error) {
        console.error('재동의 저장 실패:', error);
        // 코드를 감추면 "잠시 후 다시" 를 영원히 누르게 된다. permission-denied 는
        // 기다린다고 풀리지 않는다 — 규칙을 고쳐야 하는 상황이고, 그렇게 말해야 한다.
        const code = String(error?.code || '').replace(/^firestore\//, '');
        const timedOut = error?.message === 'consent_save_timeout';
        showToast(timedOut
            ? (isEnglishLocale() ? '⚠️ The connection is unstable, so your consent was not saved. Please tap again shortly.' : '⚠️ 연결이 불안정해 동의가 저장되지 않았어요. 잠시 후 다시 눌러 주세요.')
            : code === 'permission-denied'
                ? (isEnglishLocale() ? '⚠️ We could not save your consent. If this keeps happening, please contact us. (permission-denied)' : '⚠️ 동의를 저장할 권한이 없어요. 잠시 후에도 같으면 문의해 주세요. (permission-denied)')
                : (isEnglishLocale() ? `⚠️ Could not save your consent. Please try again shortly.${code ? ` (${code})` : ''}` : `⚠️ 동의 저장에 실패했어요. 잠시 후 다시 시도해 주세요.${code ? ` (${code})` : ''}`));
        if (submit) submit.disabled = false;
        return;
    }

    window._sensitiveConsentAgreed = keepSensitive || record.sensitive.agreed === true;
    window.applySensitiveConsentGate?.();
    closeReconsentModal();
    showToast(isEnglishLocale() ? '✅ Thank you for agreeing.' : '✅ 동의해 주셔서 감사합니다.');
    // 동의 때문에 미뤄 둔 온보딩을 이제 띄운다.
    setTimeout(() => window.checkOnboarding?.(), 0);
};

// 동의하지 않으면 계속 이용할 수 없다. 강제로 붙잡아 두는 대신 로그아웃으로 보낸다.
window.declineReconsent = function declineReconsent() {
    closeReconsentModal();
    window.logoutAndReset?.();
};

// 필수 동의를 안 한 채로 다른 화면(버전 전환 등)으로 빠져나가려 할 때,
// 아무 반응 없이 막으면 고장으로 보인다. 무엇을 해야 하는지 그 자리에서 알린다.
const APP_VERSION_LABELS = { ko: '기본형', en: 'English', app: '라이트' };
const APP_VERSION_LABELS_EN = { ko: 'Full', en: 'English', app: 'Lite' };

// 버전을 고르면 시작 버튼이 어디로 데려갈지 말해 준다.
// 누르는 즉시 이동하지 않으므로, 무엇이 선택됐는지 버튼이 알려 줘야 한다.
window.updateLoginButtonForVersion = function (version) {
    const btn = document.getElementById('loginBtn');
    if (!btn) return;
    // 영문 화면에 한글 안내가 남으면 화면이 반쯤 번역된 것처럼 보인다.
    // 버튼 이름(Full/English/Lite)도 그 화면 표기를 따라야 한다.
    const isEn = isEnglishLocale();
    const label = (isEn ? APP_VERSION_LABELS_EN : APP_VERSION_LABELS)[version];
    const note = document.getElementById('login-version-note');
    if (note) {
        // 영문 화면에서 Full·Lite 를 고르면 한국어 앱으로 들어간다.
        // 그 말을 안 해 주면 영어권 사용자는 왜 한글 화면이 떴는지 알 수 없다.
        const opensKorean = isEn && version !== 'en';
        note.textContent = label
            ? (isEn
                ? `Selected: ${label}${opensKorean ? ' (Korean)' : ''} · Signing in opens this version`
                : `선택한 버전: ${label} · 시작하면 이 버전으로 열려요`)
            : '';
        note.hidden = !label;
    }
};

// 동의 문구 안의 약관·방침 링크.
// 링크가 <label> 안에 있어 브라우저에 따라 라벨이 클릭을 가져가 버리고,
// 그러면 체크박스만 토글되고 문서는 열리지 않는다. 여기서 직접 연다.
window.openConsentDoc = function (event, anchor) {
    if (!anchor?.href) return;
    event.preventDefault();
    event.stopPropagation();
    window.open(anchor.href, '_blank', 'noopener');
};

function bindConsentUi() {
    // 동의는 로그인 뒤에 계정 기준으로 받는다. 로그인 화면에는 동의 상자가 없다.
    bindReconsentListeners();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindConsentUi);
} else {
    bindConsentUi();
}

/**
 * 복귀 보너스를 받았다고 한 번 알린다.
 *
 * 서버 트리거(awardComebackBonus)가 포인트를 넣으면서 표시를 남겨 둔다. 앱이 열릴 때
 * 그 표시를 보고 알린 뒤 지운다 — 안 지우면 열 때마다 같은 축하가 반복된다.
 * 지우기에 실패하면 다음에 한 번 더 나오는 정도이므로 조용히 넘어간다.
 */
async function announceComebackBonus(user, notice) {
    const points = Number(notice?.points) || 0;
    if (!user?.uid || points <= 0) return;

    const days = Number(notice?.gapDays) || 0;
    const en = isEnglishLocale();
    showToast(days > 0
        ? (en
            ? `🎉 Welcome back after ${days} day(s)! You got a ${points.toLocaleString('en-US')}P comeback bonus.`
            : `🎉 ${days}일 만에 돌아오셨네요! 복귀 보너스 ${points.toLocaleString()}P를 드렸어요.`)
        : (en
            ? `🎉 Welcome back! You got a ${points.toLocaleString('en-US')}P comeback bonus.`
            : `🎉 다시 오신 걸 환영해요! 복귀 보너스 ${points.toLocaleString()}P를 드렸어요.`),
    { durationMs: 6000 });

    try {
        await setDoc(doc(db, 'users', user.uid), { comebackBonusNotice: deleteField() }, { merge: true });
    } catch (error) {
        console.warn('복귀 보너스 안내 표시 정리 실패:', error?.message || error);
    }
}

// 건강정보 동의 상태. 화면 여러 곳에서 봐야 해서 전역에 둔다.
window._sensitiveConsentAgreed = false;

window.hasSensitiveDataConsent = function () {
    return window._sensitiveConsentAgreed === true;
};

// 동의하지 않은 사람에게는 이 안내가 매번 화면을 크게 차지한다. 쓰지 않기로 한
// 기능의 설명이 프로필의 절반을 먹을 이유가 없어서 접어 둔다. <details> 를 쓰면
// 열고 닫는 동작·키보드·스크린리더가 브라우저 기본으로 따라온다.
function buildSensitiveGateElement(label) {
    const gate = document.createElement('details');
    gate.className = 'sensitive-gate';
    gate.innerHTML = `
        <summary class="sensitive-gate-summary">${t('profile.sensitive.cardSummary', { label: escapeHtml(label) })}</summary>
        <div class="sensitive-gate-body">
            <div class="sensitive-gate-desc">${t('profile.sensitive.cardDesc', { label: escapeHtml(label) })}</div>
            <button type="button" class="sensitive-gate-btn" onclick="grantSensitiveConsent()">${t('profile.sensitive.agree')}</button>
        </div>
    `;
    return gate;
}

function buildSensitiveRevokeRow() {
    const row = document.createElement('div');
    row.className = 'sensitive-revoke-row';
    row.innerHTML = '<button type="button" class="sensitive-revoke-btn" onclick="revokeSensitiveConsent()">' + t('profile.sensitive.revoke') + '</button>';
    return row;
}

/**
 * 동의가 없으면 건강정보 카드의 입력 수단을 감추고 안내로 바꾼다.
 * 동의를 받았으면 철회 버튼을 붙여 언제든 되돌릴 수 있게 한다.
 */
window.applySensitiveConsentGate = function () {
    const agreed = window.hasSensitiveDataConsent();

    // 세 카드를 하나로 묶어 안내도 한 번만 띄운다. 동의하면 묶음이 통째로 열린다.
    const group = document.getElementById('sensitive-consent-group');
    const groupGate = document.getElementById('sensitive-group-gate');
    const groupCards = document.getElementById('sensitive-consent-cards');
    if (group && groupGate && groupCards) {
        groupGate.hidden = agreed;
        groupCards.hidden = !agreed;
        // 동의 뒤 다시 들어왔을 때 접힌 안내가 열린 채로 남지 않게 한다.
        if (agreed) groupGate.open = false;

        // 철회 버튼은 묶음 끝에 하나만. 카드마다 붙으면 세 번 나온다.
        let revoke = group.querySelector(':scope > .sensitive-revoke-row');
        if (!revoke) {
            revoke = buildSensitiveRevokeRow();
            group.appendChild(revoke);
        }
        revoke.hidden = !agreed;
    }

    // 묶음 밖에 남아 있는 민감정보 카드가 있으면 예전 방식으로 각자 처리한다.
    document.querySelectorAll('[data-sensitive-card]').forEach((card) => {
        if (groupCards && groupCards.contains(card)) {
            // 묶음이 통째로 여닫히므로 카드별 잠금 표시는 필요 없다.
            card.classList.remove('is-locked');
            return;
        }
        const label = card.getAttribute('data-sensitive-card') || '건강';
        let gate = card.querySelector(':scope > .sensitive-gate');
        if (!gate) {
            gate = buildSensitiveGateElement(label);
            card.appendChild(gate);
        }
        let revoke = card.querySelector(':scope > .sensitive-revoke-row');
        if (!revoke) {
            revoke = buildSensitiveRevokeRow();
            card.appendChild(revoke);
        }
        card.classList.toggle('is-locked', !agreed);
        gate.hidden = agreed;
        revoke.hidden = !agreed;
    });
};

/**
 * 감춰진 입력칸 대신, 그 칸을 여는 동의 안내를 펼쳐 보여준다.
 *
 * 건강습관 점수의 빈 항목(흡연·키·콜레스테롤)은 눌러서 해당 입력칸으로 갈 수 있는데,
 * 동의 전에는 그 칸이 통째로 hidden 이라 데려가도 화면이 그대로다. 스크롤도 포커스도
 * 감춰진 요소에는 아무 일을 하지 않으므로, 사용자에게는 "눌러도 입력이 안 되는" 앱이 된다.
 * 막은 쪽이 왜 막혔는지 말해야 한다.
 *
 * @param {Element} el 데려가려던 입력칸
 * @returns {boolean} 동의 안내로 대신 안내했으면 true
 */
window.revealSensitiveField = function (el) {
    const cards = document.getElementById('sensitive-consent-cards');
    const gate = document.getElementById('sensitive-group-gate');
    if (!el || !cards || !gate) return false;
    // 이 칸이 동의로 잠긴 묶음 안에 있고, 실제로 잠겨 있을 때만 우리 일이다.
    if (!cards.contains(el) || !cards.hidden) return false;

    gate.hidden = false;
    gate.open = true;
    gate.scrollIntoView({ behavior: 'smooth', block: 'center' });

    // 같은 항목을 두 번 눌렀을 때도 표시가 다시 돌게 한다.
    gate.classList.remove('le8-needs-input');
    void gate.offsetWidth;
    gate.classList.add('le8-needs-input');
    window.setTimeout(() => gate.classList.remove('le8-needs-input'), 4000);

    showToast(t('profile.sensitive.fieldLocked'));
    return true;
};

async function writeSensitiveConsent(agreed) {
    const user = auth.currentUser;
    if (!user) {
        showToast('로그인이 필요합니다.');
        return false;
    }
    try {
        // 선택 동의도 같은 침묵에 걸린다. 끝나지 않는 쓰기를 기다리면 토글이
        // 눌린 채 멈춘 것처럼 보인다(tests/consent-save-does-not-hang.test.js).
        await withAsyncTimeout(
            setDoc(doc(db, 'users', user.uid), {
                consents: {
                    sensitive: {
                        agreed,
                        at: agreed ? new Date().toISOString() : null,
                        version: CONSENT_DOC_VERSION
                    }
                }
            }, { merge: true }),
            CONSENT_SAVE_TIMEOUT_MS,
            'consent_save_timeout'
        );
        window._sensitiveConsentAgreed = agreed;
        window.applySensitiveConsentGate();
        return true;
    } catch (error) {
        console.error('건강정보 동의 저장 실패:', error);
        showToast(t('profile.sensitive.saveFailed'));
        return false;
    }
}

window.grantSensitiveConsent = async function () {
    const ok = await writeSensitiveConsent(true);
    if (ok) showToast(t('profile.sensitive.granted'));
    // 공유로 들어온 체성분처럼, 동의 직후 이어서 할 일이 있는 쪽이 결과를 본다.
    return ok === true;
};

window.revokeSensitiveConsent = async function () {
    if (!(await askConfirm({ text: t('consent.revokeConfirm'), okLabel: t('consent.revokeOk') }))) return;
    const ok = await writeSensitiveConsent(false);
    if (ok) showToast(isEnglishLocale() ? t('toast.sensitiveConsentRevoked') : '건강정보 동의를 철회했어요.');
};

window.closeDeleteAccountModal = function () {
    const modal = document.getElementById('delete-account-modal');
    if (modal) modal.style.display = 'none';
};

// 개인키를 먼저 빼두면 탈퇴 후에도 토큰을 계속 쓸 수 있다.
// 지갑 화면의 기존 내보내기 모달을 그대로 연다.
window.exportWalletBeforeDelete = function () {
    if (typeof window.openLegacyWalletExportModal !== 'function') {
        showToast(t('profile.delete.exportFirst'));
        return;
    }
    window.closeDeleteAccountModal();
    window.openLegacyWalletExportModal();
};

function syncDeleteAckState() {
    const tokens = document.getElementById('delete-ack-tokens');
    const data = document.getElementById('delete-ack-data');
    const btn = document.getElementById('delete-confirm-btn');
    if (!btn) return;
    // 지갑이 없으면 토큰 확인란은 뜻이 없으므로 데이터 확인만 요구한다.
    const tokenOk = !tokens || tokens.disabled || tokens.checked;
    // 30일 보관인지 바로 삭제인지는 회원이 직접 고른다. 보관은 그 선택이 곧 동의라 미리 골라 두지 않는다.
    const mode = getSelectedDeleteMode();
    btn.disabled = !(tokenOk && data?.checked && mode);
    btn.textContent = mode === 'hold' ? t('profile.delete.confirmHold') : t('profile.delete.confirm');
}

function getSelectedDeleteMode() {
    return document.querySelector('input[name="delete-mode"]:checked')?.value || '';
}

/**
 * 삭제 전에 지갑 주소와 잔액을 보여 준다.
 * 숫자를 눈으로 봐야 무엇을 잃는지 실감할 수 있다.
 */
async function fillDeleteWalletSummary() {
    const addressEl = document.getElementById('delete-wallet-address');
    const balanceEl = document.getElementById('delete-wallet-balance');
    const warningEl = document.getElementById('delete-token-warning');
    const tokensAck = document.getElementById('delete-ack-tokens');

    let address = '';
    try {
        address = window.getWalletAddress?.() || '';
    } catch (_) { }

    if (!address) {
        // 지갑이 없으면 잃을 토큰도 없다. 겁줄 이유가 없으므로 경고를 감춘다.
        if (warningEl) warningEl.style.display = 'none';
        if (tokensAck) {
            tokensAck.checked = true;
            tokensAck.disabled = true;
            tokensAck.closest('.consent-row')?.style.setProperty('display', 'none');
        }
        syncDeleteAckState();
        return;
    }

    if (warningEl) warningEl.style.display = 'block';
    if (addressEl) addressEl.textContent = `${address.slice(0, 6)}…${address.slice(-4)}`;

    if (balanceEl) {
        balanceEl.textContent = t('profile.delete.checking');
        try {
            const balance = await window.fetchOnchainBalance?.();
            const amount = parseFloat(balance?.balanceFormatted);
            balanceEl.textContent = Number.isFinite(amount)
                ? `${isEnglishLocale() ? amount.toLocaleString('en-US') : amount.toLocaleString()} HBT`
                : t('profile.delete.balanceFailed');
        } catch (_) {
            // 잔액을 못 읽어도 삭제를 막지는 않는다. 다만 모른다고 말한다.
            balanceEl.textContent = t('profile.delete.balanceFailed');
        }
    }
    syncDeleteAckState();
}

window.deleteAccountAndData = async function () {
    const user = auth.currentUser;
    if (!user) {
        showToast('로그인이 필요합니다.');
        return;
    }

    const modal = document.getElementById('delete-account-modal');
    if (!modal) {
        showToast('삭제 화면을 열지 못했어요. 새로고침 후 다시 시도해 주세요.');
        return;
    }

    ['delete-ack-tokens', 'delete-ack-data'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.checked = false; el.disabled = false; }
        el?.closest('.consent-row')?.style.removeProperty('display');
        if (el && !el.dataset.deleteAckBound) {
            el.dataset.deleteAckBound = 'true';
            el.addEventListener('change', syncDeleteAckState);
        }
    });
    document.querySelectorAll('input[name="delete-mode"]').forEach((el) => {
        el.checked = false;
        if (!el.dataset.deleteAckBound) {
            el.dataset.deleteAckBound = 'true';
            el.addEventListener('change', syncDeleteAckState);
        }
    });
    syncDeleteAckState();
    modal.style.display = 'flex';
    fillDeleteWalletSummary().catch(() => { });
};

window.confirmDeleteAccount = async function () {
    const user = auth.currentUser;
    if (!user) {
        showToast(t('auth.loginRequired'));
        return;
    }
    const mode = getSelectedDeleteMode();
    if (!mode) return;
    window.closeDeleteAccountModal();

    const deleteBtn = document.getElementById('delete-account-btn');
    if (deleteBtn) {
        deleteBtn.disabled = true;
        deleteBtn.textContent = t('profile.delete.inProgress');
    }

    try {
        // 삭제는 서버가 한다. 클라이언트로는 애초에 끝낼 수 없는 일이었다 —
        // 웹 SDK에는 Storage 폴더 삭제가 없어 사진이 한 장도 지워지지 않았고,
        // 남의 게시물에 남긴 내 댓글·반응은 보안 규칙상 손댈 수 없다.
        // 30일 보관이면 서버가 기록을 보관함으로 옮기고 세션을 끊는다. 다시 로그인하면
        // showHeldAccountPrompt 가 되살릴지 묻는다.
        const deleteMyAccountFn = httpsCallable(functions, 'deleteMyAccount');
        const result = await deleteMyAccountFn({ mode });
        console.info('[deleteAccount] 서버 처리 결과:', result?.data);

        // 바로 삭제면 서버가 인증 계정까지 지운다. 토큰이 이미 죽었으므로 signOut은 실패해도 넘어간다.
        try { await signOut(auth); } catch (_) { }

        localStorage.clear();
        const purgeAt = Date.parse(result?.data?.purgeAt || '');
        showToast(mode === 'hold' && Number.isFinite(purgeAt)
            ? t('profile.delete.held', { date: formatHoldDate(purgeAt) })
            : t('profile.delete.done'));
        setTimeout(() => location.reload(), mode === 'hold' ? 3500 : 1500);
    } catch (err) {
        console.error('계정 삭제 오류:', err);
        showToast(t('profile.delete.failed', { reason: serverErrorText(err, err) }));
        if (deleteBtn) {
            deleteBtn.disabled = false;
            deleteBtn.textContent = t('profile.delete.button');
        }
    }
};


function isIOSPushDevice() {
    const ua = navigator.userAgent || navigator.vendor || '';
    return /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isAndroidPushDevice() {
    const ua = navigator.userAgent || navigator.vendor || '';
    return /Android/i.test(ua);
}

function isStandalonePushMode() {
    return window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
}

function isPushSupportedInBrowser() {
    return !IS_LOCAL_ENV && ('Notification' in window) && ('serviceWorker' in navigator);
}

function getNotificationGuideProfile() {
    const ua = navigator.userAgent || navigator.vendor || '';
    const isAndroid = isAndroidPushDevice();
    const isDesktop = /Windows NT|Macintosh|Linux/i.test(ua) && !isAndroid && !isIOSPushDevice();
    const isSamsungBrowser = /SamsungBrowser/i.test(ua);
    const isEdge = /EdgA|Edg\//i.test(ua);
    const isWhale = /Whale/i.test(ua);

    if (isEnglishLocale()) {
        return getEnglishNotificationGuideProfile({ isAndroid, isDesktop, isSamsungBrowser, isEdge, isWhale });
    }

    if (isIOSPushDevice()) {
        return {
            badge: 'iPhone / iPad 안내',
            title: '설정 앱에서 해빛스쿨 알림을 다시 켜요',
            copy: 'iPhone과 iPad는 설치된 앱 권한을 설정 앱에서 바꾸면 됩니다.',
            note: '기기마다 문구가 조금 달라도 보통 설정 앱의 알림 메뉴 안에 있어요.',
            panels: [
                {
                    step: 'STEP 1',
                    title: '설정 앱을 열어요',
                    copy: '브라우저가 아니라 iPhone 설정 앱으로 이동해 주세요.',
                    variant: 'ios-settings-home'
                },
                {
                    step: 'STEP 2',
                    title: '알림 메뉴를 눌러요',
                    copy: '설정 목록에서 알림 메뉴를 열면 앱별 권한을 찾을 수 있어요.',
                    variant: 'ios-settings-notifications'
                },
                {
                    step: 'STEP 3',
                    title: '해빛스쿨 알림을 허용으로 바꿔요',
                    copy: '허용으로 바꾼 뒤 앱으로 돌아오면 다시 알림 켜기를 할 수 있어요.',
                    variant: 'ios-settings-app'
                }
            ]
        };
    }

    if (isAndroid) {
        const browserLabel = isSamsungBrowser
            ? '삼성 인터넷'
            : isEdge
                ? 'Edge'
                : isWhale
                    ? 'Whale'
                    : 'Chrome';

        if (isStandalonePushMode()) {
            return {
                badge: '안드로이드 설치 앱 안내',
                title: `${browserLabel} 사이트 설정에서 해빛스쿨 알림을 다시 켜요`,
                copy: '설치 앱에서도 알림 권한은 같은 사이트 권한으로 관리돼요. 한 번만 브라우저에서 열어 바꿔 주세요.',
                note: '설치 앱 안에는 주소창이 없어서, 같은 주소를 브라우저 탭으로 열어 권한을 바꿔야 해요.',
                panels: [
                    {
                        step: 'STEP 1',
                        title: `${browserLabel}에서 해빛스쿨을 열어요`,
                        copy: '설치 앱이 아니라 브라우저 탭으로 habitschool 웹사이트를 다시 열어 주세요.',
                        variant: 'android-standalone-open-browser'
                    },
                    {
                        step: 'STEP 2',
                        title: '주소창 왼쪽 아이콘을 눌러요',
                        copy: '사이트 정보 패널을 열고 `권한` 또는 `사이트 설정`으로 들어가 주세요.',
                        variant: 'android-address'
                    },
                    {
                        step: 'STEP 3',
                        title: '알림을 허용으로 바꿔요',
                        copy: '허용으로 바꾼 뒤 설치 앱으로 돌아오면 다시 알림을 켤 수 있어요.',
                        variant: 'android-allow'
                    }
                ]
            };
        }

        return {
            badge: `${browserLabel} 안드로이드 안내`,
            title: '주소창 왼쪽 아이콘에서 알림을 다시 켜요',
            copy: '지금 보신 화면처럼 주소창 왼쪽 아이콘을 누르면 권한 메뉴로 들어갈 수 있어요.',
            note: '브라우저마다 이름은 조금 달라도 보통 `권한` 또는 `사이트 설정` 메뉴 안에 있어요.',
            panels: [
                {
                    step: 'STEP 1',
                    title: '주소창 왼쪽 아이콘을 눌러요',
                    copy: '사이트 정보 패널을 여는 버튼입니다.',
                    variant: 'android-address'
                },
                {
                    step: 'STEP 2',
                    title: '권한 메뉴를 눌러요',
                    copy: '`권한` 또는 `사이트 설정` 줄을 열면 알림 상태를 바꿀 수 있어요.',
                    variant: 'android-permissions'
                },
                {
                    step: 'STEP 3',
                    title: '알림을 허용으로 바꿔요',
                    copy: '허용으로 바꾼 뒤 해빛스쿨로 돌아오면 바로 다시 연결할 수 있어요.',
                    variant: 'android-allow'
                }
            ]
        };
    }

    if (isDesktop) {
        const browserLabel = isEdge ? 'Edge' : isWhale ? 'Whale' : 'Chrome';
        return {
            badge: `${browserLabel} 데스크톱 안내`,
            title: '주소창 왼쪽 사이트 아이콘에서 알림을 다시 켜요',
            copy: '데스크톱 브라우저도 거의 같은 위치에서 사이트 알림 권한을 바꿀 수 있어요.',
            note: '브라우저마다 메뉴 이름은 조금 달라도 보통 사이트 설정 또는 권한 메뉴에 있어요.',
            panels: [
                {
                    step: 'STEP 1',
                    title: '주소창 왼쪽 아이콘을 눌러요',
                    copy: '자물쇠나 사이트 정보 아이콘을 클릭해 주세요.',
                    variant: 'desktop-address'
                },
                {
                    step: 'STEP 2',
                    title: '사이트 설정 또는 권한을 열어요',
                    copy: '작은 팝업 안에서 사이트 설정으로 들어가 주세요.',
                    variant: 'desktop-settings'
                },
                {
                    step: 'STEP 3',
                    title: '알림을 허용으로 바꿔요',
                    copy: '허용으로 바꾸면 다시 해빛스쿨 푸시를 켤 수 있어요.',
                    variant: 'desktop-allow'
                }
            ]
        };
    }

    return {
        badge: '브라우저 안내',
        title: '사이트 설정에서 알림을 다시 켜요',
        copy: '브라우저마다 모양은 조금 달라도 보통 주소창 주변의 사이트 설정에서 바꿀 수 있어요.',
        note: '`권한`, `사이트 설정`, `알림` 같은 이름을 찾으면 됩니다.',
        panels: [
            {
                step: 'STEP 1',
                title: '주소창 주변의 사이트 아이콘을 눌러요',
                copy: '자물쇠, 정보, 슬라이더 같은 아이콘일 수 있어요.',
                variant: 'generic-address'
            },
            {
                step: 'STEP 2',
                title: '권한 또는 사이트 설정을 열어요',
                copy: '브라우저마다 이름은 달라도 권한 메뉴 안에 알림이 있어요.',
                variant: 'generic-settings'
            },
            {
                step: 'STEP 3',
                title: '알림을 허용으로 바꿔요',
                copy: '허용으로 바꾼 뒤 해빛스쿨로 돌아와 다시 켜면 됩니다.',
                variant: 'generic-allow'
            }
        ]
    };
}

// 영문(/en) 알림 설정 안내. 단계와 그림(variant)은 한국어와 같다.
function getEnglishNotificationGuideProfile({ isAndroid, isDesktop, isSamsungBrowser, isEdge, isWhale }) {
    const allowStep = (variant, copy) => ({ step: 'STEP 3', title: 'Switch notifications to Allow', copy, variant });
    if (isIOSPushDevice()) {
        return {
            badge: 'iPhone / iPad',
            title: 'Turn Habit School notifications back on in Settings',
            copy: 'On iPhone and iPad, notification permission for installed apps lives in the Settings app.',
            note: 'The wording can differ a little by device, but it is usually under Notifications in Settings.',
            panels: [
                { step: 'STEP 1', title: 'Open the Settings app', copy: 'Go to the iPhone Settings app, not the browser.', variant: 'ios-settings-home' },
                { step: 'STEP 2', title: 'Tap Notifications', copy: 'The Notifications menu lists permissions for each app.', variant: 'ios-settings-notifications' },
                allowStep('ios-settings-app', 'Then come back to the app and turn notifications on again.')
            ]
        };
    }

    if (isAndroid) {
        const browserLabel = isSamsungBrowser ? 'Samsung Internet' : isEdge ? 'Edge' : isWhale ? 'Whale' : 'Chrome';
        if (isStandalonePushMode()) {
            return {
                badge: 'Installed app on Android',
                title: `Turn notifications back on in ${browserLabel} site settings`,
                copy: 'The installed app shares its notification permission with the website. Change it once in the browser.',
                note: 'The installed app has no address bar, so open the same address in a browser tab to change it.',
                panels: [
                    { step: 'STEP 1', title: `Open Habit School in ${browserLabel}`, copy: 'Open the Habit School website in a browser tab, not the installed app.', variant: 'android-standalone-open-browser' },
                    { step: 'STEP 2', title: 'Tap the icon left of the address bar', copy: 'Open the site info panel and go to Permissions or Site settings.', variant: 'android-address' },
                    allowStep('android-allow', 'Then go back to the installed app and turn notifications on again.')
                ]
            };
        }
        return {
            badge: `${browserLabel} on Android`,
            title: 'Turn notifications back on from the icon left of the address bar',
            copy: 'Tap the icon on the left of the address bar to open the permissions menu.',
            note: 'The name varies by browser, but it is usually under Permissions or Site settings.',
            panels: [
                { step: 'STEP 1', title: 'Tap the icon left of the address bar', copy: 'It opens the site info panel.', variant: 'android-address' },
                { step: 'STEP 2', title: 'Tap Permissions', copy: 'Open Permissions or Site settings to change notifications.', variant: 'android-permissions' },
                allowStep('android-allow', 'Come back to Habit School and connect again right away.')
            ]
        };
    }

    if (isDesktop) {
        const browserLabel = isEdge ? 'Edge' : isWhale ? 'Whale' : 'Chrome';
        return {
            badge: `${browserLabel} on desktop`,
            title: 'Turn notifications back on from the site icon in the address bar',
            copy: 'Desktop browsers keep site notification permission in almost the same place.',
            note: 'The menu name varies by browser, but it is usually Site settings or Permissions.',
            panels: [
                { step: 'STEP 1', title: 'Click the icon left of the address bar', copy: 'Click the lock or site info icon.', variant: 'desktop-address' },
                { step: 'STEP 2', title: 'Open Site settings or Permissions', copy: 'Go to Site settings from the small pop-up.', variant: 'desktop-settings' },
                allowStep('desktop-allow', 'Once it is set to Allow, you can turn Habit School notifications on again.')
            ]
        };
    }

    return {
        badge: 'Browser guide',
        title: 'Turn notifications back on in site settings',
        copy: 'Browsers look a little different, but site settings are usually next to the address bar.',
        note: 'Look for Permissions, Site settings or Notifications.',
        panels: [
            { step: 'STEP 1', title: 'Tap the site icon near the address bar', copy: 'It may look like a lock, an info icon or sliders.', variant: 'generic-address' },
            { step: 'STEP 2', title: 'Open Permissions or Site settings', copy: 'Notifications are inside the permissions menu.', variant: 'generic-settings' },
            allowStep('generic-allow', 'Then come back to Habit School and turn them on again.')
        ]
    };
}

// 안내 그림 속 글자. 영문에서만 바꾼다(요소 글자 단위로만 바꿔 '알림'이 '알림 차단됨'을 건드리지 않게).
const NOTIFICATION_GUIDE_VISUAL_EN = [
    ['여기를 눌러요', 'Tap here'],
    ['해빛스쿨 앱', 'Habit School app'],
    ['Chrome에서 열기', 'Open in Chrome'],
    ['같은 주소를 브라우저 탭으로 한 번 열어 주세요', 'Open the same address in a browser tab once'],
    ['이 연결은 안전합니다.', 'Connection is secure'],
    ['연결은 안전합니다.', 'Connection is secure'],
    ['권한', 'Permissions'],
    ['알림 차단됨', 'Notifications blocked'],
    ['최근 방문: 오늘', 'Last visited: today'],
    ['알림', 'Notifications'],
    ['허용으로 바꾸면 끝나요', 'Switch it to Allow and you are done'],
    ['사이트 설정', 'Site settings'],
    ['권한 보기', 'View permissions'],
    ['쿠키 및 사이트 데이터', 'Cookies and site data'],
    ['허용', 'Allow'],
    ['드롭다운에서 허용을 선택해 주세요', 'Choose Allow from the dropdown'],
    ['설정 앱', 'Settings app'],
    ['설정', 'Settings'],
    ['일반', 'General'],
    ['열기', 'Open'],
    ['개인정보 보호 및 보안', 'Privacy & Security'],
    ['해빛스쿨', 'Habit School'],
    ['알림 허용을 켜 주세요', 'Turn on Allow Notifications'],
    ['또는 권한', 'or Permissions'],
    ['사이트 아이콘', 'Site icon']
];

function buildNotificationGuideVisual(variant) {
    const html = buildNotificationGuideVisualKo(variant);
    if (!isEnglishLocale()) return html;
    return NOTIFICATION_GUIDE_VISUAL_EN.reduce(
        (out, [ko, en]) => out.split(`>${ko}<`).join(`>${en}<`),
        html
    );
}

function isAppPushConnected() {
    return _pushTokenLinked === true;
}

function buildNotificationGuideVisualKo(variant) {
    switch (variant) {
        case 'android-address':
            return `
                <div class="notification-guide-mock notification-guide-mock-browser is-mobile">
                    <div class="notification-guide-callout top-left">여기를 눌러요</div>
                    <div class="notification-guide-browser-bar">
                        <div class="notification-guide-icon-pill is-highlight">≡</div>
                        <div class="notification-guide-url-pill">habitschool-staging.web.app</div>
                        <div class="notification-guide-toolbar-dot"></div>
                    </div>
                </div>`;
        case 'android-standalone-open-browser':
            return `
                <div class="notification-guide-mock notification-guide-mock-android-app">
                    <div class="notification-guide-mini-card">해빛스쿨 앱</div>
                    <div class="notification-guide-arrow-down">↓</div>
                    <div class="notification-guide-mini-card is-highlight">Chrome에서 열기</div>
                    <div class="notification-guide-setting-hint">같은 주소를 브라우저 탭으로 한 번 열어 주세요</div>
                </div>`;
        case 'android-permissions':
            return `
                <div class="notification-guide-mock notification-guide-mock-sheet">
                    <div class="notification-guide-sheet-row">이 연결은 안전합니다.</div>
                    <div class="notification-guide-sheet-row is-highlight">
                        <div>권한</div>
                        <small>알림 차단됨</small>
                    </div>
                    <div class="notification-guide-sheet-row">최근 방문: 오늘</div>
                </div>`;
        case 'android-allow':
            return `
                <div class="notification-guide-mock notification-guide-mock-settings">
                    <div class="notification-guide-setting-row is-highlight">
                        <span>알림</span>
                        <span class="notification-guide-toggle is-on"><span></span></span>
                    </div>
                    <div class="notification-guide-setting-hint">허용으로 바꾸면 끝나요</div>
                </div>`;
        case 'desktop-address':
            return `
                <div class="notification-guide-mock notification-guide-mock-browser is-desktop">
                    <div class="notification-guide-callout top-left">여기를 눌러요</div>
                    <div class="notification-guide-browser-top"></div>
                    <div class="notification-guide-browser-bar">
                        <div class="notification-guide-icon-pill is-highlight">🔒</div>
                        <div class="notification-guide-url-pill">habitschool-staging.web.app</div>
                        <div class="notification-guide-toolbar-dots"><span></span><span></span><span></span></div>
                    </div>
                </div>`;
        case 'desktop-settings':
            return `
                <div class="notification-guide-mock notification-guide-mock-sheet">
                    <div class="notification-guide-sheet-row">연결은 안전합니다.</div>
                    <div class="notification-guide-sheet-row is-highlight">
                        <div>사이트 설정</div>
                        <small>권한 보기</small>
                    </div>
                    <div class="notification-guide-sheet-row">쿠키 및 사이트 데이터</div>
                </div>`;
        case 'desktop-allow':
            return `
                <div class="notification-guide-mock notification-guide-mock-settings">
                    <div class="notification-guide-setting-row is-highlight">
                        <span>알림</span>
                        <span class="notification-guide-setting-value">허용</span>
                    </div>
                    <div class="notification-guide-setting-hint">드롭다운에서 허용을 선택해 주세요</div>
                </div>`;
        case 'ios-settings-home':
            return `
                <div class="notification-guide-mock notification-guide-mock-ios">
                    <div class="notification-guide-callout top-left">설정 앱</div>
                    <div class="notification-guide-ios-icon is-highlight">⚙️</div>
                    <div class="notification-guide-ios-label">설정</div>
                </div>`;
        case 'ios-settings-notifications':
            return `
                <div class="notification-guide-mock notification-guide-mock-settings">
                    <div class="notification-guide-setting-row">일반</div>
                    <div class="notification-guide-setting-row is-highlight">
                        <span>알림</span>
                        <span class="notification-guide-setting-value">열기</span>
                    </div>
                    <div class="notification-guide-setting-row">개인정보 보호 및 보안</div>
                </div>`;
        case 'ios-settings-app':
            return `
                <div class="notification-guide-mock notification-guide-mock-settings">
                    <div class="notification-guide-setting-row is-highlight">
                        <span>해빛스쿨</span>
                        <span class="notification-guide-toggle is-on"><span></span></span>
                    </div>
                    <div class="notification-guide-setting-hint">알림 허용을 켜 주세요</div>
                </div>`;
        case 'generic-settings':
            return `
                <div class="notification-guide-mock notification-guide-mock-sheet">
                    <div class="notification-guide-sheet-row is-highlight">
                        <div>사이트 설정</div>
                        <small>또는 권한</small>
                    </div>
                    <div class="notification-guide-sheet-row">쿠키 및 사이트 데이터</div>
                </div>`;
        case 'generic-allow':
            return `
                <div class="notification-guide-mock notification-guide-mock-settings">
                    <div class="notification-guide-setting-row is-highlight">
                        <span>알림</span>
                        <span class="notification-guide-setting-value">허용</span>
                    </div>
                </div>`;
        case 'generic-address':
        default:
            return `
                <div class="notification-guide-mock notification-guide-mock-browser is-mobile">
                    <div class="notification-guide-callout top-left">사이트 아이콘</div>
                    <div class="notification-guide-browser-bar">
                        <div class="notification-guide-icon-pill is-highlight">ⓘ</div>
                        <div class="notification-guide-url-pill">habitschool-staging.web.app</div>
                        <div class="notification-guide-toolbar-dot"></div>
                    </div>
                </div>`;
    }
}

function renderNotificationPermissionGuide() {
    const profile = getNotificationGuideProfile();
    const badgeEl = document.getElementById('notification-guide-badge');
    const titleEl = document.getElementById('notification-guide-title');
    const copyEl = document.getElementById('notification-guide-copy');
    const noteEl = document.getElementById('notification-guide-note');
    const panelsEl = document.getElementById('notification-guide-panels');
    if (!badgeEl || !titleEl || !copyEl || !noteEl || !panelsEl) return;

    badgeEl.textContent = profile.badge;
    titleEl.textContent = profile.title;
    copyEl.textContent = profile.copy;
    noteEl.textContent = profile.note;
    panelsEl.innerHTML = profile.panels.map(panel => `
        <section class="notification-guide-panel">
            <div class="notification-guide-panel-step">${panel.step}</div>
            <div class="notification-guide-panel-title">${panel.title}</div>
            <div class="notification-guide-panel-copy">${panel.copy}</div>
            ${buildNotificationGuideVisual(panel.variant)}
        </section>
    `).join('');
}

window.openNotificationPermissionGuide = function () {
    renderNotificationPermissionGuide();
    const modal = document.getElementById('notification-permission-guide-modal');
    if (modal) modal.style.display = 'flex';
};

window.closeNotificationPermissionGuide = function () {
    const modal = document.getElementById('notification-permission-guide-modal');
    if (modal) modal.style.display = 'none';
};

// 영문(/en)에서 쓰는 알림 상태 문구. 동작(action)과 버튼 모양은 한국어와 같다.
function localizePushPermissionUiState(state) {
    if (!isEnglishLocale() || !state) return state;
    const standalone = isStandalonePushMode();
    const byAction = {
        login: { status: t('auth.loginRequired'), helper: 'Get reminders as push notifications.', buttonLabel: 'Sign in first' },
        unsupported: { status: t('profile.notificationUnsupported'), helper: 'Try a supported browser such as Chrome, Edge or Safari.', buttonLabel: 'Not supported' },
        install: { status: t('profile.notificationInstallRequired'), helper: 'Add Habit School to your home screen, then tap this button from the installed app.', buttonLabel: window.getInstallButtonLabel?.() || 'Add to home screen' },
        disable: { status: t('profile.notificationGranted'), helper: 'You can turn Habit School notifications off with one tap.', buttonLabel: 'Turn off notifications' },
        guide: {
            status: t('profile.notificationDenied'),
            helper: standalone
                ? 'Open the guide to see how to turn them back on in your browser.'
                : 'Tap the button to see where to turn them back on in this browser.',
            buttonLabel: 'Show me how'
        },
        enable: {
            status: typeof Notification !== 'undefined' && Notification.permission === 'granted'
                ? 'Notification permission is already allowed.'
                : t('profile.notificationDefault'),
            helper: 'On iPhone, turn notifications on from the installed home screen app.',
            buttonLabel: t('notification.enable')
        }
    };
    return { ...state, ...(byAction[state.action] || {}) };
}

function getPushPermissionUiState(user = auth.currentUser) {
    return localizePushPermissionUiState(getPushPermissionUiStateKo(user));
}

function getPushPermissionUiStateKo(user = auth.currentUser) {
    if (!user) {
        return {
            status: '로그인 후 알림 상태를 확인할 수 있어요.',
            helper: '친구 요청, 챌린지 초대, 리마인더를 푸시 알림으로 받을 수 있어요.',
            buttonLabel: '로그인 필요',
            buttonMode: 'muted',
            disabled: true,
            action: 'login'
        };
    }

    if (!isPushSupportedInBrowser()) {
        return {
            status: '현재 브라우저에서는 푸시 알림을 지원하지 않아요.',
            helper: 'Chrome, Edge, Safari 같은 지원 브라우저에서 알림을 켤 수 있어요.',
            buttonLabel: '알림 미지원',
            buttonMode: 'muted',
            disabled: true,
            action: 'unsupported'
        };
    }

    if (isIOSPushDevice() && !isStandalonePushMode()) {
        return {
            status: 'iPhone과 iPad에서는 홈 화면 앱으로 설치한 뒤 알림을 켤 수 있어요.',
            helper: '먼저 해빛스쿨을 홈 화면 앱으로 설치한 뒤, 설치된 앱에서 이 버튼을 눌러 알림을 켜주세요.',
            buttonLabel: window.getInstallButtonLabel?.() || '홈 화면에 앱 설치',
            buttonMode: 'secondary',
            disabled: false,
            action: 'install'
        };
    }

    if (Notification.permission === 'granted') {
        if (isAppPushConnected()) {
            return {
                status: '이 기기에서 해빛스쿨 푸시 알림이 켜져 있어요.',
                helper: '원하면 버튼 한 번으로 해빛스쿨 푸시 알림만 끌 수 있어요.',
                buttonLabel: '알림 끄기',
                buttonMode: 'secondary',
                disabled: false,
                action: 'disable'
            };
        }

        return {
            status: isStandalonePushMode()
                ? '이 기기 알림 권한은 허용되어 있어요.'
                : '브라우저 알림 권한은 허용되어 있어요.',
            helper: '버튼 한 번으로 해빛스쿨 푸시 알림을 바로 켤 수 있어요.',
            buttonLabel: '알림 켜기',
            buttonMode: 'primary',
            disabled: false,
            action: 'enable'
        };
    }

    if (Notification.permission === 'denied') {
        return {
            status: isStandalonePushMode()
                ? '이 기기에서 해빛스쿨 알림이 차단되어 있어요.'
                : '브라우저에서 알림이 차단되어 있어요.',
            helper: isStandalonePushMode()
                ? '설정 안내를 열면 브라우저에서 다시 켜는 순서를 그림으로 보여드려요.'
                : '버튼을 누르면 지금 쓰는 브라우저 화면 기준으로 어디를 눌러야 하는지 그림으로 보여드려요.',
            buttonLabel: '설정 안내 보기',
            buttonMode: 'secondary',
            disabled: false,
            action: 'guide'
        };
    }

    return {
        status: '버튼을 눌러 푸시 알림을 켜면 친구와 챌린지 소식을 바로 받을 수 있어요.',
        helper: '특히 iPhone은 설치된 홈 화면 앱에서 직접 눌러야 알림 권한을 요청할 수 있어요.',
        buttonLabel: '알림 켜기',
        buttonMode: 'primary',
        disabled: false,
        action: 'enable'
    };
}

window.getAppPushPermissionState = function (user = auth.currentUser) {
    const state = getPushPermissionUiState(user);
    return {
        ...state,
        permission: typeof Notification !== 'undefined' ? Notification.permission : 'default',
        connected: isAppPushConnected()
    };
};

function updateNotificationPermissionCard(user = auth.currentUser) {
    const statusEl = document.getElementById('notification-permission-status');
    const helperEl = document.getElementById('notification-permission-helper');
    const buttonEl = document.getElementById('notification-permission-btn');
    if (!statusEl || !helperEl || !buttonEl) return;

    const state = getPushPermissionUiState(user);
    statusEl.textContent = state.status;
    helperEl.textContent = state.helper;
    buttonEl.textContent = state.buttonLabel;
    buttonEl.disabled = !!state.disabled;
    buttonEl.dataset.action = state.action || '';
    buttonEl.classList.toggle('is-secondary', state.buttonMode === 'secondary');
    buttonEl.classList.toggle('is-muted', state.buttonMode === 'muted');
    window.applyDietProgramUserData?.(window._dietProgramUserDataSnapshot || null);
}

async function ensureFirebaseMessaging() {
    if (_messagingPromise) return _messagingPromise;

    _messagingPromise = import('https://www.gstatic.com/firebasejs/12.19.0/firebase-messaging.js')
        .then(({ getMessaging, getToken, deleteToken, onMessage }) => {
            const messaging = getMessaging();

            if (!_foregroundPushListenerBound) {
                onMessage(messaging, (payload) => {
                    const { title, body } = payload.data || {};
                    if (title || body) showToast(isEnglishLocale() ? `${title || 'Habit School'} - ${body || ''}` : `${title || '해빛스쿨'} - ${body || ''}`);
                });
                _foregroundPushListenerBound = true;
            }

            return { messaging, getToken, deleteToken };
        });

    return _messagingPromise;
}

async function registerFCMToken(user) {
    if (!user || !isPushSupportedInBrowser()) return { status: 'unsupported' };
    if (isIOSPushDevice() && !isStandalonePushMode()) return { status: 'install-required' };
    if (Notification.permission !== 'granted') return { status: Notification.permission || 'default' };

    try {
        const { messaging, getToken } = await ensureFirebaseMessaging();
        const swReg = await navigator.serviceWorker.ready;
        const token = await getToken(messaging, {
            vapidKey: FCM_PUBLIC_VAPID_KEY,
            serviceWorkerRegistration: swReg
        });
        if (!token) return { status: 'token-missing' };

        await setDoc(getPushTokenDocRef(user.uid), {
            userId: user.uid,
            token,
            enabled: true,
            permission: Notification.permission,
            platform: getPushPlatformLabel(),
            browser: getPushBrowserLabel(),
            displayMode: getPushDisplayModeLabel(),
            linkedAt: serverTimestamp(),
            updatedAt: serverTimestamp()
        }, { merge: true });

        await setDoc(doc(db, 'users', user.uid), {
            fcmToken: token
        }, { merge: true });

        _pushTokenLinked = true;
        _pushTokenValue = token;
        return { status: 'granted', token };
    } catch (e) {
        console.warn('[FCM] 토큰 등록 실패:', e.message);
        return { status: 'error', message: e.message };
    }
}

async function disableFCMToken(user) {
    if (!user || !isPushSupportedInBrowser()) return { status: 'unsupported' };
    if (Notification.permission !== 'granted') return { status: Notification.permission || 'default' };

    try {
        const { messaging, getToken, deleteToken } = await ensureFirebaseMessaging();
        const swReg = await navigator.serviceWorker.ready;
        let currentToken = '';

        try {
            currentToken = await getToken(messaging, {
                vapidKey: FCM_PUBLIC_VAPID_KEY,
                serviceWorkerRegistration: swReg
            }) || '';
        } catch (_) {}

        await deleteToken(messaging).catch(() => false);

        const userRef = doc(db, 'users', user.uid);
        const storedSnap = await getDoc(userRef).catch(() => null);
        const storedToken = storedSnap?.data?.()?.fcmToken || '';
        await deleteDoc(getPushTokenDocRef(user.uid)).catch(() => {});
        if (!storedToken || !currentToken || storedToken === currentToken || storedToken === _pushTokenValue) {
            await setDoc(userRef, { fcmToken: deleteField() }, { merge: true });
        }

        _pushTokenLinked = false;
        _pushTokenValue = '';
        return { status: 'disabled' };
    } catch (e) {
        console.warn('[FCM] 토큰 해제 실패:', e.message);
        return { status: 'error', message: e.message };
    }
}

async function syncCurrentPushState(user = auth.currentUser) {
    if (!user) {
        _pushTokenLinked = false;
        _pushTokenValue = '';
        updateNotificationPermissionCard(null);
        return { status: 'signed-out' };
    }

    if (Notification.permission !== 'granted') {
        await hydratePushTokenLinkState(user);
        updateNotificationPermissionCard(user);
        return { status: Notification.permission || 'default' };
    }

    const result = await registerFCMToken(user);
    updateNotificationPermissionCard(user);
    return result;
}

window.requestAppNotificationPermission = async function (options = {}) {
    const user = auth.currentUser;
    const state = getPushPermissionUiState(user);
    const ensureEnabled = options?.ensureEnabled === true;
    const buildResult = ({ status = '', connected = isAppPushConnected(), action = state.action || '' } = {}) => ({
        status,
        connected: !!connected,
        action
    });
    if (!user) {
        showToast(isEnglishLocale() ? t('toast.loginRequiredShort') : '먼저 로그인해 주세요.');
        return buildResult({ status: 'signed-out', connected: false, action: 'login' });
    }

    if (state.action === 'unsupported') {
        showToast(isEnglishLocale() ? t('profile.notificationUnsupported') : '이 브라우저에서는 푸시 알림을 지원하지 않아요.');
        updateNotificationPermissionCard(user);
        return buildResult({ status: 'unsupported', connected: false, action: 'unsupported' });
    }

    if (state.action === 'install') {
        window.handleInstallCtaAction?.();
        updateNotificationPermissionCard(user);
        return buildResult({ status: 'install-required', connected: false, action: 'install' });
    }

    if (state.action === 'guide') {
        openNotificationPermissionGuide();
        updateNotificationPermissionCard(user);
        return buildResult({ status: 'permission-denied', connected: false, action: 'guide' });
    }

    const buttonEl = document.getElementById('notification-permission-btn');
    if (buttonEl) {
        buttonEl.disabled = true;
        buttonEl.textContent = isEnglishLocale() ? t('common.loading') : '확인 중...';
    }

    try {
        if (state.action === 'disable') {
            if (ensureEnabled) {
                return buildResult({ status: 'granted', connected: true, action: 'enable' });
            }
            const result = await disableFCMToken(user);
            if (result.status === 'disabled') {
                showToast(isEnglishLocale() ? 'Habit School notifications are off on this device.' : '이 기기의 해빛스쿨 푸시 알림을 껐어요.');
            } else {
                showToast(isEnglishLocale() ? 'Could not turn notifications off. Please try again shortly.' : '알림 끄기 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.');
            }
            updateNotificationPermissionCard(user);
            return buildResult({ status: result.status || 'error', connected: false, action: 'disable' });
        }

        if (Notification.permission !== 'granted') {
            const permission = await Notification.requestPermission();
            if (permission !== 'granted') {
                showToast(permission === 'denied'
                    ? (isEnglishLocale() ? 'Notification permission is blocked.' : '알림 권한이 차단되었어요.')
                    : (isEnglishLocale() ? 'The notification permission request was cancelled.' : '알림 권한 요청이 취소되었어요.'));
                updateNotificationPermissionCard(user);
                return buildResult({
                    status: permission === 'denied' ? 'permission-denied' : 'permission-dismissed',
                    connected: false,
                    action: 'enable'
                });
            }
        }

        const result = await registerFCMToken(user);
        if (result.status === 'granted') {
            showToast(isEnglishLocale() ? 'Notifications are on for this device.' : '이 기기의 푸시 알림이 연결되었어요.');
            return buildResult({ status: 'granted', connected: true, action: 'enable' });
        } else if (result.status === 'token-missing') {
            showToast(isEnglishLocale() ? 'Could not set up notifications yet. Please try again shortly.' : '알림 토큰을 아직 만들지 못했어요. 잠시 후 다시 시도해 주세요.');
        } else if (result.status === 'error') {
            showToast(isEnglishLocale() ? 'Something went wrong turning on notifications. Please try again shortly.' : '알림 연결 중 오류가 있었어요. 잠시 후 다시 시도해 주세요.');
        }
        return buildResult({ status: result.status || 'error', connected: false, action: 'enable' });
    } catch (error) {
        console.warn('[FCM] 권한 요청 실패:', error.message);
        showToast(isEnglishLocale() ? 'Something went wrong checking notification permission.' : '알림 권한 확인 중 문제가 생겼어요.');
        return buildResult({ status: 'error', connected: false, action: state.action || 'enable' });
    } finally {
        updateNotificationPermissionCard(user);
    }
};

window.ensureAppNotificationPermission = function () {
    return window.requestAppNotificationPermission({ ensureEnabled: true });
};

window.addEventListener('pageshow', () => updateNotificationPermissionCard(auth.currentUser));
window.addEventListener('focus', () => updateNotificationPermissionCard(auth.currentUser));
window.addEventListener('install-cta-state-changed', () => updateNotificationPermissionCard(auth.currentUser));
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) updateNotificationPermissionCard(auth.currentUser);
});
