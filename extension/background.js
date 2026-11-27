/* Reel Studio helper: asks the app for a task, runs it on the video site you chose, and reports back.
 * It talks only to your own app (127.0.0.1) and to the one site you granted. It never reads or stores a password. */
const DEFAULTS = { appUrl: "http://127.0.0.1:3000", token: "", siteUrl: "", enabled: false, dryRun: false, selectors: "{}", maxWaitSec: 600 };
const LIBS = ["lib/find.js", "lib/blocks.js", "lib/runner.js", "content.js"];
let ticking = false;

const getCfg = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) });
const setLast = (text) => chrome.storage.local.set({ last: { text, at: Date.now() } });

async function api(cfg, path, init = {}) {
  const res = await fetch(cfg.appUrl + path, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${cfg.token}` } });
  const body = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (!res.ok) throw new Error(body?.error || `app answered ${res.status}`);
  return body;
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const cfg = await getCfg();
    if (!cfg.enabled || !cfg.token || !cfg.siteUrl) return;
    const { task, reason } = await api(cfg, "/api/ext/next");
    if (!task) { await setLast(reason === "daily_cap" ? "Daily limit reached. Nothing more today." : "Waiting for tasks."); return; }
    await setLast(`Working on ${task.reelSlug} ${task.slot}`);
    await start(cfg, task);
  } catch (e) {
    await setLast(`Error: ${e.message}`);
  } finally { ticking = false; }
}

async function start(cfg, task) {
  const origin = new URL(cfg.siteUrl).origin;
  if (!(await chrome.permissions.contains({ origins: [origin + "/*"] }))) {
    await api(cfg, `/api/ext/tasks/${task.id}/status`, { method: "POST", body: JSON.stringify({ status: "needs_human", reason: "The extension has no permission for the site yet. Open its options and press Grant access." }) });
    return;
  }
  let [tab] = await chrome.tabs.query({ url: origin + "/*" });
  if (!tab) {
    tab = await chrome.tabs.create({ url: cfg.siteUrl, active: false });
    await new Promise((resolve) => {
      const done = (id, info) => { if (id === tab.id && info.status === "complete") { chrome.tabs.onUpdated.removeListener(done); resolve(); } };
      chrome.tabs.onUpdated.addListener(done);
      setTimeout(resolve, 30000);
    });
  }
  let selectors = {};
  try { selectors = JSON.parse(cfg.selectors || "{}"); } catch { /* bad JSON in options: use the defaults */ }
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: LIBS });
  // The page script reports back by messages (so this worker may sleep and wake in between).
  chrome.tabs.sendMessage(tab.id, { type: "run-task", task, cfg: { selectors, dryRun: cfg.dryRun, maxWaitSec: cfg.maxWaitSec } }).catch(() => {});
}

const BLOCKED = new Set(["needs_captcha", "needs_login", "needs_human", "out_of_credits"]);

async function onReport(cfg, msg, sender) {
  const body = { status: msg.status, reason: msg.reason };
  if (BLOCKED.has(msg.status) && msg.shot && sender.tab) {
    try {
      await chrome.tabs.update(sender.tab.id, { active: true });
      await chrome.windows.update(sender.tab.windowId, { focused: true });
      body.screenshot = await chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: "png" });
    } catch { /* a screenshot is nice to have, not required */ }
    chrome.notifications.create({ type: "basic", iconUrl: "icon128.png", title: "Reel Studio needs you", message: msg.reason || "Check the tab." });
  }
  await api(cfg, `/api/ext/tasks/${msg.taskId}/status`, { method: "POST", body: JSON.stringify(body) });
  await setLast(`${msg.status}${msg.reason ? ": " + msg.reason : ""}`);
}

async function onMessage(msg, sender) {
  const cfg = await getCfg();
  if (msg.type === "report") return onReport(cfg, msg, sender), { ok: true };
  if (msg.type === "fetch-ref") {
    const res = await fetch(`${cfg.appUrl}/api/ext/file?key=${encodeURIComponent(msg.key)}`, { headers: { Authorization: `Bearer ${cfg.token}` } });
    if (!res.ok) throw new Error(`picture ${msg.key} not found`);
    const blob = await res.blob();
    const dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
    return { dataUrl };
  }
  if (msg.type === "send-clip") {
    const video = await fetch(msg.url, { credentials: "include" }); // uses your session on the site
    if (!video.ok) throw new Error(`could not download the clip (${video.status})`);
    const blob = await video.blob();
    await api(cfg, `/api/ext/tasks/${msg.taskId}/clip`, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: blob });
    return { ok: true };
  }
  if (msg.type === "poll") {
    const { status } = await api(cfg, `/api/ext/tasks/${msg.taskId}`);
    return { status };
  }
  if (msg.type === "finished") { setTimeout(tick, 3000); return { ok: true }; }
  if (msg.type === "run-now") { tick(); return { ok: true }; }
}

chrome.runtime.onMessage.addListener((msg, sender, send) => {
  onMessage(msg, sender).then(send, (e) => send({ error: String(e.message || e) }));
  return true;
});
chrome.alarms.create("tick", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => a.name === "tick" && tick());
chrome.runtime.onStartup.addListener(tick);
chrome.runtime.onInstalled.addListener(tick);
