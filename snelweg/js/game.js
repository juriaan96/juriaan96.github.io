import {
  COLS,
  ROW_START,
  ROW_FINISH,
  ROW_MEDIAN,
  START_LIVES,
  NONCHA_LIVES,
  ROW_POINTS,
  FINISH_POINTS_PER_LEVEL,
  TIME_BONUS_WINDOW,
  TIME_BONUS_PER_SECOND,
  PAUZE_ATTEMPTS,
  WHEEL_EVERY,
  WHEEL_SEGMENTS,
  WHEEL_SPEED_LEVELS,
  WHEEL_MAX_LIVES,
  WHEEL_MAX_STAKE,
  wheelSegment,
  SPECIALS,
  SPECIAL_FROM_LEVEL,
  SPECIAL_CHANCE,
  pickSpecial,
  levelParams,
  newRunSeed,
} from './config.js?v=f0c2623';
import { Traffic } from './traffic.js?v=f0c2623';
import { THEMES, pickPlace } from './themes.js?v=f0c2623';
import { Player } from './player.js?v=f0c2623';

const HIT_PAUSE = 1.2;
const NONCHA_REVEAL = 2.0; // noncha: na een aanrijding 2 s het (bevroren) speelveld tonen
const NONCHA_MULTIPLIER = 3;
const GLIMPSE_SHOW = 0.5; // noncha "even kijken": zo lang is het speelveld zichtbaar (s)
const GLIMPSE_FADE_IN = 0.08;
const GLIMPSE_FADE_OUT = 0.15;
const LEVEL_CLEAR_PAUSE = 1.6;
const LEVEL_BANNER = 1.3;
const MAX_QUEUED_MOVES = 2;
const DUEL_HIT_PAUSE = 1.0; // samen spelen: zo lang ligt een geraakte speler plat
const DUEL_WIN_PAUSE = 1.8; // feestje voordat het winnaarsscherm komt
const DUEL_START_COLS = [3, 9];
// Zware voertuigen drukken je plat; lichte laten je wegtollen
const HEAVY = ['ram', 'candy', 'truck', 'van', 'fire', 'ambulance', 'tractor', 'blade', 'werkwagen', 'pijlwagen'];
// Rakelings: een rijdend voertuig in jouw strook komt binnen NEAR_MISS_GAP vakje van je af, en het
// loopt goed af. De punten krijg je zodra het weer NEAR_MISS_CLEAR weg is of jij uit de strook bent.
const NEAR_MISS_GAP = 0.3;
const NEAR_MISS_CLEAR = 0.9;
const NEAR_MISS_POINTS = 20; // × level
const RACE_STEPS_PER_SECOND = 60; // online race: vaste stapjes voor het verkeer
const RACE_MAX_STEPS_PER_FRAME = 600; // inhalen in porties (10 s per beeld), zodat het scherm niet vastloopt
const RACE_SYNC_EVERY = 300; // elke 5 s een vingerafdruk van het verkeer naar de server
const ITEMS_PER_LEVEL = 3; // spulletjes om te verzamelen per level
const ITEM_POINTS = 25; // × level
const CANDY_LUCK = 0.05; // kans dat het FREE CANDY-busje écht snoep heeft
const CANDY_POINTS = 15000;
const TAKEN_PAUSE = 2.2; // s: "meegenomen" tonen voor het game over-scherm
// Schild ving een aanrijding op: zo lang rijdt dát voertuig door je heen (de rest raakt je gewoon)
const SHIELD_SAFE = 1.2;
const WEATHER_NAMES = { rain: 'regen', fog: 'mist', night: 'nacht' };
export const MAX_LEVEL = 30;

/** Online race: startkolom per speler-id, om en om links en rechts van het midden. */
export function raceStartCol(id) {
  const mid = Math.floor(COLS / 2);
  const k = ((id - 1) % (COLS - 1)) + 1; // 1, 2, 3, ...
  const off = (k % 2 ? 1 : -1) * Math.floor(k / 2);
  return Math.max(0, Math.min(COLS - 1, mid + off));
}

/** Vaste reeks "willekeurige" getallen (online race: iedereen hetzelfde verkeer). */
function seededRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Spelstatus: 'ready' | 'playing' | 'hit' | 'levelclear' | 'wheel' (rad van fortuin tussen twee
 * levels) | 'gameover' | 'duelwon' | 'duelover'.
 * Modus: 'normal' | 'noncha' | 'duel' (samen spelen: twee spelers, wie het eerst overstaat wint)
 *        | 'pauze' (extra pauze verdienen: 3 beurten van 3 levens; de beste beurt telt).
 * In 'ready' rijdt alleen het verkeer (achtergrond van het menu).
 * Pauze staat los daarvan (this.paused), zodat hervatten terugkeert naar dezelfde status.
 *
 * onEvent(type, data) meldt gebeurtenissen voor geluid en trillen:
 * 'levelstart', 'step', 'blocked', 'median', 'start', 'finish', 'hit', 'gameover', 'duelwin'.
 * In samen spelen bevat data.player de index van de speler (0 of 1).
 */
