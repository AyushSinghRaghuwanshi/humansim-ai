import { OBSERVATIONS } from '../npc/society.js';
import { believedUnwell } from '../npc/social.js';
import { ACTIONS8 as ACTIONS, OBSERVATIONS8 } from '../npc/community.js';
import { TEMPERATURE, VALUES, helpOrWork, utility } from '../npc/morality.js';
import { SWEEPS, SWEEP_VALUES } from '../npc/residentPolicy.js';

// The AI inspector (section 26 of the brief). Four tabs, cycled with U (or clicked while paused):
//   Resident  who they are, their needs, emotions, plan, memories, and what they perceive
//   Mind      moral preferences, feelings, beliefs about others, commitments, messages, reputation
//   Decision  the controller's actual output: probabilities, latency, measured counterfactuals
//   Ties      relationship graph and list
//   Town      event timeline, police dispatch and models in use
//   Family    household, partner, children, crushes, secrets and the town's family news
// Every section says what produced it: learned (PPO), rules, procedural or LLM.

const percent = (value) => `${Math.round(value * 100)}%`;
const title = (name) => name[0].toUpperCase() + name.slice(1);
const hour = (value) => `${String(Math.floor(value)).padStart(2, '0')}:${String(Math.floor((value % 1) * 60)).padStart(2, '0')}`;
const clock = (minute) => hour((minute % 1440) / 60);
const bar = (value, width = 10) => '█'.repeat(Math.round(value * width)).padEnd(width, '·');
export const TABS = ['Resident', 'Mind', 'Decision', 'Ties', 'Town', 'Family'];

export class ResidentInspector {
  constructor(director) {
    this.director = director;
    this.police = null;
    this.panel = document.getElementById('resident-inspector');
    this.summary = this.panel.querySelector('h2');
    this.content = this.panel.querySelector('.resident-scroll');
    this.details = this.content.querySelector('pre');
    this.policySummary = this.content.querySelector('.resident-policy-summary');
    this.selectedAction = this.policySummary.querySelector('.resident-selected-action');
    this.modelLabel = this.policySummary.querySelector('.resident-model-label');
    this.actionContext = this.policySummary.querySelector('.resident-action-context');
    this.probabilityList = this.policySummary.querySelector('.resident-probabilities');
    this.graph = this.panel.querySelector('.relationship-graph');
    this.tabButtons = [...this.panel.querySelectorAll('[data-tab]')];
    for (const button of this.tabButtons) button.addEventListener('click', () => this.setTab(TABS.indexOf(button.dataset.tab)));
    this.tab = 0;
    this.index = 0;
    this.open = false;
    this.following = false;
    this.elapsed = 0;
  }

  get person() {
    return this.director.people[this.index];
  }

  toggle() {
    this.open = !this.open;
    if (!this.open) this.following = false;
    this.panel.classList.toggle('hidden', !this.open);
    this.update(1);
  }

  setTab(tab) {
    this.tab = (tab + TABS.length) % TABS.length;
    this.content.scrollTop = 0;
    for (const button of this.tabButtons) button.classList.toggle('active', button.dataset.tab === TABS[this.tab]);
    this.update(1);
  }

  nextTab() {
    if (this.open) this.setTab(this.tab + 1);
  }

  select(offset) {
    const count = this.director.people.length;
    if (this.open && count) {
      this.index = (this.index + offset + count) % count;
      this.content.scrollTop = 0;
      this.update(1);
    }
  }

  follow() {
    if (this.open && this.person) {
      this.following = !this.following;
      this.update(1);
    }
  }

