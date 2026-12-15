// Instellingen van een online race, gekozen op het digibord (de host is de baas).
// Gedeeld door het spel (main.js, game.js) en de race-server (server/race-server.mjs): geen imports.

/** Kaarten die je kunt kiezen: [id, naam]. "Willekeurig" kiest elke ronde een andere. */
export const RACE_MAPS = [
  ['nl80', 'Provinciale weg (1 + 1)'],
  ['be90', 'Belgische gewestweg (1 + 1)'],
  ['nl100', 'Autoweg (2 + 2)'],
  ['fr110', 'Voie express, Frankrijk (2 + 2)'],
  ['ch120', 'Zwitserse snelweg (2 + 2)'],
  ['nl130', 'Afsluitdijk (3 + 3)'],
  ['de', 'Autobahn (3 + 3)'],
  ['usaz', 'Arizona (4 + 4)'],
  ['ustx', 'Texas (4 + 4)'],
  ['usla', 'Los Angeles (5 + 5)'],
  ['circuit', 'Racecircuit'],
];
// Willekeurig: alle gewone wegen (het circuit alleen als je het zelf kiest)
const RANDOM_MAPS = ['nl80', 'be90', 'nl100', 'fr110', 'ch120', 'nl130', 'de', 'usaz', 'ustx', 'usla'];

export const RACE_WEATHER = [
  ['clear', 'Helder'],
  ['rain', 'Regen'],
  ['fog', 'Mist'],
  ['night', 'Nacht'],
  ['random', 'Willekeurig'],
];
// Willekeurig weer: vaker helder dan niet
const RANDOM_WEATHER = ['clear', 'clear', 'clear', 'rain', 'rain', 'fog', 'night'];

export const RACE_SPEEDS = [
  [0.75, 'Rustig'],
  [1, 'Normaal'],
  [1.25, 'Snel'],
  [1.5, 'Heel snel'],
];

// Wegwerkzaamheden sluiten een rijstrook af: niet op wegen met één rijstrook en niet op het circuit
const NO_WORKS = ['nl80', 'be90', 'circuit'];

export const RACE_LEVEL_MIN = 1;
export const RACE_LEVEL_MAX = 30;
export const RACE_DEFAULTS = { map: 'random', weather: 'clear', speed: 1, works: false };

function has(list, value) {
  for (const item of list) if (item[0] === value) return true;
  return false;
}

/** Instellingen nalopen (alles wat niet klopt wordt de oude of de standaardwaarde). */
export function cleanRaceSettings(input, base) {
  const s = input && typeof input === 'object' ? input : {};
  const b = base || RACE_DEFAULTS;
  return {
    map: s.map === 'random' || has(RACE_MAPS, s.map) ? s.map : b.map,
    weather: has(RACE_WEATHER, s.weather) ? s.weather : b.weather,
    speed: has(RACE_SPEEDS, Number(s.speed)) ? Number(s.speed) : b.speed,
    works: typeof s.works === 'boolean' ? s.works : b.works,
  };
}

/**
 * Wat er deze ronde echt gespeeld wordt: "willekeurig" wordt een vaste kaart en vast weer
 * (nooit twee keer achter elkaar dezelfde kaart). rng() geeft een getal van 0 tot 1.
 */
export function resolveRaceSettings(settings, rng, prevMap) {
  const s = cleanRaceSettings(settings);
  let map = s.map;
  if (map === 'random') {
    const options = RANDOM_MAPS.filter((id) => id !== prevMap);
    map = options[Math.floor(rng() * options.length)];
  }
  const weather = s.weather === 'random' ? RANDOM_WEATHER[Math.floor(rng() * RANDOM_WEATHER.length)] : s.weather;
  return { map, weather, speed: s.speed, works: s.works && NO_WORKS.indexOf(map) < 0 };
}

/** Naam van een kaart (voor schermen). */
export function raceMapName(id) {
  if (id === 'random') return 'Willekeurig';
  for (const item of RACE_MAPS) if (item[0] === id) return item[1].replace(/ \(.*\)$/, '');
  return '';
}
