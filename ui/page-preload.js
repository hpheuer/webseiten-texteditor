'use strict';
// Läuft in der angezeigten Webseite: macht Textbereiche editierbar und liefert Änderungen.
const { ipcRenderer } = require('electron');

const blocks = new Map();       // id -> { el, kind: 'text' | 'list', orig }
const origEls = new WeakSet();  // Elemente, die schon beim Laden existierten
let lastRange = null;
let dirty = false;

const CSS = `
[data-wte-id] { cursor: text; }
[data-wte-id]:hover { outline: 1px dashed rgba(37,99,235,.7); outline-offset: 2px; }
[data-wte-id]:focus { outline: 2px solid #2563eb; outline-offset: 2px; }
[data-wte-id].wte-changed { outline: 2px solid #f59e0b; outline-offset: 2px; }
`;

function blockOf(node) {
  const el = node && (node.nodeType === 1 ? node : node.parentElement);
  const b = el && el.closest('[data-wte-id]');
  return b ? blocks.get(b.getAttribute('data-wte-id')) : null;
}

const changed = (b) => b.isNew || b.el.innerHTML !== b.orig;

function check(b) {
  if (b) b.el.classList.toggle('wte-changed', changed(b));
  const d = [...blocks.values()].some(changed);
  if (d !== dirty) { dirty = d; ipcRenderer.send('page:dirty', d); }
}

// ---------- Neue Absätze ----------
let newCounter = 0;
const PARA_HOST = /^(P|H[1-6])$/;
const ownClasses = (el) => [...el.classList].filter((c) => c !== 'wte-changed').join(' ');

// Neuer Absatz neben dem Block ref. Jeder neue Absatz gehört zu einem Original-Block (anchor)
// und steht davor oder danach (pos); daraus ergibt sich beim Speichern die Stelle im Quelltext.
function addParagraph(ref, before, cls) {
  const p = document.createElement('p');
  if (cls) p.className = cls;
  const id = 'n' + (++newCounter);
  const anchor = ref.isNew ? ref.anchor : ref.id;
  const pos = ref.isNew ? ref.pos : (before ? 'before' : 'after');
  p.setAttribute('data-wte-id', id);
  p.setAttribute('data-wte-new', '');
  p.setAttribute('data-wte-anchor', anchor);
  p.setAttribute('data-wte-pos', pos);
  p.contentEditable = 'true';
  p.spellcheck = true;
  if (before) ref.el.before(p); else ref.el.after(p);
  const b = { id, el: p, kind: 'text', orig: null, isNew: true, anchor, pos };
  blocks.set(id, b);
  return b;
}

// Leere Elemente brauchen ein <br>, sonst haben sie keine Höhe und keinen Cursor
function placeholder(el) {
  if (!el.textContent && !el.querySelector('img, br')) el.appendChild(document.createElement('br'));
}

