import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compressExerciseVideo, isUsableShortCopy } from '../js/video-compress.js';

// 2026-12-15 제보(대표, Nothing 폰): 14.7초·54.3MB 영상의 사본이 11.2초로 나와 버려졌고,
// 원본 54MB 를 올리다 끝내지 못해 그 운동은 기록에 남지 않았다.
const MB = 1024 * 1024;
const SOURCE_MS = 14700;

// 담을 때마다 나올 사본의 길이. 비면 녹화기가 넘어진 것으로 본다.
let copyLengths = [];
let recordings = 0;
let events = [];

function fakeVideo() {
    const listeners = {};
    const video = {
        style: {}, videoWidth: 1080, videoHeight: 1920, duration: 0, ended: false, _t: 0, _recording: false,
        addEventListener(name, fn) { (listeners[name] ||= []).push(fn); },
        requestVideoFrameCallback(fn) { queueMicrotask(() => { events.push('first-frame'); fn(); }); },
        removeAttribute() {}, remove() {}, load() {},
        pause() {},
        play() {
            if (video._recorder?.state === 'recording') queueMicrotask(() => { video.ended = true; video.onended?.(); });
            return Promise.resolve();
        },
        captureStream() {
            return { _video: video, getVideoTracks: () => [{}], getTracks: () => [] };
        },
        set currentTime(v) { video._t = v; queueMicrotask(() => (listeners.seeked || []).splice(0).forEach((fn) => fn())); },
        get currentTime() { return video._t; },
        set src(url) {
            video.duration = (url.startsWith('copy:') ? Number(url.slice(5)) : SOURCE_MS) / 1000;
            queueMicrotask(() => video.onloadedmetadata?.());
        }
    };
    return video;
}

class FakeRecorder {
    static isTypeSupported() { return true; }
    constructor(stream) { this.video = stream._video; this.state = 'inactive'; }
    start() {
        recordings += 1;
        events.push('record');
        if (copyLengths.length < recordings) throw new Error('recorder_gone');
        this.state = 'recording';
        this.video._recorder = this;
    }
    stop() {
        if (this.state !== 'recording') throw new Error('InvalidStateError');
        this.state = 'inactive';
        const data = new Blob(['x'.repeat(100)]);
        this.ondataavailable({ data });
        this.onstop();
    }
}

beforeEach(() => {
    copyLengths = []; recordings = 0; events = [];
    function HTMLVideoElement() {}
    HTMLVideoElement.prototype.captureStream = () => {};
    vi.stubGlobal('HTMLVideoElement', HTMLVideoElement);
    vi.stubGlobal('window', { MediaRecorder: FakeRecorder });
    vi.stubGlobal('document', {
        visibilityState: 'visible', body: { appendChild() {} }, createElement: fakeVideo,
        addEventListener() {}, removeEventListener() {}
    });
    vi.spyOn(URL, 'createObjectURL').mockImplementation((item) =>
        (item instanceof Blob ? `copy:${copyLengths[recordings - 1]}` : 'source'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

const source = () => ({ type: 'video/mp4', name: 'squat.mp4', size: 54.3 * MB });

describe('사본이 짧게 나와도 큰 원본으로 바로 돌아가지 않는다', () => {
    it('온전하게 나오면 한 번만 담는다', async () => {
        copyLengths = [14600];
        expect((await compressExerciseVideo(source()))?.name).toBe('squat_compressed.mp4');
        expect(recordings).toBe(1);
    });

    it('첫 화면이 나온 뒤에 녹화를 켠다', async () => {
        copyLengths = [14600];
        await compressExerciseVideo(source());
        expect(events).toEqual(['first-frame', 'record']);
    });

    it('짧게 나오면 한 번 더 담는다', async () => {
        copyLengths = [4000, 14600];
        expect(await compressExerciseVideo(source())).not.toBeNull();
        expect(recordings).toBe(2);
    });

    it('두 번 다 제보처럼 조금 짧으면 작은 사본을 쓴다', async () => {
        copyLengths = [11243, 11000];
        expect(await compressExerciseVideo(source())).not.toBeNull();
        expect(recordings).toBe(2);
    });

    it('두 번째 녹화가 넘어져도 첫 번째 사본을 쓴다', async () => {
        copyLengths = [11243];
        expect(await compressExerciseVideo(source())).not.toBeNull();
    });

    it('뭉텅이로 잘린 사본은 여전히 버린다', async () => {
        copyLengths = [0, 4000];
        expect(await compressExerciseVideo(source())).toBeNull();
        expect(recordings).toBe(2);
    });
});

describe('조금 짧은 사본의 범위', () => {
    it('제보 두 건은 쓰고, 크게 빠진 것과 빈 것은 버린다', () => {
        expect(isUsableShortCopy(14700, 11243)).toBe(true);
        expect(isUsableShortCopy(15900, 11308)).toBe(true);
        expect(isUsableShortCopy(5000, 2500)).toBe(false);
        expect(isUsableShortCopy(120000, 90000)).toBe(false);
        expect(isUsableShortCopy(14700, 0)).toBe(false);
    });
});
