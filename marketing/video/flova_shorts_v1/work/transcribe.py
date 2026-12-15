"""Transcribe narration files with timestamps (I can't listen; this tells me what was actually said)."""
import sys, wave
sys.stdout.reconfigure(encoding="utf-8")
import numpy as np
from faster_whisper import WhisperModel


def load16k(path):
    """Read a mono 44.1k/any-rate WAV and resample to 16k float32 (avoids the PyAV decoder)."""
    w = wave.open(path); sr = w.getframerate()
    a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    if w.getnchannels() == 2: a = a.reshape(-1, 2).mean(1)
    n = int(len(a) * 16000 / sr)
    return np.interp(np.linspace(0, len(a) - 1, n), np.arange(len(a)), a).astype(np.float32)
model = WhisperModel("small", device="cpu", compute_type="int8")
if __name__ == "__main__":
    lang = "ko"
    for p in sys.argv[1:]:
        if p.startswith("--lang="): lang = p.split("=")[1]; continue
        segs, info = model.transcribe(load16k(p), language=lang, word_timestamps=False, vad_filter=False, beam_size=5)
        print("==", p)
        for s in segs: print(f"  {s.start:5.2f}-{s.end:5.2f}  {s.text.strip()}")
