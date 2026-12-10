'use strict';
// Save/resume: round-trip equality, resumed-run equivalence, corrupt/missing
// saves, stars & settings persistence.
const { loadTD } = require('./harness');
const A = require('./assert');
const { pathAdjacentCells } = require('./helpers');

A.group('save: round trip');

A.test('serialize → JSON → applySave restores byte-identical state', () => {
  const { TD } = loadTD();
  const g = TD.createGame({ mapId: 'meadow', difficulty: 'normal', seed: 99 });
  g.autoStart = false;
  g.gold = 5000;
  const cells = pathAdjacentCells(g);
  g.buildTower('archer', cells[0].x, cells[0].y);
  g.buildTower('cannon', cells[1].x, cells[1].y);
  g.upgradeTower(g.towers[0].id);
  g.wave = 4; g.waveState = 'prep';
  g.startWave();
  for (let i = 0; i < 300; i++) g.update(1 / 60); // enemies + projectiles + statuses in flight
  g.useAbility('freeze');
  const before = JSON.stringify(g.serialize());
  const g2 = TD.createGame({ mapId: 'desert', difficulty: 'hard', seed: 1 });
  g2.applySave(JSON.parse(before)); // through a JSON boundary, like localStorage
  A.eq(JSON.stringify(g2.serialize()), before, 'state identical after round trip');
});

A.test('saveRun/loadRunData/applySave pipeline works', () => {
  const { TD } = loadTD();
  const g = TD.createGame({ mapId: 'snow', difficulty: 'easy', seed: 5 });
  g.autoStart = false;
  g.wave = 2; g.waveState = 'prep';
  g.startWave();
  for (let i = 0; i < 120; i++) g.update(1 / 60);
  TD.saveRun(g);
  A.eq(TD.hasSavedRun(), true, 'run flagged as saved');
  const data = TD.loadRunData();
  A.ok(!!data, 'run data loads');
  const g2 = TD.createGame({ mapId: 'meadow', difficulty: 'normal', seed: 42 });
  g2.applySave(data);
  A.eq(JSON.stringify(g2.serialize()), JSON.stringify(g.serialize()), 'pipeline round trip identical');
  TD.clearRun();
  A.eq(TD.hasSavedRun(), false, 'clearRun removes it');
});

A.group('save: resume equivalence');

A.test('a resumed run matches an uninterrupted twin for 2000+ ticks', () => {
  const { TD } = loadTD();
  // identical scripted actions keyed only on tick index
  function script(i, g) {
    if (i % 600 === 0 && g.waveState === 'prep' && !g.over && !g.victory) g.startWave();
    if (i === 1200) g.useAbility('freeze');
    if (i === 1500 && g.towers.length) g.upgradeTower(g.towers[0].id);
    if (i === 1800) g.useAbility('goldrush');
    if (i === 2100 && g.towers.length) g.setTargeting(g.towers[0].id, 'strongest');
  }
  function buildDefense(g) {
    g.gold = 100000;
    const cells = pathAdjacentCells(g);
    const types = ['archer', 'cannon', 'frost', 'tesla', 'flame', 'poison', 'sniper', 'support', 'archer', 'cannon'];
    for (let i = 0; i < types.length; i++) {
      const c = cells[(i * 5) % cells.length];
      g.buildTower(types[i], c.x, c.y);
    }
  }
  // twin A: uninterrupted run
  const ga = TD.createGame({ mapId: 'meadow', difficulty: 'easy', seed: 777 });
  ga.autoStart = false;
  buildDefense(ga);
  for (let i = 0; i < 900; i++) { script(i, ga); ga.update(1 / 60); }
  const mid = JSON.parse(JSON.stringify(ga.serialize()));
  // twin B: fresh game restored from the mid-run save
  const gb = TD.createGame({ mapId: 'volcano', difficulty: 'hard', seed: 3 });
  gb.applySave(mid);
  // both continue 2100 more ticks (>2000) with the same script
  for (let i = 900; i < 3000; i++) { script(i, ga); ga.update(1 / 60); }
  for (let i = 900; i < 3000; i++) { script(i, gb); gb.update(1 / 60); }
  A.eq(JSON.stringify(gb.serialize()), JSON.stringify(ga.serialize()), 'resumed == uninterrupted after 2100 ticks');
  A.ok(ga.time > 49, 'simulated 50s (time ' + ga.time.toFixed(1) + ')');
  A.ok(ga.stats.kills > 0, 'combat actually happened (' + ga.stats.kills + ' kills)');
  A.ok(ga.stats.kills === gb.stats.kills, 'same kill count');
});

