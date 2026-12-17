import { Game, MAX_LEVEL, raceStartCol } from './game.js?v=f0c2623';
import { Renderer } from './render.js?v=f0c2623';
import { Renderer3D } from './render3d.js?v=f0c2623';
import { rowKinds, ITEMS } from './themes.js?v=f0c2623';
import { BASES } from './character.js?v=f0c2623';
import { Input } from './input.js?v=f0c2623';
import { Gamepads } from './gamepad.js?v=f0c2623';
import { RaceClient, detectRaceServer } from './race.js?v=f0c2623';
import { drawQr } from './qr.js?v=f0c2623';
import { isBlockedName, BLOCKED_NAME_TEXT } from './namefilter.js?v=f0c2623';
import { ipToCode, codeToAddress } from './racecode.js?v=f0c2623';
import { RACE_MAPS, RACE_WEATHER, RACE_SPEEDS, RACE_LEVEL_MIN, RACE_LEVEL_MAX, raceMapName } from './racesettings.js?v=f0c2623';
import { cleanLook } from './character.js?v=f0c2623';
import { createAvatar } from './character.js?v=f0c2623';
import { Customizer, displayName } from './customizer.js?v=f0c2623';
import { FaceEditor, loadImageFile } from './face-editor.js?v=f0c2623';
import { AudioEngine } from './audio.js?v=f0c2623';
import { pauzeMinutes, PAUZE_ATTEMPTS, PAUZE_MAX_MINUTES, PAUZE_POINTS_PER_MINUTE, WHEEL_SEGMENTS, WHEEL_MAX_STAKE, SPECIALS } from './config.js?v=f0c2623';
import { breakIntro, breakResult, nextBreak, earlierStart, clock } from './schedule.js?v=f0c2623';
import {
  loadSettings,
  saveSettings,
  loadHighscores,
  qualifies,
  addHighscore,
  loadActiveProfile,
  loadProfiles,
  StorageError,
  NAME_MAX_LENGTH,
  addToCollection,
} from './storage.js?v=f0c2623';

// --- Noncha: "even kijken" (elke paar seconden kort het speelveld zien) -----------------

const glimpseGroup = document.getElementById('glimpse-group');
function renderGlimpse() {
  for (const btn of glimpseGroup.querySelectorAll('[data-glimpse]')) {
    const checked = Number(btn.dataset.glimpse) === settings.nonchaGlimpse;
    btn.setAttribute('aria-checked', String(checked));
    btn.tabIndex = checked ? 0 : -1;
  }
}
glimpseGroup.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-glimpse]');
  if (!btn) return;
  settings.nonchaGlimpse = Number(btn.dataset.glimpse);
  renderGlimpse();
  trySaveSettings();
});

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const canvas = $('game');
const toast = $('toast');
const hud = {
  root: $('hud'),
  level: $('hud-level'),
  score: $('hud-score'),
  lives: $('hud-lives'),
  pause: $('btn-pause'),
};
const screens = {
  menu: $('screen-menu'),
  pause: $('screen-pause'),
  gameover: $('screen-gameover'),
  highscores: $('screen-highscores'),
  settings: $('screen-settings'),
  customize: $('screen-customize'),
  face: $('screen-face'),
  noncha: $('screen-noncha'),
  duel: $('screen-duel'),
  duelover: $('screen-duelover'),
  pauze: $('screen-pauze'),
  pauzeresult: $('screen-pauzeresult'),
  wheel: $('screen-wheel'),
  race: $('screen-race'),
  racehost: $('screen-racehost'),
};
const srStatus = $('sr-status');

const settings = loadSettings();
let profile = loadActiveProfile();
const customizer = new Customizer(screens.customize, {
  onChange: (p) => {
    profile = p;
  },
  onPickPhoto: openFaceEditor,
});
const faceEditor = new FaceEditor($('face-canvas'), $('face-zoom'));
const audio = new AudioEngine();
audio.setVolume(settings.sound, settings.volume);
const game = new Game({ onGameOver: showGameOver, onEvent: onGameEvent, onDuelOver: showDuelOver, onWheel: showWheel, onRaceFinish: (r) => onRaceFinish(r) });
const renderer2d = new Renderer(canvas);
const canvas3d = $('game3d');
let renderer3d = null; // pas aangemaakt bij de eerste keer 3D
let renderer = renderer2d;

// Browsers staan geluid pas toe na een gebruikersactie.
for (const type of ['pointerdown', 'keydown']) {
  window.addEventListener(type, () => audio.unlock(), { capture: true });
}

// --- Geluid, trillen en meldingen bij spelgebeurtenissen ---------------------------

// Vijanden: melding als ze in beeld komen
const ENEMY_TEXT = {
  ram: ['🛻 Dodge RAM-rijder!', 'Wisselt steeds van baan en geeft zomaar gas'],
  bmw: ['🚗 BMW-rijder!', 'Rijdt te hard, geen knipperlicht en haalt rechts in'],
  candy: ['🍬 FREE CANDY-busje!', 'Raakt hij je, dan ben je meteen af'],
};
const VEHICLE_NAMES = { car: 'een auto', van: 'een bestelbus', truck: 'een vrachtwagen', motor: 'een motor', sport: 'een sportwagen', fire: 'de brandweer', ambulance: 'een ambulance', police: 'de politie', tractor: 'een trekker', bike: 'een fietser', bakfiets: 'een bakfiets', scooter: 'een snorfiets', dsi: 'de DSI', policemotor: 'een politiemotor', werkwagen: 'een werkwagen', pijlwagen: 'een pijlwagen', blade: 'het exceptioneel transport', begeleider: 'een begeleidingsauto', f1: 'een raceauto', ram: 'de Dodge RAM-rijder', bmw: 'de BMW-rijder', candy: 'het FREE CANDY-busje' };
/** Naam van een rij voor schermlezers; hangt af van het wegtype (fietspad, berm, rijstrook n). */
function rowName(row) {
  const kinds = rowKinds(game.params.theme);
  const fixed = { finish: 'de overkant', start: 'de startberm', median: 'de middenberm', bike: 'het fietspad', verge: 'de berm', checkpoint: 'het checkpoint' };
  if (fixed[kinds[row]]) return fixed[kinds[row]];
  // Rijstroken genummerd vanaf de startkant
  const roads = [];
  for (let r = kinds.length - 1; r >= 0; r--) if (kinds[r] === 'road') roads.push(r);
  return `rijstrook ${roads.indexOf(row) + 1}`;
}

/** Links/rechts-positie van de speler voor geluid: -0.8 (links) … 0.8 (rechts). */
const playerPan = (i = 0) => (((game.players[i] || game.player).col - 6) / 6) * 0.8;

/** Melding voor schermlezers (zichtbaar voor niemand, hoorbaar voor wie er een gebruikt). */
function announce(text) {
  srStatus.textContent = '';
  // Kleine vertraging zodat dezelfde tekst opnieuw wordt voorgelezen.
  setTimeout(() => (srStatus.textContent = text), 30);
}

function vibrate(pattern) {
  // Browsers staan trillen pas toe na een tik of toets op de pagina.
  const activated = !navigator.userActivation || navigator.userActivation.hasBeenActive;
  if (settings.vibrate && activated && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch (e) {
      // niet ondersteund
    }
  }
}

function onGameEvent(type, data = {}) {
  const who = data.player || 0;
  // Gebeurtenissen op een plek (aanrijding) klinken van die kant, anders vanaf de speler
  const me = game.players[who] || game.player;
  const pan = typeof data.x === 'number' ? Math.max(-1, Math.min(1, (data.x - (me.col + 0.5)) / 5)) : playerPan(who);
  if (type === 'wheel') audio.play(data.good ? 'wheelgood' : 'wheelbad');
  else audio.play(type === 'duelwin' ? 'finish' : type, { pan });
  if (type === 'crash') {
    announce('Ongeluk! Pas op, er tollen auto’s over de weg.');
    vibrate([60, 40, 120]);
  }
  if (type === 'collect') onCollect(data);
  if (type === 'special') onSpecial(data.special);
  if (type === 'shieldhit') {
    game.setMessage({ title: '🛡️ Schild!', text: 'Die aanrijding telt niet. Snel weg!', toast: true }, 1.4);
    announce('Je schild ving de klap op. Je hebt geen hartje verloren.');
    vibrate([40, 30, 40]);
  }
  if (type === 'specialend') announce('De special is voorbij.');
  if (ENEMY_TEXT[type] && game.state === 'playing') {
    const [title, text] = ENEMY_TEXT[type];
    game.setMessage({ title, text, toast: true }, 2.0);
    announce(`Pas op: ${title.replace(/^\S+ /, '')} ${text}.`);
  }
  if (type === 'candyluck') {
    game.setMessage({ points: `+${data.points}`, title: '🍬 Echt gratis snoep!', text: 'Je mocht gewoon doorlopen', toast: true }, 2.2);
    announce(`Echt gratis snoep! Plus ${data.points} punten.`);
    audio.play('wheelgood');
  }
  if (type === 'hit' && data.taken) {
    game.setMessage({ title: '🍬 Meegenomen!', text: 'Het FREE CANDY-busje nam je mee… Je bent af.', toast: true }, 2.2);
  }
  if (type === 'nearmiss') {
    game.setMessage({ points: `+${data.points}`, title: 'Rakelings!', text: 'bijna geraakt', toast: true }, 1.0);
    announce(`Rakelings! ${data.points} punten.`);
    vibrate(25);
  }
  if (type === 'jamstop') announce('De file staat stil: nu oversteken!');
  if (type === 'jamgo') announce('Het verkeer trekt weer op.');
  if (type === 'transport') announce('Exceptioneel transport komt eraan.');
  if (game.mode === 'duel') {
    onDuelEvent(type, who, data);
    return;
  }
  switch (type) {
    case 'finish':
      renderer.confetti(game.player.col + 0.5, game.player.row + 0.4);
      break;
    default:
      break;
  }
  switch (type) {
    case 'levelstart':
      announce(
        game.params.autobahn
          ? `Level ${data.level}. Autobahn: geen snelheidslimiet. Aan de overkant: ${game.place}.`
          : `Level ${data.level}. ${game.theme.label}, maximaal ${game.params.speedLimit} ${game.theme.mph ? 'mijl' : 'kilometer'} per uur. Aan de overkant: ${game.place}.`,
      );
      break;
    case 'median':
      announce('Middenberm.');
      break;
    case 'checkpoint':
      game.setMessage({ title: `🏁 Checkpoint ${data.number}!`, text: 'Word je geraakt, dan begin je hier weer', toast: true }, 1.8);
      announce(`Checkpoint ${data.number}. Word je geraakt, dan begin je hier weer.`);
      break;
    case 'finish':
      announce(`Overgestoken! Plus ${data.bonus} punten.`);
      break;
    case 'hit': {
      const left = game.lives;
      announce(
        `Geraakt door ${(data.vehicle && VEHICLE_NAMES[data.vehicle.type]) || 'een voertuig'}! ` +
          (game.mode === 'race' ? 'Terug naar de start.' : left > 0 ? `Nog ${left} ${left === 1 ? 'leven' : 'levens'}.` : 'Geen levens meer.'),
      );
      vibrate([120, 60, 160]);
      break;
    }
    default:
      break;
  }
}

/** ?-blok opgepakt: melden (de game voert de special zelf uit). */
function onSpecial(sp) {
  if (!sp) return;
  setTimeout(() => audio.play(sp.good ? 'wheelgood' : 'wheelbad'), 320); // na het ratelen van het ?-blok
  game.setMessage({ title: `${sp.icon} ${sp.name}`, text: sp.text, toast: true }, 2.2);
  announce(`Special: ${sp.name} ${sp.text}.`);
  vibrate(sp.good ? 30 : [60, 40, 60]);
  if (sp.id === 'ink') splatInk();
}

/** Inktvis: een handvol zwarte vlekken op willekeurige plekken over het speelveld. */
function splatInk() {
  const el = $('fx-ink');
  el.textContent = '';
  el.classList.remove('fading');
  for (let i = 0; i < 7; i++) {
    const b = document.createElement('div');
    b.className = 'blob';
    const size = 13 + Math.random() * 13; // % van de breedte van het speelveld
    b.style.width = `${size}%`;
    b.style.height = `${size * 1.4}%`;
    b.style.left = `${Math.random() * (100 - size)}%`;
    b.style.top = `${Math.random() * 75}%`;
    b.style.transform = `rotate(${Math.round(Math.random() * 360)}deg)`;
    el.appendChild(b);
  }
}

