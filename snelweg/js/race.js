// Online race: verbinding met de race-server op de laptop (zie server/race-server.mjs).
// Alleen beschikbaar als het spel door die server wordt geleverd (niet op GitHub Pages).

const RECONNECT_MIN = 500;
const RECONNECT_MAX = 4000;

/** Is er een race-server? (vraagt /race-info op bij de server die dit spel leverde) */
export function detectRaceServer() {
  // Alleen als de race-server deze pagina leverde (die zet data-race-server op <html>); anders geen 404 in de console
  const fromServer = document.documentElement.getAttribute('data-race-server') === '1';
  if (!fromServer || typeof WebSocket === 'undefined' || typeof fetch !== 'function') return Promise.resolve(null);
  return fetch('race-info', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => (info && info.ok ? info : null))
    .catch(() => null);
}

/** Vaste id per apparaat/tabblad, zodat je na een haperende wifi weer dezelfde speler bent. */
function clientId() {
  const KEY = 'snelweg-race-id';
  let id = '';
  try {
    id = sessionStorage.getItem(KEY) || '';
  } catch (e) {
    /* privé-venster */
  }
  if (!id) {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    try {
      sessionStorage.setItem(KEY, id);
    } catch (e) {
      /* niet erg */
    }
  }
  return id;
}

/**
 * handlers.onMessage(msg) voor elk bericht van de server, handlers.onStatus('connecting' | 'open' | 'closed').
 * hello() geeft het eerste bericht na (her)verbinden: { t: 'join', ... } of { t: 'host', key }.
 */
export class RaceClient {
  constructor(handlers) {
    this.handlers = handlers;
    this.ws = null;
    this.hello = null;
    this.wanted = false;
    this.delay = RECONNECT_MIN;
    this.timer = 0;
    this.id = clientId();
  }

  get open() {
    return !!this.ws && this.ws.readyState === 1;
  }

  connect(hello) {
    this.hello = hello;
    this.wanted = true;
    if (this.ws && this.ws.readyState <= 1) {
      if (this.open) this.send(this.hello());
      return;
    }
    this.openSocket();
  }

  openSocket() {
    clearTimeout(this.timer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws;
    try {
      ws = new WebSocket(`${proto}//${location.host}/race`);
    } catch (e) {
      this.retry();
      return;
    }
    this.ws = ws;
    this.status('connecting');
    ws.onopen = () => {
      this.delay = RECONNECT_MIN;
      this.status('open');
      if (this.hello) this.send(this.hello());
    };
    ws.onmessage = (e) => {
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch (err) {
        return;
      }
      if (msg && this.handlers.onMessage) this.handlers.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.status('closed');
      if (this.wanted) this.retry();
    };
    ws.onerror = () => {
      /* onclose volgt */
    };
  }

  retry() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.wanted) this.openSocket();
    }, this.delay);
    this.delay = Math.min(RECONNECT_MAX, this.delay * 1.6);
  }

  status(s) {
    if (this.handlers.onStatus) this.handlers.onStatus(s);
  }

  send(msg) {
    if (this.open) this.ws.send(JSON.stringify(msg));
  }

  /** Netjes stoppen (geen nieuwe pogingen meer). */
  close() {
    this.wanted = false;
    clearTimeout(this.timer);
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      try {
        ws.close();
      } catch (e) {
        /* al dicht */
      }
    }
  }
}
