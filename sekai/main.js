// 世界観の見本 v2：夜の子ども部屋。ベッド横の床が盤面、月明かり、オーラの縁、広げる場所を選ぶ画面。
// 遊びの中身（js/main.js のおためし箱）とは別ページ。見た目だけを確かめる。
import * as THREE from './vendor/three-gltf.min.js';
import { GLTFLoader } from './vendor/three-gltf.min.js';

const q = new URLSearchParams(location.search);
const W = 15;                         // 部屋の半分の広さ（マス）
const WALL_H = 16;
const F = 0.55;                       // 家具の縮尺。おもちゃ（1マス大）が主役に見えるよう、家具は小さめに置く
const TILT = 52, SPIN = 45, FOV = 32; // おためし箱と同じ視点
const START = { x0: -6, z0: -8, x1: 4, z1: 2 };   // 最初の盤面 10×10。奥の辺（z0）はベッドの前で固定
const LIMIT = { x0: -10, x1: 8, z1: 10 };          // 18×18 まで広がる
const STEP = 4;
// 月と窓の光の向きの案（?tsuki=a|b|c）。a＝月は窓の奥側にあり、光は手前（画面の左下）へ流れる
const TSUKI = { a: { z: 0.5, dir: [1, -2.3, 0.9], flip: false }, b: { z: 3, dir: [1, -2.3, -0.3], flip: true }, c: { z: -1, dir: [1, -1.5, 1.3], flip: false },
  d: { z: 0.5, dir: [1, -2.3, 0.9], flip: false, noMoon: true } }[['a', 'b', 'c', 'd'].includes(q.get('tsuki')) ? q.get('tsuki') : 'a'];
const WIN = { z: TSUKI.z, y: 3.9, s: 0.85 };               // 左の壁の窓
const MOON_DIR = new THREE.Vector3(1, -1.3, 0.25 * Math.sign(TSUKI.dir[2])).normalize(); // 月の光が進む向き（影の向き）
// 窓の形の光は急な角度で落として、壁ぎわ＝盤面がいちばん広がっても届かない所に置く（盤面の縁を見やすく）
const PATCH_DIR = new THREE.Vector3(...TSUKI.dir).normalize();

// ---------- 暗さの案 ----------
const MOODS = {
  soft: { label: 'やさしい夜', hint: '明るめの月夜。まわりの部屋もよく見えます。', bg: 0x0b1230, hemi: [0xa6baff, 0x2a3360, 1.5], key: [0xc4d4ff, 1.5],
    moon: [0.75, 0.95, 1.5], dim: 0.6, tint: [0.74, 0.86, 1.15], exposure: 1.18 },
  moon: { label: '月明かり', hint: '月明かりの青。盤面の外は深い青の影に沈み、窓の形の光が床に落ちます。', bg: 0x070b1c, hemi: [0x9db2ff, 0x232c58, 1.2], key: [0xbfd2ff, 1.3],
    moon: [0.8, 1.0, 1.6], dim: 0.44, tint: [0.64, 0.8, 1.2], exposure: 1.12 },
  eerie: { label: '不気味', hint: '盤面の外はほとんど闇で、敵の目だけが光って見えます。盤面の中だけ明るくしています。', bg: 0x04060f, hemi: [0x7f93e8, 0x141a38, 0.75], key: [0xa9c0ff, 0.9],
    moon: [0.85, 1.05, 1.7], inside: 1.9, dim: 0.24, tint: [0.5, 0.66, 1.2], exposure: 1.1 },
};
let mood = MOODS[q.get('mood')] ? q.get('mood') : 'eerie';

// ---------- three.js の準備 ----------
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color();
const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 500);

const hemi = new THREE.HemisphereLight();
const key = new THREE.DirectionalLight();
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 140 });
key.shadow.bias = -0.0006; key.shadow.normalBias = 0.05;
key.position.copy(MOON_DIR).multiplyScalar(-70);
const shroomLight = new THREE.PointLight(0xff9a5a, 26, 13, 1.7);
scene.add(hemi, key, key.target, shroomLight);

