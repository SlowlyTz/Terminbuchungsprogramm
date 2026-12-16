// Opening hours are local time in Germany, whatever time zone the server runs in.
const TIME_ZONE = 'Europe/Berlin';
const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const OPENS = 7 * 60;
const CLOSES = 19 * 60;

const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});

/** Local calendar day ("2026-12-16"), weekday (0 = Sunday) and minutes since midnight. */
export function localParts(date) {
  const p = Object.fromEntries(formatter.formatToParts(date).map(({ type, value }) => [type, value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return {
    day,
    weekday: new Date(`${day}T00:00:00Z`).getUTCDay(),
    minutes: Number(p.hour) * 60 + Number(p.minute),
  };
}

/** The instant at which clocks in Germany show the given day and "HH:mm". */
export function localDate(day, time) {
  const wanted = new Date(`${day}T${time}:00Z`);
  const shown = localParts(wanted);
  const offset = Date.parse(`${shown.day}T00:00:00Z`) + shown.minutes * 60_000 - wanted.getTime();
  return new Date(wanted.getTime() - offset);
}

/** Adds days to a calendar day string; independent of daylight saving time. */
export function addDays(day, count) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function withinOpeningHours(start, end) {
  const from = localParts(start);
  const to = localParts(end);
  return from.day === to.day && from.weekday >= 1 && from.weekday <= 5
    && from.minutes >= OPENS && to.minutes <= CLOSES;
}

function clock(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

export function formatDay(date) {
  const { day, weekday } = localParts(date);
  return `${WEEKDAYS[weekday]} ${day.slice(8)}.${day.slice(5, 7)}.`;
}

export function formatTimes(start, end) {
  return `${clock(localParts(start).minutes)}–${clock(localParts(end).minutes)} Uhr`;
}
