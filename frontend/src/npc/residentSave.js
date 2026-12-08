import { ACTIONS } from './society.js';

// Format 2 adds each resident's mind (round 8): moral profile, feelings, ties, beliefs,
// commitments, messages and episodes. Format 1 saves still load; minds then start fresh.
const FORMAT = 2;
const MIND_NUMBERS = ['guilt', 'gratitude', 'satisfaction', 'disappointment', 'illSince', 'lastHelped', 'hostedDay'];
const STATE = ['x', 'z', 'heading', 'health', 'hunger', 'energy', 'fatigue', 'fear', 'anger', 'happiness',
  'sadness', 'stress', 'confidence', 'trust', 'loneliness', 'action', 'goal', 'workDone', 'activitySince'];

export class ResidentSave {
  constructor(society, storage) {
    this.key = `humansim.society.${society.layout.version}.${society.layout.seed}.${society.seed}`;
    this.storage = storage;
    this.society = society;
    this.rows = {};
  }

  load() {
    let snapshot;
    try {
      snapshot = JSON.parse(this.storage?.getItem(this.key) ?? 'null');
    } catch {
      return false;
    }
    if (![1, FORMAT].includes(snapshot?.version) || !snapshot.rows || !Number.isFinite(snapshot.minute)) return false;
    this.society.minute = Math.max(0, snapshot.minute);
    this.society.eventDue = this.society.minute + 55;
    this.rows = snapshot.rows;
    this.society.closed = new Map((Array.isArray(snapshot.closed) ? snapshot.closed : [])
      .filter(([node, until]) => this.society.nav.nodes[node] && Number.isFinite(until) && until > this.society.minute));
    for (const resident of this.society.residents) {
      const row = snapshot.rows[resident.id];
      if (!row || !this.society.nav.nodes[row.goal] || !Number.isInteger(row.action) || row.action < 0 || row.action >= ACTIONS.length) continue;
      if (!STATE.every((field) => Number.isFinite(row[field]))) continue;
      for (const field of STATE) resident[field] = row[field];
      resident.memories = Array.isArray(row.memories) ? row.memories.filter((memory) => memory &&
        Number.isFinite(memory.at) && Number.isFinite(memory.importance) && Number.isFinite(memory.x) && Number.isFinite(memory.z)).slice(0, 20) : [];
      resident.relationships = {};
      for (const [id, edge] of Object.entries(row.relationships ?? {}).slice(0, 16)) {
        if (edge && ['at', 'familiarity', 'friendship', 'trust', 'conflict', 'encounters'].every((field) => Number.isFinite(edge[field]))) {
          resident.relationships[id] = edge;
        }
      }
      resident.reached = false;
      if (snapshot.version === FORMAT) this.loadMind(resident.id, snapshot.minds?.[resident.id]);
    }
    return true;
  }

  save() {
    for (const resident of this.society.residents) {
      const row = Object.fromEntries(STATE.map((field) => [field, resident[field]]));
      row.memories = resident.memories;
      row.relationships = resident.relationships;
      this.rows[resident.id] = row;
    }
    try {
      this.storage?.setItem(this.key, JSON.stringify({ version: FORMAT, minute: this.society.minute, rows: this.rows, closed: [...this.society.closed],
        minds: this.society.minds?.map((m) => this.mindRow(m)) }));
    } catch {
      return false;
    }
    return Boolean(this.storage);
  }

  mindRow(m) {
    const row = Object.fromEntries(MIND_NUMBERS.map((k) => [k, m[k]]));
    return { ...row, reflectedDay: m.reflectedDay, ill: m.ill, item: m.item, ties: m.ties, beliefs: m.beliefs, commitments: m.commitments.slice(0, 20),
      messages: m.messages.slice(0, 20), history: m.history.slice(0, 30) };
  }

  // The moral profile and ambition are regenerated from the seed, so they are not stored and
  // cannot be edited through storage.
  loadMind(id, row) {
    const mind = this.society.minds?.[id];
    if (!mind || !row || typeof row !== 'object') return;
    for (const k of MIND_NUMBERS) if (Number.isFinite(row[k])) mind[k] = row[k];
    if (Number.isInteger(row.reflectedDay)) mind.reflectedDay = row.reflectedDay;
    mind.ill = row.ill === true;
    mind.item = row.item && Number.isInteger(row.item.owner) ? row.item : null;
    const finiteObject = (o) => o && typeof o === 'object' && Object.values(o).every((v) => typeof v !== 'number' || Number.isFinite(v));
    const count = this.society.residents.length;
    const valid = (k) => Number.isInteger(Number(k)) && Number(k) >= 0 && Number(k) < count;
    mind.ties = Object.fromEntries(Object.entries(row.ties ?? {}).filter(([k, t]) => valid(k) && finiteObject(t)));
    mind.beliefs = Object.fromEntries(Object.entries(row.beliefs ?? {}).filter(([k, b]) => valid(k) && finiteObject(b))
      .map(([k, b]) => [k, { knowsClosed: {}, ...b }]));
    const list = (a, n) => (Array.isArray(a) ? a.filter((x) => x && typeof x === 'object').slice(0, n) : []);
    mind.commitments = list(row.commitments, 20).filter((c) => valid(c.to) && Number.isFinite(c.until));
    mind.messages = list(row.messages, 40);
    mind.history = list(row.history, 60);
  }
}
