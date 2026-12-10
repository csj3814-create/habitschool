// 포인트만 오간 기록(소모임 참가비·환불·완주 보상, 해빛 배지, 해빛 코칭)은 HBT 내역이 아니라
// 포인트 내역에 제 이름으로 나온다. 2026-12-10 운영에서 소모임 참가비가 HBT 내역에
// "exercise_group_entry · 0 HBT" 로 보였다.
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KO_MESSAGES } from '../js/i18n-ko.js';
import { EN_MESSAGES } from '../js/i18n-en.js';

const ROOT = join(__dirname, '..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');
const app = read('js/app-core.js');

function cut(startMarker, endMarker) {
    const start = app.indexOf(startMarker);
    const end = app.indexOf(endMarker, start);
    expect(start, startMarker).toBeGreaterThan(-1);
    expect(end, endMarker).toBeGreaterThan(start);
    return app.slice(start, end);
}

function load(messages, isEnglish) {
    const source = cut('function formatAssetHistoryAmount(', '\nfunction normalizeAssetTransactionChainKey(')
        + cut('const POINT_ONLY_TRANSACTIONS = {', '\nfunction shouldHideAssetHbtHistoryTransaction(');
    return new Function('t', 'isEnglishLocale', `${source}; return { POINT_ONLY_TRANSACTIONS, buildPointOnlyHistoryItem };`)(
        (key) => messages[key] ?? key,
        () => isEnglish
    );
}

const at = { sortKey: '2026-12-06T11:47:10.800Z', date: '2026. 12. 6.' };
const ko = load(KO_MESSAGES, false);
const en = load({ ...KO_MESSAGES, ...EN_MESSAGES }, true);

describe('포인트만 오간 기록', () => {
    it.each([
        ['exercise_group_entry', { pointsUsed: 200, entryFeePoints: 200 }, '소모임 참가비', 'Group entry fee', '-200 P', 'negative', '차감'],
        ['exercise_group_entry_refund', { refundPoints: 200 }, '소모임 참가비 환불', 'Group entry fee refund', '+200 P', 'positive', '지급'],
        ['exercise_group_reward', { rewardPoints: 1000 }, '소모임 완주 보상', 'Group completion reward', '+1,000 P', 'positive', '지급'],
        ['monthly_coaching', { pointsUsed: 300 }, '해빛 코칭', 'Haebit Coaching', '-300 P', 'negative', '차감'],
    ])('%s', (type, fields, koLabel, enLabel, amountText, amountClass, statusText) => {
        expect(ko.buildPointOnlyHistoryItem({ type, ...fields }, at)).toMatchObject({ ...at, label: koLabel, amountText, amountClass, statusText });
        expect(en.buildPointOnlyHistoryItem({ type, ...fields }, at).label).toBe(enLabel);
    });

    it('해빛 배지는 배지 이름으로, 모르는 배지는 묶음 이름으로 적는다', () => {
        const label = (badgeId) => ko.buildPointOnlyHistoryItem({ type: 'feature_badge', badgeId, pointsUsed: 100 }, at).label;
        expect(label('habit')).toBe(KO_MESSAGES['unlock.badge.habit']);
        expect(label('unknown')).toBe(KO_MESSAGES['unlock.badges.title']);
    });

    it('예전 참가비 기록에 pointsUsed 가 없으면 entryFeePoints 를 쓴다', () => {
        expect(ko.buildPointOnlyHistoryItem({ type: 'exercise_group_entry', entryFeePoints: 200 }, at).amountText).toBe('-200 P');
    });

    it('오간 포인트가 없으면(무료 배지·빈 칸) 줄을 만들지 않는다', () => {
        expect(ko.buildPointOnlyHistoryItem({ type: 'feature_badge', badgeId: 'first', pointsUsed: 0 }, at)).toBeNull();
        expect(ko.buildPointOnlyHistoryItem({ type: 'exercise_group_reward' }, at)).toBeNull();
    });

    it('체인으로 거르거나 HBT 내역을 만들기 전에 포인트 내역으로 보낸다', () => {
        const loop = cut('txSnap.forEach(txDoc => {', 'if (shouldBuildPointItems && pointSnap && !pointSnap.empty) {');
        const branch = loop.indexOf('if (POINT_ONLY_TRANSACTIONS[tx.type]) {');
        expect(branch).toBeGreaterThan(-1);
        expect(branch).toBeLessThan(loop.indexOf('doesTransactionMatchActiveChain(tx)'));
        expect(loop.slice(branch, loop.indexOf('hbtItems.push('))).toMatch(/pointItems\.push\(pointItem\);\s*return;/);
    });

    it('서버가 적는 소모임 기록은 모두 회원 화면과 관제탑에 이름이 있다', () => {
        const server = readdirSync(join(ROOT, 'functions')).filter((name) => name.endsWith('.js'))
            .map((name) => read(`functions/${name}`)).join('\n');
        const written = new Set([...server.matchAll(/type: ?"(exercise_group_[a-z_]+)"/g)].map((match) => match[1]));
        expect(written.size).toBeGreaterThanOrEqual(2);
        const admin = read('admin.html');
        Object.keys(ko.POINT_ONLY_TRANSACTIONS).concat([...written]).forEach((type) => {
            expect(ko.POINT_ONLY_TRANSACTIONS, type).toHaveProperty(type);
            expect(admin, type).toMatch(new RegExp(`\\b${type}: '`));
        });
    });
});
