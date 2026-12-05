import * as THREE from 'three';
import { ACTIONS } from '../npc/society.js';
import { nameFor } from '../npc/plans.js';

// A hands-free tour for visitors: the camera follows residents with the inspector open, then
// visits a busy junction, with a caption saying what the AI is doing. No mouse capture needed,
// so it works in an embedded page or on a laptop trackpad. Start it with ?demo or the
// "Watch the AI" button; any key or click ends it.

const RESIDENT_SECONDS = 14;
const JUNCTION_SECONDS = 11;

export class DemoTour {
  constructor({ inspector, director, traffic, view }) {
    Object.assign(this, { inspector, director, traffic, view });
    this.active = false;
    this.focus = null;
    this.caption = document.createElement('div');
    this.caption.className = 'demo-caption hidden';
    document.body.append(this.caption);
    this.junctionPoint = new THREE.Vector3();
  }

  start() {
    this.active = true;
    this.stop = 0;
    this.left = 0;
    this.caption.classList.remove('hidden');
    document.body.classList.add('demo');
  }

  end() {
    if (!this.active) return;
    this.active = false;
    this.focus = null;
    this.caption.classList.add('hidden');
    document.body.classList.remove('demo');
    if (this.inspector.open) this.inspector.toggle();
  }

  // Someone doing something worth watching: socialising or following a plan with a companion
  // first, then anyone out of doors.
  pickResident() {
    const people = this.director.people.filter((p) => p.residentEnabled && p.visible);
    const score = (p) => {
      const r = p.resident;
      const slot = this.director.world.planSlot(r);
      return (String(r.controller).includes('PPO') ? 4 : 0) + (r.action === 5 ? 3 : 0) + (slot?.with != null ? 2 : 0)
        + (r.reached ? 0 : 1) + Math.random();
    };
    return people.sort((a, b) => score(b) - score(a))[0] ?? this.director.people[0];
  }

  update(dt) {
    if (!this.active) return;
    this.left -= dt;
    this.view.yaw += dt * 0.12;
    if (this.left <= 0) this.next();
    if (this.focus === null) this.describeResident();
  }

  next() {
    this.stop++;
    const junction = this.stop % 3 === 0;
    if (junction) {
      const busiest = [...this.traffic.signals.list].sort((a, b) => (b.queue.ns + b.queue.ew) - (a.queue.ns + a.queue.ew))[0];
      this.junction = busiest;
      this.junctionPoint.set(busiest.x + 9, 0, busiest.z + 9);
      this.focus = this.junctionPoint;
      if (this.inspector.open) this.inspector.toggle();
      this.view.pitch = 0.45;
      const policy = this.traffic.signals.policyName;
      const how = policy === 'learned' ? 'a PPO controller (imitation warm start, then RL fine-tuning)'
        : policy === 'actuated' ? 'a max-pressure controller that serves the longer queue' : 'a fixed 20-second timer';
      this.caption.textContent = `Traffic lights at every junction run ${how}. Cars stop on red and decide on amber by stopping distance; pedestrians wait for the walk phase.`;
      this.left = JUNCTION_SECONDS;
      return;
    }
    this.focus = null;
    const person = this.pickResident();
    this.inspector.index = this.director.people.indexOf(person);
    if (!this.inspector.open) this.inspector.toggle();
    this.inspector.following = true;
    this.view.pitch = 0.3;
    this.left = RESIDENT_SECONDS;
  }

  describeResident() {
    const r = this.inspector.person?.resident;
    if (!r) return;
    const slot = this.director.world.planSlot(r);
    const plan = slot ? `Their ${r.planBy?.startsWith('LLM') ? 'LLM-written' : 'procedural'} day plan says "${slot.activity}${slot.with != null ? ` with ${nameFor(slot.with)}` : ''}"; ` : '';
    const learned = String(r.controller).includes('PPO');
    const chose = ACTIONS[r.decision?.action ?? r.action];
    const decision = learned ? `the PPO policy chose "${chose}"` : `the hand-written rules (the comparison baseline) chose "${chose}"`;
    const how = learned ? `Needs, emotions, memories, relationships and the plan feed a ${this.director.policy?.inputs ?? 66}-input network that decides every few seconds.`
      : 'Half the town runs the rules in the default comparison mode, so the two controllers can be watched side by side.';
    this.caption.textContent = `${nameFor(r.id)} · ${plan}${decision}. ${how}`;
  }
}
