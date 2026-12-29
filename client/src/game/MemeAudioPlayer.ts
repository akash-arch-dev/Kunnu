import { MEME_SLAP_ITEMS, type MemeMediaItem } from '@shared/index.ts';

const MAX_ACTIVE_SLAP_VOICES = 10;

interface ActiveSlapVoice {
  el: HTMLAudioElement;
  startedAt: number;
  cleanup: () => void;
}

const BASE_SLAP_FALLBACK_URL = '/assets/aistudio/freesound_community-hard-slap-46388_4cb085b8.mp3';

/**
 * Polyphonic slap audio player:
 * - Plays EVERY confirmed slap sound immediately (NO global cooldown or suppression!)
 * - Plays the crisp base slap sound EVERY time, simultaneously with a random meme sound
 * - Supports overlapping slaps with a bounded voice pool (recycles oldest voice only if >10 overlap)
 * - Preloads discovered manifest URLs for instant punchy impact
 * - Never streams audio over Socket.IO; plays local manifest files by ID only
 * - Missing/broken files fail silently without interrupting gameplay
 */
export class MemeAudioPlayer {
  private readonly itemsById = new Map<string, MemeMediaItem>();
  private readonly baseSlapItem: MemeMediaItem | null = null;
  private readonly activeVoices: ActiveSlapVoice[] = [];
  private readonly preloaded = new Set<string>();
  private volume = 0.75;
  private muted = false;

  constructor() {
    let foundBase: MemeMediaItem | null = null;
    for (const item of MEME_SLAP_ITEMS) {
      this.itemsById.set(item.id, item);
      const lower = `${item.id} ${item.filename}`.toLowerCase();
      if (!foundBase && (lower.includes('hard_slap') || lower.includes('hard-slap'))) {
        foundBase = item;
      }
    }
    this.baseSlapItem = foundBase;
  }

  preload(): void {
    if (typeof Audio === 'undefined') return;
    const urls = new Set<string>();
    for (const item of this.itemsById.values()) {
      if (this.preloaded.has(item.id)) continue;
      this.preloaded.add(item.id);
      urls.add(item.url);
    }
    if (!this.baseSlapItem && !this.preloaded.has('__base_slap__')) {
      this.preloaded.add('__base_slap__');
      urls.add(BASE_SLAP_FALLBACK_URL);
    }
    for (const url of urls) {
      try {
        const probe = new Audio(url);
        probe.preload = 'auto';
        probe.load();
      } catch {
        // Ignore preload errors in non-browser/restricted environments
      }
    }
  }

  getVolume(): number {
    return this.volume;
  }

  isMuted(): boolean {
    return this.muted;
  }

  getActiveVoiceCount(): number {
    return this.activeVoices.length;
  }

  updateSettings(volume: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : this.volume));
    this.muted = Boolean(muted);
    const effective = this.muted ? 0 : this.volume * 0.85;
    for (const voice of this.activeVoices) {
      try {
        voice.el.volume = effective;
        voice.el.muted = this.muted;
      } catch {
        // Ignore element errors
      }
    }
  }

  private playUrl(url: string, gainScale = 0.85): boolean {
    if (!url || this.muted || this.volume <= 0.01 || typeof Audio === 'undefined') return false;

    // Enforce bounded voice pool by recycling only the oldest overlapping voice if saturated.
    if (this.activeVoices.length >= MAX_ACTIVE_SLAP_VOICES) {
      const oldest = this.activeVoices.shift();
      oldest?.cleanup();
    }

    try {
      const el = new Audio(url);
      el.volume = Math.max(0, Math.min(1, this.volume * gainScale));
      el.muted = this.muted;
      el.preload = 'auto';

      let cleaned = false;
      const voice: ActiveSlapVoice = {
        el,
        startedAt: Date.now(),
        cleanup: () => {
          if (cleaned) return;
          cleaned = true;
          const idx = this.activeVoices.indexOf(voice);
          if (idx >= 0) {
            this.activeVoices.splice(idx, 1);
          }
          el.removeEventListener('ended', voice.cleanup);
          el.removeEventListener('error', voice.cleanup);
          try {
            el.pause();
            el.src = '';
          } catch {
            // ignore
          }
        },
      };

      this.activeVoices.push(voice);
      el.addEventListener('ended', voice.cleanup, { once: true });
      el.addEventListener('error', voice.cleanup, { once: true });

      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          voice.cleanup();
        });
      }
      return true;
    } catch {
      return false;
    }
  }

  playBaseSlap(): boolean {
    const url = this.baseSlapItem?.url ?? BASE_SLAP_FALLBACK_URL;
    return this.playUrl(url, 0.92);
  }

  play(soundId: string): boolean {
    if (!soundId) return false;
    const item = this.itemsById.get(soundId);
    if (!item) return false;
    return this.playUrl(item.url, 0.82);
  }

  /**
   * Always fires the crisp base slap sound AND simultaneously plays the random meme sound.
   */
  playSlapWithMeme(soundId: string | null | undefined): boolean {
    const basePlayed = this.playBaseSlap();
    let memePlayed = false;
    if (soundId && soundId !== this.baseSlapItem?.id) {
      memePlayed = this.play(soundId);
    } else if (!soundId) {
      const alt = MEME_SLAP_ITEMS.find((item) => item.id !== this.baseSlapItem?.id);
      if (alt) memePlayed = this.playUrl(alt.url, 0.82);
    }
    return basePlayed || memePlayed;
  }

  dispose(): void {
    const copy = [...this.activeVoices];
    this.activeVoices.length = 0;
    for (const voice of copy) {
      voice.cleanup();
    }
  }
}