/** Badge linksboven (actieve special en schild) en de schermeffecten. */
function syncSpecials() {
  const playing = game.active && game.specialsAllowed;
  const e = playing ? game.effect : null;
  const sp = e ? SPECIALS.find((s) => s.id === e.id) : null;
  const parts = [];
  if (sp) parts.push(`${sp.icon} ${Math.ceil(e.t)}`);
  if (playing && game.shield > 0) parts.push(`🛡️ ${Math.ceil(game.shield)}`);
  const text = parts.join('  ');
  const badge = $('special-badge');
  if (shown.special !== text) {
    shown.special = text;
    badge.hidden = !text;
    badge.textContent = text;
    badge.className = `special-badge${sp ? (sp.good ? ' good' : ' bad') : game.shield ? ' good' : ''}`;
  }
  const frost = !!(sp && sp.id === 'freeze');
  if (shown.frost !== frost) $('fx-frost').hidden = !(shown.frost = frost);
  const ink = $('fx-ink');
  const inky = !!(sp && sp.id === 'ink');
  if (inky) {
    ink.hidden = false;
    // Laatste halve seconde: vervagen
    ink.classList.toggle('fading', e.t < 0.6);
  } else if (!ink.hidden) {
    ink.hidden = true;
    ink.textContent = '';
  }
}

/** Spulletje opgepakt: bewaren, melden, en misschien een nieuw poppetje vrijgespeeld. */
function onCollect({ item, points }) {
  const count = addToCollection(item);
  const words = ITEMS[item] || [item, item];
  const unlocked = Object.keys(BASES).find((id) => BASES[id].unlock && BASES[id].unlock.item === item && BASES[id].unlock.count === count);
  if (unlocked) {
    game.setMessage({ title: `Nieuw poppetje: ${BASES[unlocked].name}!`, text: `Kies het bij Poppetje maken (${count} ${words[1]} verzameld)`, toast: true }, 2.2);
    announce(`Nieuw poppetje vrijgespeeld: ${BASES[unlocked].name}!`);
    audio.play('finish');
  } else {
    const msg = `${count} ${count === 1 ? words[0] : words[1]} verzameld`;
    if (game.mode !== 'duel') game.setMessage({ points: `+${points}`, title: `${words[0]}!`, text: msg, toast: true }, 1.1);
    announce(`${words[0]}! ${msg}.`);
  }
}

function where() {
  if (!game.active) return;
  const p = game.player;
  audio.play('where', { row: p.row, start: game.layout.start, pan: playerPan() });
  const side = p.col < 5 ? 'links' : p.col > 7 ? 'rechts' : 'midden';
  announce(`Je staat op ${rowName(p.row)}, ${side} (positie ${p.col + 1} van 13).`);
}

// Alleen tijdens het spelen klinkt het verkeer (zacht in de normale modus).
// Tijdens de onthulling in noncha staat het verkeer stil, dan zwijgen de motoren.
const ENGINE_LEVEL = { normal: 0.35, noncha: 1 };
function updateAudio() {
  const playing = game.active && game.state !== 'hit' && !game.paused && current === 'game';
  // Samen spelen: luisteren vanuit het midden tussen beide spelers
  const ps = game.players;
  const x = ps.reduce((s, p) => s + p.col + 0.5, 0) / ps.length;
  const row = ps.reduce((s, p) => s + p.row, 0) / ps.length;
  const level = ENGINE_LEVEL[game.mode] || ENGINE_LEVEL.normal;
  audio.updateTraffic(game.traffic, playing ? { x, row: Math.round(row) } : null, playing ? level : 0);
  audio.setWeather(playing ? game.params.weather : '');
}

/**
 * Tijd (s) tot een voertuig in deze rij de speler bereikt; 0 als het er nu al staat,
 * null als er niets aankomt. Ook de kant waar het vandaan komt (pan -1 links … 1 rechts).
 */
function approaching(row) {
  const lane = game.traffic.laneByRow.get(row);
  if (!lane) return null;
  const [xMin, xMax] = game.player.hitbox();
  let best = null;
  for (const v of lane.vehicles) {
    const front = lane.dir > 0 ? v.x + v.length : v.x;
    const gap = lane.dir > 0 ? xMin - front : front - xMax;
    const passed = lane.dir > 0 ? v.x >= xMax : v.x + v.length <= xMin;
    if (passed) continue;
    const ttc = gap <= 0 ? 0 : gap / Math.max(0.1, v.speed);
    if (!best || ttc < best.ttc) best = { ttc, pan: lane.dir > 0 ? -0.7 : 0.7 };
  }
  return best;
}

/**
 * Noncha-hulp, als een parkeersensor:
 * - hoge piep: er komt iets aan in de strook vóór je (sneller = dichterbij);
 * - lage, dringende piep: er komt iets aan in jóuw strook;
 * - stilte: veilig om een stap vooruit te zetten.
 * Het piepje klinkt uit de kant waar het voertuig vandaan komt.
 */
const SENSOR_AHEAD = 1.4; // s vooruitkijken in de strook vóór je
const SENSOR_HERE = 1.0; // s vooruitkijken in je eigen strook
let nextBeepAt = 0;
function updateSensor(now) {
  if (game.mode !== 'noncha' || game.state !== 'playing' || game.paused || current !== 'game') return;
  if (now < nextBeepAt) return;
  const p = game.player;
  const here = approaching(p.row);
  const ahead = approaching(p.row - 1);
  if (here && here.ttc < SENSOR_HERE) {
    audio.play('danger', { pan: here.pan });
    nextBeepAt = now + 1000 * (0.08 + 0.25 * (here.ttc / SENSOR_HERE));
  } else if (ahead && ahead.ttc < SENSOR_AHEAD) {
    audio.play('sensor', { pan: ahead.pan });
    nextBeepAt = now + 1000 * (0.09 + 0.4 * (ahead.ttc / SENSOR_AHEAD));
  }
}

/**
 * Noncha: trillen als een voertuig heel dichtbij is in de huidige of de volgende rijstrook.
 * Sterker trillen voor de huidige strook. Maximaal één keer per 300 ms.
 */
let lastVibrate = 0;
function updateVibration(now) {
  if (game.mode !== 'noncha' || game.state !== 'playing' || game.paused || current !== 'game') return;
  if (!settings.vibrate || typeof navigator.vibrate !== 'function' || now - lastVibrate < 300) return;
  const p = game.player;
  const [xMin, xMax] = p.hitbox();
  let ms = 0;
  for (const [row, maxSeconds, strength] of [
    [p.row, 0.8, 80],
    [p.row - 1, 0.5, 35],
  ]) {
    const lane = game.traffic.laneByRow.get(row);
    if (!lane) continue;
    for (const v of lane.vehicles) {
      // Afstand tot contact in de rijrichting (negatief = al voorbij of erop)
      const gap = lane.dir > 0 ? xMin - (v.x + v.length) : v.x - xMax;
      if (gap >= 0 && gap / Math.max(0.1, v.speed) < maxSeconds) ms = Math.max(ms, strength);
    }
  }
  if (ms) {
    vibrate(ms);
    lastVibrate = now;
  }
}

if (new URLSearchParams(location.search).has('debug')) window.__snelweg = {
    game,
    audio,
    get renderer3d() {
      return renderer3d;
    },
    get race() {
      return race;
    },
  };

// --- Schermwissel ------------------------------------------------------------

let current = 'menu'; // 'game' of een sleutel uit screens
let backTarget = 'menu'; // waar "Terug" naartoe gaat vanuit highscores/instellingen

function show(name, { focus = true } = {}) {
  current = name;
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  hud.root.classList.toggle('is-hidden', name !== 'game' && name !== 'pause' && name !== 'wheel');
  app.classList.toggle('duel', game.mode === 'duel' && (name === 'game' || name === 'pause'));
  updateTouchControls();
  if (focus && screens[name]) focusFirst(screens[name]);
  if (name === 'game' && document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/** Elementen die met Tab of pijl omhoog/omlaag bereikbaar zijn (bij radiogroepen en tabs alleen de gekozen optie). */
function focusables(root) {
  return [...root.querySelectorAll('button, input, a[href], [tabindex]')].filter(
    (el) => el.tabIndex >= 0 && !el.disabled && !el.closest('[hidden]'),
  );
}

function focusFirst(root) {
  const el = root.querySelector('[data-autofocus]:not([hidden])') || focusables(root)[0];
  if (el) el.focus({ preventScroll: true });
  // Een lang paneel begint bovenaan (titel en uitleg eerst), ook als de focus lager staat.
  const panel = root.querySelector('.panel');
  if (panel) panel.scrollTop = 0;
}

// Snelkoppeling: ?level=7 achter de URL begint meteen op dat level (oefenen, geen highscore)
const startLevelParam = (() => {
  const n = parseInt(new URLSearchParams(location.search).get('level'), 10);
  return n >= 1 ? Math.min(MAX_LEVEL, n) : 0;
})();

function startGame(mode = 'normal') {
  game.player.look = { ...profile.look };
  game.player.face = profile.face || null;
  // ?level= is een oefen-snelkoppeling; niet bij extra pauze verdienen (geen valsspelen)
  if (startLevelParam > 1 && mode !== 'pauze') game.newGame(mode, { level: startLevelParam, practice: true });
  else game.newGame(mode);
  game.glimpseEvery = mode === 'noncha' ? settings.nonchaGlimpse : 0;
  show('game');
}

function goMenu() {
  game.idle();
  renderWho();
  show('menu');
}

/** "Je speelt als …" in het hoofdmenu. */
function renderWho() {
  const who = $('menu-who');
  const name = document.createElement('strong');
  name.textContent = displayName(profile);
  who.textContent = '';
  who.append(createAvatar(profile.look, 32, profile.faceSmall || profile.face), 'Je speelt als ', name);
}

// --- Gezicht uitsnijden ----------------------------------------------------------

async function openFaceEditor(file) {
  customizer.setStatus('Foto openen…');
  try {
    const source = await loadImageFile(file);
    customizer.setStatus('');
    show('face', { focus: false });
    faceEditor.open(source);
    $('face-canvas').focus();
  } catch (e) {
    customizer.setStatus('Deze foto kan niet worden geopend. Kies een andere afbeelding.', 'error');
  }
}

function closeFaceEditor(result) {
  faceEditor.close();
  show('customize', { focus: false });
  if (result) customizer.setFace(result);
  screens.customize.querySelector('[data-cz="photo"]').focus();
}

screens.face.querySelector('[data-face="rotate"]').addEventListener('click', () => faceEditor.rotate());

function pauseGame() {
  if (current !== 'game' || !game.active) return;
  game.pause();
  show('pause');
}

function resumeGame() {
  game.resume();
  show('game');
}

const actions = {
  play: () => startGame('normal'),
  'play-again': () => startGame(game.mode),
  highscores: () => openHighscores(current === 'gameover' && lastResult ? lastResult.mode : 'normal'),
  settings: () => openSettings(),
  customize: () => {
    customizer.open();
    show('customize');
  },
  noncha: () => {
    renderGlimpse();
    show('noncha');
  },
  'noncha-start': () => startGame('noncha'),
  'noncha-test': () => {
    audio.unlock();
    audio.playPassBy();
    announce('Je hoort een auto van links naar rechts rijden.');
  },
  fullscreen: () => {
    // Dezelfde tik heeft net al automatisch volledig scherm aangevraagd: niet meteen weer sluiten.
    if (Date.now() - autoFullscreenAt < 1000) return;
    autoFullscreenTried = true; // zelf gekozen: niet meer automatisch
    if (isFullscreen()) exitFullscreen();
    else enterFullscreen();
    $('btn-fs').blur();
  },
  view: () => {
    setView(settings.view === '3d' ? '2d' : '3d');
    trySaveSettings();
  },
  'face-use': () => closeFaceEditor(faceEditor.export()),
  'face-cancel': () => closeFaceEditor(null),
  resume: resumeGame,
  quit: () => (game.mode === 'duel' ? goMenu() : game.mode === 'race' ? leaveRace() : game.quit()),
  race: () => openRaceJoin(),
  'race-leave': () => leaveRace(),
  'rh-start': () => race.send({ t: 'start', level: raceUi.level }),
  'race-ready': () => {
    const me = raceUi.lobby && raceUi.lobby.players.find((p) => p.id === raceUi.myId);
    race.send({ t: 'ready', on: !(me && me.ready) });
  },
  'rh-stop': () => race.send({ t: 'stop' }),
  'rh-reset': () => race.send({ t: 'resetWins' }),
  'rh-level-down': () => setRaceLevel(raceUi.level - 1),
  'rh-level-up': () => setRaceLevel(raceUi.level + 1),
  'rh-close': () => closeRaceHost(),
  duel: openDuel,
  pauze: () => {
    $('pauze-when').textContent = breakIntro();
    show('pauze');
  },
  'pauze-start': () => startGame('pauze'),
  'pauze-next': () => {
    game.newGame('pauze', { nextAttempt: true });
    show('game');
  },
  'wheel-spin': spinWheel,
  'wheel-skip': () => leaveWheel(),
  'wheel-go': () => leaveWheel(),
  'duel-start': () => startDuel(true),
  'duel-again': () => startDuel(false),
  menu: goMenu,
  back: () => (backTarget === 'gameover' ? show('gameover') : goMenu()),
};

document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action], [data-cz], [role="radio"], [role="tab"]');
  if (!btn || btn.disabled) return;
  audio.play('ui');
  if (btn.dataset.action && actions[btn.dataset.action]) actions[btn.dataset.action]();
});

