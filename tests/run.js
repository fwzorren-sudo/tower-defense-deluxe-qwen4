'use strict';
// Suite runner: executes every test file as a child process and reports the
// aggregate result. Usage:
//   node tests/run.js         run the fast suite (all test_*.js)
//   node tests/run.js all     also run the slow balance check (balance.js)
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dir = __dirname;
const files = fs.readdirSync(dir).filter(f => /^test_.*\.js$/.test(f)).sort();
const args = process.argv.slice(2);
const toRun = files.slice();
if (args.indexOf('all') !== -1 || args.indexOf('balance') !== -1) toRun.push('balance.js');

let passed = 0, failed = 0;
const failedFiles = [];
const t0 = Date.now();

function runOne(f) {
  const start = Date.now();
  console.log('>> ' + f);
  try {
    const out = execFileSync(process.execPath, [path.join(dir, f)], {
      encoding: 'utf8', timeout: 600000, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    for (const l of String(out).split('\n')) if (l.trim()) console.log('     ' + l.replace(/\s+$/, ''));
    console.log('     [' + secs + 's] PASS');
    passed++;
  } catch (e) {
    const secs = ((Date.now() - start) / 1000).toFixed(1);
    let out = (e.stdout || '') + (e.stderr || '');
    if (e.killed) out += '\n(timed out after 600s)';
    for (const l of String(out).split('\n')) if (l.trim()) console.log('     ' + l.replace(/\s+$/, ''));
    console.log('     [' + secs + 's] FAIL');
    failed++;
    failedFiles.push(f);
  }
}

for (const f of toRun) runOne(f);

const total = ((Date.now() - t0) / 1000).toFixed(1);
console.log('');
console.log('=== SUITE: ' + passed + '/' + (passed + failed) + ' files passed in ' + total + 's ===');
if (failed) {
  console.log('Failed: ' + failedFiles.join(', '));
  process.exit(1);
}
console.log('ALL GREEN');