'use strict';
// Input: hotkeys, end-screen control gating, listener registration, speed scaling.
const { loadTD } = require('./harness');
const A = require('./assert');
const { pathAdjacentCells, placeEnemy, freeCells } = require('./helpers');

function soundStub() {
  return new Proxy({}, { get: () => function () {} });
}

function inGame(opts) {
  const env = loadTD();
  const g = env.TD.createGame(Object.assign({ mapId: 'meadow', difficulty: 'normal', seed: 42 }, opts));
  g.autoStart = false;
  g.gold = 100000;
  env.TD.app.sound = soundStub();
  env.TD.app.screen = 'game';
  env.TD.app.game = g;
  return { TD: env.TD, g, window: env.window };
}

A.group('input: registration');

A.test('keydown listener never double-registers, even across restarts', () => {
  const { TD, window: win } = loadTD();
  TD.registerInput();
  TD.registerInput();
  TD.registerInput();
  const info = TD.inputInfo();
  A.eq(info.keydown, 1, 'internal counter stays 1');
  A.eq(info.registered, true, 'registered flag set');
  A.eq((win._listeners.keydown || []).length, 1, 'exactly one window keydown listener');
  A.eq((win._listeners.pointerdown || []).length, 1, 'exactly one pointerdown listener');
});

A.test('the registered listener routes real key events into the game', () => {
  const { TD, g, window: win } = inGame();
  TD.registerInput();
  const kd = win._listeners.keydown[0];
  kd({ key: '3', preventDefault() {} });
  A.eq(g.buildSel, TD.TOWER_ORDER[2], 'key 3 selects third tower');
  kd({ key: '3', preventDefault() {} });
  A.eq(g.buildSel, null, 'same key toggles selection off');
  kd({ key: 'Tab', preventDefault() {} }); // no towers → no crash
  A.eq(g.selectedTowerId, 0, 'Tab with no towers is safe');
});

A.group('input: hotkeys');

A.test('number keys 1-8 select the matching tower type', () => {
  const { TD, g } = inGame();
  for (let i = 1; i <= 8; i++) {
    TD.handleKey(String(i));
    A.eq(g.buildSel, TD.TOWER_ORDER[i - 1], 'key ' + i + ' → ' + TD.TOWER_ORDER[i - 1]);
    TD.handleKey(String(i)); // toggle off
    A.eq(g.buildSel, null, 'key ' + i + ' toggles off');
  }
});

A.test('space calls the wave only during prep', () => {
  const { TD, g } = inGame();
  A.eq(g.waveState, 'prep', 'starts in prep');
  TD.handleKey(' ');
  A.eq(g.wave, 1, 'wave called');
  A.eq(g.waveState, 'combat', 'in combat');
  TD.handleKey(' '); // during combat → no-op, no crash
  A.eq(g.wave, 1, 'space during combat does nothing');
});

A.test('P and Escape pause and resume; other keys are ignored while paused', () => {
  const { TD, g } = inGame();
  TD.handleKey('p');
  A.eq(g.paused, true, 'P pauses');
  TD.handleKey('1');
  A.eq(g.buildSel, null, 'hotkeys ignored while paused');
  TD.handleKey('p');
  A.eq(g.paused, false, 'P resumes');
  TD.handleKey('Escape');
  A.eq(g.paused, true, 'Escape pauses');
  TD.handleKey('Escape');
  A.eq(g.paused, false, 'Escape resumes');
});

A.test('Escape cancels airstrike aim mode instead of pausing', () => {
  const { TD, g } = inGame();
  TD.handleKey('q');
  A.eq(g.aimMode, 'airstrike', 'Q enters aim mode');
  TD.handleKey('Escape');
  A.eq(g.aimMode, null, 'Escape cancels aim mode');
  A.eq(g.paused, false, 'no pause triggered');
});

