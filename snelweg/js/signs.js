// Verkeersborden tekenen op een 2D-canvas, in pixels. Gedeeld door de 2D- en 3D-weergave
// (in 3D worden ze een textuur).

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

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

/** Tekst zo groot mogelijk (tot maxPx) binnen maxW, gecentreerd op (cx, cy). */
function fitText(ctx, str, cx, cy, maxW, maxPx, color, weight = 700) {
  let px = maxPx;
  ctx.font = `${weight} ${px}px ${FONT}`;
  const w = ctx.measureText(str).width;
  if (w > maxW) {
    px = Math.max(6, Math.floor((px * maxW) / w));
    ctx.font = `${weight} ${px}px ${FONT}`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(str, cx, cy + px * 0.04);
}

/**
 * Vlaggen: banen van boven naar onder ('h') of van links naar rechts ('v').
 * Zwitserland is apart (rood met wit kruis).
 */
export const FLAGS = {
  nl: { dir: 'h', colors: ['#ae1c28', '#ffffff', '#21468b'] },
  be: { dir: 'v', colors: ['#111111', '#fdda24', '#ef3340'] },
  fr: { dir: 'v', colors: ['#0055a4', '#ffffff', '#ef4135'] },
  de: { dir: 'h', colors: ['#111111', '#dd0000', '#ffce00'] },
  ch: { dir: 'cross', colors: ['#da291c', '#ffffff'] },
  checkered: { dir: 'checker', colors: ['#111111', '#ffffff'] }, // geblokte vlag (circuit)
  us: { dir: 'us', colors: ['#b22234', '#ffffff', '#3c3b6e'] }, // strepen en een blauw vlak met sterren
};

/** Geblokt patroon (finishvlag) in de rechthoek (x, y, w, h). */
export function paintCheckered(ctx, x, y, w, h, cols = 6, rows = 4) {
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 ? '#ffffff' : '#111111';
      // 2% overlap tegen naden (werkt in pixels en in vakjes)
      ctx.fillRect(x + (c * w) / cols, y + (r * h) / rows, (w / cols) * 1.02, (h / rows) * 1.02);
    }
  }
}

/**
 * Spulletje om te verzamelen, gecentreerd op (cx, cy) met grootte s (pixels).
 * tulp, klomp, stroopwafel, friet, croissant, kaas, brezel, trofee.
 */
