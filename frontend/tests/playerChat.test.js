import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FamilyLife } from '../src/npc/family.js';
import { applyFeeling, buildActionPrompt, checkChatLine, PlayerChat } from '../src/npc/playerChat.js';
import { sentences } from '../src/npc/naturalVoice.js';
import { SocialSociety } from '../src/npc/social.js';
import { PlayerTurn } from '../src/npc/playerTurn.js';
import { loudness, prepareSpeech, recognisedSpeech } from '../src/player/pushToTalk.js';

const layout = JSON.parse(readFileSync(new URL('../public/city/city_layout_uk.json', import.meta.url)));
const replies = (...bodies) => {
  let i = 0;
  const fetcher = async () => {
    const body = bodies[Math.min(i++, bodies.length - 1)];
    return { ok: true, json: async () => ({ response: typeof body === 'string' ? body : JSON.stringify(body) }) };
  };
  fetcher.calls = () => i;
  return fetcher;
};
const setup = (fetcher) => {
  const world = new SocialSociety(layout, 8, 19);
  const family = new FamilyLife(world);
  return { world, family, resident: world.residents[0], chat: new PlayerChat({ world, family, fetcher, storage: null }) };
};
const where = { doing: 'walking to work', hour: 9, raining: false };

test('a resident answers in their own words, remembers the exchange, and it moves how they feel about you', async () => {
  const { resident, chat } = setup(replies({ line: "Go on then, why not. What's your name?", fact: null, feeling: 'warmer' }));
  const before = resident.relationships.player?.friendship ?? 0;
  const reply = await chat.reply(resident, 'Will you be my friend?', where);
  assert.equal(reply.line, "Go on then, why not. What's your name?");
  assert.ok(resident.relationships.player.friendship > before);
  assert.deepEqual(chat.history(resident.id).map((t) => t.from), ['player', 'resident']);
});

test('assistant talk, echoes, broken JSON and changed facts are retried, then reported', async () => {
  const echo = setup(replies({ line: 'Will you be my friend?', fact: null, feeling: 'same' }, 'not json'));
  assert.equal(await echo.chat.reply(echo.resident, 'Will you be my friend?', where), null);
  assert.equal(echo.chat.status, 'rejected output');
  const assistant = setup(replies({ line: 'How can I assist you today?', fact: null, feeling: 'same' }, { line: "Alright? Can't stop, I'm late.", fact: null, feeling: 'same' }));
  assert.equal((await assistant.chat.reply(assistant.resident, null, where)).line, "Alright? Can't stop, I'm late.");
  const named = setup();
  const nameFact = `name-0`;
  assert.match(checkChatLine("I'm somebody else.", { names: new Set(), allowed: new Set(), fact: { keys: [named.family.first(0)], negative: false, id: nameFact } }), /changed the fact/);
  assert.match(checkChatLine('Warmer! Nice to meet you.', { names: new Set(), allowed: new Set() }), /feeling out loud/);
  assert.match(checkChatLine('Lovely 😊', { names: new Set(), allowed: new Set() }), /emojis/);
});

test('feelings move the relationship by fixed amounts, and lines are spoken a sentence at a time', () => {
  const { resident } = setup();
  const start = { ...(resident.relationships.player ?? { familiarity: 0, friendship: 0, trust: 0.5, conflict: 0 }) };
  applyFeeling(resident, 'cooler');
  assert.ok(resident.relationships.player.friendship <= start.friendship);
  assert.ok(resident.relationships.player.familiarity > start.familiarity);
  assert.deepEqual(sentences('Well… maybe. Who knows? I could always use another friend round here!'),
    ['Well… maybe. Who knows?', 'I could always use another friend round here!']);
});

