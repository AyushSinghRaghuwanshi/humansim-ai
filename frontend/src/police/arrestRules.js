export const MIN_ARREST_HITS = 3;

export function canArrest(punchesLanded, punchesTaken) {
  return punchesLanded >= MIN_ARREST_HITS && punchesLanded > punchesTaken;
}
