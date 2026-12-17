import { COLS, ROWS, ROW_FINISH } from './config.js?v=f0c2623';
import { drawCharacter } from './character.js?v=f0c2623';
import { THEMES, rowKinds, layoutFor } from './themes.js?v=f0c2623';
import { laneShift } from './traffic.js?v=f0c2623';
import { paintUnlimited, paintRoundSign, paintUsSpeedSign, paintPlaceSign, paintFlag, paintCheckered, paintItem } from './signs.js?v=f0c2623';

const C = {
  grass: '#5a9443',
  grassDark: '#4b8037',
  grassLight: '#6aa452',
  asphalt: '#45484e',
  asphaltDark: '#3c3f44',
  asphaltLight: '#50545a',
  line: '#f3f3ee',
  rail: '#c9ced6',
  railShine: '#eef1f5',
  post: '#5b6068',
  shadow: 'rgba(0, 0, 0, 0.28)',
  glass: '#a9d3ee',
  glassRear: '#7fa8c4',
  headlight: '#fff6c2',
  taillight: '#ff3b3b',
  // Autobahn: lichte betonplaten met voegen
  concrete: '#9c9e9c',
  concreteDark: '#8f918f',
  concreteLight: '#a9aba9',
  joint: 'rgba(30, 30, 30, 0.28)',
};

