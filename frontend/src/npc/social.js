// Round 8 society for the game: per-resident minds, beliefs about others, structured messages,
// promises, moral choices, illness that needs help. Mirrors simulation/social.py (and
// simulation/minds.py); tests/fixtures/social_fixture.json checks the 16 new inputs agree.
//
// The belief model is a simplified, theory-of-mind-inspired mechanism: a few explicit guesses
// about what someone else needs, knows and intends, formed only from what this resident saw or
// was told. Nobody reads another resident's internal state.

import { seededRandom } from '../world/random.js';
import { canSee } from './perception.js';
import { ACT, ACTIONS, OBSERVATIONS, Society } from './society.js';
import { appraise, choose, helpOrWork, keepPromise, moralProfile } from './morality.js';

export const CHECK_ON = 14;
export const ACTIONS4 = [...ACTIONS, 'Check on'];
export const NEW_FEATURES = [
  'moral: empathy', 'moral: responsibility', 'moral: self interest', 'moral: community', 'moral: promises',
  'moral: reciprocity',
  'need severity nearby', 'belief: friend unwell', 'belief: unwell friend distance',
  'belief: someone nearby lacks my news', 'gratitude owed to someone nearby', 'commitment due',
  'trusted helper nearby', 'feeling: guilt', 'feeling: gratitude', 'feeling: satisfaction',
];
export const OBSERVATIONS4 = [...OBSERVATIONS, ...NEW_FEATURES];
export const POLICY_SCHEMA4 = 4;
export const REWARD_REVISION4 = 10;
export const AMBITIONS = ['career', 'friendship', 'community', 'discovery', 'comfort'];
export const FRIEND = 0.3;
const KNOWN = 0.3;
const UNWELL = 0.74;
const UNWELL_DAYS = 0.5;
const CALL_RANGE = 8;
const TALK_RANGE = 3;
const SEE_RANGE = 20;
const ILL_DECLINE = 0.0012;
const ILL_REST = 0.0008;
const HELP_RATE = 0.018;
const CLOSURE_KINDS = ['closed', 'closure report'];
const clip = (x) => Math.max(0, Math.min(1, x));
const range = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const eating = (a) => a === ACT.EAT || a === ACT.EAT_ELSEWHERE;

export function makeMind(traits, rand) {
  const profile = moralProfile(traits, rand);
  const scores = { career: traits[1] + profile.responsibility, friendship: traits[2] + profile.reciprocity,
    community: profile.community + profile.empathy, discovery: traits[0] + traits[7], comfort: profile.self_interest + traits[4] };
  let ambition = null;
  let best = -Infinity;
  for (const a of AMBITIONS) {
    const s = scores[a] + rand() * 0.3;
    if (s > best || (s === best && a > ambition)) { best = s; ambition = a; }
  }
  return { profile, ambition, guilt: 0, gratitude: 0, satisfaction: 0, disappointment: 0, ill: false, illSince: -1e9,
    lastHelped: -1e9, item: null, checking: null, hostedDay: -1, ties: {}, beliefs: {}, commitments: [], messages: [],
    history: [], decisions: {} };
}

export const newTie = () => ({ respect: 0.5, gratitude: 0, reliability: 0.5, helpedMe: 0, iHelped: 0, shared: 0,
  promisesKept: 0, promisesBroken: 0, apologies: 0 });
export const newBelief = () => ({ unwell: 0, unwellAt: -1e9, unwellSource: null, x: 0, z: 0, seenAt: -1e9, wentHome: false,
  knowsClosed: {}, usualFood: null });

export function believedUnwell(mind, other, minute) {
  const b = mind.beliefs[other];
  if (!b || b.unwell <= 0) return 0;
  return b.unwell * Math.exp(-Math.max(0, minute - b.unwellAt) / (1440 * UNWELL_DAYS));
}

export class SocialSociety extends Society {
  constructor(layout, count, seed, options = {}) {
    super(layout, count, seed, options);
    this.beliefsOn = options.beliefs ?? true;
    this.minds = this.residents.map((r) => makeMind(r.traits, seededRandom(seed * 997 + r.id + 13)));
    this.moralRand = seededRandom(seed * 733 + 3);
    this.teacherRand = seededRandom(seed * 131 + 5);
    this.targets = new Map();
    this.selected = new Map();
    this.explicitChoices = false;
    this.log = [];
    this.counts = {};
    this.messages = [];
    this.commitToPlans();
  }

