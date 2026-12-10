'use strict';
// Shared helpers for tests.
const { loadTD } = require('./harness');

function newGame(opts) {
  const { TD } = loadTD();
  const g = TD.createGame(Object.assign({ mapId: 'meadow', difficulty: 'normal', seed: 42 }, opts));
  g.autoStart = false; // keep tests in control of wave timing
  return { TD, g };
}

// All cells free to build on.
function freeCells(g) {
  const out = [];
  for (let y = 0; y < g.map.rows; y++)
    for (let x = 0; x < g.map.cols; x++)
      if (g.cellFree(x, y)) out.push({ x, y });
  return out;
}

// Free cells orthogonally adjacent to a path cell.
function pathAdjacentCells(g) {
  const out = [];
  const around = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (let y = 0; y < g.map.rows; y++) {
    for (let x = 0; x < g.map.cols; x++) {
      if (!g.cellFree(x, y)) continue;
      for (const [dx, dy] of around) {
        if (g.geo.pathCells[(x + dx) + ',' + (y + dy)]) { out.push({ x, y }); break; }
      }
    }
  }
  return out;
}

// Spawn an enemy and freeze it at a pixel position (for controlled tests).
function placeEnemy(g, type, x, y, opts) {
  opts = opts || {};
  const e = g.spawnEnemy(type, opts.pathIdx || 0);
  e.x = x; e.y = y;
  e.stunT = opts.frozen === false ? 0 : 100000; // frozen by default
  if (opts.hp !== undefined) { e.hp = opts.hp; e.maxHp = Math.max(e.maxHp, opts.hp); }
  if (opts.dist !== undefined) e.dist = opts.dist;
  return e;
}

// Count enemies of a type currently alive.
function countType(g, type) {
  let n = 0;
  for (const e of g.enemies) if (e.type === type && !e.dead) n++;
  return n;
}

module.exports = { newGame, freeCells, pathAdjacentCells, placeEnemy, countType };