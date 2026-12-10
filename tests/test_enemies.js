'use strict';
// Every enemy type: movement, path/fork, flyer line, armor/shield, healer,
// splitter, stealth, bosses.
const { loadTD } = require('./harness');
const A = require('./assert');
const { newGame, placeEnemy, countType } = require('./helpers');
const { TD } = loadTD();

function distToPolyline(px, py, pts) {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const ax = pts[i].x, ay = pts[i].y, bx = pts[i + 1].x, by = pts[i + 1].y;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const d = Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
    if (d < best) best = d;
  }
  return best;
}

A.group('enemies: roster');

A.test('roster has 10+ normal types and 3 bosses with required traits', () => {
  const names = Object.keys(TD.ENEMIES);
  const bosses = names.filter(n => TD.ENEMIES[n].boss);
  A.ok(names.length >= 13, 'at least 13 types (' + names.length + ')');
  A.eq(bosses.length, 3, 'exactly 3 bosses');
  A.ok(TD.ENEMIES.runner.speed > TD.ENEMIES.grunt.speed, 'runner faster than grunt');
  A.ok(TD.ENEMIES.tank.hp > TD.ENEMIES.grunt.hp * 3, 'tank is a tank');
  A.eq(TD.ENEMIES.armored.armor, 25, 'armored has armor');
  A.ok(TD.ENEMIES.shielded.shield > 0 && TD.ENEMIES.shielded.shieldRegen > 0, 'shielded has regen shield');
  A.ok(TD.ENEMIES.flyer.flying, 'flyer flies');
  A.ok(TD.ENEMIES.healer.heal > 0 && TD.ENEMIES.healer.healRange > 0, 'healer heals');
  A.eq(TD.ENEMIES.splitter.splitInto, 'splitling', 'splitter splits');
  A.eq(TD.ENEMIES.splitter.splitCount, 2, 'splitter splits in 2');
  A.ok(TD.ENEMIES.stealth.stealth, 'stalker is stealth');
  A.ok(TD.ENEMIES.swarm.speed > TD.ENEMIES.grunt.speed, 'swarm is fast+weak');
  A.ok(TD.ENEMIES.warlord.summonEvery > 0, 'warlord summons');
  A.ok(TD.ENEMIES.golem.ccPhaseEvery > 0, 'golem has cc phases');
  A.ok(TD.ENEMIES.shadow.vanishEvery > 0 && TD.ENEMIES.shadow.allyShieldEvery > 0, 'shadow vanishes + shields allies');
});

A.group('enemies: movement');

A.test('grunt walks the path: dist grows, position on polyline, walk animation advances', () => {
  const { g } = newGame();
  const e = g.spawnEnemy('grunt', 0);
  const pts = g.geo.fullPaths[0].pts;
  A.near(e.dist, 0, 0.001, 'starts at dist 0');
  for (let i = 0; i < 120; i++) { // 2s at speed 55 → 110px
    g.update(1 / 60);
    A.ok(distToPolyline(e.x, e.y, pts) < 0.01, 'on path at tick ' + i);
  }
  A.near(e.dist, 110, 0.5, 'dist = speed * time');
  A.ok(e.walkPhase > 0, 'walkPhase advances (walking animation)');
});

A.test('grunt that reaches the exit leaks and is removed', () => {
  const { g } = newGame();
  const lives0 = g.lives;
  const e = g.spawnEnemy('grunt', 0);
  for (let i = 0; i < 3000 && !e.dead; i++) g.update(1 / 60);
  A.ok(e.dead, 'grunt eventually dies (leaks)');
  A.eq(g.lives, lives0 - 1, 'leak costs 1 life');
  A.eq(countType(g, 'grunt'), 0, 'removed from field');
});

A.test('snow fork: spawned enemies take the shorter branch and stay on it', () => {
  const { g } = newGame({ mapId: 'snow' });
  g.wave = 1;
  g.startWave();
  const shorter = g.geo.fullPaths[0].cells <= g.geo.fullPaths[1].cells ? 0 : 1;
  A.ok(g.spawnQueue.length > 0, 'wave queued');
  for (const s of g.spawnQueue) A.eq(s.pathIdx, shorter, 'queue assigns shortest branch');
  // and the enemy actually walks that polyline
  const e = g.spawnEnemy('grunt', shorter);
  const pts = g.geo.fullPaths[shorter].pts;
  for (let i = 0; i < 180; i++) {
    g.update(1 / 60);
    A.ok(distToPolyline(e.x, e.y, pts) < 0.01, 'stays on chosen branch');
  }
});

