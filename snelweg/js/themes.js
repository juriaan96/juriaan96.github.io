// Wegtypes per "maximumsnelheid": elk level is een ander soort weg in een ander land, met een
// andere plaats aan de overkant. Hoe langzamer de weg, hoe minder rijstroken; de vrije rijen
// worden berm of fietspad. De moeilijkheid (snelheid, gaten) komt uit levelParams.
//
// lanes:     rijstroken en fietspaden (null = 3 + 3, zie LANES in config.js). kind: 'road' | 'bike'
// speedSign: 'round' (verkeersbord), 'matrix' (matrixbord boven de snelweg) of 'unlimited'
// median:    'rail' (vangrail), 'green' (groene middenmarkering), 'double' (dubbele witte streep),
//            'concrete' (betonnen barrier)
// edge:      'solid' of 'dashed' (onderbroken kantstreep)
// road:      kleur van het asfalt, of 'concrete' (betonplaten met voegen)
// bike:      kleur van het fietspad
// verge:     wat er in de berm staat: 'hecto' (hectometerpaaltjes), 'lamps' (straatlantaarns) of niets
// decor:     typisch voor het land, achter/op de overkant (2D en 3D)
// placeSign: stijl van het plaatsbord aan de overkant (zie signs.js)
// scenery:   bomen achter de overkant (3D): 'trees', 'poplars', 'firs'
// flag:      vlaggetje naast het plaatsbord

const MIX = {
  roadNl: { car: 6, van: 2, truck: 1, motor: 1, tractor: 1 }, // provinciale weg: soms een trekker
  roadBe: { car: 6, van: 2, truck: 1, motor: 1 },
  outer: { truck: 4, van: 3, car: 4 },
  inner: { car: 6, motor: 2, van: 1 },
  bikeNl: { bike: 6, bakfiets: 1, scooter: 2 },
  bikeBe: { bike: 7, scooter: 2 },
};
const road = (row, dir, speed, mix) => ({ row, dir, speed, mix, kind: 'road' });
const bike = (row, dir, mix) => ({ row, dir, speed: 0.42, mix, kind: 'bike' });

// 1 + 1 met fietspaden, en 2 + 2 met bermen. (Rij 0 = overkant, 4 = middenberm, 8 = start.)
const LANES_NL80 = [bike(1, -1, MIX.bikeNl), road(3, -1, 1.0, MIX.roadNl), road(5, 1, 1.0, MIX.roadNl), bike(7, 1, MIX.bikeNl)];
const LANES_BE90 = [bike(2, -1, MIX.bikeBe), road(3, -1, 1.0, MIX.roadBe), road(5, 1, 1.0, MIX.roadBe), bike(6, 1, MIX.bikeBe)];
const LANES_2X2 = [road(2, -1, 0.9, MIX.outer), road(3, -1, 1.15, MIX.inner), road(5, 1, 1.15, MIX.inner), road(6, 1, 0.9, MIX.outer)];
// Circuit (eindbaas): alles rijdt dezelfde kant op, drukker dan een snelweg (kleinere gaten).
// Eerder waren de raceauto's veel sneller en de gaten groter: dan stond er maar één per strook in beeld.
const race = (row) => ({ row, dir: 1, speed: 1.0, mix: { f1: 1 }, kind: 'road', gapScale: 0.75 });
const LANES_CIRCUIT = [race(1), race(2), race(3), race(5), race(6), race(7)];

// USA: brede freeways met k rijstroken per richting, op een eigen (groter) raster van 2k + 3 rijen:
// rij 0 = overkant, 1..k = naar links, k + 1 = middenberm, k + 2..2k + 1 = naar rechts, 2k + 2 = start.
// Buiten de langzame strook met vrachtwagens, binnen (tegen de middenberm) de snelle strook.
const MIX_US = {
  outer: { truck: 5, van: 3, car: 3 },
  mid: { car: 6, van: 3, truck: 1, motor: 1 },
  inner: { car: 5, sport: 2, motor: 1, van: 1 },
};
function usLanes(k) {
  const lanes = [];
  for (let i = 0; i < k; i++) {
    // i = 0 buitenste strook … k - 1 binnenste strook
    const speed = 0.8 + (0.4 * i) / (k - 1);
    const mix = i === 0 ? MIX_US.outer : i === k - 1 ? MIX_US.inner : MIX_US.mid;
    lanes.push(road(1 + i, -1, speed, mix), road(2 * k + 1 - i, 1, speed, mix));
  }
  return lanes.sort((a, b) => a.row - b.row);
}
const LANES_US4 = usLanes(4);
const LANES_US5 = usLanes(5);

