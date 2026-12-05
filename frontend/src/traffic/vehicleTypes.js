// The town's vehicle types: dimensions, side-profile key points for the procedural models,
// paint pools and how common each type is. Plain data, so the fleet registry and its tests
// can use it without Three.js.
//
// Coordinates are metres in the vehicle's own frame: +z forward, +x towards the driver's side,
// +y up, origin on the ground at the middle of the body's length. The axles sit at
// +-wheelbase/2, moved forward by `axle` (vans have a short nose and a long tail).
//
// Profile keys (all heights from the ground):
//   sill: bottom of the bodywork; bumper: top of the vertical nose/tail faces (lamps go there);
//   hood: front edge of the bonnet; belt: window line; deck: rear deck/tailgate top;
//   roof: roof height; ws: [z at windscreen base, z at roof front]; rear: [z at roof back,
//   z at rear-window base]; nose / tail: how far the bonnet / boot slopes back from the ends.
//   cabin: 'glass' (see-through greenhouse over a car body) or 'box' (painted box, glass
//   panels on top: vans, ambulance).

export const VEHICLE_TYPES = {
  hatchback: {
    label: 'Hatchback', length: 3.95, width: 1.74, wheelbase: 2.5, wheel: 0.31, tyre: 0.2,
    sill: 0.24, bumper: 0.62, hood: 0.78, belt: 0.92, deck: 0.94, roof: 1.47,
    ws: [0.62, -0.18], rear: [-1.6, -1.9], nose: 0.42, tail: 0.1, cabin: 'glass', seatY: 0.02, driverZ: -0.25,
    paint: 'everyday', weight: 18, parkWeight: 22,
  },
  sedan: {
    label: 'Sedan', length: 4.6, width: 1.8, wheelbase: 2.72, wheel: 0.32, tyre: 0.215,
    sill: 0.25, bumper: 0.63, hood: 0.8, belt: 0.94, deck: 0.98, roof: 1.45,
    ws: [0.78, -0.12], rear: [-1.0, -1.58], nose: 0.5, tail: 0.32, cabin: 'glass', seatY: 0.02, driverZ: -0.2,
    paint: 'everyday', weight: 22, parkWeight: 24,
  },
  suv: {
    label: 'SUV', length: 4.6, width: 1.9, wheelbase: 2.75, wheel: 0.37, tyre: 0.24,
    sill: 0.42, bumper: 0.86, hood: 1.04, belt: 1.15, deck: 1.17, roof: 1.78,
    ws: [0.86, 0.12], rear: [-2.02, -2.16], nose: 0.4, tail: 0.08, cabin: 'glass', seatY: 0.22, driverZ: -0.05,
    paint: 'everyday', weight: 16, parkWeight: 18,
  },
  sports: {
    label: 'Sports car', length: 4.35, width: 1.88, wheelbase: 2.55, wheel: 0.33, tyre: 0.26,
    sill: 0.2, bumper: 0.5, hood: 0.66, belt: 0.82, deck: 0.86, roof: 1.22,
    ws: [0.55, -0.42], rear: [-1.0, -1.85], nose: 0.65, tail: 0.15, cabin: 'glass', seatY: -0.12, driverZ: -0.55,
    paint: 'bright', weight: 5, parkWeight: 3,
  },
  luxury: {
    label: 'Luxury saloon', length: 5.05, width: 1.9, wheelbase: 3.05, wheel: 0.35, tyre: 0.23,
    sill: 0.28, bumper: 0.68, hood: 0.86, belt: 1.0, deck: 1.03, roof: 1.5,
    ws: [0.82, -0.12], rear: [-1.2, -1.78], nose: 0.45, tail: 0.32, cabin: 'glass', seatY: 0.05, driverZ: -0.2,
    paint: 'dark', weight: 5, parkWeight: 5,
  },
  pickup: {
    label: 'Pickup', length: 5.3, width: 1.95, wheelbase: 3.2, wheel: 0.38, tyre: 0.26,
    sill: 0.46, bumper: 0.95, hood: 1.12, belt: 1.18, deck: 1.18, roof: 1.86,
    ws: [1.05, 0.38], rear: [-0.62, -0.66], nose: 0.32, tail: 0.04, cabin: 'glass', bed: -0.72, seatY: 0.26, driverZ: 0.15,
    paint: 'everyday', weight: 7, parkWeight: 8,
  },
  delivery_van: {
    label: 'Delivery van', length: 5.6, width: 2.0, wheelbase: 3.45, wheel: 0.36, tyre: 0.24,
    sill: 0.36, bumper: 0.82, hood: 1.08, belt: 1.25, deck: 2.36, roof: 2.42,
    ws: [1.75, 1.3], rear: [-2.8, -2.8], nose: 0.4, tail: 0.02, cabin: 'box', cabBack: 0.55, axle: 0.25, seatY: 0.38, driverZ: 0.95,
    paint: 'fleet', weight: 6, parkWeight: 5,
  },
  small_van: {
    label: 'Small van', length: 4.45, width: 1.84, wheelbase: 2.75, wheel: 0.32, tyre: 0.21,
    sill: 0.3, bumper: 0.72, hood: 0.94, belt: 1.06, deck: 1.78, roof: 1.84,
    ws: [0.95, 0.25], rear: [-2.2, -2.2], nose: 0.45, tail: 0.02, cabin: 'box', cabBack: -0.35, axle: 0.12, seatY: 0.2, driverZ: 0.05,
    paint: 'fleet', weight: 7, parkWeight: 8,
  },
  taxi: {
    label: 'Taxi', length: 4.7, width: 1.82, wheelbase: 2.78, wheel: 0.32, tyre: 0.215,
    sill: 0.25, bumper: 0.63, hood: 0.8, belt: 0.94, deck: 0.98, roof: 1.46,
    ws: [0.8, -0.12], rear: [-1.02, -1.62], nose: 0.5, tail: 0.32, cabin: 'glass', seatY: 0.02, driverZ: -0.2,
    paint: 'taxi', weight: 7, parkWeight: 3, roofSign: true,
  },
  police: {
    label: 'Police car', length: 4.85, width: 1.86, wheelbase: 2.86, wheel: 0.34, tyre: 0.23,
    sill: 0.26, bumper: 0.65, hood: 0.82, belt: 0.96, deck: 1.0, roof: 1.48,
    ws: [0.82, -0.1], rear: [-1.08, -1.66], nose: 0.5, tail: 0.32, cabin: 'glass', seatY: 0.03, driverZ: -0.2,
    paint: 'police', emergency: true, lightBar: true, weight: 0, parkWeight: 0,
  },
  ambulance: {
    label: 'Ambulance', length: 5.9, width: 2.04, wheelbase: 3.6, wheel: 0.38, tyre: 0.25,
    sill: 0.4, bumper: 0.86, hood: 1.12, belt: 1.3, deck: 2.6, roof: 2.68,
    ws: [1.85, 1.38], rear: [-2.95, -2.95], nose: 0.38, tail: 0.02, cabin: 'box', cabBack: 0.62, axle: 0.3, seatY: 0.42, driverZ: 1.05,
    paint: 'ambulance', emergency: true, weight: 0, parkWeight: 0,
  },
};

