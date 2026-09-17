# Bookmark New Tab

Chrome MV3 extension that turns your bookmarks into a navigation-style new tab page.
Each top-level container (Bookmarks Bar / Other Bookmarks) becomes a section;
each sub-folder becomes a labeled card whose first column is the folder name
(blue tile) and the second column is the bookmark links.

The page can also **reorder bookmarks within folders by recent click count** —
a small, opt-out feature wired through a plugin registry. See the Features
section below and `docs/decisions/2026-09-17-bookmark-frequent-sort.md`.

## Install (unpacked)

1. Open `chrome://extensions/`
2. Toggle **Developer mode** on (top right)
3. Click **Load unpacked**
4. Select this directory (`bookmark-newtab/`)
5. Open a new tab — done

Reload after editing any file: hit the refresh icon on the extension card.

## Layout

```
┌────────────────────────────────────────────┐
│  Bookmarks Bar                              │
│ ┌────────────────────────────────────────┐ │
│ │ ┌──────┐                                │ │
│ │ │ Dev  │ github  gmail  chatgpt  ...    │ │
│ │ └──────┘                                │ │
│ │ ┌──────┐                                │ │
│ │ │Read  │ article1  article2  ...        │ │
│ │ └──────┘                                │ │
│ │       ▲ field spans all rows            │ │
│ │         so row 2 bookmarks align        │ │
│ └────────────────────────────────────────┘ │
└────────────────────────────────────────────┘
```

Top-right of the page: a column slider (drag to fix count, click the number
to return to auto) and a ⚙ button that opens the feature settings popover.

## Files

```
bookmark-newtab/
├── manifest.json               MV3 manifest, permissions: bookmarks + favicon + storage + tabs
├── newtab.html                 top-right controls (column slider + ⚙ + popover) + #app mount
├── style.css                   all styles (config + palette variables at :root)
├── main.js                     entry: init features → rerender → wire click handler
├── modules/
│   ├── render.js               DOM construction; awaits applyToTree() to mutate the tree
│   ├── links.js                click handler: chrome:// routing + fan-out to enabled click recorders
│   ├── controls.js             column slider
│   ├── home-dedupe.js          single home tab per window
│   ├── feature-controls.js     ⚙ button + popover for feature settings (toggle / reset)
│   ├── url.js                  canonicalize() — shared URL identity helper
│   ├── usage-tracker.js        click history storage layer (consumed by click-driven features)
│   └── features/
│       ├── index.js            feature registry: list, dispatch, enabled-state cache
│       └── frequent-sort.js    first feature: reorder within each folder by descending click count
├── docs/decisions/             ADRs — history of design decisions and revisions
├── icons/                      16/48/128 png
├── test.mjs                    Node-based unit tests for the modules
└── test/                       Playwright browser test artifacts (mock-chrome.js + screenshots)
```

Each module has a header comment explaining its scope. `render.js` only
touches events for its per-icon favicon fallback; `links.js` does not touch
the DOM beyond reading `event.target`; `controls.js` reads the column config
from CSS, mirrors the mode through `--user-columns`, and persists the manual
value to `chrome.storage.local`.

## CSS variables

All tunable dimensions live at the top of `style.css` in `:root` (column-count
config, palette, spacing). Change there once — the grid, the slider range and
its thumb all read the same variables.

## Column slider

Top-right of the page: drag the slider to set a fixed column count (persisted
across restarts under `manualColumnCount` in `chrome.storage.local`); click
the number to return to the automatic column formula — the number then shows
the auto-computed count and the slider thumb jumps to match. Mechanism and
rationale: `modules/controls.js` header,
`docs/decisions/2026-09-06-column-count-slider.md` and its quiet-controls
revision `docs/decisions/2026-09-06-quiet-column-controls.md`.

## Features

Click the ⚙ button to open the settings popover. Each feature shows up as
a row with a checkbox, name, short description, and (if it has persistent
state to clear) a 重置 button.

The first feature is **按使用频率排序** — within each folder, bookmarks clicked
≥ 3 times in the last 7 days are sorted to the front, descending by click
count. Others stay in chrome's original order. Toggling the feature off
restores chrome's order; 重置 wipes the click history.

Adding a new feature is two files: one under `modules/features/` that
implements the interface, and one line in `modules/features/index.js`'s
`FEATURES` array. The plugin architecture and the feature interface are
documented in `docs/decisions/2026-09-17-feature-plugin-architecture.md`.
The current behavior is in `docs/decisions/2026-09-17-bookmark-frequent-sort.md`.

## Special URL handling

Every bookmark click opens in a new tab and leaves the home tab in place.
Plain `http://` / `https://` links are stamped with `target="_blank"` in
render.js, so left-click opens a new tab natively and middle-click /
Ctrl-click / right-click menu keep their usual "open in new tab" semantics.
`chrome://...` and `chrome-extension://...` bookmarks would be blocked by
Chrome from an extension page, so left-clicks on them are routed through
`chrome.tabs.create` in `modules/links.js`. Modifier-key clicks fall through
to the native browser behavior. Why each URL class takes its path:
`modules/links.js` header, `docs/decisions/2026-09-04-special-url-navigation.md`.

## Single home tab per window

Opening a new tab, pressing the Home key, or restoring a session can stack up
multiple copies of this page in one window. On every load the page closes the
older home tabs in its own window, so at most one stays open per window
(other windows are left alone). Mechanism and rationale:
`modules/home-dedupe.js` header, `docs/decisions/2026-09-06-single-home-tab.md`.

## Permissions

- `bookmarks` — read the bookmark tree
- `favicon` — render favicons via the `chrome-extension://<id>/_favicon/` endpoint
- `storage` — persist the manual column count, per-feature enabled state, and
  click history (used by the frequent-sort feature)
- `tabs` — see tab URLs so home-dedupe can tell which tabs show this page
  (without it `chrome.tabs.query()` reports every url as `undefined`, even
  our own pages)

The special-URL workaround itself needs no `tabs` permission; basic
`tabs.create` works without it.