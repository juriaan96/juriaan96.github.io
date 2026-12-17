import {
  COLS,
  LANES,
  VEHICLE_TYPES,
  EMERGENCY_TYPES,
  DSI_CONVOY,
  DSI_SPACING,
  TRANSPORT_CONVOY,
  SPAWN_MARGIN,
  VEHICLE_HIT_INSET,
  levelParams,
} from './config.js?v=f0c2623';
import { layoutFor } from './themes.js?v=f0c2623';

const ACCEL = 3; // vakjes/s², optrekken
const BRAKE = 8; // vakjes/s², afremmen
const WARMUP_SECONDS = 30;
const WARMUP_STEP = 1 / 30;

// Hulpdiensten (brandweer, ambulance, politie, af en toe een DSI-colonne): ver buiten beeld,
// zodat je de sirene al hoort aankomen voordat hij voorbij raast. Ze rijden met vaste hoge
// snelheid en vertrekken alleen als ze binnen beeld niemand kunnen inhalen; het verkeer erachter
// wacht tot ze voorbij zijn (gewone spawn-regels), dus er blijft altijd een haalbaar gat.
const EMERGENCY_FAR = 20; // vakjes extra buiten beeld (zo hoor je hem ruim 2 s van tevoren)
const EMERGENCY_FIRST = [2, 5]; // seconden tot de eerste (per spel; de wachttijd loopt door over levels)
const EMERGENCY_DELAY = [12, 25]; // seconden tussen twee hulpdiensten
const EMERGENCY_SPEED = [6, 11]; // vakjes/s (min, max)
const EMERGENCY_SPEED_FACTOR = 2.4; // t.o.v. de rijstrooksnelheid
const EMERGENCY_WAIT = 15; // s maximaal ruimte maken; daarna (zelden) overslaan
const CONVOY_CHANCE = 0.25; // kans dat het een DSI-colonne is

// Aanrijdingen: een auto remt piepend, de achterligger knalt erop en beide tollen weg, ook
// schuin over andere rijstroken. De wrakken blijven even liggen (verkeer erachter staat stil),
// daarna worden ze weggesleept. Je hoort eerst het gepiep, zodat je nog kunt uitwijken.
const CRASH_FIRST = [15, 30]; // s tot de eerste aanrijding in een spel
const CRASH_DELAY = [30, 60]; // s tussen twee aanrijdingen
const SKID_TIME = 0.55; // s remmen (gepiep) voor de klap
const WRECK_SLIDE = 1.4; // s maximaal wegtollen
const WRECK_STAY = 6; // s blijven liggen
const WRECK_FADE = 0.6; // s wegslepen (vervagen)

// Spitsfile: het verkeer rijdt een tijdje, staat dan stil, en trekt weer op
const JAM_GO = [4, 7]; // s rijden
const JAM_STOP = [3, 5]; // s stilstaan
// Eindbaas "exceptioneel transport": langzaam, lang, met begeleidingsauto's
const TRANSPORT_FIRST = [2, 4];
const TRANSPORT_DELAY = [7, 11];
const TRANSPORT_SPEED = 0.45; // t.o.v. de rijstrooksnelheid
const TRANSPORT_SPACING = 0.6;
// Van rijstrook wisselen: eerst knipperen, dan in ±0,6 s opschuiven (alleen als er ruimte is)
const LANE_CHANGE_FROM = 2; // vanaf dit level
const LANE_CHANGE_DELAY = [0.3, 1.1]; // s tussen twee pogingen (in hogere levels nog korter)
export const SIGNAL_TIME = 1.2; // s knipperen voordat hij gaat
export const SHIFT_TIME = 0.6; // s opschuiven naar de andere strook
const SIGNAL_GIVE_UP = 1.5; // s extra wachten op ruimte (die achterligger maakt), daarna knipperlicht uit
// Vijanden: af en toe één bijzondere bestuurder (alleen als de game het toestaat, niet bij een
// eindbaas). Per soort: vanaf welk level, hoe vaak (weight), snelheid (× zijn gewone snelheid,
// telkens anders na pace s), strookwissels (elke change s; signal = s knipperen, 0 = zonder
// knipperlicht; shift = s opschuiven), vol gas als jij in zijn pad staat (boost/rage), hoe vaak hij
// jouw strook opzoekt (toPlayer), hoe dicht hij erop kleeft (gap) en hoe hard hij optrekt (accel).
// rightPass: haalt rechts in (naar de strook verder van de middenberm).
// hunt: stuurt naar jouw strook zolang je nog een eind voor hem staat (niet vlak voor je neus).
// sprint: kans om zomaar vol gas te geven als zijn tempo verandert.
// double: kans dat hij in één ruk twee stroken opschuift. Verder slingert hij steeds dezelfde kant
// op over alle stroken tot de rand, en dan weer terug.
export const ENEMIES = {
  ram: { from: 3, weight: 4, speed: [0.45, 1.2], pace: [0.4, 1.3], change: [0.05, 0.3], signal: 0.2, shift: 0.3, boost: 2.6, rage: 0.6, sprint: 0.5, hunt: true, toPlayer: 0, double: 0.45, gap: 0.4, accel: 5 },
  bmw: { from: 2, weight: 4, speed: [1.3, 1.65], pace: [0.6, 1.5], change: [0.05, 0.3], signal: 0, shift: 0.26, boost: 0, rage: 0, sprint: 0, toPlayer: 0.15, double: 0.5, gap: 0.25, accel: 3, rightPass: true },
  candy: { from: 4, weight: 3, speed: [0.55, 0.9], pace: [0.8, 2], change: [0.6, 1.5], signal: 0.8, shift: 0.6, boost: 0, rage: 0, sprint: 0, toPlayer: 0.75, double: 0, gap: 1, accel: 1 },
};
const ENEMY_FIRST = [2, 5]; // s tot de eerste vijand
const ENEMY_DELAY = [4, 8]; // s tot de volgende vijand
const ENEMY_MAX = 2; // hooguit zoveel tegelijk op de weg (van verschillende soorten)
const ENEMY_BOOST_MAX = 14; // vakjes/s, nooit sneller
const ENEMY_BOOST_TIME = [1.2, 2.2];
const ENEMY_SPOT = 7; // vakjes: zo ver vooruit ziet hij jou staan
const ENEMY_NEAR = 2.5; // vakjes (plus wat hij tijdens het wisselen rijdt): zo dichtbij stuurt hij niet meer jouw strook in
const DOUBLE_SHIFT = 1.4; // twee stroken opschuiven duurt zoveel keer langer
const ENEMY_EARLY = 1.5; // vakjes vóór de rand van het beeld mag hij al van baan wisselen
const ENEMY_HUNT_EARLY = 7; // ... en om jouw strook op te zoeken al zo ver ervoor
const CHAOS_EVERY = 0.12; // baanwisselchaos: zo vaak gaan er nieuwe knipperlichten aan
const CHAOS_PER_TICK = 3;
const CHAOS_SIGNAL_HEAD = 0.5; // s: zo veel korter knipperen tijdens de chaos (wel altijd even knipperen)
const LANE_CHANGERS = ['car', 'van', 'motor', 'sport', 'f1']; // f1: inhalen op het circuit