  tie(mind, other) { return (mind.ties[other] ??= newTie()); }
  belief(mind, other) { return (mind.beliefs[other] ??= newBelief()); }
  count(kind) { this.counts[kind] = (this.counts[kind] ?? 0) + 1; }

  note(kind, text, origin = 'learned or rule decision', extra = {}) {
    this.log.unshift({ minute: this.minute, kind, text, origin, ...extra });
    if (this.log.length > 120) this.log.pop();
    this.count(kind);
  }

  send(kind, sender, receiver, about, effect) {
    const m = { kind, sender: sender.id, receiver: receiver.id, minute: this.minute, about, effect };
    for (const id of [sender.id, receiver.id]) {
      const list = this.minds[id].messages;
      list.unshift(m);
      if (list.length > 40) list.pop();
    }
    this.messages.unshift(m);
    if (this.messages.length > 200) this.messages.pop();
    this.count(`message: ${kind}`);
  }

  rememberEpisode(r, text, evidence = {}) {
    const h = this.minds[r.id].history;
    h.unshift({ minute: this.minute, text, ...evidence });
    if (h.length > 60) h.pop();
  }

  knownClosed(r) {
    return new Set(r.memories.filter((m) => CLOSURE_KINDS.includes(m.kind) && this.memoryWeight(m) >= KNOWN).map((m) => m.who));
  }

  setPlans(plans) {
    super.setPlans(plans);
    if (this.minds) this.commitToPlans();
  }

  commitToPlans() {
    if (this.explicitChoices || this.planSource === 'external') return;
    const base = Math.floor(this.minute / 1440) * 1440;
    for (const r of this.residents) {
      const mind = this.minds[r.id];
      mind.commitments = mind.commitments.filter((c) => c.state === 'open' && c.until > this.minute);
      for (const s of r.plan ?? []) {
        if (s.activity === 'socialise' && s.with != null && s.with < this.residents.length) {
          const due = base + s.start * 60;
          const until = base + s.end * 60;
          if (until > this.minute) mind.commitments.push({ kind: 'meet', to: s.with, due, until, place: s.place, madeAt: this.minute, state: 'open', attended: false });
        }
      }
    }
  }

  // ---- beliefs ----
  updateBeliefs(r, s) {
    const mind = this.minds[r.id];
    for (const other of s.nearby) {
      const b = this.belief(mind, other.id);
      b.x = other.x; b.z = other.z; b.seenAt = this.minute;
      b.wentHome = other.goal === other.home && (other.action === ACT.GO_HOME || other.action === ACT.REST);
      if (other.health < UNWELL || other.action === ACT.SEEK_HELP) {
        b.unwell = clip((UNWELL - other.health) / 0.4 + 0.3); b.unwellAt = this.minute; b.unwellSource = null;
      } else if (b.unwell > 0) b.unwell = 0;
      const edge = r.relationships[other.id];
      if (edge && edge.friendship > 0.2 && b.usualFood == null) b.usualFood = other.preferredFood;
    }
  }

  checkTarget(r) {
    if (!this.beliefsOn) return null;
    const mind = this.minds[r.id];
    let best = null;
    let score = 0.05;
    for (const key of Object.keys(mind.beliefs)) {
      const oid = Number(key);
      const u = believedUnwell(mind, oid, this.minute);
      if (u <= 0.05 || oid === r.id) continue;
      const value = u * clip(0.3 + (r.relationships[oid]?.friendship ?? 0));
      if (value > score) { best = oid; score = value; }
    }
    if (best == null) return null;
    const b = mind.beliefs[best];
    const other = this.residents[best];
    const edge = r.relationships[best];
    const knowsHome = edge && (edge.friendship > 0.2 || edge.familiarity > 0.3);
    return { who: best, node: b.wentHome && knowsHome ? other.home : this.nav.nearest(b.x, b.z) };
  }

  beliefInformee(r, s) {
    const known = this.knownClosed(r);
    if (!known.size) return null;
    const mind = this.minds[r.id];
    for (const other of s.nearby) {
      const b = mind.beliefs[other.id];
      const heading = eating(other.action) && !other.reached ? other.goal : null;
      const usual = b?.usualFood ?? null;
      for (const node of known) {
        if ((node === heading || node === usual) && !(b && node in b.knowsClosed)) return other;
      }
    }
    return null;
  }

