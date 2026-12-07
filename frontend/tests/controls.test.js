import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { CAMERA_DEFAULTS, ThirdPersonCamera } from '../src/camera/thirdPersonCamera.js';
import { GameplayInput } from '../src/player/gameplayInput.js';
import { advanceVelocity, cameraRelativeMovement } from '../src/player/movement.js';
import { Driving } from '../src/traffic/driving.js';
import { CollisionWorld } from '../src/world/collision.js';
import { townRingRoad } from '../src/world/ringRoad.js';

const near = (actual, expected, tolerance = 1e-8) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
};

function cameraAt(blockers = [], settings = {}) {
  const camera = new PerspectiveCamera();
  const view = new ThirdPersonCamera(camera, blockers, () => 0, { ...CAMERA_DEFAULTS, ...settings });
  view.yaw = 0;
  view.update(1 / 60, new Vector3());
  return { camera, view };
}

function inputSurface() {
  const page = new EventTarget();
  const browser = new EventTarget();
  let requests = 0;
  let exits = 0;
  const canvas = { requestPointerLock: () => { requests++; } };
  page.exitPointerLock = () => { exits++; page.pointerLockElement = null; };
  const states = [], deltas = [], errors = [];
  const input = new GameplayInput(canvas, {
    onCapture: (on) => states.push(on),
    onLook: (...delta) => deltas.push(delta),
    onError: (message) => errors.push(message),
  }, page, browser);
  const dispatch = (target, name, fields) => target.dispatchEvent(Object.assign(new Event(name, { cancelable: true }), fields));
  const lock = (element = canvas) => {
    page.pointerLockElement = element;
    dispatch(page, 'pointerlockchange');
  };
  return { canvas, page, browser, input, lock, dispatch, states, deltas, errors, requests: () => requests, exits: () => exits };
}

test('pointer lock gates look and keys, Escape clears input, and resuming ignores the first delta', () => {
  const ui = inputSurface();
  const move = (dx) => ui.dispatch(ui.page, 'mousemove', { movementX: dx, movementY: 0 });
  const key = (code) => ui.dispatch(ui.browser, 'keydown', { code });
  move(40);
  key('KeyW');
  assert.equal(ui.input.keys.size, 0);
  ui.input.capture();
  ui.input.capture();
  assert.equal(ui.requests(), 1);
  assert.equal(ui.input.captured, false);
  ui.lock();
  move(900);
  move(18);
  key('KeyW');
  assert.ok(ui.input.keys.has('KeyW'));
  key('Escape');
  assert.equal(ui.input.keys.size, 0);
  assert.equal(ui.exits(), 1);
  move(30);
  ui.input.capture();
  ui.lock();
  move(-1600);
  move(-11);
  assert.deepEqual(ui.states, [true, false, true]);
  assert.deepEqual(ui.deltas, [[18, 0], [-11, 0]]);
});

test('external unlock, blur, unsuccessful capture and a late lock leave gameplay paused', () => {
  const ui = inputSurface();
  ui.input.capture();
  ui.dispatch(ui.page, 'pointerlockerror');
  assert.equal(ui.errors.length, 1);
  ui.input.capture();
  ui.lock();
  ui.lock(null);
  ui.input.capture();
  ui.dispatch(ui.browser, 'blur');
  ui.lock();
  assert.equal(ui.exits(), 1);
  assert.deepEqual(ui.states, [true, false, false]);
});

test('camera orbits at rest through a full turn and looks in the direction the mouse moves', () => {
  const { camera, view } = cameraAt();
  const start = camera.position.clone();
  view.look(100, -50);
  view.update(1 / 60, new Vector3());
  const direction = camera.getWorldDirection(new Vector3());
  assert.ok(direction.x > 0);
  assert.ok(direction.y > -Math.sin(0.28));
  view.look(-100 + Math.PI * 2 / 0.0026, 50);
  view.update(1 / 60, new Vector3());
  near(camera.position.distanceTo(start), 0);
  view.look(0, 1e6);
  near(view.pitch, 1.23);
  view.look(0, -1e6);
  near(view.pitch, -0.38);
});

