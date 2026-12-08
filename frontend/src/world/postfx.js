// The final picture: render the scene, add a soft glow to anything bright (street lamps,
// headlights, neon signs, sunlit glass), then tone-map. Low quality skips the glow.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export class PostFx {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.enabled = quality.name !== 'low';
    this.fullDayGlow = quality.name === 'high';
    if (!this.enabled) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    // Keep antialiasing: render into a multisampled, high-range target.
    const target = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType, samples: quality.antialias ? (this.fullDayGlow ? 4 : 2) : 0,
    });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    // Half-resolution glow is plenty and much cheaper.
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.35, 0.5, 0.9);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.bloom.setSize(size.x / 2, size.y / 2);
  }

  setSize(w, h) {
    if (this.enabled) {
      this.composer.setSize(w, h);
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      this.bloom.setSize(size.x / 2, size.y / 2);
    }
  }

  render(nightFactor) {
    if (!this.enabled || !this.fullDayGlow && nightFactor < 0.05) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    // The target is high-range, so the daytime sky is far brighter than 1 and would make the
    // whole picture glow. Keep the threshold above it by day and let lamps glow at night.
    // At night only the really bright things (bulbs, headlights) should glow; lit pavement
    // and shop windows stay crisp.
    this.bloom.strength = 0.2 + nightFactor * 0.3;
    this.bloom.threshold = THREE.MathUtils.lerp(12, 2.2, nightFactor);
    this.composer.render();
  }
}
