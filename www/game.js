import * as THREE from 'three';
import {
  H, RISE, STEP_N, STEP_H, STEP_D, FL_Z0, FL_Z1, HALF_W, Z_MIN, Z_MAX, WALL,
  DOOR_HALF, RAIL, EYE, APT, walkable, groundHeight,
} from './physics.js';

// Номер этажа, на котором мы живём
const FLOOR_START = 997545628754356792876525552527829763556729919766352617188365563722889309726555362627282893983765252626672875354451564890298373365525566378299292828765255663893003872727337635252424n;

const SEG_MIN = -4; // сегменты подъезда вокруг игрока: -4 .. +3 этажа
const SEG_MAX = 3;

// ---------- рендер ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
const scene = new THREE.Scene();
const FOG = 0x070908;
scene.background = new THREE.Color(FOG);
scene.fog = new THREE.Fog(FOG, 2.5, 13);
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 40);
camera.rotation.order = 'YXZ';
scene.add(camera);

scene.add(new THREE.AmbientLight(0xaab8b2, 1.1));
scene.add(new THREE.HemisphereLight(0xdfe8e0, 0x2a2a24, 0.6));
const playerLight = new THREE.PointLight(0xffe2b0, 9, 18, 1.5);
camera.add(playerLight);

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------- текстуры (рисуем на canvas) ----------
function mkCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function tex(c, rx = 1, ry = 1) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.anisotropy = 2;
  return t;
}
function speckle(ctx, w, h, n, color, size = 2) {
  ctx.fillStyle = color;
  for (let i = 0; i < n; i++) ctx.fillRect(Math.random() * w, Math.random() * h, size, size);
}

function makeWallCanvas() {
  const c = mkCanvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#d6d3c4'; x.fillRect(0, 0, 256, 256);            // побелка
  speckle(x, 256, 256, 900, 'rgba(120,110,90,.10)', 3);
  x.fillStyle = '#4f8a6b'; x.fillRect(0, 112, 256, 144);          // зелёная масляная панель
  speckle(x, 256, 256, 1200, 'rgba(20,50,35,.12)', 2);
  x.fillStyle = '#2d4a3a'; x.fillRect(0, 108, 256, 5);            // бордюр
  x.fillStyle = 'rgba(60,50,30,.18)';                              // подтёки
  for (let i = 0; i < 6; i++) x.fillRect(Math.random() * 256, 0, 3, 40 + Math.random() * 60);
  return c;
}
const wallCanvas = makeWallCanvas();
const wallMatCache = new Map();
function wallMat(len) {
  const key = Math.round(len * 10);
  if (!wallMatCache.has(key)) {
    wallMatCache.set(key, new THREE.MeshLambertMaterial({ map: tex(wallCanvas, Math.max(1, len / 2.8), 1) }));
  }
  return wallMatCache.get(key);
}

const concreteC = mkCanvas(128, 128);
{
  const x = concreteC.getContext('2d');
  x.fillStyle = '#8b8a84'; x.fillRect(0, 0, 128, 128);
  speckle(x, 128, 128, 1500, 'rgba(40,40,40,.18)', 2);
  speckle(x, 128, 128, 500, 'rgba(210,210,200,.15)', 2);
}
const matConcrete = new THREE.MeshLambertMaterial({ map: tex(concreteC) });

const tileC = mkCanvas(128, 128);
{
  const x = tileC.getContext('2d');
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    x.fillStyle = (i + j) % 2 ? '#7a6d5c' : '#8e8271';
    x.fillRect(i * 32, j * 32, 32, 32);
  }
  speckle(x, 128, 128, 700, 'rgba(0,0,0,.12)', 2);
}
const matTile = new THREE.MeshLambertMaterial({ map: tex(tileC, 2, 1) });

const matPaintWhite = new THREE.MeshLambertMaterial({ color: 0xcfccbd });
const matDark = new THREE.MeshLambertMaterial({ color: 0x2b2420 });
const matMetal = new THREE.MeshLambertMaterial({ color: 0x1f1f1f });
const matLamp = new THREE.MeshBasicMaterial({ color: 0xfff1c0 });

