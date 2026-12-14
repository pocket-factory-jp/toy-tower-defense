// 10の夜 v11（ベッド中央）：ベッドを部屋のまんなかに置き、四方から来る敵から守る。
// 盤が部屋いっぱいまで広がったら、四方の壁が倒れて、外の夢の世界まで盤になる。
// 部屋の素材と遊びのルールは yoru/（10の夜 v10）と同じ。
import * as THREE from '../sekai/vendor/three-gltf.min.js';
import { GLTFLoader } from '../sekai/vendor/three-gltf.min.js';
import * as snd from '../yoru/audio.js?v=6';

const q = new URLSearchParams(location.search);
const W = 11;                         // 部屋の半分の広さ（マス）
const WALL_H = 7;
const F = 0.24, FB = 0.19;            // 家具の縮尺と、ベッドの縮尺（ベッドは 4×2 マスに収める）
const FOV = 32;
const START = { x0: -6, z0: -6, x1: 6, z1: 6 };     // 最初の盤面 12×12。まんなかにベッド
const LIMIT = { x0: -9, z0: -9, x1: 9, z1: 9 };     // 部屋の中では 18×18 まで（3マスずつ四方へ1回ずつ）
const FULL = { x0: -13, z0: -13, x1: 13, z1: 13 };  // 壁が倒れたあとの盤面 26×26
const BED = { x0: -2, z0: -1, x1: 2, z1: 1 };       // ベッドの占めるマス（敵の目的地）
const STEP = 3;
const TSUKI = { z: 0, dir: [1, -2.3, 0.9] };
const WIN = { z: TSUKI.z, y: 1.7, s: 0.37 };               // 左の壁の窓
const MOON_DIR = new THREE.Vector3(1, -1.3, 0.25).normalize(); // 月の光が進む向き（影の向き）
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
let mood = MOODS[q.get('mood')] ? q.get('mood') : 'eerie';   // 決定済みの「不気味」が初期値

// ---------- three.js の準備 ----------
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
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
  uDim: { value: 0.4 }, uInside: { value: 1 }, uTint: { value: new THREE.Color() }, uTime: { value: 0 }, uGrid: { value: 1 }, uAuraOn: { value: 1 },
  uAura: { value: new THREE.Color(0xbfeaff) }, uAura2: { value: new THREE.Color(0x8fb0ff) },
  uCand: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] }, uCandOn: { value: 0 }, uHover: { value: -1 },
  uSpot: { value: new THREE.Vector4(0, -99, 0, 1) }, uMoonDir: { value: PATCH_DIR }, uMoonCol: { value: new THREE.Color() },
  uWin: { value: new THREE.Vector4(WIN.z - 4 * WIN.s, WIN.z + 4 * WIN.s, WIN.y, WIN.y + 9 * WIN.s) }, uWallX: { value: -W },
};
const SD_GLSL = `
uniform vec2 uMin, uMax; uniform float uDim, uInside, uTime, uGrid, uAuraOn, uCandOn, uHover, uWallX;
uniform vec3 uTint, uAura, uAura2, uMoonDir, uMoonCol; uniform vec4 uCand[4], uSpot, uWin;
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
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 wp4=vec4(transformed,1.0);\n#ifdef USE_INSTANCING\nwp4=instanceMatrix*wp4;\n#endif\nvWp=(modelMatrix*wp4).xyz;');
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
        for(int i=0;i<4;i++){ vec4 r=uCand[i]; if(r.z-r.x>0.1){ float s=rectSd(vWp.xz,r.xy,r.zw,0.5); float hv=(abs(uHover-float(i))<0.5)?1.0:0.55;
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
  m.customProgramCacheKey = () => 'board5m';
  return m;
}
const std = (c, o = {}) => patch(new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o }));
const texLoader = new THREE.TextureLoader();
function tex(name, repX = 1, repY = 1) {
  const t = texLoader.load(`../sekai/assets/tex/${name}.jpg`);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.repeat.set(repX, repY); // 鏡合わせで並べるので継ぎ目が出ない
  return t;
}

// ---------- 部屋の骨組み ----------
const room = new THREE.Group(); scene.add(room);
// 四方の壁。カメラの手前に来た壁と、その壁ぎわの背の高い家具は隠す（90度回しても見える）
// 壁は足元のちょうつがい（pivots）で外へ倒せる。中身（walls）の座標は部屋の座標のまま書ける
const walls = { xn: new THREE.Group(), zn: new THREE.Group(), xp: new THREE.Group(), zp: new THREE.Group() }, pivots = {};
for (const [k, hx, hz] of [['xn', -W, 0], ['xp', W, 0], ['zn', 0, -W], ['zp', 0, W]]) { const pv = new THREE.Group(); pv.position.set(hx, 0, hz); walls[k].position.set(-hx, 0, -hz); pv.add(walls[k]); room.add(pv); pivots[k] = pv; }
function setWallAngle(k, a) { if (k === 'xn') pivots.xn.rotation.z = a; else if (k === 'xp') pivots.xp.rotation.z = -a; else if (k === 'zn') pivots.zn.rotation.x = -a; else pivots.zp.rotation.x = a; }
let wallsDown = false;
const add = (mesh, parent = room, cast = true) => { mesh.castShadow = cast; mesh.receiveShadow = true; parent.add(mesh); return mesh; };
const boxAt = (w, h, d, x, y, z, m, parent = room, cast = true) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return add(b, parent, cast); };

const floorMat = std(0xffffff, { map: tex('floor_wood', 2 * W / 4.5, 2 * W / 4.5), roughness: 0.8 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, 2 * W), floorMat);
floor.rotation.x = -Math.PI / 2; add(floor, room, false);
boxAt(2 * W + 2, 2, 2 * W + 2, 0, -1.02, 0, std(0x3a2a22), room, false);
const wallMat = std(0xffffff, { map: tex('wallpaper', 2 * W / 3, WALL_H / 3), roughness: 0.95 });
const trimMat = std(0xf3ead7);
for (const [k, x, z, w, d] of [['xn', -W - 0.5, 0, 1, 2 * W + 2], ['xp', W + 0.5, 0, 1, 2 * W + 2], ['zn', 0, -W - 0.5, 2 * W + 2, 1], ['zp', 0, W + 0.5, 2 * W + 2, 1]]) {
  boxAt(w, WALL_H, d, x, WALL_H / 2, z, wallMat, walls[k], false);
  boxAt(w === 1 ? 0.14 : 2 * W, 0.32, d === 1 ? 0.14 : 2 * W, x - Math.sign(x) * 0.55, 0.16, z - Math.sign(z) * 0.55, trimMat, walls[k], false);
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
  p=uC+vec3((seed.x-0.5)*1.0+sin(uTime*0.5+seed.z*20.0)*0.25*life, life*2.6, (seed.z-0.5)*0.9+cos(uTime*0.4+seed.x*20.0)*0.2*life);
  vA=sin(life*3.14159); size=0.05+0.06*seed.x;`, 'vec3(1.0,0.86,0.5)*1.1');
scene.add(dreams);

// ---------- 小物を並べる ----------
const props = {}, named = {}, fallers = {};
function put(name, x, z, ry = 0, o = {}) {
  const src = props[name]; if (!src) { console.warn('no prop', name); return null; }
  const m = src.clone(); m.position.set(x, o.y || 0, z); m.rotation.y = ry; if (o.s) m.scale.setScalar(o.s);
  (o.parent || room).add(m); return m;
}
const HP = Math.PI / 2;
new GLTFLoader().load('../sekai/assets/room.glb?v=9', (glb) => {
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
  named.bulb.emissiveIntensity = 0.15; named.vac_eye.emissiveIntensity = 2.4; named.star.emissive.set(0xd8ffc8); named.star.emissiveIntensity = 1.2;
  props.window.traverse((o) => { if (o.isMesh && ['sky', 'moon', 'moon_shade', 'hill', 'house_window', 'star'].includes(o.material.name)) o.visible = false; });

  // ベッドと眠る子（部屋のまんなか。四方から敵が来る）
  const fput = (name, x, z, ry = 0, o = {}) => put(name, x, z, ry, { ...o, s: F * (o.s || 1), y: (o.y || 0) * F });
  const BZ = -1.55 * FB;                                   // ふとんのすそまで入れて、ベッドがマスのまんなかに来るようにずらす
  put('bed_child', 0, BZ, 0, { s: FB });
  const head = new THREE.Vector3(-7.3 * FB, 6.0 * FB, BZ + 0.5 * FB);
  U.uSpot.value.set(head.x + 0.3, 1, head.z + 0.2, 2.6); dreams.material.uniforms.uC.value.set(head.x, 1.4, head.z);
  put('teddy', 5.8 * FB, BZ - 2.2 * FB, 0.3, { y: 4.9 * FB, s: 0.24 });
  fput('rug', 0, 0, 0, { y: -0.08, s: 1.5 });
  // 常夜灯（すみのナイトテーブルの上。テーブルは床の物として PROPS に入れてある）
  const sh = put('mushroom_light', -10, -10, 0, { y: 5.9 * 0.3, s: 0.4 });
  shroomLight.intensity = 7; shroomLight.distance = 7; shroomLight.position.set(sh.position.x + 0.4, 2.6, sh.position.z + 0.4); halo(sh.position.x, 2.1, sh.position.z, 2.2, new THREE.Color(0xff9a5a).multiplyScalar(0.55));
  // 左の壁：窓と洋服だんす
  put('window', -W, WIN.z, HP, { y: WIN.y, s: WIN.s, parent: walls.xn });
  const vt = tex('window_view'); vt.repeat.set(0.89, 1);
  const view = new THREE.Mesh(new THREE.PlaneGeometry(8 * WIN.s, 9 * WIN.s), new THREE.MeshBasicMaterial({ map: vt }));
  view.rotation.y = HP; view.position.set(-W + 0.05, WIN.y + 4.5 * WIN.s, WIN.z); walls.xn.add(view); named.windowView = view.material;
  named.moonHalo = halo(-W + 0.3, WIN.y + 2.5, WIN.z - 0.65, 2.4, new THREE.Color(0xdfe8ff).multiplyScalar(0.35), walls.xn);
  fallers.wardrobe = fput('wardrobe', -W, 6.5, HP, { parent: walls.xn });
  // 奥の壁：ポスター・棚・光る星
  for (const [n, x, w, h] of [['poster_castle', 5.9, 1.4, 1.4], ['poster_balloon', 8.6, 1.15, 1.15]]) {
    boxAt(w + 0.13, h + 0.13, 0.06, x, 3.6, -W + 0.03, std(0xf3ead7), walls.zn);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), std(0xffffff, { map: tex(n) })); p.position.set(x, 3.6, -W + 0.07); walls.zn.add(p);
  }
  fput('shelf', -1, -W, 0, { y: 14.5, parent: walls.zn });
  const SY = 14.5 * F + 0.07;
  put('rocket', -1.7, -W + 0.26, 0.6, { y: SY, s: 0.22, parent: walls.zn }); put('book_row', -0.85, -W + 0.3, 0, { y: SY, s: 0.2, parent: walls.zn }); put('ring_stacker', 0, -W + 0.26, 0, { y: SY, s: 0.26, parent: walls.zn });
  for (const [x, y, s] of [[-6.6, 4.1, 1], [-4.8, 5.0, 0.7], [-8.4, 5.2, 0.9], [3.3, 5.1, 0.6], [-2.6, 5.5, 0.8], [7.3, 5.0, 0.7], [-9.2, 3.5, 0.6], [4.4, 5.8, 0.5]])
    put('star', x, -W, 0, { y, s: s * 0.5, parent: walls.zn }).rotation.z = (x * 7) % 1;
  // 右の壁：机・本だな
  fallers.desk = fput('desk_small', W, -5.5, -HP, { parent: walls.xp });
  put('desk_lamp', W - 0.7, -6.6, 2.2, { y: 7.7 * F, s: 0.35, parent: walls.xp }); put('book_row', W - 0.45, -5.3, -HP, { y: 7.7 * F, s: 0.24, parent: walls.xp });
  put('globe', W - 0.8, -4.4, 0, { y: 7.7 * F, s: 0.26, parent: walls.xp });
  fallers.bookcase = fput('bookcase', W, 4, -HP, { parent: walls.xp });
  // 手前の壁：ドア
  fput('door', 4.5, W, Math.PI, { parent: walls.zp });
  buildDream();
  applyMood(); startGame();
}, undefined, (e) => { document.getElementById('hint').textContent = '素材の読み込みに失敗しました：' + e; });

// ---------- 壁の外の「夢の世界」（仮の地面と少しの飾り。壁が倒れるまでは見せない） ----------
const dreamGroup = new THREE.Group(); dreamGroup.visible = false; scene.add(dreamGroup);
const floaters = [];
function buildDream() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512; const g = cv.getContext('2d');
  g.fillStyle = '#3a2d78'; g.fillRect(0, 0, 512, 512);
  const cols = ['#6a58c8', '#c77dd8', '#4fa3d8', '#f2a6c8', '#7fd0d8'];
  for (let i = 0; i < 70; i++) { const x = Math.random() * 512, y = Math.random() * 512, r = 30 + Math.random() * 90, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, cols[i % cols.length]); gr.addColorStop(1, 'rgba(58,45,120,0)'); g.globalAlpha = 0.4; g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
  g.globalAlpha = 1; g.fillStyle = '#fff';
  for (let i = 0; i < 160; i++) { g.globalAlpha = 0.3 + Math.random() * 0.6; g.beginPath(); g.arc(Math.random() * 512, Math.random() * 512, 0.6 + Math.random() * 1.6, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; t.repeat.set(5, 5);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), std(0xffffff, { map: t, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.position.y = -0.06; ground.receiveShadow = true; dreamGroup.add(ground);
  const cloudMat = std(0xf4f0ff, { emissive: 0x8f86d8, emissiveIntensity: 0.5, roughness: 1 }), sph = new THREE.SphereGeometry(1, 18, 12);
  for (let i = 0; i < 18; i++) {
    const a = i / 18 * Math.PI * 2 + Math.random() * 0.25, r = 20 + Math.random() * 14, c = new THREE.Group(), s = 1.1 + Math.random() * 1.3;
    for (const [x, y, z, k] of [[0, 0.5, 0, 1], [1.1, 0.35, 0.1, 0.75], [-1.0, 0.3, -0.1, 0.7], [0.3, 0.9, 0.2, 0.6], [1.9, 0.2, 0, 0.45]]) { const m = new THREE.Mesh(sph, cloudMat); m.position.set(x, y, z); m.scale.set(k, k * 0.8, k * 0.8); c.add(m); }
    c.scale.setScalar(s); c.rotation.y = Math.random() * 6.28; c.position.set(Math.cos(a) * r, i % 3 ? 0 : 2 + Math.random() * 3, Math.sin(a) * r); dreamGroup.add(c);
    floaters.push({ o: c, y0: c.position.y, ph: Math.random() * 6.28, amp: 0.2, spin: 0 });
  }
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * Math.PI * 2 + 0.2 + Math.random() * 0.25, r = 17 + Math.random() * 14, m = put('star', Math.cos(a) * r, Math.sin(a) * r, 0, { y: 1.5 + Math.random() * 5, s: 1.6 + Math.random() * 2, parent: dreamGroup });
    floaters.push({ o: m, y0: m.position.y, ph: Math.random() * 6.28, amp: 0.45, spin: 0.25 + Math.random() * 0.3 });
  }
  const moon = new THREE.Mesh(new THREE.SphereGeometry(3.2, 24, 16), new THREE.MeshBasicMaterial({ color: 0xfff2c0 })); moon.position.set(-30, 7, -30); dreamGroup.add(moon);
  halo(-30, 7, -30, 16, new THREE.Color(0xfff2c0).multiplyScalar(0.4), dreamGroup);
}
const DREAM_BG = new THREE.Color(0x1d1548), DREAM_TINT = [0.95, 0.78, 1.25], DREAM_DIM = 0.62;

// ---------- 暗さの切り替え ----------
function applyMood() {
  const M = MOODS[mood];
  scene.background.set(M.bg); renderer.toneMappingExposure = M.exposure;
  hemi.color.set(M.hemi[0]); hemi.groundColor.set(M.hemi[1]); hemi.intensity = M.hemi[2];
  key.color.set(M.key[0]); key.intensity = M.key[1];
  U.uDim.value = M.dim; U.uInside.value = M.inside || 1; U.uTint.value.setRGB(...M.tint); U.uMoonCol.value.setRGB(...M.moon);
  if (named.windowView) named.windowView.color.setScalar(mood === 'eerie' ? 0.8 : 1);
}

const plusTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = 'rgba(20,30,60,0.55)'; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fill(); g.strokeStyle = '#dff2ff'; g.lineWidth = 6; g.stroke();
  g.lineWidth = 12; g.lineCap = 'round'; g.beginPath(); g.moveTo(64, 36); g.lineTo(64, 92); g.moveTo(36, 64); g.lineTo(92, 64); g.stroke(); return new THREE.CanvasTexture(cv); })();