/**
 * Hoeveel rijen een voertuig dat van strook wisselt nog naast zijn (nieuwe) strook rijdt, voor
 * het tekenen: begint op het verschil met de oude strook en loopt vloeiend naar 0.
 */
const SHIFT_HIT_HALF = 0.5; // strookwissel: tot een halve rij naast de nieuwe strook telt de oude strook

export function laneShift(v) {
  if (!v.shift) return 0;
  const k = Math.min(1, v.shift.t / (v.shift.dur || SHIFT_TIME));
  return v.shift.dy * (1 - k * k * (3 - 2 * k));
}

/**
 * In welke rij (t.o.v. zijn nieuwe strook) een wisselend voertuig nu het meest staat: 0 = de
 * nieuwe strook; bij twee stroken in één ruk eerst de oude, dan de middelste, dan de nieuwe.
 */
function shiftRow(v) {
  const s = laneShift(v);
  const n = Math.floor(Math.abs(s) + SHIFT_HIT_HALF);
  return s < 0 ? -n : n;
}

function pickWeighted(mix, rng) {
  const entries = Object.entries(mix);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = rng() * total;
  for (const [key, w] of entries) {
    r -= w;
    if (r < 0) return key;
  }
  return entries[entries.length - 1][0];
}

/** Vrije ruimte tussen de achterkant van de voorligger en de neus van de volger. */
function gapBetween(dir, leader, follower) {
  return dir > 0 ? leader.x - (follower.x + follower.length) : follower.x - (leader.x + leader.length);
}

function isGone(dir, v) {
  return dir > 0 ? v.x > COLS + SPAWN_MARGIN : v.x + v.length < -SPAWN_MARGIN;
}

/** Halve afmetingen (x, rij) van een gedraaid wrak. */
function wreckExtent(w) {
  // Afgerond: sin/cos kunnen per browser in het laatste bitje verschillen, en dit bepaalt of
  // auto's remmen (online race: overal hetzelfde verkeer)
  const c = Math.round(Math.abs(Math.cos(w.rot)) * 1e9) / 1e9;
  const s = Math.round(Math.abs(Math.sin(w.rot)) * 1e9) / 1e9;
  const hl = w.v.length / 2;
  return [hl * c + 0.32 * s, hl * s + 0.32 * c];
}

/**
 * Verkeer per rijstrook. Een voertuig heeft x = linkerrand in vakjes.
 *
 * Haalbaarheid: de afstand tussen voertuigen wordt in tijd gekozen (minGapTime..maxGapTime)
 * en omgerekend naar afstand met de snelheid van de volger. Een sneller voertuig dat een
 * langzamer inhaalt, remt af en houdt minstens minGapTime aan. Zo is elk punt van een
 * rijstrook regelmatig minstens minGapTime seconden vrij.
 *
 * events: gebeurtenissen voor geluid ('skid', 'crash'), de game leest ze uit.
 */
export class Traffic {
  constructor(rng = Math.random) {
    this.rng = rng;
    this.params = levelParams(1);
    this.layout = layoutFor(this.params.theme);
    this.lanes = [];
    this.laneByRow = new Map();
    this.wrecks = [];
    this.events = [];
    this.shifting = [];
    this.laneChangeIn = Infinity;
    this.speedFactor = 1; // rad van fortuin (zie reset); online race: verkeerssnelheid van het digibord
    this.chaos = 0; // special "baanwisselchaos": nog zoveel s wisselt iedereen steeds van strook
    this.enemiesAllowed = false; // vijanden (game.js zet dit: gewoon spel en extra pauze verdienen)
    this.enemyIn = Infinity;
    this.target = null; // waar de speler staat { row, x } (voor de vijanden), of null
    this.race = null; // online race: kaart, weer en wegwerkzaamheden van het digibord (zie racesettings.js)
  }

  /**
   * @param {boolean} [freshGame] nieuw spel: de eerste hulpdienst en aanrijding komen snel.
   *   Anders lopen de wachttijden door vanaf het vorige level (een level duurt vaak korter).
   */
  reset(level, mode = 'normal', freshGame = true) {
    this.params = levelParams(level, mode, this.race, this.enemiesAllowed); // megasnelweg: alleen waar ook vijanden mogen
    if (freshGame) {
      // Nieuw spel: niets meenemen uit het vorige spel. Online race: anders loopt het verkeer
      // uit elkaar, want niet elk scherm rekende het vorige spel even lang door.
      this.nextEmergencyType = null;
      this.lastTransportDir = 0;
      this.paused = null;
      this.events.length = 0;
    }
    // Rad van fortuin (game.js): alles een tijdje sneller of langzamer. De gaten blijven in tijd
    // gelijk (zie minGapTime), dus oversteken blijft mogelijk.
    if (this.speedFactor && this.speedFactor !== 1) {
      this.params = Object.assign({}, this.params, { baseSpeed: this.params.baseSpeed * this.speedFactor });
    }
    this.level = level;
    this.shifting = []; // voertuigen die nu van strook wisselen: { v, from, to }
    this.chaos = 0;
    this.enemyOnRoad = false;
    this.laneChangeIn = Infinity; // pas na de opwarmtijd (zie onderaan)
    // Rijstroken en fietspaden van dit wegtype (zie themes.js); zonder eigen indeling 3 + 3
    this.layout = layoutFor(this.params.theme);
    this.lanes = (this.layout.lanes || LANES).map((cfg) => ({ kind: 'road', ...cfg, vehicles: [], next: null }));
    this.laneByRow = new Map(this.lanes.map((lane) => [lane.row, lane]));
    this.wrecks = [];
    if (this.params.event === 'works') this.closeLaneForWorks();
    // Spitsfile: begint rijdend
    this.jam = this.params.event === 'jam' ? { stop: false, t: this.between(JAM_GO) } : null;
    this.transportIn = this.params.boss === 'transport' ? this.between(TRANSPORT_FIRST) : Infinity;
    this.pendingTransport = null;
    for (const lane of this.lanes) this.planNext(lane);
    // Laat het verkeer alvast rijden zodat de weg meteen gevuld is (zonder hulpdiensten/ongelukken).
    const carry = this.emergencyIn;
    const carryCrash = this.crashIn;
    const carryEnemy = this.enemyIn;
    this.enemyIn = Infinity; // niet tijdens het opwarmen
    const wasPending = !!this.pendingEmergency; // was er al een onderweg? dan meteen weer
    this.emergencyIn = Infinity;
    this.crashIn = Infinity;
    this.pendingEmergency = null;
    for (let t = 0; t < WARMUP_SECONDS; t += WARMUP_STEP) this.update(WARMUP_STEP);
    this.events.length = 0;
    if (!freshGame && wasPending) this.emergencyIn = 0.5;
    else if (!freshGame && carry > 0 && carry < EMERGENCY_DELAY[1]) this.emergencyIn = carry;
    else this.emergencyIn = this.between(EMERGENCY_FIRST);
    this.crashIn = !freshGame && carryCrash > 0 && carryCrash < CRASH_DELAY[1] ? carryCrash : this.between(CRASH_FIRST);
    // Vijanden: niet bij een eindbaas; de wachttijd loopt door over levels
    if (this.enemiesAllowed && this.enemyKinds().length && !this.params.boss) {
      this.enemyIn = !freshGame && carryEnemy > 0 && carryEnemy < ENEMY_DELAY[1] ? carryEnemy : this.between(ENEMY_FIRST);
    } else this.enemyIn = Infinity;
    // Bijzondere levels: geen hulpdiensten bij een eindbaas, geen aanrijdingen bij file of eindbaas
    // (de wachttijd loopt na zo'n level gewoon verder)
    this.paused = { emergency: !!this.params.boss, crash: !!this.jam || !!this.params.boss };
    // In "extra pauze verdienen" wisselen auto's al vanaf level 1 van strook
    this.laneChangeIn = level >= (mode === 'pauze' ? 1 : LANE_CHANGE_FROM) ? this.between(LANE_CHANGE_DELAY) : Infinity;
  }

