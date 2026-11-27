"use client";

import { useState } from "react";
import { postJson } from "../../../lib/client";
import { ClipsUploader, type ClipInfo } from "./ClipsUploader";
import { GenerateBox } from "./GenerateBox";
import { JobsPanel } from "./JobsPanel";
import { Renders, type RenderInfo } from "./Renders";
import { useJobs } from "./use-jobs";

interface Props {
  slug: string;
  state: string;
  hasOriginal: boolean;
  hasBeats: boolean;
  hasScript: boolean;
  hasTimeline: boolean;
  characters: string[];
  clips: ClipInfo[];
  renders: RenderInfo[];
}

/** The reel's controls: each step is a button that queues a job, and the activity list shows it running. */
export function Console(p: Props) {
  const { data, refresh, active } = useJobs(p.slug);
  const [chosen, setChosen] = useState<string[]>(p.characters.slice(0, 3));
  const [error, setError] = useState("");

  async function start(body: Record<string, unknown>) {
    setError("");
    try { await postJson(`/api/reels/${p.slug}/jobs`, body); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : "could not start"); }
  }
  const toggle = (c: string) => setChosen((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]));
  const clipsReady = p.clips.length > 0 && p.clips.every((c) => c.status === "ready");

  return (
    <>
      <section aria-labelledby="steps-h">
        <h2 id="steps-h" className="section">Steps</h2>
        {error && <p className="error" role="alert">{error}</p>}
        <ol className="steps">
          <li className="step">
            <h3>1. Analyze the original</h3>
            <p>Finds when people speak and in which language. Needs the uploaded video.</p>
            <button className="btn" disabled={!p.hasOriginal || active("analyze")} onClick={() => start({ type: "analyze" })}>
              {active("analyze") ? "Analyzing…" : p.hasBeats ? "Analyze again" : "Analyze"}
            </button>
          </li>
          <li className="step">
            <h3>2. Write the script</h3>
            <p>Original dialogue that fits each speaking slot. Pick the characters it may use.</p>
            <fieldset className="chars">
              <legend className="sr">Characters</legend>
              {p.characters.map((c) => (
                <label key={c} className={`char ${chosen.includes(c) ? "char-on" : ""}`}>
                  <input type="checkbox" checked={chosen.includes(c)} onChange={() => toggle(c)} />{c}
                </label>
              ))}
            </fieldset>
            <button className="btn" disabled={!p.hasBeats || chosen.length === 0 || active("write_script")}
              onClick={() => start({ type: "write_script", characters: chosen })}>
              {active("write_script") ? "Writing…" : p.hasScript ? "Rewrite script" : "Write script"}
            </button>
            {!p.hasBeats && <small>Analyze first.</small>}
          </li>
          <li className="step">
            <h3>3. Make the clips, then upload them</h3>
            <p>Generate each clip on VidoGrid from the prompts above (Audio On, 9:16), then drop them here.</p>
            <ClipsUploader slug={p.slug} clips={p.clips} disabled={!p.hasScript} onQueued={refresh} />
            {!p.hasScript && <small>Write the script first.</small>}
            <GenerateBox slug={p.slug} hasScript={p.hasScript} missing={p.clips.filter((c) => c.status !== "ready").length} />
          </li>
          <li className="step">
            <h3>4. Align and render</h3>
            <p>Aligning runs by itself once every clip is in. Preview is quick; Build is the full-quality video.</p>
            <div className="btn-row">
              <button className="btn" disabled={!clipsReady || active("align")} onClick={() => start({ type: "align" })}>{active("align") ? "Aligning…" : "Align again"}</button>
              <button className="btn" disabled={!p.hasTimeline || active("preview")} onClick={() => start({ type: "preview" })}>{active("preview") ? "Rendering…" : "Preview"}</button>
              <button className="btn btn-primary" disabled={!p.hasTimeline || active("build")} onClick={() => start({ type: "build" })}>{active("build") ? "Building…" : "Build final"}</button>
            </div>
          </li>
        </ol>
      </section>
      <JobsPanel data={data} />
      <section aria-labelledby="out-h">
        <h2 id="out-h" className="section">Videos</h2>
        <Renders renders={p.renders} />
      </section>
    </>
  );
}
