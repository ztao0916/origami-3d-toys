const NOISE_DURATION_S = 1.2;
const DEFAULT_SAMPLE_RATE = 44100;
const MAX_FOLD_VOICES = 8;
const MIN_FOLD_SPACING_S = 0.022;
const MAX_STAGGER_LOOKAHEAD_S = 0.14;
const MAX_PAN = 0.65;

/**
 * Procedural Web Audio synthesizer for crisp matte cardstock folding,
 * unfolding, and subtle paper-footstep foley. Zero external audio assets.
 */
export class PaperAudio {
  constructor() {
    this._ctx = null;
    this._compressor = null;
    this._masterGain = null;
    this._unlocked = false;
    this.muted = false;

    this._foldEventsPlayed = 0;
    this._lastPitch = 1.0;
    this._lastFoldTime = -Infinity;
    this._lastStepTime = -Infinity;

    // Pre-allocated voice slot end times to enforce polyphony cap with zero GC.
    this._voiceEndTimes = new Float64Array(MAX_FOLD_VOICES);
    this._gestureBound = false;
    this._onGestureUnlock = null;

    // Pre-build reusable 1.2s stereo pink/white paper-fiber noise buffer once.
    this._noiseBuffer = this._createPaperNoiseBuffer(DEFAULT_SAMPLE_RATE);
  }

  /**
   * Builds a stereo 1.2s paper-fiber noise buffer combining Paul Kellet pink noise,
   * light high-frequency fiber sheen, and subtle micro-grain amplitude texture.
   */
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
      // Pink noise filter state (Paul Kellet's refined method)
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

        // Subtle low-rate fiber grain envelope to give matte cardstock texture
        if ((i & 31) === 0) {
          grain = 0.72 + Math.random() * 0.52;
        }

        // Blend warm pink body with crisp white fiber sheen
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

  /**
   * Lazily creates and resumes AudioContext on user interaction, wiring a
   * DynamicsCompressorNode limiter -> masterGain -> destination.
   */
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
   * Returns a MediaStream capturing live synthesized Web Audio for video recording.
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

  /**
   * Allocates one slot in the fixed-size voice ring if under MAX_FOLD_VOICES.
   * Returns true if a voice slot was reserved.
   */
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

  /**
   * Synthesizes a 2-layer cardstock fold or unfold sound:
   * 1) Smooth bandpass cardstock slide/friction sweep
   * 2) Delayed high-bandpass V-fold crease snap/flutter transient
   */
  playFold({ kind = 'unfold', elementCount = 1, distance = 1, pan = 0 } = {}) {
    if (this.muted || !this._ctx || !this._compressor || !this._noiseBuffer) return;
    if (this._ctx.state !== 'running') return;

    const ctx = this._ctx;
    const now = ctx.currentTime;
    const isUnfold = kind !== 'fold';

    // Rate-limit with a tiny stagger so simultaneous multi-tile cascades stay crisp.
    const startTime = Math.max(now, this._lastFoldTime + MIN_FOLD_SPACING_S);
    if (startTime - now > MAX_STAGGER_LOOKAHEAD_S) return;

    const slideDuration = 0.14 + Math.random() * 0.08;
    const snapDelay = 0.035 + Math.random() * 0.030;
    const snapDuration = 0.045;
    const totalEnd = startTime + Math.max(slideDuration, snapDelay + snapDuration);

    if (!this._reserveFoldVoice(startTime, totalEnd)) return;
    this._lastFoldTime = startTime;

    const pitch = (isUnfold ? 1.0 : 0.86) * (0.82 + Math.random() * 0.38);
    this._lastPitch = pitch;
    this._foldEventsPlayed += 1;

    const maxFreq = ctx.sampleRate * 0.45;
    const safeCount = Math.max(1, Number.isFinite(elementCount) ? elementCount : 1);
    const safeDist = Math.max(0, Number.isFinite(distance) ? distance : 1);
    const countGain = Math.min(1.28, 0.88 + Math.log2(safeCount) * 0.14);
    const distGain = Math.max(0.35, Math.min(1.0, 1 / (1 + Math.max(0, safeDist - 1) * 0.22)));
    const kindGain = isUnfold ? 1.0 : 0.78;
    const level = 0.24 * countGain * distGain * kindGain;

    const clampedPan = Math.max(-MAX_PAN, Math.min(MAX_PAN, Number.isFinite(pan) ? pan : 0));
    let outputNode = this._compressor;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(clampedPan, startTime);
      panner.connect(this._compressor);
      outputNode = panner;
    }

