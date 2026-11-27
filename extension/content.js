/* Injected into the video site tab when there is a task. Wires the runner to the extension. */
(function () {
  if (globalThis.__reelStudioReady) return;
  globalThis.__reelStudioReady = true;

  const ask = (msg) => new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, (res) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      if (res && res.error) return reject(new Error(res.error));
      resolve(res);
    });
  });

  chrome.runtime.onMessage.addListener((msg, _sender, send) => {
    if (msg.type !== "run-task") return;
    const task = msg.task;
    const env = {
      doc: document, loc: location,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      report: (status, reason, shot) => ask({ type: "report", taskId: task.id, status, reason, shot: !!shot }),
      fetchRef: async (key) => {
        const { dataUrl } = await ask({ type: "fetch-ref", key });
        const blob = await (await fetch(dataUrl)).blob();
        return new File([blob], key.split("/").pop(), { type: blob.type });
      },
      sendClip: (url) => ask({ type: "send-clip", taskId: task.id, url }),
      resumeRequested: async () => (await ask({ type: "poll", taskId: task.id })).status === "opening",
      cfg: msg.cfg,
    };
    globalThis.RSRunner.runTask(task, env)
      .then((r) => send({ ok: true, ...r }))
      .catch((e) => ask({ type: "report", taskId: task.id, status: "needs_human", reason: `Unexpected error: ${e.message}`, shot: true }).finally(() => send({ ok: false })))
      .finally(() => ask({ type: "finished" }).catch(() => {}));
    return true;
  });
})();
