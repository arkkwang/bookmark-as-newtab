// Browser regression: column changes must not move the slider beneath the pointer.
// Run with Playwright available: node test/controls-layout.cjs
// Optional BROWSER_EXECUTABLE selects an installed Chromium browser.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    headless: true,
    // Headless Chromium hides scrollbars by default, masking this Windows bug.
    ignoreDefaultArgs: ['--hide-scrollbars'],
    ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : {}),
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const root = path.resolve(__dirname, '..');
    await page.route('http://bookmark.test/**', async route => {
      const file = path.join(root, new URL(route.request().url()).pathname);
      await route.fulfill({
        body: fs.readFileSync(file),
        contentType: file.endsWith('.css') ? 'text/css' : /\.m?js$/.test(file) ? 'application/javascript' : 'text/html',
      });
    });
    await page.addInitScript({ content: fs.readFileSync(path.join(__dirname, 'mock-chrome.js'), 'utf8') });
    await page.addInitScript(() => {
      chrome.bookmarks.getTree = async () => [{ id: '0', children: [{
        id: '1', title: '书签栏', children: [{ id: '2', title: '工具', children:
          Array.from({ length: 180 }, (_, i) => ({ id: String(i + 3), title: `Bookmark ${i}`, url: `https://example.com/${i}` })),
        }],
      }] }];
    });
    await page.goto('http://bookmark.test/newtab.html');
    await page.waitForSelector('.bookmark');
    await page.getByRole('button', { name: '页面设置' }).click();
    const samples = [];
    for (const columns of [5, 6, 7, 8, 7, 6, 5, 9, 10, 16]) {
      await page.locator('.slider').fill(String(columns));
      samples.push(await page.evaluate(() => {
        const slider = document.querySelector('.slider');
        const bounds = slider.getBoundingClientRect();
        return { value: slider.value, x: bounds.x, width: bounds.width,
          scrolls: document.documentElement.scrollHeight > innerHeight };
      }));
    }
    console.log(samples);
    assert(samples.some(s => s.scrolls) && samples.some(s => !s.scrolls), 'Fixture must cross the vertical overflow threshold');
    assert(samples.every(s => Math.abs(s.x - samples[0].x) < 0.1), 'Slider must remain anchored across scrollbar and digit-count changes');
    assert(samples.every(s => s.width === samples[0].width), 'Slider track width must remain stable');
    await page.locator('.slider-value').click();
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--user-columns')), '');
    console.log('PASS — stable slider position and automatic-column reset');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
