// Search owns its input, index, and DOM effects. Input never asks the host to render.
import { makeQuery, indexItems, findMatches } from "./match.js";
import { options, onOptionsChange, quickSelect, keyboardSwitch } from "./options.js";
import * as browserShortcut from "./browser-shortcut.js";
import { connectSearchFocus } from "./browser-shortcut.js";
import { restoreSearchValue } from "./focus-navigation.js";

export const id = "search";
export const label = "搜索书签";
export const defaultEnabled = true;
export const settings = [quickSelect, keyboardSwitch, browserShortcut];
export const stylesheet = new URL("./style.css", import.meta.url).href;
export const description = "按标题 / URL / 拼音 / 首字母定位书签和文件夹；命中部分高亮";

export function setup(ctx) {
  const control = document.createElement("div");
  control.className = "search-control";
  const input = document.createElement("input");
  input.type = "search";
  input.className = "search-input";
  input.placeholder = "搜索书签…";
  input.setAttribute("aria-label", "搜索书签");
  input.spellcheck = false;
  input.autocomplete = "off";
  input.value = restoreSearchValue();
  let query = makeQuery(input.value);
  let index = [];
  const entries = new WeakMap();
  let effects = [];
  let timer;
  let composing = false;
  let unsubscribe = () => {};
  let unsubscribeOptions = () => {};
  let disconnectFocus = () => {};
  let candidates = [];
  let selected = null;
  let pending = false;
  const hint = document.createElement("span");
  hint.className = "search-hint";
  hint.setAttribute("role", "status");

  function select(item, scroll = false) {
    selected?.element.classList.remove("tile-search-selected");
    selected = item || null;
    selected?.element.classList.add("tile-search-selected");
    const keys = composing
      ? "输入中 · 确认文字后 ↵ 打开"
      : `↵ 打开${options.keyboardSwitch ? " · Tab / Shift+Tab 切换 · Esc 清空" : ""}`;
    hint.textContent = selected ? `${keys} · ${selected.node.title || selected.node.url}` : "";
    if (scroll) selected?.element.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function clearHighlights() {
    select(null);
    for (const { element, labelElement, text } of effects) {
      element.classList.remove("tile-search-hit");
      labelElement.textContent = text;
    }
    effects = [];
  }
  function updateHighlights() {
    pending = false;
    clearHighlights();
    const matches = findMatches(index, query, Infinity);
    const bookmarks = matches.filter(({ item }) => item.node.url).slice(0, 5);
    const folders = matches.filter(({ item }) => !item.node.url).slice(0, 5);
    candidates = bookmarks.map(({ item }) => item);
    for (const { item, range } of [...bookmarks, ...folders]) {
      const { element, labelElement } = item;
      const text = labelElement.textContent;
      effects.push({ element, labelElement, text });
      element.classList.add("tile-search-hit");
      if (!range) continue;
      const [start, end] = range;
      const mark = document.createElement("mark");
      mark.className = "search-hit";
      mark.textContent = text.slice(start, end);
      labelElement.replaceChildren(document.createTextNode(text.slice(0, start)), mark, document.createTextNode(text.slice(end)));
    }
    // Preview the best bookmark during IME pre-edit too; only key actions
    // are withheld while the input method owns Enter and Tab.
    if (options.quickSelect) select(candidates[0]);
  }
  function update(isComposing = false) {
    query = makeQuery(input.value, isComposing);
    clearTimeout(timer);
    pending = true;
    select(null);
    timer = setTimeout(updateHighlights, 80);
  }
  const onInput = (event) => update(composing || event.isComposing);
  const onCompositionStart = () => { composing = true; clearTimeout(timer); select(selected); };
  const onCompositionEnd = () => { composing = false; update(); };
  const onKeyDown = (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || composing || event.altKey) return;
    if (event.shiftKey && event.key !== "Tab") return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      input.focus({ preventScroll: true });
      input.select();
      return;
    }
    if (event.ctrlKey || event.metaKey || document.activeElement !== input || !options.quickSelect) return;
    if (event.key === "Escape") {
      event.preventDefault();
      input.value = "";
      query = makeQuery("");
      clearTimeout(timer);
      updateHighlights();
      return;
    }
    const switching = options.keyboardSwitch && event.key === "Tab";
    if (event.key !== "Enter" && !switching) return;
    // Flush the debounce so Enter never opens a result from an older query.
    if (pending) { clearTimeout(timer); updateHighlights(); }
    if (!selected) return;
    event.preventDefault();
    if (switching) {
      const offset = event.shiftKey ? -1 : 1;
      select(candidates[(candidates.indexOf(selected) + offset + candidates.length) % candidates.length], true);
    } else if (!event.repeat) {
      selected.element.click();
    }
  };
  const onPageClick = (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (ctx.controlsElement.contains(event.target)) return;
    if (event.target.closest("a, button, input, select, textarea, label, [contenteditable], [tabindex], [role='button']")) return;
    if (document.getSelection()?.toString()) return;
    input.focus({ preventScroll: true });
  };
  const dispose = () => {
    clearTimeout(timer);
    unsubscribe();
    unsubscribeOptions();
    disconnectFocus();
    document.removeEventListener("click", onPageClick);
    document.removeEventListener("keydown", onKeyDown);
    input.removeEventListener("input", onInput);
    input.removeEventListener("compositionstart", onCompositionStart);
    input.removeEventListener("compositionend", onCompositionEnd);
    clearHighlights();
    input.remove();
    hint.remove();
    control.remove();
    index = [];
  };
  try {
    ctx.controlsSlot.appendChild(control);
    control.appendChild(input);
    control.appendChild(hint);
    disconnectFocus = connectSearchFocus(() => {
      input.focus({ preventScroll: true });
      input.select();
      return input.value;
    });
    unsubscribeOptions = onOptionsChange(updateHighlights);
    input.addEventListener("input", onInput);
    input.addEventListener("compositionstart", onCompositionStart);
    input.addEventListener("compositionend", onCompositionEnd);
    document.addEventListener("click", onPageClick);
    document.addEventListener("keydown", onKeyDown);
    unsubscribe = ctx.onVisibleItems((items) => {
      clearHighlights();
      index = indexItems(items, entries);
      updateHighlights();
    });
    input.focus({ preventScroll: true });
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
