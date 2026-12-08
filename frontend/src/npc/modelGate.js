// One local model serves everything: resident conversations, day plans, nightly reflection and the
// player's spoken questions. Ollama answers one request at a time, so a long day plan could make the
// player wait more than 15 seconds. The player goes first: asking a question cancels background
// requests in flight (Ollama stops generating when a request is dropped) and holds new ones back
// until the answer is out. Background callers already treat a failed request as "no reply yet".

// The one local model everything uses. Ollama keeps a single model on this 4 GB graphics card,
// so two different models meant reloading one (7-9 s) before the player's reply could start.
export const LOCAL_MODEL = 'qwen2.5:3b';

const inFlight = new Set();
let playerWaiting = 0;

// The model shares the graphics card with the game. Run back to back, background requests kept
// the card busy nearly all the time and the game stuttered, so after each one the model rests
// for twice as long as it ran (it works at most a third of the time for the background), and
// only one background request runs at once. A refused request is "no reply yet", as before.
export const REST_RATIO = 2;
let restUntil = 0;
export const restBackground = (until = 0) => { restUntil = until; };

export class ModelBusy extends Error {
  constructor() {
    super('local model is busy with the player or resting');
    this.name = 'ModelBusy';
  }
}

export async function backgroundFetch(url, init = {}) {
  if (playerWaiting || inFlight.size || performance.now() < restUntil) throw new ModelBusy();
  const controller = new AbortController();
  const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
  inFlight.add(controller);
  const started = performance.now();
  try {
    return await globalThis.fetch(url, { ...init, signal });
  } finally {
    inFlight.delete(controller);
    const now = performance.now();
    restUntil = now + (now - started) * REST_RATIO;
  }
}

export async function withPlayerPriority(task) {
  playerWaiting++;
  for (const controller of inFlight) controller.abort(new ModelBusy());
  try {
    return await task();
  } finally {
    playerWaiting--;
  }
}

export const backgroundRequests = () => inFlight.size;
