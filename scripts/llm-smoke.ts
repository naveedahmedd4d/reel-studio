/** One tiny real call through the Claude CLI backend. Uses a very small amount of your plan quota. */
import { z } from "zod";
import { llm } from "../src/llm";

async function main() {
  const t0 = Date.now();
  const out = await llm({
    task: "write_script",
    prompt: 'Reply with only this JSON and nothing else: {"ok": true}',
    schema: z.object({ ok: z.boolean() }),
  });
  console.log("llm result:", out, `${Date.now() - t0} ms`);
}

main().catch((e) => { console.error(e); process.exit(1); });