function caretAt(el, node, offset) {
  el.focus();
  const r = document.createRange();
  if (node) r.setStart(node, offset); else { r.selectNodeContents(el); r.collapse(true); }
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

// Enter in Absatz oder Überschrift: neuer Absatz dahinter (bei Absätzen mit dem Rest ab Cursor).
// Steht der Cursor ganz am Anfang eines nicht leeren Elements: neuer leerer Absatz davor.
function splitParagraph(b) {
  const sel = getSelection();
  if (!sel.rangeCount) return;
  const heading = b.el.tagName !== 'P';
  const cls = heading ? '' : ownClasses(b.el);
  if (sel.isCollapsed && atStart(b.el) && !isEmpty(b.el)) {
    const nb = addParagraph(b, true, cls);
    placeholder(nb.el);
    caretAt(nb.el);
    check(nb);
    return;
  }
  const r = sel.getRangeAt(0);
  r.deleteContents();
  const nb = addParagraph(b, false, cls);
  if (!heading) {
    const tail = document.createRange();
    tail.setStart(r.endContainer, r.endOffset);
    tail.setEnd(b.el, b.el.childNodes.length);
    nb.el.appendChild(tail.extractContents());
    // Leerzeichen an der Trennstelle entfernen
    const edgeText = (el, last) => {
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let t, found = null;
      while ((t = w.nextNode())) { if (/\S/.test(t.data)) { found = t; if (!last) break; } }
      return found;
    };
    const a = edgeText(b.el, true);
    if (a) a.data = a.data.replace(/[ \t ]+$/, '');
    const z = edgeText(nb.el, false);
    if (z) z.data = z.data.replace(/^[ \t ]+/, '');
  }
  placeholder(b.el);
  placeholder(nb.el);
  caretAt(nb.el);
  check(b);
  check(nb);
}

// Rücktaste am Anfang eines neuen Absatzes: mit dem vorherigen Block zusammenführen
function mergeIntoPrevious(b) {
  const prevEl = b.el.previousElementSibling;
  const prev = prevEl && blocks.get(prevEl.getAttribute('data-wte-id') || '');
  if (!prev || prev.kind !== 'text') return false;
  if (prevEl.childNodes.length === 1 && prevEl.firstChild.nodeName === 'BR') prevEl.firstChild.remove();
  const anchor = prevEl.lastChild;
  const onlyBr = b.el.childNodes.length === 1 && b.el.firstChild.nodeName === 'BR';
  if (!onlyBr) while (b.el.firstChild) prevEl.appendChild(b.el.firstChild);
  b.el.remove();
  blocks.delete(b.id);
  placeholder(prevEl);
  if (anchor && anchor.parentNode === prevEl) {
    caretAt(prevEl, prevEl, [...prevEl.childNodes].indexOf(anchor) + 1);
  } else caretAt(prevEl);
  check(prev);
  return true;
}

function atStart(el) {
  const sel = getSelection();
  if (!sel.rangeCount || !sel.isCollapsed) return false;
  const r = document.createRange();
  r.setStart(el, 0);
  r.setEnd(sel.anchorNode, sel.anchorOffset);
  return !r.toString().length && !r.cloneContents().querySelector('img');
}

function init() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  for (const el of document.querySelectorAll('[data-wte-id]')) {
    const kind = el.tagName === 'UL' || el.tagName === 'OL' ? 'list' : 'text';
    el.contentEditable = 'true';
    el.spellcheck = true;
    const id = el.getAttribute('data-wte-id');
    blocks.set(id, { id, el, kind, orig: el.innerHTML });
    el.querySelectorAll('*').forEach((n) => origEls.add(n));
  }
  document.execCommand('styleWithCSS', false, false);
  ipcRenderer.send('page:dirty', false);
}

// ---------- Eingabe ----------
document.addEventListener('input', (e) => check(blockOf(e.target)), true);

document.addEventListener('keydown', (e) => {
  const b = blockOf(e.target);
  if (!b) return;
  if (e.key === 'Backspace' && b.isNew && atStart(b.el)) {
    if (mergeIntoPrevious(b)) { e.preventDefault(); return; }
    // Vorher steht kein Textblock (z. B. eine Liste): leeren neuen Absatz einfach entfernen
    if (isEmpty(b.el)) {
      e.preventDefault();
      const next = blockOf(b.el.nextElementSibling) || blocks.get(b.anchor);
      b.el.remove();
      blocks.delete(b.id);
      if (next) caretAt(next.el);
      check(next);
    }
    return;
  }
  if (e.key !== 'Enter') return;
  // Absatz/Überschrift: Enter = neuer Absatz, Umschalt+Enter = Zeilenumbruch.
  // Listen: Enter = neuer Punkt. Andere Bereiche: Zeilenumbruch.
  if (b.kind === 'text' && !e.shiftKey && PARA_HOST.test(b.el.tagName)) {
    e.preventDefault();
    splitParagraph(b);
    return;
  }
  if (b.kind === 'text' || e.shiftKey) {
    e.preventDefault();
    document.execCommand('insertLineBreak');
  }
}, true);

document.addEventListener('paste', (e) => {
  const b = blockOf(e.target);
  if (!b) return;
  e.preventDefault();
  const text = (e.clipboardData.getData('text/plain') || '').replace(/\r/g, '');
  if (b.kind === 'text') {
    document.execCommand('insertText', false, text.replace(/\s*\n\s*/g, ' '));
  } else {
    text.split(/\n+/).forEach((line, i) => {
      if (i) document.execCommand('insertParagraph');
      document.execCommand('insertText', false, line);
    });
  }
  check(b);
}, true);

