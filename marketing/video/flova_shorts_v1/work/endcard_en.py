"""English end card. The AI end card has Korean words baked in from 40.3s, so the English cut reuses
the clean bokeh from before the words appear (37.43-40.2s, ping-ponged) and draws every line itself,
on the same timings and positions as the Korean card.
"""
import functools
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from endcard import font, ease, blend, BROWN, INK, ORANGE, W, H, BAR

T_TITLE, T_BAR, T_TYPE, T_URL, T_SHARE = 40.3, 41.0, 41.3, 42.3, 42.7
TYPED = "Habit School"
STEP = 0.07
BG_FIRST, BG_LAST = 1123, 1205  # clean bokeh frames, no words yet


def bg_index(frame_no):
    """Frame number to borrow the clean background from, ping-ponging after the words would appear."""
    if frame_no <= BG_LAST: return frame_no
    span = BG_LAST - BG_FIRST
    k = (frame_no - BG_LAST) % (2 * span)
    return BG_LAST - k if k <= span else BG_FIRST + (k - span)


def _text(lines, size, weight, color=BROWN):
    im = Image.new("RGBA", (W, H)); d = ImageDraw.Draw(im); f = font(size, weight)
    for y, s in lines:
        d.text((W // 2, y), s, font=f, fill=color + (255,), anchor="mm")
    return np.array(im)


@functools.lru_cache(None)
def maker(): return _text([(548, "Made by Dr. Choi, an emergency physician")], 40, 600)
@functools.lru_cache(None)
def title(): return _text([(688, "Habit School")], 124, 900)
@functools.lru_cache(None)
def tagline(): return _text([(866, "Healthy habits,"), (948, "one photo at a time. It's free.")], 54, 500)
@functools.lru_cache(None)
def share(): return _text([(1196, "Send this to someone"), (1258, "whose health you care about.")], 42, 500)
@functools.lru_cache(None)
def url(): return _text([(1588, "habitschool.web.app/en")], 54, 700)


@functools.lru_cache(None)
def bar(text, caret):
    x0, y0, x1, y1 = BAR; r = (y1 - y0) // 2
    im = Image.new("RGBA", (W, H))
    sh = Image.new("RGBA", (W, H)); ImageDraw.Draw(sh).rounded_rectangle((x0, y0 + 10, x1, y1 + 10), r, fill=(90, 60, 20, 70))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(16)))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((x0, y0, x1, y1), r, fill=(255, 255, 255, 245), outline=(235, 220, 195, 255), width=3)
    cx, cy = x0 + 62, (y0 + y1) // 2
    d.ellipse((cx - 18, cy - 20, cx + 14, cy + 12), outline=(150, 150, 150, 255), width=6)
    d.line((cx + 10, cy + 8, cx + 24, cy + 22), fill=(150, 150, 150, 255), width=7)
    bx = x1 - r
    d.ellipse((bx - r + 12, y0 + 12, bx + r - 12, y1 - 12), fill=ORANGE + (255,))
    d.ellipse((bx - 15, cy - 16, bx + 9, cy + 8), outline=(255, 255, 255, 255), width=5)
    d.line((bx + 6, cy + 5, bx + 17, cy + 16), fill=(255, 255, 255, 255), width=6)
    f = font(50, 500); tx = x0 + 108
    if text:
        d.text((tx, cy), text, font=f, fill=INK + (255,), anchor="lm"); tx += d.textlength(text, font=f) + 4
    if caret:
        d.rectangle((tx, cy - 28, tx + 3, cy + 28), fill=(40, 120, 240, 255))
    return np.array(im)


def endcard_layer_en(frame, t):
    if t < T_TITLE: return frame
    a = ease(t, T_TITLE, 0.5)
    out = blend(frame, maker(), a)
    out = blend(out, title(), a)
    out = blend(out, tagline(), ease(t, T_TITLE + 0.3, 0.5))
    if t >= T_BAR:
        n = int((t - T_TYPE) / STEP) + 1 if t >= T_TYPE else 0
        text = TYPED[:min(n, len(TYPED))] if n > 0 else ""
        caret = int(t / 0.5) % 2 == 0 or (T_TYPE <= t < T_TYPE + STEP * len(TYPED))
        ab = ease(t, T_BAR, 0.3); lay = bar(text, caret)
        if ab < 1: lay = np.roll(lay, int(24 * (1 - ab)), axis=0)
        out = blend(out, lay, ab)
    if t >= T_URL: out = blend(out, url(), ease(t, T_URL, 0.4))
    if t >= T_SHARE: out = blend(out, share(), ease(t, T_SHARE, 0.4))
    return out
