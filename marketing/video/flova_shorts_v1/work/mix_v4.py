"""v4 audio: narration lines placed on their shots, music ducked under the voice, plus subtitle cues.

Usage: python mix_v4.py L3a L9a   (which take of L3 / L9 to use)
Writes work/v4_audio.wav and work/v4_cues.json
"""
import json, os, sys, wave
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
NAR = os.path.join(HERE, "..", "narration")
MUSIC = os.path.join(HERE, "music.wav")
SR = 44100
TOTAL = 45.0  # shot 9 shortened by 2s (2026-10-02)

TAKE = sys.argv[1] if len(sys.argv) > 1 else "takeA"  # lines cut from one take by cut_take.py
LANG = os.environ.get("LANG_CUT", "ko")
SUFFIX = "" if LANG == "ko" else "_" + LANG
L = lambda k: f"{TAKE}_L{k}"
WHITE, KID = (255, 255, 255), (255, 228, 120)
LOW, TOP = 300, 300   # all subtitles at the top (2026-10-02)

# (clip, speech starts at [s], subtitle text or None, subtitle y, colour)
LINES = [
    (L(1), 0.20, "작년에도 넘겼습니다.", LOW, WHITE),
    ("kid", 2.40, "아빠, 같이 자전거 타자.", LOW, KID),
    (L(2), 5.15, "그런데 아이를 따라갈 수 없었죠.", LOW, WHITE),
    (L(3), 7.75, "응급의학과 전문의가 만든 해빛스쿨.\n밥상부터 찍었습니다.", LOW, WHITE),
    (L(4), 12.60, "한 장 올리면,\nAI가 식단을 살펴봅니다.", LOW, WHITE),
    (L(5), 17.40, "산책도 한 장.\n쌓인 움직임이 보입니다.", LOW, WHITE),
    (L(6), 22.00, "잠든 시간도 남겼습니다.", LOW, WHITE),
    (L(7), 26.00, "몇 달, 기록이 쌓이자\n몸이 먼저 알아차렸습니다.", TOP, WHITE),  # phone fills the lower half here
    (L(8), 33.40, "오늘은 아이와 나란히 달립니다.", LOW, WHITE),
    (L(9), 38.40, None, LOW, WHITE),  # the end card already shows these words
]

if LANG == "en":
    EN_TEXT = ["I let it slide last year, too.", "Dad, let's go for a ride!", "But I couldn't keep up with my son.",
               "Habit School,\nmade by an emergency physician.\nI started with a photo of my breakfast.",
               "One photo, and AI looks over\nwhat I ate.", "A walk, one photo.\nI can see my week adding up.",
               "Even my sleep, recorded.", "A few months of records,\nand my body noticed first.",
               "Today, we ride side by side.", None]
    LINES = [("kid_en" if clip == "kid" else clip, at, EN_TEXT[i], y, c) for i, (clip, at, _, y, c) in enumerate(LINES)]
    LINES[4] = (LINES[4][0], 13.45) + LINES[4][2:]  # the English L3 runs ~0.8s longer


def rd(p):
    w = wave.open(p); a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    if w.getnchannels() == 2: a = a.reshape(-1, 2).mean(1)
    return a


def smooth(x, n):
    c = np.cumsum(np.pad(x, (n // 2 + 1, n - n // 2), mode="edge"))
    return (c[n:] - c[:-n])[: len(x)] / n


def speech_span(a, hop=441):
    n = len(a) // hop; db = 20 * np.log10(np.sqrt((a[:n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-6)
    idx = np.where(db > db.max() - 35)[0]
    return idx[0] * hop, (idx[-1] + 1) * hop


def main():
    n = int(TOTAL * SR)
    voice = np.zeros(n, np.float32); cues = []
    for clip, at, text, y, color in LINES:
        a = rd(os.path.join(NAR, clip + ".wav"))
        s0, s1 = speech_span(a)
        a = a[max(0, s0 - 2205):min(len(a), s1 + 4410)]  # keep 50ms before / 100ms after the words
        lead = min(2205, s0)
        rms = np.sqrt((a[np.abs(a) > 0.003] ** 2).mean())
        a = a * 10 ** ((-17 - 20 * np.log10(rms)) / 20)  # even out the loudness between takes
        i = int(at * SR) - lead
        voice[i:i + len(a)] += a[:n - i]
        dur = (s1 - s0) / SR
        print(f"{clip:4s} {at:5.2f}-{at + dur:5.2f}s")
        if text: cues.append([at - 0.05, at + dur + 0.25, text, y, list(color)])

    # a subtitle never runs into the next one (the kid's line and L3 overlapped)
    cues.sort(key=lambda c: c[0])
    cues = [[a, min(b, cues[i + 1][0] - 0.3) if i + 1 < len(cues) else b, *rest] for i, (a, b, *rest) in enumerate(cues)]
    music = rd(MUSIC)[:n]
    music = np.pad(music, (0, n - len(music)))
    mrms = np.sqrt((music[: 37 * SR] ** 2).mean())
    music *= 10 ** ((-24 - 20 * np.log10(mrms)) / 20)
    # duck the music while someone is speaking
    env = smooth((np.abs(voice) > 0.01).astype(np.float32), int(0.25 * SR))
    env = np.clip(env * 4, 0, 1)
    duck = 1 - 0.55 * smooth(env, int(0.15 * SR))
    t = np.arange(n) / SR
    fade = np.clip((TOTAL - t) / 1.8, 0, 1)
    mix = voice + music * duck * fade
    peak = np.abs(mix).max(); mix *= min(1.0, 0.95 / peak)
    w = wave.open(os.path.join(HERE, f"v4_audio{SUFFIX}.wav"), "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).astype(np.int16).tobytes()); w.close()
    json.dump(cues, open(os.path.join(HERE, f"v4_cues{SUFFIX}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