hud.pause.addEventListener('click', pauseGame);
// Op touch direct bij aanraken reageren (net als de pijlknoppen).
hud.pause.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  e.preventDefault();
  pauseGame();
});

// --- Pijlknoppen op het scherm -------------------------------------------------------

const app = $('app');
const touchControls = $('touch-controls');
const touchControlsLeft = $('touch-controls-left');
// ?smartboard in de URL zet de smartboard-modus aan (handig als bladwijzer in de klas).
const forceSmartboard = new URLSearchParams(location.search).has('smartboard');

/** De ruimte voor de knoppen blijft gereserveerd zolang de instelling aan staat (geen verspringend veld). */
function updateTouchControls() {
  const smartboard = settings.smartboard || forceSmartboard;
  document.documentElement.classList.toggle('smartboard', smartboard);
  app.classList.toggle('show-touch', settings.touchButtons);
  const visible = settings.touchButtons && current === 'game';
  touchControls.hidden = !visible;
  touchControlsLeft.hidden = !(visible && (smartboard || game.mode === 'duel'));
  if (!window.ResizeObserver) fit(); // zonder ResizeObserver zelf opnieuw meten
}

/**
 * Eerste aanraking van een touchscreen: pijlknoppen aan, en op een groot scherm de
 * smartboard-modus. Alleen zolang de speler die instellingen niet zelf heeft gekozen.
 */
window.addEventListener(
  'pointerdown',
  (e) => {
    if (e.pointerType !== 'touch') return;
    let changed = false;
    if (settings.touchAuto && !settings.touchButtons) {
      settings.touchButtons = true;
      changed = true;
    }
    if (settings.smartboardAuto && !settings.smartboard && Math.min(screen.width, innerWidth) >= 1700) {
      settings.smartboard = true;
      changed = true;
    }
    if (changed) {
      trySaveSettings();
      // Pas ná deze tik de layout aanpassen: anders schuift de knop onder de vinger weg
      // (smartboard-modus maakt alles groter) en mist de tik.
      setTimeout(updateTouchControls, 450);
    }
  },
  { capture: true },
);

// --- Volledig scherm -------------------------------------------------------------------
// Een webpagina kan de adresbalk niet zelf verbergen; dat kan alleen via de Fullscreen-API,
// en alleen direct na een tik/klik. In de smartboard-modus gebeurt dat bij de eerste tik
// (één keer per keer dat de pagina geopend wordt); daarnaast is er een knop.

const fsRoot = document.documentElement;
const fsSupported = !!(fsRoot.requestFullscreen || fsRoot.webkitRequestFullscreen);
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);

function quietly(result) {
  if (result && typeof result.catch === 'function') result.catch(() => {});
}

function enterFullscreen() {
  try {
    quietly(fsRoot.requestFullscreen ? fsRoot.requestFullscreen() : fsRoot.webkitRequestFullscreen());
  } catch (e) {
    // niet toegestaan of niet ondersteund
  }
}

function exitFullscreen() {
  try {
    if (document.exitFullscreen) quietly(document.exitFullscreen());
    else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  } catch (e) {
    // al uit volledig scherm
  }
}

function updateFullscreenButtons() {
  const on = isFullscreen();
  for (const btn of [$('btn-fs'), $('menu-fs')]) {
    btn.hidden = !fsSupported;
    btn.setAttribute('aria-label', on ? 'Volledig scherm sluiten' : 'Volledig scherm');
    btn.title = btn.getAttribute('aria-label');
  }
}

for (const type of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(type, () => {
    updateFullscreenButtons();
    fitAppHeight();
  });
}

let autoFullscreenTried = false;
let autoFullscreenAt = 0;
// pointerup (niet pointerdown): bij aanraking telt pas het loslaten als gebruikersactie.
window.addEventListener(
  'pointerup',
  () => {
    if (autoFullscreenTried || !fsSupported || !(settings.smartboard || forceSmartboard)) return;
    autoFullscreenTried = true;
    if (!isFullscreen()) {
      autoFullscreenAt = Date.now();
      enterFullscreen();
    }
  },
  { capture: true },
);

/**
 * Tik-om-te-lopen. Normaal: één stap in de richting van de tik, gezien vanaf het poppetje.
 * Noncha (poppetje onzichtbaar): vaste vlakken; bovenste derde = vooruit, onderste derde =
 * terug, middenband links/rechts = opzij.
 */
function onTap(clientX, clientY, pointerType) {
  if (!settings.tapToWalk || !game.active || game.state !== 'playing') return;
  // Samen spelen: linkerhelft van het scherm = speler 1, rechterhelft = speler 2
  const who = game.mode === 'duel' ? sideOf(clientX) : 0;
  // Muisklikken alleen in de smartboard-modus (sommige digiborden geven aanraking door als muis).
  if (pointerType === 'mouse' && !(settings.smartboard || forceSmartboard)) return;
  let dx;
  let dy;
  if (game.mode === 'noncha') {
    // Vaste vlakken van het (zwarte) speelveld, in 2D en 3D gelijk
    const r = renderer.canvas.getBoundingClientRect();
    const fx = (clientX - r.left) / r.width;
    const fy = (clientY - r.top) / r.height;
    if (fy < 1 / 3) [dx, dy] = [0, -1];
    else if (fy > 2 / 3) [dx, dy] = [0, 1];
    else [dx, dy] = [fx < 0.5 ? -1 : 1, 0];
  } else {
    const pos = renderer.screenToGrid(clientX, clientY);
    if (!pos) return;
    const { gx, gy } = pos;
    const me = game.players[who] || game.player;
    const px = me.col + 0.5;
    const py = me.row + 0.5;
    const ox = gx - px;
    const oy = gy - py;
    if (Math.abs(ox) < 0.5 && Math.abs(oy) < 0.5) return; // op het poppetje zelf getikt
    [dx, dy] = Math.abs(ox) > Math.abs(oy) ? [Math.sign(ox), 0] : [0, Math.sign(oy)];
    renderer.markTap(gx, gy);
  }
  game.handleMove(dx, dy, who);
}

/** Samen spelen: 0 = linkerhelft van het scherm (speler 1), 1 = rechterhelft (speler 2). */
function sideOf(clientX) {
  return clientX < window.innerWidth / 2 ? 0 : 1;
}

for (const btn of document.querySelectorAll('.touch-controls [data-dir]')) {
  const [dx, dy] = btn.dataset.dir.split(',').map(Number);
  // Samen spelen: linker pijlknoppen = speler 1, rechter = speler 2
  const side = btn.closest('.tc-side-left') ? 0 : 1;
  btn.addEventListener('pointerdown', (e) => {
    e.preventDefault(); // geen focus, geen zoom, direct reageren
    btn.classList.add('is-pressed');
    audio.unlock();
    game.handleMove(dx, dy, game.mode === 'duel' ? side : 0);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) {
    btn.addEventListener(type, () => btn.classList.remove('is-pressed'));
  }
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
}

// --- Toetsenbord ---------------------------------------------------------------

const input = new Input(
  stage,
  {
    onMove: (dx, dy, source) => {
      if (game.mode !== 'duel') return game.handleMove(dx, dy);
      // W A S D = speler 1, pijltjes = speler 2, swipe = de helft waar hij begon
      const who = source === 'wasd' ? 0 : source === 'arrows' ? 1 : sideOf(source.x);
      return game.handleMove(dx, dy, who);
    },
    onPause: pauseGame,
    onWhere: where,
    onTap,
  },
  () => current === 'game',
);

window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented) return; // al afgehandeld (bijv. door de gezichteditor)
  if (current === 'game' && e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    actions.view(); // V: wissel tussen 2D en 3D
    return;
  }
  if (current === 'game' && (e.code === 'PageUp' || e.code === 'PageDown') && !e.repeat) {
    e.preventDefault();
    game.jumpLevel(e.code === 'PageUp' ? 1 : -1); // snelkoppeling naar een ander level
    return;
  }
  if (current === 'game') {
    input.handleKey(e);
    return;
  }
  handleMenuKey(e);
});

// --- Controller (gamepad) ----------------------------------------------------------
// Kruisje of linker stick = lopen (en door menu's), knop 2/A = kiezen, knop 3/B = terug,
// start = pauze. Samen spelen: eerste controller = speler 1, tweede = speler 2.

/** Doet alsof er een toets is ingedrukt, zodat menu's precies zo werken als met het toetsenbord. */
function fakeKey(code) {
  return { code, key: code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, preventDefault() {} };
}

function padNav() {
  document.documentElement.classList.add('pad-nav'); // focusrand zichtbaar maken
}
window.addEventListener('pointerdown', () => document.documentElement.classList.remove('pad-nav'), { capture: true });

function padMenuDir(dx, dy) {
  const active = document.activeElement;
  const screen = screens[current];
  // Schuifje (volume, zoom): links/rechts verschuift
  if (dx && active && active.type === 'range') {
    if (dx > 0) active.stepUp();
    else active.stepDown();
    active.dispatchEvent(new Event('input', { bubbles: true }));
    active.dispatchEvent(new Event('change', { bubbles: true }));
    return;
  }
  // Nog niets gekozen in dit scherm: begin bij het eerste
  if (screen && (!active || !screen.contains(active))) {
    focusFirst(screen);
    return;
  }
  const role = active && active.getAttribute('role');
  if (dx && role !== 'tab' && role !== 'radio') {
    // Links/rechts tussen knoppen (zoals pijltjes omhoog/omlaag)
    handleMenuKey(fakeKey(dx > 0 ? 'ArrowDown' : 'ArrowUp'));
    return;
  }
  handleMenuKey(fakeKey(dy < 0 ? 'ArrowUp' : dy > 0 ? 'ArrowDown' : dx < 0 ? 'ArrowLeft' : 'ArrowRight'));
}

function padOk() {
  const screen = screens[current];
  if (!screen) return;
  const active = document.activeElement;
  if (!active || !screen.contains(active) || active === document.body) {
    focusFirst(screen);
    return;
  }
  if (active.type === 'text') {
    // Naam typen kan niet met een controller: ga door naar de volgende knop
    handleMenuKey(fakeKey('ArrowDown'));
    return;
  }
  active.click();
}

