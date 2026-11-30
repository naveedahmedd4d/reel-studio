"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { postJson } from "../../../../lib/client";
import type { JobRow } from "../use-jobs";

interface Props {
  slug: string;
  running: boolean;
  lastJob: JobRow | undefined;
  /** Queue the caption fetch for this link. */
  onFetch: (url: string) => void;
  /** Called after the text changed, so the page can refresh. */
  onChanged: () => void;
}

interface Loaded { text: string; source: { kind: string; url?: string; language?: string } | null }

const SOURCE_NOTE: Record<string, string> = { captions: "YouTube captions", whisper: "read from audio", pasted: "pasted text", uploaded: "an uploaded file" };
const MAX_FILE_BYTES = 2_000_000;

/** The story's text: fetched from YouTube captions, pasted, or uploaded, then corrected by hand before anything is written from it. */
export function TranscriptPanel({ slug, running, lastJob, onFetch, onChanged }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const wasRunning = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/reels/${slug}/transcript`);
      const d = (await res.json()) as Loaded & { error?: string };
      if (!res.ok) throw new Error(d.error ?? "could not load the text");
      setData(d);
      setText(d.text);
    } catch (e) {
      setError(e instanceof Error ? e.message : "could not load the text");
    }
  }, [slug]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { // a fetch just finished: show what it saved
    if (wasRunning.current && !running) { void load(); onChanged(); }
    wasRunning.current = running;
  }, [running, load, onChanged]);

  async function save(kind: "pasted" | "uploaded", body: string) {
    setBusy(true);
    setError("");
    try {
      await postJson(`/api/reels/${slug}/transcript`, { text: body, kind });
      await load();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "could not save the text");
    } finally {
      setBusy(false);
    }
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return setError("that file is too big (2 MB at most). Use a text or caption file");
    await save("uploaded", await file.text());
  }

  const dirty = text.trim() !== (data?.text ?? "").trim();
  const failed = lastJob?.type === "fetch_transcript" && lastJob.status === "failed" ? lastJob.error : null;
  return (
    <details className="transcript" open={!data?.text}>
      <summary>Story text{data?.text ? ` · ${data.text.split("\n").length} lines${data.source ? ` · ${SOURCE_NOTE[data.source.kind] ?? data.source.kind}` : ""}` : " (optional)"}</summary>
      <div className="transcript-body">
        <p className="hint">Use this when you want a story based on an existing video. Get its text, fix any mistakes, and the script is written in new words from it.</p>
        <form className="transcript-link" onSubmit={(e) => { e.preventDefault(); onFetch(link.trim()); }}>
          <label className="field">
            <span>YouTube link</span>
            <input type="text" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" disabled={running} />
          </label>
          <button className="btn" type="submit" disabled={running || !link.trim()}>{running ? "Getting captions…" : "Get the captions"}</button>
        </form>
        {running && <p role="status">{(lastJob?.logTail ?? "").trim().split("\n").filter(Boolean).at(-1) ?? "Starting…"}</p>}
        {failed && <p className="error" role="alert">{failed}</p>}
        <label className="field">
          <span>Or paste or upload the text</span>
          <input type="file" accept=".txt,.srt,.vtt,text/plain" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} disabled={busy || running} />
        </label>
        <label className="field">
          <span>Text</span>
          <textarea className="manual-text" value={text} onChange={(e) => setText(e.target.value)} rows={10} spellCheck={false} dir="auto" placeholder="Paste the story text here" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="btn-row">
          <button className="btn btn-primary" onClick={() => void save("pasted", text)} disabled={busy || running || !text.trim() || !dirty}>{busy ? "Saving…" : "Save text"}</button>
        </div>
        <small>Captions from YouTube are often wrong, especially in Urdu. Read and fix them. Only the text is used, never the video or its sound.</small>
      </div>
    </details>
  );
}
