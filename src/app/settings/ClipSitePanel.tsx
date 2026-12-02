"use client";

import { useEffect, useState } from "react";
import { sendJson } from "../../lib/client";
import { siteSteps, type ClipSite } from "../../lib/clip-site";
import { CLIP_SITE_CATALOG, FAMILY_LABEL, type CatalogSite } from "../../lib/clip-sites-catalog";

/** One table cell: unknown figures are dimmed, unverified claims get a warning tag. */
function Cell({ text }: { text: string }) {
  const unverified = /\(?unverified\)?/i.test(text);
  const clean = text.replace(/\s*\(unverified\)/i, "").trim();
  if (/^not stated/i.test(clean)) return <span className="cell-unknown">{clean}</span>;
  return <>{clean}{unverified && <span className="chip chip-unverified">Unverified</span>}</>;
}

/** Settings: pick the website used to make clips by hand. Picking saves it and shows how to use it with this app. */
export function ClipSitePanel() {
  const [site, setSite] = useState<ClipSite | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [family, setFamily] = useState<"all" | CatalogSite["family"]>("all");

  useEffect(() => {
    fetch("/api/settings/clip-site").then((r) => r.json()).then((d: { site: ClipSite }) => setSite(d.site)).catch(() => setError("Could not load the saved site."));
  }, []);

  if (!site) return <section aria-labelledby="site-h"><h2 id="site-h" className="section">Clip site</h2><p className="hint">{error || "Loading…"}</p></section>;

  const pick = async (c: CatalogSite) => {
    setError(""); setBusy(true);
    const settings = site.settings.map((s) => (/^model$/i.test(s.label) ? { ...s, value: c.models } : s));
    try {
      const res = await sendJson<{ site: ClipSite }>("PUT", "/api/settings/clip-site", {
        ...site, name: c.name, url: c.url, models: c.models, dailyLimit: c.dailyLimit, time: c.time, settings, instructions: "",
      });
      setSite(res.site);
    } catch (err) {
      setError(err instanceof Error ? err.message : "failed");
    } finally { setBusy(false); }
  };

  return (
    <section aria-labelledby="site-h">
      <h2 id="site-h" className="section">Clip site</h2>
      <p className="hint">Choose the website where you make each clip by hand. Your choice is saved, and the Clips step of every reel opens it.</p>
      <div className="site-filter" role="group" aria-label="Show sites for">
        {([["all", "All"], ["veo3", "Veo 3"], ["grok", "Grok"], ["seedance", "Seedance"]] as const).map(([id, label]) => (
          <button key={id} type="button" className="site-filter-btn" aria-pressed={family === id} onClick={() => setFamily(id)}>
            {label} <span>{id === "all" ? CLIP_SITE_CATALOG.length : CLIP_SITE_CATALOG.filter((c) => c.family === id).length}</span>
          </button>
        ))}
      </div>
      <div className="site-table-wrap">
        <table className="site-table">
          <caption className="sr">Free clip sites with their models, daily limit and time</caption>
          <thead><tr><th scope="col">Site</th><th scope="col">Models</th><th scope="col">Daily limit</th><th scope="col">Time</th><th scope="col"><span className="sr">Choose</span></th></tr></thead>
          <tbody>
            {CLIP_SITE_CATALOG.filter((c) => family === "all" || c.family === family).map((c) => {
              const chosen = site.url === c.url;
              return (
                <tr key={c.id} className={chosen ? "is-chosen" : undefined}>
                  <th scope="row" data-label="Site">
                    <a href={c.url} target="_blank" rel="noopener noreferrer">{c.name}</a>
                    <span className="tags">
                      <span className={`fam fam-${c.family}`}>{FAMILY_LABEL[c.family]}</span>
                      {c.verified && <span className="fam fam-verified">Verified</span>}
                    </span>
                    {c.note && <small>{c.note}</small>}
                  </th>
                  <td data-label="Models"><Cell text={c.models} /></td>
                  <td data-label="Daily limit"><Cell text={c.dailyLimit} /></td>
                  <td data-label="Time"><Cell text={c.time} /></td>
                  <td className="site-act"><button type="button" className="btn btn-sm" disabled={busy} onClick={() => void pick(c)} aria-pressed={chosen}>{chosen ? "Selected" : "Use this"}</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="site-how" aria-live="polite">
        <h3 className="sub">How to use {site.name} with Reel Studio</h3>
        <p><a className="btn btn-primary btn-sm" href={site.url} target="_blank" rel="noopener noreferrer">Open {site.name}</a></p>
        <ol className="how">
          {siteSteps(site).map((step) => <li key={step}>{step}</li>)}
        </ol>
      </div>
    </section>
  );
}
