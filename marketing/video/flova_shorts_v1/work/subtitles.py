"""Burned-in Korean subtitles for the narration lines (the end card already shows its own text)."""
import functools
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT = r"C:\Windows\Fonts\NotoSansKR-VF.ttf"
W, H = 1080, 1920
FADE = 0.12


@functools.lru_cache(None)
def _font(size, weight):
    f = ImageFont.truetype(FONT, size); f.set_variation_by_axes([weight]); return f


@functools.lru_cache(None)
def render(text, y, color=(255, 255, 255)):
    """text may contain '\n'. Returns an RGBA numpy layer."""
    lines = text.split("\n")
    size = 58
    while size > 36 and max(_font(size, 700).getlength(ln) for ln in lines) > 960:
        size -= 2  # long English lines shrink to fit; Korean lines already fit at 58
    f = _font(size, 700)
    im = Image.new("RGBA", (W, H))
    lh = int(size * 1.38)
    top = y - lh * (len(lines) - 1) / 2
    sh = Image.new("RGBA", (W, H)); ds = ImageDraw.Draw(sh)
    for i, ln in enumerate(lines):
        ds.text((W // 2, top + i * lh + 4), ln, font=f, fill=(0, 0, 0, 170), anchor="mm")
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(6)))
    d = ImageDraw.Draw(im)
    for i, ln in enumerate(lines):
        d.text((W // 2, top + i * lh), ln, font=f, fill=color + (255,), anchor="mm",
               stroke_width=4, stroke_fill=(20, 20, 20, 255))
    return np.array(im)


def apply(frame, t, cues):
    """cues: list of (start, end, text, y, color)."""
    out = frame
    for a, b, text, y, color in cues:
        if a - FADE <= t <= b + FADE:
            alpha = min(1.0, (t - (a - FADE)) / FADE, ((b + FADE) - t) / FADE)
            lay = render(text, y, color)
            al = lay[..., 3:4].astype(np.float32) / 255 * alpha
            out = (lay[..., 2::-1].astype(np.float32) * al + out.astype(np.float32) * (1 - al)).astype(np.uint8)
    return out