// Ollama streams the reply as lines of JSON, each carrying a few characters of the answer.
let unread = 0;
const streamed = (json, size = 7) => async () => {
  const pieces = [];
  for (let i = 0; i < json.length; i += size) pieces.push(`${JSON.stringify({ response: json.slice(i, i + size), done: false })}\n`);
  pieces.push(`${JSON.stringify({ response: '', done: true })}\n`);
  const bytes = new TextEncoder().encode(pieces.join(''));
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 23) chunks.push(bytes.slice(i, i + 23));
  const body = new ReadableStream({ pull(controller) { const next = chunks.shift(); unread = chunks.length; next ? controller.enqueue(next) : controller.close(); } });
  return { ok: true, body };
};

test('the line is handed over while the rest of the reply is still coming, with the action the resident chose', async () => {
  const json = JSON.stringify({ fact: null, line: "Yeah, go on, I'll walk with you a bit.", action: 'walk_with_them', feeling: 'warmer' });
  const { resident, chat } = setup(streamed(json));
  let early = null;
  let left = 0;
  const reply = await chat.reply(resident, "Okay, let's keep walking.", { ...where, walking: false, onLine: (line) => { early = line; left = unread; } });
  assert.equal(early, "Yeah, go on, I'll walk with you a bit.");
  assert.ok(left > 0, 'the line came before the reply had finished');
  assert.equal(reply.action, 'walk_with_them');
  assert.equal(reply.feeling, 'warmer');
});

test('a resident who says no can choose to leave, and an unknown action is discarded', async () => {
  const no = setup(replies({ fact: null, line: "Nah, you're alright. I'm off home.", feeling: 'cooler' }, { action: 'leave' }));
  assert.equal((await no.chat.reply(no.resident, 'Will you come with me?', where)).action, 'leave');
  const odd = setup(replies({ fact: null, line: 'Maybe another time, eh.', feeling: 'same' }, { action: 'dance' }));
  assert.equal((await odd.chat.reply(odd.resident, 'Come with me?', where)).action, null);
});

test('a line that fails the checks is not handed over early, and the retry is', async () => {
  const bad = JSON.stringify({ fact: null, line: 'How can I assist you today?', action: 'stay', feeling: 'same' });
  const good = JSON.stringify({ fact: null, line: "Alright? Can't stop long.", action: 'stay', feeling: 'same' });
  const calls = [streamed(bad), streamed(good)];
  const { resident, chat } = setup(async () => calls.shift()());
  const heard = [];
  const reply = await chat.reply(resident, null, { ...where, onLine: (line) => heard.push(line) });
  assert.deepEqual(heard, ["Alright? Can't stop long."]);
  assert.equal(reply.line, "Alright? Can't stop long.");
});

test('having said their line, the resident is asked separately what they now do', async () => {
  const prompts = [];
  const answers = [{ heard: 'invitation to walk together', fact: null, line: 'Yeah, go on then.', feeling: 'warmer' }, { action: 'walk_with_them' }];
  const fetcher = async (url, init) => {
    prompts.push(JSON.parse(init.body).prompt);
    return { ok: true, json: async () => ({ response: JSON.stringify(answers.shift()) }) };
  };
  const { resident, chat } = setup(fetcher);
  const reply = await chat.reply(resident, 'Fancy a walk?', where);
  assert.equal(reply.action, 'walk_with_them');
  assert.equal(reply.heard, 'invitation to walk together');
  assert.match(prompts[1], /You answered: "Yeah, go on then\."/);
  // While walking together, the choices are the ones that make sense then.
  assert.match(buildActionPrompt({ name: 'Ann', said: 'Bye!', line: 'See you.', heard: 'goodbye', walking: true }), /stop_walking_with_them/);
  assert.doesNotMatch(buildActionPrompt({ name: 'Ann', said: 'Hi', line: 'Hello.', heard: 'greeting', walking: false }), /stop_walking_with_them/);
});

