// Geluid met de Web Audio API: alles wordt in code gegenereerd (geen audiobestanden).
//
// - Effecten (stap, middenberm, overkant, aanrijding, …) als korte synth-geluidjes.
// - Elk voertuig een eigen motorgeluid (oscillator + gefilterde ruis) met
//   * stereo-panning op basis van de horizontale positie t.o.v. de speler,
//   * volume en helderheid (filter) afhankelijk van de afstand,
//   * toonhoogte die stijgt als het voertuig nadert (overdreven doppler),
//   * eigen klank per type: vrachtwagen laag en zwaar, motor hoog en ratelend.
// In de normale modus klinkt het verkeer zacht op de achtergrond; noncha mode zet het vol open.

const ENGINES = {
  car: { freq: 78, wave: 'sawtooth', lp: 700, noise: 900, noiseGain: 0.35, gain: 0.5 },
  van: { freq: 62, wave: 'sawtooth', lp: 560, noise: 700, noiseGain: 0.4, gain: 0.55 },
  truck: { freq: 36, wave: 'sawtooth', lp: 320, noise: 220, noiseGain: 0.7, gain: 0.85, sub: true },
  motor: { freq: 150, wave: 'sawtooth', lp: 2000, noise: 2400, noiseGain: 0.25, gain: 0.45, tremolo: 24 },
  sport: { freq: 105, wave: 'sawtooth', lp: 1500, noise: 1700, noiseGain: 0.3, gain: 0.6 }, // fel en hoog
  tractor: { freq: 28, wave: 'square', lp: 260, noise: 200, noiseGain: 0.5, gain: 0.75, sub: true, tremolo: 7 }, // puf-puf
  scooter: { freq: 190, wave: 'sawtooth', lp: 2600, noise: 3000, noiseGain: 0.25, gain: 0.32, tremolo: 32 }, // snorfiets
  // Fietsen: zacht zoemen van de banden, en een belletje als ze vlak bij je zijn
  bike: { freq: 140, wave: 'triangle', lp: 300, noise: 2600, noiseGain: 0.6, gain: 0.16, bell: true },
  bakfiets: { freq: 120, wave: 'triangle', lp: 300, noise: 2200, noiseGain: 0.7, gain: 0.2, bell: true },
  // Wegwerkzaamheden, exceptioneel transport en raceauto's
  werkwagen: { freq: 60, wave: 'sawtooth', lp: 520, noise: 650, noiseGain: 0.4, gain: 0.5 },
  pijlwagen: { freq: 48, wave: 'sawtooth', lp: 420, noise: 400, noiseGain: 0.5, gain: 0.5 },
  blade: { freq: 34, wave: 'sawtooth', lp: 300, noise: 220, noiseGain: 0.7, gain: 0.9, sub: true },
  begeleider: { freq: 76, wave: 'sawtooth', lp: 700, noise: 900, noiseGain: 0.35, gain: 0.45 },
  f1: { freq: 240, wave: 'sawtooth', lp: 3600, noise: 3200, noiseGain: 0.2, gain: 0.55 }, // gierend hoog
  // DSI-colonne: zwarte auto's zonder sirene; de politiemotoren voorop en achteraan met een snelle sirene
  dsi: { freq: 70, wave: 'sawtooth', lp: 650, noise: 850, noiseGain: 0.35, gain: 0.42 },
  policemotor: { freq: 160, wave: 'sawtooth', lp: 2200, noise: 2600, noiseGain: 0.25, gain: 0.45, tremolo: 26, siren: { lo: 740, hi: 1180, rate: 2.5 } },
  // Hulpdiensten: motor + tweetoonsirene (lo/hi in Hz, rate = wisselingen per seconde / 2)
  fire: { freq: 42, wave: 'sawtooth', lp: 380, noise: 260, noiseGain: 0.6, gain: 0.8, sub: true, siren: { lo: 440, hi: 587, rate: 0.75 } },
  ambulance: { freq: 64, wave: 'sawtooth', lp: 560, noise: 700, noiseGain: 0.4, gain: 0.55, siren: { lo: 554, hi: 740, rate: 0.9 } },
  police: { freq: 80, wave: 'sawtooth', lp: 750, noise: 950, noiseGain: 0.35, gain: 0.5, siren: { lo: 660, hi: 880, rate: 1.3 } },
};

