const NOISE_DURATION_S = 1.2;
const DEFAULT_SAMPLE_RATE = 44100;
const MAX_FOLD_VOICES = 8;
const MIN_FOLD_SPACING_S = 0.022;
const MAX_STAGGER_LOOKAHEAD_S = 0.14;
const MAX_PAN = 0.65;

const CHIME_SCALE_HZ = [
  659.25, // Day 1: E5
  783.99, // Day 2: G5
  880.00, // Day 3: A5
  1046.50, // Day 4: C6
  523.25,
  587.33,
  659.25,
  783.99,
];

/**
 * Procedural Web Audio synthesizer combining crisp matte cardstock foley
 * with Christmas music-box tines and delicate metallic sleigh bells.
 */
export class PaperAudio {
  constructor() {
    this._ctx = null;
    this._compressor = null;
    this._masterGain = null;
    this._unlocked = false;
    this.muted = false;

    this._foldEventsPlayed = 0;
    this._chimesPlayed = 0;
    this._bellsPicked = 0;
    this._lastPitch = 1.0;
    this._lastFoldTime = -Infinity;
    this._lastStepTime = -Infinity;

    this._voiceEndTimes = new Float64Array(MAX_FOLD_VOICES);
    this._gestureBound = false;
    this._onGestureUnlock = null;
    this._noiseBuffer = this._createPaperNoiseBuffer(DEFAULT_SAMPLE_RATE);
  }