// Megasnelweg: n snelwegen boven elkaar, elk k + k rijstroken met een middenberm, en daartussen
// een checkpoint (geraakt = terug naar het laatste checkpoint). Het beeld scrolt mee (zie de
// renderers). Rij 0 = overkant, laatste rij = start.
function megaRoad(n, k, mixes) {
  const lanes = [];
  const medians = [];
  const checkpoints = [];
  for (let h = 0; h < n; h++) {
    const base = 1 + h * (2 * k + 2);
    for (let i = 0; i < k; i++) {
      // i = 0 buitenste strook (vrachtwagens) … k - 1 binnenste (snel)
      const speed = 0.8 + (0.4 * i) / (k - 1);
      const mix = i === 0 ? mixes.outer : i === k - 1 ? mixes.inner : mixes.mid;
      lanes.push(road(base + i, -1, speed, mix), road(base + 2 * k - i, 1, speed, mix));
    }
    medians.push(base + k);
    if (h < n - 1) checkpoints.push(base + 2 * k + 1);
  }
  return { lanes: lanes.sort((a, b) => a.row - b.row), medians, checkpoints, grid: 1 + n * (2 * k + 2) };
}
const MEGA_NL = megaRoad(2, 3, { outer: MIX.outer, mid: { car: 6, van: 2, truck: 1, motor: 1 }, inner: MIX.inner });
const MEGA_US = megaRoad(3, 3, MIX_US);

/** Wat je per land kunt verzamelen (zie game.js), met enkelvoud en meervoud voor meldingen. */
export const ITEMS = {
  tulp: ['tulp', 'tulpen'],
  klomp: ['klomp', 'klompen'],
  stroopwafel: ['stroopwafel', 'stroopwafels'],
  friet: ['frietje', 'frietjes'],
  croissant: ['croissant', 'croissants'],
  kaas: ['kaasje', 'kaasjes'],
  brezel: ['brezel', 'brezels'],
  trofee: ['trofee', 'trofeeën'],
  burger: ['hamburger', 'hamburgers'],
};

