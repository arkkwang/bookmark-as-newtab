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
4. Select this directory (`bookmark-as-newtab/`)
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

Top-right of the page: bookmark search and a ⚙ button for **页面设置**.
The panel groups layout, frequency sorting, and search with its child settings.

## Files

```
bookmark-as-newtab/
├── manifest.json               MV3 manifest, permissions: bookmarks + favicon + storage + tabs
├── newtab.html                 search slot + ⚙ page settings (including layout) + #app mount
├── style.css                   shared layout, controls and palette variables at :root
├── main.js                     host wiring: feature setup, refresh and click notifications
├── modules/
│   ├── render.js               base DOM construction; returns node/element mappings
│   ├── bookmark-view.js        coordinates read → beforeRender → render → afterRender
│   ├── links.js                click handler: chrome:// routing + fan-out to enabled click recorders
│   ├── config.js               shared local settings and prefix-based change subscriptions
│   ├── controls.js             column slider
│   ├── feature-controls.js     ⚙ button + popover for feature settings (toggle / reset)
│   ├── url.js                  canonicalize() — shared URL identity helper
│   └── features/
│       ├── index.js            concrete feature registration
│       ├── runtime.js          setup/disposal, settings, styles and shared view visibility
│       ├── frequent-sort/
│       │   ├── index.js        subscribes to rendering and clicks; owns sorting policy
│       │   └── usage-tracker.js private click-history storage; existing clickHistory key
│       ├── folder-collapse/     folder icon controls, visibility and saved state
│       ├── single-home-tab/
│       │   └── index.js        closes older home tabs in the same window on each load
│       └── search/
│           ├── index.js        search input and direct DOM highlights
│           ├── match.js        pure query normalization, indexing and ranking
│           └── style.css       search input and highlight styles
├── docs/decisions/             ADRs — history of design decisions and revisions
├── icons/                      16/48/128 png
├── test.mjs                    Node-based URL and frequency-storage tests
└── test/                       feature tests and browser fixtures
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

Inside ⚙ → 布局: drag the slider to set a fixed column count (persisted
across restarts under `manualColumnCount` in `chrome.storage.local`); click
the number to return to the automatic column formula — the number then shows
the auto-computed count and the slider thumb jumps to match. Mechanism and
rationale: `modules/controls.js` header,
`docs/decisions/2026-09-06-column-count-slider.md` and its quiet-controls
revision `docs/decisions/2026-09-06-quiet-column-controls.md`.

## Features

Click ⚙ to open page settings. Layout is a built-in page setting, not a feature.
Each registered feature automatically gets its own section with its main
checkbox, description and optional 重置 button. A feature may export `settings`
to declare subordinate switches; search owns quick opening, Tab switching and
the browser shortcut. They are not separately registered features.
Turning off the parent disables its child controls and disposes their effects,
while retaining their saved choices. Existing storage keys remain unchanged.

**按使用频率排序** — within each folder, bookmarks clicked ≥ 3 times in the
last 7 days are sorted to the front, descending by click count. Others
stay in chrome's original order. Toggling the feature off restores
chrome's order; 重置 wipes the click history.

**折叠文件夹** — enabled by default. Click a folder icon to hide or show its
contents. Toggling a parent resets all descendants to expanded. Collapsed
folders are remembered across new tabs. Folding, expanding and resetting sync
across open windows with the feature enabled. Turning the feature off shows all
bookmarks without clearing saved folds. 重置 expands all folders and clears
saved folds without changing the feature switch. Search only selects visible items.

**搜索书签** — top-right search box. Locates bookmarks and folder labels
by scoring against `title + URL + full pinyin + initials + full pinyin`, joined
with spaces. The repeated full pinyin supports initials followed by full
syllables. Score = twice the longest common substring length plus the longest
common subsequence length; continuous matches earn more than scattered matches.
Input is converted to toneless pinyin and lowercase, including mixed input
(`MAI克风` → `maikefeng`, `wx读书` → `wxdushu`). Matching text is also lowercased.
Homophones therefore have the same phonetic query. Original input is retained
only for inline highlighting of the actual title characters.
The five highest positive bookmark scores and up to five folder matches are highlighted in place, with
tree order breaking ties; search does not hide or reorder bookmarks. Actual
title substrings receive inline marks; pinyin-only hits use the tile background.
The pinyin index is built from each committed view. Typing only updates existing
DOM highlights: it never reads bookmarks/storage, reruns sorting, or replaces
bookmark anchors. A host refresh reapplies the current query to the new view.
IME pre-edit text is searched live with separators removed (`shu'ru` → `shuru`),
then updated when Chinese text is committed. Ordinary punctuation is preserved. Toggle off in ⚙ to
remove the input and highlights.

While focus is inside the page, Ctrl+F (Cmd+F on macOS) focuses the bookmark
search and selects its current text instead of opening browser Find. Disabling
search restores the browser shortcut. Shortcuts from the address bar or browser
UI remain under browser control.

