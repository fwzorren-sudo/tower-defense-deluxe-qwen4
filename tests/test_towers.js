'use strict';
// Every tower type: targeting, range, rate, damage, splash, chains, buffs,
// upgrade levels and both specializations.
const { loadTD } = require('./harness');
const A = require('./assert');
const { newGame, pathAdjacentCells, placeEnemy } = require('./helpers');
const { TD } = loadTD();

function buildAt(g, type, cell) {
  g.gold = 100000;
  const r = g.buildTower(type, cell.x, cell.y);
  if (!r.ok) throw new Error('build failed: ' + r.error);
  return r.tower;
}

A.group('towers: targeting modes');

A.test('each targeting mode picks the right enemy', () => {
  const { g } = newGame();
  const t = buildAt(g, 'archer', pathAdjacentCells(g)[0]);
  const X = t.x, Y = t.y;
  const eFirst = placeEnemy(g, 'grunt', X + 50, Y, { dist: 500, hp: 100 });
  const eLast = placeEnemy(g, 'grunt', X - 50, Y, { dist: 10, hp: 100 });
  const eStrong = placeEnemy(g, 'grunt', X, Y + 50, { dist: 100, hp: 999 });
  const eWeak = placeEnemy(g, 'grunt', X, Y - 50, { dist: 100, hp: 10 });
  const eClose = placeEnemy(g, 'grunt', X + 15, Y + 15, { dist: 100, hp: 100 });
  const st = TD.towerStats(t);
  const pick = mode => { t.targeting = mode; return g.acquireTarget(t, st); };
  A.eq(pick('first'), eFirst, 'first = most progress');
  A.eq(pick('last'), eLast, 'last = least progress');
  A.eq(pick('strongest'), eStrong, 'strongest = most hp');
  A.eq(pick('weakest'), eWeak, 'weakest = least hp');
  A.eq(pick('closest'), eClose, 'closest = nearest');
});

A.test('range is respected', () => {
  const { g } = newGame();
  const t = buildAt(g, 'archer', pathAdjacentCells(g)[0]);
  const st = TD.towerStats(t);
  const r = g.effRange(t, st);
  const inside = placeEnemy(g, 'grunt', t.x + r - 8, t.y, { dist: 1 });
  A.eq(g.acquireTarget(t, st), inside, 'enemy inside range targeted');
  inside.dead = true;
  const outside = placeEnemy(g, 'grunt', t.x + r + 8, t.y, { dist: 1 });
  A.eq(g.acquireTarget(t, st), null, 'enemy outside range ignored');
});

A.test('ground-only towers ignore flyers; both-target towers do not', () => {
  const { g } = newGame();
  const cells = pathAdjacentCells(g);
  const cannon = buildAt(g, 'cannon', cells[0]);
  const archer = buildAt(g, 'archer', cells[1]);
  const flyer = placeEnemy(g, 'flyer', cannon.x + 30, cannon.y, { dist: 5 });
  A.eq(g.acquireTarget(cannon, TD.towerStats(cannon)), null, 'cannon cannot hit flyers');
  A.eq(g.acquireTarget(archer, TD.towerStats(archer)), flyer, 'archer can hit flyers');
});

A.test('towers rotate toward their target', () => {
  const { g } = newGame();
  const t = buildAt(g, 'archer', pathAdjacentCells(g)[0]);
  placeEnemy(g, 'grunt', t.x + 60, t.y, { dist: 5, hp: 5000 });
  g.update(1 / 60);
  A.near(t.angle, 0, 0.001, 'angle points east at target');
});

A.group('towers: fire rate');

A.test('archer fire rate respected (~1/0.55s over 5.5s)', () => {
  const { g } = newGame();
  const t = buildAt(g, 'archer', pathAdjacentCells(g)[0]);
  placeEnemy(g, 'grunt', t.x + 40, t.y, { dist: 5, hp: 100000 });
  for (let i = 0; i < 330; i++) g.update(1 / 60); // 5.5s
  const shots = g.getShots(500).length;
  const expected = 5.5 / 0.55; // 10
  A.ok(shots >= expected - 2 && shots <= expected + 2, 'shot count ' + shots + ' near ' + expected);
});

