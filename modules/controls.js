// ============================================================================
// controls.js — column count slider
//
// style.css :root is the single source of truth: it holds the slider's
// min/max/step AND the grid's auto-column formula. Mode = presence of
// --user-columns on :root — set → manual, removed → auto (the grid's own
// var(--user-columns, --columns-auto) fallback switches in CSS, so JS never
// re-renders). chrome.storage.local is pure persistence: key present =
// manual mode. Everything else is derived from DOM / grid / storage — never
// mirrored in module variables.
//
// Quiet-control model (see docs/decisions/2026-09-06-quiet-column-controls.md):
// no reset button, no "自动" badge. The value slot always shows a number and
// IS the reset control — dragging the slider goes manual (number = the chosen
// count), clicking the number goes back to auto (number = the count the grid
// computes right now, thumb jumps to match). The track carries no fill; the
// thumb dot alone shows position.
//
// setupControls() is synchronous and returns applyStored(), which main.js
// calls AFTER render() — the thumb is positioned against the rendered grid.
// ============================================================================

const STORAGE_KEY = "manualColumnCount";

// Trailing debounce for drags; `change` (release) writes through so a
// bookmark click right after releasing can't outrun the pending write.
const PERSIST_DELAY = 200;

let persistTimer = null;
let resizeRafId = 0;

export function setupControls() {
  // The .controls shell is static markup in newtab.html — always present.
  const slider = document.querySelector(".controls .slider");
  const valueEl = document.querySelector(".controls .slider-value");

  applyBoundsFromCSS(slider);

  slider.addEventListener("input", () => {
    const n = clamp(slider, slider.valueAsNumber);
    if (n == null) return;
    setManual(slider, valueEl, n);
    persist(n);
  });

  slider.addEventListener("change", () => {
    const n = clamp(slider, slider.valueAsNumber);
    if (n == null) return;
    persistNow(n);
  });

  // Single discrete action — no debounce needed. Clicking the number is the
  // one "back to auto" gesture (it replaced the reset button). In auto it
  // just re-syncs to the current layout — a harmless no-op.
  valueEl.addEventListener("click", () => {
    applyAuto(slider, valueEl);
    persistNow(null);
  });

  // Manual is sticky — only auto follows the layout on resize.
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRafId);
    resizeRafId = requestAnimationFrame(() => {
      // Mode may have flipped between the event and the frame.
      if (!isManual()) syncAutoUI(slider, valueEl);
    });
  });

  return {
    applyStored: async () => {
      const n = clamp(slider, await readStored());
      if (n == null) applyAuto(slider, valueEl);
      else setManual(slider, valueEl, n);
    },
  };
}

function applyBoundsFromCSS(slider) {
  const root = getComputedStyle(document.documentElement);
  slider.min = root.getPropertyValue("--columns-min").trim() || "1";
  slider.max = root.getPropertyValue("--columns-max").trim() || "14";
  slider.step = root.getPropertyValue("--columns-step").trim() || "1";
}

function setManual(slider, valueEl, n) {
  document.documentElement.style.setProperty("--user-columns", String(n));
  valueEl.textContent = String(n);
  syncThumb(slider, n);
}

function applyAuto(slider, valueEl) {
  document.documentElement.style.removeProperty("--user-columns");
  syncAutoUI(slider, valueEl);
}

// Refresh the auto reading: the value slot always shows a number, so in auto
// mode it displays the live auto-computed count — same source as the thumb.
function syncAutoUI(slider, valueEl) {
  const n = autoColumns();
  if (n == null) return;
  valueEl.textContent = String(n);
  syncThumb(slider, n);
}

// Read the resolved layout, not the --columns-auto custom property:
// custom properties keep clamp()/calc()/cqi unresolved at computed-value
// time, so their "value" is still an expression (the v1 failure this fixes).
function autoColumns() {
  // All .folder-section share the page width — the first is representative.
  const folder = document.querySelector(".folder-section");
  if (!folder) return null;
  const tracks = getComputedStyle(folder).gridTemplateColumns;
  const n = tracks === "none" ? 0 : tracks.trim().split(/\s+/).length;
  return n > 0 ? n : null;
}

// The thumb dot is the only position cue — the track has no value fill, so
// there is no --value to paint.
function syncThumb(slider, n) {
  slider.value = String(n);
}

// Presence of --user-columns IS the mode — derived, never mirrored.
function isManual() {
  return (
    document.documentElement.style.getPropertyValue("--user-columns") !== ""
  );
}

function clamp(slider, n) {
  if (!Number.isFinite(n)) return null;
  const min = Number(slider.min);
  const max = Number(slider.max);
  if (n < min) return min;
  if (n > max) return max;
  // Snap to the slider's step so a stored value from an older config can't
  // land between steps.
  const step = Number(slider.step) || 1;
  return Math.round((n - min) / step) * step + min;
}

function persist(n) {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => persistNow(n), PERSIST_DELAY);
}

function persistNow(n) {
  clearTimeout(persistTimer);
  if (n == null) chrome.storage.local.remove(STORAGE_KEY);
  else chrome.storage.local.set({ [STORAGE_KEY]: n });
}

async function readStored() {
  const obj = await chrome.storage.local.get(STORAGE_KEY);
  return obj[STORAGE_KEY] ?? null;
}
