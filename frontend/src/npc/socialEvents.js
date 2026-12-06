// Round 8 events for the game. Mirrors simulation/social_events.py: illness that needs help,
// lost property, and get-togethers that residents organise themselves. The scheduler only sets up
// circumstances; who notices, helps, returns property or comes along is decided by the residents'
// policies, moral preferences, beliefs and relationships. Timeline labels say which.

import { ACT } from './society.js';
import { FRIEND } from './social.js';
import { appraise, choose, lostProperty } from './morality.js';
import { TownEvents, EVENT_KINDS } from './townEvents.js';
import { canSee } from './perception.js';

export const SOCIAL_EVENT_KINDS = [...EVENT_KINDS, 'lost property'];
const ITEMS = [['wallet', 0.9], ['keys', 0.7], ['phone', 0.8], ['bag', 0.5], ['umbrella', 0.2]];
const FIND_RANGE = 5;
const CALL_RANGE = 8;
const GATHERING_MINUTES = 120;
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const clip = (x) => Math.max(0, Math.min(1, x));
const hourOf = (minute) => (minute % 1440) / 60;

export class SocialEvents extends TownEvents {
  constructor(world, options = {}) {
    super(world, { kinds: SOCIAL_EVENT_KINDS, ...options });
    this.items = [];
    this.hosted = [];
    this.nextHostCheck = world.minute + 60;
  }

  trigger(kind) {
    if (this.world.explicitChoices && ['gathering', 'lost property', 'host'].includes(kind)) return null;
    if (kind === 'lost property') return this.startLostProperty();
    if (kind === 'host') return this.maybeHost(true);
    return super.trigger(kind);
  }

  update() {
    super.update();
    const w = this.world;
    if (w.explicitChoices) return;
    for (const item of this.items) {
      if (item.state === 'lost') this.maybeFound(item);
      else if (item.state === 'carried') this.maybeReturned(item);
      else if (item.state === 'at police' && w.minute - item.handedAt >= 120) this.giveBack(item, null);
    }
    if (w.minute >= this.nextHostCheck) {
      this.nextHostCheck = w.minute + 60;
      this.maybeHost(false);
    }
    for (const g of this.hosted) this.inviteFriends(g);
    for (const g of this.gatherings) this.bondAt(g);
  }

  updateGathering(gathering) {
    if (!this.world.explicitChoices) super.updateGathering(gathering);
  }

  startIllness() {
    const entry = super.startIllness();
    if (entry) {
      const ill = this.illnesses[this.illnesses.length - 1];
      const mind = this.world.minds[ill.resident];
      mind.ill = true;
      mind.illSince = this.world.minute;
      this.world.rememberEpisode(this.world.residents[ill.resident], 'fell ill');
      entry.label = 'scripted circumstance · each resident\'s controller and moral weights decide who helps';
    }
    return entry;
  }

  // ---- lost property ----
  startLostProperty() {
    const w = this.world;
    const outside = w.residents.filter((r) => !r.indoors && !r.unavailable);
    if (!outside.length) return null;
    const owner = outside[Math.floor(w.rand() * outside.length)];
    const [kind, value] = ITEMS[Math.floor(w.rand() * ITEMS.length)];
    const item = { owner: owner.id, kind, value, x: owner.x + (w.rand() - 0.5) * 2, z: owner.z + (w.rand() - 0.5) * 2,
      at: w.minute, state: 'lost', finder: null, choice: null, passedBy: new Set() };
    owner.stress = clip(owner.stress + 0.15 * value);
    w.rememberEpisode(owner, `lost my ${kind}`);
    item.entry = this.log('lost property', `${this.names(owner.id)} dropped their ${kind}`,
      'scripted circumstance · the finder\'s own moral weights decide what happens', { x: item.x, z: item.z });
    item.entry.outcome = 'lying on the pavement';
    this.items.push(item);
    if (this.items.length > 10) this.items.shift();
    return item.entry;
  }