export function paintItem(ctx, type, cx, cy, s) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Witte gloed eromheen, zodat je het op de weg ziet
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.arc(0, 0, 0.5, 0, Math.PI * 2);
  ctx.fill();
  switch (type) {
    case 'tulp':
      ctx.strokeStyle = '#2f7d32';
      ctx.lineWidth = 0.07;
      ctx.beginPath();
      ctx.moveTo(0, 0.42);
      ctx.lineTo(0, -0.02);
      ctx.stroke();
      ctx.fillStyle = '#3f9a3f';
      ctx.beginPath();
      ctx.ellipse(-0.12, 0.22, 0.1, 0.05, -0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e63946';
      ctx.beginPath();
      ctx.moveTo(-0.2, -0.32);
      ctx.lineTo(-0.1, -0.18);
      ctx.lineTo(0, -0.36);
      ctx.lineTo(0.1, -0.18);
      ctx.lineTo(0.2, -0.32);
      ctx.quadraticCurveTo(0.22, 0.02, 0, 0.04);
      ctx.quadraticCurveTo(-0.22, 0.02, -0.2, -0.32);
      ctx.fill();
      break;
    case 'klomp':
      ctx.fillStyle = '#f2c14e';
      ctx.strokeStyle = '#a07a1c';
      ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.moveTo(-0.38, 0.18);
      ctx.lineTo(-0.38, -0.12);
      ctx.quadraticCurveTo(-0.3, -0.22, -0.1, -0.16);
      ctx.lineTo(0.3, -0.06);
      ctx.quadraticCurveTo(0.44, 0.02, 0.36, 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#8b5a2b';
      ctx.beginPath();
      ctx.ellipse(-0.22, -0.12, 0.1, 0.04, 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'stroopwafel':
      ctx.fillStyle = '#c98a3e';
      ctx.beginPath();
      ctx.arc(0, 0, 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#9c6428';
      ctx.lineWidth = 0.03;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(i * 0.13 - 0.3, -0.3);
        ctx.lineTo(i * 0.13 + 0.3, 0.3);
        ctx.moveTo(i * 0.13 + 0.3, -0.3);
        ctx.lineTo(i * 0.13 - 0.3, 0.3);
        ctx.stroke();
      }
      break;
    case 'friet':
      ctx.fillStyle = '#ffd60a';
      for (let i = 0; i < 6; i++) ctx.fillRect(-0.2 + i * 0.07, -0.4 + (i % 2) * 0.08, 0.05, 0.36);
      ctx.fillStyle = '#d62828';
      ctx.beginPath();
      ctx.moveTo(-0.26, -0.08);
      ctx.lineTo(0.26, -0.08);
      ctx.lineTo(0, 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-0.15, 0.0, 0.3, 0.05);
      break;
    case 'croissant':
      ctx.fillStyle = '#e8a23a';
      ctx.strokeStyle = '#a8661a';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.arc(0, 0.18, 0.4, Math.PI * 1.1, Math.PI * 1.9);
      ctx.arc(0, 0.32, 0.22, Math.PI * 1.9, Math.PI * 1.1, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      for (const a of [1.3, 1.5, 1.7]) {
        ctx.beginPath();
        ctx.moveTo(Math.cos(a * Math.PI) * 0.22, 0.32 + Math.sin(a * Math.PI) * 0.22);
        ctx.lineTo(Math.cos(a * Math.PI) * 0.4, 0.18 + Math.sin(a * Math.PI) * 0.4);
        ctx.stroke();
      }
      break;
    case 'kaas':
      ctx.fillStyle = '#ffcf3f';
      ctx.strokeStyle = '#c9971a';
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(-0.38, 0.25);
      ctx.lineTo(0.38, 0.25);
      ctx.lineTo(0.38, -0.05);
      ctx.lineTo(-0.38, -0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e0ad24';
      for (const [x, y, r] of [
        [-0.15, 0.08, 0.06],
        [0.12, 0.12, 0.05],
        [0.22, -0.02, 0.035],
      ]) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case 'brezel':
      ctx.strokeStyle = '#8b4a1c';
      ctx.lineWidth = 0.1;
      ctx.beginPath();
      ctx.arc(-0.14, -0.04, 0.17, Math.PI * 0.6, Math.PI * 2.3);
      ctx.moveTo(0.31, -0.04);
      ctx.arc(0.14, -0.04, 0.17, 0, Math.PI * 1.4);
      ctx.moveTo(-0.22, 0.12);
      ctx.lineTo(0.2, 0.32);
      ctx.moveTo(0.22, 0.12);
      ctx.lineTo(-0.2, 0.32);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      for (const [x, y] of [
        [-0.2, -0.16],
        [0.18, -0.18],
        [0, 0.22],
      ]) {
        ctx.fillRect(x, y, 0.04, 0.04);
      }
      break;
    case 'trofee':
      ctx.fillStyle = '#f5c518';
      ctx.beginPath();
      ctx.moveTo(-0.24, -0.36);
      ctx.lineTo(0.24, -0.36);
      ctx.quadraticCurveTo(0.24, 0.04, 0, 0.06);
      ctx.quadraticCurveTo(-0.24, 0.04, -0.24, -0.36);
      ctx.fill();
      ctx.fillRect(-0.04, 0.04, 0.08, 0.18);
      ctx.fillRect(-0.18, 0.22, 0.36, 0.12);
      ctx.strokeStyle = '#f5c518';
      ctx.lineWidth = 0.05;
      ctx.beginPath();
      ctx.arc(-0.26, -0.22, 0.1, Math.PI * 0.5, Math.PI * 1.5);
      ctx.arc(0.26, -0.22, 0.1, Math.PI * 1.5, Math.PI * 0.5);
      ctx.stroke();
      break;
    case 'burger':
      // Hamburger: broodje met sesamzaad, sla, kaas, burger
      ctx.fillStyle = '#d98b3a';
      ctx.beginPath();
      ctx.moveTo(-0.36, -0.04);
      ctx.quadraticCurveTo(-0.36, -0.36, 0, -0.36);
      ctx.quadraticCurveTo(0.36, -0.36, 0.36, -0.04);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff3d6';
      for (const [sx, sy] of [[-0.16, -0.2], [0.02, -0.27], [0.18, -0.18], [-0.02, -0.13]]) ctx.fillRect(sx, sy, 0.05, 0.03);
      ctx.fillStyle = '#4caf50';
      ctx.fillRect(-0.38, -0.05, 0.76, 0.07);
      ctx.fillStyle = '#ffc93c';
      ctx.beginPath();
      ctx.moveTo(-0.36, 0.02);
      ctx.lineTo(0.36, 0.02);
      ctx.lineTo(0.2, 0.12);
      ctx.lineTo(-0.2, 0.12);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6b3a1e';
      roundRect(ctx, -0.36, 0.06, 0.72, 0.13, 0.06);
      ctx.fill();
      ctx.fillStyle = '#d98b3a';
      roundRect(ctx, -0.34, 0.2, 0.68, 0.14, 0.06);
      ctx.fill();
      break;
    case 'special': {
      // ?-blok: regenboogrand, donker midden en een dik vraagteken
      const g = ctx.createLinearGradient(-0.42, -0.42, 0.42, 0.42);
      ['#ff4d6d', '#ffb703', '#8ac926', '#1982c4', '#9b5de5'].forEach((c, i) => g.addColorStop(i / 4, c));
      ctx.fillStyle = g;
      roundRect(ctx, -0.42, -0.42, 0.84, 0.84, 0.14);
      ctx.fill();
      ctx.fillStyle = '#1b1f3a';
      roundRect(ctx, -0.32, -0.32, 0.64, 0.64, 0.09);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      roundRect(ctx, -0.32, -0.32, 0.64, 0.22, 0.09);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#ffb703';
      // Tekst op 100× schaal (sommige browsers tekenen piepkleine lettergroottes niet goed)
      ctx.scale(0.01, 0.01);
      ctx.lineWidth = 3.5;
      ctx.font = '900 56px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeText('?', 0, 3);
      ctx.fillText('?', 0, 3);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/** Vlaggetje in de rechthoek (x, y, w, h). */
export function paintFlag(ctx, x, y, w, h, flag) {
  const f = FLAGS[flag];
  if (!f) return;
  if (f.dir === 'checker') {
    paintCheckered(ctx, x, y, w, h, 4, 3);
    return;
  }
  if (f.dir === 'us') {
    // 13 strepen, een blauw vlak linksboven met witte stipjes als sterren
    for (let i = 0; i < 13; i++) {
      ctx.fillStyle = f.colors[i % 2];
      ctx.fillRect(x, y + (i * h) / 13, w, h / 13 + 0.5);
    }
    const cw = w * 0.42;
    const ch = (h * 7) / 13;
    ctx.fillStyle = f.colors[2];
    ctx.fillRect(x, y, cw, ch);
    ctx.fillStyle = '#ffffff';
    const d = Math.max(0.5, Math.min(cw, ch) * 0.07);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) ctx.fillRect(x + ((c + 0.5 + (r % 2) * 0.3) * cw) / 5.4 - d / 2, y + ((r + 0.5) * ch) / 4 - d / 2, d, d);
    return;
  }
  if (f.dir === 'cross') {
    ctx.fillStyle = f.colors[0];
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = f.colors[1];
    const c = Math.min(w, h);
    ctx.fillRect(x + w / 2 - c * 0.1, y + h / 2 - c * 0.32, c * 0.2, c * 0.64);
    ctx.fillRect(x + w / 2 - c * 0.32, y + h / 2 - c * 0.1, c * 0.64, c * 0.2);
    return;
  }
  f.colors.forEach((color, i) => {
    ctx.fillStyle = color;
    if (f.dir === 'h') ctx.fillRect(x, y + (i * h) / 3, w, h / 3 + 0.5);
    else ctx.fillRect(x + (i * w) / 3, y, w / 3 + 0.5, h);
  });
}

/** Duits bord "einde snelheidsbeperking": witte cirkel met schuine strepen. */
export function paintUnlimited(ctx, cx, cy, r, lineWidth) {
  ctx.save();
  ctx.strokeStyle = '#f5f5f5';
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r - lineWidth, 0, Math.PI * 2);
  ctx.clip();
  ctx.lineWidth = lineWidth * 0.75;
  for (let i = -2; i <= 2; i++) {
    const o = i * r * 0.3;
    ctx.beginPath();
    ctx.moveTo(cx + o + r, cy - r);
    ctx.lineTo(cx + o - r, cy + r);
    ctx.stroke();
  }
  ctx.restore();
}

/** Rond verkeersbord met maximumsnelheid: wit met rode rand en zwart getal. */
export function paintRoundSign(ctx, cx, cy, r, limit) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#d7261e';
  ctx.lineWidth = r * 0.2;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.88, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
  const s = String(limit);
  fitText(ctx, s, cx, cy, r * 1.25, Math.round(r * (s.length > 2 ? 0.75 : 0.95)), '#111111', 800);
}

/**
 * Amerikaans snelheidsbord: staand wit bord met zwarte rand, "SPEED LIMIT" en het getal (mph),
 * in de rechthoek (x, y, w, h).
 */
export function paintUsSpeedSign(ctx, x, y, w, h, limit) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, x, y, w, h, w * 0.08);
  ctx.fill();
  ctx.strokeStyle = '#111111';
  ctx.lineWidth = w * 0.05;
  roundRect(ctx, x + w * 0.07, y + w * 0.07, w - w * 0.14, h - w * 0.14, w * 0.05);
  ctx.stroke();
  ctx.restore();
  fitText(ctx, 'SPEED', x + w / 2, y + h * 0.22, w * 0.72, Math.round(h * 0.15), '#111111', 800);
  fitText(ctx, 'LIMIT', x + w / 2, y + h * 0.38, w * 0.72, Math.round(h * 0.15), '#111111', 800);
  fitText(ctx, String(limit), x + w / 2, y + h * 0.68, w * 0.78, Math.round(h * 0.38), '#111111', 800);
}

/** Interstate-schild (blauw met een rode kop en het wegnummer), gecentreerd op (cx, cy), grootte s. */
function paintInterstateShield(ctx, cx, cy, s, number) {
  ctx.save();
  const shield = () => {
    ctx.beginPath();
    ctx.moveTo(cx - 0.46 * s, cy - 0.42 * s);
    ctx.quadraticCurveTo(cx - 0.23 * s, cy - 0.52 * s, cx, cy - 0.42 * s);
    ctx.quadraticCurveTo(cx + 0.23 * s, cy - 0.52 * s, cx + 0.46 * s, cy - 0.42 * s);
    ctx.quadraticCurveTo(cx + 0.5 * s, cy + 0.2 * s, cx, cy + 0.52 * s);
    ctx.quadraticCurveTo(cx - 0.5 * s, cy + 0.2 * s, cx - 0.46 * s, cy - 0.42 * s);
    ctx.closePath();
  };
  ctx.fillStyle = '#ffffff';
  shield();
  ctx.fill();
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.86, 0.86);
  ctx.translate(-cx, -cy);
  shield();
  ctx.clip();
  ctx.fillStyle = '#1f4fa0';
  ctx.fillRect(cx - s, cy - s, 2 * s, 2 * s);
  ctx.fillStyle = '#c8102e';
  ctx.fillRect(cx - s, cy - s, 2 * s, 0.75 * s);
  ctx.restore();
  ctx.restore();
  fitText(ctx, String(number), cx, cy + 0.12 * s, 0.7 * s, Math.round(0.42 * s), '#ffffff', 800);
}

/** Autobahn-symbool (weg onder een viaduct), gecentreerd op (cx, cy) met grootte s. */
export function paintAutobahnSymbol(ctx, cx, cy, s, color = '#ffffff') {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx - 0.42 * s, cy + 0.48 * s);
  ctx.lineTo(cx - 0.07 * s, cy - 0.18 * s);
  ctx.lineTo(cx + 0.07 * s, cy - 0.18 * s);
  ctx.lineTo(cx + 0.42 * s, cy + 0.48 * s);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.moveTo(cx - 0.04 * s, cy + 0.48 * s);
  ctx.lineTo(cx, cy - 0.1 * s);
  ctx.lineTo(cx + 0.04 * s, cy + 0.48 * s);
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillRect(cx - 0.5 * s, cy - 0.4 * s, s, 0.13 * s);
  ctx.fillRect(cx - 0.5 * s, cy - 0.4 * s, 0.1 * s, 0.35 * s);
  ctx.fillRect(cx + 0.4 * s, cy - 0.4 * s, 0.1 * s, 0.35 * s);
  ctx.restore();
}

