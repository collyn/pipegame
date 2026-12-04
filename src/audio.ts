// Tiny synthesized sound effects (WebAudio, no assets).

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = localStorage.getItem('pipemaster.muted') === '1';
let noiseBuf: AudioBuffer | null = null;
let water: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;

function ac() {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.6;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) {
      // slightly pinkish noise
      b = 0.97 * b + 0.03 * (Math.random() * 2 - 1);
      d[i] = (Math.random() * 2 - 1) * 0.5 + b * 4;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// Mobile browsers only start audio inside a user gesture: unlock on the first touch / key press.
for (const ev of ['pointerup', 'keydown'] as const) window.addEventListener(ev, () => void ac(), { once: true });

export const isMuted = () => muted;
export function toggleMute() {
  muted = !muted;
  localStorage.setItem('pipemaster.muted', muted ? '1' : '0');
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.6, ctx.currentTime, 0.05);
  return muted;
}

function env(g: GainNode, t: number, a: number, peak: number, d: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
}

function noise(t: number, dur: number, freq: number, q: number, peak: number, type: BiquadFilterType = 'bandpass') {
  const c = ac();
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  env(g, t, 0.003, peak, dur);
  src.connect(f).connect(g).connect(master!);
  src.start(t, Math.random());
  src.stop(t + dur + 0.05);
}

function tone(t: number, freq: number, dur: number, peak: number, type: OscillatorType = 'sine', to?: number) {
  const c = ac();
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = c.createGain();
  env(g, t, 0.005, peak, dur);
  o.connect(g).connect(master!);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sfx = {
  /** pipe segment placed: plastic clack + thump */
  place() {
    const t = ac().currentTime;
    noise(t, 0.05, 2600, 2, 0.5);
    tone(t, 170, 0.09, 0.35, 'sine', 70);
  },
  tick() {
    const t = ac().currentTime;
    noise(t, 0.02, 4000, 4, 0.12);
  },
  tee() {
    const t = ac().currentTime;
    noise(t, 0.06, 1800, 3, 0.5);
    noise(t + 0.07, 0.05, 2400, 3, 0.4);
  },
  undo() {
    const t = ac().currentTime;
    tone(t, 300, 0.08, 0.15, 'triangle', 180);
  },
  error() {
    const t = ac().currentTime;
    tone(t, 140, 0.12, 0.2, 'square');
    tone(t + 0.15, 110, 0.18, 0.2, 'square');
  },
  /** valve wheel creak */
  valve() {
    const c = ac();
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(70, t);
    const lfo = c.createOscillator();
    lfo.frequency.value = 18;
    const lg = c.createGain();
    lg.gain.value = 25;
    lfo.connect(lg).connect(o.frequency);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 900;
    f.Q.value = 3;
    const g = c.createGain();
    env(g, t, 0.05, 0.12, 0.7);
    o.connect(f).connect(g).connect(master!);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.8);
    lfo.stop(t + 0.8);
  },
  waterStart(level = 1, gurgle = false) {
    const c = ac();
    if (water) return;
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = gurgle ? 400 : 1100;
    filter.Q.value = gurgle ? 4 : 0.6;
    const gain = c.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.25 * level, c.currentTime, 0.4);
    src.connect(filter).connect(gain).connect(master!);
    src.start();
    water = { src, gain, filter };
    if (gurgle) {
      const wob = () => {
        if (!water) return;
        water.filter.frequency.setTargetAtTime(250 + Math.random() * 500, c.currentTime, 0.05);
        setTimeout(wob, 80 + Math.random() * 160);
      };
      wob();
    }
  },
  waterLevel(level: number) {
    if (water && ctx) water.gain.gain.setTargetAtTime(0.25 * level, ctx.currentTime, 0.3);
  },
  waterStop() {
    if (!water || !ctx) return;
    const w = water;
    water = null;
    w.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    setTimeout(() => w.src.stop(), 1500);
  },
  win() {
    const t = ac().currentTime;
    [523, 659, 784, 1047].forEach((f, i) => tone(t + i * 0.11, f, 0.35, 0.18, 'triangle'));
  },
  fail() {
    const t = ac().currentTime;
    [392, 330, 262].forEach((f, i) => tone(t + i * 0.14, f, 0.3, 0.15, 'triangle'));
  },
};
