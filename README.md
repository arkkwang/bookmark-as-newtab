# Bookmark New Tab

Chrome MV3 extension that turns your bookmarks into a navigation-style new tab page.
Each top-level container (Bookmarks Bar / Other Bookmarks) becomes a section;
each sub-folder becomes a labeled card whose first column is the folder name
(blue tile) and the second column is the bookmark links.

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

## Files

```
bookmark-newtab/
├── manifest.json          MV3 manifest, permissions: bookmarks + favicon + storage
├── newtab.html            minimal shell (top-right column slider)
├── style.css              all styles (config + palette variables at :root)
├── main.js                entry: reads tree, mounts, wires clicks + controls
├── modules/
│   ├── render.js          pure rendering, no events
│   ├── links.js           click interception for special URLs
│   ├── controls.js        column slider: mode, thumb sync, persistence
│   └── home-dedupe.js     keep at most one home tab per window
└── icons/                 16/48/128 png
```

Each module has a header comment explaining its scope. `render.js` only
touches events for its per-icon favicon fallback; `links.js` does not touch
the DOM beyond reading `event.target`; `controls.js` reads the column config
from CSS, mirrors the mode through `--user-columns`, and persists the manual
value to `chrome.storage.local`.

## CSS variables

All tunable dimensions live at the top of `style.css`:

```css
:root {
  /* Column-count config — also read by modules/controls.js */
  --columns-min:   1;
  --columns-max:   14;
  --columns-step:  1;
  --col-min:       140px;
  --gap:           4px;

  --page-pad-x:  30px;
  --row-height:  32px;
  --bg:          #f8f9fc;
  --text:        #333;
  --text-hover:  #f30;
  --card-border: #c9defb;
  --card-bg:     #fff;
  --label-bg:    #93c5fd;
}
```

Change once, retune the whole grid.

## Column slider

Top-right of the page: drag the slider to set a fixed column count (persisted
across restarts under `manualColumnCount` in `chrome.storage.local`); the
reset button returns to the automatic column formula. Design and rationale:
`docs/decisions/2026-09-06-column-count-slider.md`.

## Special URL handling

Plain `http://` / `https://` links use native `<a>` behavior (middle-click,
Ctrl-click, right-click menu, drag-to-desktop, etc.).

- `chrome://settings`, `chrome://extensions`, etc. — routed through
  `chrome.tabs.update` because Chrome blocks direct navigation.
- `chrome-extension://<other-id>/...` — routed through
  `chrome.tabs.create` + closing the current New Tab, because
  `tabs.update` still carries the current extension's origin and gets
  rejected. See `modules/links.js`.

Ctrl/Cmd + click on any link keeps the default browser behavior.

## Single home tab per window

Opening a new tab, pressing the Home key, or restoring a session can stack up
multiple copies of this page in one window. On every load the page closes the
older home tabs in its own window, so at most one stays open per window
(other windows are left alone). Pure page-side `chrome.tabs` calls — no
background worker, no new permissions. Design and rationale:
`docs/decisions/2026-09-06-single-home-tab.md`.

## Permissions

- `bookmarks` — read the bookmark tree
- `favicon` — render favicons via the `chrome-extension://<id>/_favicon/` endpoint
- `storage` — persist the manual column count
- `tabs` — see tab URLs so home-dedupe can tell which tabs show this page
  (without it `chrome.tabs.query()` reports every url as `undefined`, even
  our own pages)

The special-URL workaround itself needs no `tabs` permission; basic
`tabs.update` / `tabs.create` / `tabs.getCurrent` / `tabs.remove` work
without it.