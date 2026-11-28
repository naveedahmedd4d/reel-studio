import { redirect } from "next/navigation";
import { isLoggedIn } from "../../auth/page";
import { safeNext } from "../../auth/session";
import { getAuth } from "../../auth/store";
import { getDb } from "../../db/client";
import { LoginForm } from "./LoginForm";

export const metadata = { title: "Log in · Reel Studio" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  if (await isLoggedIn()) redirect(next);
  const hasPassword = !!(await getAuth(getDb().db));
  return (
    <section className="login" aria-labelledby="login-h">
      <p className="eyebrow">{hasPassword ? "Welcome back" : "First time here"}</p>
      <h1 id="login-h" className="title">{hasPassword ? "Log in" : "Create your password"}</h1>
      <p className="lede">
        {hasPassword
          ? "Enter your password to open Reel Studio."
          : "Choose a password for this app. You will use it every time you log in. It is stored only as a salted hash, never as the password itself."}
      </p>
      <LoginForm mode={hasPassword ? "login" : "setup"} next={next} />
    </section>
  );
}