A.test('desert merge: enemies from both entrances share the merged tail', () => {
  const { g } = newGame({ mapId: 'desert' });
  g.wave = 1;
  g.startWave();
  const idxs = new Set(g.spawnQueue.map(s => s.pathIdx));
  A.ok(idxs.size >= 1, 'valid path indices');
  for (const s of g.spawnQueue) A.ok(s.pathIdx >= 0 && s.pathIdx < g.geo.fullPaths.length, 'in range');
  // two enemies from different entrances eventually overlap on the shared tail
  const e0 = g.spawnEnemy('grunt', 0);
  const e1 = g.spawnEnemy('grunt', 1);
  for (let i = 0; i < 60 * 40; i++) {
    g.update(1 / 60);
    if (e0.dead || e1.dead) break;
    if (Math.hypot(e0.x - e1.x, e0.y - e1.y) < 2) break;
  }
  A.ok(Math.hypot(e0.x - e1.x, e0.y - e1.y) < 2 || e0.dead || e1.dead,
    'paths converge (merge point reached)');
});

A.test('flyer travels a straight line to the exit and leaks', () => {
  const { g } = newGame();
  const f = g.spawnEnemy('flyer', 0);
  const sx = f.x, sy = f.y;
  for (let k = 0; k < 1200; k++) {
    g.update(1 / 60);
    const cross = (f.x - sx) * f.fdy - (f.y - sy) * f.fdx;
    A.near(cross, 0, 0.001, 'flyer stays on the straight line (tick ' + k + ')');
    if (f.dead) break;
  }
  A.ok(f.dead, 'flyer reaches exit');
  A.eq(g.lives, g.diff.lives - 1, 'flyer leak costs 1 life');
});

A.group('enemies: defenses');

A.test('shield absorbs first, resets regen delay, regens after delay, capped', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'shielded', 100, 100, { hp: 90 });
  A.eq(e.shield, 120, 'shield starts full');
  g.dealDamage(e, 100, { type: 'physical' });
  A.eq(e.shield, 20, '100 dmg → shield 20');
  A.eq(e.hp, 90, 'hp untouched while shield holds');
  A.eq(e.shieldHitT, 0, 'regen delay reset by hit');
  g.dealDamage(e, 50, { type: 'physical' });
  A.eq(e.shield, 0, 'shield broken');
  A.near(e.hp, 90 - 30, 0.001, 'overflow 30 hits hp');
  // no hits for 4.5s → regen 30/s for 0.5s
  for (let i = 0; i < 270; i++) g.update(1 / 60);
  A.near(e.shield, 15, 0.6, 'shield regens after delay (~15)');
  // long wait → capped at max
  for (let i = 0; i < 60 * 10; i++) g.update(1 / 60);
  A.eq(e.shield, e.maxShield, 'shield regen capped at max');
});

A.test('armor value used in effective armor', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'armored', 100, 100, { hp: 500 });
  A.eq(g.effArmor(e), 25, 'armored armor 25');
  const st = placeEnemy(g, 'stealth', 120, 120, { hp: 500 });
  A.eq(g.effArmor(st), 5, 'stalker armor 5');
});

A.group('enemies: healer');

A.test('healer heals wounded allies in range, never above max HP', () => {
  const { g } = newGame();
  const h = placeEnemy(g, 'healer', 100, 100);
  const hurt = placeEnemy(g, 'grunt', 150, 100, { hp: 10 }); // 50px away ≤ 90
  hurt.maxHp = 45;
  const full = placeEnemy(g, 'grunt', 160, 100, { hp: 45 }); // full hp
  full.maxHp = 45; // pin maxHp: placeEnemy scales it by difficulty/map, so "full" must be explicit
  const far = placeEnemy(g, 'grunt', 400, 400, { hp: 10 }); // out of range
  far.maxHp = 45;
  for (let i = 0; i < 60; i++) g.update(1 / 60); // 1s → +12
  A.near(hurt.hp, 22, 0.01, 'wounded ally healed 12/s');
  A.eq(full.hp, 45, 'full-hp ally untouched');
  A.eq(far.hp, 10, 'ally out of range not healed');
  // cap at maxHp
  hurt.hp = 44;
  for (let i = 0; i < 120; i++) g.update(1 / 60);
  A.eq(hurt.hp, 45, 'heal never exceeds maxHp');
  A.ok(h.hp > 0, 'healer alive');
});

A.group('enemies: splitter & stealth');

A.test('splitter spawns 2 splitlings at its spot on death', () => {
  const { g } = newGame();
  const s = placeEnemy(g, 'splitter', 200, 200, { hp: 10 });
  s.pathIdx = 0; s.wpIdx = 3; s.dist = 123;
  g.killEnemy(s);
  const kids = g.enemies.filter(e => e.type === 'splitling' && !e.dead);
  A.eq(kids.length, 2, 'two splitlings');
  for (const k of kids) {
    A.ok(Math.hypot(k.x - 200, k.y - 200) <= 7, 'child near parent spot');
    A.eq(k.wpIdx, 3, 'child continues on same waypoint');
    A.eq(k.dist, 123, 'child inherits dist');
  }
  A.eq(g.stats.kills, 1, 'splitter kill counted');
});