test('if the second step fails, the resident just carries on as they were', async () => {
  const answers = [{ heard: 'greeting', fact: null, line: 'Alright?', feeling: 'same' }];
  const fetcher = async () => {
    if (!answers.length) throw new TypeError('fetch failed');
    return { ok: true, json: async () => ({ response: JSON.stringify(answers.shift()) }) };
  };
  const { resident, chat } = setup(fetcher);
  const reply = await chat.reply(resident, 'Hello', where);
  assert.equal(reply.line, 'Alright?');
  assert.equal(reply.action, null);
});

test('a newer turn invalidates a slow reply even if the transport returns it', async () => {
  let resolveOld;
  const { resident, chat } = setup(() => new Promise((resolve) => { resolveOld = resolve; }));
  const turns = new PlayerTurn();
  const first = turns.begin(resident);
  const spoken = [];
  const pending = chat.reply(resident, 'Hiya', { ...where, signal: first.signal, onLine: (line) => spoken.push(line) });
  const second = turns.begin(resident);
  resolveOld(await replies({ fact: null, line: 'Morning.', feeling: 'warmer' })());
  assert.equal(await pending, null);
  assert.deepEqual(spoken, []);
  assert.deepEqual(chat.history(resident.id), []);
  turns.end(first);
  assert.equal(turns.current, second);
});

test('a clipped first answer is retried and only the complete answer is spoken', async () => {
  const fetcher = replies({ fact: null, line: 'Oh, I meant to' }, { fact: null, line: 'I was on my way home.' }, { action: 'stay' });
  const { resident, chat } = setup(fetcher);
  const spoken = [];
  await chat.reply(resident, 'Where are you off to?', { ...where, onLine: (line) => spoken.push(line) });
  assert.deepEqual(spoken, ['I was on my way home.']);
  assert.equal(fetcher.calls(), 3);
});

test('speech preparation crops quiet margins and rejects steady room noise and non-speech captions', () => {
  const samples = new Float32Array(16000).fill(0.0004);
  for (let i = 4000; i < 10200; i++) samples[i] = 0.012 * Math.sin(i / 8);
  const speech = prepareSpeech(samples);
  assert.ok(speech.length < samples.length);
  assert.ok(loudness(speech) > loudness(samples));
  assert.equal(prepareSpeech(new Float32Array(16000).fill(0.004)), null);
  assert.equal(recognisedSpeech('[MUSIC]'), '');
  assert.equal(recognisedSpeech('  Good   morning! '), 'Good morning!');
});

// Like a real fetch, the stream stops with an error when the request is aborted.
const abortable = (json) => async (url, init) => {
  const pieces = [];
  for (let i = 0; i < json.length; i += 6) pieces.push(`${JSON.stringify({ response: json.slice(i, i + 6), done: false })}\n`);
  pieces.push(`${JSON.stringify({ response: '', done: true })}\n`);
  const chunks = pieces.map((p) => new TextEncoder().encode(p));
  const body = new ReadableStream({
    async pull(controller) {
      await new Promise((r) => setTimeout(r, 1));
      if (init.signal?.aborted) { controller.error(init.signal.reason ?? new Error('aborted')); return; }
      const next = chunks.shift();
      if (next) controller.enqueue(next); else controller.close();
    },
  });
  return { ok: true, body, prompt: JSON.parse(init.body).prompt };
};

test("an invitation is answered by the resident's own decision first, and their words follow it", async () => {
  const prompts = [];
  const first = JSON.stringify({ about: 'a walk', heard: 'invitation to walk together', fact: null, line: 'Yes, lovely, let us go.', next: 'walk_with_them', feeling: 'warmer' });
  const second = JSON.stringify({ about: 'a walk', heard: 'invitation to walk together', fact: null, line: 'Not now, thanks, I am off home.', next: 'stay', feeling: 'same' });
  const calls = [abortable(first), abortable(second)];
  const fetcher = async (url, init) => { prompts.push(JSON.parse(init.body).prompt); return calls.shift()(url, init); };
  const { resident, chat } = setup(fetcher);
  let asked = 0;
  const reply = await chat.reply(resident, 'Fancy a walk?', { ...where, decideInvitation: async () => { asked++; return false; } });
  assert.equal(asked, 1, 'the decision is asked for once');
  assert.match(prompts[1], /decided not to go/);
  assert.equal(reply.line, 'Not now, thanks, I am off home.');
  assert.equal(reply.action, 'stay', 'a no never turns into walking along');
  assert.equal(reply.heard, 'invitation to walk together');
});