  /**
   * Wegwerkzaamheden: één rijstrook is afgezet (pionnen). Daar rijdt alleen af en toe een
   * werkwagen met een pijlwagen; het verkeer in dezelfde richting schuift in en rijdt langzamer.
   */
  closeLaneForWorks() {
    const roads = this.lanes.filter((l) => l.kind === 'road');
    if (roads.length < 2) return;
    // Liever een buitenste strook (zoals bij echte wegwerkzaamheden): rechts rijden, dus de strook
    // het verst in de rijrichting-rechts (lane.dir) van zijn eigen rijbaan
    const sameRoad = (a, b) => a.dir === b.dir && this.sameRoad(a, b.row);
    const outer = roads.filter((l) => !roads.some((o) => o !== l && sameRoad(l, o) && (o.row - l.row) * l.dir > 0));
    const lane = outer[Math.floor(this.rng() * outer.length)];
    for (const l of roads) if (l !== lane && sameRoad(l, lane)) l.speed *= 0.8;
    lane.kind = 'work';
    lane.speed = 0.3;
    lane.mix = { werkwagen: 1 };
    lane.gapScale = 4;
  }

  /** Spitsfile: afwisselend rijden en stilstaan. */
  updateJam(dt) {
    if (!this.jam) return;
    this.jam.t -= dt;
    if (this.jam.t > 0) return;
    this.jam.stop = !this.jam.stop;
    this.jam.t = this.between(this.jam.stop ? JAM_STOP : JAM_GO);
    this.events.push({ type: this.jam.stop ? 'jamstop' : 'jamgo' });
  }

  /** Eindbaas: een exceptioneel transport (wiek met begeleiders), om en om in beide richtingen. */
  updateTransport(dt) {
    const p = this.pendingTransport;
    if (p) {
      if (this.trySpawnConvoy(p.lane, TRANSPORT_CONVOY, p.lane.speed * this.params.baseSpeed * TRANSPORT_SPEED, 0, TRANSPORT_SPACING, { fixed: true })) {
        p.lane.hold = false;
        this.pendingTransport = null;
        this.transportIn = this.between(TRANSPORT_DELAY);
        this.events.push({ type: 'transport' });
      }
      return;
    }
    this.transportIn -= dt;
    if (this.transportIn > 0) return;
    const roads = this.lanes.filter((l) => l.kind === 'road' && l.dir !== this.lastTransportDir);
    if (!roads.length) return;
    const lane = roads[Math.floor(this.rng() * roads.length)];
    this.lastTransportDir = lane.dir;
    lane.hold = true; // het verkeer maakt eerst ruimte
    this.pendingTransport = { lane };
  }

  between([lo, hi]) {
    return lo + this.rng() * (hi - lo);
  }

  emergencyDelay() {
    return this.between(EMERGENCY_DELAY);
  }

  update(dt) {
    for (const lane of this.lanes) {
      this.moveLane(lane, dt);
      this.trySpawn(lane);
    }
    if (!this.paused || !this.paused.emergency) this.updateEmergency(dt);
    if (!this.paused || !this.paused.crash) this.updateCrash(dt);
    else this.updateWrecks(dt);
    this.updateJam(dt);
    this.updateTransport(dt);
    this.updateLaneChanges(dt);
    if (this.enemyIn !== Infinity || this.enemyOnRoad) this.updateEnemies(dt);
  }

  // --- Vijanden (RAM-rijder, BMW-rijder, FREE CANDY-busje) ----------------------------------

  /** Soorten vijanden die in dit level kunnen komen. */
  enemyKinds() {
    return Object.keys(ENEMIES).filter((k) => this.level >= ENEMIES[k].from);
  }

  updateEnemies(dt) {
    const foes = [];
    for (const l of this.lanes) for (const v of l.vehicles) if (v.enemy) foes.push([v, l]);
    // Ook een vijand die nog moet binnenkomen (lane.next) telt mee
    const coming = this.lanes.filter((l) => l.next && l.next.enemy).map((l) => l.next.type);
    this.enemyOnRoad = foes.length > 0 || coming.length > 0;
    if (foes.length + coming.length < ENEMY_MAX && this.enemyIn !== Infinity) {
      this.enemyIn -= dt;
      if (this.enemyIn <= 0) this.spawnEnemy(foes.map(([v]) => v.enemy.kind).concat(coming));
    }
    for (const [foe, lane] of foes) this.updateFoe(foe, lane, dt);
  }

