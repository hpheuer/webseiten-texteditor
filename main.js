'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, dialog, Menu, protocol, net, shell, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const htmldoc = require('./lib/htmldoc');

const TOOLBAR_HEIGHT = 92;
const REPO_URL = 'https://github.com/hpheuer/webseiten-texteditor';
const SELFTEST = process.argv.includes('--selftest');

protocol.registerSchemesAsPrivileged([
  { scheme: 'site', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

// ---------- Einstellungen ----------
const cfgFile = () => path.join(app.getPath('userData'), 'config.json');
function loadCfg() { try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch { return {}; } }
function saveCfg() { fs.mkdirSync(path.dirname(cfgFile()), { recursive: true }); fs.writeFileSync(cfgFile(), JSON.stringify(cfg, null, 2)); }
let cfg = {};
if (SELFTEST) app.setPath('userData', path.join(app.getPath('temp'), 'webseiten-texteditor-selftest'));

// ---------- Zustand ----------
let win, view;
const st = {
  root: null,      // Ordner der Webseite
  files: [],       // relative Pfade der HTML-Dateien
  rel: null,       // aktuelle Datei
  doc: null,       // Ergebnis von htmldoc.analyze
  bom: false,
  pageDirty: false,
  meta: { title: null, description: null },
};
const metaDirty = () => !!st.doc && (
  (st.doc.title && st.meta.title !== st.doc.title.value) ||
  (st.doc.description && st.meta.description !== st.doc.description.value));
const isDirty = () => st.pageDirty || metaDirty();

function listHtml(root) {
  const out = [];
  (function walk(dir, prefix) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      if (e.isDirectory()) walk(path.join(dir, e.name), prefix + e.name + '/');
      else if (/\.html?$/i.test(e.name)) out.push(prefix + e.name);
    }
  })(root, '');
  return out.sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b, 'de')));
}

// Fenster existiert und ist nicht zerstört (beim Beenden senden die Seiten noch Nachrichten)
const winAlive = () => win && !win.isDestroyed() && !win.webContents.isDestroyed();

function sendState(message) {
  if (!winAlive()) return;
  win.webContents.send('state', {
    root: st.root, files: st.files, rel: st.rel, dirty: isDirty(),
    title: st.doc && st.doc.title ? st.meta.title : null,
    description: st.doc && st.doc.description ? st.meta.description : null,
    message: message || null,
  });
  win.setTitle(`${isDirty() ? '● ' : ''}${st.rel || ''}${st.rel ? ' – ' : ''}Webseiten-Texteditor`);
}

function resolveInRoot(rel) {
  const full = path.resolve(st.root, rel);
  if (full !== st.root && !full.startsWith(st.root + path.sep)) throw new Error('Pfad außerhalb des Ordners');
  return full;
}

function readHtml(full) {
  let text = fs.readFileSync(full, 'utf8');
  const bom = text.charCodeAt(0) === 0xfeff;
  if (bom) text = text.slice(1);
  return { text, bom };
}

// ---------- Datei laden ----------
async function openFile(rel, scrollY) {
  const { text, bom } = readHtml(resolveInRoot(rel));
  st.rel = rel;
  st.doc = htmldoc.analyze(text);
  st.bom = bom;
  st.pageDirty = false;
  st.meta = {
    title: st.doc.title ? st.doc.title.value : null,
    description: st.doc.description ? st.doc.description.value : null,
  };
  cfg.lastFile = rel; saveCfg();
  sendState(`${st.doc.blocks.length} Textbereiche`);
  const url = 'site://root/' + rel.split('/').map(encodeURIComponent).join('/');
  await view.webContents.loadURL(url);
  if (scrollY) await view.webContents.executeJavaScript(`window.scrollTo(0, ${Number(scrollY) || 0})`);
}

async function openFolder(root) {
  if (!fs.existsSync(root)) return;
  st.root = path.resolve(root);
  st.files = listHtml(st.root);
  cfg.root = st.root; saveCfg();
  if (!st.files.length) { st.rel = null; st.doc = null; sendState('Keine HTML-Dateien im Ordner'); view.webContents.loadURL('about:blank'); return; }
  const rel = st.files.includes(cfg.lastFile) ? cfg.lastFile : st.files[0];
  await openFile(rel);
}

// Fragt bei ungespeicherten Änderungen nach. true = weitermachen.
async function confirmLeave() {
  if (!isDirty()) return true;
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Speichern', 'Verwerfen', 'Abbrechen'], defaultId: 0, cancelId: 2,
    title: 'Ungespeicherte Änderungen', message: `Änderungen an ${st.rel} speichern?`,
  });
  if (r.response === 2) return false;
  if (r.response === 0) return save();
  return true;
}