export class Game {
  constructor({ onGameOver = () => {}, onEvent = () => {}, onDuelOver = () => {}, onWheel = () => {}, onRaceFinish = () => {} } = {}) {
    this.onGameOver = onGameOver;
    this.onRaceFinish = onRaceFinish;
    // Online race: andere spelers als doorzichtige poppetjes { id, name, look, x, y, hit }
    this.ghosts = [];
    this.spectator = false; // hostscherm: alleen kijken, geen eigen poppetje
    this.raceRound = 0;
    // Online race: het verkeer loopt in vaste stapjes op de klok van de server, zodat iedereen
    // (en het digibord) precies dezelfde auto's ziet. raceClock() = seconden sinds de start.
    this.raceClock = null;
    this.trafficSteps = 0;
    this.raceSettings = null;
    this.onRaceSync = null; // (stap, vingerafdruk) elke 5 s tijdens een online race
    this.onWheel = onWheel;
    this.onDuelOver = onDuelOver;
    this.onEvent = onEvent;
    this.traffic = new Traffic();
    this.player = new Player();
    this.player2 = new Player();
    this.players = [this.player];
    this.wins = [0, 0];
    this.winner = -1;
    this.mode = 'normal';
    this.level = 1;
    this.score = 0;
    this.lives = START_LIVES;
    this.maxLives = START_LIVES;
    this.state = 'ready';
    this.paused = false;
    this.time = 0;
    this.timer = 0;
    this.crossTime = 0;
    this.glimpseEvery = 0; // noncha "even kijken": elke zoveel seconden (0 = nooit); main.js zet dit
    this.glimpseClock = 0;
    this.furthestRow = ROW_START;
    this.moves = [];
    this.moves2 = [];
    this.hitBy = null;
    this.nearMisses = new Map();
    this.message = null;
    this.messageTimer = 0;
    this.traffic.reset(1);
    this.place = pickPlace(this.params.theme); // plaats aan de overkant (wisselt per level)
    this.items = []; // spulletjes om te verzamelen (zie placeItems)
    // Specials (?-blok): lopend effect { id, t (nog zoveel s), dur } en een schild voor de volgende aanrijding
    this.effect = null;
    this.shield = 0; // schild: nog zoveel s (0 = geen)
    this.safeTimer = 0; // na het schild: zo lang kan safeFrom je niet raken
    this.safeFrom = null;
    // Extra pauze verdienen: huidige beurt (1..3) en de vastgezette scores van eerdere beurten
    this.attempt = 1;
    this.banked = [];
    this.resetWheel();
  }

  // --- Rad van fortuin -------------------------------------------------------
  // Elke WHEEL_EVERY punten: tussen twee levels de keus om te draaien of over te slaan.
  // Status 'wheel': het verkeer rijdt door, de speler wacht (main.js toont het rad).

  resetWheel() {
    this.wheelNext = WHEEL_EVERY; // bij deze score mag je weer draaien
    this.wheelPick = -1; // gekozen vakje (na draaien)
    this.speedFactor = 1; // snelheid van het verkeer door het rad (1 = gewoon)
    this.speedLevels = 0; // nog zoveel levels met die snelheid
    this.wheelStake = 1; // extra pauze verdienen: inzet (+1 per keer overslaan, zie WHEEL_MAX_STAKE)
    this.wheelStakeUsed = 1;
  }

  /** Overslaan maakt de volgende keer spannender (hogere inzet): gewoon spel en extra pauze verdienen. */
  get wheelStakes() {
    return this.mode === 'pauze' || this.mode === 'normal';
  }

  /** Vakje i van het rad met de huidige inzet (voor het tekenen en de uitslag). */
  wheelSegmentAt(i) {
    return wheelSegment(WHEEL_SEGMENTS[i], this.wheelStakes ? this.wheelStake : 1);
  }

  /** Alleen in de gewone modus en bij extra pauze verdienen (niet blind of samen). */
  get wheelAllowed() {
    return this.mode === 'normal' || this.mode === 'pauze';
  }

  /** Draaien: kiest een vakje (index in WHEEL_SEGMENTS); main.js laat het rad daar stoppen. */
  spinWheel(rng = Math.random) {
    if (this.state !== 'wheel' || this.wheelPick >= 0) return -1;
    this.wheelPick = Math.floor(rng() * WHEEL_SEGMENTS.length);
    this.wheelStakeUsed = this.wheelStakes ? this.wheelStake : 1;
    return this.wheelPick;
  }

  /** Het gekozen vakje uitvoeren (punten, hartjes of snelheid). Geeft het vakje terug. */
  applyWheel() {
    if (!WHEEL_SEGMENTS[this.wheelPick] || this.state !== 'wheel') return null;
    const seg = wheelSegment(WHEEL_SEGMENTS[this.wheelPick], this.wheelStakeUsed);
    this.wheelStake = 1; // gedraaid: de inzet begint weer bij ×1
    if (seg.points) this.score = Math.max(0, this.score + seg.points);
    if (seg.lives) this.lives = Math.max(1, Math.min(WHEEL_MAX_LIVES, this.lives + seg.lives));
    if (seg.speed) {
      this.speedFactor = seg.speed;
      this.speedLevels = seg.levels || WHEEL_SPEED_LEVELS;
    }
    this.onEvent('wheel', { good: seg.good });
    return seg;
  }