export const THEMES = {
  nl80: {
    label: 'Provinciale weg',
    lanes: LANES_NL80,
    speedSign: 'round',
    median: 'green',
    edge: 'dashed',
    road: '#45484e',
    bike: '#b4473a',
    grass: '#5a9443',
    verge: '',
    decor: 'tulips',
    placeSign: 'nl-kom',
    flag: 'nl',
    item: 'tulp',
    scenery: 'trees',
    places: ['Ommen', 'Dalfsen', 'Heeze', 'Zuidlaren', 'Bergeijk', 'Woudenberg', 'Hellendoorn', 'Garderen', 'Vriezenveen', 'Giethoorn'],
  },
  be90: {
    label: 'Belgische gewestweg',
    lanes: LANES_BE90,
    speedSign: 'round',
    median: 'double',
    edge: 'solid',
    road: '#4b4d51',
    patches: true, // lappen asfalt
    bike: '#8f3b30',
    grass: '#5d9446',
    verge: 'lamps',
    decor: 'frituur',
    placeSign: 'be-kom',
    flag: 'be',
    item: 'friet',
    scenery: 'trees',
    places: ['Lokeren', 'Hamme', 'Zele', 'Diest', 'Lommel', 'Tielt', 'Poperinge', 'Bilzen', 'Ronse', 'Geel'],
  },
  nl100: {
    label: 'Autoweg',
    lanes: LANES_2X2,
    speedSign: 'round',
    median: 'rail',
    edge: 'solid',
    road: '#45484e',
    grass: '#5a9443',
    verge: 'hecto',
    decor: 'polder',
    placeSign: 'nl-autoweg',
    flag: 'nl',
    item: 'klomp',
    scenery: 'trees',
    places: ['Emmeloord', 'Lelystad', 'Hoorn', 'Purmerend', 'Drachten', 'Meppel', 'Harderwijk', 'Kampen'],
  },
  fr110: {
    label: 'Voie express in Frankrijk',
    lanes: LANES_2X2,
    speedSign: 'round',
    median: 'rail',
    edge: 'dashed',
    road: '#56585d',
    grass: '#86a04a',
    verge: '',
    decor: 'lavender',
    placeSign: 'fr-ville',
    flag: 'fr',
    item: 'croissant',
    scenery: 'poplars',
    places: ['Lille', 'Arras', 'Reims', 'Amiens', 'Dijon', 'Beaune', 'Orléans', 'Chartres', 'Rouen', 'Troyes'],
  },
  ch120: {
    label: 'Zwitserse snelweg',
    lanes: LANES_2X2,
    speedSign: 'round',
    median: 'concrete',
    edge: 'solid',
    road: '#47494e',
    grass: '#4f8c3c',
    verge: '',
    decor: 'chalet',
    placeSign: 'ch-green',
    flag: 'ch',
    item: 'kaas',
    scenery: 'firs',
    places: ['Basel', 'Bern', 'Luzern', 'Zürich', 'Chur', 'Thun', 'Lugano', 'Interlaken'],
  },
  nl130: {
    label: 'Afsluitdijk',
    lanes: null,
    speedSign: 'matrix',
    median: 'rail',
    edge: 'solid',
    road: '#45484e',
    grass: '#6a9a4a',
    verge: 'hecto',
    decor: 'afsluitdijk', // water aan beide kanten, basalt, monument, zeilboot
    placeSign: 'nl-anwb',
    flag: 'nl',
    item: 'stroopwafel',
    scenery: 'none',
    places: ['Den Oever', 'Afsluitdijk', 'Kornwerderzand'],
  },
  de: {
    label: 'Autobahn',
    lanes: null,
    speedSign: 'unlimited',
    median: 'rail',
    edge: 'solid',
    road: 'concrete',
    grass: '#5a9443',
    verge: '',
    decor: 'turbines',
    placeSign: 'de-autobahn',
    flag: 'de',
    item: 'brezel',
    scenery: 'trees',
    places: [
      'Köln', 'Düsseldorf', 'Dortmund', 'Hannover', 'Kassel', 'Frankfurt', 'Würzburg', 'Nürnberg', 'München',
      'Stuttgart', 'Karlsruhe', 'Bremen', 'Hamburg', 'Berlin', 'Leipzig', 'Dresden', 'Münster', 'Bielefeld',
      'Oberhausen', 'Duisburg', 'Aachen', 'Mannheim', 'Heidelberg', 'Ulm',
    ],
  },
  circuit: {
    label: 'Circuit',
    lanes: LANES_CIRCUIT,
    speedSign: 'checkered',
    median: 'pitwall',
    edge: 'curbs',
    road: '#3a3c40',
    grass: '#4f9a3c',
    verge: '',
    decor: 'grandstand',
    placeSign: 'circuit',
    flag: 'checkered',
    item: 'trofee',
    scenery: 'trees',
    places: ['Zandvoort', 'Spa-Francorchamps', 'Nürburgring', 'Monza', 'Silverstone', 'Monaco'],
  },
  // USA (grid: aantal rijen van het raster; mph: de limiet staat in mijl per uur)
  usaz: {
    label: 'Interstate in Arizona',
    lanes: LANES_US4,
    grid: 11,
    mph: true,
    speedSign: 'us',
    median: 'concrete',
    edge: 'solid',
    yellowMedian: true, // gele streep langs de middenberm, zoals in Amerika
    road: '#3e3f43',
    grass: '#c9a66b', // woestijnzand
    verge: '',
    decor: 'desert',
    placeSign: 'us-10',
    flag: 'us',
    item: 'burger',
    scenery: 'cactus',
    places: ['Phoenix', 'Tucson', 'Flagstaff', 'Tempe', 'Mesa', 'Yuma', 'Scottsdale'],
  },
  ustx: {
    label: 'Interstate in Texas',
    lanes: LANES_US4,
    grid: 11,
    mph: true,
    speedSign: 'us',
    median: 'concrete',
    edge: 'solid',
    yellowMedian: true,
    road: '#4a4c50',
    grass: '#8f9a4e',
    verge: '',
    decor: 'pumpjacks', // oliepompen
    placeSign: 'us-45',
    flag: 'us',
    item: 'burger',
    scenery: 'trees',
    places: ['Houston', 'Dallas', 'Austin', 'San Antonio', 'El Paso', 'Fort Worth', 'Katy'],
  },
  // Megasnelwegen (zie megaRoad): breed, met checkpoints, en het beeld scrolt mee
  nlmega: {
    label: 'A2 bij Utrecht',
    lanes: MEGA_NL.lanes,
    grid: MEGA_NL.grid,
    medians: MEGA_NL.medians,
    checkpoints: MEGA_NL.checkpoints,
    speedSign: 'matrix',
    median: 'rail',
    edge: 'solid',
    road: '#45484e',
    grass: '#5a9443',
    verge: 'hecto',
    decor: 'polder',
    placeSign: 'nl-anwb',
    flag: 'nl',
    item: 'stroopwafel',
    scenery: 'trees',
    places: ['Utrecht', 'Vianen', 'Nieuwegein', 'Maarssen', 'Breukelen', 'Houten'],
  },
  usmega: {
    label: 'Knooppunt in Los Angeles',
    lanes: MEGA_US.lanes,
    grid: MEGA_US.grid,
    medians: MEGA_US.medians,
    checkpoints: MEGA_US.checkpoints,
    mph: true,
    speedSign: 'us',
    median: 'concrete',
    edge: 'solid',
    yellowMedian: true,
    road: 'concrete',
    grass: '#a3a957',
    verge: '',
    decor: 'hollywood',
    placeSign: 'us-405',
    flag: 'us',
    item: 'burger',
    scenery: 'palms',
    places: ['Inglewood', 'El Segundo', 'Hawthorne', 'Westchester', 'Lennox', 'LAX'],
  },
  usla: {
    label: 'Freeway in Los Angeles',
    lanes: LANES_US5,
    grid: 13,
    mph: true,
    speedSign: 'us',
    median: 'concrete',
    edge: 'solid',
    yellowMedian: true,
    road: 'concrete',
    grass: '#a3a957', // droog gras
    verge: '',
    decor: 'hollywood', // heuvels met het Hollywood-bord
    placeSign: 'us-405',
    flag: 'us',
    item: 'burger',
    scenery: 'palms',
    places: ['Los Angeles', 'Santa Monica', 'Hollywood', 'Pasadena', 'Long Beach', 'Burbank', 'Malibu', 'Anaheim'],
  },
};

