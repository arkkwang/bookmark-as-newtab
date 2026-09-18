// Search-specific switches use the existing feature lifecycle and persistence.
const listeners = new Set();
export const options = { quickSelect: false, keyboardSwitch: false };

export function onOptionsChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function option(id, label, description) {
  function set(value) {
    options[id] = value;
    for (const callback of listeners) callback();
  }
  return {
    id: `search-${id}`, label, description, defaultEnabled: true,
    setup() {
      set(true);
      return () => set(false);
    },
  };
}

export const quickSelect = option("quickSelect", "快速打开", "选中最佳书签，Enter 在新标签页打开");
export const keyboardSwitch = {
  ...option("keyboardSwitch", "Tab / Shift+Tab 切换", "循环切换匹配书签，Esc 清空退出"),
  requires: quickSelect.id,
};
