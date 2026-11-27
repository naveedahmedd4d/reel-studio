"""Phrase-level alignment of a TTS voice track to the speech inside a Flow clip.

Flow (Veo) clips animate the mouth to their own generated speech. That speech has its own
pacing, so a TTS line laid at a fixed offset drifts off the lips. We detect speech chunks
(by silence) in both tracks, pair them up, and place each TTS phrase where the clip says it,
squeezing pauses first and time-stretching speech only as a last resort.
"""
import math
import re
import subprocess
from itertools import combinations

SILENCE_DB = -35
SILENCE_MIN = 0.25      # gaps shorter than this are part of a phrase
MIN_CHUNK = 0.15        # ignore clicks and breaths
MIN_GAP = 0.12          # smallest pause kept between phrases when squeezing
TEMPO_MIN, TEMPO_MAX = 0.92, 1.45
CUT_LEAD, CUT_TAIL = 0.04, 0.08
MERGE_PENALTY = 0.2     # per phrase boundary hidden by merging chunks
DROP_PENALTY = 0.4      # per trailing clip chunk left without voice (grunts, sighs)


def _media_duration(stderr):
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", stderr)
    if not m:
        raise ValueError("cannot read media duration")
    h, mi, s = m.groups()
    return int(h) * 3600 + int(mi) * 60 + float(s)


def speech_chunks(path):
    """Return [(start, end), ...] of speech in the first audio stream of `path`."""
    res = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(path), "-map", "0:a:0",
         "-af", f"silencedetect=n={SILENCE_DB}dB:d={SILENCE_MIN}", "-f", "null", "-"],
        capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"silence detection failed for {path}: {res.stderr[-400:]}")
    total = _media_duration(res.stderr)
    events = re.findall(r"silence_(start|end): ([\d.]+)", res.stderr)
    return chunks_from_silences(events, total)


def chunks_from_silences(events, total):
    chunks, cursor = [], 0.0
    for kind, value in events:
        t = float(value)
        if kind == "start":
            chunks.append((cursor, t))
        else:
            cursor = t
    if not events or events[-1][0] == "end":
        chunks.append((cursor, total))
    return [(round(s, 3), round(e, 3)) for s, e in chunks if e - s >= MIN_CHUNK]


def _partitions(chunks, k):
    """All ways to split `chunks` into k contiguous, non-empty groups."""
    n = len(chunks)
    for cuts in combinations(range(1, n), k - 1):
        bounds = (0, *cuts, n)
        yield [tuple(chunks[a:b]) for a, b in zip(bounds, bounds[1:])]


def _span(group):
    return group[-1][1] - group[0][0]


def _speech(group):
    return sum(e - s for s, e in group)


def needed_tempo(tts_group, target):
    """Tempo the TTS group needs to fit `target` seconds once pauses are squeezed."""
    natural = _span(tts_group)
    if natural <= target:
        return natural / target
    squeezed = _speech(tts_group) + MIN_GAP * (len(tts_group) - 1)
    return max(1.0, squeezed / target)


def best_pairing(tts, clip):
    """Pair TTS chunk groups with clip chunk groups; returns [(tts_group, clip_group), ...]."""
    best, best_score = None, math.inf
    for k in range(1, min(len(tts), len(clip)) + 1):
        for used in range(k, len(clip) + 1):
            for tg in _partitions(tts, k):
                for cg in _partitions(clip[:used], k):
                    score = sum(abs(math.log(needed_tempo(t, _span(c)))) for t, c in zip(tg, cg))
                    score += MERGE_PENALTY * ((len(tts) - k) + (used - k))
                    score += DROP_PENALTY * (len(clip) - used)
                    if score < best_score:
                        best, best_score = list(zip(tg, cg)), score
    return best or []


def _place_group(tts_group, clip_group, not_before):
    """Return [(cut_start, cut_end, place_at, tempo), ...] for one paired group."""
    target = _span(clip_group)
    tempo = min(TEMPO_MAX, max(TEMPO_MIN, needed_tempo(tts_group, target)))
    gaps = [b[0] - a[1] for a, b in zip(tts_group, tts_group[1:])]
    room = target - _speech(tts_group) / tempo
    if gaps and room < sum(gaps):
        scale = max(room, MIN_GAP * len(gaps)) / sum(gaps)
        gaps = [max(MIN_GAP, g * scale) for g in gaps]
    pieces, t = [], max(clip_group[0][0], not_before)
    for idx, (s, e) in enumerate(tts_group):
        pieces.append((s, e, t, tempo))
        t += (e - s) / tempo + (gaps[idx] if idx < len(gaps) else 0)
    return pieces


def plan(tts, clip):
    """Full placement plan for a voice track against a clip's speech."""
    pieces, cursor = [], 0.0
    for tg, cg in best_pairing(tts, clip):
        group = _place_group(tg, cg, cursor)
        pieces.extend(group)
        s, e, at, tempo = group[-1]
        cursor = at + (e - s) / tempo + MIN_GAP
    return pieces


def align_voice(voice, clip, out, voice_len):
    """Write `out` (wav) with the voice re-timed to the clip. Returns (speech_start, speech_end)
    or None when either track has no detectable speech (caller keeps the plain voice)."""
    pieces = plan(speech_chunks(voice), speech_chunks(clip))
    if not pieces:
        return None
    chains, labels = [], []
    for n, (s, e, at, tempo) in enumerate(pieces):
        cut_s = max(0.0, s - CUT_LEAD)
        cut_e = min(voice_len, e + CUT_TAIL)
        if n + 1 < len(pieces):
            cut_e = min(cut_e, pieces[n + 1][0] - 0.01)
        delay = max(0, round((at - (s - cut_s) / tempo) * 1000))
        chains.append(f"[0:a]atrim={cut_s:.3f}:{cut_e:.3f},asetpts=PTS-STARTPTS,"
                      f"atempo={tempo:.3f},adelay={delay}:all=1[p{n}]")
        labels.append(f"[p{n}]")
    mix = (f"{''.join(labels)}amix=inputs={len(labels)}:normalize=0[a]" if len(labels) > 1
           else f"{labels[0]}anull[a]")
    res = subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(voice), "-filter_complex",
                          ";".join(chains + [mix]), "-map", "[a]", "-ar", "48000", str(out)],
                         capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"voice alignment failed: {res.stderr[-800:]}")
    s, e, at, tempo = pieces[-1]
    return pieces[0][2], at + (e - s) / tempo