    // Layer 1: Cardstock slide / friction
    const slideSrc = ctx.createBufferSource();
    slideSrc.buffer = this._noiseBuffer;
    slideSrc.loop = true;
    slideSrc.playbackRate.setValueAtTime(0.85 * pitch, startTime);

    const slideFilter = ctx.createBiquadFilter();
    slideFilter.type = 'bandpass';
    slideFilter.Q.setValueAtTime(1.8, startTime);
    const sweepStartHz = Math.min(580 * pitch, maxFreq);
    const sweepEndHz = Math.min(1750 * pitch, maxFreq);
    slideFilter.frequency.setValueAtTime(sweepStartHz, startTime);
    slideFilter.frequency.exponentialRampToValueAtTime(
      Math.max(40, sweepEndHz),
      startTime + slideDuration
    );

    const slideGain = ctx.createGain();
    const slideAttack = 0.016;
    slideGain.gain.setValueAtTime(0.0001, startTime);
    slideGain.gain.linearRampToValueAtTime(level, startTime + slideAttack);
    slideGain.gain.exponentialRampToValueAtTime(0.0001, startTime + slideDuration);

    slideSrc.connect(slideFilter);
    slideFilter.connect(slideGain);
    slideGain.connect(outputNode);

    slideSrc.start(startTime, Math.random() * (NOISE_DURATION_S - 0.1));
    slideSrc.stop(startTime + slideDuration + 0.02);

    // Layer 2: Crease snap / flutter transient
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
    const snapPeak = level * 0.72;
    snapGain.gain.setValueAtTime(0.0001, snapStart);
    snapGain.gain.linearRampToValueAtTime(snapPeak, snapStart + 0.004);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, snapStart + snapDuration);

    snapSrc.connect(snapFilter);
    snapFilter.connect(snapGain);
    snapGain.connect(outputNode);

    snapSrc.start(snapStart, Math.random() * (NOISE_DURATION_S - 0.1));
    snapSrc.stop(snapStart + snapDuration + 0.02);
  }

  /**
   * Gentle, tiny paper-footstep tap on grass/path or resonant wooden bridge.
   */
  playStep(onBridge = false) {
    if (this.muted || !this._ctx || !this._compressor || !this._noiseBuffer) return;
    if (this._ctx.state !== 'running') return;

    const ctx = this._ctx;
    const now = ctx.currentTime;
    if (now - this._lastStepTime < 0.035) return;
    this._lastStepTime = now;

    const pitch = 0.9 + Math.random() * 0.22;
    const duration = 0.032;
    const maxFreq = ctx.sampleRate * 0.45;

    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = true;
    src.playbackRate.setValueAtTime(pitch, now);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.055, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    if (onBridge) {
      const woodBody = ctx.createBiquadFilter();
      woodBody.type = 'bandpass';
      woodBody.frequency.setValueAtTime(Math.min(620 * pitch, maxFreq), now);
      woodBody.Q.setValueAtTime(4.5, now);

      const woodTap = ctx.createBiquadFilter();
      woodTap.type = 'bandpass';
      woodTap.frequency.setValueAtTime(Math.min(1400 * pitch, maxFreq), now);
      woodTap.Q.setValueAtTime(3.5, now);

      const bodyGain = ctx.createGain();
      bodyGain.gain.setValueAtTime(0.65, now);

      const tapGain = ctx.createGain();
      tapGain.gain.setValueAtTime(0.45, now);

      src.connect(woodBody);
      src.connect(woodTap);
      woodBody.connect(bodyGain);
      woodTap.connect(tapGain);
      bodyGain.connect(env);
      tapGain.connect(env);
    } else {
      const grassFilter = ctx.createBiquadFilter();
      grassFilter.type = 'bandpass';
      grassFilter.frequency.setValueAtTime(Math.min(950 * pitch, maxFreq), now);
      grassFilter.Q.setValueAtTime(2.2, now);

      src.connect(grassFilter);
      grassFilter.connect(env);
    }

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
      lastPitch: this._lastPitch,
    };
  }
}
