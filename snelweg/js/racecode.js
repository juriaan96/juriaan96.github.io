// Racecode: het adres van de laptop als korte code (bijv. K7QM), zodat leerlingen geen
// IP-adres hoeven te typen. Gebruikt door het spel (code -> adres) en de race-server
// (adres -> code). Bewust zonder DOM, zodat Node het ook kan laden.
//
// De lengte zegt om wat voor netwerk het gaat (thuis- en schoolrouters gebruiken vrijwel altijd
// een van deze reeksen):
//   4 tekens: 192.168.a.b      5 tekens: 10.a.b.c      6 tekens: 172.16–31.b.c
//   7 tekens: elk ander IPv4-adres
// Een andere poort dan 8080 komt erachter: K7QM-8081.

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // geen 0/O en 1/I (makkelijk te verwarren)
export const DEFAULT_PORT = 8080;

function enc(n, len) {
  let s = '';
  for (let i = 0; i < len; i++) {
    s = ABC[n % 32] + s;
    n = Math.floor(n / 32);
  }
  return s;
}

function dec(s) {
  let n = 0;
  for (const ch of s) {
    const i = ABC.indexOf(ch);
    if (i < 0) return -1;
    n = n * 32 + i;
  }
  return n;
}

/** '192.168.1.20', 8080 -> 'AAJW' (of null bij een ongeldig adres) */
export function ipToCode(ip, port = DEFAULT_PORT) {
  const p = String(ip)
    .split('.')
    .map((x) => Number(x));
  if (p.length !== 4 || p.some((x) => !(x >= 0 && x <= 255) || Math.floor(x) !== x)) return null;
  let code;
  if (p[0] === 192 && p[1] === 168) code = enc(p[2] * 256 + p[3], 4);
  else if (p[0] === 10) code = enc(p[1] * 65536 + p[2] * 256 + p[3], 5);
  else if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) code = enc((p[1] - 16) * 65536 + p[2] * 256 + p[3], 6);
  else code = enc(p[0] * 16777216 + p[1] * 65536 + p[2] * 256 + p[3], 7);
  return Number(port) === DEFAULT_PORT ? code : `${code}-${port}`;
}

/** 'K7QM' of 'k7qm-8081' -> { ip, port } (of null als het geen geldige code is) */
export function codeToAddress(input) {
  const raw = String(input || '')
    .toUpperCase()
    .replace(/\s+/g, '');
  const m = /^([A-Z2-9]{4,7})(?:[-:](\d{2,5}))?$/.exec(raw);
  if (!m) return null;
  const code = m[1];
  const port = m[2] ? Number(m[2]) : DEFAULT_PORT;
  if (!(port > 0 && port < 65536)) return null;
  const n = dec(code);
  if (n < 0) return null;
  let parts;
  if (code.length === 4) parts = [192, 168, Math.floor(n / 256), n % 256];
  else if (code.length === 5) parts = [10, Math.floor(n / 65536), Math.floor(n / 256) % 256, n % 256];
  else if (code.length === 6) parts = [172, 16 + Math.floor(n / 65536), Math.floor(n / 256) % 256, n % 256];
  else parts = [Math.floor(n / 16777216), Math.floor(n / 65536) % 256, Math.floor(n / 256) % 256, n % 256];
  if (parts.some((x) => !(x >= 0 && x <= 255)) || (code.length === 6 && parts[1] > 31)) return null;
  return { ip: parts.join('.'), port };
}
