const SAMPLE_RATE = 16_000;
const MAX_RECORDING_MS = 12_000;
const TRANSCRIPT_TIMEOUT_MS = 45_000;
const MIN_SECONDS = 0.25;
const FRAME = 320; // 20 ms at Whisper's input rate.

// Raw microphone samples straight from the audio graph. Recording compressed audio and decoding it
// again failed in some browsers ("Unable to decode audio data"); raw samples need no codec.
const TAP = `class Tap extends AudioWorkletProcessor {
  process(inputs) { const channel = inputs[0] && inputs[0][0]; if (channel) this.port.postMessage(channel.slice(0)); return true; }
}
registerProcessor('pcm-tap', Tap);`;
let tapUrl;

export async function resampleForWhisper(chunks, rate) {
  const length = chunks.reduce((n, c) => n + c.length, 0);
  if (!length) return new Float32Array(0);
  const resampler = new OfflineAudioContext(1, Math.ceil(length * SAMPLE_RATE / rate), SAMPLE_RATE);
  const buffer = resampler.createBuffer(1, length, rate);
  const data = buffer.getChannelData(0);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  const source = resampler.createBufferSource();
  source.buffer = buffer;
  source.connect(resampler.destination);
  source.start();
  return (await resampler.startRendering()).getChannelData(0);
}

export function loudness(samples) {
  let sum = 0;
  for (const x of samples) sum += x * x;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

export function prepareSpeech(audio) {
  const levels = [];
  for (let i = 0; i < audio.length; i += FRAME) levels.push(loudness(audio.subarray(i, i + FRAME)));
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.2)] ?? 0;
  const voice = sorted[Math.floor(sorted.length * 0.98)] ?? 0;
  if (voice < 0.0012 || voice < 0.025 && voice < floor * 1.6) return null;
  const threshold = Math.max(0.0012, Math.min(voice * 0.6, floor * 2.5));
  const start = levels.findIndex((level) => level >= threshold);
  const end = levels.findLastIndex((level) => level >= threshold);
  if (start < 0 || end - start < 5) return null;
  const trimmed = audio.slice(Math.max(0, start - 6) * FRAME, (end + 11) * FRAME);
  const gain = Math.max(1, Math.min(12, 0.055 / voice));
  for (let i = 0; i < trimmed.length; i++) trimmed[i] = Math.max(-1, Math.min(1, trimmed[i] * gain));
  return trimmed;
}

export function recognisedSpeech(value) {
  const line = value?.trim().replace(/\s+/g, ' ') ?? '';
  if (!/[a-z0-9]/i.test(line) || /^[[(].*[\])]$/.test(line)) return '';
  if (/^(?:thank(?:s| you) for watching|subtitles by .*|music|silence)[.! ]*$/i.test(line)) return '';
  return line;
}

export class PushToTalk {
  constructor({ onStatus, onQuestion, onFailure = onStatus, trace }) {
    this.onStatus = onStatus;
    this.onFailure = onFailure;
    this.onQuestion = onQuestion;
    this.trace = trace;
    this.modelRoot = new URL('models/speech/', document.baseURI).href;
    this.session = null;
  }

  async start(resident, turn) {
    if (this.session) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof AudioWorkletNode === 'undefined') {
      this.onFailure('Microphone recording needs a secure browser tab.', turn);
      return;
    }

