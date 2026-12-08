import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { VEHICLE_TYPES } from './vehicleTypes.js';

// Procedural vehicle models, built once per type from the side-profile numbers in
// vehicleTypes.js. Each type gives:
//   body  - one merged geometry with a `color` and a `paintMask` attribute: parts with mask 1
//           take the vehicle's paint (instance colour), mask 0 parts keep their own colour
//           (bumpers, grille, tyres' arches, interior, livery);
//   glass - the see-through greenhouse or the window panels;
//   lamps - where each lamp sits: [{kind, matrix}] in vehicle space;
//   wheels, door and seat placement.
// The shapes are side profiles extruded across the width with a rounded bevel, plus a
// narrower glass cabin and a roof, so every type has its own silhouette.

function prepare(geometry, colour, mask) {
  let g = geometry.index ? geometry.toNonIndexed() : geometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const c = new THREE.Color(colour);
  const colours = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  g.setAttribute('paintMask', new THREE.BufferAttribute(new Float32Array(n).fill(mask), 1));
  return g;
}

const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

// Taper a cross-section and transform its existing bevel normals with the same curve.
function taperWidth(geometry, axis, start, end, amount, noseAndTail = false) {
  const vertices = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i);
    const along = axis === 'z' ? vertices.getZ(i) : vertices.getY(i);
    const value = noseAndTail ? Math.abs(along) : along;
    const t = THREE.MathUtils.clamp((value - start) / (end - start), 0, 1);
    const scale = 1 - amount * t * t * (3 - 2 * t);
    const gradient = -amount * 6 * t * (1 - t) / (end - start) * (noseAndTail ? Math.sign(along) : 1);
    const nx = normals.getX(i) / scale;
    const ny = normals.getY(i) - (axis === 'y' ? nx * x * gradient : 0);
    const nz = normals.getZ(i) - (axis === 'z' ? nx * x * gradient : 0);
    const length = Math.hypot(nx, ny, nz) || 1;
    normals.setXYZ(i, nx / length, ny / length, nz / length);
    vertices.setX(i, x * scale);
  }
  return geometry;
}

