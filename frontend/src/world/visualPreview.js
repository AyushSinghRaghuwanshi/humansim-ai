import * as THREE from 'three';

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
export function visualPreview({ layout, camera, dayNight, city, player, interiors, streetLights, traffic }) {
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
    ['cafe', new THREE.Vector3(0.3, 1.65, 3.8), new THREE.Vector3(-1, 1.25, -3.1), 15],
  ];
  const status = document.createElement('output');
  status.style.cssText = 'position:fixed;bottom:0;left:0;z-index:100;background:#182530;color:white;padding:6px';
  status.textContent = 'Preparing visual comparison';
  document.body.append(status);
  return async (renderer, renderExterior) => {
    const town = layout.source ? 'coventry' : new URLSearchParams(location.search).get('town') ?? 'british';
    await new Promise((resolve) => setTimeout(resolve, 2500));
    for (const [index, [name, eye, target, hour]] of shots.entries()) {
      if (name === 'cafe' && !interiors.mode) {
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