let padToastTimer = 0;
function padToast(text) {
  let el = document.querySelector('.pad-toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'pad-toast';
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('is-visible');
  clearTimeout(padToastTimer);
  padToastTimer = setTimeout(() => el.classList.remove('is-visible'), 2500);
  announce(text);
}

const gamepads = new Gamepads({
  onDir: (dx, dy, pad, isRepeat) => {
    audio.unlock();
    padNav();
    if (current === 'game') {
      if (!isRepeat) game.handleMove(dx, dy, game.mode === 'duel' ? Math.min(pad, 1) : 0);
      return;
    }
    padMenuDir(dx, dy);
  },
  onButton: (name) => {
    audio.unlock();
    padNav();
    if (current === 'game') {
      if (name === 'start' || name === 'back') pauseGame();
      else if (name === 'where' || name === 'ok') where();
      else if (name === 'view') actions.view();
      return;
    }
    if (name === 'ok' || (name === 'start' && current !== 'pause')) padOk();
    else if (name === 'start' && current === 'pause') resumeGame();
    else if (name === 'back') handleMenuKey(fakeKey('Escape'));
  },
  onConnect: (connected) => padToast(connected ? '🎮 Controller aangesloten' : '🎮 Controller losgekoppeld'),
});

/** Menu's zijn volledig met het toetsenbord te bedienen (ook pijltjes). */
function handleMenuKey(e) {
  const screen = screens[current];
  if (!screen || e.ctrlKey || e.metaKey || e.altKey) return;
  const active = document.activeElement;

  if (e.code === 'Escape' || (current === 'pause' && e.code === 'KeyP')) {
    e.preventDefault();
    if (current === 'pause') resumeGame();
    else if (current === 'highscores' || current === 'settings') actions.back();
    else if (current === 'customize' || current === 'noncha' || current === 'duel' || current === 'duelover' || current === 'pauze') goMenu();
    // Na een beurt niet per ongeluk de hele reeks weggooien; pas aan het eind terug naar het menu
    else if (current === 'pauzeresult' && game.banked.length >= PAUZE_ATTEMPTS) goMenu();
    else if (current === 'face') actions['face-cancel']();
    else if (current === 'wheel' && !wheelSpin.running) leaveWheel(); // overslaan, of verder na het draaien
    else if (current === 'race') leaveRace();
    else if (current === 'gameover' && active !== goName) goMenu(); // niet per ongeluk tijdens naam typen
    return;
  }

  // Tabs en radiogroepen: links/rechts wisselt (en kiest) binnen de groep.
  const role = active && active.getAttribute('role');
  if ((role === 'tab' || role === 'radio') && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    e.preventDefault();
    const group = active.closest('[role="tablist"], [role="radiogroup"]');
    const items = [...group.querySelectorAll(`[role="${role}"]`)];
    const next = items[(items.indexOf(active) + (e.code === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
    next.click();
    next.focus();
    return;
  }

  if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
    e.preventDefault();
    const list = focusables(screen);
    if (!list.length) return;
    const i = list.indexOf(active);
    const step = e.code === 'ArrowDown' ? 1 : -1;
    const next = i === -1 ? list[0] : list[(i + step + list.length) % list.length];
    next.focus();
  }
}

// --- Online race -------------------------------------------------------------------------
// Alleen als het spel door de race-server op de laptop wordt geleverd (server/race-server.mjs).
// Leerlingen doen mee via ?race (QR-code), het digibord is het hostscherm via ?host=CODE.
// Iedereen speelt dezelfde kaart met hetzelfde verkeer; de anderen lopen als "geesten" mee.

const GHOST_COLORS = ['#2563eb', '#db2777', '#059669', '#d97706', '#7c3aed', '#dc2626', '#0891b2', '#65a30d', '#c026d3', '#ea580c'];
const raceUi = {
  info: null, // antwoord van /race-info
  role: null, // 'player' | 'host'
  name: '',
  myId: 0,
  lobby: null,
  level: 3,
  ghosts: new Map(), // id -> { id, name, look, color, x, y, tx, ty, hit, start }
  lastPos: '',
  countdownTimers: [],
  resultTimer: 0,
  hostKey: '',
};

const race = new RaceClient({ onMessage: onRaceMessage, onStatus: onRaceStatus });
// Controle: elke 5 s een vingerafdruk van het verkeer; de server vergelijkt die met het digibord
game.onRaceSync = (step, hash) => {
  if (game.mode === 'race' && race.open) race.send({ t: 'sync', round: game.raceRound, step, hash, rtt: Math.round(race.bestRtt) });
};

function ghostColor(id) {
  return GHOST_COLORS[(id - 1) % GHOST_COLORS.length];
}

const RACE_CODE_KEY = 'snelweg-oversteken:racecode';

function openRaceJoin() {
  raceUi.role = 'player';
  // Niet op de laptop (bijv. op de website): eerst de code van het digibord invullen
  const needCode = !raceUi.info;
  $('race-code-field').hidden = !needCode;
  $('race-help').hidden = !needCode;
  $('race-host-btn').hidden = !needCode;
  $('race-join').hidden = false;
  $('race-wait').hidden = true;
  $('race-icon').textContent = '🏁';
  $('race-title').textContent = 'Online race';
  $('race-conn').textContent = '';
  $('race-leave').textContent = 'Terug';
  const input = $('race-name');
  if (!input.value) input.value = raceUi.name || displayName(profile);
  const code = $('race-code');
  if (needCode && !code.value) {
    try {
      code.value = localStorage.getItem(RACE_CODE_KEY) || '';
    } catch (err) {
      /* geen opslag */
    }
  }
  show('race', { focus: false });
  (needCode && input.value && !code.value ? code : input).focus({ preventScroll: true });
}

/** Code van het digibord -> adres van de laptop (of een melding als de code niet klopt). */
function raceAddressFromForm() {
  const input = $('race-code');
  const addr = codeToAddress(input.value);
  if (!addr) {
    $('race-conn').textContent = input.value.trim() ? 'Deze code klopt niet. Kijk nog eens op het digibord.' : 'Vul de code van het digibord in.';
    input.focus();
    return null;
  }
  try {
    localStorage.setItem(RACE_CODE_KEY, input.value.trim().toUpperCase());
  } catch (err) {
    /* niet erg */
  }
  return addr;
}

/** Naar de race-server op de laptop (een gewone http-pagina; vanaf https kan het spel er niet zelf heen verbinden). */
/**
 * Draait dit scherm oudere code dan de server (pagina stond al open vóór een update en de server
 * is herstart)? Dan herladen en meteen weer meedoen, anders speelt het met andere regels.
 */
/** Versie onderaan de race-schermen: zo zie je of iedereen dezelfde code heeft. */
function raceVersionText() {
  const build = pageBuild();
  return build ? `versie ${build.slice(0, 6)}` : '';
}

function pageBuild() {
  return document.documentElement.getAttribute('data-build') || '';
}

function checkRaceBuild(build) {
  // Geen eigen versie: de pagina kwam van een oudere server (van vóór de versiecontrole)
  if (!build || build === pageBuild()) return false;
  const KEY = 'snelweg-oversteken:race-reload';
  try {
    if (sessionStorage.getItem(KEY) === build) return false; // al eens geprobeerd: niet blijven herladen
    sessionStorage.setItem(KEY, build);
  } catch (err) {
    return false;
  }
  race.close();
  const view = `&v=${settings.view === '3d' ? '3d' : '2d'}`;
  let query = '';
  if (raceUi.role === 'host') query = `?host${raceUi.hostKey ? `=${encodeURIComponent(raceUi.hostKey)}` : ''}${view}`;
  else {
    query = `?race${raceUi.name ? `&n=${encodeURIComponent(raceUi.name)}` : ''}${view}`;
    if (raceUi.look) query += `&l=${encodeURIComponent(JSON.stringify(raceUi.look))}`;
  }
  if (new URLSearchParams(location.search).has('debug')) query += '&debug';
  location.replace(location.pathname + query);
  return true;
}

function goToRaceServer(addr, query) {
  $('race-conn').textContent = 'Verbinden met de laptop…';
  // Ook je weergave (2D/3D) gaat mee; de laptop heeft een eigen opslag
  location.href = `http://${addr.ip}:${addr.port}/?${query}&v=${settings.view === '3d' ? '3d' : '2d'}`;
}

actions['race-host'] = () => {
  const addr = raceAddressFromForm();
  if (addr) goToRaceServer(addr, 'host');
};

$('race-join').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = $('race-name').value.trim().slice(0, 14);
  if (!name || isBlockedName(name)) {
    $('race-conn').textContent = name ? BLOCKED_NAME_TEXT : 'Vul eerst je naam in.';
    $('race-name').focus();
    return;
  }
  if (!raceUi.info) {
    // Op de website: doorsturen naar de laptop, met je naam en poppetje erbij
    const addr = raceAddressFromForm();
    if (addr) goToRaceServer(addr, `race&n=${encodeURIComponent(name)}&l=${encodeURIComponent(JSON.stringify(profile.look || {}))}`);
    return;
  }
  audio.unlock();
  raceUi.name = name;
  raceUi.role = 'player';
  $('race-join').hidden = true;
  $('race-wait').hidden = false;
  $('race-leave').textContent = 'Stoppen';
  $('race-status').textContent = 'Verbinden…';
  $('race-sub').textContent = '';
  $('race-players').textContent = '';
  race.connect(() => ({ t: 'join', client: race.id, name: raceUi.name, look: raceLook(), build: pageBuild() }));
  $('race-leave').focus();
});

function leaveRace() {
  if (raceUi.role === 'player') race.send({ t: 'leave' });
  race.close();
  resetRaceState();
  goMenu();
}

function resetRaceState() {
  raceUi.role = null;
  raceUi.myId = 0;
  raceUi.lobby = null;
  raceUi.ghosts.clear();
  game.ghosts = [];
  game.spectator = false;
  clearCountdown();
  clearTimeout(raceUi.resultTimer);
  screens.racehost.classList.remove('is-racing');
}

const isLocalHost = () => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

function openRaceHost(key) {
  raceUi.role = 'host';
  raceUi.hostKey = key;
  // Op een ander scherm dan de laptop zelf is de hostcode nodig
  if (!key && !isLocalHost()) {
    showHostKeyForm('');
    return;
  }
  showHostKeyForm(null);
  $('rh-conn').textContent = 'Verbinden met de server…';
  show('racehost');
  race.connect(() => ({ t: 'host', key: raceUi.hostKey, build: pageBuild() }));
}

/** Hostcode vragen (text = melding), of met null het formulier weer verbergen. */
function showHostKeyForm(text) {
  const ask = text !== null;
  $('rh-keyform').hidden = !ask;
  $('rh-grid').hidden = ask;
  if (!ask) return;
  $('rh-conn').textContent = text;
  if (current !== 'racehost') show('racehost', { focus: false });
  $('rh-key').focus({ preventScroll: true });
}

$('rh-keyform').addEventListener('submit', (e) => {
  e.preventDefault();
  const key = $('rh-key').value.trim().toUpperCase();
  if (!key) return;
  openRaceHost(key);
});

/** Uiterlijk voor de race: meegestuurd vanaf de website (ander adres = andere opslag), anders je profiel. */
function raceLook() {
  return raceUi.look || profile.look;
}

function closeRaceHost() {
  race.close();
  resetRaceState();
  goMenu();
}

function setRaceLevel(level) {
  raceUi.level = Math.max(RACE_LEVEL_MIN, Math.min(RACE_LEVEL_MAX, level));
  $('rh-level').textContent = raceUi.level;
  race.send({ t: 'level', level: raceUi.level });
}

// --- Instellingen voor de volgende ronde (digibord) ---
function fillRaceSelect(id, list) {
  const select = $(id);
  select.textContent = '';
  for (const [value, text] of list) {
    const option = document.createElement('option');
    option.value = String(value);
    option.textContent = text;
    select.appendChild(option);
  }
}
fillRaceSelect('rh-map', [['random', 'Willekeurig']].concat(RACE_MAPS));
fillRaceSelect('rh-weather', RACE_WEATHER);
fillRaceSelect('rh-speed', RACE_SPEEDS);

/** Keuzes van het digibord naar de server (die bewaart ze en stuurt ze naar iedereen). */
function sendRaceSettings() {
  race.send({
    t: 'settings',
    settings: { map: $('rh-map').value, weather: $('rh-weather').value, speed: Number($('rh-speed').value), works: $('rh-works').checked, selfStart: $('rh-selfstart').checked },
  });
}
for (const id of ['rh-map', 'rh-weather', 'rh-speed', 'rh-works', 'rh-selfstart']) $(id).addEventListener('change', sendRaceSettings);

/** Instellingen van de server op het hostscherm zetten (niet tijdens een ronde aan te passen). */
function showRaceSettings(lobby, racing) {
  const s = lobby.settings;
  if (s) {
    $('rh-map').value = s.map;
    $('rh-weather').value = s.weather;
    $('rh-speed').value = String(s.speed);
    $('rh-works').checked = !!s.works;
    $('rh-selfstart').checked = s.selfStart !== false;
  }
  $('rh-selfstart').closest('label').hidden = !s; // oude server: kan niet
  for (const id of ['rh-map', 'rh-weather', 'rh-speed', 'rh-works', 'rh-selfstart']) $(id).disabled = racing;
  // Wegwerkzaamheden kunnen niet op een weg met één rijstrook of op het circuit
  const map = $('rh-map').value;
  $('rh-works').closest('label').hidden = map === 'nl80' || map === 'be90' || map === 'circuit';
}

/** Adres voor de leerlingen: het adres waarmee dit scherm de server bereikt, anders het wifi-adres. */
function raceJoinUrl(msg) {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (!local) return `${location.protocol}//${location.host}/?race`;
  const list = (msg && msg.addresses) || (raceUi.info && raceUi.info.addresses) || [];
  const port = (msg && msg.port) || location.port;
  return list.length ? `http://${list[0].address}:${port}/?race` : `${location.protocol}//${location.host}/?race`;
}

function onRaceStatus(s) {
  if (raceUi.role === 'host') {
    $('rh-conn').textContent = s === 'open' ? '' : s === 'closed' ? 'Verbinding met de server kwijt, opnieuw proberen…' : 'Verbinden met de server…';
  } else if (raceUi.role === 'player') {
    $('race-conn').textContent = s === 'open' ? '' : s === 'closed' ? 'Verbinding kwijt, opnieuw proberen… (zelfde wifi?)' : '';
  }
}

function onRaceMessage(m) {
  switch (m.t) {
    case 'hosted': {
      if (checkRaceBuild(m.build)) return;
      $('rh-version').textContent = raceVersionText();
      const url = raceJoinUrl(m);
      $('rh-url').textContent = url.replace(/^https?:\/\//, '');
      drawQr($('rh-qr'), url);
      // Code voor "Online race" in het spel: het adres waarmee dít scherm de laptop bereikt
      const own = isLocalHost() ? null : ipToCode(location.hostname, Number(location.port) || 80);
      $('rh-code').textContent = own || m.code || '–';
      $('rh-conn').textContent = '';
      showHostKeyForm(null);
      break;
    }
    case 'welcome':
      if (checkRaceBuild(m.build)) return;
      $('race-version').textContent = raceVersionText();
      raceUi.myId = m.id;
      break;
    case 'lobby':
      raceUi.lobby = m;
      if (raceUi.role === 'host') {
        raceUi.level = m.level;
        renderRaceHost();
        if (m.phase === 'countdown' || m.phase === 'race') renderRaceLive(); // bijv. een nieuwe ⚠
      } else renderRaceWait();
      syncGhostList();
      checkRaceStillRunning(m);
      break;
    case 'countdown':
      startRaceRound(m);
      break;
    case 'go':
      if (game.mode === 'race' && game.raceRound === m.round) {
        game.raceGo();
        showCountdown('Lopen!', 'go');
        setTimeout(clearCountdown, 700);
      }
      break;
    case 'pos':
      for (const [id, col, row, start, hit] of m.list) {
        if (id === raceUi.myId) continue;
        const g = raceUi.ghosts.get(id);
        if (!g) continue;
        if (row < 0) continue;
        // Terug naar de start (geraakt) of eerste positie: direct verspringen, anders soepel lopen
        if (g.tx < 0 || Math.abs(row - g.ty) > 2) {
          g.x = col;
          g.y = row;
        }
        g.tx = col;
        g.ty = row;
        g.start = start;
        g.hit = !!hit;
        g.seen = true;
      }
      syncGhostList();
      if (raceUi.role === 'host') renderRaceLive();
      break;
    case 'winner':
      onRaceWinner(m);
      break;
    case 'stopped':
      backToRaceLobby();
      break;
    case 'kicked':
      race.close();
      resetRaceState();
      raceUi.role = 'player';
      openRaceJoin();
      $('race-conn').textContent = m.ban ? 'Je bent geblokkeerd voor deze race.' : 'Je bent uit de race gehaald.';
      break;
    case 'error':
      if (raceUi.role === 'host') {
        if (m.code === 'hostkey') {
          race.close();
          $('rh-key').value = '';
          showHostKeyForm('Deze hostcode klopt niet. Kijk in het zwarte venster op de laptop.');
          return;
        }
        $('rh-conn').textContent = m.text;
      } else if (m.code === 'cheat') {
        // Anti-valsspelen: deze finish telt niet
        game.setMessage({ title: 'Telt niet', text: m.text, toast: true }, 3.5);
        return;
      } else if (m.code === 'banned') {
        race.close();
        resetRaceState();
        raceUi.role = 'player';
        openRaceJoin();
        $('race-conn').textContent = m.text;
        return;
      } else if (m.code === 'name') {
        // Naam geweigerd door de server: terug naar het naamveld
        race.close();
        openRaceJoin();
        $('race-name').value = '';
        $('race-conn').textContent = m.text || BLOCKED_NAME_TEXT;
        return;
      } else $('race-conn').textContent = m.text || 'Er ging iets mis';
      if (m.code === 'hostkey' || m.code === 'replaced' || m.code === 'full') race.close();
      break;
    default:
      break;
  }
}

/** Geesten: alle spelers in deze ronde behalve jijzelf. */
function syncGhostList() {
  const lobby = raceUi.lobby;
  if (!lobby) return;
  const inRound = new Set();
  for (const p of lobby.players) {
    if (!p.inRound || p.id === raceUi.myId) continue;
    inRound.add(p.id);
    let g = raceUi.ghosts.get(p.id);
    if (!g) {
      g = { id: p.id, x: raceStartCol(p.id), y: game.layout.start, tx: -1, ty: -1, hit: false, start: game.layout.start, seen: false };
      raceUi.ghosts.set(p.id, g);
    }
    g.name = p.name;
    g.look = p.look;
    g.color = ghostColor(p.id);
  }
  for (const id of [...raceUi.ghosts.keys()]) if (!inRound.has(id)) raceUi.ghosts.delete(id);
  // Pas tonen als we weten waar ze staan (bij de start allemaal op de startkolom)
  game.ghosts = [...raceUi.ghosts.values()].filter((g) => g.seen || game.state === 'countdown' || game.state === 'playing');
}

function startRaceRound(m) {
  clearTimeout(raceUi.resultTimer);
  const host = raceUi.role === 'host';
  if (!host) {
    const me = raceUi.lobby && raceUi.lobby.players.find((p) => p.id === raceUi.myId);
    if (!raceUi.myId || (me && !me.inRound && !m.resume)) return; // te laat: volgende ronde
    game.player.look = { ...raceLook() };
    game.player.face = raceUi.look ? null : profile.face || null;
  }
  raceUi.ghosts.clear();
  // Het verkeer loopt op de klok van de server (tijd 0 = begin van het aftellen), zodat alle
  // schermen dezelfde auto's laten zien
  const clock = typeof m.at === 'number' ? () => (race.serverNow() - m.at) / 1000 : null;
  game.newRace({ seed: m.seed, level: m.level, round: m.round, spectator: host, startCol: host ? undefined : raceStartCol(raceUi.myId), clock, settings: m.settings || null });
  syncGhostList();
  for (const g of raceUi.ghosts.values()) {
    g.x = g.tx = raceStartCol(g.id);
    g.y = g.ty = game.layout.start;
    g.seen = true;
  }
  syncGhostList();
  raceUi.lastPos = '';
  if (host) {
    screens.racehost.classList.add('is-racing');
    $('rh-live').hidden = false;
    const map = m.settings ? raceMapName(m.settings.map) : '';
    $('rh-live-title').textContent = `Ronde ${m.round} · ${map ? map + ' · ' : ''}level ${m.level}`;
    renderRaceLive();
  } else {
    show('game');
  }
  if (m.ms > 0) {
    clearCountdown();
    const steps = Math.max(1, Math.round(m.ms / 1000));
    for (let i = 0; i < steps; i++) {
      raceUi.countdownTimers.push(
        setTimeout(() => {
          showCountdown(String(steps - i));
          audio.play('tick');
        }, i * 1000),
      );
    }
    announce(`De race begint! Level ${m.level}.`);
  }
}

function showCountdown(text, cls) {
  const el = $('race-countdown');
  el.textContent = text;
  el.className = `race-countdown${cls ? ` ${cls}` : ''}`;
  el.hidden = false;
  restartAnimation(el, 'pop');
}

function clearCountdown() {
  for (const t of raceUi.countdownTimers) clearTimeout(t);
  raceUi.countdownTimers = [];
  $('race-countdown').hidden = true;
}

/** Jij bent aan de overkant: melden bij de server (die bepaalt wie de eerste was). */
function onRaceFinish({ time, round }) {
  race.send({ t: 'finish', round, time: Math.round(time * 10) / 10 });
  game.setMessage({ title: 'Overgestoken!', text: 'Was jij de eerste?', toast: true }, 3);
}

function onRaceWinner(m) {
  const mine = m.id === raceUi.myId && raceUi.role === 'player';
  game.raceOver();
  clearCountdown();
  const ghost = raceUi.ghosts.get(m.id);
  if (ghost) renderer.confetti(ghost.tx + 0.5, Math.max(0, ghost.ty) + 0.4);
  else if (mine) renderer.confetti(game.player.col + 0.5, game.player.row + 0.4);
  audio.play('finish');
  if (mine) vibrate([80, 60, 80, 60, 200]);
  game.setMessage({ title: mine ? 'Jij wint! 🏆' : `${m.name} wint!`, text: `in ${String(m.time).replace('.', ',')} s`, toast: true }, 2.5);
  announce(mine ? 'Jij wint de race!' : `${m.name} wint de race.`);
  clearTimeout(raceUi.resultTimer);
  raceUi.resultTimer = setTimeout(backToRaceLobby, 2600);
}

/** Ronde voorbij: iedereen terug naar de lobby (spelers: wachtscherm, digibord: QR en uitslag). */
function backToRaceLobby() {
  clearTimeout(raceUi.resultTimer);
  raceUi.resultTimer = 0;
  clearCountdown();
  if (game.mode === 'race') game.raceOver();
  if (raceUi.role === 'host') {
    screens.racehost.classList.remove('is-racing');
    $('rh-live').hidden = true;
    renderRaceHost();
    if (current === 'racehost') focusFirst(screens.racehost);
  } else if (raceUi.role === 'player' && RACE_PLAY_SCREENS.indexOf(current) >= 0) {
    show('race', { focus: false });
    renderRaceWait();
    ($('race-ready').hidden ? $('race-leave') : $('race-ready')).focus({ preventScroll: true });
  }
}

// Schermen waarop een speler tijdens een ronde kan staan (daarna altijd terug naar de lobby)
const RACE_PLAY_SCREENS = ['game', 'pause', 'gameover', 'wheel'];

/**
 * Vangnet: de server zegt dat er geen ronde loopt (bijv. de uitslag gemist doordat de telefoon
 * even op slot stond of de verbinding weg was), maar dit scherm speelt nog: terug naar de lobby.
 */
function checkRaceStillRunning(lobby) {
  if (lobby.phase === 'countdown' || lobby.phase === 'race') return;
  if (raceUi.resultTimer) return; // de uitslag staat nog even in beeld
  const playing = raceUi.role === 'host' ? screens.racehost.classList.contains('is-racing') : RACE_PLAY_SCREENS.indexOf(current) >= 0;
  if (playing) backToRaceLobby();
}

function standings(players) {
  return players.slice().sort((a, b) => b.wins - a.wins || a.name.localeCompare(b.name));
}

function renderRaceWait() {
  const lobby = raceUi.lobby;
  if (!lobby || raceUi.role !== 'player') return;
  const me = lobby.players.find((p) => p.id === raceUi.myId);
  const status = $('race-status');
  const sub = $('race-sub');
  const icon = $('race-icon');
  if (lobby.phase === 'done' && lobby.winner) {
    const mine = lobby.winner.id === raceUi.myId;
    icon.textContent = mine ? '🏆' : '🏁';
    status.textContent = mine ? 'Jij wint!' : `${lobby.winner.name} wint!`;
    sub.textContent = `In ${String(lobby.winner.time).replace('.', ',')} seconden · wachten op de volgende ronde…`;
  } else if ((lobby.phase === 'race' || lobby.phase === 'countdown') && me && !me.inRound) {
    icon.textContent = '⏳';
    status.textContent = 'Er loopt al een ronde';
    sub.textContent = 'Je doet de volgende ronde mee.';
  } else {
    icon.textContent = '🏁';
    status.textContent = me ? `Je doet mee als ${me.name}` : 'Verbinden…';
    sub.textContent = 'Wachten tot de race begint…';
  }
  renderStandings($('race-players'), lobby.players, raceUi.myId);
  // Knop "Klaar": iedereen klaar = de volgende ronde begint (als het digibord dat toestaat)
  const between = lobby.phase !== 'countdown' && lobby.phase !== 'race';
  const readyBtn = $('race-ready');
  readyBtn.hidden = !(me && between && lobby.settings && lobby.settings.selfStart);
  if (me) {
    readyBtn.setAttribute('aria-pressed', me.ready ? 'true' : 'false');
    readyBtn.textContent = me.ready ? 'Klaar! ✔ (tik om terug te nemen)' : 'Klaar voor de volgende ronde';
  }
  if (me && between && !readyBtn.hidden) {
    const online = lobby.players.filter((p) => p.online);
    const ready = online.filter((p) => p.ready).length;
    sub.textContent = `${ready} van ${online.length} klaar · iedereen klaar = de ronde begint`;
  }
}

function renderStandings(ol, players, myId) {
  ol.textContent = '';
  for (const p of standings(players)) {
    const li = document.createElement('li');
    if (p.id === myId) li.className = 'me';
    if (!p.online) li.classList.add('offline');
    const dot = document.createElement('span');
    dot.className = 'rp-dot';
    dot.style.background = ghostColor(p.id);
    const name = document.createElement('span');
    name.className = 'rp-name';
    name.textContent = p.name;
    const wins = document.createElement('span');
    // Klaar voor de volgende ronde, en (alleen op het digibord) verdacht
    if (p.ready) name.textContent += ' ✔';
    if (p.flag && myId === -1) {
      const flagEl = document.createElement('span');
      flagEl.className = 'rp-flag';
      flagEl.textContent = '🚩';
      flagEl.title = `Verdacht: ${p.flag}`;
      name.appendChild(flagEl);
    }
    wins.className = 'rp-wins';
    wins.textContent = p.wins ? `${p.wins} 🏆` : '';
    li.append(dot, name, wins);
    ol.appendChild(li);
  }
}

function renderRaceHost() {
  const lobby = raceUi.lobby;
  if (!lobby) return;
  $('rh-level').textContent = lobby.level;
  const online = lobby.players.filter((p) => p.online).length;
  $('rh-count').textContent = online;
  const racing = lobby.phase === 'countdown' || lobby.phase === 'race';
  showRaceSettings(lobby, racing);
  $('rh-start').disabled = racing || online === 0;
  $('rh-start').textContent = lobby.round > 0 ? 'Volgende ronde' : 'Start race';
  $('rh-winner').textContent = lobby.winner ? `🏆 Ronde ${lobby.round}: ${lobby.winner.name} wint! (${String(lobby.winner.time).replace('.', ',')} s)` : online ? '' : 'Wachten op spelers…';
  const ol = $('rh-players');
  renderStandings(ol, lobby.players, -1);
  // Kick-knopje per speler
  const sorted = standings(lobby.players);
  [...ol.children].forEach((li, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rp-kick';
    btn.textContent = '×';
    btn.title = `${sorted[i].name} verwijderen`;
    btn.setAttribute('aria-label', `${sorted[i].name} verwijderen`);
    btn.addEventListener('click', () => race.send({ t: 'kick', id: sorted[i].id }));
    // Blokkeren: twee keer tikken (tegen per ongeluk op het digibord)
    const ban = document.createElement('button');
    ban.type = 'button';
    ban.className = 'rp-ban';
    ban.textContent = 'Ban';
    ban.title = `${sorted[i].name} blokkeren (kan niet meer meedoen met dit apparaat)`;
    ban.setAttribute('aria-label', `${sorted[i].name} blokkeren`);
    ban.addEventListener('click', () => {
      if (!ban.classList.contains('armed')) {
        ban.classList.add('armed');
        ban.textContent = 'Zeker?';
        setTimeout(() => {
          ban.classList.remove('armed');
          ban.textContent = 'Ban';
        }, 3000);
        return;
      }
      race.send({ t: 'ban', id: sorted[i].id });
    });
    li.append(ban, btn);
  });
  // Klaar voor de volgende ronde
  const ready = lobby.players.filter((p) => p.online && p.ready).length;
  const selfStart = lobby.settings && lobby.settings.selfStart;
  $('rh-ready').textContent = !racing && online && ready ? `${ready} van ${online} klaar${selfStart ? ' · iedereen klaar = de ronde begint vanzelf' : ''}` : '';
  // Geblokkeerde spelers, met opheffen
  const banned = lobby.banned || [];
  $('rh-banned').hidden = !banned.length;
  const list = $('rh-banned-list');
  list.textContent = '';
  for (const b of banned) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = b.name;
    const undo = document.createElement('button');
    undo.type = 'button';
    undo.className = 'btn small';
    undo.textContent = 'Opheffen';
    undo.addEventListener('click', () => race.send({ t: 'unban', key: b.key }));
    li.append(name, undo);
    list.appendChild(li);
  }
  if (!racing) {
    screens.racehost.classList.remove('is-racing');
    $('rh-live').hidden = true;
  }
}

/** Hostscherm tijdens een ronde: wie is het verst? */
function renderRaceLive() {
  const lobby = raceUi.lobby;
  if (!lobby || raceUi.role !== 'host') return;
  const rows = lobby.players
    .filter((p) => p.inRound)
    .map((p) => {
      const g = raceUi.ghosts.get(p.id);
      const start = g && g.start ? g.start : game.layout.start;
      const row = g && g.ty >= 0 ? g.ty : start;
      return { p, k: start > 0 ? Math.max(0, Math.min(1, (start - row) / start)) : 0, hit: g && g.hit };
    })
    .sort((a, b) => b.k - a.k);
  const ol = $('rh-live-list');
  ol.textContent = '';
  for (const r of rows.slice(0, 12)) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'rl-name';
    name.textContent = r.p.name + (r.hit ? ' 💥' : '') + (r.p.desync ? ' ⚠' : '') + (r.p.flag ? ' 🚩' : '');
    if (r.p.desync) name.title = 'Het verkeer loopt bij deze speler anders dan op het digibord';
    const bar = document.createElement('span');
    bar.className = 'rl-bar';
    const fill = document.createElement('span');
    fill.style.width = `${Math.round(r.k * 100)}%`;
    fill.style.background = ghostColor(r.p.id);
    bar.appendChild(fill);
    li.append(name, bar);
    ol.appendChild(li);
  }
  if (rows.length > 12) {
    const li = document.createElement('li');
    li.className = 'rl-more';
    li.textContent = `+ ${rows.length - 12} anderen`;
    ol.appendChild(li);
  }
}

