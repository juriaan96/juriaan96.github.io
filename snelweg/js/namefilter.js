// Naamfilter: geen scheldwoorden, grove of kwetsende namen (Nederlands en Engels).
// Gebruikt door het spel (direct een melding) én door de race-server (die weigert de naam echt).
// Bewust zonder DOM, zodat Node het ook kan laden.
//
// Werkwijze: de naam wordt "plat" gemaakt (kleine letters, accenten weg, 1→i, 3→e, 4→a, 0→o,
// 5→s, 7→t, @→a, $→s) en herhaalde letters tellen als één (kuuut = kut). Daarna:
// - STRONG: mag nergens in de naam voorkomen (ook niet aan elkaar geschreven of met puntjes ertussen);
// - WORDS: alleen als los woord (zodat Janus, Pikachu of Kutlu gewoon kunnen);
// - PREFIX: ook vooraan een aan elkaar geschreven naam (kutlisa, homojan), mits er daarna nog
//   genoeg letters staan (kut: 4+, zodat Turkse namen als Kutay en Kutlay wel kunnen).

const STRONG = [
  'kanker', 'kenker', 'kankr', 'tering', 'tyfus', 'tiefus', 'tyfes', 'klootzak', 'godverdom', 'godver', 'neuk',
  'nigger', 'nigga', 'nikker', 'flikker', 'hitler', 'nazi', 'pedofiel', 'verkracht', 'hoerenzoon', 'hoerenjong',
  'kutwijf', 'mongool', 'mongolen', 'achterlijk', 'debiel', 'pijpen', 'pijper', 'sperma', 'piemel', 'tieten', 'kutje',
  'lullo', 'sletje', 'porno', 'fuck', 'fck', 'cunt', 'faggot', 'asshole', 'bitch', 'biatch', 'whore', 'retard',
  'penis', 'vagina', 'dildo', 'motherf', 'bastard', 'terrorist', 'kkk',
];

const WORDS = [
  'kut', 'lul', 'hoer', 'hoeren', 'slet', 'teef', 'pik', 'homo', 'gvd', 'kk', 'kkr', 'tyf', 'klere', 'pis', 'zeik', 'niga', 'fuk',
  'eikel', 'idioot', 'mongol', 'mongo', 'neger', 'negers', 'pedo', 'seks', 'sex', 'porn', 'shit', 'cock', 'pussy',
  'rape', 'anus', 'ass', 'fag', 'slut', 'tits', 'tit', 'tiet', 'boobs', 'heil', 'kont', 'reet', 'scheet', 'nsfw',
];

// woord -> zoveel letters moeten er minstens achter staan
const PREFIX = { kut: 4, hoer: 3, homo: 3, slet: 3 };

const LEET = { 0: 'o', 1: 'i', 2: 'z', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '€': 'e', '!': 'i', '|': 'i', '+': 't' };

function plain(text) {
  let s = String(text || '').toLowerCase();
  if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  let out = '';
  for (const ch of s) out += LEET[ch] !== undefined ? LEET[ch] : ch;
  return out;
}

function collapse(s) {
  return s.replace(/([a-z])\1+/g, '$1');
}

/** true als de naam niet mag. */
export function isBlockedName(name) {
  const p = plain(name);
  const words = p.split(/[^a-z]+/).filter(Boolean);
  const joined = words.join(''); // "k.u.t" en "kan ker" -> aan elkaar
  const variants = [joined, collapse(joined)];
  for (const v of variants) {
    for (const bad of STRONG) if (v.indexOf(bad) !== -1) return true;
  }
  // Losse letters met spaties/puntjes ertussen ("k u t") tellen als één woord
  const tokens = words.concat(words.every((w) => w.length === 1) ? [joined] : []);
  for (const w of tokens) {
    for (const t of w === collapse(w) ? [w] : [w, collapse(w)]) {
      if (WORDS.indexOf(t) !== -1) return true;
      for (const pre of Object.keys(PREFIX)) if (t.indexOf(pre) === 0 && t.length - pre.length >= PREFIX[pre]) return true;
    }
  }
  return false;
}

export const BLOCKED_NAME_TEXT = 'Die naam mag niet. Kies een andere naam.';