  maybeFound(item) {
    const w = this.world;
    for (const r of w.residents) {
      if (r.indoors || r.unavailable || item.passedBy.has(r.id) || range(r, item) > FIND_RANGE) continue;
      if (r.id === item.owner) {
        if (w.minute - item.at < 60) continue;
        item.state = 'recovered by owner';
        item.entry.outcome = `${this.names(r.id)} came back and found it`;
        return;
      }
      const owner = w.residents[item.owner];
      const mind = w.minds[r.id];
      const witnesses = w.map.near(r, 15).filter((o) => o !== r && o.id !== owner.id && !o.indoors && canSee(o, r, w.map));
      const options = lostProperty(item.value, true, r.relationships[owner.id]?.friendship ?? 0, witnesses.length > 0,
        clip(range(r, w.nav.nodes[owner.home]) / 200));
      const { option, probs } = choose(mind.profile, options, w.moralRand);
      const feel = appraise(mind.profile, option);
      mind.guilt = clip(mind.guilt + feel.guilt);
      mind.satisfaction = clip(mind.satisfaction + feel.satisfaction);
      Object.assign(item, { finder: r.id, choice: option.name, probabilities: probs });
      w.rememberEpisode(r, `found ${this.names(owner.id)}'s ${item.kind} and chose to ${option.name}`);
      w.note('dilemma', `${r.id} found ${owner.id}'s ${item.kind}: ${option.name}`, 'moral preference',
        { resident: r.id, owner: owner.id, choice: option.name });
      item.entry.outcome = `${item.passedBy.size ? `${item.entry.outcome} · ` : ''}found by ${this.names(r.id)} · chose to ${option.name} (${options.map((o, i) => `${o.name} ${Math.round(probs[i] * 100)}%`).join(', ')})`;
      if (option.name === 'leave it') {
        // Someone else may still come across it.
        item.passedBy.add(r.id);
        item.finder = null;
      } else if (option.name === 'return it') {
        item.state = 'carried';
        mind.item = { owner: owner.id, kind: item.kind };
        mind.commitments.push({ kind: 'return item', to: owner.id, due: w.minute, until: w.minute + 1440, place: owner.home, madeAt: w.minute, state: 'open', attended: false });
      } else if (option.name === 'hand it to the police') {
        item.state = 'at police';
        item.handedAt = w.minute;
      } else if (option.name === 'keep it') {
        item.state = 'kept';
        for (const o of witnesses) {
          const t = w.tie(w.minds[o.id], r.id);
          t.respect = clip(t.respect - 0.25);
          const e = o.relationships[r.id];
          if (e) e.trust = clip(e.trust - 0.1);
          w.rememberEpisode(o, `saw ${this.names(r.id)} keep ${this.names(owner.id)}'s ${item.kind}`);
        }
        if (witnesses.length) item.entry.outcome += ` · seen by ${witnesses.map((o) => this.names(o.id)).join(', ')}`;
      }
      return;
    }
  }

  maybeReturned(item) {
    const w = this.world;
    const finder = w.residents[item.finder];
    const owner = w.residents[item.owner];
    const atHome = owner.indoors && owner.goal === owner.home && range(finder, w.nav.nodes[owner.home]) <= 2;
    const near = range(finder, owner) <= CALL_RANGE && !owner.indoors && canSee(finder, owner, w.map);
    if (atHome || near) this.giveBack(item, finder);
    else if (w.minute - item.at > 1440) {
      item.state = 'at police';
      item.handedAt = w.minute;
      w.minds[finder.id].item = null;
    }
  }

  giveBack(item, finder) {
    const w = this.world;
    const owner = w.residents[item.owner];
    const om = w.minds[owner.id];
    owner.stress = clip(owner.stress - 0.15 * item.value);
    item.state = finder ? 'returned' : 'returned by police';
    item.entry.outcome += finder ? ` · returned to ${this.names(owner.id)}` : ' · returned by the police';
    if (!finder) return;
    const fm = w.minds[finder.id];
    fm.item = null;
    for (const c of fm.commitments) if (c.kind === 'return item' && c.to === owner.id && c.state === 'open') c.state = 'kept';
    const t = w.tie(om, finder.id);
    t.gratitude = clip(t.gratitude + 0.4 * item.value);
    t.respect = clip(t.respect + 0.2);
    t.shared++;
    const edge = owner.relationships[finder.id];
    if (edge) edge.trust = clip(edge.trust + 0.1);
    om.gratitude = clip(om.gratitude + 0.3 * item.value);
    w.send('thank', owner, finder, `thanks for returning my ${item.kind}`, 'gratitude, respect, trust');
    w.meetBoth(owner, finder, 0.06);
    w.note('returned', `${finder.id} returned ${owner.id}'s ${item.kind}`, 'outcome', { finder: finder.id, owner: owner.id });
  }

