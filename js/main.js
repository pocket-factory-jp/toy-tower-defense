// おためし箱：敵の誘導3方式（積み木の壁・避けさせる明かり・寄せるお菓子）を見比べる
import * as THREE from '../vendor/three.min.js';

// ---------- 盤面の決まりごと ----------
// 盤面の広さ（マス数）。つまみで変えると保存して読み込み直す
const SAVE_KEY = 'toy-td-sandbox-tune';
let savedTune = {};
try { savedTune = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}') || {}; } catch (e) { /* 保存が使えない環境では初期値のまま */ }
const N = savedTune._v >= 11 && savedTune.size >= 8 && savedTune.size <= 14 ? Math.round(savedTune.size) : 10;
const RES = 4;          // 道探し用の細かい目（1マスを4分割）
const Z0 = -1, Z1 = N + 1.5; // 上に湧く帯、下に枕の帯
const GW = N * RES, GH = Math.round((Z1 - Z0) * RES);
const PILLOW = { x: N - 1.5, z: N + 0.8, hw: 1.0 }; // 湧き口は左上寄り、枕は右下寄り（道のりを長く）
const ER = 0.13;        // 敵の半径
const MAX_E = 400;
const KINDS = [          // 敵の種類：明かりの嫌がり方が違う
  { name: '臆病', hate: 2.5, size: 0.82, color: 0x8f9bc4 },
  { name: 'ふつう', hate: 1, size: 1, color: 0x5a5470 },
  { name: '勇敢', hate: 0.3, size: 1.2, color: 0x7a3b3b },
];
const VAR = 3;          // 種類ごとに3通りの性格（個体差）
const FIELDS = KINDS.length * VAR;

const MODES = [
  { name: '積み木の壁', hint: '積み木を置くと、敵は回り込んで進みます。道を完全にふさぐ置き方はできません。本とノートの上は高台で、弓矢を置けます。' },
  { name: '明かり', hint: '敵は明るい所を嫌います（中心ほど強く）。臆病な子は大回り、勇敢な赤い子は突っ切ります。混んだ道も避けます。本とノートの上（高台）に置くと、広く薄く照らします。' },
  { name: 'お菓子', hint: 'お菓子の近くを通った敵は寄ってきてかじります。食べ尽くすと、また枕へ向かいます。' },
];
const SHAPES = {
  b1: [[0, 0]],
  b2: [[0, 0], [1, 0]],
  b3: [[-1, 0], [0, 0], [1, 0]],
  bL: [[0, 0], [1, 0], [0, 1]],
};
const TOOLSETS = [
  [['tower', '🏹 弓矢'], ['b1', '■'], ['b2', '■■'], ['b3', '■■■'], ['bL', '▙ L字'], ['rot', '⟳ 回す'], ['erase', '🗑 けす']],
  [['tower', '🏹 弓矢'], ['light', '💡 明かり'], ['erase', '🗑 けす']],
  [['tower', '🏹 弓矢'], ['candy', '🍬 お菓子'], ['erase', '🗑 けす']],
];
const SLIDERS = [
  ['tilt', '視点の傾き(度)', 0, 70, 1, 52],
  ['spin', '視点の回転(度)', 0, 90, 5, 45],
  ['size', '盤面の広さ(並べ直し)', 8, 14, 1, 10],
  ['slow', '置くときの時間の速さ', 0.1, 1, 0.1, 0.3],
  ['count', '敵の数', 10, 300, 10, 140],
  ['rate', '湧く勢い(匹/秒)', 1, 40, 1, 5],
  ['spawnW', '湧き口の広さ', 1, 8, 0.5, 4],
  ['speed', '敵の速さ', 0.2, 2.5, 0.05, 0.6],
  ['hp', '敵の体力', 1, 10, 1, 2],
  ['range', '弓の届く範囲', 1, 4, 0.1, 2.2],
  ['fire', '弓の連射(発/秒)', 0.5, 5, 0.5, 2],
  ['highRange', '高台 弓の射程×', 1, 2, 0.1, 1.4],
  ['highDmg', '高台 弓の威力×', 0.2, 1, 0.1, 0.5],
  ['lightR', '明かりの範囲', 0.6, 2.5, 0.1, 1.9],
  ['lightHate', '明かりの嫌がり度', 0, 20, 1, 11],
  ['highLightR', '高台 明かり範囲×', 1, 2, 0.1, 1.5],
  ['highHate', '高台 明かり強さ×', 0.2, 1, 0.1, 0.5],
  ['spread', '個体差の幅', 0, 2, 0.1, 0.8],
  ['timid', '臆病な子(%)', 0, 100, 5, 40],
  ['brave', '勇敢な子(%)', 0, 100, 5, 10],
  ['crowd', '混雑の嫌がり度', 0, 5, 0.25, 1.5],
  ['candyR', 'お菓子の匂う範囲', 1, 5, 0.1, 2.5],
  ['candyHp', 'お菓子の量', 10, 400, 10, 150],
];
const P = {};
for (const s of SLIDERS) P[s[0]] = s[5];
// つまみの値は端末に保存する（再読み込みしても残る）
{
  const saved = savedTune, v = saved._v || 0;
  if (v < 9) delete saved.tilt;                                 // v9で傾きの初期値を変えた
  if (v < 11) { delete saved.speed; delete saved.spawnW; delete saved.rate; }      // v11で速さと湧き口の初期値を変えた
  for (const [key, , min, max] of SLIDERS) if (typeof saved[key] === 'number' && saved[key] >= min && saved[key] <= max) P[key] = saved[key];
  P.size = N;
}
const saveTune = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ...P, _v: 11 })); } catch (e) { /* 無視 */ } };

// ---------- 状態 ----------
let mode = 0, tool = 'tower', rot = 0, timeScale = 1;
let items = [];      // {type, mode(null=共通), cells, mesh, ...}
let enemies = [];
let arrows = [];
let fields = [];
let solid = new Uint8Array(N * N);
let running = false, toSpawn = 0, spawnAcc = 0, waveTotal = 0;
let killed = 0, reached = 0, clock = 0, litCount = 0, paused = false;
let nextColor = 0;

// ---------- three.js の準備 ----------
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x171d33);
const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x40405a, 1.5));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
sun.position.set(-4, 10, 6);
scene.add(sun);

const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
const flat = (c, opacity) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity, depthWrite: false });

// 机
const desk = new THREE.Mesh(new THREE.BoxGeometry(N + 0.8, 0.5, Z1 - Z0 + 0.6), lam(0xb98a5e));
desk.position.set(N / 2, -0.25, (Z0 + Z1) / 2);
scene.add(desk);
const mat = new THREE.Mesh(new THREE.PlaneGeometry(N, N), lam(0xd9b98c));
mat.rotation.x = -Math.PI / 2; mat.position.set(N / 2, 0.005, N / 2);
scene.add(mat);
// 枕
const pillow = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 12), lam(0xf7f3ea));
pillow.scale.set(PILLOW.hw, 0.28, 0.42); pillow.position.set(PILLOW.x, 0.2, PILLOW.z);
scene.add(pillow);
// 机のふちの立ち上がり（敵は越えられない）。湧き口の広さで作り直す
const rim = new THREE.Group(); scene.add(rim);
const rimMat = lam(0x8a5f3c);
function buildRim() {
  rim.clear();
  const [o0, o1] = gate();
  const bar = (x0, x1, z0, z1) => { if (x1 - x0 < 0.01) return; const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.1, z1 - z0), rimMat); m.position.set((x0 + x1) / 2, 0.05, (z0 + z1) / 2); rim.add(m); };
  bar(-0.15, 0, -0.15, N + 0.15); bar(N, N + 0.15, -0.15, N + 0.15);
  bar(0, o0, -0.15, 0); bar(o1, N, -0.15, 0);
  bar(0, PILLOW.x - PILLOW.hw, N, N + 0.15); bar(PILLOW.x + PILLOW.hw, N, N, N + 0.15);
}
// マス目の線（置くときだけ見せる）
const gridPts = [];
for (let i = 0; i <= N; i++) { gridPts.push(i, 0.012, 0, i, 0.012, N, 0, 0.012, i, N, 0.012, i); }
const gridGeo = new THREE.BufferGeometry();
gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridPts, 3));
const grid = new THREE.LineSegments(gridGeo, new THREE.LineBasicMaterial({ color: 0x6b4a2a, transparent: true, opacity: 0.55 }));
grid.visible = false; scene.add(grid);