/** Elke frame: geesten soepel laten lopen en je eigen positie doorgeven. */
function updateRace(dt) {
  if (game.mode !== 'race') return;
  const k = Math.min(1, dt * 14);
  for (const g of raceUi.ghosts.values()) {
    if (g.tx < 0) continue;
    g.x += (g.tx - g.x) * k;
    g.y += (g.ty - g.y) * k;
  }
  if (raceUi.role !== 'player' || !race.open) return;
  const s = game.state;
  if (s !== 'playing' && s !== 'hit' && s !== 'racefinished') return;
  const p = game.player;
  const hit = s === 'hit' ? 1 : 0;
  const key = `${p.col},${p.row},${hit}`;
  if (key === raceUi.lastPos) return;
  raceUi.lastPos = key;
  race.send({ t: 'pos', col: p.col, row: p.row, start: game.layout.start, hit, ms: Math.round(performance.now()) });
}

// Komt het spel van de race-server? Dan "Online race" in plaats van noncha.
// Vanaf de website doorgestuurd: ?race&n=naam&l=uiterlijk&v=3d (de laptop heeft een eigen opslag).
detectRaceServer().then((info) => {
  if (!info) return;
  raceUi.info = info;
  $('menu-noncha').hidden = true;
  const q = new URLSearchParams(location.search);
  if (q.get('v') === '3d' || q.get('v') === '2d') {
    setView(q.get('v'));
    trySaveSettings();
  }
  if (q.has('l')) {
    try {
      raceUi.look = cleanLook(JSON.parse(q.get('l')));
    } catch (err) {
      /* ongeldig: gewoon het standaardpoppetje */
    }
  }
  if (q.has('host')) {
    openRaceHost((q.get('host') || '').toUpperCase());
  } else if (q.has('race') && current === 'menu') {
    const name = (q.get('n') || '').trim().slice(0, 14);
    if (name) $('race-name').value = name;
    openRaceJoin();
    // Naam meegekregen: meteen meedoen
    if (name && !isBlockedName(name)) $('race-join').requestSubmit ? $('race-join').requestSubmit() : $('race-join').dispatchEvent(new Event('submit', { cancelable: true }));
  }
});