// ---------- 盤面の内と外を描き分ける（全部の素材に同じ処理を足す） ----------
// 盤面の外＝まだ開いていない所は暗く沈め、縁にはオーラの光を足す。広げるのは数字を変えるだけ。
const U = {
  uMin: { value: new THREE.Vector2(START.x0, START.z0) }, uMax: { value: new THREE.Vector2(START.x1, START.z1) },
  uDim: { value: 0.4 }, uInside: { value: 1 }, uTint: { value: new THREE.Color() }, uTime: { value: 0 }, uGrid: { value: 0 }, uAuraOn: { value: 1 },
  uAura: { value: new THREE.Color(0xbfeaff) }, uAura2: { value: new THREE.Color(0x8fb0ff) },
  uCand: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uCandOn: { value: 0 }, uHover: { value: -1 },
  uSpot: { value: new THREE.Vector4(0, -99, 0, 1) }, uMoonDir: { value: PATCH_DIR }, uMoonCol: { value: new THREE.Color() },
  uWin: { value: new THREE.Vector4(WIN.z - 4 * WIN.s, WIN.z + 4 * WIN.s, WIN.y, WIN.y + 9 * WIN.s) }, uWallX: { value: -W },
};
const SD_GLSL = `
uniform vec2 uMin, uMax; uniform float uDim, uInside, uTime, uGrid, uAuraOn, uCandOn, uHover, uWallX;
uniform vec3 uTint, uAura, uAura2, uMoonDir, uMoonCol; uniform vec4 uCand[3], uSpot, uWin;
float rectSd(vec2 p, vec2 a, vec2 b, float r){ vec2 d=abs(p-(a+b)*0.5)-(b-a)*0.5+r; return length(max(d,0.0))+min(max(d.x,d.y),0.0)-r; }
float boardSd(vec2 p){ return rectSd(p,uMin,uMax,0.7); }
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
      { float sd=boardSd(vWp.xz); float k=smoothstep(-0.3,1.8,sd); float k0=k;
        k*=smoothstep(0.4,1.0,distance(vWp,uSpot.xyz)/uSpot.w);            // 眠る子のまわりは暗くしない
        vec3 lit=(outgoingLight-totalEmissiveRadiance)*mix(uInside,1.0,smoothstep(-0.6,0.6,sd));   // 盤面の中だけ明るく
        // 窓から差す月の光（窓の形のまま床や物に落ちる）
        float t=(vWp.x-uWallX)/uMoonDir.x; vec3 qw=vWp-uMoonDir*t;
        float mn=smoothstep(uWin.x,uWin.x+0.6,qw.z)*smoothstep(uWin.y,uWin.y-0.6,qw.z)*smoothstep(uWin.z,uWin.z+0.6,qw.y)*smoothstep(uWin.w,uWin.w-0.6,qw.y);
        mn*=smoothstep(0.12,0.5,abs(qw.z-(uWin.x+uWin.y)*0.5))*smoothstep(0.12,0.5,abs(qw.y-mix(uWin.z,uWin.w,0.52)))*step(uWallX+0.4,vWp.x)*mix(0.2,1.0,k0);   // 万一盤面にかかっても中では弱める
        // 広げる候補の場所
        float cin=0.0, cedge=0.0;
        for(int i=0;i<3;i++){ vec4 r=uCand[i]; if(r.z-r.x>0.1){ float s=rectSd(vWp.xz,r.xy,r.zw,0.5); float hv=(abs(uHover-float(i))<0.5)?1.0:0.55;
          cin=max(cin,(1.0-smoothstep(-0.1,0.3,s))*hv); cedge=max(cedge,exp(-abs(s)*4.0)*hv); } }
        float l=dot(lit,vec3(0.3,0.6,0.1));
        vec3 dimmed=mix(vec3(l),lit,0.65)*uTint*uDim;
        vec3 c=mix(lit,dimmed,k*(1.0-0.6*cin*uCandOn));
        c+=(lit*1.2+diffuseColor.rgb*0.22)*uMoonCol*mn*mix(1.0,0.85,k);
        float low=step(vWp.y,0.25);
        if(uGrid>0.0 && sd<0.0 && low>0.0){ vec2 g=abs(fract(vWp.xz+0.5)-0.5); float ln=1.0-smoothstep(0.0,0.035,min(g.x,g.y)); c=mix(c,c*1.7+0.04,ln*0.5*uGrid); }
        float fall=exp(-max(vWp.y,0.0)*1.1);
        float g=exp(-abs(sd)*(sd<0.0?1.5:2.6))*fall;
        c+=auraCol(vWp.xz)*g*(0.26+0.06*sin(uTime*1.4+(vWp.x+vWp.z)*1.3))*uAuraOn;
        c+=auraCol(vWp.xz)*(cedge*0.35+cin*0.05)*fall*(0.7+0.3*sin(uTime*3.0))*uCandOn;
        outgoingLight=c+totalEmissiveRadiance; }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'board4';
  return m;
}
const std = (c, o = {}) => patch(new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o }));
const texLoader = new THREE.TextureLoader();
function tex(name, repX = 1, repY = 1) {
  const t = texLoader.load(`assets/tex/${name}.jpg`);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.repeat.set(repX, repY); // 鏡合わせで並べるので継ぎ目が出ない
  return t;
}

// ---------- 部屋の骨組み ----------
const room = new THREE.Group(); scene.add(room);
// 四方の壁。カメラの手前に来た壁と、その壁ぎわの背の高い家具は隠す（90度回しても見える）
const walls = { xn: new THREE.Group(), zn: new THREE.Group(), xp: new THREE.Group(), zp: new THREE.Group() };
Object.values(walls).forEach((g) => room.add(g));
const add = (mesh, parent = room, cast = true) => { mesh.castShadow = cast; mesh.receiveShadow = true; parent.add(mesh); return mesh; };
const boxAt = (w, h, d, x, y, z, m, parent = room, cast = true) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return add(b, parent, cast); };

const floorMat = std(0xffffff, { map: tex('floor_wood', 2 * W / 9, 2 * W / 9), roughness: 0.8 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, 2 * W), floorMat);
floor.rotation.x = -Math.PI / 2; add(floor, room, false);
boxAt(2 * W + 2, 2, 2 * W + 2, 0, -1.02, 0, std(0x3a2a22), room, false);
const wallMat = std(0xffffff, { map: tex('wallpaper', 2 * W / 6, WALL_H / 6), roughness: 0.95 });
const trimMat = std(0xf3ead7);
for (const [k, x, z, w, d] of [['xn', -W - 0.5, 0, 1, 2 * W + 2], ['xp', W + 0.5, 0, 1, 2 * W + 2], ['zn', 0, -W - 0.5, 2 * W + 2, 1], ['zp', 0, W + 0.5, 2 * W + 2, 1]]) {
  boxAt(w, WALL_H, d, x, WALL_H / 2, z, wallMat, walls[k], false);
  boxAt(w === 1 ? 0.3 : 2 * W, 0.7, d === 1 ? 0.3 : 2 * W, x - Math.sign(x) * 0.6, 0.35, z - Math.sign(z) * 0.6, trimMat, walls[k], false);
}

// ---------- ほんのり光る丸（月やランプのにじみ） ----------
const haloTex = (() => {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(cv);
})();
function halo(x, y, z, r, color, parent = room) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  s.position.set(x, y, z); s.scale.setScalar(r); parent.add(s); return s;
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
function buildCurtain(b) {
  const r = 0.7, H = 2.2, pts = [], cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, hx = (b.x1 - b.x0) / 2, hz = (b.z1 - b.z0) / 2;
  for (const [sx, sz, qd] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 6; i++) {
    const a = (qd + i / 6) * Math.PI / 2; pts.push([cx + sx * (hx - r) + Math.cos(a) * r, cz + sz * (hz - r) + Math.sin(a) * r]);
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
  if (curtain) { curtain.geometry.dispose(); curtain.geometry = g; } else { curtain = new THREE.Mesh(g, curtainMat); curtain.renderOrder = 5; curtain.frustumCulled = false; auraGroup.add(curtain); }
}
function points(n, vertexBody, colorExpr, extra = {}) {
  const seed = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) seed[i] = Math.random();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 3));
  const p = new THREE.Points(g, new THREE.ShaderMaterial({
    uniforms: { ...U, uPx: { value: 1 }, uC: { value: new THREE.Vector3() }, ...extra }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec3 seed; uniform float uPx; uniform vec3 uC; varying float vA; varying vec2 vP; ${SD_GLSL}
      void main(){ vec3 p; float size; ${vertexBody} vP=p.xz; vec4 mv=viewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv; gl_PointSize=uPx*size/-mv.z; }`,
    fragmentShader: `uniform vec3 uC; varying float vA; varying vec2 vP; ${SD_GLSL}
      void main(){ float d=length(gl_PointCoord-0.5); float a=smoothstep(0.5,0.0,d); gl_FragColor=vec4(${colorExpr}*a*a*vA,1.0); }`,
  }));
  p.frustumCulled = false; p.renderOrder = 6; return p;
}
const motes = points(100, `float s=seed.x*4.0; float e=floor(s), f=fract(s);
  vec2 q = e<1.0?vec2(mix(uMin.x,uMax.x,f),uMax.y): e<2.0?vec2(uMin.x,mix(uMin.y,uMax.y,f)): e<3.0?vec2(mix(uMin.x,uMax.x,f),uMin.y): vec2(uMax.x,mix(uMin.y,uMax.y,f));
  float life=fract(seed.y+uTime*0.09*(0.5+seed.z)); q+=vec2(sin(uTime*0.7+seed.y*40.0),cos(uTime*0.6+seed.x*40.0))*0.25*life;
  p=vec3(q.x,life*3.2,q.y); vA=sin(life*3.14159)*0.9; size=0.07+0.05*seed.z;`, 'auraCol(vP)*0.9');
