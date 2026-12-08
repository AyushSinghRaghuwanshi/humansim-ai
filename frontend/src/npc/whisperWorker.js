import { AutoTokenizer, AutomaticSpeechRecognitionPipeline, env, WhisperForConditionalGeneration,
  WhisperProcessor } from '@huggingface/transformers';

let loading;

async function load(modelRoot) {
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  env.localModelPath = modelRoot;
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.proxy = false;
  const runtime = new URL('runtime/', modelRoot);
  env.backends.onnx.wasm.wasmPaths = {
    mjs: new URL('ort-wasm-simd-threaded.jsep.mjs', runtime).href,
    wasm: new URL('ort-wasm-simd-threaded.jsep.wasm', runtime).href,
  };
  // base.en hears people much better than tiny.en; tiny.en is the fallback when base.en isn't
  // installed (scripts/setup-whisper.ps1).
  const installed = async (model) => {
    try {
      const response = await fetch(new URL(`${model}/config.json`, modelRoot));
      return response.ok && (response.headers.get('content-type') ?? '').includes('json');
    } catch {
      return false;
    }
  };
  const chosen = (await installed('whisper-base.en')) ? 'whisper-base.en' : 'whisper-tiny.en';
  const name = new URL(`${chosen}/`, modelRoot).pathname;
  const options = { device: 'wasm', dtype: 'q8', local_files_only: true };
  const [model, tokenizer, processor] = await Promise.all([
    WhisperForConditionalGeneration.from_pretrained(name, options),
    AutoTokenizer.from_pretrained(name, options),
    WhisperProcessor.from_pretrained(name, options),
  ]);
  return new AutomaticSpeechRecognitionPipeline({ task: 'automatic-speech-recognition', model, tokenizer, processor });
}

self.onmessage = async ({ data: { audio, modelRoot } }) => {
  try {
    loading ??= load(modelRoot);
    const recogniser = await loading;
    if (!audio) return;
    // The .en models are English-only. Passing a language prompt would require a multilingual model.
    const result = await recogniser(audio, { return_timestamps: false });
    self.postMessage({ text: result.text.trim() });
  } catch (error) {
    if (audio) self.postMessage({ error: error.message });
  }
};