  /** Eén vijand: snelheid, gas geven en van baan wisselen. */
  updateFoe(foe, lane, dt) {
    const e = foe.enemy;
    const cfg = ENEMIES[e.kind];
    const centre = foe.x + foe.length / 2;
    if (!e.seen && centre > 0 && centre < COLS) {
      e.seen = true;
      e.laneIn = Math.min(e.laneIn, 0.15); // in beeld: meteen beginnen met slingeren
      this.events.push({ type: e.kind, x: centre, row: lane.row });
    }
    if (foe.skid !== undefined) return; // botst al (kettingbotsing)
    // Snelheid: steeds anders, en (RAM) soms vol gas als jij in zijn pad staat
    const t = this.target;
    // Hoe ver staat de speler vóór hem (vakjes, negatief = achter hem)?
    const ahead = t ? (lane.dir > 0 ? t.x - (foe.x + foe.length) : foe.x - t.x) : -99;
    if (e.boost > 0) {
      e.boost -= dt;
      foe.desired = Math.min(ENEMY_BOOST_MAX, e.base * cfg.boost);
      if (e.boost <= 0) foe.desired = e.base * this.between(cfg.speed);
    } else {
      e.pace -= dt;
      if (e.pace <= 0) {
        e.pace = this.between(cfg.pace);
        foe.desired = e.base * this.between(cfg.speed);
        // Zomaar ineens vol gas: alleen in beeld en met wat ruimte voor zich (anders zie je het niet)
        const i = lane.vehicles.indexOf(foe);
        const room = i > 0 ? gapBetween(lane.dir, lane.vehicles[i - 1], foe) : Infinity;
        const inView = centre > 0 && centre < COLS && (lane.dir > 0 ? COLS - centre : centre) > 3;
        if (cfg.sprint && inView && room > 4 && this.rng() < cfg.sprint) this.foeBoost(foe, lane, e, cfg, centre);
      }
      e.look -= dt;
      if (cfg.boost && t && e.look <= 0) {
        e.look = 0.25;
        if (t.row === lane.row && ahead > -0.3 && ahead < ENEMY_SPOT && this.rng() < cfg.rage) this.foeBoost(foe, lane, e, cfg, centre);
      }
    }
    // Van baan wisselen: in beeld, of als hij eraan komt al vlak voor de rand (jagen: iets eerder,
    // zodat hij al in jouw strook het beeld in rijdt). Hangt hij achter een tragere voorligger,
    // dan wil hij meteen inhalen (de BMW-rijder liefst rechts).
    const before = lane.dir > 0 ? -centre : centre - COLS; // > 0: nog vóór het beeld
    const leaving = lane.dir > 0 ? centre > COLS - 0.5 : centre < 0.5;
    if (leaving || before > ENEMY_HUNT_EARLY) return;
    const i = lane.vehicles.indexOf(foe);
    const leader = i > 0 ? lane.vehicles[i - 1] : null;
    const stuck = leader && leader.speed < foe.desired - 0.3 && gapBetween(lane.dir, leader, foe) < 2.5;
    e.laneIn -= stuck ? dt * 4 : dt;
    if (e.laneIn > 0 || foe.signal || foe.shift) return;
    // Tijdens knipperen en opschuiven rijdt hij nog een stuk door: zo dichtbij stuurt hij niet
    // meer jouw strook in (hij moet je niet zomaar afrijden; je moet hem zien aankomen)
    const near = foe.speed * (cfg.signal + cfg.shift * DOUBLE_SHIFT) + ENEMY_NEAR;
    const tooNear = (row) => this.foeTooNear(foe, lane, row, near);
    // Jagen: staat de speler verderop op zijn rijbaan, dan stuurt hij naar die strook (en blijft daar)
    const hunt = cfg.hunt && t && ahead >= near && this.sameRoad(lane, t.row);
    if (before > ENEMY_EARLY && !(hunt && t.row !== lane.row)) return; // gewoon slingeren doet hij in beeld
    if (hunt && t.row === lane.row && !stuck) {
      e.laneIn = 0.2;
      return;
    }
    const sides = [-1, 1].filter((side) => {
      const to = this.neighbourLane(lane, side);
      return to && !tooNear(to.row) && this.roomIn(to, foe, 0.15) >= 0;
    });
    if (!sides.length) {
      e.laneIn = 0.1;
      return;
    }
    const toward = t ? Math.sign(t.row - lane.row) : 0;
    const right = lane.dir; // rechts = verder van de middenberm (rechts rijden)
    let side;
    if (cfg.rightPass && stuck && sides.indexOf(right) >= 0) side = right;
    else if (hunt && sides.indexOf(toward) >= 0) side = toward;
    else if (toward && sides.indexOf(toward) >= 0 && this.rng() < cfg.toPlayer) side = toward;
    else {
      // Slingeren: steeds dezelfde kant op over alle stroken, aan de rand (of als het daar vol is) weer terug
      if (sides.indexOf(e.sweep) < 0) e.sweep = sides.length > 1 ? sides[Math.floor(this.rng() * 2)] : sides[0];
      side = e.sweep;
    }
    // Soms twee stroken in één ruk (niet voorbij of vlak voor de speler)
    let lanes = 1;
    const to = this.neighbourLane(lane, side);
    const to2 = cfg.double && this.rng() < cfg.double ? this.neighbourLane(to, side) : null;
    if (to2 && !tooNear(to2.row) && !(hunt && to.row === t.row)) lanes = 2;
    // signal 0: zonder knipperlicht (meteen erheen); anders even knipperen
    foe.signal = cfg.signal ? { side, t: SIGNAL_TIME - cfg.signal, lanes } : { side, t: SIGNAL_TIME, silent: true, lanes };
    e.laneIn = this.between(cfg.change);
  }

  /** Zou vijand `foe` (in `lane`) de strook `row` van de speler binnen `near` vakjes vóór hem in sturen? */
  foeTooNear(foe, lane, row, near) {
    const t = this.target;
    if (!t || row !== t.row) return false;
    const ahead = lane.dir > 0 ? t.x - (foe.x + foe.length) : foe.x - t.x;
    return ahead > -1.5 && ahead < near;
  }

  /** Vijand geeft vol gas (met brullende motor en rook). */
  foeBoost(foe, lane, e, cfg, centre) {
    e.boost = this.between(ENEMY_BOOST_TIME);
    foe.desired = Math.min(ENEMY_BOOST_MAX, e.base * cfg.boost);
    e.laneIn = Math.min(e.laneIn, 0.1); // zit er iemand voor hem, dan gaat hij er meteen omheen
    this.events.push({ type: 'ramrev', x: centre, row: lane.row });
  }

  /** Ligt `row` op dezelfde rijbaan als `lane` (aaneengesloten rijstroken, zelfde richting)? */
  sameRoad(lane, row) {
    const step = Math.sign(row - lane.row);
    for (let r = lane.row + step; step && r !== row + step; r += step) {
      const l = this.laneByRow.get(r);
      if (!l || l.kind !== 'road' || l.dir !== lane.dir) return false;
    }
    return true;
  }

  /** Nieuwe vijand: komt bij de volgende kans binnen in een (liefst brede) rijstrook. */
  spawnEnemy(busy = []) {
    const all = this.enemyKinds();
    const free = all.filter((k) => busy.indexOf(k) < 0); // liefst een andere soort dan die er al is
    const kinds = free.length ? free : all;
    const roads = this.lanes.filter((l) => l.kind === 'road' && !l.hold && !(l.next && l.next.enemy));
    const wide = roads.filter((l) => this.neighbourLane(l, -1) || this.neighbourLane(l, 1));
    const pool = wide.length ? wide : roads;
    if (!pool.length || !kinds.length) {
      this.enemyIn = 5;
      return;
    }
    let r = this.rng() * kinds.reduce((sum, k) => sum + ENEMIES[k].weight, 0);
    let kind = kinds[kinds.length - 1];
    for (const k of kinds) {
      r -= ENEMIES[k].weight;
      if (r < 0) {
        kind = k;
        break;
      }
    }
    const lane = pool[Math.floor(this.rng() * pool.length)];
    const speed = this.params.baseSpeed * lane.speed * VEHICLE_TYPES[kind].speed;
    lane.next = { type: kind, speed, gap: lane.next ? lane.next.gap : speed, enemy: true };
    this.enemyIn = this.between(ENEMY_DELAY);
  }

  // --- Van rijstrook wisselen ---------------------------------------------------------------

  /** Buurstrook in dezelfde richting (rij erboven of eronder), of null. */
  neighbourLane(lane, side) {
    const to = this.laneByRow.get(lane.row + side);
    return to && to.kind === 'road' && lane.kind === 'road' && to.dir === lane.dir && !to.hold ? to : null;
  }