  socialFeatures(r, s) {
    const mind = this.minds[r.id];
    const p = mind.profile;
    if (this.beliefsOn && !r.unavailable) this.updateBeliefs(r, s);
    const target = this.checkTarget(r);
    const informee = this.beliefsOn ? this.beliefInformee(r, s) : s.informee ?? null;
    this.targets.set(r.id, { check: target, inform: informee });
    const needy = s.needsHelp;
    const severity = needy && needy.health < UNWELL ? clip((UNWELL - needy.health) / 0.5) : needy ? 0.2 : 0;
    let unwell = 0;
    let far = 1;
    if (target) {
      unwell = believedUnwell(mind, target.who, this.minute);
      far = clip(range(r, this.nav.nodes[target.node]) / 160);
    }
    const owed = Math.max(0, ...s.nearby.filter((o) => mind.ties[o.id]).map((o) => mind.ties[o.id].gratitude));
    const due = Number(mind.commitments.some((c) => c.state === 'open' && c.due - 60 <= this.minute && this.minute <= c.until));
    const helper = Number(r.health < UNWELL && s.nearby.some((o) => (r.relationships[o.id]?.trust ?? 0) > 0.6));
    return [p.empathy, p.responsibility, p.self_interest, p.community, p.promises, p.reciprocity,
      severity, unwell, far, Number(informee != null), clip(owed), due, helper, mind.guilt, mind.gratitude, mind.satisfaction];
  }

  observe() {
    const rows = super.observe();
    rows.forEach((row, i) => { row.obs.push(...this.socialFeatures(this.residents[i], row.senses)); });
    return rows;
  }

  // ---- decisions ----
  decide(r, key, options) {
    const mind = this.minds[r.id];
    const made = mind.decisions[key];
    if (made && this.minute - made[0] <= 60) return made[1];
    const { option } = choose(mind.profile, options, this.teacherRand);
    mind.decisions[key] = [this.minute, option.name === options[0].name];
    return mind.decisions[key][1];
  }

  // Cooperative teacher (the rules controller in round 8 mode), with the reason that fired.
  socialRuleWithReason(r, row) {
    const s = row.senses;
    const mind = this.minds[r.id];
    const o = row.obs;
    const pick = (action, reason) => ({ action, reason });
    const hour = (this.minute % 1440) / 60;
    if (o[35] > 0.4 && r.fear + 0.38 * (1 - r.traits[5]) + 0.3 * o[24] > 0.48) return pick(ACT.AVOID, 'danger nearby and fear above the threshold');
    if (r.hunger > 0.6) {
      if (s.food && !this.scheduledOpen(s.food.id)) return s.alternative
        ? pick(ACT.EAT_ELSEWHERE, 'usual food destination is outside opening hours')
        : pick(ACT.GO_HOME, 'waiting for a food destination to open');
      return s.food && this.knownClosed(r).has(s.food.id) && s.alternative
        ? pick(ACT.EAT_ELSEWHERE, 'very hungry, and knows the usual café is shut') : pick(ACT.EAT, 'very hungry, even if unwell');
    }
    if (r.health < 0.52) return s.nearby.length ? pick(ACT.SEEK_HELP, 'unwell, with people nearby') : pick(ACT.GO_HOME, 'unwell, nobody nearby: going home');
    const urgent = r.hunger > 0.75 || r.fatigue > 0.85;
    const onShift = hour >= r.shift && hour < r.shift + 8 && r.workDone < 0.93;
    const busy = clip(Math.max(r.hunger, r.fatigue) + (this.planSlot(r) ? 0.2 : 0));
    if (s.needsHelp && !urgent) {
      if (r.action === ACT.HELP && mind.checking == null) return pick(ACT.HELP, 'already helping');
      const friendship = r.relationships[s.needsHelp.id]?.friendship ?? 0;
      const others = s.nearby.some((x) => x !== s.needsHelp && x.action === ACT.HELP && range(x, s.needsHelp) < 4);
      if (this.decide(r, `help:${s.needsHelp.id}`, helpOrWork(clip((UNWELL - s.needsHelp.health) / 0.4 + 0.3), onShift, friendship, others, busy))) {
        return pick(ACT.HELP, `someone nearby is unwell; own moral weights favoured helping${onShift ? ' over work' : ''}`);
      }
    }
    const target = this.targets.get(r.id)?.check;
    if (target && !urgent && !onShift) {
      if (r.action === ACT.HELP && mind.checking === target.who) return pick(CHECK_ON, 'on the way to check on a friend');
      const friendship = r.relationships[target.who]?.friendship ?? 0;
      if (this.decide(r, `check:${target.who}`, helpOrWork(believedUnwell(mind, target.who, this.minute), false, friendship, false, busy))) {
        return pick(CHECK_ON, 'believes a friend is unwell and decided to check on them');
      }
    }
    const informee = this.targets.get(r.id)?.inform;
    if (informee && mind.profile.empathy + mind.profile.community > 0.7 + this.teacherRand() * 0.5) {
      return pick(ACT.INFORM, 'believes someone nearby is about to need news they lack');
    }
    const ruled = this.ruleWithReason(r, row);
    if (ruled.action === ACT.EAT && s.food && !this.scheduledOpen(s.food.id)) return s.alternative
      ? pick(ACT.EAT_ELSEWHERE, 'usual food destination is outside opening hours')
      : pick(ACT.GO_HOME, 'waiting for a food destination to open');
    if (ruled.action === ACT.EAT && s.food && this.knownClosed(r).has(s.food.id) && s.alternative) {
      return pick(ACT.EAT_ELSEWHERE, 'remembers the usual café is shut');
    }
    return ruled;
  }