auraGroup.add(motes);
// 枕からのぼる夢のきらめき
const dreams = points(36, `float life=fract(seed.y+uTime*0.06*(0.6+seed.z));
  p=uC+vec3((seed.x-0.5)*2.0+sin(uTime*0.5+seed.z*20.0)*0.4*life, life*4.5, (seed.z-0.5)*1.8+cos(uTime*0.4+seed.x*20.0)*0.3*life);
  vA=sin(life*3.14159); size=0.08+0.09*seed.x;`, 'vec3(1.0,0.86,0.5)*1.1');
scene.add(dreams);

// ---------- 小物を並べる ----------
const props = {}, named = {}, bedPts = [];
const enemies = new THREE.Group(); scene.add(enemies);
const movers = [];
function put(name, x, z, ry = 0, o = {}) {
  const src = props[name]; if (!src) { console.warn('no prop', name); return null; }
  const m = src.clone(); m.position.set(x, o.y || 0, z); m.rotation.y = ry; if (o.s) m.scale.setScalar(o.s);
  (o.parent || room).add(m); return m;
}
const HP = Math.PI / 2;
new GLTFLoader().load('assets/room.glb', (glb) => {
  glb.scene.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = o.receiveShadow = true;
    const m = o.material; named[m.name] = m;
    if (m.emissiveIntensity > 0 && m.emissive.getHex() !== 0) o.castShadow = false;
    patch(m);
  });
  for (const c of [...glb.scene.children]) { c.position.set(0, 0, 0); props[c.name] = c; }
  // 素材の味つけ
  named.blanket.map = tex('blanket', 2, 2); named.blanket.color.set(0xffffff);
  named.rug_a.color.set(0x8ea6cc); named.rug_b.color.set(0xb4c4dc);
  Object.assign(named.ghost, { transparent: true, opacity: 0.82, emissiveIntensity: 0.55 }); named.ghost.emissive.set(0x9fc8ff);
  named.bug_eye.emissiveIntensity = 2.2; named.nightlight.emissiveIntensity = 1.8; named.robot_eye.emissiveIntensity = 1.5;
  named.bulb.emissiveIntensity = 0.15; named.star.emissive.set(0xd8ffc8); named.star.emissiveIntensity = 1.2;
  props.window.traverse((o) => { if (o.isMesh && ['sky', 'moon', 'moon_shade', 'hill', 'house_window', 'star'].includes(o.material.name)) o.visible = false; });

  // ベッドと眠る子（奥の壁ぎわ。ふとんのすそが盤面の奥の辺に届く＝敵の目的地）
  const fput = (name, x, z, ry = 0, o = {}) => put(name, x, z, ry, { ...o, s: F * (o.s || 1), y: (o.y || 0) * F });
  const BZ = -W + 5 * F + 0.15;
  fput('bed_child', -1, BZ);
  const head = new THREE.Vector3(-1 - 7.3 * F, 6.0 * F, BZ + 0.5 * F);
  U.uSpot.value.set(head.x + 0.6, 3, head.z + 0.6, 5.2); dreams.material.uniforms.uC.value.set(head.x, 3.8, head.z);
  bedPts.push(new THREE.Vector3(head.x - 1.5, 5, head.z - 1), new THREE.Vector3(-1 + 10.5 * F, 3, BZ));
  put('teddy', 2.2, BZ - 1.2, 0.3, { y: 2.7, s: 0.7 });
  fput('nightstand', -W + 2.2, -W + 1.7);
  const sh = put('mushroom_light', -W + 2.2, -W + 1.8, 0, { y: 5.9 * F, s: 0.85 });
  shroomLight.position.set(sh.position.x + 0.6, 5, sh.position.z + 0.8); halo(sh.position.x, 4.3, sh.position.z, 4.5, new THREE.Color(0xff9a5a).multiplyScalar(0.55));
  fput('rug', 3.5, 5, 0, { y: -0.05, s: 1.1 });

  // 盤面の上（最初の10×10）
  put('book_red', -1, -3, 0);
  put('turret_bear', -1.5, -3.5, -0.6, { y: 0.42 });   // 本の上＝高台
  put('turret_bear', 1.5, -1.5, -0.9); put('turret_bear', -3.5, 0.5, -0.5);
  put('turret_robot', 2.5, -6.5, -1.2); put('turret_robot', -4.5, -2.5, -0.2);
  put('slipper', 2.6, 0.7, 0.5); put('ball', -4.4, -5.6); put('toy_car', 0.8, -5.2, 1.2); put('ring_stacker', 3.2, -3.7);
  // これから開く所
  put('teddy', -8.2, -5.2, 0.7, { s: 1.3 }); put('crayons', -7.5, -0.2, 0.4); put('book_blue', -8.3, -2.2, 0.3);
  put('rocket', 6.2, -5.2, 0.4); put('drum', 6.6, -0.6); put('book_stack', 6.2, -2.9, 0.3);
  put('robot', -2.4, 5.6, 0.5); put('globe', 1.6, 7.6, 0.6); put('slipper', -5.2, 4.4, -1.0); put('ball', 4.6, 8.4, 1); put('book_green', -8.4, 7.5, 1.1);
  // 部屋の中のほかの物
  fput('rocking_horse', 11.5, 11, 2.3, { s: 1.6 }); fput('toy_chest', -5, W - 1.7, Math.PI); put('toy_car', 11.5, 2.5, 2.6); put('pencil_case', 10.6, -3.5, 0.3);
  put('ruler', -12, 6, 0.8); put('mug', 11, -7.5, 1); put('notebook', 11, 6.5, -0.4);
  // 左の壁：窓と洋服だんす（敵の出どころ）
  put('window', -W, WIN.z, HP, { y: WIN.y, s: WIN.s, parent: walls.xn });
  const vt = tex('window_view'); vt.repeat.set(0.89, 1);
  if (TSUKI.noMoon) vt.repeat.set(0.62, 0.7);   // 月が写らない所だけ切り出す
  if (TSUKI.flip) { vt.wrapS = THREE.RepeatWrapping; vt.repeat.x = -0.89; vt.offset.x = 0.945; }
  const view = new THREE.Mesh(new THREE.PlaneGeometry(8 * WIN.s, 9 * WIN.s), new THREE.MeshBasicMaterial({ map: vt }));
  view.rotation.y = HP; view.position.set(-W + 0.1, WIN.y + 4.5 * WIN.s, WIN.z); walls.xn.add(view); named.windowView = view.material;
  if (!TSUKI.noMoon) halo(-W + 0.5, WIN.y + 5.7, WIN.z + (TSUKI.flip ? 1.5 : -1.5), 5.5, new THREE.Color(0xdfe8ff).multiplyScalar(0.35), walls.xn);
  fput('wardrobe', -W, 10.5, HP, { parent: walls.xn });
  // 奥の壁：ポスター・棚・光る星
  for (const [n, x, w, h] of [['poster_castle', 8, 3.2, 3.2], ['poster_balloon', 12, 2.6, 2.6]]) {
    boxAt(w + 0.3, h + 0.3, 0.14, x, 8.2, -W + 0.07, std(0xf3ead7), walls.zn);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std(0xffffff, { map: tex(n) })); p.position.set(x, 8.2, -W + 0.16); walls.zn.add(p);
  }
  fput('shelf', -1, -W, 0, { y: 14.5, parent: walls.zn });
  put('rocket', -2.6, -W + 0.6, 0.6, { y: 8.15, s: 0.5, parent: walls.zn }); put('book_row', -0.6, -W + 0.7, 0, { y: 8.15, s: 0.45, parent: walls.zn }); put('ring_stacker', 1.3, -W + 0.6, 0, { y: 8.15, s: 0.6, parent: walls.zn });
  for (const [x, y, s] of [[-9, 9.5, 1], [-6.5, 11.5, 0.7], [-11.5, 12, 0.9], [4.5, 11.8, 0.6], [-3.5, 12.6, 0.8], [10, 11.5, 0.7], [-12.5, 8, 0.6], [6, 13.4, 0.5]])
    put('star', x, -W, 0, { y, s, parent: walls.zn }).rotation.z = (x * 7) % 1;
  // 右の壁：机・いす・本だな
  fput('desk_small', W, -7.5, -HP, { parent: walls.xp }); fput('chair', W - 4.8, -7.5, HP);
  put('desk_lamp', W - 1.6, -10, 2.2, { y: 7.7 * F, s: 0.8, parent: walls.xp }); put('book_row', W - 1, -7, -HP, { y: 7.7 * F, s: 0.55, parent: walls.xp });
  put('globe', W - 1.8, -5, 0, { y: 7.7 * F, s: 0.6, parent: walls.xp });
  fput('bookcase', W, 5, -HP, { parent: walls.xp });
  // 手前の壁：ドア
  fput('door', 6, W, Math.PI, { parent: walls.zp });

  // 敵：だんすの暗がりから、盤面を通って、ふとんのすそへ
  const path = [[-13.2, 11.5], [-11.5, 8.5], [-8.6, 5.2], [-6.4, 2.4], [-4.2, -0.6], [-2.4, -0.4], [-0.2, -2.6], [1.2, -4.4], [-0.4, -6.4], [-0.9, -8.0]];
  const at = (t) => { const f = t * (path.length - 1), i = Math.min(path.length - 2, Math.floor(f)), u = f - i; return [path[i][0] + (path[i + 1][0] - path[i][0]) * u, path[i][1] + (path[i + 1][1] - path[i][1]) * u]; };
  let s = 3; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) {
    const t = 0.02 + (i / 26) * 0.93 + rnd() * 0.02, [x, z] = at(t), [x2, z2] = at(Math.min(1, t + 0.02));
    const ghost = i % 7 === 3, m = put(ghost ? 'ghost' : 'dust_bug', x + (rnd() - 0.5) * 1.3, z + (rnd() - 0.5) * 1.3, Math.atan2(x2 - x, z2 - z) + (rnd() - 0.5) * 0.5, { parent: enemies, s: ghost ? 1.25 : 0.8 + rnd() * 0.5 });
    movers.push({ m, ghost, ph: rnd() * 6.28, y: ghost ? 0.5 : 0 });
  }
  applyMood(); fitCamera(); document.body.dataset.ready = '1';
}, undefined, (e) => { document.getElementById('hint').textContent = '素材の読み込みに失敗しました：' + e; });

