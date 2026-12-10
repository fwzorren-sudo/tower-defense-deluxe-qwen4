'use strict';
// Placement rules and economy.
const { loadTD } = require('./harness');
const A = require('./assert');
const { newGame, pathAdjacentCells, freeCells } = require('./helpers');
const { TD } = loadTD();

A.group('placement');

A.test('cannot build on path', () => {
  const { g } = newGame();
  const keys = Object.keys(g.geo.pathCells);
  const [x, y] = keys[0].split(',').map(Number);
  const res = g.buildTower('archer', x, y);
  A.ok(!res.ok, 'build on path rejected');
  A.eq(res.error, 'path', 'error reason path');
  A.eq(g.towers.length, 0, 'no tower created');
  A.eq(g.gold, 300, 'gold untouched');
});

A.test('cannot build on blocked cells', () => {
  const { g } = newGame({ mapId: 'meadow' });
  const b = g.map.blocked[0];
  const res = g.buildTower('archer', b.x, b.y);
  A.ok(!res.ok, 'build on blocked rejected');
  A.eq(res.error, 'blocked', 'error reason blocked');
});

A.test('cannot build on another tower', () => {
  const { g } = newGame();
  const cells = pathAdjacentCells(g);
  const r1 = g.buildTower('archer', cells[0].x, cells[0].y);
  A.ok(r1.ok, 'first build ok');
  const r2 = g.buildTower('cannon', cells[0].x, cells[0].y);
  A.ok(!r2.ok, 'second build on same cell rejected');
  A.eq(r2.error, 'occupied', 'error reason occupied');
  A.eq(g.towers.length, 1, 'still one tower');
});

A.test('cannot build off the map', () => {
  const { g } = newGame();
  A.ok(!g.buildTower('archer', -1, 0).ok, 'negative x rejected');
  A.ok(!g.buildTower('archer', 0, -1).ok, 'negative y rejected');
  A.ok(!g.buildTower('archer', g.map.cols, 0).ok, 'x == cols rejected');
  A.ok(!g.buildTower('archer', 0, g.map.rows).ok, 'y == rows rejected');
  A.eq(g.towers.length, 0, 'nothing built');
});

A.test('cannot build without enough gold', () => {
  const { g } = newGame();
  g.gold = 10;
  const res = g.buildTower('sniper', ...(() => { const c = pathAdjacentCells(g)[0]; return [c.x, c.y]; })());
  A.ok(!res.ok, 'build rejected');
  A.eq(res.error, 'gold', 'error reason gold');
  A.eq(g.gold, 10, 'gold untouched');
  A.eq(g.towers.length, 0, 'no tower');
});

A.test('gold is deducted exactly (incl. cost-special spot)', () => {
  const { g } = newGame();
  const cells = pathAdjacentCells(g);
  const before = g.gold;
  const r = g.buildTower('archer', cells[0].x, cells[0].y);
  A.ok(r.ok, 'build ok');
  A.eq(before - g.gold, 70, 'archer costs exactly 70');
  // special cost spot: -20%
  const sp = g.map.specials.find(s => s.bonus === 'cost');
  if (sp) {
    const g2 = newGame().g;
    g2.gold = 10000;
    const cost = g2.buildCost('archer', sp.x, sp.y);
    A.eq(cost, Math.floor(70 * 0.8), 'cost special gives 20% off');
    const r2 = g2.buildTower('archer', sp.x, sp.y);
    A.eq(10000 - g2.gold, cost, 'gold deducted exactly on special');
  } else A.ok(true, 'no cost spot on meadow (ok)');
});

A.test('range-special spot boosts range', () => {
  const { g } = newGame();
  const sp = g.map.specials.find(s => s.bonus === 'range');
  A.ok(!!sp, 'meadow has a range spot');
  g.gold = 10000;
  const t = g.buildTower('archer', sp.x, sp.y).tower;
  const st = TD.towerStats(t);
  const normal = g.buildTower('archer', pathAdjacentCells(g).find(c => !(c.x === sp.x && c.y === sp.y)).x,
    pathAdjacentCells(g).find(c => !(c.x === sp.x && c.y === sp.y)).y).tower;
  const rSpecial = g.effRange(t, st);
  const rNormal = g.effRange(normal, st);
  A.near(rSpecial / rNormal, 1.15, 0.001, 'range spot +15%');
});

A.group('economy');

A.test('upgrade costs match table', () => {
  const { g } = newGame();
  g.gold = 10000;
  const cells = pathAdjacentCells(g);
  const t = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  const goldBefore = g.gold;
  const r2 = g.upgradeTower(t.id);
  A.ok(r2.ok, 'upgrade to 2 ok');
  A.eq(goldBefore - g.gold, TD.TOWERS.archer.cost[1], 'level 2 cost exact');
  const r3 = g.upgradeTower(t.id);
  A.eq(goldBefore - g.gold - TD.TOWERS.archer.cost[1], TD.TOWERS.archer.cost[2], 'level 3 cost exact');
  const r4 = g.upgradeTower(t.id);
  A.ok(!r4.ok && r4.error === 'maxlevel', 'cannot exceed level 3');
  A.eq(t.level, 3, 'level capped at 3');
});

