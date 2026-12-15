"""Rebuild the episode-2 base cut from the 1080p super-resolved shots.

Flova's export (mom_v1_flova.mp4) was the 480p shots stretched to 1080. This lays the SR shots on the same
cut lengths (frames at 30fps) so ep2_build.py's coordinates and timings still hold.
Usage: python make_base.py <shot01.mp4> ... <shot09.mp4>    (shot 6 = the hiking shot)
"""
import os, sys, subprocess
import cv2, numpy as np, imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "base_1080.mp4")
# frames per shot. Shots 1, 2 and 5 are stretched a little (slowed) so the lines get room to breathe
# and the lifted app screen in shot 5 stays up long enough to read (2026-10-02).
LENGTHS = [162, 144, 122, 122, 170, 122, 122, 122, 212]
FPS = 30.0


def frames_of(path):
    cap = cv2.VideoCapture(path); fps = cap.get(cv2.CAP_PROP_FPS); fr = []
    while True:
        ok, f = cap.read()
        if not ok: break
        fr.append(f)
    return fr, fps


def main(paths):
    assert len(paths) == 9, "need nine shots"
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    p = subprocess.Popen([ff, "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", "1080x1920", "-r", str(FPS), "-i", "-",
                          "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", OUT],
                         stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
    for k, (path, need) in enumerate(zip(paths, LENGTHS), 1):
        fr, fps = frames_of(path)
        dur = len(fr) / fps
        # shot 6 (hiking) is longer than its slot: keep the ending, where they reach the top
        offset = max(0.0, dur - need / FPS) if k == 6 else 0.0
        speed = min(1.0, dur / (need / FPS)) if k != 6 else 1.0  # <1 = slowed to fill the slot
        h, w = fr[0].shape[:2]
        for i in range(need):
            pos = min(len(fr) - 1.0, (offset + i / FPS * speed) * fps)
            j = int(pos); u = pos - j
            if speed < 0.999 and u > 0.01 and j + 1 < len(fr):
                f = cv2.addWeighted(fr[j], 1 - u, fr[j + 1], u, 0)  # blend neighbours so slowed shots don't stutter
            else:
                f = fr[j]
            if (w, h) != (1080, 1920): f = cv2.resize(f, (1080, 1920), interpolation=cv2.INTER_LANCZOS4)
            p.stdin.write(f.tobytes())
        print(f"shot {k}: {w}x{h} @{fps:.0f} {len(fr)} frames -> {need} (offset {offset:.2f}s, speed {speed:.2f})")
    p.stdin.close(); p.wait()
    print("->", OUT)


if __name__ == "__main__":
    main(sys.argv[1:])
