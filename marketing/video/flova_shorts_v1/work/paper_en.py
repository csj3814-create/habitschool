"""English cut: the checkup sheet in shot 1 says 경계 — paint it out and write BORDERLINE on the paper.

The paper is tracked from frame 0 (its corners) with the same optical-flow tracker as the phone screens;
the Korean word is inpainted away, then BORDERLINE is drawn in the paper's perspective.
"""
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont

FONT = r"C:\Windows\Fonts\NotoSansKR-VF.ttf"
CENTER, ANGLE = (574.0, 1170.0), 15.5  # text centre and paper tilt on frame 0 (degrees, clockwise)


def rect(cx, cy, w, h, deg):
    a = np.deg2rad(deg); ux = np.array([np.cos(a), np.sin(a)]); uy = np.array([-np.sin(a), np.cos(a)])
    c = np.array([cx, cy])
    return np.float32([c - ux * w / 2 - uy * h / 2, c + ux * w / 2 - uy * h / 2,
                       c + ux * w / 2 + uy * h / 2, c - ux * w / 2 + uy * h / 2])


def paper_quad(frame):
    g = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    m = (g > 200).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    i = np.argmax(st[1:, 4]) + 1
    cnt, _ = cv2.findContours((lab == i).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    box = cv2.boxPoints(cv2.minAreaRect(max(cnt, key=cv2.contourArea))).astype(np.float32)
    s = box.sum(1); d = np.diff(box, axis=1).ravel()
    return np.float32([box[np.argmin(s)], box[np.argmin(d)], box[np.argmax(s)], box[np.argmax(d)]])


def text_layer(w, h):
    im = Image.new("RGBA", (w, h)); d = ImageDraw.Draw(im)
    size = int(h * 0.62)
    while True:  # shrink until the word fits with a margin
        f = ImageFont.truetype(FONT, size); f.set_variation_by_axes([800])
        if d.textlength("BORDERLINE", font=f) <= w * 0.92 or size < 10: break
        size -= 2
    d.text((w // 2, h // 2), "BORDERLINE", font=f, fill=(34, 34, 34, 255), anchor="mm")
    return np.array(im)


def apply(frames, track):
    """frames: shot-1 frames (list of BGR). track: fix_screens.track. Returns edited frames."""
    q0 = paper_quad(frames[0])
    quads = track(frames, 0, q0)
    erase0 = rect(*CENTER, 250, 170, ANGLE)   # covers 경계 with margin
    write0 = rect(*CENTER, 360, 96, ANGLE)    # BORDERLINE is wider than 경계
    lw, lh = 720, 192
    lay = text_layer(lw, lh)
    src = np.float32([[0, 0], [lw, 0], [lw, lh], [0, lh]])
    out = []
    for k, f in enumerate(frames):
        Hk = cv2.getPerspectiveTransform(q0, quads[k])
        er = cv2.perspectiveTransform(erase0.reshape(-1, 1, 2), Hk).reshape(4, 2)
        wr = cv2.perspectiveTransform(write0.reshape(-1, 1, 2), Hk).reshape(4, 2)
        region = np.zeros(f.shape[:2], np.uint8); cv2.fillConvexPoly(region, er.astype(np.int32), 255)
        g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
        ink = ((g < 150) & (region > 0)).astype(np.uint8) * 255
        ink = cv2.dilate(ink, np.ones((7, 7), np.uint8))
        clean = cv2.inpaint(f, ink, 7, cv2.INPAINT_TELEA)
        H = cv2.getPerspectiveTransform(src, wr)
        warped = cv2.warpPerspective(lay, H, (f.shape[1], f.shape[0]))
        a = warped[..., 3:4].astype(np.float32) / 255
        a = cv2.GaussianBlur(a, (0, 0), 0.6)[..., None]
        out.append((warped[..., 2::-1].astype(np.float32) * a + clean.astype(np.float32) * (1 - a)).astype(np.uint8))
    return out
