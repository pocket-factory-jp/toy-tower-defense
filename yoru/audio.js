// 5つの夜の音。BGM は audio/*.mp3（生成した曲）、効果音はその場で合成する（素材ファイルなし）。
// 画面を最初にさわったときに鳴り始める。音量は localStorage に残す。
const KEY = 'toy-td-yoru-sound';
const S = { music: 0.6, sfx: 0.8, mute: false };
try { const sv = JSON.parse(localStorage.getItem(KEY) || '{}'); for (const k of ['music', 'sfx']) if (typeof sv[k] === 'number' && sv[k] >= 0 && sv[k] <= 1) S[k] = sv[k]; S.mute = !!sv.mute; } catch (e) { /* 初期値のまま */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* 無視 */ } };

const at = (f) => new URL(f, import.meta.url).href.split('?')[0];   // このファイルの場所から探す（別のページからも同じ曲を使える）
const TRACKS = { prep: at('audio/prep.mp3'), night: at('audio/night.mp3'), boss: at('audio/boss.mp3') };
const TRACK_GAIN = { prep: 1, night: 0.8, boss: 0.8 };
const LOOP_PAD = 0.5, LOOP_LEN = { prep: 68.571, night: 73.846, boss: 72.727 };   // 曲の前後に0.5秒の余白、その間が輪になる
const VER = new URL(import.meta.url).search;

let ctx = null, out, sfxBus, musicBus, wet, noiseBuf;
let want = null, duck = 1;
const lastAt = {};
export const log = [];                 // 確認用：鳴らした効果音の名前
export const settings = S;
export const dbg = () => ({ ctx, out, sfxBus, musicBus });

function setup() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
  try { ctx = new AC({ latencyHint: 'balanced' }); } catch (e) { ctx = new AC(); }   // 音の処理に余裕を持たせて、途切れにくくする
  out = ctx.createGain(); out.connect(ctx.destination);
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2; comp.connect(out);
  sfxBus = ctx.createGain(); sfxBus.connect(comp);
  musicBus = ctx.createGain(); musicBus.connect(out);
  // 部屋の響き：軽いこだま2本（重い残響の計算は使わない。BGMが途切れる原因になりうるため）
  wet = ctx.createGain(); wet.gain.value = 0.35;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; wet.connect(lp);
  for (const [time, fb] of [[0.137, 0.42], [0.211, 0.36]]) {
    const d = ctx.createDelay(0.5), f = ctx.createGain(); d.delayTime.value = time; f.gain.value = fb;
    lp.connect(d); d.connect(f); f.connect(d); d.connect(sfxBus);
  }
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  applyVolume();
  ctx.addEventListener('statechange', () => { if (ctx.state === 'running') syncMusic(); });
  if (ENGINE === 'buf') loadTrack('prep').then(() => loadTrack('night')).then(() => loadTrack('boss'));
  return true;
}
function applyVolume() {
  if (!ctx) return;
  const t = ctx.currentTime;
  sfxBus.gain.setTargetAtTime(S.mute ? 0 : S.sfx, t, 0.03);
  musicBus.gain.setTargetAtTime(S.mute ? 0 : S.music * S.music * duck, t, 0.25);
}
export function setVolume(kind, v) { S[kind] = Math.max(0, Math.min(1, v)); save(); applyVolume(); }
export function setMute(m) { S.mute = !!m; save(); applyVolume(); }
export function setDuck(on) { duck = on ? 0.35 : 1; applyVolume(); }

// 最初の操作で音を出せるようにする
export function unlock() {
  touched = true;
  if (setup() && ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {});
  syncMusic();
}
for (const ev of ['pointerdown', 'pointerup', 'keydown', 'touchend', 'click']) window.addEventListener(ev, unlock, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) for (const e of Object.values(els)) e.el.pause();
  if (!ctx) return;
  if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
});

