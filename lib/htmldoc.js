'use strict';
// Analyse einer HTML-Datei mit Quelltext-Positionen.
// Editierbare Blöcke werden als Zeichenbereiche im Original gemerkt, damit beim
// Speichern nur geänderte Bereiche ersetzt werden und der Rest unverändert bleibt.
const { parse } = require('parse5');

const INLINE = new Set([
  'a', 'abbr', 'b', 'bdi', 'bdo', 'br', 'cite', 'code', 'data', 'dfn', 'em', 'i',
  'kbd', 'mark', 'q', 's', 'samp', 'small', 'span', 'strong', 'sub', 'sup', 'time',
  'u', 'var', 'wbr', 'img', 'label', 'del', 'ins',
]);
const SKIP = new Set([
  'script', 'style', 'noscript', 'template', 'svg', 'math', 'iframe', 'textarea',
  'select', 'object', 'canvas', 'video', 'audio', 'picture',
]);

const isEl = (n) => !!n.tagName;
const isText = (n) => n.nodeName === '#text';
const kids = (n) => n.childNodes || [];

function inlineOnly(el) {
  for (const c of kids(el)) {
    if (isText(c) || c.nodeName === '#comment') continue;
    if (!isEl(c) || !INLINE.has(c.tagName) || !c.sourceCodeLocation) return false;
    if (!inlineOnly(c)) return false;
  }
  return true;
}

function hasText(el) {
  return kids(el).some((c) => (isText(c) ? /\S/.test(c.value) : isEl(c) && hasText(c)));
}

function editableList(el) {
  if (el.tagName !== 'ul' && el.tagName !== 'ol') return false;
  let n = 0;
  for (const c of kids(el)) {
    if (isText(c)) { if (/\S/.test(c.value)) return false; continue; }
    if (c.nodeName === '#comment') continue;
    if (c.tagName !== 'li' || !c.sourceCodeLocation || !inlineOnly(c)) return false;
    n++;
  }
  return n > 0;
}

function innerRange(el) {
  const loc = el.sourceCodeLocation;
  if (!loc || !loc.startTag) return null;
  const start = loc.startTag.endOffset;
  let end;
  if (loc.endTag) end = loc.endTag.startOffset;
  else {
    const last = kids(el)[kids(el).length - 1];
    if (last && !last.sourceCodeLocation) return null;
    end = last ? last.sourceCodeLocation.endOffset : start;
  }
  return { start, end, tagEnd: loc.startTag.endOffset };
}

function analyze(text) {
  const ast = parse(text, { sourceCodeLocationInfo: true });
  const blocks = [];
  const scripts = [];
  let title = null;
  let description = null;

  function scan(node) {
    for (const c of kids(node)) {
      if (!isEl(c)) continue;
      const loc = c.sourceCodeLocation;
      if (c.tagName === 'script') {
        if (loc) scripts.push({ start: loc.startOffset, end: loc.endOffset });
        continue;
      }
      if (c.tagName === 'title' && !title) {
        const r = innerRange(c);
        if (r) title = { start: r.start, end: r.end, value: kids(c).map((t) => t.value || '').join('') };
        continue;
      }
      if (c.tagName === 'meta' && !description) {
        const name = (c.attrs.find((a) => a.name === 'name') || {}).value;
        const content = c.attrs.find((a) => a.name === 'content');
        if (name && name.toLowerCase() === 'description' && content && loc && loc.attrs && loc.attrs.content) {
          description = { start: loc.attrs.content.startOffset, end: loc.attrs.content.endOffset, value: content.value };
        }
        continue;
      }
      if (c.tagName === 'head') { scan(c); continue; }
      if (SKIP.has(c.tagName)) continue;
      if (loc && loc.startTag && c.tagName !== 'body' && c.tagName !== 'html') {
        const list = editableList(c);
        if (list || (inlineOnly(c) && hasText(c))) {
          const r = innerRange(c);
          // Selbstschließende Start-Tags (<p/>) haben keinen Inhalt im Quelltext
          if (r && text[r.tagEnd - 2] !== '/') {
            const outerStart = loc.startOffset;
            const outerEnd = loc.endTag ? loc.endTag.endOffset : r.end;
            const lineStart = text.lastIndexOf('\n', outerStart - 1) + 1;
            const lead = text.slice(lineStart, outerStart);
            const ownLine = /^[ \t]*$/.test(lead);
            // Beim Löschen die ganze Zeile samt vorangehendem Zeilenumbruch entfernen
            let delStart = outerStart;
            if (ownLine && lineStart > 0) delStart = lineStart - 1 - (text[lineStart - 2] === '\r' ? 1 : 0);
            blocks.push({
              id: blocks.length, tag: c.tagName, kind: list ? 'list' : 'text', ...r,
              outerStart, outerEnd, delStart, indent: ownLine ? lead : '', ownLine: ownLine && lineStart > 0,
            });
            continue;
          }
        }
      }
      scan(c);
    }
  }
  scan(ast);
  return { text, blocks, scripts, title, description };
}