// 置く前のお試し表示
const ghostCells = [];
const ghostGeo = new THREE.PlaneGeometry(0.94, 0.94);
for (let i = 0; i < 3; i++) {
  const m = new THREE.Mesh(ghostGeo, flat(0x5fb878, 0.6));
  m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); ghostCells.push(m);
}
const ringGeo = new THREE.RingGeometry(0.97, 1, 48);
const discGeo = new THREE.CircleGeometry(1, 48);
const glowTex = (() => { // 中心が濃く、ふちへ薄くなる明かり
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,240,150,0.95)'); gr.addColorStop(0.5, 'rgba(255,233,138,0.5)'); gr.addColorStop(1, 'rgba(255,233,138,0.04)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();
function makeRing(color, opacity) {
  const m = new THREE.Mesh(ringGeo, flat(color, opacity));
  m.rotation.x = -Math.PI / 2; return m;
}
const ghostRing = makeRing(0xffffff, 0.9); ghostRing.visible = false; scene.add(ghostRing);

// 敵（まとめて描く）
const dummy = new THREE.Object3D();
const bodyMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(ER * 1.15, 10, 8), lam(0xffffff), MAX_E);
const KIND_COLORS = KINDS.map((k) => new THREE.Color(k.color));
const eyeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_E * 2);
const arrowMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.04, 0.04, 0.3), new THREE.MeshBasicMaterial({ color: 0xfff2b0 }), 300);
const markMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_E);
const MARK_Y = new THREE.Color(0xffd23a), MARK_B = new THREE.Color(0x8fd8ff), LIT_COLOR = new THREE.Color(0xfff2b0), tmpColor = new THREE.Color();
for (const m of [bodyMesh, eyeMesh, arrowMesh, markMesh]) { m.count = 0; m.frustumCulled = false; scene.add(m); }

// 仮の形（箱など）
const G = {
  cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
  cone: new THREE.ConeGeometry(1, 1, 16),
  box: new THREE.BoxGeometry(1, 1, 1),
  sph: new THREE.SphereGeometry(1, 16, 10),
};
const BLOCK_COLORS = [0xe8615a, 0xf4b942, 0x5fb878, 0x4f9dde, 0xb07cd8];
function part(geo, material, sx, sy, sz, y) {
  const m = new THREE.Mesh(geo, material); m.scale.set(sx, sy, sz); m.position.y = y; return m;
}
function buildMesh(it) {
  const g = new THREE.Group();
  const [cx, cz] = it.cells[0];
  if (it.type === 'tower') {
    g.add(part(G.cyl, lam(0xe8615a), 0.3, 0.55, 0.3, 0.275));
    g.add(part(G.cyl, lam(0xf4d35e), 0.36, 0.12, 0.36, 0.61));
    g.add(part(G.cone, lam(0x4f9dde), 0.3, 0.35, 0.3, 0.85));
    it.ring = makeRing(0xffffff, 0.35); it.ring.position.y = 0.02 - (it.high || 0); it.ring.visible = false; g.add(it.ring);
    g.position.set(cx + 0.5, it.high || 0, cz + 0.5);
  } else if (it.type === 'block') {
    const m = lam(BLOCK_COLORS[it.color % BLOCK_COLORS.length]);
    for (const [x, z] of it.cells) { const b = part(G.box, m, 0.94, 0.5, 0.94, 0.25); b.position.x = x + 0.5; b.position.z = z + 0.5; g.add(b); }
  } else if (it.type === 'light') {
    g.add(part(G.cyl, lam(0xf7f3ea), 0.16, 0.12, 0.16, 0.06));
    g.add(part(G.sph, new THREE.MeshBasicMaterial({ color: 0xfff2a8 }), 0.17, 0.17, 0.17, 0.26));
    it.disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false })); it.disc.rotation.x = -Math.PI / 2; it.disc.position.y = 0.015 - (it.high || 0); g.add(it.disc);
    g.position.set(cx + 0.5, it.high || 0, cz + 0.5);
  } else if (it.type === 'candy') {
    it.body = new THREE.Group();
    it.body.add(part(G.cyl, lam(0xf48fb1), 0.3, 0.18, 0.3, 0.09));
    it.body.add(part(G.cyl, lam(0xfff3f7), 0.2, 0.06, 0.2, 0.2));
    g.add(it.body);
    g.add(part(G.cyl, lam(0xfff3f7), 0.36, 0.03, 0.36, 0.015)); // お皿（食べ尽くしても残る）
    it.ring = makeRing(0xf48fb1, 0.7); it.ring.position.y = 0.02; g.add(it.ring);
    g.position.set(cx + 0.5, 0, cz + 0.5);
  }
  else if (it.type === 'prop') {
    const xs = it.cells.map((c) => c[0]), zs = it.cells.map((c) => c[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, z0 = Math.min(...zs), z1 = Math.max(...zs) + 1, w = x1 - x0, d = z1 - z0;
    const add = (geo, color, sx, sy, sz, y) => { const m = part(geo, lam(color), sx, sy, sz, y); g.add(m); return m; };
    if (it.kind === 'book') { add(G.box, 0xf3efe2, w - 0.16, 0.2, d - 0.16, 0.1); add(G.box, 0x3f8f8a, w - 0.08, 0.05, d - 0.08, 0.225); }
    else if (it.kind === 'note') { add(G.box, 0xf3efe2, w - 0.16, 0.2, d - 0.16, 0.1); add(G.box, 0xe9d27a, w - 0.1, 0.05, d - 0.1, 0.225); add(G.box, 0x6b6b6b, 0.08, 0.06, d - 0.2, 0.23).position.x = -w / 2 + 0.14; }
    else if (it.kind === 'case') { add(G.box, 0x4f6fb5, w - 0.1, 0.36, d - 0.2, 0.18); add(G.box, 0xd8dbe6, w - 0.3, 0.02, 0.05, 0.37); }
    else if (it.kind === 'mug') { add(G.cyl, 0xf7f3ea, 0.44, 0.7, 0.44, 0.35); add(G.cyl, 0x6b4a2a, 0.37, 0.02, 0.37, 0.705); add(G.box, 0xf7f3ea, 0.3, 0.35, 0.1, 0.38).position.x = 0.5; }
    else { add(G.box, 0xf7f3ea, 0.86, 0.26, 0.6, 0.13); add(G.box, 0x4f9dde, 0.5, 0.28, 0.62, 0.14); }
    g.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2);
  }
  it.mesh = g; scene.add(g); refreshItemLook(it);
}
function refreshItemLook(it) {
  if (it.type === 'tower') it.ring.scale.setScalar(towerRange(it));
  if (it.type === 'light') { it.disc.scale.setScalar(lightR(it)); it.disc.material.opacity = it.high ? Math.max(0.25, P.highHate) : 1; }
  if (it.type === 'candy') {
    it.ring.scale.setScalar(P.candyR);
    const k = Math.max(0, it.hp / P.candyHp);
    it.body.scale.setScalar(0.45 + 0.55 * Math.min(1, k));
    it.body.visible = it.hp > 0; it.ring.visible = it.hp > 0;
    it.mesh.visible = isActive(it);
  } else it.mesh.visible = isActive(it);
}
let propsOn = true;
const PLATFORM_TOP = { book: 0.25, note: 0.25 }; // 上に弓矢と明かりを置ける平らな物（高台）と、その高さ
const towerRange = (it) => P.range * (it.high ? P.highRange : 1), towerDmg = (it) => (it.high ? P.highDmg : 1);
const lightR = (it) => P.lightR * (it.high ? P.highLightR : 1), lightPow = (it) => (it.high ? P.highHate : 1);
const isActive = (it) => (it.type === 'prop' ? propsOn : (it.mode === null || it.mode === mode) && (!it.high || propsOn));
const isSolid = (it) => isActive(it) && (it.type === 'prop' || it.type === 'block');
const activeItems = () => items.filter(isActive);
const cx0 = (it) => it.cells[0][0] + 0.5, cz0 = (it) => it.cells[0][1] + 0.5;

