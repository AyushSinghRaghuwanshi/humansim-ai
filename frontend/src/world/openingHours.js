import hoursByKind from './openingHours.json' with { type: 'json' };

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function openingHours(building) {
  const range = hoursByKind[building?.kind];
  if (!range) return null;
  const number = Number(building.id.replace('bld_', ''));
  return { start: range[0], end: range[1], closedDay: number % 5 === 0 ? Math.floor(number / 5) % 5 : -1 };
}

export function isOpen(hours, minute) {
  if (!hours) return true;
  const weekday = Math.floor(minute / 1440) % 7;
  const local = minute % 1440;
  return weekday !== hours.closedDay && local >= hours.start && local < hours.end;
}

export function minutesToClose(hours, minute) {
  if (!hours) return null;
  return isOpen(hours, minute) ? hours.end - minute % 1440 : 0;
}

export function formatHours(hours) {
  const time = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
  return `${time(hours.start)}–${time(hours.end)}${hours.closedDay >= 0 ? ` · Closed ${DAYS[hours.closedDay]}` : ''}`;
}

export function hoursByNode(layout) {
  if (layout.theme !== 'british') return new Map();
  const buildings = new Map(layout.buildings.map((b) => [b.id, b]));
  return new Map(layout.destinations.map((d) => [d.node, openingHours(buildings.get(d.building))]).filter(([, hours]) => hours));
}
