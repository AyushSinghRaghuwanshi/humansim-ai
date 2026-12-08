import { Person, CHILD_OUTFITS } from '../characters/people.js';
import { ACT } from '../npc/society.js';
import { seededRandom } from './random.js';
import { roomRoutes } from './roomRoutes.js';

const CAFES = new Set(['cafe', 'restaurant', 'pub']);

function seats(kind) {
  const stations = [];
  if (CAFES.has(kind)) {
    for (const x of [-2.5, 2.5]) for (const table of [-1.5, 1.35]) for (const side of [-1, 1]) {
      const z = table + side * 0.76;
      stations.push({ x, z, approach: { x: x - Math.sign(x) * 0.56, z }, heading: side > 0 ? Math.PI : 0 });
    }
  } else if (kind === 'home' || kind === 'apartment') {
    for (const side of [-1, 1]) stations.push({ x: 2.7, z: 1.65 + side * 0.76,
      approach: { x: 2.13, z: 1.65 + side * 0.76 }, heading: side > 0 ? Math.PI : 0 });
  } else if (kind !== 'shop' && kind !== 'market') {
    for (const x of [-2.2, 2.2]) for (const desk of [-2.65, -0.25]) {
      stations.push({ x, z: desk + 0.7, approach: { x: x - Math.sign(x) * 0.57, z: desk + 0.7 }, heading: Math.PI });
    }
  }
  return stations;
}

function standingSpots(kind) {
  if (kind === 'shop' || kind === 'market') {
    return [{ x: -2.2, z: -0.7 }, { x: -0.17, z: -0.9 }, { x: 1.75, z: -0.8 }, { x: 2.85, z: 0.1 }];
  }
  return [{ x: -1.05, z: 2.65 }, { x: 1.08, z: 2.75 }, { x: -1, z: 0.5 }, { x: 1, z: 0.5 }];
}

const counter = (kind) => CAFES.has(kind) ? { x: 0, z: -4.35 }
  : kind === 'school' ? { x: 0, z: -3.3 } : { x: 3.99, z: -2.58 };

// The room animates current activities from the town. Stations are furniture anchors; the
// residents' action, destination and needs remain in the town model.
export class RoomPeople {
  constructor({ director, scene, collision, service, kind, node, width, depth, exit, childWalkers }) {
    Object.assign(this, { director, scene, service, node, exit, childWalkers });
    this.routes = roomRoutes(collision, width, depth);
    this.chairs = seats(kind);
    this.floor = standingSpots(kind);
    this.counter = counter(kind);
    this.prep = this.shortWalk(CAFES.has(kind) ? { x: -0.7, z: this.counter.z }
      : { x: this.counter.x, z: this.counter.z - 0.7 });
    this.actors = new Map();
  }

  // Where staff go to fetch things: the spot, or if it can only be reached the long way round (a
  // long shop counter), the nearest place to it a few steps from the counter.
  shortWalk(goal, steps = 9) {
    const { routes } = this;
    const start = routes.nearest(this.counter.x, this.counter.z);
    if (routes.path(start, routes.nearest(goal.x, goal.z)).length <= steps) return goal;
    let best = null, distance = Infinity;
    for (const node of routes.nodes) {
      const far = Math.hypot(node.x - goal.x, node.z - goal.z);
      if (far >= distance || Math.hypot(node.x - this.counter.x, node.z - this.counter.z) > steps * 0.4) continue;
      const path = routes.path(start, node.id);
      if (path.length > 2 && path.length <= steps) { best = node; distance = far; }
    }
    return best ? { x: best.x, z: best.z } : goal;
  }

  sync(initial = false) {
    const world = this.director.world;
    const present = new Set();
    for (const person of this.director.people) {
      const r = person.resident;
      if (r.goal !== this.node || !r.reached || !r.indoors || r.unavailable) continue;
      present.add(r.id);
      const wantsSeat = [ACT.EAT, ACT.EAT_ELSEWHERE, ACT.WORK, ACT.REST, ACT.GO_HOME].includes(r.action);
      this.place(r.id, person, wantsSeat, initial);
    }
    if (this.childWalkers && this.childWalkers.school === this.node) {
      for (const walker of this.childWalkers.people) {
        if (!walker || walker.goal !== this.node || walker.route.length) continue;
        const { child } = walker;
        const id = `child-${child.id}`;
        present.add(id);
        this.place(id, { name: child.first, outfit: CHILD_OUTFITS[child.gender], child }, true, initial);
      }
    }
    const staff = this.service.staff;
    if (staff && this.service.isOpen(world)) {
      present.add(staff.resident.id);
      this.place(staff.resident.id, staff, false, initial);
    }
    for (const [id, actor] of this.actors) {
      if (present.has(id) || actor.leaving) continue;
      actor.leaving = true;
      actor.station = null;
      actor.preparing = false;
      actor.body.play('stand');
      this.walkTo(actor, this.exit);
    }
  }