A.test('stealth moves, is hidden by default, revealed only by detection', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'stealth', 100, 100, { frozen: false });
  A.eq(e.revealed, false, 'hidden at spawn');
  const x0 = e.x;
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  A.ok(e.x !== x0 || e.y !== 100, 'stealth moves while hidden');
  A.eq(e.revealed, false, 'still hidden with no detectors');
});

A.group('enemies: bosses');

A.test('warlord summons runners every 6s', () => {
  const { g } = newGame();
  const w = placeEnemy(g, 'warlord', 300, 300);
  A.eq(countType(g, 'runner'), 0, 'no runners yet');
  for (let i = 0; i < 361; i++) g.update(1 / 60); // 6s (+1 tick for float drift)
  A.eq(countType(g, 'runner'), 2, 'two runners summoned at 6s');
  for (const r of g.enemies) if (r.type === 'runner') {
    A.ok(Math.hypot(r.x - 300, r.y - 300) < 0.5, 'runner spawns at warlord');
  }
  for (let i = 0; i < 361; i++) g.update(1 / 60); // another 6s
  A.eq(countType(g, 'runner'), 4, 'summons repeat every 6s');
  A.ok(g.events.some(ev => ev.type === 'summon'), 'summon event fired');
});

A.test('golem cycles CC-immune phases (immune 4s, vulnerable after)', () => {
  const { g } = newGame();
  const go = placeEnemy(g, 'golem', 300, 300, { frozen: false });
  A.eq(go.ccImmune, false, 'vulnerable at start');
  g.applyStun(go, 5);
  A.eq(go.stunT, 5, 'stun lands while vulnerable');
  go.stunT = 0;
  for (let i = 0; i < 486; i++) g.update(1 / 60); // 8.1s → immune phase
  A.eq(go.ccImmune, true, 'CC-immune at 8s');
  g.applyStun(go, 5);
  A.eq(go.stunT, 0, 'stun blocked during immune phase');
  g.applySlow(go, 0.5, 3);
  A.eq(go.slow, null, 'slow blocked during immune phase');
  for (let i = 0; i < 246; i++) g.update(1 / 60); // to 12.1s → back to vulnerable
  A.eq(go.ccImmune, false, 'vulnerable again at 12s');
  g.applyStun(go, 5);
  A.eq(go.stunT, 5, 'stun lands again');
});

A.test('shadow vanishes (untargetable + invulnerable) then returns', () => {
  const { g } = newGame();
  g.gold = 100000;
  const cells = require('./helpers').pathAdjacentCells(g);
  const t = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  const sh = placeEnemy(g, 'shadow', t.x + 50, t.y);
  A.eq(g.acquireTarget(t, TD.towerStats(t)), sh, 'targetable before vanish');
  for (let i = 0; i < 546; i++) g.update(1 / 60); // 9.1s → vanish on
  A.eq(sh.vanish, true, 'shadow vanishes at 9s');
  A.eq(g.canTarget(t, sh), false, 'cannot target vanished shadow');
  A.eq(g.acquireTarget(t, TD.towerStats(t)), null, 'no target while vanished');
  const hp0 = sh.hp;
  A.eq(g.dealDamage(sh, 500, { type: 'magic' }), 0, 'vanish = invulnerable');
  A.eq(sh.hp, hp0, 'no damage while vanished');
  for (let i = 0; i < 186; i++) g.update(1 / 60); // to 12.2s → back
  A.eq(sh.vanish, false, 'shadow returns at 12s');
  A.ok(g.canTarget(t, sh), 'targetable again');
});

A.test('shadow shields allies within range every 12s', () => {
  const { g } = newGame();
  const sh = placeEnemy(g, 'shadow', 300, 300);
  const nearAlly = placeEnemy(g, 'grunt', sh.x + 60, sh.y);
  const farAlly = placeEnemy(g, 'grunt', sh.x + 200, sh.y);
  for (let i = 0; i < 719; i++) g.update(1 / 60); // just under 12s
  A.eq(nearAlly.shield, 0, 'no shield before 12s');
  for (let i = 0; i < 5; i++) g.update(1 / 60); // 12s+ → ally shield pulse
  A.eq(nearAlly.shield, 150, 'ally within 110px got shield 150');
  A.eq(nearAlly.maxShield, 150, 'ally maxShield raised');
  A.eq(farAlly.shield, 0, 'ally out of range untouched');
  A.ok(g.events.some(ev => ev.type === 'allyshield'), 'allyshield event fired');
});

A.test('boss leak costs 5 lives', () => {
  const { g } = newGame();
  const lives0 = g.lives;
  const w = g.spawnEnemy('warlord', 0);
  g.leakEnemy(w);
  A.eq(g.lives, lives0 - 5, 'warlord leak costs 5');
});

process.exit(A.summary('enemies') > 0 ? 1 : 0);