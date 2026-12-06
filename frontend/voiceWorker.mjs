// Worker thread for voiceServer.js: runs Kokoro off the dev server's main thread.
import { parentPort, workerData } from 'node:worker_threads';
import { env } from '@huggingface/transformers';
import { KokoroTTS } from 'kokoro-js';

env.allowLocalModels = true;
env.allowRemoteModels = false;
env.localModelPath = workerData.root;
const ready = KokoroTTS.from_pretrained('model', { dtype: 'q8', device: 'cpu' });

parentPort.on('message', async ({ id, text, voice, speed }) => {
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
