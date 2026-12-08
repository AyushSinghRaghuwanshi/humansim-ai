// Gestures two people make together: a handshake, a hug, a wave. A Gesture moves the pair as one.
// The resident steps in (or out) to the right distance, walking rather than sliding. Both face
// each other, and both bodies are given the same gesture and time, so the hands meet. Where the
// hands go is worked out from the two bodies themselves (Person.poseGesture): the right hands
// meet between the two right shoulders, and in a hug each pair of hands goes round the other
// person's back.
import * as THREE from 'three';

export const GESTURES = {
  // gap: how far apart the two stand (between their centres), side: how far each stands to the
  // other's left (so in a hug the heads pass beside each other), back: where the resident steps
  // back to afterwards, length: seconds of the gesture itself.
  handshake: { gap: 0.72, back: null, length: 2.6 },
  hug: { gap: 0.34, side: 0.13, back: 0.8, length: 3.4 },
  wave: { gap: null, back: null, length: 2.4 },
};
const STEP_SPEED = 0.9; // metres a second, stepping in or back
const MOST_STEPPING = 2.5; // seconds before giving up on reaching the spot

// a, b: { body: Person, position: Vector3, face(yaw) }. b is the one who steps in; a stays put.
export class Gesture {
  constructor(kind, a, b) {
    this.kind = kind;
    this.spec = GESTURES[kind];
    Object.assign(this, { a, b });
    this.phase = this.spec.gap ? 'in' : 'act';
    this.t = 0;
    this.stepping = 0;
    this.finished = new Promise((resolve) => { this.resolve = resolve; });
    // The line they face along is fixed at the start.
    this.yaw = Math.atan2(b.position.x - a.position.x, b.position.z - a.position.z);
  }

  // Where b should stand, `gap` in front of a and `side` to a's left.
  spot(gap) {
    const { a } = this;
    const side = this.spec.side ?? 0;
    return {
      x: a.position.x + Math.sin(this.yaw) * gap + Math.cos(this.yaw) * side,
      z: a.position.z + Math.cos(this.yaw) * gap - Math.sin(this.yaw) * side,
    };
  }

  // The partner's centre is ignored while touching (they would otherwise push each other apart).
  isPartner(collider) {
    return Math.hypot(collider.x - this.b.position.x, collider.z - this.b.position.z) < 0.05
      || Math.hypot(collider.x - this.a.position.x, collider.z - this.a.position.z) < 0.05;
  }

  get distance() {
    return Math.hypot(this.b.position.x - this.a.position.x, this.b.position.z - this.a.position.z);
  }

  // Each frame, before the two bodies are updated. False once it is over.
  update(dt) {
    if (this.phase === 'done') return false;
    const { a, b } = this;
    a.face(this.yaw);
    b.face(this.yaw + Math.PI);
    if (this.phase === 'in' || this.phase === 'back') {
      const want = this.spot(this.phase === 'in' ? this.spec.gap : this.spec.back);
      const to = new THREE.Vector3(want.x - b.position.x, 0, want.z - b.position.z);
      const off = to.length();
      this.stepping += dt;
      if (off < 0.02 || this.stepping > MOST_STEPPING) {
        b.body.forcedSpeed = null;
        if (this.phase === 'back') return this.end();
        this.phase = 'act';
      } else {
        // Walking forwards on the way in, stepping backwards on the way out.
        b.position.addScaledVector(to.normalize(), Math.min(STEP_SPEED * dt, off));
        b.body.forcedSpeed = this.phase === 'in' ? STEP_SPEED : -STEP_SPEED;
        return true;
      }
    }
    this.t += dt / this.spec.length;
    const t = Math.min(this.t, 1);
    a.body.gesture = { kind: this.kind, t, partner: b.body };
    b.body.gesture = { kind: this.kind, t, partner: a.body };
    if (t < 1) return true;
    a.body.gesture = b.body.gesture = null;
    if (this.spec.back) {
      this.phase = 'back';
      this.stepping = 0;
      return true;
    }
    return this.end();
  }

  // Stopped early (the conversation was cut short) or over: both let go.
  end() {
    this.phase = 'done';
    this.a.body.gesture = this.b.body.gesture = null;
    this.b.body.forcedSpeed = null;
    this.resolve();
    return false;
  }
}

// How strongly a gesture is held at time t (0 → 1): eased in over `rise`, held, eased out over `fall`.
export function envelope(t, rise, fall) {
  const s = (x) => x * x * (3 - 2 * x);
  if (t < rise) return s(t / rise);
  if (t > 1 - fall) return s(Math.max(0, (1 - t) / fall));
  return 1;
}

// Where the hands go, in world space, for a body (`me`) doing `kind` with `partner`, both
// Person. Returns [{ hand: 'right'|'left', target, pole, weight }]; pole is the way the elbow points.
export function handTargets(kind, t, me, partner) {
  const turn = me.object3d.getWorldQuaternion(new THREE.Quaternion());
  const left = new THREE.Vector3(1, 0, 0).applyQuaternion(turn); // the model's x is its left
  const right = left.clone().negate();
  const down = new THREE.Vector3(0, -1, 0);
  if (kind === 'handshake') {
    const weight = envelope(t, 0.2, 0.18);
    const clasp = me.bones.rUpper.getWorldPosition(new THREE.Vector3())
      .add(partner.bones.rUpper.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    clasp.y -= 0.44 * (me.height + partner.height) / 2;
    // Three pumps while the hands are joined.
    if (t > 0.3 && t < 0.75) clasp.y += 0.05 * Math.sin(((t - 0.3) / 0.45) * Math.PI * 6);
    return [{ hand: 'right', target: clasp, pole: down.clone().addScaledVector(right, 0.7), weight }];
  }
  if (kind === 'hug') {
    const weight = envelope(t, 0.22, 0.2);
    const partnerTurn = partner.object3d.getWorldQuaternion(new THREE.Quaternion());
    const partnerForward = new THREE.Vector3(0, 0, 1).applyQuaternion(partnerTurn);
    const back = partner.bones.spine.getWorldPosition(new THREE.Vector3()).addScaledVector(partnerForward, -0.07);
    // Each hand goes round the side to the near corner of their back (within reach, so the elbow
    // bends out to the side and the forearm wraps round): one high round the shoulders, the other
    // lower round the waist, so the two people's arms never meet on the same side.
    return [
      { hand: 'right', target: back.clone().addScaledVector(right, 0.09).add(new THREE.Vector3(0, 0.13, 0)), pole: right.clone().addScaledVector(down, 0.3), weight },
      { hand: 'left', target: back.clone().addScaledVector(left, 0.09).add(new THREE.Vector3(0, -0.1, 0)), pole: left.clone().addScaledVector(down, 0.5), weight },
    ];
  }
  return [];
}
