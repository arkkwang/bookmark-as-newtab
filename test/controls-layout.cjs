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
    assert.equal(await page.locator('.features-list > .settings-section').count(), 4);
    const folderSwitch = page.getByRole('checkbox', { name: /^折叠文件夹/ });
    const folder = page.getByRole('button', { name: '工具' });
    const bookmark = page.locator('.bookmark').first();
    assert(await folderSwitch.isChecked());
    const input = page.locator('.search-input');
    await input.fill('Bookmark 0');
    await page.waitForSelector('.bookmark.tile-search-selected');
    await folder.click();
    await bookmark.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.bookmark.tile-search-hit').count(), 0);
    assert.equal(await folder.getAttribute('aria-expanded'), 'false');
    await page.getByRole('button', { name: '页面设置' }).click();
    await folderSwitch.uncheck();
    await bookmark.waitFor({ state: 'visible' });
    assert.equal(await folder.count(), 0);
    await page.waitForSelector('.bookmark.tile-search-selected');
    await input.fill('');
    await folderSwitch.check();
    await bookmark.waitFor({ state: 'hidden' });
    const resetFolds = page.locator('section[aria-label="折叠文件夹"]').getByRole('button', { name: '重置' });
    page.once('dialog', dialog => dialog.dismiss());
    await resetFolds.click();
    assert.equal(await folder.getAttribute('aria-expanded'), 'false');
    page.once('dialog', dialog => dialog.accept());
    await resetFolds.click();
    await bookmark.waitFor({ state: 'visible' });
    assert(await folderSwitch.isChecked());
    await folder.press('Enter');
    await bookmark.waitFor({ state: 'hidden' });
    await folder.press('Enter');
    await bookmark.waitFor({ state: 'visible' });
    await page.getByRole('button', { name: '页面设置' }).click();
    assert.equal(await page.locator('.feature-settings input').count(), 3);
    assert.equal(await page.locator('.controls > .slider').count(), 0);
    const searchSection = page.locator('section[aria-label="搜索书签"]');
    const mainSwitch = searchSection.locator(':scope > .feature-row input');
    const quick = searchSection.getByRole('checkbox', { name: /^快速打开/ });
    const cycling = searchSection.getByRole('checkbox', { name: /^Tab/ });
    await quick.uncheck();
    await page.waitForFunction(() => document.querySelectorAll('.feature-settings input')[1].disabled);
    assert.equal(await cycling.isChecked(), true);
    await mainSwitch.uncheck();
    await page.waitForFunction(() => [...document.querySelectorAll('.feature-settings input')].every(input => input.disabled));
    assert.equal(await page.locator('.search-input').count(), 0);
    await mainSwitch.check();
    await page.waitForSelector('.search-input');
    assert.equal(await quick.isChecked(), false);
    await quick.check();
    await page.waitForFunction(() => !document.querySelectorAll('.feature-settings input')[1].disabled);
    if (process.env.SETTINGS_SCREENSHOT) await page.screenshot({ path: process.env.SETTINGS_SCREENSHOT });
    await page.setViewportSize({ width: 390, height: 650 });
    const panel = await page.locator('.features-popover').boundingBox();
    assert(panel.x >= 0 && panel.x + panel.width <= 390 && panel.y + panel.height <= 650, 'Settings must fit a narrow viewport');
    console.log('PASS — stable slider position and automatic-column reset');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