A.test('specialization costs gold and is once-only', () => {
  const { g } = newGame();
  g.gold = 10000;
  const cells = pathAdjacentCells(g);
  const t = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  g.upgradeTower(t.id); g.upgradeTower(t.id);
  const before = g.gold;
  const r = g.chooseSpec(t.id, 'a');
  A.ok(r.ok, 'spec chosen');
  A.eq(before - g.gold, TD.TOWERS.archer.specCost, 'spec cost exact');
  const r2 = g.chooseSpec(t.id, 'b');
  A.ok(!r2.ok && r2.error === 'already', 'second spec rejected');
  A.eq(t.spec, 'a', 'spec stays a');
});

A.test('sell value is 70% of total invested', () => {
  const { g } = newGame();
  g.gold = 10000;
  const cells = pathAdjacentCells(g);
  const t = g.buildTower('cannon', cells[0].x, cells[0].y).tower;
  g.upgradeTower(t.id);
  g.chooseSpec(t.id, 'b'); // needs level 3
  g.upgradeTower(t.id);
  g.chooseSpec(t.id, 'b');
  // invested = 100 + 85 + 130 + 150
  const invested = TD.towerInvested(t);
  A.eq(invested, 100 + 85 + 130 + 150, 'invested tracked');
  const before = g.gold;
  const r = g.sellTower(t.id);
  A.ok(r.ok, 'sell ok');
  A.eq(r.value, Math.floor(invested * 0.7), 'sell value 70%');
  A.eq(g.gold - before, Math.floor(invested * 0.7), 'gold increased by sell value');
  A.eq(g.towerGrid[t.cx + ',' + t.cy], undefined, 'grid cleared');
});

A.test('no gold gain from upgrade-then-sell loops', () => {
  const { g } = newGame();
  g.gold = 10000;
  const cells = pathAdjacentCells(g);
  const start = g.gold;
  for (let i = 0; i < 5; i++) {
    const t = g.buildTower('archer', cells[i % cells.length].x, cells[i % cells.length].y).tower;
    g.upgradeTower(t.id);
    g.upgradeTower(t.id);
    g.chooseSpec(t.id, 'a');
    g.sellTower(t.id);
  }
  A.ok(g.gold < start, 'loop loses money overall: ' + g.gold + ' < ' + start);
  // single build→upgrade→sell cycle strictly loses (measured from before the build)
  const pre = g.gold;
  const t2 = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  g.upgradeTower(t2.id);
  g.sellTower(t2.id);
  A.ok(g.gold < pre, 'build+upgrade+sell loses money');
  // invariant: sell is always strictly less than invested, for every tower/level/spec
  for (const type of TD.TOWER_ORDER) {
    for (let level = 1; level <= 3; level++) {
      for (const spec of [null, 'a', 'b']) {
        const fake = { type, level, spec: level >= 3 ? spec : null };
        A.ok(TD.towerSellValue(fake) < TD.towerInvested(fake), 'sell < invested for ' + type + ' L' + level + ' ' + spec);
      }
    }
  }
});

A.test('interest is capped', () => {
  const { g } = newGame();
  g.gold = 100000;
  // simulate a wave clear via internal endWave path
  g.wave = 1; g.waveState = 'combat';
  g.spawnQueue = []; g.enemies = [];
  g.update(1 / 60); // triggers endWave
  // interest = min(floor(gold*0.05), 30) — gold grew by clear bonus first
  A.ok(g.stats.interest <= TD.INTEREST_CAP, 'interest capped at ' + TD.INTEREST_CAP);
  A.eq(g.stats.interest, Math.min(Math.floor((100000 + 20 + 5) * TD.INTEREST_RATE), TD.INTEREST_CAP), 'interest exact');
});

A.test('early start bonus scales with remaining prep and is once per wave', () => {
  const { g } = newGame();
  g.waveState = 'prep';
  g.prepT = 10;
  const bonus = g.earlyStartBonus();
  A.eq(bonus, 20, 'bonus = ceil(prepT*2)');
  const before = g.gold;
  g.startWave();
  A.eq(g.gold - before, 20, 'bonus paid');
  A.eq(g.stats.earlyBonus, 20, 'bonus tracked');
  // during combat no bonus
  A.eq(g.earlyStartBonus(), 0, 'no bonus in combat');
});

A.test('bounties pay on kill, scaled by difficulty and wave', () => {
  const { g } = newGame({ difficulty: 'easy' });
  g.wave = 5;
  const before = g.gold;
  const e = g.spawnEnemy('grunt', 0);
  g.killEnemy(e);
  const expect = Math.round(TD.ENEMIES.grunt.bounty * TD.DIFFS.easy.bountyMul * TD.bountyScaling(5));
  A.eq(g.gold - before, expect, 'bounty exact');
  A.eq(g.stats.kills, 1, 'kill counted');
});

process.exit(A.summary('placement+economy') > 0 ? 1 : 0);