const plus = [0, 1, 2, 3].map(() => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: plusTex, depthTest: false, transparent: true })); s.scale.setScalar(3); s.renderOrder = 9; s.visible = false; scene.add(s); return s; });

// =====================================================================
// ここから遊びの中身（おためし箱 v11 のルールを部屋の盤面に載せたもの）
// =====================================================================
const NIGHTS = 10, DREAM_MAX = 20;
const EXPAND_AFTER = [1, 2, 3, 4];   // この夜が明けたら盤を広げる（四方へ1回ずつ、向きは選ぶ）
const FALL_AFTER = 5;                // この夜（掃除機）のあと、四方の壁が倒れて夢の世界まで盤になる
const MID_BOSS = 5, BIG_BOSS = 10;
const RES = 4;                                   // 道探し用の細かい目（1マスを4分割）
const GX0 = FULL.x0 - 1, GX1 = FULL.x1 + 1, GZ0 = FULL.z0 - 1, GZ1 = FULL.z1 + 1;
const GW = (GX1 - GX0) * RES, GH = (GZ1 - GZ0) * RES, CW = GX1 - GX0, CH = GZ1 - GZ0;
const ER = 0.13, MAX_E = 300;
const KINDS = [
  { name: '臆病', hate: 2.5, size: 0.82, color: [1.25, 1.4, 1.9] },
  { name: 'ふつう', hate: 1, size: 1, color: [1, 1, 1] },
  { name: '勇敢', hate: 0.3, size: 1.2, color: [1.9, 0.55, 0.5] },
];
const VAR = 3, FIELDS = KINDS.length * VAR;
const SHAPES = { b1: [[0, 0]], b2: [[0, 0], [1, 0]], b3: [[-1, 0], [0, 0], [1, 0]], bL: [[0, 0], [1, 0], [0, 1]] };
const TOOLS = [['tower', '🧸 弓くま'], ['cannon', '🤖 大砲ロボ'], ['drum', '🥁 たいこ'], ['light', '💡 明かり'], ['b1', '■'], ['b2', '■■'], ['b3', '■■■'], ['bL', '▙ L字'], ['rot', '⟳ 回す'], ['erase', '🗑 けす']];
// おもちゃ（撃つもの）：道具の名前 → 種類・模型・値段
const TOYS = { tower: { kind: 'bow', model: 'turret_bear', scale: 0.8, cost: 12, step: 5 }, cannon: { kind: 'cannon', model: 'turret_robot', scale: 0.8, cost: 24, step: 6 }, drum: { kind: 'drum', model: 'drum', scale: 0.4, cost: 18, step: 5 } };
const TOY_OF = { bow: 'tower', cannon: 'cannon', drum: 'drum' };
const BUY = { tower: 1, cannon: 1, drum: 1, light: 1, b1: 1, b2: 1, b3: 1, bL: 1 };
// 明かりの効き目（見比べ用に切り替えられる）
const LIGHT_MODES = [
  ['weak', '弱らせる', '明かりの中の虫は、足がおそくなり、矢がよく効きます。'],
  ['reveal', '暴く', '暗がりの虫は影だけで、矢がよく外れます。明かりの中では姿と体力が見え、矢がふつうに当たります。'],
  ['avoid', 'よける', '虫は明かりを嫌って、よけて通ります（v1と同じ）。'],
  ['none', 'なし', '明かりを使わない遊び方です。'],
];
const TWO_GATES_FROM = 3, THREE_GATES_FROM = 9;        // この夜から入り口が2か所・3か所になる（場所は毎晩かわる）
const BLOCK_H = 0.6, BLOCK_TOP_FEE = 4, TWIST = 1;
// 床に置いてある物：[モデル, 左上のマスx, z, 幅, 奥行, {s:縮尺, ry:向き, top:上に置ける高さ}]
const PROPS = [
  // 最初の12×12（まんなかの 6×4 はベッドとそのまわりで、置けない）
  ['book_red', 3, 2, 2, 3, { top: 0.43 }], ['slipper', -5, 3, 1, 2, { s: 0.85 }], ['ball', -4, -5, 1, 1, { s: 0.6 }],
  ['toy_car', 4, -4, 1, 2, { s: 0.75 }], ['ring_stacker', -5, -1, 1, 1, { s: 0.58 }], ['mug', 1, -5, 1, 1, { s: 0.75, ry: Math.PI / 2 }],
  // x0 側へ広げた先
  ['book_blue', -9, -2, 2, 3, { top: 0.43 }], ['teddy', -9, 3, 2, 2, { s: 0.85, ry: 0.6 }],
  // x1 側
  ['book_green', 7, -1, 2, 3, { top: 0.43 }], ['drum', 6, -5, 2, 2, {}],
  // z0 側
  ['notebook', -2, -9, 2, 3, { top: 0.21 }], ['robot', 2, -8, 2, 1, {}],
  // z1 側
  ['book_stack', 1, 6, 2, 3, { s: 0.78, top: 1.29 }], ['pencil_case', -4, 6, 1, 3, {}],
  // 角
  ['mug', -8, -8, 1, 1, { s: 0.75 }], ['ball', 7, -8, 1, 1, { s: 0.6 }], ['ring_stacker', -8, 7, 1, 1, { s: 0.58 }], ['toy_car', 7, 6, 1, 2, { s: 0.75, ry: 3 }],
  // 壁ぎわ（壁が倒れたあとに盤へ入る）
  ['nightstand', -11, -11, 2, 2, { s: 0.3 }], ['toy_chest', -3, 9, 2, 2, { s: 0.24, ry: Math.PI }], ['rocking_horse', -7, 10, 2, 1, { s: 0.4 }], ['chair', 9, -3, 1, 1, { s: 0.22, ry: Math.PI / 2 }],
  ['globe', 9, 8, 2, 1, { s: 0.55 }], ['rocket', -10, 1, 1, 1, { s: 0.5 }], ['slipper', 2, -11, 1, 2, { s: 0.85, ry: 0.3 }],
];
const MIX = [null, [0, 0], [15, 0], [25, 0], [20, 10], [25, 10], [20, 20], [70, 5], [10, 45], [35, 30], [30, 30]];   // 夜ごとの [速い虫%, ふとっちょ%]。夜7は速い虫の夜、夜8はふとっちょの夜
const BONUS = { x0: '本の高台', x1: '本の高台', z0: 'ノートの高台', z1: '高い本の山' };
const SLIDERS = [
  ['tilt', '視点の傾き(度)', 0, 70, 1, 52], ['spin', '視点の回転(度)', 0, 90, 5, 45], ['slow', '置くときの時間の速さ', 0.1, 1, 0.1, 0.3],
  ['count', '夜1の敵の数', 10, 150, 5, 20], ['countAdd', '夜ごとに増える数', 0, 60, 1, 12], ['rate', '湧く勢い(匹/秒)', 1, 20, 0.5, 2.5], ['hpAdd', '夜ごとに増える体力', 0, 2, 0.1, 0.6], ['packGap', '群れと群れの間(秒)', 0, 20, 1, 8], ['shardPer', '1匹たおすともらえるかけら', 1, 5, 1, 2],
  ['gaugeNeed', '夜中の3択：最初に要る数(0でなし)', 0, 150, 5, 45], ['gaugeAdd', '夜中の3択：1回ごとに増える数', 0, 40, 5, 10], ['bigBossHp', '大ボスの体力', 100, 2000, 50, 420],
  ['spawnW', '湧き口の広さ', 1, 8, 0.5, 4], ['speed', '敵の速さ', 0.2, 2.5, 0.05, 0.6], ['hp', '敵の体力', 1, 10, 1, 3],
  ['startShards', '最初のかけら', 20, 200, 5, 70], ['bossHp', 'ボスの体力', 20, 400, 10, 120], ['weakSpeed', '弱らせる：速さ×', 0.2, 1, 0.1, 0.6], ['weakDmg', '弱らせる：矢の効き×', 1, 3, 0.25, 1.5], ['miss', '暴く：暗がりで外れる(%)', 0, 100, 5, 50],
  ['range', '弓の届く範囲', 1, 4, 0.1, 2.2], ['fire', '弓の連射(発/秒)', 0.5, 5, 0.5, 2], ['highRange', '高台 弓の射程×', 1, 2, 0.1, 1.4], ['highDmg', '高台 弓の威力×', 0.2, 1, 0.1, 0.5],
  ['lightR', '明かりの範囲', 0.6, 2.5, 0.1, 1.9], ['lightHate', '明かりの嫌がり度', 0, 20, 1, 11], ['highLightR', '高台 明かり範囲×', 1, 2, 0.1, 1.5], ['highHate', '高台 明かり強さ×', 0.2, 1, 0.1, 0.5],
  ['spread', '個体差の幅', 0, 2, 0.1, 0.8], ['timid', '臆病な子(%)', 0, 100, 5, 40], ['brave', '勇敢な子(%)', 0, 100, 5, 10], ['crowd', '混雑の嫌がり度', 0, 5, 0.25, 1.5],
];
const P = {};
for (const s of SLIDERS) P[s[0]] = s[5];
const SAVE_KEY = 'toy-td-yoru11-tune';   // 10夜版で初期値が変わったので、保存先も新しくする
try { const sv = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); for (const [k, , min, max] of SLIDERS) if (typeof sv[k] === 'number' && sv[k] >= min && sv[k] <= max) P[k] = sv[k]; } catch (e) { /* 初期値のまま */ }
const saveTune = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(P)); } catch (e) { /* 無視 */ } };

// ---------- 状態 ----------
const B = { ...START };                          // いまの盤面（マス単位）
let gateDefs = [{ edge: 'z1', f: 0.5 }];          // その夜の湧き口：どの辺の、どのあたりか。毎晩ランダムに変わる
let night = 1, phase = 'load', dream = DREAM_MAX; // phase: load / prep / wave / expand / win / lose
let shards = 0, missCount = 0, uiDirty = false, waveClock = 0;
const mods = { range: 0, fire: 1, lightR: 1, blockCost: 2, lightCost: 8, highDmg: 0, topFee: BLOCK_TOP_FEE,
  toys: { bow: false, cannon: false, drum: false }, bowDmg: 0, cannonDmg: 1, cannonFire: 1, splash: 0, drumR: 0, drumDmg: 1, drumFire: 1,
  pierce: false, multi: false, sticky: false, burst: false, star: false, drumStun: false, dazzle: false, warm: false, sun: false, spiky: false, scav: false, shield: 0 };
let gauge = 0, gaugeNeed = 0, midCount = 0, midChoice = false, nightShield = 0, picks = 0;
const LMODE_KEY = 'toy-td-yoru-light';
let lightMode = 'weak'; try { const m = localStorage.getItem(LMODE_KEY); if (LIGHT_MODES.some((x) => x[0] === m)) lightMode = m; } catch (e) { /* 初期値のまま */ }
const hateOn = () => (lightMode === 'avoid' ? 1 : 0);
let tool = null, rot = 0, timeScale = 1, paused = false;
let items = [], foes = [], arrows = [], fields = [];
let toSpawn = 0, spawnAcc = 0, killed = 0, litCount = 0, clock = 0, nextColor = 0;
const solid = new Uint8Array(CW * CH);
const dummy = new THREE.Object3D(), tmpColor = new THREE.Color();
const flat = (c, opacity) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity, depthWrite: false });

