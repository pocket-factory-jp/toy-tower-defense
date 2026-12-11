// 世界観の見本：机の上の盤面・まわりの子ども部屋・オーラの縁。
// 遊びの中身（js/main.js のおためし箱）とは別ページ。見た目だけを確かめる。
import * as THREE from './vendor/three-gltf.min.js';
import { GLTFLoader } from './vendor/three-gltf.min.js';

const q = new URLSearchParams(location.search);
const DH = 15;        // 机の半分の広さ（マス）
const FLOOR_Y = -9;   // 床の高さ（机の天板が 0）
const TILT = 52, SPIN = 45, FOV = 32; // おためし箱と同じ視点

// ---------- 雰囲気の案 ----------
const MOODS = {
  A: {
    label: 'A 常夜灯', hint: 'あたたかい常夜灯。きのこランプと電気スタンドのオレンジ色が盤面を照らし、まわりは茶色い影に沈みます。',
    bg: 0x140d0b, hemi: [0xffd2a0, 0x38221a, 0.5], key: [0xffb468, 2.3, [-10, 9, -10]], fill: [0x6f86d8, 0.35],
    lamp: [0xffb060, 160], shroom: [0xff8a4a, 40], strings: 0xffc070, wall: 0xe2c19c, floor: 0x8a5a38, desk: 0xc9955f,
    dim: 0.4, tint: [1.0, 0.8, 0.68], aura: 0xffc24a, aura2: 0xff9a3c, sky: 0x1c2a5c, moon: 0xfff3c4, exposure: 1.15,
  },
  B: {
    label: 'B 月明かり', hint: '月明かりの青。窓からの月の光が机に落ち、まわりは深い青の影。静かで少しふしぎな夜です。',
    bg: 0x070b1c, hemi: [0x9db4ff, 0x141c38, 0.75], key: [0xbfd2ff, 2.6, [-3, 16, -20]], fill: [0x6f86d8, 0.2],
    lamp: [0xffb060, 0], shroom: [0xffa060, 14], strings: 0x9fc8ff, wall: 0xbfcbe6, floor: 0x6a5a66, desk: 0xb9977a,
    dim: 0.5, tint: [0.66, 0.8, 1.18], aura: 0xbfeaff, aura2: 0x8fb8ff, sky: 0x24408c, moon: 0xffffff, exposure: 1.1,
  },
  C: {
    label: 'C 夢の魔法', hint: '夢の魔法。紫の夜に、ピンク・ラベンダー・ミント色にゆらぐオーラ。いちばんファンタジー寄りです。',
    bg: 0x100a22, hemi: [0xc8a6ff, 0x24163c, 0.8], key: [0xe2c2ff, 2.0, [-8, 16, -14]], fill: [0xff9ad0, 0.3],
    lamp: [0xffb060, 0], shroom: [0xff7ac0, 36], strings: 0xffa6e0, wall: 0xd6bfe8, floor: 0x70507a, desk: 0xc79a8a,
    dim: 0.52, tint: [0.92, 0.72, 1.18], aura: 0xff9ad8, aura2: 0x8ff0d0, sky: 0x3a2a7c, moon: 0xfff0fa, exposure: 1.12,
  },
};
let mood = MOODS[q.get('mood')] ? q.get('mood') : 'A';
const SIZES = [10, 14, 18];
let size = SIZES.includes(+q.get('size')) ? +q.get('size') : 10;

// ---------- three.js の準備 ----------
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color();
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 400);

const hemi = new THREE.HemisphereLight();
const key = new THREE.DirectionalLight();
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 80 });
key.shadow.bias = -0.0008; key.shadow.normalBias = 0.04;
const fill = new THREE.DirectionalLight();
fill.position.set(12, 14, 16);
const lampLight = new THREE.PointLight(0xffffff, 0, 40, 1.6);
const shroomLight = new THREE.PointLight(0xffffff, 0, 16, 1.8);
scene.add(hemi, key, key.target, fill, lampLight, shroomLight);