  /** Na het rad (gedraaid of overgeslagen): door naar het volgende level. */
  leaveWheel() {
    if (this.state !== 'wheel') return;
    // Overgeslagen (niet gedraaid): volgende keer staat er meer op het spel
    if (this.wheelPick < 0 && this.wheelStakes) this.wheelStake = Math.min(WHEEL_MAX_STAKE, this.wheelStake + 1);
    this.wheelPick = -1;
    this.level += 1;
    this.startLevel();
  }

  /** Extra pauze verdienen: de beste score tot nu toe (best of 3), inclusief de lopende beurt. */
  get pauzeBest() {
    const current = this.state === 'gameover' ? 0 : this.score;
    return Math.max(current, ...this.banked);
  }

  /** Indeling van het speelveld (rijen, middenberm, start) voor dit level. */
  get layout() {
    return this.traffic.layout;
  }

  get theme() {
    return THEMES[this.params.theme] || THEMES.nl130;
  }

  get params() {
    return this.traffic.params;
  }

  get multiplier() {
    return this.mode === 'noncha' ? NONCHA_MULTIPLIER : 1;
  }

  /**
   * Noncha: hoe donker het speelveld is (1 = helemaal zwart, 0 = zichtbaar).
   * Met glimpseEvery > 0 is het veld elke glimpseEvery seconden een halve seconde te zien
   * ("even kijken"), met een korte fade in en uit. Tijdens de onthulling na een aanrijding
   * is het altijd zichtbaar.
   */
  get darkness() {
    if (this.mode !== 'noncha' || !this.active || this.state === 'hit') return 0;
    const every = this.glimpseEvery;
    if (!every) return 1;
    const t = this.glimpseClock % every;
    const start = every - GLIMPSE_SHOW;
    if (t < start) return 1;
    const k = t - start;
    if (k < GLIMPSE_FADE_IN) return 1 - k / GLIMPSE_FADE_IN;
    if (k > GLIMPSE_SHOW - GLIMPSE_FADE_OUT) return (k - (GLIMPSE_SHOW - GLIMPSE_FADE_OUT)) / GLIMPSE_FADE_OUT;
    return 0;
  }

  /** Noncha: het speelveld is helemaal zwart. */
  get blind() {
    return this.darkness >= 1;
  }

  setMessage(message, duration = 0) {
    this.message = message;
    this.messageTimer = duration;
  }

  /**
   * @param {string} mode 'normal' | 'noncha' | 'duel'
   * @param {object} [opts] duel: { level: verkeersdrukte, resetWins: stand op 0 }
   */
  newGame(mode = 'normal', opts = {}) {
    // Elk spel (en elke beurt) een eigen willekeurige reeks kaarten, weer en gebeurtenissen
    newRunSeed(opts.seed);
    // Online race: ook het verkeer uit een vaste reeks, zodat iedereen dezelfde weg ziet
    this.traffic.rng = mode === 'race' ? seededRng((opts.seed || 1) ^ 0x9e3779b9) : Math.random;
    // Online race: kaart, weer, snelheid en wegwerkzaamheden van het digibord (null = gewoon spel)
    this.raceSettings = mode === 'race' ? opts.settings || null : null;
    if (mode !== 'race') {
      this.ghosts = [];
      this.spectator = false;
      this.raceClock = null;
    }
    this.mode = mode;
    this.level = opts.level || 1;
    // Oefenen: level gekozen of overgeslagen; telt niet voor de highscores
    this.practice = mode === 'pauze' ? false : !!opts.practice;
    if (mode === 'pauze') {
      // Nieuwe reeks van 3 beurten (opts.nextAttempt: volgende beurt binnen dezelfde reeks)
      if (opts.nextAttempt) this.attempt += 1;
      else {
        this.attempt = 1;
        this.banked = [];
      }
      this.level = 1;
    }
    if (mode === 'duel') {
      this.players = [this.player, this.player2];
      DUEL_START_COLS.forEach((col, i) => (this.players[i].startCol = col));
      if (opts.resetWins) this.wins = [0, 0];
    } else {
      this.players = [this.player];
      // Online race: ieder een eigen startkolom (anders staan 25 poppetjes op één vakje)
      this.player.startCol = typeof opts.startCol === 'number' ? opts.startCol : Math.floor(COLS / 2);
    }
    this.score = 0;
    this.shield = 0;
    this.resetWheel();
    this.maxLives = mode === 'noncha' ? NONCHA_LIVES : START_LIVES;
    this.lives = this.maxLives;
    this.paused = false;
    this.startLevel(true);
  }

