// Worker thread for voiceServer.js: runs Kokoro off the dev server's main thread.
import { availableParallelism } from 'node:os';
import { parentPort, workerData } from 'node:worker_threads';
import { env } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = workerData.root;
// A fixed thread count: left to its default, the ONNX runtime fought the game and the language
// model for the CPU and a short phrase took 20 s instead of about 1.4 s.
const threads = workerData.threads ?? Math.max(2, Math.min(8, availableParallelism() - 2));
const ready = KokoroTTS.from_pretrained('model', {
  dtype: 'q8', device: 'cpu', session_options: { intraOpNumThreads: threads, interOpNumThreads: 1 },
});

parentPort.on('message', async ({ id, text, voice, speed, quit }) => {
  // Asked to leave: stop listening, and the thread ends once the current line is done.
  if (quit) { parentPort.close(); return; }
  try {
    const tts = await ready;
    const started = performance.now();
    const audio = await tts.generate(text, { voice, speed });
    const wav = new Uint8Array(await audio.toBlob().arrayBuffer());
    parentPort.postMessage({ id, wav, ms: performance.now() - started }, [wav.buffer]);
  } catch (error) {
    parentPort.postMessage({ id, error: error.message });
  }
});
