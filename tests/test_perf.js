'use strict';
// Perf / stress: keep 300 enemies and 40 towers on the field for 60 simulated
// seconds. Verifies the simulation survives the load with no exceptions, no NaN
// in state, and no unbounded per-frame array growth (the no-leak guarantee).
const { loadTD } = require('./harness');
const { pathAdjacentCells, freeCells } = require('./helpers');
const A = require('./assert');
const { TD } = loadTD();

const ENEMY_TYPES = ['grunt', 'runner', 'tank', 'armored', 'shielded', 'flyer', 'healer', 'splitter', 'stealth', 'swarm'];
const TOWER_TYPES = ['archer', 'cannon', 'frost', 'sniper', 'tesla', 'flame', 'poison', 'support'];

A.group('perf: stress 300 enemies + 40 towers for 60s');

A.test('sustained load: no throw, no NaN, bounded arrays', () => {
  const g = TD.createGame({ mapId: 'meadow', difficulty: 'normal', seed: 999 });
  g.lives = 1e9; g.maxLives = 1e9;  // stress harness: a leak must not end the run
  g.gold = 1e6;                     // stress harness: starting gold can't buy 40 towers
  g.autoStart = false;              // load comes purely from our manual spawns

  // 40 towers, preferring path-adjacent cells so they actually engage.
  let spots = pathAdjacentCells(g);
  if (spots.length < 40) {
    const have = new Set(spots.map(s => s.x + ',' + s.y));
    for (const c of freeCells(g)) if (!have.has(c.x + ',' + c.y)) spots.push(c);
  }
  let built = 0;
  for (const s of spots) {
    if (built >= 40) break;
    const r = g.buildTower(TOWER_TYPES[built % TOWER_TYPES.length], s.x, s.y);
    if (r.ok) built++;
  }
  A.eq(built, 40, 'built 40 towers');
  A.eq(g.towers.length, 40, 'tower registry holds 40');

  const STEP = 1 / 60, TICKS = 60 * 60; // 60 simulated seconds
  let maxEnemies = 0, maxProj = 0, maxEvents = 0, nan = null, threw = null;
  const t0 = Date.now();

  for (let tick = 0; tick < TICKS; tick++) {
    try {
      let guard = 0;
      while (g.enemies.length < 300 && guard++ < 500) {
        const type = ENEMY_TYPES[(tick + g.enemies.length) % ENEMY_TYPES.length];
        g.spawnEnemy(type, 0);
      }
      g.update(STEP);
    } catch (e) { threw = e; break; }

    if (g.enemies.length > maxEnemies) maxEnemies = g.enemies.length;
    if (g.projectiles.length > maxProj) maxProj = g.projectiles.length;
    if (g.events.length > maxEvents) maxEvents = g.events.length;

    if (tick % 30 === 0 && !nan) {
      for (const e of g.enemies) {
        if (!isFinite(e.x) || !isFinite(e.y) || !isFinite(e.hp)) { nan = 'enemy NaN @tick ' + tick; break; }
      }
      if (!nan && (!isFinite(g.gold) || !isFinite(g.lives))) nan = 'gold/lives NaN @tick ' + tick;
    }
  }
  const elapsed = (Date.now() - t0) / 1000;

  A.ok(!threw, 'no exception under load' + (threw ? ': ' + threw.message : ''));
  A.ok(!nan, 'no NaN anywhere in state' + (nan ? ' (' + nan + ')' : ''));
  A.ok(isFinite(g.time), 'game time finite');
  // Bounded-array checks — the "no growing per-frame allocations" guarantee:
  A.ok(maxEvents <= 256, 'events array stays capped <=256 (saw ' + maxEvents + ')');
  A.eq(g.shots.length, 128, 'shot ring buffer fixed at 128');
  A.ok(maxEnemies <= 2000, 'enemy list bounded (peak ' + maxEnemies + ')');
  A.ok(maxProj <= 5000, 'projectile list bounded (peak ' + maxProj + ')');
  A.ok(g.stats.kills > 0, 'towers killed enemies under load (' + g.stats.kills + ')');
  A.ok(elapsed < 120, 'run completes in reasonable wall time (' + elapsed.toFixed(1) + 's)');
  console.log('    perf peak: enemies=' + maxEnemies + ' projectiles=' + maxProj + ' events=' + maxEvents +
    ' | kills=' + g.stats.kills + ' leaks=' + g.stats.leaks + ' | ' + elapsed.toFixed(1) + 's wall');
});

process.exit(A.summary('perf') > 0 ? 1 : 0);