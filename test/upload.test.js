'use strict';
const assert = require('assert');
const path = require('path');
const { collectFiles, fzPath } = require('../lib/upload');

const files = collectFiles(path.join(__dirname, 'fixture'), ['index.html', 'kontakt.html']);
assert.deepStrictEqual(files, ['assets/app.js', 'assets/bg.svg', 'assets/style.css', 'index.html', 'kontakt.html']);

assert.strictEqual(fzPath('1 0 8 webseite'), '/webseite');
assert.strictEqual(fzPath('1 0 8 webseite 9 mit space'), '/webseite/mit space');
assert.strictEqual(fzPath(''), '');
console.log('upload OK');
