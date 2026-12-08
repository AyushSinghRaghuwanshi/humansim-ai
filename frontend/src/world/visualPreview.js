import * as THREE from 'three';
import { roomTheme } from './roomStyles.js';

export function checkRingDrive({ layout, city, player, driving, traffic }) {
  const probe = new THREE.Vector3();
  const clear = ({ x, z }) => {
    probe.set(x, 0, z);
    driving.collision.resolve(probe, 1.1);
    return Math.hypot(probe.x - x, probe.z - z) < 0.02 && Number.isFinite(city.roadHeightAt(x, z));
  };
  for (let distance = 0; distance < city.roads.ring.length; distance += 2) {
    if (!clear(city.roads.ring.pointAt(distance))) throw new Error(`The ring is blocked at ${distance} metres.`);
  }

  const { half_extent: half } = layout;
  const approach = city.roads.links.map((link) => {
    const start = link.length - (city.roads.edge - half) - 4.5;
    const a = link.pointAt(start), b = link.pointAt(start + 1);
    const heading = Math.atan2(b.x - a.x, b.z - a.z);
    const route = Array.from({ length: 24 }, (_, i) => ({
      x: a.x + i * Math.sin(heading), z: a.z + i * Math.cos(heading),
    }));
    return { a, heading, route };
  }).find(({ route }) => route.every(clear));
  const car = traffic.cars.find((c) => c.parked && traffic.visuals?.types.get(c.type)?.close) ?? traffic.cars.find((c) => c.parked);
  if (!approach || !car) throw new Error('The ring drive needs an open approach and a parked car.');
  const { a, heading } = approach;
  car.position.set(a.x, city.roadHeightAt(a.x, a.z), a.z);
  car.heading = heading;
  player.position.copy(car.position);
  driving.toggle();
  if (driving.car !== car) throw new Error('Could not enter the test car.');
  car.speed = 15;
  const damage = car.damage ?? 0;
  player.keys.add('KeyW');
  for (let i = 0; i < 54; i++) driving.update(1 / 60);
  player.keys.delete('KeyW');
  if (Math.max(Math.abs(car.position.x), Math.abs(car.position.z)) < half + 5 || car.speed < 15 || (car.damage ?? 0) !== damage) {
    throw new Error('The car did not cross the old boundary at speed.');
  }
  driving.getOut();
  if (player.position.distanceTo(car.position) > 3) throw new Error('Exiting the car moved the player away from the ring approach.');
}

// Called by the dev-only smoke route in a disposable browser profile.
export function checkInterior(interiors) {
  const building = interiors.town.layout.buildings.find((b) => b.kind === 'cafe' && b.accessible);
  const node = interiors.byBuilding.get(building.id).node;
  const world = interiors.director.world;
  world.closed.delete(node);
  world.minute = 12 * 60;
  const player = interiors.player;
  player.position.set(building.entrance.x, 0, building.entrance.z);
  if (!interiors.interact()) throw new Error('The café entrance is unavailable.');
  interiors.updateFade(1);
  const room = interiors.mode;
  if (!room) throw new Error('The café did not open.');
  const staff = [...room.people.actors.values()].find((actor) => actor.staff);
  if (!staff) throw new Error('The open café has no staff.');
  const position = staff.position;
  player.position.set(position.x, 0, position.z + 1.95);
  const offer = interiors.offer(interiors.nearbyTalker(true));
  const balance = interiors.wallet.cash;
  if (!offer || !interiors.startOrder(staff, offer)) throw new Error('Counter order could not start.');
  for (let i = 0; room.order && i < 70; i++) interiors.update(0.05);
  if (room.order || interiors.wallet.cash !== balance - offer.price || interiors.offer(staff)?.stock !== offer.stock - 1) {
    throw new Error('Counter order did not charge for exactly one item.');
  }
  const resident = interiors.director.people[0].resident;
  Object.assign(resident, { goal: node, indoors: true, reached: true, unavailable: false });
  interiors.update(0.05);
  const visitor = room.people.actors.get(resident.id);
  if (!visitor?.route.length) throw new Error('A newly arrived resident did not enter the café.');
  resident.indoors = false;
  for (let i = 0; room.people.actors.has(resident.id) && i < 120; i++) interiors.update(0.05);
  if (room.people.actors.has(resident.id)) throw new Error('A departing resident did not leave the café.');
}

