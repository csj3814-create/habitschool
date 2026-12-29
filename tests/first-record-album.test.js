import { describe, expect, it, vi } from 'vitest';
import { readRepoFile } from './source-helpers.js';
import { isNightForFoodPhoto, pickFirstRecordDate } from '../js/first-record-return.js';

// 2026-12-28 설계(tasks/2026-12-28_가입_첫화면_찍어둔_사진_설계.md). 가입의 47% 가 밤 8시~아침 7시인데
// 화면은 "지금 눈앞의 먹을 것" 만 청했고, 어제 찍은 사진은 "업로드할 수 없습니다" 로 막혔다.
const CORE = readRepoFile('js/app-core.js');
const HTML = readRepoFile('index.html');
const KO = readRepoFile('js/i18n-ko.js');
const TODAY = '2026-12-28';
const YESTERDAY = '2026-12-27';

function fn(signature) {
    const start = CORE.indexOf(signature);
    expect(start, signature).toBeGreaterThan(-1);
    return CORE.slice(start, CORE.indexOf('\n}\n', start) + 2);
}

describe('가입 첫 화면의 두 단추', () => {
    it('밤 8시부터 아침 7시 전까지가 밤', () => {
        expect([20, 23, 0, 6].every(isNightForFoodPhoto)).toBe(true);
        expect([7, 12, 19].some(isNightForFoodPhoto)).toBe(false);
    });

    function render(hour) {
        const el = () => ({ dataset: {}, textContent: '', disabled: true, setAttribute() {} });
        const els = { 'onboarding-title': el(), 'onboarding-desc': el(), 'onboarding-start-btn': el(), 'onboarding-second-btn': el() };
        // eslint-disable-next-line no-new-func
        new Function('document', 't', 'getKstHour', 'isNightForFoodPhoto',
            `${fn('function setNudgeText(')}\n${fn('function setOnboardingPhotoButtonsDisabled(')}\n${fn('function renderOnboardingPhotoChoices(')}\nrenderOnboardingPhotoChoices();`
        )({ getElementById: (id) => els[id] }, (key) => key, () => hour, isNightForFoodPhoto);
        return els;
    }

    it('밤에는 찍어 둔 사진이, 낮에는 지금 찍기가 큰 단추', () => {
        const night = render(23);
        expect(night['onboarding-title'].textContent).toBe('onboarding.nightTitle');
        expect(night['onboarding-start-btn']).toMatchObject({ dataset: { source: 'library' }, textContent: 'onboarding.album', disabled: false });
        expect(night['onboarding-second-btn']).toMatchObject({ dataset: { source: 'camera' }, textContent: 'onboarding.start', disabled: false });
        const day = render(12);
        expect(day['onboarding-title'].textContent).toBe('onboarding.title');
        expect(day['onboarding-start-btn'].dataset.source).toBe('camera');
        expect(day['onboarding-second-btn'].dataset.source).toBe('library');
    });

    it('글 열쇠가 한국어에도 있다 — 없으면 열쇠 이름이 화면에 나온다', () => {
        ['onboarding.title', 'onboarding.desc', 'onboarding.nightTitle', 'onboarding.nightDesc', 'onboarding.start', 'onboarding.album',
            'diet.firstRecordNudge.album', 'firstRecord.movedToYesterday', 'firstRecord.movedToToday', 'firstRecord.backToToday', 'firstRecord.photoTooOld']
            .forEach((key) => expect(KO, key).toContain(`'${key}':`));
    });

    it('식단 탭 첫 기록 상자에도 있고, 둘째 기록 상자에서는 숨는다', () => {
        expect(HTML).toMatch(/id="diet-first-record-album"[^>]*clickNextEmptyDietSlot\('library'\)/);
        expect(fn('function renderFirstRecordNudge(')).toContain("album.hidden = mode !== 'first'");
    });
});

