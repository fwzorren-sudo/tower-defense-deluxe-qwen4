'use strict';
// Abilities: effects, cooldowns, no double-use.
const { loadTD } = require('./harness');
const A = require('./assert');
const { newGame, placeEnemy } = require('./helpers');
const { TD } = loadTD();

A.group('abilities');

A.test('airstrike damages everything in radius, nothing outside', () => {
  const { g } = newGame();
  const ab = TD.ABILITIES.airstrike;
  const inside1 = placeEnemy(g, 'grunt', 300, 300, { hp: 10000 });
  const inside2 = placeEnemy(g, 'grunt', 300 + ab.radius - 5, 300, { hp: 10000 });
  const outside = placeEnemy(g, 'grunt', 300 + ab.radius + 5, 300, { hp: 10000 });
  const r = g.useAbility('airstrike', 300, 300);
  A.ok(r.ok, 'airstrike used');
  A.near(10000 - inside1.hp, ab.damage, 0.01, 'inside 1 takes full damage');
  A.near(10000 - inside2.hp, ab.damage, 0.01, 'inside 2 takes full damage');
  A.eq(outside.hp, 10000, 'outside untouched');
  A.ok(g.events.some(ev => ev.type === 'explosion'), 'explosion event');
});

A.test('airstrike needs a target point', () => {
  const { g } = newGame();
  const r = g.useAbility('airstrike');
  A.ok(!r.ok && r.error === 'target', 'missing point rejected');
  A.eq(g.abilityCd.airstrike, 0, 'no cooldown spent on failed use');
});

A.test('airstrike hits stealth (global magic) but not vanished bosses', () => {
  const { g } = newGame();
  const ab = TD.ABILITIES.airstrike;
  const st = placeEnemy(g, 'stealth', 300, 300, { hp: 10000 });
  const sh = placeEnemy(g, 'shadow', 320, 300, { hp: 10000 });
  sh.vanish = true;
  g.useAbility('airstrike', 300, 300);
  A.near(10000 - st.hp, ab.damage, 0.01, 'stealth hit');
  A.eq(sh.hp, 10000, 'vanished boss invulnerable to airstrike');
});

A.test('freeze stuns all enemies for the stated duration', () => {
  const { g } = newGame();
  const ab = TD.ABILITIES.freeze;
  const e1 = placeEnemy(g, 'grunt', 100, 100, { frozen: false });
  const e2 = placeEnemy(g, 'grunt', 200, 200, { frozen: false });
  const r = g.useAbility('freeze');
  A.ok(r.ok, 'freeze used');
  A.near(e1.stunT, ab.stunDur, 0.001, 'enemy 1 stunned');
  A.near(e2.stunT, ab.stunDur, 0.001, 'enemy 2 stunned');
  A.ok(g.events.some(ev => ev.type === 'freeze'), 'freeze event');
  // stun actually stops movement
  const x0 = e1.x, y0 = e1.y;
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  A.ok(Math.abs(e1.x - x0) < 0.001 && Math.abs(e1.y - y0) < 0.001, 'frozen in place');
});

A.test('freeze respects CC immunity', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'grunt', 100, 100, { frozen: false });
  e.ccImmune = true;
  g.useAbility('freeze');
  A.eq(e.stunT, 0, 'immune enemy not stunned');
});

A.test('gold rush pays out and is tracked', () => {
  const { g } = newGame();
  const ab = TD.ABILITIES.goldrush;
  const before = g.gold;
  const earned0 = g.stats.goldEarned;
  const r = g.useAbility('goldrush');
  A.ok(r.ok, 'gold rush used');
  A.eq(g.gold - before, ab.gold, 'gold added exactly');
  A.eq(g.stats.goldEarned - earned0, ab.gold, 'tracked as earned');
  A.ok(g.events.some(ev => ev.type === 'goldrush'), 'event fired');
});

A.group('abilities: cooldowns');

A.test('used abilities lock out until cooldown expires', () => {
  const { g } = newGame();
  for (const name of ['airstrike', 'freeze', 'goldrush']) {
    const cd = TD.ABILITIES[name].cd;
    const r1 = name === 'airstrike' ? g.useAbility(name, 100, 100) : g.useAbility(name);
    A.ok(r1.ok, name + ' first use ok');
    A.near(g.abilityCd[name], cd, 0.001, name + ' cooldown set to ' + cd);
    const r2 = name === 'airstrike' ? g.useAbility(name, 100, 100) : g.useAbility(name);
    A.ok(!r2.ok && r2.error === 'cooldown', name + ' double-use rejected');
    // cooldown ticks down with the sim
    for (let i = 0; i < 60; i++) g.update(1 / 60);
    A.near(g.abilityCd[name], cd - 1, 0.01, name + ' cooldown ticks down');
    // still locked, then ready after the full cd
    for (let i = 0; i < Math.ceil((cd - 1) * 60) + 5; i++) g.update(1 / 60);
    A.eq(g.abilityCd[name], 0, name + ' ready again');
    const r3 = name === 'airstrike' ? g.useAbility(name, 100, 100) : g.useAbility(name);
    A.ok(r3.ok, name + ' usable after cooldown');
  }
});

A.test('unknown ability rejected; gold rush does not affect lives/enemies', () => {
  const { g } = newGame();
  A.eq(g.useAbility('nuclear').error, 'unknown', 'unknown rejected');
  const e = placeEnemy(g, 'grunt', 100, 100, { hp: 50 });
  const lives0 = g.lives;
  g.useAbility('goldrush');
  A.eq(e.hp, 50, 'enemies untouched');
  A.eq(g.lives, lives0, 'lives untouched');
});

process.exit(A.summary('abilities') > 0 ? 1 : 0);