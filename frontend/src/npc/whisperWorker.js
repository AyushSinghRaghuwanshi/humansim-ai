import { AutoTokenizer, AutomaticSpeechRecognitionPipeline, env, WhisperForConditionalGeneration,
  WhisperProcessor } from '@huggingface/transformers';

let recogniser;

self.onmessage = async ({ data: { audio, modelRoot } }) => {
  try {
    if (!recogniser) {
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
      const name = new URL('whisper-tiny.en/', modelRoot).pathname;
      const options = { device: 'wasm', dtype: 'q8', local_files_only: true };
      const [model, tokenizer, processor] = await Promise.all([
        WhisperForConditionalGeneration.from_pretrained(name, options),
        AutoTokenizer.from_pretrained(name, options),
        WhisperProcessor.from_pretrained(name, options),
      ]);
      recogniser = new AutomaticSpeechRecognitionPipeline({ task: 'automatic-speech-recognition', model, tokenizer, processor });
    }
    const result = await recogniser(audio, { return_timestamps: false });
    self.postMessage({ text: result.text.trim() });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