test('axis sensitivity and inversion are independent of follow damping', () => {
  const { view } = cameraAt([], { sensitivityX: 2, sensitivityY: 0.5, invertY: true });
  view.look(10, 20);
  near(view.yaw, -0.052);
  near(view.pitch, 0.28 - 0.022);
});

test('WASD matches the rendered camera at any yaw and diagonal input preserves speed', () => {
  const { camera, view } = cameraAt();
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 3]) {
    view.yaw = yaw;
    view.update(1 / 60, new Vector3());
    const forward = camera.getWorldDirection(new Vector3()).setY(0).normalize();
    const right = forward.clone().cross(new Vector3(0, 1, 0));
    near(cameraRelativeMovement(new Vector3(), yaw, 1, 0, 1).distanceTo(forward), 0);
    near(cameraRelativeMovement(new Vector3(), yaw, -1, 0, 1).distanceTo(forward.negate()), 0);
    near(cameraRelativeMovement(new Vector3(), yaw, 0, 1, 1).distanceTo(right), 0);
    near(cameraRelativeMovement(new Vector3(), yaw, 0, -1, 1).distanceTo(right.negate()), 0);
    near(cameraRelativeMovement(new Vector3(), yaw, 1, 1, 4.6).length(), 4.6);
  }
});

test('pedestrian acceleration, turns and stopping cover the same distance across frame rates', () => {
  const measure = (fps) => {
    const position = new Vector3(), velocity = new Vector3(), target = new Vector3();
    for (const [forward, yaw] of [[1, 0], [1, Math.PI / 2], [0, 0]]) {
      cameraRelativeMovement(target, yaw, forward, 0, 4.6);
      for (let i = 0; i < fps; i++) advanceVelocity(position, velocity, target, 1 / fps);
    }
    return { position, velocity };
  };
  const reference = measure(60);
  for (const fps of [30, 144]) {
    const result = measure(fps);
    near(result.position.distanceTo(reference.position), 0);
    near(result.velocity.distanceTo(reference.velocity), 0);
  }
});

test('camera stays in front of a wall immediately and recovers smoothly with no rotation drift', () => {
  const wall = new Box3(new Vector3(-1, 0, -3), new Vector3(1, 5, -2));
  const { camera, view } = cameraAt([wall]);
  view.look(Math.PI / 0.0026, 0);
  view.update(1 / 144, new Vector3());
  assert.ok(camera.position.z >= -1.78 - 1e-8);
  const obstructed = view.currentDistance;
  view.look(-Math.PI / 0.0026, 0);
  view.update(1 / 144, new Vector3());
  assert.ok(view.currentDistance > obstructed && view.currentDistance < 5.2);
  for (let i = 0; i < 120; i++) view.update(1 / 60, new Vector3());
  near(view.currentDistance, 5.2, 1e-5);
  near(view.yaw, 0);
});

test('camera stays clear when orbiting along a wall close to the follow point', () => {
  const wall = new Box3(new Vector3(0.1, 0, -10), new Vector3(3, 6, 10));
  const { view } = cameraAt([wall]);
  near(view.currentDistance, view.distance);
  view.look(-0.5 / 0.0026, 0);
  view.update(1 / 60, new Vector3());
  assert.ok(view.currentDistance < 0.25);
});

test('vehicle transition keeps the orbit and wheel zoom preference at different frame rates', () => {
  const results = [];
  for (const fps of [30, 60, 144]) {
    const { view } = cameraAt([], { cameraDistance: 6 });
    view.look(180, 12);
    const yaw = view.yaw, pitch = view.pitch;
    view.setDriving(true);
    for (let frame = 0; frame < 4 * fps; frame++) view.update(1 / fps, new Vector3(3, 0, 0));
    near(view.yaw, yaw);
    near(view.pitch, pitch);
    near(view.currentDistance, 8.4, 1e-6);
    view.setDriving(false);
    for (let frame = 0; frame < fps; frame++) view.update(1 / fps, new Vector3(3, 0, 0));
    results.push(view.currentDistance);
    near(view.settings.cameraDistance, 6);
  }
  near(results[0], results[2], 0.003);
});

