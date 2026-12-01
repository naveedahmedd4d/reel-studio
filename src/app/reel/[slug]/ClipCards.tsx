"use client";

import { useRef, useState } from "react";
import type { ClipSite } from "../../../lib/clip-site";
import { settingsForFormat } from "../../../format";
import type { VideoFormat } from "../../../schemas";
import type { ClipCard } from "../../../script/cards";

interface Props { cards: ClipCard[]; site: ClipSite; allText: string; format?: VideoFormat }

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea"); // clipboard API can be blocked: fall back to selecting text
    ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

/** If the browser blocks copying, select the text on the page so Ctrl+C (or Cmd+C) still works. */
function selectOnPage(id?: string): boolean {
  const el = id ? document.getElementById(id) : null;
  if (!el) return false;
  const range = document.createRange();
  range.selectNodeContents(el);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  return true;
}

export function CopyButton({ text, label, className = "btn btn-sm", selectId }: { text: string; label: string; className?: string; selectId?: string }) {
  const [state, setState] = useState<"idle" | "ok" | "fail">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  return (
    <button type="button" className={className} onClick={async () => {
      const ok = await copyText(text);
      setState(ok ? "ok" : "fail");
      if (!ok) selectOnPage(selectId);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setState("idle"), 1800);
    }}>
      {state === "ok" ? "Copied" : state === "fail" ? (selectId ? "Selected: press Ctrl+C" : "Could not copy") : label}
      <span className="sr" role="status">{state === "ok" ? "Copied to clipboard" : ""}</span>
    </button>
  );
}

/** One card per clip: what to paste, which pictures to upload (in order), and what to name the file. */
export function ClipCards({ cards, site, allText, format }: Props) {
  return (
    <section aria-labelledby="prompts-h">
      <h3 id="prompts-h" className="sub">1. Make each clip on the site</h3>
      <div className="recipe">
        <div>
          <h3>Set these on {site.name}</h3>
          <p><a className="btn btn-primary btn-sm" href={site.url} target="_blank" rel="noopener noreferrer">Open {site.name}</a></p>
          {(site.models || site.dailyLimit || site.time) && (
            <ul className="site-facts">
              {site.models && <li>Models: {site.models}</li>}
              {site.dailyLimit && <li>Daily limit: {site.dailyLimit}</li>}
              {site.time && <li>Time: {site.time}</li>}
            </ul>
          )}
          <ul className="checks">
            {settingsForFormat(site.settings, format).map((s) => (
              <li key={s.label}><label><input type="checkbox" /> <span>{s.label}: <strong>{s.value}</strong></span></label></li>
            ))}
          </ul>
        </div>
        <div>
          <h3>Then, for each clip</h3>
          <ol className="how">
            <li>Upload the pictures in the order shown (@image1 first).</li>
            <li>Paste the prompt and press Generate.</li>
            {site.instructions && <li>{site.instructions}</li>}
            <li>Save the video right away: the site deletes its history after 7 days. Any name works; you match each clip to its scene when you upload. Naming it like the card (G1.mp4) matches it automatically.</li>
          </ol>
          <CopyButton text={allText} label="Copy all prompts" />
        </div>
      </div>
      <ol className="cliplist">
        {cards.map((c) => (
          <li key={c.slot} className="clipcard">
            <div className="clip-slot">{c.slot}</div>
            <div className="clip-main">
              <p className="line-who">{c.character} · {c.language === "ur" ? "Urdu" : "English"}</p>
              {c.line.ur && <p className="line-ur" lang="ur" dir="rtl">{c.line.ur}</p>}
              <p className="line-text">{c.line.roman ?? c.line.en}</p>
              {c.line.en && c.line.roman && <p className="line-en">{c.line.en}</p>}
              <pre className="prompt" id={`prompt-${c.slot}`} aria-label={`Prompt for ${c.slot}`}>{c.prompt}</pre>
              <div className="btn-row">
                <CopyButton text={c.prompt} label="Copy prompt" className="btn btn-primary btn-sm" selectId={`prompt-${c.slot}`} />
                <CopyButton text={c.saveAs} label={`Copy file name ${c.saveAs}`} />
                <span className={`chip chip-${c.status}`}>{c.status === "ready" ? "clip ready" : "clip missing"}</span>
              </div>
            </div>
            <ul className="refs" aria-label={`Pictures for ${c.slot}`}>
              {c.references.length === 0 && <li className="refs-none">No picture found for this character.</li>}
              {c.references.map((r) => (
                <li key={r.key} className="ref">
                  <a href={`/api/files/${r.key}`} download={r.fileName} title={`Download ${r.fileName}`}>
                    <img src={`/api/files/${r.key}`} alt={`${r.character} reference`} loading="lazy" />
                  </a>
                  <span><strong>{r.label}</strong> {r.fileName}</span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
