'use strict';
// Kopiert die Beispielseite in einen Temp-Ordner und startet den Editor im Selbsttest-Modus.
// Aufruf: npm run selftest
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const electron = require('electron');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wte-fixture-'));
fs.cpSync(path.join(__dirname, 'fixture'), dir, { recursive: true });
process.env.WTE_SHOTS = dir;
const r = spawnSync(electron, [path.join(__dirname, '..'), '--selftest', dir], { stdio: 'inherit' });
console.log(`\nErgebnis und Screenshots: ${dir}`);
process.exit(r.status || 0);
