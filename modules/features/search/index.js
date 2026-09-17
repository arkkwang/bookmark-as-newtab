// Search owns its input, index, and DOM effects. Input never asks the host to render.
import { makeQuery, indexItems, findMatches } from "./match.js";

export const id = "search";
export const label = "搜索书签";
export const defaultEnabled = true;
export const stylesheet = new URL("./style.css", import.meta.url).href;
export const description = "按标题 / URL / 拼音 / 首字母定位书签和文件夹；命中部分高亮";

export function setup(ctx) {
  const input = document.createElement("input");
  input.type = "search";
  input.className = "search-input";
  input.placeholder = "搜索书签…";
  input.setAttribute("aria-label", "搜索书签");
  input.spellcheck = false;
  input.autocomplete = "off";
  let query = makeQuery("");
  let index = [];
  let effects = [];
  let timer;
  let composing = false;
  let unsubscribe = () => {};

  function clearHighlights() {
    for (const { element, labelElement, text } of effects) {
      element.classList.remove("tile-search-hit");
      labelElement.textContent = text;
    }
    effects = [];
  }
  function updateHighlights() {
    clearHighlights();
    for (const { item, range } of findMatches(index, query)) {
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
  }
  function update(isComposing = false) {
    query = makeQuery(input.value, isComposing);
    clearTimeout(timer);
    timer = setTimeout(updateHighlights, 80);
  }
  const onInput = (event) => update(composing || event.isComposing);
  const onCompositionStart = () => { composing = true; clearTimeout(timer); };
  const onCompositionEnd = () => { composing = false; update(); };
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
    document.removeEventListener("click", onPageClick);
    input.removeEventListener("input", onInput);
    input.removeEventListener("compositionstart", onCompositionStart);
    input.removeEventListener("compositionend", onCompositionEnd);
    clearHighlights();
    input.remove();
    index = [];
  };
  try {
    ctx.controlsSlot.appendChild(input);
    input.addEventListener("input", onInput);
    input.addEventListener("compositionstart", onCompositionStart);
    input.addEventListener("compositionend", onCompositionEnd);
    document.addEventListener("click", onPageClick);
    unsubscribe = ctx.onAfterRender((items) => {
      clearHighlights();
      index = indexItems(items);
      updateHighlights();
    });
    input.focus({ preventScroll: true });
    return dispose;
  } catch (error) {
    dispose();
    throw error;
  }
}
