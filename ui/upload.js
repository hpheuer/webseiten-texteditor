'use strict';
const $ = (id) => document.getElementById(id);
const FIELDS = ['host', 'port', 'user', 'dir'];

function read() {
  const s = {};
  for (const f of FIELDS) s[f] = $(f).value.trim();
  s.port = Number(s.port) || 22;
  s.password = $('password').value;
  return s;
}

function fill(s) {
  for (const f of FIELDS) if (s[f] !== undefined && s[f] !== '') $(f).value = s[f];
  if (s.password) $('password').value = s.password;
  $('password').placeholder = s.hasPassword ? '(gespeichert – leer lassen zum Beibehalten)' : '';
}

function msg(text, cls) { $('msg').textContent = text; $('msg').className = cls || ''; }

uploadApi.get().then(fill);

$('bFz').onclick = async () => {
  const r = await uploadApi.fromFileZilla();
  if (r.error) return msg(r.error, 'err');
  fill(r);
  msg(r.note || 'Aus FileZilla übernommen.' + (r.dir ? '' : ' Zielordner bitte prüfen.'), r.note ? 'err' : 'ok');
};

$('bTest').onclick = async () => {
  msg('Verbinde …');
  const r = await uploadApi.test(read());
  msg(r.error ? 'Fehler: ' + r.error : `Verbindung OK – ${r.count} Einträge im Zielordner.`, r.error ? 'err' : 'ok');
};

$('bSave').onclick = async () => {
  const s = read();
  if (!s.host || !s.user || !s.dir) return msg('Server, Benutzer und Zielordner sind nötig.', 'err');
  await uploadApi.save(s);
  window.close();
};
$('bCancel').onclick = () => window.close();
