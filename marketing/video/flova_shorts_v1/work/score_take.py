"""Score narration takes against the script, since I can't listen: transcribe each take and compare.

Character error rate over the whole script (spaces/punctuation ignored), plus a check of key words that
must come through clearly (the app name is written 해빗스쿨 in the TTS script; 헤비/해비/해빗 all pass for it).
Usage: python score_take.py script.txt take1.wav take2.wav ...
"""
import sys, re, difflib
sys.stdout.reconfigure(encoding="utf-8")
from transcribe import model, load16k

KEY = {"작년": ["작년"], "해빗스쿨": ["해빗스쿨", "해빛스쿨", "헤빗스쿨", "해비스쿨", "헤비스쿨"],
       "찍으면": ["찍으면"], "먼저": ["먼저"], "뜻이었다": ["뜻이었다"]}


def norm(s): return re.sub(r"[^가-힣A-Za-z0-9]", "", s)


def cer(ref, hyp):
    sm = difflib.SequenceMatcher(None, ref, hyp)
    edits = sum(max(i2 - i1, j2 - j1) for op, i1, i2, j1, j2 in sm.get_opcodes() if op != "equal")
    return edits / max(1, len(ref))


script = norm(open(sys.argv[1], encoding="utf-8").read())
for p in sys.argv[2:]:
    segs, _ = model.transcribe(load16k(p), language="ko", beam_size=5)
    text = " ".join(s.text.strip() for s in segs)
    t = norm(text)
    keys = {k: any(v in t for v in alts) for k, alts in KEY.items()}
    missing = [k for k, ok in keys.items() if not ok]
    print(f"{p}\n  CER {cer(script, t):.3f} | key words missing: {missing or 'none'}\n  heard: {text}")
