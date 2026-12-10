'use strict';
// Status effects: apply, stack/refresh rules, expiry, caps.
const { loadTD } = require('./harness');
const A = require('./assert');
const { newGame, placeEnemy } = require('./helpers');
const { TD } = loadTD();

A.group('status: slow');

A.test('strongest slow wins, duration is max', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'grunt', 100, 100);
  g.applySlow(e, 0.3, 2);
  A.near(e.slow.factor, 0.3, 1e-9, 'first slow applied');
  g.applySlow(e, 0.5, 1);
  A.near(e.slow.factor, 0.5, 1e-9, 'stronger slow replaces');
  g.applySlow(e, 0.2, 1);
  A.near(e.slow.factor, 0.5, 1e-9, 'weaker slow does not replace');
  A.near(e.slow.dur, 2, 1e-9, 'duration keeps the max');
  g.applySlow(e, 0.4, 5);
  A.near(e.slow.dur, 5, 1e-9, 'longer duration extends');
});

A.test('slow halves movement speed and expires', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'grunt', 100, 100, { frozen: false });
  const def = TD.ENEMIES.grunt;
  g.applySlow(e, 0.5, 1);
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  A.near(e.dist, def.speed * 0.5, 1, 'half speed while slowed');
  A.eq(e.slow, null, 'slow expired after dur');
  const d0 = e.dist;
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  A.near(e.dist - d0, def.speed, 1, 'full speed after expiry');
});

A.test('cc-immune blocks slow and stun', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'grunt', 100, 100, { frozen: false });
  e.ccImmune = true;
  g.applySlow(e, 0.5, 3);
  A.eq(e.slow, null, 'slow blocked');
  g.applyStun(e, 3);
  A.eq(e.stunT, 0, 'stun blocked');
});

A.group('status: stun');

A.test('stun stops movement, max-duration stacks, expires', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'grunt', 100, 100, { frozen: false });
  g.applyStun(e, 2);
  const x0 = e.x, y0 = e.y;
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  A.ok(Math.abs(e.x - x0) < 0.001 && Math.abs(e.y - y0) < 0.001, 'no movement while stunned');
  A.near(e.stunT, 1, 0.01, 'stun timer ticks down');
  g.applyStun(e, 3);
  A.near(e.stunT, 3, 0.01, 'longer stun replaces');
  g.applyStun(e, 1);
  A.near(e.stunT, 3, 0.01, 'shorter stun does not');
  for (let i = 0; i < 200; i++) g.update(1 / 60);
  A.ok(e.stunT <= 0, 'stun expired');
  A.ok(e.x !== x0 || e.y !== y0, 'moves again after stun');
});

A.group('status: burn');

A.test('burn deals magic DoT that ignores armor', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'armored', 100, 100, { hp: 10000 });
  g.applyBurn(e, 10, 3, 0, false);
  const hp0 = e.hp;
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  A.near(hp0 - e.hp, 10, 0.05, '10 dps for 1s = 10 (armor 25 ignored)');
  A.ok(e.burn, 'burn still active');
  for (let i = 0; i < 130; i++) g.update(1 / 60);
  A.eq(e.burn, null, 'burn expired after dur');
});

A.test('burn refresh: max dps, max duration, no stacking by default', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'grunt', 100, 100, { hp: 10000 });
  g.applyBurn(e, 10, 3, 0, false);
  g.applyBurn(e, 15, 2, 0, false);
  A.near(e.burn.dps, 15, 1e-9, 'max dps wins');
  A.near(e.burn.dur, 3, 1e-9, 'max duration wins');
  A.eq(e.burn.stacks, 1, 'no stacking without stackable flag');
  g.applyBurn(e, 5, 1, 0, false);
  A.near(e.burn.dps, 15, 1e-9, 'weaker dps does not replace');
});

A.test('napalm-style burn stacks to a cap of 3 with dps = base x stacks', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'grunt', 100, 100, { hp: 100000 });
  g.applyBurn(e, 10, 3, 0, true);
  A.eq(e.burn.stacks, 1, 'stack 1');
  g.applyBurn(e, 10, 3, 0, true);
  A.eq(e.burn.stacks, 2, 'stack 2');
  A.near(e.burn.dps, 20, 1e-9, 'dps doubled');
  g.applyBurn(e, 10, 3, 0, true);
  g.applyBurn(e, 10, 3, 0, true);
  g.applyBurn(e, 10, 3, 0, true);
  A.eq(e.burn.stacks, 3, 'capped at 3');
  A.near(e.burn.dps, 30, 1e-9, 'dps tripled');
});

