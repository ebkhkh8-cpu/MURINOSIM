// node tests/physics.test.mjs — бот спускается по лестнице и проверяем, что путь проходим
import assert from 'node:assert/strict';
import { H, groundHeight, walkable } from '../www/physics.js';

function walk(path, state, aptOpen = false, log = false) {
  for (const [tx, tz] of path) {
    for (let guard = 0; guard < 2000; guard++) {
      const dx = tx - state.x, dz = tz - state.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.03) break;
      const st = Math.min(0.03, d);
      const nx = state.x + (dx / d) * st, nz = state.z + (dz / d) * st;
      assert.ok(walkable(nx, nz, aptOpen), `заблокировано на (${nx.toFixed(2)}, ${nz.toFixed(2)}) → цель (${tx}, ${tz})`);
      state.x = nx; state.z = nz;
      const y = groundHeight(state.x, state.z, state.y, 0);
      assert.ok(Math.abs(y - state.y) <= 0.2 + 1e-9, `скачок высоты ${state.y} → ${y} на (${nx.toFixed(2)}, ${nz.toFixed(2)})`);
      state.y = y;
    }
    if (log) console.log('  точка', tx, tz, 'y =', state.y.toFixed(3));
  }
}

// ---- спуск на один этаж: площадка → марш 2 → межэтажная → марш 1 → площадка ----
const s = { x: 0, z: 2.0, y: 0 };
walk([[1.0, 2.0], [1.0, -2.0], [-1.0, -2.0], [-1.0, 2.0]], s, false, true);
assert.ok(Math.abs(s.y - -H) < 1e-6, `после спуска y=${s.y}, ожидали ${-H}`);

// ---- 50 этажей подряд с телепортом ----
const t = { x: 0, z: 2.0, y: 0 };
let base = 0;
for (let f = 0; f < 50; f++) {
  walk([[1.0, 2.0], [1.0, -2.0], [-1.0, -2.0], [-1.0, 2.0]], t);
  while (t.y <= -H + 1e-4) { t.y += H; base--; }
}
assert.equal(base, -50);
assert.ok(Math.abs(t.y) < 1e-6);

// ---- подъём тоже работает ----
const u = { x: -1.0, z: 2.0, y: 0 };
walk([[-1.0, -2.0], [1.0, -2.0], [1.0, 2.0]], u);
assert.ok(Math.abs(u.y - H) < 1e-6, `после подъёма y=${u.y}`);

// ---- перила и стены держат ----
assert.equal(walkable(0, 0, false), false, 'нельзя пройти между маршами');
assert.equal(walkable(2.2, 0, false), false, 'нельзя за стену');
assert.equal(walkable(1.0, 2.7, false), false, 'стена двери без квартиры');

// ---- квартира: дверной проём ----
assert.equal(walkable(0, 2.8, true), true, 'в проёме можно');
assert.equal(walkable(1.0, 2.8, true), false, 'рядом с проёмом нельзя');
const a = { x: 0, z: 6.0, y: 0 };
walk([[0, 3.5], [0, 2.3], [1.0, 2.0]], a, true);

console.log('Все проверки пройдены');
