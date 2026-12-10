'use strict';
// Loads the REAL game code from index.html into a stubbed Node environment.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function extractScript(html) {
  const m = html.match(/<script id="td-game">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('game script tag not found in index.html');
  return m[1];
}

function makeCtxStub() {
  const target = {
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    setTransform() {}, save() {}, restore() {},
  };
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      return function () {};
    },
    set(t, prop, v) { t[prop] = v; return true; },
  });
}

function makeElementStub(id) {
  const el = {
    id,
    style: {},
    dataset: {},
    children: [],
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    addEventListener() {},
    removeEventListener() {},
    appendChild(c) { this.children.push(c); return c; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    textContent: '',
    innerHTML: '',
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 576 }),
    width: 300,
    height: 150,
    disabled: false,
    checked: false,
    value: '',
    title: '',
  };
  if (id === 'cv' || id === 'canvas') el.getContext = () => makeCtxStub();
  return el;
}

function makeCanvasStub(w, h) {
  const el = makeElementStub('canvas');
  el.width = w || 300;
  el.height = h || 150;
  el.getContext = () => makeCtxStub();
  return el;
}

function makeDocumentStub(opts) {
  opts = opts || {};
  const elements = {};
  const listeners = {};
  return {
    readyState: 'complete',
    getElementById(id) {
      if (opts.noDom) return null; // headless: game skips UI init
      if (!elements[id]) elements[id] = makeElementStub(id);
      return elements[id];
    },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    createElement(tag) { return makeElementStub(tag === 'canvas' ? 'canvas' : 'div_' + tag); },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    _listeners: listeners,
    _elements: elements,
  };
}

function makeStorageStub() {
  const store = Object.create(null);
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
    clear() { for (const k of Object.keys(store)) delete store[k]; },
    get length() { return Object.keys(store).length; },
    key(i) { return Object.keys(store)[i] || null; },
    _store: store,
  };
}

function makeWindowStub() {
  const listeners = {};
  return {
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    requestAnimationFrame() { return 0; },
    _listeners: listeners,
  };
}

// Load the game. Returns { TD, sandbox, window, doc, storage }.
// opts.noDom (default true): document.getElementById returns null → game stays headless.
function loadTD(opts) {
  opts = opts || {};
  const htmlPath = path.join(__dirname, '..', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8');
  const code = extractScript(html);
  const storage = opts.storage || makeStorageStub();
  const doc = makeDocumentStub({ noDom: opts.noDom !== false });
  const win = makeWindowStub();
  const sandbox = {
    console,
    module: { exports: {} },
    window: win,
    document: doc,
    localStorage: storage,
    performance: { now: () => Date.now() },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'td-game.js' });
  const TD = win.__TD || sandbox.module.exports;
  if (!TD) throw new Error('game did not expose __TD / module.exports');
  return { TD, sandbox, window: win, doc, storage };
}

// Advance a game by `seconds` of simulation using fixed steps.
function tick(game, seconds) {
  const n = Math.round(seconds * 60);
  for (let i = 0; i < n; i++) game.update(1 / 60);
}
function tickN(game, n) {
  for (let i = 0; i < n; i++) game.update(1 / 60);
}

module.exports = { loadTD, makeStorageStub, makeDocumentStub, makeWindowStub, makeCtxStub, makeCanvasStub, extractScript, tick, tickN };