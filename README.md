# Bookmark New Tab

A Chrome extension that turns your bookmarks into a navigation-style new tab page.

![Bookmark New Tab with sample bookmarks](docs/screenshot.png)

## Features

- Browse bookmarks grouped by folder, including nested folders.
- Search bookmarks with fuzzy and pinyin matching.
- Adjust the column layout and other options from the page settings.
- Optionally sort frequently used bookmarks within folders.
- Open bookmarks in new tabs while keeping the home page available.

## Install in Chrome

This extension is loaded unpacked from the repository.

1. Download or clone this repository.
2. Open `chrome://extensions/` and enable **Developer mode**.
3. Click **Load unpacked** and select the `bookmark-as-newtab` folder containing `manifest.json`.
4. Open a new tab to use the page.

After changing extension files, reload the extension from `chrome://extensions/`.

## Using the page

Your Bookmarks Bar and Other Bookmarks appear as sections. Folders become cards, with their bookmarks and nested folders inside. Use the search box to find a bookmark, and open the settings panel to adjust the layout and features.

## Permissions

- `bookmarks`: read the bookmark tree.
- `favicon`: show bookmark icons.
- `storage`: keep settings and click history used by the frequency-sort feature.
- `tabs`: identify page tabs for the single-home-tab feature.

## Development

For implementation details, feature behavior and configuration, see [Development notes](docs/development.md).
