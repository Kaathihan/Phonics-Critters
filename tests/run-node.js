#!/usr/bin/env node
// Runs the JavaScriptCore-style unit tests under Node by providing jsc's
// load() and print() globals. Usage (from the repo root):
//   node tests/run-node.js tests/unit/<test file>.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const testFile = process.argv[2];
if (!testFile) {
  console.error('usage: node tests/run-node.js <test file>');
  process.exit(2);
}
globalThis.CRITTERS_ROOT = path.resolve(__dirname, '..');
globalThis.print = (...args) => console.log(...args);
globalThis.load = (p) => {
  const abs = path.resolve(globalThis.CRITTERS_ROOT, p);
  vm.runInThisContext(fs.readFileSync(abs, 'utf8'), { filename: abs });
};
try {
  globalThis.load(testFile);
} catch (err) {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
}
