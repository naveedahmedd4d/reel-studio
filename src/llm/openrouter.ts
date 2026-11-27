import type { Backend, CompleteRequest } from "./index";

const URL = "https://openrouter.ai/api/v1/chat/completions";

/**
 * Optional. Needs OPENROUTER_API_KEY and OPENROUTER_MODEL (pick a model from OpenRouter's current list;
 * free models change). Text only for now. Free endpoints may log prompts, so send nothing private.
 */
export const openrouter: Backend = {
  name: "openrouter",
  available: () => !!process.env.OPENROUTER_API_KEY && !!process.env.OPENROUTER_MODEL && !(process.env.OPENROUTER_API_KEY ?? "").includes(" "),
  async complete(req: CompleteRequest): Promise<string> {
    const res = await fetch(URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL,
        messages: [...(req.system ? [{ role: "system", content: req.system }] : []), { role: "user", content: req.prompt }],
      }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`openrouter ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content;
    if (!text) throw new Error("openrouter returned no content");
    return text;
  },
};
