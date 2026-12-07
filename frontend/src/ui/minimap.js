// Round minimap in the corner. The town is painted once onto a big offscreen canvas;
// each frame we just draw the right bit of it, turned so the camera's view points up,
// plus a dot for everyone nearby.
import { ringRoadPaths } from '../world/ringRoad.js';

const PX_PER_M = 3;
const MARGIN = 60; // metres of beach and sea around the town
const VIEW_M = 70; // metres across the minimap

// Made-up district names, one per block.
export const DISTRICTS = [
  'Seagrape Point', 'Coral Row', 'Flamingo Flats', 'Pelican Wharf',
  'Palm Terrace', 'Sunset Mile', 'Lantern Hill', 'Marina Steps',
  'Hibiscus Court', 'Bayfront Park', 'Neon Quarter', 'Tidewater',
  'Driftwood Bay', 'Mango Heights', 'Starlight Strip', 'Harbour Lights',
  'Cobalt Cove', 'Little Havana Row', 'Sandbar Heights', 'Ocean Drive', 'Palmside', 'Key Lime Park',
  'Mariner Square', 'Conch Corner', 'Gulfview', 'Sunrise Point', 'Old Pier', 'Banyan Gardens',
];

const BUILDING_COLOURS = {
  home: '#7c6a9a', apartment: '#6d5f94', office: '#56709a', shop: '#a0607e', cafe: '#b07258',
  restaurant: '#b0605e', market: '#8f8a52', community_centre: '#4f8a7c', police: '#2f5fd0', pub: '#8f5b46',
};
const BRITISH_DISTRICTS = ['Old Town', 'High Street', 'Bramley Green', 'Station Quarter', 'Albion Road', 'Chapel Field',
  'Hawthorn Park', 'Crown Gardens', 'The Common', 'Mill Bank', 'Market Row', 'Foundry End'];

export function districtAt(layout, x, z) {
  if (layout.source) return layout.source.area;
  const block = layout.blocks.find((b) => x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1);
  const names = layout.theme === 'british' ? BRITISH_DISTRICTS : DISTRICTS;
  return block ? names[(block.i * 6 + block.j) % names.length] : null;
}

export class Minimap {
  constructor(canvas, layout, northLabel, outerRoads = null) {
    this.canvas = canvas;
    this.north = northLabel;
    this.ctx = canvas.getContext('2d');
    this.layout = layout;
    this.outerRoads = outerRoads;
    this.extent = (outerRoads?.edge ?? layout.half_extent) + MARGIN;
    this.base = this.paintTown();
  }

  toPx(v) {
    return (v + this.extent) * PX_PER_M;
  }

  paintTown() {
    const { layout } = this;
    const size = Math.ceil(this.extent * 2 * PX_PER_M);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const g = canvas.getContext('2d');
    const rect = (x0, z0, x1, z1, colour) => {
      g.fillStyle = colour;
      g.fillRect(this.toPx(x0), this.toPx(z0), (x1 - x0) * PX_PER_M, (z1 - z0) * PX_PER_M);
    };
    const half = layout.half_extent;
    g.fillStyle = '#0e3550';
    g.fillRect(0, 0, size, size);
    const land = this.outerRoads ? this.outerRoads.edge + 26 : half + 40;
    rect(-land, -land, land, land, layout.theme === 'british' ? '#39534a' : '#d9c48f');
    rect(-half, -half, half, half, layout.source ? '#3a3f55' : '#8d93a6');
    for (const b of layout.blocks) {
      rect(b.x0, b.z0, b.x1, b.z1, '#3a3f55'); // pavement
      const inset = layout.sidewalk_width;
      const ground = b.kind === 'buildings' ? '#2c3044' : '#2f7a52';
      rect(b.x0 + inset, b.z0 + inset, b.x1 - inset, b.z1 - inset, ground);
    }
    if (layout.source) {
      g.strokeStyle = '#8d93a6';
      g.lineJoin = 'round';
      g.lineCap = 'round';
      for (const road of layout.roads) {
        if (!road.path?.length) continue;
        g.lineWidth = road.width * PX_PER_M;
        g.beginPath();
        g.moveTo(this.toPx(road.path[0].x), this.toPx(road.path[0].z));
        for (const point of road.path.slice(1)) g.lineTo(this.toPx(point.x), this.toPx(point.z));
        g.stroke();
      }
    }
    if (this.outerRoads) {
      g.strokeStyle = '#a0a7b7';
      g.lineJoin = 'round';
      for (const { width, points } of ringRoadPaths(this.outerRoads)) {
        g.lineWidth = width * PX_PER_M;
        g.beginPath();
        g.moveTo(this.toPx(points[0].x), this.toPx(points[0].z));
        for (const point of points.slice(1)) g.lineTo(this.toPx(point.x), this.toPx(point.z));
        g.stroke();
      }
    }
    for (const b of layout.buildings) {
      // width is always along x and depth along z, whichever way the building faces.
      rect(b.x - b.width / 2, b.z - b.depth / 2, b.x + b.width / 2, b.z + b.depth / 2, BUILDING_COLOURS[b.kind] ?? '#6a6f88');
    }
    return canvas;
  }