  /**
   * Is er in strook `to` genoeg ruimte voor v, voor én achter (zelfde marge als bij het
   * invoegen), zodat het gegarandeerde gat in die strook blijft bestaan? Geeft de plek in de
   * lijst terug, of -1.
   */
  roomIn(to, v, factor = 1, ahead = 0) {
    const { minGapTime } = this.params;
    const vs = to.vehicles;
    // ahead > 0: vooruitkijken (waar staan ze over `ahead` seconden, bij gelijke snelheid?)
    const at = (u) => (ahead ? { x: u.x + to.dir * u.speed * ahead, length: u.length } : u);
    const me = at(v);
    // Lijst: voorste eerst. Zoek de eerste die achter v rijdt.
    let i = 0;
    while (i < vs.length && (to.dir > 0 ? at(vs[i]).x > me.x : at(vs[i]).x < me.x)) i++;
    const leader = vs[i - 1];
    const follower = vs[i];
    if (leader && gapBetween(to.dir, at(leader), me) < minGapTime * Math.max(v.speed, leader.speed) * factor + 0.3) return -1;
    if (follower && gapBetween(to.dir, me, at(follower)) < minGapTime * Math.max(v.speed, follower.speed) * factor + 0.3) return -1;
    // Niet voor een hulpdienst of colonne invoegen (de RAM-rijder wel, als die ver genoeg achter is)
    if (follower && (follower.emergency || follower.fixed) && !(v.enemy && gapBetween(to.dir, me, at(follower)) > 3)) return -1;
    return i;
  }

  /** Voertuigen in een buurstrook die knipperen om naar deze strook te gaan. */
  signalsInto(lane) {
    let out = null;
    for (const side of [-1, 1]) {
      const from = this.laneByRow.get(lane.row + side);
      if (!from || from.dir !== lane.dir) continue;
      for (const v of from.vehicles) {
        if (v.signal && !v.shift && v.signal.side === -side) (out || (out = [])).push(v);
      }
    }
    return out;
  }

  /**
   * Extra "voorligger" voor v vanwege een strookwissel:
   * - rijdt er vóór v iemand die naar v's strook wil, dan houdt v daar afstand toe (ruimte maken);
   * - knippert v zelf, dan houdt v ook afstand tot de dichtstbijzijnde voorligger in de doelstrook.
   */
  courtesyLeader(lane, v, incoming) {
    let best = null;
    let bestGap = Infinity;
    const consider = (u) => {
      if (u === v) return;
      const gap = gapBetween(lane.dir, u, v);
      if (gap > -u.length && gap < bestGap) {
        best = u;
        bestGap = gap;
      }
    };
    if (incoming) for (const u of incoming) consider(u);
    if (v.signal && !v.shift) {
      const to = this.laneByRow.get(lane.row + v.signal.side);
      if (to && to.dir === lane.dir) for (const u of to.vehicles) consider(u);
    }
    return best;
  }

  updateLaneChanges(dt) {
    // Lopende wissels: opschuiven afmaken
    for (const s of this.shifting) s.v.shift.t += dt;
    this.shifting = this.shifting.filter((s) => {
      if (s.v.shift.t < (s.v.shift.dur || SHIFT_TIME)) return true;
      s.v.shift = null;
      s.v.signal = null;
      return false;
    });
    // Knipperende voertuigen: na het knipperen wisselen, als er ruimte is
    for (const lane of this.lanes) {
      for (const v of lane.vehicles.slice()) {
        const sig = v.signal;
        if (!sig || v.shift) continue;
        sig.t += dt;
        if (sig.t < SIGNAL_TIME) continue;
        const to = this.neighbourLane(lane, sig.side);
        // Invoegen mag iets krapper (60% van de minimumafstand); de achterligger remt daarna af
        const tight = this.chaos > 0 || v.enemy ? 0.2 : 0.6;
        // Vijand: niet (meer) jouw strook in als je inmiddels vlak voor hem staat
        const near = v.enemy ? v.speed * ENEMIES[v.enemy.kind].shift * DOUBLE_SHIFT + ENEMY_NEAR : 0;
        const tooNear = (l) => v.enemy && this.foeTooNear(v, lane, l.row, near);
        if (to && tooNear(to)) {
          v.signal = null;
          continue;
        }
        let at = to && !(this.jam && this.jam.stop) && v.skid === undefined ? this.roomIn(to, v, tight) : -1;
        if (at >= 0) {
          // Vijand: soms in één ruk twee stroken opschuiven (als de strook daarachter ook vrij is)
          let dest = to;
          const to2 = sig.lanes === 2 ? this.neighbourLane(to, sig.side) : null;
          const at2 = to2 && !tooNear(to2) ? this.roomIn(to2, v, tight) : -1;
          if (at2 >= 0) {
            dest = to2;
            at = at2;
          }
          lane.vehicles.splice(lane.vehicles.indexOf(v), 1);
          dest.vehicles.splice(at, 0, v);
          const dur = v.enemy ? ENEMIES[v.enemy.kind].shift : SHIFT_TIME;
          v.shift = { dy: lane.row - dest.row, t: 0, dur: dest === to ? dur : dur * DOUBLE_SHIFT };
          this.shifting.push({ v, from: lane, to: dest });
        } else if (sig.t > SIGNAL_TIME + SIGNAL_GIVE_UP) {
          v.signal = null; // geen ruimte gevonden: knipperlicht uit
        }
      }
    }
    // Af en toe begint er iemand te knipperen (baanwisselchaos: steeds, en bijna iedereen)
    const chaos = this.chaos > 0;
    if (chaos) {
      this.chaos -= dt;
      this.laneChangeIn = Math.min(this.laneChangeIn, CHAOS_EVERY);
    }
    this.laneChangeIn -= dt;
    if (this.laneChangeIn > 0) return;
    // Hoe hoger het level, hoe vaker (tot 2× zo vaak vanaf level 12)
    this.laneChangeIn = chaos ? CHAOS_EVERY : this.between(LANE_CHANGE_DELAY) / Math.min(2, 1 + Math.max(0, this.level - 2) * 0.1);
    const options = [];
    for (const lane of this.lanes) {
      for (const side of [-1, 1]) {
        if (!this.neighbourLane(lane, side)) continue;
        for (const v of lane.vehicles) {
          // Op het moment van wisselen (na het knipperen) moet hij nog goed in beeld zijn; bij hoge
          // snelheid begint hij dus al te knipperen als hij net binnenkomt.
          const centre = v.x + v.length / 2;
          const later = centre + lane.dir * v.speed * (SIGNAL_TIME + SHIFT_TIME * 0.5);
          if (centre < -3 || centre > COLS + 3) continue;
          if (chaos ? centre < -1 || centre > COLS + 1 : later < 1.5 || later > COLS - 1.5) continue;
          if (v.signal || v.shift || v.skid !== undefined) continue;
          if ((!chaos && !LANE_CHANGERS.includes(v.type)) || v.emergency || v.fixed) continue;
          // Alleen knipperen als er nu al ruim plek is (anders knippert hij voor niets)
          if (this.roomIn(this.neighbourLane(lane, side), v, chaos ? 0.15 : 0.7, chaos ? 0 : SIGNAL_TIME) < 0) continue;
          options.push([v, side]);
        }
      }
    }
    // Baanwisselchaos: een paar tegelijk
    for (let n = chaos ? CHAOS_PER_TICK : 1; n > 0 && options.length; n--) {
      const k = Math.floor(this.rng() * options.length);
      const [v, side] = options[k];
      v.signal = { side, t: chaos ? CHAOS_SIGNAL_HEAD : 0 }; // chaos: korter knipperen
      // Niet nog een keer dezelfde (andere kant op) in deze ronde
      for (let j = options.length - 1; j >= 0; j--) if (options[j][0] === v) options.splice(j, 1);
    }
  }

