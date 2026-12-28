import { DJ_TRACKS, UPLOADED_TRACK_URL, type DjState } from '@shared/index.ts';

export type SfxKind =
  | 'pop'
  | 'key'
  | 'unlock'
  | 'cut'
  | 'slice'
  | 'feed'
  | 'smear'
  | 'throw'
  | 'hit'
  | 'gift_send'
  | 'gift_open'
  | 'finale';

export interface AudioSettings {
  musicVolume: number; // 0..1
  sfxVolume: number; // 0..1
  muted: boolean;
}

/**
 * Synchronized local party audio engine:
 * - Track 0..2: Original synthesized Web Audio API music loops (no external files)
 * - Track 3: User-uploaded birthday party MP3 (/assets/aistudio/muc_c97cecc3.mp3)
 * - Independent musicVolume, sfxVolume, and mute settings
 * - Single reusable AudioContext initialized/resumed on first user interaction
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private synthTimer: ReturnType<typeof setInterval> | null = null;
  private synthStep = 0;
  private activeDjState: DjState | null = null;
  private serverOffsetMs = 0;
  private autoplayBlocked = false;
  private settings: AudioSettings = {
    musicVolume: 0.65,
    sfxVolume: 0.75,
    muted: false,
  };
  private spatialGain = 1;
  private onAutoplayBlockedChange?: (blocked: boolean) => void;

  setAutoplayListener(listener: (blocked: boolean) => void): void {
    this.onAutoplayBlockedChange = listener;
  }

  setServerClockOffset(offsetMs: number): void {
    if (Number.isFinite(offsetMs)) {
      this.serverOffsetMs = offsetMs;
    }
  }

  private setAutoplayBlocked(blocked: boolean): void {
    if (this.autoplayBlocked !== blocked) {
      this.autoplayBlocked = blocked;
      this.onAutoplayBlockedChange?.(blocked);
    }
  }

  isAutoplayBlocked(): boolean {
    return this.autoplayBlocked;
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  updateSettings(partial: Partial<AudioSettings>): void {
    this.settings = {
      musicVolume: Math.max(0, Math.min(1, partial.musicVolume ?? this.settings.musicVolume)),
      sfxVolume: Math.max(0, Math.min(1, partial.sfxVolume ?? this.settings.sfxVolume)),
      muted: partial.muted ?? this.settings.muted,
    };
    this.applyVolumeGains();
  }

  setSpatialDistanceGain(factor: number): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(factor) ? factor : 1));
    if (Math.abs(clamped - this.spatialGain) < 0.01) {
      return;
    }
    this.spatialGain = clamped;
    this.applyVolumeGains();
  }

  getSpatialGain(): number {
    return this.spatialGain;
  }

  private applyVolumeGains(): void {
    const effectiveMusic = this.settings.muted ? 0 : this.settings.musicVolume * this.spatialGain;
    const effectiveSfx = this.settings.muted ? 0 : this.settings.sfxVolume;

    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(effectiveMusic * 0.42, this.ctx.currentTime, 0.08);
    }
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(effectiveSfx * 0.55, this.ctx.currentTime, 0.02);
    }
    if (this.audioEl) {
      this.audioEl.volume = Math.max(0, Math.min(1, effectiveMusic * 0.85));
      this.audioEl.muted = this.settings.muted;
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
        this.musicGain = this.ctx.createGain();
        this.sfxGain = this.ctx.createGain();
        this.musicGain.connect(this.ctx.destination);
        this.sfxGain.connect(this.ctx.destination);
        this.applyVolumeGains();
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  private ensureAudioElement(): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.audioEl) {
      try {
        const el = new Audio(UPLOADED_TRACK_URL);
        el.loop = true;
        el.preload = 'metadata';
        el.crossOrigin = 'anonymous';
        this.audioEl = el;
        this.applyVolumeGains();
      } catch {
        return null;
      }
    }
    return this.audioEl;
  }

  /**
   * Called on the first user pointer/keyboard gesture to unlock Web Audio & HTML5 audio.
   */
  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx
        .resume()
        .then(() => {
          this.setAutoplayBlocked(false);
          if (this.activeDjState?.isPlaying) {
            this.applyDjPlayback();
          }
        })
        .catch(() => {
          this.setAutoplayBlocked(true);
        });
    } else if (ctx && ctx.state === 'running') {
      this.setAutoplayBlocked(false);
      if (this.activeDjState?.isPlaying) {
        this.applyDjPlayback();
      }
    }
  }

  syncDjState(state: DjState): void {
    const prev = this.activeDjState;
    if (prev && state.revision < prev.revision) {
      return;
    }
    this.activeDjState = state;
    this.applyDjPlayback();
  }

  private deriveElapsedMs(state: DjState): number {
    if (!state.isPlaying || state.startedAtServerTime === null) {
      return Math.max(0, state.pausedPositionMs);
    }
    const approxServerNow = Date.now() + this.serverOffsetMs;
    return Math.max(0, state.pausedPositionMs + Math.max(0, approxServerNow - state.startedAtServerTime));
  }

  private stopAllMusic(): void {
    if (this.synthTimer !== null) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    if (this.audioEl && !this.audioEl.paused) {
      try {
        this.audioEl.pause();
      } catch {
        // ignore
      }
    }
  }

  private applyDjPlayback(): void {
    const state = this.activeDjState;
    this.stopAllMusic();
    if (!state || !state.isPlaying) {
      this.setAutoplayBlocked(false);
      return;
    }

    const track = DJ_TRACKS[state.trackIndex] ?? DJ_TRACKS[0];
    const elapsedMs = this.deriveElapsedMs(state);

    if (track.source === 'audio') {
      const el = this.ensureAudioElement();
      if (!el) return;
      this.applyVolumeGains();

      const seekAndPlay = () => {
        if (Number.isFinite(el.duration) && el.duration > 0) {
          const targetSec = (elapsedMs / 1000) % el.duration;
          if (Math.abs(el.currentTime - targetSec) > 0.6) {
            try {
              el.currentTime = targetSec;
            } catch {
              // ignore seek before ready
            }
          }
        }
        el.play()
          .then(() => this.setAutoplayBlocked(false))
          .catch(() => this.setAutoplayBlocked(true));
      };

      if (el.readyState >= 1) {
        seekAndPlay();
      } else {
        el.addEventListener('loadedmetadata', seekAndPlay, { once: true });
        el.load();
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      this.setAutoplayBlocked(true);
      void ctx
        .resume()
        .then(() => {
          this.setAutoplayBlocked(false);
          if (this.activeDjState?.isPlaying) {
            this.startSynthLoop(track.index, track.bpm, elapsedMs);
          }
        })
        .catch(() => {
          this.setAutoplayBlocked(true);
        });
      return;
    }

    this.setAutoplayBlocked(false);
    this.startSynthLoop(track.index, track.bpm, elapsedMs);
  }

  private startSynthLoop(trackIndex: number, bpm: number, elapsedMs: number): void {
    if (this.synthTimer !== null) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    const stepMs = (60 / bpm / 2) * 1000; // eighth-note step
    this.synthStep = Math.floor(elapsedMs / stepMs) % 16;

    const tickStep = () => {
      if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;
      this.triggerSynthStep(trackIndex, this.synthStep);
      this.synthStep = (this.synthStep + 1) % 16;
    };

    tickStep();
    this.synthTimer = setInterval(tickStep, stepMs);
  }

  private playNote(
    freq: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    targetGain: GainNode,
    slideToFreq?: number,
  ): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideToFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, slideToFreq), now + durationSec);
    }

    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(env);
    env.connect(targetGain);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private playNoiseBurst(durationSec: number, filterHz: number, volume: number, targetGain: GainNode): void {
    if (!this.ctx) return;
    const bufferSize = Math.floor(this.ctx.sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterHz;

    const env = this.ctx.createGain();
    const now = this.ctx.currentTime;
    env.gain.setValueAtTime(volume, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(env);
    env.connect(targetGain);
    src.start(now);
    src.stop(now + durationSec + 0.02);
  }

  private triggerSynthStep(trackIndex: number, step: number): void {
    const out = this.musicGain;
    if (!out) return;

    if (trackIndex === 0) {
      // Sunset Groove — warm funky bass & bright synth stabs
      const bass = [130.81, 0, 130.81, 146.83, 164.81, 0, 146.83, 0, 174.61, 0, 174.61, 164.81, 146.83, 0, 110, 0];
      const lead = [523.25, 0, 659.25, 0, 587.33, 659.25, 0, 523.25, 698.46, 0, 659.25, 0, 587.33, 0, 493.88, 0];
      if (bass[step] > 0) this.playNote(bass[step], 0.22, 'triangle', 0.34, out);
      if (lead[step] > 0) this.playNote(lead[step], 0.16, 'square', 0.09, out);
      if (step % 4 === 0) this.playNote(125, 0.14, 'sine', 0.48, out, 46);
      if (step % 4 === 2) this.playNoiseBurst(0.08, 1900, 0.18, out);
    } else if (trackIndex === 1) {
      // Pixel Confetti — bouncy chiptune birthday melody
      const arp = [261.63, 329.63, 392.0, 523.25, 293.66, 369.99, 440.0, 587.33, 329.63, 392.0, 493.88, 659.25, 261.63, 329.63, 392.0, 523.25];
      const melody = [523.25, 523.25, 587.33, 0, 523.25, 0, 698.46, 0, 659.25, 659.25, 587.33, 0, 523.25, 0, 392.0, 0];
      this.playNote(arp[step], 0.14, 'triangle', 0.16, out);
      if (melody[step] > 0) this.playNote(melody[step], 0.18, 'square', 0.11, out);
      if (step % 4 === 0) this.playNote(140, 0.11, 'sine', 0.42, out, 50);
      if (step % 2 === 1) this.playNoiseBurst(0.04, 5200, 0.08, out);
    } else {
      // Candlelight Jam — mellow lo-fi keys
      const chords: number[][] = [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 349.23],
        [196.0, 246.94, 293.66, 392.0],
      ];
      if (step % 4 === 0) {
        const chord = chords[Math.floor(step / 4) % chords.length];
        for (const freq of chord) {
          this.playNote(freq, 0.95, 'sine', 0.09, out);
        }
        this.playNote(chord[0] * 0.5, 0.85, 'triangle', 0.24, out);
      }
      if (step % 4 === 2) {
        this.playNoiseBurst(0.05, 3400, 0.07, out);
      }
    }
  }

  playSfx(kind: SfxKind): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0.01) return;
    const ctx = this.ensureContext();
    const out = this.sfxGain;
    if (!ctx || !out || ctx.state !== 'running') return;

    switch (kind) {
      case 'pop':
        this.playNoiseBurst(0.09, 1400, 0.55, out);
        this.playNote(280, 0.08, 'sine', 0.35, out, 90);
        break;
      case 'key':
        this.playNote(587.33, 0.16, 'triangle', 0.42, out);
        setTimeout(() => this.playNote(880, 0.28, 'sine', 0.45, out), 90);
        break;
      case 'unlock':
        this.playNote(392, 0.14, 'square', 0.2, out);
        setTimeout(() => this.playNote(523.25, 0.18, 'triangle', 0.35, out), 80);
        setTimeout(() => this.playNote(659.25, 0.3, 'triangle', 0.38, out), 160);
        break;
      case 'cut':
        this.playNoiseBurst(0.12, 3000, 0.28, out);
        this.playNote(660, 0.16, 'triangle', 0.32, out, 880);
        break;
      case 'slice':
        this.playNote(523.25, 0.12, 'sine', 0.32, out, 659.25);
        break;
      case 'feed':
        this.playNote(523.25, 0.14, 'sine', 0.34, out);
        setTimeout(() => this.playNote(783.99, 0.22, 'triangle', 0.36, out), 110);
        break;
      case 'smear':
        this.playNoiseBurst(0.16, 950, 0.45, out);
        this.playNote(220, 0.16, 'sawtooth', 0.2, out, 120);
        break;
      case 'throw':
        this.playNote(320, 0.11, 'sine', 0.28, out, 520);
        break;
      case 'hit':
        this.playNoiseBurst(0.14, 1200, 0.42, out);
        this.playNote(180, 0.14, 'triangle', 0.36, out, 80);
        break;
      case 'gift_send':
        this.playNote(440, 0.12, 'sine', 0.28, out);
        setTimeout(() => this.playNote(659.25, 0.18, 'sine', 0.3, out), 90);
        break;
      case 'gift_open':
        this.playNote(523.25, 0.14, 'triangle', 0.32, out);
        setTimeout(() => this.playNote(659.25, 0.14, 'triangle', 0.32, out), 90);
        setTimeout(() => this.playNote(1046.5, 0.34, 'sine', 0.38, out), 180);
        break;
      case 'finale':
        [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
          setTimeout(() => this.playNote(freq, 0.32, 'triangle', 0.35, out), idx * 95);
        });
        break;
    }
  }

  dispose(): void {
    this.stopAllMusic();
    if (this.audioEl) {
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.musicGain = null;
      this.sfxGain = null;
    }
  }
}
