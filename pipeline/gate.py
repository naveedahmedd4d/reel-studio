#!/usr/bin/env python3
"""Step 0 gate: rebuild a finished reel in a sandbox and compare it with the approved final.

    python3 gate.py --source /path/to/ReelsGen --project office-skit

`--source` is the folder holding Characters/, projects/ and out/ (the data that is not in git).
Nothing in --source is modified: the project is copied to a temp folder and rebuilt there.

Checks per language (en, ur):
  - duration within 0.05 s
  - video SSIM (all frames) >= 0.99
  - speech timing: lag between the two audio envelopes within 20 ms
Audio loudness is reported but not failed on, because levelling rules may change on purpose.
"""
import argparse
import array
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
BLOCK = 40           # samples per envelope block at 4 kHz = 10 ms
MAX_LAG_BLOCKS = 50  # search +-500 ms
OK_LAG_BLOCKS = 2    # pass if within 20 ms


def ff(*args):
    return subprocess.run(["ffmpeg", "-hide_banner", *args], capture_output=True, text=True).stderr


def duration(path):
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", ff("-i", str(path)))
    h, mi, s = m.groups()
    return int(h) * 3600 + int(mi) * 60 + float(s)


def ssim(a, b):
    out = ff("-i", str(a), "-i", str(b), "-lavfi", "[0:v][1:v]ssim", "-f", "null", "-")
    return float(re.search(r"All:([\d.]+)", out).group(1))


def loudness(path):
    out = ff("-i", str(path), "-af", "ebur128", "-f", "null", "-")
    return float(re.findall(r"I:\s+(-?[\d.]+) LUFS", out)[-1])


def envelope(path, tmp):
    raw = tmp / (path.stem + ".raw")
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(path), "-ac", "1", "-ar", "4000",
                    "-f", "s16le", str(raw)], capture_output=True)
    pcm = array.array("h")
    pcm.frombytes(raw.read_bytes())
    env = [sum(abs(x) for x in pcm[i:i + BLOCK]) / BLOCK for i in range(0, len(pcm) - BLOCK, BLOCK)]
    mean = sum(env) / len(env)
    return [e - mean for e in env]


def best_lag(a, b):
    n = min(len(a), len(b))
    a, b = a[:n], b[:n]

    def corr(lag):
        x, y = (a[lag:], b[:n - lag]) if lag >= 0 else (a[:n + lag], b[-lag:])
        num = sum(p * q for p, q in zip(x, y))
        den = (sum(p * p for p in x) * sum(q * q for q in y)) ** 0.5
        return num / den if den else 0.0

    return max(range(-MAX_LAG_BLOCKS, MAX_LAG_BLOCKS + 1), key=corr)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--source", required=True, type=Path)
    ap.add_argument("--project", required=True)
    ap.add_argument("--langs", default="en,ur")
    ap.add_argument("--keep", action="store_true", help="keep the sandbox folder")
    args = ap.parse_args()
    src, name = args.source.resolve(), args.project
    tmp = Path(tempfile.mkdtemp(prefix="reel-gate-"))
    try:
        for f in ("reelgen.py", "lipsync.py", "characters.json"):
            shutil.copy(HERE / f, tmp / f)
        shutil.copytree(src / "Characters", tmp / "Characters")
        (tmp / "projects" / name).mkdir(parents=True)
        shutil.copy(src / "projects" / f"{name}.json", tmp / "projects")
        shutil.copytree(src / "projects" / name / "clips", tmp / "projects" / name / "clips")
        for v in (src / "projects" / name).glob("voice_*.mp3"):
            shutil.copy(v, tmp / "projects" / name)  # cached TTS voices, so the rebuild is offline
        if (src / "PERSONAL" / "music.mp3").exists():
            (tmp / "PERSONAL").mkdir()
            shutil.copy(src / "PERSONAL" / "music.mp3", tmp / "PERSONAL")
        r = subprocess.run([sys.executable, "reelgen.py", "build", f"projects/{name}.json", "--lang", "both"],
                           cwd=tmp, text=True, capture_output=True)
        if r.returncode:
            sys.exit(f"rebuild failed:\n{r.stderr[-1500:]}")
        failed = False
        for lang in args.langs.split(","):
            old, new = src / "out" / f"{name}-{lang}.mp4", tmp / "out" / f"{name}-{lang}.mp4"
            dd = abs(duration(old) - duration(new))
            s = ssim(old, new)
            lag = best_lag(envelope(old, tmp), envelope(new, tmp))
            checks = {"duration": dd <= 0.05, "video": s >= 0.99, "speech timing": abs(lag) <= OK_LAG_BLOCKS}
            print(f"[{lang}] duration diff {dd:.2f}s | video SSIM {s:.4f} | speech lag {lag * 10} ms | "
                  f"loudness {loudness(old):.1f} -> {loudness(new):.1f} LUFS (info only)")
            for k, ok in checks.items():
                print(f"       {'PASS' if ok else 'FAIL'} {k}")
            failed |= not all(checks.values())
        print("GATE:", "FAIL" if failed else "PASS")
        sys.exit(1 if failed else 0)
    finally:
        if args.keep:
            print("sandbox kept at", tmp)
        else:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