  /** Kan er van strook gewisseld worden? (ergens twee rijstroken naast elkaar dezelfde kant op) */
  canChaos() {
    return this.lanes.some((lane) => this.neighbourLane(lane, -1) || this.neighbourLane(lane, 1));
  }

  // --- Hulpdiensten -----------------------------------------------------------------------

  /**
   * Past hij nog niet (hij zou binnen beeld iemand inhalen), dan maakt het verkeer ruimte:
   * in die rijstrook voegt even niemand meer in (lane.hold) tot het past, maximaal EMERGENCY_WAIT s.
   */
  updateEmergency(dt) {
    const p = this.pendingEmergency;
    if (p) {
      p.wait += dt;
      // De vastgehouden strook, of een andere rijstrook die toevallig al vrij genoeg is
      const order = [p.lane].concat(this.lanes.filter((l) => l.kind === 'road' && l !== p.lane));
      if (order.some((lane) => this.trySpawnEmergency(lane, p.type))) {
        p.lane.hold = false;
        this.pendingEmergency = null;
        this.emergencyIn = this.emergencyDelay();
      } else if (p.wait > EMERGENCY_WAIT) {
        p.lane.hold = false;
        this.pendingEmergency = null;
        this.emergencyIn = 5;
      }
      return;
    }
    this.emergencyIn -= dt;
    if (this.emergencyIn > 0) return;
    // Alleen op de rijbaan (niet op het fietspad)
    const roads = this.lanes.filter((l) => l.kind === 'road');
    if (!roads.length) return;
    let type = this.nextEmergencyType;
    this.nextEmergencyType = null;
    if (!type) {
      type = this.rng() < CONVOY_CHANCE ? 'convoy' : EMERGENCY_TYPES[Math.floor(this.rng() * EMERGENCY_TYPES.length)];
    }
    // Past hij al ergens? Anders ruimte maken in de rijstrook die het minst tekortkomt.
    let lane = null;
    let best = -Infinity;
    for (const l of roads.slice().sort(() => this.rng() - 0.5)) {
      const margin = this.emergencyMargin(l, type);
      if (margin >= 0 && this.trySpawnEmergency(l, type)) {
        this.emergencyIn = this.emergencyDelay();
        return;
      }
      if (margin > best) {
        best = margin;
        lane = l;
      }
    }
    lane.hold = true;
    this.pendingEmergency = { lane, type, wait: 0 };
  }

  /** Hoe en waar een hulpdienst (of de hele DSI-colonne) in deze rijstrook zou ontstaan. */
  emergencyPlan(lane, type) {
    const units = type === 'convoy' ? DSI_CONVOY : [type];
    const speed = Math.min(EMERGENCY_SPEED[1], Math.max(EMERGENCY_SPEED[0], this.params.baseSpeed * lane.speed * EMERGENCY_SPEED_FACTOR));
    return this.convoyPlan(lane, units, speed, EMERGENCY_FAR, DSI_SPACING);
  }

  /** Een rij voertuigen die samen rijdt (colonne): totale lengte en startplek buiten beeld. */
  convoyPlan(lane, units, speed, far, spacing) {
    const L = units.reduce((s, u) => s + VEHICLE_TYPES[u].length, 0) + spacing * (units.length - 1);
    const x = lane.dir > 0 ? -SPAWN_MARGIN - far - L : COLS + SPAWN_MARGIN + far;
    return { units, L, speed, x, spacing };
  }

  /**
   * Ruimte over (in vakjes) als de hulpdienst nu zou vertrekken: >= 0 betekent dat hij
   * niemand inhaalt voordat hij weer uit beeld is. Een colonne telt als één lang voertuig.
   */
  emergencyMargin(lane, type) {
    return this.convoyMargin(lane, this.emergencyPlan(lane, type));
  }

  convoyMargin(lane, plan) {
    const { L, speed, x } = plan;
    // Zo lang duurt het voordat hij weer uit beeld (en uit de simulatie) is
    const travel = lane.dir > 0 ? COLS + SPAWN_MARGIN - x : x + L + SPAWN_MARGIN;
    const tGone = travel / speed;
    let margin = Infinity;
    for (const v of lane.vehicles) {
      // Vrije ruimte tussen zijn neus en de achterkant van dit voertuig
      const gap = lane.dir > 0 ? v.x - (x + L) : x - (v.x + v.length);
      // Tot dit voertuig zelf verdwijnt (iets voorzichtig gerekend: het kan nog wat afremmen)
      const vSpeed = Math.max(0.3, v.speed * 0.9);
      const vGone = lane.dir > 0 ? COLS + SPAWN_MARGIN - v.x : v.x + v.length + SPAWN_MARGIN;
      const t = Math.min(tGone, vGone / vSpeed);
      margin = Math.min(margin, gap < 0 ? -100 : gap - (speed - vSpeed) * t - 1.2);
    }
    return margin;
  }

  trySpawnEmergency(lane, type) {
    return this.placeConvoy(lane, this.emergencyPlan(lane, type), { emergency: true });
  }

  /** Colonne neerzetten als hij past (haalt niemand in en er is ruimte bij het begin). */
  trySpawnConvoy(lane, units, speed, far, spacing, flags) {
    return this.placeConvoy(lane, this.convoyPlan(lane, units, speed, far, spacing), flags);
  }

  placeConvoy(lane, plan, flags) {
    if (this.convoyMargin(lane, plan) < 0) return false;
    const { units, L, speed, x, spacing } = plan;
    // Voorste voertuig eerst (de lijst loopt van voor naar achter)
    let front = lane.dir > 0 ? x + L : x;
    for (const u of units) {
      const len = VEHICLE_TYPES[u].length;
      const vx = lane.dir > 0 ? front - len : front;
      lane.vehicles.push({ type: u, length: len, x: vx, desired: speed, speed, color: VEHICLE_TYPES[u].colors[0], convoy: units.length > 1, ...flags });
      front = lane.dir > 0 ? vx - spacing : vx + len + spacing;
    }
    return true;
  }

  // --- Aanrijdingen -------------------------------------------------------------------------

  updateCrash(dt) {
    this.updateWrecks(dt);
    this.crashIn -= dt;
    if (this.crashIn > 0) return;
    this.crashIn = this.tryCrash() ? this.between(CRASH_DELAY) : 2;
  }

  updateWrecks(dt) {
    // Voertuigen die aan het remmen zijn voor een aanrijding
    for (const lane of this.lanes) {
      for (const v of lane.vehicles) {
        if (v.skid === undefined) continue;
        v.skid -= dt;
        if (v.skid <= 0 && v.crashWith) this.impact(lane, v.crashWith, v);
        else if (v.skid <= 0 && v.spinOut) this.spinOut(lane, v);
      }
    }
    // Wrakken: wegtollen, blijven liggen, wegslepen
    for (const w of this.wrecks) {
      w.t += dt;
      if (w.phase === 'slide') {
        w.x += w.vx * dt;
        w.y += w.vy * dt;
        w.rot += w.vr * dt;
        const f = Math.max(0, 1 - 2.6 * dt);
        w.vx *= f;
        w.vy *= f;
        w.vr *= Math.max(0, 1 - 2.2 * dt);
        // Niet de bermen op (overkant en startberm blijven veilig)
        const lo = 1 + 0.3;
        const hi = this.layout.start - 0.3;
        if (w.y < lo || w.y > hi) {
          w.y = Math.min(hi, Math.max(lo, w.y));
          w.vy = -w.vy * 0.3;
        }
        // sqrt in plaats van hypot: overal exact dezelfde uitkomst (online race: zelfde verkeer op elk apparaat)
        if (w.t > WRECK_SLIDE || Math.sqrt(w.vx * w.vx + w.vy * w.vy) < 0.15) {
          w.phase = 'stay';
          w.t = 0;
        }
      } else if (w.phase === 'stay' && w.t > WRECK_STAY) {
        w.phase = 'fade';
        w.t = 0;
      }
    }
    this.wrecks = this.wrecks.filter((w) => !(w.phase === 'fade' && w.t > WRECK_FADE));
  }