A.group('save: corrupt & missing');

A.test('missing/corrupt saves never throw', () => {
  const { TD, storage } = loadTD();
  A.eq(TD.loadRunData(), null, 'missing save → null');
  A.eq(TD.hasSavedRun(), false, 'hasSavedRun false when missing');
  A.noThrow(() => TD.clearRun(), 'clearRun with nothing saved');
  storage.setItem(TD.KEY_RUN, '{not json at all');
  A.noThrow(() => TD.loadRunData(), 'corrupt JSON does not throw');
  A.eq(TD.loadRunData(), null, 'corrupt JSON → null');
  storage.setItem(TD.KEY_RUN, JSON.stringify({ v: 2, mapId: 'meadow' }));
  A.eq(TD.loadRunData(), null, 'wrong version → null');
  storage.setItem(TD.KEY_RUN, JSON.stringify({ v: 1, mapId: 'nowhere' }));
  A.eq(TD.loadRunData(), null, 'unknown map → null');
  storage.setItem(TD.KEY_RUN, JSON.stringify(null));
  A.eq(TD.loadRunData(), null, 'null payload → null');
  A.eq(TD.hasSavedRun(), false, 'still no valid run');
});

A.test('applySave throws on structurally bad data (loadRunData filters first)', () => {
  const { TD } = loadTD();
  const g = TD.createGame({ mapId: 'meadow', seed: 1 });
  A.throws(() => g.applySave(null), 'null throws');
  A.throws(() => g.applySave({}), 'empty object throws');
  A.throws(() => g.applySave({ v: 1 }), 'missing map throws');
  A.throws(() => g.applySave({ v: 1, mapId: 'meadow', enemies: [{ type: 'dragon' }] }), 'bad enemy type throws');
  A.throws(() => g.applySave({ v: 1, mapId: 'meadow', enemies: [], towers: [{ type: 'deathstar' }] }), 'bad tower type throws');
  // game still usable after a rejected save
  A.noThrow(() => g.update(1 / 60), 'game updates after rejected save');
});

A.group('save: persistence');

A.test('stars persist per map|difficulty and keep the best', () => {
  const { TD } = loadTD();
  A.eq(Object.keys(TD.loadStars()).length, 0, 'no stars initially');
  TD.saveStarsEntry('meadow', 'normal', 2, 500);
  TD.saveStarsEntry('meadow', 'normal', 1, 300); // worse → ignored
  let stars = TD.loadStars();
  A.eq(stars['meadow|normal'].stars, 2, 'best stars kept');
  A.eq(stars['meadow|normal'].score, 500, 'best score kept');
  TD.saveStarsEntry('meadow', 'normal', 3, 900);
  A.eq(TD.loadStars()['meadow|normal'].stars, 3, 'better result replaces');
  TD.saveStarsEntry('desert', 'hard', 1, 100);
  stars = TD.loadStars();
  A.eq(Object.keys(stars).length, 2, 'separate entries per map|difficulty');
  A.eq(stars['desert|hard'].stars, 1, 'second entry stored');
});

A.test('settings persist; corrupt settings fall back to defaults', () => {
  const { TD, storage } = loadTD();
  const d = TD.loadSettings();
  A.eq(d.soundVol, 70, 'default sound volume');
  A.eq(d.defSpeed, 1, 'default speed');
  A.eq(d.showDmg, true, 'default damage numbers');
  const s = JSON.parse(JSON.stringify(d));
  s.soundVol = 0; s.musicVol = 13; s.defSpeed = 3; s.showDmg = false; s.shake = false;
  TD.saveSettings(s);
  const l = TD.loadSettings();
  A.eq(l.soundVol, 0, 'sound volume persisted');
  A.eq(l.musicVol, 13, 'music volume persisted');
  A.eq(l.defSpeed, 3, 'default speed persisted');
  A.eq(l.showDmg, false, 'toggle persisted');
  A.eq(l.shake, false, 'shake toggle persisted');
  storage.setItem(TD.KEY_SETTINGS, 'garbage{');
  const f = TD.loadSettings();
  A.eq(f.soundVol, 70, 'corrupt settings → default sound');
  A.eq(f.defSpeed, 1, 'corrupt settings → default speed');
});

process.exit(A.summary('save') > 0 ? 1 : 0);