  /** @param {boolean} [freshGame] begin van een spel (de eerste hulpdienst komt dan snel) */
  startLevel(freshGame = false) {
    // Rad van fortuin: verkeer sneller of langzamer, een paar levels lang
    this.speedBoost = this.speedLevels > 0 ? this.speedFactor : 1;
    this.speedLevelsLeft = this.speedLevels; // incl. dit level (voor de melding)
    if (this.speedLevels > 0) this.speedLevels -= 1;
    this.traffic.speedFactor = this.raceSettings ? this.raceSettings.speed || 1 : this.speedBoost;
    this.traffic.race = this.raceSettings;
    this.traffic.enemiesAllowed = this.specialsAllowed; // vijanden: gewoon spel en extra pauze verdienen
    this.traffic.reset(this.level, this.mode === 'duel' || this.mode === 'race' ? 'normal' : this.mode, freshGame);
    // Online race: iedereen dezelfde plaats op het bord (vorige plaats telt dan niet mee)
    this.place = this.mode === 'race' ? pickPlace(this.params.theme, '', this.traffic.rng) : pickPlace(this.params.theme, this.place);
    // Aantal rijen en de startrij hangen af van het wegtype
    for (const p of [this.player, this.player2]) {
      p.rows = this.layout.rows;
      p.startRow = this.layout.start;
    }
    for (const p of this.players) p.reset();
    this.moves2 = [];
    this.winner = -1;
    this.nearMisses = new Map(); // voertuig -> rijstrook: bijna geraakt, nog niet afgerekend
    this.furthestRow = this.layout.start;
    this.checkpointRow = this.layout.start; // megasnelweg: hier begin je na een aanrijding
    this.crossTime = 0;
    this.glimpseClock = 0;
    this.moves = [];
    this.hitBy = null;
    this.effect = null;
    this.safeTimer = 0;
    this.safeFrom = null;
    this.placeItems();
    if (this.mode === 'race') {
      // Online race: wachten op het startsein van de server (zie raceGo). Het weer kiest het
      // digibord (oude server zonder instellingen: geen mist of nacht).
      if (!this.raceSettings && (this.params.weather === 'fog' || this.params.weather === 'night')) this.params.weather = 'clear';
      this.items = [];
      this.state = 'countdown';
      this.setMessage(null);
      return;
    }
    this.state = 'playing';
    this.setMessage(this.levelMessage(), this.params.boss ? LEVEL_BANNER + 0.9 : LEVEL_BANNER + (this.extrasText() ? 0.5 : 0));
    this.onEvent('levelstart', { level: this.level });
  }

  // --- Online race ---------------------------------------------------------------
  // Status 'countdown' (staan klaar) -> 'playing' -> 'racefinished' (jij bent over, wacht op
  // de rest) of 'raceover' (iemand heeft gewonnen). Geen levens: geraakt = terug naar de start.

  /** Nieuwe ronde: zelfde seed en level als de anderen. spectator = hostscherm (alleen kijken). */
  newRace({ seed, level, round, spectator = false, startCol, clock = null, settings = null }) {
    this.spectator = spectator;
    this.raceRound = round;
    this.newGame('race', { seed, level, startCol, settings });
    this.raceClock = clock;
    this.trafficSteps = 0;
  }

  /**
   * Verkeer bijwerken tot de gedeelde racetijd, in vaste stapjes van 1/60 s. Zelfde seed + zelfde
   * aantal stapjes = op elk apparaat dezelfde auto's, hoe snel of traag het scherm ook tekent.
   * Loopt een apparaat achter (of komt het later binnen), dan haalt het in.
   */
  stepRaceTraffic() {
    const target = Math.floor(Math.max(0, this.raceClock()) * RACE_STEPS_PER_SECOND);
    let n = 0;
    while (this.trafficSteps < target && n < RACE_MAX_STEPS_PER_FRAME) {
      this.traffic.update(1 / RACE_STEPS_PER_SECOND);
      this.trafficSteps += 1;
      n += 1;
      // Controle: elke 5 s een vingerafdruk van het verkeer (de server vergelijkt met het digibord)
      if (this.trafficSteps % RACE_SYNC_EVERY === 0 && this.onRaceSync) this.onRaceSync(this.trafficSteps, this.trafficHash());
    }
    // Inhalen: geen stapel remgeluiden en aanrijdingen van seconden geleden
    if (n > 6) this.traffic.events.length = 0;
  }

  /** Vingerafdruk van het verkeer (soort, plek en snelheid van elk voertuig, en de wrakken). */
  trafficHash() {
    let h = 2166136261;
    const add = (text) => {
      for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    };
    for (const lane of this.traffic.lanes) {
      add(`L${lane.row}:`);
      for (const v of lane.vehicles) add(`${v.type},${v.x.toFixed(4)},${(v.speed || 0).toFixed(4)};`);
    }
    for (const w of this.traffic.wrecks) add(`W${w.x.toFixed(4)},${w.y.toFixed(4)};`);
    return (h >>> 0).toString(36);
  }

  /** Startsein: lopen! */
  raceGo() {
    if (this.mode !== 'race' || this.state !== 'countdown') return;
    this.state = 'playing';
    this.crossTime = 0;
    this.moves = [];
    this.setMessage({ title: 'Lopen!', text: 'Wie het eerst aan de overkant is, wint', toast: true }, 1.4);
    this.onEvent('levelstart', { level: this.level });
  }

  /** Iemand heeft gewonnen (of de host stopte de ronde). */
  raceOver() {
    if (this.mode !== 'race') return;
    this.state = 'raceover';
    this.moves = [];
    this.hitBy = null;
  }

