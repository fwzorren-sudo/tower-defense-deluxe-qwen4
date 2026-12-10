'use strict';
// Autoplay bot with a reasonable strategy, used by the balance checker.
// Deterministic given (mapId, difficulty, seed).
const { loadTD } = require('./harness');

// Spec preference per tower type at level 3.
const SPEC_PREF = { archer: 'b', cannon: 'b', frost: 'a', sniper: 'a', tesla: 'b', flame: 'a', poison: 'b', support: 'b' };
// Mixed build order — every type appears early so no single tower can dominate.
const WISHLIST = ['archer', 'cannon', 'frost', 'archer', 'sniper', 'cannon', 'tesla', 'support',
  'flame', 'poison', 'archer', 'cannon', 'frost', 'tesla', 'sniper', 'support', 'flame', 'poison'];

let cachedTD = null;
function TD() {
  if (!cachedTD) cachedTD = loadTD().TD;
  return cachedTD;
}

// Free path-adjacent cells, best coverage first (deterministic order).
function buildSpots(g) {
  const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const spots = [];
  for (let y = 0; y < g.map.rows; y++) {
    for (let x = 0; x < g.map.cols; x++) {
      if (!g.cellFree(x, y)) continue;
      let cover = 0;
      for (const [dx, dy] of around) {
        for (let k = 1; k <= 2; k++) {
          if (g.geo.pathCells[(x + dx * k) + ',' + (y + dy * k)]) { cover++; break; }
        }
      }
      if (cover > 0) spots.push({ x, y, cover });
    }
  }
  spots.sort((a, b) => b.cover - a.cover || (a.y - b.y) || (a.x - b.x));
  return spots;
}

function playRun(opts) {
  opts = opts || {};
  const mapId = opts.mapId || 'meadow';
  const difficulty = opts.difficulty || 'normal';
  const seed = opts.seed === undefined ? 1 : opts.seed;
  const maxTicks = opts.maxTicks || 60 * 60 * 35; // 35 sim-minutes safety cap
  const g = TD().createGame({ mapId, difficulty, seed });
  g.autoStart = true; // safety net: prep always expires; the bot also calls early for bonus
  const spots = buildSpots(g);
  let spotIdx = 0;
  let wishIdx = 0;
  const spend = {}; // gold spent per tower type (builds + upgrades + specs)

  function bestSpot() {
    while (spotIdx < spots.length && !g.cellFree(spots[spotIdx].x, spots[spotIdx].y)) spotIdx++;
    return spotIdx < spots.length ? spots[spotIdx++] : null;
  }
  function pay(type, amount) { spend[type] = (spend[type] || 0) + amount; }

  function decide() {
    // 1) build from the wishlist while affordable (with a reserve once upgrading matters)
    if (wishIdx < WISHLIST.length) {
      const type = WISHLIST[wishIdx];
      const base = TD().TOWERS[type].cost[0];
      const reserve = g.towers.length >= 6 ? 200 : 0;
      if (g.gold >= base + reserve) {
        const s = bestSpot();
        if (s) {
          const gold0 = g.gold;
          const res = g.buildTower(type, s.x, s.y);
          if (res.ok) {
            pay(type, gold0 - g.gold);
            wishIdx++; // advance through the mixed build order
            if (type === 'sniper') g.setTargeting(res.tower.id, 'strongest');
          }
        }
      }
    }
    // 2) upgrade the weakest tower while affordable (keep a small reserve)
    let guard = 0;
    while (guard++ < 8) {
      const up = g.towers
        .filter(t => t.level < 3)
        .sort((a, b) => a.level - b.level || a.id - b.id)[0];
      if (!up) break;
      const cost = TD().TOWERS[up.type].cost[up.level]; // cost to reach next level
      if (g.gold < cost + 50) break;
      const gold0 = g.gold;
      const res = g.upgradeTower(up.id);
      if (!res.ok) break;
      pay(up.type, gold0 - g.gold);
    }
    // 3) specialize level-3 towers
    for (const t of g.towers) {
      if (t.level === 3 && !t.spec) {
        const spec = TD().TOWERS[t.type].specCost;
        if (g.gold >= spec + 100) {
          const gold0 = g.gold;
          const res = g.chooseSpec(t.id, SPEC_PREF[t.type] || 'a');
          if (res.ok) pay(t.type, gold0 - g.gold);
        }
      }
    }
    // 4) abilities
    if (g.abilityCd.freeze <= 0) {
      let n = 0, adv = 0;
      for (const e of g.enemies) { n++; if (e.dist > 300) adv++; }
      if (n >= 8 && adv * 2 >= n) g.useAbility('freeze');
    }
    if (g.abilityCd.airstrike <= 0 && g.enemies.length) {
      let best = null, bestN = 0;
      for (const e of g.enemies) {
        let n = 0;
        for (const o of g.enemies) if (Math.hypot(o.x - e.x, o.y - e.y) <= 80) n++;
        if (n > bestN) { bestN = n; best = e; }
      }
      if (best && bestN >= 4) g.useAbility('airstrike', best.x, best.y);
    }
    if (g.abilityCd.goldrush <= 0 && g.waveState === 'prep' && g.wave >= 3) g.useAbility('goldrush');
  }

  let ticks = 0;
  for (; ticks < maxTicks; ticks++) {
    if (g.over || g.victory) break;
    if (ticks % 30 === 0) decide();
    if (g.waveState === 'prep') {
      // call early when the field is clear and the defense is coming together
      const enough = g.towers.length >= Math.min(6, 2 + g.wave);
      if ((g.enemies.length === 0 && enough && g.prepT < 15) || g.prepT < 2) g.startWave();
    }
    g.update(1 / 60);
  }

  return {
    mapId, difficulty, seed,
    win: !!g.victory,
    over: !!g.over,
    capped: !g.over && !g.victory,
    lives: g.lives, maxLives: g.maxLives,
    wave: g.wave, wavesCleared: g.wavesCleared,
    kills: g.stats.kills, leaks: g.stats.leaks,
    stars: g.stars, score: g.score,
    goldEarned: g.stats.goldEarned,
    towers: g.towers.length,
    spend, ticks
  };
}

module.exports = { playRun, buildSpots, SPEC_PREF, WISHLIST };