// Extrude a side profile (points in (z, y)) across the width, centred on x = 0.
function extrudeProfile(outline, width, { bevel = 0.04, bevelSegments = 2, curveSegments = 8 } = {}) {
  const depth = Math.max(0.01, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(outline, {
    depth, steps: 1, curveSegments,
    bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2); // shape x -> vehicle z, extrusion -> vehicle x
  return g;
}

// A flat panel in the side plane (points in (z, y)) at x, `thickness` thick.
function sidePanel(points, x, thickness = 0.012) {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  g.translate(0, 0, -thickness / 2);
  g.rotateY(-Math.PI / 2);
  g.translate(x, 0, 0);
  return g;
}

// A strip of given width (in the side plane) along the line a -> b, at x.
function strip([az, ay], [bz, by], width, x, thickness = 0.03) {
  const dz = bz - az, dy = by - ay;
  const len = Math.hypot(dz, dy);
  const nz = (-dy / len) * width / 2, ny = (dz / len) * width / 2;
  return sidePanel([[az - nz, ay - ny], [bz - nz, by - ny], [bz + nz, by + ny], [az + nz, ay + ny]], x, thickness);
}

// The panel of glass across the vehicle along the line a -> b (windscreen, rear window).
function crossPanel([az, ay], [bz, by], width, thickness = 0.02) {
  const len = Math.hypot(bz - az, by - ay);
  const g = new THREE.BoxGeometry(width, thickness, len);
  g.rotateX(-Math.atan2(by - ay, bz - az));
  g.translate(0, (ay + by) / 2, (az + bz) / 2);
  return g;
}

function axles(spec) {
  const shift = spec.axle ?? 0;
  return [spec.wheelbase / 2 + shift, -spec.wheelbase / 2 + shift];
}

// The lower bodywork outline, with arches cut round the wheels.
function bodyOutline(spec) {
  const L = spec.length, F = L / 2, R = -L / 2;
  const { sill, bumper, hood, belt, deck, roof, nose, tail } = spec;
  const [wsBase, wsTop] = spec.ws;
  const [rearTop, rearBase] = spec.rear;
  const top = [];
  top.push([F, sill + 0.1], [F, bumper], [F - Math.min(0.1, nose * 0.3), bumper + (hood - bumper) * 0.7], [F - nose, hood]);
  if (spec.cabin === 'box') {
    // Vans: up the windscreen and over a tall roof; a box body may stand taller than the cab.
    const cabRoof = spec.cabRoof ?? roof;
    top.push([wsBase, belt], [wsTop, cabRoof - 0.07], [wsTop - 0.14, cabRoof]);
    if (cabRoof < roof - 0.05) top.push([spec.cabBack + 0.08, cabRoof], [spec.cabBack, roof - 0.04], [spec.cabBack - 0.1, roof]);
    top.push([R + 0.08, roof], [R, roof - 0.08]);
  } else {
    top.push([wsBase, belt]);
    if (spec.bed !== undefined) {
      const floor = spec.sill + 0.34;
      top.push([spec.bed + 0.02, belt], [spec.bed, belt], [spec.bed - 0.02, floor], [R + 0.03, floor]);
    } else {
      top.push([rearBase, deck - (deck - belt) * 0.3]);
      if (rearBase - (R + tail) > 0.05) top.push([R + tail, deck]);
      top.push([R + 0.03, deck - 0.04]);
    }
    top.push([R, Math.max(bumper, Math.min(deck - 0.06, bumper + 0.12))]);
  }
  top.push([R, sill + 0.1]);
  const shape = new THREE.Shape();
  shape.moveTo(top[0][0], top[0][1]);
  if (spec.cabin === 'glass' && spec.bed === undefined) {
    // Cars: a smooth curve over the nose, bonnet, boot and tail instead of flat facets. The
    // curve passes through the same key points, so the cabin still sits on the beltline.
    shape.lineTo(top[1][0], top[1][1]);
    shape.splineThru(top.slice(2, -1).map(([z, y]) => new THREE.Vector2(z, y)));
    shape.lineTo(top.at(-1)[0], top.at(-1)[1]);
  } else for (const [z, y] of top.slice(1)) shape.lineTo(z, y);
  shape.lineTo(R + 0.12, sill);
  const [front, back] = axles(spec);
  for (const wz of [back, front]) {
    const ra = spec.wheel + 0.07;
    const t0 = Math.asin(THREE.MathUtils.clamp((sill - spec.wheel) / ra, -0.95, 0.95));
    shape.lineTo(wz - ra * Math.cos(t0), sill);
    shape.absarc(wz, spec.wheel, ra, Math.PI - t0, t0, true);
  }
  shape.lineTo(F - 0.12, sill);
  shape.closePath();
  return shape;
}

const shapeOf = (points) => new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));

