// Spelcomputer-controller (Gamepad API), bijv. de Logitech Dual Action.
// Werkt met "standaard" controllers (Xbox/PlayStation-indeling) én met oudere DirectInput-
// controllers, waarvan de browser de knoppen niet omzet. Daar zit het kruisje (D-pad) vaak op
// één "hat"-as met 8 standen; in rust heeft die as een waarde boven 1.
//
// Richtingen geven één stap per druk (net als het toetsenbord). In menu's herhaalt ingedrukt
// houden na een korte pauze, zodat je snel door een lijst kunt.

const STICK_ON = 0.6; // stick ver genoeg = richting
const STICK_OFF = 0.35; // pas weer "los" onder deze waarde (geen trillen rond de grens)
const HAT_DIRS = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];
const REPEAT_DELAY = 420;
const REPEAT_EVERY = 150;

// Knoppen per indeling. Dual Action: 1 links, 2 onder, 3 rechts, 4 boven (index = nummer - 1),
// 9/10 in het midden (10 = start). Standaard: 0 onder (A), 1 rechts (B), 8 select, 9 start.
const BUTTONS = {
  standard: { ok: [0], back: [1, 8], where: [2, 3], start: [9], view: [4, 5] },
  other: { ok: [0, 1], back: [2, 8], where: [3], start: [9], view: [4, 5] },
};

function isPressed(b) {
  return !!b && (b.pressed || b.value > 0.5);
}

/**
 * handlers: {
 *   onDir(dx, dy, pad, isRepeat)  pad = 0 voor de eerste controller, 1 voor de tweede
 *   onButton(name, pad)           name = 'ok' | 'back' | 'where' | 'start' | 'view'
 *   onConnect(connected, name)
 * }
 */
export class Gamepads {
  constructor(handlers) {
    this.handlers = handlers;
    this.state = new Map(); // gamepad.index -> { dir, since, lastRepeat, buttons, hat, stick }
    this.supported = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function';
    if (!this.supported) return;
    window.addEventListener('gamepadconnected', (e) => {
      if (this.handlers.onConnect) this.handlers.onConnect(true, e.gamepad ? e.gamepad.id : '');
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (e.gamepad) this.state.delete(e.gamepad.index);
      if (this.handlers.onConnect) this.handlers.onConnect(false, e.gamepad ? e.gamepad.id : '');
    });
  }

  /** Aantal aangesloten controllers (pas zichtbaar nadat je een knop hebt ingedrukt). */
  get count() {
    return this.pads().length;
  }

  pads() {
    if (!this.supported) return [];
    let list;
    try {
      list = navigator.getGamepads();
    } catch (e) {
      return [];
    }
    const out = [];
    for (let i = 0; i < (list ? list.length : 0); i++) {
      const gp = list[i];
      if (gp && gp.connected !== false) out.push(gp);
    }
    return out;
  }

  /** Elke frame aanroepen. allowRepeat: ingedrukt houden herhaalt (menu's). */
  poll(now, allowRepeat) {
    const pads = this.pads();
    pads.forEach((gp, pad) => {
      let st = this.state.get(gp.index);
      if (!st || st.id !== gp.id) {
        st = { id: gp.id, dir: null, since: 0, lastRepeat: 0, buttons: [], hatAxis: -1, stickHeld: false };
        this.state.set(gp.index, st);
      }
      // Richting
      const dir = this.readDir(gp, st);
      const same = dir && st.dir && dir[0] === st.dir[0] && dir[1] === st.dir[1];
      if (dir && !same) {
        st.since = now;
        st.lastRepeat = now;
        this.handlers.onDir(dir[0], dir[1], pad, false);
      } else if (dir && same && allowRepeat && now - st.since > REPEAT_DELAY && now - st.lastRepeat > REPEAT_EVERY) {
        st.lastRepeat = now;
        this.handlers.onDir(dir[0], dir[1], pad, true);
      }
      st.dir = dir;

      // Knoppen: alleen op het moment van indrukken
      const map = gp.mapping === 'standard' ? BUTTONS.standard : BUTTONS.other;
      const down = [];
      for (let i = 0; i < gp.buttons.length; i++) down[i] = isPressed(gp.buttons[i]);
      for (const name of ['start', 'back', 'ok', 'where', 'view']) {
        if (map[name].some((i) => down[i] && !st.buttons[i])) this.handlers.onButton(name, pad);
      }
      st.buttons = down;
    });
  }

  /** Richting van kruisje of linker stick; schuin wordt één richting (de nieuwste as wint). */
  readDir(gp, st) {
    const b = gp.buttons;
    const a = gp.axes || [];
    let dx = 0;
    let dy = 0;
    // Kruisje als knoppen (standaard-indeling)
    if (b.length > 15) {
      if (isPressed(b[12])) dy = -1;
      else if (isPressed(b[13])) dy = 1;
      if (isPressed(b[14])) dx = -1;
      else if (isPressed(b[15])) dx = 1;
    }
    // Kruisje als hat-as (DirectInput). Zo'n as staat in rust boven 1, dus we herkennen hem vanzelf.
    if (!dx && !dy && gp.mapping !== 'standard') {
      if (st.hatAxis === -1) {
        for (let i = 2; i < a.length; i++) {
          if (Math.abs(a[i]) > 1.05) {
            st.hatAxis = i;
            break;
          }
        }
      }
      const v = st.hatAxis >= 0 ? a[st.hatAxis] : 9;
      if (Math.abs(v) <= 1.01) {
        const d = HAT_DIRS[Math.round((v + 1) * 3.5) & 7];
        dx = d[0];
        dy = d[1];
      }
    }
    // Linker stick
    if (!dx && !dy && a.length >= 2) {
      const x = a[0] || 0;
      const y = a[1] || 0;
      const m = Math.max(Math.abs(x), Math.abs(y));
      if (m > (st.stickHeld ? STICK_OFF : STICK_ON)) {
        st.stickHeld = true;
        if (Math.abs(x) > Math.abs(y)) dx = Math.sign(x);
        else dy = Math.sign(y);
      } else {
        st.stickHeld = false;
      }
    }
    if (!dx && !dy) return null;
    if (dx && dy) {
      // Schuin: houd de richting die al ingedrukt was, anders verticaal (vooruit/achteruit)
      if (st.dir && st.dir[0] === dx) return [dx, 0];
      if (st.dir && st.dir[1] === dy) return [0, dy];
      return [0, dy];
    }
    return [dx, dy];
  }
}