// ---------- 置く前のお試し表示など ----------
const ghostCells = [];
for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.94), flat(0x5fb878, 0.6)); m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 7; scene.add(m); ghostCells.push(m); }
const ringGeo = new THREE.RingGeometry(0.97, 1, 64), discGeo = new THREE.CircleGeometry(1, 48);
const makeRing = (color, opacity) => { const m = new THREE.Mesh(ringGeo, flat(color, opacity)); m.rotation.x = -Math.PI / 2; m.renderOrder = 7; return m; };
const ghostRing = makeRing(0xffffff, 0.9); ghostRing.visible = false; scene.add(ghostRing);
const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,225,140,0.75)'); gr.addColorStop(0.5, 'rgba(255,215,120,0.34)'); gr.addColorStop(1, 'rgba(255,215,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const arrowMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.05, 0.34), new THREE.MeshBasicMaterial({ color: 0xfff2b0 }), 300);
const markMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_E);
const MARK_Y = new THREE.Color(0xffd23a), MARK_B = new THREE.Color(0x8fd8ff), LIT = new THREE.Color(2.2, 1.9, 1.0);
const pathDots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.09, 10), flat(0xffffff, 0.9), 900);
const pulseMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.15, 12), flat(0xfff3c4, 0.95), 80);
let routePaths = [], pulseT = 0;
const routeDots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.075, 10), flat(0xe6d4ff, 0.3), 900);   // いまの通り道（いつも薄く見せる）
const hpMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.04, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff6a6a }), MAX_E * 5);
const SHADOW = new THREE.Color(0.02, 0.02, 0.04), FASTCOL = new THREE.Color(1.9, 1.7, 0.45), FATCOL = new THREE.Color(1.5, 0.6, 1.9);
// 湧き口の矢印（内側へ流れる）
const chevGeo = new THREE.BufferGeometry(); chevGeo.setAttribute('position', new THREE.Float32BufferAttribute([0.38, 0, 0, -0.22, 0, 0.42, -0.02, 0, 0, 0.38, 0, 0, -0.02, 0, 0, -0.22, 0, -0.42], 3));
const chevMat = new THREE.MeshBasicMaterial({ color: 0xff8be0, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
const chevrons = new THREE.Group(); for (let i = 0; i < 27; i++) { const m = new THREE.Mesh(chevGeo, chevMat); m.renderOrder = 8; chevrons.add(m); } scene.add(chevrons);
// 守れている範囲（置くときだけ、色でうっすら見せる）
const COVER_PX = 16, coverCv = document.createElement('canvas'); coverCv.width = (GX1 - GX0) * COVER_PX; coverCv.height = (GZ1 - GZ0) * COVER_PX;
const coverTex = new THREE.CanvasTexture(coverCv);
const coverMesh = new THREE.Mesh(new THREE.PlaneGeometry(GX1 - GX0, GZ1 - GZ0), new THREE.MeshBasicMaterial({ map: coverTex, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
coverMesh.rotation.x = -Math.PI / 2; coverMesh.position.set((GX0 + GX1) / 2, 0.035, (GZ0 + GZ1) / 2); coverMesh.renderOrder = 5; coverMesh.visible = false; scene.add(coverMesh);
function refreshCover() {
  const g = coverCv.getContext('2d'); g.clearRect(0, 0, coverCv.width, coverCv.height); g.fillStyle = '#0a3cff';
  g.save(); g.beginPath(); g.rect((B.x0 - GX0) * COVER_PX, (B.z0 - GZ0) * COVER_PX, (B.x1 - B.x0) * COVER_PX, (B.z1 - B.z0) * COVER_PX); g.clip();
  for (const it of items) if (it.type === 'tower') { g.beginPath(); g.arc((cx0(it) - GX0) * COVER_PX, (cz0(it) - GZ0) * COVER_PX, towerRange(it) * COVER_PX, 0, 7); g.fill(); }
  g.restore(); coverTex.needsUpdate = true;
}
for (const m of [arrowMesh, markMesh, pathDots, routeDots, hpMesh, pulseMesh]) { m.count = 0; m.frustumCulled = false; m.renderOrder = 8; scene.add(m); }
const gateGlows = [0, 1, 2].map(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), flat(0xc070ff, 0.4)); m.rotation.x = -Math.PI / 2; m.renderOrder = 6; scene.add(m); return m; });
const zoneMesh = new THREE.Mesh(new THREE.PlaneGeometry(BED.x1 - BED.x0 + 2, BED.z1 - BED.z0 + 2), flat(0xff9ec4, 0.08));
const gateBeams = [0, 1, 2].map(() => { const b = halo(0, 3.4, 0, 1, new THREE.Color(0xff8be0), scene); b.scale.set(1.8, 7.5, 1); b.renderOrder = 8; b.visible = false; return b; });   // 湧き口に立つ光の柱（遠くからでも見える） zoneMesh.rotation.x = -Math.PI / 2; zoneMesh.renderOrder = 5; scene.add(zoneMesh);
let bugParts = [];   // 敵（ホコリ虫）をまとめて描くための部品

const BLOCK_COLORS = [0xe8615a, 0xf4b942, 0x5fb878, 0x4f9dde, 0xb07cd8];
const clonePatched = (m) => { const c = m.clone(); c.userData = { ...c.userData, patched: false }; return patch(c); };
const blockPaints = [];
function blockModel(x, z, ci) { // おもちゃの積み木（上の模様3種・向きはマスごとに決まる）
  const n = BLOCK_COLORS.length, k = ((ci % n) + n) % n, m = props['toy_block_' + 'abc'[(((x * 7 + z * 13) % 3) + 3) % 3]].clone();
  if (!blockPaints[k]) { blockPaints[k] = clonePatched(named.block_paint); blockPaints[k].color.set(BLOCK_COLORS[k]); }
  m.traverse((o) => { if (o.isMesh && o.material.name === 'block_paint') o.material = blockPaints[k]; });
  m.rotation.y = ((((x * 3 + z * 5) % 4) + 4) % 4) * Math.PI / 2; m.position.set(x + 0.5, 0, z + 0.5); return m;
}
// 味方のおもちゃの足元で光る輪（飾りのおもちゃと見分けるため）
const allyTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,0.16)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.1)'); gr.addColorStop(0.74, 'rgba(255,255,255,1)'); gr.addColorStop(0.8, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); g.fillStyle = '#fff';
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g.beginPath(); g.arc(64 + Math.cos(a) * 47, 64 + Math.sin(a) * 47, 5, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const allyMat = new THREE.MeshBasicMaterial({ map: allyTex, color: 0xffdf9a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
const allyGeo = new THREE.PlaneGeometry(1, 1);
function allyBase(it, size) { const m = new THREE.Mesh(allyGeo, allyMat); m.rotation.x = -Math.PI / 2; m.position.y = 0.05; m.scale.setScalar(it.high ? Math.min(size, 1.12) : size); m.renderOrder = 5; it.base = m; return m; }
// 飾りのおもちゃ（床の障害物）は暗めの色にする
const dimMats = new Map();
function dimmed(m) { if (!m.isMeshStandardMaterial) return m; if (!dimMats.has(m)) { const c = clonePatched(m); c.color.multiplyScalar(0.5); c.emissiveIntensity *= 0.2; dimMats.set(m, c); } return dimMats.get(m); }
function shadow(o) { o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }
function buildMesh(it) {
  const g = new THREE.Group(), [cx, cz] = it.cells[0];
  if (it.type === 'tower') {
    { const T = TOYS[TOY_OF[it.kind]]; it.model = props[T.model].clone(); it.model.scale.setScalar(T.scale); it.s0 = T.scale; g.add(it.model); g.add(allyBase(it, 1.32)); }
    if (it.kind === 'drum') { it.wave = makeRing(0xffe08a, 0.9); it.wave.position.y = 0.06 - it.high; it.wave.visible = false; g.add(it.wave); }
    it.ring = makeRing(0x9fd0ff, 0.8); it.ring.position.y = 0.03 - it.high; it.ring.visible = false; g.add(it.ring);
    g.position.set(cx + 0.5, it.high, cz + 0.5);
  } else if (it.type === 'light') {
    const m = props.mushroom_light.clone(); m.scale.setScalar(0.45); g.add(m); it.model = m; g.add(allyBase(it, 0.95));
    it.disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); it.disc.rotation.x = -Math.PI / 2; it.disc.position.y = 0.03 - it.high; it.disc.renderOrder = 4; g.add(it.disc);
    g.position.set(cx + 0.5, it.high, cz + 0.5);
  } else if (it.type === 'block') {
    for (const [x, z] of it.cells) g.add(blockModel(x, z, it.color));
    shadow(g);
  } else if (it.type === 'prop') {
    const m = props[it.kind].clone(); if (it.o.s) m.scale.setScalar(it.o.s); m.rotation.y = it.o.ry || 0; g.add(m);
    if (!it.o.top) m.traverse((o) => { if (o.isMesh) o.material = dimmed(o.material); });   // 高台（本・ノート）は使う物なのでそのまま
    g.position.set(it.x0 + it.w / 2, 0, it.z0 + it.d / 2);
  }
  it.mesh = g; scene.add(g); refreshItemLook(it);
}
const towerRange = (it) => (it.kind === 'drum' ? 1.6 + mods.drumR : P.range + mods.range + (it.kind === 'cannon' ? 0.4 : 0)) * (it.high ? P.highRange : 1);
const towerDmg = (it) => (it.kind === 'cannon' ? 2 * mods.cannonDmg : it.kind === 'drum' ? mods.drumDmg : 1 + mods.bowDmg) * (it.high ? Math.min(1, P.highDmg + mods.highDmg) : 1);
const towerFire = (it) => (it.kind === 'cannon' ? 0.6 * mods.cannonFire : it.kind === 'drum' ? 0.9 * mods.drumFire : P.fire * mods.fire) * (mods.warm && it.warm ? 1.25 : 1);
const CANNON_SPLASH = 0.9;
const lightR = (it) => P.lightR * mods.lightR * (it.high ? P.highLightR : 1), lightPow = (it) => (it.high ? P.highHate : 1);
const towerCount = (kind) => items.filter((it) => it.type === 'tower' && it.kind === kind).length;
function costOf(t) { // 弓くま・大砲ロボは置くほど高くなる
  if (TOYS[t]) return TOYS[t].cost + TOYS[t].step * towerCount(TOYS[t].kind);
  if (t === 'light') return mods.lightCost;
  return SHAPES[t].length * mods.blockCost;
}
function refreshItemLook(it) {
  if (it.type === 'tower') it.ring.scale.setScalar(towerRange(it));
  if (it.type === 'light') { it.disc.scale.setScalar(lightR(it)); it.disc.material.opacity = it.high ? Math.max(0.35, P.highHate) : 1; it.disc.visible = lightMode !== 'none'; }
}
const cx0 = (it) => it.cells[0][0] + 0.5, cz0 = (it) => it.cells[0][1] + 0.5;
const inBoardCell = (x, z) => x >= B.x0 && x < B.x1 && z >= B.z0 && z < B.z1;
const isActive = (it) => it.type !== 'prop' || it.cells.every(([x, z]) => inBoardCell(x, z));
const isSolid = (it) => (it.type === 'prop' || it.type === 'block') && isActive(it);

// ---------- 湧き口と、通れる場所 ----------
const EDGE_IN = { x0: [1, 0], x1: [-1, 0], z0: [0, 1], z1: [0, -1] };   // 辺から内側への向き
function gates() { // { edge, a, b }：辺に沿った範囲
  return gateDefs.map(({ edge, f }) => { const xs = edge[0] === 'x', lo = (xs ? B.z0 : B.x0) + 0.5, hi = (xs ? B.z1 : B.x1) - 0.5, w = Math.min(P.spawnW, hi - lo), a = lo + (hi - lo - w) * f; return { edge, a, b: a + w }; });
}
const gateCount = (n) => (n >= THREE_GATES_FROM ? 3 : n >= TWO_GATES_FROM ? 2 : 1);
function rollGates() { // 四方のどこか。同じ夜の入り口は別々の辺にする
  for (let tries = 0; tries < 30; tries++) {
    gateDefs = ['x0', 'x1', 'z0', 'z1'].map((e) => [Math.random(), e]).sort((a, b) => a[0] - b[0]).slice(0, gateCount(night)).map(([, edge]) => ({ edge, f: Math.random() }));
    if (pathStillOpen(null, true)) break;   // 床の物で入り口がふさがる場所は選び直す
  }
}
const gatePos = (g, t, d) => (g.edge === 'x0' ? [B.x0 - d, t] : g.edge === 'x1' ? [B.x1 + d, t] : g.edge === 'z0' ? [t, B.z0 - d] : [t, B.z1 + d]);
const noBuild = (cx, cz) => cx >= BED.x0 - 1 && cx < BED.x1 + 1 && cz >= BED.z0 - 1 && cz < BED.z1 + 1;   // ベッドのまわり1マスには置けない
function inGate(x, z, g) {
  if (g.edge === 'x0') return x < B.x0 && x > B.x0 - 1 && z > g.a && z < g.b;
  if (g.edge === 'x1') return x >= B.x1 && x < B.x1 + 1 && z > g.a && z < g.b;
  if (g.edge === 'z0') return z < B.z0 && z > B.z0 - 1 && x > g.a && x < g.b;
  return z >= B.z1 && z < B.z1 + 1 && x > g.a && x < g.b;
}
const inBed = (x, z, m = 0) => x > BED.x0 - m && x < BED.x1 + m && z > BED.z0 - m && z < BED.z1 + m;
const passable = (x, z, gs) => (x > B.x0 && x < B.x1 && z > B.z0 && z < B.z1) || gs.some((g) => inGate(x, z, g));
const nodeX = (i) => GX0 + (i + 0.5) / RES, nodeZ = (j) => GZ0 + (j + 0.5) / RES;
const ni = (x) => Math.min(GW - 1, Math.max(0, Math.floor((x - GX0) * RES))), nj = (z) => Math.min(GH - 1, Math.max(0, Math.floor((z - GZ0) * RES)));
const cellIdx = (cx, cz) => (cz - GZ0) * CW + (cx - GX0);
function blockedNodes(extraCells, skipBlocks) {
  const b = new Uint8Array(GW * GH), g = gates();
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) if (!passable(nodeX(i), nodeZ(j), g)) b[j * GW + i] = 1;
  const mark = (cx, cz) => { for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) b[((cz - GZ0) * RES + j) * GW + (cx - GX0) * RES + i] = 1; };
  for (const it of items) if (isSolid(it) && !(skipBlocks && it.type === 'block')) for (const [x, z] of it.cells) mark(x, z);
  if (extraCells) for (const [x, z] of extraCells) mark(x, z);
  return b;
}
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
function canStep(b, i, j, di, dj) {
  const a = i + di, c = j + dj;
  if (a < 0 || c < 0 || a >= GW || c >= GH || b[c * GW + a]) return false;
  if (di && dj && (b[j * GW + a] || b[c * GW + i])) return false;
  return true;
}
// ベッドまでの遠さを、全部の点に書いておく
const heapV = new Float64Array(GW * GH * 4), heapK = new Int32Array(GW * GH * 4);
function dijkstra(b, cost) {
  const d = new Float64Array(GW * GH).fill(Infinity); let n = 0;
  const push = (v, k) => { let c = n++; while (c > 0) { const p = (c - 1) >> 1; if (heapV[p] <= v) break; heapV[c] = heapV[p]; heapK[c] = heapK[p]; c = p; } heapV[c] = v; heapK[c] = k; };
  const pop = () => { const v = heapV[--n], k = heapK[n]; let p = 0; for (;;) { let l = p * 2 + 1; if (l >= n) break; if (l + 1 < n && heapV[l + 1] < heapV[l]) l++; if (heapV[l] >= v) break; heapV[p] = heapV[l]; heapK[p] = heapK[l]; p = l; } heapV[p] = v; heapK[p] = k; };
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) { const k = j * GW + i; if (!b[k] && inBed(nodeX(i), nodeZ(j))) { d[k] = 0; push(0, k); } }
  while (n > 0) {
    const v = heapV[0], k = heapK[0]; pop(); if (v !== d[k]) continue;
    const i = k % GW, j = (k / GW) | 0;
    for (const [di, dj, len] of NB) {
      if (!canStep(b, i, j, di, dj)) continue;
      const nk = (j + dj) * GW + i + di, nv = v + len * (cost[nk] + cost[k]) * 0.5;
      if (nv < d[nk] && n < heapV.length) { d[nk] = nv; push(nv, nk); }
    }
  }
  return d;
}
const ONES = new Float32Array(GW * GH).fill(1);
function pathStillOpen(extraCells, skipBlocks) {
  const b = blockedNodes(extraCells, skipBlocks), d = dijkstra(b, ONES);
  for (let k = 0; k < d.length; k++) if (!b[k] && d[k] === Infinity) return false;
  return true;
}
const wobble = (x, z, s) => Math.sin(x * 1.7 + s * 2.1) * Math.cos(z * 1.3 + s * 3.7) + Math.sin((x + z) * 0.9 + s * 5.3) * 0.6;
let bossField = null;
const nearBlock = new Uint8Array(GW * GH);
let baseB = null, baseNear = null, lightAmt = new Float32Array(GW * GH), dens = new Float32Array(GW * GH), fieldTurn = 0, fieldClock = 0;
function buildField(f) {
  const kind = KINDS[(f / VAR) | 0], hate = hateOn() * P.lightHate * kind.hate * Math.exp(P.spread * ((f % VAR) - 1)), crowd = P.crowd * 0.5;
  const cost = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i; if (baseB[k]) continue;
    cost[k] = 1 + 0.35 * (wobble(nodeX(i), nodeZ(j), f + 1) * 0.5 + 0.8) + baseNear[k] * 0.6 + lightAmt[k] * hate + dens[k] * crowd;
  }
  fields[f] = dijkstra(baseB, cost);
}
function rebuildFields() {
  const b = baseB = blockedNodes();
  solid.fill(0);
  for (const it of items) if (isSolid(it)) for (const [x, z] of it.cells) solid[cellIdx(x, z)] = 1;
  const lights = lightMode === 'none' ? [] : items.filter((it) => it.type === 'light');
  baseNear = new Uint8Array(GW * GH); lightAmt = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i; if (b[k]) continue; const x = nodeX(i), z = nodeZ(j);
    for (const [di, dj] of NB) { const a = i + di, c = j + dj; if (a >= 0 && c >= 0 && a < GW && c < GH && b[c * GW + a]) baseNear[k] = 1; }
    for (const L of lights) { const v = lightPow(L) * (1 - Math.hypot(x - cx0(L), z - cz0(L)) / lightR(L)); if (v > lightAmt[k]) lightAmt[k] = v; }
  }
  for (let f = 0; f < FIELDS; f++) buildField(f);
  // 湧き口のしるし（暗がりの紫のもや）
  const gs = gates();
  gateGlows.forEach((gl, i) => {
    const g = gs[i]; gl.userData.on = !!g; if (!g) return; const mid = (g.a + g.b) / 2, len = g.b - g.a, [px, pz] = gatePos(g, mid, 0.6);
    if (g.edge[0] === 'z') gl.scale.set(len, 1.6, 1); else gl.scale.set(1.6, len, 1);
    gl.position.set(px, 0.04, pz); gateBeams[i].position.set(px, 3.4, pz);
  });
  zoneMesh.position.set((BED.x0 + BED.x1) / 2, 0.05, (BED.z0 + BED.z1) / 2);
  { const bb = blockedNodes(); for (const it of items) if (it.type === 'block') for (const [x, z] of it.cells) for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) bb[((z - GZ0) * RES + j) * GW + (x - GX0) * RES + i] = 0; bossField = dijkstra(bb, ONES); }
  for (const it of items) if (it.type === 'tower') it.warm = lights.some((L) => Math.hypot(cx0(it) - cx0(L), cz0(it) - cz0(L)) < lightR(L));
  nearBlock.fill(0);
  for (const it of items) if (it.type === 'block') for (const [x, z] of it.cells) for (let j = -2; j < RES + 2; j++) for (let i = -2; i < RES + 2; i++) { const a = (x - GX0) * RES + i, c = (z - GZ0) * RES + j; if (a >= 0 && c >= 0 && a < GW && c < GH) nearBlock[c * GW + a] = 1; }
  trace(null, null, routeDots); refreshCover();
}
function refreshCrowd(dt) { // 混み具合を見ながら少しずつ道を選び直す
  if (!foes.length) return;
  fieldClock += dt; if (fieldClock < 0.15) return; fieldClock = 0;
  dens.fill(0);
  if (P.crowd > 0) for (const e of foes) {
    if (e.dying || e.approach) continue;
    const ci = ni(e.x), cj = nj(e.z);
    for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) {
      if (i < 0 || j < 0 || i >= GW || j >= GH) continue;
      const w = 1 - Math.hypot(nodeX(i) - e.x, nodeZ(j) - e.z) / 0.55; if (w > 0) dens[j * GW + i] += w;
    }
  }
  for (let n = 0; n < 2; n++) { buildField(fieldTurn); fieldTurn = (fieldTurn + 1) % FIELDS; }
}