// --- Rad van fortuin ---------------------------------------------------------------------
// Elke 2500 punten, tussen twee levels: draaien (bonus of straf) of overslaan. Het spel kiest het
// vakje (game.spinWheel); hier draait het rad er zichtbaar naartoe en tikt het langs de pinnetjes.

const wheelCanvas = $('wheel-canvas');
const WHEEL_SEG = 360 / WHEEL_SEGMENTS.length;
const wheelSpin = { angle: 0, running: false };

function drawWheel() {
  const ctx = wheelCanvas.getContext('2d');
  const size = wheelCanvas.width;
  const c = size / 2;
  const r = c - 4;
  ctx.clearRect(0, 0, size, size);
  WHEEL_SEGMENTS.forEach((seg, i) => {
    // Vakje i loopt (met de klok mee) van boven af: i × WHEEL_SEG … (i + 1) × WHEEL_SEG graden
    const a0 = ((i * WHEEL_SEG - 90) * Math.PI) / 180;
    const a1 = (((i + 1) * WHEEL_SEG - 90) * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.arc(c, c, r, a0, a1);
    ctx.closePath();
    ctx.fillStyle = seg.good ? (i % 4 === 0 ? '#16a34a' : '#22a559') : i % 4 === 1 ? '#dc2626' : '#c0262f';
    ctx.fill();
    ctx.strokeStyle = '#fff7d6';
    ctx.lineWidth = 3;
    ctx.stroke();
    // Tekst langs de straal, leesbaar van buiten naar binnen
    ctx.save();
    ctx.translate(c, c);
    ctx.rotate((a0 + a1) / 2);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 26px system-ui, -apple-system, "Segoe UI", sans-serif';
    // Met de inzet erin (extra pauze verdienen na overslaan: +10000, −2 ♥ …); lange tekst kleiner
    const label = game.wheelSegmentAt(i).short;
    ctx.font = `800 ${label.length > 10 ? 16 : label.length > 8 ? 19 : label.length > 6 ? 21 : 26}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.fillText(label, r - 14, 1);
    ctx.restore();
  });
  // Pinnetjes op de rand en een dop in het midden
  ctx.fillStyle = '#ffd400';
  for (let i = 0; i < WHEEL_SEGMENTS.length; i++) {
    const a = ((i * WHEEL_SEG - 90) * Math.PI) / 180;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * (r - 6), c + Math.sin(a) * (r - 6), 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(c, c, 26, 0, Math.PI * 2);
  ctx.fillStyle = '#1a1a1a';
  ctx.fill();
  ctx.strokeStyle = '#ffd400';
  ctx.lineWidth = 4;
  ctx.stroke();
}

function setWheelAngle(deg) {
  wheelSpin.angle = deg;
  wheelCanvas.style.transform = `rotate(${deg.toFixed(2)}deg)`;
}

function showWheel({ score }) {
  drawWheel();
  setWheelAngle(wheelSpin.angle % 360);
  wheelSpin.running = false;
  const stake = game.wheelStakes ? game.wheelStake : 1;
  $('wheel-intro').textContent =
    stake > 1
      ? `Je hebt ${score} punten! Overgeslagen, dus snelheid en hartjes tellen nu sterker. Draaien of nog hoger inzetten?`
      : `Je hebt ${score} punten! Draai aan het rad voor een bonus of een straf, of sla over.`;
  $('wheel-stake').hidden = stake <= 1;
  $('wheel-stake').textContent = `Inzet ×${stake}`;
  const next = Math.min(WHEEL_MAX_STAKE, stake + 1);
  $('wheel-skip').textContent = game.wheelStakes && next > stake ? `Overslaan (volgende keer ×${next})` : 'Overslaan';
  const levels = game.wheelSegmentAt(1).levels;
  $('wheel-hint').textContent = `Groen = bonus, rood = straf. Sneller of langzamer verkeer duurt ${levels} levels.${game.wheelStakes ? ' Overslaan = volgende keer hogere inzet.' : ''}`;
  const result = $('wheel-result');
  result.textContent = '';
  result.className = 'wheel-result';
  $('wheel-spin').hidden = false;
  $('wheel-spin').disabled = false;
  $('wheel-skip').hidden = false;
  $('wheel-go').hidden = true;
  show('wheel');
  announce(`Rad van fortuin! Je hebt ${score} punten.${stake > 1 ? ` Inzet ${stake} keer.` : ''} Draaien of overslaan?`);
}

function spinWheel() {
  if (wheelSpin.running) return;
  const pick = game.spinWheel();
  if (pick < 0) return;
  wheelSpin.running = true;
  $('wheel-spin').disabled = true;
  $('wheel-skip').hidden = true;
  // Eindstand: het midden van vakje `pick` onder de wijzer (bovenaan), met een klein beetje speling
  const jitter = (Math.random() - 0.5) * WHEEL_SEG * 0.6;
  const target = -(pick + 0.5) * WHEEL_SEG + jitter;
  const from = wheelSpin.angle;
  const turns = prefersReducedMotion() ? 1 : 5;
  let to = target;
  while (to < from + turns * 360) to += 360;
  const duration = prefersReducedMotion() ? 600 : 3800;
  const t0 = performance.now();
  let lastSeg = -1;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / duration);
    const eased = 1 - Math.pow(1 - k, 3);
    setWheelAngle(from + (to - from) * eased);
    // Tik bij elk pinnetje dat langs de wijzer komt
    const under = Math.floor((((-wheelSpin.angle % 360) + 360) % 360) / WHEEL_SEG);
    if (under !== lastSeg) {
      if (lastSeg !== -1) audio.play('tick');
      lastSeg = under;
    }
    if (k < 1) requestAnimationFrame(step);
    else finishWheel();
  };
  requestAnimationFrame(step);
}

function finishWheel() {
  wheelSpin.running = false;
  const seg = game.applyWheel();
  if (!seg) return leaveWheel();
  const result = $('wheel-result');
  const used = game.wheelStakeUsed;
  const text = used > 1 ? `Inzet ×${used}: ${seg.text}` : seg.text;
  result.textContent = text;
  result.className = `wheel-result ${seg.good ? 'good' : 'bad'}`;
  announce(text);
  $('wheel-spin').hidden = true;
  $('wheel-go').hidden = false;
  $('wheel-go').focus();
}

function leaveWheel() {
  if (wheelSpin.running) return;
  game.leaveWheel();
  show('game');
}

function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

// --- Samen spelen ----------------------------------------------------------------------
// Twee spelers op één apparaat; wie het eerst aan de overkant is, wint.

const GUEST = { id: 'guest', name: 'Gast', look: { base: 'mei', shirt: '#f77f00', pants: '#1f2124', hat: 'cap', hatColor: '#1d4ed8' } };
const duelChoice = { ids: [null, null], level: 1 };
let duelPlayers = [GUEST, GUEST]; // profielen van speler 1 en 2 tijdens het spel

function duelOptions(i) {
  const list = loadProfiles().list;
  return i === 1 ? list.concat([GUEST]) : list;
}

function openDuel() {
  const list = loadProfiles().list;
  const options1 = duelOptions(0);
  const options2 = duelOptions(1);
  if (!options1.some((p) => p.id === duelChoice.ids[0])) duelChoice.ids[0] = profile.id;
  if (!options2.some((p) => p.id === duelChoice.ids[1])) {
    const other = list.find((p) => p.id !== duelChoice.ids[0]);
    duelChoice.ids[1] = other ? other.id : GUEST.id;
  }
  renderDuel();
  show('duel');
}

function renderDuel() {
  for (const i of [0, 1]) {
    const group = screens.duel.querySelector(`[data-duel="${i}"]`);
    group.textContent = '';
    for (const p of duelOptions(i)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cz-profile';
      btn.setAttribute('role', 'radio');
      const checked = p.id === duelChoice.ids[i];
      btn.setAttribute('aria-checked', String(checked));
      btn.tabIndex = checked ? 0 : -1;
      btn.dataset.id = p.id;
      const name = document.createElement('span');
      name.textContent = p.id === GUEST.id ? GUEST.name : displayName(p);
      btn.append(createAvatar(p.look, 40, p.faceSmall || p.face), name);
      group.append(btn);
    }
  }
  for (const btn of screens.duel.querySelectorAll('[data-level]')) {
    const checked = Number(btn.dataset.level) === duelChoice.level;
    btn.setAttribute('aria-checked', String(checked));
    btn.tabIndex = checked ? 0 : -1;
  }
}

screens.duel.addEventListener('click', (e) => {
  const pick = e.target.closest('[data-id]');
  const level = e.target.closest('[data-level]');
  let refocus;
  if (pick) {
    const i = Number(pick.closest('[data-duel]').dataset.duel);
    duelChoice.ids[i] = pick.dataset.id;
    refocus = `[data-duel="${i}"] [data-id="${pick.dataset.id}"]`;
  } else if (level) {
    duelChoice.level = Number(level.dataset.level);
    refocus = `[data-level="${level.dataset.level}"]`;
  } else {
    return;
  }
  renderDuel();
  // Focus terug op de zojuist gekozen optie (de profielknoppen zijn opnieuw opgebouwd)
  const again = screens.duel.querySelector(refocus);
  if (again) again.focus();
});

const duelName = (i) => {
  const p = duelPlayers[i];
  return p.id === GUEST.id ? GUEST.name : displayName(p);
};

function startDuel(resetWins) {
  const all = duelOptions(1);
  duelPlayers = duelChoice.ids.map((id) => all.find((p) => p.id === id) || GUEST);
  game.players = [game.player, game.player2];
  [game.player, game.player2].forEach((pl, i) => {
    pl.look = { ...duelPlayers[i].look };
    pl.face = duelPlayers[i].face || null;
  });
  game.newGame('duel', { level: duelChoice.level, resetWins });
  game.glimpseEvery = 0;
  shown.duel = null; // HUD opnieuw opbouwen
  show('game');
}

function onDuelEvent(type, who, data) {
  switch (type) {
    case 'levelstart':
      announce(`Samen spelen. ${duelName(0)} tegen ${duelName(1)}. Lopen!`);
      break;
    case 'hit':
      announce(`${duelName(who)} is geraakt door ${(data.vehicle && VEHICLE_NAMES[data.vehicle.type]) || 'een voertuig'}! Terug naar de start.`);
      vibrate(120);
      break;
    case 'duelwin': {
      const p = game.players[who];
      renderer.confetti(p.col + 0.5, p.row + 0.4);
      game.setMessage({ title: `${duelName(who)} wint!`, text: 'Als eerste aan de overkant', toast: true }, 1.8);
      announce(`${duelName(who)} wint!`);
      break;
    }
    default:
      break;
  }
}

function showDuelOver({ winner, wins }) {
  $('duelover-title').textContent = `${duelName(winner)} wint!`;
  $('duel-score').textContent = `Stand: ${duelName(0)} ${wins[0]} – ${wins[1]} ${duelName(1)}`;
  show('duelover');
  announce(`${$('duelover-title').textContent} ${$('duel-score').textContent}`);
}

// --- Game over en highscores -----------------------------------------------------

const goScore = $('go-score');
const goForm = $('go-form');
const goName = $('go-name');
const goStatus = $('go-status');
let lastResult = null; // { mode, score, level }
let lastSaved = null; // { mode, rank }

function setStatus(el, text, kind = '') {
  el.textContent = text;
  el.className = `status ${kind}`.trim();
}

const nl = (n) => Number(n).toLocaleString('nl-NL');
const minutesText = (m) => `${m} ${m === 1 ? 'minuut' : 'minuten'}`;

/**
 * Extra pauze verdienen (best of 3): na elke beurt de vastgezette score en de beste tot nu toe;
 * na de derde beurt de eindstand. De minuten komen bij de eerstvolgende pauze (zie schedule.js).
 */
function showPauzeResult(result) {
  const banked = result.banked;
  const best = Math.max(0, ...banked);
  const bestIndex = banked.indexOf(best);
  const minutes = pauzeMinutes(best);
  const done = banked.length >= PAUZE_ATTEMPTS;
  const left = PAUZE_ATTEMPTS - banked.length;

  $('pr-icon').textContent = done ? (minutes > 0 ? '🎉' : '⏰') : '🔒';
  $('pr-title').textContent = done
    ? minutes > 0
      ? 'Extra pauze verdiend!'
      : 'Helaas, geen extra pauze'
    : `Beurt ${banked.length} klaar: ${nl(result.score)} punten`;
  $('pr-minutes').textContent = done ? `${minutesText(minutes)} extra pauze` : `Beste beurt tot nu toe: ${minutesText(minutes)}`;

  const meter = $('pr-meter');
  meter.textContent = '';
  for (let i = 0; i < PAUZE_MAX_MINUTES; i++) {
    const block = document.createElement('span');
    if (i < minutes) block.className = 'on';
    meter.append(block);
  }

  // Wat betekent dit voor de eerstvolgende pauze, en wat is er nog te halen?
  const lines = [];
  $('pr-when').textContent = breakResult(minutes);
  if (minutes >= PAUZE_MAX_MINUTES) lines.push('Het maximum van 15 minuten is bereikt!');
  else if (!done) {
    const toNext = (minutes + 1) * PAUZE_POINTS_PER_MINUTE;
    lines.push(`Je beste beurt telt. Haal ${nl(toNext)} punten in één beurt voor ${minutesText(minutes + 1)}. Nog ${left} ${left === 1 ? 'beurt' : 'beurten'}.`);
  } else if (minutes === 0) lines.push(`Voor 1 minuut heb je ${nl(PAUZE_POINTS_PER_MINUTE)} punten in één beurt nodig.`);
  $('pr-next').textContent = lines.join(' ');

  const list = $('pr-attempts');
  list.textContent = '';
  for (let i = 0; i < PAUZE_ATTEMPTS; i++) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = `Beurt ${i + 1}`;
    const value = document.createElement('span');
    value.textContent = i < banked.length ? nl(banked[i]) : '–';
    if (i >= banked.length) li.className = 'todo';
    else if (i === bestIndex && best > 0) {
      li.className = 'best';
      value.textContent = `★ ${value.textContent}`;
    }
    li.append(label, value);
    list.append(li);
  }

  const nextBtn = $('pr-next-btn');
  nextBtn.hidden = done;
  nextBtn.textContent = `Start beurt ${banked.length + 1}`;
  if (done) nextBtn.removeAttribute('data-autofocus');
  else nextBtn.setAttribute('data-autofocus', '');
  $('pr-again-btn').hidden = !done;
  if (done) $('pr-again-btn').setAttribute('data-autofocus', '');
  else $('pr-again-btn').removeAttribute('data-autofocus');

  if (done && minutes > 0) {
    audio.play('finish');
    renderer.confetti(6.5, 4);
  }
  show('pauzeresult');
  announce(`${$('pr-title').textContent}. ${$('pr-minutes').textContent}. ${$('pr-when').textContent} ${$('pr-next').textContent}`);
}
function showGameOver(result) {
  if (result.mode === 'pauze') {
    showPauzeResult(result);
    return;
  }
  lastResult = result;
  lastSaved = null;
  goScore.textContent = `${result.mode === 'noncha' ? 'Noncha · ' : ''}Score ${result.score} · Level ${result.level}`;
  announce(`Game over. ${goScore.textContent}.`);
  const canSave = !result.practice && qualifies(result.mode, result.score);
  goForm.hidden = !canSave;
  goName.maxLength = NAME_MAX_LENGTH;
  goName.value = (profile.name && profile.name.trim()) || settings.lastName;
  setStatus(
    goStatus,
    canSave ? '' : result.practice ? 'Oefenpotje (level gekozen): telt niet voor de highscores.' : 'Geen highscore deze keer.',
  );
  backTarget = 'gameover';
  show('gameover', { focus: false });
  if (canSave) {
    goName.focus();
    goName.select();
  } else {
    focusFirst(screens.gameover);
  }
}

goForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!lastResult) return;
  const name = goName.value.trim().slice(0, NAME_MAX_LENGTH) || 'Speler';
  if (isBlockedName(name)) {
    setStatus(goStatus, BLOCKED_NAME_TEXT, 'error');
    goName.focus();
    return;
  }
  try {
    const rank = addHighscore(lastResult.mode, {
      name,
      score: lastResult.score,
      level: lastResult.level,
      look: game.player.look,
      face: profile.faceSmall,
    });
    lastSaved = { mode: lastResult.mode, rank };
    goForm.hidden = true;
    setStatus(goStatus, `Opgeslagen op plek ${rank}!`, 'ok');
    screens.gameover.querySelector('[data-action="play-again"]').focus();
  } catch (err) {
    setStatus(goStatus, err instanceof StorageError ? err.message : 'Opslaan is niet gelukt.', 'error');
    return;
  }
  settings.lastName = name;
  trySaveSettings();
});

const hsList = $('hs-list');
const hsEmpty = $('hs-empty');

function openHighscores(mode = 'normal') {
  if (current !== 'gameover') backTarget = 'menu';
  show('highscores', { focus: false });
  selectHighscoreTab(mode);
  screens.highscores.querySelector(`[role="tab"][data-mode="${mode}"]`).focus();
}

function selectHighscoreTab(mode) {
  for (const tab of screens.highscores.querySelectorAll('[role="tab"]')) {
    const selected = tab.dataset.mode === mode;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  hsList.setAttribute('aria-labelledby', `tab-${mode}`);
  renderHighscores(mode);
}

screens.highscores.querySelector('.tabs').addEventListener('click', (e) => {
  const tab = e.target.closest('[role="tab"]');
  if (tab) selectHighscoreTab(tab.dataset.mode);
});

function renderHighscores(mode) {
  const list = loadHighscores()[mode];
  hsList.textContent = '';
  hsEmpty.hidden = list.length > 0;
  list.forEach((entry, i) => {
    const li = document.createElement('li');
    if (lastSaved && lastSaved.mode === mode && lastSaved.rank === i + 1) li.classList.add('is-new');

    const rank = document.createElement('span');
    rank.className = 'hs-rank';
    rank.textContent = i + 1;

    const name = document.createElement('span');
    name.className = 'hs-name';
    name.textContent = entry.name;

    const score = document.createElement('span');
    score.className = 'hs-score';
    score.textContent = entry.score;
    const level = document.createElement('span');
    level.className = 'hs-level';
    level.textContent = `level ${entry.level}`;
    score.append(level);

    li.append(rank, createAvatar(entry.look, 36, entry.face), name, score);
    hsList.append(li);
  });
}

// --- Instellingen ---------------------------------------------------------------

const settingsForm = $('settings-form');
const settingsStatus = $('settings-status');

function openSettings() {
  backTarget = 'menu';
  const f = settingsForm.elements;
  f.sound.checked = settings.sound;
  f.volume.value = Math.round(settings.volume * 100);
  f.vibrate.checked = settings.vibrate;
  f.touchButtons.checked = settings.touchButtons;
  f.tapToWalk.checked = settings.tapToWalk;
  f.smartboard.checked = settings.smartboard || forceSmartboard;
  f.view3d.checked = settings.view === '3d';
  setStatus(settingsStatus, '');
  show('settings');
}

settingsForm.addEventListener('input', (e) => {
  const f = settingsForm.elements;
  settings.sound = f.sound.checked;
  settings.volume = Number(f.volume.value) / 100;
  settings.vibrate = f.vibrate.checked;
  settings.touchButtons = f.touchButtons.checked;
  settings.tapToWalk = f.tapToWalk.checked;
  settings.smartboard = f.smartboard.checked;
  // Zelf gekozen: niet meer automatisch aanpassen bij aanraking.
  if (e.target.name === 'touchButtons') settings.touchAuto = false;
  if (e.target.name === 'smartboard') settings.smartboardAuto = false;
  if (e.target.name === 'view3d') {
    const ok3d = setView(f.view3d.checked ? '3d' : '2d');
    f.view3d.checked = settings.view === '3d';
    if (!ok3d) {
      trySaveSettings();
      setStatus(settingsStatus, '3D werkt niet in deze browser (geen WebGL). Het spel blijft in 2D.', 'error');
      return;
    }
  }
  audio.setVolume(settings.sound, settings.volume);
  updateTouchControls();
  trySaveSettings(settingsStatus);
});
// Na het loslaten van de schuif of het aanzetten van geluid: even laten horen hoe hard het is.
settingsForm.addEventListener('change', () => audio.play('finish'));
settingsForm.addEventListener('submit', (e) => e.preventDefault());

function trySaveSettings(statusEl) {
  try {
    saveSettings(settings);
    if (statusEl) setStatus(statusEl, '');
  } catch (err) {
    if (statusEl) setStatus(statusEl, err.message, 'error');
  }
}

// --- Canvas-grootte en automatische pauze ------------------------------------------

function fit() {
  // Beschikbare ruimte zonder padding (die is gereserveerd voor o.a. de pijlknoppen).
  const cs = getComputedStyle(stage);
  const w = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  renderer.resize(w, h);
}

// --- Weergave: 2D (bovenaanzicht) of 3D (schuin meekijken) ---------------------------------

/**
 * Wisselt de weergave. Zonder WebGL blijft het 2D; geeft dan false terug.
 * De spellogica merkt er niets van: alleen het tekenen verandert.
 */
function setView(view) {
  let ok = true;
  if (view === '3d' && !renderer3d) {
    renderer3d = Renderer3D.create(canvas3d);
    if (!renderer3d) ok = false;
  }
  if (view === '3d' && (!renderer3d || renderer3d.lost)) {
    view = '2d';
    ok = false;
  }
  settings.view = view;
  renderer = view === '3d' ? renderer3d : renderer2d;
  canvas.hidden = view === '3d';
  canvas3d.hidden = view !== '3d';
  const next = view === '3d' ? '2D' : '3D';
  for (const btn of [$('btn-view'), $('menu-view'), $('rh-view'), $('rh-live-view')]) {
    btn.textContent = next;
    btn.setAttribute('aria-label', `Wissel naar ${next}-weergave`);
    btn.title = btn.getAttribute('aria-label');
  }
  fit();
  return ok;
}

/** 3D te traag of de grafische kaart haakt af: terug naar 2D, met een melding. */
function checkRenderer3d() {
  if (renderer !== renderer3d || !(renderer3d.tooSlow || renderer3d.lost)) return;
  setView('2d');
  trySaveSettings();
  announce('3D liep niet soepel op dit scherm. Het spel staat weer in 2D.');
  if (game.active) game.setMessage({ title: 'Terug naar 2D', text: '3D liep niet soepel op dit scherm', toast: true }, 2.5);
}
/**
 * Het spel vult precies het zichtbare deel van het scherm. Oude browsers (o.a. op digiborden)
 * kennen geen 100dvh en tellen bij 100vh de adres-/navigatiebalk mee, waardoor je zou moeten
 * scrollen. window.innerHeight is wél de echt zichtbare hoogte.
 */
function fitAppHeight() {
  app.style.height = `${window.innerHeight}px`;
}
window.addEventListener('resize', fitAppHeight);
window.addEventListener('orientationchange', () => setTimeout(fitAppHeight, 200));
fitAppHeight();

if (window.ResizeObserver) {
  new ResizeObserver(fit).observe(stage);
} else {
  // Oude browsers (bijv. op digiborden): bij venstergrootte en schermwissels opnieuw meten.
  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', () => setTimeout(fit, 250));
}
fit();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
});
window.addEventListener('blur', pauseGame);

// --- HUD en meldingen alleen bijwerken als er iets verandert -------------------

function restartAnimation(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth; // forceer reflow zodat de animatie opnieuw start
  el.classList.add(cls);
}

const shown = {};

/** Extra pauze verdienen: beurt en verdiende minuten (inclusief de lopende beurt) in de HUD. */
function syncPauzeHud() {
  const on = game.mode === 'pauze';
  if (shown.pauzeOn !== on) {
    shown.pauzeOn = on;
    $('hud-pauze').hidden = !on;
  }
  if (!on) return;
  const minutes = pauzeMinutes(game.pauzeBest);
  // Hooguit één keer per seconde rekenen, behalve als minuten of beurt veranderen
  const nowMs = Date.now();
  if (shown.pauzeMinutes === minutes && shown.pauzeAttempt === game.attempt && nowMs - (shown.pauzeCheck || 0) < 1000) return;
  shown.pauzeCheck = nowMs;
  // Nieuwe begintijd van de eerstvolgende pauze (minuten gaan van het begin af); per minuut bijwerken
  const brk = nextBreak();
  const nowMinute = Math.floor(Date.now() / 60000);
  let when = '';
  if (brk) {
    const from = earlierStart(brk, minutes);
    when = !brk.day && from <= new Date() ? 'nu!' : `${brk.day ? `${brk.day} ` : ''}${clock(from)}`;
  }
  const key = `${game.attempt}/${minutes}/${nowMinute}/${when}`;
  if (shown.pauze === key) return;
  const gained = shown.pauze && shown.pauzeAttempt === game.attempt && minutes > shown.pauzeMinutes;
  shown.pauze = key;
  shown.pauzeAttempt = game.attempt;
  shown.pauzeMinutes = minutes;
  // "Beurt 1/3 · pauze 12:11"; op smalle schermen alleen "1/3 · 12:11" (zie .hud-wide in de CSS)
  const label = $('hud-pauze-label');
  label.textContent = '';
  const wide = (text) => {
    const span = document.createElement('span');
    span.className = 'hud-wide';
    span.textContent = text;
    return span;
  };
  label.append(wide('Beurt '), `${game.attempt}/${PAUZE_ATTEMPTS}`);
  if (when) label.append(' · ', wide('pauze '), when);
  $('hud-pauze-min').textContent = minutes >= PAUZE_MAX_MINUTES ? `${minutes} min (max)` : `${minutes} min`;
  if (gained) {
    restartAnimation($('hud-pauze-min'), 'bump');
    announce(`${minutes} minuten extra pauze verdiend.`);
  }
}

function syncDuelHud() {
  const key = `${game.wins[0]}-${game.wins[1]}`;
  if (shown.duel === key) return;
  shown.duel = key;
  const el = $('hud-duel-score');
  el.textContent = '';
  const a = document.createElement('span');
  a.className = 'p1';
  a.textContent = `${duelName(0)} ${game.wins[0]}`;
  const b = document.createElement('span');
  b.className = 'p2';
  b.textContent = `${game.wins[1]} ${duelName(1)}`;
  el.append(a, ' – ', b);
}

function syncHud() {
  syncSpecials();
  if (shown.level !== game.level) hud.level.textContent = shown.level = game.level;
  if (game.mode === 'duel') syncDuelHud();
  $('hud-duel').hidden = game.mode !== 'duel';
  syncPauzeHud();
  if (shown.score !== game.score) {
    if (game.score > shown.score) restartAnimation(hud.score, 'bump');
    hud.score.textContent = shown.score = game.score;
  }
  if (shown.mult !== game.multiplier) {
    shown.mult = game.multiplier;
    $('hud-mult').hidden = game.multiplier === 1;
  }
  if (shown.lives !== game.lives || shown.maxLives !== game.maxLives) {
    shown.maxLives = game.maxLives;
    if (game.lives < shown.lives) restartAnimation(hud.lives, 'hurt');
    shown.lives = game.lives;
    const lives = Math.max(0, game.lives);
    hud.lives.textContent = '♥'.repeat(lives) + '♡'.repeat(Math.max(0, game.maxLives - lives));
    hud.lives.setAttribute('aria-label', `${lives} ${lives === 1 ? 'leven' : 'levens'}`);
  }
  if (shown.message !== game.message) {
    shown.message = game.message;
    const m = game.message;
    // Punten (bijv. +75) bovenin de HUD-balk, zodat ze niet over de voertuigen en de weg vallen
    const pts = $('hud-points');
    pts.hidden = !(m && m.points);
    if (m && m.points) {
      pts.querySelector('.pts').textContent = m.points;
      pts.querySelector('.pts-text').textContent = [m.title, m.text].filter(Boolean).join(' · ');
      toast.hidden = true;
      return;
    }
    toast.hidden = !m;
    if (m) {
      toast.querySelector('.toast-title').textContent = m.title || '';
      toast.querySelector('.toast-text').textContent = m.text || '';
    }
  }
}

// --- Game loop -------------------------------------------------------------------

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); // grote sprongen (tab weg) afkappen
  last = now;
  gamepads.poll(now, current !== 'game');
  game.update(dt);
  updateRace(dt);
  renderer.draw(game, dt);
  checkRenderer3d();
  updateAudio();
  audio.keepAlive(); // geluid weer aanzetten als de browser het heeft laten vallen
  updateVibration(now);
  updateSensor(now);
  syncHud();
  requestAnimationFrame(frame);
}

// "Terug naar de klokken": alleen op de site waar het spel naast de klokken staat (een map hoger).
// Lokaal of los gehost zou de link nergens heen gaan. Met ?klokken is hij altijd te zien.
$('menu-home').hidden = !(/\.github\.io$/.test(location.hostname) || new URLSearchParams(location.search).has('klokken'));

renderWho();
updateFullscreenButtons();
setView(settings.view);
show('menu');
requestAnimationFrame(frame);
window.__snelwegStarted = true; // voor de startcontrole in index.html
const bootError = document.querySelector('.boot-error');
if (bootError) bootError.remove(); // toch gestart (bijv. na trage verbinding)