async function chooseFolder() {
  if (!(await confirmLeave())) return;
  const r = await dialog.showOpenDialog(win, { title: 'Ordner der Webseite wählen', properties: ['openDirectory'], defaultPath: st.root || undefined });
  if (!r.canceled && r.filePaths[0]) await openFolder(r.filePaths[0]);
}

async function switchFile(rel) {
  if (rel === st.rel) return;
  if (!(await confirmLeave())) { sendState(); return; }
  await openFile(rel);
}

// ---------- Speichern ----------
let reqId = 0;
const pending = new Map();
function collect() {
  return new Promise((resolve, reject) => {
    const id = ++reqId;
    pending.set(id, resolve);
    view.webContents.send('collect', id);
    setTimeout(() => { if (pending.delete(id)) reject(new Error('Seite antwortet nicht')); }, 5000);
  });
}
ipcMain.on('collected', (_e, id, changes) => { const r = pending.get(id); if (r) { pending.delete(id); r(changes); } });

function backup(full, text) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dir = path.join(app.getPath('userData'), 'backups', path.basename(st.root));
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${st.rel.replace(/[\\/]/g, '_')}.${stamp}.html`);
  fs.writeFileSync(file, (st.bom ? '' : '') + text, 'utf8');
  return file;
}

async function save() {
  if (!st.doc) return true;
  try {
    const changes = await collect();
    const full = resolveInRoot(st.rel);
    const onDisk = readHtml(full).text;
    if (onDisk !== st.doc.text) {
      const r = await dialog.showMessageBox(win, {
        type: 'warning', buttons: ['Trotzdem speichern', 'Abbrechen'], cancelId: 1,
        message: `${st.rel} wurde außerhalb des Editors geändert.`, detail: 'Beim Speichern werden diese Änderungen überschrieben.',
      });
      if (r.response === 1) return false;
    }
    const out = htmldoc.applyChanges(st.doc, changes, st.meta);
    if (out === onDisk) { st.pageDirty = false; sendState('Keine Änderungen'); return true; }
    backup(full, onDisk);
    fs.writeFileSync(full, (st.bom ? '' : '') + out, 'utf8');
    const y = await view.webContents.executeJavaScript('window.scrollY');
    await openFile(st.rel, y);
    sendState(`Gespeichert ${new Date().toLocaleTimeString('de-DE')}`);
    return true;
  } catch (err) {
    dialog.showErrorBox('Speichern fehlgeschlagen', String(err && err.stack || err));
    return false;
  }
}

async function discard() {
  if (!st.rel) return;
  if (isDirty()) {
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Verwerfen', 'Abbrechen'], cancelId: 1, message: 'Alle ungespeicherten Änderungen verwerfen?' });
    if (r.response === 1) return;
  }
  const y = await view.webContents.executeJavaScript('window.scrollY');
  await openFile(st.rel, y);
}

// ---------- Hochladen ----------
// erst bei Bedarf laden (ssh2 ist groß und wird beim Start nicht gebraucht)
let uploadMod;
const upload = new Proxy({}, { get: (_, k) => (uploadMod ||= require('./lib/upload'))[k] });

function uploadSettings() {
  const s = (cfg.upload || {})[st.root];
  if (!s) return null;
  let password = '';
  try { if (s.pass) password = safeStorage.decryptString(Buffer.from(s.pass, 'base64')); } catch { /* unlesbar */ }
  return { host: s.host, port: s.port, user: s.user, dir: s.dir, password };
}

function storeUploadSettings(s) {
  const old = (cfg.upload || {})[st.root] || {};
  const entry = { host: s.host, port: Number(s.port) || 22, user: s.user, dir: s.dir.replace(/\/+$/, '') || '/' };
  entry.pass = s.password ? safeStorage.encryptString(s.password).toString('base64') : old.pass;
  cfg.upload = { ...(cfg.upload || {}), [st.root]: entry };
  saveCfg();
}

ipcMain.handle('upload:get', () => {
  const s = uploadSettings();
  if (!s) return { host: '', port: 22, user: '', dir: '', hasPassword: false };
  return { host: s.host, port: s.port, user: s.user, dir: s.dir, hasPassword: !!s.password };
});
ipcMain.handle('upload:save', (_e, s) => storeUploadSettings(s));
ipcMain.handle('upload:filezilla', () => upload.fromFileZilla('Strato'));
ipcMain.handle('upload:test', async (_e, s) => {
  try {
    if (!s.password) s.password = (uploadSettings() || {}).password || '';
    return { count: await upload.testConnection(s) };
  } catch (err) { return { error: err.message || String(err) }; }
});

let settingsWin = null;
function openUploadSettings() {
  if (!st.root) return;
  if (settingsWin) { settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    parent: win, modal: true, width: 560, height: 400, resizable: false, minimizable: false, maximizable: false,
    title: 'Upload-Einstellungen', icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'ui', 'upload-preload.js') },
  });
  settingsWin.setMenu(null);
  settingsWin.on('closed', () => { settingsWin = null; });
  settingsWin.loadFile(path.join(__dirname, 'ui', 'upload.html'));
}

let uploading = false;
async function doUpload() {
  if (!st.root || uploading) return;
  const s = uploadSettings();
  if (!s || !s.password || !s.host || !s.user || !s.dir) { openUploadSettings(); return; }
  if (isDirty()) {
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Speichern und hochladen', 'Abbrechen'], cancelId: 1,
      message: 'Es gibt ungespeicherte Änderungen.', detail: 'Hochgeladen wird immer der gespeicherte Stand.',
    });
    if (r.response === 1 || !(await save())) return;
  }
  const files = upload.collectFiles(st.root, st.files);
  const r = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Hochladen', 'Abbrechen'], defaultId: 0, cancelId: 1,
    title: 'Hochladen', message: `${files.length} Dateien nach ${s.host}:${s.dir} hochladen?`,
    detail: files.join('\n') + '\n\nVorhandene Dateien mit gleichem Namen werden überschrieben, andere Dateien auf dem Server bleiben unberührt.',
  });
  if (r.response === 1) return;
  uploading = true;
  try {
    await upload.uploadFiles(s, st.root, files, (i, n, f) => sendState(f ? `Hochladen ${i + 1}/${n}: ${f}` : `Hochgeladen: ${n} Dateien, ${new Date().toLocaleTimeString('de-DE')}`));
  } catch (err) {
    sendState('Hochladen fehlgeschlagen');
    dialog.showErrorBox('Hochladen fehlgeschlagen', err.message || String(err));
  } finally { uploading = false; }
}

// ---------- IPC ----------
ipcMain.on('ui:upload', () => doUpload());
ipcMain.on('ui:upload-settings', () => openUploadSettings());
ipcMain.on('ui:open-folder', () => chooseFolder());
ipcMain.on('ui:open-file', (_e, rel) => switchFile(rel));
ipcMain.on('ui:save', () => save());
ipcMain.on('ui:discard', () => discard());
ipcMain.on('ui:preview', () => { if (st.rel) shell.openPath(resolveInRoot(st.rel)); });
ipcMain.on('ui:meta', (_e, meta) => { Object.assign(st.meta, meta); sendState(); });
ipcMain.on('ui:format', (_e, cmd, arg) => { view.webContents.focus(); view.webContents.send('format', cmd, arg); });
ipcMain.on('page:dirty', (_e, dirty) => { if (st.pageDirty !== dirty) { st.pageDirty = dirty; sendState(); } });
ipcMain.on('page:link-at', (_e, href) => { if (winAlive()) win.webContents.send('link-at', href); });
ipcMain.on('page:link', async (_e, href) => {
  if (/^site:\/\/root\//.test(href)) {
    const rel = decodeURIComponent(href.replace(/^site:\/\/root\//, '').replace(/[#?].*$/, ''));
    if (st.files.includes(rel)) await switchFile(rel);
  } else if (/^(https?|mailto):/i.test(href)) shell.openExternal(href);
});

// ---------- Fenster ----------
function layout() {
  const { width, height } = win.getContentBounds();
  view.setBounds({ x: 0, y: TOOLBAR_HEIGHT, width, height: Math.max(0, height - TOOLBAR_HEIGHT) });
}

function buildMenu() {
  const tpl = [
    { label: 'Datei', submenu: [
      { label: 'Ordner öffnen…', accelerator: 'CmdOrCtrl+O', click: chooseFolder },
      { label: 'Speichern', accelerator: 'CmdOrCtrl+S', click: () => save() },
      { label: 'Änderungen verwerfen', click: discard },
      { type: 'separator' },
      { label: 'Im Browser ansehen', accelerator: 'F5', click: () => st.rel && shell.openPath(resolveInRoot(st.rel)) },
      { type: 'separator' },
      { label: 'Hochladen…', accelerator: 'CmdOrCtrl+U', click: () => doUpload() },
      { label: 'Upload-Einstellungen…', click: () => openUploadSettings() },
      { type: 'separator' },
      { label: 'Ordner im Explorer zeigen', click: () => st.root && shell.openPath(st.root) },
      { label: 'Sicherungskopien zeigen', click: () => { const d = path.join(app.getPath('userData'), 'backups'); fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } },
      { type: 'separator' },
      { label: 'Beenden', role: 'quit' },
    ] },
    { label: 'Bearbeiten', submenu: [
      { label: 'Rückgängig', role: 'undo' }, { label: 'Wiederholen', role: 'redo' }, { type: 'separator' },
      { label: 'Ausschneiden', role: 'cut' }, { label: 'Kopieren', role: 'copy' }, { label: 'Einfügen', role: 'paste' },
      { label: 'Alles auswählen', role: 'selectAll' },
    ] },
    { label: 'Ansicht', submenu: [
      { label: 'Größer', accelerator: 'CmdOrCtrl+Plus', click: () => view.webContents.setZoomLevel(view.webContents.getZoomLevel() + 0.5) },
      { label: 'Kleiner', accelerator: 'CmdOrCtrl+-', click: () => view.webContents.setZoomLevel(view.webContents.getZoomLevel() - 0.5) },
      { label: 'Normalgröße', accelerator: 'CmdOrCtrl+0', click: () => view.webContents.setZoomLevel(0) },
      { type: 'separator' },
      { label: 'Entwicklertools (Seite)', accelerator: 'F12', click: () => view.webContents.toggleDevTools() },
    ] },
    { label: 'Hilfe', submenu: [
      { label: 'Projektseite auf GitHub', click: () => shell.openExternal(REPO_URL) },
      { label: 'Neue Version suchen (Releases)', click: () => shell.openExternal(REPO_URL + '/releases') },
      { type: 'separator' },
      { label: `Version ${app.getVersion()}`, enabled: false },
      { label: 'Über Webseiten-Texteditor…', click: () => dialog.showMessageBox(win, {
        type: 'info', title: 'Über Webseiten-Texteditor', buttons: ['OK', 'GitHub-Seite öffnen'], cancelId: 0,
        message: `Webseiten-Texteditor ${app.getVersion()}`,
        detail: `WYSIWYG-Texteditor für statische Webseiten
