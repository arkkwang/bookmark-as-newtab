// Pure search normalization, indexing and ranking; no DOM or bookmark mutation.
import { pinyin } from "../../../vendor/pinyin-pro/index.mjs";
const normalize = (text) => text.toLowerCase();

export function makeQuery(value, composing = false) {
  let text = normalize(value.trim());
  if (composing) text = text.replace(/[\s'’‘ʼ,，]+/g, "");
  return { text, phonetic: normalize(pinyin(text, { toneType: "none", type: "array" }).join("")) };
}

// Visibility changes reuse item identities; a new render supplies new items.
export function indexItems(items, cache) {
  return items.map((item) => {
    if (cache?.has(item)) return cache.get(item);
    const { title = "", url = "" } = item.node;
    const syllables = pinyin(title, { toneType: "none", type: "array" });
    const full = normalize(syllables.join("").replace(/\s+/g, ""));
    const initials = normalize(syllables.map((part) => Array.from(part)[0] || "").join("").replace(/\s+/g, ""));
    const entry = { item, haystack: normalize([title, url, full, initials, full].join(" ")) };
    cache?.set(item, entry);
    return entry;
  });
}

export function findMatches(index, query, limit = 5) {
  if (!query.phonetic) return [];
  return index.map(({ item, haystack }) => ({ item, score: matchScore(query.phonetic, haystack) }))
    .filter((match) => match.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((match) => ({ ...match, range: findLongestMatchInTitle(match.item.node.title || "", query.text) }));
}

// Rolling rows: O(query.length × haystack.length) time, O(haystack.length) space.
function matchScore(q, haystack) {
  let prev = new Array(haystack.length + 1).fill(0);
  let curr = new Array(haystack.length + 1).fill(0);
  let substringPrev = new Array(haystack.length + 1).fill(0);
  let substringCurr = new Array(haystack.length + 1).fill(0);
  let longestSubstring = 0;
  for (let i = 0; i < q.length; i++) {
    for (let j = 1; j <= haystack.length; j++) {
      const matches = q[i] === haystack[j - 1];
      curr[j] = matches
        ? prev[j - 1] + 1
        : Math.max(prev[j], curr[j - 1]);
      substringCurr[j] = matches ? substringPrev[j - 1] + 1 : 0;
      longestSubstring = Math.max(longestSubstring, substringCurr[j]);
    }
    [prev, curr] = [curr, prev];
    [substringPrev, substringCurr] = [substringCurr, substringPrev];
  }
  return 2 * longestSubstring + prev[haystack.length];
}

// Tile background indicates fuzzy/pinyin hits; mark only actual title text.
function findLongestMatchInTitle(title, q) {
  const text = normalize(title);
  let best = null;
  let length = 0;
  for (let i = 0; i < q.length; i++) {
    for (let j = i + length + 1; j <= q.length; j++) {
      const start = text.indexOf(q.slice(i, j));
      if (start === -1) break;
      length = j - i;
      best = [start, start + length];
    }
  }
  return best;
}