// ---------- 道探し（細かい目の上で、枕までの遠さを全部の点に書いておく） ----------
const nodeX = (i) => (i + 0.5) / RES, nodeZ = (j) => Z0 + (j + 0.5) / RES;
function gate() { const w = Math.min(P.spawnW, N - 1); return [0.5, 0.5 + w]; } // 湧き口は左寄り
function blockedNodes(extraCells) {
  const b = new Uint8Array(GW * GH);
  const mark = (cx, cz) => {
    for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) b[((cz - Z0) * RES + j) * GW + cx * RES + i] = 1;
  };
  for (const it of items) if (isSolid(it)) for (const [x, z] of it.cells) mark(x, z);
  // 机のふち：マス目の外は、湧き口と枕の前だけ通れる
  const [o0, o1] = gate();
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = nodeX(i), z = nodeZ(j);
    if ((z < 0 && (x < o0 || x > o1)) || (z > N && Math.abs(x - PILLOW.x) > PILLOW.hw)) b[j * GW + i] = 1;
  }
  if (extraCells) for (const [x, z] of extraCells) mark(x, z);
  return b;
}
function isGoal(i, j) { return nodeZ(j) > N + 0.25 && Math.abs(nodeX(i) - PILLOW.x) < PILLOW.hw; }
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
function canStep(b, i, j, di, dj) {
  const ni = i + di, nj = j + dj;
  if (ni < 0 || nj < 0 || ni >= GW || nj >= GH || b[nj * GW + ni]) return false;
  if (di && dj && (b[j * GW + ni] || b[nj * GW + i])) return false; // 角をすり抜けない
  return true;
}
function dijkstra(b, cost) {
  const d = new Float64Array(GW * GH).fill(Infinity);
  const heap = []; // [dist, idx] の小さい順
  const push = (v, k) => { heap.push([v, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let p = 0; for (;;) { let l = p * 2 + 1, r = l + 1, m = p; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === p) break; [heap[p], heap[m]] = [heap[m], heap[p]]; p = m; } } return top; };
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (isGoal(i, j) && !b[j * GW + i]) { d[j * GW + i] = 0; push(0, j * GW + i); }
  while (heap.length) {
    const [v, k] = pop(); if (v !== d[k]) continue;
    const i = k % GW, j = (k / GW) | 0;
    for (const [di, dj, len] of NB) {
      if (!canStep(b, i, j, di, dj)) continue;
      const nk = (j + dj) * GW + i + di;
      const nv = v + len * (cost[nk] + cost[k]) * 0.5;
      if (nv < d[nk]) { d[nk] = nv; push(nv, nk); }
    }
  }
  return d;
}
function pathStillOpen(extraCells) {
  const b = blockedNodes(extraCells);
  const d = dijkstra(b, new Float32Array(GW * GH).fill(1));
  for (let k = 0; k < d.length; k++) if (!b[k] && d[k] === Infinity) return false;
  return true;
}
// なめらかな乱れ（敵ごとに通りたい所が少し違う）
function wobble(x, z, s) {
  return Math.sin(x * 1.7 + s * 2.1) * Math.cos(z * 1.3 + s * 3.7) + Math.sin((x + z) * 0.9 + s * 5.3) * 0.6;
}
let baseB = null, baseNear = null, lightAmt = null, dens = new Float32Array(GW * GH), fieldTurn = 0, fieldClock = 0;
function buildField(f) {
  const kind = KINDS[(f / VAR) | 0], personal = Math.exp(P.spread * ((f % VAR) - 1));
  const hate = P.lightHate * kind.hate * personal, crowd = mode === 1 ? P.crowd * 0.5 : 0;
  const cost = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i;
    cost[k] = 1 + 0.35 * (wobble(nodeX(i), nodeZ(j), f + 1) * 0.5 + 0.8) + baseNear[k] * 0.6 + lightAmt[k] * hate + dens[k] * crowd;
  }
  fields[f] = dijkstra(baseB, cost);
}
function rebuildFields() {
  const b = baseB = blockedNodes();
  solid.fill(0);
  for (const it of items) if (isSolid(it)) for (const [x, z] of it.cells) solid[z * N + x] = 1;
  const lights = mode === 1 ? items.filter((it) => it.type === 'light' && isActive(it)) : [];
  baseNear = new Uint8Array(GW * GH); lightAmt = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x = nodeX(i), z = nodeZ(j), k = j * GW + i;
    // 壁ぎわは少し歩きにくい（べったり張り付かない）
    for (const [di, dj] of NB) { const ni = i + di, nj = j + dj; if (ni >= 0 && nj >= 0 && ni < GW && nj < GH && b[nj * GW + ni]) baseNear[k] = 1; }
    // 明るさ：中心が1、ふちで0。重なった所はいちばん明るい方
    for (const L of lights) { const v = lightPow(L) * (1 - Math.hypot(x - cx0(L), z - cz0(L)) / lightR(L)); if (v > lightAmt[k]) lightAmt[k] = v; }
  }
  if (mode !== 1) dens.fill(0);
  for (let f = 0; f < FIELDS; f++) buildField(f);
}
// 明かり方式では、混み具合を見ながら少しずつ道を選び直す（空いた道へ分散する）
function refreshCrowd(dt) {
  if (mode !== 1 || !enemies.length) return;
  fieldClock += dt; if (fieldClock < 0.12) return; fieldClock = 0;
  dens.fill(0);
  if (P.crowd > 0) for (const e of enemies) {
    if (e.dying) continue;
    const ci = Math.floor(e.x * RES), cj = Math.floor((e.z - Z0) * RES);
    for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) {
      if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
      const w = 1 - Math.hypot(nodeX(i) - e.x, nodeZ(j) - e.z) / 0.55; if (w > 0) dens[j * GW + i] += w;
    }
  }
  for (let n = 0; n < 3; n++) { buildField(fieldTurn); fieldTurn = (fieldTurn + 1) % FIELDS; }
}

// ---------- 置く・消す ----------
function cellsFor(t, cx, cz) {
  if (!SHAPES[t]) return [[cx, cz]];
  return SHAPES[t].map(([x, z]) => {
    for (let r = 0; r < rot; r++) [x, z] = [-z, x];
    return [cx + x, cz + z];
  });
}
const covers = (it, cx, cz) => it.cells.some(([x, z]) => x === cx && z === cz);
const propAt = (cx, cz) => items.find((it) => it.type === 'prop' && isActive(it) && covers(it, cx, cz));
const occupantAt = (cx, cz) => items.find((it) => it.type !== 'prop' && isActive(it) && covers(it, cx, cz));
const itemAt = (cx, cz) => occupantAt(cx, cz) || propAt(cx, cz);
function canPlace(t, cx, cz) {
  const cells = cellsFor(t, cx, cz);
  for (const [x, z] of cells) {
    if (x < 0 || z < 0 || x >= N || z >= N) return { ok: false, cells, why: '机の外には置けません' };
    if (occupantAt(x, z)) return { ok: false, cells, why: 'そこにはもう置いてあります' };
    const pr = propAt(x, z);
    if (pr) { // 平らな物の上は高台：弓矢と明かりだけ置ける
      const top = PLATFORM_TOP[pr.kind];
      if (!top) return { ok: false, cells, why: 'その上には置けません' };
      if (t !== 'tower' && t !== 'light') return { ok: false, cells, why: '高台に置けるのは弓矢と明かりだけです' };
      return { ok: true, cells, high: top };
    }
  }
  if (SHAPES[t] && !pathStillOpen(cells)) return { ok: false, cells, why: '道を完全にはふさげません' };
  return { ok: true, cells };
}
function place(t, cx, cz) {
  const c = canPlace(t, cx, cz);
  if (!c.ok) { toast(c.why); return false; }
  // 弓矢は全方式共通なので、ほかの方式で同じマスに置いてあった物はどかす
  if (t === 'tower') for (const o of items.filter((o) => o.type !== 'prop' && !isActive(o) && covers(o, cx, cz))) { scene.remove(o.mesh); items = items.filter((x) => x !== o); }
  const it = { cells: c.cells, high: c.high || 0 };
  if (t === 'tower') Object.assign(it, { type: 'tower', mode: null, cool: 0 });
  else if (t === 'light') Object.assign(it, { type: 'light', mode: 1 });
  else if (t === 'candy') Object.assign(it, { type: 'candy', mode: 2, hp: P.candyHp });
  else Object.assign(it, { type: 'block', mode: 0, color: nextColor++ });
  items.push(it); buildMesh(it); rebuildFields();
  return true;
}
function removeItem(it) {
  scene.remove(it.mesh); items = items.filter((x) => x !== it); rebuildFields();
}

