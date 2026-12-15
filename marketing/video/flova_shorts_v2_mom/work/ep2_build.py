"""Episode 2 「엄마의 혈당」 — edit pass on Flova's export (mom_v1_flova.mp4).

- shot 2: blur the checkup table except the title and 경계 (no readable numbers)
- shot 3/5: put the real app screens back on the phones (start screen / feed with cheer buttons)
- end card: maker line, share ask, invite reward, search bar, address
- audio: daughter's one-take narration and mom's lines placed per shot over the music, plus subtitles
Usage: python ep2_build.py [mom2|mom]   (which mom take)
"""
import os, sys, json, wave, subprocess
import cv2, numpy as np
import imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
ARGS = sys.argv[1:]; sys.argv = sys.argv[:1]  # fix_screens reads sys.argv at import
V1 = os.path.join(ROOT, "..", "flova_shorts_v1", "work"); sys.path.insert(0, V1)
import fix_screens as F
from detect import quad as detect_quad
import subtitles
import screen_insert as SI
from endcard import font, ease, blend, BROWN, INK, ORANGE, W, H, BAR
from PIL import Image, ImageDraw, ImageFilter

# 1080p super-resolved shots when available (base_1080.mp4 already contains the hiking shot 6)
BASE = os.path.join(ROOT, "base_1080.mp4")
SRC = BASE if os.path.exists(BASE) else os.path.join(ROOT, "mom_v1_flova.mp4"); F.SRC = SRC
LANG = os.environ.get("LANG_CUT", "ko")
OUT = os.path.join(ROOT, "엄마의혈당_v6.mp4" if LANG == "ko" else "MomsBloodSugar_v2_en.mp4")
MOM = "mom2"
FPS = 30.0; SR = 44100; HOLD = 1.5
sys.path.insert(0, HERE)
from make_base import LENGTHS
CUT = [0] + list(np.cumsum(LENGTHS))  # shot boundaries (frames)
T_END = CUT[8] / FPS  # end card start


# ---------- shot 2: blur the table ----------
def blur_sheet(frames):
    q0 = np.float32([[55, 385], [478, 365], [488, 1660], [62, 1672]])  # paper on frame 190 of the shot
    ref = int(len(frames) * 0.55)
    quads = F.track(frames, ref, q0)
    # measured on base_1080.mp4 at the reference frame (the title is slanted)
    keep = [np.float32([[200, 452], [412, 488], [406, 590], [194, 556]]),   # 건강검진결과
            np.float32([[345, 893], [475, 888], [478, 1008], [348, 1013]])]  # 경계
    out = []
    for k, f in enumerate(frames):
        Hk = cv2.getPerspectiveTransform(q0, quads[k])
        m = np.zeros(f.shape[:2], np.uint8)
        cv2.fillConvexPoly(m, cv2.perspectiveTransform(q0.reshape(-1, 1, 2), Hk).reshape(4, 2).astype(np.int32), 255)
        for r in keep:
            cv2.fillConvexPoly(m, cv2.perspectiveTransform(r.reshape(-1, 1, 2), Hk).reshape(4, 2).astype(np.int32), 0)
        a = cv2.GaussianBlur(m, (0, 0), 6).astype(np.float32)[..., None] / 255
        b = cv2.GaussianBlur(f, (0, 0), 7)
        g = (b * a + f * (1 - a)).astype(np.uint8)
        if LANG == "en":
            # write areas: the title in place; BORDERLINE wider, across the right part of the red band
            write = [keep[0], np.float32([[232, 905], [476, 893], [478, 1003], [236, 1012]])]
            for r, w_r, word, color, vmax in ((keep[0], write[0], "Checkup Results", (40, 40, 40), 175),
                                              (keep[1], write[1], "BORDERLINE", (20, 20, 20), 85)):
                qr = cv2.perspectiveTransform(r.reshape(-1, 1, 2), Hk).reshape(4, 2)
                qw = cv2.perspectiveTransform(w_r.reshape(-1, 1, 2), Hk).reshape(4, 2)
                rm = np.zeros(g.shape[:2], np.uint8); cv2.fillConvexPoly(rm, qr.astype(np.int32), 255)
                v = cv2.cvtColor(g, cv2.COLOR_BGR2HSV)[:, :, 2]   # ink = dark; the red band is bright in V
                ink = ((v < vmax) & (rm > 0)).astype(np.uint8) * 255   # white paper: any grey is ink
                g = cv2.inpaint(g, cv2.dilate(ink, np.ones((9, 9), np.uint8)), 9, cv2.INPAINT_TELEA)
                g = draw_word(g, qw, word, color)
        out.append(g)
    return out