// ---------- 盤面の内と外を描き分ける（全部の素材に同じ処理を足す） ----------
// 盤面の外＝まだ開いていない所は暗く沈め、縁にはオーラの光を足す。広さが変わっても数字を変えるだけ。
const U = {
  uHalf: { value: size / 2 }, uDim: { value: 0.4 }, uTint: { value: new THREE.Color() },
  uAura: { value: new THREE.Color() }, uAura2: { value: new THREE.Color() }, uTime: { value: 0 },
  uGrid: { value: 0 }, uAuraOn: { value: 1 },
};
const SD_GLSL = `
uniform float uHalf, uDim, uTime, uGrid, uAuraOn; uniform vec3 uTint, uAura, uAura2;
float boardSd(vec2 p){ float r=0.7; vec2 d=abs(p)-vec2(uHalf)+r; return length(max(d,0.0))+min(max(d.x,d.y),0.0)-r; }
vec3 auraCol(vec2 p){ return mix(uAura,uAura2,0.5+0.5*sin((p.x-p.y)*0.45+uTime*0.5)); }
`;
function patch(m) {
  if (!m.isMeshStandardMaterial || m.userData.patched) return m;
  m.userData.patched = true;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWp=(modelMatrix*vec4(transformed,1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;' + SD_GLSL)
      .replace('#include <opaque_fragment>', `
      { float sd=boardSd(vWp.xz); float k=smoothstep(-0.3,1.8,sd);
        vec3 lit=outgoingLight-totalEmissiveRadiance; float l=dot(lit,vec3(0.3,0.6,0.1));
        vec3 dimmed=mix(vec3(l),lit,0.65)*uTint*uDim;
        lit=mix(lit,dimmed,k);
        if(uGrid>0.0 && sd<0.0 && abs(vWp.y)<0.02){ vec2 g=abs(fract(vWp.xz+0.5)-0.5); float ln=1.0-smoothstep(0.0,0.035,min(g.x,g.y)); lit=mix(lit,lit*1.7+0.04,ln*0.5*uGrid); }
        float g=exp(-abs(sd)*(sd<0.0?1.5:2.6))*exp(-max(vWp.y,0.0)*1.1)*step(-0.5,vWp.y);
        lit+=auraCol(vWp.xz)*g*(0.26+0.06*sin(uTime*1.4+(vWp.x+vWp.z)*1.3))*uAuraOn;
        outgoingLight=lit+totalEmissiveRadiance; }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'board';
  return m;
}
const std = (c, o = {}) => patch(new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o }));

// ---------- 木目（板張り）の模様 ----------
function plankTexture(seed, cells, plankW) {
  const S = 1024, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'); let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const px = S / cells, rows = Math.round(cells / plankW);
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * 6 * px;
    while (x < S) {
      const len = (5 + rnd() * 5) * px, v = 238 + Math.floor(rnd() * 17);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, r * plankW * px, len, plankW * px);
      g.fillStyle = 'rgba(60,40,30,0.22)'; g.fillRect(x, r * plankW * px, 2, plankW * px);
      x += len;
    }
    g.fillStyle = 'rgba(60,40,30,0.25)'; g.fillRect(0, r * plankW * px, S, 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

// ---------- 部屋の骨組み（広さに合わせて作れるよう、箱はここで作る） ----------
const room = new THREE.Group(); scene.add(room);
const add = (mesh, cast = true, recv = true) => { mesh.castShadow = cast; mesh.receiveShadow = recv; room.add(mesh); return mesh; };
const boxAt = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return add(b); };

const deskTex = plankTexture(11, 8, 2); deskTex.repeat.set(2 * DH / 8, 2 * DH / 8);
const deskTop = std(0xffffff, { map: deskTex, roughness: 0.7 });
const deskSide = std(0xffffff);
boxAt(2 * DH, 0.9, 2 * DH, 0, -0.45, 0, [deskSide, deskSide, deskTop, deskSide, deskSide, deskSide]).castShadow = false;
boxAt(2 * DH - 1.5, 2.6, 2 * DH - 1.5, 0, -2.2, 0, deskSide);
for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) boxAt(1.4, -FLOOR_Y, 1.4, x * (DH - 1), FLOOR_Y / 2, z * (DH - 1), deskSide);
for (const i of [-1, 1]) { // 引き出しの取っ手
  boxAt(3, 0.35, 0.3, i * 7, -2.2, DH - 0.6, std(0xd8d4cc, { roughness: 0.4 }));
  boxAt(0.3, 0.35, 3, DH - 0.6, -2.2, i * 7, std(0xd8d4cc, { roughness: 0.4 }));
}
const floorTex = plankTexture(5, 8, 1); floorTex.repeat.set(10, 10);
const floorMat = std(0xffffff, { map: floorTex, roughness: 0.9 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), floorMat);
floor.rotation.x = -Math.PI / 2; floor.position.set(40, FLOOR_Y, 40); add(floor, false);
const wallMat = std(0xffffff, { roughness: 0.95 }), trimMat = std(0xf3ead7);
const WALL_H = 34, WL = 120;
boxAt(WL, WALL_H, 1, WL / 2 - DH - 1, FLOOR_Y + WALL_H / 2, -DH - 0.5, wallMat).castShadow = false;
boxAt(1, WALL_H, WL, -DH - 0.5, FLOOR_Y + WALL_H / 2, WL / 2 - DH - 1, wallMat).castShadow = false;
boxAt(WL, 1.2, 0.3, WL / 2 - DH, FLOOR_Y + 0.6, -DH + 0.15, trimMat);
boxAt(0.3, 1.2, WL, -DH + 0.15, FLOOR_Y + 0.6, WL / 2 - DH, trimMat);

// ---------- ほんのり光る丸（月やランプのにじみ） ----------
const haloTex = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(cv);
})();
function halo(x, y, z, r, parent = room) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.position.set(x, y, z); s.scale.setScalar(r); parent.add(s); return s;
}
const halos = { moon: halo(-0.1, 10.1, -DH + 0.6, 7), lamp: null, shroom: null, strings: [] };

// 壁の豆電球
const stringMat = new THREE.MeshBasicMaterial();
for (let i = 0; i <= 26; i++) {
  const t = i / 26, z = -13 + t * 25, y = 14.5 - Math.sin(((t * 3) % 1) * Math.PI) * 1.3;
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 5), stringMat); b.position.set(-DH + 0.25, y, z); room.add(b);
  const h = halo(-DH + 0.4, y, z, 1.3); halos.strings.push(h);
}

// ---------- オーラの縁（ふわっと立つ光のカーテン＋のぼる光の粒） ----------
const auraGroup = new THREE.Group(); scene.add(auraGroup);
const curtainMat = new THREE.ShaderMaterial({
  uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec2 vUv; varying vec3 vWp; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.0); vWp=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `varying vec2 vUv; varying vec3 vWp; ${SD_GLSL}
    float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
    float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
      return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
    void main(){ float v=vUv.y; float n=noise(vec2(vUv.x*0.9, v*1.6-uTime*0.35))*0.65+noise(vec2(vUv.x*2.3+uTime*0.1, v*3.0-uTime*0.6))*0.35;
      float top=0.45+0.55*n; float a=pow(max(0.0,1.0-v/top),2.0)*(0.3+0.5*n);
      gl_FragColor=vec4(auraCol(vWp.xz)*a*0.5,1.0); }`,
});
let curtain = null;
function buildCurtain(half) {
  const r = 0.7, H = 2.1, pts = [];
  const corners = [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]];
  for (const [sx, sz, qd] of corners) for (let i = 0; i <= 6; i++) {
    const a = (qd + i / 6) * Math.PI / 2; pts.push([sx * (half - r) + Math.cos(a) * r, sz * (half - r) + Math.sin(a) * r]);
  }
  pts.push(pts[0]);
  const pos = [], uv = [], idx = []; let len = 0;
  pts.forEach((p, i) => {
    if (i) len += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    pos.push(p[0], 0.01, p[1], p[0], H, p[1]); uv.push(len, 0, len, 1);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  if (curtain) { curtain.geometry.dispose(); curtain.geometry = g; } else { curtain = new THREE.Mesh(g, curtainMat); curtain.renderOrder = 5; auraGroup.add(curtain); }
}
const NP = 90, pA = new Float32Array(NP * 3);
for (let i = 0; i < NP; i++) { pA[i * 3] = Math.random(); pA[i * 3 + 1] = Math.random(); pA[i * 3 + 2] = 0.5 + Math.random(); }
const pg = new THREE.BufferGeometry();
pg.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(NP * 3), 3));
pg.setAttribute('seed', new THREE.Float32BufferAttribute(pA, 3));
const motes = new THREE.Points(pg, new THREE.ShaderMaterial({
  uniforms: { ...U, uPx: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec3 seed; uniform float uPx; varying float vA; varying vec2 vP; ${SD_GLSL}
    void main(){ float s=seed.x*4.0; float e=floor(s), f=fract(s)*2.0-1.0; float h=uHalf;
      vec2 p = e<1.0?vec2(f*h,h): e<2.0?vec2(-h,f*h): e<3.0?vec2(f*h,-h): vec2(h,f*h);
      float life=fract(seed.y+uTime*0.09*seed.z); float y=life*3.2;
      p+=vec2(sin(uTime*0.7+seed.y*40.0),cos(uTime*0.6+seed.x*40.0))*0.25*life;
      vA=sin(life*3.14159)*0.9; vP=p; vec4 mv=viewMatrix*vec4(p.x,y,p.y,1.0);
      gl_Position=projectionMatrix*mv; gl_PointSize=uPx*(0.07+0.05*seed.z)/-mv.z; }`,
  fragmentShader: `varying float vA; varying vec2 vP; ${SD_GLSL}
    void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(auraCol(vP)*a*a*vA*0.9,1.0); }`,
}));
motes.frustumCulled = false; motes.renderOrder = 6; auraGroup.add(motes);

// ---------- 小物を並べる ----------
const props = {}, named = {};
const boardThings = new THREE.Group(); scene.add(boardThings);
let pillow = null;
function put(name, x, z, ry = 0, o = {}) {
  const src = props[name]; if (!src) { console.warn('no prop', name); return null; }
  const m = src.clone(); m.position.set(x, o.y || 0, z); m.rotation.y = ry; if (o.s) m.scale.setScalar(o.s);
  (o.parent || room).add(m); return m;
}
const loader = new GLTFLoader();
const load = (url) => new Promise((ok, ng) => loader.load(url, ok, undefined, ng));
Promise.all([load('assets/room.glb'), load('assets/archer_tower.glb')]).then(([roomGlb, towerGlb]) => {
  const prep = (root) => root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const n = o.material.name;
    if (o.material.emissiveIntensity > 0 && o.material.emissive.getHex() !== 0) { o.castShadow = false; named[n] = o.material; }
    if (n === 'wood' || n === 'curtain' || n === 'blanket') named[n] = o.material;
    patch(o.material);
  });
  prep(roomGlb.scene); prep(towerGlb.scene);
  for (const c of [...roomGlb.scene.children]) { c.position.set(0, 0, 0); props[c.name] = c; }
  const tower = towerGlb.scene; tower.scale.setScalar(0.37); props.tower = tower;

  // 盤面の上（広さ10のときから見えている物）
  const B = { parent: boardThings };
  put('book_red', -2.5, -1.5, 0.2, B); put('notebook', 2.6, 1.2, -0.35, B); put('mug', -1.5, 3.2, 0.8, B);
  put('pencil_case', 1.5, -3.5, 1.25, B); put('crayons', 3.4, 3.6, 0, B); put('eraser', -3.9, 0.9, 0.5, B);
  for (const [x, z] of [[-0.5, 0.5], [2.5, -1.5], [-3.5, -3.5], [0.5, 3.5]]) put('tower', x, z, 0, B);
  put('tower', -2.5, -1.5, 0, { ...B, y: 0.42 }); // 本の上＝高台
  pillow = put('pillow', 0, 0, 0, B);
  // これから開く所（広さ14・18で盤面に入ってくる）
  put('book_blue', -6, -2.5, -0.25); put('ruler', 5.9, -5.2, 0.7); put('book_stack', 6.2, 2.6, 0.3);
  put('toy_car', -5.4, 5.8, 0.9); put('alarm_clock', 2.6, -6.3, 0.2); put('book_green', -2.8, 8, 1.3);
  put('globe', -7.6, -7.4, 0.6); put('robot', 8, -2.2, -0.9); put('drum', -8, 2.4, 0); put('ring_stacker', 2.4, 8, 0);
  put('ball', 8.2, 7.2, 0.4); put('eraser', 7, -8, 1.0); put('crayons', -7.5, 7.6, 2.0); put('mug', 6.3, 6.2, 2.5);
  // 机のはし・壁ぎわ（ずっと盤面の外）
  const lamp = put('desk_lamp', -11.2, -11.2, -Math.PI / 4, { s: 1.5 });
  put('book_row', 5, -13.6, 0); put('teddy', -12.6, -3.5, Math.PI / 2, { s: 1.3 }); put('pencil_cup', -7.5, -13.2, 0.4);
  put('rocket', 11.5, -12.6, 0.5, { s: 1.2 }); const shroom = put('mushroom_light', -12.4, 6.5, 0, { s: 1.4 });
  put('book_stack', 12.5, -4, 1.2); put('ball', -12.8, 11.5, 0, { s: 0.8 }); put('toy_car', 12.6, 4.5, 2.4);
  put('drum', 11.5, 11.8, 0); put('book_blue', 3, 12.6, 0.4); put('notebook', -5, 12.4, -0.3); put('pencil_case', 12.8, -9, 0.1);
  // 壁
  put('window', -2, -DH, 0, { y: 3.5 });
  put('poster_hills', 10.5, -DH, 0, { y: 7 });
  put('shelf', -DH, 3, Math.PI / 2, { y: 6.5 });
  put('rocket', -DH + 1, 0.4, 0.6, { y: 6.8, s: 0.8 }); put('ball', -DH + 1, 2.6, 0, { y: 6.8, s: 0.7 });
  put('robot', -DH + 0.9, 4.6, Math.PI / 2, { y: 6.8, s: 0.8 }); put('ring_stacker', -DH + 1, 6.6, 0, { y: 6.8, s: 0.8 });
  put('poster_space', -DH, -8.5, Math.PI / 2, { y: 6.5 });
  for (const [z, y, s] of [[-3, 16.5, 1], [0.5, 18, 0.7], [4, 16.8, 0.9], [8.5, 17.6, 0.6], [-10, 17.5, 0.8], [11, 15.2, 0.7], [-6.5, 19.5, 0.5]])
    put('star', -DH, z, Math.PI / 2, { y, s }).rotation.x = (z * 7) % 1;
  // 床
  put('rug', 20, 20, 0, { y: FLOOR_Y }); put('toy_chest', -DH + 3.2, 30, Math.PI / 2, { y: FLOOR_Y });
  put('bed', 32, -DH + 6.6, -Math.PI / 2, { y: FLOOR_Y });
  put('teddy', 24, 14, 0.8, { y: FLOOR_Y + 0.1, s: 1.6 }); put('ball', 14, 27, 0, { y: FLOOR_Y, s: 1.6 }); put('rocket', 27, 22, 0.3, { y: FLOOR_Y + 0.1, s: 1.5 });
  // ベッドで眠る子（仮の形）
  const skin = std(0xf2c7a2), hair = std(0x5a3a28), blanket = named.blanket || std(0x5b8fd6);
  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1), skin); head.position.set(40, FLOOR_Y + 5.9, -DH + 6.6); add(head);
  const hr = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 1), hair); hr.position.set(40.5, FLOOR_Y + 6.1, -DH + 6.6); add(hr);
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), blanket); body.scale.set(6.5, 1.5, 3.2); body.position.set(32.5, FLOOR_Y + 5.2, -DH + 6.6); add(body);

  // 明かりの位置
  const bulb = new THREE.Vector3(...(props.desk_lamp.userData.bulb ? [props.desk_lamp.userData.bulb[0], props.desk_lamp.userData.bulb[2], -props.desk_lamp.userData.bulb[1]] : [1.5, 2.8, 0]));
  lamp.updateMatrixWorld(); lamp.localToWorld(bulb); lampLight.position.copy(bulb).add(new THREE.Vector3(0.4, -0.6, 0.4));
  halos.lamp = halo(bulb.x, bulb.y, bulb.z, 5);
  shroomLight.position.set(shroom.position.x + 0.3, 2.6, shroom.position.z); halos.shroom = halo(shroom.position.x, 1.6, shroom.position.z, 5.5);
  applyMood(); layoutBoard(); document.body.dataset.ready = '1';
}).catch((e) => { document.getElementById('hint').textContent = '素材の読み込みに失敗しました：' + e; });

