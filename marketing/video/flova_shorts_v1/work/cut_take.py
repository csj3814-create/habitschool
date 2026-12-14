"""Cut a single-take narration into L1..L9 clips by its pauses.

Usage: python cut_take.py takeD "1|2|3,4|5|6,7|8|9|10|11,12,13"
The second argument groups the pause-split segments (1-based) into the nine lines.
Writes narration/<take>_L1.wav .. <take>_L9.wav
"""
import sys, os, wave
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); NAR = os.path.join(HERE, "..", "narration"); SR = 44100

def rd(p):
    w = wave.open(p); return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768

def segments(a, min_gap=0.45):
    hop = 441; n = len(a) // hop
    db = 20 * np.log10(np.sqrt((a[:n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-6); act = db > db.max() - 38
    segs = []; start = None; sil = 0
    for i, v in enumerate(act):
        if v:
            if start is None: start = i
            sil = 0; end = i
        elif start is not None:
            sil += 1
            if sil >= int(min_gap * 100): segs.append((start * hop, (end + 1) * hop)); start = None
    if start is not None: segs.append((start * hop, (end + 1) * hop))
    return segs

take = sys.argv[1]; a = rd(os.path.join(NAR, take + ".wav")); segs = segments(a, float(os.environ.get("MIN_GAP", "0.45")))
if len(sys.argv) < 3:
    for i, (s, e) in enumerate(segs, 1): print(i, round(s / SR, 2), round(e / SR, 2), round((e - s) / SR, 2))
    sys.exit()
for li, grp in enumerate(sys.argv[2].split("|"), 1):
    idx = [int(x) - 1 for x in grp.split(",")]
    s, e = segs[idx[0]][0], segs[idx[-1]][1]
    clip = a[max(0, s - 2205):e + 4410]
    w = wave.open(os.path.join(NAR, f"{take}_L{li}.wav"), "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((np.clip(clip, -1, 1) * 32767).astype(np.int16).tobytes()); w.close()
    print(f"L{li}: {s / SR:.2f}-{e / SR:.2f} ({(e - s) / SR:.2f}s)")
