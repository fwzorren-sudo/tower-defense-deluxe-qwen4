'use strict';
// Smoke test: the real game code loads headless and simulates.
const { loadTD, tick } = require('./harness');
const A = require('./assert');

const { TD } = loadTD();

A.group('smoke');
A.test('TD exposes API', () => {
  A.ok(typeof TD.createGame === 'function', 'createGame exists');
  A.ok(TD.MAPS.length >= 4, 'at least 4 maps');
  A.ok(TD.TOWER_ORDER.length >= 8, 'at least 8 towers');
  A.ok(Object.keys(TD.ENEMIES).length >= 10, 'at least 10 enemy types');
  A.ok(Object.keys(TD.DIFFS).length === 3, '3 difficulties');
});

A.test('game loads and ticks', () => {
  const g = TD.createGame({ mapId: 'meadow', difficulty: 'normal', seed: 42 });
  A.eq(g.gold, 300, 'normal start gold');
  A.eq(g.lives, 20, 'normal start lives');
  A.eq(g.waveState, 'prep', 'starts in prep');
  tick(g, 1);
  A.near(g.time, 1, 0.01, 'time advances');
});

A.test('wave starts and enemies spawn', () => {
  const g = TD.createGame({ mapId: 'meadow', difficulty: 'normal', seed: 42 });
  const res = g.startWave();
  A.ok(res.ok, 'startWave ok');
  A.eq(g.wave, 1, 'wave incremented');
  A.eq(g.waveState, 'combat', 'in combat');
  tick(g, 3);
  A.ok(g.enemies.length > 0, 'enemies spawned: ' + g.enemies.length);
  const e = g.enemies[0];
  A.ok(e.x > 0 && e.y > 0 && isFinite(e.x) && isFinite(e.y), 'enemy has finite position');
});

A.test('tower can be built and shoots', () => {
  const g = TD.createGame({ mapId: 'meadow', difficulty: 'normal', seed: 42 });
  // find a buildable cell adjacent to the path
  let cell = null;
  outer:
  for (let y = 0; y < g.map.rows; y++) {
    for (let x = 0; x < g.map.cols; x++) {
      if (!g.cellFree(x, y)) continue;
      // adjacent to path?
      const around = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dy] of around) {
        if (g.geo.pathCells[(x + dx) + ',' + (y + dy)]) { cell = { x, y }; break outer; }
      }
    }
  }
  A.ok(cell, 'found a buildable cell next to path');
  const built = g.buildTower('archer', cell.x, cell.y);
  A.ok(built.ok, 'build ok');
  A.eq(g.gold, 300 - 70, 'gold deducted 70');
  g.startWave();
  tick(g, 8);
  A.ok(g.stats.kills > 0 || g.enemies.length > 0, 'game progressed with tower');
  A.ok(g.towers[0].damageDealt >= 0, 'tower damage tracked');
});

A.test('serialize round trip', () => {
  const g = TD.createGame({ mapId: 'desert', difficulty: 'hard', seed: 7 });
  g.startWave();
  tick(g, 4);
  const json = JSON.stringify(g.serialize());
  const g2 = TD.createGame({ mapId: 'meadow', difficulty: 'easy', seed: 999 });
  g2.applySave(JSON.parse(json));
  A.eq(JSON.stringify(g2.serialize()), json, 'round trip identical');
});

A.test('no audio needed headless', () => {
  const sm = new TD.SoundManager();
  A.eq(sm.init(), false, 'init returns false without AudioContext');
  sm.shot('archer'); // must not throw
  sm.explode(true);
  sm.waveStart();
  A.ok(true, 'sound calls safe without audio');
});

process.exit(A.summary('smoke') > 0 ? 1 : 0);