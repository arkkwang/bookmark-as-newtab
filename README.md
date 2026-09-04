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
├── manifest.json          MV3 manifest, permissions: bookmarks + favicon
├── newtab.html            minimal shell
├── style.css              all styles (CSS variables at :root)
├── main.js                entry: reads tree, mounts, wires clicks
├── modules/
│   ├── render.js          pure rendering, no events
│   └── links.js           click interception for special URLs
└── icons/                 16/48/128 png
```

Each module has a header comment explaining its scope. `render.js` does not
touch events; `links.js` does not touch the DOM beyond reading `event.target`.

## CSS variables

All tunable dimensions live at the top of `style.css`:

```css
:root {
  --tile-width:  148px;
  --row-height:  32px;
  --gap-y:        4px;
  --card-border:  #c9defb;
  --card-bg:      #fff;
  --label-bg:     #80bef7;
  --label-fg:     #fff;
  --bg:           #f8f9fc;
  --text:         #333;
  --text-hover:   #f30;
}
```

Change once, retune the whole grid.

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

## Permissions

- `bookmarks` — read the bookmark tree
- `favicon` — render `chrome://favicon/<url>` for each tile

No `tabs` permission is needed for the special-URL workaround; basic
`tabs.update` / `tabs.create` / `tabs.getCurrent` / `tabs.remove` work
without it.