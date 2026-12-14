"""Median voice pitch (F0) of a narration file — a quick male/female check, since I can't listen.
Adult male speech sits around 85-155 Hz, adult female around 165-255 Hz."""
import sys, wave
import numpy as np

def f0_median(path):
    w = wave.open(path); sr = w.getframerate()
    a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    if w.getnchannels() == 2: a = a.reshape(-1, 2).mean(1)
    win, hop = int(0.04 * sr), int(0.01 * sr)
    lo, hi = int(sr / 400), int(sr / 60)
    vals = []
    rms_all = np.sqrt((a ** 2).mean())
    for i in range(0, len(a) - win, hop):
        x = a[i:i + win]
        if np.sqrt((x ** 2).mean()) < rms_all * 0.8: continue  # voiced, loud frames only
        x = x - x.mean()
        c = np.correlate(x, x, "full")[win - 1:]
        if c[0] <= 0: continue
        lag = lo + np.argmax(c[lo:hi])
        if c[lag] / c[0] > 0.5: vals.append(sr / lag)
    return float(np.median(vals)), len(vals)

for p in sys.argv[1:]:
    m, n = f0_median(p)
    print(f"{p}: median F0 {m:.0f} Hz ({n} frames) -> {'male' if m < 160 else 'female/child'}")
