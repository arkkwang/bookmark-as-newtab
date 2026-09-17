// feature-controls.js — settings popover for the feature registry.
//
// ⚙ button (next to .slider-value) opens a popover that lists every
// registered feature with a checkbox + a 重置 button when the feature
// exposes clear(). Toggling a feature fires onChange so main.js can
// re-render the tree.

import { features } from "./features/index.js";

export function setupFeatureControls({ onChange } = {}) {
  const toggleBtn = document.querySelector(".features-toggle");
  const popover = document.querySelector(".features-popover");
  const list = popover?.querySelector(".features-list");
  if (!toggleBtn || !popover || !list) return;

  list.replaceChildren(...features.listFeatures().map((f) => renderFeatureRow(f, onChange)));

  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    popover.hidden = !popover.hidden;
  });

  document.addEventListener("click", (e) => {
    if (popover.hidden) return;
    if (popover.contains(e.target)) return;
    popover.hidden = true;
  });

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

  const labelWrap = document.createElement("label");
  labelWrap.className = "feature-label";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = features.isEnabled(feature.id);
  checkbox.addEventListener("change", async () => {
    try {
      const needsRender = await features.setEnabled(feature.id, checkbox.checked);
      checkbox.checked = features.isEnabled(feature.id);
      if (needsRender) await onChange?.();
    } catch {
      checkbox.checked = features.isEnabled(feature.id);
      return;
    }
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

  if (typeof feature.clear === "function") {
    const reset = document.createElement("button");
    reset.type = "button";
    reset.className = "feature-reset";
    reset.textContent = "重置";
    reset.title = "清除该特性的持久化数据";
    reset.addEventListener("click", async () => {
      if (!confirm(`确定要清除"${feature.label}"的所有数据吗？`)) return;
      try {
        const needsRender = await features.clearFeatureState(feature.id);
        if (needsRender) await onChange?.();
      } catch (err) {
        console.warn(`feature-controls: reset(${feature.id}) failed`, err);
        return;
      }
    });
    row.appendChild(reset);
  }

  return row;
}
