import {
  DJ_TRACKS,
  type DjAction,
  type DjState,
} from '@shared/index.ts';

/**
 * Authoritative DJ booth state machine.
 * Tracks only playback metadata and timestamps so clients synchronize locally
 * without transmitting audio bytes over Socket.IO.
 */
export class DjSystem {
  private trackIndex = 0;
  private isPlaying = false;
  private startedAtServerTime: number | null = null;
  private pausedPositionMs = 0;
  private revision = 0;
  private updatedBy: string | null = null;

  getState(): DjState {
    return {
      trackIndex: this.trackIndex,
      isPlaying: this.isPlaying,
      startedAtServerTime: this.startedAtServerTime,
      pausedPositionMs: Math.max(0, Math.round(this.pausedPositionMs)),
      revision: this.revision,
      updatedBy: this.updatedBy,
    };
  }

  derivePositionMs(now: number): number {
    if (!this.isPlaying || this.startedAtServerTime === null) {
      return Math.max(0, this.pausedPositionMs);
    }
    return Math.max(0, this.pausedPositionMs + Math.max(0, now - this.startedAtServerTime));
  }

  applyAction(action: DjAction, actorName: string, now: number): DjState {
    switch (action) {
      case 'play': {
        if (!this.isPlaying) {
          this.isPlaying = true;
          this.startedAtServerTime = now;
          this.revision += 1;
          this.updatedBy = actorName;
        }
        break;
      }
      case 'pause': {
        if (this.isPlaying) {
          this.pausedPositionMs = this.derivePositionMs(now);
          this.isPlaying = false;
          this.startedAtServerTime = null;
          this.revision += 1;
          this.updatedBy = actorName;
        }
        break;
      }
      case 'next': {
        this.trackIndex = (this.trackIndex + 1) % DJ_TRACKS.length;
        this.pausedPositionMs = 0;
        this.startedAtServerTime = this.isPlaying ? now : null;
        this.revision += 1;
        this.updatedBy = actorName;
        break;
      }
    }
    return this.getState();
  }
}