A.test('U upgrades the selected tower, X sells it', () => {
  const { TD, g } = inGame();
  const cells = pathAdjacentCells(g);
  const t = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  g.selectedTowerId = t.id;
  TD.handleKey('u');
  A.eq(t.level, 2, 'U upgraded');
  TD.handleKey('u');
  TD.handleKey('u'); // level 3, no spec chosen yet
  A.eq(t.level, 3, 'upgraded to max');
  const gold0 = g.gold;
  TD.handleKey('x');
  A.eq(g.towers.length, 0, 'X sold the tower');
  A.eq(g.gold - gold0, Math.floor(TD.towerInvested(t) * 0.7), 'refund exact');
  // U/X with nothing selected are safe
  TD.handleKey('u'); TD.handleKey('x');
  A.eq(g.towers.length, 0, 'no-op without selection');
});

A.test('Tab cycles tower selection', () => {
  const { TD, g } = inGame();
  const cells = pathAdjacentCells(g);
  const t1 = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  const t2 = g.buildTower('cannon', cells[1].x, cells[1].y).tower;
  g.selectedTowerId = 0;
  TD.handleKey('Tab');
  A.eq(g.selectedTowerId, t1.id, 'first Tab selects tower 1');
  TD.handleKey('Tab');
  A.eq(g.selectedTowerId, t2.id, 'second Tab selects tower 2');
  TD.handleKey('Tab');
  A.eq(g.selectedTowerId, t1.id, 'wraps around');
});

A.test('F cycles game speed 1 → 2 → 3 → 1', () => {
  const { TD, g } = inGame();
  A.eq(g.speed, 1, 'starts at 1x');
  TD.handleKey('f');
  A.eq(g.speed, 2, '2x');
  TD.handleKey('f');
  A.eq(g.speed, 3, '3x');
  TD.handleKey('f');
  A.eq(g.speed, 1, 'wraps to 1x');
});

A.test('Q/W/E fire abilities (airstrike via aim mode)', () => {
  const { TD, g } = inGame();
  const e = placeEnemy(g, 'grunt', 100, 100, { frozen: false });
  TD.handleKey('w');
  A.near(e.stunT, TD.ABILITIES.freeze.stunDur, 0.001, 'W froze enemies');
  const gold0 = g.gold;
  TD.handleKey('e');
  A.eq(g.gold - gold0, TD.ABILITIES.goldrush.gold, 'E paid gold rush');
  TD.handleKey('q');
  A.eq(g.aimMode, 'airstrike', 'Q arms airstrike aiming');
  A.eq(g.abilityCd.airstrike, 0, 'no cooldown spent until targeted');
  // cooldown blocks re-use
  TD.handleKey('w');
  A.ok(g.abilityCd.freeze > 0, 'freeze on cooldown');
});

A.group('input: end screens');

A.test('game-over screen only accepts its own controls', () => {
  const { TD, g } = inGame();
  g.over = true;
  let quitCalls = 0, restartCalls = 0;
  const origQuit = TD.app.quitToMenu, origRestart = TD.app.restart;
  TD.app.quitToMenu = function () { quitCalls++; };
  TD.app.restart = function () { restartCalls++; };
  try {
    // game keys must be ignored
    TD.handleKey('1'); TD.handleKey(' '); TD.handleKey('p'); TD.handleKey('u');
    TD.handleKey('f'); TD.handleKey('q'); TD.handleKey('Tab');
    A.eq(g.buildSel, null, 'build hotkeys ignored');
    A.eq(g.paused, false, 'pause ignored');
    A.eq(g.speed, 1, 'speed ignored');
    A.eq(quitCalls + restartCalls, 0, 'no app actions from game keys');
    // end-screen keys work
    TD.handleKey('Enter');
    A.eq(quitCalls, 1, 'Enter → menu');
    TD.handleKey('Escape');
    A.eq(quitCalls, 2, 'Escape → menu');
    TD.handleKey('r');
    A.eq(restartCalls, 1, 'R → restart');
    TD.handleKey('R');
    A.eq(restartCalls, 2, 'capital R → restart');
  } finally {
    TD.app.quitToMenu = origQuit;
    TD.app.restart = origRestart;
  }
});