  place(id, person, wantsSeat, initial) {
    const staff = person === this.service.staff;
    let actor = this.actors.get(id);
    if (actor && !actor.leaving && actor.station && actor.wantsSeat === wantsSeat) return;
    const occupied = new Set([...this.actors.values()].filter((other) => other !== actor).map((other) => other.station));
    const stations = wantsSeat ? [...this.chairs, ...this.floor] : this.floor;
    const station = staff ? this.counter : stations.find((spot) => !occupied.has(spot));
    if (!station) return;
    if (!actor) {
      const size = person.child ? 0.83 + 0.025 * Math.min(person.child.age, 15) : 1;
      const body = new Person(person.outfit, seededRandom(Math.abs(person.resident?.id ?? person.child.id) + 121), {
        castShadow: false, height: size, profile: person.profile,
      });
      actor = { body, person, staff, name: person.name, resident: person.resident, position: body.object3d.position,
        indoor: true, route: [], releasePlayerConversation() {
          this.playerConversation = false;
          this.body.setTalking(false);
        } };
      this.actors.set(id, actor);
      actor.position.set(this.exit.x, 0, this.exit.z);
      this.scene.add(body.object3d);
    }
    actor.leaving = false;
    actor.wantsSeat = wantsSeat;
    actor.station = station;
    if (initial) this.settle(actor);
    else {
      actor.body.play('stand');
      this.walkTo(actor, station.approach ?? station);
    }
  }

  walkTo(actor, goal) {
    const start = this.routes.nearest(actor.position.x, actor.position.z);
    const end = this.routes.nearest(goal.x, goal.z);
    actor.route = this.routes.path(start, end).map((id) => this.routes.nodes[id]);
    // A seated avatar starts beside the chair before returning to the walking aisle.
    if (actor.seated) actor.position.set(this.routes.nodes[start].x, 0, this.routes.nodes[start].z);
    actor.seated = false;
  }

  prepare(actor) {
    actor.preparing = true;
    this.walkTo(actor, this.prep);
  }

  settle(actor) {
    const { station, body, position } = actor;
    if (!station) return;
    position.set(station.x, 0, station.z);
    actor.seated = Boolean(station.approach);
    if (actor.seated) body.play('sit');
    body.object3d.rotation.y = station.heading ?? 0;
    body.update(0.01, 0);
  }

  colliders() {
    return Array.from(this.actors.values(), ({ position }) => ({ x: position.x, z: position.z, r: 0.28 }));
  }

  update(dt, player) {
    this.sync();
    for (const [id, actor] of this.actors) {
      const { position, body, resident } = actor;
      const next = actor.route[0];
      let speed = 0;
      if (actor.playerConversation && !actor.leaving) {
        const x = player.position.x - position.x, z = player.position.z - position.z;
        body.object3d.rotation.y = Math.atan2(x, z);
      } else if (next) {
        const x = next.x - position.x, z = next.z - position.z;
        const distance = Math.hypot(x, z);
        if (distance < 0.06) {
          actor.route.shift();
          if (!actor.route.length && !actor.leaving) {
            if (actor.preparing) {
              actor.preparing = false;
              this.walkTo(actor, this.counter);
            } else this.settle(actor);
          }
        } else {
          speed = resident ? 1.2 + 0.25 * resident.traits[2] : 1.35;
          const step = Math.min(speed * dt, distance) / distance;
          position.x += x * step;
          position.z += z * step;
          body.object3d.rotation.y = Math.atan2(x, z);
        }
      } else if (actor.leaving) {
        this.remove(id, actor);
        continue;
      }
      body.mood = actor.staff ? null : resident ?? null;
      body.lookTarget = actor.playerConversation ? player.position : null;
      body.update(dt, speed);
    }
  }

  remove(id, actor) {
    this.actors.delete(id);
    this.scene.remove(actor.body.object3d);
    actor.body.mixer.stopAllAction();
    actor.body.mixer.uncacheRoot(actor.body.figure);
  }

  dispose() {
    for (const [id, actor] of this.actors) this.remove(id, actor);
  }
}