export const TYPE_NAMES = Object.keys(VEHICLE_TYPES);

// Paint pools: ordinary cars are mostly white, grey, silver and black, with some colour.
export const PAINTS = {
  everyday: [
    ['#e9e9e6', 14], ['#b9bcbf', 12], ['#7d8186', 10], ['#1d1f22', 12], ['#2b3e63', 7], ['#7c1c1f', 6],
    ['#b8352b', 5], ['#2f5a46', 4], ['#c9b79a', 4], ['#5d7891', 4], ['#3c3f45', 6], ['#d2a43a', 2], ['#5b2f4f', 2],
  ],
  bright: [['#c4161c', 5], ['#f2c230', 3], ['#1f5fbf', 3], ['#e7e7e7', 2], ['#141414', 3], ['#e26a1c', 2], ['#3f8f3a', 1]],
  dark: [['#141518', 6], ['#2a2d33', 4], ['#4c4f55', 3], ['#1b2638', 3], ['#e4e2dc', 2], ['#4a3b33', 1]],
  fleet: [['#f2f2ee', 10], ['#d9dadb', 4], ['#2a4f86', 2], ['#9e1f24', 1], ['#3d6b4d', 1], ['#e9c33d', 1]],
  taxi: [['#f1c20f', 1]],
  police: [['#f3f4f6', 1]],
  ambulance: [['#f6f6f2', 1]],
};

export function pickWeighted(entries, r) {
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let x = r * total;
  for (const [value, w] of entries) {
    x -= w;
    if (x < 0) return value;
  }
  return entries[entries.length - 1][0];
}

export function paintFor(type, r) {
  return pickWeighted(PAINTS[VEHICLE_TYPES[type].paint], r);
}

// Half the width: how far the body reaches either side of the vehicle's centre line.
export const halfWidth = (type) => VEHICLE_TYPES[type].width / 2;