**搜索快速打开** — enabled by default; gives the best matching bookmark an
outline and ↵ marker. Enter from the search input opens it in a new tab through
the usual bookmark link path. Folders stay highlighted but never enter the
selection or consume bookmark candidate slots. Editing the query selects the
new best match, including live IME pre-edit text. While composing, the selected
bookmark remains visible but Enter and Tab stay with the input method; after
committing text, a separate Enter opens the bookmark.

**搜索 Tab 切换** — enabled by default; while quick opening is enabled,
Tab / Shift+Tab in the search input cycle forward/backward through the five
bookmark candidates in score order and scroll the selected one into view.
Escape clears the search, restoring normal Tab focus navigation. Tab also keeps
its default behavior with no bookmark candidates or when switching is disabled.
Both switches are saved independently in ⚙. Disabling search suspends both
behaviors; disabling quick opening also suspends Tab switching.

### Ctrl+F from the address bar

The **免点击 Ctrl+F** switch defaults to off. To try it:

1. Reload this extension in `chrome://extensions` after updating the files.
2. Open a fresh bookmark new tab, then enable **免点击 Ctrl+F** in ⚙.
   Keep **搜索书签** enabled too.
3. Open `chrome://extensions/shortcuts`. Under **Bookmark New Tab**, bind
   **仅在书签新标签页唤起搜索（请手动绑定 Ctrl+F）** to **Ctrl+F**
   (Cmd+F on macOS), with scope **In Chrome**. Chrome requires manual assignment
   for this existing browser shortcut; the manifest deliberately has no default key.
4. Press Ctrl+T, wait for bookmarks to appear, then press Ctrl+F without clicking
   the page. Check that typing goes into bookmark search and no native Find opens.
5. Switch to an ordinary website and check that Ctrl+F still opens native Find.
   Repeat across two Chrome windows and after switching quickly between tabs.

Automated tests verify listener registration and cleanup, but real Chrome
shortcut fallback and address-bar focus transfer still need manual validation.
No background command listener is installed. The visible bookmark page listens
only while its tab belongs to the focused window and search is on;
tab/window/visibility transitions remove the listener before asynchronous checks.
There can still be a brief race while Chrome delivers those transitions.

To roll back, turn off the switch and remove the Ctrl+F assignment
in `chrome://extensions/shortcuts`. The existing page-level Ctrl+F remains intact.

A single fallback per explicit shortcut: if page focus does not transfer, the
page navigates the same tab to the ordinary extension URL
`newtab.html?focus-search=1`. This can redraw the page. The current search text
is restored from tab-local session storage; the destination never retries the
navigation, preventing a reload loop. The original new-tab opening behavior
is unchanged. This fallback still needs verification in real Chrome.

Chrome gives new tabs' address bar keyboard focus first. Refreshing the page
can focus search immediately; clicking non-interactive page space focuses
search without intercepting links or settings controls. See
[Chrome's override-page guidance](https://developer.chrome.com/docs/extensions/develop/ui/override-chrome-pages).

Features must not depend on one another. Share only generic host capabilities,
not feature-specific policies. If an interaction cannot be expressed that way,
prefer omitting it over coupling features through the host.

Features subscribe during `setup(ctx)` and return cleanup for their own effects:

| Feature | Subscriptions |
| --- | --- |
| `frequent-sort` | `onBeforeRender(tree)` + `onBookmarkClick(url)` |
| `folder-collapse` | `onAfterRender((items, setHiddenItems) => …)`; declares which items to hide |
| `search` | `onVisibleItems(callback)`; searches the visible list without inspecting the DOM |

Each feature owns a directory under `modules/features/` containing `index.js`
and its optional `style.css`. Export `stylesheet = new URL("./style.css",
import.meta.url).href` to let the registry attach/remove the stylesheet with
the feature lifecycle. Features without styles need no empty CSS file.
The runtime owns each feature's control slot and subscriptions; the feature
owns its listeners, timers and visual effects. Setup failure must clean those
effects before throwing. Enable/disable/reset operations are serialized.
Only changes to before-render subscribers require a host refresh; enabling
search receives the current view immediately and disabling it removes its effects.
Shared layout and the settings popover remain in the application stylesheet.
Adding a new feature requires its directory plus a registration in
the feature list passed to `createFeatureRuntime` in `modules/features/index.js`. The
plugin architecture, the `setup(ctx)` contract, and the per-feature
storage conventions are documented in
`docs/decisions/2026-09-17-feature-plugin-architecture.md` (and its
current interface contract). The behaviors are in
`docs/decisions/2026-09-17-bookmark-frequent-sort.md`.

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
(other windows are left alone). The behavior is the `single-home-tab`
feature, toggleable in ⚙ (default on). Mechanism and rationale:
`modules/features/single-home-tab/index.js` header,
`docs/decisions/2026-09-06-single-home-tab.md`.

## Permissions

- `bookmarks` — read the bookmark tree
- `favicon` — render favicons via the `chrome-extension://<id>/_favicon/` endpoint
- `storage` — persist the manual column count, per-feature enabled state, and
  click history (used by the frequent-sort feature)
- `tabs` — see tab URLs so the single-home-tab feature can tell which tabs
  show this page (without it `chrome.tabs.query()` reports every url as
  `undefined`, even our own pages)

The special-URL workaround itself needs no `tabs` permission; basic
`tabs.create` works without it.