// ---------- 雰囲気の切り替え ----------
function applyMood() {
  const M = MOODS[mood];
  scene.background.set(M.bg); renderer.toneMappingExposure = M.exposure;
  hemi.color.set(M.hemi[0]); hemi.groundColor.set(M.hemi[1]); hemi.intensity = M.hemi[2];
  key.color.set(M.key[0]); key.intensity = M.key[1]; key.position.set(...M.key[2]);
  fill.color.set(M.fill[0]); fill.intensity = M.fill[1];
  lampLight.color.set(M.lamp[0]); lampLight.intensity = M.lamp[1];
  shroomLight.color.set(M.shroom[0]); shroomLight.intensity = M.shroom[1];
  wallMat.color.set(M.wall); floorMat.color.set(M.floor); deskTop.color.set(M.desk); deskSide.color.set(M.desk).multiplyScalar(0.8);
  U.uDim.value = M.dim; U.uTint.value.setRGB(...M.tint); U.uAura.value.set(M.aura); U.uAura2.value.set(M.aura2);
  stringMat.color.set(M.strings); halos.strings.forEach((h) => h.material.color.set(M.strings).multiplyScalar(0.5));
  halos.moon.material.color.set(M.moon).multiplyScalar(0.55);
  const em = (n, c, i = 1) => { if (named[n]) { named[n].emissive.set(c); named[n].color.set(c); named[n].emissiveIntensity = i; } };
  em('sky', M.sky, 0.8); em('moon', M.moon, 1.6); em('moon_shade', new THREE.Color(M.moon).multiplyScalar(0.85), 1.4);
  em('hill', new THREE.Color(M.sky).multiplyScalar(0.45), 0.8);
  em('bulb', M.lamp[1] ? 0xffe2a0 : 0x55504a, M.lamp[1] ? 2 : 0.3);
  em('nightlight', M.shroom[0], 1.6); em('star', mood === 'A' ? 0xfff6b8 : 0xd8ffc8, mood === 'A' ? 0.5 : 1.3);
  if (halos.lamp) halos.lamp.material.color.set(M.lamp[0]).multiplyScalar(M.lamp[1] ? 0.8 : 0);
  if (halos.shroom) halos.shroom.material.color.set(M.shroom[0]).multiplyScalar(0.6);
  document.getElementById('hint').textContent = M.hint;
  for (const b of document.querySelectorAll('#moods button')) b.classList.toggle('on', b.dataset.k === mood);
}