// ---------- 暗さの切り替え ----------
function applyMood() {
  const M = MOODS[mood];
  scene.background.set(M.bg); renderer.toneMappingExposure = M.exposure;
  hemi.color.set(M.hemi[0]); hemi.groundColor.set(M.hemi[1]); hemi.intensity = M.hemi[2];
  key.color.set(M.key[0]); key.intensity = M.key[1];
  U.uDim.value = M.dim; U.uInside.value = M.inside || 1; U.uTint.value.setRGB(...M.tint); U.uMoonCol.value.setRGB(...M.moon);
  if (named.windowView) named.windowView.color.setScalar(mood === 'eerie' ? 0.8 : 1);
  setHint();
  for (const b of document.querySelectorAll('#moods button')) b.classList.toggle('on', b.dataset.k === mood);
}

// ---------- 盤面の広さ・広げる場所を選ぶ画面 ----------
const board = { ...START }, shown = { ...START };
let expanding = false, margin = 2, gridOn = true; // マス目は遊んでいる間だけ。広げる画面では消す
function candidates() {
  const c = [];
  if (board.x0 > LIMIT.x0) c.push({ k: 'x0', v: board.x0 - STEP, r: [board.x0 - STEP, board.z0, board.x0, board.z1] });
  if (board.x1 < LIMIT.x1) c.push({ k: 'x1', v: board.x1 + STEP, r: [board.x1, board.z0, board.x1 + STEP, board.z1] });
  if (board.z1 < LIMIT.z1) c.push({ k: 'z1', v: board.z1 + STEP, r: [board.x0, board.z1, board.x1, board.z1 + STEP] });
  return c;
}
let cands = [];
const plusTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = 'rgba(20,30,60,0.55)'; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fill(); g.strokeStyle = '#dff2ff'; g.lineWidth = 6; g.stroke();
  g.lineWidth = 12; g.lineCap = 'round'; g.beginPath(); g.moveTo(64, 36); g.lineTo(64, 92); g.moveTo(36, 64); g.lineTo(92, 64); g.stroke(); return new THREE.CanvasTexture(cv); })();