// ---------- 置く・消す ----------
const covers = (it, cx, cz) => it.cells.some(([x, z]) => x === cx && z === cz);
const propAt = (cx, cz) => items.find((it) => it.type === 'prop' && isActive(it) && covers(it, cx, cz));
const occupantAt = (cx, cz) => items.find((it) => it.type !== 'prop' && it.type !== 'block' && covers(it, cx, cz)) || items.find((it) => it.type === 'block' && covers(it, cx, cz));   // 積み木の上に何かあれば、そちらが先
const itemAt = (cx, cz) => occupantAt(cx, cz) || propAt(cx, cz);
function cellsFor(t, cx, cz) {
  if (!SHAPES[t]) return [[cx, cz]];
  return SHAPES[t].map(([x, z]) => { for (let r = 0; r < rot; r++) [x, z] = [-z, x]; return [cx + x, cz + z]; });
}
function canPlace(t, cx, cz) {
  const cells = cellsFor(t, cx, cz); let high = 0, onBlock = false;
  if (t === 'light' && lightMode === 'none') return { ok: false, cells, why: '明かり「なし」の設定です' };
  for (const [x, z] of cells) {
    if (!inBoardCell(x, z)) return { ok: false, cells, why: '光の内側にだけ置けます' };
    if (noBuild(x, z)) return { ok: false, cells, why: 'ねむっている子のそばには置けません' };
    const oc = occupantAt(x, z);
    if (oc) { if (oc.type === 'block' && !SHAPES[t]) { high = BLOCK_H; onBlock = true; continue; } return { ok: false, cells, why: 'そこにはもう置いてあります' }; }
    const pr = propAt(x, z);
    if (pr) {
      if (!pr.o.top) return { ok: false, cells, why: 'その上には置けません' };
      if (SHAPES[t]) return { ok: false, cells, why: '高台に置けるのは弓くま・大砲ロボ・明かりだけです' };
      high = pr.o.top;
    }
  }
  const cost = costOf(t) + (onBlock ? mods.topFee : 0);   // 積み木の上は少し割高（本やノートの高台はそのまま）
  if (shards < cost) return { ok: false, cells, high, why: `ゆめのかけらが足りません（✦${cost}）` };
  if (SHAPES[t] && !pathStillOpen(cells)) return { ok: false, cells, why: '道を完全にはふさげません' };
  return { ok: true, cells, high, onBlock, cost };
}
function place(t, cx, cz) {
  const c = canPlace(t, cx, cz);
  if (!c.ok) { toast(c.why); snd.sfx('no'); return false; }
  const it = { cells: c.cells, high: c.high || 0, paid: c.cost, onBlock: !!c.onBlock };
  if (TOYS[t]) Object.assign(it, { type: 'tower', kind: TOYS[t].kind, cool: 0, beat: 0 });
  else if (t === 'light') it.type = 'light';
  else Object.assign(it, { type: 'block', color: nextColor++ });
  shards -= it.paid; items.push(it); buildMesh(it); rebuildFields(); updateButtons();
  snd.sfx(it.type === 'block' ? 'block' : it.type);   // 'tower' / 'light'
  return true;
}
function removeItem(it) { snd.sfx('remove'); scene.remove(it.mesh); items = items.filter((x) => x !== it); shards += it.paid || 0; rebuildFields(); updateButtons(); }
function unblock() { // 道がふさがっていたら、積み木を新しい順に手持ちへ戻す
  let moved = 0;
  while (!pathStillOpen()) {
    const bl = items.filter((it) => it.type === 'block'); if (!bl.length) break;
    const gs = gates(), near = (it) => it.cells.some(([x, z]) => gs.some((g) => { const [gx, gz] = gatePos(g, 0, 0); return g.edge[0] === 'x' ? Math.abs(x + 0.5 - gx) < 1.6 && z + 1 > g.a - 0.5 && z < g.b + 0.5 : Math.abs(z + 0.5 - gz) < 1.6 && x + 1 > g.a - 0.5 && x < g.b + 0.5; }));
    const b = bl.filter(near).pop() || bl.pop();   // 新しい入り口の前の積み木から先に片づける
    scene.remove(b.mesh); items = items.filter((it) => it !== b); dropToys(b); shards += b.paid || 0; moved++;
  }
  if (moved) toast('道をふさぐ積み木を片づけて、かけらを戻しました');
}

function dropToys(b) { // 積み木がなくなったら、上のおもちゃは床に降りる
  for (const it of items) if (it.onBlock && b.cells.some(([x, z]) => covers(it, x, z))) { it.onBlock = false; it.high = 0; scene.remove(it.mesh); buildMesh(it); }
}
function suck(blocks) { // 掃除機が積み木を吸いこむ
  snd.sfx('suck');
  for (const b of blocks) { scene.remove(b.mesh); items = items.filter((it) => it !== b); dropToys(b); boom = { x: b.cells[0][0] + 0.5, z: b.cells[0][1] + 0.5, t: 0.25 }; }
  rebuildFields(); uiDirty = true;
}
function makeVacuum() { // Blender で作った掃除機。首（ホースと吸い口）だけ別に振る
  const g = new THREE.Group(), inner = new THREE.Group(), neck = props.vacuum_neck.clone(); g.add(inner); inner.add(props.vacuum_body.clone(), neck);
  g.userData.inner = inner; g.userData.neck = neck;
  for (const sx of [-1, 1]) { const h = halo(sx * 0.2, 0.63, 0.42, 0.34, new THREE.Color(0xffe9a0).multiplyScalar(0.7), inner); h.renderOrder = 8; }
  shadow(g);
  const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x1a1020, depthTest: false })); bg.center.set(0, 0.5); bg.scale.set(1.5, 0.12, 1); bg.position.set(-0.75, 1.5, 0); bg.renderOrder = 9; g.add(bg);
  const bar = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xff6a6a, depthTest: false })); bar.center.set(0, 0.5); bar.position.set(-0.75, 1.5, 0); bar.renderOrder = 10; g.add(bar); g.userData.bar = bar;
  scene.add(g); return g;
}
function clearFoes() { for (const e of foes) if (e.mesh) scene.remove(e.mesh); foes = []; }

// ---------- 敵 ----------
function spawnFoe(gi = 0, type = 'dust') {
  if (foes.length >= MAX_E) return;
  const gs = gates(), g = gs[gi % gs.length], t = g.a + 0.3 + Math.random() * Math.max(0.1, g.b - g.a - 0.6), far = 2 + Math.random() * 3;
  const r = Math.random() * 100, kind = r < P.timid ? 0 : r < P.timid + P.brave ? 2 : 1;
  const base = Math.round(P.hp + P.hpAdd * (night - 1)), fast = type === 'fast', fat = type === 'fat', big = type === 'bigboss', boss = type === 'boss' || big;
  const e = { kind: boss ? 1 : kind, type, boss, big, gi: gi % gs.length, hp: big ? P.bigBossHp : boss ? P.bossHp : fast ? Math.max(1, Math.ceil(base / 2)) : fat ? base * 3 : base, incoming: 0, f: (boss ? 1 : kind) * VAR + ((Math.random() * VAR) | 0), ph: Math.random() * 6.28,
    sp: big ? 0.38 : boss ? 0.45 : (0.8 + Math.random() * 0.4) * (fast ? 1.8 : fat ? 0.65 : 1), slowT: 0, burn: 0, dying: 0, lit: 0, dark: 9, startle: 0, everLit: false, approach: true, vx: 0, vz: 0 };
  if (boss) { e.maxHp = e.hp; e.mesh = makeVacuum(); }
  [e.x, e.z] = gatePos(g, t, far); [e.ax, e.az] = EDGE_IN[g.edge];
  foes.push(e);
}
function fieldDir(e) {
  const d = e.boss ? bossField : fields[e.f], i = ni(e.x), j = nj(e.z);
  let best = d[j * GW + i], bi = 0, bj = 0;
  for (const [di, dj] of NB) {
    const a = i + di, c = j + dj; if (a < 0 || c < 0 || a >= GW || c >= GH) continue;
    if (di && dj && (d[j * GW + a] === Infinity || d[c * GW + i] === Infinity)) continue;
    const v = d[c * GW + a]; if (v < best) { best = v; bi = di; bj = dj; }
  }
  if (!bi && !bj) return [0, -1];
  const ti = i + bi, tj = j + bj; let best2 = best, ci = ti, cj = tj;
  for (const [di, dj] of NB) {
    const a = ti + di, c = tj + dj; if (a < 0 || c < 0 || a >= GW || c >= GH) continue;
    if (di && dj && (d[tj * GW + a] === Infinity || d[c * GW + ti] === Infinity)) continue;
    const v = d[c * GW + a]; if (v < best2) { best2 = v; ci = a; cj = c; }
  }
  const tx = (nodeX(ti) + nodeX(ci)) / 2 - e.x, tz = (nodeZ(tj) + nodeZ(cj)) / 2 - e.z, l = Math.hypot(tx, tz) || 1;
  return [tx / l, tz / l];
}
function stepFoes(dt) {
  const g = gates(), posts = items.filter((it) => (it.type === 'tower' || it.type === 'light') && !it.high);
  for (const e of foes) {
    if (e.dying) { e.dying += dt; continue; }
    e.px = e.x; e.pz = e.z;
    let dx, dz, sp = P.speed * e.sp;
    if (e.approach) { dx = e.ax; dz = e.az; if (passable(e.x, e.z, g)) e.approach = false; }
    else {
      const lit = lightAmt[nj(e.z) * GW + ni(e.x)];
      if (lit > 0.05) { if (!e.lit && e.dark > 1.2) { e.startle = mods.dazzle && !e.boss ? 1.2 : 0.5; snd.sfx('squeak'); if (!e.everLit) { e.everLit = true; litCount++; } } e.lit = lit; e.dark = 0; }
      else { e.lit = 0; e.dark += dt; }
      if (e.startle > 0) { e.startle -= dt; sp *= 0.05; } else if (e.lit) sp *= lightMode === 'weak' ? P.weakSpeed : lightMode === 'avoid' ? 1.2 : 1;
      if (e.slowT > 0) { e.slowT -= dt; sp *= 0.6; }
      if (mods.spiky && !e.boss && nearBlock[nj(e.z) * GW + ni(e.x)]) sp *= 0.7;
      if (mods.sun && e.lit) { e.burn += dt; if (e.burn >= 1) { e.burn = 0; hurt(e, 1, 9); } }
      [dx, dz] = fieldDir(e);
      const w = Math.sin(clock * 1.3 * e.sp + e.ph) * 0.5, cs = Math.cos(w), sn = Math.sin(w);
      [dx, dz] = [dx * cs - dz * sn, dx * sn + dz * cs];
    }
    const k = 1 - Math.exp(-dt * 5);
    e.vx += (dx * sp - e.vx) * k; e.vz += (dz * sp - e.vz) * k;
    e.x += e.vx * dt; e.z += e.vz * dt;
    if (e.boss && !e.approach) { const hit = items.filter((it) => it.type === 'block' && it.cells.some(([x, z]) => Math.hypot(x + 0.5 - e.x, z + 0.5 - e.z) < 0.9)); if (hit.length) suck(hit); }
  }
  const n = foes.length, D = ER * 2;
  for (let a = 0; a < n; a++) {
    const A = foes[a]; if (A.dying || A.boss) continue;
    for (let c = a + 1; c < n; c++) {
      const C = foes[c]; if (C.dying || C.boss) continue;
      const dx = C.x - A.x; if (dx > D || dx < -D) continue;
      const dz = C.z - A.z; if (dz > D || dz < -D) continue;
      const dd = dx * dx + dz * dz;
      if (dd < D * D && dd > 1e-8) { const l = Math.sqrt(dd), p = (D - l) * 0.5 / l; A.x -= dx * p; A.z -= dz * p; C.x += dx * p; C.z += dz * p; }
      else if (dd <= 1e-8) A.x += 0.01;
    }
  }
  for (const e of foes) {
    if (e.dying) continue;
    if (e.approach) { // 暗がりから来る間は、押し合いで湧き口の幅からはみ出さない
      const eg = g[e.gi] || g[0]; if (eg.edge[0] === 'z') e.x = Math.max(eg.a + ER, Math.min(eg.b - ER, e.x)); else e.z = Math.max(eg.a + ER, Math.min(eg.b - ER, e.z));
      continue;
    }
    if (e.boss) { if (!passable(e.x, e.z, g)) { e.x = e.px; e.z = e.pz; } if (inBed(e.x, e.z, 0.3)) { e.gone = true; dream = Math.max(0, dream - (e.big ? 20 : 10)); bump = 1; snd.sfx('leakBig'); } continue; }
    for (const it of posts) { const r = (it.type === 'light' ? 0.2 : 0.34) + ER, dx = e.x - cx0(it), dz = e.z - cz0(it), dd = Math.hypot(dx, dz); if (dd < r && dd > 1e-6) { e.x += dx / dd * (r - dd); e.z += dz / dd * (r - dd); } }
    const cx = Math.floor(e.x), cz = Math.floor(e.z);
    for (let z = cz - 1; z <= cz + 1; z++) for (let x = cx - 1; x <= cx + 1; x++) {
      if (x < GX0 || z < GZ0 || x >= GX1 || z >= GZ1 || !solid[cellIdx(x, z)]) continue;
      const qx = Math.max(x, Math.min(e.x, x + 1)), qz = Math.max(z, Math.min(e.z, z + 1)), dx = e.x - qx, dz = e.z - qz, dd = Math.hypot(dx, dz);
      if (dd > 1e-6) { if (dd < ER) { e.x += dx / dd * (ER - dd); e.z += dz / dd * (ER - dd); } }
      else { const l = e.x - x, r = x + 1 - e.x, t = e.z - z, bt = z + 1 - e.z, m = Math.min(l, r, t, bt); if (m === l) e.x = x - ER; else if (m === r) e.x = x + 1 + ER; else if (m === t) e.z = z - ER; else e.z = z + 1 + ER; }
    }
    // 光の縁は越えられない（湧き口だけ開いている）
    if (!passable(e.x, e.z, g)) { if (passable(e.px, e.z, g)) e.x = e.px; else if (passable(e.x, e.pz, g)) e.z = e.pz; else { e.x = e.px; e.z = e.pz; } }
    if (inBed(e.x, e.z, 0.05)) { e.gone = true; if (nightShield > 0) nightShield--; else { dream = Math.max(0, dream - 1); bump = 1; } snd.sfx('leak'); }
  }
  foes = foes.filter((e) => { const keep = !e.gone && e.dying < 0.25; if (!keep && e.mesh) scene.remove(e.mesh); return keep; });
}
let bump = 0;
function stepTowers(dt) {
  for (const t of items) {
    if (t.type !== 'tower') continue;
    t.cool -= dt; if (t.cool > 0) continue;
    const tx = cx0(t), tz = cz0(t), range = towerRange(t), dmg = towerDmg(t);
    if (t.kind === 'drum') { // たいこ：まわりの虫をまとめてたたく
      const near = foes.filter((e) => !e.dying && !e.approach && Math.hypot(e.x - tx, e.z - tz) <= range);
      if (!near.length) { t.cool = 0; continue; }
      t.cool = 1 / towerFire(t); t.beat++; t.waveT = 0.3; snd.sfx('block');
      for (const e of near) { hurt(e, dmg); if (mods.drumStun && t.beat % 3 === 0 && !e.boss && !e.dying) e.startle = Math.max(e.startle, 0.45); }
      continue;
    }
    let best = null, bs = Infinity, second = null, ss = Infinity;
    for (const e of foes) {
      if (e.dying || e.incoming >= e.hp - 1e-6) continue;
      if (Math.hypot(e.x - tx, e.z - tz) > range) continue;
      const s = e.approach ? 1e6 : (e.boss ? bossField : fields[4])[nj(e.z) * GW + ni(e.x)];   // ふとんに近いものから
      if (s < bs) { second = best; ss = bs; bs = s; best = e; } else if (s < ss) { ss = s; second = e; }
    }
    if (best && arrows.length < 300) {
      t.cool = 1 / towerFire(t); t.model.rotation.y = Math.atan2(best.x - tx, best.z - tz);
      const cannon = t.kind === 'cannon', shots = !cannon && mods.multi && second ? [best, second] : [best];
      for (const e of shots) { e.incoming += dmg; arrows.push({ x: tx, y: 1.5 + t.high, z: tz, e, dmg, cannon, splash: cannon ? CANNON_SPLASH + mods.splash : mods.star ? 0.55 : 0 }); }
      snd.sfx(cannon ? 'cannon' : 'bow');
    } else t.cool = 0;
  }
  for (const a of arrows) {
    const e = a.e; if ((e.dying && !a.splash) || e.gone) { a.done = true; continue; }
    const dx = e.x - a.x, dy = 0.2 - a.y, dz = e.z - a.z, l = Math.hypot(dx, dy, dz), s = 11 * dt;
    if (l <= s + 0.05) {
      a.done = true; e.incoming -= a.dmg;
      if (a.splash) { for (const f of foes) if (!f.gone && Math.hypot(f.x - e.x, f.z - e.z) <= a.splash) hurt(f, a.dmg); boom = { x: e.x, z: e.z, t: 0.25, r: a.splash }; if (a.cannon) snd.sfx('boom'); }
      else hurt(e, a.dmg);
      if (!a.cannon) {
        if (mods.sticky && !e.boss) e.slowT = 1.5;
        if (mods.pierce) { let nb = null, nd = 1.1; for (const f of foes) { if (f === e || f.dying || f.gone || f.approach) continue; const d = Math.hypot(f.x - e.x, f.z - e.z); if (d < nd) { nd = d; nb = f; } } if (nb) { hurt(nb, a.dmg); if (mods.sticky && !nb.boss) nb.slowT = 1.5; } }   // 貫通：すぐ後ろのもう1匹にも当たる
      }
    }
    else { a.x += dx / l * s; a.y += dy / l * s; a.z += dz / l * s; a.dx = dx; a.dy = dy; a.dz = dz; }
  }
  arrows = arrows.filter((a) => !a.done);
}