    const session = { resident, turn, chunks: [], cancelled: false, recording: false, mark: this.trace?.(resident.name) };
    this.session = session;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      session.stream = stream;
      if (session.cancelled || this.session !== session) return this.release(session);
      const context = new AudioContext();
      session.context = context;
      tapUrl ??= URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
      await context.audioWorklet.addModule(tapUrl);
      if (session.cancelled || this.session !== session) return this.release(session);
      const source = context.createMediaStreamSource(stream);
      const tap = new AudioWorkletNode(context, 'pcm-tap');
      const mute = context.createGain();
      mute.gain.value = 0;
      tap.port.onmessage = ({ data }) => { if (session.recording) session.chunks.push(data); };
      source.connect(tap).connect(mute).connect(context.destination);
      await context.resume();
      if (session.cancelled || this.session !== session) return this.release(session);
      session.recording = true;
      this.whisper();
      session.timer = setTimeout(() => this.stop('recording_limit'), MAX_RECORDING_MS);
      // The key may already be up if the permission prompt took a while.
      if (session.stopRequested) this.stop(null);
      else this.onStatus('Listening… Release R to send.', turn);
    } catch (error) {
      if (this.session === session) {
        session.mark?.('microphone_error', error.message);
        this.cancel();
        this.onFailure('Microphone access is unavailable.', turn);
      }
    }
  }

  stop(reason = 'key_release') {
    const session = this.session;
    if (!session || session.finishing) return;
    if (reason && !session.stopRequested) session.mark?.(reason);
    if (!session.recording) {
      // Still waiting for the microphone: finish as soon as it is ready.
      session.stopRequested = true;
      return;
    }
    session.recording = false;
    session.finishing = true;
    const rate = session.context.sampleRate;
    this.release(session);
    this.finish(session, rate);
  }

  cancel() {
    const session = this.session;
    if (!session) return;
    session.cancelled = true;
    session.mark?.('cancelled');
    session.recording = false;
    this.release(session);
    this.session = null;
    this.cancelInference?.();
  }

  release(session) {
    clearTimeout(session.timer);
    session.stream?.getTracks().forEach((track) => track.stop());
    if (session.context && session.context.state !== 'closed') session.context.close().catch(() => {});
  }

  async finish(session, rate) {
    if (session.cancelled || this.session !== session) return;
    try {
      const seconds = session.chunks.reduce((n, c) => n + c.length, 0) / rate;
      if (seconds < MIN_SECONDS) {
        session.mark?.('recording_too_short', seconds);
        this.onFailure('Hold R while you speak, then let go.', session.turn);
        return;
      }
      const audio = await resampleForWhisper(session.chunks, rate);
      if (session.cancelled) return;
      const rms = loudness(audio);
      session.mark?.('microphone_level', { seconds, rate, rms });
      const speech = prepareSpeech(audio);
      if (!speech) {
        this.onFailure('No clear speech heard. Hold R and try again.', session.turn);
        return;
      }
      this.onStatus('Transcribing…', session.turn);
      const raw = await this.transcribe(speech);
      if (session.cancelled) return;
      session.mark?.('transcript', raw);
      const text = recognisedSpeech(raw);
      if (text) {
        this.session = null;
        await this.onQuestion(session.resident, text, session.mark, session.turn);
      } else {
        const heard = raw ? `Heard “${raw}”. ` : 'No speech recognised. ';
        this.onFailure(`${heard}Hold R to retry.`, session.turn);
      }
    } catch (error) {
      session.mark?.('transcription_error', error.message);
      if (!session.cancelled) this.onFailure(error.message, session.turn);
    } finally {
      if (this.session === session) this.session = null;
    }
  }

  whisper() {
    if (!this.worker) {
      this.worker = new Worker(new URL('../npc/whisperWorker.js', import.meta.url), { type: 'module' });
      this.worker.postMessage({ modelRoot: this.modelRoot });
    }
    return this.worker;
  }

  transcribe(audio) {
    const worker = this.whisper();
    return new Promise((resolve, reject) => {
      const done = (error, text) => {
        clearTimeout(timer);
        worker.onmessage = null;
        worker.onerror = null;
        this.cancelInference = null;
        if (error) {
          worker.terminate();
          this.worker = null;
          reject(new Error(error));
        } else resolve(text);
      };
      const timer = setTimeout(() => done('Local transcription timed out.'), TRANSCRIPT_TIMEOUT_MS);
      this.cancelInference = () => done('Transcription cancelled.');
      worker.onmessage = ({ data }) => done(data.error && `Speech model unavailable: ${data.error}`, data.text);
      worker.onerror = () => done('Speech recognition could not start.');
      worker.postMessage({ audio, modelRoot: this.modelRoot }, [audio.buffer]);
    });
  }
}