const plus = [0, 1, 2].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: plusTex, depthTest: false, transparent: true })); s.scale.setScalar(3); s.renderOrder = 9; s.visible = false; scene.add(s); return s; });
function setHint() {
  document.getElementById('hint').textContent = expanding ? '視点が引いて、広げられる場所が光ります。光っている所をタップ（クリック）すると、そこが開きます。' : MOODS[mood].hint;
}
function setExpanding(on) {
  cands = on ? candidates() : [];
  expanding = on && cands.length > 0;
  U.uCandOn.value = expanding ? 1 : 0; U.uHover.value = -1; U.uGrid.value = gridOn && !expanding ? 1 : 0;
  U.uCand.value.forEach((v, i) => { const c = cands[i]; if (c) v.set(...c.r); else v.set(0, 0, 0, 0); });
  plus.forEach((p, i) => { const c = cands[i]; p.visible = expanding && !!c; if (c) p.position.set((c.r[0] + c.r[2]) / 2, 2.2, (c.r[1] + c.r[3]) / 2); });
  const b = document.getElementById('expand');
  b.classList.toggle('on', expanding);
  b.textContent = candidates().length ? (expanding ? 'やめる' : '広げる場所をえらぶ') : 'これ以上は広げられません';
  setHint();
}
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function candAt(ev) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
  const p = ray.ray.intersectPlane(ground, new THREE.Vector3()); if (!p) return -1;
  return cands.findIndex((c) => p.x >= c.r[0] - 0.5 && p.x <= c.r[2] + 0.5 && p.z >= c.r[1] - 0.5 && p.z <= c.r[3] + 0.5);
}
canvas.addEventListener('pointermove', (ev) => { if (expanding) U.uHover.value = candAt(ev); });
canvas.addEventListener('pointerup', (ev) => { if (!expanding) return; const i = candAt(ev); if (i < 0) return; board[cands[i].k] = cands[i].v; setExpanding(false); });