let boom = null;
function hurt(e, dmg, depth = 0) { // 矢や砲弾が当たったとき
  if (e.dying) return;
  if (lightMode === 'reveal' && !e.lit && !e.boss && depth === 0 && Math.random() * 100 < P.miss) { missCount++; return; }   // 暗がりの影には当たりにくい
  if (lightMode === 'weak' && e.lit) dmg *= P.weakDmg;
  e.hp -= dmg;
  if (e.hp <= 1e-6) {
    e.dying = 0.001; killed++; totalKills++; shards += e.boss ? (e.big ? 0 : 30) : P.shardPer; if (mods.scav && totalKills % 4 === 0) shards++; uiDirty = true;
    if (e.boss) snd.sfx('bossDown'); else { snd.sfx('pop'); snd.sfx('shard'); }
    if (!e.boss && gaugeNeed > 0) gauge++;
    if (mods.burst && !e.boss && depth < 3) { boom = { x: e.x, z: e.z, t: 0.2, r: 0.7 }; for (const f of foes) if (f !== e && !f.dying && !f.gone && Math.hypot(f.x - e.x, f.z - e.z) <= 0.7) hurt(f, 1, depth + 1); }   // はじける：まわりの虫にも1
  }
}
let totalKills = 0;

// ---------- 夜の流れ ----------
let nightTime = 0; const nightTimes = [];
const waveSize = (n) => Math.round(P.count + P.countAdd * (n - 1));
const packSize = (n) => Math.ceil(waveSize(n) / (3 + Math.floor((n - 1) / 3)));   // 1夜を3〜6つの群れに分ける
let packLeft = 0, packWait = 0;
function setPhase(p) {
  phase = p; setPending(null);
  snd.drone(false); snd.setDuck(false);
  snd.music(p === 'wave' ? 'night' : p === 'lose' ? null : 'prep');
  if (p === 'wave') snd.sfx('nightStart'); else if (p === 'reward') snd.sfx('clear'); else if (p === 'win' || p === 'lose') snd.sfx(p);
  if (p === 'expand') openExpand(); else closeExpand();
  if (p === 'fall') startFall();
  if (p === 'reward') openReward(night === MID_BOSS ? 'boss' : 'dawn'); else if (p === 'start') openReward('start'); else rewardEl.hidden = true;
  midChoice = false;
  if (p === 'win' || p === 'lose') {
    document.getElementById('bannerText').textContent = p === 'win' ? `朝が来ました ☀\n10の夜を守りきりました（のこったゆめ ♥${dream}・えらんだ回数 ${picks}）` : `目がさめてしまいました…\n（夜 ${night} まで守りました）`;
    document.getElementById('banner').hidden = false;
  }
  updateButtons();
}
function startNight() { if (phase !== 'prep') return; toSpawn = waveSize(night); packLeft = packSize(night); packWait = 0; spawnAcc = -P.rate * 1.5; killed = 0; litCount = 0; missCount = 0; waveClock = 0; pulseT = 0; paused = false; nightShield = mods.shield; setPhase('wave'); }
function step(dt) {
  clock += dt;
  if (phase !== 'wave') return;
  waveClock += dt; nightTime += dt;
  if (packWait > 0) { packWait -= dt; if (foes.length === 0) packWait = Math.min(packWait, 1.2); }
  else if (toSpawn > 0) { spawnAcc += dt * (P.rate + (night - 1) * 0.35); while (spawnAcc >= 1 && toSpawn > 0 && packWait <= 0) {
    spawnAcc--; toSpawn--; if (--packLeft <= 0 && toSpawn > 0) { packLeft = packSize(night); packWait = P.packGap; } const idx = waveSize(night) - toSpawn, mix = MIX[night] || [0, 0], r = Math.random() * 100;
    spawnFoe(idx, r < mix[0] ? 'fast' : r < mix[0] + mix[1] ? 'fat' : 'dust');
    if ((night === MID_BOSS || night === BIG_BOSS) && idx === (waveSize(night) >> 1)) { spawnFoe(0, night === BIG_BOSS ? 'bigboss' : 'boss'); snd.sfx('bossIn'); }
  } }
  refreshCrowd(dt); stepFoes(dt); stepTowers(dt);
  const bossOn = foes.some((e) => e.boss && !e.dying); snd.drone(bossOn); snd.music(bossOn ? 'boss' : 'night');
  if (dream <= 0) { clearFoes(); arrows = []; toSpawn = 0; setPhase('lose'); return; }
  if (gaugeNeed > 0 && gauge >= gaugeNeed && !midChoice && (toSpawn > 0 || foes.length > 3)) { gauge -= gaugeNeed; midCount++; gaugeNeed += P.gaugeAdd; midChoice = true; openReward('mid'); snd.sfx('reward'); }   // 夜の途中の小さな3択
  if (midChoice) return;
  if (toSpawn === 0 && foes.length === 0) {
    arrows = []; nightTimes.push(Math.round(nightTime)); nightTime = 0;
    if (night >= NIGHTS) setPhase('win');
    else { toast(`夜 ${night} を守りきりました`, 2500); setPhase('reward'); }
  }
}

// ---------- 広げる場所を選ぶ ----------
const shown = { ...START };
let expanding = false, margin = 2, cands = [];
function candidates() { // 四方のうち、まだ広げていない向き。選ぶのは土地とおまけ（敵の来る向きは毎晩かわる）
  const c = [];
  if (B.x0 > LIMIT.x0) c.push({ k: 'x0', v: B.x0 - STEP, r: [B.x0 - STEP, B.z0, B.x0, B.z1], label: BONUS.x0 });
  if (B.x1 < LIMIT.x1) c.push({ k: 'x1', v: B.x1 + STEP, r: [B.x1, B.z0, B.x1 + STEP, B.z1], label: BONUS.x1 });
  if (B.z0 > LIMIT.z0) c.push({ k: 'z0', v: B.z0 - STEP, r: [B.x0, B.z0 - STEP, B.x1, B.z0], label: BONUS.z0 });
  if (B.z1 < LIMIT.z1) c.push({ k: 'z1', v: B.z1 + STEP, r: [B.x0, B.z1, B.x1, B.z1 + STEP], label: BONUS.z1 });
  return c;
}
const labelsEl = document.getElementById('labels');
function openExpand() {
  cands = candidates(); expanding = cands.length > 0;
  if (!expanding) { nextNight(); return; }
  view.zoom = 1; view.panX = view.panZ = 0;
  U.uCandOn.value = 1; U.uHover.value = -1; U.uGrid.value = 0;
  U.uCand.value.forEach((v, i) => { const c = cands[i]; if (c) v.set(...c.r); else v.set(0, 0, 0, 0); });
  labelsEl.innerHTML = ''; cands.forEach((c) => { c.el = document.createElement('div'); c.el.textContent = c.label; labelsEl.append(c.el); });
}
function closeExpand() { expanding = false; cands = []; U.uCandOn.value = 0; U.uGrid.value = 1; labelsEl.innerHTML = ''; }
function candAt(cx, cy) { const p = groundAt(cx, cy); if (!p) return -1; return cands.findIndex((c) => p.x >= c.r[0] - 0.5 && p.x <= c.r[2] + 0.5 && p.z >= c.r[1] - 0.5 && p.z <= c.r[3] + 0.5); }
function pickCand(i) {
  const c = cands[i]; if (!c) return;
  snd.sfx('expand');
  B[c.k] = c.v;
  nextNight();
}
function nextNight() { night++; rollGates(); setPhase('prep'); unblock(); rebuildFields(); pulseT = 0; }

// ---------- 壁が倒れる（部屋いっぱいまで広がったあと、外の夢の世界まで盤になる） ----------
let fall = null, shake = 0; const dust = [];
const flashEl = document.getElementById('flash');
function startFall() {
  const far = Object.keys(walls).filter((k) => walls[k].visible), near = Object.keys(walls).filter((k) => !walls[k].visible);
  fall = { t: 0, order: [...far, ...near], hit: {}, grown: false };
  wallsDown = true; dreamGroup.visible = true; view.zoom = 1; view.panX = view.panZ = 0;
  flashEl.classList.remove('go'); void flashEl.offsetWidth; flashEl.classList.add('go');   // 手前の壁がぱっと現れるのを、白い光でつなぐ
  fitCamera();
}
function wallDust(k) { // 倒れた壁の先に立つほこり
  for (let i = 0; i < 9; i++) { const t = (i / 8 - 0.5) * 2 * W, d = W + WALL_H * (0.35 + 0.65 * Math.random()), [x, z] = k === 'xn' ? [-d, t] : k === 'xp' ? [d, t] : k === 'zn' ? [t, -d] : [t, d];
    const h = halo(x, 0.5, z, 1, new THREE.Color(0xcfc6ff).multiplyScalar(0.5), scene); h.renderOrder = 8; dust.push({ h, t: 0, r: 2 + Math.random() * 2.5 }); }
}
function addFallen() { // 倒れた家具は床の物になる。たんすと本だなは上に置ける高台
  scene.updateMatrixWorld(true);
  for (const [name, top] of [['wardrobe', true], ['bookcase', true], ['desk', false]]) {
    const bx = new THREE.Box3().setFromObject(fallers[name]), cells = [];
    for (let z = Math.floor(bx.min.z + 0.3); z <= Math.floor(bx.max.z - 0.3); z++) for (let x = Math.floor(bx.min.x + 0.3); x <= Math.floor(bx.max.x - 0.3); x++) if (x >= FULL.x0 && x < FULL.x1 && z >= FULL.z0 && z < FULL.z1) cells.push([x, z]);
    if (cells.length) items.push({ type: 'prop', kind: 'fallen', cells, o: top ? { top: bx.max.y } : {}, high: 0, mesh: null });
  }
}
function stepFall(real) {
  const f = fall; f.t += real;
  f.order.forEach((k, i) => {
    const u = (f.t - 0.45 - i * 0.42) / 0.7; let a = 0;
    if (u >= 1) { const v = Math.min(1, (u - 1) / 0.45); a = 1 - 0.05 * Math.sin(v * Math.PI) * (1 - v); if (!f.hit[k]) { f.hit[k] = true; shake = 0.45; snd.sfx('boom'); wallDust(k); } }   // バタン：少しはねて止まる
    else if (u > 0) a = u * u * u;
    setWallAngle(k, a * HP);
  });
  const m = Math.min(1, Math.max(0, (f.t - 0.5) / 2.4)), M = MOODS[mood];
  scene.background.set(M.bg).lerp(DREAM_BG, m); U.uDim.value = M.dim + (DREAM_DIM - M.dim) * m; U.uTint.value.setRGB(...M.tint.map((v, i) => v + (DREAM_TINT[i] - v) * m)); U.uMoonCol.value.setRGB(...M.moon).multiplyScalar(1 - m);
  if (named.moonHalo) named.moonHalo.material.opacity = 1 - m;
  if (!f.grown && f.t > 1.9) { f.grown = true; Object.assign(B, FULL); snd.sfx('expand'); }
  if (f.t > 3.7) { for (const k of f.order) setWallAngle(k, HP); fall = null; addFallen(); nextNight(); }
}

