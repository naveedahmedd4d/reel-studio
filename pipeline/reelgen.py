#!/usr/bin/env python3
"""reelgen: script JSON -> bilingual (English + Urdu) comic character reels.

Commands
  prompts <project.json>                 write Flow animation prompts for every scene
  build   <project.json> [--lang en|ur|both] [--music file.mp3] [--clip-audio]

Scenes use clips/sceneNN.mp4 (from Google Flow) when present, otherwise a local
comic "puppet" animation (bounce + sway + zoom) of the character still.
"""
import argparse
import asyncio
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import edge_tts

import lipsync

ROOT = Path(__file__).resolve().parent
W, H, FPS = 1080, 1920, 30
PAD_BEFORE, PAD_AFTER = 0.15, 0.35
TARGET_LUFS = -14.0       # every scene is levelled to this, so clips from different models match
MAX_GAIN_DB = 15.0
LANG_NAMES = {"en": "English", "ur": "Urdu"}
LIPSYNC_LANG = "en"  # Flow clips mouth the English line, so re-time that voice to the lips
CAPTION_STYLE = (
    "FontName=Helvetica Neue,Bold=1,FontSize=10,PrimaryColour=&H00FFFFFF,"
    "OutlineColour=&H90000000,BorderStyle=1,Outline=1.6,Shadow=1.2,"
    "Alignment=2,MarginL=40,MarginR=40,MarginV=45"
)


def run(cmd, **kw):
    res = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if res.returncode != 0:
        sys.exit(f"command failed: {' '.join(map(str, cmd))}\n{res.stderr[-1500:]}")
    return res


def duration(path):
    out = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path)], capture_output=True, text=True).stderr
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", out)
    if not m:
        sys.exit(f"cannot read duration of {path}")
    h, mi, s = m.groups()
    return int(h) * 3600 + int(mi) * 60 + float(s)


def load(path):
    project = json.loads(Path(path).read_text())
    chars = json.loads((ROOT / "characters.json").read_text())
    for i, sc in enumerate(project["scenes"], 1):
        if sc["character"] not in chars:
            sys.exit(f"scene {i}: unknown character '{sc['character']}'")
        for lang in ("en", "ur"):
            if not sc.get(lang):
                sys.exit(f"scene {i}: missing '{lang}' dialogue")
    return project, chars


def workdir(project_path):
    return ROOT / "projects" / Path(project_path).stem


