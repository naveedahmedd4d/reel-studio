const $ = (id) => document.getElementById(id);
async function show() {
  const c = await chrome.storage.local.get(["enabled", "last", "token", "siteUrl"]);
  $("enabled").checked = !!c.enabled;
  $("last").textContent = !c.token || !c.siteUrl ? "Open Options to finish setup." : c.last ? `${c.last.text} (${new Date(c.last.at).toLocaleTimeString()})` : "Nothing yet.";
}
$("enabled").onchange = async (e) => { await chrome.storage.local.set({ enabled: e.target.checked }); if (e.target.checked) chrome.runtime.sendMessage({ type: "run-now" }); show(); };
$("run").onclick = () => { chrome.runtime.sendMessage({ type: "run-now" }); setTimeout(show, 1500); };
$("opts").onclick = () => chrome.runtime.openOptionsPage();
chrome.storage.onChanged.addListener(show);
show();
