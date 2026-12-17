// Vaste spelinstellingen. Alle posities en afmetingen zijn in grid-eenheden (1 = één vakje).

import { themeIdFor } from './themes.js?v=f0c2623';

export const COLS = 13;
export const ROWS = 9;

// Rijen van boven (0) naar onder (8).
export const ROW_FINISH = 0;
export const ROW_MEDIAN = 4;
export const ROW_START = 8;

export const START_LIVES = 3;
export const NONCHA_LIVES = 5;

// Speler
export const STEP_COOLDOWN = 0.11; // seconden tussen twee stappen
export const HOP_TIME = 0.09; // duur van de stap-animatie
export const PLAYER_HALF_WIDTH = 0.31; // hitbox is smaller dan het poppetje (~0.8 breed)

// Verkeer
export const VEHICLE_HIT_INSET = 0.08; // botsrand van voertuigen iets naar binnen
// Voertuigen ontstaan/verdwijnen zo ver buiten het speelveld. In 3D zie je verder opzij dan
// het veld breed is; daar komen ze dan uit de nevel in plaats van ineens te verschijnen.
export const SPAWN_MARGIN = 6;

// Voertuigtypes: lengte in vakjes, snelheid als factor op de rijstrooksnelheid.
export const VEHICLE_TYPES = {
  car: { length: 1.5, speed: 1.0, colors: ['#d62828', '#1d4ed8', '#f1f1ee', '#26282c', '#9ca3af', '#15803d', '#f59e0b'] },
  van: { length: 2.0, speed: 0.92, colors: ['#f4f5f2', '#dfe3e8', '#f2c230', '#2b7fc1'] },
  truck: { length: 3.8, speed: 0.78, colors: ['#c8283f', '#2557c9', '#e86b1c', '#4b5563', '#1f8a4c'] },
  motor: { length: 0.8, speed: 1.25, colors: ['#15171b', '#b91c1c', '#f97316', '#e5e7eb'] },
  // Alleen op de Autobahn: laag en snel
  sport: { length: 1.4, speed: 1.6, colors: ['#facc15', '#dc2626', '#f97316', '#e5e7eb', '#111827', '#84cc16'] },
  // Provinciale weg: langzame trekker, en op het fietspad fietsers, bakfietsen en snorfietsen
  tractor: { length: 1.6, speed: 0.5, colors: ['#2e7d32', '#c62828', '#1565c0'] },
  bike: { length: 0.6, speed: 1.0, colors: ['#e63946', '#1d4ed8', '#f1f1f1', '#2a9d8f', '#f77f00', '#7b2cbf', '#26282c'] },
  bakfiets: { length: 0.95, speed: 0.8, colors: ['#1d4ed8', '#e63946', '#2a9d8f', '#f1f1f1'] },
  scooter: { length: 0.65, speed: 1.5, colors: ['#111827', '#e5e7eb', '#dc2626', '#0ea5e9'] },
  // Hulpdiensten: komen af en toe met sirene voorbij (zie EMERGENCY in traffic.js)
  fire: { length: 2.6, speed: 1, colors: ['#c8102e'], emergency: true },
  ambulance: { length: 2.0, speed: 1, colors: ['#ffd21f'], emergency: true },
  police: { length: 1.6, speed: 1, colors: ['#f5f7fa'], emergency: true },
};

export const EMERGENCY_TYPES = ['fire', 'ambulance', 'police'];