// Everything for one vehicle type at a detail level (0, 1, 2).
export function buildVehicleModel(typeName, detail = 1) {
  const spec = VEHICLE_TYPES[typeName];
  const L = spec.length, W = spec.width, F = L / 2, R = -L / 2;
  const { sill, bumper, hood, belt, deck, roof } = spec;
  const [wsBase, wsTop] = spec.ws;
  const [rearTop, rearBase] = spec.rear;
  const opts = {
    bevel: detail === 0 ? 0.03 : 0.085, bevelSegments: [1, 3, 4][detail], curveSegments: [5, 10, 16][detail],
  };
  const body = [];
  const glass = [];
  const paint = (g) => body.push(prepare(g, '#ffffff', 1));
  const trim = (g, colour) => body.push(prepare(g, colour, 0));
  const pane = (g) => glass.push(prepare(g, '#ffffff', 0));
  const dark = '#1c1e21', black = '#0f1012', chrome = '#c9ccd0', rubber = '#26282b';
  const tumble = spec.cabin === 'box' ? 0 : 0.11;
  const glassHalf = W / 2 - tumble;
  const endTaper = spec.cabin === 'box' || spec.bed !== undefined ? 0.07 : 0.14;
  const core = (g) => taperWidth(g, 'z', L * 0.3, F, endTaper, true);
  const cabinTaper = (g) => taperWidth(g, 'y', belt, roof, 0.13);

  paint(core(extrudeProfile(bodyOutline(spec), W, opts)));

  if (spec.cabin === 'glass') {
    // Greenhouse: see-through cabin on the beltline, a painted roof and pillars round it.
    const rearSill = spec.bed !== undefined ? belt : deck - (deck - belt) * 0.3;
    const cabin = [[wsBase - 0.02, belt - 0.02], [wsTop, roof - 0.06], [rearTop, roof - 0.06], [rearBase + 0.02, rearSill - 0.02]];
    pane(cabinTaper(extrudeProfile(shapeOf(cabin), glassHalf * 2, { bevel: 0.025, bevelSegments: 1, curveSegments: 1 })));
    paint(cabinTaper(extrudeProfile(shapeOf([[wsTop + 0.05, roof - 0.075], [wsTop - 0.08, roof], [rearTop + 0.08, roof], [rearTop - 0.05, roof - 0.075]]),
      glassHalf * 2 + 0.04, { bevel: 0.03, bevelSegments: opts.bevelSegments, curveSegments: 1 })));
    const pillarX = glassHalf + 0.006;
    for (const s of [-1, 1]) {
      paint(cabinTaper(strip([wsBase, belt], [wsTop, roof - 0.06], 0.09, s * pillarX)));
      paint(cabinTaper(strip([rearBase, rearSill], [rearTop, roof - 0.06], typeName === 'sports' ? 0.22 : 0.12, s * pillarX)));
      // B pillar (black) and the window-line trim.
      const bz = typeName === 'sports' ? null : (wsTop + rearTop) / 2 + 0.08;
      if (bz !== null) {
        const lean = (wsTop - wsBase) * 0.12;
        trim(cabinTaper(strip([bz + lean, belt], [bz, roof - 0.06], 0.085, s * pillarX)), black);
      }
      trim(strip([wsBase - 0.02, belt + 0.01], [rearBase, rearSill + 0.01], 0.03, s * (glassHalf + 0.03), 0.02), detail ? chrome : black);
      // Mirror on a short arm.
      paint(box(0.2, 0.12, 0.1, s * (W / 2 + 0.07), belt + 0.08, wsBase - 0.12));
    }
    if (detail >= 1) {
      // Interior: seats, headrests, dashboard and steering wheel, seen through the glass.
      const seat = spec.seatY + 0.42;
      const seatColour = typeName === 'luxury' ? '#5a4030' : typeName === 'taxi' ? '#2f3133' : '#3a3b3f';
      const fronts = [W / 2 - 0.52, -(W / 2 - 0.52)];
      for (const x of fronts) {
        trim(box(0.48, 0.12, 0.5, x, seat, spec.driverZ), seatColour);
        trim(box(0.46, 0.62, 0.11, x, seat + 0.32, spec.driverZ - 0.27).rotateX(0), seatColour);
        trim(box(0.24, 0.17, 0.09, x, seat + 0.72, spec.driverZ - 0.29), seatColour);
      }
      const rearRoom = spec.driverZ - 0.95;
      if (spec.bed === undefined && typeName !== 'sports' && rearRoom > rearBase + 0.25) {
        trim(box(W - 0.46, 0.12, 0.5, 0, seat, rearRoom), seatColour);
        trim(box(W - 0.46, 0.58, 0.11, 0, seat + 0.3, rearRoom - 0.27), seatColour);
      }
      trim(box(W - 0.3, 0.16, 0.34, 0, belt - 0.02, wsBase - 0.2), dark);
      const wheel = new THREE.TorusGeometry(0.17, 0.025, 6, [10, 14, 18][detail]).rotateX(-0.35);
      trim(wheel.translate(W / 2 - 0.52, belt + 0.03, wsBase - 0.42), black);
    }
  } else {
    // Vans and the ambulance: a painted box with glass panels on its surface.
    const cabRoof = spec.cabRoof ?? roof;
    pane(crossPanel([wsBase - 0.015, belt + 0.04], [wsTop - 0.015, cabRoof - 0.1], W - 0.26));
    const sideRear = spec.cabBack ?? wsTop - 0.7;
    for (const s of [-1, 1]) {
      pane(sidePanel([[wsBase - 0.08, belt + 0.06], [wsTop - 0.06, cabRoof - 0.12], [sideRear + 0.12, cabRoof - 0.12], [sideRear + 0.12, belt + 0.06]],
        s * (W / 2 + 0.008), 0.01));
      paint(box(0.08, 0.26, 0.14, s * (W / 2 + 0.08), belt + 0.12, wsBase - 0.05));
      trim(box(0.03, 0.22, 0.03, s * (W / 2 + 0.13), belt - 0.02, wsBase - 0.05), black);
    }
    if (typeName === 'small_van') {
      // Rear windows in the back doors and a sliding-door rail.
      pane(box(W - 0.5, 0.45, 0.012, 0, roof - 0.45, R - 0.008));
      for (const s of [-1, 1]) trim(box(0.02, 0.03, 1.6, s * (W / 2 + 0.006), roof - 0.28, sideRear - 0.9), dark);
    }
    if (detail >= 1) {
      const seat = spec.seatY + 0.42;
      for (const x of [W / 2 - 0.5, -(W / 2 - 0.5)]) {
        trim(box(0.5, 0.12, 0.5, x, seat, spec.driverZ), '#3a3b3f');
        trim(box(0.48, 0.66, 0.1, x, seat + 0.34, spec.driverZ - 0.27), '#3a3b3f');
      }
      trim(box(W - 0.3, 0.16, 0.36, 0, belt - 0.02, wsBase - 0.22), dark);
      trim(box(W - 0.1, cabRoof - belt - 0.1, 0.04, 0, (cabRoof + belt) / 2, sideRear + 0.05), dark); // bulkhead
    }
    // Rear doors' split line and handles.
    trim(box(0.02, roof - sill - 0.4, 0.012, 0, (roof + sill) / 2, R - 0.006), dark);
  }

  if (spec.bed !== undefined) {
    // Pickup: the bed's floor, inner walls and tailgate.
    const floor = sill + 0.34;
    trim(box(W - 0.16, 0.03, -spec.bed + R + 0.08, 0, floor + 0.015, (spec.bed + R) / 2), '#2d2f31');
    for (const s of [-1, 1]) trim(box(0.02, belt - floor, -spec.bed + R + 0.06, s * (W / 2 - 0.1), (belt + floor) / 2, (spec.bed + R) / 2), '#3b3d40');
    paint(box(W - 0.06, belt - floor + 0.02, 0.07, 0, (belt + floor) / 2, R + 0.05));
    for (const s of [-1, 1]) paint(box(0.08, belt - floor + 0.02, -spec.bed + R + 0.02, s * (W / 2 - 0.04), (belt + floor) / 2, (spec.bed + R) / 2));
    trim(box(W - 0.4, 0.04, 0.05, 0, belt + 0.02, spec.bed - 0.03), black);
  }

  // Bumpers, grille, number plates, door handles, arch liners.
  const bumperY = sill + 0.17;
  const heavy = spec.cabin === 'box' || spec.bed !== undefined || typeName === 'suv';
  const bumperColour = heavy ? '#2c2e31' : null;
  for (const [z, sign] of [[F, 1], [R, -1]]) {
    const g = core(box(W - 0.06, 0.17, 0.12, 0, bumperY, z + sign * 0.02));
    if (bumperColour) trim(g, bumperColour); else paint(g);
    const plateY = bumperY + (sign > 0 ? 0 : 0.18);
    trim(box(0.52, 0.12, 0.02, 0, plateY, z + sign * 0.085), sign > 0 ? '#e8e6dc' : '#dbc348');
    if (detail) {
      for (let i = 0; i < 7; i++) trim(box(0.032, 0.048, 0.004, (i - 3) * 0.058, plateY, z + sign * 0.097), '#343434');
    }
  }
  const grille = Math.min(W - 0.9, 1.0);
  trim(box(grille, Math.min(0.22, bumper - sill - 0.3), 0.03, 0, bumper - 0.17, F + 0.012), black);
  if (detail) for (let row = 0; row < 3; row++) {
    trim(box(grille - 0.07, 0.011, 0.012, 0, bumper - 0.205 + row * 0.03, F + 0.03), '#596269');
  }
  trim(box(W - 0.7, 0.025, 0.02, 0, bumper - 0.04, F + 0.012), detail ? chrome : dark);
  const handleZ = spec.cabin === 'box' ? spec.ws[0] - 0.75 : spec.driverZ - 0.1;
  for (const s of [-1, 1]) {
    trim(box(0.02, 0.035, 0.17, s * (W / 2 + 0.008), belt - 0.1, handleZ), detail ? chrome : dark);
    if (spec.cabin === 'glass' && typeName !== 'sports' && spec.bed === undefined) trim(box(0.02, 0.035, 0.17, s * (W / 2 + 0.008), belt - 0.1, handleZ - 1.0), detail ? chrome : dark);
    // Side skirt.
    trim(box(0.03, 0.07, L * 0.42, s * (W / 2 - 0.005), sill + 0.04, (axles(spec)[0] + axles(spec)[1]) / 2), rubber);
    if (detail && spec.cabin === 'glass') {
      const divider = handleZ - (typeName === 'sports' ? 0.56 : 0.42);
      trim(box(0.008, Math.max(0.1, belt - sill - 0.18), 0.015, s * (W / 2 + 0.003), (belt + sill) / 2, divider), '#252525');
      paint(box(0.027, 0.032, L * 0.54, s * (W / 2 - 0.002), belt - 0.18, 0));
      trim(box(0.012, 0.035, L * 0.44, s * (W / 2 + 0.004), sill + 0.16, 0.03), '#292a2b');
    }
  }

  // Livery and specials.
  if (typeName === 'police') {
    for (const s of [-1, 1]) {
      trim(box(0.02, belt - sill - 0.2, 2.3, s * (W / 2 + 0.004), (belt + sill) / 2 + 0.02, spec.driverZ - 0.45), '#14213d');
      trim(box(0.02, 0.07, L - 0.5, s * (W / 2 + 0.008), belt - 0.22, 0), '#2b62d9');
    }
    trim(box(1.0, 0.025, 0.75, 0, hood + 0.005, F - spec.nose - 0.25).rotateX(0.05), '#14213d');
    trim(box(1.15, 0.1, 0.26, 0, roof + 0.05, (wsTop + rearTop) / 2), '#202326'); // light bar
  } else if (typeName === 'ambulance') {
    for (const s of [-1, 1]) {
      trim(box(0.02, 0.2, L - 0.4, s * (W / 2 + 0.006), belt - 0.15, -0.1), '#c81e1e');
      trim(box(0.02, 0.09, L - 1.2, s * (W / 2 + 0.008), roof - 0.5, -0.5), '#1f8a4c');
      // A generic yellow-and-green chequered band (no emblems).
      for (let k = 0; k < Math.floor((spec.cabBack - R - 0.6) / 0.32); k++) {
        trim(box(0.02, 0.22, 0.32, s * (W / 2 + 0.01), belt + 0.16, R + 0.5 + k * 0.32), k % 2 ? '#2e9b4f' : '#f2d230');
        trim(box(0.02, 0.22, 0.32, s * (W / 2 + 0.01), belt + 0.38, R + 0.5 + k * 0.32), k % 2 ? '#f2d230' : '#2e9b4f');
      }
    }
    trim(box(W - 0.3, 0.2, 0.012, 0, bumper + 0.12, F - spec.nose + 0.02), '#c81e1e');
  } else if (typeName === 'taxi') {
    trim(box(0.62, 0.05, 0.27, 0, roof + 0.02, (wsTop + rearTop) / 2), '#1c1c1c');
    for (const s of [-1, 1]) {
      for (let k = 0; k < 10; k++) {
        trim(box(0.02, 0.05, 0.14, s * (W / 2 + 0.006), belt - 0.18 + (k % 2) * 0.05, spec.driverZ + 0.7 - k * 0.15), k % 2 ? '#141414' : '#f4f4f0');
      }
    }
  } else if (typeName === 'delivery_van') {
    for (const s of [-1, 1]) trim(box(0.02, 0.1, 2.6, s * (W / 2 + 0.006), roof - 0.55, -1.2), '#3a6ea5');
  } else if (typeName === 'sports') {
    paint(box(W - 0.3, 0.04, 0.24, 0, deck + 0.1, R + 0.22)); // spoiler
    for (const s of [-0.5, 0.5]) paint(box(0.05, 0.1, 0.06, s, deck + 0.05, R + 0.24));
  } else if (typeName === 'suv') {
    for (const s of [-1, 1]) trim(box(0.05, 0.04, Math.abs(rearTop - wsTop) + 0.2, s * (glassHalf - 0.08), roof + 0.04, (wsTop + rearTop) / 2), dark); // roof rails
  } else if (typeName === 'luxury' && detail >= 1) {
    trim(box(0.06, 0.12, 0.03, 0, hood + 0.06, F - spec.nose + 0.05), chrome); // bonnet ornament stand-in
  }

  // Lamps: unit boxes placed and scaled in vehicle space.
  const lamps = [];
  const lamp = (kind, w, h, d, x, y, z) => lamps.push({ kind, matrix: new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(w, h, d)) });
  const headY = bumper - 0.09, headW = heavy ? 0.3 : typeName === 'sports' ? 0.4 : 0.34;
  const tailY = spec.cabin === 'box' ? Math.min(roof - 0.6, bumper + 0.35) : Math.max(bumper - 0.08, Math.min(deck - 0.12, bumper + 0.05));
  for (const s of [-1, 1]) {
    const endX = W / 2 * (1 - endTaper);
    lamp('head', headW, 0.10, 0.04, s * (endX - 0.12 - headW / 2), headY, F + 0.01);
    lamp('ind' + (s > 0 ? 'L' : 'R'), 0.07, 0.058, 0.045, s * (endX - 0.07), headY, F - 0.01);
    if (spec.cabin === 'box') {
      lamp('tail', 0.14, 0.32, 0.05, s * (endX - 0.1), tailY, R - 0.01);
      lamp('ind' + (s > 0 ? 'L' : 'R'), 0.14, 0.1, 0.05, s * (endX - 0.1), tailY - 0.24, R - 0.01);
      lamp('rev', 0.14, 0.08, 0.05, s * (endX - 0.1), tailY + 0.21, R - 0.01);
    } else {
      lamp('tail', 0.34, 0.10, 0.045, s * (endX - 0.22), tailY, R - 0.01);
      lamp('ind' + (s > 0 ? 'L' : 'R'), 0.1, 0.058, 0.045, s * (endX - 0.11), tailY - 0.083, R - 0.01);
      lamp('rev', 0.12, 0.058, 0.045, s * (endX - 0.37), tailY - 0.083, R - 0.01);
    }
  }
  if (spec.lightBar) {
    const z = (wsTop + rearTop) / 2;
    lamp('beaconA', 0.42, 0.09, 0.2, 0.3, roof + 0.13, z);
    lamp('beaconB', 0.42, 0.09, 0.2, -0.3, roof + 0.13, z);
  }
  if (typeName === 'ambulance') {
    lamp('beaconA', 0.22, 0.12, 0.18, W / 2 - 0.2, roof + 0.07, spec.cabBack - 0.15);
    lamp('beaconB', 0.22, 0.12, 0.18, -(W / 2 - 0.2), roof + 0.07, spec.cabBack - 0.15);
    lamp('beaconB', 0.2, 0.1, 0.12, W / 2 - 0.2, roof + 0.06, R + 0.12);
    lamp('beaconA', 0.2, 0.1, 0.12, -(W / 2 - 0.2), roof + 0.06, R + 0.12);
  }
  if (spec.roofSign) lamp('sign', 0.56, 0.16, 0.22, 0, roof + 0.13, (wsTop + rearTop) / 2);

  const [frontAxle, rearAxle] = axles(spec);
  const wheelX = W / 2 - spec.tyre / 2 - 0.03;
  const wheels = [
    { x: wheelX, z: frontAxle, front: true }, { x: -wheelX, z: frontAxle, front: true },
    { x: wheelX, z: rearAxle, front: false }, { x: -wheelX, z: rearAxle, front: false },
  ];
  const doorHinge = spec.cabin === 'box' ? wsBase - 0.12 : wsBase - 0.08;
  const doorLength = spec.cabin === 'box' ? 0.95 : typeName === 'sports' ? 1.25 : 1.08;
  const doorTop = spec.cabin === 'box' ? (spec.cabRoof ?? roof) - 0.12 : roof - 0.08;
  return {
    type: typeName, spec,
    // Smooth shading across gently curved panels; sharp edges (trim, arches) stay crisp.
    body: toCreasedNormals(mergeGeometries(body), 0.62),
    glass: mergeGeometries(glass),
    lamps, wheels, wheelRadius: spec.wheel, tyreWidth: spec.tyre,
    door: { hinge: new THREE.Vector3(W / 2 - 0.02, sill + 0.06, doorHinge), length: doorLength, height: belt - sill - 0.08,
      glassHeight: doorTop - belt - 0.04, glassInset: tumble },
    seat: { x: W / 2 - 0.52 + (spec.cabin === 'box' ? 0.02 : 0), y: spec.seatY, z: spec.driverZ },
  };
}

