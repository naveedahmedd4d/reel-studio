const HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be"]);
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The one canonical link (`https://www.youtube.com/watch?v=ID`) for a single YouTube video, or null for anything else:
 * other sites, other schemes, playlists, channels, or a link with credentials in it. Only this form is ever given to yt-dlp.
 */
export function normalizeYoutubeUrl(input: string): string | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || !HOSTS.has(u.hostname.toLowerCase())) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  if (u.hostname.toLowerCase() === "youtu.be") id = parts[0] ?? null;
  else if (parts[0] === "watch") id = u.searchParams.get("v");
  else if (["shorts", "live", "embed"].includes(parts[0] ?? "")) id = parts[1] ?? null;
  return id && VIDEO_ID.test(id) ? `https://www.youtube.com/watch?v=${id}` : null;
}
