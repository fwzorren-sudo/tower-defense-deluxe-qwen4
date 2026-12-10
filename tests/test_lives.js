'use strict';
// Lives, game over, victory, stars, score.
const { loadTD } = require('./harness');
const A = require('./assert');
const { newGame } = require('./helpers');
const { TD } = loadTD();

A.group('lives & difficulties');

A.test('difficulty sets gold, lives and multipliers', () => {
  const e = newGame({ difficulty: 'easy' }).g;
  const n = newGame({ difficulty: 'normal' }).g;
  const h = newGame({ difficulty: 'hard' }).g;
  A.eq(e.lives, 25, 'easy 25 lives');
  A.eq(n.lives, 20, 'normal 20 lives');
  A.eq(h.lives, 15, 'hard 15 lives');
  A.eq(e.gold, 400, 'easy 400 gold');
  A.eq(n.gold, 300, 'normal 300 gold');
  A.eq(h.gold, 250, 'hard 250 gold');
  A.ok(e.diff.hpMul < n.diff.hpMul && n.diff.hpMul < h.diff.hpMul, 'hp scaling easy<normal<hard');
  A.ok(e.diff.bountyMul > n.diff.bountyMul && n.diff.bountyMul > h.diff.bountyMul, 'bounties inverse');
  A.eq(e.maxLives, 25, 'maxLives tracked');
});

A.test('leaks cost the right amount per enemy type', () => {
  const { g } = newGame();
  const cases = [['grunt', 1], ['runner', 1], ['tank', 2], ['warlord', 5], ['golem', 5], ['shadow', 5], ['swarm', 1]];
  for (const [type, cost] of cases) {
    const lives0 = g.lives;
    const e = g.spawnEnemy(type, 0);
    g.leakEnemy(e);
    A.eq(g.lives, lives0 - cost, type + ' leak costs ' + cost);
    A.eq(g.stats.leaks, cases.indexOf(cases.find(c => c[0] === type)) + 1, 'leak counted');
  }
});

A.test('lives never go below zero', () => {
  const { g } = newGame();
  g.lives = 1;
  const e = g.spawnEnemy('tank', 0); // leak 2
  g.leakEnemy(e);
  A.eq(g.lives, 0, 'clamped at 0');
});

A.test('game over at 0 lives, sim freezes', () => {
  const { g } = newGame();
  g.lives = 1;
  const e = g.spawnEnemy('grunt', 0);
  g.leakEnemy(e);
  A.eq(g.lives, 0, 'lives 0');
  A.ok(g.over, 'over flag set');
  A.ok(g.events.some(ev => ev.type === 'gameover'), 'gameover event');
  const t0 = g.time;
  g.update(1 / 60);
  A.eq(g.time, t0, 'update is a no-op after game over');
  // abilities blocked too
  A.eq(g.useAbility('freeze').error, 'over', 'abilities blocked when over');
});

A.group('victory');

A.test('clearing wave 30 wins the game', () => {
  const { g } = newGame();
  g.wave = 30;
  g.waveState = 'combat';
  g.spawnQueue = [];
  g.enemies = [];
  g.update(1 / 60); // endWave triggers
  A.ok(g.victory, 'victory flag');
  A.eq(g.wavesCleared, 30, 'all waves cleared');
  A.eq(g.waveState, 'done', 'state done');
  A.ok(g.events.some(ev => ev.type === 'victory'), 'victory event');
  A.ok(g.stars >= 1 && g.stars <= 3, 'stars computed: ' + g.stars);
  A.ok(g.score > 0, 'score computed: ' + g.score);
  // no more waves after victory
  g.update(1 / 60);
  A.eq(g.wave, 30, 'wave counter frozen');
});

A.test('waves 1-29 do not win', () => {
  for (const w of [1, 15, 29]) {
    const { g } = newGame();
    g.wave = w;
    g.waveState = 'combat';
    g.spawnQueue = []; g.enemies = [];
    g.update(1 / 60);
    A.ok(!g.victory, 'wave ' + w + ' is not the end');
    A.eq(g.waveState, 'prep', 'back to prep');
  }
});

A.group('stars & score');

A.test('star rating by lives remaining', () => {
  const { g } = newGame({ difficulty: 'normal' }); // 20 lives
  g.maxLives = 20;
  g.lives = 20; g.wavesCleared = 30; g.stats.kills = 0; g.stats.goldEarned = 0;
  g.computeResult();
  A.eq(g.stars, 3, 'full lives → 3 stars');
  g.lives = 18; // 0.9
  g.computeResult();
  A.eq(g.stars, 3, '90% lives → 3 stars');
  g.lives = 17; // 0.85
  g.computeResult();
  A.eq(g.stars, 2, '85% → 2 stars');
  g.lives = 10; // 0.5
  g.computeResult();
  A.eq(g.stars, 2, '50% → 2 stars');
  g.lives = 9; // 0.45
  g.computeResult();
  A.eq(g.stars, 1, '45% → 1 star');
  g.lives = 1;
  g.computeResult();
  A.eq(g.stars, 1, '1 life → 1 star');
  g.lives = 0;
  g.computeResult();
  A.eq(g.stars, 0, '0 lives → 0 stars');
});

A.test('score formula: kills*5 + waves*50 + lives*20 + goldEarned/10', () => {
  const { g } = newGame();
  g.stats.kills = 123;
  g.wavesCleared = 30;
  g.lives = 14;
  g.stats.goldEarned = 2549;
  g.computeResult();
  A.eq(g.score, 123 * 5 + 30 * 50 + 14 * 20 + Math.floor(2549 / 10), 'score exact');
});

process.exit(A.summary('lives') > 0 ? 1 : 0);