document.addEventListener('drop', (e) => e.preventDefault(), true);

// Links nicht verfolgen; Strg+Klick öffnet die Zielseite
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[href]');
  if (!a) return;
  e.preventDefault();
  if (e.ctrlKey) ipcRenderer.send('page:link', a.href);
}, true);
document.addEventListener('submit', (e) => e.preventDefault(), true);

// Link unter dem Cursor an die Werkzeugleiste melden (Rohwert des href-Attributs)
let lastLinkHref;
function reportLink(range) {
  const anc = range ? range.commonAncestorContainer : null;
  const el = anc && (anc.nodeType === 1 ? anc : anc.parentElement);
  const a = el && el.closest('a[href]');
  const href = a && blockOf(a) ? a.getAttribute('href') : null;
  if (href !== lastLinkHref) { lastLinkHref = href; ipcRenderer.send('page:link-at', href); }
}

document.addEventListener('selectionchange', () => {
  const sel = document.getSelection();
  if (sel.rangeCount && blockOf(sel.anchorNode)) {
    lastRange = sel.getRangeAt(0).cloneRange();
    reportLink(lastRange);
  }
});

// Tooltip mit dem Linkziel beim Überfahren. Eigenes Element außerhalb von <body>,
// damit es weder vom CSS der Seite erfasst wird noch in gespeichertes HTML gerät.
let tip = null;
function showTip(a, x, y) {
  if (!tip) {
    tip = document.createElement('wte-tip');
    tip.style.cssText = 'all:initial;position:fixed;z-index:2147483647;pointer-events:none;max-width:60vw;' +
      'padding:3px 7px;border-radius:4px;background:#222;color:#fff;font:12px "Segoe UI",sans-serif;' +
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 2px 6px rgba(0,0,0,.3)';
    document.documentElement.appendChild(tip);
  }
  tip.textContent = a.getAttribute('href') + '   (Strg+Klick öffnet)';
  tip.style.display = 'block';
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(4, Math.min(x + 12, innerWidth - r.width - 4)) + 'px';
  tip.style.top = (y + 20 + r.height > innerHeight ? y - r.height - 8 : y + 20) + 'px';
}
const hideTip = () => { if (tip) tip.style.display = 'none'; };
document.addEventListener('mousemove', (e) => {
  const a = e.target.closest && e.target.closest('a[href]');
  if (a) showTip(a, e.clientX, e.clientY); else hideTip();
}, true);
document.addEventListener('mouseleave', hideTip);
document.addEventListener('scroll', hideTip, true);

// ---------- Formatierung aus der Werkzeugleiste ----------
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

ipcRenderer.on('format', (_e, cmd, arg) => {
  if (!lastRange) return;
  const b = blockOf(lastRange.startContainer);
  if (!b) return;
  b.el.focus();
  const sel = document.getSelection();
  sel.removeAllRanges();
  sel.addRange(lastRange);
  if (cmd === 'link') {
    const anc = lastRange.commonAncestorContainer;
    const a = (anc.nodeType === 1 ? anc : anc.parentElement).closest('a');
    if (a && b.el.contains(a)) a.setAttribute('href', arg);
    else if (lastRange.collapsed) document.execCommand('insertHTML', false, `<a href="${esc(arg)}">${esc(arg)}</a>`);
    else document.execCommand('createLink', false, arg);
  } else {
    document.execCommand(cmd);
  }
  check(b);
  const s = document.getSelection();
  lastLinkHref = undefined;
  reportLink(s.rangeCount ? s.getRangeAt(0) : null);
});

// ---------- Bereinigen und Abliefern ----------
const BLOCKISH = /^(DIV|P|H[1-6]|BLOCKQUOTE|SECTION|ARTICLE|PRE|UL|OL|LI|TABLE)$/;

function unwrap(el) {
  while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
  el.remove();
}

function removeWithIndent(el) {
  const p = el.previousSibling;
  if (p && p.nodeType === 3 && !/\S/.test(p.data)) p.remove();
  el.remove();
}