// ---------- 3択（最初のおもちゃ・夜明け・夜の途中・ボスの後） ----------
const rewardEl = document.getElementById('reward'), rewardCards = document.getElementById('rewardCards'), rewardTitle = document.getElementById('rewardTitle');
const taken = {}, famCount = {};
const FAM = { bow: '弓くま', cannon: '大砲ロボ', drum: 'たいこ', light: '明かり', block: '積み木', dream: 'ゆめ' };
const EVO_NEED = 3;   // 同じ系統を3回えらぶと、進化が出る
// type: toy=新しいおもちゃ / quirk=くせ / stat=小さな強化 / evo=進化。fam=系統（重ねると進化）
const REWARDS = [
  { id: 'toyBow', type: 'toy', toy: 'bow', name: '🧸 弓くま', desc: '1匹ずつ、すばやく矢を撃つ' },
  { id: 'toyCannon', type: 'toy', toy: 'cannon', name: '🤖 大砲ロボ', desc: 'ゆっくり撃つが、まわりの虫もまとめて吹き飛ばす' },
  { id: 'toyDrum', type: 'toy', toy: 'drum', name: '🥁 たいこ', desc: 'そばを通る虫をぜんぶ、どんどんたたく（届く範囲はせまい）' },
  // 弓くま
  { id: 'pierce', type: 'quirk', fam: 'bow', max: 1, name: '貫通の矢', desc: '矢がすぐ後ろのもう1匹にも当たる', take: () => { mods.pierce = true; } },
  { id: 'multi', type: 'quirk', fam: 'bow', max: 1, name: '二本うち', desc: '弓くまが2匹を同時にねらう', take: () => { mods.multi = true; } },
  { id: 'sticky', type: 'quirk', fam: 'bow', max: 1, name: 'ねばねばの矢', desc: '矢が当たった虫は、しばらく足がおそくなる', take: () => { mods.sticky = true; } },
  { id: 'fire', type: 'stat', fam: 'bow', max: 3, name: '早撃ち', desc: '弓くまの連射 +20%', take: () => { mods.fire += 0.2; } },
  { id: 'range', type: 'stat', fam: 'bow', max: 3, name: '遠くまで見える', desc: '弓くまと大砲ロボの届く範囲 +0.3', take: () => { mods.range += 0.3; } },
  { id: 'evoBow', type: 'evo', fam: 'bow', max: 1, name: '進化：流れ星の弓', desc: '矢が当たると小さくはじけ、威力も +1', take: () => { mods.star = true; mods.bowDmg += 1; } },
  // 大砲ロボ
  { id: 'bigShell', type: 'quirk', fam: 'cannon', max: 2, name: '大きな弾', desc: '大砲の爆発が広くなる（+0.35）', take: () => { mods.splash += 0.35; } },
  { id: 'cannonFire', type: 'stat', fam: 'cannon', max: 3, name: 'すばやい装てん', desc: '大砲ロボの連射 +25%', take: () => { mods.cannonFire += 0.25; } },
  { id: 'evoCannon', type: 'evo', fam: 'cannon', max: 1, name: '進化：花火ロボ', desc: '大砲の威力が2倍、爆発もさらに広く', take: () => { mods.cannonDmg = 2; mods.splash += 0.3; } },
  // たいこ
  { id: 'echo', type: 'quirk', fam: 'drum', max: 2, name: 'ひびく音', desc: 'たいこの届く範囲 +0.5', take: () => { mods.drumR += 0.5; } },
  { id: 'drumStun', type: 'quirk', fam: 'drum', max: 1, name: 'びっくりだいこ', desc: '3回に1回、たたかれた虫が足を止める', take: () => { mods.drumStun = true; } },
  { id: 'drumFire', type: 'stat', fam: 'drum', max: 3, name: 'はやいリズム', desc: 'たいこの速さ +25%', take: () => { mods.drumFire += 0.25; } },
  { id: 'evoDrum', type: 'evo', fam: 'drum', max: 1, name: '進化：大だいこ', desc: 'たいこの威力が2倍', take: () => { mods.drumDmg = 2; } },
  // 明かり
  { id: 'dazzle', type: 'quirk', fam: 'light', max: 1, name: 'まぶしい光', desc: '明かりに入った虫が、長くびっくりして止まる', take: () => { mods.dazzle = true; } },
  { id: 'warm', type: 'quirk', fam: 'light', max: 1, name: 'あたたかい光', desc: '明かりの中のおもちゃは 25% 速く撃つ', take: () => { mods.warm = true; } },
  { id: 'lightR', type: 'stat', fam: 'light', max: 2, name: '明かりが広くなる', desc: '明かりの範囲 +25%', take: () => { mods.lightR += 0.25; } },
  { id: 'lightCost', type: 'stat', fam: 'light', max: 1, name: '明かりがお買い得', desc: '明かり ✦8 → ✦5', take: () => { mods.lightCost = 5; } },
  { id: 'evoLight', type: 'evo', fam: 'light', max: 1, name: '進化：おひさまランプ', desc: '明かりの中の虫は、少しずつ弱っていく', take: () => { mods.sun = true; } },
  // 積み木・高台
  { id: 'spiky', type: 'quirk', fam: 'block', max: 1, name: 'でこぼこ積み木', desc: '積み木のそばを通る虫は足がおそくなる', take: () => { mods.spiky = true; } },
  { id: 'high', type: 'quirk', fam: 'block', max: 1, name: '高台の名手', desc: '高台から撃つ威力 ×0.5 → ×0.8', take: () => { mods.highDmg = 0.3; } },
  { id: 'noFee', type: 'stat', fam: 'block', max: 1, name: 'じょうぶな積み木', desc: '積み木の上に置くときの割増（✦4）がなくなる', take: () => { mods.topFee = 0; } },
  { id: 'block', type: 'stat', fam: 'block', max: 1, name: '積み木がお買い得', desc: '積み木 1マス ✦2 → ✦1', take: () => { mods.blockCost = 1; } },
  // ゆめ・かけら
  { id: 'burst', type: 'quirk', fam: 'dream', max: 1, name: 'はじける虫', desc: '倒した虫がはじけて、まわりの虫も傷つく', take: () => { mods.burst = true; } },
  { id: 'scav', type: 'quirk', fam: 'dream', max: 1, name: 'ひろいもの上手', desc: '4匹倒すごとに、かけらをもう1つ', take: () => { mods.scav = true; } },
  { id: 'shield', type: 'quirk', fam: 'dream', max: 2, name: 'ぐっすり', desc: '毎晩、最初の2匹は通しても起きない', take: () => { mods.shield += 2; } },
  { id: 'heal', type: 'stat', fam: 'dream', max: 99, name: 'いい夢', desc: 'ゆめ ♥+4', take: () => { dream = Math.min(DREAM_MAX, dream + 4); } },
  { id: 'shards', type: 'stat', fam: 'dream', max: 99, name: 'かけらの山', desc: 'ゆめのかけら ✦+20', take: () => { shards += 20; } },
];
const TYPE_TAG = { toy: '新しいおもちゃ', quirk: 'くせ', stat: '小さな強化', evo: '進化' };
let offers = [], offerKind = '';
function available(r) {
  if (r.type === 'toy') return !mods.toys[r.toy];
  if ((taken[r.id] || 0) >= r.max) return false;
  if (mods.toys[r.fam] === false) return false;                       // まだ持っていないおもちゃの系統は出さない
  if (r.fam === 'light' && lightMode === 'none') return false;
  if (r.id === 'heal' && dream >= DREAM_MAX) return false;
  if (r.id === 'noFee' && false) return false;
  if (r.type === 'evo') return (famCount[r.fam] || 0) >= EVO_NEED;
  return true;
}
function draw3(pool, n, out) { const rest = pool.filter((r) => !out.includes(r)); while (out.length < n && rest.length) out.push(rest.splice((Math.random() * rest.length) | 0, 1)[0]); return out; }
function openReward(kind) {
  offerKind = kind; offers = [];
  const pool = REWARDS.filter(available), of = (t) => pool.filter((r) => r.type === t);
  if (kind === 'start') offers = of('toy').slice(0, 3);
  else if (kind === 'mid') { draw3(of('stat'), 3, offers); draw3(of('quirk'), 3, offers); }                  // 夜の途中：小さな強化から
  else {
    draw3(of('evo'), 1, offers);                                                                              // 進化は条件を満たしたら必ず出る
    if (kind === 'boss') draw3(of('quirk'), 3, offers);                                                       // ボスの後：くせと進化だけ
    else { if (of('toy').length && (night <= 4 || Math.random() < 0.5)) draw3(of('toy'), offers.length + 1, offers); draw3(of('quirk'), Math.min(3, offers.length + 1), offers); }
    draw3(pool.filter((r) => r.type !== 'toy' && r.type !== 'evo'), 3, offers); draw3(pool, 3, offers);
  }
  rewardTitle.textContent = kind === 'start' ? '最初のおもちゃをえらぶ' : kind === 'mid' ? 'ひらめいた！（1つえらぶ）' : kind === 'boss' ? '掃除機を追いはらった！ とくべつなごほうび' : `夜 ${night} が明けた（1つえらぶ）`;
  rewardEl.classList.toggle('mid', kind === 'mid');
  rewardCards.innerHTML = '';
  offers.forEach((r, i) => {
    const b = document.createElement('button'); b.className = r.type;
    const n = famCount[r.fam] || 0, pips = r.fam && r.type !== 'evo' && FAM[r.fam] && r.fam !== 'dream' ? `<i>${FAM[r.fam]} ${'●'.repeat(Math.min(EVO_NEED, n))}${'○'.repeat(Math.max(0, EVO_NEED - n))}</i>` : '';
    b.innerHTML = `<em>${TYPE_TAG[r.type]}</em><b>${r.name}</b><span>${r.desc}</span>${pips}`; b.onclick = () => pickReward(i); rewardCards.append(b);
  });
  rewardEl.hidden = false;
}
function pickReward(i) {
  const r = offers[i]; if (!r || rewardEl.hidden) return;
  const kind = offerKind; offers = []; picks++; snd.sfx('reward');
  if (r.type === 'toy') { mods.toys[r.toy] = true; if (kind === 'start' || !tool) tool = TOY_OF[r.toy]; }
  else { r.take(); taken[r.id] = (taken[r.id] || 0) + 1; if (r.type !== 'evo') famCount[r.fam] = (famCount[r.fam] || 0) + 1; }
  for (const it of items) refreshItemLook(it);
  rewardEl.hidden = true;
  if (kind === 'mid') { midChoice = false; rebuildFields(); updateButtons(); return; }
  toast(r.name, 2000);
  if (kind === 'start') { setPhase('prep'); rebuildFields(); return; }
  if (night === FALL_AFTER && !wallsDown) setPhase('fall'); else if (EXPAND_AFTER.includes(night)) setPhase('expand'); else nextNight();
  rebuildFields(); updateButtons();
}

// ---------- 視点 ----------
const view = { yaw: 0, yawTo: 0, zoom: 1, panX: 0, panZ: 0 };
function fitCamera() {
  const st = document.getElementById('stage'), w = st.clientWidth, h = st.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  const px = h * renderer.getPixelRatio() / Math.tan(FOV * Math.PI / 360);
  motes.material.uniforms.uPx.value = dreams.material.uniforms.uPx.value = px;
  const t = P.tilt * Math.PI / 180, a = view.yaw + P.spin * Math.PI / 180, sy = Math.sin(a), cy = Math.cos(a);
  const dir = new THREE.Vector3(Math.sin(t) * sy, Math.cos(t), Math.sin(t) * cy);
  camera.up.set(-sy, 0, -cy);
  walls.xn.visible = wallsDown || dir.x > 0.05; walls.xp.visible = wallsDown || dir.x < -0.05; walls.zn.visible = wallsDown || dir.z > 0.05; walls.zp.visible = wallsDown || dir.z < -0.05;
  const pts = []; for (const x of [shown.x0 - margin, shown.x1 + margin]) for (const z of [shown.z0 - margin, shown.z1 + margin]) for (const y of [0, 3]) pts.push(new THREE.Vector3(x, y, z));
  const c = new THREE.Vector3((shown.x0 + shown.x1) / 2, 0, (shown.z0 + shown.z1) / 2); let lo = 8, hi = 260;
  const fits = (d) => { camera.position.copy(c).addScaledVector(dir, d); camera.lookAt(c); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    return pts.every((p) => { const s = p.clone().project(camera); return Math.abs(s.x) < 0.94 && Math.abs(s.y) < 0.9; }); };
  for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
  view.zoom = Math.max(1, Math.min(4, view.zoom));
  const lim = expanding ? 0 : 1, hx = (shown.x1 - shown.x0) / 2 + 2, hz = (shown.z1 - shown.z0) / 2 + 2;
  view.panX = Math.max(-hx, Math.min(hx, view.panX)) * lim; view.panZ = Math.max(-hz, Math.min(hz, view.panZ)) * lim;
  c.x += view.panX; c.z += view.panZ;
  camera.position.copy(c).addScaledVector(dir, hi / view.zoom); camera.lookAt(c); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
}
new ResizeObserver(fitCamera).observe(document.getElementById('stage'));
const screenOf = (x, z, y = 0) => { const s = new THREE.Vector3(x, y, z).project(camera), r = canvas.getBoundingClientRect(); return { x: r.left + (s.x + 1) / 2 * r.width, y: r.top + (1 - s.y) / 2 * r.height }; };

// ---------- 描く ----------
const mBase = new THREE.Matrix4(), mOut = new THREE.Matrix4(), qY = new THREE.Quaternion(), vPos = new THREE.Vector3(), vScl = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
const gaugeEl = document.getElementById('gauge'), gaugeFill = gaugeEl.firstElementChild;
const kindCols = KINDS.map((k) => new THREE.Color(...k.color));
const camR = new THREE.Vector3(); let uiAt = 0, aimingNow = false;
const boomMesh = new THREE.Mesh(discGeo, flat(0xffd9a0, 0.6)); boomMesh.rotation.x = -Math.PI / 2; boomMesh.visible = false; boomMesh.renderOrder = 8; scene.add(boomMesh);