  /** Kies twee voertuigen achter elkaar in beeld; de voorste remt, de achterste rijdt erop. */
  tryCrash() {
    if (this.wrecks.length) return false;
    const options = [];
    for (const lane of this.lanes) {
      if (lane.kind !== 'road') continue;
      const vs = lane.vehicles;
      for (let i = 0; i + 1 < vs.length; i++) {
        const a = vs[i];
        const b = vs[i + 1];
        if (a.emergency || b.emergency || a.skid !== undefined || b.skid !== undefined) continue;
        const centre = a.x + a.length / 2;
        if (centre < 2 || centre > COLS - 2) continue;
        if (gapBetween(lane.dir, a, b) > 4) continue;
        options.push([lane, a, b]);
      }
    }
    if (!options.length) return false;
    const [lane, a, b] = options[Math.floor(this.rng() * options.length)];
    a.skid = SKID_TIME * 0.6; // de voorste remt
    b.skid = SKID_TIME;
    b.crashWith = a;
    this.events.push({ type: 'skid', x: a.x + a.length / 2, row: lane.row });
    return true;
  }

  /**
   * Special "kettingbotsing": in elke rijstrook botsen (tot) twee paren in beeld op elkaar,
   * ook als er al wrakken liggen. Geeft het aantal botsingen terug.
   */
  pileUp() {
    let n = 0;
    const free = (v) => !v.emergency && !v.fixed && v.skid === undefined && !v.shift;
    const inView = (v) => v.x + v.length / 2 > 0.5 && v.x + v.length / 2 < COLS - 0.5;
    for (const lane of this.lanes) {
      if (lane.kind !== 'road') continue;
      const vs = lane.vehicles;
      let inLane = 0;
      for (let i = 0; i < vs.length && inLane < 2; i++) {
        const a = vs[i];
        const b = vs[i + 1];
        if (!free(a) || !inView(a)) continue;
        a.signal = null;
        if (b && free(b) && gapBetween(lane.dir, a, b) < 7) {
          // Kop-staart: de voorste remt, de achterste knalt erop
          a.skid = SKID_TIME * (0.4 + this.rng() * 0.4);
          b.skid = SKID_TIME * (0.8 + this.rng() * 0.4);
          b.crashWith = a;
          b.signal = null;
          i += 1; // b doet al mee
        } else {
          // Niemand vlak achter hem: slipt in zijn eentje en tolt de weg op
          a.skid = SKID_TIME * (0.5 + this.rng() * 0.5);
          a.spinOut = true;
        }
        inLane += 1;
        n += 1;
      }
    }
    if (n) this.events.push({ type: 'skid', x: COLS / 2, row: this.layout.median });
    return n;
  }

  /** De klap: beide voertuigen worden wrakken die alle kanten op tollen. */
  impact(lane, a, b) {
    lane.vehicles = lane.vehicles.filter((v) => v !== a && v !== b);
    b.x = lane.dir > 0 ? a.x - b.length : a.x + a.length; // bumper tegen bumper
    const up = this.rng() < 0.5 ? -1 : 1;
    const make = (v, push, side) => ({
      v,
      dir: lane.dir,
      x: v.x + v.length / 2,
      y: lane.row + 0.5,
      vx: lane.dir * (v.speed * push + 1.2),
      vy: side * (1.2 + this.rng() * 1.6),
      rot: 0,
      vr: (this.rng() < 0.5 ? -1 : 1) * (5 + this.rng() * 6),
      phase: 'slide',
      t: 0,
    });
    this.wrecks.push(make(a, 0.6, up), make(b, 0.25, -up));
    this.events.push({ type: 'crash', x: a.x + a.length / 2, row: lane.row });
    // Even later komt er een ambulance of politie langs
    this.nextEmergencyType = this.rng() < 0.5 ? 'ambulance' : 'police';
    if (!this.pendingEmergency) this.emergencyIn = Math.min(this.emergencyIn, 3);
  }

  /** Eén voertuig slipt en tolt in zijn eentje (kettingbotsing). */
  spinOut(lane, v) {
    lane.vehicles = lane.vehicles.filter((u) => u !== v);
    const side = this.rng() < 0.5 ? -1 : 1;
    this.wrecks.push({
      v,
      dir: lane.dir,
      x: v.x + v.length / 2,
      y: lane.row + 0.5,
      vx: lane.dir * (v.speed * 0.5 + 0.8),
      vy: side * (0.6 + this.rng() * 1.0),
      rot: 0,
      vr: (this.rng() < 0.5 ? -1 : 1) * (4 + this.rng() * 5),
      phase: 'slide',
      t: 0,
    });
    this.events.push({ type: 'crash', x: v.x + v.length / 2, row: lane.row });
  }

  /** Dichtstbijzijnde wrak vóór een voertuig in deze rijstrook (vrije ruimte), of Infinity. */
  wreckGapAhead(lane, v) {
    let best = Infinity;
    for (const w of this.wrecks) {
      if (w.phase === 'fade') continue;
      const [hx, hy] = wreckExtent(w);
      if (Math.abs(w.y - (lane.row + 0.5)) > hy + 0.35) continue;
      const gap = lane.dir > 0 ? w.x - hx - (v.x + v.length) : v.x - (w.x + hx);
      if (gap > -hx) best = Math.min(best, Math.max(0, gap));
    }
    return best;
  }

  // --- Rijden -------------------------------------------------------------------------------

  planNext(lane) {
    const mix = this.params.autobahn && lane.autobahnMix ? lane.autobahnMix : lane.mix;
    const type = pickWeighted(mix, this.rng);
    let speed = this.params.baseSpeed * lane.speed * VEHICLE_TYPES[type].speed;
    // Raceauto's zijn niet allemaal even snel: snelle lopen in en halen in via een andere strook
    if (type === 'f1') speed *= 0.88 + this.rng() * 0.24;
    const { minGapTime, maxGapTime } = this.params;
    const gapTime = (minGapTime + this.rng() * (maxGapTime - minGapTime)) * (lane.gapScale || 1);
    lane.next = { type, speed, gap: gapTime * speed };
  }

