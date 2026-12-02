import Link from "next/link";
import { isLoggedIn } from "../auth/page";

/** Public landing page: the only app page that does not require a login. */
export const dynamic = "force-dynamic";

const STEPS = [
  ["Discover", "A daily list of what is going viral in Pakistan on YouTube, TikTok and Instagram, ranked by views per hour, so a fresh climber beats an old giant."],
  ["Blueprint", "Pick one and the app reads only its timing: when people speak, how long each beat runs. The original video stays private in your own file store."],
  ["Script", "An original script for your own characters, in Urdu, Roman Urdu or English. You read it, change it and approve it before anything is made."],
  ["Clips", "A copy-ready prompt for every clip, with the right pictures in the right order. Make them in your video tool and drop the files in."],
  ["Build", "The clips are lined up on the original's beats, captioned, balanced for loudness and rendered as a 9:16 reel."],
] as const;

export default async function Landing() {
  const loggedIn = await isLoggedIn();
  const cta = loggedIn ? { href: "/reels", label: "Open the app" } : { href: "/login", label: "Log in" };
  return (
    <>
      <section className="hero" aria-labelledby="hero-h">
        <p className="eyebrow">Reel Studio · made for Pakistani creators</p>
        <h1 id="hero-h" className="hero-title">Find what is viral.<br />Remake it with <em>your</em> characters.</h1>
        <p className="hero-lede">
          Reel Studio finds the reels and videos Pakistan is watching right now, turns the best one into a blueprint,
          and walks you from script to a finished vertical reel, all in your own style.
        </p>
        <div className="btn-row">
          <Link href={cta.href} className="btn btn-primary">{cta.label}</Link>
          <a href="#how" className="btn">How it works</a>
        </div>
      </section>

      <section id="how" aria-labelledby="how-h">
        <h2 id="how-h" className="section">How it works</h2>
        <ol className="steps">
          {STEPS.map(([name, text], i) => (
            <li key={name} className="step-row" style={{ ["--i" as string]: i }}>
              <span className="reel-no" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
              <span>
                <strong className="step-name">{name}</strong>
                <span className="step-text">{text}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="landing-note" aria-labelledby="own-h">
        <h2 id="own-h" className="section">Yours, on your own accounts</h2>
        <p>
          The app is protected by a password you choose. Videos, clips and renders stay in your own private file store, and the work runs on
          your own accounts. The only outside services are the ones you switch on: your Claude gateway for writing, YouTube&rsquo;s official API
          for trending lists, and Apify for the daily TikTok and Instagram lists.
        </p>
        <div className="btn-row">
          <Link href={cta.href} className="btn btn-primary">{cta.label}</Link>
        </div>
      </section>
    </>
  );
}
