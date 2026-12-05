import * as THREE from 'three';

// Hundreds of lamp posts, but only the handful nearest the player get a real light. The
// rest rely on the glowing bulb and the painted pool of light on the pavement, which look
// the same from a distance. The pool of lights never changes size, so three.js never has to
// rebuild its shaders when we move the lights around.

const REFRESH_EVERY = 0.4; // seconds
const LAMP_STRENGTH = 22; // candela-ish; a soft pool under each lamp, not a floodlight

export class StreetLights {
  constructor(scene, layout, count) {
    this.heads = layout.props
      .filter((p) => p.kind === 'streetlight')
      .map((p) => new THREE.Vector3(
        p.x + Math.sin(p.rotation) * 1.25, layout.sidewalk_height + 5.2, p.z + Math.cos(p.rotation) * 1.25,
      ));
    this.lights = Array.from({ length: Math.min(count, this.heads.length) }, () => {
      const light = new THREE.PointLight('#ffc98a', 0, 22, 2);
      scene.add(light);
      return light;
    });
    this.wait = 0;
    this.brightness = 0;
  }

  update(dt, focus, nightFactor) {
    this.brightness = THREE.MathUtils.smoothstep(nightFactor, 0.15, 0.6);
    for (const light of this.lights) light.intensity = LAMP_STRENGTH * this.brightness;
    if (this.brightness === 0) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = REFRESH_EVERY;
    const nearest = this.heads
      .map((head) => ({ head, d: head.distanceToSquared(focus) }))
      .sort((a, b) => a.d - b.d);
    this.lights.forEach((light, i) => light.position.copy(nearest[i].head));
  }
}
