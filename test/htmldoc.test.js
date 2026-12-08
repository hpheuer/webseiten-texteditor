'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { analyze, instrument, applyChanges } = require('../lib/htmldoc');

const src = `<!DOCTYPE html>
<html><head><title>A &amp; B</title>
<meta name="description" content="Alt">
<script>var x = "<p>nein</p>";</script></head>
<body>
<div class="x"><h1>Titel</h1>
  <p>Text <a href="a.html">Link</a> mehr</p>
  <ul>
    <li>eins</li>
    <li>zwei <b>fett</b></li>
  </ul>
  <ul><li>gemischt<ul><li>innen</li></ul></li></ul>
  <p>offen
</div>
</body></html>`;

const doc = analyze(src);
const inner = (b) => src.slice(b.start, b.end);
assert.deepStrictEqual(doc.blocks.map((b) => b.tag), ['h1', 'p', 'ul', 'ul', 'p']);
assert.strictEqual(inner(doc.blocks[1]), 'Text <a href="a.html">Link</a> mehr');
assert.strictEqual(doc.blocks[3].kind, 'list'); // innere Liste
assert.strictEqual(inner(doc.blocks[4]), 'offen\n');
assert.strictEqual(doc.title.value, 'A & B');
assert.strictEqual(doc.description.value, 'Alt');

assert.strictEqual(applyChanges(doc, {}, { title: 'A & B', description: 'Alt' }), src, 'ohne Änderung identisch');

// Neue Absätze, Löschen eines Blocks, Einfügen direkt vor gelöschtem Block
const src2 = '<body>\n  <h1>T</h1>\n  <p class="x">A</p>\n  <p>B</p>\n</body>';
const d2 = analyze(src2);
assert.strictEqual(
  applyChanges(d2, { blocks: { 2: null }, inserts: { 0: [{ tag: 'p', cls: '', html: 'neu' }], 1: [{ tag: 'p', cls: 'x', html: 'A2' }] } }, {}),
  '<body>\n  <h1>T</h1>\n  <p>neu</p>\n  <p class="x">A</p>\n  <p class="x">A2</p>\n</body>');

// Absätze vor einem Block; Reihenfolge bei gleicher Stelle; vor gelöschtem Block
const src3 = '<body>\n  <ul>\n    <li>x</li>\n  </ul>\n  <h2>Was</h2>\n  <p>A</p><p>B</p>\n</body>';
const d3 = analyze(src3);
assert.deepStrictEqual(d3.blocks.map((b) => b.tag), ['ul', 'h2', 'p', 'p']);
const P = (html) => ({ tag: 'p', cls: '', html });
assert.strictEqual(applyChanges(d3, { before: { 1: [P('v1'), P('v2')] } }, {}),
  '<body>\n  <ul>\n    <li>x</li>\n  </ul>\n  <p>v1</p>\n  <p>v2</p>\n  <h2>Was</h2>\n  <p>A</p><p>B</p>\n</body>');
assert.strictEqual(applyChanges(d3, { inserts: { 1: [P('nach')] }, before: { 2: [P('vor')] } }, {}),
  '<body>\n  <ul>\n    <li>x</li>\n  </ul>\n  <h2>Was</h2>\n  <p>nach</p>\n  <p>vor</p>\n  <p>A</p><p>B</p>\n</body>');
assert.strictEqual(applyChanges(d3, { blocks: { 1: null }, before: { 1: [P('statt')] } }, {}),
  '<body>\n  <ul>\n    <li>x</li>\n  </ul>\n  <p>statt</p>\n  <p>A</p><p>B</p>\n</body>');
assert.strictEqual(applyChanges(d3, { before: { 3: [P('mitte')] } }, {}),
  '<body>\n  <ul>\n    <li>x</li>\n  </ul>\n  <h2>Was</h2>\n  <p>A</p><p>mitte</p><p>B</p>\n</body>');

const out = applyChanges(doc, { blocks: { 1: 'Neu' } }, { title: 'C < D', description: 'Sag "hi"' });
assert.ok(out.includes('<p>Neu</p>'));
assert.ok(out.includes('<title>C &lt; D</title>'));
assert.ok(out.includes('content="Sag &quot;hi&quot;"'));
assert.strictEqual(out.replace('Neu', 'Text <a href="a.html">Link</a> mehr').replace('C &lt; D', 'A &amp; B').replace('Sag &quot;hi&quot;', 'Alt'), src);

const shown = instrument(doc);
assert.ok(!shown.includes('<script>'));
assert.ok(shown.includes('<p data-wte-id="1">Text'));

// echte Seiten im Arbeitsordner, falls vorhanden
const site = process.argv[2];
if (site) {
  for (const f of fs.readdirSync(site).filter((f) => f.endsWith('.html'))) {
    const t = fs.readFileSync(path.join(site, f), 'utf8');
    const d = analyze(t);
    assert.strictEqual(applyChanges(d, {}, {}), t);
    console.log(`${f}: ${d.blocks.length} Blöcke, Titel: ${d.title ? 'ja' : 'nein'}, Beschreibung: ${d.description ? 'ja' : 'nein'}`);
    for (const b of d.blocks) console.log(`  ${b.id} <${b.tag}> ${t.slice(b.start, b.end).replace(/\s+/g, ' ').slice(0, 70)}`);
  }
}
console.log('OK');
