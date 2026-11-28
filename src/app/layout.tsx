import type { Metadata } from "next";
import { AppHeader } from "./AppHeader";
import "./globals.css";

export const metadata: Metadata = { title: "Reel Studio", description: "Find what is viral in Pakistan and remake it with your own characters" };
export const dynamic = "force-dynamic";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppHeader />
        <main>{children}</main>
      </body>
    </html>
  );
}
