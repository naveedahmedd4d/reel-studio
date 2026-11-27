/** Create the secret the Chrome extension uses (EXT_TOKEN in .env.local). Usage: npm run ext:token [-- --show] */
import { randomBytes } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
const show = process.argv.includes("--show");
let token = process.env.EXT_TOKEN;
if (!token) {
  token = randomBytes(24).toString("hex");
  const current = readFileSync(".env.local", "utf8");
  appendFileSync(".env.local", `${current.endsWith("\n") ? "" : "\n"}\n# Secret for the Chrome extension. Paste it into the extension options. Never commit it.\nEXT_TOKEN=${token}\n`);
  console.log("Created EXT_TOKEN in .env.local. Restart the app (npm run dev) so it picks it up.");
} else console.log("EXT_TOKEN already exists in .env.local.");
console.log(show ? `Token: ${token}` : "Run `npm run ext:token -- --show` to print it.");