  showDecision(resident, decision, milliseconds, all) {
    this.policySummary.hidden = !decision;
    if (!decision) return;
    this.selectedAction.textContent = `Chose ${ACTIONS[decision.action]}${decision.target ? ` · ${decision.target}` : ''}`;
    this.modelLabel.textContent = decision.probs ? `Learned · ${this.director.policyLabel ?? 'PPO'}` : 'Rule-based';
    this.actionContext.textContent = `Executing ${ACTIONS[resident.action]} · ${decision.nearby} nearby${
      decision.probs ? ` · ${milliseconds.toFixed(3)} ms per batch` : ` · ${decision.reason ?? ''}`}`;
    const order = (decision.probs ?? []).map((value, action) => ({ value, action }))
      .filter(({ action }) => !decision.available || decision.available[action])
      .sort((a, b) => b.value - a.value);
    this.probabilityList.replaceChildren(...order.slice(0, all ? order.length : 3).map(({ value, action }) => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      const meter = document.createElement('progress');
      const label = document.createElement('strong');
      name.textContent = ACTIONS[action];
      meter.setAttribute('aria-label', `${ACTIONS[action]} probability`);
      meter.max = 1;
      meter.value = value;
      label.textContent = percent(value);
      row.append(name, meter, label);
      return row;
    }));
  }

  update(seconds) {
    if (!this.open) return;
    this.elapsed += seconds;
    if (this.elapsed < 0.35) return;
    this.elapsed = 0;
    const person = this.person;
    this.graph.hidden = this.tab !== 3 || !person;
    if (!person) {
      this.summary.textContent = 'Residents';
      this.policySummary.hidden = true;
      this.details.textContent = 'Increase the pedestrian population in Settings to inspect a resident.';
      return;
    }
    const r = person.resident;
    const decision = person.residentEnabled ? r.decision : null;
    this.showDecision(r, this.tab === 0 || this.tab === 2 ? decision : null, this.director.lastInferenceMs, this.tab === 2);
    const lines = [this.residentTab, this.mindTab, this.decisionTab, this.tiesTab, this.townTab, this.familyTab][this.tab].call(this, person, r, decision);
    if (this.tab === 3) this.drawGraph(r);
    this.summary.textContent = `${person.name} · ${TABS[this.tab]}`;
    const scroll = this.content.scrollTop;
    this.details.textContent = lines.join('\n');
    this.content.scrollTop = scroll;
  }

  name(id) {
    return id === 'player' ? 'Player' : this.director.people[id]?.name ?? `Resident ${Number(id) + 1}`;
  }

  place(id) {
    return this.director.world.places.get(id)?.name ?? 'Street';
  }

  residentTab(person, r) {
    const { world, modelStatus } = this.director;
    const now = world.minute % 1440 / 60;
    const traits = r.traits.map((value, i) => `${OBSERVATIONS[i].padEnd(18)} ${bar(value)} ${percent(value)}`);
    const needs = OBSERVATIONS.slice(8, 12).map((key) => `${key.padEnd(18)} ${bar(r[key])} ${percent(r[key])}`);
    const emotions = OBSERVATIONS.slice(12, 20).map((key) => `${key.padEnd(18)} ${bar(r[key])} ${percent(r[key])}`);
    const slot = r.plan?.find((s) => s.start <= now && now < s.end);
    const lines = [
      `Resident ${r.id + 1}/${this.director.people.length} · Age ${r.age} · ${r.occupation}`,
      `${this.following ? 'Following (V)' : 'Player camera'} · ${person.residentEnabled ? r.controller : 'Original scripted controller'} · ${modelStatus}`,
      '',
      `Activity        ${title(person.doing)}`,
      `Immediate goal  ${ACTIONS[r.action]} at ${this.place(r.goal)}`,
      `Plan now        ${slot ? `${title(slot.activity)}${slot.with != null ? ` with ${this.name(slot.with)}` : ''}${slot.note ? ` · ${slot.note}` : ''}` : 'nothing planned'}`,
      `Today           work ${percent(r.workDone)} done · meals ${r.meals ?? 0} · meetups ${r.meetups ?? 0}/${r.meetupsPlanned ?? 0}`,
      `Home ${this.place(r.home)} · work ${this.place(r.work)} · shift ${hour(r.shift)}–${hour(r.shift + 8)} · bedtime ${hour(r.sleep)}`,
      '', 'Needs  [simulated]', ...needs, '', 'Emotions  [simulated appraisal, inputs to the policy]', ...emotions,
      '', 'Personality  [fixed per resident]', ...traits,
    ];
    if (r.plan?.length) {
      const adherence = r.plannedMinutes ? ` · followed ${percent(r.planMinutes / r.plannedMinutes)}` : '';
      lines.push('', `Longer-term: today's plan  [${r.planBy ?? 'procedural planner'}]${adherence}`);
      for (const s of r.plan) {
        const marker = s.start <= now && now < s.end ? '▶ ' : '   ';
        lines.push(`${marker}${hour(s.start)}–${hour(s.end)} ${title(s.activity)}${s.with != null ? ` with ${this.name(s.with)}` : ''}${s.note ? ` · ${s.note}` : ''}`);
      }
    }
    const events = this.director.events.timeline.filter((e) => e.x != null && Math.hypot(e.x - r.x, e.z - r.z) < 40 && world.minute - e.minute < 240);
    const heard = r.memories.filter((m) => m.kind === 'gathering');
    lines.push('', 'Perceived events');
    for (const e of events.slice(0, 4)) lines.push(`${clock(e.minute)} · ${e.text} (${Math.round(Math.hypot(e.x - r.x, e.z - r.z))} m away)`);
    for (const m of heard.slice(0, 2)) lines.push(`${clock(m.at)} · knows about a gathering at ${this.place(m.who)} · ${m.source != null ? `told by ${this.name(m.source)}` : 'first-hand'}`);
    if (!events.length && !heard.length) lines.push('Nothing nearby.');
    lines.push('', 'Communication context');
    const talk = r.memories.filter((m) => m.kind === 'met' || m.source != null).slice(0, 5);
    for (const m of talk) {
      const what = m.kind === 'met' ? `talked with ${this.name(m.who)}` : m.kind === 'closure report' ? `heard ${this.place(m.who)} is shut`
        : m.kind === 'gathering' ? `heard about a gathering at ${this.place(m.who)}` : `${m.kind} from ${this.name(m.source)}`;
      lines.push(`${clock(m.at)} · ${what}${m.source != null && m.kind !== 'met' ? ` (from ${this.name(m.source)})` : ''}`);
    }
    if (!talk.length) lines.push('No conversations yet.');
    lines.push('', 'Relevant memories');
    for (const memory of r.memories.slice(0, 6)) {
      const confidence = percent(world.memoryWeight(memory) ?? memory.importance);
      if (memory.kind === 'closed' || memory.kind === 'closure report') {
        lines.push(`${clock(memory.at)} · ${this.place(memory.who)} is shut · ${memory.kind === 'closed' ? 'seen first-hand' : `told by ${this.name(memory.source)}`} · confidence ${confidence}`);
        continue;
      }
      const what = memory.kind === 'visited' || memory.kind === 'gathering' ? this.place(memory.who)
        : (memory.kind === 'warning' || memory.kind === 'danger' ? String(memory.who).split(':')[0] : this.name(memory.who));
      lines.push(`${clock(memory.at)} · ${title(memory.kind)} · ${what} · weight ${confidence}`);
    }
    if (!r.memories.length) lines.push('No memories recorded yet.');
    lines.push('', 'Activity history');
    for (const change of (r.timeline ?? []).slice(0, 6)) lines.push(`${clock(change.at)} · ${ACTIONS[change.action]} · ${this.place(change.goal)} · ${change.controller}`);
    return lines;
  }

  mindTab(person, r) {
    const world = this.director.world;
    const mind = world.minds?.[r.id];
    if (!mind) return ['No mind state for this resident.'];
    const lines = [`Ambition        ${title(mind.ambition)}  [derived from personality and moral weights]`];
    const rep = world.reputation(r.id);
    lines.push(`Reputation      ${rep == null ? 'nobody has an opinion yet' : `${percent(rep)} mean respect from ${world.minds.filter((m, i) => i !== r.id && m.ties[r.id]).length} residents`}  [others' views; spreads only by conversation]`);
    lines.push('', 'Moral preferences  [fixed per resident; weights in a softmax choice, not rules]');
    for (const v of VALUES) lines.push(`${v.replace('_', ' ').padEnd(18)} ${bar(mind.profile[v])} ${percent(mind.profile[v])}`);
    lines.push('', 'Counterfactual  [moral model only, if someone nearby fell badly ill right now]');
    for (const [label, friendship] of [['a stranger', 0], ['a close friend', 0.7]]) {
      const options = helpOrWork(0.8, false, friendship, false, 0.2);
      const scores = options.map((o) => Math.exp(utility(mind.profile, o) / TEMPERATURE));
      lines.push(`${`P(help ${label})`.padEnd(24)} ${percent(scores[0] / (scores[0] + scores[1]))}`);
    }
    lines.push('', 'Feelings after choices  [simple appraisal, decays over hours; no claim of experience]');
    for (const k of ['guilt', 'gratitude', 'satisfaction', 'disappointment']) lines.push(`${k.padEnd(18)} ${bar(mind[k])} ${percent(mind[k])}`);
    lines.push('', 'Intentions');
    if (mind.checking != null) lines.push(`Checking on ${this.name(mind.checking)}`);
    if (mind.item) lines.push(`Returning ${this.name(mind.item.owner)}'s ${mind.item.kind}`);
    if (mind.ill) lines.push('Unwell: needs rest or help');
    const open = mind.commitments.filter((c) => c.state === 'open');
    for (const c of open.slice(0, 5)) lines.push(`Promise: ${c.kind} ${this.name(c.to)} ${clock(c.due)}–${clock(c.until)}`);
    if (lines[lines.length - 1] === 'Intentions') lines.push('Nothing beyond the current activity.');
    lines.push('', 'Beliefs about others  [formed only from what they saw or were told]');
    const beliefs = Object.entries(mind.beliefs).sort((a, b) => b[1].seenAt - a[1].seenAt).slice(0, 6);
    for (const [id, b] of beliefs) {
      const unwell = believedUnwell(mind, id, world.minute);
      lines.push(`${this.name(id).padEnd(18)} ${unwell > 0.05 ? `thinks unwell ${percent(unwell)}${b.unwellSource != null ? ` (told by ${this.name(b.unwellSource)})` : ''}` : 'no concern'}`
        + `${b.seenAt > -1e8 ? ` · last seen ${clock(b.seenAt)}` : ''}${Object.keys(b.knowsClosed ?? {}).length ? ' · knows about a closure' : ''}`);
    }
    if (!beliefs.length) lines.push('None yet.');
    lines.push('', 'Messages  [structured: warn, ask help, invite, thank, apologise, share]');
    for (const m of mind.messages.slice(0, 8)) {
      const out = m.sender === r.id;
      lines.push(`${clock(m.minute)} ${out ? '→' : '←'} ${this.name(out ? m.receiver : m.sender)} · ${m.kind} · ${m.about}${m.effect ? ` → ${m.effect}` : ''}`);
    }
    if (!mind.messages.length) lines.push('None yet.');
    lines.push('', 'Recent episodes');
    for (const e of mind.history.slice(0, 6)) lines.push(`${clock(e.minute)} · ${e.text}`);
    if (!mind.history.length) lines.push('None yet.');
    return lines;
  }

  decisionTab(person, r, decision) {
    const { policy } = this.director;
    if (!decision) return ['This resident is not under the resident controller right now (gameplay reaction or original script).'];
    const lines = [];
    if (!decision.probs) {
      lines.push('Controller  Cooperative rules (hand-written, round 8)', '', `Rule that fired: ${decision.reason ?? 'n/a'}`, '',
        'For a rule-based resident the fired rule is the complete explanation.',
        'Round 8 rules are the cooperative teacher: moral weights decide help and checking on friends.',
        'Switch the controller to Shared PPO (pause menu) to see the network\'s probabilities and counterfactuals.');
      return lines;
    }
    lines.push(`Controller  ${this.director.policyLabel ?? 'Shared PPO'} · ${this.director.policyAlgorithm ?? ''}`,
      `Network     ${policy.inputs} inputs → ${policy.layers.map((l) => l.bias.length).join(' → ')} · ${policy.steps.toLocaleString()} decisions trained`,
      `Latency     ${this.director.lastInferenceMs.toFixed(3)} ms for the whole town's batch`,
      'Value       not available: only the actor is exported; the critic stays in training',
      '', 'Explanation  [measured on the network, everything else held fixed; not a narrative]');
    if (r.lastNeedsReward != null) {
      lines.push(`Individual needs reward  ${r.lastNeedsReward.toFixed(4)} (last world update)`);
    }
    const result = policy.explain(decision.obs, decision.available);
    const chosen = ACTIONS[decision.action];
    for (const { label, probabilities } of result.ablations) {
      const change = (probabilities[decision.action] - result.before[decision.action]) * 100;
      const note = Math.abs(change) < 1 ? '  (no measurable effect)' : '';
      lines.push(`${label.padEnd(15)} set to neutral (0.5) → P(${chosen}) ${change >= 0 ? '+' : ''}${change.toFixed(1)} pp${note}`);
    }
    lines.push('', `Sensitivity  [P(action) as one input goes ${SWEEP_VALUES.join(' / ')}]`);
    for (const { feature, action } of SWEEPS) {
      const actionIndex = ACTIONS.indexOf(action);
      if (decision.available && !decision.available[actionIndex]) continue;
      const values = policy.sweep(decision.obs, feature, action, decision.available);
      if (values) lines.push(`${feature.padEnd(11)} → P(${action.padEnd(9)}) ${values.map((v) => percent(v).padStart(4)).join(' ')}   (now ${percent(decision.obs[OBSERVATIONS8.indexOf(feature)])})`);
    }
    lines.push('', 'Policy observation', ...decision.obs.map((value, i) => `${OBSERVATIONS8[i].padEnd(38)} ${value.toFixed(2)}`));
    return lines;
  }

  tiesTab(person, r) {
    const ties = Object.entries(r.relationships).sort((a, b) => b[1].friendship - a[1].friendship);
    const lines = ['Relationship graph above: line width = friendship, colour = trust (red low, green high), dashed = conflict.', ''];
    for (const [id, edge] of ties) {
      lines.push(`${this.name(id).padEnd(18)} friendship ${percent(edge.friendship).padStart(4)} · trust ${percent(edge.trust).padStart(4)} · conflict ${percent(edge.conflict).padStart(4)} · met ${edge.encounters}×`);
      const t = this.director.world.minds?.[r.id]?.ties[id];
      if (t) lines.push(`${''.padEnd(18)} respect ${percent(t.respect)} · gratitude ${percent(t.gratitude)} · reliability ${percent(t.reliability)} · helped me ${t.helpedMe}× · I helped ${t.iHelped}×`);
    }
    if (!ties.length) lines.push('No encounters recorded yet.');
    return lines;
  }

  townTab() {
    const { events, world } = this.director;
    const lines = [`Town time ${clock(world.minute)} · ${events.raining ? 'raining' : 'dry'} · cafés shut now: ${world.closed.size}`];
    if (this.police) {
      const s = this.police.stats;
      lines.push(`Police dispatch  ${this.police.strategy} · ${s.dispatched} sent · ${s.arrived} arrived${s.arrived ? ` · mean walk ${Math.round(s.responseSeconds / s.arrived)} s` : ''}`);
    }
    lines.push('', 'Event timeline  [press Esc for the scenario buttons]');
    for (const e of events.timeline.slice(0, 20)) {
      lines.push(`${clock(e.minute)} ${e.text}`, `      ${e.label}`);
      if (e.outcome) lines.push(`      → ${e.outcome}`);
      if (e.police) lines.push(`      → ${e.police}`);
    }
    if (!events.timeline.length) lines.push('Nothing has happened yet. Events start about 40 town-minutes in.');
    return lines;
  }

  familyTab(person, r) {
    const family = this.director.family;
    if (!family) return ['Family life is off.'];
    const f = family.describe(r.id);
    const lines = [`${f.name} · ${r.age} · ${f.gender === 'f' ? 'woman' : 'man'} · ${f.orientation}`];
    lines.push(`Status          ${f.status}${f.partner != null ? ` with ${this.name(f.partner)}` : ''}${f.expecting ? ' · expecting a baby' : ''}`);
    if (f.satisfaction != null) lines.push(`Happy together  ${bar(f.satisfaction)} ${percent(f.satisfaction)}  [drifts towards how well suited they are, less conflict and stress]`);
    if (f.household) {
      const h = f.household;
      const who = [...h.members.map((m) => this.name(m)), ...h.kids.map((k) => `${k.first} (${k.age === 0 ? 'baby' : `${k.age}`})`)];
      lines.push(`Home            ${this.place(r.home)}${h.flatmates ? ' (flat share)' : ''}${who.length ? ` with ${who.join(', ')}` : ', lives alone'}`);
    }
    if (f.kids.length) lines.push(`Children        ${f.kids.map((k) => `${k.first} ${k.surname}, ${k.age === 0 ? 'baby' : k.age}`).join(' · ')}`);
    if (f.exes.length) lines.push(`Exes            ${f.exes.map((id) => this.name(id)).join(', ')}`);
    lines.push('', 'Fancies  [grows on attractive friends; attraction = chemistry, age fit, similar temperament]');
    for (const c of f.crushes) lines.push(`${this.name(c.id).padEnd(18)} ${bar(c.level)} ${percent(c.level)}`);
    if (!f.crushes.length) lines.push('Nobody in particular.');
    lines.push('', 'Secrets  [only you can see these; residents learn them by seeing or being told]');
    if (f.affair) lines.push(f.affair.cheat === r.id ? `Seeing ${this.name(f.affair.lover)} behind ${this.name(f.affair.partner)}'s back` : `Seeing ${this.name(f.affair.cheat)}, who is with ${this.name(f.affair.partner)}`);
    for (const a of f.knowsSecret) lines.push(`Saw ${this.name(a.cheat)} with ${this.name(a.lover)}; hasn't told ${this.name(a.partner)} yet`);
    if (!f.affair && !f.knowsSecret.length) lines.push('None.');
    lines.push('', 'Conversations  [templates or local LLM; the model picks the topic from facts the speaker knows]');
    const talks = this.director.conversations?.recentFor(r.id) ?? [];
    for (const c of talks.slice(0, 3)) {
      const other = c.a === r.id ? c.b : c.a;
      lines.push(`${clock(c.minute)} with ${this.name(other)} · ${c.tone} · ${c.by}`);
      for (const l of c.lines) lines.push(`   ${l.speaker === 'A' ? c.ctx.A.first : c.ctx.B.first}: ${l.text}`);
    }
    if (!talks.length) lines.push('None overheard yet.');
    lines.push('', 'Family news in town');
    for (const e of family.timeline.filter((x) => !x.secret).slice(0, 12)) lines.push(`${clock(e.minute)} ${e.text}`);
    if (!family.timeline.some((x) => !x.secret)) lines.push('Nothing yet. Couples move in, marry, have babies and split up over days of town time (T speeds time up).');
    return lines;
  }

  drawGraph(r) {
    const canvas = this.graph;
    const ctx = canvas.getContext('2d');
    const { width: w, height: h } = canvas;
    ctx.clearRect(0, 0, w, h);
    const ties = Object.entries(r.relationships).sort((a, b) => b[1].friendship - a[1].friendship).slice(0, 10);
    const cx = w / 2, cy = h / 2, radius = Math.min(w, h) / 2 - 26;
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ties.forEach(([id, edge], i) => {
      const angle = (i / Math.max(1, ties.length)) * Math.PI * 2 - Math.PI / 2;
      const x = cx + Math.cos(angle) * radius, y = cy + Math.sin(angle) * radius;
      ctx.strokeStyle = `hsl(${Math.round(edge.trust * 120)}, 70%, 55%)`;
      ctx.lineWidth = 1 + edge.friendship * 6;
      ctx.setLineDash(edge.conflict > 0.2 ? [5, 4] : []);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x, y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#e8eef5';
      ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
      ctx.fillText(this.name(id).split(' ')[0], x, y + (y < cy ? -9 : 16));
    });
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8eef5';
    ctx.fillText(this.name(r.id).split(' ')[0], cx, cy + 22);
    if (!ties.length) ctx.fillText('No relationships yet', cx, cy - 18);
  }
}
