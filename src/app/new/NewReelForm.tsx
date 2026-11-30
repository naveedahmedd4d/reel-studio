"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson, uploadFile } from "../../lib/client";

export function NewReelForm() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [language, setLanguage] = useState("ur");
  const [file, setFile] = useState<File | null>(null);
  const [noVideo, setNoVideo] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const busy = progress !== null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file && !noVideo) return;
    setError("");
    setProgress(0);
    try {
      const { slug } = await postJson<{ slug: string }>("/api/reels", { title, language });
      if (noVideo || !file) { router.push(`/reel/${slug}`); return; }
      await uploadFile(`/api/reels/${slug}/original?name=${encodeURIComponent(file.name)}`, file, setProgress);
      await postJson(`/api/reels/${slug}/jobs`, { type: "analyze" });
      router.push(`/reel/${slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "something went wrong");
      setProgress(null);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} placeholder="Office drama, round two" disabled={busy} />
      </label>
      <label className="field">
        <span>Language of the reel</span>
        <select value={language} onChange={(e) => setLanguage(e.target.value)} disabled={busy}>
          <option value="ur">Urdu</option>
          <option value="en">English</option>
          <option value="mixed">Both</option>
        </select>
        <small>Analyze will detect the real language and correct this.</small>
      </label>
      <label className="field">
        <span>Original video</span>
        <input type="file" accept="video/*" required={!noVideo} onChange={(e) => setFile(e.target.files?.[0] ?? null)} disabled={busy || noVideo} />
        <small>Kept on this Mac. Only its timing is used, never its words or sound.</small>
      </label>
      <label className="check">
        <input type="checkbox" checked={noVideo} onChange={(e) => setNoVideo(e.target.checked)} disabled={busy} />
        <span>I have no video. I will write the script myself.</span>
      </label>
      {busy && (
        <div className="progress" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn btn-primary" type="submit" disabled={busy || (!file && !noVideo)}>{busy ? `Uploading ${Math.round(progress * 100)}%` : noVideo ? "Create reel and write the script" : "Create reel and analyze"}</button>
    </form>
  );
}
