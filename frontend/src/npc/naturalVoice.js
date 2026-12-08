// Natural resident voices from the local dev server (frontend/voiceServer.js, Kokoro-82M).
// Lines are spoken a sentence at a time: the first sentence plays while the next is made.
// When the voice server isn't there (the public build, or the add-on not installed) `ready`
// stays false and speak() in dialogue.js uses the browser's own voices.

const FEMALE = ['bf_emma', 'bf_isabella', 'bf_alice', 'bf_lily'];
const MALE = ['bm_george', 'bm_lewis', 'bm_daniel', 'bm_fable'];

// Very short bits ("Well…") are joined to what follows, so the voice doesn't stop and start.
export const sentences = (text) => {
  const parts = (text.match(/[^.!?…]+(?:[.!?…]+["'”’)]*|$)/g) ?? [text]).map((s) => s.trim()).filter(Boolean);
  const joined = [];
  for (const part of parts) {
    if (joined.length && joined.at(-1).length < 16) joined[joined.length - 1] += ` ${part}`;
    else joined.push(part);
  }
  // A long opening sentence is split at its first comma, so the voice starts sooner.
  const comma = joined[0]?.length > 28 ? joined[0].indexOf(', ', 8) : -1;
  if (comma > 0) joined.splice(0, 1, joined[0].slice(0, comma + 1), joined[0].slice(comma + 2));
  return joined;
};

export const voiceFor = (id, gender) => {
  const pool = gender === 'f' ? FEMALE : gender === 'm' ? MALE : [...FEMALE, ...MALE];
  return pool[Math.abs(id) % pool.length];
};

const RESUME_WAIT_MS = 1500;

export class NaturalVoice {
  constructor() {
    this.ready = false;
    this.generation = 0;
    this.playing = Promise.resolve();
    this.sources = new Set();
    this.requests = new Set();
  }

  async check() {
    try {
      const response = await fetch(new URL('__voice', document.baseURI), { signal: AbortSignal.timeout(3000) });
      this.ready = response.ok && (await response.json()).ready === true;
    } catch {
      this.ready = false;
    }
    return this.ready;
  }

  context() {
    this.audio ??= new AudioContext();
    if (this.audio.state === 'suspended') this.audio.resume().catch(() => {});
    return this.audio;
  }

  fetchLine(text, voice, speed, urgent) {
    const controller = new AbortController();
    this.requests.add(controller);
    return fetch(new URL('__voice', document.baseURI), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify({ text, voice, speed, urgent }),
    })
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .then((wav) => (wav ? this.context().decodeAudioData(wav) : null))
      .catch(() => null)
      .finally(() => this.requests.delete(controller));
  }

  // urgent: the player's own conversation (it interrupts anything playing); otherwise the line
  // waits its turn, like overheard chatter.
  speak(text, resident, { gender = null, urgent = true, onStart, onEnd } = {}) {
    if (urgent) this.stop();
    const generation = this.generation;
    const voice = voiceFor(resident.id, gender);
    // Calm, easy-going people speak a little slower; lively ones a little faster.
    const speed = 0.94 + (resident.traits?.[2] ?? 0.5) * 0.1 + (resident.traits?.[4] ?? 0.5) * 0.06;
    // The player's conversation is made a sentence at a time so it starts sooner; overheard
    // chatter is one request, voiced only if the server is free (otherwise subtitles only).
    const audio = (urgent ? sentences(text) : [text]).map((part) => this.fetchLine(part, voice, speed, urgent));
    let started;
    const startedPromise = new Promise((resolve) => { started = resolve; });
    this.playing = this.playing.then(async () => {
      let played = false;
      let blocked = false;
      for (const next of audio) {
        const buffer = await next;
        if (generation !== this.generation) break;
        if (!buffer) continue;
        if (!(await this.running())) { blocked = true; break; }
        if (generation !== this.generation) break;
        const done = this.play(buffer);
        if (!played) onStart?.('Kokoro/eSpeak');
        played = true;
        started(true);
        await done;
      }
      onEnd?.(played ? null : blocked ? 'Audio is blocked by the browser' : 'No local audio');
      started(false);
    });
    // Resolves when the first words are heard (true), or when there will be none (false).
    return startedPromise;
  }

  // Whether sound can be heard. A context the browser keeps suspended plays nothing and never
  // ends a sound, so it is given a moment to resume and otherwise given up on.
  async running() {
    const context = this.context();
    if (context.state === 'running') return true;
    await Promise.race([context.resume().catch(() => {}), new Promise((r) => setTimeout(r, RESUME_WAIT_MS))]);
    return context.state === 'running';
  }

  // Resolves when the sound has finished; one whose end is never reported counts as finished a
  // moment after its length.
  play(buffer) {
    const context = this.context();
    return new Promise((resolve) => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const done = () => { clearTimeout(timer); this.sources.delete(source); resolve(true); };
      const timer = setTimeout(done, buffer.duration * 1000 + 1500);
      source.onended = done;
      this.sources.add(source);
      source.start();
    });
  }

  stop() {
    this.generation++;
    for (const request of this.requests) request.abort();
    this.requests.clear();
    for (const source of this.sources) { try { source.stop(); } catch { /* already stopped */ } }
    this.sources.clear();
    this.playing = Promise.resolve();
  }

  get speaking() { return this.sources.size > 0 || this.requests.size > 0; }
}

export const naturalVoice = new NaturalVoice();
if (typeof document !== 'undefined') naturalVoice.check();