function draw() {
  let n = 0, mk = 0, hp = 0; camR.setFromMatrixColumn(camera.matrixWorld, 0);
  { const tt = U.uTime.value; allyMat.opacity = 0.62 + 0.2 * Math.sin(tt * 2.4);   // 味方は足元が光り、小さく息をする（飾りは動かない）
    for (const it of items) if (it.wave) { it.waveT = Math.max(0, (it.waveT || 0) - 0.016); it.wave.visible = it.waveT > 0; if (it.wave.visible) { it.wave.scale.setScalar(towerRange(it) * (1 - it.waveT / 0.3)); it.wave.material.opacity = it.waveT * 3; } }
    for (const it of items) if (it.base) { it.base.rotation.z = tt * 0.5; const s0 = it.type === 'light' ? 0.45 : (it.s0 || 0.8); it.model.scale.y = s0 * (1 + 0.03 * Math.sin(tt * 2.6 + it.cells[0][0] * 1.7 + it.cells[0][1] * 2.3)); } }
  for (const e of foes) {
    if (e.boss) { // 掃除機
      const k = e.dying ? Math.max(0.01, 1 - e.dying / 0.25) : 1; e.mesh.position.set(e.x, 0, e.z); e.mesh.scale.setScalar(k * (e.big ? 1.9 : 1.1));
      if (Math.hypot(e.vx, e.vz) > 0.01) e.mesh.rotation.y = Math.atan2(e.vx, e.vz);
      const ud = e.mesh.userData, tt = U.uTime.value; ud.neck.rotation.y = Math.sin(tt * 1.6) * 0.15; ud.inner.position.y = Math.abs(Math.sin(tt * 17)) * 0.012; ud.inner.rotation.z = Math.sin(tt * 2.6) * 0.035;
      e.mesh.userData.bar.scale.set(1.5 * Math.max(0, e.hp) / e.maxHp + 0.001, 0.12, 1); continue;
    }
    const s = (e.dying ? Math.max(0, 1 - e.dying / 0.25) : 1) * KINDS[e.kind].size * 0.6 * (e.type === 'fast' ? 0.68 : e.type === 'fat' ? 1.6 : 1);
    const jump = e.startle > 0 ? Math.max(0, Math.sin(Math.PI * Math.min(1, (0.5 - e.startle) / 0.3))) * 0.16 : 0;
    const hop = Math.abs(Math.sin(clock * 9 * e.sp + e.ph)) * 0.05 + jump, shake = e.lit && !e.dying ? Math.sin(clock * 45 + e.ph) * 0.012 : 0;
    const dark = lightMode === 'reveal' && !e.lit;
    if (!e.dying && lightMode === 'reveal' && e.lit) { const c = Math.ceil(e.hp - 1e-6); for (let q = 0; q < c && hp < MAX_E * 5; q++) { const off = (q - (c - 1) / 2) * 0.1; dummy.position.set(e.x + camR.x * off, 0.5 * s / 0.6 + hop + 0.12, e.z + camR.z * off); dummy.scale.setScalar(1); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); hpMesh.setMatrixAt(hp++, dummy.matrix); } }
    if (!e.dying && (e.startle > 0 || (e.lit && lightMode !== 'reveal'))) {
      const big = e.startle > 0;
      dummy.position.set(e.x + (big ? 0 : 0.13), 0.62 * s / 0.6 + hop + (big ? 0.14 : Math.abs(Math.sin(clock * 6 + e.ph)) * 0.04), e.z);
      dummy.scale.set(big ? 1.1 : 0.7, big ? 2.6 : 1, big ? 1.1 : 0.7); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      markMesh.setColorAt(mk, big ? MARK_Y : MARK_B); markMesh.setMatrixAt(mk++, dummy.matrix);
    }
    vPos.set(e.x + shake, hop, e.z); qY.setFromAxisAngle(UP, Math.atan2(e.vx, e.vz)); vScl.setScalar(s); mBase.compose(vPos, qY, vScl);
    const col = dark ? SHADOW : e.type === 'fast' ? (e.lit ? tmpColor.copy(FASTCOL).lerp(LIT, 0.3) : FASTCOL) : e.type === 'fat' ? (e.lit ? tmpColor.copy(FATCOL).lerp(LIT, 0.3) : FATCOL) : e.lit ? tmpColor.copy(kindCols[e.kind]).lerp(LIT, 0.25 + 0.35 * Math.min(1, e.lit * 1.5)) : kindCols[e.kind];
    for (const part of bugParts) { mOut.multiplyMatrices(mBase, part.local); part.mesh.setMatrixAt(n, mOut); if (part.body) part.mesh.setColorAt(n, col); }
    n++;
  }
  if (phase === 'prep' && !expanding) { // 入り口のもやに集まってくる虫（次にどこから来るかを見せる）
    gates().forEach((g, gi) => { for (let q = 0; q < 7 && n < MAX_E; q++) {
      const u = 0.12 + 0.76 * ((q * 0.37 + gi * 0.2) % 1), w = clock * (0.5 + q * 0.07) + q * 2.1, [x, z] = gatePos(g, g.a + (g.b - g.a) * u + Math.sin(w) * 0.25, 0.9 + (q % 3) * 0.55 + Math.cos(w * 1.3) * 0.2);
      const face = Math.atan2(...EDGE_IN[g.edge]);
      vPos.set(x, Math.abs(Math.sin(clock * 7 + q)) * 0.05, z); qY.setFromAxisAngle(UP, face + Math.sin(w * 0.8) * 0.7); vScl.setScalar(0.6); mBase.compose(vPos, qY, vScl);
      for (const part of bugParts) { mOut.multiplyMatrices(mBase, part.local); part.mesh.setMatrixAt(n, mOut); if (part.body) part.mesh.setColorAt(n, SHADOW); }
      n++;
    } });
  }
  for (const part of bugParts) { part.mesh.count = n; part.mesh.instanceMatrix.needsUpdate = true; if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true; }
  hpMesh.count = hp; hpMesh.instanceMatrix.needsUpdate = true;
  markMesh.count = mk; markMesh.instanceMatrix.needsUpdate = true; if (markMesh.instanceColor) markMesh.instanceColor.needsUpdate = true;
  let k = 0;
  for (const a of arrows) { dummy.position.set(a.x, a.y, a.z); dummy.scale.setScalar(a.splash ? 2.6 : 1); dummy.lookAt(a.x + (a.dx || 0), a.y + (a.dy || -1), a.z + (a.dz || 0)); dummy.updateMatrix(); arrowMesh.setMatrixAt(k++, dummy.matrix); }
  arrowMesh.count = k; arrowMesh.instanceMatrix.needsUpdate = true;
  dummy.scale.setScalar(1);
  // 湧き口：したくの間と、夜の始めは目立たせる
  const playing = (phase === 'prep' || phase === 'wave') && !expanding, loud = phase === 'prep' || (phase === 'wave' && waveClock < 5);
  const tNow = U.uTime.value, gsNow = gates();
  gateGlows.forEach((gl) => { gl.visible = playing && gl.userData.on; gl.material.opacity = loud ? 0.5 + 0.2 * Math.sin(tNow * 4) : 0.22 + 0.08 * Math.sin(tNow * 2.5); });
  chevMat.opacity = loud ? 0.95 : 0.4;
  gateBeams.forEach((b, i) => { b.visible = playing && loud && !!gsNow[i]; b.material.opacity = 0.5 + 0.25 * Math.sin(tNow * 4 + i); });
  if (dreamGroup.visible) for (const fl of floaters) { fl.o.position.y = fl.y0 + Math.sin(tNow * 0.6 + fl.ph) * fl.amp; if (fl.spin) fl.o.rotation.y = tNow * fl.spin + fl.ph; }
  for (const d of dust) { d.t += 0.016; d.h.scale.setScalar(d.r * (0.6 + d.t * 2.2)); d.h.position.y = 0.5 + d.t * 1.2; d.h.material.opacity = Math.max(0, 1 - d.t / 1.1); if (d.t > 1.1) scene.remove(d.h); }
  if (dust.length && dust[0].t > 1.1) dust.splice(0, dust.length, ...dust.filter((d) => d.t <= 1.1));
  chevrons.children.forEach((m, i) => {
    const gt = gsNow[(i / 9) | 0]; m.visible = playing && !!gt; if (!m.visible) return;
    const gmid = (gt.a + gt.b) / 2, glen = gt.b - gt.a, [ix, iz] = EDGE_IN[gt.edge], [ex, ez] = gatePos(gt, gmid, 0);
    const lane = (i % 3) - 1, row = ((i % 9) / 3) | 0, f = ((tNow * 0.6 + row / 3) % 1), back = 2.3 - f * 2.4, side = lane * glen * 0.3;
    m.position.set(ex - ix * back + (iz ? side : 0), 0.07, ez - iz * back + (ix ? side : 0)); m.rotation.y = Math.atan2(-iz, ix);
    m.scale.setScalar((loud ? 1.25 : 0.8) * Math.min(1, f * 5, (1 - f) * 5));
  });
  zoneMesh.visible = playing; zoneMesh.material.opacity = aimingNow ? 0.3 : 0.07;
  // 入り口から枕へ走る光（夜の始めに1回、したくの間はくり返す）
  pulseT += 0.016; let pk = 0, longest = 0;
  if (playing) for (const pts of routePaths) {
    const len = pts.length / 2, head = pulseT * 26; if (len > longest) longest = len;
    for (let q = 0; q < 7 && pk < 80; q++) { const idx = Math.floor(head) - q; if (idx < 0 || idx >= len) continue; dummy.position.set(pts[idx * 2], 0.075, pts[idx * 2 + 1]); dummy.rotation.set(-Math.PI / 2, 0, 0); dummy.scale.setScalar(1.25 - q * 0.14); dummy.updateMatrix(); pulseMesh.setMatrixAt(pk++, dummy.matrix); }
  }
  dummy.rotation.set(0, 0, 0); dummy.scale.setScalar(1); pulseMesh.count = pk; pulseMesh.instanceMatrix.needsUpdate = true;
  if (phase === 'prep' && pulseT * 26 > longest + 70) pulseT = 0;
  // 通り道：いつも薄く、置く場所を選ぶ間ははっきり
  routeDots.visible = playing; routeDots.material.opacity = aimingNow ? (pathDots.count ? 0.3 : 0.85) : 0.3 + 0.06 * Math.sin(tNow * 2);
  if (boom) { boom.t -= 0.016; boomMesh.visible = boom.t > 0; boomMesh.position.set(boom.x, 0.08, boom.z); boomMesh.scale.setScalar((boom.r || CANNON_SPLASH) * (1.2 - boom.t * 2)); boomMesh.material.opacity = Math.max(0, boom.t * 3); if (boom.t <= 0) boom = null; }
  if (uiDirty && tNow - uiAt > 0.25) { uiDirty = false; uiAt = tNow; updateButtons(); }
  const left = foes.filter((e) => !e.dying).length + toSpawn;
  gaugeEl.hidden = !(gaugeNeed > 0) || phase === 'start' || phase === 'load'; gaugeFill.style.width = `${Math.min(100, gaugeNeed > 0 ? gauge / gaugeNeed * 100 : 0)}%`;
  statsEl.textContent = `夜 ${Math.min(night, NIGHTS)} / ${NIGHTS}　ゆめ ♥${dream}　かけら ✦${shards}` + (phase === 'wave' ? `\nのこり ${left}　たおした ${killed}` + (lightMode === 'reveal' ? `　暗がりで外れた矢 ${missCount}` : '') : '') + (paused ? '\n⏸ 一時停止中（置くことはできます）' : '');
  for (const c of cands) if (c.el) { const p = screenOf((c.r[0] + c.r[2]) / 2, (c.r[1] + c.r[3]) / 2, 0.6), r = canvas.getBoundingClientRect(); c.el.style.left = `${p.x - r.left}px`; c.el.style.top = `${p.y - r.top}px`; }
  renderer.render(scene, camera);
}
let last = performance.now();
function frame(now) {
  const real = Math.min(0.1, (now - last) / 1000); last = now;
  U.uTime.value += real;
  let moved = false;
  for (const k of ['x0', 'z0', 'x1', 'z1']) if (Math.abs(shown[k] - B[k]) > 0.001) { shown[k] += (B[k] - shown[k]) * Math.min(1, real * 3.5); if (Math.abs(shown[k] - B[k]) < 0.01) shown[k] = B[k]; moved = true; }
  if (moved) { U.uMin.value.set(shown.x0, shown.z0); U.uMax.value.set(shown.x1, shown.z1); buildCurtain(shown); }
  if (fall) { stepFall(real); moved = true; }
  if (shake > 0) { shake = Math.max(0, shake - real * 1.5); moved = true; }
  const mt = fall ? 7 : expanding ? 5 : 2; if (Math.abs(margin - mt) > 0.01) { margin += (mt - margin) * Math.min(1, real * 4); moved = true; }
  if (view.yaw !== view.yawTo) { const d = view.yawTo - view.yaw, s = real * 7; view.yaw = Math.abs(d) <= s ? view.yawTo : view.yaw + Math.sign(d) * s; moved = true; }
  if (held.size && !expanding) { // WASD・矢印キーで移動
    const f = (held.has('w') || held.has('arrowup') ? 1 : 0) - (held.has('s') || held.has('arrowdown') ? 1 : 0), r = (held.has('d') || held.has('arrowright') ? 1 : 0) - (held.has('a') || held.has('arrowleft') ? 1 : 0);
    const a = view.yaw + P.spin * Math.PI / 180, sp = 9 * real / view.zoom;
    view.panX += (-Math.sin(a) * f + Math.cos(a) * r) * sp; view.panZ += (-Math.cos(a) * f - Math.sin(a) * r) * sp; moved = moved || !!(f || r);
  }
  if (moved) fitCamera();
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; camera.updateMatrixWorld(); }
  plus.forEach((p, i) => { const c = cands[i]; p.visible = expanding && !!c; if (c) { p.position.set((c.r[0] + c.r[2]) / 2, 0.6, (c.r[1] + c.r[3]) / 2); p.scale.setScalar((U.uHover.value === i ? 3.2 : 2.6) + Math.sin(U.uTime.value * 3) * 0.12); } });
  const aiming = phase === 'wave' && (!!pending || (lastMouse && !!tool && pointerDown));   // PCはカーソルを盤に乗せただけではスローにしない（ボタンを押している間だけ）
  const slow = aiming && P.slow < 1; slowEl.hidden = !slow || paused;
  let dt = paused ? 0 : midChoice ? real * 0.12 : real * timeScale * (slow ? P.slow : 1);
  while (dt > 1e-5) { const h = Math.min(dt, 1 / 40); step(h); dt -= h; }
  draw(); requestAnimationFrame(frame);
}

