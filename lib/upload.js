'use strict';
// Sammelt die zur Webseite gehörenden Dateien und lädt sie per SFTP hoch.
const fs = require('fs');
const path = require('path');
const { parse } = require('parse5');

const URL_ATTRS = new Set(['href', 'src', 'poster', 'data', 'srcset', 'content']);
const CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)|@import\s+(['"])([^'"]+)\3/g;

function isLocal(u) {
  u = (u || '').trim();
  return u && !u.startsWith('#') && !u.startsWith('//') && !/^[a-z][a-z0-9+.-]*:/i.test(u);
}

// Liefert sortierte relative Pfade (mit /): alle HTML-Dateien plus alles, was sie lokal einbinden.
function collectFiles(root, htmlFiles) {
  root = path.resolve(root);
  const found = new Set();

  function add(fromFull, ref) {
    if (!isLocal(ref)) return;
    let p = ref.trim().split(/[?#]/)[0];
    try { p = decodeURIComponent(p); } catch { /* unverändert lassen */ }
    if (!p) return;
    const full = p.startsWith('/') ? path.join(root, p) : path.resolve(path.dirname(fromFull), p);
    if (!full.startsWith(root + path.sep)) return;
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return;
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (found.has(rel)) return;
    found.add(rel);
    if (/\.css$/i.test(full)) scanCss(full, fs.readFileSync(full, 'utf8'));
  }

  function scanCss(fromFull, css) {
    for (const m of css.matchAll(CSS_URL)) add(fromFull, m[2] || m[4]);
  }

  function scanHtml(full) {
    const ast = parse(fs.readFileSync(full, 'utf8'));
    (function walk(n) {
      for (const a of n.attrs || []) {
        if (a.name === 'style') scanCss(full, a.value);
        else if (a.name === 'srcset') a.value.split(',').forEach((s) => add(full, s.trim().split(/\s+/)[0]));
        else if (a.name === 'content') { if (n.tagName === 'meta' && /^(og:image|twitter:image)$/.test((n.attrs.find((x) => x.name === 'property' || x.name === 'name') || {}).value || '')) add(full, a.value); }
        else if (URL_ATTRS.has(a.name)) add(full, a.value);
      }
      if (n.tagName === 'style') scanCss(full, (n.childNodes || []).map((c) => c.value || '').join(''));
      for (const c of n.childNodes || []) walk(c);
      if (n.content) walk(n.content);
    })(ast);
  }

  for (const rel of htmlFiles) {
    found.add(rel);
    scanHtml(path.join(root, rel));
  }
  return [...found].sort((a, b) => a.localeCompare(b, 'de'));
}

function connectOpts(s) {
  return { host: s.host, port: Number(s.port) || 22, username: s.user, password: s.password, readyTimeout: 20000 };
}

async function withSftp(s, fn) {
  const Client = require('ssh2-sftp-client');
  const sftp = new Client();
  await sftp.connect(connectOpts(s));
  try { return await fn(sftp); } finally { await sftp.end().catch(() => {}); }
}

async function testConnection(s) {
  return withSftp(s, async (sftp) => {
    if (!(await sftp.exists(s.dir))) throw new Error(`Zielordner ${s.dir} existiert nicht auf dem Server`);
    const list = await sftp.list(s.dir);
    return list.length;
  });
}

async function uploadFiles(s, root, files, onProgress) {
  return withSftp(s, async (sftp) => {
    if (!(await sftp.exists(s.dir))) throw new Error(`Zielordner ${s.dir} existiert nicht auf dem Server`);
    const dirs = [...new Set(files.map((f) => path.posix.dirname(f)).filter((d) => d !== '.'))].sort();
    for (const d of dirs) {
      const rd = path.posix.join(s.dir, d);
      if (!(await sftp.exists(rd))) await sftp.mkdir(rd, true);
    }
    for (let i = 0; i < files.length; i++) {
      onProgress && onProgress(i, files.length, files[i]);
      await sftp.put(path.join(root, ...files[i].split('/')), path.posix.join(s.dir, files[i]));
    }
    onProgress && onProgress(files.length, files.length, null);
  });
}

// ---------- Import aus FileZilla (sitemanager.xml) ----------
const unXml = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// FileZilla speichert Pfade als "1 0 8 webseite 4 test": Typ, Präfixlänge, dann Länge+Name je Ebene
function fzPath(v) {
  if (!v) return '';
  let i = 0;
  const num = () => { const m = /^(\d+) /.exec(v.slice(i)); if (!m) return null; i += m[0].length; return Number(m[1]); };
  if (num() === null) return '';
  const prefix = num();
  if (prefix === null) return '';
  if (prefix) i += prefix + 1;
  const parts = [];
  for (;;) {
    const len = num();
    if (len === null) break;
    parts.push(v.substr(i, len));
    i += len + 1;
  }
  return '/' + parts.join('/');
}

function fromFileZilla(nameHint) {
  const f = path.join(process.env.APPDATA || '', 'FileZilla', 'sitemanager.xml');
  if (!fs.existsSync(f)) return { error: 'FileZilla-Servermanager nicht gefunden' };
  const xml = fs.readFileSync(f, 'utf8');
  const get = (s, tag) => {
    const m = new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`).exec(s);
    return m ? { attrs: m[1] || '', value: unXml(m[2]) } : null;
  };
  const servers = [...xml.matchAll(/<Server>([\s\S]*?)<\/Server>/g)].map((m) => m[1]);
  const sftp = servers.filter((s) => (get(s, 'Protocol') || {}).value === '1');
  const pick = sftp.find((s) => nameHint && ((get(s, 'Name') || {}).value || '').toLowerCase() === nameHint.toLowerCase())
    || sftp.find((s) => /strato/i.test((get(s, 'Host') || {}).value || '')) || sftp[0];
  if (!pick) return { error: 'Kein SFTP-Server im FileZilla-Servermanager' };
  const pass = get(pick, 'Pass');
  let password = '';
  let note = '';
  if (pass && /encoding="base64"/.test(pass.attrs)) password = Buffer.from(pass.value, 'base64').toString('utf8');
  else if (pass) note = 'Passwort ist in FileZilla mit Master-Passwort verschlüsselt – bitte von Hand eintragen.';
  else note = 'In FileZilla ist kein Passwort gespeichert.';
  return {
    host: (get(pick, 'Host') || {}).value || '',
    port: Number((get(pick, 'Port') || {}).value) || 22,
    user: (get(pick, 'User') || {}).value || '',
    dir: fzPath((get(pick, 'RemoteDir') || {}).value) || '',
    password,
    note,
  };
}

module.exports = { collectFiles, uploadFiles, testConnection, fromFileZilla, fzPath };
