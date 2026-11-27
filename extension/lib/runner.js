/*
 * Runs one generation task on the page. All outside access (messages, screenshots, timers) comes in through `env`,
 * so the same code runs in the extension and in tests.
 *
 * env: { doc, loc, sleep(ms), report(status, reason?, withScreenshot?), fetchRef(key) -> File, sendClip(url),
 *        resumeRequested() -> Promise<bool>, cfg: { selectors, dryRun, maxWaitSec } }
 * It never solves a check or signs in. When blocked it reports, then waits for the page to clear or for Resume.
 */
(function (root) {
  const F = root.RSFind;
  const B = root.RSBlocks;
  const BLOCK_WAIT_MS = 30 * 60 * 1000;

  class Stop extends Error {}

  async function runTask(task, env) {
    const { doc, loc, sleep, cfg } = env;
    const sel = cfg.selectors || {};
    let current = "opening";
    const step = async (status) => { current = status; await env.report(status); };

    /** Stop here while the page needs a person, then carry on from the same spot. */
    async function guard() {
      let block = B.detectBlock(doc, loc);
      if (!block) return;
      await env.report(block.kind, block.reason, true);
      const started = Date.now();
      while (block) {
        if (Date.now() - started > BLOCK_WAIT_MS) throw new Stop("Gave up waiting for you after 30 minutes.");
        await sleep(2000);
        block = B.detectBlock(doc, loc);
        // Resume pressed in the app but the page is still blocked: say so again, so it stays in your inbox.
        if (block && (await env.resumeRequested())) await env.report(block.kind, "Still blocked. " + block.reason, true);
      }
      await env.report(current);
    }

    async function until(fn, what, seconds) {
      const end = Date.now() + (seconds || 20) * 1000;
      for (;;) {
        await guard();
        const v = fn();
        if (v) return v;
        if (Date.now() > end) throw new Stop(`Could not find ${what} on the page.`);
        await sleep(500);
      }
    }

    try {
      await step("opening");
      const prompt = await until(() => F.findPrompt(doc, sel.prompt), "the prompt box", 20);

      await step("uploading_refs");
      if (task.references.length) {
        const files = [];
        for (const r of task.references) files.push(await env.fetchRef(r.key));
        const input = sel.fileInput ? doc.querySelector(sel.fileInput) : doc.querySelector("input[type='file']");
        if (!input) throw new Stop("Could not find the picture upload on the page.");
        F.attachFiles(input, files);
        await sleep(1500);
        await guard();
      }

      const s = task.settings;
      const wanted = [
        [s.model, "model"], [s.aspect, "aspect ratio"], [s.resolution, "resolution"], [`${s.durationSec}s`, "length"],
      ];
      const missed = [];
      for (const [label, name] of wanted) {
        const el = F.findByText(doc, label, sel.settings && sel.settings[name]);
        if (el) { F.click(el); await sleep(300); } else missed.push(label);
      }
      if (s.audio) {
        const audio = F.findByText(doc, /^audio( on)?$/, sel.settings && sel.settings.audio);
        const box = audio && (audio.querySelector("input[type='checkbox']") || audio);
        if (box && !box.checked && box.getAttribute("aria-checked") !== "true") F.click(box);
        else if (!audio) missed.push("Audio On");
      }
      if (missed.length) await env.report(current, `Could not set: ${missed.join(", ")}. Check them by hand before it generates.`);

      F.setText(prompt, task.prompt);
      await sleep(300);
      await guard();

      if (cfg.dryRun) {
        await env.report("needs_human", "Dry run: the form is filled in but nothing was submitted.", true);
        return { dryRun: true };
      }

      await step("submitting");
      const before = F.videoUrls(doc, sel.resultVideo);
      const button = await until(() => { const b = F.findGenerate(doc, sel.generate); return b && !F.isDisabled(b) ? b : null; }, "an enabled Generate button", 30);
      F.click(button);

      await step("generating");
      const end = Date.now() + (cfg.maxWaitSec || 600) * 1000;
      let url = null;
      while (!url) {
        await guard();
        url = [...F.videoUrls(doc, sel.resultVideo)].find((u) => !before.has(u)) || null;
        if (url) break;
        const text = F.norm(doc.body.textContent || "");
        if (/generation failed|failed to generate|something went wrong|try again later/.test(text)) throw new Stop("The site reported that the generation failed.");
        if (Date.now() > end) throw new Stop("Timed out waiting for the video.");
        await sleep(2000);
      }

      await step("downloading");
      await env.sendClip(url);
      return { url };
    } catch (e) {
      if (e instanceof Stop) { await env.report("needs_human", e.message, true); return { stopped: e.message }; }
      throw e;
    }
  }

  root.RSRunner = { runTask };
})(globalThis);
