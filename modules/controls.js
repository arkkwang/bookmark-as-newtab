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
  const resetBtn = document.querySelector(".controls .reset-btn");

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

  // Single discrete action — no debounce needed.
  resetBtn.addEventListener("click", () => {
    setAuto(slider, valueEl);
    persistNow(null);
  });

  // Manual is sticky — only auto follows the layout on resize.
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRafId);
    resizeRafId = requestAnimationFrame(() => {
      // Mode may have flipped between the event and the frame.
      if (!isManual()) syncThumbToAuto(slider);
    });
  });

  return {
    applyStored: async () => {
      const n = clamp(slider, await readStored());
      if (n == null) setAuto(slider, valueEl);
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

function setAuto(slider, valueEl) {
  document.documentElement.style.removeProperty("--user-columns");
  valueEl.textContent = "自动";
  syncThumbToAuto(slider);
}

function syncThumb(slider, n) {
  slider.value = String(n);
  slider.style.setProperty("--value", `${pctOf(slider, n)}%`);
}

// Read the resolved layout, not the --columns-auto custom property:
// custom properties keep clamp()/calc()/cqi unresolved at computed-value
// time, so their "value" is still an expression (the v1 failure this fixes).
function syncThumbToAuto(slider) {
  // All .folder-section share the page width — the first is representative.
  const folder = document.querySelector(".folder-section");
  if (!folder) return;
  const tracks = getComputedStyle(folder).gridTemplateColumns;
  const n = tracks === "none" ? 0 : tracks.trim().split(/\s+/).length;
  if (n > 0) syncThumb(slider, n);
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

function pctOf(slider, n) {
  const min = Number(slider.min);
  const max = Number(slider.max);
  return ((n - min) / (max - min)) * 100;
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
