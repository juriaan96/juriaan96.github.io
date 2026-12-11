// Kleine QR-code-maker (zonder pakketten), genoeg voor een webadres op het hostscherm.
// Byte-modus, foutcorrectie M (versie 1–6). Gebaseerd op de QR-standaard (ISO 18004).

// Per versie: [datacodewoorden per blok, aantal blokken, EC-codewoorden per blok] bij niveau M
const VERSIONS = [null, [16, 1, 10], [28, 1, 16], [44, 1, 26], [32, 2, 18], [43, 2, 24], [27, 4, 16]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]];
const EC_M = 0; // formaatbits voor niveau M

function gfMul(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

function rsDivisor(degree) {
  const result = new Array(degree).fill(0);
  result[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMul(result[j], root);
      if (j + 1 < degree) result[j] ^= result[j + 1];
    }
    root = gfMul(root, 2);
  }
  return result;
}

function rsRemainder(data, divisor) {
  const result = new Array(divisor.length).fill(0);
  for (const b of data) {
    const factor = b ^ result.shift();
    result.push(0);
    for (let i = 0; i < divisor.length; i++) result[i] ^= gfMul(divisor[i], factor);
  }
  return result;
}

function utf8Bytes(text) {
  const out = [];
  const s = unescape(encodeURIComponent(text));
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  return out;
}

/**
 * Geeft een vierkante matrix (array van rijen met true = zwart) of null als de tekst te lang is.
 */
export function qrMatrix(text) {
  const bytes = utf8Bytes(text);
  let version = 0;
  for (let v = 1; v < VERSIONS.length; v++) {
    const [dataPer, blocks] = VERSIONS[v];
    if (4 + 8 + bytes.length * 8 <= dataPer * blocks * 8) {
      version = v;
      break;
    }
  }
  if (!version) return null;
  const [dataPer, blockCount, ecPer] = VERSIONS[version];
  const capacity = dataPer * blockCount;

  // Bits: modus 0100 (byte), lengte (8 bits), data, eindmarkering, opvulling
  const bits = [];
  const put = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  put(4, 4);
  put(bytes.length, 8);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capacity * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    data.push(b);
  }
  for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

  // Foutcorrectie per blok, dan de blokken door elkaar weven
  const divisor = rsDivisor(ecPer);
  const blocks = [];
  const ecs = [];
  for (let k = 0; k < blockCount; k++) {
    const block = data.slice(k * dataPer, (k + 1) * dataPer);
    blocks.push(block);
    ecs.push(rsRemainder(block, divisor));
  }
  const codewords = [];
  for (let i = 0; i < dataPer; i++) for (const b of blocks) codewords.push(b[i]);
  for (let i = 0; i < ecPer; i++) for (const e of ecs) codewords.push(e[i]);

  const size = version * 4 + 17;
  const modules = [];
  const fixed = [];
  for (let y = 0; y < size; y++) {
    modules.push(new Array(size).fill(false));
    fixed.push(new Array(size).fill(false));
  }
  const setF = (x, y, dark) => {
    modules[y][x] = dark;
    fixed[y][x] = true;
  };

  // Tijdlijnen
  for (let i = 0; i < size; i++) {
    setF(6, i, i % 2 === 0);
    setF(i, 6, i % 2 === 0);
  }
  // Zoekpatronen (drie hoeken) met witte rand
  const finder = (cx, cy) => {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        setF(x, y, d !== 2 && d !== 4);
      }
    }
  };
  finder(3, 3);
  finder(size - 4, 3);
  finder(3, size - 4);
  // Uitlijnpatronen
  const al = ALIGN[version];
  for (const ay of al) {
    for (const ax of al) {
      if ((ax === 6 && ay === 6) || (ax === 6 && ay === size - 7) || (ax === size - 7 && ay === 6)) continue;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setF(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }
  }
  // Plek voor de formaatbits reserveren (worden per masker ingevuld)
  const drawFormat = (mask) => {
    const d = (EC_M << 3) | mask;
    let rem = d;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const f = ((d << 10) | rem) ^ 0x5412;
    const bit = (i) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) setF(8, i, bit(i));
    setF(8, 7, bit(6));
    setF(8, 8, bit(7));
    setF(7, 8, bit(8));
    for (let i = 9; i < 15; i++) setF(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) setF(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) setF(8, size - 15 + i, bit(i));
    setF(8, size - 8, true); // vaste donkere module
  };
  drawFormat(0);

  // Data in zigzag van rechtsonder naar boven
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (!fixed[y][x] && i < codewords.length * 8) {
          modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }

  const maskFn = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const applyMask = (m) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && maskFn[m](x, y)) modules[y][x] = !modules[y][x];
  };

  // Kies het masker met de laagste strafscore (beter leesbaar)
  let best = 0;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    applyMask(m);
    drawFormat(m);
    const s = penalty(modules, size);
    if (s < bestScore) {
      bestScore = s;
      best = m;
    }
    applyMask(m); // terugdraaien (xor)
  }
  applyMask(best);
  drawFormat(best);
  return modules;
}

function penalty(m, size) {
  let score = 0;
  // Regel 1: lange rijen van dezelfde kleur; regel 3: patronen die op een zoekpatroon lijken
  const line = (get) => {
    let s = 0;
    let run = 1;
    for (let i = 1; i < size; i++) {
      if (get(i) === get(i - 1)) {
        run++;
        if (run === 5) s += 3;
        else if (run > 5) s += 1;
      } else run = 1;
    }
    for (let i = 0; i + 6 < size; i++) {
      if (get(i) && !get(i + 1) && get(i + 2) && get(i + 3) && get(i + 4) && !get(i + 5) && get(i + 6)) {
        let before = true;
        let after = true;
        for (let k = 1; k <= 4; k++) {
          if (i - k >= 0 && get(i - k)) before = false;
          if (i + 6 + k < size && get(i + 6 + k)) after = false;
        }
        if (before || after) s += 40;
      }
    }
    return s;
  };
  for (let y = 0; y < size; y++) score += line((i) => m[y][i]);
  for (let x = 0; x < size; x++) score += line((i) => m[i][x]);
  // Regel 2: blokjes van 2×2
  let dark = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (m[y][x]) dark++;
      if (x + 1 < size && y + 1 < size && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
    }
  }
  // Regel 4: verhouding zwart/wit
  score += Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
  return score;
}

/** Tekent de QR-code op een canvas (met witte rand eromheen). */
export function drawQr(canvas, text) {
  const m = qrMatrix(text);
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, canvas.height);
  if (!m) return false;
  const n = m.length + 8; // 4 modules witte rand aan elke kant
  const cell = Math.floor(W / n);
  const off = Math.floor((W - cell * m.length) / 2);
  ctx.fillStyle = '#000000';
  for (let y = 0; y < m.length; y++) for (let x = 0; x < m.length; x++) if (m[y][x]) ctx.fillRect(off + x * cell, off + y * cell, cell, cell);
  return true;
}