// ---------- 敵 ----------
function spawnEnemy() {
  if (enemies.length >= MAX_E) return;
  const a = Math.random() * 6.28;
  const r = Math.random() * 100, kind = r < P.timid ? 0 : r < P.timid + P.brave ? 2 : 1;
  enemies.push({
    kind,
    x: gate()[0] + 0.2 + Math.random() * (gate()[1] - gate()[0] - 0.4), z: Z0 + 0.2 + Math.random() * 0.5, vx: 0, vz: 0.5,
    hp: P.hp, incoming: 0, f: kind * VAR + ((Math.random() * VAR) | 0), ph: a, sp: 0.8 + Math.random() * 0.4, dying: 0, eat: null, lit: 0, dark: 9, startle: 0, everLit: false,
  });
}
function fieldDir(e) {
  const d = fields[e.f];
  let i = Math.min(GW - 1, Math.max(0, Math.floor(e.x * RES)));
  let j = Math.min(GH - 1, Math.max(0, Math.floor((e.z - Z0) * RES)));
  const b = null;
  let best = d[j * GW + i], bi = 0, bj = 0;
  for (const [di, dj] of NB) {
    const ni = i + di, nj = j + dj;
    if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
    const v = d[nj * GW + ni];
    if (di && dj && (d[j * GW + ni] === Infinity || d[nj * GW + i] === Infinity)) continue;
    if (v < best) { best = v; bi = di; bj = dj; }
  }
  if (!bi && !bj) return [0, 1];
  // 2つ先も見て、向きをなめらかにする
  let ti = i + bi, tj = j + bj;
  let best2 = best, ci = ti, cj = tj;
  for (const [di, dj] of NB) {
    const ni = ti + di, nj = tj + dj;
    if (ni < 0 || nj < 0 || ni >= GW || nj >= GH) continue;
    if (di && dj && (d[tj * GW + ni] === Infinity || d[nj * GW + ti] === Infinity)) continue;
    const v = d[nj * GW + ni]; if (v < best2) { best2 = v; ci = ni; cj = nj; }
  }
  const tx = (nodeX(ti) + nodeX(ci)) / 2 - e.x, tz = (nodeZ(tj) + nodeZ(cj)) / 2 - e.z;
  const l = Math.hypot(tx, tz) || 1;
  return [tx / l, tz / l];
}
function stepEnemies(dt) {
  const act = activeItems();
  const candies = mode === 2 ? act.filter((it) => it.type === 'candy' && it.hp > 0) : [];
  const [g0, g1] = gate();
  const posts = act.filter((it) => (it.type === 'tower' || it.type === 'light') && !it.high);
  for (const e of enemies) {
    if (e.dying) { e.dying += dt; continue; }
    // 目標を決める：近くにお菓子があればそっちへ
    let cand = null, cd = Infinity;
    for (const c of candies) { const dd = Math.hypot(c.cells[0][0] + 0.5 - e.x, c.cells[0][1] + 0.5 - e.z); if (dd < P.candyR && dd < cd) { cd = dd; cand = c; } }
    let dx, dz, sp = P.speed * e.sp;
    // 明かりに入ったときの反応：びくっと止まり、中では汗をかいて急ぐ
    const lit = mode === 1 && lightAmt ? lightAmt[Math.min(GH - 1, Math.max(0, Math.floor((e.z - Z0) * RES))) * GW + Math.min(GW - 1, Math.max(0, Math.floor(e.x * RES)))] : 0;
    if (lit > 0.05) {
      if (!e.lit && e.dark > 1.2) { e.startle = 0.5; if (!e.everLit) { e.everLit = true; litCount++; } }
      e.lit = lit; e.dark = 0;
    } else { e.lit = 0; e.dark += dt; }
    if (e.startle > 0) { e.startle -= dt; sp *= 0.05; } else if (e.lit) sp *= 1.2;
    e.eat = null;
    if (cand) {
      dx = (cx0(cand) - e.x) / (cd || 1); dz = (cz0(cand) - e.z) / (cd || 1);
      if (cd < 0.75) { e.eat = cand; cand.hp -= dt; sp *= cd < 0.4 ? 0 : 0.3; }
    } else {
      [dx, dz] = fieldDir(e);
      const w = Math.sin(clock * 1.3 * e.sp + e.ph) * 0.5; // ふらふら
      const cs = Math.cos(w), sn = Math.sin(w);
      [dx, dz] = [dx * cs - dz * sn, dx * sn + dz * cs];
    }
    const k = 1 - Math.exp(-dt * 5);
    e.vx += (dx * sp - e.vx) * k; e.vz += (dz * sp - e.vz) * k;
    e.x += e.vx * dt; e.z += e.vz * dt;
  }
  // 押し合い（重ならない）
  const n = enemies.length, D = ER * 2;
  for (let a = 0; a < n; a++) {
    const A = enemies[a]; if (A.dying) continue;
    for (let b2 = a + 1; b2 < n; b2++) {
      const B = enemies[b2]; if (B.dying) continue;
      const dx = B.x - A.x; if (dx > D || dx < -D) continue;
      const dz = B.z - A.z; if (dz > D || dz < -D) continue;
      const dd = dx * dx + dz * dz;
      if (dd < D * D && dd > 1e-8) { const l = Math.sqrt(dd), p = (D - l) * 0.5 / l; A.x -= dx * p; A.z -= dz * p; B.x += dx * p; B.z += dz * p; }
      else if (dd <= 1e-8) { A.x += 0.01; }
    }
  }
  for (const e of enemies) {
    if (e.dying) continue;
    // 置いた物にめり込まない
    for (const it of posts) {
      const r = (it.type === 'light' ? 0.18 : 0.32) + ER;
      const dx = e.x - cx0(it), dz = e.z - cz0(it), dd = Math.hypot(dx, dz);
      if (dd < r && dd > 1e-6) { e.x += dx / dd * (r - dd); e.z += dz / dd * (r - dd); }
    }
    {
      const cx = Math.floor(e.x), cz = Math.floor(e.z);
      for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) {
        if (x < 0 || z < 0 || x >= N || z >= N || !solid[z * N + x]) continue;
        const px = Math.max(x, Math.min(e.x, x + 1)), pz = Math.max(z, Math.min(e.z, z + 1));
        let dx = e.x - px, dz = e.z - pz; const dd = Math.hypot(dx, dz);
        if (dd > 1e-6) { if (dd < ER) { e.x += dx / dd * (ER - dd); e.z += dz / dd * (ER - dd); } }
        else { // 積み木の中に入ってしまったら、いちばん近い面から出す
          const l = e.x - x, r = x + 1 - e.x, t = e.z - z, bt = z + 1 - e.z, m = Math.min(l, r, t, bt);
          if (m === l) e.x = x - ER; else if (m === r) e.x = x + 1 + ER; else if (m === t) e.z = z - ER; else e.z = z + 1 + ER;
        }
      }
    }
    e.x = Math.max(ER, Math.min(N - ER, e.x)); e.z = Math.max(Z0 + ER, Math.min(Z1 - ER, e.z));
    // 机のふち（湧き口と枕の前だけ開いている）
    if (e.z < ER) { if (e.x < g0 || e.x > g1) e.z = ER; else if (e.z < 0) e.x = Math.max(g0 + ER, Math.min(g1 - ER, e.x)); }
    if (e.z > N - ER) { if (Math.abs(e.x - PILLOW.x) > PILLOW.hw) e.z = N - ER; else if (e.z > N) e.x = Math.max(PILLOW.x - PILLOW.hw + ER, Math.min(PILLOW.x + PILLOW.hw - ER, e.x)); }
    if (e.z > N + 0.3) { e.gone = true; reached++; }
  }
  for (const c of candies) if (c.hp <= 0) { c.hp = 0; }
  for (const it of items) if (it.type === 'candy') refreshItemLook(it);
  enemies = enemies.filter((e) => !e.gone && e.dying < 0.25);
}

