// Page settings: layout is static markup; feature sections and their owned
// settings are generated from the feature registry without a second registry.

import { features } from "./features/index.js";

export function setupFeatureControls({ onChange } = {}) {
  const toggleBtn = document.querySelector(".features-toggle");
  const popover = document.querySelector(".features-popover");
  const list = popover?.querySelector(".features-list");
  if (!toggleBtn || !popover || !list) return;

  const refreshers = [];
  const refresh = () => refreshers.forEach((update) => update());
  list.replaceChildren(...features.listFeatures().map((feature) => {
    const section = document.createElement("section");
    section.className = "settings-section";
    section.setAttribute("aria-label", feature.label);
    section.appendChild(renderFeatureRow(feature, onChange, refresh, refreshers));
    if (feature.settings?.length) {
      const children = document.createElement("div");
      children.className = "feature-settings";
      for (const setting of feature.settings) {
        children.appendChild(renderFeatureRow(setting, onChange, refresh, refreshers, feature.id));
      }
      section.appendChild(children);
    }
    return section;
  }));
  refresh();

  const setOpen = (open) => {
    popover.hidden = !open;
    toggleBtn.setAttribute("aria-expanded", String(open));
  };

  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    setOpen(popover.hidden);
  });

  document.addEventListener("click", (e) => {
    if (popover.hidden) return;
    if (popover.contains(e.target)) return;
    setOpen(false);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !popover.hidden) {
      setOpen(false);
      toggleBtn.focus();
    }
  });
}

function renderFeatureRow(feature, onChange, refresh, refreshers, parentId) {
  const row = document.createElement("div");
  row.className = "feature-row";

  const labelWrap = document.createElement("label");
  labelWrap.className = "feature-label";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = features.isEnabled(feature.id);
  let pending = false;
  refreshers.push(() => {
    checkbox.checked = features.isEnabled(feature.id);
    checkbox.disabled = pending || !!(parentId && !features.isEnabled(parentId)) || !!(feature.requires && !features.isEnabled(feature.requires));
    row.classList.toggle("is-disabled", checkbox.disabled);
  });
  checkbox.addEventListener("change", async () => {
    const requested = checkbox.checked;
    pending = true;
    checkbox.disabled = true;
    try {
      const needsRender = await features.setEnabled(feature.id, requested);
      if (needsRender) await onChange?.();
    } catch {
      // Restore saved state if setup or persistence failed.
    } finally {
      pending = false;
      refresh();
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