  /** Poppetjes tonen? (niet in het menu, en niet op het hostscherm) */
  get showPlayers() {
    return this.state !== 'ready' && this.state !== 'gameover' && !this.spectator;
  }

  /** Wat er dit level bijzonder is (weer, wegwerkzaamheden, file), voor de melding. */
  extrasText() {
    const parts = [];
    if (this.params.event === 'works') parts.push('Wegwerkzaamheden');
    if (this.params.event === 'jam') parts.push('Spitsfile: steek over als het stilstaat');
    if (WEATHER_NAMES[this.params.weather]) parts.push(WEATHER_NAMES[this.params.weather][0].toUpperCase() + WEATHER_NAMES[this.params.weather].slice(1));
    if (this.speedBoost && this.speedBoost !== 1) {
      const left = this.speedLevelsLeft;
      const pct = Math.round(Math.abs(this.speedBoost - 1) * 100);
      parts.push(`Rad: verkeer ${pct}% ${this.speedBoost > 1 ? 'sneller' : 'langzamer'}${left > 1 ? ` (nog ${left} levels)` : ' (laatste level)'}`);
    }
    return parts.join(' · ');
  }

  levelMessage() {
    const extras = this.extrasText();
    const add = (text) => (extras ? `${text} · ${extras}` : text);
    if (this.mode === 'duel') {
      return {
        title: 'Klaar? Lopen!',
        text: add(`Wie het eerst aan de overkant is, wint${this.params.autobahn ? ' · Autobahn!' : ''}`),
        toast: true,
      };
    }
    if (this.params.boss === 'transport') {
      return { title: 'Eindbaas: exceptioneel transport!', text: add('Pas op voor de lange windmolenwieken'), toast: true };
    }
    if (this.params.boss === 'circuit') {
      return { title: `Eindbaas: circuit ${this.place}!`, text: add('Raceauto’s, allemaal dezelfde kant op'), toast: true };
    }
    if (!this.params.autobahn) {
      return {
        title: `Level ${this.level}`,
        text: add(`${this.theme.label} · maximaal ${this.params.speedLimit} ${this.theme.mph ? 'mph' : 'km/u'} · naar ${this.place}`),
        toast: true,
      };
    }
    // Eerste level boven de limiet: welkom op de Autobahn
    const first = this.level <= 1 || !levelParams(this.level - 1, this.mode).autobahn;
    return first
      ? { title: 'Welkom op de Autobahn!', text: add(`Level ${this.level} · geen snelheidslimiet · naar ${this.place}`), toast: true }
      : { title: `Level ${this.level}`, text: add(`Autobahn · geen snelheidslimiet · naar ${this.place}`), toast: true };
  }

  // --- Verzamelen ------------------------------------------------------------

  /** Spulletjes van dit land op willekeurige plekken op de weg (niet op de bermen). */
  placeItems() {
    this.items = [];
    const item = this.theme.item;
    if (!item) return;
    const rows = [];
    this.layout.kinds.forEach((k, r) => {
      if (k === 'road' || k === 'bike' || k === 'median') rows.push(r);
    });
    const used = new Set();
    for (let i = 0; i < ITEMS_PER_LEVEL && rows.length; i++) {
      for (let tries = 0; tries < 20; tries++) {
        const row = rows[Math.floor(Math.random() * rows.length)];
        const col = 1 + Math.floor(Math.random() * 11);
        if (used.has(`${col},${row}`)) continue;
        used.add(`${col},${row}`);
        this.items.push({ type: item, col, row, t: Math.random() * 6 });
        break;
      }
    }
    // Special: een ?-blok op een rijstrook (niet in de race, niet blind of samen)
    if (this.specialsAllowed && this.level >= SPECIAL_FROM_LEVEL && Math.random() < SPECIAL_CHANCE) {
      const roads = this.traffic.lanes.filter((l) => l.kind === 'road').map((l) => l.row);
      for (let tries = 0; tries < 20 && roads.length; tries++) {
        const row = roads[Math.floor(Math.random() * roads.length)];
        const col = 2 + Math.floor(Math.random() * 9);
        if (used.has(`${col},${row}`)) continue;
        this.items.push({ type: 'special', col, row, t: Math.random() * 6 });
        break;
      }
    }
  }

  /** Specials alleen in het gewone spel en bij extra pauze verdienen. */
  get specialsAllowed() {
    return this.mode === 'normal' || this.mode === 'pauze';
  }

  // --- Specials ----------------------------------------------------------------

  /** Special uitvoeren (id uit SPECIALS, of willekeurig). Geeft de special terug. */
  activateSpecial(id) {
    // Baanwisselchaos kan alleen als er ergens twee stroken dezelfde kant op gaan
    const skip = this.traffic.canChaos() ? [] : ['chaos'];
    const sp = id ? SPECIALS.find((s) => s.id === id) : pickSpecial(Math.random, skip);
    if (!sp) return null;
    if (sp.id === 'shield') this.shield = sp.time; // los van andere specials (kan tegelijk)
    else if (sp.id === 'pileup') this.traffic.pileUp();
    else if (sp.id === 'chaos') {
      this.traffic.chaos = sp.time;
      this.effect = { id: sp.id, t: sp.time, dur: sp.time };
    } else if (sp.time) this.effect = { id: sp.id, t: sp.time, dur: sp.time };
    this.onEvent('special', { special: sp, good: sp.good });
    return sp;
  }

