// Shared local settings. Storage is authoritative; no per-page write-through cache.
export async function get(key) {
  return (await chrome.storage.local.get(key))[key];
}

export function set(key, value) {
  return chrome.storage.local.set({ [key]: value });
}

export async function remove(keys) {
  if (keys.length) await chrome.storage.local.remove(keys);
}

export async function keys(prefix) {
  const storage = chrome.storage.local;
  // Chrome 130+ can list keys without loading unrelated values like click history.
  const names = storage.getKeys ? await storage.getKeys() : Object.keys(await storage.get(null));
  return names.filter((name) => name.startsWith(prefix));
}

// One callback per matching storage event, including writes from this page.
// A deleted key has no newValue. Subscribers must not echo changes back to storage.
export function subscribe(prefix, callback) {
  const listener = (changes, area) => {
    if (area !== "local") return;
    const matching = Object.entries(changes).filter(([key]) => key.startsWith(prefix));
    if (matching.length) callback(matching);
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
