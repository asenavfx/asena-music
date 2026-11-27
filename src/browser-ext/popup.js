const msg = document.getElementById("msg"), btn = document.getElementById("sync");
const show = (st) => {
  if (!st) return;
  const ago = Math.round((Date.now() - st.at) / 60000);
  msg.textContent = st.msg + (st.ok ? ` · ${ago < 1 ? "just now" : ago < 60 ? ago + " min ago" : Math.round(ago / 60) + " h ago"}` : "");
  msg.className = st.ok ? "ok" : "";
};
chrome.storage.local.get("status").then((x) => show(x.status));
btn.onclick = async () => {
  btn.disabled = true; btn.textContent = "Syncing…";
  const x = await chrome.runtime.sendMessage({ type: "syncNow" });
  show(x && x.status); btn.disabled = false; btn.textContent = "Sync now";
};