// ---------- 弓矢 ----------
function stepTowers(dt) {
  for (const t of items) {
    if (t.type !== 'tower' || !isActive(t)) continue;
    t.cool -= dt; if (t.cool > 0) continue;
    const tx = cx0(t), tz = cz0(t);
    let best = null, bz = -Infinity; const range = towerRange(t), dmg = towerDmg(t);
    for (const e of enemies) {
      if (e.dying || e.incoming >= e.hp - 1e-6) continue;
      if (Math.hypot(e.x - tx, e.z - tz) > range) continue;
      const score = e.z - Math.abs(e.x - PILLOW.x) * 0.3; // 枕に近いものから
      if (score > bz) { bz = score; best = e; }
    }
    if (best && arrows.length < 300) {
      best.incoming += dmg; t.cool = 1 / P.fire;
      arrows.push({ x: tx, y: 0.9 + t.high, z: tz, e: best, dmg });
    } else t.cool = 0;
  }
  for (const a of arrows) {
    const e = a.e;
    if (e.dying || e.gone) { a.done = true; continue; }
    const dx = e.x - a.x, dy = 0.15 - a.y, dz = e.z - a.z, l = Math.hypot(dx, dy, dz), s = 9 * dt;
    if (l <= s + 0.05) {
      a.done = true; e.hp -= a.dmg; e.incoming -= a.dmg;
      if (e.hp <= 1e-6) { e.dying = 0.001; killed++; }
    } else { a.x += dx / l * s; a.y += dy / l * s; a.z += dz / l * s; a.dx = dx; a.dy = dy; a.dz = dz; }
  }
  arrows = arrows.filter((a) => !a.done);
}

