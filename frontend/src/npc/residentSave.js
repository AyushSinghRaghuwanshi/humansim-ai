import { ACTIONS } from './society.js';

const FORMAT = 1;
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
    if (snapshot?.version !== FORMAT || !snapshot.rows || !Number.isFinite(snapshot.minute)) return false;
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
      this.storage?.setItem(this.key, JSON.stringify({ version: FORMAT, minute: this.society.minute, rows: this.rows, closed: [...this.society.closed] }));
    } catch {
      return false;
    }
    return Boolean(this.storage);
  }
}