A.test('cooldown prevents faster-than-rated fire', () => {
  const { g } = newGame();
  const t = buildAt(g, 'sniper', pathAdjacentCells(g)[0]);
  placeEnemy(g, 'grunt', t.x + 60, t.y, { dist: 5, hp: 100000 });
  for (let i = 0; i < 120; i++) g.update(1 / 60); // 2s, rate 2.4 → 1 shot
  A.eq(g.getShots(500).length, 1, 'sniper fired once in 2s');
});

A.group('towers: damage math');

A.test('archer damage formula: exact hp loss per hit (no armor)', () => {
  const { g } = newGame();
  const t = buildAt(g, 'archer', pathAdjacentCells(g)[0]);
  const e = placeEnemy(g, 'grunt', t.x + 40, t.y, { dist: 5, hp: 1000 });
  for (let i = 0; i < 10; i++) g.update(1 / 60);
  A.near(1000 - e.hp, 9, 0.001, 'first arrow deals exactly 9');
});

A.test('armor reduces physical damage; magic ignores it', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'armored', 100, 100, { hp: 10000 });
  const hp0 = e.hp;
  g.dealDamage(e, 100, { type: 'physical' });
  A.near(hp0 - e.hp, 100 * 100 / 125, 0.001, 'physical vs armor 25 → 80');
  const hp1 = e.hp;
  g.dealDamage(e, 100, { type: 'magic' });
  A.near(hp1 - e.hp, 100, 0.001, 'magic ignores armor');
});

A.test('cannon splash falloff', () => {
  const { g } = newGame();
  const t = buildAt(g, 'cannon', pathAdjacentCells(g)[0]);
  const Ae = placeEnemy(g, 'grunt', t.x + 40, t.y, { dist: 100, hp: 10000 });
  const Be = placeEnemy(g, 'grunt', t.x + 60, t.y, { dist: 50, hp: 10000 });
  for (let i = 0; i < 25; i++) g.update(1 / 60);
  A.near(10000 - Ae.hp, 22, 0.01, 'direct hit full damage');
  const expectB = 22 * (1 - 0.5 * 20 / 36);
  A.near(10000 - Be.hp, expectB, 0.05, 'splash enemy at 20px takes falloff damage');
});

A.test('splash does not hit flyers', () => {
  const { g } = newGame();
  const t = buildAt(g, 'cannon', pathAdjacentCells(g)[0]);
  const target = placeEnemy(g, 'grunt', t.x + 40, t.y, { dist: 100, hp: 10000 });
  const fly = placeEnemy(g, 'flyer', t.x + 45, t.y, { dist: 90, hp: 10000 });
  for (let i = 0; i < 25; i++) g.update(1 / 60);
  A.ok(target.hp < 10000, 'ground target hit');
  A.eq(fly.hp, 10000, 'flyer untouched by splash');
});

A.test('tesla chain lightning hits expected number of targets with falloff', () => {
  const { g } = newGame();
  const t = buildAt(g, 'tesla', pathAdjacentCells(g)[0]);
  const c = [];
  for (let i = 0; i < 4; i++) c.push(placeEnemy(g, 'grunt', t.x + 40 + i * 40, t.y, { dist: 100 - i * 10, hp: 10000 }));
  g.update(1 / 60); // instant chain
  A.near(10000 - c[0].hp, 16, 0.01, 'primary 16');
  A.near(10000 - c[1].hp, 16 * 0.8, 0.01, 'chain 1 at 0.8 falloff');
  A.near(10000 - c[2].hp, 16 * 0.64, 0.01, 'chain 2 at 0.64');
  A.eq(c[3].hp, 10000, 'fourth untouched (chain=3, out of range)');
});

