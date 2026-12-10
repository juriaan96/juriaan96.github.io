// Het schoolrooster: wanneer is de eerstvolgende pauze?
// Gebruikt bij "Extra pauze verdienen": de verdiende minuten komen bij die pauze.
//
// Rooster (maandag t/m vrijdag):
//   09:00 – 10:30 les, 10:30 – 10:45 pauze
//   10:45 – 12:15 les, 12:15 – 13:00 pauze
//   13:00 – 14:30 les, 14:30 – 14:45 pauze
//   14:45 – 16:15 les, daarna uit
// Na de laatste pauze van de dag is de eerstvolgende pauze die van de volgende schooldag.

export const BREAKS = [
  { start: '10:30', end: '10:45' },
  { start: '12:15', end: '13:00' },
  { start: '14:30', end: '14:45' },
];
export const SCHOOL_DAYS = [1, 2, 3, 4, 5]; // maandag t/m vrijdag (0 = zondag)

const DAY_NAMES = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

function at(day, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0);
  return d;
}

const pad = (n) => (n < 10 ? `0${n}` : String(n));
export const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/**
 * De eerstvolgende pauze die nog niet voorbij is.
 * @returns {{ start: Date, end: Date, inBreak: boolean, minutesUntil: number, day: string }}
 *   day: '' (vandaag), 'morgen' of de naam van de dag (bijv. 'maandag').
 */
export function nextBreak(now = new Date()) {
  for (let offset = 0; offset < 8; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    if (!SCHOOL_DAYS.includes(day.getDay())) continue;
    for (const b of BREAKS) {
      const start = at(day, b.start);
      const end = at(day, b.end);
      if (end <= now) continue;
      return {
        start,
        end,
        inBreak: now >= start,
        minutesUntil: Math.max(0, Math.ceil((start - now) / 60000)),
        day: offset === 0 ? '' : offset === 1 ? 'morgen' : DAY_NAMES[day.getDay()],
      };
    }
  }
  return null;
}

/** Einde van de pauze met de extra minuten erbij. */
export function extendedEnd(brk, minutes) {
  return new Date(brk.end.getTime() + minutes * 60000);
}

/** "de pauze van 10:30", "de pauze van morgen 10:30", "de pauze van maandag 10:30" */
export function breakName(brk) {
  return `de pauze van ${brk.day ? `${brk.day} ` : ''}${clock(brk.start)}`;
}

/** Korte zin over de eerstvolgende pauze, voor het uitlegscherm. */
export function breakIntro(now = new Date()) {
  const brk = nextBreak(now);
  if (!brk) return '';
  if (brk.inBreak) return `Het is nu pauze, tot ${clock(brk.end)}. Verdiende minuten komen bij deze pauze.`;
  const when = `${clock(brk.start)} – ${clock(brk.end)}`;
  if (brk.day) return `Eerstvolgende pauze: ${brk.day} ${when}.`;
  const m = brk.minutesUntil;
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  const until =
    m >= 60
      ? `over ${hours} uur${rest ? ` en ${rest} ${rest === 1 ? 'minuut' : 'minuten'}` : ''}`
      : `over ${m} ${m === 1 ? 'minuut' : 'minuten'}`;
  return `Eerstvolgende pauze: ${when} (${until}).`;
}

/** Zin over wat de verdiende minuten betekenen voor de eerstvolgende pauze. */
export function breakResult(minutes, now = new Date()) {
  const brk = nextBreak(now);
  if (!brk || minutes <= 0) return '';
  const to = clock(extendedEnd(brk, minutes));
  if (brk.inBreak) return `Deze pauze duurt nu tot ${to} in plaats van ${clock(brk.end)}.`;
  const name = breakName(brk);
  return `${name[0].toUpperCase()}${name.slice(1)} duurt tot ${to} in plaats van ${clock(brk.end)}.`;
}
