// A single navigation fallback for Chrome's special new-tab focus behavior.
const pendingKey = "bookmark-search.pending-focus";
export function restoreSearchValue() {
  if (!globalThis.location || new URL(location.href).searchParams.get("focus-search") !== "1") return "";
  try {
    const value = sessionStorage.getItem(pendingKey) || "";
    sessionStorage.removeItem(pendingKey);
    return value;
  } catch { return ""; }
}

export function navigateToSearch(value) {
  if (new URL(location.href).searchParams.get("focus-search") === "1") return false;
  // Preserve the query locally; it does not enter the URL or sync storage.
  sessionStorage.setItem(pendingKey, value || "");
  const destination = new URL(chrome.runtime.getURL("newtab.html"));
  destination.searchParams.set("focus-search", "1");
  location.replace(destination.href);
  return true;
}