  // ---- get-togethers residents organise ----
  maybeHost(force) {
    const w = this.world;
    const hour = hourOf(w.minute);
    if (!w.planSource || (!force && (hour < 9 || hour > 17))) return null;
    const day = Math.floor(w.minute / 1440);
    const candidates = w.residents.filter((r) => {
      const mind = w.minds[r.id];
      const friends = Object.values(r.relationships).filter((e) => e.friendship > FRIEND).length;
      return mind.hostedDay !== day && !r.unavailable && (force ? friends >= 1 : friends >= 2 && r.traits[2] + mind.profile.community + r.loneliness >= 1.3);
    });
    for (const r of candidates) {
      if (!force && w.rand() > 0.25) continue;
      const start = w.minute + (force ? 45 : 90 + w.rand() * 60);
      const endHour = hourOf(start + GATHERING_MINUTES);
      if (endHour > 21.5 || endHour < 8) continue;
      const venue = w.nav.nodes[r.preferredPark];
      const g = { venue: venue.id, x: venue.x, z: venue.z, start, end: start + GATHERING_MINUTES, informed: new Map(), joined: new Set(), present: new Set(), host: r.id };
      g.entry = this.log('gathering', `${this.names(r.id)} is getting friends together at ${this.place(venue.id)}`,
        'resident-initiated · friends hear by invitation or conversation · controller decides who goes', { x: venue.x, z: venue.z });
      this.gatherings.push(g);
      if (this.gatherings.length > 6) this.gatherings.shift();
      this.hosted.push(g);
      if (this.hosted.length > 6) this.hosted.shift();
      w.minds[r.id].hostedDay = day;
      this.hear(g, r, 'first-hand');
      w.note('gathering', `${r.id} organised a get-together`, 'resident-initiated', { host: r.id });
      w.rememberEpisode(r, `invited friends to ${this.place(venue.id)}`);
      this.describeGathering(g);
      return g.entry;
    }
    return null;
  }

  inviteFriends(g) {
    const w = this.world;
    if (w.minute > g.start) return;
    for (const id of new Set([...g.joined, g.host])) {
      const r = w.residents[id];
      if (!r || r.indoors) continue;
      for (const o of w.map.near(r, CALL_RANGE)) {
        if (o === r || g.informed.has(o.id) || (r.relationships[o.id]?.friendship ?? 0) < FRIEND || !canSee(r, o, w.map)) continue;
        this.hear(g, o, 'invitation', r.id);
        w.send('invite', r, o, 'come to our get-together', g.joined.has(o.id) ? 'plan: socialise at the venue' : 'memory: gathering');
      }
    }
  }

  bondAt(g) {
    const w = this.world;
    if (w.minute < g.start || w.minute > g.end) return;
    const here = w.residents.filter((r) => !r.indoors && range(r, g) <= 10);
    for (let i = 0; i < here.length; i++) {
      for (let j = i + 1; j < here.length; j++) {
        w.relationship(here[i], here[j].id, 0.012);
        w.relationship(here[j], here[i].id, 0.012);
      }
      here[i].loneliness = Math.max(0, here[i].loneliness - 0.012 * 4);
    }
  }

  incidents() {
    const out = super.incidents();
    for (const item of this.items) {
      if (item.state === 'at police') out.push({ id: `item:${item.entry.id}`, kind: 'lost property', x: item.x, z: item.z, since: item.handedAt, entry: item.entry });
    }
    return out;
  }
}

export { ACT };
