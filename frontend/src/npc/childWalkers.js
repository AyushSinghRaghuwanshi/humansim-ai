import { CHILD_OUTFITS, Person } from '../characters/people.js';
import { seededRandom } from '../world/random.js';

const SPEED = 1.45;

export function childDestination(child, home, school, minute, pickedUp = false) {
  const hour = minute % 1440 / 60;
  if (child.age >= 4 && child.age <= 11 && hour >= 8 && hour < 15.75 && !pickedUp) return school ?? home;
  return home;
}

export class ChildWalkers {
  constructor(town, family, decisions, shadows) {
    this.town = town;
    this.family = family;
    this.decisions = decisions;
    this.shadows = shadows;
    this.people = [];
    this.school = town.layout.destinations.find((d) => d.kind === 'community')?.node;
  }

  update(dt, focus) {
    const { family, town } = this;
    const minute = family.world.minute;
    const day = Math.floor(minute / 1440);
    for (const child of family.children) {
      if (child.age < 4) continue;
      const home = family.households[child.household].home;
      const pickedUp = family.choiceMode && this.decisions.pickups.get(child.id) === day;
      const goal = childDestination(child, home, this.school, minute, pickedUp);
      let walker = this.people[child.id];
      if (!walker) {
        const body = new Person(CHILD_OUTFITS[child.gender], seededRandom(child.id + 74), {
          castShadow: this.shadows, height: 0.83 + 0.025 * Math.min(child.age, 15),
        });
        walker = this.people[child.id] = { child, body, goal, route: [], position: body.object3d.position };
        const node = town.nav.nodes[goal];
        walker.position.set(node.x, town.heightAt(node.x, node.z), node.z);
        town.scene.add(body.object3d);
      }
      if (walker.goal !== goal) {
        const start = town.nav.nearest(walker.position.x, walker.position.z);
        walker.route = town.nav.path(start, goal);
        walker.goal = goal;
      }
      const next = town.nav.nodes[walker.route[0]];
      let speed = 0;
      if (next) {
        const dx = next.x - walker.position.x, dz = next.z - walker.position.z;
        const remaining = Math.hypot(dx, dz);
        if (remaining < 0.35) walker.route.shift();
        else if (!town.signals || town.signals.mayCross(walker.position.x, walker.position.z, next.x, next.z)) {
          const step = Math.min(remaining, SPEED * dt);
          walker.position.x += dx / remaining * step;
          walker.position.z += dz / remaining * step;
          walker.position.y = town.heightAt(walker.position.x, walker.position.z);
          walker.body.object3d.rotation.y = Math.atan2(dx, dz);
          speed = SPEED;
        }
      }
      const visible = Boolean(next) && walker.position.distanceToSquared(focus) < 85 ** 2;
      walker.body.object3d.visible = visible;
      if (visible) walker.body.update(dt, speed, 3);
    }
  }

  crossingWalkers() {
    return this.people.filter((child) => child?.route.length).map((child) => child.position);
  }
}
