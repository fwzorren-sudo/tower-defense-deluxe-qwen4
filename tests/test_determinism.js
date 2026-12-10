'use strict';
// Determinism: same seed + same actions → identical results.
const { loadTD } = require('./harness');
const A = require('./assert');
const { pathAdjacentCells } = require('./helpers');

A.group('determinism');

function scriptedRun(TD, opts) {
  const g = TD.createGame(Object.assign({ mapId: 'meadow', difficulty: 'normal', seed: 42 }, opts));
  g.autoStart = false;
  g.gold = 100000;
  const cells = pathAdjacentCells(g);
  const types = ['archer', 'cannon', 'frost', 'tesla', 'sniper', 'flame', 'poison', 'support'];
  for (let i = 0; i < types.length; i++) {
    const c = cells[(i * 7) % cells.length];
    g.buildTower(types[i], c.x, c.y);
  }
  g.upgradeTower(g.towers[0].id);
  g.upgradeTower(g.towers[0].id);
  g.chooseSpec(g.towers[0].id, 'b');
  for (let i = 0; i < 3000; i++) {
    if (i % 600 === 0 && g.waveState === 'prep') g.startWave();
    if (i === 700) g.useAbility('freeze');
    if (i === 1300) g.useAbility('goldrush');
    if (i === 2000 && g.towers[1]) g.setTargeting(g.towers[1].id, 'closest');
    g.update(1 / 60);
  }
  return g;
}

A.test('same seed + same actions → identical final state', () => {
  const { TD } = loadTD();
  const a = scriptedRun(TD, { seed: 123 });
  const b = scriptedRun(TD, { seed: 123 });
  A.eq(JSON.stringify(b.serialize()), JSON.stringify(a.serialize()), 'identical serialization');
  A.ok(a.stats.kills > 0, 'combat happened (' + a.stats.kills + ' kills)');
  A.eq(a.rng.s, b.rng.s, 'rng state identical');
});

A.test('same seed, pure auto-run → identical results', () => {
  const { TD } = loadTD();
  function autoRun(seed) {
    const g = TD.createGame({ mapId: 'volcano', difficulty: 'hard', seed });
    g.autoStart = true;
    for (let i = 0; i < 5000; i++) g.update(1 / 60);
    return g;
  }
  const a = autoRun(55), b = autoRun(55);
  A.eq(JSON.stringify(a.serialize()), JSON.stringify(b.serialize()), 'auto-run identical');
  A.ok(a.wave >= 2, 'waves progressed (' + a.wave + ')');
});

A.test('different seeds diverge in rng-driven outcomes', () => {
  const { TD } = loadTD();
  function splitRun(seed) {
    const g = TD.createGame({ mapId: 'meadow', difficulty: 'normal', seed });
    g.autoStart = false;
    const e = g.spawnEnemy('splitter', 0);
    g.killEnemy(e); // children jitter via game rng
    return { s: g.rng.s, kids: g.enemies.filter(x => x.type === 'splitling').map(k => [k.x, k.y]) };
  }
  const a = splitRun(1), b = splitRun(2);
  A.ok(a.s !== b.s, 'rng states diverge for different seeds');
  A.ok(JSON.stringify(a.kids) !== JSON.stringify(b.kids), 'split positions differ across seeds');
  // and the same seed reproduces exactly
  const c = splitRun(1);
  A.eq(JSON.stringify(c.kids), JSON.stringify(a.kids), 'same seed reproduces split positions');
  A.eq(c.s, a.s, 'same seed reproduces rng state');
});

A.test('serialize is stable (no hidden mutable state leaks in)', () => {
  const { TD } = loadTD();
  const g = TD.createGame({ mapId: 'desert', seed: 9 });
  g.autoStart = false;
  g.startWave();
  for (let i = 0; i < 200; i++) g.update(1 / 60);
  A.eq(JSON.stringify(g.serialize()), JSON.stringify(g.serialize()), 'two serializations equal');
});

A.test('reloading the code with the same seed reproduces a run', () => {
  // fresh module instances (like a page reload) must still agree
  const r1 = loadTD(), r2 = loadTD();
  const a = scriptedRun(r1.TD, { seed: 31337 });
  const b = scriptedRun(r2.TD, { seed: 31337 });
  A.eq(JSON.stringify(a.serialize()), JSON.stringify(b.serialize()), 'cross-instance determinism');
});

process.exit(A.summary('determinism') > 0 ? 1 : 0);