  approach(r, other) { return range(r, other) < 3 ? this.nav.nearest(r.x, r.z) : this.nav.nearest(other.x, other.z); }

  go(r, action, target) {
    r.action = action;
    r.goal = target;
    r.reached = range(r, this.nav.nodes[target]) <= 1;
    r.indoors = false;
    r.activitySince = this.minute;
  }

  assign(r, action, s) {
    if (r.unavailable) return;
    const mind = this.minds[r.id];
    if (action === CHECK_ON) {
      const target = this.targets.get(r.id)?.check;
      if (!target) return;
      mind.checking = target.who;
      if (r.goal !== target.node || r.action !== ACT.HELP) {
        this.go(r, ACT.HELP, target.node);
        this.count('check on started');
      }
      return;
    }
    if (action !== ACT.CONTINUE) mind.checking = null;
    if (action === ACT.HELP && s.needsHelp) {
      const target = this.approach(r, s.needsHelp);
      if (!(r.action === ACT.HELP && r.goal === target)) this.go(r, ACT.HELP, target);
      return;
    }
    if (action === ACT.INFORM && this.beliefsOn) {
      const other = this.targets.get(r.id)?.inform;
      if (other) {
        const target = this.approach(r, other);
        if (!(r.action === ACT.INFORM && r.goal === target)) this.go(r, ACT.INFORM, target);
      }
      return;
    }
    super.assign(r, action, s);
  }

  // ---- world dynamics ----
  advance(minutes) {
    const before = this.residents.map((r) => r.health);
    const day = Math.floor(this.minute / 1440);
    super.advance(minutes); // ends with this.interact()
    for (const [i, r] of this.residents.entries()) {
      const mind = this.minds[i];
      if (mind.ill) {
        const resting = r.reached && (r.action === ACT.REST || r.action === ACT.GO_HOME);
        if (resting) r.health = clip(before[i] + Math.min(r.health - before[i], ILL_REST * minutes));
        else if (this.minute - mind.lastHelped > 20) r.health = Math.max(0.2, r.health - ILL_DECLINE * minutes);
        if (r.health < 0.25 && !r.unavailable) {
          r.health = 0.8;
          r.hunger = Math.min(r.hunger, 0.3);
          mind.lastHelped = this.minute;
          this.note('clinic', `Resident ${r.id} was taken to the clinic`, 'public service', { resident: r.id });
        }
        if (r.health >= UNWELL) {
          mind.ill = false;
          this.note('recovered', `Resident ${r.id} has recovered`, 'outcome', { resident: r.id });
        }
      }
      for (const [name, rate] of [['guilt', 720], ['gratitude', 1440], ['satisfaction', 360], ['disappointment', 720]]) {
        mind[name] *= Math.exp(-minutes / rate);
      }
    }
    if (Math.floor(this.minute / 1440) > day) this.newDay();
  }