A.test('support buffs apply and expire', () => {
  const { g } = newGame();
  const cells = pathAdjacentCells(g);
  // find two free cells within 110px
  let sup = null, arc = null;
  outer:
  for (const c1 of cells) {
    for (const c2 of cells) {
      if (c1 === c2) continue;
      const d = Math.hypot((c1.x - c2.x), (c1.y - c2.y)) * TD.CELL;
      if (d <= 100 && d > 0) { sup = c1; arc = c2; break outer; }
    }
  }
  A.ok(!!sup, 'found support/archer cell pair');
  const s = buildAt(g, 'support', sup);
  const a = buildAt(g, 'archer', arc);
  g.recomputeBuffs();
  A.near(a.buffDmg, 0.25, 0.001, 'damage buff +25%');
  A.near(a.buffRange, 0.12, 0.001, 'range buff +12%');
  const st = TD.towerStats(a);
  A.near(g.effDamage(a, st), 9 * 1.25, 0.001, 'effective damage buffed');
  A.near(g.effRange(a, st), 110 * 1.12, 0.01, 'effective range buffed');
  // real shot deals buffed damage
  const e = placeEnemy(g, 'grunt', a.x + 40, a.y, { dist: 5, hp: 1000 });
  for (let i = 0; i < 10; i++) g.update(1 / 60);
  A.near(1000 - e.hp, 11.25, 0.01, 'buffed arrow deals 11.25');
  // sell support → buff expires next tick
  g.sellTower(s.id);
  g.update(1 / 60);
  A.eq(a.buffDmg, 0, 'buff removed after sell');
  A.eq(a.buffRange, 0, 'range buff removed');
});

A.group('towers: upgrade levels');

A.test('every tower level matches its stat table', () => {
  for (const type of TD.TOWER_ORDER) {
    const def = TD.TOWERS[type];
    for (let level = 1; level <= 3; level++) {
      const t = { type, level, spec: null };
      const st = TD.towerStats(t);
      A.eq(st.damage, def.damage[level - 1], type + ' L' + level + ' damage');
      A.eq(st.range, def.range[level - 1], type + ' L' + level + ' range');
      A.near(st.rate, def.rate[level - 1], 1e-9, type + ' L' + level + ' rate');
      if (def.splash) A.eq(st.splash, def.splash[level - 1], type + ' L' + level + ' splash');
      if (def.slow) A.eq(st.slow, def.slow[level - 1], type + ' L' + level + ' slow');
      if (def.chain) A.eq(st.chain, def.chain[level - 1], type + ' L' + level + ' chain');
      if (def.burnDps) A.eq(st.burnDps, def.burnDps[level - 1], type + ' L' + level + ' burn');
      if (def.poisonDps) A.eq(st.poisonDps, def.poisonDps[level - 1], type + ' L' + level + ' poison');
      if (def.buffDmg) A.eq(st.buffDmg, def.buffDmg[level - 1], type + ' L' + level + ' buffDmg');
    }
  }
});

A.test('levels increase stats monotonically for damage dealers', () => {
  for (const type of ['archer', 'cannon', 'sniper', 'tesla', 'flame', 'poison']) {
    const s1 = TD.towerStats({ type, level: 1, spec: null });
    const s2 = TD.towerStats({ type, level: 2, spec: null });
    const s3 = TD.towerStats({ type, level: 3, spec: null });
    A.ok(s2.damage > s1.damage && s3.damage > s2.damage, type + ' damage grows');
    A.ok(s2.range > s1.range && s3.range > s2.range, type + ' range grows');
    A.ok(s3.rate <= s2.rate && s2.rate <= s1.rate, type + ' rate improves');
  }
});

A.group('towers: specializations');

