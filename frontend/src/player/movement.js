// Yaw locates the camera on its orbit. Forward points from the camera toward the player.
export function cameraRelativeMovement(out, yaw, forward, strafe, speed) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const length = Math.hypot(forward, strafe) || 1;
  return out.set(
    (cos * strafe - sin * forward) * speed / length,
    0,
    (-sin * strafe - cos * forward) * speed / length,
  );
}

// Integrate exponential acceleration over the frame, including the distance
// travelled while the velocity is still approaching its target.
export function advanceVelocity(position, velocity, target, dt) {
  const response = target.lengthSq() > 0 ? 10 : 14;
  const blend = -Math.expm1(-response * dt);
  position.addScaledVector(target, dt - blend / response);
  position.addScaledVector(velocity, blend / response);
  velocity.lerp(target, blend);
}
