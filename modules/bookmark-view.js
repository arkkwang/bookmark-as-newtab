// Coordinates the entire read → transform → render → notify transaction.
import { render } from "./render.js";

export function createBookmarkView(root, features, readTree = () => chrome.bookmarks.getTree()) {
  let revision = 0;
  return {
    async refresh() {
      const current = ++revision;
      try {
        const tree = await readTree();
        if (current !== revision) return;
        const prepared = await features.beforeRender(tree[0]?.children ?? []);
        if (current !== revision) return;
        const items = render(root, prepared);
        features.afterRender(items);
      } catch (error) {
        if (current !== revision) return;
        root.replaceChildren(Object.assign(document.createElement("p"), {
          className: "empty",
          textContent: "无法读取书签： " + error.message,
        }));
        features.afterRender([]);
      }
    },
  };
}