  newDay() {
    for (const r of this.residents) {
      for (const edge of Object.values(r.relationships)) {
        if (this.minute - edge.at > 1440) {
          edge.friendship = clip(edge.friendship - 0.03);
          edge.familiarity = clip(edge.familiarity - 0.01);
        }
      }
      const mind = this.minds[r.id];
      mind.commitments = mind.commitments.filter((c) => (c.state === 'open' || c.state === 'broken') && c.until > this.minute - 1440);
    }
  }

  interact(minutes) {
    if (!this.minds) return super.interact(minutes);
    this.map.rebuild(this.residents.filter((r) => !r.unavailable && !r.indoors));
    for (const r of this.residents) {
      if (r.unavailable) continue;
      const mind = this.minds[r.id];
      if (r.action === ACT.INFORM && !r.indoors) this.callOut(r);
      else if (r.action === ACT.HELP) this.giveHelp(r, minutes);
      else if (r.action === ACT.SOCIALISE && !r.indoors) {
        const other = this.map.near(r, TALK_RANGE).find((o) => o !== r && o.action === ACT.SOCIALISE && o.id > r.id
          && this.map.clear(r, o) && (!this.explicitChoices
            || (this.selected.get(r.id) === o.id && this.selected.get(o.id) === r.id)));
        if (other) this.chat(r, other, minutes);
      }
      if (mind.ill && !r.indoors && (this.planSource !== 'external' || r.action === ACT.SEEK_HELP)) this.askForHelp(r);
    }
    this.keepOrBreakPromises();
  }

  meetBoth(a, b, change) {
    for (const [x, y] of [[a, b], [b, a]]) {
      this.relationship(x, y.id, change);
      this.remember(x, 'met', y.id, y.x, y.z, 0.62);
    }
  }

  callOut(r) {
    const known = this.knownClosed(r);
    for (const other of this.map.near(r, CALL_RANGE)) {
      if (other === r || other.indoors || !canSee(r, other, this.map)) continue;
      if (this.explicitChoices && this.selected.get(r.id) !== other.id) continue;
      const news = [...known].filter((n) => this.knowsClosed(other, n) < KNOWN);
      if (!news.length) continue;
      const heading = eating(other.action) && !other.reached ? other.goal : null;
      const relevant = news.filter((n) => n === heading || n === other.preferredFood);
      if (!this.shareClosure(r, other, true)) continue;
      const told = other.memories.find((m) => m.kind === 'closure report' && m.source === r.id)?.who ?? news[0];
      const useful = relevant.includes(told);
      r.informs++;
      r.usefulInforms += Number(useful);
      this.belief(this.minds[r.id], other.id).knowsClosed[told] = this.minute;
      const name = this.places.get(told)?.name ?? 'the café';
      this.send('warn', r, other, `${name} is shut`, `memory: closure report${useful ? ', changed plans' : ''}`);
      this.note('warning', `${r.id} warned ${other.id} that ${name} is shut`, undefined, { speaker: r.id, listener: other.id, useful });
      this.meetBoth(r, other, 0.04);
      r.action = ACT.CONTINUE;
      r.reached = true;
      return;
    }
  }

