import { useEffect, useState, type FormEvent } from 'react';
import {
  Disc3,
  Gift,
  Music,
  Pause,
  Play,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DJ_TRACKS,
  GIFT_MESSAGE_MAX_LENGTH,
  giftSendPayloadSchema,
  type DjAction,
  type DjState,
  type GiftOpenedEvent,
  type GiftSummary,
} from '@shared/index.ts';
import type { AudioSettings } from '../game/AudioEngine.ts';

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface DjModalProps {
  djState: DjState;
  nearDj: boolean;
  audioSettings: AudioSettings;
  djProximityPercent?: number;
  autoplayBlocked: boolean;
  onControl: (action: DjAction) => void;
  onUpdateAudioSettings: (partial: Partial<AudioSettings>) => void;
  onUnlockAudio: () => void;
  onClose: () => void;
}

export function DjModal({
  djState,
  nearDj,
  audioSettings,
  djProximityPercent = 100,
  autoplayBlocked,
  onControl,
  onUpdateAudioSettings,
  onUnlockAudio,
  onClose,
}: DjModalProps) {
  const [elapsedMs, setElapsedMs] = useState(djState.pausedPositionMs);

  useEffect(() => {
    const compute = () => {
      if (!djState.isPlaying || djState.startedAtServerTime === null) {
        return djState.pausedPositionMs;
      }
      return Math.max(0, Date.now() - djState.startedAtServerTime);
    };
    setElapsedMs(compute());
    if (!djState.isPlaying) return;
    const id = window.setInterval(() => setElapsedMs(compute()), 250);
    return () => window.clearInterval(id);
  }, [djState]);

  const currentTrack = DJ_TRACKS[djState.trackIndex] ?? DJ_TRACKS[0];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="DJ Booth controls"
      data-testid="dj-modal"
      onClick={onClose}
    >
      <div
        className="rpg-panel w-full max-w-md rounded-xl border border-[#8f6142] bg-[#241610] p-5 text-[#f7ede2]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#4ea89b]/70 bg-[#1f4d48] text-[#8ef0df]">
              <Disc3 className={`h-5 w-5 ${djState.isPlaying ? 'animate-spin' : ''}`} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-[#ffe3a1]">DJ Booth</h2>
              <p className="text-xs text-[#bfa692]">
                {djState.isPlaying ? 'Now Playing' : 'Paused'} · {formatElapsed(elapsedMs)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close DJ controls"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#5a3b29] bg-[#311f16] text-[#d6beaa] hover:border-[#c89854] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {autoplayBlocked && (
          <button
            type="button"
            onClick={onUnlockAudio}
            data-testid="btn-enable-audio"
            className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg border border-[#f2c14e] bg-[#5c3918] px-3 py-2.5 text-xs font-semibold text-[#ffe8ad] hover:bg-[#70461e]"
          >
            <Music className="h-4 w-4" aria-hidden="true" />
            <span>Tap to enable party audio</span>
          </button>
        )}

        {/* Track list */}
        <ul className="mb-4 space-y-1.5" aria-label="Party playlist">
          {DJ_TRACKS.map((track) => {
            const selected = track.index === currentTrack.index;
            return (
              <li
                key={track.id}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                  selected
                    ? 'border-[#f2c14e]/85 bg-[#3f271a] text-[#fff4dd]'
                    : 'border-[#40291d] bg-[#1c120d] text-[#c7ae99]'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold">{track.title}</div>
                  <div className="text-[11px] text-[#a68c79]">
                    {track.source === 'audio' ? 'Special Uploaded Track' : `${track.artist} · ${track.bpm} BPM`}
                  </div>
                </div>
                {selected && (
                  <span className="ml-2 shrink-0 rounded bg-[#5c3b1e] px-1.5 py-0.5 text-[10px] font-semibold text-[#ffe19c]">
                    {djState.isPlaying ? 'LIVE' : 'CUE'}
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        {/* Playback buttons */}
        <div className="mb-4 grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={!nearDj}
            data-testid="btn-dj-play"
            onClick={() => onControl('play')}
            className="flex h-11 items-center justify-center gap-1.5 rounded-lg border border-[#4ea89b]/80 bg-[#1f5953] text-xs font-semibold text-[#e6fffb] transition-colors hover:bg-[#287068] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Play className="h-4 w-4" aria-hidden="true" />
            <span>Play</span>
          </button>
          <button
            type="button"
            disabled={!nearDj}
            data-testid="btn-dj-pause"
            onClick={() => onControl('pause')}
            className="flex h-11 items-center justify-center gap-1.5 rounded-lg border border-[#c89854]/80 bg-[#4f331d] text-xs font-semibold text-[#ffe7be] transition-colors hover:bg-[#664226] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Pause className="h-4 w-4" aria-hidden="true" />
            <span>Pause</span>
          </button>
          <button
            type="button"
            disabled={!nearDj}
            data-testid="btn-dj-next"
            onClick={() => onControl('next')}
            className="flex h-11 items-center justify-center gap-1.5 rounded-lg border border-[#c89854]/80 bg-[#4f331d] text-xs font-semibold text-[#ffe7be] transition-colors hover:bg-[#664226] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <SkipForward className="h-4 w-4" aria-hidden="true" />
            <span>Next</span>
          </button>
        </div>

        {!nearDj && (
          <p className="mb-4 rounded-md border border-[#4b3122] bg-[#1b110c] px-3 py-2 text-xs text-[#c7ae99]">
            Walk over to the DJ Corner (upper-left) to change tracks for everyone. You can adjust your own volume anytime.
          </p>
        )}

        {/* Independent audio volume settings */}
        <div className="space-y-3 border-t border-[#40291d] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#e6d2bf]">Your Audio</span>
            <button
              type="button"
              data-testid="btn-audio-mute"
              onClick={() => onUpdateAudioSettings({ muted: !audioSettings.muted })}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium ${
                audioSettings.muted
                  ? 'border-[#d9584f] bg-[#4a221d] text-[#ffd4cf]'
                  : 'border-[#5a3b29] bg-[#311f16] text-[#e8d5c2]'
              }`}
            >
              {audioSettings.muted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Muted</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sound On</span>
                </>
              )}
            </button>
          </div>

          <label className="block text-xs text-[#cbb5a2]">
            <div className="mb-1 flex justify-between">
              <span>Music Volume</span>
              <span className="font-mono tabular-nums">
                {Math.round(audioSettings.musicVolume * 100)}%
                <span className="ml-1.5 text-[11px] text-[#9e8776]">
                  · DJ distance {djProximityPercent}%
                </span>
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(audioSettings.musicVolume * 100)}
              onChange={(e) => onUpdateAudioSettings({ musicVolume: Number(e.target.value) / 100 })}
              className="h-2 w-full accent-[#f2c14e]"
            />
          </label>

          <label className="block text-xs text-[#cbb5a2]">
            <div className="mb-1 flex justify-between">
              <span>Effects Volume</span>
              <span className="font-mono tabular-nums">{Math.round(audioSettings.sfxVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(audioSettings.sfxVolume * 100)}
              onChange={(e) => onUpdateAudioSettings({ sfxVolume: Number(e.target.value) / 100 })}
              className="h-2 w-full accent-[#4ea89b]"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

interface GiftComposeModalProps {
  onSend: (message: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  onClose: () => void;
}

export function GiftComposeModal({ onSend, onClose }: GiftComposeModalProps) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = giftSendPayloadSchema.safeParse({ message });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please enter a valid birthday wish.');
      return;
    }
    setSubmitting(true);
    const res = await onSend(parsed.data.message);
    setSubmitting(false);
    if (res.ok) {
      onClose();
    } else {
      setError(res.message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Send a birthday gift"
      data-testid="gift-compose-modal"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rpg-panel w-full max-w-md rounded-xl border border-[#b07ab8] bg-[#24161a] p-5 text-[#f7ede2]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e3a84f]/70 bg-[#5e2f66] text-[#ffe19c]">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-[#ffe3a1]">Leave a Gift</h2>
              <p className="text-xs text-[#ccb2ca]">Only the Birthday Boy can open it</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gift form"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#5e3a61] bg-[#362038] text-[#e0c6e3] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <label className="block text-xs font-medium text-[#ebd8eb]">
          Birthday Message
          <textarea
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              if (error) setError(null);
            }}
            maxLength={GIFT_MESSAGE_MAX_LENGTH}
            rows={4}
            placeholder="Write a warm wish for the Birthday Boy..."
            data-testid="gift-message-input"
            className="mt-1.5 w-full resize-none rounded-lg border border-[#6e4673] bg-[#1a1014] p-3 text-sm text-[#fff3fa] placeholder:text-[#8f728f] focus:border-[#f2c14e] focus:outline-none"
          />
        </label>

        <div className="mt-1.5 flex items-center justify-between text-xs text-[#bfa1bf]">
          <span className="text-[#f59c9c]">{error ?? ''}</span>
          <span className="font-mono tabular-nums">
            {message.length}/{GIFT_MESSAGE_MAX_LENGTH}
          </span>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-lg border border-[#5e3a61] bg-[#2e1c24] px-4 text-xs font-medium text-[#e0c6e3]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || message.trim().length === 0}
            data-testid="btn-send-gift"
            className="flex h-10 items-center gap-1.5 rounded-lg border border-[#ffe082]/90 bg-[#8d4394] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#a652ad] disabled:opacity-45"
          >
            <Gift className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Wrapping...' : 'Send Gift'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

interface GiftInboxModalProps {
  gifts: GiftSummary[];
  onOpenGift: (giftId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  onClose: () => void;
}

export function GiftInboxModal({ gifts, onOpenGift, onClose }: GiftInboxModalProps) {
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleOpen = async (giftId: string) => {
    setError(null);
    setOpeningId(giftId);
    const res = await onOpenGift(giftId);
    setOpeningId(null);
    if (!res.ok) setError(res.message);
  };

  const unopened = gifts.filter((g) => !g.opened);
  const opened = gifts.filter((g) => g.opened);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Birthday gifts inbox"
      data-testid="gift-inbox-modal"
      onClick={onClose}
    >
      <div
        className="rpg-panel flex max-h-[85dvh] w-full max-w-md flex-col rounded-xl border border-[#e3a84f] bg-[#241610] p-5 text-[#f7ede2]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#ffe082]/70 bg-[#5e2f66] text-[#ffe19c]">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-[#ffe3a1]">Your Gifts</h2>
              <p className="text-xs text-[#bfa692]">
                {unopened.length} unopened · {opened.length} opened
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gifts"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#5a3b29] bg-[#311f16] text-[#d6beaa] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <p className="mb-2 rounded-md border border-[#a35547] bg-[#3f221d] px-3 py-2 text-xs text-[#ffd7d0]">
            {error}
          </p>
        )}

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
          {gifts.length === 0 && (
            <p className="py-6 text-center text-xs text-[#bfa692]">
              No gifts on the table yet. Ask your friends to visit the Gift Corner!
            </p>
          )}

          {unopened.map((gift) => (
            <div
              key={gift.id}
              data-testid={`gift-row-${gift.id}`}
              className="flex items-center justify-between gap-3 rounded-lg border border-[#e3a84f]/70 bg-[#35202b] p-3"
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#fff1d6]">
                  From {gift.senderName}
                </div>
                <div className="text-xs text-[#d6b6c9]">Wrapped gift — tap to unwrap</div>
              </div>
              <button
                type="button"
                disabled={openingId === gift.id}
                data-testid={`btn-open-gift-${gift.id}`}
                onClick={() => void handleOpen(gift.id)}
                className="shrink-0 rounded-lg border border-[#ffe082] bg-[#8f4496] px-3 py-2 text-xs font-semibold text-white hover:bg-[#a652ad] disabled:opacity-50"
              >
                {openingId === gift.id ? 'Opening...' : 'Open'}
              </button>
            </div>
          ))}

          {opened.map((gift) => (
            <div
              key={gift.id}
              data-testid={`gift-opened-${gift.id}`}
              className="rounded-lg border border-[#4b3122] bg-[#1b120d] p-3"
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#f6d992]">From {gift.senderName}</span>
                <span className="text-[#9e8776]">Opened</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#f7ede2]">
                {gift.message ?? ''}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GiftRevealModal({
  event,
  onClose,
}: {
  event: GiftOpenedEvent;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Gift revealed"
      data-testid="gift-reveal-modal"
      onClick={onClose}
    >
      <div
        className="rpg-panel w-full max-w-sm rounded-xl border-2 border-[#f2c14e] bg-[#2a191c] p-6 text-center text-[#fff5e6]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#ffe082] bg-[#7a3f7d]">
          <Sparkles className="h-6 w-6 text-[#ffe082]" aria-hidden="true" />
        </div>
        <h2 className="font-display text-sm font-bold text-[#ffe3a1]">
          Gift from {event.gift.senderName}
        </h2>
        <p
          data-testid="gift-reveal-message"
          className="mt-3 rounded-lg border border-[#5e3a4b] bg-[#1b1012] p-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#fff5eb]"
        >
          {event.gift.message}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 h-10 rounded-lg border border-[#ffe082] bg-[#8f4496] px-6 text-xs font-semibold text-white hover:bg-[#a652ad]"
        >
          Awesome!
        </button>
      </div>
    </div>
  );
}