${REPO_URL}

Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
      }).then((r) => { if (r.response === 1) shell.openExternal(REPO_URL); }) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

function serveSite() {
  protocol.handle('site', async (req) => {
    if (!st.root) return new Response('Kein Ordner', { status: 404 });
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    let full;
    try { full = resolveInRoot(rel); } catch { return new Response('Verboten', { status: 403 }); }
    if (rel === st.rel && st.doc) {
      return new Response(htmldoc.instrument(st.doc), { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    if (!fs.existsSync(full)) return new Response('Nicht gefunden', { status: 404 });
    return net.fetch(pathToFileURL(full).toString());
  });
}

app.whenReady().then(async () => {
  cfg = loadCfg();
  serveSite();
  buildMenu();
  win = new BrowserWindow({
    width: cfg.width || 1280, height: cfg.height || 900, icon: path.join(__dirname, 'build', 'icon.png'), 
    webPreferences: { preload: path.join(__dirname, 'ui', 'toolbar-preload.js') },
  });
  view = new WebContentsView({
    webPreferences: { preload: path.join(__dirname, 'ui', 'page-preload.js'), contextIsolation: true, sandbox: true },
  });
  win.contentView.addChildView(view);
  view.webContents.session.setSpellCheckerLanguages(['de-DE']);
  layout();
  win.on('resize', layout);
  view.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  view.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('site://')) e.preventDefault(); });

  let closing = false;
  win.on('close', async (e) => {
    if (closing) return;
    const [w, h] = win.getSize(); cfg.width = w; cfg.height = h; saveCfg();
    if (!isDirty() || SELFTEST) return;
    e.preventDefault();
    if (await confirmLeave()) { closing = true; win.close(); }
  });

  await win.loadFile(path.join(__dirname, 'ui', 'toolbar.html'));
  const argRoot = process.argv.find((a, i) => i > 0 && !a.startsWith('-') && path.resolve(a) !== path.resolve(app.getAppPath()) && fs.existsSync(a) && fs.statSync(a).isDirectory());
  const root = argRoot || cfg.root;
  if (root && fs.existsSync(root)) await openFolder(root);
  else sendState('Bitte Ordner der Webseite öffnen');

  if (SELFTEST) await require('./test/selftest')({ win, view, st, save, openFile, app });
});

app.on('window-all-closed', () => app.quit());
