/**
 * Procedural Web Audio tactical sound engine following audio-design skill:
 * Master limiter -> SFX / Ambience / UI buses with quadratic slider gain mapping.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.ambienceGain = null;
    this.uiGain = null;
    this.limiter = null;

    this.volumes = { master: 0.75, sfx: 0.85, ambience: 0.4, ui: 0.7 };
    this.muted = false;
    this.noiseBuffer = null;
    this.ambienceNode = null;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3.0;
      this.limiter.knee.value = 6.0;
      this.limiter.ratio.value = 12.0;
      this.limiter.attack.value = 0.002;
      this.limiter.release.value = 0.12;
      this.limiter.connect(this.ctx.destination);

      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.limiter);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.masterGain);

      this.ambienceGain = this.ctx.createGain();
      this.ambienceGain.connect(this.masterGain);

      this.uiGain = this.ctx.createGain();
      this.uiGain.connect(this.masterGain);

      this._createNoiseBuffer();
      this._applyVolumes();
      this._startAmbience();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _createNoiseBuffer() {
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr * 1.5, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  setVolume(bus, slider01) {
    this.volumes[bus] = Math.max(0, Math.min(1, slider01));
    this._applyVolumes();
  }

  setMuted(muted) {
    this.muted = !!muted;
    this._applyVolumes();
  }

  _applyVolumes() {
    if (!this.ctx) return;
    const sq = (v) => (this.muted || v <= 0 ? 0 : v * v);
    const t = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(sq(this.volumes.master), t, 0.02);
    this.sfxGain.gain.setTargetAtTime(sq(this.volumes.sfx), t, 0.02);
    this.ambienceGain.gain.setTargetAtTime(sq(this.volumes.ambience), t, 0.02);
    this.uiGain.gain.setTargetAtTime(sq(this.volumes.ui), t, 0.02);
  }

  _startAmbience() {
    if (!this.ctx || this.ambienceNode || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'lowpass';
    bp.frequency.value = 240;

    const g = this.ctx.createGain();
    g.gain.value = 0.25;

    src.connect(bp);
    bp.connect(g);
    g.connect(this.ambienceGain);
    src.start();
    this.ambienceNode = src;
  }

  playGunshot(weaponId, distance = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const atten = distance <= 1 ? 1.0 : Math.max(0.08, 1 / (1 + distance * 0.085));
    const suppressed = weaponId === 'mp5sd';
    const sniper = weaponId === 'ax50';
    const heavy = weaponId === 'mk14' || sniper;

    // Noise burst crack
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = suppressed ? 'bandpass' : 'lowpass';
    const cutoffBase = suppressed ? 1600 : sniper ? 4800 : heavy ? 4200 : 3200;
    const cutoffDist = Math.max(450, cutoffBase / (1 + distance * 0.06));
    filter.frequency.setValueAtTime(cutoffDist, t);
    filter.frequency.exponentialRampToValueAtTime(sniper ? 160 : 280, t + (suppressed ? 0.07 : sniper ? 0.34 : 0.16));

    const ng = this.ctx.createGain();
    const peak = (suppressed ? 0.34 : sniper ? 0.88 : heavy ? 0.72 : 0.56) * atten;
    ng.gain.setValueAtTime(peak, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + (suppressed ? 0.085 : sniper ? 0.38 : heavy ? 0.24 : 0.17));

    noise.connect(filter);
    filter.connect(ng);
    ng.connect(this.sfxGain);
    noise.start(t);
    noise.stop(t + 0.42);

    // Sub punch oscillator
    const osc = this.ctx.createOscillator();
    osc.type = suppressed ? 'sine' : 'triangle';
    const fStart = suppressed ? 165 : sniper ? 105 : heavy ? 135 : weaponId === 'x16' ? 210 : 165;
    osc.frequency.setValueAtTime(fStart * (0.97 + Math.random() * 0.06), t);
    osc.frequency.exponentialRampToValueAtTime(sniper ? 26 : 38, t + (suppressed ? 0.05 : sniper ? 0.24 : 0.11));

    const og = this.ctx.createGain();
    og.gain.setValueAtTime((suppressed ? 0.22 : sniper ? 0.68 : 0.45) * atten, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + (sniper ? 0.26 : 0.12));
    osc.connect(og);
    og.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  playHitmarker(isHeadshot = false, isKill = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isHeadshot ? 1680 : 980, t);
    osc.frequency.exponentialRampToValueAtTime(isHeadshot ? 1120 : 520, t + 0.045);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isHeadshot ? 0.34 : 0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    osc.connect(g);
    g.connect(this.uiGain);
    osc.start(t);
    osc.stop(t + 0.06);

    if (isKill) {
      const kOsc = this.ctx.createOscillator();
      kOsc.type = 'triangle';
      kOsc.frequency.setValueAtTime(isHeadshot ? 2150 : 1420, t + 0.03);
      kOsc.frequency.exponentialRampToValueAtTime(700, t + 0.16);
      const kg = this.ctx.createGain();
      kg.gain.setValueAtTime(0.28, t + 0.03);
      kg.gain.exponentialRampToValueAtTime(0.001, t + 0.17);
      kOsc.connect(kg);
      kg.connect(this.uiGain);
      kOsc.start(t + 0.03);
      kOsc.stop(t + 0.18);
    }
  }

  playFootstep(surface = 'concrete', sprinting = false, distance = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const atten = distance <= 1 ? 1.0 : Math.max(0.05, 1 / (1 + distance * 0.12));

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = surface === 'metal' ? 'bandpass' : 'lowpass';
    const baseFreq = surface === 'metal' ? 720 : surface === 'wood' ? 380 : 280;
    filter.frequency.value = baseFreq * (0.9 + Math.random() * 0.2);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime((sprinting ? 0.19 : 0.11) * atten, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.075);

    noise.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    noise.start(t);
    noise.stop(t + 0.085);

    if (surface === 'metal') {
      const ring = this.ctx.createOscillator();
      ring.type = 'sine';
      ring.frequency.setValueAtTime(310 + Math.random() * 45, t);
      ring.frequency.exponentialRampToValueAtTime(140, t + 0.07);
      const rg = this.ctx.createGain();
      rg.gain.setValueAtTime(0.07 * atten, t);
      rg.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      ring.connect(rg);
      rg.connect(this.sfxGain);
      ring.start(t);
      ring.stop(t + 0.085);
    }
  }

  playSlide() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, t);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.35);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.4);
  }

  playMechanical(kind = 'click') {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    const freq = kind === 'bolt' ? 920 : kind === 'magIn' ? 540 : 680;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, t + 0.045);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  playExplosion(distance = 0, isFlash = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const atten = Math.max(0.15, 1 / (1 + distance * 0.05));

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = isFlash ? 'highpass' : 'lowpass';
    lp.frequency.setValueAtTime(isFlash ? 1600 : 880, t);
    lp.frequency.exponentialRampToValueAtTime(isFlash ? 600 : 95, t + (isFlash ? 0.35 : 0.75));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime((isFlash ? 0.65 : 0.9) * atten, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (isFlash ? 0.45 : 0.95));
    noise.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);
    noise.start(t);
    noise.stop(t + 1.0);

    if (!isFlash) {
      const sub = this.ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(92, t);
      sub.frequency.exponentialRampToValueAtTime(24, t + 0.55);
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(0.75 * atten, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
      sub.connect(sg);
      sg.connect(this.sfxGain);
      sub.start(t);
      sub.stop(t + 0.62);
    } else if (distance < 10) {
      // Brief flashbang ear-ringing sine
      const ring = this.ctx.createOscillator();
      ring.type = 'sine';
      ring.frequency.value = 3850;
      const rg = this.ctx.createGain();
      rg.gain.setValueAtTime(0.12 * atten, t);
      rg.gain.exponentialRampToValueAtTime(0.001, t + 1.6);
      ring.connect(rg);
      rg.connect(this.uiGain);
      ring.start(t);
      ring.stop(t + 1.65);
    }
  }

  playDamageTaken() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.38, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  playUIClick() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(840, t);
    osc.frequency.exponentialRampToValueAtTime(460, t + 0.03);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
    osc.connect(g);
    g.connect(this.uiGain);
    osc.start(t);
    osc.stop(t + 0.04);
  }

  playRoundStinger(won = true) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const notes = won ? [330, 440, 660] : [260, 200, 145];
    notes.forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t + idx * 0.09);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, t + idx * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.09 + 0.28);
      osc.connect(g);
      g.connect(this.uiGain);
      osc.start(t + idx * 0.09);
      osc.stop(t + idx * 0.09 + 0.3);
    });
  }
}
