// Dev-server only: natural resident voices with Kokoro-82M (Apache-2.0), run natively on this
// computer. POST /__voice {text, voice, speed, urgent} returns a WAV; GET /__voice says whether
// the voice files are installed (scripts/setup-voice.ps1).
//
// Kokoro's phonemizer bundles eSpeak NG (GPL-3.0). It is only loaded here, in the local dev
// server, from node_modules and a git-ignored model folder; nothing of it goes into the
// repository or the public build, where the game falls back to the browser's voices.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';

const ROOT = fileURLToPath(new URL('./public/models/speech/kokoro/', import.meta.url));
const VOICES = new Set(['bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis']);
const MAX_TEXT = 400;

const readJson = (req) => new Promise((resolve, reject) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; if (body.length > 4096) reject(new Error('too long')); });
  req.on('end', () => { try { resolve(JSON.parse(body)); } catch (error) { reject(error); } });
});

// One Kokoro worker thread, making one line at a time. A worker running Kokoro's native code
// must never be terminated mid-line: that crashes the whole dev server (0xC0000409). So a line
// nobody wants any more is abandoned, finishes quietly and is thrown away, and a worker that
// is no longer needed is asked to exit once it is idle.
function voiceLane(name, threads) {
  let worker = null;
  let nextId = 0;
  const waiting = new Map();
  const lane = {
    name,
    working: 0, // lines the worker is making, including abandoned ones
    get busy() { return this.working > 0; },
    run(job) {
      if (!worker) {
        worker = new Worker(new URL('./voiceWorker.mjs', import.meta.url), { workerData: { root: ROOT, threads } });
        worker.on('message', ({ id, wav, error }) => {
          lane.working = Math.max(0, lane.working - 1);
          const pending = waiting.get(id);
          waiting.delete(id);
          if (error) pending?.reject(new Error(error));
          else pending?.resolve(Buffer.from(wav));
        });
        worker.on('error', (error) => {
          for (const pending of waiting.values()) pending.reject(error);
          waiting.clear();
          lane.working = 0;
          worker = null;
        });
      }
      const id = nextId++;
      lane.working++;
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        worker.postMessage({ id, text: job.text, voice: job.voice, speed: job.speed });
      });
    },
    // The lines being made are no longer wanted: their callers hear "interrupted" now.
    abandon() {
      for (const pending of waiting.values()) pending.reject(Object.assign(new Error('interrupted'), { status: 409 }));
      waiting.clear();
    },
    close() {
      lane.abandon();
      worker?.postMessage({ quit: true });
      worker = null;
    },
  };
  return lane;
}

export function voiceServer() {
  const installed = () => existsSync(`${ROOT}model/onnx/model_quantized.onnx`);
  // Two lanes, so overheard chatter never holds up the player's own conversation: the player's
  // lines have their own warm worker, and chatter that is being made when the player speaks is
  // abandoned (it stays as subtitles).
  const player = voiceLane('player', Math.max(2, Math.min(8, availableParallelism() - 2)));
  const chatter = voiceLane('chatter', 2);

  const queue = [];
  const work = async (lane, job) => {
    try {
      if (!job.gone()) job.done(await lane.run(job));
    } catch (error) {
      job.fail(error);
    }
  };
  let pumping = false;
  const pump = async () => {
    if (pumping) return;
    pumping = true;
    while (queue.length) await work(player, queue.shift());
    pumping = false;
  };
  const synthesise = (job) => new Promise((done, fail) => {
    const entry = { ...job, done, fail };
    if (job.urgent) {
      if (chatter.busy) chatter.abandon();
      queue.push(entry);
      pump();
    } else work(chatter, entry);
  });

  return {
    name: 'humansim-voice',
    apply: 'serve',
    configureServer(server) {
      // Warm the player's lane, so the first reply doesn't wait for the model to load.
      if (installed()) player.run({ text: 'Hello.', voice: 'bf_emma', speed: 1 }).catch(() => {});
      // A config reload starts a new server: stop this one's voice workers with it.
      server.httpServer?.on('close', () => { player.close(); chatter.close(); });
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
          // Overheard chatter is only voiced when nothing else is being made (subtitles otherwise).
          if (!urgent && (player.busy || queue.length || chatter.busy)) throw Object.assign(new Error('busy'), { status: 409 });
          let closed = false;
          res.on('close', () => { closed = true; });
          const wav = await synthesise({ text: text.trim(), voice, speed: Math.min(1.3, Math.max(0.7, Number(speed) || 1)),
            urgent: Boolean(urgent), gone: () => closed });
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
