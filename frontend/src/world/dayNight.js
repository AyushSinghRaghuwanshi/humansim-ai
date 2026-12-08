// Sky, sun, moon, fog and the switch to night lighting.
// For now the browser keeps its own clock (a day lasts `minutesPerDay` real minutes).
// When the simulation server is hooked up, its clock will take over.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

const smoothstep = (a, b, x) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export class DayNight {
  constructor(scene, renderer, quality, { startHour = 17.5, minutesPerDay = 24 } = {}) {
    this.scene = scene;
    this.renderer = renderer;
    this.hours = startHour;
    this.minutesPerDay = minutesPerDay;
    this.timeScale = 1;
    this.nightFactor = 0;
    this.cloudTime = 0;
    this.overcast = 0;
    this.clouds = quality.name !== 'low';

    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    scene.add(this.sky);
    const u = this.sky.material.uniforms;
    // A little haze softens the midday glare.
    u.turbidity.value = 3.2;
    u.rayleigh.value = 2.1;
    u.mieCoefficient.value = 0.005;
    u.mieDirectionalG.value = 0.8;
    u.cloudCoverage.value = this.clouds ? 0.42 : 0;
    u.cloudDensity.value = 0.33;
    u.cloudElevation.value = 0.43;
    // The physical sky turns almost white at midday on screen. Sunny open-world games show a
    // deep, saturated blue overhead fading to a pale horizon, so grade the sky's own output:
    // more saturation and a little less brightness towards the zenith. No extra pass.
    u.skySaturation = { value: 2.1 };
    u.skyGain = { value: 0.42 };
    // 0 while the sky is captured for scene lighting (refreshEnvironment), so the grade only
    // changes the sky you see, not the colour of the light in the shade.
    u.skyGrade = { value: 1 };
    this.sky.material.fragmentShader = this.sky.material.fragmentShader
      .replace('void main() {', 'uniform float skySaturation;\nuniform float skyGain;\nuniform float skyGrade;\nvoid main() {')
      .replace('gl_FragColor = vec4( texColor, 1.0 );', `{
        float up = smoothstep( 0.0, 0.3, direction.y );
        float luma = dot( texColor, vec3( 0.2126, 0.7152, 0.0722 ) );
        vec3 graded = max( mix( vec3( luma ), texColor, mix( 1.7, skySaturation, up ) ), 0.0 ) * mix( 0.6, skyGain, up );
        texColor = mix( texColor, graded, skyGrade );
      }
      gl_FragColor = vec4( texColor, 1.0 );`);

    // The Sky shader turns pitch black once the sun sets, so at night we swap in a flat
    // navy background and some stars.
    this.nightSky = new THREE.Color('#0b1430');
    const starPos = [];
    for (let i = 0; i < 1500; i++) {
      const v = new THREE.Vector3().randomDirection();
      if (v.y < 0.05) v.y = Math.abs(v.y) + 0.05;
      starPos.push(...v.normalize().multiplyScalar(2000).toArray());
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
    this.stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
      color: '#ffffff', size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false,
    }));
    scene.add(this.stars);

    this.hemi = new THREE.HemisphereLight('#bfe3ff', '#a08560', 1.2);
    scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight('#ffe9c9', 2);
    this.sun.castShadow = quality.shadows;
    if (quality.shadows) {
      this.sun.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
      const cam = this.sun.shadow.camera;
      cam.left = -45; cam.right = 45; cam.top = 45; cam.bottom = -45;
      cam.near = 1; cam.far = 260;
      this.sun.shadow.bias = -0.0004;
      this.sun.shadow.normalBias = 0.026;
    }
    scene.add(this.sun);
    scene.add(this.sun.target);

    this.moon = new THREE.DirectionalLight('#8fa8ff', 0);
    scene.add(this.moon);
    scene.add(this.moon.target);

    // Clear air: the haze starts well out and only closes in at the skyline.
    scene.fog = new THREE.Fog('#a3c4e6', quality.fogFar * 0.5, quality.fogFar * 1.6);
    this.sunDir = new THREE.Vector3();
    this.fogDay = new THREE.Color('#a3c4e6');
    this.fogRain = new THREE.Color('#a8b2b7');
    this.fogDusk = new THREE.Color('#f0b58a');
    this.fogNight = new THREE.Color('#0b1430');
    this.moonOffset = new THREE.Vector3(-60, 90, 40);

    // Reflections: a blurred copy of the sky, wrapped round everything shiny (car paint,
    // windows, skin). Rebuilt every few seconds as the sun moves; it costs a few
    // milliseconds each time.
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(1000);
    this.envSky.material = this.sky.material; // same uniforms, so it always matches
    this.envScene.add(this.envSky);
    this.envTarget = null;
    this.envAge = Infinity;
    // How often (in game seconds) the sky reflection is rebuilt, by reflection quality.
    this.envRefresh = { low: 12, medium: 4, high: 2 }[quality.reflections] ?? 4;
  }

  refreshEnvironment() {
    this.envScene.background = this.sky.visible ? null : this.nightSky;
    this.envSky.visible = this.sky.visible;
    this.sky.material.uniforms.skyGrade.value = 0;
    const target = this.pmrem.fromScene(this.envScene, 0.02, 1, 2000);
    this.sky.material.uniforms.skyGrade.value = 1;
    this.envTarget?.dispose();
    this.envTarget = target;
    this.scene.environment = target.texture;
    this.envAge = 0;
  }

  get clockString() {
    const h = Math.floor(this.hours) % 24;
    const m = Math.floor((this.hours % 1) * 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  advanceClock(dt) {
    this.hours = (this.hours + (dt * this.timeScale * 24) / (this.minutesPerDay * 60)) % 24;
  }

  update(dt, focus, city, raining = false) {
    this.advanceClock(dt);
    this.overcast = THREE.MathUtils.lerp(this.overcast, Number(raining), 1 - Math.exp(-0.5 * dt));
    this.cloudTime += dt;
    // Keep one daylight cycle for all maps and trained resident schedules.
    const dayT = (this.hours - 6) / 14; // 0 at sunrise, 1 at sunset
    const elevation = Math.sin(THREE.MathUtils.clamp(dayT, -0.25, 1.25) * Math.PI) * THREE.MathUtils.degToRad(68);
    const azimuth = THREE.MathUtils.degToRad(100 + dayT * 160);
    this.sunDir.setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);

    const daylight = smoothstep(-0.08, 0.25, Math.sin(elevation));
    this.nightFactor = 1 - smoothstep(-0.12, 0.08, Math.sin(elevation));
    const golden = smoothstep(0.35, 0.05, Math.sin(elevation)) * daylight;

    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    this.sky.material.uniforms.time.value = this.cloudTime;
    this.sky.material.uniforms.cloudCoverage.value = this.clouds ? 0.42 + this.overcast * 0.42 : 0;
    this.sky.material.uniforms.turbidity.value = 3.2 + this.overcast * 6;
    this.sky.visible = this.nightFactor < 0.97;
    this.scene.background = this.sky.visible ? null : this.nightSky;
    this.stars.material.opacity = smoothstep(0.6, 1, this.nightFactor);
    this.stars.visible = this.stars.material.opacity > 0.01;
    this.stars.position.copy(focus);
    this.sky.material.uniforms.rayleigh.value = 2.1 + golden * 1.2;

    this.sun.position.copy(focus).addScaledVector(this.sunDir, 120);
    this.sun.target.position.copy(focus);
    // The sun is the main light: shade should read clearly darker than sunlight, as outdoors.
    this.sun.intensity = 4.2 * daylight * (1 - this.overcast * 0.68);
    this.sun.color.setHSL(0.09 - golden * 0.04, 0.75 + golden * 0.2, 0.86 - golden * 0.22);

    this.moon.position.copy(focus).add(this.moonOffset);
    this.moon.target.position.copy(focus);
    this.moon.intensity = 0.7 * this.nightFactor;

    this.envAge += dt * this.timeScale;
    if (this.envAge > this.envRefresh) this.refreshEnvironment();
    // Sky fill kept low, so it lifts the shade without washing it out.
    this.scene.environmentIntensity = 0.06 + 0.06 * daylight + 0.15 * this.overcast;

    this.hemi.intensity = 0.24 + 0.3 * this.overcast;
    this.hemi.color.setHSL(0.58, 0.2, 0.42 + 0.38 * daylight); // near-neutral: shade reads grey, not blue
    this.hemi.groundColor.setHSL(0.09, 0.3, 0.12 + 0.3 * daylight);

    this.scene.fog.color.copy(this.fogDay).lerp(this.fogRain, this.overcast).lerp(this.fogDusk, golden).lerp(this.fogNight, this.nightFactor);
    // Darker by day to take the edge off, brighter by night so you can still see the street.
    this.renderer.toneMappingExposure = 0.78 + 0.3 * this.nightFactor;

    for (const { material, max, min = 0 } of city.nightMaterials) {
      material.emissiveIntensity = min + (max - min) * this.nightFactor;
    }
    if (city.bulbMaterial) city.bulbMaterial.emissiveIntensity = 4 * this.nightFactor;
    if (city.poolMaterial) city.poolMaterial.opacity = 0.85 * this.nightFactor;
  }
}
