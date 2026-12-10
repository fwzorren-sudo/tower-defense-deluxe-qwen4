'use strict';
// Tiny dependency-free test framework.
let passed = 0, failed = 0;
const failures = [];
let currentGroup = '';

function group(name) { currentGroup = name; }

function ok(cond, msg) {
  if (cond) { passed++; }
  else {
    failed++;
    failures.push((currentGroup ? currentGroup + ' › ' : '') + msg);
    console.error('  FAIL: ' + (currentGroup ? currentGroup + ' › ' : '') + msg);
  }
}
function eq(a, b, msg) {
  ok(a === b, msg + ' (expected ' + JSON.stringify(b) + ', got ' + JSON.stringify(a) + ')');
}
function near(a, b, eps, msg) {
  ok(Math.abs(a - b) <= (eps === undefined ? 1e-9 : eps), msg + ' (expected ~' + b + ', got ' + a + ')');
}
function throws(fn, msg) {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  ok(threw, msg);
}
function noThrow(fn, msg) {
  try { fn(); passed++; }
  catch (e) { failed++; failures.push((currentGroup ? currentGroup + ' › ' : '') + msg + ' threw: ' + e.message); console.error('  FAIL: ' + msg + ' threw: ' + e.stack); }
}
function test(name, fn) {
  try { fn(); }
  catch (e) {
    failed++;
    failures.push((currentGroup ? currentGroup + ' › ' : '') + name + ' EXCEPTION: ' + e.message);
    console.error('  ERROR in "' + name + '": ' + e.stack);
  }
}
function summary(label) {
  console.log('');
  console.log('== ' + label + ': ' + passed + ' passed, ' + failed + ' failed ==');
  if (failed > 0) {
    console.log('Failures:');
    for (const f of failures) console.log('  - ' + f);
  }
  return failed;
}
function reset() { passed = 0; failed = 0; failures.length = 0; currentGroup = ''; }
module.exports = { group, ok, eq, near, throws, noThrow, test, summary, reset,
  get passed() { return passed; }, get failed() { return failed; } };