/** Kleur lichter (amt > 0) of donkerder (amt < 0) maken. */
export function shade(hex, amt) {
  const n = parseInt(hex.slice(1, 7), 16);
  const f = (c) => Math.round(Math.min(255, Math.max(0, amt > 0 ? c + (255 - c) * amt : c * (1 + amt))));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function seeded(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Regen in drie lagen: ver weg dun, kort en traag; dichtbij dik, lang en snel (vakjes en vakjes/s)
const RAIN_LAYERS = [
  { speed: 9, len: 0.22, width: 0.012, color: 'rgba(200, 215, 240, 0.28)', splash: false },
  { speed: 12, len: 0.34, width: 0.018, color: 'rgba(210, 225, 250, 0.45)', splash: true },
  { speed: 15, len: 0.5, width: 0.026, color: 'rgba(225, 235, 255, 0.6)', splash: true },
];

function fillRound(ctx, x, y, w, h, r, color) {
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, r);
  ctx.fill();
}

/** Kleuren van speler 1 en 2 in samen spelen (bolletje boven het hoofd, HUD). */
export const PLAYER_COLORS = ['#2563eb', '#ea580c'];

const easeOut = (t) => 1 - (1 - t) * (1 - t);
const lerp = (a, b, t) => a + (b - a) * t;
const VIEW_ROWS = 13; // megasnelweg: zoveel rijen in beeld (zoals de breedste gewone weg)

/** Rijen van de middenbermen (een megasnelweg heeft er meer). */
function medianRows(layout) {
  if (layout.medians && layout.medians.length) return layout.medians;
  return layout.median >= 0 ? [layout.median] : [];
}

/** Tekent het speelveld. Alles in grid-eenheden via een schaal-transform. */
export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.bg = document.createElement('canvas');
    this.scale = 1;
    this.particles = [];
    const motion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    this.reducedMotion = !!(motion && motion.matches);
    if (motion && motion.addEventListener) motion.addEventListener('change', (e) => (this.reducedMotion = e.matches));
  }

  resize(availW, availH) {
    this.avail = [availW, availH];
    const rows = this.viewRows;
    const tilePx = Math.max(10, Math.floor(Math.min(availW / COLS, availH / rows)));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = Math.round(tilePx * COLS * dpr);
    const h = Math.round(tilePx * rows * dpr);
    this.canvas.style.width = `${tilePx * COLS}px`;
    this.canvas.style.height = `${tilePx * rows}px`;
    const bgH = Math.round(tilePx * this.rows * dpr); // megasnelweg: de hele weg, het beeld scrolt erover
    if (w === this.canvas.width && h === this.canvas.height && bgH === this.bg.height) return;
    this.canvas.width = this.bg.width = w;
    this.canvas.height = h;
    this.bg.height = bgH;
    this.scale = tilePx * dpr;
    this.drawBackground(this.bg.getContext('2d'));
  }

  /** Aantal rijen van het huidige wegtype (minder rijstroken = minder rijen = grotere vakjes). */
  get rows() {
    return this.themeId ? layoutFor(this.themeId).rows : ROWS;
  }

  /** Zoveel rijen zijn er in beeld: alles, behalve op een megasnelweg (dan scrolt het beeld mee). */
  get viewRows() {
    const layout = this.themeId ? layoutFor(this.themeId) : null;
    return layout && layout.scroll ? Math.min(layout.rows, VIEW_ROWS) : this.rows;
  }

  /**
   * Camera (bovenste rij in beeld) op een megasnelweg: volgt de speler vloeiend, met wat meer
   * ruimte vóór je (boven) dan achter je. Bij een nieuw level meteen onderaan.
   */
  updateCamera(game, dt) {
    const view = this.viewRows;
    const max = this.rows - view;
    if (max <= 0) {
      this.cam = 0;
      return;
    }
    const p = game.player;
    const k = p.moveT < 1 ? p.moveT * p.moveT * (3 - 2 * p.moveT) : 1;
    const y = p.fromRow + (p.row - p.fromRow) * k; // waar het poppetje nu getekend wordt
    const want = Math.max(0, Math.min(max, y + 0.5 - view * 0.62));
    const key = `${game.level}:${this.themeId}`;
    if (this.camKey !== key || this.cam === undefined) {
      this.camKey = key;
      this.cam = want;
    } else {
      this.cam += (want - this.cam) * Math.min(1, dt * 5);
    }
  }

  /** Bij een ander wegtype: opnieuw schalen (ander aantal rijen) en de achtergrond tekenen. */
  syncBackground(game) {
    const id = game.params.theme;
    if (id === this.themeId) return;
    const before = [this.rows, this.viewRows];
    this.themeId = id;
    if (this.avail && (this.rows !== before[0] || this.viewRows !== before[1])) {
      this.canvas.width = 0; // forceer opnieuw schalen
      this.resize(this.avail[0], this.avail[1]);
    } else {
      this.drawBackground(this.bg.getContext('2d'));
    }
  }

  /** Schermpositie → positie op het speelveld (in vakjes). */
  screenToGrid(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { gx: ((clientX - r.left) / r.width) * COLS, gy: ((clientY - r.top) / r.height) * this.viewRows + (this.cam || 0) };
  }

  // --- Statische achtergrond (één keer per resize) -------------------------

  drawBackground(ctx) {
    const s = this.scale;
    ctx.setTransform(s, 0, 0, s, 0, 0);
    const rnd = seeded(7);
    const t = THEMES[this.themeId] || THEMES.nl130;
    const kinds = rowKinds(this.themeId);
    const grass = t.grass;
    const grassDark = shade(grass, -0.15);
    const grassLight = shade(grass, 0.12);
    const concrete = t.road === 'concrete';
    const road = concrete ? C.concrete : t.road;
    const roadDark = concrete ? C.concreteDark : shade(road, -0.12);
    const roadLight = concrete ? C.concreteLight : shade(road, 0.1);

    // 1. Ondergrond per rij: gras (overkant, start, berm), rijbaan, fietspad of middenberm
    for (let row = 0; row < kinds.length; row++) {
      const kind = kinds[row];
      if (kind === 'road' || kind === 'median') {
        ctx.fillStyle = road;
        ctx.fillRect(0, row, COLS, 1);
        for (let i = 0; i < COLS * 13; i++) {
          ctx.fillStyle = rnd() < 0.5 ? roadDark : roadLight;
          ctx.fillRect(rnd() * COLS, row + rnd(), 0.04, 0.04);
        }
        if (kind === 'road' && t.patches) {
          // België: lappen asfalt
          for (let i = 0; i < 4; i++) {
            ctx.fillStyle = rnd() < 0.6 ? shade(road, -0.18) : shade(road, 0.08);
            ctx.fillRect(rnd() * COLS - 0.5, row + 0.1 + rnd() * 0.4, 0.6 + rnd() * 1.6, 0.3 + rnd() * 0.4);
          }
        }
        if (kind === 'road' && concrete) {
          ctx.fillStyle = C.joint;
          for (let x = 0.4 + (row % 3) * 0.55; x < COLS; x += 1.65) ctx.fillRect(x, row, 0.025, 1);
        }
      } else if (kind === 'bike') {
        // Fietspad: rood asfalt met fietssymbolen
        ctx.fillStyle = t.bike || '#b4473a';
        ctx.fillRect(0, row, COLS, 1);
        for (let i = 0; i < COLS * 10; i++) {
          ctx.fillStyle = rnd() < 0.5 ? shade(t.bike, -0.1) : shade(t.bike, 0.08);
          ctx.fillRect(rnd() * COLS, row + rnd(), 0.04, 0.04);
        }
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 0.035;
        for (let x = 1.5; x < COLS; x += 4) this.bikeSymbol(ctx, x, row + 0.5);
      } else {
        ctx.fillStyle = grass;
        ctx.fillRect(0, row, COLS, 1);
        for (let i = 0; i < COLS * 10; i++) {
          ctx.fillStyle = rnd() < 0.5 ? grassDark : grassLight;
          ctx.fillRect(rnd() * COLS, row + rnd() * 0.95, 0.05, 0.08);
        }
      }
    }

    // 2. Strepen: kantstrepen langs elke rijbaan, onderbroken strepen tussen rijstroken
    const edgeLine = (y) => {
      if (t.edge === 'curbs') {
        // Circuit: rood-witte curbs
        for (let x = 0, i = 0; x < COLS; x += 0.5, i++) {
          ctx.fillStyle = i % 2 ? '#ffffff' : '#d62828';
          ctx.fillRect(x, y - 0.04, 0.5, 0.13);
        }
        ctx.fillStyle = C.line;
      } else if (t.edge === 'dashed') for (let x = 0.1; x < COLS; x += 1.0) ctx.fillRect(x, y, 0.55, 0.05);
      else ctx.fillRect(0, y, COLS, 0.05);
    };
    ctx.fillStyle = C.line;
    for (let row = 0; row < kinds.length; row++) {
      if (kinds[row] !== 'road') continue;
      const above = kinds[row - 1];
      const below = kinds[row + 1];
      if (above !== 'road' && above !== 'median') edgeLine(row + 0.04);
      if (below !== 'road' && below !== 'median') edgeLine(row + 1 - 0.09);
      // Amerika: gele streep langs de middenberm
      if (t.yellowMedian) ctx.fillStyle = '#f2c230';
      if (above === 'median') edgeLine(row + 0.04);
      if (below === 'median') edgeLine(row + 1 - 0.09);
      ctx.fillStyle = C.line;
      if (below === 'road') for (let x = 0.3; x < COLS; x += 2.2) ctx.fillRect(x, row + 1 - 0.03, 1.1, 0.06);
    }

    // 3. Middenberm (megasnelweg: alle)
    for (const m of kinds.map((kind, r) => (kind === 'median' ? r : -1)).filter((r) => r >= 0)) {
      if (t.median === 'green') {
        // Nederland: groene middenmarkering tussen twee witte lijnen
        ctx.fillStyle = '#3f8a4e';
        ctx.fillRect(0, m + 0.28, COLS, 0.44);
        ctx.fillStyle = C.line;
        ctx.fillRect(0, m + 0.22, COLS, 0.06);
        ctx.fillRect(0, m + 0.72, COLS, 0.06);
      } else if (t.median === 'pitwall') {
        // Circuit: muur langs de pitstraat, met een hek erop
        ctx.fillStyle = C.shadow;
        ctx.fillRect(0, m + 0.62, COLS, 0.08);
        ctx.fillStyle = '#d4d4cf';
        ctx.fillRect(0, m + 0.32, COLS, 0.3);
        ctx.fillStyle = '#8f949b';
        for (let x = 0; x < COLS; x += 0.4) ctx.fillRect(x, m + 0.3, 0.03, 0.34);
        ctx.fillStyle = '#d62828';
        ctx.fillRect(0, m + 0.44, COLS, 0.05);
      } else if (t.median === 'double') {
        // België: dubbele doorgetrokken streep
        ctx.fillStyle = C.line;
        ctx.fillRect(0, m + 0.4, COLS, 0.06);
        ctx.fillRect(0, m + 0.54, COLS, 0.06);
      } else if (t.median === 'concrete') {
        // Betonnen barrier
        ctx.fillStyle = C.shadow;
        ctx.fillRect(0, m + 0.6, COLS, 0.07);
        ctx.fillStyle = '#b9b9b2';
        ctx.fillRect(0, m + 0.36, COLS, 0.26);
        ctx.fillStyle = '#dcdcd5';
        ctx.fillRect(0, m + 0.44, COLS, 0.1);
      } else {
        // Gras en een vangrail
        ctx.fillStyle = grass;
        ctx.fillRect(0, m + 0.18, COLS, 0.64);
        for (let i = 0; i < COLS * 4; i++) {
          ctx.fillStyle = grassDark;
          ctx.fillRect(rnd() * COLS, m + 0.2 + rnd() * 0.55, 0.05, 0.07);
        }
        ctx.fillStyle = C.shadow;
        ctx.fillRect(0, m + 0.54, COLS, 0.06);
        for (let x = 0.15; x < COLS; x += 0.6) {
          ctx.fillStyle = C.post;
          ctx.fillRect(x, m + 0.42, 0.07, 0.16);
        }
        ctx.fillStyle = C.rail;
        ctx.fillRect(0, m + 0.45, COLS, 0.09);
        ctx.fillStyle = C.railShine;
        ctx.fillRect(0, m + 0.46, COLS, 0.025);
      }
    }

    // 4. Langs de weg op de overkant en de startberm: hectometerpaaltjes (NL) of straatlantaarns (BE)
    for (const row of [0, kinds.length - 1]) {
      // Aan de kant van de weg; op de overkant niet onder het plaatsbord
      const y = row === 0 ? 0.86 : row + 0.14;
      const maxX = row === 0 ? 9.4 : COLS;
      if (t.verge === 'hecto') {
        for (let x = 0.8; x < maxX; x += 3) {
          ctx.fillStyle = '#2f6b3a';
          ctx.fillRect(x, y - 0.08, 0.14, 0.16);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(x + 0.03, y - 0.05, 0.08, 0.05);
        }
      } else if (t.verge === 'lamps') {
        const toward = y > row + 0.5 ? 1 : -1;
        for (let x = 1.2; x < maxX; x += 3.5) {
          // Paal met een arm naar de weg en een lamp
          ctx.fillStyle = '#4b5563';
          ctx.fillRect(x - 0.05, y - 0.05, 0.1, 0.1);
          ctx.fillRect(x - 0.015, Math.min(y, y + toward * 0.38), 0.03, 0.38);
          ctx.fillStyle = 'rgba(255, 214, 120, 0.9)';
          ctx.beginPath();
          ctx.arc(x, y + toward * 0.38, 0.07, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // 4b. Megasnelweg: checkpoints (gras met een geblokte streep en een geel bord, van onder af geteld)
    const cps = kinds.map((kind, r) => (kind === 'checkpoint' ? r : -1)).filter((r) => r >= 0);
    cps.forEach((row, i) => {
      for (let x = 0, j = 0; x < COLS; x += 0.25, j++) {
        for (let k = 0; k < 2; k++) {
          ctx.fillStyle = (j + k) % 2 ? '#f5f5f5' : '#1b1f24';
          ctx.fillRect(x, row + 0.38 + k * 0.12, 0.25, 0.12);
        }
      }
      for (const x of [COLS / 2 - 2.2, COLS / 2 + 2.2]) {
        ctx.fillStyle = '#5b6068';
        ctx.fillRect(x - 0.03, row + 0.2, 0.06, 0.66);
      }
      fillRound(ctx, COLS / 2 - 2.3, row + 0.16, 4.6, 0.46, 0.08, '#ffd60a');
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.font = `900 ${Math.max(6, Math.round(0.3 * this.scale))}px system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1b1f24';
      ctx.fillText(`CHECKPOINT ${cps.length - i}`, (COLS / 2) * this.scale, (row + 0.4) * this.scale);
      ctx.restore();
    });

    // 5. Typisch voor het land, op de overkant (links van het plaatsbord)
    this.drawDecor2d(ctx, t, rnd);

    // 6. Circuit: geblokte start/finishlijn dwars over de baan
    if (t.edge === 'curbs') {
      kinds.forEach((k, row) => {
        if (k === 'road') paintCheckered(ctx, 6.3, row, 0.4, 1, 2, 5);
      });
    }
  }

  /** Klein fietssymbool (fietspad), in vakjes; lijnstijl moet al gezet zijn. */
  bikeSymbol(ctx, x, y) {
    ctx.beginPath();
    ctx.arc(x - 0.14, y + 0.05, 0.09, 0, Math.PI * 2);
    ctx.moveTo(x + 0.23, y + 0.05);
    ctx.arc(x + 0.14, y + 0.05, 0.09, 0, Math.PI * 2);
    ctx.moveTo(x - 0.14, y + 0.05);
    ctx.lineTo(x - 0.02, y - 0.08);
    ctx.lineTo(x + 0.1, y - 0.08);
    ctx.lineTo(x + 0.14, y + 0.05);
    ctx.moveTo(x - 0.02, y - 0.08);
    ctx.lineTo(x + 0.02, y + 0.05);
    ctx.lineTo(x + 0.14, y + 0.05);
    ctx.stroke();
  }

  /** Landschap per land op de overkant (rij 0), tussen x = 1.3 en 9.3. */
  drawDecor2d(ctx, t, rnd) {
    const y0 = ROW_FINISH;
    switch (t.decor) {
      case 'tulips': {
        // Tulpenveld: rijen rood, geel, roze, oranje
        const colors = ['#e63946', '#ffd60a', '#ff70a6', '#f77f00', '#ffffff'];
        for (let i = 0; i < 11; i++) {
          const x = 1.6 + i * 0.6;
          ctx.fillStyle = '#4a8a3a';
          ctx.fillRect(x, y0 + 0.12, 0.42, 0.76);
          ctx.fillStyle = colors[i % colors.length];
          for (let k = 0; k < 6; k++) {
            ctx.beginPath();
            ctx.arc(x + 0.1 + (k % 2) * 0.22, y0 + 0.2 + k * 0.12, 0.07, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        break;
      }
      case 'frituur': {
        // Frituur-kraampje
        const x = 2;
        ctx.fillStyle = C.shadow;
        ctx.fillRect(x + 0.08, y0 + 0.2, 2.2, 0.72);
        ctx.fillStyle = '#fff6d5';
        ctx.fillRect(x, y0 + 0.12, 2.2, 0.72);
        ctx.fillStyle = '#d62828';
        for (let i = 0; i < 6; i++) if (i % 2 === 0) ctx.fillRect(x + (i * 2.2) / 6, y0 + 0.12, 2.2 / 6, 0.18);
        ctx.fillStyle = '#ffd60a';
        ctx.fillRect(x + 0.05, y0 + 0.62, 2.1, 0.2);
        // Tekst in pixels (dit is het achtergrondcanvas, niet this.ctx)
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.font = `900 ${Math.max(6, Math.round(0.24 * this.scale))}px system-ui, -apple-system, "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#d62828';
        ctx.fillText('FRITUUR', (x + 1.1) * this.scale, (y0 + 0.47) * this.scale);
        ctx.restore();
        // Puntzak friet
        ctx.fillStyle = '#d62828';
        ctx.beginPath();
        ctx.moveTo(x + 2.5, y0 + 0.86);
        ctx.lineTo(x + 2.3, y0 + 0.38);
        ctx.lineTo(x + 2.7, y0 + 0.38);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffd60a';
        for (let i = 0; i < 4; i++) ctx.fillRect(x + 2.33 + i * 0.09, y0 + 0.16 + (i % 2) * 0.06, 0.06, 0.24);
        break;
      }
      case 'polder': {
        // Sloot en koeien
        ctx.fillStyle = '#3b6ea5';
        ctx.fillRect(0, y0, COLS, 0.14);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        ctx.fillRect(0, y0 + 0.03, COLS, 0.02);
        for (const x of [2.2, 3.6, 5.8]) this.cow2d(ctx, x, y0 + 0.55);
        break;
      }
      case 'lavender': {
        // Lavendelvelden
        for (let i = 0; i < 5; i++) {
          ctx.fillStyle = i % 2 ? '#9b7fd1' : '#7e5bbf';
          for (let x = 1.4; x < 9.2; x += 0.32) {
            ctx.beginPath();
            ctx.arc(x + (i % 2) * 0.16, y0 + 0.16 + i * 0.16, 0.08, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        break;
      }
      case 'chalet': {
        // Chalet met sneeuw op het dak, dennen en een koe
        const x = 2.2;
        ctx.fillStyle = '#7a4a26';
        ctx.fillRect(x, y0 + 0.32, 1.4, 0.58);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(x - 0.15, y0 + 0.36);
        ctx.lineTo(x + 0.7, y0 + 0.04);
        ctx.lineTo(x + 1.55, y0 + 0.36);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#f5e6c8';
        ctx.fillRect(x + 0.2, y0 + 0.5, 0.25, 0.2);
        ctx.fillRect(x + 0.95, y0 + 0.5, 0.25, 0.2);
        ctx.fillStyle = '#d62828';
        ctx.fillRect(x + 0.55, y0 + 0.58, 0.3, 0.32);
        for (const fx of [4.4, 5.1, 7.6, 8.3]) this.fir2d(ctx, fx, y0 + 0.9);
        this.cow2d(ctx, 6.3, y0 + 0.6);
        break;
      }
      case 'afsluitdijk': {
        // Waddenzee achter de dijk, met basaltblokken op het talud
        ctx.fillStyle = '#5b7f95';
        ctx.fillRect(0, y0, COLS, 0.26);
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 0.025;
        for (let x = 0.3; x < COLS; x += 0.9) {
          ctx.beginPath();
          ctx.arc(x, y0 + 0.13 + ((x * 7) % 3) * 0.03, 0.08, Math.PI * 1.1, Math.PI * 1.9);
          ctx.stroke();
        }
        ctx.fillStyle = '#3d4045';
        ctx.fillRect(0, y0 + 0.26, COLS, 0.1);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        for (let x = 0; x < COLS; x += 0.22) ctx.fillRect(x, y0 + 0.26, 0.02, 0.1);
        // Zeilbootje
        ctx.fillStyle = '#6b4423';
        ctx.fillRect(6.0, y0 + 0.16, 0.4, 0.07);
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(6.2, y0 + 0.16);
        ctx.lineTo(6.2, y0 - 0.02);
        ctx.lineTo(6.42, y0 + 0.16);
        ctx.closePath();
        ctx.fill();
        // Monument op de dijk (van boven: ronde stenen toren)
        ctx.fillStyle = C.shadow;
        ctx.beginPath();
        ctx.arc(2.5, y0 + 0.66, 0.28, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#d8d2c4';
        ctx.beginPath();
        ctx.arc(2.45, y0 + 0.6, 0.26, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#9c9484';
        ctx.lineWidth = 0.04;
        ctx.beginPath();
        ctx.arc(2.45, y0 + 0.6, 0.15, 0, Math.PI * 2);
        ctx.stroke();
        // IJsselmeer onder de startberm
        const ys = this.rows - 1;
        ctx.fillStyle = '#4f7fa0';
        ctx.fillRect(0, ys + 0.78, COLS, 0.22);
        ctx.strokeStyle = 'rgba(255,255,255,0.4)';
        for (let x = 0.7; x < COLS; x += 1.1) {
          ctx.beginPath();
          ctx.arc(x, ys + 0.9, 0.07, Math.PI * 1.1, Math.PI * 1.9);
          ctx.stroke();
        }
        break;
      }
      case 'grandstand': {
        // Circuit: tribune vol publiek
        ctx.fillStyle = '#6b7280';
        ctx.fillRect(1.2, y0 + 0.05, 7.6, 0.82);
        for (let r = 0; r < 4; r++) {
          for (let x = 1.35; x < 8.7; x += 0.22) {
            ctx.fillStyle = ['#e63946', '#ffd60a', '#1d4ed8', '#ffffff', '#f77f00', '#2a9d8f'][Math.floor(rnd() * 6)];
            ctx.beginPath();
            ctx.arc(x, y0 + 0.17 + r * 0.19, 0.07, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        break;
      }
      case 'noisewall': {
        // Geluidsscherm langs de snelweg
        ctx.fillStyle = '#7f8f7a';
        ctx.fillRect(0, y0, COLS, 0.22);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let x = 0; x < COLS; x += 1.2) ctx.fillRect(x, y0, 0.04, 0.22);
        ctx.fillStyle = 'rgba(255,255,255,0.2)';
        ctx.fillRect(0, y0 + 0.02, COLS, 0.03);
        break;
      }
      case 'desert': {
        // Arizona: rode tafelbergen in de verte en saguaro-cactussen
        ctx.fillStyle = '#b5583a';
        ctx.beginPath();
        ctx.moveTo(1.3, y0 + 0.42);
        ctx.lineTo(1.7, y0 + 0.12);
        ctx.lineTo(3.4, y0 + 0.12);
        ctx.lineTo(3.8, y0 + 0.42);
        ctx.moveTo(5.6, y0 + 0.42);
        ctx.lineTo(5.9, y0 + 0.2);
        ctx.lineTo(7.2, y0 + 0.2);
        ctx.lineTo(7.5, y0 + 0.42);
        ctx.fill();
        ctx.fillStyle = '#8e3f28';
        ctx.fillRect(1.6, y0 + 0.3, 2.0, 0.04);
        ctx.fillRect(5.8, y0 + 0.34, 1.5, 0.03);
        for (const x of [2.3, 4.5, 6.6, 8.4]) this.cactus2d(ctx, x, y0 + 0.9);
        break;
      }
      case 'pumpjacks': {
        // Texas: oliepompen ("jaknikkers") en een opslagtank
        for (const x of [2.0, 4.6]) this.pumpjack2d(ctx, x, y0 + 0.88);
        ctx.fillStyle = '#d7d9dc';
        ctx.fillRect(6.8, y0 + 0.3, 1.4, 0.58);
        ctx.fillStyle = '#b9bcc0';
        ctx.fillRect(6.8, y0 + 0.3, 1.4, 0.08);
        ctx.fillStyle = '#c8102e';
        ctx.fillRect(6.8, y0 + 0.52, 1.4, 0.06);
        break;
      }
      case 'hollywood': {
        // Los Angeles: heuvels met het Hollywood-bord, en palmbomen
        ctx.fillStyle = '#8a8a4a';
        ctx.beginPath();
        ctx.moveTo(1.3, y0 + 0.6);
        ctx.quadraticCurveTo(3.0, y0 - 0.1, 5.2, y0 + 0.3);
        ctx.quadraticCurveTo(7.0, y0 - 0.05, 9.3, y0 + 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.font = `900 ${Math.max(6, Math.round(0.26 * this.scale))}px system-ui, -apple-system, "Segoe UI", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('HOLLYWOOD', 5.0 * this.scale, (y0 + 0.36) * this.scale);
        ctx.restore();
        for (const x of [1.7, 8.9]) this.palm2d(ctx, x, y0 + 0.62);
        break;
      }
      case 'turbines': {
        // Windmolens
        for (const x of [2.4, 4.6, 6.8]) {
          ctx.fillStyle = '#e5e7eb';
          ctx.fillRect(x - 0.03, y0 + 0.35, 0.06, 0.58);
          ctx.save();
          ctx.translate(x, y0 + 0.35);
          for (let k = 0; k < 3; k++) {
            ctx.rotate((Math.PI * 2) / 3);
            ctx.fillRect(-0.025, -0.3, 0.05, 0.3);
          }
          ctx.restore();
        }
        break;
      }
      default:
        break;
    }
  }

  /** Koe van bovenaf (wit met zwarte vlekken). */
  cow2d(ctx, x, y) {
    ctx.fillStyle = C.shadow;
    ctx.fillRect(x - 0.24, y - 0.1, 0.56, 0.3);
    ctx.fillStyle = '#f5f5f5';
    roundRect(ctx, x - 0.3, y - 0.15, 0.56, 0.3, 0.1);
    ctx.fill();
    ctx.fillStyle = '#1b1b1b';
    ctx.fillRect(x - 0.18, y - 0.15, 0.16, 0.14);
    ctx.fillRect(x + 0.05, y, 0.12, 0.12);
    ctx.fillRect(x + 0.26, y - 0.08, 0.12, 0.16); // kop
  }

  /** Den (driehoek) met de voet op (x, y). */
  /** Saguaro-cactus van opzij, voet op (x, y). */
  cactus2d(ctx, x, y) {
    ctx.fillStyle = '#3f7d3a';
    roundRect(ctx, x - 0.07, y - 0.62, 0.14, 0.62, 0.07);
    ctx.fill();
    roundRect(ctx, x - 0.27, y - 0.45, 0.1, 0.26, 0.05);
    ctx.fill();
    ctx.fillRect(x - 0.27, y - 0.26, 0.24, 0.08);
    roundRect(ctx, x + 0.17, y - 0.52, 0.1, 0.26, 0.05);
    ctx.fill();
    ctx.fillRect(x + 0.03, y - 0.34, 0.24, 0.08);
  }

  /** Oliepomp (jaknikker) van opzij, voet op (x, y). */
  pumpjack2d(ctx, x, y) {
    ctx.fillStyle = '#4b5563';
    ctx.fillRect(x - 0.5, y - 0.06, 1.1, 0.06); // voet
    ctx.beginPath(); // bok
    ctx.moveTo(x - 0.12, y - 0.06);
    ctx.lineTo(x, y - 0.5);
    ctx.lineTo(x + 0.12, y - 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.save();
    ctx.translate(x, y - 0.5);
    ctx.rotate(-0.12);
    ctx.fillStyle = '#e0a400';
    ctx.fillRect(-0.55, -0.04, 0.95, 0.08); // balk
    ctx.fillRect(-0.62, -0.08, 0.12, 0.3); // "paardenkop"
    ctx.restore();
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(x - 0.57, y - 0.35, 0.02, 0.3); // stang naar de put
  }

  /** Palmboom van bovenaf, op (x, y). */
  palm2d(ctx, x, y) {
    ctx.fillStyle = C.shadow;
    ctx.beginPath();
    ctx.arc(x + 0.08, y + 0.08, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#3f8a3a';
    ctx.lineWidth = 0.08;
    ctx.lineCap = 'round';
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a) * 0.22, y + Math.sin(a) * 0.22 - 0.05, x + Math.cos(a) * 0.34, y + Math.sin(a) * 0.34);
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    ctx.fillStyle = '#7a5a33';
    ctx.beginPath();
    ctx.arc(x, y, 0.06, 0, Math.PI * 2);
    ctx.fill();
  }

  fir2d(ctx, x, y) {
    ctx.fillStyle = '#1f5130';
    ctx.beginPath();
    ctx.moveTo(x - 0.25, y);
    ctx.lineTo(x, y - 0.75);
    ctx.lineTo(x + 0.25, y);
    ctx.closePath();
    ctx.fill();
  }

  // --- Per frame -------------------------------------------------------------

  draw(game, dt = 1 / 60) {
    const ctx = this.ctx;
    this.time = (this.time || 0) + dt;
    this.syncBackground(game);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (game.blind) {
      // Noncha mode: volledig zwart, geen auto's, strepen of speler.
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.particles.length = 0;
      this.tap = null;
      return;
    }
    // Kort schudden direct na een aanrijding
    let sx = 0;
    let sy = 0;
    if (game.state === 'hit' && !game.paused && !this.reducedMotion) {
      const k = this.hitProgress(game) * (game.hitDuration || 1);
      if (k < 0.28) {
        const amp = 0.09 * (1 - k / 0.28) * this.scale;
        sx = (Math.random() - 0.5) * 2 * amp;
        sy = (Math.random() - 0.5) * 2 * amp;
        ctx.fillStyle = '#1b1f24';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      }
    }
    // Megasnelweg: het beeld scrolt mee (de camera zit in de verschuiving, net als het schudden)
    this.updateCamera(game, game.paused ? 0 : dt);
    sy -= Math.round(this.cam * this.scale);
    this.shake = [sx, sy];
    ctx.drawImage(this.bg, sx, sy);
    ctx.setTransform(this.scale, 0, 0, this.scale, sx, sy);

    this.drawSigns(game);
    this.drawWorks(game);
    if (game.params.weather === 'rain') this.drawRainGround(game, game.paused ? 0 : dt);
    if (game.showPlayers) this.drawItems(game);
    const top = this.cam - 1.5;
    const bottom = this.cam + this.viewRows + 0.5;
    for (const lane of game.traffic.lanes) {
      if (lane.row < top || lane.row > bottom) continue; // megasnelweg: buiten beeld
      for (const v of lane.vehicles) this.drawVehicle(v, lane);
    }
    this.drawWrecks(game);
    if (game.mode === 'noncha' && game.state === 'hit' && game.hitBy) this.drawReveal(game);
    this.drawGhosts(game);
    if (game.showPlayers) this.drawPlayers(game);
    this.drawParticles(game.paused ? 0 : dt);
    this.drawTapMarker(dt);
    this.drawWeather(game, game.paused ? 0 : dt);

    // Noncha "even kijken": in- en uitfaden naar zwart
    const dark = game.darkness;
    if (dark > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(0, 0, 0, ${Math.min(1, dark)})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  /** Tik-om-te-lopen: kort kringetje op de plek van de tik (in vakjes). */
  markTap(x, y) {
    this.tap = { x, y, t: 0 };
  }

  drawTapMarker(dt) {
    if (!this.tap) return;
    this.tap.t += dt;
    const k = this.tap.t / 0.35;
    if (k >= 1) {
      this.tap = null;
      return;
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.strokeStyle = `rgba(255, 212, 0, ${0.9 * (1 - k)})`;
    ctx.lineWidth = 0.06;
    ctx.beginPath();
    ctx.arc(this.tap.x, this.tap.y, 0.15 + 0.3 * k, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  /** Noncha: na een aanrijding het voertuig markeren dat je raakte. */
  drawReveal(game) {
    const ctx = this.ctx;
    const v = game.hitBy;
    const lane = game.traffic.lanes.find((l) => l.vehicles.includes(v));
    if (!lane) return;
    const pulse = 0.5 + 0.5 * Math.sin(game.time * 10);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 60, 60, ${0.6 + 0.4 * pulse})`;
    ctx.lineWidth = 0.08;
    roundRect(ctx, v.x - 0.1, lane.row + 0.04, v.length + 0.2, 0.92, 0.15);
    ctx.stroke();
    ctx.restore();
  }

  /** Tekst in pixels tekenen; lettergrootte in vakjes. */
  text(str, x, y, size, color, weight = 700) {
    const ctx = this.ctx;
    const s = this.scale;
    const [ox, oy] = this.shake || [0, 0];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, ox, oy);
    ctx.font = `${weight} ${Math.max(1, Math.round(size * s))}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(str, x * s, y * s);
    ctx.restore();
  }

  drawSigns(game) {
    const ctx = this.ctx;
    // Matrixbord op de middenberm met de "maximumsnelheid" van dit level.
    const t = game.theme;
    const s = this.scale;
    const [ox, oy] = this.shake || [0, 0];
    const mx = 0.15;
    for (const m of medianRows(game.layout)) {
      const my = m + 0.08;
      if (t.speedSign === 'checkered') {
        // Circuit: geblokt bord in plaats van een snelheid
        fillRound(ctx, mx, my, 0.84, 0.84, 0.08, '#111');
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, ox, oy);
        paintCheckered(ctx, (mx + 0.1) * s, (my + 0.16) * s, 0.64 * s, 0.52 * s, 5, 4);
        ctx.restore();
      } else if (t.speedSign === 'round') {
        // Gewoon verkeersbord
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, ox, oy);
        paintRoundSign(ctx, (mx + 0.42) * s, (my + 0.42) * s, 0.38 * s, game.params.speedLimit);
        ctx.restore();
      } else if (t.speedSign === 'us') {
        // Amerikaans bord "SPEED LIMIT" (mph)
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, ox, oy);
        paintUsSpeedSign(ctx, (mx + 0.12) * s, (my + 0.02) * s, 0.6 * s, 0.8 * s, game.params.speedLimit);
        ctx.restore();
      } else {
        fillRound(ctx, mx, my, 0.84, 0.84, 0.08, '#111');
        if (t.speedSign === 'unlimited') {
          // Autobahn: geen limiet (Duits bord "einde snelheidsbeperking")
          paintUnlimited(ctx, mx + 0.42, my + 0.42, 0.29, 0.045);
        } else {
          // Matrixbord boven de snelweg
          ctx.strokeStyle = '#e0262b';
          ctx.lineWidth = 0.07;
          ctx.beginPath();
          ctx.arc(mx + 0.42, my + 0.42, 0.31, 0, Math.PI * 2);
          ctx.stroke();
          const limit = String(game.params.speedLimit);
          this.text(limit, mx + 0.42, my + 0.44, limit.length > 2 ? 0.22 : 0.28, '#f5f5f5');
        }
      }
    }

    // Plaatsbord aan de overkant (stijl per land/wegtype, elk level een andere plaats).
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, ox, oy);
    paintPlaceSign(ctx, (COLS - 2.6) * s, (ROW_FINISH + 0.14) * s, 2.4 * s, 0.72 * s, t.placeSign, game.place);
    // Vlaggetje van het land ernaast
    ctx.fillStyle = '#5b6068';
    ctx.fillRect((COLS - 3.32) * s, (ROW_FINISH + 0.1) * s, 0.05 * s, 0.8 * s);
    paintFlag(ctx, (COLS - 3.27) * s, (ROW_FINISH + 0.12) * s, 0.54 * s, 0.36 * s, t.flag);
    ctx.restore();
  }

  /**
   * @param {object} [wreck] wrak na een aanrijding: { x, y, rot, phase, t } (eigen plek en draaiing)
   */
  drawVehicle(v, lane, wreck = null) {
    const ctx = this.ctx;
    const L = v.length;
    ctx.save();
    if (wreck) {
      ctx.translate(wreck.x, wreck.y);
      ctx.rotate(wreck.rot);
      if (wreck.phase === 'fade') ctx.globalAlpha = Math.max(0, 1 - wreck.t / 0.6);
    } else {
      // Van strook wisselen: vloeiend opschuiven vanaf de oude strook
      ctx.translate(v.x + L / 2, lane.row + 0.5 + laneShift(v));
    }
    if (lane.dir < 0) ctx.scale(-1, 1); // tekenen alsof hij naar rechts rijdt
    switch (v.type) {
      case 'f1':
        this.drawF1(v, L);
        break;
      case 'werkwagen':
        this.drawCar(v, L, 0.72, true);
        this.drawChevrons(L, 0.72);
        this.drawLightBar(v, L / 2 - 0.7, 0.5, true);
        break;
      case 'pijlwagen':
        this.drawArrowTruck(v, L);
        break;
      case 'blade':
        this.drawBlade(v, L);
        break;
      case 'begeleider':
        this.drawCar(v, L, 0.62, false);
        this.drawLightBar(v, -0.1, 0.44, true);
        break;
      case 'dsi':
        // Zwarte auto met blauwe lichten in de grille
        this.drawCar(v, L, 0.64, false);
        this.drawGrilleLights(v, L);
        break;
      case 'policemotor':
        this.drawMotor(v, L);
        this.drawGrilleLights(v, L * 0.6);
        break;
      case 'truck':
        this.drawTruck(v, L);
        break;
      case 'ram':
        this.drawRam(v, L);
        break;
      case 'bmw':
        this.drawBmw(v, L);
        break;
      case 'candy':
        this.drawCar(v, L, 0.74, true);
        this.drawCandyText(L, lane.dir);
        break;
      case 'van':
        this.drawCar(v, L, 0.72, true);
        break;
      case 'motor':
        this.drawMotor(v, L);
        break;
      case 'sport':
        this.drawSport(v, L);
        break;
      case 'tractor':
        this.drawTractor(v, L);
        break;
      case 'bike':
      case 'bakfiets':
        this.drawBike(v, L, v.type === 'bakfiets');
        break;
      case 'scooter':
        this.drawScooter(v, L);
        break;
      case 'fire':
        this.drawFire(v, L);
        break;
      case 'ambulance':
        this.drawCar(v, L, 0.72, true);
        this.drawChecks(L, 0.72, '#1f4fa0');
        this.drawLightBar(v, L / 2 - 0.75, 0.5);
        break;
      case 'police':
        this.drawCar(v, L, 0.62, false);
        this.drawPoliceStripes(L, 0.62);
        this.drawLightBar(v, -0.1, 0.44);
        break;
      default:
        this.drawCar(v, L, 0.62, false);
    }
    if (wreck && Math.floor((this.time || 0) * 3) % 2 === 0) {
      // Alarmlichten knipperen (oranje op de hoeken)
      ctx.fillStyle = '#ffb020';
      for (const [x, y] of [
        [L / 2 - 0.08, -0.26],
        [L / 2 - 0.08, 0.2],
        [-L / 2, -0.26],
        [-L / 2, 0.2],
      ]) {
        ctx.fillRect(x, y, 0.08, 0.06);
      }
    }
    if (!wreck && v.signal && !v.signal.silent && Math.floor((this.time || 0) * 3) % 2 === 0) {
      // Knipperlicht aan de kant waar hij naartoe gaat (voor en achter), met een gloed
      const half = v.type === 'motor' ? 0.1 : 0.27;
      const y = v.signal.side > 0 ? half - 0.05 : -half - 0.05;
      ctx.fillStyle = 'rgba(255, 176, 32, 0.35)';
      for (const x of [L / 2 - 0.16, -L / 2 - 0.06]) ctx.fillRect(x, y - 0.05, 0.22, 0.2);
      ctx.fillStyle = '#ffb020';
      for (const x of [L / 2 - 0.12, -L / 2 - 0.02]) ctx.fillRect(x, y, 0.14, 0.1);
    }
    ctx.restore();
  }

  /** Wegwerkzaamheden: gele strepen en pionnen langs de afgezette rijstrook. */
  drawWorks(game) {
    const ctx = this.ctx;
    for (const lane of game.traffic.lanes) {
      if (lane.kind !== 'work') continue;
      const y = lane.row;
      ctx.fillStyle = 'rgba(255, 194, 14, 0.18)';
      ctx.fillRect(0, y, COLS, 1);
      ctx.fillStyle = '#ffc20e';
      for (let x = 0.1; x < COLS; x += 0.7) {
        ctx.fillRect(x, y + 0.04, 0.4, 0.05);
        ctx.fillRect(x, y + 0.91, 0.4, 0.05);
      }
      for (let x = 0.5; x < COLS; x += 1) {
        for (const cy of [y + 0.14, y + 0.86]) {
          ctx.fillStyle = '#f97316';
          ctx.beginPath();
          ctx.arc(x, cy, 0.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 0.03;
          ctx.beginPath();
          ctx.arc(x, cy, 0.06, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }

  /** Spulletjes om te verzamelen (wippen een beetje). */
  drawItems(game) {
    if (!game.items || !game.items.length) return;
    const ctx = this.ctx;
    const s = this.scale;
    const [ox, oy] = this.shake || [0, 0];
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, ox, oy);
    for (const it of game.items) {
      const bob = Math.sin((this.time || 0) * 3 + it.t) * 0.04;
      paintItem(ctx, it.type, (it.col + 0.5) * s, (it.row + 0.5 + bob) * s, 0.62 * s);
    }
    ctx.restore();
  }

  /**
   * Regen boven alles: donkere lucht, druppels in drie lagen (ver = dun en traag, dichtbij = dik
   * en snel) die met de wind meewaaien, spetters waar ze neerkomen en af en toe een verre bliksem.
   */
  drawRain(dt, W, H, rows) {
    const ctx = this.ctx;
    const s = this.scale;
    const r = this.rainState(rows);
    const t = this.time || 0;
    // Windvlagen: de druppels waaien de ene keer schuiner dan de andere
    const wind = -0.22 + 0.12 * Math.sin(t * 0.6) + 0.05 * Math.sin(t * 2.3);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    // Donkere, iets blauwige lucht; bovenin wat donkerder
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, 'rgba(18, 28, 48, 0.32)');
    sky.addColorStop(1, 'rgba(30, 45, 70, 0.18)');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Spetters: een ringetje dat uitdijt en twee wegspringende druppeltjes
    ctx.lineWidth = Math.max(1, 0.018 * s);
    for (let i = r.splashes.length - 1; i >= 0; i--) {
      const p = r.splashes[i];
      p.t += dt;
      const k = p.t / 0.32;
      if (k >= 1) {
        r.splashes.splice(i, 1);
        continue;
      }
      const a = (1 - k) * 0.6;
      ctx.strokeStyle = `rgba(220, 232, 255, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(p.x * s, p.y * s, (0.04 + 0.12 * k) * s, (0.02 + 0.06 * k) * s, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = `rgba(230, 240, 255, ${a.toFixed(3)})`;
      const up = Math.sin(k * Math.PI) * 0.09;
      ctx.fillRect((p.x - 0.03 - 0.1 * k) * s, (p.y - up) * s, 0.022 * s, 0.022 * s);
      ctx.fillRect((p.x + 0.01 + 0.1 * k) * s, (p.y - up * 0.8) * s, 0.022 * s, 0.022 * s);
    }

    // Druppels per laag (één pad per laag: snel, ook op oude borden)
    for (const layer of RAIN_LAYERS) {
      ctx.strokeStyle = layer.color;
      ctx.lineWidth = Math.max(1, layer.width * s);
      ctx.beginPath();
      for (const d of r.drops) {
        if (d.layer !== layer) continue;
        d.y += layer.speed * dt;
        d.x += wind * layer.speed * dt;
        if (d.y > d.land) {
          // Neergekomen: spetter (alleen de dichtbije lagen, en niet te veel tegelijk)
          if (layer.splash && r.splashes.length < 70 && Math.random() < 0.55) r.splashes.push({ x: d.x, y: d.land, t: 0 });
          d.y = -Math.random() * 1.5;
          d.x = Math.random() * (COLS + 3) - 0.5;
          d.land = Math.random() * rows;
        }
        if (d.x < -1.5) d.x += COLS + 3;
        else if (d.x > COLS + 1.5) d.x -= COLS + 3;
        ctx.moveTo(d.x * s, d.y * s);
        ctx.lineTo((d.x - wind * layer.len) * s, (d.y - layer.len) * s);
      }
      ctx.stroke();
    }

    // Verre bliksem: af en toe een zachte dubbele flits (niet bij "minder beweging")
    if (!this.reducedMotion) {
      r.nextFlash -= dt;
      if (r.nextFlash <= 0) {
        r.flash = 0.55;
        r.nextFlash = 22 + Math.random() * 25;
      }
      if (r.flash > 0) {
        r.flash -= dt;
        const k = r.flash / 0.55;
        const a = 0.22 * k * (0.6 + 0.4 * Math.abs(Math.sin(k * 14)));
        ctx.fillStyle = `rgba(235, 240, 255, ${a.toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
      }
    }
    ctx.restore();
  }

  /** Druppels, spetters en bliksem bijhouden (aantal druppels groeit mee met het speelveld). */
  rainState(rows) {
    let r = this.rainFx;
    const want = Math.round(COLS * rows * 1.9);
    if (!r || r.drops.length !== want) {
      const drops = [];
      for (let i = 0; i < want; i++) {
        const layer = RAIN_LAYERS[i % 7 < 3 ? 0 : i % 7 < 5 ? 1 : 2];
        drops.push({ layer, x: Math.random() * (COLS + 3) - 0.5, y: Math.random() * rows, land: Math.random() * rows });
      }
      r = this.rainFx = { drops, splashes: [], flash: 0, nextFlash: 8 + Math.random() * 10 };
    }
    return r;
  }

  /**
   * Natte weg (onder het verkeer): plassen met kringen erin, en opspattend water achter
   * rijdende voertuigen.
   */
  drawRainGround(game, dt) {
    const ctx = this.ctx;
    const t = this.time || 0;
    // Plassen: per level en wegtype op een vaste, willekeurige plek op de rijbaan
    const key = `${game.level}:${game.params.theme}`;
    if (this.puddleKey !== key) {
      this.puddleKey = key;
      let seed = (game.level * 7919 + game.params.theme.length * 104729) >>> 0;
      const rnd = () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const roads = game.layout.kinds.map((k, row) => (k === 'road' ? row : -1)).filter((row) => row >= 0);
      this.puddles = [];
      for (let i = 0; i < Math.min(10, roads.length * 1.4); i++) {
        this.puddles.push({ x: 0.5 + rnd() * (COLS - 1), y: roads[Math.floor(rnd() * roads.length)] + 0.3 + rnd() * 0.4, w: 0.5 + rnd() * 0.7, h: 0.16 + rnd() * 0.14, seed: rnd() * 10 });
      }
    }
    for (const p of this.puddles) {
      ctx.fillStyle = 'rgba(20, 30, 45, 0.35)';
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, p.w / 2, p.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(190, 210, 240, 0.16)'; // weerspiegeling van de lucht
      ctx.beginPath();
      ctx.ellipse(p.x - p.w * 0.12, p.y - p.h * 0.12, p.w * 0.28, p.h * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      // Kringen in het water
      ctx.lineWidth = 0.015;
      for (let k = 0; k < 2; k++) {
        const ph = (t * 0.9 + p.seed + k * 0.5) % 1;
        ctx.strokeStyle = `rgba(220, 232, 255, ${(0.35 * (1 - ph)).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(p.x + (k ? 0.12 : -0.1) * p.w, p.y, 0.02 + ph * p.w * 0.25, 0.01 + ph * p.h * 0.35, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    // Opspattend water achter rijdende voertuigen (niet achter fietsen)
    if (!this.spray) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 32;
      const g = c.getContext('2d');
      const grad = g.createRadialGradient(32, 16, 1, 32, 16, 30);
      grad.addColorStop(0, 'rgba(235, 242, 255, 0.85)');
      grad.addColorStop(1, 'rgba(235, 242, 255, 0)');
      g.fillStyle = grad;
      g.scale(1, 0.5);
      g.fillRect(0, 0, 64, 64);
      this.spray = c;
    }
    for (const lane of game.traffic.lanes) {
      if (lane.kind !== 'road') continue;
      for (const v of lane.vehicles) {
        if (v.x + v.length < -2 || v.x > COLS + 2) continue;
        const speed = Math.abs(v.speed || 0);
        if (speed < 1) continue;
        const len = Math.min(1.8, 0.5 + speed * 0.1);
        const rear = lane.dir > 0 ? v.x : v.x + v.length;
        const cx = rear - lane.dir * len * 0.45;
        ctx.globalAlpha = Math.min(0.55, speed * 0.06) * (0.8 + 0.2 * Math.sin(t * 20 + v.x));
        ctx.drawImage(this.spray, cx - len / 2, lane.row + 0.12, len, 0.76);
      }
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Weer: regen (strepen en donkerder), mist (je ziet alleen vlak om je heen) of nacht
   * (donker, met koplampen en een lichtkring om je poppetje).
   */
  drawWeather(game, dt) {
    const w = game.params.weather;
    if (!w || w === 'clear') return;
    const ctx = this.ctx;
    const s = this.scale;
    const W = this.canvas.width;
    const H = this.canvas.height;
    const rows = this.viewRows; // regen valt over het beeld (op een megasnelweg scrolt dat mee)
    if (w === 'rain') {
      this.drawRain(dt, W, H, rows);
      return;
    }
    // Mist en nacht: een "lichtkaart" over het veld, met gaten waar je wél iets ziet
    if (!this.fx) this.fx = document.createElement('canvas');
    if (this.fx.width !== W || this.fx.height !== H) {
      this.fx.width = W;
      this.fx.height = H;
    }
    const f = this.fx.getContext('2d');
    f.setTransform(1, 0, 0, 1, 0, 0);
    f.globalCompositeOperation = 'source-over';
    f.clearRect(0, 0, W, H);
    // Digibord bij een online race: minder dicht, en licht rond elke speler (anders zie je niemand)
    const thin = game.spectator;
    f.fillStyle = w === 'fog' ? `rgba(222, 228, 234, ${thin ? 0.5 : 0.84})` : `rgba(4, 8, 22, ${thin ? 0.55 : 0.86})`;
    f.fillRect(0, 0, W, H);
    f.globalCompositeOperation = 'destination-out';
    const [ox, oy] = this.shake || [0, 0];
    f.setTransform(1, 0, 0, 1, ox, oy); // gaten op het veld (megasnelweg: met de camera mee)
    const hole = (x, y, r0, r1, a = 1) => {
      const g = f.createRadialGradient(x * s, y * s, r0 * s, x * s, y * s, r1 * s);
      g.addColorStop(0, `rgba(0,0,0,${a})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      f.fillStyle = g;
      f.beginPath();
      f.arc(x * s, y * s, r1 * s, 0, Math.PI * 2);
      f.fill();
    };
    if (game.showPlayers) {
      for (const p of game.players) hole(p.col + 0.5, p.row + 0.5, w === 'fog' ? 1.6 : 0.9, w === 'fog' ? 4.0 : 2.4);
    }
    if (thin && w === 'night') for (const g of game.ghosts) hole(g.x + 0.5, g.y + 0.5, 0.5, 1.6);
    if (w === 'night') {
      // Koplampen schijnen vooruit, en het voertuig zelf is vaag te zien
      for (const lane of game.traffic.lanes) {
        for (const v of lane.vehicles) {
          if (v.x + v.length < -2 || v.x > COLS + 2) continue;
          const front = lane.dir > 0 ? v.x + v.length : v.x;
          hole(front + lane.dir * 0.9, lane.row + 0.5, 0.1, 1.2, 0.9);
          hole(v.x + v.length / 2, lane.row + 0.5, 0, Math.max(0.6, v.length / 2), 0.55);
        }
      }
      for (const m of medianRows(game.layout)) hole(0.57, m + 0.5, 0, 0.7, 0.8); // verlichte borden
    }
    f.globalCompositeOperation = 'source-over';
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.fx, 0, 0);
    ctx.restore();
  }

  /** Raceauto van boven: smalle neus, voor- en achtervleugel, brede banden, helm. */
  drawF1(v, L) {
    const ctx = this.ctx;
    const x0 = -L / 2;
    ctx.fillStyle = C.shadow;
    ctx.fillRect(x0 + 0.06, -0.3, L, 0.64);
    ctx.fillStyle = '#16181b';
    for (const [x, w] of [
      [L / 2 - 0.5, 0.26],
      [x0 + 0.12, 0.32],
    ]) {
      ctx.fillRect(x, -0.38, w, 0.16);
      ctx.fillRect(x, 0.22, w, 0.16);
    }
    fillRound(ctx, x0 + 0.2, -0.16, L - 0.45, 0.32, 0.12, v.color); // romp
    fillRound(ctx, L / 2 - 0.5, -0.07, 0.5, 0.14, 0.06, v.color); // neus
    ctx.fillStyle = '#1b1d21';
    ctx.fillRect(L / 2 - 0.12, -0.34, 0.1, 0.68); // voorvleugel
    ctx.fillRect(x0, -0.3, 0.14, 0.6); // achtervleugel
    ctx.fillStyle = '#ffd60a';
    ctx.beginPath();
    ctx.arc(-0.02, 0, 0.09, 0, Math.PI * 2); // helm
    ctx.fill();
  }

  /** Rood-witte schuine strepen achterop (werkwagen). */
  drawChevrons(L, h) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(-L / 2, -h / 2, 0.35, h);
    ctx.clip();
    for (let i = -4; i < 6; i++) {
      ctx.fillStyle = i % 2 ? '#ffffff' : '#d62828';
      ctx.beginPath();
      ctx.moveTo(-L / 2, -h / 2 + i * 0.16);
      ctx.lineTo(-L / 2 + 0.35, -h / 2 + i * 0.16 + 0.2);
      ctx.lineTo(-L / 2 + 0.35, -h / 2 + i * 0.16 + 0.36);
      ctx.lineTo(-L / 2, -h / 2 + i * 0.16 + 0.16);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  /** Pijlwagen: geel, met een groot zwart bord met een knipperende pijl. */
  drawArrowTruck(v, L) {
    const ctx = this.ctx;
    this.drawCar(v, L, 0.72, true);
    fillRound(ctx, -L / 2 + 0.05, -0.34, 0.9, 0.68, 0.06, '#111111');
    if (Math.floor((this.time || 0) * 2.5) % 2 === 0) {
      // Pijl schuin naar de vrije rijstrook
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.moveTo(-L / 2 + 0.2, 0.2);
      ctx.lineTo(-L / 2 + 0.75, -0.2);
      ctx.moveTo(-L / 2 + 0.5, -0.22);
      ctx.lineTo(-L / 2 + 0.75, -0.2);
      ctx.lineTo(-L / 2 + 0.72, 0.04);
      ctx.stroke();
    }
  }

  /** Exceptioneel transport: cabine met een heel lange witte windmolenwiek. */
  drawBlade(v, L) {
    const ctx = this.ctx;
    const x0 = -L / 2;
    ctx.fillStyle = C.shadow;
    ctx.fillRect(x0 + 0.1, -0.3, L, 0.66);
    ctx.fillStyle = '#3b3f46';
    ctx.fillRect(x0 + 0.3, -0.2, L - 1.2, 0.4); // lange dieplader
    fillRound(ctx, L / 2 - 0.9, -0.36, 0.9, 0.72, 0.1, '#1d4ed8'); // cabine
    fillRound(ctx, L / 2 - 0.3, -0.26, 0.18, 0.52, 0.05, C.glass);
    // De wiek: breed bij de voet, smal bij de punt
    ctx.fillStyle = '#f1f3f5';
    ctx.strokeStyle = '#c6cbd2';
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(L / 2 - 1.0, -0.3);
    ctx.lineTo(L / 2 - 1.0, 0.3);
    ctx.quadraticCurveTo(x0 + 4, 0.34, x0, 0.06);
    ctx.lineTo(x0, -0.02);
    ctx.quadraticCurveTo(x0 + 4, -0.2, L / 2 - 1.0, -0.3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#d62828';
    ctx.fillRect(x0, -0.04, 0.25, 0.12); // rode vlag aan de punt
  }

  /** Wrakken na een aanrijding (gedraaid, met alarmlichten). */
  drawWrecks(game) {
    for (const w of game.traffic.wrecks) this.drawVehicle(w.v, { dir: w.dir }, w);
  }

  /** Blauwe flitslichten voorin (DSI, politiemotor). */
  drawGrilleLights(v, L) {
    const ctx = this.ctx;
    const phase = Math.floor((this.time || 0) * 9 + v.x * 0.5) % 2;
    for (const [side, on] of [
      [-1, phase === 0],
      [1, phase === 1],
    ]) {
      const x = L / 2 - 0.06;
      const y = side * 0.16;
      if (on) {
        ctx.fillStyle = 'rgba(96, 165, 250, 0.5)';
        ctx.beginPath();
        ctx.arc(x, y, 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = on ? '#dbeafe' : '#1e3a8a';
      ctx.fillRect(x - 0.04, y - 0.05, 0.08, 0.1);
    }
  }

  /** Sportwagen (Autobahn): laag, breed, met strepen en een spoiler. */
  drawSport(v, L) {
    const ctx = this.ctx;
    const h = 0.6;
    const x0 = -L / 2;
    const y0 = -h / 2;
    fillRound(ctx, x0 + 0.05, y0 + 0.07, L, h, 0.22, C.shadow);
    fillRound(ctx, x0, y0, L, h, 0.22, v.color);
    const light = v.color === '#e5e7eb' || v.color === '#facc15' || v.color === '#84cc16';
    ctx.fillStyle = light ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.8)';
    ctx.fillRect(x0 + 0.08, -0.08, L - 0.16, 0.05);
    ctx.fillRect(x0 + 0.08, 0.03, L - 0.16, 0.05);
    fillRound(ctx, -0.05, y0 + 0.1, 0.32, h - 0.2, 0.08, C.glass); // lage voorruit
    fillRound(ctx, x0 + 0.38, y0 + 0.1, 0.34, h - 0.2, 0.06, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = '#1b1d21';
    ctx.fillRect(x0 + 0.02, y0 + 0.04, 0.09, h - 0.08); // spoiler
    ctx.fillStyle = C.headlight;
    ctx.fillRect(L / 2 - 0.06, y0 + 0.06, 0.06, 0.1);
    ctx.fillRect(L / 2 - 0.06, -y0 - 0.16, 0.06, 0.1);
    ctx.fillStyle = C.taillight;
    ctx.fillRect(x0, y0 + 0.08, 0.04, 0.1);
    ctx.fillRect(x0, -y0 - 0.18, 0.04, 0.1);
  }

  /** Trekker: motorkap voor, cabine achter, grote achterwielen. */
  drawTractor(v, L) {
    const ctx = this.ctx;
    const x0 = -L / 2;
    fillRound(ctx, x0 + 0.06, -0.3, L, 0.66, 0.1, C.shadow);
    ctx.fillStyle = '#16181b';
    ctx.fillRect(x0 + 0.05, -0.38, 0.55, 0.16); // grote achterwielen
    ctx.fillRect(x0 + 0.05, 0.22, 0.55, 0.16);
    ctx.fillRect(L / 2 - 0.42, -0.3, 0.3, 0.1); // kleine voorwielen
    ctx.fillRect(L / 2 - 0.42, 0.2, 0.3, 0.1);
    fillRound(ctx, x0 + 0.62, -0.17, L - 0.66, 0.34, 0.06, v.color); // motorkap
    fillRound(ctx, x0, -0.24, 0.66, 0.48, 0.06, v.color); // cabine
    fillRound(ctx, x0 + 0.08, -0.18, 0.5, 0.36, 0.04, 'rgba(20,20,20,0.55)'); // dak/ruit
    ctx.fillStyle = '#2b2b2b';
    ctx.fillRect(x0 + 0.85, -0.1, 0.07, 0.07); // uitlaat
  }

  /** Fiets (en bakfiets) van bovenaf, met fietser. */
  drawBike(v, L, bakfiets) {
    const ctx = this.ctx;
    const x0 = -L / 2;
    ctx.fillStyle = C.shadow;
    ctx.fillRect(x0 + 0.04, -0.06, L, 0.16);
    if (bakfiets) {
      // Houten bak voorop, met een kind erin
      fillRound(ctx, L / 2 - 0.42, -0.2, 0.4, 0.4, 0.05, '#8b5a2b');
      ctx.fillStyle = '#f1c27d';
      ctx.beginPath();
      ctx.arc(L / 2 - 0.2, 0, 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#2b2d33';
    ctx.fillRect(x0, -0.025, L - (bakfiets ? 0.4 : 0), 0.05); // frame en wielen
    ctx.fillRect(x0 + (bakfiets ? 0.32 : L - 0.2), -0.16, 0.04, 0.32); // stuur
    // Fietser: schouders en hoofd
    fillRound(ctx, x0 + 0.08, -0.17, 0.24, 0.34, 0.1, v.color);
    ctx.fillStyle = '#4a2c17';
    ctx.beginPath();
    ctx.arc(x0 + 0.22, 0, 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Snorfiets (scooter) met helm. */
  drawScooter(v, L) {
    const ctx = this.ctx;
    fillRound(ctx, -L / 2 + 0.04, -0.08, L, 0.2, 0.08, C.shadow);
    fillRound(ctx, -L / 2, -0.11, L, 0.22, 0.09, v.color);
    ctx.fillStyle = '#2b2d33';
    ctx.fillRect(L / 2 - 0.12, -0.16, 0.04, 0.32);
    fillRound(ctx, -0.18, -0.15, 0.24, 0.3, 0.1, '#30343b');
    ctx.fillStyle = '#e5e7eb';
    ctx.beginPath();
    ctx.arc(-0.04, 0, 0.09, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Brandweerauto: rood, met ladder op het dak en zwaailichten. */
  drawFire(v, L) {
    const ctx = this.ctx;
    const h = 0.8;
    const x0 = -L / 2;
    const y0 = -h / 2;
    fillRound(ctx, x0 + 0.06, y0 + 0.08, L, h, 0.1, C.shadow);
    fillRound(ctx, x0, y0, L, h, 0.1, v.color);
    // Ladder
    ctx.fillStyle = '#d4d8de';
    ctx.fillRect(x0 + 0.1, -0.17, L - 0.95, 0.05);
    ctx.fillRect(x0 + 0.1, 0.12, L - 0.95, 0.05);
    for (let x = x0 + 0.15; x < L / 2 - 0.85; x += 0.18) ctx.fillRect(x, -0.17, 0.03, 0.34);
    // Witte streep en cabine
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(x0, y0 + 0.02, L, 0.05);
    ctx.fillRect(x0, -y0 - 0.07, L, 0.05);
    fillRound(ctx, L / 2 - 0.3, y0 + 0.1, 0.18, h - 0.2, 0.05, C.glass);
    ctx.fillStyle = C.headlight;
    ctx.fillRect(L / 2 - 0.05, y0 + 0.08, 0.05, 0.12);
    ctx.fillRect(L / 2 - 0.05, -y0 - 0.2, 0.05, 0.12);
    this.drawLightBar(v, L / 2 - 0.55, 0.6);
  }

  /** Ambulance: blokjespatroon langs de randen. */
  drawChecks(L, h, color) {
    const ctx = this.ctx;
    const y0 = -h / 2;
    ctx.fillStyle = color;
    for (let i = 0, x = -L / 2 + 0.08; x < L / 2 - 0.5; x += 0.16, i++) {
      if (i % 2) continue;
      ctx.fillRect(x, y0 + 0.01, 0.16, 0.07);
      ctx.fillRect(x, -y0 - 0.08, 0.16, 0.07);
    }
  }

  /** Politie: blauwe en oranje strepen schuin over de motorkap. */
  drawPoliceStripes(L, h) {
    const ctx = this.ctx;
    const y0 = -h / 2;
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(-L / 2 + 0.05, y0 + 0.02, L - 0.1, 0.06);
    ctx.fillRect(-L / 2 + 0.05, -y0 - 0.08, L - 0.1, 0.06);
    ctx.fillStyle = '#f97316';
    ctx.fillRect(-L / 2 + 0.05, y0 + 0.08, L - 0.1, 0.03);
    ctx.fillRect(-L / 2 + 0.05, -y0 - 0.11, L - 0.1, 0.03);
  }

  /** Zwaailichten op het dak, om en om knipperend: blauw (hulpdiensten) of oranje (werk/transport). */
  drawLightBar(v, x, w, amber = false) {
    const ctx = this.ctx;
    const phase = Math.floor((this.time || 0) * 7 + v.x * 0.37) % 2;
    ctx.fillStyle = '#1b1d21';
    ctx.fillRect(x - 0.07, -w / 2, 0.14, w);
    for (const [side, on] of [
      [-1, phase === 0],
      [1, phase === 1],
    ]) {
      const y = (side * w) / 4;
      if (on) {
        ctx.fillStyle = amber ? 'rgba(255, 170, 30, 0.45)' : 'rgba(96, 165, 250, 0.45)';
        ctx.beginPath();
        ctx.arc(x, y, 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
      if (amber) ctx.fillStyle = on ? '#ffe08a' : '#9a5b00';
      else ctx.fillStyle = on ? '#bfdbfe' : '#1e3a8a';
      ctx.fillRect(x - 0.06, y - w / 4 + 0.02, 0.12, w / 2 - 0.04);
    }
  }

  drawCar(v, L, h, isVan) {
    const ctx = this.ctx;
    const x0 = -L / 2;
    const y0 = -h / 2;
    fillRound(ctx, x0 + 0.05, y0 + 0.07, L, h, 0.15, C.shadow);
    fillRound(ctx, x0, y0, L, h, 0.15, v.color);
    // Voorruit, dak en achterruit.
    const wsX = isVan ? L / 2 - 0.42 : L / 2 - 0.55;
    fillRound(ctx, wsX, y0 + 0.08, 0.2, h - 0.16, 0.05, C.glass);
    if (isVan) {
      fillRound(ctx, x0 + 0.1, y0 + 0.08, wsX - x0 - 0.16, h - 0.16, 0.06, 'rgba(255,255,255,0.18)');
    } else {
      fillRound(ctx, x0 + 0.38, y0 + 0.09, wsX - x0 - 0.42, h - 0.18, 0.06, 'rgba(0,0,0,0.16)');
      fillRound(ctx, x0 + 0.16, y0 + 0.1, 0.14, h - 0.2, 0.04, C.glassRear);
    }
    ctx.fillStyle = C.headlight;
    ctx.fillRect(L / 2 - 0.06, y0 + 0.06, 0.06, 0.12);
    ctx.fillRect(L / 2 - 0.06, -y0 - 0.18, 0.06, 0.12);
    ctx.fillStyle = C.taillight;
    ctx.fillRect(x0, y0 + 0.06, 0.05, 0.11);
    ctx.fillRect(x0, -y0 - 0.17, 0.05, 0.11);
  }

  /**
   * BMW-rijder: lage sedan met lichtblauw-donkerblauw-rode racestrepen over de hele lengte,
   * een grote niergrille en felle ringvormige koplampen ("angel eyes").
   */
  drawBmw(v, L) {
    const ctx = this.ctx;
    const h = 0.64;
    this.drawCar(v, L, h, false);
    const wsX = L / 2 - 0.55; // voorruit (zie drawCar)
    const stripes = ['#38bdf8', '#1d4ed8', '#e11d48'];
    for (let k = 0; k < 3; k++) {
      ctx.fillStyle = stripes[k];
      const y = -0.135 + k * 0.09;
      ctx.fillRect(-L / 2 + 0.32, y, wsX + L / 2 - 0.32, 0.07); // dak en kofferbak
      ctx.fillRect(wsX + 0.2, y, L / 2 - 0.1 - wsX - 0.2, 0.07); // motorkap
    }
    // Niergrille: twee grote verchroomde nieren met zwart gaas
    for (const y of [-0.2, 0.02]) {
      fillRound(ctx, L / 2 - 0.1, y, 0.1, 0.18, 0.04, '#d6dbe2');
      fillRound(ctx, L / 2 - 0.085, y + 0.025, 0.07, 0.13, 0.03, '#111418');
    }
    // Angel eyes: witblauwe ringen in de hoeken
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 0.035;
    for (const y of [-h / 2 + 0.11, h / 2 - 0.11]) {
      ctx.beginPath();
      ctx.arc(L / 2 - 0.09, y, 0.055, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /** FREE CANDY op het dak van het witte busje (altijd leesbaar, ook als hij naar links rijdt). */
  drawCandyText(L, dir) {
    const ctx = this.ctx;
    ctx.save();
    if (dir < 0) ctx.scale(-1, 1); // tekst niet gespiegeld
    ctx.scale(0.01, 0.01); // tekst op 100× schaal (piepkleine lettergroottes gaan mis)
    ctx.fillStyle = '#e11d48';
    ctx.font = '900 21px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FREE CANDY', dir < 0 ? 12 : -12, 1);
    ctx.restore();
  }

  /** Dodge RAM-rijder: brede pick-up met laadbak, chromen grille en een pushbar; rookt bij vol gas. */
  drawRam(v, L) {
    const ctx = this.ctx;
    const h = 0.82;
    const x0 = -L / 2;
    const y0 = -h / 2;
    if (v.enemy && v.enemy.boost > 0) {
      // Vol gas: zwarte rookwolken uit de uitlaat
      const t = this.time || 0;
      for (let i = 0; i < 4; i++) {
        const k = (t * 3 + i / 4) % 1;
        ctx.fillStyle = `rgba(40, 40, 44, ${0.55 * (1 - k)})`;
        ctx.beginPath();
        ctx.arc(x0 - 0.15 - k * 0.9, 0.22 + (i % 2 ? 0.08 : -0.05) * k, 0.12 + k * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    fillRound(ctx, x0 + 0.06, y0 + 0.08, L, h, 0.12, C.shadow);
    fillRound(ctx, x0, y0, L, h, 0.12, v.color);
    // Laadbak (achter), donker van binnen
    fillRound(ctx, x0 + 0.08, y0 + 0.1, 0.8, h - 0.2, 0.05, 'rgba(0,0,0,0.45)');
    // Cabine: achterruit, dak, voorruit
    fillRound(ctx, x0 + 0.95, y0 + 0.08, 0.12, h - 0.16, 0.04, C.glassRear);
    fillRound(ctx, x0 + 1.1, y0 + 0.1, 0.42, h - 0.2, 0.06, 'rgba(255,255,255,0.12)');
    fillRound(ctx, x0 + 1.54, y0 + 0.08, 0.18, h - 0.16, 0.05, C.glass);
    // Motorkap met bobbel
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(x0 + 1.78, -0.12, L - 1.9, 0.24);
    // Chromen grille en zwarte pushbar
    ctx.fillStyle = '#c9ced6';
    ctx.fillRect(L / 2 - 0.08, y0 + 0.14, 0.08, h - 0.28);
    ctx.fillStyle = '#25282d';
    ctx.fillRect(L / 2, y0 + 0.1, 0.07, h - 0.2);
    ctx.fillStyle = C.headlight;
    ctx.fillRect(L / 2 - 0.07, y0 + 0.05, 0.07, 0.13);
    ctx.fillRect(L / 2 - 0.07, -y0 - 0.18, 0.07, 0.13);
    ctx.fillStyle = C.taillight;
    ctx.fillRect(x0, y0 + 0.05, 0.05, 0.13);
    ctx.fillRect(x0, -y0 - 0.18, 0.05, 0.13);
  }

  drawTruck(v, L) {
    const ctx = this.ctx;
    const h = 0.8;
    const x0 = -L / 2;
    const y0 = -h / 2;
    const cab = 0.8;
    fillRound(ctx, x0 + 0.06, y0 + 0.08, L, h, 0.08, C.shadow);
    // Oplegger
    fillRound(ctx, x0, y0, L - cab - 0.06, h, 0.06, '#e6e8eb');
    ctx.fillStyle = v.color;
    ctx.fillRect(x0 + 0.1, -0.05, L - cab - 0.26, 0.1);
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    for (let x = x0 + 0.5; x < L / 2 - cab - 0.2; x += 0.5) ctx.fillRect(x, y0 + 0.04, 0.03, h - 0.08);
    // Cabine
    fillRound(ctx, L / 2 - cab, y0 + 0.04, cab, h - 0.08, 0.12, v.color);
    fillRound(ctx, L / 2 - 0.3, y0 + 0.1, 0.18, h - 0.2, 0.05, C.glass);
    ctx.fillStyle = C.headlight;
    ctx.fillRect(L / 2 - 0.05, y0 + 0.08, 0.05, 0.12);
    ctx.fillRect(L / 2 - 0.05, -y0 - 0.2, 0.05, 0.12);
    ctx.fillStyle = C.taillight;
    ctx.fillRect(x0, y0 + 0.05, 0.05, 0.1);
    ctx.fillRect(x0, -y0 - 0.15, 0.05, 0.1);
  }

  drawMotor(v, L) {
    const ctx = this.ctx;
    fillRound(ctx, -L / 2 + 0.04, -0.09, L, 0.22, 0.1, C.shadow);
    fillRound(ctx, -L / 2, -0.11, L, 0.22, 0.1, '#2a2d33');
    ctx.fillStyle = C.headlight;
    ctx.fillRect(L / 2 - 0.05, -0.04, 0.05, 0.08);
    // Berijder met helm
    fillRound(ctx, -0.22, -0.2, 0.3, 0.4, 0.12, '#30343b');
    ctx.fillStyle = v.color;
    ctx.beginPath();
    ctx.arc(-0.02, 0, 0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(0.04, -0.07, 0.06, 0.14);
  }

  /** Aanrijding van deze speler: { k: 0..1, style, dir } of null. */
  hitInfo(game, p) {
    if (game.mode === 'duel') {
      if (!(p.hitTimer > 0)) return null;
      return { k: Math.min(1, Math.max(0, 1 - p.hitTimer / p.hitDuration)), style: p.hitStyle, dir: p.hitDir };
    }
    if (game.state !== 'hit') return null;
    return { k: this.hitProgress(game), style: game.hitStyle, dir: game.hitDir };
  }

  drawPlayers(game) {
    game.players.forEach((p, i) => this.drawPlayer(game, p, game.mode === 'duel' ? i : -1));
  }

  /**
   * Online race: de andere spelers. Voor een speler doorzichtig (je eigen poppetje valt op),
   * op het hostscherm (spectator) gewoon zichtbaar. Met naamkaartje boven het hoofd.
   */
  drawGhosts(game) {
    const list = game.ghosts;
    if (!list || !list.length || game.state === 'ready') return;
    const ctx = this.ctx;
    const alpha = game.spectator ? 1 : 0.42;
    for (const g of list) {
      ctx.save();
      ctx.globalAlpha = g.hit ? alpha * 0.6 : alpha;
      ctx.translate(g.x + 0.5, g.y + 0.5);
      drawCharacter(ctx, g.look, { hit: !!g.hit, flat: g.hit ? 1 : 0, shadow: game.spectator });
      ctx.restore();
    }
    // Namen in pixels tekenen (scherp, en geen piepkleine lettergroottes)
    const s = this.scale;
    const [sx, sy] = this.shake || [0, 0];
    const px = Math.max(10, s * 0.24);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.font = `700 ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const g of list) {
      const x = (g.x + 0.5) * s + sx;
      const y = (g.y + 0.5) * s + sy - s * 0.62;
      const w = ctx.measureText(g.name).width + px * 0.9;
      ctx.globalAlpha = game.spectator ? 0.92 : 0.7;
      fillRound(ctx, x - w / 2, y - px * 0.75, w, px * 1.5, px * 0.5, g.color || 'rgba(20, 24, 30, 0.85)');
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(g.name, x, y + 1);
    }
    ctx.restore();
  }

  /** @param {number} badge -1 = geen; 0/1 = bolletje "1"/"2" boven het hoofd (samen spelen) */
  drawPlayer(game, p, badge = -1) {
    const ctx = this.ctx;
    const look = p.look;
    const t = easeOut(p.moveT);
    let x = lerp(p.fromCol, p.col, t) + 0.5;
    let y = lerp(p.fromRow, p.row, t) + 0.5;
    const hop = Math.sin(p.moveT * Math.PI) * 0.12;
    const hit = this.hitInfo(game, p);

    // Knipperen na het (her)verschijnen
    if (!hit && p.flash > 0 && Math.floor(p.flash * 12) % 2 === 1) return;
    if (hit && hit.style === 'taken') return; // meegenomen door het busje: weg
    // Special: spook (doorzichtig) en schild (bel om je heen)
    const mine = p === game.player && game.specialsAllowed && !hit;
    const ghost = mine && game.untouchable;

    ctx.save();
    ctx.translate(x, y);
    if (ghost) ctx.globalAlpha = 0.4 + 0.15 * Math.sin((this.time || 0) * 10);
    if (hit) {
      const k = hit.k;
      if (hit.style === 'spin' && !this.reducedMotion) {
        // Wegtollen in de rijrichting van het voertuig, met een boogje omhoog.
        const dx = hit.dir * easeOut(Math.min(1, k * 1.6)) * 1.3;
        const dy = -Math.sin(Math.min(1, k * 1.6) * Math.PI) * 0.6;
        ctx.translate(dx, dy);
        x += dx;
        y += dy;
        ctx.rotate(hit.dir * Math.min(1, k * 1.6) * Math.PI * 3);
        const s = 1 - 0.3 * Math.min(1, k * 1.6);
        ctx.scale(s, s);
        drawCharacter(ctx, look, { hit: true, flat: 0, face: p.face, shadow: false });
      } else {
        // Plat als een pannenkoek, met een klein veertje na.
        const squash = this.reducedMotion ? 1 : Math.min(1, k * 8) * (1 + 0.12 * Math.sin(k * 30) * (1 - k));
        drawCharacter(ctx, look, { hit: true, flat: Math.min(1.05, squash), face: p.face });
      }
    } else if (hop > 0) {
      // Schaduw blijft op de grond terwijl het poppetje springt.
      ctx.fillStyle = C.shadow;
      ctx.beginPath();
      ctx.ellipse(0, 0.38, 0.24, 0.07, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.translate(0, -hop);
      drawCharacter(ctx, look, { shadow: false, face: p.face });
    } else {
      drawCharacter(ctx, look, { face: p.face });
    }
    ctx.restore();

    if (mine && game.shield > 0 && (game.shield > 2 || Math.floor(game.shield * 6) % 2 === 0)) {
      ctx.save();
      ctx.fillStyle = 'rgba(120, 200, 255, 0.16)';
      ctx.strokeStyle = 'rgba(160, 220, 255, 0.9)';
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.arc(x, y - hop - 0.08, 0.5 + 0.02 * Math.sin((this.time || 0) * 5), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    if (badge >= 0 && !hit) this.drawBadge(x, y - hop, badge);
    if (hit) this.drawHitEffect(x, y, game, hit.k);
  }

  /** Samen spelen: gekleurd bolletje met 1 of 2 boven het hoofd. */
  drawBadge(x, y, i) {
    const ctx = this.ctx;
    const by = y - 0.62;
    ctx.save();
    ctx.fillStyle = PLAYER_COLORS[i];
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.04;
    ctx.beginPath();
    ctx.arc(x, by, 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    this.text(String(i + 1), x, by + 0.01, 0.2, '#ffffff', 900);
  }

  /** 0 = moment van de aanrijding … 1 = einde van de aanrijdingspauze. */
  hitProgress(game) {
    return Math.min(1, Math.max(0, 1 - game.timer / (game.hitDuration || 1)));
  }

  drawHitEffect(x, y, game, k) {
    // Sterretjes die rondtollen
    for (let i = 0; i < 5; i++) {
      const a = game.time * 5 + (i * Math.PI * 2) / 5;
      const sx = x + Math.cos(a) * 0.42;
      const sy = y - 0.15 + Math.sin(a) * 0.14;
      this.text('★', sx, sy, 0.24, i % 2 ? '#ffffff' : '#ffd400');
    }
    // "AU!" springt in beeld (met overshoot) en zweeft omhoog
    const pop = this.reducedMotion ? 1 : Math.min(1, k * 6);
    const size = 0.46 * (pop < 1 ? pop * 1.25 : 1 + 0.25 * Math.max(0, 1 - (k - 1 / 6) * 8));
    const ay = y - 0.62 - k * 0.25;
    this.text('AU!', x + 0.03, ay + 0.03, size, '#000000', 900);
    this.text('AU!', x, ay, size, '#ffd400', 900);
  }
  // --- Confetti bij de overkant ---------------------------------------------------------

  confetti(x, y) {
    if (this.reducedMotion) return;
    const colors = ['#ffd400', '#e63946', '#4cc9f0', '#2a9d8f', '#f77f00', '#ffffff', '#7b2cbf'];
    for (let i = 0; i < 46; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const v = 3 + Math.random() * 4;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 12,
        life: 1.1 + Math.random() * 0.5,
        color: colors[i % colors.length],
      });
    }
  }

  drawParticles(dt) {
    if (!this.particles.length) return;
    const ctx = this.ctx;
    for (const p of this.particles) {
      p.vy += 9 * dt; // zwaartekracht
      p.vx *= 1 - 1.5 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      p.life -= dt;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.fillStyle = p.color;
      ctx.fillRect(-0.06, -0.03, 0.12, 0.06);
      ctx.restore();
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }
}
