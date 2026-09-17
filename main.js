// Host wiring only: load/render bookmarks and publish the three feature events.
import { features } from "./modules/features/index.js";
import { createBookmarkView } from "./modules/bookmark-view.js";
import { setupLinkInterceptor } from "./modules/links.js";
import { setupControls } from "./modules/controls.js";
import { setupFeatureControls } from "./modules/feature-controls.js";
import { dedupeHomeTabs } from "./modules/home-dedupe.js";

async function init() {
  const root = document.getElementById("app");
  if (!root) return;
  const { applyStored } = setupControls();
  await features.init({
    controlsSlot: document.querySelector(".feature-controls-slot"),
    controlsElement: document.querySelector(".controls"),
  });
  const view = createBookmarkView(root, features);
  setupFeatureControls({ onChange: () => view.refresh() });
  setupLinkInterceptor(root, (url) => features.bookmarkClick(url));
  dedupeHomeTabs().catch((error) => console.error("dedupeHomeTabs failed:", error));
  await view.refresh();
  applyStored().catch((error) => console.error("applyStored failed:", error));
}

init().catch((error) => console.error("init failed:", error));
