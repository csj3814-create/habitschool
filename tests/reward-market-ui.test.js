import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readRepoFile } from './source-helpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// 화면 문구는 사전으로 옮겼다(해외 3단계 E3). 도우미가 t('키') 를 한국어로 펼쳐 준다.
const rewardMarketSource = readRepoFile('js/reward-market.js');
const rewardMarketStyles = readFileSync(
    path.resolve(__dirname, '../styles-reward-market.css'),
    'utf8'
);

describe('reward market UI render wiring', () => {
    it('keeps recipient phone input wired to the current snapshot renderer', () => {
        expect(rewardMarketSource).toMatch(
            /window\.handleRewardRecipientPhoneInput\s*=\s*function\s*\(\)\s*\{\s*renderRewardMarketSnapshot\(\);/s
        );
    });

    it('rerenders the current reward-market snapshot after saving the recipient phone', () => {
        expect(rewardMarketSource).toMatch(
            /async function persistRewardRecipientPhone[\s\S]*renderRewardMarketSnapshot\(\);[\s\S]*showToast\('쿠폰 수령 연락처를 저장했어요\.'\);/s
        );
    });

    it('renders compact reward-market values and formats stock validity labels', () => {
        expect(rewardMarketSource).toContain('const faceValueLabel = formatKrw(item.faceValueKrw || 0);');
        expect(rewardMarketSource).toContain('priceA11yLabel');
        expect(rewardMarketSource).toContain('aria-label');
        expect(rewardMarketSource).toContain('reward-market-price-chip');
        expect(rewardMarketSource).toContain('reward-market-price-separator');
        expect(rewardMarketSource).toContain("'<span class=\"reward-market-price-chip\"><strong>' + formatNumber(costValue)");
        expect(rewardMarketSource).toContain("'<span class=\"reward-market-price-chip\"><strong>' + escapeHtml(faceValueLabel)");
        expect(rewardMarketStyles).toContain('justify-content: center;');
        expect(rewardMarketStyles).toContain('overflow: hidden;');
        expect(rewardMarketStyles).toMatch(/\.reward-market-price-chip strong\s*\{[\s\S]*font-size: 17px;/);
        expect(rewardMarketSource).toContain('formatRewardMarketStockLabel');
        // 사전으로 옮기며 자리표시로 바뀌었다(해외 3단계 E3). 글자는 그대로다.
        expect(rewardMarketSource).toContain("t('유효기간 {n}일', { n: match[1] })");
    });

    it('wires coupon visual expand, used, and delete handlers for the vault', () => {
        expect(rewardMarketSource).toContain('window.toggleRewardCouponVisual = function');
        expect(rewardMarketSource).toContain('window.markRewardCouponUsedItem = async function');
        expect(rewardMarketSource).toContain('window.deleteRewardCouponItem = async function');
        expect(rewardMarketSource).toContain("httpsCallable(functions, 'markRewardCouponUsed')");
        expect(rewardMarketSource).toContain("httpsCallable(functions, 'deleteRewardCoupon')");
        expect(rewardMarketSource).toContain('reward-coupon-remove');
        expect(rewardMarketSource).toContain('canMarkRewardCouponUsedItem');
        expect(rewardMarketSource).toContain('canDeleteRewardCouponItem');
        expect(rewardMarketSource).toContain('await askConfirm({');
        expect(rewardMarketStyles).toContain('.reward-coupon-remove.is-delete');
        expect(rewardMarketSource).toContain('reward-coupon-product-thumb');
    });

    it('offers a rate-limited server-side MMS resend for live coupons', () => {
        expect(rewardMarketSource).toContain("httpsCallable(functions, 'resendRewardCoupon')");
        expect(rewardMarketSource).toContain('function canResendRewardCouponItem');
        expect(rewardMarketSource).toContain('window.resendRewardCouponItem = async function');
        expect(rewardMarketSource).toContain('문자로 다시 받기');
        expect(rewardMarketSource).toContain('쿠폰 MMS를 다시 받을까요?');
        expect(rewardMarketSource).toContain('재발송 요청이 접수됐어요.');
        expect(rewardMarketSource).not.toContain('쿠폰을 다시 보냈어요.');
        expect(rewardMarketStyles).toContain('.reward-coupon-remove.is-resend');
    });

    it('separates provider SMS evidence from an app-stored PIN or barcode', () => {
        expect(rewardMarketSource).toContain('function hasRewardCouponProviderSmsEvidence');
        expect(rewardMarketSource).toContain("sendCode === '1000'");
        expect(rewardMarketSource).toContain("pinCode === '01'");
        expect(rewardMarketSource).toContain("return '문자 발송 완료 · 문자함 확인';");
        expect(rewardMarketSource).toContain("return '문자 재발송 요청됨';");
        expect(rewardMarketSource).toContain("return '발급 정보 확인 필요';");
        expect(rewardMarketSource).toContain('상품 이미지입니다. 실제 쿠폰 PIN·바코드는 문자함에서 확인해 주세요.');
        expect(rewardMarketSource).toContain('앱에는 PIN이 보관되지 않아 문자함에서 확인해 주세요.');
    });

    it('recovers stuck live coupon details after the fast market snapshot renders', () => {
        expect(rewardMarketSource).toContain("httpsCallable(functions, 'reconcileRewardCoupon')");
        expect(rewardMarketSource).toContain('async function reconcilePendingRewardCoupons()');
        expect(rewardMarketSource).toContain("String(item.status || '').trim() === 'pending_issue'");
        expect(rewardMarketSource).toContain("return '발급 정보 확인 중';");
        expect(rewardMarketSource).toContain('void reconcilePendingRewardCoupons();');
        expect(rewardMarketSource).toContain('reconcileAttemptedCouponIds: new Set()');
    });

    it('falls back from blocked or broken provider coupon images to the local PIN barcode', () => {
        expect(rewardMarketSource).toContain('failedCouponVisualUrls: new Set()');
        expect(rewardMarketSource).toContain("globalThis.location?.protocol === 'https:'");
        expect(rewardMarketSource).toContain('ensureRewardCouponImageFallbackHandling');
        expect(rewardMarketSource).toContain('data-coupon-visual-url');
        expect(rewardMarketSource).toContain('buildMockBarcodeDataUrl(pinCode');
    });

    // 공급사가 http:// 쿠폰 이미지를 주면 HTTPS 앱이 mixed content로 막아 기프티콘이 아예
    // 안 보였다. 발급·복구 때 Storage로 옮겨 둔 HTTPS 사본을 먼저 쓴다.
    it('prefers the mirrored HTTPS coupon image over the provider original', () => {
        expect(rewardMarketSource).toContain("String(item.couponImageStorageUrl || '').trim()");
        expect(rewardMarketSource).toContain('const mirroredImageUrl');
        expect(rewardMarketSource).toMatch(
            /const usableCouponImageUrl = couponImageUrl\s*\|\|\s*\(providerImageUrl/
        );
        expect(rewardMarketSource).toContain("String(item.couponImageStorageUrl || '').trim()\n        || String(item.couponImgUrl || '').trim()");
    });

    // 공급사 쿠폰 이미지에 이미 상품 사진과 상품명이 들어 있어서, 상품 썸네일까지 얹으면
    // 같은 커피 사진이 두 번 나왔다. 썸네일은 PIN 바코드만 있을 때만 상품을 알려 준다.
    it('drops the product thumbnail when the real gifticon image is shown', () => {
        expect(rewardMarketSource).toContain(
            "if (visual?.kind === 'product' || visual?.kind === 'coupon') {"
        );
        expect(rewardMarketSource).toContain('function buildCouponProductThumb');
        expect(rewardMarketSource).toContain('reward-coupon-product-thumb');
    });

    it('drops the "check your text messages" note once a real coupon image is on screen', () => {
        expect(rewardMarketSource).toContain("if (getRewardCouponVisualSource(item)?.kind === 'coupon') return '';");
        expect(rewardMarketSource).toContain("if (item.deliveredViaMmsAt && !hasRewardCouponPayload(item)) return '문자로 발급됨';");
    });

    // 서버가 이중 차감을 막으려고 발급을 건너뛰고 기존 건을 돌려줄 때도 "도착했어요"라고
    // 말해서, 포인트도 그대로고 쿠폰도 없는 화면이 성공처럼 보였다.
    it('never claims a coupon arrived when the server returned an existing record', () => {
        expect(rewardMarketSource).toContain('function buildRewardRedemptionResultLabel');
        expect(rewardMarketSource).toContain("if (result?.unresolved === true)");
        expect(rewardMarketSource).toContain("if (result?.recovered === true)");
        expect(rewardMarketSource).toContain("if (result?.existing === true)");
        expect(rewardMarketSource).toContain("showToast(getRewardItemText(item) + ' ' + buildRewardRedemptionResultLabel(result));");
        expect(rewardMarketSource).not.toMatch(
            /const statusLabel = result\?\.status === 'failed_manual_review'/
        );
    });

    // 공급사 발급이 70초를 넘기면 클라이언트 기본 timeout이 먼저 끊어 deadline-exceeded를
    // 띄웠고, 실제로는 발급되고 있는 교환을 사용자가 실패로 읽고 반복해서 눌렀다.
    it('waits as long as the server does and shows progress while a coupon is issued', () => {
        expect(rewardMarketSource).toContain('const REWARD_REDEMPTION_TIMEOUT_MS = 180_000;');
        expect(rewardMarketSource).toMatch(
            /httpsCallable\(functions, 'redeemRewardCoupon', \{\s*timeout: REWARD_REDEMPTION_TIMEOUT_MS,/
        );
        expect(rewardMarketSource).toContain('function startRewardRedemptionProgress');
        expect(rewardMarketSource).toContain('function stopRewardRedemptionProgress');
        expect(rewardMarketSource).toContain('redeemingSku:');
    });

    // 실측 3초짜리 작업에 "약 90초 남았어요"를 띄우면 짧은 대기가 긴 대기로 읽힌다.
    // 남은 시간은 알 수 없으므로 예고하지 않고, 늦어질 때만 경과 시간을 말한다.
    it('does not promise a countdown it cannot know', () => {
        expect(rewardMarketSource).not.toContain('REWARD_REDEMPTION_EXPECTED_MS');
        expect(rewardMarketSource).not.toContain('초 남았어요');
        expect(rewardMarketSource).toContain('const REWARD_REDEMPTION_PROGRESS_DELAY_MS = 5_000;');
        expect(rewardMarketSource).toContain("{sec}초째. 다시 누르지 말아 주세요.', { name, sec: elapsedSec })");
    });

    it('blocks a repeat press while the same coupon is still being issued', () => {
        expect(rewardMarketSource).toContain('function isRewardRedemptionInFlight');
        expect(rewardMarketSource).toContain("if (isRewardRedemptionInFlight(item.sku)) {");
        expect(rewardMarketSource).toContain("label = '발급 중…';");
        expect(rewardMarketSource).toContain("if (isRewardRedemptionInFlight()) {");
        expect(rewardMarketSource).toContain("code === 'functions/deadline-exceeded'");
    });

    it('labels catalog-derived coupon expiry without showing a blank dash', () => {
        expect(rewardMarketSource).toContain("const expiresTitle = '유효기간';");
        expect(rewardMarketSource).not.toContain('유효기간(상품 기준)');
        expect(rewardMarketSource).toContain("escapeHtml(expiresTitle) + ' ' + escapeHtml(expiresLabel)");
    });

    it('folds used or expired coupon media until the user expands the archived coupon', () => {
        expect(rewardMarketSource).toContain('expandedArchivedCouponIds: new Set()');
        expect(rewardMarketSource).toContain('function canFoldRewardCouponItem');
        expect(rewardMarketSource).toContain('function buildArchivedCouponSummary');
        expect(rewardMarketSource).toContain('window.toggleRewardCouponArchiveDetail = function');
        expect(rewardMarketSource).toContain('is-archived-collapsed');
        expect(rewardMarketSource).toContain('isArchivedExpanded ? buildCouponMedia(item) :');
        expect(rewardMarketSource).toContain('rewardMarketState.expandedArchivedCouponIds.delete(redemptionId);');
        expect(rewardMarketStyles).toContain('.reward-coupon-archive-summary.is-collapsed');
        expect(rewardMarketStyles).toContain('filter: blur(0.8px);');
    });

    it('supports collapsed reward phone view with an explicit edit action', () => {
        expect(rewardMarketSource).toContain('phoneEditorOpen');
        expect(rewardMarketSource).toContain('reward-market-phone-summary');
        expect(rewardMarketSource).toContain('window.editRewardRecipientPhone = function');
    });

    it('keeps operations-only market limits and provider reasons out of the user view', () => {
        expect(rewardMarketSource).toMatch(/function buildCompactLimitChip[\s\S]*return '';/);
        expect(rewardMarketSource).toMatch(/function renderRewardMarketMetaView[\s\S]*metaEl\.innerHTML = '';/);
        expect(rewardMarketSource).not.toContain('renderRewardMarketStatus(settings.issuanceBlockedReason');
        expect(rewardMarketSource).not.toContain('helper = settings.issuanceBlockedReason');
        expect(rewardMarketStyles).toContain('.reward-market-status.is-empty');
    });

    it('marks barcode lightbox state explicitly for rotated fullscreen rendering', () => {
        expect(rewardMarketSource).toContain("lightboxEl.classList.toggle('is-barcode-open'");
        expect(rewardMarketSource).toContain("lightboxEl.classList.remove('is-barcode-open')");
        expect(rewardMarketSource).toContain("imageEl.classList.toggle('is-rotated-barcode'");
        expect(rewardMarketSource).toContain('formatCouponExpiryLabel');
        expect(rewardMarketSource).toContain('일 남음');
        expect(rewardMarketSource).toContain("'<span>' + escapeHtml(expiresTitle) + ' ' + escapeHtml(expiresLabel) + '</span>'");
        expect(rewardMarketSource).not.toContain('`${expiresLabel}까지`');
    });
});