  /** Snelheid van het verkeer door een special (1 = gewoon, 0 = stil). */
  get effectScale() {
    if (!this.effect) return 1;
    const sp = SPECIALS.find((s) => s.id === this.effect.id);
    return sp && typeof sp.scale === 'number' ? sp.scale : 1;
  }

  /** Spook of net gered door het schild: het verkeer kan je niet raken. */
  get untouchable() {
    return !!(this.effect && this.effect.id === 'ghost');
  }

  updateEffect(dt) {
    if (this.safeTimer > 0) {
      this.safeTimer = Math.max(0, this.safeTimer - dt);
      if (this.safeTimer === 0) this.safeFrom = null;
    }
    if (this.shield > 0) {
      this.shield = Math.max(0, this.shield - dt);
      if (this.shield === 0) this.onEvent('specialend', { id: 'shield' });
    }
    if (!this.effect) return;
    this.effect.t -= dt;
    if (this.effect.t > 0) return;
    const id = this.effect.id;
    this.effect = null;
    this.onEvent('specialend', { id });
  }

  /** Staat speler p op een spulletje? Dan oppakken (punten + verzameling, zie main.js). */
  pickUp(p, who = 0) {
    const i = this.items.findIndex((it) => it.col === p.col && it.row === p.row);
    if (i === -1) return;
    const [it] = this.items.splice(i, 1);
    if (it.type === 'special') {
      this.activateSpecial();
      return;
    }
    const points = ITEM_POINTS * this.level * this.multiplier;
    if (this.mode !== 'duel') this.score += points;
    this.onEvent('collect', { item: it.type, points, player: who, x: it.col + 0.5 });
  }

  // --- Invoer -------------------------------------------------------------

  /** @param {number} who speler (0 of 1); alleen in samen spelen van belang */
  handleMove(dx, dy, who = 0) {
    if (this.paused || this.state !== 'playing') return;
    const queue = who === 1 && this.mode === 'duel' ? this.moves2 : this.moves;
    const p = this.players[who] || this.player;
    if (p.hitTimer > 0) return;
    if (queue.length < MAX_QUEUED_MOVES) queue.push([dx, dy]);
  }

  get active() {
    return this.state === 'playing' || this.state === 'hit' || this.state === 'levelclear';
  }

  /** Snelkoppeling: direct naar een ander level (telt daarna niet meer voor de highscores). */
  jumpLevel(delta) {
    // Niet in samen spelen, en niet bij extra pauze verdienen (dan zou je kunnen valsspelen)
    if (this.mode === 'duel' || this.mode === 'pauze' || this.mode === 'race' || this.paused || !this.active) return;
    const level = Math.min(MAX_LEVEL, Math.max(1, this.level + delta));
    if (level === this.level) return;
    this.level = level;
    this.practice = true;
    this.startLevel();
  }

  togglePause() {
    // Online race: de anderen lopen door, dus het spel staat nooit stil
    if (!this.active || this.mode === 'race') return;
    this.paused = !this.paused;
    this.moves = [];
    this.moves2 = [];
  }

  pause() {
    if (!this.paused) this.togglePause();
  }

  resume() {
    if (this.paused) this.togglePause();
  }

  /** Stoppen vanuit het pauzemenu: telt als game over (score kan nog in de highscores). */
  quit() {
    if (!this.active) return;
    this.paused = false;
    this.gameOver();
  }

  /** Terug naar het menu: alleen verkeer, geen speler-acties. */
  idle() {
    this.paused = false;
    this.state = 'ready';
    this.moves = [];
    this.moves2 = [];
    this.setMessage(null);
  }

  // --- Spelverloop --------------------------------------------------------

