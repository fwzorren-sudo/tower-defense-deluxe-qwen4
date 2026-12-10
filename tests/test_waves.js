'use strict';
// Waves: deterministic composition, spawnQueue matches, preview, scaling, endless.
const { loadTD } = require('./harness');
const A = require('./assert');
const { newGame } = require('./helpers');
const { TD } = loadTD();

A.group('waves: composition');

A.test('composition is deterministic for a given seed and wave', () => {
  for (let n = 1; n <= 30; n++) {
    const a = JSON.stringify(TD.waveComposition(7, n, false));
    const b = JSON.stringify(TD.waveComposition(7, n, false));
    A.eq(a, b, 'wave ' + n + ' identical across calls');
  }
  // different seed → different composition somewhere
  let differs = false;
  for (let n = 1; n <= 30 && !differs; n++) {
    if (JSON.stringify(TD.waveComposition(7, n)) !== JSON.stringify(TD.waveComposition(8, n))) differs = true;
  }
  A.ok(differs, 'different seeds give different waves');
});

A.test('all 30 waves produce valid groups', () => {
  for (let n = 1; n <= 30; n++) {
    const groups = TD.waveComposition(42, n, false);
    A.ok(groups.length >= 1, 'wave ' + n + ' has groups');
    for (const grp of groups) {
      A.ok(!!TD.ENEMIES[grp.type], 'wave ' + n + ': known type ' + grp.type);
      A.ok(Number.isInteger(grp.count) && grp.count > 0, 'wave ' + n + ' ' + grp.type + ': positive integer count');
      A.ok(grp.gap >= 0 && isFinite(grp.gap), 'gap valid');
      A.ok(grp.delay >= 0 && isFinite(grp.delay), 'delay valid');
    }
  }
});

A.test('boss every 5 waves with rotation, none otherwise', () => {
  const rot = ['warlord', 'golem', 'shadow'];
  for (let n = 1; n <= 30; n++) {
    const groups = TD.waveComposition(42, n, false);
    const bosses = groups.filter(g => TD.ENEMIES[g.type].boss);
    if (n % 5 === 0) {
      A.eq(bosses.length, 1, 'wave ' + n + ' has exactly one boss');
      A.eq(bosses[0].type, rot[Math.floor(n / 5 - 1) % 3], 'wave ' + n + ' boss rotation');
      A.eq(bosses[0].count, 1, 'one boss instance');
    } else {
      A.eq(bosses.length, 0, 'wave ' + n + ' has no boss');
    }
  }
});

A.group('waves: spawning matches composition');

function queueCounts(g) {
  const m = {};
  for (const s of g.spawnQueue) m[s.type] = (m[s.type] || 0) + 1;
  return m;
}
function canon(o) {
  const k = Object.keys(o).sort();
  const out = {};
  for (const key of k) out[key] = o[key];
  return JSON.stringify(out);
}

A.test('startWave builds the spawnQueue exactly from the composition (waves 1, 5, 12, 25, 30)', () => {
  for (const n of [1, 5, 12, 25, 30]) {
    const { g } = newGame();
    g.wave = n - 1;
    g.waveState = 'prep';
    const r = g.startWave();
    A.ok(r.ok, 'wave ' + n + ' started');
    A.eq(g.wave, n, 'wave counter advanced');
    const groups = TD.waveComposition(g.seed, n, false);
    const expect = {};
    for (const grp of groups) expect[grp.type] = (expect[grp.type] || 0) + grp.count;
    const got = queueCounts(g);
    A.eq(canon(got), canon(expect), 'wave ' + n + ' queue matches composition');
    for (const s of g.spawnQueue) {
      A.ok(isFinite(s.t) && s.t >= 0, 'spawn time valid');
      A.ok(s.pathIdx >= 0 && s.pathIdx < g.geo.fullPaths.length, 'pathIdx valid');
    }
    // queue is time-sorted
    for (let i = 1; i < g.spawnQueue.length; i++) {
      A.ok(g.spawnQueue[i].t >= g.spawnQueue[i - 1].t, 'queue sorted by time');
    }
  }
});

A.test('preview matches what will spawn', () => {
  const { g } = newGame();
  for (let n = 1; n <= 30; n++) {
    const prev = g.getWavePreview(n);
    const groups = TD.waveComposition(g.seed, n, false);
    A.eq(prev.length, groups.length, 'preview row count wave ' + n);
    for (let i = 0; i < groups.length; i++) {
      A.eq(prev[i].type, groups[i].type, 'preview type wave ' + n);
      A.eq(prev[i].count, groups[i].count, 'preview count wave ' + n + ' ' + groups[i].type);
      A.ok(Array.isArray(prev[i].props), 'props array');
    }
  }
  A.eq(g.getWavePreview(31).length, 0, 'no preview past wave 30 without endless');
});