function makeWindowTex() {
  const c = mkCanvas(128, 128), x = c.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#0d1626'); g.addColorStop(1, '#25354f');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 26; i++) {                 // окна соседних панелек
    x.fillStyle = Math.random() > 0.4 ? '#f2d98a' : '#20283a';
    x.fillRect(Math.random() * 120, 50 + Math.random() * 70, 4, 6);
  }
  return new THREE.CanvasTexture(c);
}
const matWindow = new THREE.MeshBasicMaterial({ map: makeWindowTex() });

// ---------- хелперы ----------
const geoCache = new Map();
function geo(w, h, d) {
  const k = `${w}|${h}|${d}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.BoxGeometry(w, h, d));
  return geoCache.get(k);
}
function box(w, h, d, mat, x, y, z, parent) {
  const m = new THREE.Mesh(geo(w, h, d), mat);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// ---------- сегмент подъезда (один этаж) ----------
function makeDoorCanvas() {
  const c = mkCanvas(128, 256);
  return { canvas: c, ctx: c.getContext('2d'), tex: tex(c) };
}
function drawDoor(d, text) {
  const x = d.ctx;
  x.fillStyle = '#5b3a27'; x.fillRect(0, 0, 128, 256);
  x.strokeStyle = 'rgba(0,0,0,.35)'; x.lineWidth = 2;
  for (let i = -256; i < 256; i += 32) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 256, 256); x.stroke();
    x.beginPath(); x.moveTo(i + 256, 0); x.lineTo(i, 256); x.stroke();
  }
  x.fillStyle = '#d8c27a'; x.fillRect(32, 26, 64, 28);
  x.fillStyle = '#222'; x.font = 'bold 20px sans-serif'; x.textAlign = 'center';
  x.fillText(text, 64, 47);
  x.fillStyle = '#c9b25a'; x.beginPath(); x.arc(104, 130, 6, 0, 7); x.fill(); // ручка
  d.tex.needsUpdate = true;
}

function makeSign() {
  const c = mkCanvas(512, 256);
  return { canvas: c, ctx: c.getContext('2d'), tex: tex(c) };
}
function drawSign(s, floorBig) {
  const x = s.ctx;
  x.fillStyle = '#e6e0c4'; x.fillRect(0, 0, 512, 256);
  x.strokeStyle = '#3a2f20'; x.lineWidth = 6; x.strokeRect(5, 5, 502, 246);
  x.fillStyle = '#3a2f20'; x.textAlign = 'center';
  x.font = 'bold 26px sans-serif'; x.fillText('ЭТАЖ', 256, 40);
  x.font = 'bold 17px ui-monospace, Menlo, monospace'; x.textAlign = 'left';
  const str = floorBig.toString();
  const per = 44;
  for (let i = 0, row = 0; i < str.length; i += per, row++) {
    x.fillText(str.slice(i, i + per), 14, 70 + row * 21);
  }
  s.tex.needsUpdate = true;
}

function buildSegment(i) {
  const g = new THREE.Group();
  g.position.y = i * H;
  const seg = { i, group: g, doors: [], sign: null, leaf: null, y: i * H };

  // площадки
  box(2 * HALF_W, 0.2, Z_MAX - FL_Z1, matTile, 0, -0.1, (Z_MAX + FL_Z1) / 2, g);
  box(2 * HALF_W, 0.2, FL_Z0 - Z_MIN, matTile, 0, RISE - 0.1, (FL_Z0 + Z_MIN) / 2, g);

  // ступени (сплошные бетонные блоки)
  const fw = HALF_W - RAIL;
  for (let s = 1; s <= STEP_N; s++) {
    const h = s * STEP_H;
    box(fw, h, STEP_D, matConcrete, -(RAIL + fw / 2), h / 2, FL_Z1 - (s - 0.5) * STEP_D, g);
    box(fw, h, STEP_D, matConcrete, RAIL + fw / 2, RISE + h / 2, FL_Z0 + (s - 0.5) * STEP_D, g);
  }

  // стены шахты
  const depth = (Z_MAX - Z_MIN) + 2 * WALL;
  const wSide = wallMat(depth);
  box(WALL, H, depth, wSide, -(HALF_W + WALL / 2), H / 2, 0, g);
  box(WALL, H, depth, wSide, HALF_W + WALL / 2, H / 2, 0, g);
  box(2 * (HALF_W + WALL), H, WALL, wallMat(2 * (HALF_W + WALL)), 0, H / 2, Z_MIN - WALL / 2, g);

  // передняя стена с дверным проёмом (с обратной стороны — обои квартиры)
  const fx = (HALF_W + WALL + DOOR_HALF) / 2;
  const fwid = HALF_W + WALL - DOOR_HALF;
  const frontMats = (len) => {
    const s = wallMat(len);
    return [s, s, s, s, matApt.wall, s];
  };
  box(fwid, H, WALL, frontMats(fwid), -fx, H / 2, Z_MAX + WALL / 2, g);
  box(fwid, H, WALL, frontMats(fwid), fx, H / 2, Z_MAX + WALL / 2, g);
  box(2 * DOOR_HALF, H - 2.05, WALL, frontMats(1), 0, 2.05 + (H - 2.05) / 2, Z_MAX + WALL / 2, g);

  // двери: слева, по центру (квартира игрока), справа
  const doorX = [-1.3, 0, 1.3];
  doorX.forEach((dx, k) => {
    const d = makeDoorCanvas();
    const wDoor = k === 1 ? 2 * DOOR_HALF - 0.04 : 0.9;
    const mats = [matDark, matDark, matDark, matDark, matDark, new THREE.MeshLambertMaterial({ map: d.tex })];
    const m = box(wDoor, 2.05, 0.05, mats, dx, 1.025, Z_MAX - 0.03, g);
    seg.doors.push(d);
    if (k === 1) seg.leaf = m;
  });

  // табличка с номером этажа на правой стене
  seg.sign = makeSign();
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), new THREE.MeshLambertMaterial({ map: seg.sign.tex }));
  sign.position.set(HALF_W - 0.01, 1.55, 2.0);
  sign.rotation.y = -Math.PI / 2;
  g.add(sign);

  // окно на межэтажной площадке
  box(1.3, 1.2, 0.04, matPaintWhite, 0, RISE + 1.55, Z_MIN + 0.02, g);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 1.04), matWindow);
  win.position.set(0, RISE + 1.55, Z_MIN + 0.045);
  g.add(win);
  box(0.05, 1.04, 0.03, matPaintWhite, 0, RISE + 1.55, Z_MIN + 0.05, g);
  box(1.14, 0.05, 0.03, matPaintWhite, 0, RISE + 1.55, Z_MIN + 0.05, g);

  // плафоны
  box(0.32, 0.08, 0.32, matLamp, 0, H - 0.26, 2.1, g);
  box(0.32, 0.08, 0.32, matLamp, 0, RISE + H - 0.26, -2.1, g);

  // перила: наклонные поручни и стойки
  const ang = Math.atan2(RISE, FL_Z1 - FL_Z0);
  const rl = Math.hypot(FL_Z1 - FL_Z0, RISE);
  const r1 = box(0.05, 0.05, rl, matMetal, -RAIL, RISE / 2 + 0.95, 0, g); r1.rotation.x = ang;
  const r2 = box(0.05, 0.05, rl, matMetal, RAIL, RISE + RISE / 2 + 0.95, 0, g); r2.rotation.x = -ang;
  for (let p = 0; p <= 6; p++) {
    const t = p / 6;
    box(0.03, 0.95, 0.03, matMetal, -RAIL, t * RISE + 0.475, FL_Z1 - t * 3, g);
    box(0.03, 0.95, 0.03, matMetal, RAIL, RISE + t * RISE + 0.475, FL_Z0 + t * 3, g);
  }
  return seg;
}

// ---------- квартира ----------
function makeWallpaper() {
  const c = mkCanvas(128, 128), x = c.getContext('2d');
  x.fillStyle = '#c9b88e'; x.fillRect(0, 0, 128, 128);
  x.fillStyle = 'rgba(120,90,50,.25)';
  for (let i = 0; i < 128; i += 16) x.fillRect(i, 0, 5, 128);
  for (let i = 8; i < 128; i += 32) for (let j = 8; j < 128; j += 32) {
    x.beginPath(); x.arc(i, j, 3, 0, 7); x.fill();
  }
  return c;
}
const matApt = {
  wall: new THREE.MeshLambertMaterial({ map: tex(makeWallpaper(), 3, 1) }),
};
{
  const c = mkCanvas(128, 128), x = c.getContext('2d');
  x.fillStyle = '#8a5a2e'; x.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 16) {
    x.fillStyle = i % 32 ? '#7c4f27' : '#94632f'; x.fillRect(0, i, 128, 15);
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, i + 15, 128, 1);
  }
  matApt.floor = new THREE.MeshLambertMaterial({ map: tex(c, 3, 3) });
}
matApt.ceil = new THREE.MeshLambertMaterial({ color: 0xd8d5c8 });
matApt.rug = (() => {
  const c = mkCanvas(128, 192), x = c.getContext('2d');
  x.fillStyle = '#7a1f1f'; x.fillRect(0, 0, 128, 192);
  x.strokeStyle = '#d0b070'; x.lineWidth = 4; x.strokeRect(8, 8, 112, 176);
  x.fillStyle = '#d0b070';
  for (let j = 30; j < 170; j += 28) { x.beginPath(); x.arc(64, j, 9, 0, 7); x.fill(); }
  return new THREE.MeshLambertMaterial({ map: tex(c) });
})();

function buildApartment() {
  const g = new THREE.Group();
  const cx = (APT.x0 + APT.x1) / 2, cz = (APT.z0 + APT.z1) / 2;
  const w = APT.x1 - APT.x0, d = APT.z1 - APT.z0;
  const RH = H - 0.2; // высота потолка

  box(w, 0.1, d, matApt.floor, cx, -0.05, cz, g);
  box(w, 0.2, d, matApt.ceil, cx, RH + 0.1, cz, g);
  const wm = new THREE.MeshLambertMaterial({ map: tex(makeWallpaper(), 3, 1) });
  box(0.1, H, d, wm, APT.x0 - 0.05, H / 2, cz, g);
  box(0.1, H, d, wm, APT.x1 + 0.05, H / 2, cz, g);
  box(w + 0.2, H, 0.1, wm, cx, H / 2, APT.z1 + 0.05, g);
  // кусочки передней стены вне подъезда
  const ew = APT.x1 - (HALF_W + WALL);
  box(ew, H, WALL, matApt.wall, -(HALF_W + WALL + ew / 2), H / 2, Z_MAX + WALL / 2, g);
  box(ew, H, WALL, matApt.wall, HALF_W + WALL + ew / 2, H / 2, Z_MAX + WALL / 2, g);

  // коврик
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.0), matApt.rug);
  rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.01, 5.6); g.add(rug);

  // окно за спиной + шторы
  box(1.9, 1.4, 0.06, matPaintWhite, 0, 1.55, APT.z1 - 0.02, g);
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.2), matWindow);
  win.rotation.y = Math.PI; win.position.set(0, 1.55, APT.z1 - 0.06); g.add(win);
  const curtain = new THREE.MeshLambertMaterial({ color: 0x6b3a3a });
  box(0.45, 1.9, 0.08, curtain, -1.15, 1.45, APT.z1 - 0.12, g);
  box(0.45, 1.9, 0.08, curtain, 1.15, 1.45, APT.z1 - 0.12, g);

  // кровать
  const wood = new THREE.MeshLambertMaterial({ color: 0x5b3a22 });
  box(1.8, 0.35, 2.8, wood, -2.3, 0.175, 6.6, g);
  box(1.7, 0.2, 2.6, new THREE.MeshLambertMaterial({ color: 0x486a8a }), -2.3, 0.45, 6.6, g);
  box(1.0, 0.12, 0.5, new THREE.MeshLambertMaterial({ color: 0xe8e4d8 }), -2.3, 0.6, 7.6, g);
  box(1.8, 1.0, 0.08, wood, -2.3, 0.7, 7.96, g);
  // ковёр на стене над кроватью
  const wallRug = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.4), matApt.rug);
  wallRug.rotation.y = Math.PI / 2; wallRug.position.set(APT.x0 + 0.02, 1.4, 6.6); g.add(wallRug);

  // шкаф
  box(0.8, 2.1, 2.0, new THREE.MeshLambertMaterial({ color: 0x4a2f1c }), 2.8, 1.05, 4.4, g);
  // тумба с телевизором
  box(0.8, 0.9, 1.2, wood, -2.8, 0.45, 3.8, g);
  box(0.55, 0.45, 0.8, matMetal, -2.8, 1.12, 3.8, g);
  // стол и телефон
  const top = new THREE.MeshLambertMaterial({ color: 0x6d4a2a });
  box(1.2, 0.05, 1.2, top, 1.5, 0.75, 7.2, g);
  for (const [lx, lz] of [[0.95, 6.65], [2.05, 6.65], [0.95, 7.75], [2.05, 7.75]]) box(0.06, 0.75, 0.06, top, lx, 0.375, lz, g);
  box(0.08, 0.012, 0.16, new THREE.MeshBasicMaterial({ color: 0xcfe0ff }), 1.5, 0.785, 7.2, g);

  // свет в комнате
  const lamp = new THREE.PointLight(0xffd9a0, 5, 10, 1.5);
  lamp.position.set(0, RH - 0.3, 5.4);
  g.add(lamp);
  box(0.3, 0.1, 0.3, matLamp, 0, RH - 0.05, 5.4, g);
  const phoneLight = new THREE.PointLight(0x88aaff, 1.2, 3, 1.5);
  phoneLight.position.set(1.5, 1.0, 7.2);
  g.add(phoneLight);
  return g;
}

// ---------- сборка мира ----------
const segs = [];
for (let i = SEG_MIN; i <= SEG_MAX; i++) {
  const s = buildSegment(i);
  segs.push(s);
  scene.add(s.group);
}
// заглушки сверху и снизу шахты
{
  const capMat = new THREE.MeshBasicMaterial({ color: 0x030403 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(5, 0.2, 7), capMat);
  top.position.set(0, (SEG_MAX + 1) * H + 0.1, 0); scene.add(top);
  const bot = new THREE.Mesh(new THREE.BoxGeometry(5, 0.2, 7), capMat);
  bot.position.set(0, SEG_MIN * H - 0.5, 0); scene.add(bot);
}
const apartment = buildApartment();
scene.add(apartment);

// ---------- состояние ----------
let base = FLOOR_START;      // номер этажа у сегмента с индексом 0 (y = 0)
const pos = { x: 0, y: 0, z: 6.0 };
let camY = EYE;
let yaw = 0, pitch = -0.05;
let started = false;
let maxDown = 0;

function relabel() {
  for (const s of segs) {
    const f = base + BigInt(s.i);
    const n0 = Number((f * 4n) % 9000n) + 1000;
    drawDoor(s.doors[0], String(n0));
    drawDoor(s.doors[1], String(n0 + 1));
    drawDoor(s.doors[2], String(n0 + 2));
    drawSign(s.sign, f);
  }
  const n = Number(FLOOR_START - base);
  apartment.position.y = n * H;
  const aptVisible = Math.abs(n) <= 4;
  apartment.visible = aptVisible;
  for (const s of segs) {
    s.leaf.visible = !(aptVisible && Math.abs(s.y - apartment.position.y) < 0.01);
  }
}
relabel();

const floorEl = document.getElementById('floor');
let lastShownFloor = null;
function updateHud() {
  const cur = pos.y > -H / 2 ? base : base - 1n;
  if (cur !== lastShownFloor) {
    lastShownFloor = cur;
    floorEl.textContent = cur.toString();
  }
}

// ---------- звук ----------
let actx = null, noiseBuf = null;
function initAudio() {
  if (actx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  actx = new AC();
  noiseBuf = actx.createBuffer(1, Math.floor(actx.sampleRate * 0.12), actx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  // низкий гул подъезда
  const o = actx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50;
  const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 120;
  const gn = actx.createGain(); gn.gain.value = 0.025;
  o.connect(f); f.connect(gn); gn.connect(actx.destination); o.start();
}
function stepSound() {
  if (!actx) return;
  const s = actx.createBufferSource(); s.buffer = noiseBuf;
  s.playbackRate.value = 0.7 + Math.random() * 0.4;
  const f = actx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
  const g = actx.createGain(); g.gain.value = 0.5;
  s.connect(f); f.connect(g); g.connect(actx.destination); s.start();
}
function ding() {
  if (!actx) return;
  [880, 1175].forEach((fr, k) => {
    const o = actx.createOscillator(); o.type = 'sine'; o.frequency.value = fr;
    const g = actx.createGain(); const t = actx.currentTime + k * 0.14;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 0.4);
  });
}

// ---------- сообщения на телефоне ----------
const phone = document.getElementById('phone');
const phoneTxt = document.getElementById('phoneTxt');
let phoneTimer = 0;
function sms(text) {
  phoneTxt.textContent = text;
  phone.classList.add('show');
  ding();
  if (navigator.vibrate) navigator.vibrate([120, 80, 120]);
  clearTimeout(phoneTimer);
  phoneTimer = setTimeout(() => phone.classList.remove('show'), 6500);
}
const floorMsgs = [
  { n: 3, t: 'Ты где? Быстрее!' },
  { n: 12, t: 'Почему так долго? Ты уже должен быть внизу.' },
  { n: 30, t: 'Не останавливайся. Не смотри наверх.' },
  { n: 70, t: 'Я вижу тебя в окно. Ты всё ещё на лестнице.' },
  { n: 150, t: 'Ты не спустишься.' },
  { n: 400, t: 'Тебя здесь никто не ждёт.' },
];
let msgIdx = 0;

// ---------- ввод ----------
const keys = new Set();
window.addEventListener('keydown', (e) => keys.add(e.code));
window.addEventListener('keyup', (e) => keys.delete(e.code));
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) {
    yaw -= e.movementX * 0.0022;
    pitch = Math.max(-1.45, Math.min(1.45, pitch - e.movementY * 0.0022));
  }
});

const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const joyEl = document.getElementById('joy');
const stickEl = document.getElementById('joyStick');
const joy = { id: null, cx: 0, cy: 0, x: 0, y: 0 };
const look = { id: null, lx: 0, ly: 0 };

function onTouchStart(e) {
  if (!started) return;
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.clientX < window.innerWidth / 2 && joy.id === null) {
      joy.id = t.identifier; joy.cx = t.clientX; joy.cy = t.clientY; joy.x = joy.y = 0;
      joyEl.style.display = 'block';
      joyEl.style.left = (t.clientX - 60) + 'px';
      joyEl.style.top = (t.clientY - 60) + 'px';
      stickEl.style.transform = 'translate(0,0)';
    } else if (look.id === null) {
      look.id = t.identifier; look.lx = t.clientX; look.ly = t.clientY;
    }
  }
}
function onTouchMove(e) {
  if (!started) return;
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joy.id) {
      let dx = (t.clientX - joy.cx) / 50, dy = (t.clientY - joy.cy) / 50;
      const l = Math.hypot(dx, dy);
      if (l > 1) { dx /= l; dy /= l; }
      joy.x = dx; joy.y = dy;
      stickEl.style.transform = `translate(${dx * 35}px,${dy * 35}px)`;
    } else if (t.identifier === look.id) {
      yaw -= (t.clientX - look.lx) * 0.0055;
      pitch = Math.max(-1.45, Math.min(1.45, pitch - (t.clientY - look.ly) * 0.0055));
      look.lx = t.clientX; look.ly = t.clientY;
    }
  }
}
function onTouchEnd(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joy.id) { joy.id = null; joy.x = joy.y = 0; joyEl.style.display = 'none'; }
    if (t.identifier === look.id) look.id = null;
  }
}
window.addEventListener('touchstart', onTouchStart, { passive: false });
window.addEventListener('touchmove', onTouchMove, { passive: false });
window.addEventListener('touchend', onTouchEnd);
window.addEventListener('touchcancel', onTouchEnd);

if (isTouch) {
  document.getElementById('how').textContent =
    'Левый палец — ходить, правый — смотреть. Держи телефон горизонтально.';
}

document.getElementById('startBtn').addEventListener('click', () => {
  document.getElementById('start').style.display = 'none';
  started = true;
  initAudio();
  const el = document.documentElement;
  if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  if (!isTouch) canvas.requestPointerLock?.();
  setTimeout(() => sms('Срочно спустись вниз!'), 2500);
});
canvas.addEventListener('click', () => {
  if (started && !isTouch && document.pointerLockElement !== canvas) canvas.requestPointerLock?.();
});

// ---------- игровой цикл ----------
let bob = 0, stepDist = 0, flickerT = 0;
const clock = { last: performance.now() };

function update(dt) {
  // направление движения
  let f = 0, s = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
  f += -joy.y; s += joy.x;
  const l = Math.hypot(f, s);
  if (l > 1) { f /= l; s /= l; }
  const speed = (keys.has('ShiftLeft') || keys.has('ShiftRight')) ? 3.4 : 2.2;
  const dx = (-Math.sin(yaw) * f + Math.cos(yaw) * s) * speed * dt;
  const dz = (-Math.cos(yaw) * f - Math.sin(yaw) * s) * speed * dt;

  const aptY = apartment.position.y;
  const aptOpen = apartment.visible && Math.abs(aptY - pos.y) < 0.5;
  const ox = pos.x, oz = pos.z;
  if (walkable(pos.x + dx, pos.z, aptOpen)) pos.x += dx;
  if (walkable(pos.x, pos.z + dz, aptOpen)) pos.z += dz;
  pos.y = groundHeight(pos.x, pos.z, pos.y, aptY);

  // бесконечность: все этажи одинаковые, поэтому просто сдвигаем игрока на этаж
  let moved = false;
  while (pos.y <= -H + 1e-4) { pos.y += H; camY += H; base -= 1n; moved = true; }
  while (pos.y >= H - 1e-4) { pos.y -= H; camY -= H; base += 1n; moved = true; }
  if (moved) {
    relabel();
    const down = Number(FLOOR_START - base);
    if (down > maxDown) {
      maxDown = down;
      while (msgIdx < floorMsgs.length && maxDown >= floorMsgs[msgIdx].n) sms(floorMsgs[msgIdx++].t);
    }
  }

  // шаги и покачивание камеры
  const moveLen = Math.hypot(pos.x - ox, pos.z - oz);
  bob += moveLen * 5.5;
  stepDist += moveLen;
  if (stepDist > 0.75) { stepDist = 0; stepSound(); }

  camY += (pos.y + EYE - camY) * Math.min(1, dt * 14);
  camera.position.set(pos.x, camY + Math.sin(bob) * 0.025, pos.z);
  camera.rotation.set(pitch, yaw, 0);

  // мерцание ламп
  flickerT -= dt;
  if (flickerT <= 0) {
    const bad = Math.random() < 0.12;
    matLamp.color.setHex(bad ? 0x4a4530 : 0xfff1c0);
    playerLight.intensity = bad ? 4 : 9;
    flickerT = bad ? 0.05 + Math.random() * 0.12 : 0.4 + Math.random() * 2.2;
  }
  updateHud();
}

function tick(now) {
  const dt = Math.min(0.05, (now - clock.last) / 1000);
  clock.last = now;
  if (started) update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
camera.position.set(pos.x, pos.y + EYE, pos.z);
requestAnimationFrame(tick);
