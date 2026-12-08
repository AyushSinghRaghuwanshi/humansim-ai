export function tripTimes(direct, toCar, fromParking, walkSpeed) {
  return {
    walk: direct / walkSpeed,
    drive: (toCar + fromParking) / walkSpeed + direct / 8 + 16,
  };
}