function drivingScenario(wall = [], { bounded = true, roadHeightAt } = {}) {
  const car = { position: new Vector3(), heading: 0, speed: 0, parked: true };
  const player = { keys: new Set(), position: new Vector3(), velocity: new Vector3(), object3d: { rotation: {} }, radius: 0.35 };
  const steering = new Driving({
    player,
    traffic: { cars: [car], colliders: () => [] },
    npcs: { people: [], colliders: () => [] },
    collision: new CollisionWorld({ boxes: wall, circles: [] }, 100, 16, { bounded }),
    heightAt: () => 0.15,
    roadHeightAt,
    hud: { setSpeed() {} },
    sounds: { thump() {} },
  });
  steering.toggle();
  return { steering, player, car };
}

test('coasting cannot creep backwards and a stopped car transitions smoothly into reverse', () => {
  const { steering, player, car } = drivingScenario();
  car.speed = 0.03;
  steering.update(0.05);
  assert.equal(car.speed, 0);
  player.keys.add('KeyW');
  for (let i = 0; i < 60; i++) steering.update(1 / 60);
  assert.ok(car.speed > 6 && car.speed < 8);
  player.keys.delete('KeyW');
  player.keys.add('KeyS');
  let wasStopped = false;
  for (let i = 0; i < 60; i++) {
    steering.update(1 / 60);
    if (car.speed === 0) wasStopped = true;
  }
  assert.ok(wasStopped && car.speed < 0);
  steering.toggle();
  assert.equal(player.object3d.visible, true);
  assert.equal(player.position.y, 0.15);
});

test('vehicle collision stops forward progress and allows reversing away', () => {
  const { steering, player, car } = drivingScenario([{ x0: -5, x1: 5, z0: 5, z1: 5.1 }]);
  player.keys.add('KeyW');
  for (let i = 0; i < 60; i++) steering.update(1 / 30);
  assert.ok(car.position.z < 3);
  assert.ok(car.speed < 1);
  player.keys.delete('KeyW');
  player.keys.add('KeyS');
  for (let i = 0; i < 30; i++) steering.update(1 / 30);
  assert.ok(car.position.z < 1);
});

test('driving over the old town edge keeps speed and follows the road height', () => {
  const roadHeightAt = (_, z) => Math.max(0, z - 100) * 0.025;
  const { steering, player, car } = drivingScenario([], { bounded: false, roadHeightAt });
  car.position.z = 97;
  car.speed = 14;
  player.keys.add('KeyW');
  for (let frame = 0; frame < 45; frame++) steering.update(1 / 60);
  assert.ok(car.position.z > 107);
  assert.ok(car.speed > 14);
  assert.equal(car.damage, undefined);
  assert.equal(car.position.y, roadHeightAt(0, car.position.z));
  steering.getOut();
  assert.ok(player.position.distanceTo(car.position) < 3);
});

test('the steering controls can drive repeated laps and return to the same point', () => {
  const { steering, player, car } = drivingScenario([], { bounded: false });
  const { ring } = townRingRoad({ half_extent: 100, roads: [] });
  const start = ring.pointAt(0);
  car.position.set(start.x, 0, start.z);
  car.heading = Math.PI / 2;
  car.speed = 12;
  let progress = 0;
  for (let frame = 0; frame < 14500 && progress < ring.length * 2; frame++) {
    let closest = Infinity, next = progress;
    for (let s = progress; s <= progress + 3; s += 0.25) {
      const p = ring.pointAt(s);
      const distance = Math.hypot(p.x - car.position.x, p.z - car.position.z);
      if (distance < closest) { closest = distance; next = s; }
    }
    progress = next;
    assert.ok(closest < ring.width / 2 - 1);
    const target = ring.pointAt(progress + 6);
    const turn = Math.atan2(target.x - car.position.x, target.z - car.position.z) - car.heading;
    const angle = Math.atan2(Math.sin(turn), Math.cos(turn));
    player.keys.clear();
    if (car.speed < 12) player.keys.add('KeyW');
    if (Math.abs(angle) > 0.045) player.keys.add(angle > 0 ? 'KeyA' : 'KeyD');
    steering.update(1 / 60);
  }
  assert.ok(progress >= ring.length * 2);
  assert.ok(Math.hypot(car.position.x - start.x, car.position.z - start.z) < 1);
  assert.ok(car.speed > 11);
});