  // yaw: the camera's yaw. heading: the player's facing. people: [{x, z, state, police}].
  // cars: [{position, heading}]. markers: [{x, z, colour, letter?, goal?}]; a goal off the
  // edge of the map shows as an arrow on the rim.
  draw(player, heading, yaw, people, cars = [], markers = [], cash = []) {
    const { ctx, canvas } = this;
    const w = canvas.width, h = canvas.height;
    const scale = w / (VIEW_M * PX_PER_M);
    // The camera looks along (-sin yaw, -cos yaw); turn the map so that's straight up.
    const turn = -Math.PI / 2 - Math.atan2(-Math.cos(yaw), -Math.sin(yaw));
    ctx.save();
    ctx.clearRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.rotate(turn);
    ctx.scale(scale, scale);
    ctx.drawImage(this.base, -this.toPx(player.x), -this.toPx(player.z));

    for (const car of cars) {
      const dx = (car.position.x - player.x) * PX_PER_M, dz = (car.position.z - player.z) * PX_PER_M;
      if (Math.abs(dx) > VIEW_M * PX_PER_M || Math.abs(dz) > VIEW_M * PX_PER_M) continue;
      ctx.save();
      ctx.translate(dx, dz);
      ctx.rotate(-car.heading);
      ctx.fillStyle = '#29e3e0';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.fillRect(-2.7, -6, 5.4, 12);
      ctx.strokeRect(-2.7, -6, 5.4, 12);
      ctx.restore();
    }

    const reach = VIEW_M * PX_PER_M;
    for (const c of cash) {
      const dx = (c.x - player.x) * PX_PER_M, dz = (c.z - player.z) * PX_PER_M;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      ctx.fillStyle = '#7dff9a';
      ctx.fillRect(dx - 4, dz - 3, 8, 6);
    }

    for (const p of people) {
      const dx = (p.x - player.x) * PX_PER_M, dz = (p.z - player.z) * PX_PER_M;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      ctx.fillStyle = p.police ? (p.state === 'chase' ? '#ff3b3b' : '#4f8dff')
        : p.state === 'fight' ? '#ff3b3b' : p.state === 'down' || p.state === 'rising' ? '#777' : p.state === 'flee' ? '#ffd166' : '#ffffff';
      ctx.beginPath();
      ctx.arc(dx, dz, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#000';
      ctx.stroke();
    }

    // Job markers and the current goal. Anything off the map is pinned to the rim.
    const rim = (w / 2 - 12) / scale;
    for (const m of markers) {
      let dx = (m.x - player.x) * PX_PER_M, dz = (m.z - player.z) * PX_PER_M;
      const d = Math.hypot(dx, dz);
      const off = d > rim;
      if (off && !m.goal) continue;
      if (off) { dx *= rim / d; dz *= rim / d; }
      ctx.fillStyle = m.colour;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (off) {
        const a = Math.atan2(dz, dx);
        ctx.moveTo(dx + Math.cos(a) * 9, dz + Math.sin(a) * 9);
        ctx.lineTo(dx + Math.cos(a + 2.4) * 8, dz + Math.sin(a + 2.4) * 8);
        ctx.lineTo(dx + Math.cos(a - 2.4) * 8, dz + Math.sin(a - 2.4) * 8);
        ctx.closePath();
      } else {
        ctx.arc(dx, dz, 7, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      if (m.letter && !off) {
        ctx.save();
        ctx.translate(dx, dz);
        ctx.rotate(-turn);
        ctx.fillStyle = '#000';
        ctx.font = 'bold 10px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.letter, 0, 0.5);
        ctx.restore();
      }
    }

    // The player: an arrow pointing the way they're facing.
    ctx.rotate(Math.atan2(Math.cos(heading), Math.sin(heading)));
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(-6, 6);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-6, -6);
    ctx.closePath();
    ctx.fillStyle = '#ff3fa4';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
    ctx.restore();

    // Keep the N on the rim, pointing at real north as the map turns.
    const a = -Math.PI / 2 + turn;
    this.north.style.left = `${50 + Math.cos(a) * 42}%`;
    this.north.style.top = `${50 + Math.sin(a) * 42}%`;
  }
}
