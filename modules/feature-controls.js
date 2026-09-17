// ============================================================================
// feature-controls.js — settings popover for the feature registry
//
// A small ⚙ button next to the column slider opens a popover that lists
// every registered feature. Each row exposes the feature's on/off toggle
// and, if the feature defines clear(), a "重置" button that wipes its
// persisted state.
//
// The popover is a child of .controls (see newtab.html), which is itself
// a sibling of #app. render() replaces #app's children only, so the
// popover survives a bookmark-tree re-render. onChange fires when a
// toggle is flipped or reset is clicked; main.js wires it to re-render
// the bookmark tree so the visual change is immediate.
// ============================================================================

import {
  clearFeatureState,
  isEnabled,
  listFeatures,
  setEnabled,
} from "./features/index.js";

/**
 * Wire up the feature settings popover.
 *
 * @param {object} opts
 * @param {() => void} [opts.onChange] - invoked after a toggle / reset
 *   completes, so the caller can re-render the bookmark tree.
 */
export function setupFeatureControls({ onChange } = {}) {
  const toggleBtn = document.querySelector(".features-toggle");
  const popover = document.querySelector(".features-popover");
  const list = popover?.querySelector(".features-list");
  if (!toggleBtn || !popover || !list) return;

  // Render one row per feature. Rows reference features by id; each row's
  // checkbox is bound to the cached enabled state at mount time.
  list.replaceChildren(...listFeatures().map((f) => renderFeatureRow(f, onChange)));

  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    popover.hidden = !popover.hidden;
  });

  // Click outside the popover closes it. The toggle button's own click
  // is stopPropagation'd above so this listener doesn't double-fire.
  document.addEventListener("click", (e) => {
    if (popover.hidden) return;
    if (popover.contains(e.target)) return;
    popover.hidden = true;
  });

  // Esc closes and returns focus to the toggle button.
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !popover.hidden) {
      popover.hidden = true;
      toggleBtn.focus();
    }
  });
}

function renderFeatureRow(feature, onChange) {
  const row = document.createElement("div");
  row.className = "feature-row";

  // Toggle row: [checkbox] + name + description
  const labelWrap = document.createElement("label");
  labelWrap.className = "feature-label";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = isEnabled(feature.id);
  checkbox.addEventListener("change", async () => {
    try {
      await setEnabled(feature.id, checkbox.checked);
    } catch {
      // Storage write failed — setEnabled rolled the cache back. Reflect
      // that in the UI so the checkbox doesn't lie about reality.
      checkbox.checked = isEnabled(feature.id);
      return;
    }
    if (onChange) onChange();
  });
  labelWrap.appendChild(checkbox);

  const name = document.createElement("span");
  name.className = "feature-name";
  name.textContent = feature.label;
  labelWrap.appendChild(name);

  if (feature.description) {
    const desc = document.createElement("span");
    desc.className = "feature-desc";
    desc.textContent = feature.description;
    labelWrap.appendChild(desc);
  }

  row.appendChild(labelWrap);

  // Reset button, only if the feature exposes a clear() function.
  if (typeof feature.clear === "function") {
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "feature-reset";
    reset.textContent = "重置";
    reset.title = "清除该特性的持久化数据";
    reset.addEventListener("click", async () => {
      if (!confirm(`确定要清除"${feature.label}"的所有数据吗？`)) return;
      try {
        await clearFeatureState(feature.id);
      } catch (err) {
        console.warn(`feature-controls: reset(${feature.id}) failed`, err);
        return;
      }
      if (onChange) onChange();
    });
    row.appendChild(reset);
  }

  return row;
}