// Wegwerkzaamheden: werkwagen met een pijlwagen erachter (rijden samen, langzaam)
VEHICLE_TYPES.werkwagen = { length: 1.8, speed: 1, colors: ['#ffc20e'], follow: 'pijlwagen' };
VEHICLE_TYPES.pijlwagen = { length: 1.6, speed: 1, colors: ['#ffc20e'] };
// Eindbaas: exceptioneel transport (een windmolenwiek) met begeleidingsauto's
VEHICLE_TYPES.blade = { length: 12, speed: 1, colors: ['#e5e7eb'] };
VEHICLE_TYPES.begeleider = { length: 1.5, speed: 1, colors: ['#ffd60a'] };
// Eindbaas: raceauto's op het circuit
// Vijand: de Dodge RAM-rijder (grote pick-up die steeds van baan wisselt en zomaar gas geeft)
VEHICLE_TYPES.ram = { length: 2.1, speed: 0.95, colors: ['#15171b', '#b91c1c', '#d9dde3', '#1e3a8a'] };
// Vijand: de BMW-rijder (te hard, geen knipperlicht, wisselt vaak, haalt rechts in)
VEHICLE_TYPES.bmw = { length: 1.6, speed: 1.0, colors: ['#111418', '#f1f3f5', '#4b5563', '#1f2937'] }; // met racestrepen (zie render.js)
// Vijand: wit busje met FREE CANDY op de zijkant (raakt hij je, dan ben je meteen af)
VEHICLE_TYPES.candy = { length: 2.0, speed: 1.0, colors: ['#f4f5f2'] };
VEHICLE_TYPES.f1 = { length: 1.6, speed: 1.15, colors: ['#dc2626', '#f97316', '#1d4ed8', '#16a34a', '#facc15', '#e5e7eb', '#111827', '#0ea5e9'] };
export const TRANSPORT_CONVOY = ['begeleider', 'blade', 'begeleider'];

// --- Willekeur per spel -------------------------------------------------------------------
// Kaart, weer en gebeurtenissen worden per level willekeurig gekozen, maar vast binnen één spel
// (hetzelfde level geeft binnen een spel steeds hetzelfde resultaat; een nieuw spel is anders).
// Daarvoor een "zaadje" per spel en een kleine deterministische generator (mulberry32).

let runSeed = (Math.random() * 4294967296) >>> 0;
const themeMemo = new Map(); // gekozen kaart per level binnen dit spel

/** Nieuw willekeurig verloop (aanroepen bij het begin van elk spel). */
export function newRunSeed(seed) {
  runSeed = (seed === undefined ? Math.random() * 4294967296 : seed) >>> 0;
  themeMemo.clear();
}