const isEmpty = (el) => !el.textContent.replace(/ /g, ' ').trim() && !el.querySelector('img');

function clean(b) {
  const clone = b.el.cloneNode(true);
  clone.classList.remove('wte-changed');
  const fresh = new Set();
  (function pair(a, c) {
    for (let i = 0; i < a.childNodes.length; i++) {
      const x = a.childNodes[i];
      if (x.nodeType !== 1) continue;
      if (!origEls.has(x)) fresh.add(c.childNodes[i]);
      pair(x, c.childNodes[i]);
    }
  })(b.el, clone);

  for (const el of [...clone.querySelectorAll('*')].reverse()) {
    if (!fresh.has(el)) continue;
    el.removeAttribute('style');
    if (el.tagName === 'SPAN' || el.tagName === 'FONT') { unwrap(el); continue; }
    if (el.tagName === 'LI' && el.parentNode === clone && b.kind === 'list') continue;
    if (BLOCKISH.test(el.tagName)) {
      if (b.kind === 'list' && el.parentNode === clone) {
        const li = document.createElement('li');
        while (el.firstChild) li.appendChild(el.firstChild);
        el.replaceWith(li);
        fresh.add(li);
      } else {
        if (el.previousSibling) el.parentNode.insertBefore(document.createElement('br'), el);
        unwrap(el);
      }
    }
  }

  const trimTrailingBr = (el) => {
    let last = el.lastChild;
    while (last && last.nodeType === 3 && !/\S/.test(last.data)) last = last.previousSibling;
    if (last && last.nodeName === 'BR' && fresh.has(last)) last.remove();
  };

  if (b.kind === 'list') {
    for (const n of [...clone.childNodes]) {
      if (n.nodeType === 3 && /\S/.test(n.data)) {
        const li = document.createElement('li');
        n.replaceWith(li);
        li.appendChild(n);
        fresh.add(li);
      }
    }
    const ws = [...clone.childNodes].find((n) => n.nodeType === 3 && /\n/.test(n.data) && !/\S/.test(n.data));
    const indent = ws ? '\n' + ws.data.split('\n').pop() : '';
    for (const li of [...clone.children]) {
      trimTrailingBr(li);
      if (isEmpty(li)) { removeWithIndent(li); continue; }
      const p = li.previousSibling;
      if (indent && fresh.has(li) && p && p.nodeType === 1) clone.insertBefore(document.createTextNode(indent), li);
    }
  } else {
    trimTrailingBr(clone);
  }

  // Von Chromium eingefügte geschützte Leerzeichen zurückwandeln
  return clone.innerHTML
    .replace(/&nbsp;(?=<|$| )/g, ' ')
    .replace(/ &nbsp;/g, '  ')
    .replace(/(\S) {2,}/g, '$1 ');
}

function isBlank(html) {
  const t = document.createElement('div');
  t.innerHTML = html;
  return isEmpty(t);
}

// Ergebnis: { blocks: { id: html | null (löschen) },
//             inserts: { id: [{ tag, cls, html }] }  (neue Absätze danach),
//             before:  { id: [{ tag, cls, html }] }  (neue Absätze davor) }
function newParas(id, pos) {
  const paras = [];
  for (const n of document.querySelectorAll(`[data-wte-new][data-wte-anchor="${id}"][data-wte-pos="${pos}"]`)) {
    const html = clean(blocks.get(n.getAttribute('data-wte-id')));
    if (!isBlank(html)) paras.push({ tag: 'p', cls: ownClasses(n), html });
  }
  return paras;
}

ipcRenderer.on('collect', (_e, reqId) => {
  const out = { blocks: {}, inserts: {}, before: {} };
  for (const [id, b] of blocks) {
    if (b.isNew) continue;
    if (b.el.innerHTML !== b.orig) {
      const html = clean(b);
      out.blocks[id] = isBlank(html) ? null : html;
    }
    const after = newParas(id, 'after');
    if (after.length) out.inserts[id] = after;
    const before = newParas(id, 'before');
    if (before.length) out.before[id] = before;
  }
  ipcRenderer.send('collected', reqId, out);
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