function occupiedCarScenario(x, z) {
  const { steering, player, car } = drivingScenario();
  steering.getOut();
  player.position.set(x, 0.15, z);
  const moves = [], driverMoves = [];
  let grip;
  player.body = {
    walkSpeed: 1.3,
    play(move) { moves.push(move); },
    moveLength() { return 0.9; },
    update() {},
    reset() {},
    gripOrigin(out) { out.copy(player.position); },
    gripWithRightHand(target, weight) { grip = { target: target.clone(), weight }; },
  };
  const occupant = {
    name: 'Driver', bravery: 0.3, timesHitByPlayer: 0, position: new Vector3(0.39, 0.04, -0.19),
    object3d: { rotation: {} },
    body: {
      play(move) { driverMoves.push(move); },
      moveLength() { return 0.6; },
      update() {},
      reset() {},
      braceForDrag() {},
      dragGrip(out) { out.copy(occupant.position).add(new Vector3(0.15, 1.1, 0)); },
    },
    runFrom() {},
  };
  car.parked = false;
  car.occupant = occupant;
  steering.traffic.ensureOccupant = () => car.occupant;
  const released = [];
  steering.npcs.releaseTrafficDriver = (driver) => released.push(driver);
  steering.npcs.witness = () => {};
  steering.fights = { heat: 0 };
  steering.hud.showDialogue = () => {};
  steering.toggle();
  return { steering, player, car, occupant, released, moves, driverMoves, grip: () => grip };
}

test('the player grips and pulls the seated driver before taking control of the car', () => {
  const { steering, player, car, occupant, released, moves, driverMoves, grip } = occupiedCarScenario(1.24, -0.13);
  const seat = occupant.position.clone();
  const atDoor = player.position.clone();
  assert.equal(player.object3d.visible, true);
  player.keys.add('KeyW');
  steering.update(0.38);
  assert.deepEqual(moves, ['pull']);
  assert.ok(car.doorSwing < -0.5);
  assert.deepEqual(occupant.position, seat);
  assert.ok(grip().weight > 0);
  steering.update(0.3);
  const driverTravel = occupant.position.x - seat.x;
  assert.ok(driverTravel > 0 && occupant.position.x < 1.88);
  near(player.position.x - atDoor.x, driverTravel);
  near(grip().target.x, occupant.position.x + 0.15);
  assert.equal(grip().weight, 1);
  assert.deepEqual(driverMoves, []);
  assert.equal(car.speed, 0);
  assert.equal(released.length, 0);
  steering.update(0.42);
  assert.deepEqual(driverMoves, ['stand']);
  assert.equal(player.object3d.visible, true);
  assert.equal(car.speed, 0);
  steering.update(0.26);
  assert.equal(car.doorSwing, 0);
  assert.equal(player.object3d.visible, false);
  assert.equal(released[0], occupant);
  assert.equal(car.occupant, null);
  steering.update(0.05);
  assert.ok(car.speed > 0);
  assert.equal(released.length, 1);
});

test('approaching from the passenger side goes around the bumper before pulling', () => {
  const { steering, player, car, occupant, moves } = occupiedCarScenario(-1.28, 0.5);
  const seat = occupant.position.clone();
  for (let frame = 0; frame < 180 && moves.length === 0; frame++) {
    steering.update(1 / 60);
    if (Math.abs(player.position.x) < 1.2) assert.ok(player.position.z >= 2.5);
    assert.equal(car.speed, 0);
    assert.deepEqual(occupant.position, seat);
  }
  assert.deepEqual(moves, ['pull']);
  near(player.position.x, 1.24);
});
