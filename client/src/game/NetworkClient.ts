import {
  type ClientToServerEvents,
  type GameEvent,
  type LobbyStatus,
  type PlayerInput,
  type PlayerRole,
  type RoomActionResult,
  type RoomErrorData,
  type RoomSnapshot,
  type ServerToClientEvents,
  type SessionJoinedData,
} from '@shared/index.ts';
import { io, type Socket } from 'socket.io-client';

export type NetworkConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export interface ActiveSession {
  roomCode: string;
  playerId: string;
  sessionToken: string;
  role: PlayerRole;
}

export interface NetworkClientListeners {
  onConnectionChange?: (state: NetworkConnectionState) => void;
  onSnapshot?: (snapshot: RoomSnapshot) => void;
  onLobbyStatus?: (status: LobbyStatus) => void;
  onGameEvent?: (event: GameEvent) => void;
  onRoomError?: (error: RoomErrorData) => void;
  onSessionRestored?: (data: SessionJoinedData) => void;
  onSessionExpired?: (error: RoomErrorData) => void;
  onRttUpdate?: (rttMs: number) => void;
}

/**
 * Typed Socket.IO 4.8.4 client wrapper. Keeps reconnect session tokens
 * strictly in memory so transient drops auto-rejoin within 30 seconds.
 */
export class NetworkClient {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private listeners: NetworkClientListeners = {};
  private activeSession: ActiveSession | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private connectionState: NetworkConnectionState = 'disconnected';
  private manualDisconnect = false;

  setListeners(listeners: NetworkClientListeners): void {
    this.listeners = listeners;
  }

  connect(): void {
    if (this.socket) {
      if (!this.socket.connected) {
        this.manualDisconnect = false;
        this.setConnectionState('connecting');
        this.socket.connect();
      }
      return;
    }

    this.manualDisconnect = false;
    this.setConnectionState('connecting');

    // Start with HTTP long-polling then upgrade to WebSocket so reverse proxies
    // and mobile webviews never log noisy failed initial WS handshake errors.
    this.socket = io({
      transports: ['polling', 'websocket'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 3000,
      timeout: 10000,
    });

    this.socket.on('connect', () => {
      this.setConnectionState('connected');
      this.startPingLoop();

      if (this.activeSession) {
        const session = this.activeSession;
        this.socket?.emit(
          'room:reconnect',
          { roomCode: session.roomCode, sessionToken: session.sessionToken },
          (result) => {
            if (result.ok) {
              this.activeSession = {
                roomCode: result.data.roomCode,
                playerId: result.data.playerId,
                sessionToken: result.data.sessionToken,
                role: result.data.role,
              };
              this.listeners.onSessionRestored?.(result.data);
            } else {
              this.activeSession = null;
              this.listeners.onSessionExpired?.(result.error);
            }
          },
        );
      }
    });

    this.socket.on('disconnect', () => {
      this.stopPingLoop();
      if (this.manualDisconnect) {
        this.setConnectionState('disconnected');
      } else {
        this.setConnectionState(this.activeSession ? 'reconnecting' : 'disconnected');
      }
    });

    this.socket.on('connect_error', () => {
      this.setConnectionState(this.activeSession ? 'reconnecting' : 'disconnected');
    });

    this.socket.io.on('reconnect_attempt', () => {
      this.setConnectionState('reconnecting');
    });

    this.socket.on('room:snapshot', (snapshot) => {
      this.listeners.onSnapshot?.(snapshot);
    });

    this.socket.on('lobby:status', (status) => {
      this.listeners.onLobbyStatus?.(status);
    });

    this.socket.on('game:event', (event) => {
      this.listeners.onGameEvent?.(event);
    });

    this.socket.on('room:error', (error) => {
      this.listeners.onRoomError?.(error);
    });

    this.socket.on('server:pong', (payload) => {
      const rtt = Math.max(0, Math.round(Date.now() - payload.clientSentAt));
      this.listeners.onRttUpdate?.(rtt);
    });
  }

  private setConnectionState(next: NetworkConnectionState): void {
    if (this.connectionState === next) {
      return;
    }
    this.connectionState = next;
    this.listeners.onConnectionChange?.(next);
  }

  getConnectionState(): NetworkConnectionState {
    return this.connectionState;
  }

  getActiveSession(): ActiveSession | null {
    return this.activeSession ? { ...this.activeSession } : null;
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.socket?.emit('client:ping', { clientSentAt: Date.now() });
    this.pingTimer = setInterval(() => {
      this.socket?.emit('client:ping', { clientSentAt: Date.now() });
    }, 5000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private ensureSocketReady(): Promise<Socket<ServerToClientEvents, ClientToServerEvents>> {
    this.connect();
    const socket = this.socket!;
    if (socket.connected) {
      return Promise.resolve(socket);
    }
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error('Could not connect to the game server.'));
      }, 8000);

      const onConnect = () => {
        cleanup();
        resolve(socket);
      };

      const onError = () => {
        cleanup();
        reject(new Error('Could not connect to the game server.'));
      };

      const cleanup = () => {
        clearTimeout(timeout);
        socket.off('connect', onConnect);
        socket.off('connect_error', onError);
      };

      socket.once('connect', onConnect);
      socket.once('connect_error', onError);
    });
  }

  async enterMainRoom(playerName: string, role: PlayerRole): Promise<RoomActionResult<SessionJoinedData>> {
    try {
      const socket = await this.ensureSocketReady();
      return await new Promise<RoomActionResult<SessionJoinedData>>((resolve) => {
        socket.emit('room:enter', { playerName, role }, (result) => {
          if (result.ok) {
            this.activeSession = {
              roomCode: result.data.roomCode,
              playerId: result.data.playerId,
              sessionToken: result.data.sessionToken,
              role: result.data.role,
            };
          }
          resolve(result);
        });
      });
    } catch {
      return {
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Unable to reach the game server. Please try again.',
        },
      };
    }
  }

  async leaveRoom(): Promise<void> {
    this.activeSession = null;
    if (!this.socket || !this.socket.connected) {
      return;
    }
    await new Promise<void>((resolve) => {
      this.socket?.emit('room:leave', () => resolve());
    });
  }

  sendInput(input: PlayerInput): void {
    if (!this.socket || !this.socket.connected || !this.activeSession) {
      return;
    }
    this.socket.emit('player:input', input);
  }

  dispose(): void {
    this.manualDisconnect = true;
    this.stopPingLoop();
    this.activeSession = null;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.setConnectionState('disconnected');
  }
}