let yaw = 0, yawTo = 0;
function fitCamera() {
  const st = document.getElementById('stage'), w = st.clientWidth, h = st.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  const px = h * renderer.getPixelRatio() / Math.tan(FOV * Math.PI / 360);
  motes.material.uniforms.uPx.value = dreams.material.uniforms.uPx.value = px;
  const t = TILT * Math.PI / 180, a = yaw + SPIN * Math.PI / 180;
  const dir = new THREE.Vector3(Math.sin(t) * Math.sin(a), Math.cos(t), Math.sin(t) * Math.cos(a));
  walls.xn.visible = dir.x > 0.05; walls.xp.visible = dir.x < -0.05; walls.zn.visible = dir.z > 0.05; walls.zp.visible = dir.z < -0.05;
  const pts = []; for (const x of [shown.x0 - margin, shown.x1 + margin]) for (const z of [shown.z0 - margin, shown.z1 + margin]) for (const y of [0, 3]) pts.push(new THREE.Vector3(x, y, z));
  pts.push(...bedPts);
  const c = new THREE.Vector3((shown.x0 + shown.x1) / 2, 0, (shown.z0 + shown.z1) / 2); let lo = 8, hi = 260;
  const fits = (d) => { camera.position.copy(c).addScaledVector(dir, d); camera.lookAt(c); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    return pts.every((p) => { const s = p.clone().project(camera); return Math.abs(s.x) < 0.94 && Math.abs(s.y) < 0.9; }); };
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
  fits(hi);
}
new ResizeObserver(fitCamera).observe(document.getElementById('stage'));

