// Tiny synthesised sound effects (Web Audio). Made in code, so there's no licence to track.

export class Sounds {
  constructor() {
    this.ctx = null;
    this.volume = 0.8;
    this.output = null;
  }

  // Browsers only allow audio after the player has clicked something.
  unlock() {
    if (!this.ctx) {
      const Audio = globalThis.AudioContext;
      if (!Audio) return;
      this.ctx = new Audio();
      this.output = this.ctx.createGain();
      this.output.gain.value = this.volume;
      this.output.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setVolume(volume) {
    this.volume = volume;
    if (this.output) this.output.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.02);
  }

  noise(duration) {
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * duration), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    return source;
  }

  // A short airy whoosh for a swing.
  swing() {
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const src = this.noise(0.18);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.15);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(filter).connect(gain).connect(this.output);
    src.start(now);
  }

  // A short two-tone car horn.
  horn() {
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
    gain.gain.setValueAtTime(0.06, now + 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1500;
    filter.connect(gain).connect(this.output);
    for (const f of [392, 494]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = f;
      osc.connect(filter);
      osc.start(now);
      osc.stop(now + 0.46);
    }
  }

  // A dull body hit: a low sine drop plus a slap of noise.
  thump(strength = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(140 * (1 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(45, now + 0.16);
    const body = ctx.createGain();
    body.gain.setValueAtTime(0.5 * strength, now);
    body.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(body).connect(this.output);
    osc.start(now);
    osc.stop(now + 0.22);

    const slap = this.noise(0.06);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.35 * strength, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    slap.connect(filter).connect(gain).connect(this.output);
    slap.start(now);
  }

  // A plain tone, used to build the little jingles below.
  tone(freq, start, length, { type = 'sine', volume = 0.08 } = {}) {
    const ctx = this.ctx, t = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(this.output);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  // Picking up cash: a quick rising blip.
  cash() {
    if (!this.ctx) return;
    this.tone(880, 0, 0.08, { type: 'square', volume: 0.04 });
    this.tone(1320, 0.07, 0.12, { type: 'square', volume: 0.04 });
  }

  // Job started, checkpoint, job done.
  chime() {
    if (!this.ctx) return;
    [523, 659, 784].forEach((f, i) => this.tone(f, i * 0.09, 0.25, { type: 'triangle', volume: 0.07 }));
  }

  // A police whistle: two warbling blasts.
  whistle() {
    if (!this.ctx) return;
    const ctx = this.ctx, now = ctx.currentTime;
    for (const start of [0, 0.4]) {
      const osc = ctx.createOscillator();
      osc.frequency.value = 2600;
      const wobble = ctx.createOscillator();
      wobble.frequency.value = 28;
      const depth = ctx.createGain();
      depth.gain.value = 160;
      wobble.connect(depth).connect(osc.frequency);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(0.05, now + start + 0.02);
      gain.gain.setValueAtTime(0.05, now + start + 0.28);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + 0.32);
      osc.connect(gain).connect(this.output);
      for (const o of [osc, wobble]) { o.start(now + start); o.stop(now + start + 0.34); }
    }
  }

  // Handcuffs: two metallic clicks.
  cuffs() {
    if (!this.ctx) return;
    this.tone(2200, 0, 0.04, { type: 'square', volume: 0.05 });
    this.tone(1800, 0.12, 0.05, { type: 'square', volume: 0.05 });
  }
}
