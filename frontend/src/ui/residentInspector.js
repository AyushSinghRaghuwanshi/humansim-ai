import { ACTIONS, ACT, OBSERVATIONS } from '../npc/society.js';

const percent = (value) => `${Math.round(value * 100)}%`;
const title = (name) => name[0].toUpperCase() + name.slice(1);

export class ResidentInspector {
  constructor(director) {
    this.director = director;
    this.panel = document.getElementById('resident-inspector');
    this.summary = this.panel.querySelector('h2');
    this.content = this.panel.querySelector('.resident-scroll');
    this.details = this.content.querySelector('pre');
    this.policySummary = this.content.querySelector('.resident-policy-summary');
    this.selectedAction = this.policySummary.querySelector('.resident-selected-action');
    this.modelLabel = this.policySummary.querySelector('.resident-model-label');
    this.actionContext = this.policySummary.querySelector('.resident-action-context');
    this.probabilityList = this.policySummary.querySelector('.resident-probabilities');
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

  showDecision(resident, decision, milliseconds) {
    this.policySummary.hidden = !decision;
    if (!decision) return [];
    this.selectedAction.textContent = `Chose ${ACTIONS[decision.action]}`;
    this.modelLabel.textContent = resident.controller;
    this.actionContext.textContent = `Executing ${ACTIONS[resident.action]} · ${decision.nearby} nearby${
      decision.probs ? ` · ${milliseconds.toFixed(3)} ms batch` : ''}`;
    const order = (decision.probs ?? []).map((value, action) => ({ value, action }))
      .sort((a, b) => b.value - a.value);
    this.probabilityList.replaceChildren(...order.slice(0, 3).map(({ value, action }) => {
      const row = document.createElement('li');
      const name = document.createElement('span');
      const bar = document.createElement('progress');
      const label = document.createElement('strong');
      name.textContent = ACTIONS[action];
      bar.setAttribute('aria-label', `${ACTIONS[action]} probability`);
      bar.max = 1;
      bar.value = value;
      label.textContent = percent(value);
      row.append(name, bar, label);
      return row;
    }));
    return order.slice(3);
  }

  update(seconds) {
    if (!this.open) return;
    this.elapsed += seconds;
    if (this.elapsed < 0.35) return;
    this.elapsed = 0;
    const person = this.person;
    if (!person) {
      this.summary.textContent = 'Residents';
      this.policySummary.hidden = true;
      this.details.textContent = 'Increase the pedestrian population in Settings to inspect a resident.';
      return;
    }
    const r = person.resident;
    const { world, policy, modelStatus, lastInferenceMs } = this.director;
    const name = (id) => id === 'player' ? 'Player' : this.director.people[id]?.name ?? `Resident ${id}`;
    const place = (id) => world.places.get(id)?.name ?? 'Street';
    const traits = r.traits.map((value, i) => `${OBSERVATIONS[i]} ${percent(value)}`).join(' · ');
    const needs = OBSERVATIONS.slice(8, 12).map((key) => `${key} ${percent(r[key])}`).join(' · ');
    const emotions = OBSERVATIONS.slice(12, 20).map((key) => `${key} ${percent(r[key])}`).join(' · ');
    const hour = (value) => `${String(Math.floor(value)).padStart(2, '0')}:${String(Math.floor((value % 1) * 60)).padStart(2, '0')}`;
    const decision = person.residentEnabled ? r.decision : null;
    const remainingActions = this.showDecision(r, decision, lastInferenceMs);
    const lines = [
      `Resident ${r.id + 1}/${this.director.people.length} · Age ${r.age} · ${r.occupation}`,
      `${this.following ? 'Following' : 'Player camera'} · ${person.residentEnabled ? r.controller : 'Original scripted controller'} · ${modelStatus}`,
      '',
      `Activity  ${title(person.doing)}`, `Goal  ${place(r.goal)}`, `Home  ${place(r.home)}`, `Work  ${place(r.work)}`,
      `Shift  ${hour(r.shift)}–${hour(r.shift + 8)} · bedtime ${hour(r.sleep)}`,
      '', 'Needs', needs, '', 'Emotions', emotions, '', 'Personality', traits,
    ];
    const relationships = Object.entries(r.relationships).sort((a, b) => b[1].at - a[1].at).slice(0, 5);
    lines.push('', 'Relationships', ...relationships.map(([id, edge]) =>
      `${name(id)} · trust ${percent(edge.trust)} · friendship ${percent(edge.friendship)} · conflict ${percent(edge.conflict)}`));
    if (!relationships.length) lines.push('No encounters recorded yet.');
    if (r.plan?.length) {
      const now = this.director.world.minute % 1440 / 60;
      const adherence = r.plannedMinutes ? ` · followed ${percent(r.planMinutes / r.plannedMinutes)}` : '';
      lines.push('', `Today's plan · ${r.planBy ?? 'procedural planner'}${adherence} · meetups ${r.meetups ?? 0}/${r.meetupsPlanned ?? 0}`);
      for (const s of r.plan) {
        const marker = s.start <= now && now < s.end ? '▶ ' : '   ';
        const who = s.with != null ? ` with ${name(s.with)}` : '';
        lines.push(`${marker}${hour(s.start)}–${hour(s.end)} ${title(s.activity)}${who}${s.note ? ` · ${s.note}` : ''}`);
      }
    }
    lines.push('', `Meals ${r.meals ?? 0} · wasted trips to shut cafés ${r.wastedTrips ?? 0} · closures passed on ${r.informs ?? 0}`);
    lines.push('', 'Recent memories');
    const memories = r.memories.slice(0, 6);
    for (const memory of memories) {
      const time = hour((memory.at % 1440) / 60);
      const isWarning = memory.kind === 'warning';
      if (memory.kind === 'closed' || memory.kind === 'closure report') {
        const source = memory.kind === 'closed' ? 'seen first-hand' : `told by ${name(memory.source)}`;
        lines.push(`${time} · ${place(memory.who)} is shut · ${source} · confidence ${percent(this.director.world.memoryWeight(memory) ?? memory.importance)}`);
        continue;
      }
      const what = memory.kind === 'visited' ? place(memory.who)
        : (isWarning || memory.kind === 'danger' ? String(memory.who).split(':')[0] : name(memory.who));
      if (isWarning) {
        lines.push(`${time} · Warning from ${name(memory.source)} · ${what}`);
        continue;
      }
      lines.push(`${time} · ${title(memory.kind)} · ${what}`);
    }
    if (!memories.length) lines.push('No memories recorded yet.');
    if (decision) {
      lines.push('', 'Recent activity');
      for (const change of r.timeline.slice(0, 5)) {
        lines.push(`${hour((change.at % 1440) / 60)} · ${ACTIONS[change.action]} · ${place(change.goal)} · ${change.controller}`);
      }
      if (decision.probs && policy) {
        lines.push('', 'Other probabilities', ...remainingActions.map(({ action, value }) => `${ACTIONS[action]} ${percent(value)}`));
        const result = policy.explain(decision.obs);
        lines.push('', 'Counterfactuals',
          `Rest with low fatigue ${percent(result.lowFatigue[ACT.REST])} · with high fatigue ${percent(result.highFatigue[ACT.REST])}`);
        for (const { label, probabilities } of result.ablations) {
          const change = (probabilities[decision.action] - result.before[decision.action]) * 100;
          lines.push(`${label} held at 0.5 · selected action ${change >= 0 ? '+' : ''}${change.toFixed(1)} pp`);
        }
      }
      lines.push('', 'Policy observation', ...decision.obs.map((value, i) => `${OBSERVATIONS[i]} ${value.toFixed(2)}`));
    }
    this.summary.textContent = person.name;
    const scroll = this.content.scrollTop;
    this.details.textContent = lines.join('\n');
    this.content.scrollTop = scroll;
  }
}
