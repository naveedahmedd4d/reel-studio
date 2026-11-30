import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import tts  # noqa: E402


class FakeNoAudio(Exception):
    pass


def fake_edge(monkeypatch, behaviour):
    """Replace edge_tts inside tts with a fake whose Communicate(...).save(path) follows `behaviour`."""
    calls = []

    class Communicate:
        def __init__(self, text, voice, rate="+0%", pitch="+0Hz"):
            calls.append({"text": text, "voice": voice, "rate": rate, "pitch": pitch})

        async def save(self, path):
            behaviour(len(calls), path)

    class Module:
        pass

    mod = Module()
    mod.Communicate = Communicate
    mod.exceptions = type("E", (), {"NoAudioReceived": FakeNoAudio})
    monkeypatch.setattr(tts, "edge_tts", mod)
    monkeypatch.setattr(tts.time, "sleep", lambda s: None)
    return calls


def write_ok(_n, path):
    Path(path).write_bytes(b"ID3fake-mp3")


def run(tmp_path, text="Hello there", extra=()):
    src = tmp_path / "in.txt"
    src.write_text(text, encoding="utf-8")
    out = tmp_path / "out.mp3"
    code = tts.main(["--voice", "en-US-AndrewNeural", "--rate=-5%", "--pitch=+0Hz", "--text-file", str(src), "--out", str(out), *extra])
    return code, out


def test_makes_the_file_from_the_text_with_the_chosen_voice(tmp_path, monkeypatch):
    calls = fake_edge(monkeypatch, write_ok)
    code, out = run(tmp_path)
    assert code == 0 and out.read_bytes() == b"ID3fake-mp3"
    assert calls == [{"text": "Hello there", "voice": "en-US-AndrewNeural", "rate": "-5%", "pitch": "+0Hz"}]


def test_reads_urdu_text_as_utf8(tmp_path, monkeypatch):
    calls = fake_edge(monkeypatch, write_ok)
    run(tmp_path, text="ایک دن")
    assert calls[0]["text"] == "ایک دن"


def test_tries_again_when_the_service_returns_no_audio(tmp_path, monkeypatch):
    def flaky(n, path):
        if n < 3:
            raise FakeNoAudio()
        write_ok(n, path)

    calls = fake_edge(monkeypatch, flaky)
    code, out = run(tmp_path)
    assert code == 0 and out.exists() and len(calls) == 3


def test_gives_up_after_four_tries_and_leaves_no_file(tmp_path, monkeypatch):
    def never(_n, _path):
        raise FakeNoAudio()

    calls = fake_edge(monkeypatch, never)
    with pytest.raises(SystemExit) as e:
        run(tmp_path)
    assert "no audio" in str(e.value).lower() and len(calls) == 4
    assert not (tmp_path / "out.mp3").exists() and not (tmp_path / "out.mp3.part").exists()


def test_refuses_empty_text(tmp_path, monkeypatch):
    fake_edge(monkeypatch, write_ok)
    with pytest.raises(SystemExit) as e:
        run(tmp_path, text="   \n")
    assert "empty" in str(e.value).lower()


def test_does_not_replace_a_good_file_with_a_failed_one(tmp_path, monkeypatch):
    (tmp_path / "out.mp3").write_bytes(b"good-old")
    fake_edge(monkeypatch, lambda _n, _p: (_ for _ in ()).throw(FakeNoAudio()))
    with pytest.raises(SystemExit):
        run(tmp_path)
    assert (tmp_path / "out.mp3").read_bytes() == b"good-old"