// ---------- 1コマ進める ----------
function step(dt) {
  clock += dt;
  if (toSpawn > 0) {
    spawnAcc += dt * P.rate;
    while (spawnAcc >= 1 && toSpawn > 0) { spawnAcc--; toSpawn--; spawnEnemy(); }
  }
  refreshCrowd(dt); stepEnemies(dt); stepTowers(dt);
  if (running && toSpawn === 0 && enemies.length === 0) {
    running = false; updateButtons();
    toast(`おわり：たおした ${killed} ／ 枕に届いた ${reached}`, 4000);
  }
}
function draw() {
  let n = 0, m = 0, mk = 0;
  for (const e of enemies) {
    const s = (e.dying ? Math.max(0, 1 - e.dying / 0.25) : 1) * KINDS[e.kind].size;
    const jump = e.startle > 0 ? Math.sin(Math.PI * Math.min(1, (0.5 - e.startle) / 0.3)) * 0.16 : 0;
    const hop = Math.abs(Math.sin(clock * 9 * e.sp + e.ph)) * 0.05 + Math.max(0, jump);
    const shake = e.lit && !e.dying ? Math.sin(clock * 45 + e.ph) * 0.012 : 0;
    if (!e.dying && (e.startle > 0 || e.lit)) { // びっくりマーク（黄）か、汗（水色）
      const big = e.startle > 0;
      dummy.position.set(e.x + (big ? 0 : 0.11 * s), ER * 2.1 * s + hop + (big ? 0.12 : Math.abs(Math.sin(clock * 6 + e.ph)) * 0.04), e.z);
      dummy.scale.set(big ? 1.1 : 0.7, big ? 2.6 : 1, big ? 1.1 : 0.7); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      markMesh.setColorAt(mk, big ? MARK_Y : MARK_B); markMesh.setMatrixAt(mk++, dummy.matrix);
    }
    dummy.position.set(e.x + shake, ER * 0.9 + hop, e.z); dummy.scale.set(s, s * 0.85, s); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    bodyMesh.setColorAt(n, e.lit ? tmpColor.copy(KIND_COLORS[e.kind]).lerp(LIT_COLOR, 0.25 + 0.4 * Math.min(1, e.lit * 1.5)) : KIND_COLORS[e.kind]); bodyMesh.setMatrixAt(n++, dummy.matrix);
    const l = Math.hypot(e.vx, e.vz) || 1, fx = e.vx / l * s, fz = e.vz / l * s;
    for (const side of [-1, 1]) {
      dummy.position.set(e.x + fx * ER * 0.85 - fz * side * 0.06, ER * (0.9 + 0.35 * KINDS[e.kind].size) + hop, e.z + fz * ER * 0.85 + fx * side * 0.06);
      dummy.scale.setScalar(s); dummy.updateMatrix(); eyeMesh.setMatrixAt(m++, dummy.matrix);
    }
  }
  markMesh.count = mk; markMesh.instanceMatrix.needsUpdate = true; if (markMesh.instanceColor) markMesh.instanceColor.needsUpdate = true;
  bodyMesh.count = n; eyeMesh.count = m; bodyMesh.instanceMatrix.needsUpdate = true; if (bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true; eyeMesh.instanceMatrix.needsUpdate = true;
  let k = 0;
  for (const a of arrows) {
    dummy.position.set(a.x, a.y, a.z); dummy.scale.setScalar(1);
    dummy.lookAt(a.x + (a.dx || 0), a.y + (a.dy || -1), a.z + (a.dz || 0)); dummy.updateMatrix();
    arrowMesh.setMatrixAt(k++, dummy.matrix);
  }
  arrowMesh.count = k; arrowMesh.instanceMatrix.needsUpdate = true;
  statsEl.textContent = `たおした ${killed}　枕に届いた ${reached}\nのこり ${enemies.filter((e) => !e.dying).length + toSpawn}` + (mode === 1 ? `　明かりでびっくり ${litCount}` : '') + (paused ? '\n⏸ 一時停止中（置くことはできます）' : '');
  renderer.render(scene, camera);
}
let last = performance.now();
function frame(now) {
  const real = Math.min(0.1, (now - last) / 1000); stepView(real);
  // 置き場所を選んでいる間は時間をゆっくりにする
  const aiming = !!pending || (!!tool && pointerDown) || (!!tool && !!hoverCell && inBoard(hoverCell) && now - lastAim < 1500);
  const slow = aiming && (enemies.length || toSpawn) && P.slow < 1;
  slowEl.hidden = !slow || paused;
  let dt = paused ? 0 : real * timeScale * (slow ? P.slow : 1); last = now;
  while (dt > 1e-5) { const h = Math.min(dt, 1 / 40); step(h); dt -= h; }
  draw(); requestAnimationFrame(frame);
}

// ---------- 画面合わせ ----------
// 視点：角度（つまみ）・90度回転・ズーム・移動。触らなくても盤面全体が収まるのが基本
const view = { yaw: 0, yawTo: 0, zoom: 1, panX: 0, panZ: 0 };
const fitPts = [];
for (const x of [-0.5, N + 0.5]) for (const z of [Z0 - 0.3, Z1 + 0.3]) for (const y of [0, 1]) fitPts.push(new THREE.Vector3(x, y, z));
const camCenter = new THREE.Vector3(N / 2, 0, (Z0 + Z1) / 2 + 0.1);
function fitCamera() {
  const st = document.getElementById('stage');
  const w = st.clientWidth, h = st.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  const t = P.tilt * Math.PI / 180, yaw = view.yaw + P.spin * Math.PI / 180, sy = Math.sin(yaw), cy = Math.cos(yaw);
  const dir = new THREE.Vector3(Math.sin(t) * sy, Math.cos(t), Math.sin(t) * cy);
  camera.up.set(-sy, 0, -cy); // 真上から見ても向きが決まるように
  let d = 8;
  for (; d < 90; d += 0.5) { // 全体が収まる距離を探す
    camera.position.copy(camCenter).addScaledVector(dir, d); camera.lookAt(camCenter);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    if (fitPts.every((p) => { const q = p.clone().project(camera); return Math.abs(q.x) < 0.98 && Math.abs(q.y) < 0.98; })) break;
  }
  view.zoom = Math.max(1, Math.min(4, view.zoom));
  const lim = view.zoom > 1.01 ? 1 : 0; // 全体表示のときは真ん中に固定
  view.panX = Math.max(-N / 2, Math.min(N / 2, view.panX)) * lim; view.panZ = Math.max(-N / 2 - 1, Math.min(N / 2 + 1, view.panZ)) * lim;
  const target = camCenter.clone(); target.x += view.panX; target.z += view.panZ;
  camera.position.copy(target).addScaledVector(dir, d / view.zoom); camera.lookAt(target);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}
function resetView() { view.yaw = view.yawTo = 0; view.zoom = 1; view.panX = view.panZ = 0; fitCamera(); }
function stepView(realDt) { // 回転はすっと動かす
  if (view.yaw === view.yawTo) return;
  const d = view.yawTo - view.yaw, s = realDt * 7;
  view.yaw = Math.abs(d) <= s ? view.yawTo : view.yaw + Math.sign(d) * s; fitCamera();
}
new ResizeObserver(fitCamera).observe(document.getElementById('stage'));

// ---------- さわる操作 ----------
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function cellFromEvent(ev) {
  const r = canvas.getBoundingClientRect();
  const v = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(v, camera);
  const p = new THREE.Vector3(); if (!ray.ray.intersectPlane(ground, p)) return null;
  return [Math.floor(p.x), Math.floor(p.z)];
}
let pointerDown = false, hoverCell = null;
let pending = null;   // スマホの仮置き：{ cell }。✓で確定するまで置かれない
let lastAim = 0;      // 最後に狙いを動かした時刻（置いている間は時間をゆっくりにする）
// 新しい通り道の下見（点々）
const pathDots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.09, 10), flat(0xffffff, 0.9), 400);
pathDots.count = 0; pathDots.frustumCulled = false; pathDots.renderOrder = 5; scene.add(pathDots);
let previewKey = '';
function previewPath(extraCells, extraLight) {
  const key = JSON.stringify([mode, propsOn, items.length, extraCells, extraLight, P.spawnW]);
  if (key === previewKey) return; previewKey = key;
  pathDots.count = 0;
  const b = blockedNodes(extraCells), cost = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i; let lit = lightAmt ? lightAmt[k] : 0;
    if (extraLight) lit = Math.max(lit, lightPow(extraLight) * (1 - Math.hypot(nodeX(i) - extraLight.x, nodeZ(j) - extraLight.z) / lightR(extraLight)));
    cost[k] = 1 + (baseNear ? baseNear[k] * 0.6 : 0) + lit * P.lightHate;
  }
  const d = dijkstra(b, cost), [g0, g1] = gate();
  let n = 0;
  for (const fx of [0.2, 0.5, 0.8]) { // 湧き口の左・中・右から、枕までたどる
    let i = Math.min(GW - 1, Math.max(0, Math.floor((g0 + (g1 - g0) * fx) * RES))), j = 1;
    if (d[j * GW + i] === Infinity) continue;
    for (let guard = 0; guard < 300 && d[j * GW + i] > 0 && n < 400; guard++) {
      let best = d[j * GW + i], bi = 0, bj = 0;
      for (const [di, dj] of NB) { if (!canStep(b, i, j, di, dj)) continue; const v = d[(j + dj) * GW + i + di]; if (v < best) { best = v; bi = di; bj = dj; } }
      if (!bi && !bj) break; i += bi; j += bj;
      if (guard % 2 === 0) { dummy.position.set(nodeX(i), 0.04, nodeZ(j)); dummy.rotation.set(-Math.PI / 2, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); pathDots.setMatrixAt(n++, dummy.matrix); }
    }
  }
  dummy.rotation.set(0, 0, 0);
  pathDots.count = n; pathDots.instanceMatrix.needsUpdate = true;
}
function hidePreview() { pathDots.count = 0; previewKey = ''; }
function showGhost(cell) {
  hoverCell = cell;
  for (const g of ghostCells) g.visible = false; ghostRing.visible = false;
  const show = !!tool && !!cell && cell[0] >= -1 && cell[1] >= -1 && cell[0] <= N && cell[1] <= N;
  grid.visible = show;
  for (const it of items) if (it.type === 'tower') it.ring.visible = show && tool === 'tower';
  if (!show) { hidePreview(); return; }
  lastAim = performance.now();
  if (tool === 'erase') {
    hidePreview();
    const it = occupantAt(cell[0], cell[1]);
    (it ? it.cells : [cell]).forEach(([x, z], i) => { const g = ghostCells[i]; g.visible = true; g.position.set(x + 0.5, 0.52 + (it ? it.high : 0), z + 0.5); g.material.color.set(it ? 0xff5a4a : 0x999999); });
    return;
  }
  const c = canPlace(tool, cell[0], cell[1]);
  c.cells.forEach(([x, z], i) => { const g = ghostCells[i]; g.visible = true; g.position.set(x + 0.5, (c.high || (propAt(x, z) ? 0.75 : 0)) + 0.03, z + 0.5); g.material.color.set(c.ok ? 0x5fb878 : 0xff5a4a); });
  const hi = { high: c.high };
  const R = tool === 'tower' ? towerRange(hi) : tool === 'light' ? lightR(hi) : tool === 'candy' ? P.candyR : 0;
  if (R) { ghostRing.visible = true; ghostRing.scale.setScalar(R); ghostRing.position.set(cell[0] + 0.5, 0.03, cell[1] + 0.5); }
  // 置いたら通り道がどう変わるかを点々で見せる（積み木と明かり）
  if (c.ok && SHAPES[tool]) previewPath(c.cells, null);
  else if (c.ok && tool === 'light') previewPath(null, { x: cell[0] + 0.5, z: cell[1] + 0.5, high: c.high });
  else hidePreview();
}
// ---- 仮置き（スマホ）：タップで仮に置き、動かして、✓で確定 ----
const confirmEl = document.getElementById('confirm');
const inBoard = (c) => c && c[0] >= 0 && c[1] >= 0 && c[0] < N && c[1] < N;
const clampCell = (c) => [Math.max(0, Math.min(N - 1, c[0])), Math.max(0, Math.min(N - 1, c[1]))];
const NUDGE = [[1, 0], [-1, 0], [0, 1], [0, -1]], ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
function setPending(cell) {
  pending = cell ? { cell } : null;
  confirmEl.hidden = !pending;
  showGhost(pending ? pending.cell : null);
  if (!pending) return;
  // 矢印ボタンは、いまの視点で盤のどの向きに動くかに合わせて描く
  const o = __tb.screenOf(cell[0] + 0.5, cell[1] + 0.5);
  confirmEl.querySelectorAll('[data-n]').forEach((b) => {
    const [dx, dz] = NUDGE[+b.dataset.n], q = __tb.screenOf(cell[0] + 0.5 + dx, cell[1] + 0.5 + dz);
    const a = Math.atan2(q.y - o.y, q.x - o.x); b.textContent = ARROWS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8]; b.dataset.ang = a;
  });
  [...confirmEl.querySelectorAll('[data-n]')].sort((a, b) => Math.cos(+a.dataset.ang) - Math.cos(+b.dataset.ang)).forEach((b, i) => { b.style.order = i + 1; });
  document.getElementById('cRot').hidden = !SHAPES[tool];
  const ok = tool === 'erase' ? !!occupantAt(cell[0], cell[1]) : canPlace(tool, cell[0], cell[1]).ok;
  document.getElementById('cOk').disabled = !ok;
}
function commit(cell) { // 確定。成功したら true
  if (!tool || !inBoard(cell)) return false;
  if (tool === 'erase') { const it = itemAt(cell[0], cell[1]); if (it && it.type === 'prop') { toast('机の物は動かせません'); return false; } if (!it) return false; removeItem(it); return true; }
  return place(tool, cell[0], cell[1]);
}
function cancelPlacing(dropTool) { setPending(null); if (dropTool) { tool = null; updateButtons(); } showGhost(null); }
confirmEl.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { if (!pending) return; const [dx, dz] = NUDGE[+b.dataset.n]; setPending(clampCell([pending.cell[0] + dx, pending.cell[1] + dz])); }; });
document.getElementById('cOk').onclick = () => { if (pending && commit(pending.cell)) setPending(null); else if (pending) setPending(pending.cell); };
document.getElementById('cNo').onclick = () => cancelPlacing(false);
document.getElementById('cRot').onclick = () => { rot = (rot + 1) % 4; if (pending) setPending(pending.cell); };
window.addEventListener('keydown', (ev) => {
  if (ev.target && /INPUT|TEXTAREA/.test(ev.target.tagName) && ev.target.type !== 'range') return;
  const k = ev.key.toLowerCase();
  if (k === 'escape') cancelPlacing(true);
  else if (k === 'q') view.yawTo -= Math.PI / 2;
  else if (k === 'e') view.yawTo += Math.PI / 2;
  else if (k === 'r') { rot = (rot + 1) % 4; if (pending) setPending(pending.cell); else showGhost(hoverCell); }
  else if (k === ' ') { ev.preventDefault(); document.getElementById('pause').click(); }
  else if (k === 'enter' && pending) document.getElementById('cOk').click();
});
function groundAt(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
  const p = new THREE.Vector3(); return ray.ray.intersectPlane(ground, p) ? p : null;
}
// 画面の(cx,cy)の下に、地面の点gが来るように視点をずらす（地面をつかんで動かす感じ）
function panSoThat(g, cx, cy) { const now = groundAt(cx, cy); if (!g || !now) return; view.panX += g.x - now.x; view.panZ += g.z - now.z; fitCamera(); }
function zoomAt(factor, cx, cy) { const g = groundAt(cx, cy); view.zoom *= factor; fitCamera(); panSoThat(g, cx, cy); }
const touches = new Map(); // 指やマウスの現在位置
let camDrag = null;         // 視点操作中（置く操作はしない）
const mid = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
let press = null; // 押し始めの位置（タップかドラッグかの見分け用）
const cellAt = (x, y) => { const g = groundAt(x, y); return g ? [Math.floor(g.x), Math.floor(g.z)] : null; };
canvas.addEventListener('pointerdown', (ev) => {
  canvas.setPointerCapture(ev.pointerId); touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  const mouse = ev.pointerType === 'mouse';
  if (mouse && ev.button !== 0) { // 右・中ボタン：ドラッグで移動、動かさず離せば取消
    pointerDown = false; camDrag = { g: groundAt(ev.clientX, ev.clientY), x: ev.clientX, y: ev.clientY, moved: false, right: ev.button === 2 }; ev.preventDefault(); return;
  }
  if (touches.size === 2) { // 指2本でズームと移動（仮置きはそのまま残す）
    pointerDown = false; press = null; const m = mid(); camDrag = { g: groundAt(m.x, m.y), d: m.d }; return;
  }
  if (camDrag) return;
  pointerDown = true; press = { x: ev.clientX, y: ev.clientY, drag: false, mouse };
  if (mouse) showGhost(cellFromEvent(ev));
  else if (tool) { const c = cellFromEvent(ev); if (inBoard(c)) setPending(c); }
});
canvas.addEventListener('pointermove', (ev) => {
  if (touches.has(ev.pointerId)) touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (camDrag) {
    if (touches.size >= 2) { const m = mid(); view.zoom *= m.d / camDrag.d; camDrag.d = m.d; fitCamera(); panSoThat(camDrag.g, m.x, m.y); }
    else if (touches.size === 1 && ev.pointerType === 'mouse') {
      if (Math.hypot(ev.clientX - camDrag.x, ev.clientY - camDrag.y) > 5) camDrag.moved = true;
      if (camDrag.moved) panSoThat(camDrag.g, ev.clientX, ev.clientY);
    }
    return;
  }
  if (ev.pointerType === 'mouse') { showGhost(cellFromEvent(ev)); return; }
  if (!pointerDown || !press || !tool) return;
  if (Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 10) press.drag = true;
  // 指でなぞっている間は、指に隠れないよう少し上のマスを指す
  if (press.drag) { const c = cellAt(ev.clientX, ev.clientY - 56); if (c) setPending(clampCell(c)); }
});
canvas.addEventListener('pointerup', (ev) => {
  touches.delete(ev.pointerId);
  if (camDrag) {
    if (touches.size === 0) { if (camDrag.right && !camDrag.moved) cancelPlacing(true); camDrag = null; }
    return;
  }
  if (!pointerDown) return; pointerDown = false;
  if (ev.pointerType === 'mouse') { // マウスは左クリックでそのまま確定
    const cell = cellFromEvent(ev); commit(cell); previewKey = ''; showGhost(cell);
  }
  press = null;
});
canvas.addEventListener('pointercancel', (ev) => { touches.delete(ev.pointerId); if (touches.size === 0) camDrag = null; pointerDown = false; press = null; });
canvas.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && !pointerDown) showGhost(null); });
canvas.addEventListener('wheel', (ev) => { ev.preventDefault(); zoomAt(Math.exp(-ev.deltaY * 0.0015), ev.clientX, ev.clientY); }, { passive: false });
document.getElementById('rotL').onclick = () => { view.yawTo -= Math.PI / 2; };
document.getElementById('rotR').onclick = () => { view.yawTo += Math.PI / 2; };
document.getElementById('zoomIn').onclick = () => { const r = canvas.getBoundingClientRect(); zoomAt(1.3, r.left + r.width / 2, r.top + r.height / 2); };
document.getElementById('zoomOut').onclick = () => { const r = canvas.getBoundingClientRect(); zoomAt(1 / 1.3, r.left + r.width / 2, r.top + r.height / 2); };
document.getElementById('viewReset').onclick = resetView;

