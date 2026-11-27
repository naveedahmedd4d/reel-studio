import type { Metadata } from "next";
import Link from "next/link";
import { workerOnline } from "../lib/data";
import { BLOCKED, listTasks } from "../gen/store";
import "./globals.css";

export const metadata: Metadata = { title: "Reel Studio", description: "Remake trending reels with your own characters" };
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const worker = await workerOnline().catch(() => ({ online: false, lastSeen: null }));
  const waiting = (await listTasks({ statuses: BLOCKED }).catch(() => [])).length;
  return (
    <html lang="en">
      <body>
        <header className="bar">
          <Link href="/" className="brand" aria-label="Reel Studio home">
            <span className="brand-mark" aria-hidden="true" />
            Reel Studio
          </Link>
          <nav className="nav" aria-label="Main"><Link href="/discover">Discover</Link><Link href="/">Reels</Link><Link href="/inbox">Needs you{waiting > 0 && <span className="badge" aria-label={`${waiting} waiting`}>{waiting}</span>}</Link><Link href="/new" className="nav-new">+ New reel</Link></nav>
          <p className={`worker ${worker.online ? "worker-on" : "worker-off"}`} role="status">
            <span className="dot" aria-hidden="true" />
            Worker {worker.online ? "online" : "offline"}
          </p>
        </header>
        <main>{children}</main>
      </body>
    </html>
  );
}