// ---------- 広さ・視点 ----------
let half = size / 2, yaw = 0, yawTo = 0;
function layoutBoard() { if (pillow) pillow.position.set(0.5, 0, half - 0.9); }
function fitCamera() {
  const st = document.getElementById('stage'), w = st.clientWidth, h = st.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  motes.material.uniforms.uPx.value = h * renderer.getPixelRatio() / Math.tan(FOV * Math.PI / 360);
  const t = TILT * Math.PI / 180, a = yaw + SPIN * Math.PI / 180;
  const dir = new THREE.Vector3(Math.sin(t) * Math.sin(a), Math.cos(t), Math.sin(t) * Math.cos(a));
  const pts = []; for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [0, 3]) pts.push(new THREE.Vector3(x * (half + 3.2), y, z * (half + 3.2)));
  const c = new THREE.Vector3(0, 0, 0); let lo = 8, hi = 200;
  const fits = (d) => { camera.position.copy(c).addScaledVector(dir, d); camera.lookAt(c); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    return pts.every((p) => { const s = p.clone().project(camera); return Math.abs(s.x) < 0.94 && Math.abs(s.y) < 0.9; }); };
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
  fits(hi);
}
new ResizeObserver(fitCamera).observe(document.getElementById('stage'));

// ---------- ボタン ----------
const moodsEl = document.getElementById('moods'), sizesEl = document.getElementById('sizes');
for (const k of Object.keys(MOODS)) { const b = document.createElement('button'); b.textContent = MOODS[k].label; b.dataset.k = k; b.onclick = () => { mood = k; applyMood(); }; moodsEl.append(b); }
for (const n of SIZES) { const b = document.createElement('button'); b.textContent = `${n}×${n}`; b.dataset.n = n; b.onclick = () => { size = n; markSize(); }; sizesEl.append(b); }
const markSize = () => { for (const b of sizesEl.querySelectorAll('button')) b.classList.toggle('on', +b.dataset.n === size); };
const toggle = (id, fn) => { const b = document.getElementById(id); b.onclick = () => { fn(b.classList.toggle('on')); }; };
toggle('grid', (on) => { U.uGrid.value = on ? 1 : 0; });
toggle('aura', (on) => { U.uAuraOn.value = on ? 1 : 0; auraGroup.visible = on; });
toggle('things', (on) => { boardThings.visible = on; });
document.getElementById('rotL').onclick = () => { yawTo -= Math.PI / 2; };
document.getElementById('rotR').onclick = () => { yawTo += Math.PI / 2; };
if (q.get('grid')) document.getElementById('grid').click();
if (q.get('rot')) { yaw = yawTo = +q.get('rot') * Math.PI / 2; }
markSize(); applyMood(); buildCurtain(half); fitCamera();

// ---------- 毎フレーム ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  U.uTime.value += dt;
  let moved = false;
  if (Math.abs(half - size / 2) > 0.001) { half += (size / 2 - half) * Math.min(1, dt * 3.5); if (Math.abs(half - size / 2) < 0.01) half = size / 2; U.uHalf.value = half; buildCurtain(half); layoutBoard(); moved = true; }
  if (yaw !== yawTo) { const d = yawTo - yaw, s = dt * 6; yaw = Math.abs(d) <= s ? yawTo : yaw + Math.sign(d) * s; moved = true; }
  if (moved) fitCamera();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