const SIREN_RANGE = 60; // een sirene hoor je van ver (vakjes)

const SMOOTH = 0.05; // tijdconstante (s) voor vloeiende parameterwijzigingen
const HEAR_RANGE = 9; // voertuigen verder dan dit (in vakjes, horizontaal) krijgen geen stem
const SOUND_SPEED = 18; // "geluidssnelheid" in vakjes/s: overdreven doppler, goed hoorbaar
const POOL_SIZE = 8; // zoveel motorgeluiden tegelijk (de dichtstbijzijnde voertuigen)
const SIREN_POOL_SIZE = 2; // zoveel sirenes tegelijk
const MAX_SFX = 40; // maximaal zoveel effect-nodes tegelijk; daarboven vallen minder belangrijke weg

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.8;
    this.engineLevel = 0;
    this.voices = new Map(); // voertuig -> stem
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Moet vanuit een gebruikersactie (toets/tik) worden aangeroepen i.v.m. autoplay-regels. */
  unlock() {
    // Niet elke toets telt als gebruikersactie (bijv. Esc); dan nog geen AudioContext maken.
    if (navigator.userActivation && !navigator.userActivation.isActive) return;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch (e) {
        return;
      }
      this.build();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  build() {
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? this.volume : 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    comp.connect(this.analyser);

    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);
    this.engines = ctx.createGain();
    this.engines.gain.value = 0;
    this.engines.connect(this.master);
    // Sirenes apart: ook in de normale modus (waar motoren zacht zijn) goed te horen
    this.sirens = ctx.createGain();
    this.sirens.gain.value = 0;
    this.sirens.connect(this.master);

    // Gedeelde witte ruis (2 s, loopt rond)
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  setVolume(enabled, volume) {
    this.enabled = enabled;
    this.volume = volume;
    if (this.master) this.master.gain.setTargetAtTime(enabled ? volume : 0, this.ctx.currentTime, 0.02);
  }

  // --- Effecten ---------------------------------------------------------------------

  tone(freq, start, dur, { type = 'sine', gain = 0.3, endFreq = null, attack = 0.005, pan = 0 } = {}) {
    const ctx = this.ctx;
    if (!this.reserveSfx()) return;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, start + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(gain, start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    const p = this.toOutput(osc.connect(g), pan);
    this.cleanupAfter(osc, [osc, g, p]);
    osc.start(start);
    osc.stop(start + dur + 0.05);
  }

  /** Houdt bij hoeveel effecten er klinken; bij te veel tegelijk valt een nieuw effect weg. */
  reserveSfx() {
    if ((this.activeSfx || 0) >= MAX_SFX) return false;
    this.activeSfx = (this.activeSfx || 0) + 1;
    return true;
  }

  /** Na afloop alle nodes van een effect loskoppelen, zodat de audiograaf niet blijft groeien. */
  cleanupAfter(source, nodes) {
    source.onended = () => {
      this.activeSfx = Math.max(0, (this.activeSfx || 0) - 1);
      for (const n of nodes) {
        if (!n) continue;
        try {
          n.disconnect();
        } catch (e) {
          // al losgekoppeld
        }
      }
    };
  }

  /** Verbindt met de effectenbus, eventueel links/rechts geplaatst. */
  toOutput(node, pan = 0) {
    let p = null;
    if (pan && this.ctx.createStereoPanner) {
      p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      node = node.connect(p);
    }
    node.connect(this.sfx);
    return p; // voor het opruimen na afloop
  }

  noiseBurst(start, dur, { freq = 1000, endFreq = null, q = 1, gain = 0.3, type = 'bandpass', pan = 0 } = {}) {
    const ctx = this.ctx;
    if (!this.reserveSfx()) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, start);
    if (endFreq) f.frequency.exponentialRampToValueAtTime(endFreq, start + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    const p = this.toOutput(src.connect(f).connect(g), pan);
    this.cleanupAfter(src, [src, f, g, p]);
    src.start(start, Math.random() * 1.5);
    src.stop(start + dur + 0.05);
  }

  /**
   * @param {string} name
   * @param {object} [opts] { pan: -1..1 (links/rechts), row: 0..8 (voor 'where') }
   */
  play(name, { pan = 0, row = 0, start = 8 } = {}) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + 0.005;
    switch (name) {
      case 'step':
        this.noiseBurst(t, 0.035, { freq: 3200, q: 2, gain: 0.25, pan });
        this.tone(520, t, 0.05, { endFreq: 380, gain: 0.12, pan });
        break;
      case 'blocked': // tegen de rand van het speelveld
        this.tone(110, t, 0.12, { type: 'square', endFreq: 80, gain: 0.12, pan });
        break;
      case 'median': // middenberm: tweetonig belletje
        this.tone(660, t, 0.18, { type: 'triangle', gain: 0.28, pan });
        this.tone(990, t + 0.1, 0.25, { type: 'triangle', gain: 0.25, pan });
        break;
      case 'checkpoint': // megasnelweg: checkpoint gehaald (oplopend drieklankje)
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, t + i * 0.08, 0.2, { type: 'triangle', gain: 0.24, pan }));
        break;
      case 'start': // terug op de startberm
        this.tone(440, t, 0.15, { type: 'triangle', gain: 0.18, pan });
        break;
      case 'sensor': // noncha: er komt iets aan in de strook vóór je (hoog, kort)
        this.tone(1320, t, 0.06, { type: 'sine', gain: 0.22, pan });
        break;
      case 'danger': // noncha: er komt iets aan in jóuw strook (laag, dringend)
        this.tone(440, t, 0.08, { type: 'square', gain: 0.16, pan });
        break;
      case 'where': {
        // Waar sta ik? Toonhoogte = rij (hoger = verder), links/rechts = kolom.
        // 0 = startberm … 8 = overkant (bij minder rijen naar verhouding)
        const steps = ((start - row) / Math.max(1, start)) * 8;
        const f = 330 * 2 ** (steps / 8);
        this.tone(f, t, 0.12, { type: 'sine', gain: 0.3, pan });
        this.tone(f, t + 0.16, 0.12, { type: 'sine', gain: 0.3, pan });
        break;
      }
      case 'finish': // overkant: vrolijk loopje
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, t + i * 0.08, 0.22, { type: 'square', gain: 0.12 }));
        this.tone(1568, t + 0.32, 0.4, { type: 'triangle', gain: 0.18 });
        break;
      case 'levelstart':
        this.tone(392, t, 0.12, { type: 'triangle', gain: 0.18 });
        this.tone(587, t + 0.1, 0.18, { type: 'triangle', gain: 0.18 });
        break;
      case 'hit': // krak + bonk + "boing"
        this.noiseBurst(t, 0.35, { freq: 3500, endFreq: 300, q: 0.7, gain: 0.6, type: 'lowpass' });
        this.tone(140, t, 0.3, { endFreq: 40, gain: 0.6 });
        this.tone(750, t + 0.12, 0.5, { type: 'triangle', endFreq: 160, gain: 0.25 });
        break;
      case 'gameover':
        [392, 330, 262, 196].forEach((f, i) => this.tone(f, t + i * 0.22, 0.3, { type: 'square', gain: 0.1 }));
        break;
      case 'skid': // piepende banden (remmen voor een aanrijding)
        this.noiseBurst(t, 0.6, { freq: 2600, endFreq: 1700, q: 8, gain: 0.35, pan });
        this.tone(1900, t, 0.55, { type: 'sawtooth', endFreq: 1500, gain: 0.05, pan });
        break;
      case 'crash': // klap, blik en glas
        this.noiseBurst(t, 0.7, { freq: 1800, endFreq: 200, q: 0.6, gain: 0.8, type: 'lowpass', pan });
        this.tone(90, t, 0.4, { endFreq: 35, gain: 0.7, pan });
        this.tone(160, t + 0.08, 0.3, { type: 'square', endFreq: 60, gain: 0.25, pan });
        for (let i = 0; i < 6; i++) {
          this.tone(3200 + Math.random() * 2400, t + 0.12 + i * 0.05, 0.08, { type: 'sine', gain: 0.06, pan });
        }
        break;
      case 'collect': // spulletje opgepakt: vrolijke pling
        this.tone(988, t, 0.1, { type: 'triangle', gain: 0.22, pan });
        this.tone(1319, t + 0.08, 0.18, { type: 'triangle', gain: 0.22, pan });
        break;
      case 'jamgo': // file trekt op: korte toeter
        this.tone(415, t, 0.18, { type: 'square', gain: 0.08 });
        this.tone(523, t, 0.18, { type: 'square', gain: 0.06 });
        break;
      case 'transport': // exceptioneel transport: diepe hoorn
        this.tone(110, t, 0.9, { type: 'sawtooth', gain: 0.16, attack: 0.05 });
        this.tone(139, t, 0.9, { type: 'sawtooth', gain: 0.12, attack: 0.05 });
        break;
      case 'bell': // fietsbel: tring-tring
        for (const d of [0, 0.16]) {
          this.tone(2350, t + d, 0.14, { type: 'sine', gain: 0.16, pan });
          this.tone(3120, t + d, 0.1, { type: 'sine', gain: 0.07, pan });
        }
        break;
      case 'ui':
        this.tone(880, t, 0.05, { type: 'triangle', gain: 0.08 });
        break;
      case 'nearmiss': // rakelings: "woesj" langs je heen en een opgelucht piepje omhoog
        this.noiseBurst(t, 0.3, { freq: 900, endFreq: 3200, q: 1.2, gain: 0.35, pan });
        this.tone(660, t + 0.12, 0.16, { type: 'triangle', endFreq: 1320, gain: 0.16 });
        break;
      case 'tick': // rad van fortuin: pinnetje langs de wijzer
        this.noiseBurst(t, 0.02, { freq: 4200, q: 3, gain: 0.3 });
        this.tone(1800, t, 0.025, { type: 'square', gain: 0.05 });
        break;
      case 'wheelgood': // rad: bonus (jackpot-loopje)
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, t + i * 0.07, 0.25, { type: 'triangle', gain: 0.2 }));
        this.tone(1568, t + 0.38, 0.5, { type: 'triangle', gain: 0.2 });
        break;
      case 'wheelbad': // rad: straf ("wah-wah-wah")
        [392, 370, 349].forEach((f, i) => this.tone(f, t + i * 0.28, 0.26, { type: 'sawtooth', gain: 0.09 }));
        this.tone(330, t + 0.84, 0.7, { type: 'sawtooth', endFreq: 300, gain: 0.09 });
        break;
      case 'special': // ?-blok: snel ratelend loopje omhoog
        for (let i = 0; i < 8; i++) this.tone(600 + i * 110, t + i * 0.035, 0.05, { type: 'square', gain: 0.07, pan });
        this.tone(1480, t + 0.3, 0.25, { type: 'triangle', gain: 0.18, pan });
        break;
      case 'shieldhit': // schild vangt de klap op: metalen "ting"
        this.tone(1760, t, 0.5, { type: 'sine', endFreq: 1700, gain: 0.25 });
        this.tone(2640, t, 0.35, { type: 'sine', gain: 0.1 });
        this.noiseBurst(t, 0.08, { freq: 5000, q: 2, gain: 0.25 });
        break;
      case 'ram': // RAM-rijder komt eraan: zware toeter
        this.tone(147, t, 0.35, { type: 'sawtooth', gain: 0.14, pan });
        this.tone(185, t, 0.35, { type: 'sawtooth', gain: 0.1, pan });
        this.tone(147, t + 0.45, 0.6, { type: 'sawtooth', gain: 0.14, pan });
        this.tone(185, t + 0.45, 0.6, { type: 'sawtooth', gain: 0.1, pan });
        break;
      case 'bmw': // BMW-rijder: korte felle toeter en een gierende motor
        this.tone(520, t, 0.09, { type: 'square', gain: 0.1, pan });
        this.tone(520, t + 0.13, 0.09, { type: 'square', gain: 0.1, pan });
        this.tone(160, t + 0.2, 0.6, { type: 'sawtooth', endFreq: 420, gain: 0.08, pan });
        break;
      case 'candy': // FREE CANDY-busje: speeldoosdeuntje
        [784, 659, 784, 659, 698, 587, 523].forEach((f, i) => this.tone(f, t + i * 0.16, 0.22, { type: 'sine', gain: 0.14, pan }));
        break;
      case 'ramrev': // vol gas: brullende V8
        this.tone(70, t, 0.9, { type: 'sawtooth', endFreq: 210, gain: 0.2, pan });
        this.tone(105, t, 0.9, { type: 'square', endFreq: 300, gain: 0.07, pan });
        this.noiseBurst(t, 0.8, { freq: 300, endFreq: 900, q: 0.8, gain: 0.3, type: 'lowpass', pan });
        break;
      case 'specialend': // special voorbij: kort piepje omlaag
        this.tone(880, t, 0.12, { type: 'triangle', endFreq: 520, gain: 0.12 });
        break;
      default:
        break;
    }
  }

  /** Weergeluid: regen ruist zachtjes (alleen tijdens het spelen). */
  setWeather(weather) {
    if (!this.ready) return;
    const want = weather === 'rain';
    if (want === !!this.rain) return;
    const now = this.ctx.currentTime;
    if (want) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.07, now + 1);
      src.connect(hp).connect(g).connect(this.master);
      src.start(now);
      this.rain = { src, g };
      src.onended = () => [src, hp, g].forEach((n) => n.disconnect());
    } else {
      this.rain.g.gain.setTargetAtTime(0.0001, now, 0.3);
      this.rain.src.stop(now + 1.5);
      this.rain = null;
    }
  }

  /** Geluidstest: een auto die in ±2,5 s van links naar rechts langsrijdt. */
  playPassBy() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const v = { type: 'car', x: 0, length: 1.5, speed: 4 };
    const voice = this.createVoice(v, this.sfx);
    const dur = 2.6;
    voice.gain.gain.setValueAtTime(0.0001, now);
    voice.gain.gain.exponentialRampToValueAtTime(0.9, now + dur / 2);
    voice.gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    if (voice.pan) {
      voice.pan.pan.setValueAtTime(-1, now);
      voice.pan.pan.linearRampToValueAtTime(1, now + dur);
    }
    const f = voice.osc.frequency.value;
    voice.osc.frequency.setValueAtTime(f * 1.25, now);
    voice.osc.frequency.linearRampToValueAtTime(f * 0.8, now + dur);
    for (const s of [voice.osc, voice.lfo, voice.sub, voice.noise]) s.stop(now + dur + 0.1);
    // Daarna alles loskoppelen
    voice.osc.onended = () => voice.nodes.forEach((n) => n.disconnect());
  }

  // --- Motorgeluiden ----------------------------------------------------------------
  //
  // Een VASTE pool van stemmen die steeds de dichtstbijzijnde voertuigen volgen. Vroeger kreeg
  // elk voertuig eigen audio-nodes (7–15 stuks) die na het wegrijden bleven hangen in de
  // audiograaf; na een lesuur waren dat er duizenden, waardoor oudere browsers (digiborden)
  // steeds trager werden en het geluid uiteindelijk wegviel. Nu worden er tijdens het spelen
  // geen nodes meer aangemaakt of weggegooid.

  /**
   * Per frame: de dichtstbijzijnde voertuigen aan de vaste stemmen koppelen en bijsturen.
   * @param {object} traffic  Traffic-object met lanes
   * @param {{x: number, row: number}|null} listener  positie van de speler (vakjes; x = midden)
   * @param {number} level  0 = stil, 0.35 = normale modus, 1 = noncha
   */
  updateTraffic(traffic, listener, level) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (level !== this.engineLevel) {
      this.engineLevel = level;
      this.engines.gain.setTargetAtTime(level, now, 0.15);
      this.sirens.gain.setTargetAtTime(level > 0 ? 0.9 : 0, now, 0.15);
    }
    if (level === 0 || !listener || !this.ready) {
      if (this.voices.size) this.stopAll();
      return;
    }
    if (!this.pool) this.buildPool();

    // Hoorbare voertuigen, dichtstbijzijnde eerst
    const heard = [];
    const sirens = [];
    for (const lane of traffic.lanes) {
      for (const v of lane.vehicles) {
        const dx = v.x + v.length / 2 - listener.x;
        const adx = Math.abs(dx);
        if (adx <= HEAR_RANGE + v.length / 2) heard.push({ v, lane, dx, d: adx + Math.abs(lane.row - listener.row) * 1.3 });
        if (v.emergency && (ENGINES[v.type] || {}).siren && adx <= SIREN_RANGE + v.length / 2) sirens.push({ v, lane, dx, d: adx });
      }
    }
    heard.sort((a, b) => a.d - b.d);
    sirens.sort((a, b) => a.d - b.d);
    this.assign(this.pool, heard.slice(0, this.pool.length), (voice, h) => this.steer(voice, h.v, h.lane, h.dx, listener, now), now);
    this.assign(this.sirenPool, sirens.slice(0, this.sirenPool.length), (voice, h) => this.steerSiren(voice, h.v, h.lane, h.dx, listener, now), now);

    // Voor tests/compatibiliteit: welk voertuig heeft nu een stem
    this.voices.clear();
    for (const voice of this.pool) if (voice.vehicle) this.voices.set(voice.vehicle, voice);
  }

  /** Koppel voertuigen aan stemmen; een voertuig houdt zo lang mogelijk dezelfde stem. */
  assign(pool, wanted, steerFn, now) {
    const keep = new Set(wanted.map((h) => h.v));
    for (const voice of pool) {
      if (voice.vehicle && !keep.has(voice.vehicle)) {
        voice.vehicle = null;
        voice.gain.gain.setTargetAtTime(0.0001, now, 0.06);
      }
    }
    for (const h of wanted) {
      let voice = pool.find((p) => p.vehicle === h.v);
      if (!voice) {
        voice = pool.find((p) => !p.vehicle);
        if (!voice) continue;
        voice.vehicle = h.v;
        if (pool === this.pool) this.retune(voice, h.v);
        else voice.sirenType = null; // sirene: toonhoogtes opnieuw zetten in steerSiren
      }
      steerFn(voice, h);
    }
  }

  buildPool() {
    this.pool = [];
    for (let i = 0; i < POOL_SIZE; i++) this.pool.push(this.createVoice({ type: 'car' }));
    this.sirenPool = [];
    for (let i = 0; i < SIREN_POOL_SIZE; i++) this.sirenPool.push(this.createSiren());
  }

  /**
   * Eén herbruikbare motorstem: altijd dezelfde nodes; klank per voertuigtype via retune().
   * @param {AudioNode} [bus] waar de stem op aansluit (standaard de motorbus)
   */
  createVoice(v, bus = this.engines) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 1.5;
    // Ratel (tremolo): blokgolf-LFO op het volume van de toon; diepte 0 = uit
    const trem = ctx.createGain();
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    const depth = ctx.createGain();
    lfo.connect(depth).connect(trem.gain);
    // Extra lage brom (vrachtwagen); volume 0 = uit
    const sub = ctx.createOscillator();
    sub.type = 'square';
    const subGain = ctx.createGain();
    sub.connect(subGain).connect(lp);
    // Ruis (banden/wind)
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.9;
    const noiseGain = ctx.createGain();

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    osc.connect(lp).connect(trem).connect(gain);
    noise.connect(bp).connect(noiseGain).connect(gain);
    if (pan) gain.connect(pan).connect(bus);
    else gain.connect(bus);

    osc.start(now);
    lfo.start(now);
    sub.start(now);
    noise.start(now, Math.random() * 1.8);
    const voice = { osc, lp, trem, lfo, depth, sub, subGain, noise, bp, noiseGain, gain, pan, vehicle: null, spec: null, detune: 1 };
    voice.nodes = [osc, lp, trem, lfo, depth, sub, subGain, noise, bp, noiseGain, gain, pan].filter(Boolean);
    this.retune(voice, v);
    return voice;
  }

  /** Stem instellen op de klank van dit voertuigtype. */
  retune(voice, v) {
    const spec = ENGINES[v.type] || ENGINES.car;
    if (v.detune === undefined) v.detune = 0.9 + Math.random() * 0.2; // elk voertuig klinkt net anders
    voice.spec = spec;
    voice.detune = v.detune;
    voice.rang = false;
    const now = this.ctx.currentTime;
    if (voice.osc.type !== spec.wave) voice.osc.type = spec.wave;
    voice.osc.frequency.setValueAtTime(spec.freq * voice.detune, now);
    voice.lp.frequency.setValueAtTime(spec.lp, now);
    voice.bp.frequency.setValueAtTime(spec.noise, now);
    voice.noiseGain.gain.setValueAtTime(spec.noiseGain, now);
    voice.trem.gain.setValueAtTime(spec.tremolo ? 0.6 : 1, now);
    voice.depth.gain.setValueAtTime(spec.tremolo ? 0.4 : 0, now);
    voice.lfo.frequency.setValueAtTime((spec.tremolo || 1) * voice.detune, now);
    voice.subGain.gain.setValueAtTime(spec.sub ? 0.5 : 0, now);
    voice.sub.frequency.setValueAtTime((spec.freq / 2) * voice.detune, now);
  }

  /** Herbruikbare tweetoonsirene (blokgolf-LFO wisselt tussen lo en hi). */
  createSiren() {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'square';
    const lfo = ctx.createOscillator();
    lfo.type = 'square';
    const depth = ctx.createGain();
    lfo.connect(depth).connect(osc.frequency);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    osc.connect(tone).connect(gain);
    if (pan) gain.connect(pan).connect(this.sirens);
    else gain.connect(this.sirens);
    osc.start(now);
    lfo.start(now);
    return { osc, lfo, depth, gain, pan, vehicle: null, nodes: [osc, lfo, depth, tone, gain, pan].filter(Boolean) };
  }

  steer(voice, v, lane, dx, listener, now) {
    const { spec } = voice;
    const rows = Math.abs(lane.row - listener.row);
    const dist = Math.hypot(dx, rows * 1.3);
    // Hard dichtbij, snel zachter met afstand
    const vol = spec.gain / (1 + (dist / 2.2) ** 2);
    // Verdere rijstroken klinken doffer, zodat "deze strook" en "de volgende" te onderscheiden zijn
    const muffle = 1 / (1 + rows * 0.6);
    // Doppler: naderend = hoger, wegrijdend = lager
    const approach = dist > 0.01 ? (-dx / dist) * lane.dir * v.speed : 0;
    const doppler = Math.min(1.5, Math.max(0.7, 1 / (1 - approach / SOUND_SPEED)));
    const rev = 0.85 + v.speed * 0.05; // sneller = hoger toerental

    voice.gain.gain.setTargetAtTime(Math.max(0.0001, vol), now, SMOOTH);
    voice.osc.frequency.setTargetAtTime(spec.freq * voice.detune * rev * doppler, now, SMOOTH);
    voice.lp.frequency.setTargetAtTime(spec.lp * muffle * doppler, now, SMOOTH);
    voice.bp.frequency.setTargetAtTime(spec.noise * muffle * doppler, now, SMOOTH);
    if (voice.pan) voice.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, dx / 5)), now, SMOOTH);
    if (spec.bell && !v.rang && dist < 2.2 && approach > 0) {
      // Fietser vlak bij je: tring-tring (één keer per fiets)
      v.rang = true;
      this.play('bell', { pan: Math.max(-1, Math.min(1, dx / 4)) });
    }
  }

  steerSiren(voice, v, lane, dx, listener, now) {
    const spec = ENGINES[v.type] || ENGINES.police;
    if (voice.sirenType !== v.type) {
      // Andere hulpdienst: andere toonhoogtes en tempo
      voice.sirenType = v.type;
      const { lo, hi, rate } = spec.siren;
      voice.osc.frequency.setValueAtTime((lo + hi) / 2, now);
      voice.depth.gain.setValueAtTime((hi - lo) / 2, now);
      voice.lfo.frequency.setValueAtTime(rate, now);
    }
    const rows = Math.abs(lane.row - listener.row);
    const dist = Math.hypot(dx, rows * 1.3);
    const approach = dist > 0.01 ? (-dx / dist) * lane.dir * v.speed : 0;
    const doppler = Math.min(1.5, Math.max(0.7, 1 / (1 - approach / SOUND_SPEED)));
    // Van ver al hoorbaar, dichtbij hard; hoger als hij nadert (doppler)
    voice.gain.gain.setTargetAtTime(Math.max(0.0001, 0.45 / (1 + (dist / 8) ** 2)), now, SMOOTH);
    voice.osc.detune.setTargetAtTime(1200 * Math.log2(doppler), now, SMOOTH);
    if (voice.pan) voice.pan.pan.setTargetAtTime(Math.max(-1, Math.min(1, dx / 6)), now, SMOOTH);
  }

  /** Alle stemmen stil (menu, pauze); de nodes blijven bestaan voor hergebruik. */
  stopAll() {
    const now = this.ctx.currentTime;
    for (const voice of (this.pool || []).concat(this.sirenPool || [])) {
      voice.vehicle = null;
      voice.gain.gain.setTargetAtTime(0.0001, now, 0.08);
    }
    this.voices.clear();
  }

  // --- Bewaking: geluid dat stilvalt weer aan de praat krijgen ---------------------------

  /**
   * Elke frame aanroepen. Is de AudioContext geschorst of onderbroken, dan proberen we hem te
   * hervatten; loopt de tijd niet meer door (audioapparaat weg, browser gaf op), dan bouwen we
   * een nieuwe context op. Alleen na een eerdere gebruikersactie (autoplay-regels).
   */
  keepAlive() {
    if (!this.ctx || (typeof document !== 'undefined' && document.hidden)) return;
    const wall = Date.now();
    if (wall - (this.lastCheck || 0) < 1000) return;
    this.lastCheck = wall;
    const state = this.ctx.state;
    const activated = !navigator.userActivation || navigator.userActivation.hasBeenActive;
    if (state === 'closed') {
      this.rebuild();
      return;
    }
    if (state !== 'running') {
      if (activated) this.ctx.resume().catch(() => {});
      this.frozenFor = 0;
      return;
    }
    // Loopt de audioklok nog?
    const t = this.ctx.currentTime;
    if (this.lastTime !== undefined && t === this.lastTime) this.frozenFor = (this.frozenFor || 0) + 1;
    else this.frozenFor = 0;
    this.lastTime = t;
    if (this.frozenFor >= 3 && activated) this.rebuild();
  }

  /** Nieuwe AudioContext (de oude is dood); alle stemmen en bussen opnieuw. */
  rebuild() {
    const old = this.ctx;
    this.ctx = null;
    this.pool = null;
    this.sirenPool = null;
    this.rain = null;
    this.voices.clear();
    this.engineLevel = 0;
    this.frozenFor = 0;
    this.lastTime = undefined;
    this.rebuilds = (this.rebuilds || 0) + 1;
    try {
      if (old && old.state !== 'closed') old.close();
    } catch (e) {
      // al gesloten
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    try {
      this.ctx = new AC();
    } catch (e) {
      this.ctx = null;
      return;
    }
    this.build();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  /** Huidig geluidsniveau (RMS), voor tests. */
  level() {
    if (!this.analyser) return 0;
    const buf = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (const x of buf) sum += x * x;
    return Math.sqrt(sum / buf.length);
  }
}
