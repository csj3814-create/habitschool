"""Replace the AI-redrawn app screens in 해빛스쿨_쇼츠_v1.mp4 with the real captures.

For each of the three phone shots: track the phone screen quad with optical flow from a
hand-placed reference quad, warp the real capture onto it, keep fingers that overlap the
screen edge on top, then re-encode and copy the original audio back.
"""
import cv2, numpy as np, subprocess, sys, os, imageio_ffmpeg
import endcard
SHIFT = 2.0  # shot 9's empty opening was cut by 2s (make_base_ep1.py), so the end card comes 2s sooner
endcard.T_MAKER, endcard.T_BAR, endcard.T_TYPE, endcard.T_URL = (x - SHIFT for x in (endcard.T_MAKER, endcard.T_BAR, endcard.T_TYPE, endcard.T_URL))
from endcard import endcard_layer
import screen_insert as SI
import subtitles, json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
POSTS = os.path.join(ROOT, "..", "..", "posts")
# 1080p super-resolved shots when available (2026-10-02); the export was 480p stretched
SRC = os.path.join(ROOT, "base_1080.mp4") if os.path.exists(os.path.join(ROOT, "base_1080.mp4"))     else os.path.join(ROOT, "해빛스쿨_쇼츠_v1.mp4")
LANG = os.environ.get("LANG_CUT", "ko")
SUFFIX = "" if LANG == "ko" else "_" + LANG
OUT = os.path.join(ROOT, f"해빛스쿨_쇼츠_v7{SUFFIX}.mp4")
AUDIO = os.path.join(ROOT, "work", f"v4_audio{SUFFIX}.wav")
CUES = os.path.join(ROOT, "work", f"v4_cues{SUFFIX}.json")
TMP = os.path.join(ROOT, "work", f"v7{SUFFIX}_noaudio.mp4")
HOLD = 1.5  # seconds the finished end card stays up after the original ends

def q(*pts): return np.float32(pts)