// A fixed set of cameras for comparing the same view across visual changes.
export function visualPreview({ layout, camera, dayNight, city, player, interiors, streetLights, traffic, companions }) {
  if (!import.meta.env.DEV) return null;
  const label = new URLSearchParams(location.search).get('visuals');
  if (!['before', 'after', 'preview'].includes(label)) return null;
  const cafe = layout.buildings.find((building) => building.kind === 'cafe' && building.accessible);
  if (!cafe) return null;
  const centre = new THREE.Vector3(cafe.x, 0, cafe.z);
  const outward = new THREE.Vector3(cafe.entrance.x, 0, cafe.entrance.z).sub(centre).normalize();
  const pavement = new THREE.Vector3(cafe.entrance.x, 0, cafe.entrance.z).addScaledVector(outward, 8);
  pavement.add(new THREE.Vector3(outward.z * 8, 1.65, -outward.x * 8));
  const edge = new THREE.Vector3(0, 2.2, layout.half_extent - 17);
  const shots = [
    ['street', pavement, centre.clone().setY(2.4), 15],
    ['aerial', new THREE.Vector3(-40, 65, 100), new THREE.Vector3(0, 0, -30), 15],
    ['edge', edge, new THREE.Vector3(12, 3, layout.half_extent + 50), 15],
    ['night', pavement, centre.clone().setY(2.4), 22],
  ];
  if (label === 'after') {
    // A car in traffic (the detailed procedural body) seen from the front three-quarters.
    const kinds = ['sedan', 'hatchback', 'suv', 'taxi', 'luxury'];
    const car = traffic.cars.filter((c) => !c.parked && kinds.includes(c.type))
      .sort((a, b) => a.position.distanceTo(centre) - b.position.distanceTo(centre))[0]
      ?? traffic.cars.filter((c) => kinds.includes(c.type))[0] ?? traffic.cars[0];
    if (car) {
      const stand = car.position.clone().setY(car.position.y + 1.45);
      stand.x += Math.sin(car.heading) * 4.6 - Math.cos(car.heading) * 2.6;
      stand.z += Math.cos(car.heading) * 4.6 + Math.sin(car.heading) * 2.6;
      shots.push(['car', stand, car.position.clone().setY(car.position.y + 0.7), 16]);
    }
    // A car parked at the kerb near the centre, drawn with its realistic model (mintCars.js).
    // Falls back to any parked car where none near has one, so the view always exists.
    const nearest = (cars) => cars.sort((a, b) => a.position.distanceTo(centre) - b.position.distanceTo(centre))[0];
    const parked = nearest(traffic.cars.filter((c) => c.kerbParked && traffic.visuals?.slots.get(c)?.mint))
      ?? nearest(traffic.cars.filter((c) => c.parked)) ?? car;
    if (parked) {
      const stand = parked.position.clone().setY(parked.position.y + 1.5);
      stand.x += Math.sin(parked.heading) * 4.4 - Math.cos(parked.heading) * 3.2;
      stand.z += Math.cos(parked.heading) * 4.4 + Math.sin(parked.heading) * 3.2;
      shots.push(['parked', stand, parked.position.clone().setY(parked.position.y + 0.65), 16]);
    }
  }
  if (label === 'after') {
    // Downtown: from the street below the tallest office block, looking up past its tower.
    const office = layout.buildings.filter((b) => b.kind === 'office')
      .sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
    if (office) {
      const front = new THREE.Vector3(office.entrance.x - office.x, 0, office.entrance.z - office.z).normalize();
      const eye = new THREE.Vector3(office.entrance.x, 1.7, office.entrance.z).addScaledVector(front, 16)
        .add(new THREE.Vector3(front.z * 14, 0, -front.x * 14));
      shots.push(['downtown', eye, new THREE.Vector3(office.x, 20, office.z), 15.5]);
    }
    const tunnel = city.tunnels?.[0];
    if (tunnel) {
      const point = (along, y) => (tunnel.axis === 'z'
        ? new THREE.Vector3(tunnel.cross + 1.8, y, tunnel.side * along)
        : new THREE.Vector3(tunnel.side * along, y, tunnel.cross + 1.8));
      shots.push(['tunnel', point(tunnel.mouth - 34, tunnel.level + 2.2), point(tunnel.mouth + 10, tunnel.level + 3), 14]);
    }
    const site = city.hospital;
    if (site) {
      const toward = new THREE.Vector3(Math.sin(site.yaw), 0, Math.cos(site.yaw));
      const eye = new THREE.Vector3(site.x, city.heightAt(site.x, site.z) + 4, site.z).addScaledVector(toward, 62)
        .add(new THREE.Vector3(toward.z * 18, 0, -toward.x * 18));
      shots.push(['hospital', eye, new THREE.Vector3(site.x, eye.y + 4, site.z), 11]);
    }
  }
  if (label === 'after' && companions) {
    // A dog walker, then a pregnant resident, seen from a few metres away.
    // Both stand on the café's pavement for the picture, side on to the camera.
    const spot = (person, along) => {
      const at = new THREE.Vector3(cafe.entrance.x, 0, cafe.entrance.z).addScaledVector(outward, 3)
        .add(new THREE.Vector3(outward.z * along, 0, -outward.x * along));
      at.y = city.heightAt(at.x, at.z);
      person.object3d.position.copy(at);
      person.heading = Math.atan2(outward.z, -outward.x);
      person.object3d.rotation.y = person.heading;
      return [at.clone().addScaledVector(outward, 3.4).setY(at.y + 1.3), at.clone().setY(at.y + 0.75)];
    };
    const dog = companions.dogs.find((d) => d.owner.object3d.parent);
    if (dog) shots.push(['dog', null, null, 10, dog.owner, () => spot(dog.owner, -6)]);
    const mother = companions.mothers.find((m) => m.object3d.parent);
    if (mother) shots.push(['pregnant', null, null, 10, mother, () => spot(mother, 6)]);
  }
  const roomEye = new THREE.Vector3(0.3, 1.65, 3.8), roomTarget = new THREE.Vector3(-1, 1.25, -3.1);
  shots.push(['cafe', roomEye, roomTarget, 15]);
  if (label === 'after') {
    // More rooms, to show each kind of place has its own interior, and that two cafés differ.
    const open = layout.buildings.filter((b) => b.accessible);
    const of = (kind) => open.filter((b) => b.kind === kind);
    const themed = (themes) => themes.map((t) => of('shop').find((b) => roomTheme('shop', b.name) === t)).find(Boolean);
    const rooms = [
      ['cafe2', of('cafe').find((b) => b !== cafe) ?? cafe],
      ['pub', of('pub')[0] ?? of('restaurant')[1] ?? of('restaurant')[0]],
      ['restaurant', of('restaurant')[0]],
      ['shop', themed(['books', 'records', 'pharmacy', 'clothes']) ?? of('shop')[0]],
      ['shop2', themed(['clothes', 'florist', 'hardware', 'bakery', 'electronics']) ?? of('shop')[1]],
      ['market', of('market')[0]],
      ['school', of('community_centre')[0] ?? of('office')[0]],
      ['home', of('home')[0] ?? of('apartment')[0]],
    ];
    for (const [name, building] of rooms) if (building) shots.push([`room-${name}`, roomEye, roomTarget, 15, null, null, building]);
  }
  const status = document.createElement('output');
  status.style.cssText = 'position:fixed;bottom:0;left:0;z-index:100;background:#182530;color:white;padding:6px';
  status.textContent = 'Preparing visual comparison';
  document.body.append(status);
  return async (renderer, renderExterior) => {
    const town = layout.source ? 'coventry' : new URLSearchParams(location.search).get('town') ?? 'british';
    await new Promise((resolve) => setTimeout(resolve, 2500));
    for (const [index, [name, shotEye, shotTarget, hour, subject, pose, building]] of shots.entries()) {
      const [eye, target] = pose ? pose() : [shotEye, shotTarget];
      if (subject) {
        // Show the resident even if the policy has them indoors, and let their dog catch up.
        subject.object3d.visible = true;
        for (let i = 0; i < 30; i++) companions.update(0.05);
      }
      if (building) {
        if (interiors.mode) interiors.exit();
        interiors.enter(building, interiors.byBuilding.get(building.id)?.node);
        player.object3d.visible = false;
      } else if (name === 'cafe' && !interiors.mode) {
        interiors.enter(cafe, interiors.byBuilding.get(cafe.id)?.node);
        player.object3d.visible = false;
      }
      camera.position.copy(eye);
      camera.lookAt(target);
      if (dayNight.hours !== hour) {
        dayNight.hours = hour;
        dayNight.envAge = Infinity;
      }
      dayNight.update(0, eye, city);
      streetLights.update(1, eye, dayNight.nightFactor);
      traffic.visuals?.update(traffic.cars, 1, dayNight.nightFactor, eye);
      city.updateVisualDetail?.(eye);
      renderer.info.reset();
      if (interiors.mode) renderer.render(interiors.mode.scene, camera);
      else renderExterior();
      if (label !== 'preview') {
        const body = await new Promise((resolve) => renderer.domElement.toBlob(resolve, 'image/jpeg', 0.88));
        if (!body) throw new Error(`Canvas capture failed for ${name}`);
        const result = await fetch(`/__capture?visuals=1&name=${town}-${label}-${name}.jpg`, { method: 'POST', body });
        if (!result.ok) throw new Error(`Capture failed for ${name}: HTTP ${result.status}`);
      }
      status.textContent = `Visual comparison ${index + 1}/${shots.length} · ${name}`;
    }
  };
}
