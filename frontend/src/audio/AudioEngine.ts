/**
 * Fully procedural audio: no files to load. Ambient pad, engine hum, lasers,
 * explosions and UI chimes are all synthesised with the Web Audio API.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = true;
  private lastThrottle = -1;
  started = false;

  init() {
    if (this.started) {
      void this.ctx?.resume();
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.started = true;

    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    this.noiseBuffer = this.makeNoise(2);
    this.buildAmbient();
    this.buildEngine();
  }

  private makeNoise(seconds: number) {
    const ctx = this.ctx!;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private buildAmbient() {
    const ctx = this.ctx!;
    const bus = ctx.createGain();
    bus.gain.value = 0.0;
    bus.gain.setTargetAtTime(0.5, ctx.currentTime, 3);
    bus.connect(this.master!);

    // Slow chord pad: root, fifth, octave, ninth. Deep violet vibes.
    const notes = [55, 82.41, 110, 123.47, 164.81];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = f;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.05 + i * 0.023;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = f * 0.004;
      lfo.connect(lfoGain).connect(osc.detune);
      const g = ContextGain(ctx, 0.05 / (i + 1));
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 500;
      osc.connect(lp).connect(g).connect(bus);
      osc.start();
      lfo.start();
      // Gentle swell
      const swell = ctx.createOscillator();
      swell.frequency.value = 0.03 + i * 0.011;
      const swellGain = ctx.createGain();
      swellGain.gain.value = 0.02;
      swell.connect(swellGain).connect(g.gain);
      swell.start();
    });

    // Solar wind: filtered noise with a wandering bandpass.
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 220;
    bp.Q.value = 0.8;
    const wg = ContextGain(ctx, 0.035);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 120;
    lfo.connect(lfoG).connect(bp.frequency);
    wind.connect(bp).connect(wg).connect(bus);
    wind.start();
    lfo.start();

    // Occasional sparkle: a very soft high bell every few seconds.
    const sparkle = () => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime;
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      const scale = [880, 987.77, 1174.66, 1318.51, 1567.98, 1760];
      o.frequency.value = scale[Math.floor(Math.random() * scale.length)];
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.025, t + 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
      o.connect(g).connect(bus);
      o.start(t);
      o.stop(t + 3.6);
      setTimeout(sparkle, 4000 + Math.random() * 7000);
    };
    setTimeout(sparkle, 3000);
  }

  private buildEngine() {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 180;
    this.engineFilter.Q.value = 1.2;
    this.engineGain = ContextGain(ctx, 0.0);
    src.connect(this.engineFilter).connect(this.engineGain).connect(this.master!);
    src.start();

    this.subOsc = ctx.createOscillator();
    this.subOsc.type = 'sawtooth';
    this.subOsc.frequency.value = 48;
    const subLp = ctx.createBiquadFilter();
    subLp.type = 'lowpass';
    subLp.frequency.value = 120;
    this.subGain = ContextGain(ctx, 0.0);
    this.subOsc.connect(subLp).connect(this.subGain).connect(this.master!);
    this.subOsc.start();
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.15);
    if (!m) void this.ctx.resume();
  }

  setThrottle(throttle: number, boost: boolean) {
    if (!this.ctx || !this.engineGain || !this.engineFilter || !this.subGain || !this.subOsc) return;
    const v = Math.min(1, throttle + (boost ? 0.3 : 0));
    if (Math.abs(v - this.lastThrottle) < 0.01) return;
    this.lastThrottle = v;
    const t = this.ctx.currentTime;
    this.engineFilter.frequency.setTargetAtTime(150 + v * 1400, t, 0.12);
    this.engineGain.gain.setTargetAtTime(0.01 + v * 0.11, t, 0.12);
    this.subGain.gain.setTargetAtTime(v * 0.08, t, 0.12);
    this.subOsc.frequency.setTargetAtTime(40 + v * 36, t, 0.2);
  }

  playLaser() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(1100, t);
    o.frequency.exponentialRampToValueAtTime(220, t + 0.13);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.16);
  }

  playExplosion() {
    if (!this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, t);
    lp.frequency.exponentialRampToValueAtTime(80, t + 0.5);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.35, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    src.connect(lp).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + 0.6);
  }

  /** Hull bump: a short low thud with a bit of noise. */
  playBump(strength = 1) {
    if (!this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime;
    const v = Math.min(1, Math.max(0.2, strength));
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(35, t + 0.25);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.35 * v, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.32);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.12 * v, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(lp).connect(ng).connect(this.master!);
    src.start(t);
    src.stop(t + 0.15);
  }

  private chime(freqs: number[], step: number, vol = 0.07, type: OscillatorType = 'sine') {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    freqs.forEach((f, i) => {
      const t = t0 + i * step;
      const o = this.ctx!.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + step * 2.5);
      o.connect(g).connect(this.master!);
      o.start(t);
      o.stop(t + step * 2.6);
    });
  }

  /** Docking chime built on the world's own root note: root, major third, fifth. */
  playDock(root = 523.25) {
    this.chime([root, root * 1.25, root * 1.5], 0.11);
  }

  /** Orbit capture: a soft two-note call on the world's note. */
  playOrbitEntry(root = 523.25) {
    this.chime([root * 0.75, root], 0.16, 0.06, 'triangle');
  }

  /** Flyby swell: a quiet tone that rises into the world's note as it fills the screen. */
  playFlyby(root = 523.25) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(root * 0.5, t);
    o.frequency.exponentialRampToValueAtTime(root, t + 1.1);
    const o2 = this.ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(root * 0.5, t);
    o2.frequency.exponentialRampToValueAtTime(root * 1.5, t + 1.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.05, t + 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    const g2 = this.ctx.createGain();
    g2.gain.value = 0.35;
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(this.master!);
    o.start(t);
    o2.start(t);
    o.stop(t + 1.9);
    o2.stop(t + 1.9);
  }

  /** Ore fragment pickup: a quick bright tick. */
  playPickup(index = 0) {
    const base = 880 * Math.pow(2, (index % 5) / 12);
    this.chime([base, base * 1.5], 0.05, 0.05, 'triangle');
  }

  private warpOsc: OscillatorNode | null = null;
  private warpGain: GainNode | null = null;

  /** Rising charge tone while Shift is held; `level` is 0..1. */
  setWarpCharge(level: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (level <= 0) {
      if (this.warpOsc && this.warpGain) {
        this.warpGain.gain.setTargetAtTime(0, t, 0.08);
        const osc = this.warpOsc;
        osc.stop(t + 0.4);
        this.warpOsc = null;
        this.warpGain = null;
      }
      return;
    }
    if (!this.warpOsc) {
      this.warpOsc = this.ctx.createOscillator();
      this.warpOsc.type = 'sawtooth';
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 600;
      this.warpGain = ContextGain(this.ctx, 0);
      this.warpOsc.connect(lp).connect(this.warpGain).connect(this.master!);
      this.warpOsc.start(t);
    }
    this.warpOsc.frequency.setTargetAtTime(60 + level * level * 420, t, 0.05);
    this.warpGain!.gain.setTargetAtTime(0.02 + level * 0.07, t, 0.05);
  }

  /** The jump: a noise sweep up and a bass drop at the end. */
  playWarp(seconds = 1.4) {
    if (!this.ctx || !this.noiseBuffer) return;
    this.setWarpCharge(0);
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.5;
    bp.frequency.setValueAtTime(200, t);
    bp.frequency.exponentialRampToValueAtTime(5000, t + seconds * 0.6);
    bp.frequency.exponentialRampToValueAtTime(120, t + seconds);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + seconds * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.2);
    src.connect(bp).connect(g).connect(this.master!);
    src.start(t);
    src.stop(t + seconds + 0.3);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t + seconds * 0.85);
    o.frequency.exponentialRampToValueAtTime(30, t + seconds + 0.5);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.setValueAtTime(0.35, t + seconds * 0.85);
    og.gain.exponentialRampToValueAtTime(0.0001, t + seconds + 0.7);
    o.connect(og).connect(this.master!);
    o.start(t);
    o.stop(t + seconds + 0.8);
  }

  playBlip() {
    this.chime([1318.51], 0.06, 0.04, 'triangle');
  }

  playArtifact() {
    this.chime([523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98], 0.09, 0.08);
  }

  playLaunch() {
    this.chime([261.63, 329.63, 392, 523.25], 0.12, 0.08, 'triangle');
  }

  /** Someone else just started flying: a soft two-note call. */
  playJoin() {
    this.chime([659.25, 987.77], 0.1, 0.05, 'sine');
  }

  /* ---------------------------------------------- Deep space ---------------------------------------------- */

  private hazardNodes: {
    rumble: GainNode;
    rumbleFilter: BiquadFilterNode;
    sub: OscillatorNode;
    subGain: GainNode;
    whine: OscillatorNode;
    whineGain: GainNode;
    crackle: GainNode;
    roar: GainNode;
    roarFilter: BiquadFilterNode;
    shimmer: GainNode;
  } | null = null;
  private lastHazard = '';
  private crackleTimer = 0;
  private radiationLevel = 0;

  /** Built on first use: rumble and whine (black hole), crackle (radiation), roar (heat), shimmer (wormhole). */
  private buildHazards() {
    const ctx = this.ctx!;
    const noise = () => {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      n.loop = true;
      n.start();
      return n;
    };
    // Black hole: a deep rumble of low noise and a sub tone, with a thin whine that climbs as you fall.
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 90;
    const rumble = ContextGain(ctx, 0);
    noise().connect(rumbleFilter).connect(rumble).connect(this.master!);
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 32;
    const subGain = ContextGain(ctx, 0);
    sub.connect(subGain).connect(this.master!);
    sub.start();
    const whine = ctx.createOscillator();
    whine.type = 'sine';
    whine.frequency.value = 180;
    const whineGain = ContextGain(ctx, 0);
    whine.connect(whineGain).connect(this.master!);
    whine.start();
    // Heat: a roaring band of noise.
    const roarFilter = ctx.createBiquadFilter();
    roarFilter.type = 'bandpass';
    roarFilter.frequency.value = 320;
    roarFilter.Q.value = 0.6;
    const roar = ContextGain(ctx, 0);
    noise().connect(roarFilter).connect(roar).connect(this.master!);
    // Wormhole: two detuned tones beating slowly against each other.
    const shimmer = ContextGain(ctx, 0);
    [392, 396.5, 587.3].forEach((f) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(shimmer);
      o.start();
    });
    shimmer.connect(this.master!);
    // Radiation crackle goes through its own gain; clicks are scheduled in setHazard.
    const crackle = ContextGain(ctx, 0.0);
    crackle.connect(this.master!);
    this.hazardNodes = { rumble, rumbleFilter, sub, subGain, whine, whineGain, crackle, roar, roarFilter, shimmer };
  }

  /** Continuous deep-space sound, each level 0..1. Cheap to call every frame. */
  setHazard(tidal: number, radiation: number, heat: number, worm: number) {
    if (!this.ctx) return;
    const key = `${tidal.toFixed(2)}|${radiation.toFixed(2)}|${heat.toFixed(2)}|${worm.toFixed(2)}`;
    if (key === this.lastHazard) return;
    this.lastHazard = key;
    if (!this.hazardNodes) {
      if (tidal + radiation + heat + worm === 0) return;
      this.buildHazards();
    }
    const h = this.hazardNodes!;
    const t = this.ctx.currentTime;
    h.rumble.gain.setTargetAtTime(tidal * 0.5, t, 0.2);
    h.rumbleFilter.frequency.setTargetAtTime(70 + tidal * 160, t, 0.3);
    h.subGain.gain.setTargetAtTime(tidal * 0.18, t, 0.2);
    h.sub.frequency.setTargetAtTime(32 - tidal * 10, t, 0.4);
    h.whineGain.gain.setTargetAtTime(tidal > 0.3 ? (tidal - 0.3) * 0.05 : 0, t, 0.3);
    h.whine.frequency.setTargetAtTime(180 + tidal * tidal * 900, t, 0.4);
    h.roar.gain.setTargetAtTime(heat * 0.28, t, 0.25);
    h.roarFilter.frequency.setTargetAtTime(260 + heat * 700, t, 0.3);
    h.shimmer.gain.setTargetAtTime(worm * 0.05, t, 0.3);
    this.radiationLevel = radiation;
    if (radiation > 0.02 && !this.crackleTimer) this.crackle();
  }

  /** Geiger-counter clicks, faster and louder with more radiation. */
  private crackle() {
    if (!this.ctx || !this.hazardNodes || this.radiationLevel <= 0.02) {
      this.crackleTimer = 0;
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12 * this.radiationLevel + 0.03, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.012);
    src.connect(hp).connect(g).connect(this.master!);
    src.start(t, Math.random() * 1.5, 0.02);
    const gap = (20 + Math.random() * 160) / (0.2 + this.radiationLevel * 3);
    this.crackleTimer = window.setTimeout(() => this.crackle(), gap);
  }

  /** One pulsar beam sweeping past: a sharp tick with a short ring. */
  pulsarTick(level = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(1800, t);
    o.frequency.exponentialRampToValueAtTime(300, t + 0.05);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.09 * Math.min(1.5, level), t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3200;
    o.connect(lp).connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 0.2);
  }

  /** Thrown home by the wormhole: a rising swirl of tones. */
  playWormhole() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [220, 330, 440].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 6, t + 1.4);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.06 / (i + 1), t + 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(g).connect(this.master!);
      o.start(t);
      o.stop(t + 1.7);
    });
  }

  /**
   * The end of a visit. Black hole: everything slides down into a sub-bass drone as time stretches,
   * then silence. Pulsar: a burst of static and a zap. Star: a roaring burn.
   */
  playDeath(kind: 'blackhole' | 'pulsar' | 'binary' | 'wormhole') {
    if (!this.ctx || !this.noiseBuffer) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const noise = (filterType: BiquadFilterType, from: number, to: number, seconds: number, peak: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.setValueAtTime(from, t);
      f.frequency.exponentialRampToValueAtTime(to, t + seconds);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + seconds * 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      src.connect(f).connect(g).connect(this.master!);
      src.start(t);
      src.stop(t + seconds + 0.1);
    };
    if (kind === 'blackhole') {
      // Time dilation: a falling tone and a sweep that sinks below hearing.
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(14, t + 3.2);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1800, t);
      lp.frequency.exponentialRampToValueAtTime(60, t + 3.2);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.22, t + 0.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
      o.connect(lp).connect(g).connect(this.master!);
      o.start(t);
      o.stop(t + 3.5);
      noise('lowpass', 5000, 40, 3.2, 0.35);
    } else if (kind === 'pulsar') {
      noise('highpass', 1200, 6000, 0.9, 0.5);
      noise('bandpass', 400, 80, 1.4, 0.4);
    } else {
      noise('bandpass', 200, 1800, 1.2, 0.55);
      this.playExplosion();
    }
  }
}

function ContextGain(ctx: AudioContext, v: number) {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

export const audio = new AudioEngine();
