// Real extension, isolated temporary Chromium profile. Run with Playwright and
// optionally BROWSER_EXECUTABLE pointing to a full Chromium (not headless shell).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

(async () => {
  const dir = path.resolve(__dirname, '..');
  const context = await chromium.launchPersistentContext('', {
    headless: true,
    ...(process.env.BROWSER_EXECUTABLE ? { executablePath: process.env.BROWSER_EXECUTABLE } : { channel: 'chromium' }),
    args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`],
  });
  context.setDefaultTimeout(8000);
  try {
    const a = context.pages()[0];
    await a.goto('chrome://newtab/');
    await a.waitForSelector('#app .top-section');
    const childId = await a.evaluate(async () => {
      const [root] = await chrome.bookmarks.getTree();
      const parent = await chrome.bookmarks.create({ parentId: root.children[0].id, title: 'Parent' });
      const child = await chrome.bookmarks.create({ parentId: parent.id, title: 'Child' });
      await chrome.bookmarks.create({ parentId: child.id, title: 'Leaf', url: 'https://example.test/' });
      return child.id;
    });
    await a.reload();
    const openWindow = async () => {
      const pending = context.waitForEvent('page');
      await a.evaluate(() => chrome.windows.create({ url: chrome.runtime.getURL('newtab.html') }));
      const page = await pending;
      await page.waitForSelector('.folder-toggle');
      return page;
    };
    const button = (page, name) => page.getByRole('button', { name, exact: true });
    const leaf = (page) => page.locator('a[title="Leaf"]');
    const b = await openWindow();
    await leaf(b).waitFor();
    await button(a, 'Child').click();
    await leaf(b).waitFor({ state: 'hidden' });
    await button(b, 'Parent').click();
    await button(a, 'Child').waitFor({ state: 'hidden' });
    await button(b, 'Parent').click();
    await leaf(a).waitFor();
    const c = await openWindow();
    await leaf(c).waitFor();
    const key = `folder.collapsed.${childId}`;
    assert.deepEqual(await c.evaluate(k => chrome.storage.local.get(k), key), {});
    await button(c, 'Child').click();
    await leaf(a).waitFor({ state: 'hidden' });
    await leaf(b).waitFor({ state: 'hidden' });
    await button(b, '页面设置').click();
    b.once('dialog', dialog => dialog.accept());
    await b.locator('section[aria-label="折叠文件夹"] .feature-reset').click();
    await Promise.all([a, b, c].map(page => leaf(page).waitFor()));
    assert.deepEqual(await a.evaluate(k => chrome.storage.local.get(k), key), {});
    console.log('PASS — real extension: three-window sync, descendant reset, persistence and clear');
  } finally {
    await context.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