// ---------- ボタン ----------
const moodsEl = document.getElementById('moods');
for (const k of Object.keys(MOODS)) { const b = document.createElement('button'); b.textContent = MOODS[k].label; b.dataset.k = k; b.onclick = () => { mood = k; applyMood(); }; moodsEl.append(b); }
document.getElementById('expand').onclick = () => setExpanding(!expanding);
document.getElementById('resetBoard').onclick = () => { Object.assign(board, START); setExpanding(false); };
const toggle = (id, fn) => { const b = document.getElementById(id); b.onclick = () => { fn(b.classList.toggle('on')); }; };
toggle('grid', (on) => { gridOn = on; U.uGrid.value = on && !expanding ? 1 : 0; });
toggle('aura', (on) => { U.uAuraOn.value = on ? 1 : 0; auraGroup.visible = on; });
toggle('foes', (on) => { enemies.visible = on; });
document.getElementById('rotL').onclick = () => { yawTo -= HP; };
document.getElementById('rotR').onclick = () => { yawTo += HP; };
if (q.get('grid') === '0') document.getElementById('grid').click();
if (q.get('rot')) { yaw = yawTo = +q.get('rot') * HP; }
for (const k of (q.get('grow') || '').split(',').filter(Boolean)) { const c = candidates().find((c) => c.k === k); if (c) board[c.k] = c.v; }
Object.assign(shown, board);
applyMood(); setExpanding(!!q.get('expand')); if (expanding) margin = 6;
U.uMin.value.set(shown.x0, shown.z0); U.uMax.value.set(shown.x1, shown.z1); buildCurtain(shown); fitCamera();

