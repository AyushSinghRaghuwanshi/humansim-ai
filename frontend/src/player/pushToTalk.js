const SAMPLE_RATE = 16_000;
const MAX_RECORDING_MS = 12_000;
const TRANSCRIPT_TIMEOUT_MS = 45_000;

async function samplesForWhisper(blob) {
  const decoder = new AudioContext();
  try {
    const audio = await decoder.decodeAudioData(await blob.arrayBuffer());
    const resampler = new OfflineAudioContext(1, Math.ceil(audio.duration * SAMPLE_RATE), SAMPLE_RATE);
    const source = resampler.createBufferSource();
    source.buffer = audio;
    source.connect(resampler.destination);
    source.start();
    return (await resampler.startRendering()).getChannelData(0);
  } finally {
    await decoder.close();
  }
}

export class PushToTalk {
  constructor({ onStatus, onQuestion }) {
    this.onStatus = onStatus;
    this.onQuestion = onQuestion;
    this.modelRoot = new URL('models/speech/', document.baseURI).href;
    this.session = null;
  }

  async start(resident) {
    if (this.session) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      this.onStatus('Microphone recording needs a secure browser tab.');
      return;
    }

    const session = { resident, recorder: null, chunks: [], cancelled: false };
    this.session = session;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (session.cancelled || this.session !== session) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      session.stream = stream;
      session.recorder = new MediaRecorder(stream);
      session.recorder.ondataavailable = (event) => {
        if (event.data.size) session.chunks.push(event.data);
      };
      session.recorder.onstop = () => this.finish(session);
      session.recorder.start();
      session.timer = setTimeout(() => this.stop(), MAX_RECORDING_MS);
      this.onStatus('Listening… Release R to send.');
    } catch {
      if (this.session === session) {
        this.cancel();
        this.onStatus('Microphone access is unavailable.');
      }
    }
  }

  stop() {
    const session = this.session;
    if (!session) return;
    clearTimeout(session.timer);
    if (session.recorder?.state === 'recording') session.recorder.stop();
    else if (!session.recorder) this.cancel();
    session.stream?.getTracks().forEach((track) => track.stop());
  }

  cancel() {
    const session = this.session;
    if (!session) return;
    session.cancelled = true;
    this.stopTracks(session);
    this.session = null;
    this.cancelInference?.();
  }

  stopTracks(session) {
    clearTimeout(session.timer);
    if (session.recorder?.state === 'recording') session.recorder.stop();
    session.stream?.getTracks().forEach((track) => track.stop());
  }

  async finish(session) {
    if (session.cancelled || this.session !== session) return;
    this.onStatus('Transcribing on this device…');
    try {
      if (!session.chunks.length) return;
      const blob = new Blob(session.chunks, { type: session.recorder.mimeType });
      const audio = await samplesForWhisper(blob);
      if (session.cancelled) return;
      const text = await this.transcribe(audio);
      if (session.cancelled) return;
      if (text) await this.onQuestion(session.resident, text);
      else this.onStatus('No speech recognised. Hold R while speaking.');
    } catch (error) {
      if (!session.cancelled) this.onStatus(error.message);
    } finally {
      if (this.session === session) this.session = null;
    }
  }

  transcribe(audio) {
    this.worker ??= new Worker(new URL('../npc/whisperWorker.js', import.meta.url), { type: 'module' });
    const worker = this.worker;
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
      worker.onmessage = ({ data }) => done(data.error && 'Speech model unavailable. Check local Whisper setup.', data.text);
      worker.onerror = () => done('Speech recognition could not start.');
      worker.postMessage({ audio, modelRoot: this.modelRoot }, [audio.buffer]);
    });
  }
}
