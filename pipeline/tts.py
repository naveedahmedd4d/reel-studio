#!/usr/bin/env python3
"""Make one narrator voice file with edge-tts (Microsoft's neural voices, no API key).

    .venv/bin/python tts.py --voice en-US-AndrewNeural --rate=-5% --pitch=+0Hz --text-file in.txt --out out.mp3

The words come from a file (never the command line) and are read as UTF-8, so Urdu works. The service sometimes answers with no
audio, so it is tried up to four times. The output appears whole or not at all, and a good existing file is never replaced by a failed one.
"""
import argparse
import asyncio
import os
import sys
import time
from pathlib import Path

import edge_tts

TRIES = 4


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--voice", required=True)
    ap.add_argument("--rate", default="+0%")
    ap.add_argument("--pitch", default="+0Hz")
    ap.add_argument("--text-file", required=True, type=Path)
    ap.add_argument("--out", required=True, type=Path)
    args = ap.parse_args(argv)

    text = args.text_file.read_text(encoding="utf-8").strip()
    if not text:
        sys.exit("the text is empty, so there is nothing to say")
    part = Path(f"{args.out}.part")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(1, TRIES + 1):
        try:
            asyncio.run(edge_tts.Communicate(text, args.voice, rate=args.rate, pitch=args.pitch).save(str(part)))
            os.replace(part, args.out)
            return 0
        except edge_tts.exceptions.NoAudioReceived:
            part.unlink(missing_ok=True)
            if attempt < TRIES:
                time.sleep(1.5 * attempt)
    sys.exit(f"edge-tts returned no audio after {TRIES} tries (the voice service may be busy or unreachable)")


if __name__ == "__main__":
    sys.exit(main())