// ---------- ボタン類 ----------
const slowEl = document.getElementById('slow');
const statsEl = document.getElementById('stats'), toastEl = document.getElementById('toast');
let toastTimer = 0;
let toast = function (msg, ms = 1800) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms); }
const toolsEl = document.getElementById('tools'), hintEl = document.getElementById('hint');
function updateButtons() {
  document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', +b.dataset.mode === mode));
  toolsEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  document.getElementById('start').textContent = running ? '■ やめる' : '▶ スタート';
  document.getElementById('pause').textContent = paused ? '▶ 再開' : '⏸ 一時停止';
  document.getElementById('pause').classList.toggle('on', paused);
  document.getElementById('speed').textContent = `速さ ×${timeScale}`;
  document.getElementById('props').textContent = propsOn ? '障害物あり' : '障害物なし';
  document.getElementById('props').classList.toggle('on', propsOn);
}
function setMode(m) {
  mode = m; hintEl.textContent = MODES[m].hint;
  toolsEl.innerHTML = '';
  for (const [id, label] of TOOLSETS[m]) {
    const b = document.createElement('button'); b.textContent = label; b.dataset.tool = id;
    b.onclick = () => { if (id === 'rot') { rot = (rot + 1) % 4; toast('積み木の向きを変えました'); } else tool = tool === id ? null : id; setPending(pending && tool ? pending.cell : null); updateButtons(); };
    toolsEl.appendChild(b);
  }
  if (tool && !TOOLSETS[m].some(([id]) => id === tool)) tool = 'tower';
  if (typeof setPending === 'function' && pending) setPending(null);
  for (const it of items) { if (it.type === 'candy') it.hp = P.candyHp; refreshItemLook(it); }
  rebuildFields(); updateButtons();
}
document.querySelectorAll('#modes button').forEach((b) => (b.onclick = () => setMode(+b.dataset.mode)));
document.getElementById('start').onclick = () => {
  paused = false;
  if (running) { running = false; toSpawn = 0; enemies = []; arrows = []; }
  else {
    running = true; killed = 0; reached = 0; litCount = 0; toSpawn = waveTotal = P.count; spawnAcc = 0; enemies = []; arrows = [];
    for (const it of items) if (it.type === 'candy') { it.hp = P.candyHp; refreshItemLook(it); }
  }
  updateButtons();
};
document.getElementById('props').onclick = () => {
  propsOn = !propsOn;
  if (propsOn) {
    // 机の物と重なる所に置いてあった物はどかし、道がふさがるなら積み木を新しい順に外す
    const props = items.filter((it) => it.type === 'prop');
    const hit = (it) => it.type !== 'prop' && !it.high && it.cells.some(([x, z]) => props.some((p) => p.cells.some(([px, pz]) => px === x && pz === z)));
    let moved = 0;
    for (const it of items.filter(hit)) { scene.remove(it.mesh); moved++; }
    items = items.filter((it) => !hit(it));
    const pm = mode; mode = 0;
    while (!pathStillOpen()) { const b = items.filter((it) => it.type === 'block').pop(); if (!b) break; scene.remove(b.mesh); items = items.filter((it) => it !== b); moved++; }
    mode = pm;
    if (moved) toast('机の物と重なる物をどかしました');
  }
  for (const it of items) refreshItemLook(it);
  rebuildFields(); updateButtons();
};
document.getElementById('pause').onclick = () => { paused = !paused; updateButtons(); };
document.getElementById('speed').onclick = () => { timeScale = timeScale % 3 + 1; updateButtons(); };
document.getElementById('clear').onclick = () => {
  const mine = items.filter((it) => it.mode === mode && it.type !== 'prop');
  const victims = mine.length ? mine : items.filter((it) => it.type === 'tower');
  if (!victims.length) return;
  for (const it of victims) scene.remove(it.mesh);
  items = items.filter((it) => !victims.includes(it)); rebuildFields();
  toast(mine.length ? `${MODES[mode].name}を片づけました（もう一度押すと弓矢も）` : '弓矢を片づけました', 2500);
};
function fixGate() { // 湧き口を狭めて道がふさがったら、積み木を新しい順に外す
  const pm = mode; mode = 0; let moved = 0;
  while (!pathStillOpen()) { const b = items.filter((it) => it.type === 'block').pop(); if (!b) break; scene.remove(b.mesh); items = items.filter((it) => it !== b); moved++; }
  mode = pm; if (moved) toast('道をふさぐ積み木をどかしました');
}
// ふちの見た目（低い縁／見えない）。どちらでも敵が通れる範囲は同じ
let rimShown = true;
try { rimShown = localStorage.getItem('toy-td-sandbox-rim') !== '0'; } catch (e) { /* 無視 */ }
const rimBtn = document.getElementById('rim');
function showRim() { rim.visible = rimShown; rimBtn.textContent = `ふちの見た目：${rimShown ? '低い縁' : '見えない'}（押して切り替え）`; }
rimBtn.onclick = () => { rimShown = !rimShown; try { localStorage.setItem('toy-td-sandbox-rim', rimShown ? '1' : '0'); } catch (e) { /* 無視 */ } showRim(); };
showRim();
const slidersEl = document.getElementById('sliders');
function buildSliders() {
  slidersEl.innerHTML = '';
  for (const [key, label, min, max, stepv] of SLIDERS) {
    const row = document.createElement('label'); row.className = 'slider';
    const name = document.createElement('span'); name.textContent = label;
    const inp = document.createElement('input'); Object.assign(inp, { type: 'range', min, max, step: stepv, value: P[key] });
    const out = document.createElement('output'); out.textContent = P[key];
    inp.oninput = () => {
      P[key] = +inp.value; out.textContent = P[key]; saveTune();
      if (key === 'size') return; // 離したときに読み込み直す
      if (key === 'candyHp') for (const it of items) if (it.type === 'candy' && !running) it.hp = P.candyHp;
      for (const it of items) refreshItemLook(it);
      if (key === 'tilt' || key === 'spin') fitCamera();
      if (key === 'spawnW') { fixGate(); buildRim(); }
      if (['lightR', 'lightHate', 'spread', 'crowd', 'spawnW', 'highLightR', 'highHate'].includes(key)) rebuildFields();
    };
    if (key === 'size') inp.onchange = () => { if (P.size !== N) location.reload(); };
    row.append(name, inp, out); slidersEl.appendChild(row);
  }
}
document.getElementById('reset').onclick = () => { for (const s of SLIDERS) P[s[0]] = s[5]; saveTune(); if (P.size !== N) { location.reload(); return; } buildSliders(); fixGate(); buildRim(); fitCamera(); for (const it of items) refreshItemLook(it); rebuildFields(); };

