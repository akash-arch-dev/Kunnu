import {
  BIRTHDAY_BAND_ARRANGEMENTS,
  BIRTHDAY_BAND_INSTRUMENTS,
  BIRTHDAY_BAND_MEDIA_ITEMS,
  BIRTHDAY_BAND_STEMS,
  DJ_TRACKS,
  type BandInstrument,
  type DjState,
  type DjTrackInfo,
  type RabbitBandAudioMode,
} from '@shared/index.ts';
import { MemeAudioPlayer } from './MemeAudioPlayer.ts';

const BAND_STEM_MIX: Record<BandInstrument, number> = {
  guitar: 0.72,
  piano: 0.68,
  drums: 0.78,
  trumpet: 0.62,
  saxophone: 0.64,
  violin: 0.62,
  accordion: 0.65,
  tambourine: 0.5,
};

interface ActiveBandStem {
  instrument: BandInstrument;
  source: AudioBufferSourceNode;
  gain: GainNode;
  analyser: AnalyserNode;
  data: Uint8Array<ArrayBuffer>;
}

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
  memeVolume: number; // 0..1
  muted: boolean;
  memeMuted: boolean;
}

/**
 * Synchronized local party audio engine:
 * - Plays build-time discovered tracks from client/public/assets/media/dj/
 * - Falls back cleanly to built-in synthesized Web Audio loops + uploaded anthem
 * - Guards against rapid track switches, autoplay restrictions, and missing/broken audio files
 * - Independent musicVolume (with spatial DJ distance attenuation), sfxVolume, and mute settings
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private currentAudioUrl: string | null = null;
  private playbackGeneration = 0;
  private synthTimer: ReturnType<typeof setInterval> | null = null;
  private synthStep = 0;
  private activeDjState: DjState | null = null;
  private serverOffsetMs = 0;
  private autoplayBlocked = false;
  private audioError: string | null = null;
  private settings: AudioSettings = {
    musicVolume: 0.65,
    sfxVolume: 0.75,
    memeVolume: 0.75,
    muted: false,
    memeMuted: false,
  };
  private readonly memePlayer = new MemeAudioPlayer();
  private bandAudioEl: HTMLAudioElement | null = null;
  private bandMasterGain: GainNode | null = null;
  private bandStems: ActiveBandStem[] = [];
  private bandLevels: Partial<Record<BandInstrument, number>> = {};
  private bandGeneration = 0;
  private bandStopTimer: ReturnType<typeof setTimeout> | null = null;
  private bandSynthTimer: ReturnType<typeof setInterval> | null = null;
  private bandSynthGain: GainNode | null = null;
  private bandSynthStep = 0;
  private bandSynthStartedAt = 0;
  private bandSynthLevels: Partial<Record<BandInstrument, number>> = {};
  private lastCelebrationId: string | null = null;
  private bandPlaying = false;
  private spatialGain = 1;
  private onAutoplayBlockedChange?: (blocked: boolean) => void;
  private onAudioErrorChange?: (error: string | null) => void;

  setAutoplayListener(listener: (blocked: boolean) => void): void {
    this.onAutoplayBlockedChange = listener;
  }

  setAudioErrorListener(listener: (error: string | null) => void): void {
    this.onAudioErrorChange = listener;
  }

  getAudioError(): string | null {
    return this.audioError;
  }

  private setAudioError(message: string | null): void {
    if (this.audioError !== message) {
      this.audioError = message;
      this.onAudioErrorChange?.(message);
    }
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
      memeVolume: Math.max(0, Math.min(1, partial.memeVolume ?? this.settings.memeVolume)),
      muted: partial.muted ?? this.settings.muted,
      memeMuted: partial.memeMuted ?? this.settings.memeMuted,
    };
    this.memePlayer.updateSettings(this.settings.memeVolume, this.settings.muted || this.settings.memeMuted);
    this.applyVolumeGains();
  }

  playMemeSound(soundId: string | null | undefined): boolean {
    if (this.settings.muted || this.settings.memeMuted) return false;
    this.memePlayer.updateSettings(this.settings.memeVolume, this.settings.memeMuted);
    return this.memePlayer.playSlapWithMeme(soundId);
  }

  playBandCelebration(
    celebrationId: string,
    trackId: string | null,
    startedAtServerTime: number,
    durationMs: number,
    options?: {
      audioMode?: RabbitBandAudioMode;
      stems?: Partial<Record<BandInstrument, string>>;
    },
  ): boolean {
    if (this.lastCelebrationId === celebrationId) {
      return false;
    }
    this.lastCelebrationId = celebrationId;

    const approxServerNow = Date.now() + this.serverOffsetMs;
    const remainingMs = startedAtServerTime + durationMs - approxServerNow;
    if (remainingMs <= 120) {
      return false;
    }

    this.stopBandCelebration();
    const myGen = ++this.bandGeneration;

    // Schedule clean coordinated stop matching server celebration duration.
    this.bandStopTimer = setTimeout(() => {
      if (this.bandGeneration === myGen) {
        this.stopBandCelebration();
      }
    }, remainingMs);

    const requestedMode = options?.audioMode;
    const stemEntries: Array<{ instrument: BandInstrument; url: string }> = [];
    if (requestedMode !== 'arrangement' && options?.stems) {
      for (const instrument of BIRTHDAY_BAND_INSTRUMENTS) {
        const stemId = options.stems[instrument];
        if (!stemId) continue;
        const found = BIRTHDAY_BAND_STEMS[instrument]?.find((item) => item.id === stemId);
        if (found) {
          stemEntries.push({ instrument, url: found.url });
        }
      }
    }

    // Primary path: synchronized multi-track Web Audio stems sharing one exact start timestamp.
    if (stemEntries.length > 0 && typeof fetch === 'function') {
      const ctx = this.ensureContext();
      if (ctx) {
        this.bandPlaying = true;
        this.applyVolumeGains();
        void this.startBandStemsSynced(
          myGen,
          ctx,
          stemEntries,
          startedAtServerTime,
          durationMs,
          trackId,
        );
        return true;
      }
    }

    // Fallback path: single full-band arrangement or legacy top-level track.
    const startedFile = this.startBandArrangement(myGen, trackId, startedAtServerTime, durationMs);
    if (!startedFile) {
      // Built-in live guitar-led birthday parade loop so rabbits & guitar always sound joyful!
      this.startFallbackBandLoop(myGen, startedAtServerTime, durationMs);
    }
    return true;
  }

  private startFallbackBandLoop(gen: number, startedAtServerTime: number, durationMs: number): void {
    if (this.bandGeneration !== gen) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const master = ctx.createGain();
    const targetVol = this.settings.muted
      ? 0
      : Math.max(0, Math.min(1, this.settings.musicVolume * 0.72));
    master.gain.setValueAtTime(targetVol, ctx.currentTime);
    master.connect(ctx.destination);
    this.bandSynthGain = master;
    this.bandPlaying = true;
    this.applyVolumeGains();

    this.bandSynthStep = 0;
    this.bandSynthStartedAt = startedAtServerTime;
    const stepMs = 240; // ~125 BPM upbeat eighth-note birthday parade feel!

    // Cheerful major-key guitar progression: C -> G -> Am -> F
    const guitarChords: number[][] = [
      [130.81, 164.81, 196.0, 261.63, 329.63, 392.0], // C
      [196.0, 246.94, 293.66, 392.0, 493.88], // G
      [110.0, 164.81, 220.0, 261.63, 329.63], // Am
      [174.61, 220.0, 261.63, 349.23, 440.0], // F
    ];
    // Joyful upbeat trumpet/sax parade motif
    const melody: number[] = [
      523.25, 0, 523.25, 587.33, 523.25, 0, 698.46, 0,
      659.25, 0, 0, 0, 523.25, 0, 587.33, 0,
      523.25, 0, 783.99, 0, 698.46, 0, 659.25, 0,
      587.33, 0, 659.25, 0, 523.25, 0, 0, 0,
    ];

    const triggerStep = () => {
      if (this.bandGeneration !== gen || !this.bandSynthGain || !this.ctx) {
        return;
      }
      const elapsedMs = Date.now() + this.serverOffsetMs - this.bandSynthStartedAt;
      if (elapsedMs >= durationMs - 200) {
        this.stopBandCelebration();
        return;
      }
      if (this.ctx.state !== 'running') return;

      const step = this.bandSynthStep++;
      const chordIdx = Math.floor(step / 8) % guitarChords.length;
      const inBar = step % 8;
      const out = this.bandSynthGain;

      // Reset transient per-instrument visual animation levels
      const lv: Partial<Record<BandInstrument, number>> = {
        guitar: 0.25,
        piano: 0.2,
        drums: 0.18,
        trumpet: 0.15,
        saxophone: 0.15,
        violin: 0.22,
        accordion: 0.24,
        tambourine: 0.2,
      };

      // Guitar leads right from step 0 with lively acoustic strums!
      if (inBar === 0 || inBar === 2 || inBar === 3 || inBar === 5 || inBar === 6) {
        this.strumGuitarNotes(guitarChords[chordIdx], inBar === 0 ? 0.26 : 0.17, out, inBar % 2 === 1);
        lv.guitar = inBar === 0 ? 0.98 : 0.72;
      }

      // After the guitarist emerges (~2.2s), full 8-rabbit band joins in!
      if (elapsedMs >= 2100) {
        // Kick & snare drum groove
        if (inBar === 0 || inBar === 4) {
          this.playNote(135, 0.13, 'sine', 0.42, out, 46);
          lv.drums = 0.95;
        } else if (inBar === 2 || inBar === 6) {
          this.playNoiseBurst(0.08, 1850, 0.22, out);
          lv.drums = 0.78;
        }

        // Sparkling tambourine jingles on offbeats
        if (inBar % 2 === 1) {
          this.playNoiseBurst(0.045, 6200, 0.11, out);
          lv.tambourine = 0.92;
        }

        // Piano & accordion warm chord beds on bar downbeats
        if (inBar === 0 || inBar === 4) {
          const ch = guitarChords[chordIdx];
          this.playNote(ch[1] * 2, 0.32, 'triangle', 0.12, out);
          this.playNote(ch[2] * 2, 0.32, 'triangle', 0.11, out);
          lv.piano = 0.85;
          lv.accordion = 0.78;
        }

        // Cheerful trumpet/sax/violin melody hook once the band gathers (~4.2s)
        if (elapsedMs >= 4200) {
          const note = melody[step % melody.length];
          if (note > 0) {
            this.playNote(note, 0.24, 'sawtooth', 0.075, out);
            this.playNote(note * 0.5, 0.22, 'triangle', 0.11, out);
            lv.trumpet = 0.92;
            lv.saxophone = 0.84;
            lv.violin = 0.76;
          }
        }
      }

      this.bandSynthLevels = lv;
    };

    // Play immediate lively opening guitar chord right away!
    triggerStep();
    this.bandSynthTimer = setInterval(triggerStep, stepMs);
  }

  private strumGuitarNotes(
    freqs: readonly number[],
    volume: number,
    targetGain: GainNode,
    upstroke = false,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const ordered = upstroke ? [...freqs].reverse() : freqs;
    const perNoteVol = Math.max(0.03, volume / Math.max(2, ordered.length * 0.72));
    ordered.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.014;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const env = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(upstroke ? 2400 : 1950, start);
      filter.frequency.exponentialRampToValueAtTime(480, start + 0.42);
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(perNoteVol, start + 0.008);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.46);
      osc.connect(filter);
      filter.connect(env);
      env.connect(targetGain);
      osc.start(start);
      osc.stop(start + 0.48);
    });
  }

  /**
   * Subtle, musical real-life dance-floor step sound (soft glass click + warm pentatonic tile tone).
   */
  playDanceFloorStep(col: number, row: number, isDancing = false): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0.01) return;
    const ctx = this.ensureContext();
    const out = this.sfxGain;
    if (!ctx || !out || ctx.state !== 'running') return;

    // Bright pentatonic club-floor scale across columns & rows
    const scale = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];
    const octave = row % 2 === 0 ? 1 : 1.5;
    const freq = scale[Math.abs(col) % scale.length] * octave;

    // Soft glass-panel footstep thud/tap
    this.playNoiseBurst(0.04, 1550 + col * 140, isDancing ? 0.19 : 0.13, out);
    this.playNote(118, 0.06, 'sine', isDancing ? 0.22 : 0.15, out, 64);

    // Warm reactive synth chime for the lit tile
    this.playNote(freq, isDancing ? 0.28 : 0.2, 'triangle', isDancing ? 0.22 : 0.16, out);
    if (isDancing) {
      this.playNote(freq * 1.25, 0.26, 'sine', 0.14, out);
    }
  }

  /**
   * Cute bouncy pop-out sound when each rabbit (or Kunu!) emerges from under the cake table.
   */
  playBunnyPop(index: number, isKunu = false): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0.01) return;
    const ctx = this.ensureContext();
    const out = this.sfxGain;
    if (!ctx || !out || ctx.state !== 'running') return;

    const pitch = isKunu ? 520 : 280 + (index % 8) * 38;
    this.playNote(pitch, 0.12, 'sine', isKunu ? 0.36 : 0.26, out, pitch * 2.1);
    if (isKunu) {
      setTimeout(() => this.playNote(880, 0.16, 'triangle', 0.3, out, 1180), 65);
    } else if (index === 0) {
      // First guitarist rabbit pops out with a bright welcoming strum!
      this.strumGuitarNotes([196, 246.94, 293.66, 392, 493.88], 0.32, out);
    }
  }

  /**
   * Punchy realistic party-popper burst (air pop + confetti crackle + sparkle chime).
   */
  playPartyPopper(isFinale = false): void {
    if (this.settings.muted || this.settings.sfxVolume <= 0.01) return;
    const ctx = this.ensureContext();
    const out = this.sfxGain;
    if (!ctx || !out || ctx.state !== 'running') return;

    this.playNoiseBurst(0.11, 2100, isFinale ? 0.56 : 0.44, out);
    this.playNote(260, 0.09, 'sine', isFinale ? 0.46 : 0.34, out, 78);
    setTimeout(() => this.playNoiseBurst(0.18, 4800, isFinale ? 0.28 : 0.2, out), 45);
    if (isFinale) {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        setTimeout(() => this.playNote(freq, 0.34, 'triangle', 0.28, out), idx * 75);
      });
    } else {
      setTimeout(() => this.playNote(783.99, 0.18, 'triangle', 0.22, out, 1046.5), 60);
    }
  }

  private async startBandStemsSynced(
    gen: number,
    ctx: AudioContext,
    entries: Array<{ instrument: BandInstrument; url: string }>,
    startedAtServerTime: number,
    durationMs: number,
    fallbackTrackId: string | null,
  ): Promise<void> {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const decoded = await Promise.all(
        entries.map(async (entry) => {
          try {
            const resp = await fetch(entry.url);
            if (!resp.ok) return null;
            const buf = await resp.arrayBuffer();
            const audioBuffer = await ctx.decodeAudioData(buf);
            return { instrument: entry.instrument, buffer: audioBuffer };
          } catch {
            return null;
          }
        }),
      );

      if (this.bandGeneration !== gen) return;

      const valid = decoded.filter(
        (item): item is { instrument: BandInstrument; buffer: AudioBuffer } => item !== null,
      );
      if (valid.length === 0) {
        this.startBandArrangement(gen, fallbackTrackId, startedAtServerTime, durationMs);
        return;
      }

      const approxServerNow = Date.now() + this.serverOffsetMs;
      const elapsedSec = Math.max(0, (approxServerNow - startedAtServerTime) / 1000);
      const remainingSec = Math.max(0, (startedAtServerTime + durationMs - approxServerNow) / 1000);
      if (remainingSec <= 0.12) {
        this.stopBandCelebration();
        return;
      }

      const master = ctx.createGain();
      const targetVol = this.settings.muted
        ? 0
        : Math.max(0, Math.min(1, this.settings.musicVolume * 0.92));
      master.gain.setValueAtTime(targetVol, ctx.currentTime);
      master.connect(ctx.destination);
      this.bandMasterGain = master;

      const startAt = ctx.currentTime + 0.08;
      this.bandStems = [];

      for (const item of valid) {
        if (elapsedSec >= item.buffer.duration - 0.1) continue;
        const source = ctx.createBufferSource();
        source.buffer = item.buffer;
        source.loop = false;

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(BAND_STEM_MIX[item.instrument], ctx.currentTime);

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.65;

        source.connect(gain);
        gain.connect(analyser);
        analyser.connect(master);

        const playDur = Math.min(remainingSec, Math.max(0.05, item.buffer.duration - elapsedSec));
        source.start(startAt, elapsedSec, playDur);

        this.bandStems.push({
          instrument: item.instrument,
          source,
          gain,
          analyser,
          data: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
        });
      }

      if (this.bandStems.length === 0) {
        this.startBandArrangement(gen, fallbackTrackId, startedAtServerTime, durationMs);
      }
    } catch {
      if (this.bandGeneration === gen) {
        this.startBandArrangement(gen, fallbackTrackId, startedAtServerTime, durationMs);
      }
    }
  }

  private startBandArrangement(
    gen: number,
    trackId: string | null,
    startedAtServerTime: number,
    durationMs: number,
  ): boolean {
    if (this.bandGeneration !== gen) return false;
    if (!trackId || typeof Audio === 'undefined') {
      return false;
    }
    const item =
      BIRTHDAY_BAND_ARRANGEMENTS.find((t) => t.id === trackId) ??
      BIRTHDAY_BAND_MEDIA_ITEMS.find((t) => t.id === trackId);
    if (!item) {
      return false;
    }

    const approxServerNow = Date.now() + this.serverOffsetMs;
    const remainingMs = startedAtServerTime + durationMs - approxServerNow;
    if (remainingMs <= 120) {
      return false;
    }
    const elapsedSec = Math.max(0, (approxServerNow - startedAtServerTime) / 1000);

    try {
      const el = new Audio(item.url);
      el.preload = 'auto';
      el.loop = false;
      el.muted = this.settings.muted;
      el.volume = this.settings.muted ? 0 : Math.max(0, Math.min(1, this.settings.musicVolume * 0.92));
      this.bandAudioEl = el;
      this.bandPlaying = true;
      this.applyVolumeGains();

      const startSynced = () => {
        if (this.bandAudioEl !== el || this.bandGeneration !== gen) return;
        if (Number.isFinite(el.duration) && el.duration > 0) {
          if (elapsedSec >= el.duration - 0.15) {
            this.stopBandCelebration();
            return;
          }
          try {
            el.currentTime = elapsedSec;
          } catch {
            // ignore seek failure before ready
          }
        }
        el.play().catch(() => {
          if (this.bandAudioEl === el) {
            this.stopBandCelebration();
          }
        });
      };

      el.addEventListener('ended', () => {
        if (this.bandAudioEl === el) {
          this.stopBandCelebration();
        }
      }, { once: true });
      el.addEventListener('error', () => {
        if (this.bandAudioEl === el) {
          this.stopBandCelebration();
        }
      }, { once: true });

      if (el.readyState >= 1) {
        startSynced();
      } else {
        el.addEventListener('loadedmetadata', startSynced, { once: true });
        el.load();
      }
      return true;
    } catch {
      if (this.bandGeneration === gen) {
        this.stopBandCelebration();
      }
      return false;
    }
  }

  getBandInstrumentLevels(): Partial<Record<BandInstrument, number>> {
    if (this.bandStems.length === 0) {
      return this.bandSynthTimer !== null ? this.bandSynthLevels : {};
    }
    const next: Partial<Record<BandInstrument, number>> = {};
    for (const stem of this.bandStems) {
      stem.analyser.getByteTimeDomainData(stem.data);
      let sumSq = 0;
      for (let i = 0; i < stem.data.length; i++) {
        const centered = (stem.data[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / stem.data.length);
      next[stem.instrument] = Math.max(0, Math.min(1, rms * 3.8));
    }
    this.bandLevels = next;
    return this.bandLevels;
  }

  stopBandCelebration(): void {
    this.bandGeneration += 1;
    if (this.bandStopTimer !== null) {
      clearTimeout(this.bandStopTimer);
      this.bandStopTimer = null;
    }
    if (this.bandSynthTimer !== null) {
      clearInterval(this.bandSynthTimer);
      this.bandSynthTimer = null;
    }
    this.bandSynthLevels = {};
    if (this.bandSynthGain) {
      try {
        this.bandSynthGain.disconnect();
      } catch {
        // ignore
      }
      this.bandSynthGain = null;
    }
    for (const stem of this.bandStems) {
      try {
        stem.source.stop();
        stem.source.disconnect();
        stem.gain.disconnect();
        stem.analyser.disconnect();
      } catch {
        // ignore already stopped nodes
      }
    }
    this.bandStems = [];
    this.bandLevels = {};
    if (this.bandMasterGain) {
      try {
        this.bandMasterGain.disconnect();
      } catch {
        // ignore
      }
      this.bandMasterGain = null;
    }
    if (this.bandAudioEl) {
      try {
        this.bandAudioEl.pause();
        this.bandAudioEl.src = '';
      } catch {
        // ignore
      }
      this.bandAudioEl = null;
    }
    if (this.bandPlaying) {
      this.bandPlaying = false;
      this.applyVolumeGains();
    }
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
    const duckFactor = this.bandPlaying ? 0.22 : 1;
    const effectiveMusic = this.settings.muted
      ? 0
      : this.settings.musicVolume * this.spatialGain * duckFactor;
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
    if (this.bandAudioEl) {
      this.bandAudioEl.volume = this.settings.muted
        ? 0
        : Math.max(0, Math.min(1, this.settings.musicVolume * 0.92));
      this.bandAudioEl.muted = this.settings.muted;
    }
    if (this.bandMasterGain && this.ctx) {
      const targetVol = this.settings.muted
        ? 0
        : Math.max(0, Math.min(1, this.settings.musicVolume * 0.92));
      this.bandMasterGain.gain.setTargetAtTime(targetVol, this.ctx.currentTime, 0.05);
    }
    if (this.bandSynthGain && this.ctx) {
      const targetVol = this.settings.muted
        ? 0
        : Math.max(0, Math.min(1, this.settings.musicVolume * 0.72));
      this.bandSynthGain.gain.setTargetAtTime(targetVol, this.ctx.currentTime, 0.05);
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

  private ensureAudioElement(url: string): HTMLAudioElement | null {
    if (typeof Audio === 'undefined') return null;
    if (!this.audioEl) {
      try {
        const el = new Audio();
        el.loop = true;
        el.preload = 'metadata';
        el.crossOrigin = 'anonymous';
        this.audioEl = el;
      } catch {
        return null;
      }
    }

    if (this.currentAudioUrl !== url) {
      try {
        this.audioEl.pause();
      } catch {
        // ignore
      }
      this.currentAudioUrl = url;
      this.audioEl.src = url;
      this.audioEl.load();
    }
    this.applyVolumeGains();
    return this.audioEl;
  }

  /**
   * Called on the first user pointer/keyboard gesture to unlock Web Audio & HTML5 audio.
   */
  unlock(): void {
    this.memePlayer.preload();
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

  getActiveTrack(): DjTrackInfo | null {
    const state = this.activeDjState;
    if (!state) return DJ_TRACKS[0] ?? null;
    if (state.trackId) {
      const byId = DJ_TRACKS.find((t) => t.id === state.trackId);
      if (byId) return byId;
    }
    return DJ_TRACKS[state.trackIndex] ?? DJ_TRACKS[0] ?? null;
  }

  getPlaybackProgress(): { elapsedMs: number; durationMs: number; ratio: number } {
    const state = this.activeDjState;
    const track = this.getActiveTrack();
    if (!state || !track) {
      return { elapsedMs: 0, durationMs: 1, ratio: 0 };
    }
    const elapsedRaw = this.deriveElapsedMs(state);
    if (track.source === 'audio' && this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0) {
      const durationMs = this.audioEl.duration * 1000;
      const elapsedMs = (this.audioEl.currentTime || 0) * 1000;
      return { elapsedMs, durationMs, ratio: Math.max(0, Math.min(1, elapsedMs / durationMs)) };
    }
    const durationMs = Math.max(1000, track.durationMs);
    const elapsedMs = elapsedRaw % durationMs;
    return { elapsedMs, durationMs, ratio: Math.max(0, Math.min(1, elapsedMs / durationMs)) };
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
    const gen = ++this.playbackGeneration;
    const state = this.activeDjState;
    this.stopAllMusic();
    this.setAudioError(null);

    if (!state || !state.isPlaying) {
      this.setAutoplayBlocked(false);
      return;
    }

    const track = this.getActiveTrack();
    if (!track) return;
    const elapsedMs = this.deriveElapsedMs(state);

    if (track.source === 'audio' && track.url) {
      const el = this.ensureAudioElement(track.url);
      if (!el) {
        this.setAudioError(`Audio unavailable for "${track.title}".`);
        return;
      }

      const handleLoadError = () => {
        if (gen !== this.playbackGeneration) return;
        this.setAudioError(`Could not load "${track.title}". Try Next track.`);
        this.setAutoplayBlocked(false);
      };

      const seekAndPlay = () => {
        if (gen !== this.playbackGeneration) return;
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
          .then(() => {
            if (gen !== this.playbackGeneration) {
              try {
                el.pause();
              } catch {
                // ignore
              }
              return;
            }
            this.setAudioError(null);
            this.setAutoplayBlocked(false);
          })
          .catch((err: unknown) => {
            if (gen !== this.playbackGeneration) return;
            const errName =
              typeof err === 'object' && err && 'name' in err ? String((err as { name: unknown }).name) : '';
            if (errName === 'NotAllowedError') {
              this.setAutoplayBlocked(true);
            } else {
              this.setAudioError(`Could not play "${track.title}". Try Next track.`);
            }
          });
      };

      el.onerror = handleLoadError;
      if (el.readyState >= 1) {
        seekAndPlay();
      } else {
        el.addEventListener('loadedmetadata', seekAndPlay, { once: true });
      }
      return;
    }

    const pattern = track.synthPattern ?? 0;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      this.setAutoplayBlocked(true);
      void ctx
        .resume()
        .then(() => {
          if (gen !== this.playbackGeneration) return;
          this.setAutoplayBlocked(false);
          if (this.activeDjState?.isPlaying) {
            this.startSynthLoop(pattern, track.bpm, elapsedMs);
          }
        })
        .catch(() => {
          if (gen !== this.playbackGeneration) return;
          this.setAutoplayBlocked(true);
        });
      return;
    }

    this.setAutoplayBlocked(false);
    this.startSynthLoop(pattern, track.bpm, elapsedMs);
  }

  private startSynthLoop(pattern: 0 | 1 | 2, bpm: number, elapsedMs: number): void {
    if (this.synthTimer !== null) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    const stepMs = (60 / bpm / 2) * 1000; // eighth-note step
    this.synthStep = Math.floor(elapsedMs / stepMs) % 16;

    const tickStep = () => {
      if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;
      this.triggerSynthStep(pattern, this.synthStep);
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

  private triggerSynthStep(pattern: 0 | 1 | 2, step: number): void {
    const out = this.musicGain;
    if (!out) return;

    if (pattern === 0) {
      // Sunset Groove — warm funky bass & bright synth stabs
      const bass = [130.81, 0, 130.81, 146.83, 164.81, 0, 146.83, 0, 174.61, 0, 174.61, 164.81, 146.83, 0, 110, 0];
      const lead = [523.25, 0, 659.25, 0, 587.33, 659.25, 0, 523.25, 698.46, 0, 659.25, 0, 587.33, 0, 493.88, 0];
      if (bass[step] > 0) this.playNote(bass[step], 0.22, 'triangle', 0.34, out);
      if (lead[step] > 0) this.playNote(lead[step], 0.16, 'square', 0.09, out);
      if (step % 4 === 0) this.playNote(125, 0.14, 'sine', 0.48, out, 46);
      if (step % 4 === 2) this.playNoiseBurst(0.08, 1900, 0.18, out);
    } else if (pattern === 1) {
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
        this.playNoiseBurst(0.09, 1450, 0.58, out);
        this.playNote(310, 0.08, 'sine', 0.36, out, 85);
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
        // Snappy snowball-style whoosh + soft release pop
        this.playNoiseBurst(0.08, 2200, 0.18, out);
        this.playNote(290, 0.1, 'sine', 0.28, out, 590);
        break;
      case 'hit':
        // Crisp frosting splat + punchy low thump
        this.playNoiseBurst(0.16, 1150, 0.48, out);
        this.playNote(220, 0.15, 'triangle', 0.42, out, 68);
        setTimeout(() => this.playNoiseBurst(0.09, 2600, 0.2, out), 35);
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
    this.playbackGeneration += 1;
    this.stopAllMusic();
    this.stopBandCelebration();
    this.memePlayer.dispose();
    if (this.audioEl) {
      this.audioEl.onerror = null;
      this.audioEl.src = '';
      this.audioEl = null;
      this.currentAudioUrl = null;
    }
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.musicGain = null;
      this.sfxGain = null;
    }
  }
}