describe('첫 기록 사진의 날짜', () => {
    it('오늘 것이 하나라도 있으면 오늘, 없으면 어제, 둘 다 아니면 받지 않는다', () => {
        const pick = (...dates) => pickFirstRecordDate({ captures: dates.map((date) => ({ date })), todayStr: TODAY, yesterdayStr: YESTERDAY });
        expect(pick(TODAY, YESTERDAY)).toBe(TODAY);
        expect(pick(YESTERDAY, '2026-12-20')).toBe(YESTERDAY);
        expect(pick('2026-12-26')).toBe('');
        expect(pickFirstRecordDate({ captures: [{ date: '2026-12-26', kstDate: YESTERDAY }], todayStr: TODAY, yesterdayStr: YESTERDAY })).toBe(YESTERDAY);
    });

    function setup({ selected = TODAY, photo = YESTERDAY, first = true, moved = '', gratitude = '', otherDraft = false } = {}) {
        const dateInput = { value: selected };
        const load = vi.fn(async () => {});
        const toast = vi.fn();
        const uploading = { now: false };
        // eslint-disable-next-line no-new-func
        const api = new Function(
            'auth', 'document', 'DIET_SLOTS', 'hasLocalMediaDraftForInput', 'hasLocalExerciseMediaDraft', 'getKstDateString',
            'addDaysFromKstDateString', 'resolvePhotoDateValidation', 'pickFirstRecordDate', 'showToast', 't', 'ensureDailyLogLoaded', '_runningAiAnalyses', 'hasUploadsInFlight',
            `let _firstRecordNudgeUid = ${first ? "'me'" : "''"};
            let _firstRecordMovedDate = { dateStr: '${moved}', saved: false };
            let _recordDateManualSelection = {}; let _recordDateAutoAdvance = {};
            ${fn('function rememberRecordDateManualSelection(')}
            ${fn('function isFirstRecordMovedDateDone(')}
            ${fn('function markFirstRecordMovedDateSaved(')}
            ${fn('function isFirstDietRecordInput(')}
            ${fn('function hasOtherUnsavedRecordInput(')}
            ${fn('async function fitFirstRecordDateToPhotos(')}
            return { pick: rememberRecordDateManualSelection, fit: fitFirstRecordDateToPhotos, done: isFirstRecordMovedDateDone, saved: markFirstRecordMovedDateSaved };`
        )(
            { currentUser: { uid: 'me' } },
            { getElementById: (id) => (id === 'selected-date' ? dateInput : (id === 'gratitude-journal' ? { value: gratitude } : null)) },
            ['breakfast', 'lunch'], (id) => otherDraft && id === 'diet-img-lunch', () => false, () => TODAY,
            (date, days) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86400000).toISOString().slice(0, 10),
            async () => ({ date: photo, kstDate: photo }), pickFirstRecordDate, toast, (key) => key, load, new Set(), () => uploading.now
        );
        return { api, dateInput, load, toast, uploading, run: (id = 'diet-img-breakfast') => api.fit({ id }, [{}]) };
    }

    it('어제 찍은 사진이면 기록 날짜를 어제로 옮기고 그 날 기록을 불러온다', async () => {
        const s = setup();
        await expect(s.run()).resolves.toBe(true);
        expect(s.dateInput.value).toBe(YESTERDAY);
        expect(s.load).toHaveBeenCalledWith(YESTERDAY);
        expect(s.toast).toHaveBeenCalledWith('firstRecord.movedToYesterday');
    });

    it('오늘 사진이나 더 오래된 사진이면 날짜를 그대로 둔다', async () => {
        for (const photo of [TODAY, '2026-12-26']) {
            const s = setup({ photo });
            await expect(s.run()).resolves.toBe(false);
            expect(s.dateInput.value).toBe(TODAY);
        }
    });

    it('기록한 적 있는 회원, 식단이 아닌 칸, 회원이 직접 고른 날짜는 건드리지 않는다', async () => {
        await expect(setup({ first: false }).run()).resolves.toBe(false);
        await expect(setup().run('sleep-img')).resolves.toBe(false);
        await expect(setup({ selected: '2026-12-25' }).run()).resolves.toBe(false);
    });

    it('저장하지 않은 다른 사진이나 감사 일기가 있으면 옮기지 않는다 — 다시 그리면 사라진다', async () => {
        await expect(setup({ otherDraft: true }).run()).resolves.toBe(false);
        await expect(setup({ gratitude: '고마운 하루' }).run()).resolves.toBe(false);
    });

    it('어제로 옮긴 뒤 오늘 사진을 고르면 오늘로 돌아온다', async () => {
        const s = setup({ selected: YESTERDAY, moved: YESTERDAY, photo: TODAY });
        await expect(s.run()).resolves.toBe(true);
        expect(s.dateInput.value).toBe(TODAY);
        expect(s.toast).toHaveBeenCalledWith('firstRecord.movedToToday');
    });

    it('저장한 뒤에만 오늘로 되돌린다 — 저장하지 않았으면 하루가 더 지났을 때', async () => {
        const s = setup();
        await s.run();
        expect(s.api.done(YESTERDAY, TODAY)).toBe(false);
        expect(s.api.done(YESTERDAY, '2026-12-29')).toBe(true);
        s.api.saved(YESTERDAY);
        // 둘째 사진이 올라가는 중이면 기다린다.
        s.uploading.now = true;
        expect(s.api.done(YESTERDAY, TODAY)).toBe(false);
        s.uploading.now = false;
        expect(s.api.done(YESTERDAY, TODAY)).toBe(true);
        // 그 뒤 회원이 직접 어제로 갔다면 그대로 둔다.
        s.api.pick(YESTERDAY);
        expect(s.api.done(YESTERDAY, TODAY)).toBe(false);
    });

    it('저장 직전 확인(advance:false)은 이 되돌림을 자정 넘김으로 읽지 않는다', () => {
        expect(fn('function syncSelectedRecordDateToToday(')).toContain('const movedDateDone = advance && isFirstRecordMovedDateDone(currentDate, todayStr);');
    });

    it('다른 날 화면을 불러오는 중이면 끝난 뒤에 사진을 넣는다 — 아니면 방금 고른 사진이 지워진다', async () => {
        const load = vi.fn(async () => {});
        // eslint-disable-next-line no-new-func
        const make = (other) => new Function('getSelectedRecordDateStr', 'isDailyLogScreenForOtherDate', 'ensureDailyLogLoaded',
            `${fn('async function waitForRecordScreenOfSelectedDate(')}\nreturn waitForRecordScreenOfSelectedDate;`)(() => TODAY, () => other, load);
        await expect(make(false)({ id: 'diet-img-lunch' })).resolves.toBe(false);
        await make(true)({ id: 'c_img_1' });
        expect(load).not.toHaveBeenCalled();
        await expect(make(true)({ id: 'diet-img-lunch' })).resolves.toBe(true);
        expect(load).toHaveBeenCalledWith(TODAY);
    });

    it('앞 날 화면에서 고른 칸이 새 날에는 접혀 있을 수 있어 그 날의 첫 빈 칸에 넣는다', () => {
        const preview = CORE.slice(CORE.indexOf('window.previewStaticImage = function'), CORE.indexOf('window.removeStaticImage = function'));
        expect(preview).toContain("if (screenChanged && input.id.startsWith('diet-img-')) {");
        expect(preview).toContain("return importDietFilesIntoEmptySlots([file], { source: 'picker' }).then(() => null);");
    });

    it('사진을 검사하기 전에 날짜부터 맞춘다 — 한 장도 여러 장도', () => {
        expect(CORE).toMatch(/fitFirstRecordDateToPhotos\(input, \[file\]\)\s*\.then\(\(\) => waitForRecordScreenOfSelectedDate\(input\)\)\s*\.then\(\(screenChanged\) => \{[\s\S]{0,600}return resolvePhotoDateValidation\(file, dateInput\.value\);/);
        expect(CORE).toMatch(/fitFirstRecordDateToPhotos\(input, files\)\s*\.then\(\(\) => waitForRecordScreenOfSelectedDate\(input\)\)\s*\.then\(\(\) => importDietFilesIntoEmptySlots/);
    });
});
