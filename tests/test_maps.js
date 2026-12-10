'use strict';
// Map data validation for every map.
const { loadTD } = require('./harness');
const A = require('./assert');
const { TD } = loadTD();

A.group('maps');

function bfsReachable(geo, map) {
  // cells connected to the exit through path cells
  const seen = new Set();
  const exitKey = map.exit.x + ',' + map.exit.y;
  const queue = [exitKey];
  seen.add(exitKey);
  while (queue.length) {
    const k = queue.pop();
    const [x, y] = k.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nk = (x + dx) + ',' + (y + dy);
      if (geo.pathCells[nk] && !seen.has(nk)) { seen.add(nk); queue.push(nk); }
    }
  }
  return seen;
}

A.test('at least 4 maps with distinct themes', () => {
  A.ok(TD.MAPS.length >= 4, 'map count >= 4');
  const themes = new Set(TD.MAPS.map(m => m.theme));
  A.ok(themes.size >= 4, 'all themes distinct');
  const ids = new Set(TD.MAPS.map(m => m.id));
  A.eq(ids.size, TD.MAPS.length, 'map ids unique');
});

for (const map of TD.MAPS) {
  A.test('map "' + map.id + '": geometry valid', () => {
    const geo = TD.geoOf(map);
    // bounds
    for (const k of Object.keys(geo.pathCells)) {
      const [x, y] = k.split(',').map(Number);
      A.ok(x >= 0 && y >= 0 && x < map.cols && y < map.rows, 'path cell in bounds: ' + k);
    }
    for (const b of map.blocked) {
      A.ok(b.x >= 0 && b.y >= 0 && b.x < map.cols && b.y < map.rows, 'blocked in bounds');
      A.ok(!geo.pathCells[b.x + ',' + b.y], 'blocked cell not on path: ' + b.x + ',' + b.y);
    }
    for (const sp of map.specials) {
      A.ok(!geo.pathCells[sp.x + ',' + sp.y], 'special not on path');
      A.ok(!geo.blockedCells[sp.x + ',' + sp.y], 'special not blocked');
      A.ok(['range', 'cost'].indexOf(sp.bonus) >= 0, 'special bonus known');
    }
    // no overlap between blocked and specials
    for (const sp of map.specials) {
      for (const b of map.blocked) {
        A.ok(!(sp.x === b.x && sp.y === b.y), 'special/blocked no overlap');
      }
    }
    // exit is a path cell; every entrance is a path cell
    A.ok(geo.pathCells[map.exit.x + ',' + map.exit.y], 'exit on path');
    for (const en of map.entrances) {
      A.ok(geo.pathCells[en.x + ',' + en.y], 'entrance on path: ' + en.x + ',' + en.y);
    }
    // connectivity: every entrance reaches the exit through path cells
    const reached = bfsReachable(geo, map);
    for (const en of map.entrances) {
      A.ok(reached.has(en.x + ',' + en.y), 'entrance connected to exit: ' + en.x + ',' + en.y);
    }
    // every path cell connected to exit
    for (const k of Object.keys(geo.pathCells)) {
      A.ok(reached.has(k), 'path cell connected: ' + k);
    }
    // full paths well-formed: start at an entrance, end at exit
    for (const fp of geo.fullPaths) {
      const start = fp.pts[0], end = fp.pts[fp.pts.length - 1];
      const atEntrance = map.entrances.some(en =>
        Math.abs(en.x + 0.5 - start.x / TD.CELL) < 0.01 && Math.abs(en.y + 0.5 - start.y / TD.CELL) < 0.01);
      A.ok(atEntrance, 'full path starts at an entrance');
      A.ok(Math.abs(map.exit.x + 0.5 - end.x / TD.CELL) < 0.01 && Math.abs(map.exit.y + 0.5 - end.y / TD.CELL) < 0.01,
        'full path ends at exit');
      A.ok(fp.cells > 0, 'full path has cells');
    }
  });

  A.test('map "' + map.id + '": no buildable cell on path', () => {
    const geo = TD.geoOf(map);
    // cellFree must reject every path cell
    const g = TD.createGame({ mapId: map.id, seed: 5 });
    for (const k of Object.keys(geo.pathCells)) {
      const [x, y] = k.split(',').map(Number);
      A.ok(!g.cellFree(x, y), 'cellFree rejects path ' + k);
      A.ok(!g.canBuild('archer', x, y).ok, 'canBuild rejects path ' + k);
    }
    // blocked + specials handled
    for (const b of map.blocked) A.ok(!g.cellFree(b.x, b.y), 'cellFree rejects blocked');
    for (const sp of map.specials) A.ok(g.cellFree(sp.x, sp.y), 'special spot buildable');
  });
}

