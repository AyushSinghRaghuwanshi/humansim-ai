import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { BROWSER_START_MS, NATURAL_WAIT_MS, speak } from '../src/npc/dialogue.js';
import { NaturalVoice, naturalVoice } from '../src/npc/naturalVoice.js';

const resident = { id: 3, traits: Array(8).fill(0.5) };
const settle = () => new Promise((resolve) => setImmediate(resolve));

// Like Chrome's speechSynthesis: `drops` utterances are silently never started.
function fakeSynth(drops) {
  const synth = {
    spoken: 0, cancels: 0, speaking: false, pending: false,
    getVoices: () => [{ name: 'Microsoft Hazel', lang: 'en-GB', localService: true }],
    resume() {},
    cancel() { this.cancels++; },
    speak(utterance) {
      this.spoken++;
      if (this.spoken <= drops) return;
      queueMicrotask(() => { utterance.onstart?.(); utterance.onend?.(); });
    },
  };
  globalThis.speechSynthesis = synth;
  globalThis.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  return synth;
}

test('a browser line Chrome silently drops is tried again, and is heard', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const synth = fakeSynth(1);
    const events = [];
    speak('Hello there.', resident, { localOnly: true, onStart: (engine) => events.push(engine), onEnd: (error) => events.push(error ?? 'end') });
    await settle();
    assert.deepEqual(events, [], 'nothing started yet');
    mock.timers.tick(BROWSER_START_MS);
    mock.timers.tick(100);
    await settle();
    assert.equal(synth.spoken, 2);
    assert.deepEqual(events, ['Browser speech', 'end']);
  } finally {
    mock.timers.reset();
  }
});

test('when neither voice starts in time, the natural voice still says the line, late rather than never', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const realSpeak = naturalVoice.speak;
  const realStop = naturalVoice.stop;
  try {
    const synth = fakeSynth(99);
    const calls = [];
    naturalVoice.ready = true;
    naturalVoice.stop = () => {};
    // The first request is too slow (never starts); the second one plays.
    naturalVoice.speak = (text, who, { onStart, onEnd }) => {
      calls.push(text);
      if (calls.length > 1) queueMicrotask(() => { onStart('Kokoro/eSpeak'); onEnd(null); });
      return Promise.resolve(true);
    };
    const events = [];
    speak('Lovely day for it.', resident, { localOnly: true, onStart: (engine) => events.push(engine), onEnd: (error) => events.push(error ?? 'end') });
    mock.timers.tick(NATURAL_WAIT_MS);
    for (let i = 0; i < 3; i++) { mock.timers.tick(BROWSER_START_MS + 100); await settle(); }
    assert.equal(synth.spoken, 2, 'the browser voice was given two tries');
    assert.equal(calls.length, 2, 'then the natural voice was asked again');
    assert.deepEqual(events, ['Kokoro/eSpeak', 'end']);
  } finally {
    naturalVoice.speak = realSpeak;
    naturalVoice.stop = realStop;
    naturalVoice.ready = false;
    mock.timers.reset();
  }
});

test('natural speech gives up quickly when the browser keeps audio suspended, instead of hanging', async () => {
  const voice = new NaturalVoice();
  voice.audio = { state: 'suspended', resume: async () => {} };
  voice.fetchLine = async () => ({ duration: 1 });
  const ended = await new Promise((resolve) => {
    voice.speak('Hello.', resident, { onStart: () => resolve('started'), onEnd: resolve });
  });
  assert.equal(ended, 'Audio is blocked by the browser');
});