/** Nederlands autoweg-symbool: witte rechthoek met een blauwe auto. */
function paintAutowegSymbol(ctx, cx, cy, s) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, cx - 0.5 * s, cy - 0.42 * s, s, 0.84 * s, 0.08 * s);
  ctx.fill();
  ctx.fillStyle = '#1f4fa0';
  roundRect(ctx, cx - 0.36 * s, cy - 0.02 * s, 0.72 * s, 0.2 * s, 0.05 * s);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - 0.2 * s, cy - 0.02 * s);
  ctx.lineTo(cx - 0.1 * s, cy - 0.2 * s);
  ctx.lineTo(cx + 0.14 * s, cy - 0.2 * s);
  ctx.lineTo(cx + 0.24 * s, cy - 0.02 * s);
  ctx.closePath();
  ctx.fill();
  for (const x of [-0.2, 0.2]) {
    ctx.beginPath();
    ctx.arc(cx + x * s, cy + 0.2 * s, 0.08 * s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Plaatsbord aan de overkant, in de rechthoek (x, y, w, h).
 * Stijlen: nl-kom, be-kom, nl-autoweg, fr-ville, ch-green, nl-anwb, de-autobahn.
 */
export function paintPlaceSign(ctx, x, y, w, h, style, place) {
  const name = place || 'Overkant';
  const border = Math.max(2, h * 0.07);
  const textPx = Math.round(h * 0.56);
  ctx.save();
  // Achtergrond en rand
  const bg = {
    'nl-kom': '#1f4fa0',
    'be-kom': '#ffffff',
    'nl-autoweg': '#1f4fa0',
    'fr-ville': '#ffffff',
    'ch-green': '#1b7a3e',
    'nl-anwb': '#1f4fa0',
    'de-autobahn': '#1f4fa0',
    circuit: '#111111',
  }[style] || (style.indexOf('us-') === 0 ? '#106a3a' : '#1f4fa0'); // us-…: groen Amerikaans bord
  const edge = { 'be-kom': '#111111', 'fr-ville': '#d7261e' }[style] || '#ffffff';
  const ink = style === 'be-kom' || style === 'fr-ville' ? '#111111' : '#ffffff';
  ctx.fillStyle = edge;
  roundRect(ctx, x, y, w, h, h * 0.12);
  ctx.fill();
  const inset = style === 'fr-ville' ? border * 1.6 : border;
  ctx.fillStyle = bg;
  roundRect(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, h * 0.08);
  ctx.fill();
  if (style === 'be-kom') {
    // Belgisch kombord: dunne zwarte binnenrand
    ctx.strokeStyle = '#111111';
    ctx.lineWidth = border * 0.5;
    roundRect(ctx, x + inset * 2, y + inset * 2, w - inset * 4, h - inset * 4, h * 0.06);
    ctx.stroke();
  }
  ctx.restore();

  // Symbool links (snelwegen) en de naam
  let tx = x + w / 2;
  let tw = w - inset * 4;
  const us = style.indexOf('us-') === 0; // us-10: Interstate 10
  if (style === 'de-autobahn' || style === 'ch-green' || style === 'nl-autoweg' || us) {
    const s = h * 0.62;
    const sx = x + inset + h * 0.45;
    if (us) paintInterstateShield(ctx, sx, y + h / 2, s * 1.15, style.slice(3));
    else if (style === 'nl-autoweg') paintAutowegSymbol(ctx, sx, y + h / 2, s * 0.9);
    else paintAutobahnSymbol(ctx, sx, y + h / 2, s);
    tx = x + (h * 0.9 + w) / 2;
    tw = w - h * 0.9 - inset * 2;
  }
  fitText(ctx, style === 'fr-ville' ? name.toUpperCase() : name, tx, y + h / 2, tw, textPx, ink, style === 'nl-kom' ? 600 : 700);
}