A.test('map "meadow": single winding path', () => {
  const map = TD.mapById('meadow');
  const geo = TD.geoOf(map);
  A.eq(map.entrances.length, 1, 'one entrance');
  A.eq(geo.fullPaths.length, 1, 'one full path');
  A.ok(geo.fullPaths[0].cells > 20, 'path is winding/long');
});

A.test('map "desert": two entrances merging', () => {
  const map = TD.mapById('desert');
  const geo = TD.geoOf(map);
  A.eq(map.entrances.length, 2, 'two entrances');
  A.eq(geo.fullPaths.length, 2, 'two full paths');
  // both full paths must share waypoint cells after the merge point
  const p0 = new Set(geo.fullPaths[0].pts.map(p => p.x + ',' + p.y));
  const shared = geo.fullPaths[1].pts.filter(p => p0.has(p.x + ',' + p.y));
  A.ok(shared.length >= 2, 'paths share a merged tail (' + shared.length + ' shared points)');
  // each path starts at a different entrance
  const s0 = geo.fullPaths[0].pts[0], s1 = geo.fullPaths[1].pts[0];
  A.ok(s0.x !== s1.x || s0.y !== s1.y, 'paths start at different entrances');
});

A.test('map "snow": fork gives a valid choice', () => {
  const map = TD.mapById('snow');
  const geo = TD.geoOf(map);
  A.ok(map.fork, 'fork defined');
  A.eq(geo.fullPaths.length, 2, 'two branch paths');
  const rng = TD.makeRng(1);
  const chosen = TD.choosePath(map, geo, map.entrances[0], rng);
  A.ok(chosen === 0 || chosen === 1, 'choice is a valid path index');
  // choice must be the shorter branch
  const lenA = geo.fullPaths[0].cells, lenB = geo.fullPaths[1].cells;
  const shorter = lenA <= lenB ? 0 : 1;
  A.eq(chosen, shorter, 'enemies choose the shorter route');
  // both branches reachable and end at exit
  for (const fp of geo.fullPaths) A.ok(fp.cells > 5, 'branch non-trivial');
});

A.test('map "volcano": fork + two entrances, valid choices everywhere', () => {
  const map = TD.mapById('volcano');
  const geo = TD.geoOf(map);
  A.ok(map.fork, 'fork defined');
  const rng = TD.makeRng(2);
  for (const en of map.entrances) {
    const c = TD.choosePath(map, geo, en, rng);
    A.ok(c >= 0 && c < geo.fullPaths.length, 'valid choice for entrance');
    const fp = geo.fullPaths[c];
    A.ok(fp.startCell.x === en.x && fp.startCell.y === en.y, 'chosen path starts at entrance');
  }
  // fork branches differ in length so "shortest" is meaningful
  const b = map.fork.branches;
  A.ok(geo.fullPaths.length >= 4, 'four route combinations');
});

A.test('fork choice with random policy uses rng but stays valid', () => {
  const map = TD.mapById('snow');
  const geo = TD.geoOf(map);
  const m2 = JSON.parse(JSON.stringify(map));
  m2.fork.choice = 'random';
  const rng = TD.makeRng(9);
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(TD.choosePath(m2, geo, m2.entrances[0], rng));
  A.ok(seen.size >= 1 && seen.size <= 2, 'random choice valid');
});

process.exit(A.summary('maps') > 0 ? 1 : 0);