function applyEdits(text, edits) {
  // Bei gleicher Position zuerst löschen, dann einfügen
  edits.sort((a, b) => b.pos - a.pos || b.del - a.del);
  let out = text;
  for (const e of edits) out = out.slice(0, e.pos) + e.ins + out.slice(e.pos + e.del);
  return out;
}

// Version für die Anzeige: Blöcke markieren, Skripte entfernen.
function instrument(doc) {
  const edits = [];
  for (const b of doc.blocks) edits.push({ pos: b.tagEnd - 1, del: 0, ins: ` data-wte-id="${b.id}"` });
  for (const s of doc.scripts) edits.push({ pos: s.start, del: s.end - s.start, ins: '' });
  return applyEdits(doc.text, edits);
}

const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escText(s).replace(/"/g, '&quot;');

// changes.blocks:  { blockId: neuesInnerHTML | null }  (null = Element löschen)
// changes.inserts: { blockId: [{ tag, cls, html }] }   (neue Absätze nach dem Element)
// changes.before:  { blockId: [{ tag, cls, html }] }   (neue Absätze vor dem Element)
// meta: { title, description }
function applyChanges(doc, changes, meta) {
  const edits = [];
  const block = (id) => {
    const b = doc.blocks[Number(id)];
    if (!b) throw new Error(`Unbekannter Block ${id}`);
    return b;
  };
  const eol = doc.text.includes('\r\n') ? '\r\n' : '\n';
  const element = (p) => {
    if (!/^(p|h[1-6])$/.test(p.tag)) throw new Error(`Unzulässiges Element ${p.tag}`);
    const cls = p.cls ? ` class="${escAttr(p.cls)}"` : '';
    return `<${p.tag}${cls}>${p.html}</${p.tag}>`;
  };
  for (const [id, html] of Object.entries((changes && changes.blocks) || {})) {
    const b = block(id);
    if (html === null) edits.push({ pos: b.delStart, del: b.outerEnd - b.delStart, ins: '' });
    else edits.push({ pos: b.start, del: b.end - b.start, ins: html });
  }
  // Einfügungen an derselben Position: die zuletzt angewandte landet vorne.
  // Daher erst "davor"-Absätze eines Blocks, dann "danach"-Absätze des vorherigen Blocks eintragen.
  for (const [id, paras] of Object.entries((changes && changes.before) || {})) {
    const b = block(id);
    if (b.ownLine) {
      // als eigene Zeilen vor der Zeile des Elements (vor deren Zeilenumbruch)
      edits.push({ pos: b.delStart, del: 0, ins: paras.map((p) => `${eol}${b.indent}${element(p)}`).join('') });
    } else {
      edits.push({ pos: b.outerStart, del: 0, ins: paras.map(element).join('') });
    }
  }
  for (const [id, paras] of Object.entries((changes && changes.inserts) || {})) {
    const b = block(id);
    edits.push({ pos: b.outerEnd, del: 0, ins: paras.map((p) => `${eol}${b.indent}${element(p)}`).join('') });
  }
  if (meta && doc.title && typeof meta.title === 'string' && meta.title !== doc.title.value) {
    edits.push({ pos: doc.title.start, del: doc.title.end - doc.title.start, ins: escText(meta.title) });
  }
  if (meta && doc.description && typeof meta.description === 'string' && meta.description !== doc.description.value) {
    const d = doc.description;
    edits.push({ pos: d.start, del: d.end - d.start, ins: `content="${escAttr(meta.description)}"` });
  }
  return applyEdits(doc.text, edits);
}

module.exports = { analyze, instrument, applyChanges };