  giveHelp(r, minutes) {
    const mind = this.minds[r.id];
    let other = null;
    if (mind.checking != null) {
      const target = this.residents[mind.checking];
      const atHome = target.indoors && target.goal === target.home && range(r, this.nav.nodes[target.home]) <= 2;
      if (atHome || (range(r, target) <= TALK_RANGE && this.map.clear(r, target))) other = target;
      else if (r.reached) {
        if (range(r, target) > SEE_RANGE) {
          this.belief(mind, target.id).unwell = 0;
          this.count('check on: not found');
        }
        mind.checking = null;
        r.action = ACT.CONTINUE;
        return;
      }
    } else if (!this.explicitChoices) {
      other = this.map.near(r, TALK_RANGE).find((o) => o !== r && this.map.clear(r, o)
        && (o.health < UNWELL || (o.action === ACT.SEEK_HELP && o.health < 0.91))) ?? null;
    }
    if (!other) return;
    const om = this.minds[other.id];
    if (other.health >= UNWELL && !om.ill) {
      if (mind.checking != null) {
        this.note('visit', `${r.id} checked on ${other.id}, who is fine`, undefined, { helper: r.id, recipient: other.id });
        this.belief(mind, other.id).unwell = 0;
        mind.checking = null;
        this.company(r, other, minutes);
      }
      return;
    }
    const given = Math.min(0.95 - other.health, minutes * HELP_RATE);
    if (given <= 0) return;
    const first = om.lastHelped < this.minute - 30;
    other.health += given;
    om.lastHelped = this.minute;
    this.tie(mind, other.id).iHelped += given;
    const t = this.tie(om, r.id);
    t.helpedMe += given;
    t.gratitude = clip(t.gratitude + given * 1.5);
    om.gratitude = clip(om.gratitude + given);
    mind.satisfaction = clip(mind.satisfaction + given * mind.profile.empathy);
    this.company(r, other, minutes);
    if (first) {
      const how = mind.checking != null && other.indoors ? 'visited at home' : 'helped';
      this.rememberEpisode(other, `Resident ${r.id} helped me`, { about: r.id, outcome: 'helped' });
      this.send('offer help', r, other, 'are you all right?', 'health, gratitude');
      this.note('help', `${r.id} ${how} ${other.id}`, undefined, { helper: r.id, recipient: other.id, byBelief: mind.checking != null });
      t.shared++;
      this.tie(mind, other.id).shared++;
      for (const w of this.map.near(r, SEE_RANGE)) {
        if (w !== r && w !== other && canSee(w, r, this.map)) {
          const wt = this.tie(this.minds[w.id], r.id);
          wt.respect = clip(wt.respect + 0.05);
        }
      }
    }
    if (other.health >= UNWELL) {
      this.send('thank', other, r, 'thanks for helping', 'gratitude, reliability');
      t.reliability = clip(t.reliability + 0.05);
      mind.checking = null;
    }
  }

  company(a, b, minutes) {
    for (const [x, y] of [[a, b], [b, a]]) {
      x.loneliness = Math.max(0, x.loneliness - minutes * 0.01);
      this.relationship(x, y.id, Math.min(0.08, minutes * 0.009));
    }
  }

  askForHelp(r) {
    const mind = this.minds[r.id];
    for (const other of this.map.near(r, SEE_RANGE)) {
      if (other === r || other.indoors || !canSee(other, r, this.map)) continue;
      if (this.explicitChoices && this.selected.get(r.id) !== other.id) continue;
      const edge = r.relationships[other.id];
      if (!edge || (edge.trust < 0.6 && edge.friendship < 0.2)) continue;
      const last = mind.messages.find((m) => m.kind === 'ask help' && m.sender === r.id);
      if (last && this.minute - last.minute < (last.receiver !== other.id ? 30 : 120)) continue;
      if (this.beliefsOn) Object.assign(this.belief(this.minds[other.id], r.id), { unwell: 1, unwellAt: this.minute, unwellSource: null });
      this.send('ask help', r, other, "I'm not feeling well", 'belief: unwell');
    }
  }

  chat(r, other, minutes) {
    for (const [a, b] of [[r, other], [other, r]]) {
      const slot = this.planSlot(a);
      if (slot && slot.with === b.id && !a.metSlots.has(slot.start)) { a.metSlots.add(slot.start); a.meetups++; }
    }
    for (const p of [r, other]) p.loneliness = Math.max(0, p.loneliness - minutes * 0.026);
    for (const [a, b] of [[r, other], [other, r]]) {
      this.relationship(a, b.id, Math.min(0.08, minutes * 0.009));
      this.remember(a, 'met', b.id, b.x, b.z, 0.62);
      a.trust = clip(a.trust + minutes * 0.001);
    }
    if (this.planSource === 'external') return;
    for (const [a, b] of [[r, other], [other, r]]) {
      this.shareWarning(a, b);
      if (this.shareClosure(a, b)) {
        const told = b.memories.find((m) => m.kind === 'closure report' && m.source === a.id)?.who;
        if (told != null) {
          if (this.beliefsOn) this.belief(this.minds[a.id], b.id).knowsClosed[told] = this.minute;
          this.send('share', a, b, 'a café is shut', 'memory: closure report');
        }
      }
      this.gossip(a, b);
      this.apologise(a, b);
    }
  }