// ---------- BGM ----------
// 鳴らし方は2通り。ふつうは audio 要素をそのまま鳴らす（別ゲームで安定して鳴っている方式）。
// 音量を変えられない端末（iPhone など）だけ、Web Audio に丸ごと読み込んで鳴らす。?bgm=el / ?bgm=buf で指定もできる。
const ENGINE = (() => {
  const q = new URLSearchParams(location.search).get('bgm'); if (q === 'el' || q === 'buf') return q;
  try { const a = new Audio(); a.volume = 0.5; return a.volume === 0.5 ? 'el' : 'buf'; } catch (e) { return 'buf'; }
})();
export const engine = ENGINE;
export const dbgEls = () => els;
let touched = false;
const els = {};                        // name -> { el, ready, lv, to, step }
let elTimer = null, elCur = null, lastKick = 0;
const clamp01 = (v) => Math.max(0, Math.min(1, v));
async function loadEl(name) {
  if (els[name]) return; const e = (els[name] = { el: new Audio(), ready: false, lv: 0, to: 0, step: 1 });
  e.el.preload = 'auto';
  for (let i = 0; i < 4 && !e.ready; i++) {
    try { const res = await fetch(TRACKS[name] + VER); if (!res.ok) throw new Error(res.status); e.el.src = URL.createObjectURL(await res.blob()); e.ready = true; }   // 丸ごと受け取ってから渡す（流しながら再生しない）
    catch (err) { await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  if (!e.ready) { delete els[name]; return; }
  syncMusic();
}
function elTick() {
  const now = performance.now();
  for (const [name, e] of Object.entries(els)) {
    if (!e.ready) continue; const a = e.el;
    e.lv = e.to > e.lv ? Math.min(e.to, e.lv + e.step) : Math.max(e.to, e.lv - e.step);
    if (e.to === 0 && e.lv === 0) { if (!a.paused) a.pause(); continue; }
    // 輪の終わりで少し絞って頭へ戻す
    const end = LOOP_PAD + LOOP_LEN[name], pos = a.currentTime;
    if (a.ended || pos >= end - 0.04) { try { a.currentTime = LOOP_PAD; } catch (err) { /* 無視 */ } }
    const dip = clamp01(Math.min((end - pos) / 0.35, (pos - LOOP_PAD + 0.08) / 0.3));
    a.volume = clamp01(e.lv * dip * TRACK_GAIN[name] * (S.mute ? 0 : S.music * S.music * duck));
    // 止まっていたら鳴らし直す（見張り）
    if (a.paused && e.to > 0 && touched && !document.hidden && now - lastKick > 700) { lastKick = now; const pr = a.play(); if (pr && pr.catch) pr.catch(() => {}); }
  }
}
function syncEl() {
  for (const n of Object.keys(TRACKS)) if (!els[n]) { loadEl(n); break; }
  if (!elTimer) elTimer = setInterval(elTick, 50);
  if (want && !(els[want] && els[want].ready)) return;     // 次の曲が読めるまでは今の曲を流し続ける
  if (elCur === want) return;
  if (elCur && els[elCur]) { els[elCur].to = 0; els[elCur].step = 1 / (0.9 * 20); }
  elCur = want; if (!want) return;
  const e = els[want]; e.to = 1; e.step = 1 / ((want === 'boss' ? 0.4 : 1.0) * 20);
  if (e.lv === 0) { try { e.el.currentTime = LOOP_PAD; } catch (err) { /* 無視 */ } }
  lastKick = 0; elTick();
}
// 曲は丸ごと読み込んでから鳴らす（流しながらの再生は途切れや遅れの原因になった）。つなぎ目のない輪にしてある。
const tracks = {};                     // name -> { buf, state }
let cur = null;                        // { name, src, g }
async function loadTrack(name) {
  if (tracks[name]) return; const tr = (tracks[name] = { buf: null, state: 'loading' });
  for (let i = 0; i < 4 && !tr.buf; i++) {
    try {
      const res = await fetch(TRACKS[name] + VER); if (!res.ok) throw new Error(res.status);
      const data = await res.arrayBuffer();
      tr.buf = await new Promise((ok, ng) => { const pr = ctx.decodeAudioData(data, ok, ng); if (pr && pr.catch) pr.catch(ng); });
    } catch (e) { await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  tr.state = tr.buf ? 'ready' : 'failed';
  if (!tr.buf) delete tracks[name];    // 次に必要になったとき、もう一度読みに行く
  syncMusic();
}
function syncMusic() {
  if (ENGINE === 'el') { syncEl(); return; }
  if (!ctx) return;
  if (want && !tracks[want]) loadTrack(want);
  if (cur && cur.name === want) return;
  const ready = want && tracks[want] && tracks[want].buf;
  if (want && !ready) return;          // 次の曲が読めるまでは今の曲を流し続ける
  const t = ctx.currentTime;
  if (cur) { const old = cur; cur = null; old.g.gain.cancelScheduledValues(t); old.g.gain.setTargetAtTime(0.0001, t, 0.35); old.src.stop(t + 2); old.src.onended = () => old.g.disconnect(); }
  if (!want) return;
  const buf = tracks[want].buf, src = ctx.createBufferSource(), g = ctx.createGain();
  src.buffer = buf; src.loop = true; src.loopStart = LOOP_PAD; src.loopEnd = LOOP_PAD + LOOP_LEN[want];
  g.gain.setValueAtTime(0.0001, t); g.gain.setTargetAtTime(TRACK_GAIN[want], t, want === 'boss' ? 0.2 : 0.5);
  src.connect(g); g.connect(musicBus); src.start(t, LOOP_PAD);
  cur = { name: want, src, g };
}
export function music(name) { if (name === want) return; want = name; syncMusic(); }
export const nowPlaying = () => (ENGINE === 'el' ? (elCur && els[elCur] && !els[elCur].el.paused ? elCur : null) : cur ? cur.name : null);
export const wanted = () => want;

// ---------- 効果音の部品 ----------
const rnd = (a, b) => a + Math.random() * (b - a);
function env(g, t, a, d, peak) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
let voices = 0;
const MAX_VOICES = 28;                // 同時に鳴らす部品の上限。超えたぶんは鳴らさない
const track = (n) => { voices++; n.onended = () => { voices--; }; };
function tone(f, d, o = {}) {
  if (voices >= MAX_VOICES) return;
  const t = ctx.currentTime + (o.at || 0), osc = ctx.createOscillator(), g = ctx.createGain();
  osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || d));
  env(g, t, o.a || 0.004, d, o.g || 0.3);
  osc.connect(g); g.connect(sfxBus); if (o.wet) { const w = ctx.createGain(); w.gain.value = o.wet; g.connect(w); w.connect(wet); }
  track(osc); osc.start(t); osc.stop(t + (o.a || 0.004) + d + 0.05);
}
function noise(f, d, o = {}) {
  if (voices >= MAX_VOICES) return;
  const t = ctx.currentTime + (o.at || 0), src = ctx.createBufferSource(), flt = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = noiseBuf; src.loop = true;
  flt.type = o.type || 'bandpass'; flt.Q.value = o.q || 1; flt.frequency.setValueAtTime(f, t);
  if (o.to) flt.frequency.exponentialRampToValueAtTime(o.to, t + d);
  env(g, t, o.a || 0.003, d, o.g || 0.3);
  src.connect(flt); flt.connect(g); g.connect(sfxBus); if (o.wet) { const w = ctx.createGain(); w.gain.value = o.wet; g.connect(w); w.connect(wet); }
  track(src); src.start(t, Math.random()); src.stop(t + (o.a || 0.003) + d + 0.05);
}
// おもちゃの鉄琴のような音
function bell(f, o = {}) {
  const g = o.g || 0.22, d = o.d || 0.9;
  tone(f, d, { at: o.at, g, wet: o.wet == null ? 0.5 : o.wet });
  tone(f * 2.76, d * 0.35, { at: o.at, g: g * 0.35 });
  tone(f * 5.4, d * 0.12, { at: o.at, g: g * 0.15 });
}
// 木のおもちゃがコトンと当たる音
function knock(f, g = 0.4, at = 0) {
  tone(f, 0.09, { at, to: f * 0.6, g, type: 'triangle' });
  tone(f * 2.4, 0.04, { at, g: g * 0.4 });
  noise(1800, 0.03, { at, g: g * 0.5, q: 0.8 });
}
const N = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, Bb4: 466.16, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, C6: 1046.5, D6: 1174.7, E6: 1318.5, G6: 1568 };

// 名前, 続けて鳴らせる最短の間隔（秒）, 鳴らし方
const SFX = {
  tick: [0.03, () => tone(900, 0.04, { a: 0.005, g: 0.12, type: 'triangle' })],
  block: [0.03, () => knock(rnd(300, 340), 0.45)],
  tower: [0.03, () => { knock(230, 0.5); bell(N.E5, { at: 0.06, g: 0.14, d: 0.5 }); bell(N.A5, { at: 0.14, g: 0.12, d: 0.6 }); }],
  light: [0.03, () => { knock(380, 0.25); bell(N.D6, { at: 0.04, g: 0.16, d: 1.1 }); bell(N.A5, { at: 0.04, g: 0.08, d: 1.1 }); }],
  remove: [0.03, () => { tone(520, 0.1, { to: 260, g: 0.22, type: 'triangle' }); noise(900, 0.08, { to: 300, g: 0.12 }); }],
  no: [0.12, () => { tone(196, 0.07, { g: 0.2, type: 'triangle' }); tone(165, 0.1, { at: 0.09, g: 0.2, type: 'triangle' }); }],
  bow: [0.09, () => { const f = rnd(560, 700); tone(f, 0.09, { to: f * 0.55, a: 0.006, g: 0.1, type: 'triangle' }); tone(f * 2, 0.04, { a: 0.006, g: 0.025 }); }],
  cannon: [0.08, () => { tone(190, 0.16, { to: 70, g: 0.42 }); noise(700, 0.09, { type: 'lowpass', g: 0.25 }); }],
  boom: [0.08, () => { noise(900, 0.32, { type: 'lowpass', to: 140, g: 0.42, wet: 0.5 }); tone(95, 0.25, { to: 45, g: 0.4 }); }],
  pop: [0.07, () => { const f = rnd(520, 760); tone(f, 0.08, { to: f * 1.9, a: 0.006, g: 0.14 }); }],
  shard: [0.11, () => bell([N.E6, N.G6, N.D6, N.C6][(Math.random() * 4) | 0], { g: 0.055, d: 0.35, wet: 0.3 })],
  squeak: [0.16, () => { const f = rnd(1300, 1700); tone(f, 0.06, { to: f * 1.5, g: 0.06, type: 'triangle' }); }],
  leak: [0.12, () => { tone(N.D4, 0.3, { to: N.D4 * 0.84, g: 0.34, type: 'triangle', wet: 0.5 }); tone(N.D4 / 2, 0.35, { g: 0.3 }); }],
  leakBig: [0.3, () => { for (let i = 0; i < 3; i++) { tone(N.D4 / (1 + i * 0.12), 0.5, { at: i * 0.16, to: 90, g: 0.4, type: 'triangle', wet: 0.6 }); } tone(60, 0.9, { g: 0.45 }); }],
  nightStart: [1, () => { noise(300, 1.6, { a: 0.9, to: 900, g: 0.1, q: 0.7, wet: 0.8 }); [N.A5, N.F5, N.D5].forEach((f, i) => bell(f, { at: 0.15 + i * 0.28, g: 0.2, d: 1.4 })); tone(N.D4 / 2, 1.8, { at: 0.7, a: 0.3, g: 0.2 }); }],
  clear: [1, () => [N.D5, N.F5, N.A5, N.D6].forEach((f, i) => bell(f, { at: i * 0.11, g: 0.2, d: 1.2 }))],
  reward: [0.2, () => { [N.A5, N.D6, N.E6, N.G6].forEach((f, i) => bell(f, { at: i * 0.06, g: 0.15, d: 0.8 })); noise(6000, 0.5, { a: 0.05, g: 0.035, q: 3, wet: 0.6 }); }],
  expand: [0.3, () => { noise(200, 0.9, { a: 0.25, to: 1400, g: 0.16, q: 0.6, wet: 0.7 }); tone(70, 0.8, { a: 0.2, g: 0.25 }); [N.D5, N.A5, N.E6].forEach((f, i) => bell(f, { at: 0.45 + i * 0.13, g: 0.16, d: 1.3 })); }],
  bossIn: [2, () => { tone(55, 2.2, { a: 0.6, to: 82, g: 0.4, type: 'sawtooth' }); noise(250, 2.2, { a: 0.8, to: 1200, g: 0.22, q: 0.8, wet: 0.5 }); [N.D4, N.D4 * 1.189, N.D4 * 1.414].forEach((f, i) => tone(f, 0.7, { at: 0.5 + i * 0.35, g: 0.18, type: 'triangle', wet: 0.6 })); }],
  suck: [0.15, () => { noise(400, 0.3, { a: 0.05, to: 3200, g: 0.3, q: 3 }); knock(260, 0.3, 0.25); }],
  bossDown: [2, () => { tone(160, 1.3, { to: 35, g: 0.4, type: 'sawtooth' }); noise(1800, 1.2, { to: 150, g: 0.22, q: 0.8 }); [N.D5, N.A5, N.D6, N.F5 * 2 * 1.0595].forEach((f, i) => bell(f, { at: 1.0 + i * 0.12, g: 0.2, d: 1.4 })); }],
  win: [2, () => { [N.D5, N.F5 * 1.0595, N.A5, N.D6, N.A5, N.D6, N.F5 * 2 * 1.0595].forEach((f, i) => bell(f, { at: i * 0.16, g: 0.22, d: i > 4 ? 2.4 : 1 })); [N.D4, N.A4].forEach((f) => tone(f, 2.5, { at: 1.0, a: 0.2, g: 0.12, wet: 0.5 })); }],
  lose: [2, () => { [N.A4, N.F4, N.D4, N.Bb4 / 2].forEach((f, i) => { bell(f, { at: i * 0.38, g: 0.22, d: 1.6 }); }); tone(N.D4 / 4, 2.4, { at: 1.1, a: 0.3, g: 0.3 }); }],
};
export function sfx(name) {
  const def = SFX[name]; if (!def) return;
  const now = performance.now() / 1000;
  if (now - (lastAt[name] || -9) < def[0]) return;
  lastAt[name] = now; log.push(name); if (log.length > 400) log.shift();
  if (!ctx || ctx.state !== 'running' || S.mute || S.sfx <= 0) return;
  def[1]();
}

// 掃除機のうなり（いる間ずっと）
let vac = null;
export function drone(on) {
  if (!ctx) return;
  if (on && !vac) {
    const t = ctx.currentTime, g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.setTargetAtTime(0.16, t, 0.8); g.connect(sfxBus);
    const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 0.9; src.connect(f); f.connect(g);
    const hum = ctx.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 98; const hg = ctx.createGain(); hg.gain.value = 0.5; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; hum.connect(lp); lp.connect(hg); hg.connect(g);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.7; const lg = ctx.createGain(); lg.gain.value = 90; lfo.connect(lg); lg.connect(f.frequency);
    src.start(); hum.start(); lfo.start(); vac = { g, nodes: [src, hum, lfo] };
  } else if (!on && vac) {
    const v = vac, t = ctx.currentTime; vac = null;
    v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0.0001, t, 0.3); setTimeout(() => { for (const n of v.nodes) n.stop(); v.g.disconnect(); }, 1800);
  }
}

// 読み込みは最初の操作を待たずに始める（音が出るのは操作のあと）
if (ENGINE === 'el') { (async () => { for (const n of Object.keys(TRACKS)) await loadEl(n); })(); } else setup();
