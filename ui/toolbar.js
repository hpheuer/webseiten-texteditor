'use strict';
const $ = (id) => document.getElementById(id);

$('bFolder').onclick = () => api.openFolder();
$('bSave').onclick = () => api.save();
$('bDiscard').onclick = () => api.discard();
$('bPreview').onclick = () => api.preview();
$('bUpload').onclick = () => api.upload();
$('bUploadCfg').onclick = () => api.uploadSettings();
$('file').onchange = (e) => api.openFile(e.target.value);

for (const b of document.querySelectorAll('button.fmt')) b.onclick = () => api.format(b.dataset.cmd);

function closeLink() { $('linkbox').classList.remove('open'); }
// curLink: href des Links, in dem der Cursor gerade steht (null = kein Link)
let curLink = null;
$('bLink').onclick = () => { $('linkbox').classList.add('open'); $('url').value = curLink || ''; $('url').focus(); $('url').select(); };
api.onLinkAt((href) => {
  curLink = href;
  if (document.activeElement === $('url')) return;   // Eingabe nicht überschreiben
  if (href === null) { closeLink(); return; }
  $('url').value = href;
  $('url').title = href;
  $('linkbox').classList.add('open');
});
$('bLinkCancel').onclick = closeLink;
$('bLinkOk').onclick = () => { const u = $('url').value.trim(); if (u) api.format('link', u); closeLink(); };
$('url').onkeydown = (e) => { if (e.key === 'Enter') $('bLinkOk').click(); if (e.key === 'Escape') closeLink(); };

function sendMeta() { api.meta({ title: $('title').value, description: $('desc').value }); }
$('title').oninput = sendMeta;
$('desc').oninput = sendMeta;

api.onState((s) => {
  $('folder').textContent = s.root || '';
  $('folder').title = s.root || '';
  const sel = $('file');
  const want = s.files.join('\n');
  if (sel.dataset.files !== want) {
    sel.innerHTML = '';
    for (const f of s.files) sel.add(new Option(f, f));
    sel.dataset.files = want;
  }
  if (s.rel) sel.value = s.rel;
  for (const [id, v] of [['title', s.title], ['desc', s.description]]) {
    const el = $(id);
    el.disabled = v === null;
    el.placeholder = v === null ? '(nicht vorhanden)' : '';
    if (document.activeElement !== el) el.value = v === null ? '' : v;
  }
  $('bSave').disabled = !s.dirty;
  const msg = $('msg');
  msg.classList.toggle('dirty', s.dirty);
  if (s.dirty) msg.textContent = 'Ungespeicherte Änderungen';
  else if (s.message) msg.textContent = s.message;
  else if (msg.textContent === 'Ungespeicherte Änderungen') msg.textContent = '';
});
