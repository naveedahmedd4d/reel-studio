import Link from "next/link";
import { isLoggedIn } from "../auth/page";
import { workerOnline } from "../lib/data";
import { LogoutButton } from "./LogoutButton";
import { NavLinks } from "./NavLinks";

function workerLabel(w: { online: boolean; cloud: boolean; mode: string } | null): string {
  if (!w) return "";
  if (w.mode === "auto") return w.online ? "Mac worker running" : "Cloud worker";
  if (w.mode === "cloud") return "Cloud worker";
  return `Mac worker ${w.online ? "running" : "offline"}`;
}

/** The top bar: the full app navigation when logged in, just the brand and a Log in link otherwise. */
export async function AppHeader() {
  const loggedIn = await isLoggedIn();
  const worker = loggedIn ? await workerOnline().catch(() => ({ online: false, lastSeen: null, cloud: false, mode: "local" as const })) : null;
  return (
    <header className="bar">
      <Link href="/" className="brand" aria-label="Reel Studio home">
        <span className="brand-mark" aria-hidden="true" />
        Reel Studio
      </Link>
      {loggedIn ? (
        <>
          <NavLinks />
          <p className="bar-right">
            <span className={`worker ${worker?.online || worker?.cloud ? "worker-on" : "worker-off"}`} role="status">
              <span className="dot" aria-hidden="true" />
              {workerLabel(worker)}
            </span>
            <LogoutButton />
          </p>
        </>
      ) : (
        <nav className="nav" aria-label="Main"><Link href="/login" className="nav-new">Log in</Link></nav>
      )}
    </header>
  );
}
