// ============================================================================
// test/playwright-load.js — Playwright runner that loads the extension
// page with a mocked chrome.* global installed before any page script.
//
// Usage:
//   playwright-cli run-code --filename=test/playwright-load.js
//
// Or import from another runner. Returns a JSON-friendly object so the
// CLI can print it.
// ============================================================================

const fs = require("node:fs");
const path = require("node:path");

module.exports = async (page) => {
  // Install the chrome mock on every page load (before main.js runs).
  const mockSource = fs.readFileSync(
    path.resolve(__dirname, "mock-chrome.js"),
    "utf8"
  );
  await page.addInitScript({ content: mockSource });

  // Block favicon requests so we don't spam the network / log 404s.
  await page.route(/chrome-extension:\/\/.*\/_favicon\//, (route) => route.abort());

  // Navigate to the local server.
  await page.goto("http://localhost:8765/newtab.html");

  // Wait for the page to render (frequent-sort runs async).
  await page.waitForSelector("#app .folder-section", { timeout: 5000 });

  // Capture the initial state.
  const initial = await page.evaluate(() => ({
    title: document.title,
    hasSlider: !!document.querySelector(".slider"),
    hasSliderValue: !!document.querySelector(".slider-value"),
    hasFeaturesToggle: !!document.querySelector(".features-toggle"),
    hasPopover: !!document.querySelector(".features-popover"),
    popoverHidden: document.querySelector(".features-popover").hidden,
    folderCount: document.querySelectorAll(".folder-section").length,
    bookmarkCount: document.querySelectorAll("a.bookmark").length,
    topSectionCount: document.querySelectorAll(".top-section").length,
    // Pull out the order of bookmarks in each folder for verification.
    folderLayout: Array.from(document.querySelectorAll(".folder-section")).map(
      (fs) => ({
        title: fs.querySelector(".field > .tile-label")?.textContent || "",
        bookmarkOrder: Array.from(fs.querySelectorAll("a.bookmark")).map(
          (a) => a.title
        ),
      })
    ),
  }));

  return { ok: true, initial };
};