A.test('entrance alternation uses all entrances/branches (desert + volcano)', () => {
  const { g: gd } = newGame({ mapId: 'desert' });
  gd.wave = 29; gd.waveState = 'prep';
  gd.startWave();
  const dIdx = new Set(gd.spawnQueue.map(s => s.pathIdx));
  A.eq(dIdx.size, 2, 'desert uses both paths');
  const { g: gv } = newGame({ mapId: 'volcano' });
  gv.wave = 29; gv.waveState = 'prep';
  gv.startWave();
  const vIdx = new Set(gv.spawnQueue.map(s => s.pathIdx));
  // fork policy is 'shortest' → one deterministic branch per entrance = 2 combos
  A.eq(vIdx.size, 2, 'volcano uses one branch per entrance');
  for (const s of gv.spawnQueue) {
    const fp = gv.geo.fullPaths[s.pathIdx];
    const atEntrance = gv.map.entrances.some(en =>
      Math.abs(fp.startCell.x - en.x) < 0.01 && Math.abs(fp.startCell.y - en.y) < 0.01);
    A.ok(atEntrance, 'queued path starts at an entrance');
  }
});

A.group('waves: scaling');

A.test('hp and bounty scaling are monotonic, wave total hp grows', () => {
  A.near(TD.hpScaling(1), 1, 1e-9, 'wave 1 no scaling');
  // non-boss total hp must grow wave over wave (boss waves inflate their own total)
  function nonBossHp(seed, n) {
    const groups = TD.waveComposition(seed, n, n > 30);
    let tot = 0;
    for (const grp of groups) if (!TD.ENEMIES[grp.type].boss) tot += TD.ENEMIES[grp.type].hp * grp.count;
    return tot * TD.hpScaling(n);
  }
  let prev = -1;
  for (let n = 1; n <= 45; n++) {
    const h = nonBossHp(42, n);
    A.ok(h > prev, 'wave ' + n + ' non-boss total hp grows (' + h.toFixed(0) + ')');
    prev = h;
  }
  // and total (incl. bosses) still grows overall across a boss-free stretch
  prev = TD.waveTotalHp(42, 1, 1, false);
  for (const n of [2, 3, 4, 6, 7, 8, 9]) {
    const h = TD.waveTotalHp(42, n, 1, false);
    A.ok(h > prev, 'wave ' + n + ' total hp grows');
    prev = h;
  }
  prev = 0;
  for (let n = 1; n <= 50; n++) {
    A.ok(TD.hpScaling(n) > prev, 'hpScaling monotonic at ' + n);
    prev = TD.hpScaling(n);
    A.ok(TD.bountyScaling(n) >= 1, 'bountyScaling ≥ 1');
  }
});

A.test('spawned enemy hp reflects difficulty and wave scaling', () => {
  for (const diff of ['easy', 'normal', 'hard']) {
    const { g } = newGame({ difficulty: diff });
    for (const n of [1, 10, 20, 30, 40]) {
      g.wave = n;
      const e = g.spawnEnemy('grunt', 0);
      const expect = Math.max(1, Math.round(TD.ENEMIES.grunt.hp * g.diff.hpMul * TD.hpScaling(n) * (g.map.balance || 1)));
      A.eq(e.maxHp, expect, diff + ' wave ' + n + ' grunt hp');
    }
  }
});

A.test('endless waves stay finite and valid past 30', () => {
  const { g } = newGame();
  g.endless = true;
  for (let n = 31; n <= 60; n++) {
    const groups = TD.waveComposition(g.seed, n, true);
    let total = 0;
    for (const grp of groups) {
      A.ok(!!TD.ENEMIES[grp.type], 'endless wave ' + n + ': known type');
      A.ok(Number.isFinite(grp.count) && grp.count > 0, 'endless wave ' + n + ': valid count');
      A.ok(Number.isFinite(grp.gap) && Number.isFinite(grp.delay), 'endless wave ' + n + ': finite timing');
      total += grp.count;
    }
    A.ok(Number.isFinite(total) && total > 0, 'endless wave ' + n + ' finite total');
    if (n % 5 === 0) A.ok(groups.some(x => TD.ENEMIES[x.type].boss), 'endless boss at ' + n);
  }
  // endless scaling keeps growing but never NaN/Infinity
  for (let n = 31; n <= 200; n++) {
    A.ok(Number.isFinite(TD.hpScaling(n)), 'hpScaling finite at ' + n);
  }
});

process.exit(A.summary('waves') > 0 ? 1 : 0);