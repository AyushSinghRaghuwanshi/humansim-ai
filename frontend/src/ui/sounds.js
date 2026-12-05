// Tiny synthesised sound effects (Web Audio). Made in code, so there's no licence to track.

export class Sounds {
  constructor() {
    this.ctx = null;
  }

  // Browsers only allow audio after the player has clicked something.
  unlock() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') this.ctx.resume();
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
    src.connect(filter).connect(gain).connect(ctx.destination);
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
    filter.connect(gain).connect(ctx.destination);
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
    osc.connect(body).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);

    const slap = this.noise(0.06);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1800;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.35 * strength, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    slap.connect(filter).connect(gain).connect(ctx.destination);
    slap.start(now);
  }
}
