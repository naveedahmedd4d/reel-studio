#!/usr/bin/env python3
"""Transcribe a video or audio file with faster-whisper and write timed segments as JSON.

    .venv-asr/bin/python transcribe.py INPUT --out transcript.json [--model small] [--language ur]

Output: {"language", "detected_language", "language_probability", "duration", "model", "segments": [{"start", "end", "text"}]}
The language is detected from the audio unless --language is given. VAD is on so music is not mistaken for speech.
"""
import argparse
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_TELEMETRY", "1")

URDU_LIKE = {"hi", "ur"}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--model", default="small")
    ap.add_argument("--language", default=None, help="skip detection and force a language code (ur, en)")
    args = ap.parse_args()
    if not args.input.exists():
        sys.exit(f"input not found: {args.input}")

    from faster_whisper import WhisperModel

    model = WhisperModel(args.model, device="cpu", compute_type="int8")

    def run(language):
        segs, info = model.transcribe(
            str(args.input), language=language, vad_filter=True, beam_size=5, condition_on_previous_text=False,
        )
        return [{"start": round(s.start, 3), "end": round(s.end, 3), "text": s.text.strip()} for s in segs], info

    segments, info = run(args.language)
    detected = info.language
    # Spoken Urdu is often detected as Hindi and then written in Devanagari. Urdu is our target, so redo it as Urdu.
    if args.language is None and detected in URDU_LIKE:
        segments, info = run("ur")
    result = {
        "language": info.language,
        "detected_language": detected,
        "language_probability": round(info.language_probability, 3),
        "duration": round(info.duration, 3),
        "model": args.model,
        "segments": segments,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(f"{result['language']} ({result['language_probability']}), {len(result['segments'])} segment(s) -> {args.out}")


if __name__ == "__main__":
    main()
