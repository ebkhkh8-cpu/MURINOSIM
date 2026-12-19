// Геометрия и физика подъезда. Без зависимостей — можно тестировать в node.
// Один этаж = H метров. Две маршевые лестницы (U-образный подъезд хрущёвки):
//   марш 1 (x < 0): от верхней площадки (z>1.5) к межэтажной (z<-1.5), подъём к -z
//   марш 2 (x > 0): от межэтажной к площадке следующего этажа, подъём к +z
// Все этажи идентичны, поэтому игрок может «телепортироваться» на H и ничего не заметит.

export const H = 2.8;
export const RISE = H / 2;
export const STEP_N = 8;
export const STEP_H = RISE / STEP_N;
export const FL_Z0 = -1.5;
export const FL_Z1 = 1.5;
export const STEP_D = (FL_Z1 - FL_Z0) / STEP_N;
export const HALF_W = 1.9;
export const Z_MIN = -2.75;
export const Z_MAX = 2.75;
export const WALL = 0.15;
export const DOOR_HALF = 0.5;
export const RAIL = 0.12;
export const PLAYER_R = 0.26;
export const EYE = 1.6;
export const STEP_UP = 0.5;

// Квартира за дверью (z > Z_MAX + WALL)
export const APT = { x0: -3.2, x1: 3.2, z0: Z_MAX + WALL, z1: 8.0 };
export const APT_BOXES = [
  { x0: -3.2, x1: -1.4, z0: 5.2, z1: 8.0 }, // кровать
  { x0: 2.4, x1: 3.2, z0: 3.4, z1: 5.4 },   // шкаф
  { x0: 0.9, x1: 2.1, z0: 6.6, z1: 7.8 },   // стол
  { x0: -3.2, x1: -2.4, z0: 3.2, z1: 4.4 }, // тумба с телевизором
];

// Высота поверхности (по модулю H) в точке (x,z)
export function stairOffset(x, z) {
  if (z >= FL_Z1) return 0;
  if (z <= FL_Z0) return RISE;
  if (x < 0) {
    const i = Math.min(STEP_N, Math.floor((FL_Z1 - z) / STEP_D) + 1);
    return i * STEP_H;
  }
  const i = Math.min(STEP_N, Math.floor((z - FL_Z0) / STEP_D) + 1);
  return RISE + i * STEP_H;
}

// Высота пола под ногами: самая высокая поверхность не выше y + STEP_UP
export function groundHeight(x, z, y, aptY) {
  if (z > Z_MAX) return aptY;
  const o = stairOffset(x, z);
  const k = Math.floor((y + STEP_UP - o) / H);
  return o + k * H;
}

// Можно ли стоять в точке (x,z). aptOpen — квартира на одном уровне с игроком.
export function walkable(x, z, aptOpen) {
  const r = PLAYER_R;
  if (z > Z_MAX - r) {
    if (!aptOpen) return false;
    if (z < Z_MAX + WALL + r) return Math.abs(x) < DOOR_HALF - r; // дверной проём
    if (x < APT.x0 + r || x > APT.x1 - r || z > APT.z1 - r) return false;
    for (const b of APT_BOXES) {
      if (x > b.x0 - r && x < b.x1 + r && z > b.z0 - r && z < b.z1 + r) return false;
    }
    return true;
  }
  if (Math.abs(x) > HALF_W - r) return false;
  if (z < Z_MIN + r) return false;
  // перила между маршами
  if (z > FL_Z0 - r && z < FL_Z1 && Math.abs(x) < RAIL + r) return false;
  return true;
}