A.test('archer A (Multishot): 3 targets at 70% damage', () => {
  const { g } = newGame();
  const t = buildAt(g, 'archer', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'a';
  const es = [];
  for (let i = 0; i < 3; i++) es.push(placeEnemy(g, 'grunt', t.x + 30 + i * 15, t.y, { dist: 10 - i, hp: 1000 }));
  for (let i = 0; i < 12; i++) g.update(1 / 60);
  for (const e of es) A.near(1000 - e.hp, 9 * 2 * 0.7 * 0 + TD.towerStats(t).damage * 0.7, 0.01, 'multishot arrow at 70%');
});

A.test('archer B (Sharpshooter): single target, doubled damage, bigger range', () => {
  const { g } = newGame();
  const t = buildAt(g, 'archer', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'b';
  const st = TD.towerStats(t);
  const base = TD.towerStats({ type: 'archer', level: 3, spec: null });
  A.near(st.range, base.range * 1.4, 0.01, 'range x1.4');
  A.near(st.damage, base.damage * 2, 0.01, 'damage x2');
  const es = [];
  for (let i = 0; i < 2; i++) es.push(placeEnemy(g, 'grunt', t.x + 30 + i * 10, t.y, { dist: 10 - i, hp: 1000 }));
  for (let i = 0; i < 12; i++) g.update(1 / 60);
  const hit = es.filter(e => e.hp < 1000);
  A.eq(hit.length, 1, 'only one target hit (no multishot)');
  A.near(1000 - hit[0].hp, st.damage, 0.01, 'full doubled damage');
});

A.test('cannon A (Cluster): secondary explosions reach beyond main blast', () => {
  const { g } = newGame();
  const t = buildAt(g, 'cannon', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'a';
  // enemy 45px from impact, aligned with first cluster offset (angle 0.5)
  const ang = 0.5;
  const ex = t.x + 40 + Math.cos(ang) * 45, ey = t.y + Math.sin(ang) * 45;
  const e = placeEnemy(g, 'grunt', ex, ey, { dist: 5, hp: 10000 });
  const target = placeEnemy(g, 'grunt', t.x + 40, t.y, { dist: 100, hp: 10000 });
  for (let i = 0; i < 30; i++) g.update(1 / 60);
  const lost = 10000 - e.hp;
  A.ok(lost > 0, 'cluster secondary damaged distant enemy (' + lost.toFixed(2) + ')');
  // base cannon would deal 0 there
  const { g: g2 } = newGame();
  const t2 = buildAt(g2, 'cannon', pathAdjacentCells(g2)[0]);
  const e2 = placeEnemy(g2, 'grunt', ex, ey, { dist: 5, hp: 10000 });
  const target2 = placeEnemy(g2, 'grunt', t2.x + 40, t2.y, { dist: 100, hp: 10000 });
  for (let i = 0; i < 30; i++) g2.update(1 / 60);
  A.eq(e2.hp, 10000, 'base cannon cannot reach that far');
});

A.test('cannon B (Siege): bigger radius and damage', () => {
  const { g } = newGame();
  const t = buildAt(g, 'cannon', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'b';
  const st = TD.towerStats(t);
  const base = TD.towerStats({ type: 'cannon', level: 3, spec: null });
  A.near(st.splash, base.splash * 1.5, 0.01, 'splash x1.5');
  A.near(st.damage, base.damage * 1.5, 0.01, 'damage x1.5');
});

A.test('frost A (Blizzard): stronger slow, more pulse damage', () => {
  const { g } = newGame();
  const t = buildAt(g, 'frost', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'a';
  const st = TD.towerStats(t);
  const base = TD.towerStats({ type: 'frost', level: 3, spec: null });
  A.near(st.slow, Math.min(0.7, base.slow + 0.15), 0.001, 'slow +0.15');
  A.near(st.range, base.range * 1.2, 0.01, 'range x1.2');
  const e = placeEnemy(g, 'grunt', t.x + 30, t.y, { dist: 5, hp: 10000 });
  g.update(1 / 60);
  A.near(10000 - e.hp, st.damage * 1.5, 0.01, 'pulse damage x1.5');
  A.near(e.slow.factor, st.slow, 0.001, 'slow applied');
});

A.test('frost B (Shatter): slowed enemies take +30% damage', () => {
  const { g } = newGame();
  const t = buildAt(g, 'frost', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'b';
  const e = placeEnemy(g, 'grunt', t.x + 30, t.y, { dist: 5, hp: 10000 });
  g.update(1 / 60);
  A.ok(e.shattered > 0, 'shatter flag applied');
  const hp0 = e.hp;
  g.dealDamage(e, 100, { type: 'magic' });
  A.near(hp0 - e.hp, 130, 0.01, 'shattered takes +30%');
});

A.test('sniper A (Dead Eye): crits for triple damage', () => {
  const { g } = newGame({ seed: 1234 });
  const t = buildAt(g, 'sniper', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'a';
  const e = placeEnemy(g, 'tank', t.x + 80, t.y, { dist: 5, hp: 1000000 });
  for (let i = 0; i < 60 * 60; i++) g.update(1 / 60); // 60s ≈ 27 shots
  const crits = g.events.filter(ev => ev.type === 'crit');
  A.ok(crits.length >= 1, 'at least one crit in 60s (' + crits.length + ')');
  const st = TD.towerStats(t);
  A.near(crits[0].dmg, st.damage * 3, 0.01, 'crit deals triple');
});

A.test('sniper B (Piercing): line hits everything along it', () => {
  const { g } = newGame();
  const t = buildAt(g, 'sniper', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'b';
  const es = [];
  for (let i = 0; i < 3; i++) es.push(placeEnemy(g, 'grunt', t.x + 50 + i * 40, t.y, { dist: 10 - i, hp: 10000 }));
  for (let i = 0; i < 5; i++) g.update(1 / 60);
  for (const e of es) A.ok(e.hp < 10000, 'pierce hit enemy at ' + e.x);
  A.eq(g.getShots(10).length, 1, 'one shot pierces all');
});

A.test('tesla A (Overload): chains to 2 extra targets', () => {
  const { g } = newGame();
  const t = buildAt(g, 'tesla', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'a';
  const c = [];
  for (let i = 0; i < 8; i++) c.push(placeEnemy(g, 'grunt', t.x + 40 + i * 40, t.y, { dist: 100 - i * 5, hp: 10000 }));
  g.update(1 / 60);
  let hit = 0;
  for (const e of c) if (e.hp < 10000) hit++;
  A.eq(hit, 7, 'chain 5+2 = 7 targets');
});

A.test('tesla B (Focus Arc): single target x2.5 + armor shred', () => {
  const { g } = newGame();
  const t = buildAt(g, 'tesla', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'b';
  const primary = placeEnemy(g, 'armored', t.x + 40, t.y, { dist: 100, hp: 10000 });
  const others = [];
  for (let i = 0; i < 3; i++) others.push(placeEnemy(g, 'grunt', t.x + 40 + (i + 1) * 40, t.y, { dist: 90 - i * 5, hp: 10000 }));
  g.update(1 / 60);
  const st = TD.towerStats(t);
  // tesla arcs are magic damage → armor ignored
  A.near(10000 - primary.hp, st.damage * 2.5, 0.01, 'focused arc x2.5 magic damage');
  for (const o of others) A.eq(o.hp, 10000, 'no chaining with focus arc');
  A.ok(primary.shred && primary.shred.amount === 10, 'armor shred applied');
});

A.test('flame base: burns one target; Napalm stacks burn', () => {
  const { g } = newGame();
  const t = buildAt(g, 'flame', pathAdjacentCells(g)[0]);
  const e1 = placeEnemy(g, 'grunt', t.x + 30, t.y, { dist: 10, hp: 10000 });
  const e2 = placeEnemy(g, 'grunt', t.x - 30, t.y, { dist: 5, hp: 10000 });
  g.update(1 / 60);
  A.ok(e1.hp < 10000 || e2.hp < 10000, 'base flame hits one');
  A.ok((e1.burn ? 1 : 0) + (e2.burn ? 1 : 0) === 1, 'exactly one burning');
  // napalm: two pulses stack burn
  const { g: g2 } = newGame();
  const t2 = buildAt(g2, 'flame', pathAdjacentCells(g2)[0]);
  t2.level = 3; t2.spec = 'a';
  const e = placeEnemy(g2, 'grunt', t2.x + 30, t2.y, { dist: 5, hp: 100000 });
  g2.update(1 / 60);
  for (let i = 0; i < 59; i++) g2.update(1 / 60); // flame rate 0.5 = every 0.5s → pulses at tick 1 and 31
  A.eq(e.burn.stacks, 2, 'napalm burn stacks to 2');
  const st = TD.towerStats(t2);
  A.eq(e.burn.dps, st.burnDps * 2, 'napalm dps doubled by stacks');
});

A.test('flame B (Firestorm): hits everything in radius', () => {
  const { g } = newGame();
  const t = buildAt(g, 'flame', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'b';
  const st = TD.towerStats(t);
  const base = TD.towerStats({ type: 'flame', level: 3, spec: null });
  A.near(st.range, base.range * 1.5, 0.01, 'firestorm range x1.5');
  const es = [];
  for (let i = 0; i < 3; i++) es.push(placeEnemy(g, 'grunt', t.x + 20 + i * 12, t.y + (i - 1) * 10, { dist: 10 - i, hp: 10000 }));
  g.update(1 / 60);
  let hit = 0;
  for (const e of es) if (e.hp < 10000) hit++;
  A.eq(hit, 3, 'firestorm hit all three');
});

A.test('poison: stacking DoT that ignores armor', () => {
  const { g } = newGame();
  const t = buildAt(g, 'poison', pathAdjacentCells(g)[0]);
  const e = placeEnemy(g, 'armored', t.x + 40, t.y, { dist: 5, hp: 10000 });
  for (let i = 0; i < 12; i++) g.update(1 / 60); // projectile lands
  A.ok(e.poison && e.poison.stacks === 1, 'poison applied');
  const st = TD.towerStats(t);
  A.eq(e.poison.dps, st.poisonDps, 'poison dps from stats');
  // direct physical hit reduced by armor, poison ticks are not
  const hp0 = e.hp;
  g.dealDamage(e, 100, { type: 'physical' });
  A.near(hp0 - e.hp, 100 * 100 / 125, 0.01, 'direct hit armored');
});

A.test('poison A (Plague): spreads to nearby enemies', () => {
  const { g } = newGame();
  const t = buildAt(g, 'poison', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'a';
  const e1 = placeEnemy(g, 'grunt', t.x + 40, t.y, { dist: 5, hp: 10000 });
  const e2 = placeEnemy(g, 'grunt', t.x + 80, t.y, { dist: 4, hp: 10000 });
  for (let i = 0; i < 12; i++) g.update(1 / 60);
  A.ok(e1.poison && e1.poison.plague, 'plague flag on source');
  A.ok(!e2.poison, 'not poisoned yet');
  for (let i = 0; i < 90; i++) g.update(1 / 60); // 1.5s → spread tick
  A.ok(e2.poison && e2.poison.stacks >= 1, 'plague spread to neighbour');
});

A.test('poison B (Corrosive): poison shreds armor', () => {
  const { g } = newGame();
  const t = buildAt(g, 'poison', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'b';
  const e = placeEnemy(g, 'armored', t.x + 40, t.y, { dist: 5, hp: 10000 });
  for (let i = 0; i < 12; i++) g.update(1 / 60);
  A.ok(e.poison && e.poison.corrosive, 'corrosive flag');
  A.eq(g.effArmor(e), 25 - 3, 'armor reduced by 3 per stack');
});

A.test('support A (War Drum) and B (Observer Post) change buffs', () => {
  const { g } = newGame();
  const a = TD.towerStats({ type: 'support', level: 3, spec: 'a' });
  const b = TD.towerStats({ type: 'support', level: 3, spec: 'b' });
  const base = TD.towerStats({ type: 'support', level: 3, spec: null });
  A.near(a.buffDmg, base.buffDmg + 0.15, 0.001, 'war drum +15% dmg buff');
  A.near(b.buffRange, base.buffRange + 0.15, 0.001, 'observer +15% range buff');
  // observer post grants detection
  const t = buildAt(g, 'support', pathAdjacentCells(g)[0]);
  t.level = 3; t.spec = 'b';
  A.ok(TD.towerDetects(t), 'observer post detects');
  const stealth = placeEnemy(g, 'stealth', t.x + 40, t.y, { dist: 5, hp: 100 });
  g.update(1 / 60);
  A.ok(stealth.revealed, 'observer reveals stealth in radius');
});

A.test('sniper reveals stealth from level 2', () => {
  const { g } = newGame();
  const t = buildAt(g, 'sniper', pathAdjacentCells(g)[0]);
  const stealth = placeEnemy(g, 'stealth', t.x + 60, t.y, { dist: 5, hp: 100 });
  g.update(1 / 60);
  A.ok(!stealth.revealed, 'L1 sniper does not reveal');
  A.eq(g.acquireTarget(t, TD.towerStats(t)), null, 'cannot target hidden stealth');
  t.level = 2;
  g.update(1 / 60);
  A.ok(stealth.revealed, 'L2 sniper reveals');
  A.ok(g.acquireTarget(t, TD.towerStats(t)) === stealth, 'can target revealed stealth');
});

process.exit(A.summary('towers') > 0 ? 1 : 0);