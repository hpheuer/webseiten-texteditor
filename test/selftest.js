'use strict';
// Start: electron . --selftest <Ordner mit KOPIE der Webseite>
// Simuliert echte Tastatureingaben, speichert und gibt den Unterschied aus.
const fs = require('fs');
const path = require('path');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = async function selftest({ win, view, st, save, app }) {
  const wc = view.webContents;
  wc.on('console-message', (e) => console.log('[Seite]', e.message));
  const before = fs.readFileSync(path.join(st.root, st.rel), 'utf8');
  try {
    await wait(800);
    const caret = (sel, atEnd = true) => wc.executeJavaScript(`(() => { try {
      const el = document.querySelector(${JSON.stringify(sel)});
      el.closest('[data-wte-id]').focus();
      const r = document.createRange(); r.selectNodeContents(el); r.collapse(${!atEnd});
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); return el.textContent;
    } catch (e) { console.log('caret ' + ${JSON.stringify(sel)} + ': ' + e.message); } })()`);
    wc.focus();

    // 1. Text an Überschrift anhängen
    await caret('h1');
    await wc.insertText(' – jetzt erst recht');
    // 2. Neuer Listenpunkt nach dem ersten Punkt der Liste "Was ich kann"
    await caret('#angebot li');
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
    wc.sendInputEvent({ type: 'char', keyCode: '\r' });
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
    await wait(100);
    await wc.insertText('Neuer Punkt');
    // 3. Wort fett machen
    await wc.executeJavaScript(`(() => {
      const p = document.querySelector('main > p'); p.focus();
      const t = p.firstChild; const i = t.data.indexOf('automatisiert');
      const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 'automatisiert'.length);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    })()`);
    await wait(100);
    wc.send('format', 'bold');
    const key = async (keyCode, modifiers = []) => {
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      if (keyCode === 'Return') wc.sendInputEvent({ type: 'char', keyCode: '\r', modifiers });
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await wait(100);
    };
    // 4. Zeilenumbruch mit Umschalt+Enter im Absatz
    await caret('main > p');
    await key('Return', ['shift']);
    await wc.insertText('Zweite Zeile.');
    // 5. Absatz teilen: Enter vor "KI macht"
    await wc.executeJavaScript(`(() => {
      const p = document.querySelector('main > p'); p.focus();
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let t;
      while ((t = w.nextNode())) { const i = t.data.indexOf('KI macht'); if (i >= 0) {
        const r = document.createRange(); r.setStart(t, i); r.collapse(true);
        const s = getSelection(); s.removeAllRanges(); s.addRange(r); return; } }
    })()`);
    await key('Return');
    // 6. Neue Absätze nach der Überschrift "Euro, BTC …"; leerer Absatz per Rücktaste wieder weg
    await caret('#bezahlung h3');
    await key('Return');
    await wc.insertText('Erster neuer Absatz.');
    await key('Return');
    await wc.insertText('Zweiter neuer Absatz.');
    await key('Return');
    await key('Backspace');
    await wc.insertText(' Ende.');
    // 7. Absatz vor einer Überschrift, deren Vorgänger eine Liste ist
    await caret('#angebot h2', false);
    await key('Return');
    await wc.insertText('Vor der Überschrift.');
    // 8. Leeren Absatz vor einer Überschrift per Rücktaste wieder entfernen
    await caret('#bezahlung h3', false);
    await key('Return');
    await key('Backspace');
    // 9. Seitentitel
    st.meta.title = 'Neuer Titel & mehr';
    await wait(300);

    const img = await win.webContents.capturePage();
    const shot = await wc.capturePage();
    const outDir = process.env.WTE_SHOTS || app.getPath('temp');
    fs.writeFileSync(path.join(outDir, 'wte-toolbar.png'), img.toPNG());
    fs.writeFileSync(path.join(outDir, 'wte-page.png'), shot.toPNG());

    const ok = await save();
    const after = fs.readFileSync(path.join(st.root, st.rel), 'utf8');
    const a = before.split('\n'), b = after.split('\n');
    console.log('SAVE', ok, 'Zeilen vorher', a.length, 'nachher', b.length);
    // einfacher Zeilen-Diff (Präfix/Suffix)
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    let j = 0; while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
    console.log('--- alt (Zeilen', i + 1, '-', a.length - j, ')');
    console.log(a.slice(i, a.length - j).join('\n'));
    console.log('+++ neu');
    console.log(b.slice(i, b.length - j).join('\n'));
  } catch (e) {
    console.error('SELFTEST FEHLER', e);
  }
  app.exit(0);
};