/** Welk wegtype hoort bij deze maximumsnelheid. */
export function themeIdFor(speedLimit) {
  if (speedLimit > 130) return 'de';
  if (speedLimit >= 130) return 'nl130';
  if (speedLimit >= 120) return 'ch120';
  if (speedLimit >= 110) return 'fr110';
  if (speedLimit >= 100) return 'nl100';
  if (speedLimit >= 90) return 'be90';
  return 'nl80';
}

const layoutCache = new Map();

/**
 * Indeling van het speelveld voor dit wegtype. Rijen zonder rijstrook of fietspad vallen weg,
 * zodat je nooit een lege rij hoeft over te steken: een weg met minder rijstroken heeft dus
 * minder rijen (en grotere vakjes op het scherm).
 * - rows:   aantal rijen (0 = overkant … rows - 1 = startberm)
 * - median: rij van de middenberm
 * - start:  rij van de startberm
 * - kinds:  soort per rij: 'finish', 'road', 'bike', 'median', 'checkpoint', 'start'
 * - lanes:  rijstroken met hun rij in deze indeling (null = 3 + 3 uit config.js, rijen 1–3 en 5–7)
 */
export function layoutFor(themeId) {
  let layout = layoutCache.get(themeId);
  if (layout) return layout;
  const t = THEMES[themeId] || THEMES.nl130;
  // Eerst op het volle raster (9 rijen, of t.grid bij de brede Amerikaanse wegen), daarna de lege rijen eruit
  const size = t.grid || 9;
  const full = [];
  for (let r = 0; r < size; r++) {
    const median = t.medians ? t.medians.indexOf(r) >= 0 : r === (size - 1) / 2;
    full.push(r === 0 ? 'finish' : r === size - 1 ? 'start' : median ? 'median' : t.checkpoints && t.checkpoints.indexOf(r) >= 0 ? 'checkpoint' : 'verge');
  }
  if (!t.lanes) for (const r of [1, 2, 3, 5, 6, 7]) full[r] = 'road';
  else for (const lane of t.lanes) full[lane.row] = lane.kind;
  const map = [];
  const kinds = [];
  full.forEach((k, r) => {
    map[r] = kinds.length;
    if (k !== 'verge') kinds.push(k);
  });
  const rowsOf = (kind) => kinds.map((k, r) => (k === kind ? r : -1)).filter((r) => r >= 0);
  layout = {
    rows: kinds.length,
    median: kinds.indexOf('median'), // de eerste (megasnelweg: medians = allemaal)
    medians: rowsOf('median'),
    checkpoints: rowsOf('checkpoint'), // megasnelweg: hier begin je opnieuw na een aanrijding
    scroll: !!t.checkpoints, // te hoog voor één scherm: het beeld scrolt mee
    start: kinds.length - 1,
    kinds,
    lanes: t.lanes ? t.lanes.map((lane) => ({ ...lane, row: map[lane.row] })) : null,
  };
  layoutCache.set(themeId, layout);
  return layout;
}

/** Soort per rij voor dit wegtype (zie layoutFor). */
export function rowKinds(themeId) {
  return layoutFor(themeId).kinds;
}

/** Een plaats voor aan de overkant: willekeurig, en niet dezelfde als de vorige. */
export function pickPlace(themeId, previous = '', rng = Math.random) {
  const list = (THEMES[themeId] || THEMES.nl130).places;
  const options = list.filter((p) => p !== previous);
  return options[Math.floor(rng() * options.length)] || list[0];
}
