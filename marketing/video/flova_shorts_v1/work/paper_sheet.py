"""Shot 1: the sheet in the drawer was a blank page with one word. Print a checkup results table on it.

The paper is found (bright region) and tracked like the phone screens; the table is laid on with a
multiply blend, limited to bright paper pixels, so the fingers holding it stay on top. No numbers —
the eye goes to the one red cell. Korean or English per lang.
"""
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT = r"C:\Windows\Fonts\NotoSansKR-VF.ttf"


def _f(size, weight):
    f = ImageFont.truetype(FONT, size); f.set_variation_by_axes([weight]); return f


TEXT = {
    "ko": dict(title="건강검진 결과표", head=("검사 항목", "판정"),
               rows=[("혈압", "정상"), ("공복혈당", "경계"), ("총콜레스테롤", "정상"), ("간기능", "정상"), ("신장기능", "정상")]),
    "en": dict(title="Health Checkup Results", head=("Test", "Result"),
               rows=[("Blood pressure", "Normal"), ("Fasting glucose", "BORDERLINE"), ("Cholesterol", "Normal"),
                     ("Liver function", "Normal"), ("Kidney function", "Normal")]),
}


def table_image(lang, w=900, h=1100):
    t = TEXT[lang]; im = Image.new("RGB", (w, h), (255, 255, 255)); d = ImageDraw.Draw(im)
    ink = (45, 45, 45); line = (150, 150, 150)
    d.text((w // 2, 110), t["title"], font=_f(64 if lang == "ko" else 48, 800), fill=ink, anchor="mm")
    d.line((60, 175, w - 60, 175), fill=ink, width=5)
    x0, x1, xm = 60, w - 60, int(w * (0.60 if lang == "ko" else 0.54)); y = 210; rh = 120
    d.rectangle((x0, y, x1, y + rh - 20), fill=(232, 232, 232))
    for txt, cx in ((t["head"][0], (x0 + xm) // 2), (t["head"][1], (xm + x1) // 2)):
        d.text((cx, y + (rh - 20) // 2), txt, font=_f(42, 700), fill=ink, anchor="mm")
    y += rh - 20
    for name, res in t["rows"]:
        bad = res in ("경계", "BORDERLINE")
        if bad: d.rectangle((x0, y, x1, y + rh), fill=(232, 72, 62))
        d.line((x0, y + rh, x1, y + rh), fill=line, width=3)
        col = (255, 255, 255) if bad else ink
        d.text(((x0 + xm) // 2, y + rh // 2), name, font=_f(44 if lang == "ko" else 38, 600 if not bad else 800), fill=col, anchor="mm")
        d.text(((xm + x1) // 2, y + rh // 2), res, font=_f((56 if lang == "ko" else 40) if bad else 40, 900 if bad else 600), fill=col, anchor="mm")
        y += rh
    d.line((xm, 210, xm, y), fill=line, width=3)
    d.rectangle((x0, 210, x1, y), outline=ink, width=4)
    return cv2.cvtColor(np.array(im), cv2.COLOR_RGB2BGR)


def paper_quad(frame):
    g = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    n, lab, st, _ = cv2.connectedComponentsWithStats((g > 200).astype(np.uint8))
    i = np.argmax(st[1:, 4]) + 1
    cnt, _ = cv2.findContours((lab == i).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    box = cv2.boxPoints(cv2.minAreaRect(max(cnt, key=cv2.contourArea))).astype(np.float32)
    s = box.sum(1); d = np.diff(box, axis=1).ravel()
    return np.float32([box[np.argmin(s)], box[np.argmin(d)], box[np.argmax(s)], box[np.argmax(d)]])


def apply(frames, track, lang="ko"):
    q0 = paper_quad(frames[0]); quads = track(frames, 0, q0)
    tab = table_image(lang); th, tw = tab.shape[:2]
    src = np.float32([[0, 0], [tw, 0], [tw, th], [0, th]])
    out = []
    for k, f in enumerate(frames):
        q = quads[k]; c = q.mean(0); q = (q - c) * 0.93 + c          # small margin inside the sheet
        Hm = cv2.getPerspectiveTransform(src, q.astype(np.float32))
        warped = cv2.warpPerspective(tab, Hm, (f.shape[1], f.shape[0]), borderValue=(255, 255, 255))
        g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
        # erase the old word, then print: multiply onto bright paper only (fingers and shadows untouched)
        word = ((g < 120) & (cv2.warpPerspective(np.full((th, tw), 255, np.uint8), Hm, g.shape[::-1]) > 0)).astype(np.uint8) * 255
        word = cv2.dilate(word, np.ones((9, 9), np.uint8))
        skin = cv2.cvtColor(f, cv2.COLOR_BGR2YCrCb); skin = (skin[:, :, 1] > 135) & (skin[:, :, 2] < 130)
        word[skin] = 0
        base = cv2.inpaint(f, word, 7, cv2.INPAINT_TELEA)
        paper = cv2.GaussianBlur(((cv2.cvtColor(base, cv2.COLOR_BGR2GRAY) > 175) & ~skin).astype(np.float32), (0, 0), 1.2)[..., None]
        mult = base.astype(np.float32) * (warped.astype(np.float32) / 255)
        out.append((mult * paper + base.astype(np.float32) * (1 - paper)).astype(np.uint8))
    return out
