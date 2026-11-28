/**
 * Set or reset the app's password from the terminal (for when you forgot it, or want to avoid the browser).
 * It asks for the new password twice, without showing it, replaces the old one, and logs every browser out.
 *   npm run auth:password
 * The password is never taken from arguments or environment variables, so it does not end up in shell history.
 */
import { createInterface } from "node:readline";
import { connect } from "../src/db/client";
import { passwordProblem } from "../src/auth/password";
import { replacePassword } from "../src/auth/store";

function ask(question: string): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    const out = process.stdout as unknown as { write: (s: string) => boolean };
    const original = out.write.bind(process.stdout);
    let muted = false;
    out.write = ((s: string) => (muted ? true : original(s))) as typeof out.write;
    rl.question(question, (answer) => { muted = false; out.write = original as typeof out.write; original("\n"); rl.close(); resolve(answer); });
    muted = true;
  });
}

const first = await ask("New password: ");
const problem = passwordProblem(first);
if (problem) { console.error(problem); process.exit(1); }
if (first !== (await ask("Again: "))) { console.error("The two passwords are not the same. Nothing was changed."); process.exit(1); }

const { db, pool } = connect();
try {
  await replacePassword(db, first);
  console.log("Password set. Every browser is logged out; log in again with the new password.");
} finally { await pool.end(); }
