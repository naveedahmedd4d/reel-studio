"use client";

import { useState } from "react";
import type { VideoFormat } from "../../../../schemas";
import { Renders, type RenderInfo } from "../Renders";

interface Timeline { lang: string; durationSec: number; pieces: number; captions: number; notes: string[] }
export interface MusicChoice { key: string; label: string }
interface Props {
  music: MusicChoice[];
  hasTimeline: boolean;
  clipsReady: boolean;
  timelines: Timeline[];
  renders: RenderInfo[];
  format?: VideoFormat;
  isActive: (type: string) => boolean;
  onStart: (body: Record<string, unknown>) => void;
}

/** Step 4: align (automatic), preview, build, watch and download. */
export function RenderPanel({ music, hasTimeline, clipsReady, timelines, renders, format, isActive, onStart }: Props) {
  const [track, setTrack] = useState("");
  const [volume, setVolume] = useState(0.2);
  const withMusic = track ? { music: track, musicVolume: volume } : {};
  return (
    <div>
      <div className="music">
        <label htmlFor="music-pick">Background music</label>
        <select id="music-pick" value={track} onChange={(e) => setTrack(e.target.value)}>
          <option value="">None</option>
          {music.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
        </select>
        {track && (
          <label className="music-vol">Volume
            <input type="range" min={0.05} max={0.5} step={0.01} value={volume} onChange={(e) => setVolume(Number(e.target.value))} aria-valuetext={`${Math.round(volume * 100)} percent`} />
          </label>
        )}
        <small>{music.length === 0 ? "Put royalty-free music (mp3, m4a, wav) in the music folder next to your projects and it will show up here. " : ""}The music is looped, faded in and out, and gets quieter whenever someone speaks. Use music you have the right to use.</small>
      </div>
      {timelines.map((t) => (
        <div key={t.lang}>
          <p className="hint">{t.lang.toUpperCase()} timeline: {t.durationSec.toFixed(1)}s, {t.pieces} pieces, {t.captions} captions.</p>
          {t.notes.length > 0 && (
            <div className="notice" role="status">
              <strong>Worth a look</strong>
              <ul className="notes">{t.notes.map((n) => <li key={n}>{n}</li>)}</ul>
            </div>
          )}
        </div>
      ))}
      {!hasTimeline && clipsReady && <p className="hint">Lining the clips up with the original… this takes a few seconds.</p>}
      <div className="btn-row">
        <button className="btn" disabled={!clipsReady || isActive("align")} onClick={() => onStart({ type: "align" })}>{isActive("align") ? "Aligning…" : "Align again"}</button>
        <button className="btn" disabled={!hasTimeline || isActive("preview")} onClick={() => onStart({ type: "preview", ...withMusic })}>{isActive("preview") ? "Rendering…" : "Preview (quick)"}</button>
        <button className="btn btn-primary" disabled={!hasTimeline || isActive("build")} onClick={() => onStart({ type: "build", ...withMusic })}>{isActive("build") ? "Building…" : "Build final"}</button>
      </div>
      <h3 className="sub">Videos</h3>
      <Renders renders={renders} format={format} />
    </div>
  );
}
