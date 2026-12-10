'use strict';
// Balance checker: autoplay the bot on every map x difficulty x N seeds and
// report win rate + average lives, then verify the design targets.
//   usage: node tests/balance.js [seedsPerCell]
// Targets (tune the GAME, not the bot):
//   Easy   >= 80% win
//   Normal  40-80% win
//   Hard    < 50% win
//   no map more than 30pp easier/harder than the mean (within a difficulty)
//   no single tower type > 70% of winning-run gold spend
//   every tower type used in >= 1 winning run
const { playRun } = require('./bot');

const MAPS = ['meadow', 'desert', 'snow', 'volcano'];
const DIFFS = ['easy', 'normal', 'hard'];
const SEEDS = parseInt(process.argv[2], 10) || 10;

const results = []; // one entry per run
const cells = {}; // "map|diff" -> { runs, wins, livesSum, wavesSum }

for (const difficulty of DIFFS) {
  for (const mapId of MAPS) {
    const key = mapId + '|' + difficulty;
    cells[key] = { runs: 0, wins: 0, livesSum: 0, waveSum: 0, winSpend: {}, winCount: 0 };
    for (let s = 1; s <= SEEDS; s++) {
      const r = playRun({ mapId, difficulty, seed: s * 7919 });
      results.push(r);
      const c = cells[key];
      c.runs++;
      c.livesSum += r.lives;
      c.waveSum += r.wave;
      if (r.win) {
        c.wins++;
        c.winCount++;
        for (const t in r.spend) c.winSpend[t] = (c.winSpend[t] || 0) + r.spend[t];
      }
    }
  }
}

// ---------------------------------------------------------------- report
function pct(x) { return Math.round(x * 100) + '%'; }

console.log('\n=== BALANCE TABLE (' + SEEDS + ' seeds per cell) ===\n');
console.log('difficulty  map       win%    avgLives   avgWave');
const diffRate = {}; // difficulty -> [rates per map] for spread check
for (const difficulty of DIFFS) {
  diffRate[difficulty] = [];
  for (const mapId of MAPS) {
    const c = cells[mapId + '|' + difficulty];
    const rate = c.wins / c.runs;
    diffRate[difficulty].push(rate);
    console.log(
      difficulty.padEnd(10), mapId.padEnd(9),
      pct(rate).padStart(6),
      (c.livesSum / c.runs).toFixed(1).padStart(9),
      (c.waveSum / c.runs).toFixed(1).padStart(9)
    );
  }
  // difficulty aggregate
  const all = results.filter(r => r.difficulty === difficulty);
  const wr = all.filter(r => r.win).length / all.length;
  console.log(difficulty.padEnd(10), 'TOTAL'.padEnd(9), pct(wr).padStart(6),
    (all.reduce((a, r) => a + r.lives, 0) / all.length).toFixed(1).padStart(9),
    (all.reduce((a, r) => a + r.wave, 0) / all.length).toFixed(1).padStart(9));
  console.log('');
}

// ---------------------------------------------------------------- targets
let pass = true;
function check(cond, msg) {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + msg);
  if (!cond) pass = false;
}

console.log('=== TARGETS ===');
for (const difficulty of DIFFS) {
  const all = results.filter(r => r.difficulty === difficulty);
  const wr = all.filter(r => r.win).length / all.length;
  if (difficulty === 'easy') check(wr >= 0.8, 'Easy win rate >= 80% (got ' + pct(wr) + ')');
  if (difficulty === 'normal') check(wr >= 0.4 && wr <= 0.8, 'Normal win rate 40-80% (got ' + pct(wr) + ')');
  if (difficulty === 'hard') check(wr < 0.5, 'Hard win rate < 50% (got ' + pct(wr) + ')');
}

// map spread within a difficulty <= 30pp
for (const difficulty of DIFFS) {
  const rates = diffRate[difficulty];
  const spread = Math.max(...rates) - Math.min(...rates);
  check(spread <= 0.30, difficulty + ' map spread <= 30pp (got ' + Math.round(spread * 100) + 'pp)');
}

// tower diversity across winning runs (aggregate spend share)
const totalWinSpend = {};
let grand = 0;
for (const key in cells) {
  for (const t in cells[key].winSpend) {
    totalWinSpend[t] = (totalWinSpend[t] || 0) + cells[key].winSpend[t];
    grand += cells[key].winSpend[t];
  }
}
console.log('\n=== WIN-RUN TOWER SPEND SHARE ===');
const shares = Object.keys(totalWinSpend).map(t => [t, totalWinSpend[t] / grand]).sort((a, b) => b[1] - a[1]);
for (const [t, sh] of shares) console.log('  ' + t.padEnd(9) + pct(sh));
const maxShare = shares.length ? shares[0][1] : 0;
check(maxShare <= 0.70, 'no tower type > 70% of winning spend (max ' + pct(maxShare) + ' ' + (shares[0] ? shares[0][0] : '?') + ')');
const usedTypes = new Set();
for (const r of results) if (r.win) for (const t in r.spend) usedTypes.add(t);
const allTypes = ['archer', 'cannon', 'frost', 'sniper', 'tesla', 'flame', 'poison', 'support'];
const missing = allTypes.filter(t => !usedTypes.has(t));
check(missing.length === 0, 'every tower type appears in >=1 winning run' + (missing.length ? ' (missing: ' + missing.join(',') + ')' : ''));

// capped / stuck runs should not happen with a working bot
const capped = results.filter(r => r.capped);
check(capped.length === 0, 'no run hit the tick cap (stuck)' + (capped.length ? ' (' + capped.length + ' capped)' : ''));

console.log('\n' + (pass ? 'ALL TARGETS MET' : 'TARGETS NOT MET') + '\n');
process.exit(pass ? 0 : 1);