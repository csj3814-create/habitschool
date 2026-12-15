"""End card additions: maker line, a search bar that types 해빛스쿨, and the site address.

Timed against the AI end card: its 해빛스쿨 title fades in at 40.3s and the share line at 42.7s.
"""
import functools
import cv2, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = r"C:\Windows\Fonts\NotoSansKR-VF.ttf"
BROWN = (74, 46, 17)        # sampled from the AI-drawn title
INK = (34, 34, 34)
ORANGE = (249, 115, 22)
W, H = 1080, 1920

T_MAKER, T_BAR, T_TYPE, T_URL = 40.3, 41.0, 41.3, 42.3
STEPS = ["ㅎ", "해", "해ㅂ", "해비", "해빛", "해빛ㅅ", "해빛스", "해빛스ㅋ", "해빛스쿠", "해빛스쿨"]
STEP = 0.08
BAR = (140, 1386, 940, 1498)  # x0, y0, x1, y1


def font(size, weight):
    f = ImageFont.truetype(FONT, size)
    f.set_variation_by_axes([weight])
    return f


def ease(t, start, dur):
    x = min(1.0, max(0.0, (t - start) / dur))
    return x * x * (3 - 2 * x)


@functools.lru_cache(None)
def maker_layer():
    im = Image.new("RGBA", (W, H)); d = ImageDraw.Draw(im)
    d.text((W // 2, 548), "응급의학과 전문의 최석재가 직접 만든 앱", font=font(44, 600), fill=BROWN + (255,), anchor="mm")
    return np.array(im)


@functools.lru_cache(None)
def url_layer():
    im = Image.new("RGBA", (W, H)); d = ImageDraw.Draw(im)
    d.text((W // 2, 1588), "habitschool.web.app", font=font(56, 700), fill=BROWN + (255,), anchor="mm")
    return np.array(im)


@functools.lru_cache(None)
def bar_layer(text, caret):
    x0, y0, x1, y1 = BAR; r = (y1 - y0) // 2
    im = Image.new("RGBA", (W, H))
    sh = Image.new("RGBA", (W, H)); ImageDraw.Draw(sh).rounded_rectangle((x0, y0 + 10, x1, y1 + 10), r, fill=(90, 60, 20, 70))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(16)))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((x0, y0, x1, y1), r, fill=(255, 255, 255, 245), outline=(235, 220, 195, 255), width=3)
    # magnifier on the left
    cx, cy = x0 + 62, (y0 + y1) // 2
    d.ellipse((cx - 18, cy - 20, cx + 14, cy + 12), outline=(150, 150, 150, 255), width=6)
    d.line((cx + 10, cy + 8, cx + 24, cy + 22), fill=(150, 150, 150, 255), width=7)
    # orange search button on the right
    bx = x1 - r
    d.ellipse((bx - r + 12, y0 + 12, bx + r - 12, y1 - 12), fill=ORANGE + (255,))
    d.ellipse((bx - 15, cy - 16, bx + 9, cy + 8), outline=(255, 255, 255, 255), width=5)
    d.line((bx + 6, cy + 5, bx + 17, cy + 16), fill=(255, 255, 255, 255), width=6)
    f = font(50, 500); tx = x0 + 108
    if text:
        d.text((tx, cy), text, font=f, fill=INK + (255,), anchor="lm")
        tx += d.textlength(text, font=f) + 4
    if caret:
        d.rectangle((tx, cy - 28, tx + 3, cy + 28), fill=(40, 120, 240, 255))
    return np.array(im)


def blend(frame, layer, a):
    if a <= 0: return frame
    al = layer[..., 3:4].astype(np.float32) / 255 * a
    rgb = layer[..., 2::-1].astype(np.float32)  # RGBA -> BGR
    return (rgb * al + frame.astype(np.float32) * (1 - al)).astype(np.uint8)


def endcard_layer(frame, t):
    if t < T_MAKER: return frame
    out = blend(frame, maker_layer(), ease(t, T_MAKER, 0.4))
    if t >= T_BAR:
        n = int((t - T_TYPE) / STEP) + 1 if t >= T_TYPE else 0
        text = STEPS[min(n, len(STEPS)) - 1] if n > 0 else ""
        caret = int(t / 0.5) % 2 == 0 or (T_TYPE <= t < T_TYPE + STEP * len(STEPS))
        a = ease(t, T_BAR, 0.3)
        lay = bar_layer(text, caret)
        if a < 1:  # slide up 24px while fading in
            lay = np.roll(lay, int(24 * (1 - a)), axis=0)
        out = blend(out, lay, a)
    if t >= T_URL:
        out = blend(out, url_layer(), ease(t, T_URL, 0.4))
    return out
