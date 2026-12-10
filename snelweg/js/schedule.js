// Het schoolrooster: wanneer is de eerstvolgende pauze?
// Gebruikt bij "Extra pauze verdienen": de verdiende minuten komen vóór die pauze, de pauze
// begint dus eerder.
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
 * De eerstvolgende pauze die nog niet begonnen is. (Verdiende minuten laten een pauze eerder
 * beginnen; een pauze die al bezig is kan dat niet meer, dus dan telt de volgende.)
 * @returns {{ start: Date, end: Date, minutesUntil: number, day: string }}
 *   day: '' (vandaag), 'morgen' of de naam van de dag (bijv. 'maandag').
 */
export function nextBreak(now = new Date()) {
  for (let offset = 0; offset < 8; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    if (!SCHOOL_DAYS.includes(day.getDay())) continue;
    for (const b of BREAKS) {
      const start = at(day, b.start);
      const end = at(day, b.end);
      if (start <= now) continue;
      return {
        start,
        end,
        minutesUntil: Math.max(0, Math.ceil((start - now) / 60000)),
        day: offset === 0 ? '' : offset === 1 ? 'morgen' : DAY_NAMES[day.getDay()],
      };
    }
  }
  return null;
}

/** Nieuwe begintijd van de pauze met de extra minuten ervoor (de pauze begint eerder). */
export function earlierStart(brk, minutes) {
  return new Date(brk.start.getTime() - minutes * 60000);
}

/** "de pauze van 10:30", "de pauze van morgen 10:30", "de pauze van maandag 10:30" */
export function breakName(brk) {
  return `de pauze van ${brk.day ? `${brk.day} ` : ''}${clock(brk.start)}`;
}

/** Korte zin over de eerstvolgende pauze, voor het uitlegscherm. */
export function breakIntro(now = new Date()) {
  const brk = nextBreak(now);
  if (!brk) return '';
  const when = `${clock(brk.start)} – ${clock(brk.end)}`;
  if (brk.day) return `Eerstvolgende pauze: ${brk.day} ${when}. Verdiende minuten laten die eerder beginnen.`;
  const m = brk.minutesUntil;
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  const until =
    m >= 60
      ? `over ${hours} uur${rest ? ` en ${rest} ${rest === 1 ? 'minuut' : 'minuten'}` : ''}`
      : `over ${m} ${m === 1 ? 'minuut' : 'minuten'}`;
  return `Eerstvolgende pauze: ${when} (${until}). Verdiende minuten laten die eerder beginnen.`;
}

/** Zin over wat de verdiende minuten betekenen: de eerstvolgende pauze begint eerder. */
export function breakResult(minutes, now = new Date()) {
  const brk = nextBreak(now);
  if (!brk || minutes <= 0) return '';
  const from = earlierStart(brk, minutes);
  const name = breakName(brk);
  const Name = `${name[0].toUpperCase()}${name.slice(1)}`;
  if (!brk.day && from <= now) return `${Name} mag nu meteen beginnen!`;
  return `${Name} begint om ${clock(from)} in plaats van ${clock(brk.start)}.`;
}