// One wheel, radius 1 and width 1 along x: scaled per type by the instance matrix.
export function buildWheel(detail = 1) {
  const segments = [10, 12, 20][detail];
  const parts = [];
  const profile = detail === 0
    ? [[0.64, -0.5], [0.94, -0.5], [1.0, -0.3], [1.0, 0.3], [0.94, 0.5], [0.64, 0.5]]
    : [[0.64, -0.5], [0.86, -0.5], [0.96, -0.43], [1.0, -0.25], [1.0, 0.25], [0.96, 0.43], [0.86, 0.5], [0.64, 0.5]];
  parts.push(prepare(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments).rotateZ(Math.PI / 2), '#17181a', 0));
  for (const side of [-1, 1]) {
    // Recessed wheel face, hub and spokes on both sides (the same wheel goes on either side).
    parts.push(prepare(new THREE.CircleGeometry(0.66, segments).rotateY(side * Math.PI / 2).translate(side * 0.3, 0, 0), '#4a4e54', 0));
    parts.push(prepare(new THREE.CylinderGeometry(0.2, 0.22, 0.08, 8, 1, true).rotateZ(Math.PI / 2).translate(side * 0.35, 0, 0), '#c7cacf', 0));
    if (detail >= 1) {
      for (let k = 0; k < 5; k++) {
        const spoke = new THREE.BoxGeometry(0.075, 0.48, detail === 1 ? 0.13 : 0.095)
          .translate(side * 0.38, 0.36, 0).rotateX((k / 5) * Math.PI * 2);
        parts.push(prepare(spoke, '#b5b9be', 0));
      }
      parts.push(prepare(new THREE.CircleGeometry(0.47, segments).rotateY(side * Math.PI / 2)
        .translate(side * 0.315, 0, 0), '#656668', 0));
    }
    if (detail >= 2) parts.push(prepare(new THREE.TorusGeometry(0.64, 0.035, 3, segments).rotateY(Math.PI / 2).translate(side * 0.34, 0, 0), '#c7cacf', 0));
  }
  return mergeGeometries(parts);
}

// A door panel, 1 x 1 in (height, length) with the hinge at the origin; scaled per type.
export function buildDoor() {
  return mergeGeometries([
    prepare(new THREE.BoxGeometry(0.06, 1, 1).translate(-0.02, 0.5, -0.5), '#ffffff', 1),
    prepare(new THREE.BoxGeometry(0.03, 0.04, 0.16).translate(0.02, 0.86, -0.78), '#9a9ea3', 0),
  ]);
}

export function buildDoorGlass() {
  return prepare(new THREE.BoxGeometry(0.02, 1, 1).translate(-0.02, 0.5, -0.5), '#ffffff', 0);
}

// Vertex colours, multiplied by the instance colour only where paintMask is 1.
export function paintedMaterial(MaterialClass, params) {
  const material = new MaterialClass({ vertexColors: true, ...params });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float paintMask;')
      .replace('vColor.rgb *= instanceColor.rgb;', 'vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, paintMask );');
  };
  material.customProgramCacheKey = () => 'vehicle-paint-mask';
  return material;
}