test('what they do next comes with their words, and walking along needs an invitation', async () => {
  const wait = JSON.stringify({ about: 'wait', heard: 'asking you to wait', fact: null, line: 'Sure, I will wait here.', next: 'wait_here', feeling: 'same' });
  const a = setup(replies(wait));
  const waiting = await a.chat.reply(a.resident, 'Wait here a minute?', where);
  assert.equal(waiting.action, 'wait_here');
  assert.equal(a.chat.fetcher.calls?.() ?? 1, 1, 'no second request was needed');
  const odd = JSON.stringify({ about: 'kids', heard: 'question', fact: null, line: 'No kids, no.', next: 'walk_with_them', feeling: 'same' });
  const b = setup(replies(odd, { action: 'stay' }));
  const answer = await b.chat.reply(b.resident, 'Got kids?', where);
  assert.equal(answer.action, 'stay', 'not invited, so they are asked again and do not tag along');
});

const staff = { id: -21, age: 33, occupation: 'barista', relationships: {}, traits: Array(8).fill(0.5) };
const menu = [
  { id: 'tea', name: 'a cup of tea', price: 3, stock: 4, use: 'drink', prop: 'cup' },
  { id: 'cake', name: 'a slice of cake', price: 4, stock: 0, use: 'eat', prop: 'pastry' },
];
const cafe = { place: 'Station Café', staff: 'Jamie Clarke', menu, cash: 2 };
const till = (cash) => async (id) => {
  const item = menu.find((entry) => entry.id === id);
  if (!item) return { ok: false, reason: 'not sold here' };
  if (!item.stock) return { ok: false, reason: 'sold out', item };
  return item.price > cash ? { ok: false, reason: 'cannot afford', item, cash } : { ok: true, item };
};

test('a shopkeeper settles a sale at the till before saying they will fetch it', async () => {
  const prompts = [];
  const first = JSON.stringify({ about: 'tea', heard: 'asking for something or saying what they want', fact: null, order: 'tea', gesture: null, line: 'Hold on, I will fetch it.', next: 'stay', feeling: 'same' });
  const second = JSON.stringify({ about: 'tea', heard: 'asking for something or saying what they want', fact: null, gesture: null, line: 'Coming right up, I will get your tea.', next: 'stay', feeling: 'same' });
  const calls = [abortable(first), abortable(second)];
  const fetcher = async (url, init) => { prompts.push(JSON.parse(init.body)); return calls.shift()(url, init); };
  const { chat } = setup(fetcher);
  const reply = await chat.reply(staff, 'A tea, please.', { ...where, venue: cafe, decideOrder: till(10) });
  assert.match(prompts[0].prompt, /\[tea\] a cup of tea, \$3, 4 left/);
  assert.ok(prompts[0].format.properties.order, 'the first reply says what is being bought');
  assert.match(prompts[1].prompt, /buying a cup of tea for \$3\. You will go and get it/);
  assert.equal(prompts[1].format.properties.order, undefined, 'the sale is not asked about again');
  assert.equal(reply.order.id, 'tea');
  assert.equal(reply.line, 'Coming right up, I will get your tea.');
});