# segment: frame range to overlay, reference frame, reference quad (tl,tr,br,bl), screen image builder
def diet_screen(w, h):
    """The real diet tab captured on the phone, under a status-bar strip with the island."""
    src = cv2.imread(os.path.join(ROOT, "work", "diet_phone_capture.png"))
    c = np.full((h, w, 3), 255, np.uint8)
    bar = int(h * 0.045)
    s = min(w / src.shape[1], (h - bar) / src.shape[0])
    r = cv2.resize(src, (int(src.shape[1] * s), int(src.shape[0] * s)), interpolation=cv2.INTER_AREA)
    x = (w - r.shape[1]) // 2
    c[bar:bar + r.shape[0], x:x + r.shape[1]] = r
    iw, ih = int(w * 0.30), int(bar * 0.62); ix = (w - iw) // 2; iy = int(bar * 0.22)
    cv2.rectangle(c, (ix + ih // 2, iy), (ix + iw - ih // 2, iy + ih), (10, 10, 10), -1)
    cv2.circle(c, (ix + ih // 2, iy + ih // 2), ih // 2, (10, 10, 10), -1)
    cv2.circle(c, (ix + iw - ih // 2, iy + ih // 2), ih // 2, (10, 10, 10), -1)
    return c

def weekly_screen(w, h):
    src = cv2.imread(os.path.join(POSTS, "03_exercise", "raw", "cap_weekly.jpg"))
    c = np.full((h, w, 3), 255, np.uint8)
    s = min(w / src.shape[1], h / src.shape[0])
    r = cv2.resize(src, (int(src.shape[1] * s), int(src.shape[0] * s)), interpolation=cv2.INTER_AREA)
    y = (h - r.shape[0]) // 2; x = (w - r.shape[1]) // 2
    c[y:y + r.shape[0], x:x + r.shape[1]] = r
    return c

def score_screen(w, h):
    src = cv2.imread(os.path.join(POSTS, "04_sleep", "raw", "cap_score.jpg"))[4:-4, 6:-4]  # drop the thin border line
    return cv2.resize(src, (w, h), interpolation=cv2.INTER_AREA)

SEGS = [
    dict(name="diet", start=364, end=485, ref=424,
         quad=q((297, 357), (803, 357), (803, 1375), (297, 1375)), build=diet_screen, radius=0.11,
         card="work/diet_phone_capture.png", lift=13.0),
    dict(name="weekly", start=int(sys.argv[1]) if len(sys.argv) > 1 else 580, end=637, ref=605,
         quad=q((196, 802), (870, 804), (872, 1122), (196, 1118)), build=weekly_screen, radius=0.09, fade=6,
         card="../../posts/03_exercise/raw/cap_weekly.jpg", lift=19.6),
    dict(name="score", start=760, end=940, ref=850,
         quad=q((158, 1106), (863, 1088), (871, 1495), (176, 1495)), build=score_screen, radius=0.06,
         card="../../posts/04_sleep/raw/cap_score.jpg", lift=26.3),
]

def read_frames(a, b):
    cap = cv2.VideoCapture(SRC); cap.set(cv2.CAP_PROP_POS_FRAMES, a); fr = []
    for _ in range(a, b + 1):
        ok, f = cap.read(); fr.append(f)
    return fr

def track(frames, ref_idx, quad):
    """Propagate quad from frames[ref_idx] in both directions with LK + homography."""
    n = len(frames); quads = [None] * n; quads[ref_idx] = quad.copy()
    grays = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in frames]
    for step in (1, -1):
        i = ref_idx
        while 0 <= i + step < n:
            j = i + step; qd = quads[i]
            m = np.zeros_like(grays[i])
            c = qd.mean(0); big = (qd - c) * 1.12 + c  # include bezel edges
            cv2.fillConvexPoly(m, big.astype(np.int32), 255)
            p0 = cv2.goodFeaturesToTrack(grays[i], 400, 0.01, 7, mask=m)
            p1, st, _ = cv2.calcOpticalFlowPyrLK(grays[i], grays[j], p0, None, winSize=(31, 31), maxLevel=4)
            good0 = p0[st == 1]; good1 = p1[st == 1]
            H, _ = cv2.findHomography(good0, good1, cv2.RANSAC, 2.0)
            quads[j] = cv2.perspectiveTransform(qd.reshape(-1, 1, 2), H).reshape(4, 2)
            i = j
    # light temporal smoothing against jitter
    arr = np.array(quads); sm = arr.copy()
    for k in range(n):
        lo, hi = max(0, k - 2), min(n, k + 3); sm[k] = arr[lo:hi].mean(0)
    return sm

def detect_refine(frames, quads, kind):
    """Score screen is a clean light-green block: prefer per-frame detection, keep tracking as fallback."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from detect import quad as detect_quad
    out = quads.copy()
    for k, f in enumerate(frames):
        d = detect_quad(f, kind, hint=quads[k].mean(0))
        if d is None: continue
        if abs(cv2.contourArea(d) / cv2.contourArea(quads[k]) - 1) < 0.25 and np.abs(d - quads[k]).max() < 80:
            out[k] = d
    # The camera pushes in smoothly, so fit each corner to a low-order curve over time
    # (robustly, ignoring bad detections) instead of following per-frame detection jitter.
    t = np.linspace(-1, 1, len(out)); sm = np.empty_like(out)
    for ci in range(4):
        for ax in range(2):
            y = out[:, ci, ax]; w = np.ones_like(y)
            for _ in range(4):
                coef = np.polyfit(t, y, 3, w=w); res = y - np.polyval(coef, t)
                sc = 1.4826 * np.median(np.abs(res)) + 1e-3
                w = 1 / np.maximum(1, np.abs(res) / (2.5 * sc))
            sm[:, ci, ax] = np.polyval(coef, t)
    print("score corner jitter removed (px, max):", float(np.abs(out - sm).max()))
    c = sm.mean(1, keepdims=True)
    sm = (sm - c) * 1.015 + c
    # the AI drew one extra row below the real capture: push the bottom edge down to cover it
    sm[:, 3] += (sm[:, 3] - sm[:, 0]) * 0.05; sm[:, 2] += (sm[:, 2] - sm[:, 1]) * 0.05
    return sm

def composite(frame, quad, screen, radius):
    h, w = screen.shape[:2]
    rr = int(min(w, h) * radius)
    smask = np.zeros((h, w), np.uint8)
    cv2.rectangle(smask, (rr, 0), (w - rr, h), 255, -1); cv2.rectangle(smask, (0, rr), (w, h - rr), 255, -1)
    for cx, cy in ((rr, rr), (w - rr, rr), (rr, h - rr), (w - rr, h - rr)):
        cv2.circle(smask, (cx, cy), rr, 255, -1)
    H = cv2.getPerspectiveTransform(q((0, 0), (w, 0), (w, h), (0, h)), quad)
    W, Hh = frame.shape[1], frame.shape[0]
    warped = cv2.warpPerspective(screen, H, (W, Hh), flags=cv2.INTER_LINEAR)
    alpha = cv2.warpPerspective(smask, H, (W, Hh)).astype(np.float32) / 255

    # match the overall brightness of the screen the AI drew
    region = alpha > 0.9
    if region.sum() > 1000:
        orig_v = np.percentile(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)[region], 90)
        new_v = np.percentile(cv2.cvtColor(warped, cv2.COLOR_BGR2GRAY)[region], 90)
        if new_v > 0: warped = np.clip(warped.astype(np.float32) * (orig_v / new_v), 0, 255).astype(np.uint8)
    warped = cv2.GaussianBlur(warped, (0, 0), 0.7)

    # fingers over the screen edge stay on top: skin pixels connected to outside the screen
    ycc = cv2.cvtColor(frame, cv2.COLOR_BGR2YCrCb)
    skin = ((ycc[:, :, 1] > 133) & (ycc[:, :, 1] < 180) & (ycc[:, :, 2] > 77) & (ycc[:, :, 2] < 130)).astype(np.uint8)
    skin = cv2.morphologyEx(skin, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    nlab, lab = cv2.connectedComponents(skin)
    outside = alpha < 0.05
    keep = np.zeros_like(skin)
    for l in np.unique(lab[(skin > 0) & outside]):
        if l: keep[lab == l] = 1
    keep = cv2.dilate(keep, np.ones((3, 3), np.uint8))
    alpha = cv2.GaussianBlur(alpha, (0, 0), 1.0) * (1 - cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 1.5))
    a3 = alpha[..., None]
    return (warped * a3 + frame * (1 - a3)).astype(np.uint8)

def main():
    results = {}
    for s in SEGS:
        fr = read_frames(s["start"], s["end"])
        quads = track(fr, s["ref"] - s["start"], s["quad"])
        if s["name"] == "score": quads = detect_refine(fr, quads, "score")
        # 2026-10-02: pinning the capture onto the AI phone shook and missed the edges. Blur the AI screen,
        # then lift the real capture into a centred card (screen_insert) and hold it.
        # newer captures (2026-10-02): a new meal in Korean; English app screens for the English cut
        CAP = os.path.join(ROOT, "..", "captures")
        override = {("diet", "ko"): "food_ko.png", ("diet", "en"): "food_en.png", ("weekly", "en"): "weekly_en.png"}
        name = override.get((s["name"], LANG))
        card = cv2.imread(os.path.join(CAP, name) if name else os.path.join(ROOT, s["card"]))
        for k, f in enumerate(fr):
            results[s["start"] + k] = SI.render(f, (s["start"] + k) / 30.0, s["lift"], quads[k], card)
        print(s["name"], "frames", len(fr))
    import paper_sheet  # a real-looking checkup table on the sheet in shot 1 (2026-10-02)
    shot1 = read_frames(0, 59)
    for k, f in enumerate(paper_sheet.apply(shot1, track, LANG)): results[k] = f
    print("paper", len(shot1))
    if "--preview" in sys.argv:
        for n in (364, 424, 485, 580, 600, 620, 637, 760, 850, 940):
            if n in results: cv2.imwrite(os.path.join(ROOT, "work", f"fix_{n}.png"), results[n])
        return
    cap = cv2.VideoCapture(SRC)
    fps = cap.get(cv2.CAP_PROP_FPS); W = int(cap.get(3)); Hh = int(cap.get(4))
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    p = subprocess.Popen([ff, "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{Hh}", "-r", str(fps), "-i", "-",
                          "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p", TMP],
                         stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    cues = [(a, b, t, y, tuple(c)) for a, b, t, y, c in json.load(open(CUES, encoding="utf-8"))]
    card = endcard_layer
    bg = {}
    if LANG == "en":
        import endcard_en
        (endcard_en.T_TITLE, endcard_en.T_BAR, endcard_en.T_TYPE, endcard_en.T_URL, endcard_en.T_SHARE) = (
            x - SHIFT for x in (endcard_en.T_TITLE, endcard_en.T_BAR, endcard_en.T_TYPE, endcard_en.T_URL, endcard_en.T_SHARE))
        endcard_en.BG_LAST = endcard_en.BG_FIRST + 15   # baked Korean words start fading in at frame 1144
        card = endcard_en.endcard_layer_en
        bg = {n: f for n, f in zip(range(endcard_en.BG_FIRST, endcard_en.BG_LAST + 1),
                                   read_frames(endcard_en.BG_FIRST, endcard_en.BG_LAST))}
        pick = lambda n, f: bg[endcard_en.bg_index(n)] if n > endcard_en.BG_LAST else f
    else:
        pick = lambda n, f: f
    i = 0; last = None
    while True:
        ok, f = cap.read()
        if not ok: break
        last = pick(i, results.get(i, f))
        p.stdin.write(subtitles.apply(card(last, i / fps), i / fps, cues).tobytes()); i += 1
    total = i + int(HOLD * fps)
    for k in range(i, total):
        p.stdin.write(card(pick(k, last), k / fps).tobytes())
    p.stdin.close(); p.wait()
    subprocess.run([ff, "-y", "-i", TMP, "-i", AUDIO, "-map", "0:v", "-map", "1:a", "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-t", f"{total / fps:.3f}",
                    "-movflags", "+faststart", OUT], check=True, stderr=subprocess.DEVNULL)
    i = total
    print("frames", i, "->", OUT)

if __name__ == "__main__":
    main()