def draw_word(img, quad, word, color):
    """Write a word into a (tracked) quad on the paper, fitted to its width."""
    w = int(np.hypot(*(quad[1] - quad[0])) * 3); h = int(np.hypot(*(quad[3] - quad[0])) * 3)
    lay = Image.new("RGBA", (w, h)); d = ImageDraw.Draw(lay); size = int(h * 0.7)
    while size > 8:
        f = font(size, 800)
        if d.textlength(word, font=f) <= w * 0.94: break
        size -= 2
    d.text((w // 2, h // 2), word, font=f, fill=color + (255,), anchor="mm")
    lay = np.array(lay)
    Hm = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), quad.astype(np.float32))
    wp = cv2.warpPerspective(lay, Hm, (img.shape[1], img.shape[0]))
    a = cv2.GaussianBlur(wp[..., 3:4].astype(np.float32) / 255, (0, 0), 0.6)[..., None]
    return (wp[..., 2::-1].astype(np.float32) * a + img.astype(np.float32) * (1 - a)).astype(np.uint8)


# ---------- shots 3 and 5: real screens ----------
def fill_canvas(src, w, h):
    """Fit by width, pad the bottom with the page colour (the app page just continues)."""
    s = w / src.shape[1]
    r = cv2.resize(src, (w, int(src.shape[0] * s)), interpolation=cv2.INTER_AREA)
    if r.shape[0] >= h: return r[:h]
    c = np.empty((h, w, 3), np.uint8); c[:] = r[-3:].reshape(-1, 3).mean(0)
    c[:r.shape[0]] = r
    return c


def detect_series(frames, roi=None):
    qs = []
    for f in frames:
        g = f if roi is None else f[roi[1]:roi[3], roi[0]:roi[2]]
        q = detect_quad(g, "diet")
        if q is not None and roi is not None: q = q + np.float32([roi[0], roi[1]])
        qs.append(q)
    return qs


def smooth(qs, valid):
    arr = np.array([q if v else np.full((4, 2), np.nan) for q, v in zip(qs, valid)], np.float32)
    out = arr.copy()
    for k in range(len(arr)):
        lo, hi = max(0, k - 2), min(len(arr), k + 3)
        w = arr[lo:hi]
        if not np.isnan(arr[k]).any(): out[k] = np.nanmean(w, axis=0)
    return out


def phones(frames3, frames5):
    """Real screens via a lift (screen_insert): blur the AI phone screen, then lift the capture into a card."""
    start = cv2.imread(os.path.join(ROOT, "start_capture.png") if LANG == "ko"
                       else os.path.join(ROOT, "..", "captures", "start_en.png"))  # English app screen for the English cut
    feed = cv2.imread(os.path.join(ROOT, "cheer_screen_full.png"))
    # shot 3: the phone barely moves — one steady quad (median of detections)
    q3 = detect_series(frames3, roi=(0, 900, 600, 1500))
    good3 = [q for q in q3 if q is not None and 15000 < cv2.contourArea(q) < 60000]
    q3m = np.median(np.array(good3), axis=0).astype(np.float32)
    t3 = CUT[2] / FPS + 0.8
    out3 = [SI.render(f, (CUT[2] + k) / FPS, t3, q3m, start) for k, f in enumerate(frames3)]
    # shot 5: lift from the phone a few frames after it turns to face the camera
    q5 = detect_series(frames5, roi=(250, 600, 850, 1700))
    ok5 = []
    for q in q5:
        if q is None: ok5.append(False); continue
        x, y, w, h = cv2.boundingRect(q.astype(np.int32))
        ok5.append(h > 1.7 * w and 120000 < cv2.contourArea(q) < 260000)
    f0 = next(k for k in range(len(ok5) - 5) if all(ok5[k:k + 5]))
    good5 = [q5[k] for k in range(f0, min(len(q5), f0 + 8)) if ok5[k]]
    q5m = np.median(np.array(good5), axis=0).astype(np.float32)
    t5 = (CUT[4] + f0 + 2) / FPS
    out5 = []
    for k, f in enumerate(frames5):
        t = (CUT[4] + k) / FPS
        if t >= t5: out5.append(SI.lifted(SI.blur_screen(f, q5m), SI.ease((t - t5) / SI.LIFT), q5m, feed))
        elif k >= f0 - 3: out5.append(SI.blur_screen(f, q5[k] if ok5[k] else q5m))  # screen turned to camera
        else: out5.append(f)
    print(f"shot3 lift at {t3:.2f}s | shot5 faces camera at frame {f0}, lift at {t5:.2f}s (shot ends {CUT[5] / FPS:.2f}s)")
    return out3, out5


