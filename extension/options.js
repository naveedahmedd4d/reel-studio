const ids = ["appUrl", "token", "siteUrl", "selectors"];
const $ = (id) => document.getElementById(id);
const say = (t) => { $("msg").textContent = t; };

chrome.storage.local.get([...ids, "dryRun"]).then((c) => {
  $("appUrl").value = c.appUrl || "http://127.0.0.1:3000";
  $("token").value = c.token || ""; $("siteUrl").value = c.siteUrl || ""; $("selectors").value = c.selectors || "{}";
  $("dryRun").checked = !!c.dryRun;
});

async function save() {
  try { JSON.parse($("selectors").value || "{}"); } catch { say("The selectors are not valid JSON."); return false; }
  await chrome.storage.local.set({ appUrl: $("appUrl").value.trim().replace(/\/$/, ""), token: $("token").value.trim(), siteUrl: $("siteUrl").value.trim(), selectors: $("selectors").value, dryRun: $("dryRun").checked });
  return true;
}
$("save").onclick = async () => { if (await save()) say("Saved."); };
$("grant").onclick = async () => {
  if (!(await save())) return;
  try {
    const origin = new URL($("siteUrl").value.trim()).origin;
    const ok = await chrome.permissions.request({ origins: [origin + "/*"] });
    say(ok ? `Access granted for ${origin} only.` : "Access was not granted.");
  } catch { say("Enter the video site address first."); }
};
$("test").onclick = async () => {
  if (!(await save())) return;
  try {
    const res = await fetch($("appUrl").value.trim().replace(/\/$/, "") + "/api/ext/ping", { headers: { Authorization: `Bearer ${$("token").value.trim()}` } });
    const body = await res.json().catch(() => ({}));
    say(res.ok ? "Connected to Reel Studio." : `Not connected: ${body.error || res.status}`);
  } catch { say("Could not reach the app. Is it running (npm run dev)?"); }
};
