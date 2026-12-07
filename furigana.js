import {uiReadings} from './ui-readings.js';

const kanji = /[\p{Script=Han}々]/u;
const runPattern = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}々ー]+/gu;
const ignored = 'ruby, script, style, textarea, datalist, [contenteditable]';

export function readingParts(text, table, maximum) {
  const result = [];
  let previous = 0;
  for (const match of text.matchAll(runPattern)) {
    const run = match[0];
    if (!kanji.test(run)) continue;
    if (match.index > previous) result.push([text.slice(previous, match.index)]);
    for (let i = 0; i < run.length;) {
      let end = Math.min(i + maximum, run.length);
      let reading;
      while (end > i) {
        const surface = run.slice(i, end);
        reading = Object.hasOwn(table, surface) ? table[surface] : undefined;
        if (reading) break;
        end--;
      }
      if (reading) result.push([run.slice(i, end), reading]);
      else result.push([run[i]]);
      i = reading ? end : i + 1;
    }
    previous = match.index + run.length;
  }
  if (previous < text.length) result.push([text.slice(previous)]);
  return result;
}

export function showFurigana(catalogReadings = {}) {
  const table = {...catalogReadings, ...uiReadings};
  const max = Object.keys(table).reduce((length, word) => Math.max(length, word.length), 1);
  const pending = new Set();
  const observedText = new WeakMap();
  let scheduled = false;

  function annotate(textNode) {
    const parent = textNode.parentElement;
    const text = textNode.data;
    if (!parent || parent.closest(ignored) || !kanji.test(text) || observedText.get(textNode) === text) return;
    const parts = readingParts(text, table, max);
    if (!parts.some(([, reading]) => reading)) return;
    if (parent.tagName === 'OPTION') {
      parent.dataset.baseText = text;
      textNode.data = parts.map(([surface, reading]) => reading ? surface + '（' + reading + '）' : surface).join('');
      observedText.set(textNode, textNode.data);
      return;
    }
    const fragment = document.createDocumentFragment();
    let plain = '';
    for (const [surface, reading] of parts) {
      if (!reading) {
        plain += surface;
        continue;
      }
      if (plain) fragment.append(plain);
      plain = '';
      const ruby = document.createElement('ruby');
      const rt = document.createElement('rt');
      rt.setAttribute('aria-hidden', 'true');
      rt.dataset.reading = reading;
      ruby.append(surface, rt);
      fragment.append(ruby);
    }
    if (plain) fragment.append(plain);
    textNode.replaceWith(fragment);
  }

  function flush() {
    scheduled = false;
    const batch = [...pending];
    pending.clear();
    for (const root of batch) {
      if (!root.isConnected) continue;
      if (root.nodeType === Node.TEXT_NODE) {
        annotate(root);
      } else if (root.nodeType === Node.ELEMENT_NODE && !root.closest(ignored)) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        const texts = [];
        while (walker.nextNode()) texts.push(walker.currentNode);
        for (const text of texts) annotate(text);
      }
    }
  }

  const observer = new MutationObserver(mutations => {
    for (const mutation of mutations) {
      if (mutation.type === 'characterData') pending.add(mutation.target);
      else for (const child of mutation.addedNodes) pending.add(child);
    }
    if (!scheduled && pending.size) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  });
  observer.observe(document.body, {subtree: true, childList: true, characterData: true});
  pending.add(document.body);
  flush();
}
