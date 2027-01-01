/* ============================================================
   PROCEDURAL WEB AUDIO — REAL PAPER & HARDCOVER FOLEY
   Fara fisiere audio externe; sunet cald, organic de hartie
   ============================================================ */

class BookSoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.noiseBuffer = null;
  }

  ensureContext() {
    if (!this.enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.noiseBuffer && this.ctx) {
      const len = this.ctx.sampleRate * 1.2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        // Soft pink-tinted paper grain noise
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.18) * 1.2;
      }
      this.noiseBuffer = buf;
    }
    return this.ctx;
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
  }

  playPageTurn(speedFactor = 1) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const dur = Math.max(0.24, Math.min(0.48, 0.36 / Math.max(0.65, speedFactor)));

    // Layer 1: Crisp paper slide (bandpass sweep)
    const src1 = ctx.createBufferSource();
    src1.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(3200, now + dur * 0.42);
    bp.frequency.exponentialRampToValueAtTime(1100, now + dur);
    bp.Q.value = 1.4;

    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 650;

    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, now);
    g1.gain.linearRampToValueAtTime(0.11, now + dur * 0.18);
    g1.gain.exponentialRampToValueAtTime(0.055, now + dur * 0.62);
    g1.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src1.connect(bp).connect(hp).connect(g1).connect(ctx.destination);
    src1.start(now, Math.random() * 0.3, dur + 0.05);

    // Layer 2: Soft settling brush at landing
    const src2 = ctx.createBufferSource();
    src2.buffer = this.noiseBuffer;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(900, now + dur * 0.55);
    lp.frequency.exponentialRampToValueAtTime(320, now + dur * 1.05);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, now + dur * 0.55);
    g2.gain.linearRampToValueAtTime(0.065, now + dur * 0.75);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + dur * 1.08);

    src2.connect(lp).connect(g2).connect(ctx.destination);
    src2.start(now + dur * 0.52, Math.random() * 0.4, dur * 0.65);
  }

  playPaperRustle() {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(2400, now);
    bp.Q.value = 2.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.032, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(now, Math.random() * 0.5, 0.16);
  }

  playCoverThud(isOpening = true) {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // Warm wooden/leather resonance thump
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(isOpening ? 115 : 135, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.18);

    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, now);
    og.gain.linearRampToValueAtTime(isOpening ? 0.09 : 0.15, now + 0.015);
    og.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);

    osc.connect(og).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.24);

    // Leather & spine creak/whoosh
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = ctx.createBiquadFilter();
    lp.type = "bandpass";
    lp.frequency.setValueAtTime(isOpening ? 950 : 620, now);
    lp.Q.value = 0.9;

    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.08, now + 0.07);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    src.connect(lp).connect(ng).connect(ctx.destination);
    src.start(now, Math.random() * 0.2, 0.36);
  }
}

window.bookAudio = new BookSoundEngine();

// Unlock Web Audio cleanly on first user gesture (required by iOS Safari)
["touchstart", "click"].forEach((evt) => {
  window.addEventListener(
    evt,
    () => {
      if (window.bookAudio && window.bookAudio.enabled) {
        window.bookAudio.ensureContext();
      }
    },
    { once: true, passive: true }
  );
});
