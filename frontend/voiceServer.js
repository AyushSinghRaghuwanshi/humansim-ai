// Dev-server only: natural resident voices with Kokoro-82M (Apache-2.0), run natively on this
// computer. POST /__voice {text, voice, speed, urgent} returns a WAV; GET /__voice says whether
// the voice files are installed (scripts/setup-voice.ps1).
//
// Kokoro's phonemizer bundles eSpeak NG (GPL-3.0). It is only loaded here, in the local dev
// server, from node_modules and a git-ignored model folder; nothing of it goes into the
// repository or the public build, where the game falls back to the browser's voices.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const ROOT = fileURLToPath(new URL('./public/models/speech/kokoro/', import.meta.url));
const VOICES = new Set(['bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis']);
const MAX_TEXT = 400;

const readJson = (req) => new Promise((resolve, reject) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; if (body.length > 4096) reject(new Error('too long')); });
  req.on('end', () => { try { resolve(JSON.parse(body)); } catch (error) { reject(error); } });
});

export function voiceServer() {
  const installed = () => existsSync(`${ROOT}model/onnx/model_quantized.onnx`);
  // Kokoro runs in a worker thread so it doesn't compete with serving the game.
  let worker;
  let nextId = 0;
  const waiting = new Map();
  const synthesise = (job) => {
    if (!worker) {
      worker = new Worker(new URL('./voiceWorker.mjs', import.meta.url), { workerData: { root: ROOT } });
      worker.on('message', ({ id, wav, error }) => {
        const pending = waiting.get(id);
        waiting.delete(id);
        if (error) pending?.reject(new Error(error));
        else pending?.resolve(Buffer.from(wav));
      });
      worker.on('error', (error) => {
        for (const pending of waiting.values()) pending.reject(error);
        waiting.clear();
        worker = null;
      });
    }
    const id = nextId++;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, text: job.text, voice: job.voice, speed: job.speed });
    });
  };

  // One line at a time; the player's conversation goes ahead of overheard chatter, and lines
  // nobody is waiting for any more are skipped.
  const queue = [];
  let working = false;
  const pump = async () => {
    if (working) return;
    working = true;
    while (queue.length) {
      const index = queue.findIndex((job) => job.urgent);
      const [job] = queue.splice(index >= 0 ? index : 0, 1);
      if (job.gone()) continue;
      try {
        job.done(await synthesise(job));
      } catch (error) {
        job.fail(error);
      }
    }
    working = false;
  };

  return {
    name: 'humansim-voice',
    apply: 'serve',
    configureServer(server) {
      if (installed()) synthesise({ text: 'Hello.', voice: 'bf_emma', speed: 1 }).catch(() => {});
      // A config reload starts a new server: stop this one's voice worker with it.
      server.httpServer?.on('close', () => { worker?.terminate(); worker = null; });
      server.middlewares.use('/__voice', async (req, res) => {
        if (req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ready: installed() }));
          return;
        }
        try {
          if (req.method !== 'POST' || !installed()) throw Object.assign(new Error('voice not installed'), { status: 404 });
          const { text, voice, speed = 1, urgent = false } = await readJson(req);
          if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT || !VOICES.has(voice)) {
            throw Object.assign(new Error('bad request'), { status: 400 });
          }
          // Overheard chatter is only voiced when nothing else is being made, so it never holds
          // up the player's own conversation (it stays as subtitles otherwise).
          if (!urgent && (working || queue.length)) throw Object.assign(new Error('busy'), { status: 409 });
          let closed = false;
          res.on('close', () => { closed = true; });
          const wav = await new Promise((done, fail) => {
            queue.push({ text: text.trim(), voice, speed: Math.min(1.3, Math.max(0.7, Number(speed) || 1)), urgent: Boolean(urgent),
              gone: () => closed, done, fail });
            pump();
          });
          if (closed) return;
          res.setHeader('Content-Type', 'audio/wav');
          res.end(wav);
        } catch (error) {
          if (res.writableEnded) return;
          res.statusCode = error.status ?? 500;
          res.end(error.message);
        }
      });
    },
  };
}
