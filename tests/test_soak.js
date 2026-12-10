'use strict';
// Soak / fuzz: 36 full runs across every map x difficulty x 3 seeds, driven by
// RANDOM LEGAL ACTIONS, asserting game invariants after every single tick.
// Catches crashes, NaN, illegal placements, stale references and state
// corruption under varied, non-scripted input.
const { loadTD } = require('./harness');
const { pathAdjacentCells } = require('./helpers');
const A = require('./assert');
const { TD } = loadTD();

const MAPS = ['meadow', 'desert', 'snow', 'volcano'];
const DIFFS = ['easy', 'normal', 'hard'];
const TOWER_TYPES = ['archer', 'cannon', 'frost', 'sniper', 'tesla', 'flame', 'poison', 'support'];
const TARGET_MODES = ['first', 'last', 'strongest', 'weakest', 'closest'];
const MAX_TICKS = 60 * 60 * 35; // 35 sim-minutes ceiling

// Deterministic RNG for the random actor (independent of the game's own rng).
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkInvariants(g, where) {
  if (!isFinite(g.gold) || g.gold < 0) throw new Error(where + ': gold=' + g.gold);
  if (!isFinite(g.lives) || g.lives < 0 || g.lives > g.maxLives) throw new Error(where + ': lives=' + g.lives);
  if (!isFinite(g.time) || !isFinite(g.wave) || g.wave < 0) throw new Error(where + ': time/wave invalid');
  for (const e of g.enemies) {
    if (!isFinite(e.x) || !isFinite(e.y) || !isFinite(e.hp) || !isFinite(e.dist)) throw new Error(where + ': enemy NaN');
    if (e.dead) throw new Error(where + ': dead enemy retained in list');
    if (e.hp < 0) throw new Error(where + ': negative enemy hp');
  }
  let gridN = 0;
  for (const t of g.towers) {
    const k = t.cx + ',' + t.cy;
    if (g.geo.pathCells[k]) throw new Error(where + ': tower built on path ' + k);
    if (g.geo.blockedCells[k]) throw new Error(where + ': tower on blocked cell ' + k);
    if (g.towerGrid[k] !== t) throw new Error(where + ': towerGrid stale/mismatch ' + k);
    if (!isFinite(t.x) || !isFinite(t.y) || !isFinite(t.level)) throw new Error(where + ': tower NaN');
    if (t.level < 1 || t.level > 3) throw new Error(where + ': tower bad level ' + t.level);
    gridN++;
  }
  let keys = 0; for (const _ in g.towerGrid) keys++;
  if (keys !== gridN) throw new Error(where + ': towerGrid count ' + keys + ' != towers ' + gridN);
  for (const p of g.projectiles) {
    if (!isFinite(p.x) || !isFinite(p.y) || !isFinite(p.tx) || !isFinite(p.ty)) throw new Error(where + ': projectile NaN');
  }
}

// One random legal action. Every game API validates internally, so an illegal
// attempt is a safe no-op; we never force state directly. Weights lean toward
// building a defense (random type at a random spot) so runs play deep instead
// of dissolving; wave flow itself comes from autoStart.
function randomAct(g, rng, spots, state) {
  const r = rng();
  if (r < 0.42) {
    const type = TOWER_TYPES[(rng() * TOWER_TYPES.length) | 0];
    for (let a = 0; a < spots.length; a++) {
      state.i = (state.i + 1) % spots.length;
      const s = spots[state.i];
      if (g.cellFree(s.x, s.y)) { g.buildTower(type, s.x, s.y); break; }
    }
  } else if (r < 0.62 && g.towers.length) {
    g.upgradeTower(g.towers[(rng() * g.towers.length) | 0].id);
  } else if (r < 0.72 && g.towers.length) {
    const t = g.towers[(rng() * g.towers.length) | 0];
    if (t.level === 3 && !t.spec) g.chooseSpec(t.id, rng() < 0.5 ? 'a' : 'b');
  } else if (r < 0.80 && g.towers.length) {
    g.setTargeting(g.towers[(rng() * g.towers.length) | 0].id, TARGET_MODES[(rng() * TARGET_MODES.length) | 0]);
  } else if (r < 0.84 && g.towers.length) {
    g.sellTower(g.towers[(rng() * g.towers.length) | 0].id);
  } else if (r < 0.96) {
    const ab = ['airstrike', 'freeze', 'goldrush'][(rng() * 3) | 0];
    if (g.abilityCd[ab] <= 0) {
      if (ab === 'airstrike' && g.enemies.length) {
        const e = g.enemies[(rng() * g.enemies.length) | 0];
        g.useAbility('airstrike', e.x, e.y);
      } else g.useAbility(ab);
    }
  } else if (g.waveState === 'prep') {
    g.startWave(); // occasional early call (exercises the early-start gold bonus)
  }
}

A.group('soak: 36 random-action runs, per-tick invariants');

let runs = 0, finished = 0, wins = 0, losses = 0, capped = 0, failures = 0, totalWave = 0;
const t0 = Date.now();

for (const mapId of MAPS) {
  for (const difficulty of DIFFS) {
    for (let s = 1; s <= 3; s++) {
      runs++;
      const seed = 1000 + runs * 137;
      const where = mapId + '/' + difficulty + '#seed' + seed;
      let g, err = null;
      try {
        g = TD.createGame({ mapId, difficulty, seed });
        g.autoStart = true;
      } catch (e) { failures++; A.ok(false, where + ': createGame threw ' + e.message); continue; }

      const rng = makeRng(seed);
      const spots = pathAdjacentCells(g);
      const state = { i: spots.length ? (rng() * spots.length) | 0 : 0 };
      try {
        for (let tick = 0; tick < MAX_TICKS; tick++) {
          if (g.over || g.victory) break;
          if (tick % 20 === 0 && spots.length) randomAct(g, rng, spots, state);
          g.update(1 / 60);
          checkInvariants(g, where + ' @tick ' + tick);
        }
      } catch (e) { err = e; }

      if (err) { failures++; A.ok(false, where + ': ' + err.message); continue; }
      finished++;
      totalWave += g.wave;
      if (g.victory) wins++;
      else if (g.over) losses++;
      else capped++;
      A.ok(g.lives >= 0 && g.lives <= g.maxLives, where + ': final lives in range');
    }
  }
}
const elapsed = (Date.now() - t0) / 1000;

A.eq(failures, 0, 'zero invariant violations / crashes across all runs');
A.ok(runs >= 30, 'at least 30 runs executed (got ' + runs + ')');
A.ok(capped === 0, 'no run hit the tick cap (got ' + capped + ' capped)');
console.log('    soak: ' + runs + ' runs | ' + wins + ' wins, ' + losses + ' losses, ' + capped + ' capped | avg wave ' + (finished ? (totalWave / finished).toFixed(1) : 0) + ' | ' + elapsed.toFixed(1) + 's wall');

process.exit(A.summary('soak') > 0 ? 1 : 0);