  update(dt) {
    if (this.paused) return;
    this.time += dt;
    // Noncha: tijdens de onthulling staat het verkeer stil, zodat je ziet wat je raakte.
    const frozen = this.state === 'hit' && this.mode === 'noncha';
    // Vijanden: waar sta je? (de RAM-rijder geeft gas als je in zijn pad staat, het busje zoekt je op)
    if (this.state === 'playing' && this.specialsAllowed && !this.untouchable) {
      const t = this.traffic.target || (this.traffic.target = { row: 0, x: 0 });
      t.row = this.player.row;
      t.x = this.player.col + 0.5;
    } else this.traffic.target = null;
    if (this.mode === 'race' && this.raceClock) this.stepRaceTraffic();
    else if (!frozen) {
      // Special: verkeer stil (bevriezen), langzamer of sneller
      const scale = this.active ? this.effectScale : 1;
      if (scale > 0) this.traffic.update(dt * scale);
    }
    if (this.active) this.updateEffect(dt);
    // Gebeurtenissen uit het verkeer (gepiep van remmen, aanrijding) alleen tijdens het spelen
    if (this.traffic.events.length) {
      const events = this.traffic.events.splice(0);
      if (this.active) for (const e of events) this.onEvent(e.type, e);
    }
    for (const p of this.players) p.update(dt);

    if (this.messageTimer > 0) {
      this.messageTimer -= dt;
      if (this.messageTimer <= 0) this.message = null;
    }

    switch (this.state) {
      case 'playing':
        if (this.mode === 'duel') this.updateDuel(dt);
        else this.updatePlaying(dt);
        break;
      case 'duelwon':
        this.timer -= dt;
        if (this.timer <= 0) {
          this.state = 'duelover';
          this.onDuelOver({ winner: this.winner, wins: this.wins.slice() });
        }
        break;
      case 'hit':
        this.timer -= dt;
        if (this.timer <= 0) this.afterHit();
        break;
      case 'levelclear':
        this.timer -= dt;
        if (this.timer <= 0) {
          if (this.wheelAllowed && this.score >= this.wheelNext) {
            // Rad van fortuin: eerst kiezen (draaien of overslaan), dan pas het volgende level
            this.wheelNext = (Math.floor(this.score / WHEEL_EVERY) + 1) * WHEEL_EVERY;
            this.wheelPick = -1;
            this.state = 'wheel';
            this.moves = [];
            this.setMessage(null);
            this.onWheel({ score: this.score });
          } else {
            this.level += 1;
            this.startLevel();
          }
        }
        break;
      default:
        break;
    }
  }

  updatePlaying(dt) {
    this.crossTime += dt;
    this.glimpseClock += dt;
    if (this.moves.length && this.player.cooldown <= 0) {
      const [dx, dy] = this.moves.shift();
      if (this.player.tryMove(dx, dy)) {
        const row = this.player.row;
        const kind = this.layout.kinds[row];
        if (kind === 'checkpoint' && row < this.checkpointRow) {
          // Megasnelweg: nieuw checkpoint gehaald (na een aanrijding begin je hier)
          this.checkpointRow = row;
          this.onEvent('checkpoint', { number: this.layout.checkpoints.length - this.layout.checkpoints.indexOf(row) });
        } else if (kind === 'median' || kind === 'checkpoint') this.onEvent('median');
        else if (row === this.layout.start && dy > 0) this.onEvent('start');
        else if (row !== ROW_FINISH) this.onEvent('step');
        this.pickUp(this.player);
      } else if (this.player.cooldown <= 0) {
        this.onEvent('blocked');
      }
    }

    // Alleen punten voor rijen die je in deze oversteek nog niet gehaald had.
    if (this.player.row < this.furthestRow) {
      this.score += ROW_POINTS * (this.furthestRow - this.player.row) * this.multiplier;
      this.furthestRow = this.player.row;
    }

    if (this.player.row === ROW_FINISH) {
      const [x0, x1] = this.player.hitbox();
      this.checkNearMiss(x0, x1); // net ontsnapt in de laatste strook telt ook
      if (this.mode === 'race') {
        this.state = 'racefinished';
        this.moves = [];
        this.onEvent('finish', { bonus: 0 });
        this.onRaceFinish({ time: this.crossTime, round: this.raceRound });
        return;
      }
      this.levelClear();
      return;
    }

    const [xMin, xMax] = this.player.hitbox();
    if (this.untouchable) return; // spook: dwars door het verkeer (geen rakelings-punten)
    const vehicle = this.traffic.hitTest(this.player.row, xMin, xMax);
    // Net door het schild opgevangen: dat voertuig rijdt door je heen (alleen dat ene)
    if (vehicle && vehicle === this.safeFrom && this.safeTimer > 0) return;
    if (vehicle) this.hit(vehicle);
    else this.checkNearMiss(xMin, xMax);
  }

  /** Rakelings: bijna geraakt door een rijdend voertuig in jouw strook geeft punten (niet in samen spelen). */
  checkNearMiss(xMin, xMax) {
    if (this.mode === 'duel') return;
    const tr = this.traffic;
    const row = this.player.row;
    const lane = tr.laneByRow.get(row);
    if (lane && lane.kind === 'road') {
      for (const v of lane.vehicles) {
        if (v.nearMissed || v.fixed || v.skid !== undefined || this.nearMisses.has(v)) continue;
        const gap = tr.edgeGap(v, xMin, xMax);
        if (gap > 0 && gap < NEAR_MISS_GAP) this.nearMisses.set(v, lane);
      }
    }
    // Goed afgelopen? (voertuig weer ver genoeg weg, of jij bent uit de strook)
    for (const [v, vLane] of this.nearMisses) {
      const gone = vLane.vehicles.indexOf(v) < 0;
      if (!gone && vLane.row === row && tr.edgeGap(v, xMin, xMax) < NEAR_MISS_CLEAR) continue;
      this.nearMisses.delete(v);
      if (gone) continue; // verdwenen of van strook gewisseld: telt niet
      v.nearMissed = true;
      const points = NEAR_MISS_POINTS * this.level * this.multiplier;
      this.score += points;
      this.onEvent('nearmiss', { points, vehicle: v, x: v.x + v.length / 2 });
    }
  }

  // --- Samen spelen ----------------------------------------------------------