// ---------- はじめの並び（すぐ見比べられるように少し置いておく） ----------
function preset() {
  const put = (t, x, z, r = 0, m = 0) => { const pm = mode, pr = rot; mode = m; rot = r; place(t, x, z); mode = pm; rot = pr; };
  const box = (x0, z0, w, d) => { const c = []; for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) c.push([x, z]); return c; };
  const g = (v) => Math.round(v * (N - 1) / 7); // 8マスのときの配置を、広さに合わせて引きのばす
  const props = [['book', box(g(1), g(1), 2, 2)], ['mug', box(g(6), g(1), 1, 1)], ['case', box(g(4), g(3), 3, 1)], ['eraser', box(g(1), g(5), 1, 1)], ['note', box(g(5) - 1, g(5), 2, 2)]];
  if (N >= 10) props.push(['eraser', box(N - 2, N - 5, 1, 1)], ['case', box(1, N - 2, 3, 1)], ['mug', box(g(2), g(4), 1, 1)]);
  for (const [kind, cells] of props) {
    const it = { type: 'prop', kind, mode: null, cells }; items.push(it); buildMesh(it);
  }
  rebuildFields();
  const quiet = toast; toast = () => {}; // はじめの並びでは「置けません」を出さない
  put('tower', g(3), g(3)); put('tower', g(1) + 1, g(1) + 1); put('tower', g(5), g(5)); put('tower', N - 3, N - 2);
  put('b2', g(3), g(1), 0, 0); put('bL', g(3), g(4), 0, 0); put('b3', N - 3, N - 3, 0, 0);
  put('light', g(3) - 1, g(2), 0, 1); put('light', g(5) + 1, g(4), 0, 1); put('light', N - 2, N - 2, 0, 1);
  put('candy', g(4), g(5), 0, 2); put('candy', 0, g(4), 0, 2);
  toast = quiet;
}
buildSliders(); buildRim(); preset(); setMode(0); fitCamera(); requestAnimationFrame(frame);
window.__tb = { P, dots: () => pathDots.count, tool: () => tool, pending: () => pending && pending.cell, get items() { return items; }, get enemies() { return enemies; }, view, screenOf(x, z) { const q = new THREE.Vector3(x, 0, z).project(camera), r = canvas.getBoundingClientRect(); return { x: r.left + (q.x + 1) / 2 * r.width, y: r.top + (1 - q.y) / 2 * r.height }; }, get stats() { return { killed, reached, running, toSpawn }; }, place, setMode };
