import * as THREE from 'three';

const facing = { n: Math.PI, e: Math.PI / 2, s: 0, w: -Math.PI / 2 };

function material(open) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 48;
  const context = canvas.getContext('2d');
  context.fillStyle = '#24232a';
  context.fillRect(0, 0, 128, 48);
  context.fillStyle = open ? '#80e9b2' : '#e39d92';
  context.font = 'bold 27px sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(open ? 'OPEN' : 'CLOSED', 64, 25);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map, toneMapped: false });
}

export class BusinessSigns {
  constructor(scene, world, layout) {
    this.world = world;
    const buildings = new Map(layout.buildings.map((b) => [b.id, b]));
    this.signs = layout.destinations
      .filter((d) => world.openingHours.has(d.node))
      .map((d) => {
        const building = buildings.get(d.building);
        const angle = facing[building.facing];
        const depth = building.facing === 'n' || building.facing === 's' ? building.depth : building.width;
        const offset = depth / 2 + 0.065;
        const matrix = new THREE.Matrix4().makeRotationY(angle).setPosition(
          building.x + Math.sin(angle) * offset, layout.sidewalk_height + 2.36,
          building.z + Math.cos(angle) * offset,
        );
        return { node: d.node, matrix };
      });
    if (!this.signs.length) return;
    const geometry = new THREE.PlaneGeometry(0.75, 0.28);
    this.meshes = [false, true].map((open) => {
      const mesh = new THREE.InstancedMesh(geometry, material(open), this.signs.length);
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    this.update();
  }

  update() {
    if (!this.meshes) return;
    const minute = Math.floor(this.world.minute);
    if (minute === this.lastMinute) return;
    this.lastMinute = minute;
    for (const mesh of this.meshes) mesh.count = 0;
    for (const { node, matrix } of this.signs) {
      const open = this.world.scheduledOpen(node) && !this.world.closed.has(node);
      const mesh = this.meshes[Number(open)];
      mesh.setMatrixAt(mesh.count++, matrix);
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }
}
