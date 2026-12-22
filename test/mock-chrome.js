// ============================================================================
// test/mock-chrome.js — installed via page.addInitScript before newtab.html
// loads. Mocks every chrome.* API the extension touches so the page can
// run outside the Chrome extension host.
//
// Storage is in-memory and per-page-load (not persisted). The fake
// bookmarks tree is small and stable. chrome.runtime.id is a fixed string
// so favicon URLs in render.js are predictable.
// ============================================================================

window.chrome = {
  storage: {
    local: {
      _data: {},
      async getKeys() { return Object.keys(this._data); },
      async get(key) {
        if (key === null) return { ...this._data };
        if (typeof key === "string") {
          return this._data[key] !== undefined ? { [key]: this._data[key] } : {};
        }
        if (Array.isArray(key)) {
          const out = {};
          for (const k of key) {
            if (this._data[k] !== undefined) out[k] = this._data[k];
          }
          return out;
        }
        return {};
      },
      async set(obj) {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) {
          const oldValue = this._data[k];
          this._data[k] = v;
          changes[k] = { oldValue, newValue: v };
        }
        if (window.chrome.storage._listeners) {
          for (const fn of window.chrome.storage._listeners) fn(changes, "local");
        }
      },
      async remove(key) {
        const changes = {};
        for (const k of [key].flat()) {
          if (!(k in this._data)) continue;
          changes[k] = { oldValue: this._data[k] };
          delete this._data[k];
        }
        if (Object.keys(changes).length) {
          for (const fn of window.chrome.storage._listeners) fn(changes, "local");
        }
      },
    },
    _listeners: new Set(),
    onChanged: {
      addListener(fn) {
        window.chrome.storage._listeners.add(fn);
      },
      removeListener(fn) {
        window.chrome.storage._listeners.delete(fn);
      },
    },
  },
  bookmarks: {
    async getTree() {
      return [
        {
          id: "0",
          title: "",
          children: [
            {
              id: "1",
              title: "Bookmarks bar",
              children: [
                {
                  id: "10",
                  title: "Dev",
                  children: [
                    { id: "100", title: "github", url: "https://github.com/" },
                    { id: "101", title: "gitlab", url: "https://gitlab.com/" },
                    { id: "102", title: "stackoverflow", url: "https://stackoverflow.com/" },
                    { id: "103", title: "mdn", url: "https://developer.mozilla.org/" },
                  ],
                },
                {
                  id: "11",
                  title: "News",
                  children: [
                    { id: "110", title: "hacker news", url: "https://news.ycombinator.com/" },
                  ],
                },
                {
                  id: "12",
                  title: "Mixed",
                  children: [
                    { id: "120", title: "a", url: "https://a.com/" },
                    { id: "121", title: "folder-inside", children: [
                      { id: "1210", title: "deep", url: "https://deep.example/" },
                    ]},
                  ],
                },
              ],
            },
            { id: "2", title: "Other bookmarks", children: [
              { id: "200", title: "random", url: "https://example.com/" },
            ]},
            { id: "3", title: "Mobile bookmarks", children: [] },
          ],
        },
      ];
    },
  },
  tabs: {
    async getCurrent() {
      return { id: 1, windowId: 1 };
    },
    async query() {
      return [];
    },
    async remove() {
      // no-op for tests
    },
    create(opts, cb) {
      if (cb) cb();
    },
  },
  runtime: {
    id: "test-extension-id",
    getURL(p) {
      return `chrome-extension://test-extension-id/${p}`;
    },
    lastError: null,
  },
};

// ============================================================================
// Test affordances — read from the page via window.__test
// ============================================================================

window.__test = {
  // Allow tests to seed click history without going through real clicks.
  async seedClicks(records) {
    const existing = window.chrome.storage.local._data.clickHistory;
    const records0 = existing && Array.isArray(existing.records) ? existing.records : [];
    window.chrome.storage.local._data.clickHistory = {
      v: 1,
      records: [...records0, ...records],
    };
  },
  // Read what was stored.
  async getClickHistory() {
    return window.chrome.storage.local._data.clickHistory || null;
  },
  async getFeatureEnabled(id) {
    return window.chrome.storage.local._data[`feature.${id}.enabled`];
  },
  async setFeatureEnabled(id, value) {
    await window.chrome.storage.local.set({ [`feature.${id}.enabled`]: value });
  },
};