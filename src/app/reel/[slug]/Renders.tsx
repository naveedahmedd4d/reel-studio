export interface RenderInfo { key: string; kind: string; lang: string | null }

/** Latest video per kind, with a player and a download link. */
export function Renders({ renders }: { renders: RenderInfo[] }) {
  if (renders.length === 0) return <p className="empty">Nothing rendered yet.</p>;
  return (
    <div className="players">
      {renders.map((r) => (
        <figure key={r.key} className="player">
          <video controls preload="metadata" src={`/api/files/${r.key}`} playsInline />
          <figcaption>
            <strong>{r.kind === "final" ? "Final" : "Preview"}{r.lang ? ` · ${r.lang.toUpperCase()}` : ""}</strong>
            <a href={`/api/files/${r.key}`} download>Download</a>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