  gossip(speaker, listener) {
    const sm = this.minds[speaker.id];
    const lm = this.minds[listener.id];
    const trust = listener.relationships[speaker.id]?.trust ?? 0.5;
    for (const [key, tie] of Object.entries(sm.ties)) {
      const third = Number(key);
      if (third === speaker.id || third === listener.id || !(third in listener.relationships)) continue;
      const lt = this.tie(lm, third);
      lt.respect = clip(lt.respect + 0.1 * trust * (tie.respect - lt.respect));
    }
    if (!this.beliefsOn) return;
    for (const [key, b] of Object.entries(sm.beliefs)) {
      const third = Number(key);
      if (third === speaker.id || third === listener.id || !(third in listener.relationships)) continue;
      const u = believedUnwell(sm, third, this.minute);
      if (u > 0.3 && believedUnwell(lm, third, this.minute) < u * trust) {
        Object.assign(this.belief(lm, third), { unwell: u * trust, unwellAt: b.unwellAt, unwellSource: speaker.id, x: b.x, z: b.z, seenAt: b.seenAt, wentHome: b.wentHome });
        this.send('share', speaker, listener, `${third} is unwell`, 'belief: unwell');
        this.count('unwell news passed on');
      }
    }
  }

  apologise(a, b) {
    const am = this.minds[a.id];
    const broken = am.commitments.find((c) => c.state === 'broken' && c.to === b.id);
    if (!broken) return;
    if (am.profile.honesty + am.profile.promises > 0.8 + this.moralRand() * 0.6) {
      const t = this.tie(this.minds[b.id], a.id);
      t.apologies++;
      t.reliability = clip(t.reliability + 0.04);
      const edge = b.relationships[a.id];
      if (edge) edge.conflict = clip(edge.conflict - 0.1);
      am.guilt *= 0.5;
      this.send('apologise', a, b, 'sorry I missed our meeting', 'reliability, conflict');
    }
    broken.state = 'settled';
  }

  keepOrBreakPromises() {
    for (const r of this.residents) {
      const mind = this.minds[r.id];
      for (const c of mind.commitments) {
        if (c.kind !== 'meet' || c.state !== 'open') continue;
        const partner = this.residents[c.to];
        if (c.due <= this.minute && this.minute <= c.until) {
          if (c.place != null && range(r, this.nav.nodes[c.place]) <= CALL_RANGE) c.attended = true;
          if (range(r, partner) <= CALL_RANGE && !r.indoors && !partner.indoors) {
            c.state = 'kept';
            const t = this.tie(this.minds[partner.id], r.id);
            t.promisesKept++;
            t.shared++;
            t.reliability = clip(t.reliability + 0.05);
            mind.satisfaction = clip(mind.satisfaction + 0.1 * mind.profile.promises);
            this.rememberEpisode(partner, `Resident ${r.id} kept a promise to me`, { about: r.id, outcome: 'kept promise' });
            this.count('promises kept');
          } else if (this.planSource !== 'external' && this.minute - c.due < 4 && (r.fatigue > 0.55 || r.hunger > 0.55)) {
            const { option } = choose(mind.profile, keepPromise(r.fatigue, r.hunger, r.relationships[partner.id]?.friendship ?? 0, true), this.moralRand);
            if (option.name === 'cancel') {
              c.state = 'cancelled';
              mind.guilt = clip(mind.guilt + appraise(mind.profile, option).guilt);
              this.note('promise', `${r.id} cancelled a meeting with ${partner.id}`, undefined, { resident: r.id, partner: partner.id });
            }
          }
        } else if (this.minute > c.until) this.breakPromise(r, partner, c);
      }
      for (const c of mind.commitments) if (c.state === 'cancelled' && this.minute > c.until) this.breakPromise(r, this.residents[c.to], c);
    }
  }

  breakPromise(r, partner, c) {
    const mind = this.minds[r.id];
    const pm = this.minds[partner.id];
    c.state = 'broken';
    const t = this.tie(pm, r.id);
    t.promisesBroken++;
    t.reliability = clip(t.reliability - 0.1);
    if (pm.commitments.some((pc) => pc.to === r.id && pc.due === c.due && pc.attended)) pm.disappointment = clip(pm.disappointment + 0.2);
    mind.guilt = clip(mind.guilt + 0.15 * mind.profile.promises);
    this.rememberEpisode(partner, `Resident ${r.id} missed our meeting`, { about: r.id, outcome: 'broke promise' });
    this.count('promises broken');
  }

  // Reputation as others see it: mean respect from residents who hold an opinion. Measured from
  // their ties, never visible to the residents themselves.
  reputation(id) {
    const views = this.minds.filter((m, i) => i !== id && m.ties[id]).map((m) => m.ties[id].respect);
    return views.length ? views.reduce((a, b) => a + b, 0) / views.length : null;
  }
}
