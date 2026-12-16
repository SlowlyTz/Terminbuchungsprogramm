import { ADMIN_HISTORY, MEETINGS, ROOMS } from './data.js';
import { addDays, formatDay, formatTimes, localDate, localParts, withinOpeningHours } from '../time.js';

const STATUS = { '+': 'angenommen', '-': 'abgelehnt' };
const HOUR = 60 * 60 * 1000;

function parsePeople(list = '', online) {
  return list.split(' ').filter(Boolean).map((entry) => ({
    user: entry.replace(/^[+-]/, ''),
    status: STATUS[entry[0]] ?? 'eingeladen',
    online,
  }));
}

/** The calendar day a number of working days before the given one. */
function workdaysBefore(day, count) {
  let result = day;
  while (count > 0) {
    result = addDays(result, -1);
    const weekday = new Date(`${result}T00:00:00Z`).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count--;
  }
  return result;
}

function period(day, time) {
  const [start, end] = time.split('-').map((value) => localDate(day, value));
  return { start, end };
}

/** Throws if the demo data breaks a rule that the application enforces. */
function checkMeetings(meetings) {
  const active = meetings.filter((meeting) => !meeting.cancelled);
  for (const meeting of active) {
    const fail = (reason) => { throw new Error(`Demo data: "${meeting.title}" ${meeting.start.toISOString()}: ${reason}`); };
    if (!withinOpeningHours(meeting.start, meeting.end)) fail('outside opening hours');
    const inRoom = meeting.people.filter((person) => !person.online).length + 1;
    if (!ROOMS[meeting.room][3] || inRoom > ROOMS[meeting.room][2]) fail('room inactive or too small');
    const attendees = (m) => [m.by, ...m.people.map((person) => person.user)];
    for (const other of active) {
      if (other === meeting || other.start >= meeting.end || other.end <= meeting.start) continue;
      if (other.room === meeting.room) fail(`room overlaps with "${other.title}"`);
      const twice = attendees(other).find((user) => attendees(meeting).includes(user));
      if (twice) fail(`${twice} also attends "${other.title}"`);
    }
  }
}

/** Expands the demo data for the week of `now`; pure, writes nothing. */
export function planDemo(now) {
  const { day: today, weekday } = localParts(now);
  const monday = addDays(today, weekday === 0 ? -6 : 1 - weekday);
  // Nothing in the history may lie in the future, so late entries move to earlier working days.
  const inPast = (day, time) => {
    let instant = localDate(day, time);
    while (instant >= now) {
      day = workdaysBefore(day < today ? day : today, 1);
      instant = localDate(day, time);
    }
    return instant;
  };
  const minutes = (index) => String((index * 17) % 60).padStart(2, '0');

  const meetings = [];
  MEETINGS.forEach((template, index) => {
    const people = [...parsePeople(template.invite, false), ...parsePeople(template.online, true)];
    const days = template.weeks.flatMap((week) => template.days.map((day) => addDays(monday, week * 7 + day - 1)));
    const seriesStart = workdaysBefore(days[0], 4);
    for (const day of days) {
      const createdAt = template.series
        ? inPast(seriesStart, `08:${minutes(index)}`)
        : inPast(workdaysBefore(day, 3 + (index % 4)), `${String(8 + (index % 4) * 2).padStart(2, '0')}:${minutes(index)}`);
      const changedAt = new Date(Math.min(createdAt.getTime() + 2 * HOUR, now.getTime() - 60_000));
      meetings.push({
        ...period(day, template.time),
        before: template.movedFrom ? period(day, template.movedFrom) : null,
        room: template.room,
        by: template.by,
        title: template.title,
        online: Boolean(template.online),
        cancelled: Boolean(template.cancelled),
        people,
        series: template.series ? { key: index, frequency: template.series, until: days.at(-1) } : null,
        createdAt,
        changedAt,
        repliedAt: new Date(Math.min(changedAt.getTime() + HOUR, now.getTime() - 30_000)),
      });
    }
  });
  checkMeetings(meetings);

  const slot = (meeting, { start, end } = meeting) => `Raum ${meeting.room}, ${formatDay(start)} ${formatTimes(start, end)}`;
  const audit = ADMIN_HISTORY.map(([days, time, by, action, details]) => (
    { at: inPast(workdaysBefore(today, days), time), by, action, details }));
  for (const meeting of meetings) {
    audit.push({ at: meeting.createdAt, by: meeting.by, action: 'booking_created', details: slot(meeting, meeting.before ?? meeting) });
    if (meeting.before) {
      audit.push({ at: meeting.changedAt, by: meeting.by, action: 'booking_changed', details: `${slot(meeting, meeting.before)} → ${formatTimes(meeting.start, meeting.end)}` });
    }
    if (meeting.cancelled) audit.push({ at: meeting.changedAt, by: meeting.by, action: 'booking_cancelled', details: slot(meeting) });
  }
  // Whoever did something had signed in shortly before.
  const firstAction = new Map();
  for (const entry of audit) {
    const key = `${entry.by} ${localParts(entry.at).day}`;
    if (!firstAction.has(key) || entry.at < firstAction.get(key).at) firstAction.set(key, entry);
  }
  const browsers = ['Browser Edge', 'Browser Chrome', 'Browser Firefox'];
  const lastLogins = new Map();
  for (const { at, by } of firstAction.values()) {
    const login = new Date(at.getTime() - 4 * 60_000);
    audit.push({ at: login, by, action: 'login', details: browsers[by.length % browsers.length] });
    if (!(lastLogins.get(by) >= login)) lastLogins.set(by, login);
  }
  lastLogins.set('jonas', localDate(workdaysBefore(today, 30), '08:05'));
  audit.sort((a, b) => a.at - b.at);
  return { meetings, audit, lastLogins };
}
