import type { Metadata } from "next";
import { AppHeader } from "./AppHeader";
import "./globals.css";

export const metadata: Metadata = { title: "Reel Studio", description: "Find what is viral in Pakistan and remake it with your own characters" };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">Skip to content</a>
        <AppHeader />
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