function levelRng(level, salt) {
  let a = (runSeed ^ Math.imul(level + 1, 2654435761) ^ Math.imul(salt + 1, 40503)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Kaarten die na de kennismakingsronde (levels 1–6) willekeurig terugkomen: alleen wegen met
// meer dan één rijstrook per richting en zonder fietsers (dus geen provinciale weg/gewestweg)
const ROAD_THEMES = ['nl100', 'fr110', 'ch120', 'nl130', 'de'];
// Amerikaanse freeways (4 + 4 en 5 + 5 rijstroken): in de gewone modus pas vanaf US_FROM
const US_THEMES = ['usaz', 'ustx', 'usla'];
const US_FROM = 11;
// Megasnelwegen (meerdere snelwegen naast elkaar, met checkpoints; het beeld scrolt mee): alleen
// in de gewone modus en bij extra pauze verdienen, nooit bij een eindbaas
const MEGA_FROM = { nlmega: 8, usmega: US_FROM };
const MEGA_MODES = ['normal', 'pauze'];
const MEGA_FALLBACK = { nlmega: 'nl130', usmega: 'usla' }; // waar de megaweg niet mag
// Snelheid op het bord bij elke kaart (de Autobahn heeft geen limiet; zie AUTOBAHN_ABOVE).
// Amerikaanse kaarten in mph (zie THEMES[...].mph).
const THEME_LIMIT = { nl80: 80, be90: 90, nl100: 100, fr110: 110, ch120: 120, nl130: 130, usaz: 75, ustx: 75, usla: 65, nlmega: 100, usmega: 65 };
const INTRO_LEVELS = 6;
export const RANDOM_FROM = 3; // vanaf dit level kan er weer of een gebeurtenis zijn
// Extra pauze verdienen: het aantal rijstroken groeit mee met de moeilijkheid.
// [vanaf level, kaarten]: 2 + 2, dan 3 + 3, dan 4 + 4 (Arizona, Texas), dan 5 + 5 (Los Angeles)
export const PAUZE_TIERS = [
  [1, ['nl100', 'fr110', 'ch120']],
  [3, ['nl130', 'de']],
  [5, ['usaz', 'ustx']],
  [8, ['usla', 'nlmega']],
  [11, ['usla', 'nlmega', 'usmega']],
];
const PAUZE_RANDOM_FROM = 2; // weer en wegwerkzaamheden al vanaf level 2

function pauzeOptions(level) {
  let options = PAUZE_TIERS[0][1];
  for (const [from, list] of PAUZE_TIERS) if (level >= from) options = list;
  return options;
}
const WEATHER_CHANCE = 0.4;
const EVENT_CHANCE = 0.35;

/**
 * Kaart (wegtype) van een level. Levels 1–6: elke kaart één keer, van provinciale weg tot
 * Afsluitdijk. Daarna willekeurig, nooit twee keer dezelfde kaart achter elkaar.
 */
export function themeForLevel(level, boss = bossFor(level), mode = 'normal') {
  if (boss === 'circuit') return 'circuit';
  // Extra pauze verdienen: geen kennismakingsronde; het aantal rijstroken groeit mee met de
  // moeilijkheid (zie PAUZE_TIERS).
  const intro = mode === 'pauze' ? 0 : INTRO_LEVELS;
  if (level <= intro) return themeIdFor(70 + 10 * level);
  const key = mode + ':' + level;
  const memo = themeMemo.get(key);
  if (memo) return memo;
  let options = level >= US_FROM ? ROAD_THEMES.concat(US_THEMES) : ROAD_THEMES;
  if (MEGA_MODES.indexOf(mode) >= 0 && !boss) options = options.concat(Object.keys(MEGA_FROM).filter((id) => level >= MEGA_FROM[id]));
  if (mode === 'pauze') options = pauzeOptions(level).filter((id) => !boss || !MEGA_FROM[id]);
  // Vergelijk met de kaart die het vorige level écht had (dus na diens eigen correctie)
  const prev = level > 1 ? themeForLevel(level - 1, bossFor(level - 1), mode) : '';
  let i = Math.floor(levelRng(level, 1)() * options.length);
  if (options[i] === prev) i = (i + 1 + Math.floor(levelRng(level, 2)() * (options.length - 1))) % options.length;
  themeMemo.set(key, options[i]);
  return options[i];
}

/** Eindbaas van een level: 'transport' (5, 15, 25 …), 'circuit' (10, 20, 30 …) of ''. */
function bossFor(level) {
  return level % 5 === 0 ? (level % 10 === 0 ? 'circuit' : 'transport') : '';
}

/**
 * Wat er extra gebeurt in een level (alleen uiterlijk en verkeer, zie traffic.js en de renderers):
 * - boss:    elk vijfde level een eindbaas: 'transport' (5, 15, 25 …) of 'circuit' (10, 20, 30 …)
 * - weather: vanaf level 3 met 40% kans 'rain', 'fog' of 'night', anders 'clear'
 * - event:   vanaf level 3 met 35% kans 'works' (wegwerkzaamheden), niet bij een eindbaas.
 *            (De spitsfile 'jam' bestaat nog in traffic.js maar wordt niet meer gekozen.)
 * Willekeurig per spel, op elke kaart (zie themeForLevel).
 */
export function levelExtras(level, mode = 'normal') {
  const boss = bossFor(level);
  const rng = levelRng(level, 3);
  const from = mode === 'pauze' ? PAUZE_RANDOM_FROM : RANDOM_FROM;
  let weather = 'clear';
  if (level >= from && rng() < WEATHER_CHANCE) weather = ['rain', 'fog', 'night'][Math.floor(rng() * 3)];
  let event = '';
  const roll = rng();
  // Spitsfile is eruit: stilstaand verkeer maakte oversteken te makkelijk. Alleen wegwerkzaamheden.
  if (!boss && level >= from && roll < EVENT_CHANCE) event = 'works';
  return { boss, weather, event };
}

// DSI-colonne: politiemotor voorop, zes zwarte auto's met blauwe lichten, motor achteraan
VEHICLE_TYPES.dsi = { length: 1.7, speed: 1, colors: ['#0b0c0f'], emergency: true };
VEHICLE_TYPES.policemotor = { length: 0.85, speed: 1, colors: ['#f5f7fa'], emergency: true };
export const DSI_CONVOY = ['policemotor', 'dsi', 'dsi', 'dsi', 'dsi', 'dsi', 'dsi', 'policemotor'];
export const DSI_SPACING = 0.55; // vakjes tussen de voertuigen van de colonne

// Boven deze "maximumsnelheid" wordt de snelweg een Autobahn: geen limiet, betonnen weg en
// sportwagens op de snelle stroken.
export const AUTOBAHN_ABOVE = 130;

// Rijstroken. Bovenste rijbaan rijdt naar links, onderste naar rechts (rechts rijden):
// de langzame strook ligt aan de buitenkant, de snelle strook tegen de middenberm.
// autobahnMix: verkeer op de Autobahn (anders gewoon mix).
export const LANES = [
  { row: 1, dir: -1, speed: 0.8, mix: { truck: 5, van: 3, car: 3 } },
  { row: 2, dir: -1, speed: 1.0, mix: { car: 6, van: 3, truck: 1, motor: 1 }, autobahnMix: { car: 6, van: 3, truck: 1, motor: 1, sport: 1 } },
  { row: 3, dir: -1, speed: 1.2, mix: { car: 6, motor: 2, van: 1 }, autobahnMix: { car: 4, sport: 4, motor: 2, van: 1 } },
  { row: 5, dir: 1, speed: 1.2, mix: { car: 6, motor: 2, van: 1 }, autobahnMix: { car: 4, sport: 4, motor: 2, van: 1 } },
  { row: 6, dir: 1, speed: 1.0, mix: { car: 6, van: 3, truck: 1, motor: 1 }, autobahnMix: { car: 6, van: 3, truck: 1, motor: 1, sport: 1 } },
  { row: 7, dir: 1, speed: 0.8, mix: { truck: 5, van: 3, car: 3 } },
];

/**
 * Moeilijkheid per level.
 * - baseSpeed: basissnelheid in vakjes per seconde.
 * - minGapTime / maxGapTime: tijd (s) tussen de achterkant van een voertuig en de neus van
 *   de volgende op een vast punt. minGapTime is de gegarandeerde ondergrens: zo lang is een
 *   vakje in elke rijstrook minstens vrij, ook in de hoogste levels.
 */
export function levelParams(level, mode = 'normal', race = null, mega = true) {
  if (mode === 'noncha') {
    // Blind oversteken: rustiger verkeer, ruimere gaten (minstens 1,4 s, standaard 2 s) en
    // de moeilijkheid stijgt maar half zo snel per level.
    const n = Math.max(0, level - 1) * 0.5;
    return withAutobahn(level, {
      baseSpeed: Math.min(1.5 + 0.3 * n, 4.0),
      minGapTime: Math.max(2.0 - 0.06 * n, 1.4),
      maxGapTime: Math.max(4.2 - 0.2 * n, 2.6),
      speedLimit: 70 + 10 * level,
    }, 'normal', null, false);
  }
  if (mode === 'pauze') {
    // Extra pauze verdienen: begint al pittig (ongeveer zoals level 4 in de gewone modus) en de
    // snelheid stijgt elk level met dezelfde stap, zonder plafond. Het kleinste gat is minstens
    // 0,45 s (ruim 4 stappen): oversteken blijft altijd mogelijk.
    const n = Math.max(0, level - 1);
    const minGap = Math.max(1.0 - 0.05 * n, 0.45);
    return withAutobahn(level, {
      baseSpeed: 5.0 + 0.9 * n,
      // De gaten blijven elk level kleiner worden (rond level 12 op de ondergrens)
      minGapTime: minGap,
      maxGapTime: Math.max(2.2 - 0.12 * n, minGap + 0.3),
      speedLimit: 70 + 10 * level,
    }, mode, null, mega);
  }
  const n = Math.max(0, level - 1);
  return withAutobahn(level, {
    baseSpeed: Math.min(3.2 + 0.6 * n, 10),
    minGapTime: Math.max(1.3 - 0.05 * n, 0.6),
    maxGapTime: Math.max(3.0 - 0.15 * n, Math.max(1.3 - 0.05 * n, 0.6) + 0.4),
    speedLimit: 70 + 10 * level, // getoond op het matrixbord
  }, 'normal', race, mega);
}

/**
 * race: online race met instellingen van het digibord { map, weather, works } (zie
 * racesettings.js): kaart, weer en wegwerkzaamheden liggen dan vast, en geen eindbaas (behalve
 * op het circuit, dat heeft zijn eigen verkeer).
 */
function withAutobahn(level, params, mode = 'normal', race = null, mega = true) {
  // theme: soort weg (zie themes.js); bij de eindbaas "circuit" een racecircuit
  const extras = race
    ? { boss: race.map === 'circuit' ? 'circuit' : '', weather: race.weather || 'clear', event: race.works ? 'works' : '' }
    : levelExtras(level, mode);
  let theme = race ? race.map : themeForLevel(level, extras.boss, mode);
  if (!mega && MEGA_FALLBACK[theme]) theme = MEGA_FALLBACK[theme]; // duel, noncha: geen megasnelweg
  // Het bord toont de limiet van de kaart; de moeilijkheid (snelheid) komt van het level.
  // Autobahn: altijd boven AUTOBAHN_ABOVE (geen limiet).
  let speedLimit = params.speedLimit;
  if (THEME_LIMIT[theme]) speedLimit = THEME_LIMIT[theme];
  else if (theme === 'de') speedLimit = Math.max(AUTOBAHN_ABOVE + 10, params.speedLimit);
  return { ...params, speedLimit, ...extras, theme, autobahn: theme === 'de' };
}

// Extra pauze verdienen: elke 1000 punten is 1 minuut, maximaal 15; 3 beurten van 3 levens
export const PAUZE_POINTS_PER_MINUTE = 1000;
export const PAUZE_MAX_MINUTES = 15;
export const PAUZE_ATTEMPTS = 3;

// Rad van fortuin: elke WHEEL_EVERY punten mag je tussen twee levels aan het rad draaien (of
// overslaan). Om en om een bonus (good) en een straf. Snelheid geldt WHEEL_SPEED_LEVELS levels.
export const WHEEL_EVERY = 2500;
export const WHEEL_SPEED_LEVELS = 3;
export const WHEEL_MAX_LIVES = 5;
export const WHEEL_SEGMENTS = [
  { short: '+5000', text: '+5000 punten!', good: true, points: 5000 },
  { short: 'Sneller', text: 'Het verkeer rijdt 3 levels lang 25% sneller.', good: false, speed: 1.25 },
  { short: '+1000', text: '+1000 punten!', good: true, points: 1000 },
  { short: '−5000', text: '−5000 punten…', good: false, points: -5000 },
  { short: 'Trager', text: 'Het verkeer rijdt 3 levels lang 25% langzamer.', good: true, speed: 0.75 },
  { short: '−1 ♥', text: 'Je bent een hartje kwijt.', good: false, lives: -1 },
  { short: '+1 ♥', text: 'Een extra hartje!', good: true, lives: 1 },
  { short: '−1000', text: '−1000 punten…', good: false, points: -1000 },
];

// Extra pauze verdienen: rad overgeslagen = de inzet gaat een stap omhoog voor de volgende keer
// (×2, ×3, maximaal ×4). Alleen de snelheids- en hartjesvakjes worden sterker (punten niet, anders
// haal je in één keer het maximum): sneller +25% per stap, langzamer volgens WHEEL_SLOW (duurt
// steeds WHEEL_SPEED_LEVELS levels), hartjes × de inzet. Na een keer draaien is de inzet weer ×1.
export const WHEEL_MAX_STAKE = 4;
const WHEEL_SLOW = [0.75, 0.6, 0.5, 0.4]; // langzamer bij inzet ×1 … ×4 (niet te traag: punten sparen)

/** Vakje van het rad met de inzet erin verwerkt (k = ×1 … ×4). */
export function wheelSegment(seg, k = 1) {
  const out = Object.assign({}, seg, { levels: seg.speed ? WHEEL_SPEED_LEVELS : 0 });
  if (k <= 1 || seg.points) return out;
  const stake = Math.min(WHEEL_MAX_STAKE, k);
  if (seg.lives) {
    // Hartjes: zoveel erbij of eraf (max WHEEL_MAX_LIVES, je houdt er altijd minstens 1)
    out.lives = seg.lives * stake;
    out.short = `${out.lives > 0 ? '+' : '−'}${Math.abs(out.lives)} ♥`;
    out.text = out.lives > 0 ? `${out.lives} extra hartjes! (max ${WHEEL_MAX_LIVES})` : `Je bent ${-out.lives} hartjes kwijt… (je houdt er minstens 1)`;
    return out;
  }
  if (!seg.speed) return out;
  const faster = seg.speed > 1;
  out.speed = faster ? 1 + 0.25 * stake : WHEEL_SLOW[stake - 1];
  const pct = Math.round(Math.abs(out.speed - 1) * 100);
  out.short = faster ? `${pct}% sneller` : `${pct}% trager`; // geen + of −: "−40% traag" leest als sneller
  out.text = `Het verkeer rijdt ${WHEEL_SPEED_LEVELS} levels lang ${pct}% ${faster ? 'sneller' : 'langzamer'}${faster ? '…' : '!'}`;
  return out;
}

// Specials: een ?-blok op de weg (gewoon spel en extra pauze verdienen, vanaf level 2). Erop
// stappen geeft meteen een willekeurige special, goed of slecht. time = seconden, scale = snelheid
// van het verkeer (0 = stil), weight = hoe vaak hij valt.
export const SPECIAL_FROM_LEVEL = 2;
export const SPECIAL_CHANCE = 0.6; // kans per level op een ?-blok
export const SPECIALS = [
  { id: 'freeze', icon: '❄️', name: 'Bevriezen!', text: 'Al het verkeer staat 2,5 tellen stil', good: true, time: 2.5, scale: 0, weight: 3 },
  { id: 'slow', icon: '🐌', name: 'Slowmotion!', text: 'Het verkeer rijdt 6 tellen half zo snel', good: true, time: 6, scale: 0.5, weight: 3 },
  { id: 'shield', icon: '🛡️', name: 'Schild!', text: '10 tellen lang kost een aanrijding geen hartje', good: true, time: 10, weight: 3 },
  { id: 'ghost', icon: '👻', name: 'Spook!', text: 'Je loopt 4 tellen dwars door het verkeer', good: true, time: 4, weight: 2 },
  { id: 'pileup', icon: '💥', name: 'Kettingbotsing!', text: 'Overal botst het verkeer op elkaar', good: false, weight: 2 },
  { id: 'ink', icon: '🦑', name: 'Inktvis!', text: 'Inktvlekken op je scherm', good: false, time: 4, weight: 2 },
  { id: 'turbo', icon: '🚀', name: 'Turbo!', text: 'Het verkeer rijdt 6 tellen veel sneller', good: false, time: 6, scale: 1.6, weight: 2 },
  { id: 'chaos', icon: '🔀', name: 'Baanwisselchaos!', text: 'Alle auto’s wisselen 6 tellen lang van rijstrook', good: false, time: 6, weight: 2 },
];

/** Willekeurige special (gewogen). skip: ids die nu niet kunnen (bijv. chaos op een weg met 1 strook per richting). */
export function pickSpecial(rng = Math.random, skip = []) {
  const list = SPECIALS.filter((s) => skip.indexOf(s.id) < 0);
  let r = rng() * list.reduce((sum, s) => sum + s.weight, 0);
  for (const s of list) {
    r -= s.weight;
    if (r < 0) return s;
  }
  return list[list.length - 1];
}

/** Verdiende minuten extra pauze bij een totaal aantal punten. */
export function pauzeMinutes(points) {
  return Math.min(PAUZE_MAX_MINUTES, Math.floor(points / PAUZE_POINTS_PER_MINUTE));
}

// Score
export const ROW_POINTS = 10;
export const FINISH_POINTS_PER_LEVEL = 50;
export const TIME_BONUS_WINDOW = 20; // seconden; sneller oversteken = meer bonus
export const TIME_BONUS_PER_SECOND = 10;
