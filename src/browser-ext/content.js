// On music.youtube.com: when you visit and a sync is due, read your lists from this (signed-in) tab and pass them on.
(async () => {
  const { due } = await chrome.runtime.sendMessage({ type: "visit" }).catch(() => ({}));
  if (!due) return;
  await new Promise((r) => setTimeout(r, 4000)); // let the page settle first
  const lists = await AsenaRead.lists(location.origin).catch(() => null);
  if (lists && (lists.h.length || lists.l.length)) chrome.runtime.sendMessage({ type: "lists", lists });
})();