// ---------- 毎フレーム ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const T = (U.uTime.value += dt);
  let moved = false;
  for (const k of ['x0', 'z0', 'x1', 'z1']) if (Math.abs(shown[k] - board[k]) > 0.001) {
    shown[k] += (board[k] - shown[k]) * Math.min(1, dt * 3.5); if (Math.abs(shown[k] - board[k]) < 0.01) shown[k] = board[k]; moved = true;
  }
  if (moved) { U.uMin.value.set(shown.x0, shown.z0); U.uMax.value.set(shown.x1, shown.z1); buildCurtain(shown); }
  const mt = expanding ? 6 : 2;
  if (Math.abs(margin - mt) > 0.01) { margin += (mt - margin) * Math.min(1, dt * 4); moved = true; }
  if (yaw !== yawTo) { const d = yawTo - yaw, s = dt * 6; yaw = Math.abs(d) <= s ? yawTo : yaw + Math.sign(d) * s; moved = true; }
  if (moved) fitCamera();
  for (const e of movers) { e.m.position.y = e.y + (e.ghost ? 0.25 + Math.sin(T * 1.6 + e.ph) * 0.18 : Math.abs(Math.sin(T * 5 + e.ph)) * 0.08); if (e.ghost) e.m.rotation.z = Math.sin(T * 1.1 + e.ph) * 0.08; }
  plus.forEach((p, i) => { if (p.visible) p.scale.setScalar((U.uHover.value === i ? 3.6 : 3) + Math.sin(T * 3) * 0.15); });
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