  moveLane(lane, dt) {
    const { minGapTime } = this.params;
    const vs = lane.vehicles;
    const anyWreck = this.wrecks.length > 0;
    // Strookwissels: wie wil invoegen (knippert naar deze strook) en naar welke strook knipper ik?
    const incoming = this.signalsInto(lane);
    for (let i = 0; i < vs.length; i++) {
      const v = vs[i];
      // Wrak voor je: stoppen (de rij erachter staat stil tot het is weggesleept)
      const wreckGap = anyWreck ? this.wreckGapAhead(lane, v) : Infinity;
      if (v.skid !== undefined) {
        // Remmen voor een aanrijding: de voorste remt hard, de achterste niet (en knalt erop)
        if (!v.crashWith) v.speed = Math.max(0, v.speed - BRAKE * 0.8 * dt);
        v.x += lane.dir * v.speed * dt;
        continue;
      }
      if (v.emergency || v.fixed) {
        // Hulpdienst of colonne (transport, werkwagen + pijlwagen): vaste snelheid (vertrekt
        // alleen als de weg vrij genoeg is). Komt hij toch vlak achter iemand (die onverwacht
        // afremde), dan remt hij af: nooit erdoorheen.
        if (wreckGap < 1.0 || (this.jam && this.jam.stop && lane.kind === 'road' && !v.emergency)) v.speed = Math.max(0, v.speed - BRAKE * dt);
        else if (i > 0 && gapBetween(lane.dir, vs[i - 1], v) < 1.0) v.speed = Math.min(v.speed, vs[i - 1].speed);
        else v.speed = Math.min(v.desired, v.speed + ACCEL * 2 * dt);
        v.x += lane.dir * v.speed * dt;
        continue;
      }
      let target = v.desired;
      let tooClose = false;
      // Vijanden kleven (ook bij vol gas: dan remt hij pas vlak achter zijn voorligger)
      const safe = v.enemy ? minGapTime * Math.min(v.desired, v.enemy.base) * ENEMIES[v.enemy.kind].gap : minGapTime * v.desired;
      if (i > 0) {
        const leader = vs[i - 1];
        const gap = gapBetween(lane.dir, leader, v);
        if (gap < safe * 1.5) target = Math.min(target, leader.speed);
        tooClose = gap < safe;
        if (tooClose) v.speed = Math.min(v.speed, leader.speed);
      }
      // Ruimte maken voor iemand die wil invoegen, en als ik zelf knipper: alvast afstand
      // houden tot mijn nieuwe voorligger. Zo is er na het knipperen bijna altijd plek.
      const extra = this.courtesyLeader(lane, v, incoming);
      if (extra) {
        const gap = gapBetween(lane.dir, extra, v);
        if (gap < safe * 1.5) target = Math.min(target, extra.speed * 0.95);
        if (gap < safe) {
          tooClose = true;
          v.speed = Math.min(v.speed, extra.speed);
        }
      }
      if (wreckGap < safe * 1.5) {
        target = 0;
        if (wreckGap < 0.3) v.speed = 0;
      }
      // Spitsfile: iedereen op de rijbaan stopt (fietsers rijden gewoon door)
      if (this.jam && this.jam.stop && lane.kind === 'road') target = 0;
      if (v.speed < target && !tooClose) v.speed = Math.min(target, v.speed + (v.enemy ? ACCEL * ENEMIES[v.enemy.kind].accel : ACCEL) * dt);
      else if (v.speed > target) v.speed = Math.max(target, v.speed - BRAKE * dt);
      v.x += lane.dir * v.speed * dt;
    }
    // Voorste voertuigen staan vooraan in de lijst.
    while (vs.length && isGone(lane.dir, vs[0])) vs.shift();
  }

  trySpawn(lane) {
    if (lane.hold) return; // ruimte maken voor een hulpdienst
    const { type, speed, gap } = lane.next;
    const spec = VEHICLE_TYPES[type];
    const last = lane.vehicles[lane.vehicles.length - 1];
    if (last) {
      const room =
        lane.dir > 0 ? last.x + SPAWN_MARGIN : COLS + SPAWN_MARGIN - (last.x + last.length);
      if (room < gap) return;
    }
    const first = {
      type,
      length: spec.length,
      x: lane.dir > 0 ? -SPAWN_MARGIN - spec.length : COLS + SPAWN_MARGIN,
      desired: speed,
      speed: last ? Math.min(speed, last.speed) : speed,
      color: spec.colors[Math.floor(this.rng() * spec.colors.length)],
    };
    lane.vehicles.push(first);
    if (lane.next.enemy && ENEMIES[type]) {
      first.enemy = { kind: type, base: speed, pace: 0.3, boost: 0, look: 0, laneIn: this.between(ENEMIES[type].change), seen: false };
      this.enemyOnRoad = true;
    }
    if (spec.follow) {
      // Werkwagen met een pijlwagen er vlak achter: ze rijden samen (vaste snelheid)
      const f = VEHICLE_TYPES[spec.follow];
      first.fixed = true;
      lane.vehicles.push({
        type: spec.follow,
        length: f.length,
        x: lane.dir > 0 ? first.x - 0.5 - f.length : first.x + first.length + 0.5,
        desired: speed,
        speed: first.speed,
        color: f.colors[0],
        fixed: true,
      });
    }
    this.planNext(lane);
  }

  /** Geeft het voertuig (of wrak) terug dat het bereik [xMin, xMax] in deze rij raakt, of null. */
  /**
   * Afstand (vakjes) tussen de botsrand van voertuig v en de speler [xMin, xMax]; ≤ 0 = raak.
   * Voor "rakelings" (bijna geraakt, zie game.js).
   */
  edgeGap(v, xMin, xMax) {
    return Math.max(v.x + VEHICLE_HIT_INSET - xMax, xMin - (v.x + v.length - VEHICLE_HIT_INSET));
  }

  hitTest(row, xMin, xMax) {
    // Op het gras (startberm, middenberm, overkant) ben je veilig: een uitstekend wrak van een
    // aanrijding op de weg ernaast kan je daar niet raken.
    const kind = this.layout && this.layout.kinds ? this.layout.kinds[row] : '';
    const onGrass = kind === 'start' || kind === 'finish' || kind === 'median' || kind === 'verge' || kind === 'checkpoint';
    for (const w of onGrass ? [] : this.wrecks) {
      if (w.phase === 'fade') continue;
      const [hx, hy] = wreckExtent(w);
      if (Math.abs(w.y - (row + 0.5)) < hy + 0.2 && w.x - hx + 0.1 < xMax && w.x + hx - 0.1 > xMin) return w.v;
    }
    // Een voertuig dat van strook wisselt, raakt je in de strook waar het op dat moment (zichtbaar)
    // het meest in staat: eerst nog de oude, vanaf halverwege de nieuwe. Zo kan een auto die al van
    // je strook af is, je niet meer raken (en een auto die er nog niet is ook niet).
    for (const s of this.shifting || []) {
      const off = shiftRow(s.v);
      if (!off || s.from.row - s.v.shift.dy + off !== row) continue; // from.row − dy = nieuwe strook
      const v = s.v;
      if (v.x + VEHICLE_HIT_INSET < xMax && v.x + v.length - VEHICLE_HIT_INSET > xMin) return v;
    }
    const lane = this.laneByRow.get(row);
    if (!lane) return null;
    for (const v of lane.vehicles) {
      if (v.shift && shiftRow(v)) continue; // nog vooral in de oude (of middelste) strook
      if (v.x + VEHICLE_HIT_INSET < xMax && v.x + v.length - VEHICLE_HIT_INSET > xMin) return v;
    }
    return null;
  }
}