  _createPaperNoiseBuffer(sampleRate, ctx = null) {
    const length = Math.round(sampleRate * NOISE_DURATION_S);
    let buffer = null;

    try {
      if (ctx && typeof ctx.createBuffer === 'function') {
        buffer = ctx.createBuffer(2, length, sampleRate);
      } else if (typeof AudioBuffer === 'function') {
        buffer = new AudioBuffer({
          numberOfChannels: 2,
          length,
          sampleRate,
        });
      }
    } catch {
      return null;
    }

    if (!buffer) return null;

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      let grain = 0.85;

      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;

        if ((i & 31) === 0) {
          grain = 0.72 + Math.random() * 0.52;
        }

        const sample = (pink * 0.76 + white * 0.24) * grain;
        data[i] = Math.max(-0.95, Math.min(0.95, sample * 0.82));
      }
    }

    return buffer;
  }

  _bindGestureFallback() {
    if (this._gestureBound || typeof window === 'undefined') return;
    this._gestureBound = true;
    this._onGestureUnlock = () => {
      this.unlock();
    };
    window.addEventListener('pointerdown', this._onGestureUnlock, { passive: true });
    window.addEventListener('keydown', this._onGestureUnlock, { passive: true });
  }

  _unbindGestureFallback() {
    if (!this._gestureBound || typeof window === 'undefined' || !this._onGestureUnlock) return;
    window.removeEventListener('pointerdown', this._onGestureUnlock);
    window.removeEventListener('keydown', this._onGestureUnlock);
    this._gestureBound = false;
    this._onGestureUnlock = null;
  }

  unlock() {
    if (typeof window === 'undefined') return Promise.resolve(false);

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return Promise.resolve(false);

    if (!this._ctx) {
      try {
        this._ctx = new AudioCtx();
      } catch {
        return Promise.resolve(false);
      }

      if (!this._noiseBuffer) {
        this._noiseBuffer = this._createPaperNoiseBuffer(
          this._ctx.sampleRate || DEFAULT_SAMPLE_RATE,
          this._ctx
        );
      }

      const compressor = this._ctx.createDynamicsCompressor();
      const now = this._ctx.currentTime;
      compressor.threshold.setValueAtTime(-6, now);
      compressor.knee.setValueAtTime(8, now);
      compressor.ratio.setValueAtTime(8, now);
      compressor.attack.setValueAtTime(0.003, now);
      compressor.release.setValueAtTime(0.12, now);

      const masterGain = this._ctx.createGain();
      masterGain.gain.setValueAtTime(this.muted ? 0 : 1, now);

      compressor.connect(masterGain);
      masterGain.connect(this._ctx.destination);

      this._compressor = compressor;
      this._masterGain = masterGain;
    }

    if (this._ctx.state === 'running') {
      this._unlocked = true;
      this._unbindGestureFallback();
      return Promise.resolve(true);
    }

    this._bindGestureFallback();

    try {
      const resumePromise = this._ctx.resume();
      if (resumePromise && typeof resumePromise.then === 'function') {
        return resumePromise
          .then(() => {
            this._unlocked = this._ctx ? this._ctx.state === 'running' : false;
            if (this._unlocked) this._unbindGestureFallback();
            return this._unlocked;
          })
          .catch(() => false);
      }
    } catch {
      return Promise.resolve(false);
    }

    this._unlocked = this._ctx.state === 'running';
    if (this._unlocked) this._unbindGestureFallback();
    return Promise.resolve(this._unlocked);
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this._masterGain && this._ctx) {
      const now = this._ctx.currentTime;
      this._masterGain.gain.cancelScheduledValues(now);
      this._masterGain.gain.setTargetAtTime(this.muted ? 0 : 1, now, 0.015);
    }
  }

  isMuted() {
    return this.muted;
  }

  /**
   * Returns a MediaStream capturing live synthesized Web Audio for demo recording.
   */
  getCaptureStream() {
    if (!this._ctx || !this._masterGain || typeof this._ctx.createMediaStreamDestination !== 'function') {
      return null;
    }
    if (!this._captureDest) {
      this._captureDest = this._ctx.createMediaStreamDestination();
      this._masterGain.connect(this._captureDest);
    }
    return this._captureDest.stream;
  }

  _reserveFoldVoice(startTime, endTime) {
    let freeIndex = -1;
    for (let i = 0; i < MAX_FOLD_VOICES; i++) {
      if (this._voiceEndTimes[i] <= startTime) {
        freeIndex = i;
        break;
      }
    }
    if (freeIndex === -1) return false;
    this._voiceEndTimes[freeIndex] = endTime;
    return true;
  }

  _makePanOutput(pan, startTime) {
    if (typeof this._ctx.createStereoPanner === 'function') {
      const panner = this._ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-MAX_PAN, Math.min(MAX_PAN, pan || 0)), startTime);
      panner.connect(this._compressor);
      return panner;
    }
    return this._compressor;
  }

  playFold({ kind = 'unfold', day = 1, elementCount = 1, distance = 1, pan = 0 } = {}) {
    if (this.muted || !this._ctx || !this._compressor || !this._noiseBuffer) return;
    if (this._ctx.state !== 'running') return;

    const ctx = this._ctx;
    const now = ctx.currentTime;
    const isUnfold = kind !== 'fold';

    const startTime = Math.max(now, this._lastFoldTime + MIN_FOLD_SPACING_S);
    if (startTime - now > MAX_STAGGER_LOOKAHEAD_S) return;

    const slideDuration = 0.15 + Math.random() * 0.06;
    const snapDelay = 0.035 + Math.random() * 0.025;
    const snapDuration = 0.045;
    const totalEnd = startTime + Math.max(slideDuration, snapDelay + snapDuration);

    if (!this._reserveFoldVoice(startTime, totalEnd)) return;
    this._lastFoldTime = startTime;

    const pitch = (isUnfold ? 1.0 : 0.86) * (0.88 + Math.random() * 0.24);
    this._lastPitch = pitch;
    this._foldEventsPlayed += 1;

    const maxFreq = ctx.sampleRate * 0.45;
    const safeCount = Math.max(1, Number.isFinite(elementCount) ? elementCount : 1);
    const safeDist = Math.max(0, Number.isFinite(distance) ? distance : 1);
    const countGain = Math.min(1.28, 0.9 + Math.log2(safeCount) * 0.14);
    const distGain = Math.max(0.45, Math.min(1.0, 1 / (1 + Math.max(0, safeDist - 1) * 0.16)));
    const kindGain = isUnfold ? 1.0 : 0.78;
    const level = 0.24 * countGain * distGain * kindGain;

    const outputNode = this._makePanOutput(pan, startTime);

    const slideSrc = ctx.createBufferSource();
    slideSrc.buffer = this._noiseBuffer;
    slideSrc.loop = true;
    slideSrc.playbackRate.setValueAtTime(0.85 * pitch, startTime);

    const slideFilter = ctx.createBiquadFilter();
    slideFilter.type = 'bandpass';
    slideFilter.Q.setValueAtTime(1.8, startTime);
    slideFilter.frequency.setValueAtTime(Math.min(580 * pitch, maxFreq), startTime);
    slideFilter.frequency.exponentialRampToValueAtTime(
      Math.max(40, Math.min(1750 * pitch, maxFreq)),
      startTime + slideDuration
    );

    const slideGain = ctx.createGain();
    slideGain.gain.setValueAtTime(0.0001, startTime);
    slideGain.gain.linearRampToValueAtTime(level, startTime + 0.016);
    slideGain.gain.exponentialRampToValueAtTime(0.0001, startTime + slideDuration);

    slideSrc.connect(slideFilter);
    slideFilter.connect(slideGain);
    slideGain.connect(outputNode);
    slideSrc.start(startTime, Math.random() * (NOISE_DURATION_S - 0.1));
    slideSrc.stop(startTime + slideDuration + 0.02);

    const snapStart = startTime + snapDelay;
    const snapSrc = ctx.createBufferSource();
    snapSrc.buffer = this._noiseBuffer;
    snapSrc.loop = true;
    snapSrc.playbackRate.setValueAtTime(0.95 * pitch, snapStart);

    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'bandpass';
    snapFilter.Q.setValueAtTime(3.2, snapStart);
    snapFilter.frequency.setValueAtTime(Math.min(2200 * pitch, maxFreq), snapStart);

    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.0001, snapStart);
    snapGain.gain.linearRampToValueAtTime(level * 0.72, snapStart + 0.004);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, snapStart + snapDuration);

    snapSrc.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(outputNode);
    snapSrc.start(snapStart, Math.random() * (NOISE_DURATION_S - 0.1));
    snapSrc.stop(snapStart + snapDuration + 0.02);

    if (isUnfold) {
      this._triggerMusicBoxAndBell(day, startTime + 0.03, outputNode, 1.0);
    }
  }

  /**
   * Bright playful chime + light paper rustle when poking an opened Day 1-4 building.
   */
  playPokeChime(day = 1, pan = 0) {
    if (this.muted || !this._ctx || !this._compressor) return;
    if (this._ctx.state !== 'running') return;
    const now = this._ctx.currentTime;
    const out = this._makePanOutput(pan, now);
    this._triggerMusicBoxAndBell(day, now, out, 0.92);
  }

  /**
   * Sparkling 3-note sleigh bell arpeggio when picking up one of the 3 golden bells.
   */
  playBellPickup(pan = 0) {
    if (this.muted || !this._ctx || !this._compressor) return;
    if (this._ctx.state !== 'running') return;

    const ctx = this._ctx;
    const now = ctx.currentTime;
    const out = this._makePanOutput(pan, now);
    this._bellsPicked += 1;

    const notes = [1046.5, 1318.5, 1567.98]; // C6 - E6 - G6
    for (let i = 0; i < notes.length; i++) {
      const t = now + i * 0.075;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.14, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.48);

      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.5);
    }

    // Metallic jingle shimmer
    for (const freq of [2950, 4120, 5680]) {
      const bOsc = ctx.createOscillator();
      bOsc.type = 'sine';
      bOsc.frequency.setValueAtTime(freq, now);
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.0001, now);
      bGain.gain.linearRampToValueAtTime(0.032, now + 0.003);
      bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);
      bOsc.connect(bGain);
      bGain.connect(out);
      bOsc.start(now);
      bOsc.stop(now + 0.26);
    }
  }

  playSealedTap(pan = 0) {
    if (this.muted || !this._ctx || !this._compressor || !this._noiseBuffer) return;
    if (this._ctx.state !== 'running') return;

    const ctx = this._ctx;
    const now = ctx.currentTime;
    const outputNode = this._makePanOutput(pan, now);

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(720, now);
    filter.Q.setValueAtTime(2.5, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.11, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);

    src.connect(filter);
    filter.connect(env);
    env.connect(outputNode);
    src.start(now, Math.random() * 0.5);
    src.stop(now + 0.06);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2650, now);
    const bellEnv = ctx.createGain();
    bellEnv.gain.setValueAtTime(0.0001, now);
    bellEnv.gain.linearRampToValueAtTime(0.025, now + 0.002);
    bellEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(bellEnv);
    bellEnv.connect(outputNode);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  _triggerMusicBoxAndBell(day, startTime, outputNode, gainScale = 1.0) {
    const ctx = this._ctx;
    const idx = Math.max(0, (Number(day) || 1) - 1) % CHIME_SCALE_HZ.length;
    const rootHz = CHIME_SCALE_HZ[idx];
    const fifthHz = rootHz * 1.5;

    this._chimesPlayed += 1;

    const playTine = (freq, delay, duration, peak) => {
      const t = startTime + delay;
      const osc1 = ctx.createOscillator();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(freq, t);

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(freq * 2.0, t);

      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.0001, t);
      g1.gain.linearRampToValueAtTime(peak * gainScale, t + 0.005);
      g1.gain.exponentialRampToValueAtTime(0.0001, t + duration);

      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.linearRampToValueAtTime(peak * 0.24 * gainScale, t + 0.003);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + Math.min(0.28, duration * 0.45));

      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(outputNode);
      g2.connect(outputNode);

      osc1.start(t);
      osc2.start(t);
      osc1.stop(t + duration + 0.02);
      osc2.stop(t + duration + 0.02);
    };

    playTine(rootHz, 0.0, 0.72, 0.14);
    playTine(fifthHz, 0.065, 0.68, 0.095);

    const bellPartials = [2480, 3690, 5120];
    for (let i = 0; i < bellPartials.length; i++) {
      const bt = startTime + 0.015 + i * 0.008;
      const bOsc = ctx.createOscillator();
      bOsc.type = 'sine';
      bOsc.frequency.setValueAtTime(bellPartials[i] * (0.97 + Math.random() * 0.06), bt);

      const bGain = ctx.createGain();
      const bPeak = (0.028 / (i + 1)) * gainScale;
      bGain.gain.setValueAtTime(0.0001, bt);
      bGain.gain.linearRampToValueAtTime(bPeak, bt + 0.002);
      bGain.gain.exponentialRampToValueAtTime(0.0001, bt + 0.16);

      bOsc.connect(bGain);
      bGain.connect(outputNode);
      bOsc.start(bt);
      bOsc.stop(bt + 0.18);
    }
  }

  playStep() {
    if (this.muted || !this._ctx || !this._compressor || !this._noiseBuffer) return;
    if (this._ctx.state !== 'running') return;

    const ctx = this._ctx;
    const now = ctx.currentTime;
    if (now - this._lastStepTime < 0.035) return;
    this._lastStepTime = now;

    const pitch = 0.92 + Math.random() * 0.2;
    const duration = 0.036;
    const maxFreq = ctx.sampleRate * 0.45;

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;
    src.playbackRate.setValueAtTime(pitch, now);

    const snowFilter = ctx.createBiquadFilter();
    snowFilter.type = 'bandpass';
    snowFilter.frequency.setValueAtTime(Math.min(1350 * pitch, maxFreq), now);
    snowFilter.Q.setValueAtTime(1.8, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.052, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(snowFilter);
    snowFilter.connect(env);
    env.connect(this._compressor);
    src.start(now, Math.random() * (NOISE_DURATION_S - 0.1));
    src.stop(now + duration + 0.015);
  }

  getStats() {
    const isRunning = this._ctx ? this._ctx.state === 'running' : false;
    return {
      unlocked: this._unlocked || isRunning,
      muted: this.muted,
      foldEventsPlayed: this._foldEventsPlayed,
      chimesPlayed: this._chimesPlayed,
      bellsPicked: this._bellsPicked,
      lastPitch: this._lastPitch,
    };
  }
}
