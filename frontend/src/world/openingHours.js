import hoursByKind from './openingHours.json' with { type: 'json' };

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function openingHours(building) {
  if (building?.opening_hours) return { week: building.opening_hours };
  const range = hoursByKind[building?.kind];
  if (!range) return null;
  const number = Number(building.id.replace('bld_', ''));
  return { start: range[0], end: range[1], closedDay: number % 5 === 0 ? Math.floor(number / 5) % 5 : -1 };
}

export function isOpen(hours, minute) {
  if (!hours) return true;
  const day = Math.floor(minute / 1440);
  const local = minute % 1440;
  return periodsOn(hours, day).some(([start, end]) => start <= local && local < end);
}

function periodsOn(hours, day) {
  const weekday = day % 7;
  if (hours.week) return hours.week[weekday];
  return weekday === hours.closedDay ? [] : [[hours.start, hours.end]];
}

export function minutesToClose(hours, minute) {
  if (!hours) return null;
  const day = Math.floor(minute / 1440);
  const local = minute % 1440;
  let end = periodsOn(hours, day).find(([start, finish]) => start <= local && local < finish)?.[1];
  if (end == null) return 0;
  let remaining = end - local;
  for (let offset = 1; offset <= 7; offset++) {
    if (end < 1440) return remaining;
    const first = periodsOn(hours, day + offset)[0];
    if (first?.[0] !== 0) return remaining;
    end = first[1];
    remaining += end;
  }
  return null;
}

export function formatHours(hours, minute = 0) {
  const time = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  if (hours.week) {
    const day = Math.floor(minute / 1440);
    const periods = periodsOn(hours, day);
    if (!periods.length) return `${DAYS[day % 7]} closed`;
    const ranges = periods.map(([start, end]) => `${time(start)}–${time(end)}`).join(', ');
    return `${DAYS[day % 7]} ${ranges}`;
  }
  return `${time(hours.start)}–${time(hours.end)}${hours.closedDay >= 0 ? ` · Closed ${DAYS[hours.closedDay]}` : ''}`;
}

export function hoursByNode(layout) {
  if (layout.theme !== 'british') return new Map();
  const buildings = new Map(layout.buildings.map((b) => [b.id, b]));
  return new Map(layout.destinations.map((d) => [d.node, openingHours(buildings.get(d.building))]).filter(([, hours]) => hours));
}