# ---------- end card ----------
def _txt(lines, size, weight, color=BROWN):
    im = Image.new("RGBA", (W, H)); d = ImageDraw.Draw(im); f = font(size, weight)
    for y, s in lines: d.text((W // 2, y), s, font=f, fill=color + (255,), anchor="mm")
    return np.array(im)


def _pill(text, y, size, fg, bg):
    im = Image.new("RGBA", (W, H)); d = ImageDraw.Draw(im); f = font(size, 800)
    tw = d.textlength(text, font=f); pw, ph = tw + 64, size + 40
    d.rounded_rectangle((W / 2 - pw / 2, y - ph / 2, W / 2 + pw / 2, y + ph / 2), ph // 2, fill=bg + (240,))
    d.text((W // 2, y), text, font=f, fill=fg + (255,), anchor="mm")
    return np.array(im)


LAYERS = None
def layers():
    global LAYERS
    if LAYERS is None:
        pan = Image.new("RGBA", (W, H)); dp = ImageDraw.Draw(pan)
        dp.rounded_rectangle((90, 405, W - 90, 1195), 56, fill=(255, 248, 236, 150))
        pan = pan.filter(ImageFilter.GaussianBlur(10))
        LAYERS = dict(
            panel=np.array(pan),
            maker=_txt([(470, "응급의학과 전문의 최석재가 직접 만든 앱" if LANG == "ko"
                              else "Made by Dr. Choi, an emergency physician")], 42 if LANG == "ko" else 40, 600),
            title=_txt([(590, "해빛스쿨" if LANG == "ko" else "Habit School")], 128 if LANG == "ko" else 116, 900),
            tag=_txt([(735, "부모님 건강,"), (805, "사진 한 장으로 같이 챙기세요")] if LANG == "ko"
                     else [(735, "Look after your parents' health,"), (805, "one photo at a time")], 56 if LANG == "ko" else 50, 600),
            share=_pill("엄마께 보내 드리세요" if LANG == "ko" else "Send this to your mom", 960, 62 if LANG == "ko" else 56,
                        (255, 255, 255), ORANGE),
            invite=_txt([(1080, "초대 링크로 함께 시작하면"), (1140, "엄마 200P · 나 500P")] if LANG == "ko"
                        else [(1080, "Start together with an invite link:"), (1140, "Mom gets 200P · you get 500P")], 44 if LANG == "ko" else 40, 600),
            url=_txt([(1588, "habitschool.web.app" if LANG == "ko" else "habitschool.web.app/en")], 56, 700),
        )
    return LAYERS


def bar_layer(text, caret):
    from endcard import bar_layer as kb
    return kb(text, caret)


STEPS = ["ㅎ", "해", "해ㅂ", "해비", "해빛", "해빛ㅅ", "해빛스", "해빛스ㅋ", "해빛스쿠", "해빛스쿨"]
if LANG == "en":
    STEPS = ["Habit School"[:i] for i in range(1, len("Habit School") + 1)]


def endcard(frame, t):
    if t < T_END + 0.3: return frame
    L = layers(); s = T_END + 0.3
    out = blend(frame, L["panel"], ease(t, s - 0.2, 0.5))
    out = blend(out, L["maker"], ease(t, s, 0.4)); out = blend(out, L["title"], ease(t, s, 0.4))
    out = blend(out, L["tag"], ease(t, s + 0.6, 0.5))
    out = blend(out, L["share"], ease(t, s + 2.2, 0.35))
    out = blend(out, L["invite"], ease(t, s + 2.8, 0.4))
    tb, tt = s + 3.4, s + 3.7
    if t >= tb:
        n = int((t - tt) / 0.08) + 1 if t >= tt else 0
        text = STEPS[min(n, len(STEPS)) - 1] if n > 0 else ""
        caret = int(t / 0.5) % 2 == 0 or (tt <= t < tt + 0.08 * len(STEPS))
        a = ease(t, tb, 0.3); lay = bar_layer(text, caret)
        if a < 1: lay = np.roll(lay, int(24 * (1 - a)), axis=0)
        out = blend(out, lay, a)
    out = blend(out, L["url"], ease(t, s + 4.7, 0.4))
    return out


# ---------- audio + subtitles ----------
def rd(p):
    w = wave.open(p); a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    if w.getnchannels() == 2: a = a.reshape(-1, 2).mean(1)
    return a


WHITE, MOMC = (255, 255, 255), (255, 228, 120)
LOW = 300   # subtitles sit at the top (2026-10-02); lifted app screens stay below them
# (file, take span s0-s1, place speech at, subtitle, colour)
D = os.path.join(ROOT, "narration", "daughter4_2.wav")  # casual but clear take (2026-10-02, scored by score_take.py)
M1 = os.path.join(ROOT, "narration", "mom2.wav")        # the mom voice the user picked
M2 = os.path.join(ROOT, "narration", "mom4.wav")        # new line, same voice
LINES = [   # ~0.6s of air between lines (the opening felt crammed)
    (M1, (0.04, 1.97), 0.35, "엄마는 괜찮아~", MOMC),
    (D, (0.55, 4.04), 2.95, "엄마의 '괜찮아'는,\n괜찮지 않다는 뜻이었다.", WHITE),
    (D, (5.82, 8.64), 7.10, "작년 검진 결과지가,\n그대로 붙어 있었다.", WHITE),
    (D, (9.86, 12.65), 11.00, "응급의학과 전문의가 만든 해빛스쿨.", WHITE),
    (D, (13.83, 15.90), 14.35, "엄마, 사진만 찍으면 돼.", WHITE),
    (D, (17.39, 20.45), 17.00, "다음 날부터,\n엄마의 밥상이 도착했다.", WHITE),
    (D, (21.58, 24.41), 20.70, "응원 하나가,\n우리의 매일 대화가 됐다.", WHITE),
    (M2, None, 28.45, "딸! 엄마 오늘 친구들이랑\n정상까지 올라갔다!", MOMC),
    (D, (25.79, 28.20), 34.15, "이번엔, 엄마가 먼저 전화했다.", WHITE),
    (D, (29.58, 32.67), 36.75, None, WHITE),   # end card shows these words
    (D, (33.37, 34.98), 40.40, None, WHITE),
]


if LANG == "en":
    D = os.path.join(ROOT, "narration", "daughter_en.wav")
    MEN = os.path.join(ROOT, "narration", "mom_en2.wav")
    MOM_EN_SPANS = [(0.05, 1.50), (2.34, 6.56)]
    LINES = [
        (MEN, MOM_EN_SPANS[0], 0.35, "Oh, I'm fine, honey!", MOMC),
        (D, (0.08, 2.70), 2.95, "When Mom said \"I'm fine,\"\nshe wasn't.", WHITE),
        (D, (3.73, 6.10), 7.10, "Last year's checkup results\nwere still on the fridge.", WHITE),
        (D, (7.05, 9.85), 11.00, "Habit School,\nmade by an emergency physician.", WHITE),
        (D, (10.78, 12.02), 14.35, "Mom, just take a picture.", WHITE),
        (D, (13.04, 16.25), 17.00, "From the next day on,\nMom's meals started arriving.", WHITE),
        (D, (17.06, 19.40), 20.70, "One cheer became\nour daily conversation.", WHITE),
        (MEN, MOM_EN_SPANS[1], 28.45, "Honey! I made it to the top\nof the mountain with my friends today!", MOMC),
        (D, (20.31, 22.44), 34.15, "This time, Mom called me first.", WHITE),
        (D, (23.48, 26.48), 36.75, None, WHITE),
        (D, (27.34, 29.12), 40.40, None, WHITE),
    ]

def build_audio(total):
    n = int(total * SR); voice = np.zeros(n, np.float32); cues = []
    takes = {}
    for path, span, at, text, color in LINES:
        s0, s1 = span if span else (None, None)
        a = takes.setdefault(path, rd(path))
        if s0 is None:  # whole file is one line: trim to the speech
            hop = 441; nn = len(a) // hop
            db = 20 * np.log10(np.sqrt((a[:nn * hop].reshape(nn, hop) ** 2).mean(1)) + 1e-6)
            idx = np.where(db > db.max() - 38)[0]; s0, s1 = idx[0] * hop / SR, (idx[-1] + 1) * hop / SR
        seg = a[max(0, int((s0 - 0.05) * SR)):int((s1 + 0.12) * SR)]
        rms = np.sqrt((seg[np.abs(seg) > 0.003] ** 2).mean()); seg = seg * 10 ** ((-17 - 20 * np.log10(rms)) / 20)
        i = int((at - 0.05) * SR); voice[i:i + len(seg)] += seg[:n - i]
        if text: cues.append((at - 0.05, at + (s1 - s0) + 0.25, text, LOW, color))
        print(f"{os.path.basename(path)[:8]:8s} {at:5.2f}-{at + s1 - s0:5.2f}  {text or '(end card)'}")
    # a subtitle never runs into the next one (fades included)
    cues.sort(key=lambda c: c[0])
    cues = [(a, min(b, cues[i + 1][0] - 0.3) if i + 1 < len(cues) else b, *rest)
            for i, (a, b, *rest) in enumerate(cues)]
    music = rd(os.path.join(ROOT, "music.wav"))[:n]; music = np.pad(music, (0, n - len(music)))
    music *= 10 ** ((-24 - 20 * np.log10(np.sqrt((music[:30 * SR] ** 2).mean()))) / 20)
    def sm(x, k):
        c = np.cumsum(np.pad(x, (k // 2 + 1, k - k // 2), mode="edge")); return (c[k:] - c[:-k])[:len(x)] / k
    env = np.clip(sm((np.abs(voice) > 0.01).astype(np.float32), int(0.25 * SR)) * 4, 0, 1)
    duck = 1 - 0.55 * sm(env, int(0.15 * SR))
    t = np.arange(n) / SR; fade = np.clip((total - t) / 1.8, 0, 1)
    mix = voice + music * duck * fade; mix *= min(1.0, 0.95 / np.abs(mix).max())
    p = os.path.join(HERE, "ep2_audio.wav")
    w = wave.open(p, "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).astype(np.int16).tobytes()); w.close()
    return p, cues


def main():
    preview = "--preview" in ARGS
    edits = {}
    sh2 = F.read_frames(CUT[1], CUT[2] - 1)
    for k, f in enumerate(blur_sheet(sh2)): edits[CUT[1] + k] = f
    sh3 = F.read_frames(CUT[2], CUT[3] - 1); sh5 = F.read_frames(CUT[4], CUT[5] - 1)
    o3, o5 = phones(sh3, sh5)
    for k, f in enumerate(o3): edits[CUT[2] + k] = f
    for k, f in enumerate(o5): edits[CUT[4] + k] = f
    s6 = os.path.join(ROOT, "shot06_hike.mp4")
    if os.path.exists(s6) and SRC != BASE:
        cap6 = cv2.VideoCapture(s6); need = CUT[6] - CUT[5]
        fps6 = cap6.get(cv2.CAP_PROP_FPS); n6 = int(cap6.get(cv2.CAP_PROP_FRAME_COUNT))
        clip = []
        while True:
            ok, f = cap6.read()
            if not ok: break
            clip.append(f)
        # sample by time (clip is 24fps, the cut is 30fps) and keep the clip's ending — the summit cheer
        offset = max(0.0, len(clip) / fps6 - need / FPS); skip = offset
        for k in range(need):
            j = min(len(clip) - 1, int(round((offset + k / FPS) * fps6)))
            edits[CUT[5] + k] = cv2.resize(clip[j], (1080, 1920), interpolation=cv2.INTER_LANCZOS4)
        print("shot 6 replaced from", os.path.basename(s6), n6, "frames @", fps6, "skipped", round(skip, 2), "s")
    total = CUT[9] / FPS + HOLD
    audio, cues = build_audio(total)
    if preview:
        for n in (100, 320, 336, 360, 660, 668, 700, 1270):
            f = edits.get(n) if n in edits else F.read_frames(n, n)[0]
            cv2.imwrite(os.path.join(HERE, f"ep2_{n}.png"), subtitles.apply(endcard(f, n / FPS), n / FPS, cues))
        return
    ff = imageio_ffmpeg.get_ffmpeg_exe(); tmp = os.path.join(HERE, "ep2_noaudio.mp4")
    p = subprocess.Popen([ff, "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", "1080x1920", "-r", str(FPS), "-i", "-",
                          "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", tmp],
                         stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    cap = cv2.VideoCapture(SRC); i = 0; last = None
    while True:
        ok, f = cap.read()
        if not ok: break
        last = edits.get(i, f)
        p.stdin.write(subtitles.apply(endcard(last, i / FPS), i / FPS, cues).tobytes()); i += 1
    for k in range(i, i + int(HOLD * FPS)):
        p.stdin.write(endcard(last, k / FPS).tobytes())
    p.stdin.close(); p.wait()
    subprocess.run([ff, "-y", "-i", tmp, "-i", audio, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac",
                    "-b:a", "192k", "-ac", "2", "-shortest", "-movflags", "+faststart", OUT], check=True, stderr=subprocess.DEVNULL)
    print("->", OUT)


if __name__ == "__main__":
    main()
