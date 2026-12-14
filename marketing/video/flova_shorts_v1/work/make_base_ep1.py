"""Episode 1 base cut from the 1080p super-resolved shots, on the same cut lengths as Flova's export
(해빛스쿨_쇼츠_v1.mp4). Every shot starts at its first frame; shot 1 used only its first 2 seconds."""
import os, subprocess, cv2, numpy as np, imageio_ffmpeg
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
CUT = [0, 60, 212, 364, 486, 638, 760, 941, 1123, 1305]  # shot 9 cut by 2s (it opened on empty bokeh)
ff = imageio_ffmpeg.get_ffmpeg_exe(); out = os.path.join(ROOT, "base_1080.mp4")
p = subprocess.Popen([ff, "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", "1080x1920", "-r", "30", "-i", "-",
                      "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", out],
                     stdin=subprocess.PIPE, stderr=subprocess.DEVNULL)
for k in range(9):
    cap = cv2.VideoCapture(os.path.join(ROOT, "shots_1080", f"shot0{k + 1}.mp4")); fr = []
    while True:
        ok, f = cap.read()
        if not ok: break
        fr.append(cv2.resize(f, (1080, 1920), interpolation=cv2.INTER_LANCZOS4))
    need = CUT[k + 1] - CUT[k]
    start = 60 if k == 8 else 0                 # shot 9: skip its first 2s of empty bokeh
    fr = fr[start:]
    span = need if k in (0, 8) else len(fr)     # shot 1: first 2s only; shot 9: as is; others stretched ~1%
    for i in range(need):
        pos = min(len(fr) - 1.0, i * (span - 1) / max(1, need - 1)); j = int(pos); u = pos - j
        f = cv2.addWeighted(fr[j], 1 - u, fr[j + 1], u, 0) if u > 0.01 and j + 1 < len(fr) else fr[j]
        p.stdin.write(f.tobytes())
    print(f"shot {k + 1}: {len(fr)} -> {need}")
p.stdin.close(); p.wait(); print("->", out)