def srt_time(t):
    ms = round(t * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


# ---------------------------------------------------------------- prompts
def cmd_prompts(args):
    project, chars = load(args.project)
    wd = workdir(args.project)
    wd.mkdir(parents=True, exist_ok=True)
    (wd / "clips").mkdir(exist_ok=True)
    lines = [f"# Flow prompts: {project['title']}\n",
             "In Google Flow use *Frames to Video*: upload the image, choose **9:16**, "
             "paste the prompt, generate, then save the clip as the file named under each scene.\n"
             "The clip's own audio is ignored (voices are added by reelgen).\n"]
    for i, sc in enumerate(project["scenes"], 1):
        ch = chars[sc["character"]]
        secs = max(3, round(len(sc["en"].split()) / 2.6 + 1))
        lines += [
            f"## Scene {i:02}: {sc['character']}",
            f"- Image: `{ch['image']}`",
            f"- Save as: `projects/{wd.name}/clips/scene{i:02}.mp4`",
            f"- Length: about {secs}s",
            "",
            "```",
            f"Animate this 3D Pixar-style cartoon character in an exaggerated comic style. "
            f"{sc['motion']} {ch.get('pronoun', 'He')} is talking: the mouth moves as if saying \"{sc['en']}\". "
            f"Big expressive eyebrows, quick head tilts, hand gestures, squash-and-stretch timing, "
            f"subtle camera push-in. Keep the face, outfit and background identical to the image. "
            f"Vertical 9:16. No text, no subtitles, no music.",
            "```",
            "",
        ]
    out = wd / "flow-prompts.md"
    out.write_text("\n".join(lines))
    print(f"wrote {out}\nclips go in {wd / 'clips'}")


# ------------------------------------------------------------------ voice
async def synth(text, voice, rate, pitch, out):
    await edge_tts.Communicate(text, voice, rate=rate, pitch=pitch).save(str(out))


def make_voice(sc, ch, lang, out):
    if out.exists():
        return
    v = ch["voices"][lang]
    for attempt in range(1, 5):
        try:
            asyncio.run(synth(sc[lang], v["voice"], v.get("rate", "+0%"), v.get("pitch", "+0Hz"), out))
            return
        except edge_tts.exceptions.NoAudioReceived:
            print(f"  voice retry {attempt}/4 ({lang}: {sc[lang][:24]}...)")
            time.sleep(1.5 * attempt)
    sys.exit(f"edge-tts returned no audio for: {sc[lang]}")


# ------------------------------------------------------------------ video
def scene_video_filter(ch, dur, has_clip):
    fx = ch.get("focus_x", 0.5)
    fy = ch.get("focus_y", 0.3)
    if has_clip:
        return (f"scale={W}:{H}:force_original_aspect_ratio=increase,"
                f"crop={W}:{H}:(iw-{W})*{fx}:(ih-{H})/2,setsar=1,fps={FPS},"
                f"tpad=stop_mode=clone:stop_duration={dur:.2f},trim=0:{dur:.2f},setpts=PTS-STARTPTS,format=yuv420p")
    # comic puppet: bouncy zoom + sway on the still
    return (f"crop=w='min(iw,ih*9/16)':h=ih:x='(iw-min(iw,ih*9/16))*{fx}':y=0,scale=-2:{int(H * 1.5)},"
            f"zoompan=z='1.12+0.05*sin(2*PI*on/10)':"
            f"x='(iw-iw/zoom)*0.5+18*sin(2*PI*on/24)':"
            f"y='(ih-ih/zoom)*{fy}+14*sin(2*PI*on/10)':d=1:s={W}x{H}:fps={FPS},"
            f"setsar=1,format=yuv420p")


def loudness_gain(path):
    """dB of gain that brings the first audio stream of `path` to TARGET_LUFS."""
    out = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-map", "0:a:0", "-af", "ebur128",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    m = re.findall(r"I:\s+(-?[\d.]+) LUFS", out)
    if not m or float(m[-1]) < -70:
        return 0.0
    return max(-MAX_GAIN_DB, min(MAX_GAIN_DB, TARGET_LUFS - float(m[-1])))


def clip_own_audio(clip):
    """Keep the clip's own speech: start captions at its first word, drop trailing silence."""
    chunks = lipsync.speech_chunks(clip)
    clip_len = duration(clip)
    if not chunks:
        return 0.0, clip_len
    return chunks[0][0], min(clip_len, chunks[-1][1] + PAD_AFTER)


def scene_audio(i, sc, ch, lang, wd, clip, has_clip, clip_audio):
    """Return (voice file or None for the clip's own audio, lead-in, speech start, scene length)."""
    if has_clip and clip_audio:
        speech_start, dur = clip_own_audio(clip)
        return None, 0.0, speech_start, dur
    voice = wd / f"voice_{lang}_{i:02}.mp3"
    make_voice(sc, ch, lang, voice)
    voice_len = duration(voice)
    if has_clip and lang == LIPSYNC_LANG:
        synced = wd / f"voice_{lang}_{i:02}_sync.wav"
        timing = lipsync.align_voice(voice, clip, synced, voice_len)
        if timing:
            speech_start, speech_end = timing
            return synced, 0.0, speech_start, speech_end + PAD_AFTER
    return voice, PAD_BEFORE, PAD_BEFORE, PAD_BEFORE + voice_len + PAD_AFTER


def render_scene(i, sc, ch, lang, wd, clip_audio=False):
    clip = wd / "clips" / f"scene{i:02}.mp4"
    has_clip = clip.exists()
    voice, lead, speech_start, dur = scene_audio(i, sc, ch, lang, wd, clip, has_clip, clip_audio)
    seg = wd / f"seg_{lang}_{i:02}.mp4"
    if has_clip:
        vin = ["-i", str(clip)]
    else:
        vin = ["-loop", "1", "-framerate", str(FPS), "-t", f"{dur:.2f}", "-i", str(ROOT / ch["image"])]
    ain, asrc = (["-i", str(voice)], "1:a") if voice else ([], "0:a:0")
    gain = loudness_gain(voice or clip)
    cmd = ["ffmpeg", "-y", "-v", "error", *vin, *ain,
           "-filter_complex",
           f"[0:v:0]{scene_video_filter(ch, dur, has_clip)}[v];"
           f"[{asrc}]volume={gain:.2f}dB,alimiter=limit=0.95:level=false,adelay={int(lead * 1000)}:all=1,apad,atrim=0:{dur:.2f},aformat=sample_rates=48000:channel_layouts=stereo[a]",
           "-map", "[v]", "-map", "[a]", "-t", f"{dur:.2f}",
           "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-r", str(FPS),
           "-c:a", "aac", "-b:a", "160k", str(seg)]
    run(cmd)
    source = "puppet + tts" if not has_clip else ("clip + own audio" if voice is None else "clip + tts")
    return seg, dur, source, speech_start


def build_lang(project, chars, lang, project_path, music, clip_audio=False):
    wd = workdir(project_path)
    wd.mkdir(parents=True, exist_ok=True)
    segs, cues, t = [], [], 0.0
    for i, sc in enumerate(project["scenes"], 1):
        ch = chars[sc["character"]]
        seg, dur, source, speech_start = render_scene(i, sc, ch, lang, wd, clip_audio)
        caption = sc.get("roman", sc["ur"]) if lang == "ur" else sc["en"]
        cues.append((t + speech_start, t + dur - 0.1, caption))
        segs.append(seg)
        t += dur
        print(f"  [{lang}] scene {i:02} {sc['character']:<7} {dur:4.1f}s {source}")
    (wd / f"concat_{lang}.txt").write_text("".join(f"file '{s.name}'\n" for s in segs))
    joined = wd / f"joined_{lang}.mp4"
    run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", f"concat_{lang}.txt",
         "-c", "copy", joined.name], cwd=wd)
    srt = wd / f"captions_{lang}.srt"
    srt.write_text("\n".join(f"{n}\n{srt_time(a)} --> {srt_time(b)}\n{txt}\n"
                             for n, (a, b, txt) in enumerate(cues, 1)))
    out_dir = ROOT / "out"
    out_dir.mkdir(exist_ok=True)
    final = out_dir / f"{wd.name}-{lang}.mp4"
    vf = f"subtitles={srt.name}:force_style='{CAPTION_STYLE}',fade=t=in:st=0:d=0.3,fade=t=out:st={t - 0.5:.2f}:d=0.5"
    if music:
        cmd = ["ffmpeg", "-y", "-v", "error", "-i", joined.name, "-stream_loop", "-1", "-i", str(music),
               "-filter_complex",
               f"[0:v]{vf}[v];[1:a]volume=0.12,afade=t=out:st={t - 1.2:.2f}:d=1.2[m];"
               f"[0:a][m]amix=inputs=2:normalize=0:duration=first[a]",
               "-map", "[v]", "-map", "[a]"]
    else:
        cmd = ["ffmpeg", "-y", "-v", "error", "-i", joined.name, "-vf", vf, "-map", "0:v", "-map", "0:a"]
    cmd += ["-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(final)]
    run(cmd, cwd=wd)
    print(f"  -> {final}  ({t:.1f}s)")


def cmd_build(args):
    project, chars = load(args.project)
    music = Path(args.music) if args.music else None
    if music is None:
        fallback = ROOT / "PERSONAL" / "music.mp3"
        music = fallback if fallback.exists() and not args.no_music else None
    langs = ["en", "ur"] if args.lang == "both" else [args.lang]
    for lang in langs:
        print(f"Building {LANG_NAMES[lang]} reel")
        build_lang(project, chars, lang, args.project, music, args.clip_audio)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("prompts")
    a.add_argument("project")
    b = sub.add_parser("build")
    b.add_argument("project")
    b.add_argument("--lang", choices=["en", "ur", "both"], default="both")
    b.add_argument("--music")
    b.add_argument("--no-music", action="store_true")
    b.add_argument("--clip-audio", action="store_true",
                   help="use each clip's own speech instead of edge-tts (scenes without a clip still use tts)")
    args = p.parse_args()
    {"prompts": cmd_prompts, "build": cmd_build}[args.cmd](args)


if __name__ == "__main__":
    main()
