// ============================================================================
// usage-tracker.js — local click history (storage layer for click-driven
// features, currently used by features/frequent-sort.js)
//
// Why we count ourselves
// ----------------------
// ADR 2026-09-04 forbids writing chrome.bookmarks, and we want to avoid
// chrome.history (it would introduce a permission prompt). Click-driven
// features learn what is "frequent" by counting clicks here — no
// chrome.history permission, no external API. Address-bar visits are
// missed, but the access pattern these features optimise for ("find a
// bookmark I click a lot from this new tab page") is fully covered.
//
// Data shape (stored under STORAGE_KEY):
//   {
//     v: 1,
//     records: [
//       { url: "https://github.com/", ts: 1700000000000 },
//       ...
//     ]
//   }
//
// Each click appends one record (URL canonicalized on write — see
// modules/url.js canonicalize()). Aggregation (per URL count, in-window)
// is computed at read time. Records older than WINDOW_MS are dropped
// during read AND during write so the on-disk array never grows beyond
// RING_CAP.
//
// Boundaries (defaults — see constants):
//   WINDOW_MS : only clicks within the last 7 days count
//   RING_CAP  : at most 200 most recent click records kept on disk
//
// All times in epoch ms. Storage is chrome.storage.local — already in
// manifest.json's permissions.
// ============================================================================

import { canonicalize } from "./url.js";

const STORAGE_KEY = "clickHistory";
const SCHEMA_VERSION = 1;

const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;   // 7 days
const RING_CAP = 200;                         // hard cap on stored records

/**
 * Read persisted click records and return a Map<canonicalUrl, count>
 * for clicks within the WINDOW_MS window. The caller filters by its
 * own threshold (this layer doesn't know feature thresholds).
 *
 * Returns an empty Map if storage is empty / corrupt.
 */
export async function getClickCountsInWindow() {
  const store = await readStore();
  const cutoff = Date.now() - WINDOW_MS;
  const counts = new Map();

  for (const rec of store.records) {
    if (!rec || typeof rec.url !== "string" || typeof rec.ts !== "number") continue;
    if (rec.ts < cutoff) continue;
    counts.set(rec.url, (counts.get(rec.url) ?? 0) + 1);
  }

  return counts;
}

/**
 * Record a click on `rawUrl`. Returns immediately — persistence is async
 * but we don't await it in the click handler (a write that loses is
 * cheaper than a click that lags).
 *
 * Writes are coalesced: rapid clicks queue up behind a single in-flight
 * write. The on-disk array is capped at RING_CAP after each write so a
 * burst of clicks cannot blow out storage.
 *
 * `rawUrl` is canonicalized before queuing so github.com and github.com/
 * share one bucket. Non-http(s) URLs are dropped (chrome:// etc. are
 * routed by links.js but are not user "frequent sites" — counting them
 * would let internal pages steal slots from real bookmarks).
 */
export function recordClick(rawUrl) {
  const url = canonicalize(rawUrl);
  if (!url) return;
  pending.push(url);
  scheduleWrite();
}

/**
 * Wipe all stored click history. Used by the feature settings UI when
 * the user clicks a feature's "reset" button.
 */
export async function clearClickHistory() {
  pending.length = 0;
  await writeStore({ v: SCHEMA_VERSION, records: [] });
}

const pending = [];
let writeInFlight = null;
let writeScheduled = false;

function scheduleWrite() {
  if (writeInFlight) {
    writeScheduled = true;
    return;
  }
  writeInFlight = flushPending().finally(() => {
    writeInFlight = null;
    if (writeScheduled) {
      writeScheduled = false;
      scheduleWrite();
    }
  });
}

async function flushPending() {
  if (pending.length === 0) return;
  const clicks = pending.splice(0, pending.length);
  const store = await readStore();
  const now = Date.now();
  for (const url of clicks) {
    store.records.push({ url, ts: now });
  }
  // Cap on-disk records: keep the most recent RING_CAP.
  if (store.records.length > RING_CAP) {
    store.records.splice(0, store.records.length - RING_CAP);
  }
  await writeStore(store);
}

async function readStore() {
  try {
    const obj = await chrome.storage.local.get(STORAGE_KEY);
    const raw = obj[STORAGE_KEY];
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.records)) {
      return { v: SCHEMA_VERSION, records: [] };
    }
    if (raw.v !== SCHEMA_VERSION) {
      // Unknown version — discard. Future migration hook goes here.
      return { v: SCHEMA_VERSION, records: [] };
    }
    return raw;
  } catch (err) {
    // Storage unreadable — treat as empty so the page still renders.
    console.warn("usage-tracker: read failed", err);
    return { v: SCHEMA_VERSION, records: [] };
  }
}

async function writeStore(store) {
  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: store });
  } catch (err) {
    // Storage quota exceeded or other write failure — drop oldest records
    // and try once more with a smaller array so the page still works.
    console.warn("usage-tracker: write failed, retrying with smaller array", err);
    if (store.records.length > 50) {
      store.records.splice(0, store.records.length - 50);
      try { await chrome.storage.local.set({ [STORAGE_KEY]: store }); }
      catch (err2) { console.warn("usage-tracker: retry also failed", err2); }
    }
  }
}