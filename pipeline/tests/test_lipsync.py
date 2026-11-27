import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import lipsync  # noqa: E402

# Real chunk timings measured from the office-skit project.
TTS_3 = [(0.0, 0.649), (1.522, 3.133), (4.083, 5.662)]
CLIP_3 = [(0.49, 1.175), (1.822, 4.225)]
TTS_2 = [(0.0, 0.631), (1.563, 3.383)]
CLIP_2 = [(0.778, 1.44), (1.951, 4.068), (4.931, 5.571)]


def test_chunks_from_silences_handles_leading_and_trailing_speech():
    events = [("start", "0.7"), ("end", "1.0"), ("start", "2.4"), ("end", "2.8")]
    assert lipsync.chunks_from_silences(events, 4.0) == [(0.0, 0.7), (1.0, 2.4), (2.8, 4.0)]


def test_chunks_from_silences_drops_tiny_blips():
    events = [("start", "0"), ("end", "1.0"), ("start", "1.05"), ("end", "2.0")]
    assert lipsync.chunks_from_silences(events, 2.0) == []


def test_extra_tts_phrase_merges_into_the_longer_clip_phrase():
    pairs = lipsync.best_pairing(TTS_3, CLIP_3)
    assert [len(t) for t, _ in pairs] == [1, 2]


def test_trailing_clip_grunt_is_left_silent():
    pairs = lipsync.best_pairing(TTS_2, CLIP_2)
    assert [c for _, c in pairs] == [(CLIP_2[0],), (CLIP_2[1],)]


def test_each_phrase_starts_on_the_lips_and_finishes_with_them():
    pieces = lipsync.plan(TTS_3, CLIP_3)
    assert [round(at, 2) for _, _, at, _ in pieces[:2]] == [0.49, 1.82]
    s, e, at, tempo = pieces[-1]
    assert abs(at + (e - s) / tempo - CLIP_3[-1][1]) < 0.15
    assert all(lipsync.TEMPO_MIN <= p[3] <= lipsync.TEMPO_MAX for p in pieces)


def test_no_speech_gives_empty_plan():
    assert lipsync.plan([], CLIP_3) == []