A.group('status: poison');

A.test('poison stacks to 10, dps/duration are max, ignores armor', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'armored', 100, 100, { hp: 100000 });
  g.applyPoison(e, 6, 4, 0, false, false);
  A.eq(e.poison.stacks, 1, 'stack 1');
  for (let i = 0; i < 12; i++) g.applyPoison(e, 6, 4, 0, false, false);
  A.eq(e.poison.stacks, 10, 'capped at 10 stacks');
  g.applyPoison(e, 9, 2, 0, false, false);
  A.near(e.poison.dps, 9, 1e-9, 'max dps');
  A.near(e.poison.dur, 4, 1e-9, 'max duration');
  const hp0 = e.hp;
  for (let i = 0; i < 60; i++) g.update(1 / 60);
  A.near(hp0 - e.hp, 10 * 9, 0.5, '10 stacks x 9 dps for 1s (armor ignored)');
  for (let i = 0; i < 260; i++) g.update(1 / 60);
  A.eq(e.poison, null, 'poison expired');
});

A.group('status: shred & shatter');

A.test('armor shred: max amount, max duration, expires', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'armored', 100, 100, { hp: 10000 });
  A.eq(g.effArmor(e), 25, 'base armor');
  g.applyShred(e, 10, 4);
  A.eq(g.effArmor(e), 15, 'shred 10 → effArmor 15');
  g.applyShred(e, 15, 2);
  A.eq(e.shred.amount, 15, 'max amount wins');
  g.applyShred(e, 5, 9);
  A.eq(e.shred.dur, 9, 'max duration wins');
  A.eq(g.effArmor(e), 10, 'effArmor 25-15');
  for (let i = 0; i < 9 * 60 + 10; i++) g.update(1 / 60);
  A.eq(e.shred, null, 'shred expired');
  A.eq(g.effArmor(e), 25, 'armor restored');
});

A.test('corrosive poison shreds 3 armor per stack', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'armored', 100, 100, { hp: 10000 });
  g.applyPoison(e, 6, 4, 0, false, true);
  A.eq(g.effArmor(e), 22, '1 stack → -3');
  g.applyPoison(e, 6, 4, 0, false, true);
  A.eq(g.effArmor(e), 19, '2 stacks → -6');
  // shred and corrosive combine
  g.applyShred(e, 5, 4);
  A.eq(g.effArmor(e), 14, '25 - 6 - 5');
});

A.test('shatter: +30% damage taken while active, then fades', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'grunt', 100, 100, { hp: 10000 });
  e.shattered = 3;
  const hp0 = e.hp;
  g.dealDamage(e, 100, { type: 'magic' });
  A.near(hp0 - e.hp, 130, 0.01, 'shattered takes +30%');
  for (let i = 0; i < 190; i++) g.update(1 / 60);
  A.ok(e.shattered <= 0, 'shatter faded');
  const hp1 = e.hp;
  g.dealDamage(e, 100, { type: 'magic' });
  A.near(hp1 - e.hp, 100, 0.01, 'normal damage after fade');
});

A.group('status: combined');

A.test('all statuses tick down independently', () => {
  const { g } = newGame();
  const e = placeEnemy(g, 'armored', 100, 100, { hp: 100000, frozen: false });
  g.applySlow(e, 0.4, 1);
  g.applyBurn(e, 5, 1, 0, false);
  g.applyPoison(e, 5, 1, 0, false, false);
  g.applyShred(e, 5, 1);
  e.shattered = 1;
  g.applyStun(e, 1);
  A.ok(e.slow && e.burn && e.poison && e.shred && e.shattered > 0 && e.stunT > 0, 'all applied');
  for (let i = 0; i < 70; i++) g.update(1 / 60); // 1.17s
  A.eq(e.slow, null, 'slow gone');
  A.eq(e.burn, null, 'burn gone');
  A.eq(e.poison, null, 'poison gone');
  A.eq(e.shred, null, 'shred gone');
  A.ok(e.shattered <= 0, 'shatter gone');
  A.ok(e.stunT <= 0, 'stun gone');
});

process.exit(A.summary('status') > 0 ? 1 : 0);