// ---------- さわる操作（置き方は v10 と同じ） ----------
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function groundAt(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
  const p = new THREE.Vector3(); return ray.ray.intersectPlane(ground, p) ? p : null;
}
const cellAt = (x, y) => { const g = groundAt(x, y); return g ? [Math.floor(g.x), Math.floor(g.z)] : null; };
let pointerDown = false, hoverCell = null, pending = null, lastAim = 0, previewKey = '', lastMouse = true;
try { if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch'); } catch (e) { /* 無視 */ }
const LONG_PRESS = 280;   // これより長く押してから離すと仮置きになる(ミリ秒)
const held = new Set(), MOVE_KEYS = ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
function previewPath(extraCells, extraLight) {
  const key = JSON.stringify([items.length, extraCells, extraLight, B, gateDefs, night]);
  if (key === previewKey) return; previewKey = key; trace(extraCells, extraLight, pathDots);
}
function trace(extraCells, extraLight, mesh) {
  mesh.count = 0;
  const b = blockedNodes(extraCells), cost = new Float32Array(GW * GH);
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const k = j * GW + i; if (b[k]) continue; let lit = lightAmt[k];
    if (extraLight) lit = Math.max(lit, lightPow(extraLight) * (1 - Math.hypot(nodeX(i) - extraLight.x, nodeZ(j) - extraLight.z) / lightR(extraLight)));
    cost[k] = 1 + baseNear[k] * 0.6 + lit * P.lightHate * hateOn();
  }
  const d = dijkstra(b, cost), gs = gates(), paths = []; let n = 0;
  for (const g of gs) for (const f of (gs.length > 1 ? [0.3, 0.7] : [0.2, 0.5, 0.8])) {
    const t = g.a + (g.b - g.a) * f, pts = []; paths.push(pts);
    const [sx, sz] = gatePos(g, t, 0.4); let i = ni(sx), j = nj(sz);
    if (d[j * GW + i] === Infinity) continue;
    for (let guard = 0; guard < 600 && d[j * GW + i] > 0 && n < 900; guard++) {
      let best = d[j * GW + i], bi = 0, bj = 0;
      for (const [di, dj] of NB) { if (!canStep(b, i, j, di, dj)) continue; const v = d[(j + dj) * GW + i + di]; if (v < best) { best = v; bi = di; bj = dj; } }
      if (!bi && !bj) break; i += bi; j += bj;
      if (guard % 2 === 0) { dummy.position.set(nodeX(i), 0.06, nodeZ(j)); dummy.rotation.set(-Math.PI / 2, 0, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); mesh.setMatrixAt(n++, dummy.matrix); pts.push(nodeX(i), nodeZ(j)); }
    }
  }
  dummy.rotation.set(0, 0, 0); mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
  if (mesh === routeDots) routePaths = paths;
}
function hidePreview() { pathDots.count = 0; previewKey = ''; }
// 置く前に見せる、半透明のおもちゃ
const ghostModels = {}, ghostBlocks = [];
function ghostModel(t) {
  if (ghostModels[t]) return ghostModels[t];
  const src = t === 'light' ? props.mushroom_light : props[TOYS[t].model], m = src.clone(); m.scale.setScalar(t === 'light' ? 0.45 : TOYS[t].scale);
  m.traverse((o) => { if (o.isMesh) { o.material = patch(o.material.clone()); o.material.transparent = true; o.material.opacity = 0.72; o.material.depthWrite = false; o.castShadow = false; o.renderOrder = 7; } });
  m.visible = false; scene.add(m); return (ghostModels[t] = m);
}
function setGhostAlpha(m, a) { m.traverse((o) => { if (o.isMesh) o.material.opacity = a; }); }
function hideGhostModels() { for (const k in ghostModels) ghostModels[k].visible = false; for (const b of ghostBlocks) b.visible = false; }
function showGhost(cell) {
  hoverCell = cell; hideGhostModels();
  for (const g of ghostCells) g.visible = false; ghostRing.visible = false;
  const live = !expanding && (phase === 'prep' || phase === 'wave'), show = !!tool && !!cell && live;
  const focus = live && cell ? occupantAt(cell[0], cell[1]) : null;      // 指やマウスの下のタワーだけ、範囲の輪を出す
  for (const it of items) if (it.type === 'tower') it.ring.visible = it === focus;
  aimingNow = show; coverMesh.visible = show && !!TOYS[tool];
  if (!show) { hidePreview(); return; }
  lastAim = performance.now();
  if (tool === 'erase') {
    hidePreview(); const it = occupantAt(cell[0], cell[1]);
    (it ? it.cells : [cell]).forEach(([x, z], i) => { const g = ghostCells[i]; g.visible = true; g.position.set(x + 0.5, (it ? (it.type === 'block' ? 0.65 : it.high + 0.08) : 0.05), z + 0.5); g.material.color.set(it ? 0xff5a4a : 0x999999); });
    return;
  }
  const c = canPlace(tool, cell[0], cell[1]);
  c.cells.forEach(([x, z], i) => { const g = ghostCells[i]; g.visible = true; const pr = propAt(x, z); g.position.set(x + 0.5, (c.high || (pr ? 1 : 0)) + 0.05, z + 0.5); g.material.color.set(c.ok ? 0x5fb878 : 0xff5a4a); });
  if (SHAPES[tool]) c.cells.forEach(([x, z], i) => {
    if (!ghostBlocks[i]) { const b = props.toy_block_a.clone(); b.userData.mats = []; b.traverse((o) => { if (o.isMesh) { const m = o.material.clone(); m.transparent = true; m.depthWrite = false; o.material = m; o.castShadow = false; o.renderOrder = 7; b.userData.mats.push(m); } }); scene.add(b); ghostBlocks[i] = b; }
    const b = ghostBlocks[i]; b.visible = true; b.position.set(x + 0.5, 0, z + 0.5); for (const m of b.userData.mats) { if (m.name === 'block_paint') m.color.set(BLOCK_COLORS[nextColor % BLOCK_COLORS.length]); m.opacity = c.ok ? 0.6 : 0.28; }
  });
  else { const m = ghostModel(tool); m.visible = true; m.position.set(cell[0] + 0.5, c.high || 0, cell[1] + 0.5); setGhostAlpha(m, c.ok ? 0.72 : 0.3); }
  const hi = { high: c.high, kind: TOYS[tool] ? TOYS[tool].kind : 'bow' }, R = TOYS[tool] ? towerRange(hi) : tool === 'light' ? lightR(hi) : 0;
  if (R) { ghostRing.visible = true; ghostRing.scale.setScalar(R); ghostRing.position.set(cell[0] + 0.5, 0.05, cell[1] + 0.5); }
  if (c.ok && SHAPES[tool]) previewPath(c.cells, null);
  else if (c.ok && tool === 'light' && lightMode === 'avoid') previewPath(null, { x: cell[0] + 0.5, z: cell[1] + 0.5, high: c.high });
  else hidePreview();
}
const confirmEl = document.getElementById('confirm');
const clampCell = (c) => [Math.max(B.x0, Math.min(B.x1 - 1, c[0])), Math.max(B.z0, Math.min(B.z1 - 1, c[1]))];
const NUDGE = [[1, 0], [-1, 0], [0, 1], [0, -1]], ARROWS = ['→', '↘', '↓', '↙', '←', '↖', '↑', '↗'];
function setPending(cell) {
  pending = cell ? { cell } : null; confirmEl.hidden = !pending;
  showGhost(pending ? pending.cell : null);
  if (!pending) return;
  const o = screenOf(cell[0] + 0.5, cell[1] + 0.5);
  confirmEl.querySelectorAll('[data-n]').forEach((b) => { const [dx, dz] = NUDGE[+b.dataset.n], s = screenOf(cell[0] + 0.5 + dx, cell[1] + 0.5 + dz), a = Math.atan2(s.y - o.y, s.x - o.x); b.textContent = ARROWS[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8]; b.dataset.ang = a; });
  [...confirmEl.querySelectorAll('[data-n]')].sort((a, b) => Math.cos(+a.dataset.ang) - Math.cos(+b.dataset.ang)).forEach((b, i) => { b.style.order = i + 1; });
  document.getElementById('cRot').hidden = !SHAPES[tool];
  document.getElementById('cOk').disabled = !(tool === 'erase' ? !!occupantAt(cell[0], cell[1]) : canPlace(tool, cell[0], cell[1]).ok);
}
function commit(cell) {
  if (!tool || !cell || !(phase === 'prep' || phase === 'wave')) return false;
  if (tool === 'erase') { const it = itemAt(cell[0], cell[1]); if (it && it.type === 'prop') { toast('床の物は動かせません'); snd.sfx('no'); return false; } if (!it) return false; removeItem(it); return true; }
  return place(tool, cell[0], cell[1]);
}
function cancelPlacing(dropTool) { setPending(null); if (dropTool) { tool = null; updateButtons(); } showGhost(null); }
confirmEl.querySelectorAll('[data-n]').forEach((b) => { b.onclick = () => { if (!pending) return; const [dx, dz] = NUDGE[+b.dataset.n]; setPending(clampCell([pending.cell[0] + dx, pending.cell[1] + dz])); }; });
document.getElementById('cOk').onclick = () => { if (pending && commit(pending.cell)) setPending(null); else if (pending) setPending(pending.cell); };
document.getElementById('cNo').onclick = () => cancelPlacing(false);
document.getElementById('cRot').onclick = () => { rot = (rot + 1) % 4; if (pending) setPending(pending.cell); };
window.addEventListener('keyup', (ev) => held.delete(ev.key.toLowerCase()));
window.addEventListener('blur', () => held.clear());
window.addEventListener('keydown', (ev) => {
  const k = ev.key.toLowerCase();
  if (ev.target && ev.target.tagName === 'INPUT') return;
  if (MOVE_KEYS.includes(k)) { held.add(k); ev.preventDefault(); return; }
  if (k === 'escape') cancelPlacing(!pending);   // 仮置き中は仮置きだけやめる。もう一度で道具もしまう
  else if (k === 'q') view.yawTo -= Math.PI / 2;
  else if (k === 'e') view.yawTo += Math.PI / 2;
  else if (k === 'r') { rot = (rot + 1) % 4; if (pending) setPending(pending.cell); else showGhost(hoverCell); }
  else if (k === ' ') { ev.preventDefault(); document.getElementById('pause').click(); }
  else if (k === 'enter' && pending) document.getElementById('cOk').click();
});
function panSoThat(g, cx, cy) { const now = groundAt(cx, cy); if (!g || !now) return; view.panX += g.x - now.x; view.panZ += g.z - now.z; fitCamera(); }
function zoomAt(factor, cx, cy) { if (expanding) return; const g = groundAt(cx, cy); view.zoom *= factor; fitCamera(); panSoThat(g, cx, cy); }
const touches = new Map(); let camDrag = null, press = null;
const mid = () => { const [a, b] = [...touches.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x) }; };
canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
canvas.addEventListener('pointerdown', (ev) => {
  canvas.setPointerCapture(ev.pointerId); touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  const mouse = ev.pointerType === 'mouse'; lastMouse = mouse; document.body.classList.toggle('touch', !mouse);
  if (expanding) { pointerDown = true; U.uHover.value = candAt(ev.clientX, ev.clientY); return; }
  if (mouse && (ev.button !== 0 || !tool)) { // 右・中ボタン、または何も持っていないときの左ドラッグ＝移動
    pointerDown = false; camDrag = { g: groundAt(ev.clientX, ev.clientY), x: ev.clientX, y: ev.clientY, moved: false, right: ev.button === 2 }; ev.preventDefault(); return;
  }
  if (touches.size === 2) { // 指2本＝ズーム・移動・ひねって回転（仮置きもスローも始めない）
    pointerDown = false; press = null; const m = mid(); camDrag = { g: groundAt(m.x, m.y), d: m.d, ang: m.ang, two: true }; return;
  }
  if (camDrag) return;
  pointerDown = true; press = { x: ev.clientX, y: ev.clientY, drag: false, g: groundAt(ev.clientX, ev.clientY), grab: null, t: performance.now(), confirm: mouse && !!pending };
  if (mouse) { if (!pending) showGhost(cellAt(ev.clientX, ev.clientY)); return; }
  if (pending && press.g) { // 仮置きの半透明のおもちゃをつかんだら、指で動かせる
    const o = screenOf(pending.cell[0] + 0.5, pending.cell[1] + 0.5);
    if (Math.hypot(ev.clientX - o.x, ev.clientY - o.y) < 48) press.grab = { dx: pending.cell[0] + 0.5 - press.g.x, dz: pending.cell[1] + 0.5 - press.g.z };
  }
});
canvas.addEventListener('pointermove', (ev) => {
  if (touches.has(ev.pointerId)) touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (expanding) { U.uHover.value = candAt(ev.clientX, ev.clientY); return; }
  if (camDrag) {
    if (touches.size >= 2 && camDrag.two) {
      const m = mid(); let da = m.ang - camDrag.ang; if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
      view.zoom *= m.d / camDrag.d; view.yaw += TWIST * da; view.yawTo = view.yaw; camDrag.d = m.d; camDrag.ang = m.ang; fitCamera(); panSoThat(camDrag.g, m.x, m.y);
    } else if (touches.size === 1 && ev.pointerType === 'mouse') { if (Math.hypot(ev.clientX - camDrag.x, ev.clientY - camDrag.y) > 5) camDrag.moved = true; if (camDrag.moved) panSoThat(camDrag.g, ev.clientX, ev.clientY); }
    return;
  }
  if (ev.pointerType === 'mouse') { if (!pending) showGhost(cellAt(ev.clientX, ev.clientY)); return; }   // 仮置き中は半透明をその場に残す
  if (!pointerDown || !press) return;
  if (Math.hypot(ev.clientX - press.x, ev.clientY - press.y) > 10) press.drag = true;
  if (!press.drag) return;
  if (press.grab) { const g = groundAt(ev.clientX, ev.clientY); if (g) { const c = clampCell([Math.floor(g.x + press.grab.dx), Math.floor(g.z + press.grab.dz)]); if (!pending || c[0] !== pending.cell[0] || c[1] !== pending.cell[1]) setPending(c); } }
  else panSoThat(press.g, ev.clientX, ev.clientY);   // 指1本でなぞる＝移動
});
canvas.addEventListener('pointerup', (ev) => {
  touches.delete(ev.pointerId);
  if (expanding) { if (pointerDown) { pointerDown = false; const i = candAt(ev.clientX, ev.clientY); if (i >= 0) pickCand(i); } return; }
  if (camDrag) {
    if (camDrag.two && !camDrag.snapped) { camDrag.snapped = true; view.yawTo = Math.round(view.yaw / (Math.PI / 2)) * (Math.PI / 2); }   // 指を離したら90度きざみに落ち着く
    if (touches.size === 0) { if (!camDrag.two && !camDrag.moved) { if (camDrag.right) cancelPlacing(!pending); else showGhost(cellAt(ev.clientX, ev.clientY)); } camDrag = null; }
    return;
  }
  if (!pointerDown) return; pointerDown = false;
  const cell = cellAt(ev.clientX, ev.clientY);
  if (ev.pointerType === 'mouse') {
    if (press && press.confirm) { if (pending && commit(pending.cell)) { setPending(null); previewKey = ''; showGhost(cell); } else if (pending) setPending(pending.cell); }   // 仮置き中のクリック＝確定
    else if (press && performance.now() - press.t > LONG_PRESS && tool && cell && inBoardCell(cell[0], cell[1])) setPending(cell);   // 長押しして離す＝そのマスに仮置き（まだ置かない）
    else { commit(cell); previewKey = ''; showGhost(cell); }   // 素早いクリック＝すぐ置く
  }
  else if (press && !press.drag) { if (tool && cell && inBoardCell(cell[0], cell[1])) setPending(cell); else showGhost(cell); }   // 指1本を離したときに、はじめて仮置き
  press = null;
});
canvas.addEventListener('pointercancel', (ev) => { touches.delete(ev.pointerId); if (touches.size === 0) camDrag = null; pointerDown = false; press = null; });
canvas.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse' && !pointerDown) showGhost(null); });
canvas.addEventListener('wheel', (ev) => { ev.preventDefault(); zoomAt(Math.exp(-ev.deltaY * 0.0015), ev.clientX, ev.clientY); }, { passive: false });
const ctr = () => { const r = canvas.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
document.getElementById('rotL').onclick = () => { view.yawTo -= Math.PI / 2; };
document.getElementById('rotR').onclick = () => { view.yawTo += Math.PI / 2; };
document.getElementById('zoomIn').onclick = () => zoomAt(1.3, ...ctr());
document.getElementById('zoomOut').onclick = () => zoomAt(1 / 1.3, ...ctr());
document.getElementById('viewReset').onclick = () => { view.yaw = view.yawTo = 0; view.zoom = 1; view.panX = view.panZ = 0; fitCamera(); };

// ---------- ボタン類 ----------
const slowEl = document.getElementById('slow'), statsEl = document.getElementById('stats'), toastEl = document.getElementById('toast');
const toolsEl = document.getElementById('tools'), hintEl = document.getElementById('hint');
let toastTimer = 0;
function toast(msg, ms = 1800) { toastEl.textContent = msg; toastEl.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms); }
const HINTS = {
  load: '読み込み中…',
  prep: 'おもちゃを置いて、夜にそなえましょう。',
  wave: '',
  reward: '',
  expand: 'どこを広げますか？',
  win: '', lose: '', start: '', fall: '',
};
function updateButtons() {
  toolsEl.querySelectorAll('button').forEach((b) => {
    const id = b.dataset.tool; b.classList.toggle('on', id === tool);
    if (BUY[id]) { const c = costOf(id); b.querySelector('small').textContent = ` ✦${c}`; b.classList.toggle('empty', shards < c || (id === 'light' && lightMode === 'none')); }
    if (TOYS[id]) b.hidden = !mods.toys[TOYS[id].kind];
  });
  lmodeEl.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === lightMode));
  const st = document.getElementById('start');
  st.textContent = phase === 'prep' ? `▶ 夜 ${night} をはじめる（敵 ${waveSize(night)}）` : phase === 'wave' ? `夜 ${night} …` : phase === 'expand' ? '広げる場所をえらぶ' : phase === 'reward' ? 'ごほうびをえらぶ' : phase === 'start' ? 'おもちゃをえらぶ' : phase === 'fall' ? '…' : '—';
  st.disabled = phase !== 'prep';
  document.getElementById('pause').textContent = paused ? '▶ 再開' : '⏸ 一時停止';
  document.getElementById('pause').classList.toggle('on', paused);
  document.getElementById('speed').textContent = `速さ ×${timeScale}`;
  hintEl.textContent = HINTS[phase];
}
const lmodeEl = document.getElementById('lmode');
function setLightMode(m) {
  lightMode = m; try { localStorage.setItem(LMODE_KEY, m); } catch (e) { /* 無視 */ }
  if (m === 'none' && tool === 'light') tool = null;
  for (const it of items) refreshItemLook(it);
  rebuildFields(); updateButtons(); toast(LIGHT_MODES.find((x) => x[0] === m)[2], 4000);
}
for (const [id, label] of LIGHT_MODES) { const b = document.createElement('button'); b.dataset.mode = id; b.textContent = label; b.onclick = () => setLightMode(id); lmodeEl.append(b); }
for (const [id, label] of TOOLS) {
  const b = document.createElement('button'); b.dataset.tool = id; b.textContent = label; if (BUY[id]) b.append(document.createElement('small'));
  b.onclick = () => { if (id === 'rot') { rot = (rot + 1) % 4; toast('積み木の向きを変えました'); } else tool = tool === id ? null : id; setPending(pending && tool ? pending.cell : null); updateButtons(); };
  toolsEl.append(b);
}
document.getElementById('start').onclick = startNight;
document.getElementById('pause').onclick = () => { paused = !paused; snd.setDuck(paused); updateButtons(); };
document.getElementById('speed').onclick = () => { timeScale = timeScale % 3 + 1; updateButtons(); };
document.getElementById('again').onclick = () => location.reload();
// 音：ボタンを押した音、消音ボタン、音量つまみ
document.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b && b.id !== 'cOk' && b.id !== 'mute') snd.sfx('tick'); }, true);
const muteEl = document.getElementById('mute');
const showMute = () => { muteEl.textContent = snd.settings.mute ? '🔇' : '🔊'; muteEl.classList.toggle('off', snd.settings.mute); };
muteEl.onclick = () => { snd.unlock(); snd.setMute(!snd.settings.mute); showMute(); if (!snd.settings.mute) snd.sfx('tick'); };
for (const [id, kind, test] of [['volMusic', 'music', null], ['volSfx', 'sfx', 'light']]) {
  const inp = document.getElementById(id); inp.value = Math.round(snd.settings[kind] * 100);
  inp.oninput = () => { snd.setVolume(kind, inp.value / 100); if (snd.settings.mute) { snd.setMute(false); showMute(); } };
  if (test) inp.onchange = () => snd.sfx(test);
}
showMute();
const slidersEl = document.getElementById('sliders');
function buildSliders() {
  slidersEl.innerHTML = '';
  for (const [key, label, min, max, stepv] of SLIDERS) {
    const row = document.createElement('label'); row.className = 'slider';
    const name = document.createElement('span'); name.textContent = label;
    const inp = document.createElement('input'); Object.assign(inp, { type: 'range', min, max, step: stepv, value: P[key] });
    const out = document.createElement('output'); out.textContent = P[key];
    inp.oninput = () => { P[key] = +inp.value; out.textContent = P[key]; saveTune(); applyTune(key); };
    row.append(name, inp, out); slidersEl.append(row);
  }
}
function applyTune(key) {
  for (const it of items) refreshItemLook(it);
  if (key === 'tilt' || key === 'spin') fitCamera();
  if (key === 'spawnW') unblock();
  if (['lightR', 'lightHate', 'spread', 'crowd', 'spawnW', 'highLightR', 'highHate'].includes(key)) rebuildFields();
  updateButtons();
}
document.getElementById('reset').onclick = () => { for (const s of SLIDERS) P[s[0]] = s[5]; saveTune(); buildSliders(); applyTune('spawnW'); fitCamera(); };

// ---------- はじめる（素材が読み込めたら呼ばれる） ----------
function startGame() {
  // ホコリ虫を部品ごとにまとめて描く
  props.dust_bug.updateMatrixWorld(true);
  const inv0 = new THREE.Matrix4().copy(props.dust_bug.matrixWorld).invert();
  props.dust_bug.traverse((o) => {
    if (!o.isMesh) return;
    const body = o.material.name === 'dust', mat = body ? patch(o.material.clone()) : o.material;
    if (body) mat.color.setScalar(1).multiplyScalar(0.42);
    else if (o.material.name === 'bug_eye' && o.material.emissive) { o.material.emissive.set(0xfff2a8); o.material.emissiveIntensity = 1.6; }
    const im = new THREE.InstancedMesh(o.geometry, mat, MAX_E); im.count = 0; im.frustumCulled = false; im.castShadow = body; scene.add(im);
    bugParts.push({ mesh: im, local: new THREE.Matrix4().multiplyMatrices(inv0, o.matrixWorld), body });
  });
  for (const [kind, x0, z0, w, d, o] of PROPS) {
    const cells = []; for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) cells.push([x, z]);
    const it = { type: 'prop', kind, x0, z0, w, d, o, cells, high: 0 }; items.push(it); buildMesh(it);
  }
  shards = P.startShards; gaugeNeed = P.gaugeNeed; buildSliders(); buildCurtain(shown); rollGates(); rebuildFields(); setPhase('start'); fitCamera();
  document.body.dataset.ready = '1';
  requestAnimationFrame(frame);
}
window.__tb = { P, B, mods, taken, famCount, nightTimes, get picks() { return picks; }, get midCount() { return midCount; }, get rewardOpen() { return !rewardEl.hidden; }, get offerKind() { return offerKind; }, place, startNight, pickCand, pickReward, setLightMode, get shards() { return shards; }, set shards(v) { shards = v; }, get offers() { return offers; }, get lightMode() { return lightMode; }, costOf, screenOf, get items() { return items; }, get foes() { return foes; }, get cands() { return cands; },
  get state() { return { night, phase, dream, killed, toSpawn, foes: foes.length, wallsDown, falling: !!fall, shards, missCount, gates: gates().map((g) => g.edge), pending: pending && pending.cell, yaw: view.yaw, yawTo: view.yawTo, pan: [view.panX, view.panZ], slow: !slowEl.hidden }; }, canPlace, spawnFoe, speed(n) { timeScale = n; }, view, FULL, BED, removeItem, setGates(d) { gateDefs = d; rebuildFields(); }, get gateList() { return gates(); }, fitCamera,
  fallNow() { for (const k of ['x0', 'z0', 'x1', 'z1']) B[k] = LIMIT[k]; night = FALL_AFTER; clearFoes(); toSpawn = 0; rewardEl.hidden = true; setPhase('fall'); } };
