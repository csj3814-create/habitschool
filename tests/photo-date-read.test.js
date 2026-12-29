import { describe, expect, it, vi } from 'vitest';
import { readRepoFile } from './source-helpers.js';

// 2026-12-29: 촬영 정보(EXIF)가 깨진 사진을 고르면 앱이 아무 안내 없이 멈췄다. 라이브러리가 콜백을 부르기 전에
// RangeError 로 죽어 기다리던 약속이 영영 끝나지 않았다.
const CORE = readRepoFile('js/app-core.js');

function fn(signature) {
    const start = CORE.indexOf(signature);
    expect(start, signature).toBeGreaterThan(-1);
    return CORE.slice(start, CORE.indexOf('\n}\n', start) + 2);
}

function reader(readFromBinaryFile) {
    // eslint-disable-next-line no-new-func
    return new Function('EXIF', 'withAsyncTimeout', 'PHOTO_DATE_READ_TIMEOUT_MS', 'console',
        `${fn('async function readDietFileExifDateTime(')}\n${fn('function parseExifDateTime(')}\nreturn readDietFileExifDateTime;`
    )({ readFromBinaryFile }, (promise) => promise, 8000, { warn: vi.fn() });
}
const file = { arrayBuffer: async () => new ArrayBuffer(8) };

describe('사진의 촬영 날짜 읽기', () => {
    it('찍은 날짜와 시각을 읽는다', async () => {
        await expect(reader(() => ({ DateTimeOriginal: '2026:12:28 19:30:00' }))(file)).resolves.toEqual({ date: '2026-12-28', time: '19:30:00' });
        await expect(reader(() => ({ DateTime: '2026:12:27 08:00:00' }))(file)).resolves.toMatchObject({ date: '2026-12-27' });
    });

    it('깨졌거나 사진 파일이 읽히지 않으면 멈추지 않고 null', async () => {
        await expect(reader(() => { throw new RangeError('Offset is outside the bounds of the DataView'); })(file)).resolves.toBe(null);
        await expect(reader(() => ({}))({ arrayBuffer: async () => { throw new Error('NotReadableError'); } })).resolves.toBe(null);
        await expect(reader(() => false)(file)).resolves.toBe(null);
    });

    it('날짜가 아닌 값은 없는 것으로 본다', async () => {
        for (const bad of ['0000:00:00 00:00:00', '    :  :     :  :  ', '2026:02:31 10:00:00', '1970:01:01 00:00:00']) {
            await expect(reader(() => ({ DateTimeOriginal: bad }))(file)).resolves.toBe(null);
        }
        await expect(reader(() => ({ DateTimeOriginal: '0000:00:00 00:00:00', DateTime: '2026:12:28 10:00:00' }))(file)).resolves.toMatchObject({ date: '2026-12-28' });
    });

    it('콜백을 기다리는 옛 방식으로 돌아가지 않는다', () => {
        expect(CORE).not.toMatch(/^\s*EXIF\.getData\(/m);
    });
});

describe('첫 기록 사진이 안 들어간 이유', () => {
    function remember({ first = true } = {}) {
        const setDoc = vi.fn(async () => {});
        // eslint-disable-next-line no-new-func
        const run = new Function('auth', '_firstRecordNudgeUid', 'setDoc', 'doc', 'db', 'serverTimestamp',
            `${fn('function rememberFirstPhotoRejected(')}\nreturn rememberFirstPhotoRejected;`
        )({ currentUser: { uid: 'me' } }, first ? 'me' : '', setDoc, (...path) => path.slice(1).join('/'), {}, () => 'now');
        return { run, setDoc };
    }

    it('기록한 적 없는 회원만 회원 문서에 남긴다', () => {
        const a = remember();
        a.run('too_old', '2026-12-20');
        expect(a.setDoc).toHaveBeenCalledWith('users/me', { settings: { firstPhotoRejected: { reason: 'too_old', photoDate: '2026-12-20', at: 'now' } } }, { merge: true });
        const b = remember({ first: false });
        b.run('too_old');
        expect(b.setDoc).not.toHaveBeenCalled();
    });

    it('거절하는 곳마다 이유를 적는다', () => {
        const preview = CORE.slice(CORE.indexOf('window.previewStaticImage = function'), CORE.indexOf('window.removeStaticImage = function'));
        expect(preview).not.toContain('resetRejectedUpload();');
        ["resetRejectedUpload('too_old'", "resetRejectedUpload('other_date'", "resetRejectedUpload('declined'", "rememberFirstPhotoRejected('too_big')"]
            .forEach((call) => expect(preview).toContain(call));
        expect(fn('function spreadMultipleDietFiles(')).toContain("rememberFirstPhotoRejected('multi')");
    });
});
