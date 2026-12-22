import * as config from "../../config.js";

export const id = "folder-collapse";
export const label = "折叠文件夹";
export const defaultEnabled = true;
export const description = "点击图标收起或展开，切换父文件夹会展开所有子文件夹";
export const stylesheet = new URL("./style.css", import.meta.url).href;

const prefix = "folder.collapsed.";
const keyFor = (node) => prefix + node.id;

export async function clear() {
  await config.remove(await config.keys(prefix));
}

export async function setup({ onAfterRender }) {
  const collapsed = new Set();
  let view;
  // Subscribe before reading. Changes delivered during the snapshot take
  // precedence, including keys removed while the initial read was pending.
  let changedDuringLoad = new Set();
  const stop = config.subscribe(prefix, (changes) => {
    let dirty = false;
    for (const [key, { newValue }] of changes) {
      changedDuringLoad?.add(key);
      const present = newValue !== undefined;
      if (collapsed.has(key) === present) continue;
      if (present) collapsed.add(key);
      else collapsed.delete(key);
      dirty = true;
    }
    if (dirty) view?.updateAll();
  });
  try {
    for (const key of await config.keys(prefix)) {
      if (!changedDuringLoad.has(key)) collapsed.add(key);
    }
    changedDuringLoad = null;
    const unsubscribe = onAfterRender((items, setHiddenItems) => {
      view?.dispose();
      view = attach(items, collapsed, setHiddenItems);
    });
    return () => {
      stop();
      unsubscribe();
      view?.dispose();
    };
  } catch (error) {
    stop();
    throw error;
  }
}

function attach(items, collapsed, setHiddenItems) {
  const byNode = new Map(items.map((item) => [item.node, item]));
  const hiddenItems = new Set();
  const buttons = new Map();

  // Tiles are flat in the DOM. Follow the read-only tree, not grid positions.
  function update(node, hidden, reset) {
    const item = byNode.get(node);
    if (!item) return;
    if (hidden) hiddenItems.add(item);
    else hiddenItems.delete(item);
    const button = buttons.get(node);
    if (!button) return;
    const folded = collapsed.has(keyFor(node));
    button.setAttribute("aria-expanded", String(!folded));
    button.title = folded ? "展开文件夹" : "收起文件夹";
    for (const child of node.children) {
      // A different window may have folded this child before its event arrives.
      if (reset && child.children) {
        collapsed.delete(keyFor(child));
        reset.push(keyFor(child));
      }
      update(child, hidden || folded, reset);
    }
  }

  async function toggle(node) {
    const key = keyFor(node);
    const expand = collapsed.delete(key);
    if (!expand) collapsed.add(key);
    const reset = expand ? [key] : [];
    update(node, false, reset);
    setHiddenItems(hiddenItems);
    try {
      const writes = [];
      if (!expand) writes.push(config.set(key, true));
      writes.push(config.remove(reset));
      await Promise.all(writes);
    } catch (error) {
      console.warn("Cannot save folder state", error);
    }
  }

  const controller = new AbortController();
  for (const { node, element, labelElement } of items) {
    if (!node.children || element === labelElement) continue;
    const icon = element.firstElementChild;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "folder-toggle";
    button.setAttribute("aria-label", node.title || "未命名文件夹");
    button.addEventListener("click", () => toggle(node), { signal: controller.signal });
    icon.replaceWith(button);
    button.appendChild(icon);
    buttons.set(node, button);
  }
  function updateAll() {
    for (const { node, element, labelElement } of items) {
      if (element === labelElement) {
        for (const child of node.children || []) update(child, false);
      }
    }
    setHiddenItems(hiddenItems);
  }
  updateAll();
  return {
    updateAll,
    dispose() {
      controller.abort();
      for (const button of buttons.values()) button.replaceWith(button.firstElementChild);
    },
  };
}