test('a sale the player cannot afford is refused in words, and nothing is fetched', async () => {
  const prompts = [];
  const first = JSON.stringify({ about: 'tea', heard: 'asking for something or saying what they want', fact: null, order: 'tea', gesture: null, line: 'Here you go.', next: 'stay', feeling: 'same' });
  const second = JSON.stringify({ about: 'tea', heard: 'asking for something or saying what they want', fact: null, gesture: null, line: 'Sorry love, that is three pounds.', next: 'stay', feeling: 'same' });
  const calls = [abortable(first), abortable(second)];
  const fetcher = async (url, init) => { prompts.push(JSON.parse(init.body).prompt); return calls.shift()(url, init); };
  const { chat } = setup(fetcher);
  const reply = await chat.reply(staff, 'A tea, please.', { ...where, venue: cafe, decideOrder: till(2) });
  assert.match(prompts[1], /they only have \$2, which is not enough/);
  assert.equal(reply.order, null);
});

test('an order at the counter is settled before the reply, and chat alone buys nothing', async () => {
  const prompts = [];
  const answer = JSON.stringify({ about: 'cake', heard: 'asking for something or saying what they want', fact: null, gesture: null, line: 'Sorry, the cake has all gone.', next: 'stay', feeling: 'same' });
  const { chat } = setup(async (url, init) => { prompts.push(JSON.parse(init.body)); return abortable(answer)(url, init); });
  const reply = await chat.reply(staff, 'A slice of cake, please.', { ...where, venue: cafe, decideOrder: till(10), ordered: 'cake' });
  assert.match(prompts[0].prompt, /you have sold out/);
  assert.equal(prompts.length, 1);
  assert.equal(reply.order, null);
  const chatty = setup(replies({ about: 'menu', heard: 'question', fact: null, gesture: null, line: 'Tea and cake, mostly.', next: 'stay', feeling: 'same' }));
  const menuReply = await chatty.chat.reply(staff, 'What do you sell?', { ...where, venue: cafe, decideOrder: till(10) });
  assert.equal(menuReply.order, null);
  assert.equal(menuReply.action, 'stay');
});

test('a resident can agree to a gesture, and only the known gestures are acted on', async () => {
  const shake = setup(replies({ about: 'handshake', heard: 'friendly chat', fact: null, gesture: 'handshake', line: 'Go on then, put it there.', next: 'stay', feeling: 'warmer' }));
  assert.equal((await shake.chat.reply(shake.resident, "Let's shake hands.", where)).gesture, 'handshake');
  const odd = setup(replies({ about: 'dance', heard: 'friendly chat', fact: null, gesture: 'dance', line: 'Not a chance, sorry.', next: 'stay', feeling: 'same' }));
  assert.equal((await odd.chat.reply(odd.resident, "Let's dance.", where)).gesture, null);
});

test('a shopkeeper who promises to fetch something nobody bought is asked again, and a price question is not a sale', async () => {
  const promise = JSON.stringify({ about: 'coffee', heard: 'asking you to wait', fact: null, order: null, gesture: null, line: 'Coming right up, one coffee.', next: 'stay', feeling: 'same' });
  const honest = JSON.stringify({ about: 'coffee', heard: 'question', fact: null, order: null, gesture: null, line: 'A coffee is three pounds.', next: 'stay', feeling: 'same' });
  const calls = [abortable(promise), abortable(honest)];
  let asked = 0;
  const { chat } = setup(async (url, init) => calls.shift()(url, init));
  const reply = await chat.reply(staff, 'A coffee please.', { ...where, venue: cafe, decideOrder: async (id) => { asked++; return till(10)(id); } });
  assert.equal(reply.line, 'A coffee is three pounds.');
  assert.equal(reply.order, null);
  const price = JSON.stringify({ about: 'tea price', heard: 'question', fact: null, order: 'tea', gesture: null, line: 'A cup of tea is three pounds.', next: 'stay', feeling: 'same' });
  const b = setup(async (url, init) => abortable(price)(url, init));
  const answer = await b.chat.reply(staff, 'How much is the tea?', { ...where, venue: cafe, decideOrder: async (id) => { asked++; return till(10)(id); } });
  assert.equal(asked, 0, 'the till is only asked when they are asking to buy');
  assert.equal(answer.order, null);
  assert.equal(answer.line, 'A cup of tea is three pounds.');
});