  updateDuel(dt) {
    this.crossTime += dt;
    for (let i = 0; i < this.players.length && this.state === 'playing'; i++) {
      const p = this.players[i];
      const queue = i === 1 ? this.moves2 : this.moves;
      if (p.hitTimer > 0) {
        p.hitTimer -= dt;
        if (p.hitTimer <= 0) p.reset(); // terug naar de start
        continue;
      }
      if (queue.length && p.cooldown <= 0) {
        const [dx, dy] = queue.shift();
        if (p.tryMove(dx, dy)) {
          if (p.row === this.layout.median) this.onEvent('median', { player: i });
          else if (p.row !== ROW_FINISH) this.onEvent('step', { player: i });
          this.pickUp(p, i);
        } else {
          this.onEvent('blocked', { player: i });
        }
      }
      if (p.row === ROW_FINISH) {
        this.duelWin(i);
        return;
      }
      const [xMin, xMax] = p.hitbox();
      const vehicle = this.traffic.hitTest(p.row, xMin, xMax);
      if (vehicle) {
        p.hitTimer = p.hitDuration = DUEL_HIT_PAUSE;
        p.hitStyle = HEAVY.includes(vehicle.type) ? 'flat' : 'spin';
        const lane = this.traffic.laneByRow.get(p.row);
        p.hitDir = lane ? lane.dir : 1;
        queue.length = 0;
        this.onEvent('hit', { vehicle, player: i });
      }
    }
  }

  duelWin(i) {
    this.winner = i;
    this.wins[i] += 1;
    this.state = 'duelwon';
    this.timer = DUEL_WIN_PAUSE;
    this.moves = [];
    this.moves2 = [];
    this.onEvent('duelwin', { player: i });
  }

  hit(vehicle) {
    this.nearMisses.clear(); // geraakt: geen rakelings-punten
    if (this.shield && this.mode !== 'race') {
      // Schild: deze aanrijding telt niet, en even onkwetsbaar om weg te komen
      this.shield = 0;
      this.safeTimer = SHIELD_SAFE;
      this.safeFrom = vehicle;
      this.onEvent('shieldhit', { vehicle });
      return;
    }
    // FREE CANDY-busje: heel soms écht snoep (punten, en hij rijdt door je heen) …
    if (vehicle.type === 'candy' && this.mode !== 'race' && Math.random() < CANDY_LUCK) {
      this.score += CANDY_POINTS;
      this.safeTimer = SHIELD_SAFE;
      this.safeFrom = vehicle;
      this.onEvent('candyluck', { points: CANDY_POINTS });
      return;
    }
    // … maar meestal ben je meteen af (meegenomen)
    const taken = vehicle.type === 'candy' && this.mode !== 'race';
    if (this.mode !== 'race') this.lives = taken ? 0 : this.lives - 1; // race: geen levens, alleen terug naar de start
    this.hitBy = vehicle;
    this.state = 'hit';
    this.timer = taken ? TAKEN_PAUSE : this.mode === 'noncha' ? NONCHA_REVEAL : HIT_PAUSE;
    this.hitDuration = this.timer;
    // Aanrijdingseffect: zwaar voertuig = plat als een pannenkoek, licht voertuig = wegtollen,
    // het busje = weg (meegenomen).
    this.hitStyle = taken ? 'taken' : HEAVY.includes(vehicle.type) ? 'flat' : 'spin';
    const lane = this.traffic.laneByRow.get(this.player.row);
    this.hitDir = lane ? lane.dir : 1;
    this.moves = [];
    this.onEvent('hit', { vehicle, taken });
  }

  afterHit() {
    this.hitBy = null;
    if (this.lives <= 0) {
      this.gameOver();
      return;
    }
    this.player.reset(this.checkpointRow);
    this.state = 'playing';
  }

  gameOver() {
    this.state = 'gameover';
    this.moves = [];
    this.setMessage(null);
    if (this.mode === 'pauze') this.banked.push(this.score); // score van deze beurt vastzetten
    this.onEvent('gameover');
    this.onGameOver({
      mode: this.mode,
      score: this.score,
      level: this.level,
      practice: this.practice,
      attempt: this.attempt,
      attempts: PAUZE_ATTEMPTS,
      banked: this.banked.slice(),
    });
  }

  levelClear() {
    const timeBonus = Math.round(Math.max(0, TIME_BONUS_WINDOW - this.crossTime) * TIME_BONUS_PER_SECOND);
    const bonus = (FINISH_POINTS_PER_LEVEL * this.level + timeBonus) * this.multiplier;
    this.score += bonus;
    this.state = 'levelclear';
    this.timer = LEVEL_CLEAR_PAUSE;
    this.moves = [];
    this.onEvent('finish', { bonus });
    this.setMessage(
      {
        // points: in de HUD-balk bovenin tonen, niet over de weg (zie syncHud in main.js)
        points: `+${bonus}`,
        title: 'Overgestoken!',
        text: `tijdbonus ${timeBonus}${this.multiplier > 1 ? `, ×${this.multiplier}` : ''}`,
        toast: true,
      },
      LEVEL_CLEAR_PAUSE,
    );
  }
}