A.test('keys outside the game screen do nothing', () => {
  const { TD } = loadTD();
  TD.app.screen = 'title';
  TD.app.game = null;
  A.noThrow(() => {
    TD.handleKey('1'); TD.handleKey(' '); TD.handleKey('p'); TD.handleKey('Escape');
  }, 'title-screen keys are safe no-ops');
});

A.group('input: speed scaling');

A.test('step() scales simulation by game speed', () => {
  const { TD, g } = inGame();
  g.speed = 1;
  g.step(1 / 60);
  A.near(g.time, 1 / 60, 1e-9, '1x: one step per frame');
  g.speed = 2;
  const t1 = g.time;
  g.step(1 / 60);
  A.near(g.time - t1, 2 / 60, 1e-9, '2x: two steps per frame');
  g.speed = 3;
  const t2 = g.time;
  g.step(1 / 60);
  A.near(g.time - t2, 3 / 60, 1e-9, '3x: three steps per frame');
});

A.test('paused / over games do not advance via step', () => {
  const { TD, g } = inGame();
  g.paused = true;
  const t0 = g.time;
  g.step(1 / 60);
  A.eq(g.time, t0, 'paused freezes sim');
  g.paused = false;
  g.over = true;
  g.step(1 / 60);
  A.eq(g.time, t0, 'game over freezes sim');
});

A.group('input: board click selection');

A.test('clicking a placed tower selects it even with a build tool armed', () => {
  const { TD, g } = inGame();
  const cells = pathAdjacentCells(g);
  const t = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  TD.handleKey('2');
  A.eq(g.buildSel, 'cannon', 'build tool armed');
  TD.handleBoardClick(t.cx, t.cy, t.x, t.y);
  A.eq(g.selectedTowerId, t.id, 'board tower selected despite armed tool');
  A.eq(g.buildSel, 'cannon', 'build tool stays armed for chaining');
  TD.handleKey('u');
  A.eq(t.level, 2, 'U upgrades immediately, no deselect needed');
});

A.test('placing a tower auto-selects it and keeps chaining', () => {
  const { TD, g } = inGame();
  const cells = pathAdjacentCells(g);
  TD.handleKey('1');
  TD.handleBoardClick(cells[0].x, cells[0].y, 0, 0);
  A.eq(g.towers.length, 1, 'placed');
  A.eq(g.selectedTowerId, g.towers[0].id, 'new tower auto-selected');
  A.eq(g.buildSel, 'archer', 'tool stays armed');
  TD.handleBoardClick(cells[1].x, cells[1].y, 0, 0);
  A.eq(g.towers.length, 2, 'second placement builds while armed');
  A.eq(g.selectedTowerId, g.towers[1].id, 'selection follows newest tower');
});

A.test('tower clicks work with no tool armed; empty ground deselects', () => {
  const { TD, g } = inGame();
  const cells = pathAdjacentCells(g);
  const t = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  g.selectedTowerId = t.id;
  const free = freeCells(g)[0];
  TD.handleBoardClick(free.x, free.y, 0, 0);
  A.eq(g.selectedTowerId, 0, 'empty click deselects');
  TD.handleBoardClick(t.cx, t.cy, t.x, t.y);
  A.eq(g.selectedTowerId, t.id, 'tower click selects with no tool armed');
  A.eq(g.buildSel, null, 'no tool got armed');
});

A.test('board clicks are ignored while paused or on end screens', () => {
  const { TD, g } = inGame();
  const cells = pathAdjacentCells(g);
  const t = g.buildTower('archer', cells[0].x, cells[0].y).tower;
  g.paused = true;
  TD.handleBoardClick(t.cx, t.cy, t.x, t.y);
  A.eq(g.selectedTowerId, 0, 'paused ignores board clicks');
  g.paused = false; g.over = true;
  TD.handleBoardClick(t.cx, t.cy, t.x, t.y);
  A.eq(g.selectedTowerId, 0, 'game over ignores board clicks');
});

process.exit(A.summary('input') > 0 ? 1 : 0);