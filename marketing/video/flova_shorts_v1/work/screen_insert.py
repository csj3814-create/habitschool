"""Real app screens without pinning them to an AI-drawn phone.

Pinning a capture onto a moving, AI-drawn phone screen never sat right (it shook and missed the edges), so:
  1. while the phone is in shot, its AI-drawn screen is softly blurred (a soft blur forgives a loose fit);
  2. the real capture lifts off the phone and grows into a clean card in the middle of the frame,
     over a blurred, dimmed copy of the shot;
  3. the card holds, readable, until the shot ends.
The top of the frame stays free for subtitles.
"""
import cv2, numpy as np

W, H = 1080, 1920
LIFT = 0.45          # seconds for the lift
SUB_TOP = 470        # cards stay below this so the subtitles above them stay readable


def ease(x):
    x = min(1.0, max(0.0, x)); return x * x * (3 - 2 * x)


def target_rect(img):
    """Card size/position for a capture: portrait captures stand tall, wide cards sit centred."""
    h, w = img.shape[:2]; a = w / h
    if a < 0.8:   # portrait phone capture
        ch = 1330; cw = int(ch * a)
        if cw > 900: cw = 900; ch = int(cw / a)
        cx, cy = W / 2, SUB_TOP + 40 + ch / 2
    else:         # wide card
        cw = 960; ch = int(cw / a); cx, cy = W / 2, 1060
    x0, y0 = cx - cw / 2, cy - ch / 2
    return np.float32([[x0, y0], [x0 + cw, y0], [x0 + cw, y0 + ch], [x0, y0 + ch]])


def rounded_alpha(w, h, r):
    m = np.zeros((h, w), np.uint8)
    cv2.rectangle(m, (r, 0), (w - r, h), 255, -1); cv2.rectangle(m, (0, r), (w, h - r), 255, -1)
    for cx, cy in ((r, r), (w - r, r), (r, h - r), (w - r, h - r)): cv2.circle(m, (cx, cy), r, 255, -1)
    return m


def blur_screen(frame, quad, grow=1.10, sigma=14):
    """Soft blur over the AI-drawn phone screen (quad = tl,tr,br,bl)."""
    if quad is None or np.isnan(quad).any(): return frame
    c = quad.mean(0); q = (quad - c) * grow + c
    m = np.zeros(frame.shape[:2], np.uint8); cv2.fillConvexPoly(m, q.astype(np.int32), 255)
    a = cv2.GaussianBlur(m, (0, 0), 10).astype(np.float32)[..., None] / 255
    b = cv2.GaussianBlur(frame, (0, 0), sigma)
    return (b * a + frame * (1 - a)).astype(np.uint8)


def lifted(frame, p, quad_from, card, rect=None):
    """p in [0,1]: 0 = card sitting on the phone, 1 = card centred, background blurred and dimmed."""
    if rect is None: rect = target_rect(card)
    if quad_from is None or np.isnan(quad_from).any(): quad_from = rect
    q = (quad_from * (1 - p) + rect * p).astype(np.float32)
    bg = frame
    if p > 0:
        k = max(0.1, 22 * p)
        bg = cv2.GaussianBlur(frame, (0, 0), k)
        bg = (bg.astype(np.float32) * (1 - 0.38 * p)).astype(np.uint8)
    ch, cw = card.shape[:2]
    r = int(min(cw, ch) * 0.045)
    alpha = rounded_alpha(cw, ch, r)
    src = np.float32([[0, 0], [cw, 0], [cw, ch], [0, ch]])
    Hm = cv2.getPerspectiveTransform(src, q)
    warped = cv2.warpPerspective(card, Hm, (W, H), flags=cv2.INTER_LINEAR)
    a = cv2.warpPerspective(alpha, Hm, (W, H)).astype(np.float32) / 255
    # soft drop shadow
    sh = cv2.GaussianBlur(a, (0, 0), 26) * 0.55 * p
    sh = np.roll(sh, 18, axis=0)
    out = bg.astype(np.float32) * (1 - sh[..., None])
    a = cv2.GaussianBlur(a, (0, 0), 0.8)[..., None]
    out = warped.astype(np.float32) * a + out * (1 - a)
    return out.astype(np.uint8)


def render(frame, t, t_lift, quad, card):
    """Phone shot with a real screen: blur before the lift, then lift and hold."""
    if t < t_lift: return blur_screen(frame, quad)
    p = ease((t - t_lift) / LIFT)
    base = blur_screen(frame, quad) if p < 1 else frame
    return lifted(base, p, quad, card)
