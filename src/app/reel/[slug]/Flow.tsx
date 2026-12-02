"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { STEPS, currentStep, stepStatuses, type StepId } from "../../../lib/flow";
import { postJson } from "../../../lib/client";
import type { ClipSite } from "../../../lib/clip-site";
import type { SceneCard } from "../../../scenes/cards";
import type { ClipCard } from "../../../script/cards";
import type { Beats, Script } from "../../../schemas";
import type { ClipInfo } from "./ClipsUploader";
import { JobsPanel } from "./JobsPanel";
import type { RenderInfo } from "./Renders";
import { Stage } from "./Stage";
import { AnalyzePanel } from "./panels/AnalyzePanel";
import { ClipsPanel } from "./panels/ClipsPanel";
import { ManualScript } from "./panels/ManualScript";
import { NarrationPanel } from "./panels/NarrationPanel";
import { StoryPanel } from "./panels/StoryPanel";
import { TranscriptPanel } from "./panels/TranscriptPanel";
import { RenderPanel } from "./panels/RenderPanel";
import { ScriptPanel, type CharacterOption } from "./panels/ScriptPanel";
import { useJobs } from "./use-jobs";

interface Props {
  slug: string;
  state: string;
  hasOriginal: boolean;
  beats: Beats | null;
  transcript: string | null;
  script: Script | null;
  characters: CharacterOption[];
  clips: ClipInfo[];
  cards: ClipCard[];
  scenes: SceneCard[];
  site: ClipSite;
  allText: string;
  timelines: { lang: string; durationSec: number; pieces: number; captions: number; notes: string[] }[];
  renders: RenderInfo[];
  music: { key: string; label: string }[];
}

const LANG: Record<string, string> = { ur: "Urdu", en: "English", mixed: "Urdu and English" };

/** The reel page as a guided flow: analyze, then script (choose, read, approve), then clips, then render. */
export function Flow(p: Props) {
  const router = useRouter();
  const { data, refresh, active } = useJobs(p.slug);
  const [error, setError] = useState("");

  const clipsTotal = p.script?.clips.length ?? 0;
  const clipsReady = p.clips.filter((c) => c.status === "ready").length;
  const cur = currentStep({ hasOriginal: p.hasOriginal, hasBeats: !!p.beats, hasScript: !!p.script, state: p.state, clipsReady, clipsTotal });
  const status = stepStatuses(cur.step);

  const [open, setOpen] = useState<Partial<Record<StepId, boolean>>>({ [cur.step]: true });
  const prev = useRef(cur.step);
  useEffect(() => {
    if (prev.current !== cur.step) { setOpen({ [cur.step]: true }); prev.current = cur.step; }
  }, [cur.step]);
  const toggle = (id: StepId) => setOpen((o) => ({ ...o, [id]: !o[id] }));

  async function run(fn: () => Promise<unknown>) {
    setError("");
    try { await fn(); await refresh(); router.refresh(); } catch (e) { setError(e instanceof Error ? e.message : "something went wrong"); }
  }
  const start = (body: Record<string, unknown>) => run(() => postJson(`/api/reels/${p.slug}/jobs`, body));
  const saved = () => run(async () => undefined);
  const jobs = data?.jobs ?? [];
  const last = (type: string) => jobs.find((j) => j.type === type);
  const speech = p.beats?.beats.filter((b) => b.kind === "speech").length ?? 0;
  const cast = [...new Set(p.script?.lines.map((l) => l.character) ?? [])].join(", ");

  return (
    <>
      <ol className="stepper" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s.id} className={`step-pill step-${status[s.id]}`} aria-current={status[s.id] === "current" ? "step" : undefined}>
            <span className="step-n">{status[s.id] === "done" ? "✓" : i + 1}</span>{s.title}
          </li>
        ))}
      </ol>
      {error && <p className="error" role="alert">{error}</p>}
      {data && !data.worker.online && !data.worker.cloud && (
        <p className="notice" role="alert">The Mac worker is offline, so nothing will run. Start it in a terminal: <code>npm run worker</code>, or let the cloud take jobs in Settings.</p>
      )}

      <div className="flow">
      <div className="flow-main">
      <TranscriptPanel slug={p.slug} running={active("fetch_transcript")} lastJob={last("fetch_transcript")} onFetch={(url) => start({ type: "fetch_transcript", url })} onChanged={saved} />

      <StoryPanel key={p.transcript ? "has-text" : "no-text"} slug={p.slug} characters={p.characters} extracting={active("extract_story")} writing={active("write_story")}
        lastExtract={last("extract_story")} lastWrite={last("write_story")} onStart={start} onChanged={saved} />

      <Stage id="analyze" number={1} title="Analyze the video" hint={STEPS[0].hint} status={status.analyze} open={!!open.analyze} onToggle={() => toggle("analyze")}
        summary={p.beats ? `${p.beats.durationSec.toFixed(1)}s · ${LANG[p.beats.language] ?? p.beats.language} · ${speech} speaking moments` : "Imported reel: analysis was not needed"}>
        <AnalyzePanel hasOriginal={p.hasOriginal} beats={p.beats} transcript={p.transcript} running={active("analyze")} lastJob={last("analyze")} onAnalyze={() => start({ type: "analyze" })} />
        {!p.script && !p.beats && <ManualScript slug={p.slug} startOpen={!p.hasOriginal} onSaved={saved} />}
      </Stage>

      <Stage id="script" number={2} title="Write the script" hint={STEPS[1].hint} status={status.script} open={!!open.script} onToggle={() => toggle("script")}
        summary={p.script ? `${p.script.lines.length} lines · ${cast}` : undefined}>
        <ScriptPanel
          characters={p.characters} script={p.script} beats={p.beats} running={active("write_script")} lastJob={last("write_script")}
          phase={status.script === "done" ? "approved" : (cur.phase ?? "choose")}
          onWrite={(characters) => start({ type: "write_script", characters })}
          onApprove={() => run(() => postJson(`/api/reels/${p.slug}/approve`, {}))}
        />
        {!active("write_script") && <ManualScript key={p.script ? "has-script" : "no-script"} slug={p.slug} onSaved={saved} />}
      </Stage>

      <Stage id="clips" number={3} title="Make the clips" hint={STEPS[2].hint} status={status.clips} open={!!open.clips} onToggle={() => toggle("clips")}
        summary={`${clipsReady} of ${clipsTotal} clips ready`}>
        {p.script && <NarrationPanel slug={p.slug} scriptKey={JSON.stringify(p.script.lines.map((l) => [l.id, l.character, l.text]))} running={active("narrate")} lastJob={last("narrate")} onStart={start} onChanged={saved} />}
        <ClipsPanel slug={p.slug} cards={p.cards} scenes={p.scenes} onChanged={saved} site={p.site} allText={p.allText} clips={p.clips} format={p.script?.format} onUploaded={refresh} />
      </Stage>

      <Stage id="render" number={4} title="Render the video" hint={STEPS[3].hint} status={status.render} open={!!open.render} onToggle={() => toggle("render")}>
        <RenderPanel music={p.music} hasTimeline={p.timelines.length > 0} clipsReady={clipsTotal > 0 && clipsReady >= clipsTotal} timelines={p.timelines} renders={p.renders} format={p.script?.format} isActive={active} onStart={start} />
      </Stage>
      </div>

      <aside className="flow-side" aria-label="Activity">
        <JobsPanel data={data} />
      </aside>
      </div>
    </>
  );
}
