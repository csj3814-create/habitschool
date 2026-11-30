import { describe, expect, it } from 'vitest';
import { buildAdminPrescriptionDrafts } from '../js/admin-utils.js';

// 2026-11-30 대표 지적: "이런 멘트는 너무 AI 티가 나." 혈당 경보 문장을 직접 고쳤다.
//   전: 기준 126 mg/dL보다 높고, 최근 30일에는 이번 한 번입니다.
//       한 번으로 판단하진 않을게요. … 두세 번 값이 모여야 제대로 보입니다.
//   후: 당뇨 기준인 126 mg/dL보다 높기 때문에 한 번뿐이긴 하지만 신경 써야 합니다.
//       며칠간 아침 공복 혈당 재서 올려 주세요. 신경 써서 봐 드릴게요.
// 기준에 이름을 붙이고, 사실을 늘어놓지 않고 이유로 잇고, 해명은 빼고, 사람이 본다는 한 마디로 끝낸다.
// 나머지 처방 문구도 같은 결로 고쳤다(marketing/WRITING_VOICE.md 와 같은 기준).

const TODAY = '2026-11-30';
const day = (n) => {
    const d = new Date(`${TODAY}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - n);
    return d.toISOString().slice(0, 10);
};
const alertOf = (...readings) => buildAdminPrescriptionDrafts({
    logs: readings.map((metrics, i) => ({ date: day(i), metrics })),
    todayStr: TODAY,
}).find((d) => d.key.startsWith('alert'));
const metric = (key, label, unit, decimals, previous, recent, direction, percentile) => ({
    key, label, unit, decimals, percentile,
    summary: { previous, recent, delta: recent - previous, direction },
});
const one = (m) => buildAdminPrescriptionDrafts({ trendMetrics: [m], todayStr: TODAY })[0];

const ALL_DRAFTS = () => [
    alertOf({ glucose: 143 }),
    alertOf({ glucose: 126 }),
    alertOf({ glucose: 141 }, { glucose: 133 }),
    alertOf({ bpSystolic: 152, bpDiastolic: 96 }),
    alertOf({ bpSystolic: 152, bpDiastolic: 96 }, { bpSystolic: 146, bpDiastolic: 92 }),
    alertOf({ bpSystolic: 150, bpDiastolic: 82 }, { bpSystolic: 148, bpDiastolic: 80 }),
    alertOf({ bpSystolic: 132, bpDiastolic: 97 }, { bpSystolic: 130, bpDiastolic: 96 }),
    ...[
        metric('steps', '걸음수', '보', 0, 7200, 5100, 'worsened'),
        metric('glucose', '공복혈당', ' mg/dL', 0, 98, 112, 'worsened'),
        metric('hba1c', '당화혈색소', '%', 1, 5.8, 6.2, 'worsened'),
        metric('visceral', '내장지방', '', 0, 8, 10, 'worsened'),
        metric('steps', '걸음수', '보', 0, 7200, 9549, 'improved', 85),
        metric('steps', '걸음수', '보', 0, 3200, 4300, 'improved', 20),
        metric('nonHdl', 'non-HDL', ' mg/dL', 0, 150, 128, 'improved'),
        metric('muscle', '골격근량', 'kg', 1, 26, 27.5, 'improved'),
        metric('bodyFat', '체지방률', '%', 1, 28, 25, 'improved'),
        metric('visceral', '내장지방', '', 0, 11, 9, 'improved'),
    ].map(one),
    ...[7, 10, 20, 45, 100, 400].map((streak) =>
        buildAdminPrescriptionDrafts({ logs: [{ date: TODAY }], streak, todayStr: TODAY })[0]),
].filter(Boolean);

describe('대표가 고친 문장', () => {
    it('혈당 1회 경보는 대표가 고친 문장 그대로 나간다', () => {
        expect(alertOf({ glucose: 143 }).message).toBe(
            '11월 30일 공복혈당이 143 mg/dL 나왔네요. 당뇨 기준인 126 mg/dL보다 높기 때문에 한 번뿐이긴 하지만 신경 써야 합니다.\n'
            + '며칠간 아침 공복 혈당 재서 올려 주세요. 신경 써서 봐 드릴게요.'
        );
    });

    it('해명·장담·격언 투를 쓰지 않는다', () => {
        const text = ALL_DRAFTS().map((d) => `${d.summary}\n${d.message}`).join('\n');
        for (const phrase of [
            '판단하진 않을게요', '두세 번 값이 모여야', '제대로 보입니다', // 방법론 해명
            '금방 돌아옵니다', '확실히', '아주 좋은 신호', // 근거 없는 장담
            '아니라 생활', '든든한 저축', '다음 고비', // 대구·비유·격언
            '반복돼서 말씀드려요', '한 번 더 재 볼까요', '이번 주 한 가지만',
        ]) {
            expect(text, phrase).not.toContain(phrase);
        }
    });
});

describe('기준은 이름과 함께, 맞는 말로', () => {
    it('공복혈당 126 은 당뇨 기준, 140/90 은 고혈압 기준이라고 부른다', () => {
        expect(alertOf({ glucose: 141 }, { glucose: 133 }).message).toContain('당뇨 기준인 126 mg/dL 이상인 게');
        expect(alertOf({ bpSystolic: 152, bpDiastolic: 96 }).message).toContain('고혈압 기준인 140/90 mmHg 이상이라');
    });

    it('한쪽만 걸린 혈압의 145·95 는 고혈압 기준이라고 부르지 않는다', () => {
        for (const draft of [
            alertOf({ bpSystolic: 150, bpDiastolic: 82 }, { bpSystolic: 148, bpDiastolic: 80 }),
            alertOf({ bpSystolic: 132, bpDiastolic: 97 }, { bpSystolic: 130, bpDiastolic: 96 }),
        ]) {
            expect(draft.message).not.toContain('고혈압 기준');
            expect(draft.message).toContain('진료');
        }
    });

    it('다른 쪽 혈압이 비어 있으면 150/- 대신 걸린 쪽 값으로 말한다', () => {
        const draft = alertOf({ bpSystolic: 150 }, { bpSystolic: 148 });
        expect(draft.message).not.toMatch(/\/-|-\//);
        expect(draft.message).toContain('수축기혈압이 150 mmHg 나왔네요. 145 mmHg 이상인 게');
    });

    it('근육은 식사 뒤 혈당을 가장 많이 받아 쓰는 곳이라고, 조건까지 말한다', () => {
        const note = one(metric('muscle', '골격근량', 'kg', 1, 26, 27.5, 'improved')).message;
        expect(note).toContain('식사 뒤 혈당을 제일 많이 받아 쓰는 곳');
    });
});

describe('검토에서 찾은 자리(2026-11-30)', () => {
    it('혈압도 1회엔 진료를 말하지 않고, 반복이면 진료와 횟수를 말한다', () => {
        expect(alertOf({ bpSystolic: 152, bpDiastolic: 96 }).message).not.toContain('진료');
        const twice = alertOf({ bpSystolic: 152, bpDiastolic: 96 }, { bpSystolic: 146, bpDiastolic: 92 }).message;
        expect(twice).toContain('진료');
        expect(twice).toContain('2번째');
    });

    it('더 최근의 1회 경보가 반복 경보를 가리지 않는다', () => {
        // 11/30 양쪽 152/96 한 번, 그 전에 수축기만 150·148 두 번 → 진료 권유가 나가야 한다.
        const draft = alertOf(
            { bpSystolic: 152, bpDiastolic: 96 },
            { bpSystolic: 150, bpDiastolic: 82 },
            { bpSystolic: 148, bpDiastolic: 80 },
        );
        expect(draft.message).toContain('진료');
        expect(draft.message).not.toContain('한 번이긴');
    });

    it('당화혈색소가 당뇨 진단 기준 6.5% 이상이면 식단 팁 대신 진료를 권한다', () => {
        const overDraft = one(metric('hba1c', '당화혈색소', '%', 1, 6.1, 6.8, 'worsened'));
        const over = overDraft.message;
        expect(over).toContain('당뇨 진단 기준인 6.5% 이상이라 진료');
        expect(over).not.toContain('잡곡밥');
        // 머리 줄도 본문과 같은 말을 한다.
        expect(overDraft.summary).toContain('병원에 한번 가 보셔야 해요');
        const under = one(metric('hba1c', '당화혈색소', '%', 1, 5.8, 6.2, 'worsened')).message;
        expect(under).toContain('잡곡밥');
        expect(under).not.toContain('진료');
    });

    it('걸음수 하나로 주 150분을 장담하지 않는다', () => {
        for (const [previous, recent] of [[7200, 9549], [3200, 4300], [5000, 6100]]) {
            const draft = one(metric('steps', '걸음수', '보', 0, previous, recent, 'improved', 50));
            if (draft) expect(draft.message).not.toContain('150분');
        }
    });

    it('2주까지 남은 날을 다음 주라고 뭉뚱그리지 않는다', () => {
        const streak = (days) => buildAdminPrescriptionDrafts({ logs: [{ date: TODAY }], streak: days, todayStr: TODAY })[0].message;
        expect(streak(13)).toContain('2주까지 이제 하루 남았어요');
        expect(streak(11)).toContain('사흘 남았어요');
        expect(streak(7)).toContain('일주일 남았어요');
    });
});

describe('틀에서 찍은 티가 나지 않게', () => {
    it('경보 카드마다 마무리가 다르다', () => {
        const endings = [
            alertOf({ glucose: 143 }),
            alertOf({ glucose: 141 }, { glucose: 133 }),
            alertOf({ bpSystolic: 152, bpDiastolic: 96 }),
            alertOf({ bpSystolic: 152, bpDiastolic: 96 }, { bpSystolic: 146, bpDiastolic: 92 }),
        ].map((d) => d.message.split('\n')[1]);
        expect(new Set(endings).size).toBe(endings.length);
    });

    it('머리 줄이 본문을 되풀이하지 않는다', () => {
        // 연속 기록 카드는 빼고 본다. 본문에서도 축하하라는 것이 2026-09-15 대표 지적이고
        // ('축하하면서 응원을 해야'), 머리 줄 '…, 축하드려요' 도 그대로 둔다.
        for (const draft of ALL_DRAFTS().filter((d) => d.key !== 'streak')) {
            const tail = draft.summary.split(', ').slice(1).join(', ');
            if (tail) expect(draft.message, draft.key).not.toContain(tail);
        }
    });

    it('본문은 두 줄, 머리 줄은 60자 안쪽', () => {
        for (const draft of ALL_DRAFTS()) {
            expect(draft.message.split('\n'), draft.key).toHaveLength(2);
            expect(draft.summary.length, draft.key).toBeLessThanOrEqual(60);
        }
    });

    it('숫자 뒤 조사를 소리대로 붙인다(10으로, 9까지)', () => {
        expect(one(metric('visceral', '내장지방', '', 0, 8, 10, 'worsened')).message).toContain('8에서 10으로');
    });
});
