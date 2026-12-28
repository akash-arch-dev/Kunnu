import {
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type GameEvent,
  type LobbyStatus,
  type PlayerRole,
  type RoomActionResult,
  type RoomErrorData,
  type RoomSnapshot,
  type SessionJoinedData,
} from '@shared/index.ts';
import {
  Camera,
  CollisionSystem,
  EntityManager,
  GameLoop,
  InputManager,
  NetworkClient,
  Renderer,
  World,
  type NetworkConnectionState,
} from './index.ts';

export interface GameControllerCallbacks {
  onConnectionChange: (state: NetworkConnectionState) => void;
  onLobbyStatus: (status: LobbyStatus) => void;
  onSnapshot: (snapshot: RoomSnapshot | null) => void;
  onSessionChange: (session: { roomCode: string; playerId: string; role: PlayerRole } | null) => void;
  onEventNotice: (notice: string) => void;
  onSessionExpired: (error: RoomErrorData) => void;
  onRttUpdate: (rttMs: number) => void;
}

/**
 * Coordinates the headless Canvas 2D game systems and Socket.IO NetworkClient
 * outside React so rendering, camera following, and movement stay smooth.
 */
export class GameController {
  private readonly world: World;
  private readonly camera: Camera;
  private readonly collisionSystem: CollisionSystem;
  private readonly entityManager: EntityManager;
  private readonly inputManager: InputManager;
  private readonly renderer: Renderer;
  private readonly network: NetworkClient;
  private readonly loop: GameLoop;
  private readonly callbacks: GameControllerCallbacks;

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private containerWidth = 1200;
  private containerHeight = 700;
  private inRoom = false;
  private roomPaused = false;
  private pausedReason: string | null = null;
  private shouldSnapCamera = true;

  constructor(callbacks: GameControllerCallbacks) {
    this.callbacks = callbacks;
    this.world = new World();
    this.camera = new Camera(WORLD_WIDTH, WORLD_HEIGHT);
    this.collisionSystem = new CollisionSystem();
    this.entityManager = new EntityManager(this.collisionSystem);
    this.inputManager = new InputManager();
    this.renderer = new Renderer(this.world, this.camera);
    this.network = new NetworkClient();

    this.network.setListeners({
      onConnectionChange: (state) => {
        this.callbacks.onConnectionChange(state);
      },
      onLobbyStatus: (status) => {
        this.callbacks.onLobbyStatus(status);
      },
      onSnapshot: (snapshot) => {
        this.roomPaused = snapshot.phase !== 'active';
        this.pausedReason = snapshot.pausedReason;
        this.entityManager.applySnapshot(snapshot);
        this.callbacks.onSnapshot(snapshot);
      },
      onGameEvent: (event) => {
        this.handleGameEvent(event);
      },
      onSessionRestored: (data) => {
        this.inRoom = true;
        this.roomPaused = data.snapshot.phase !== 'active';
        this.pausedReason = data.snapshot.pausedReason;
        this.entityManager.setLocalPlayerId(data.playerId);
        this.entityManager.applySnapshot(data.snapshot);
        this.shouldSnapCamera = true;
        this.inputManager.setEnabled(true);
        this.callbacks.onSessionChange({
          roomCode: data.roomCode,
          playerId: data.playerId,
          role: data.role,
        });
        this.callbacks.onSnapshot(data.snapshot);
        this.callbacks.onEventNotice('Reconnected to the party.');
      },
      onSessionExpired: (error) => {
        this.exitToMenuState();
        this.callbacks.onSessionExpired(error);
      },
      onRttUpdate: (rtt) => {
        this.callbacks.onRttUpdate(rtt);
      },
    });

    this.loop = new GameLoop({
      onFixedTick: (dtSeconds) => this.handleFixedTick(dtSeconds),
      onFrame: (dtMs, elapsedMs) => this.handleFrame(dtMs, elapsedMs),
    });
  }

  attachCanvas(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    if (this.ctx) {
      this.ctx.imageSmoothingEnabled = false;
    }

    const parent = canvas.parentElement ?? canvas;
    const measure = () => {
      const rect = parent.getBoundingClientRect();
      this.containerWidth = Math.max(240, Math.floor(rect.width));
      this.containerHeight = Math.max(200, Math.floor(rect.height));
    };
    measure();

    this.resizeObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => measure());
      this.resizeObserver.observe(parent);
    }

    this.inputManager.attach();
    this.inputManager.setEnabled(this.inRoom);
    this.network.connect();
    this.loop.start();
  }

  detachCanvas(): void {
    this.loop.stop();
    this.inputManager.detach();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.canvas = null;
    this.ctx = null;
  }

  setTouchMovement(x: number, y: number): void {
    this.inputManager.setTouchVector(x, y);
  }

  async enterMainRoom(playerName: string, role: PlayerRole): Promise<RoomActionResult<SessionJoinedData>> {
    const result = await this.network.enterMainRoom(playerName, role);
    if (result.ok) {
      this.enterRoom(result.data);
    }
    return result;
  }

  async leaveRoom(): Promise<void> {
    await this.network.leaveRoom();
    this.exitToMenuState();
  }

  private enterRoom(data: SessionJoinedData): void {
    this.inRoom = true;
    this.roomPaused = data.snapshot.phase !== 'active';
    this.pausedReason = data.snapshot.pausedReason;
    this.entityManager.clear();
    this.entityManager.setLocalPlayerId(data.playerId);
    this.entityManager.applySnapshot(data.snapshot);
    this.shouldSnapCamera = true;
    this.inputManager.reset();
    this.inputManager.setEnabled(true);
    this.callbacks.onSessionChange({
      roomCode: data.roomCode,
      playerId: data.playerId,
      role: data.role,
    });
    this.callbacks.onSnapshot(data.snapshot);
  }

  private exitToMenuState(): void {
    this.inRoom = false;
    this.roomPaused = false;
    this.pausedReason = null;
    this.shouldSnapCamera = true;
    this.entityManager.clear();
    this.camera.reset();
    this.inputManager.setEnabled(false);
    this.inputManager.reset();
    this.callbacks.onSessionChange(null);
    this.callbacks.onSnapshot(null);
  }

  private handleGameEvent(event: GameEvent): void {
    switch (event.type) {
      case 'player:joined':
        this.callbacks.onEventNotice(`${event.player.name} joined the party.`);
        break;
      case 'player:left':
        this.callbacks.onEventNotice(`${event.playerName} left the room.`);
        break;
      case 'player:disconnected':
        this.callbacks.onEventNotice(
          event.role === 'birthday_boy'
            ? `${event.playerName} disconnected. Room paused for 30s.`
            : `${event.playerName} disconnected. Slot held for 30s.`,
        );
        break;
      case 'player:reconnected':
        this.callbacks.onEventNotice(`${event.player.name} reconnected.`);
        break;
      case 'room:paused':
        this.roomPaused = true;
        this.pausedReason = event.reason;
        this.callbacks.onEventNotice(event.reason);
        break;
      case 'room:resumed':
        this.roomPaused = false;
        this.pausedReason = null;
        this.callbacks.onEventNotice('Birthday Boy is back. Room resumed.');
        break;
    }
  }

  private handleFixedTick(dtSeconds: number): void {
    if (!this.inRoom || this.roomPaused) {
      return;
    }
    const moveVec = this.inputManager.getMovementVector();
    const input = this.entityManager.predictLocalInput(moveVec, dtSeconds);
    if (input) {
      this.network.sendInput(input);
    }
  }

  private handleFrame(dtMs: number, elapsedMs: number): void {
    if (!this.ctx || !this.canvas) {
      return;
    }
    this.entityManager.update(dtMs);

    if (this.inRoom) {
      const localPos = this.entityManager.getLocalPosition();
      if (localPos) {
        this.camera.follow(localPos, dtMs, this.shouldSnapCamera);
        this.shouldSnapCamera = false;
      }
    } else {
      // Gentle zoomed preview pan across the glowing fireplace, banquet table, and sunset windows.
      const panX = this.world.width * 0.5 + Math.sin(elapsedMs * 0.00024) * 190;
      const panY = 300 + Math.sin(elapsedMs * 0.00018) * 68;
      this.camera.follow({ x: panX, y: panY }, dtMs, false);
    }

    const entities = this.inRoom ? this.entityManager.getRenderableEntities() : [];
    this.renderer.render(
      this.ctx,
      this.containerWidth,
      this.containerHeight,
      entities,
      elapsedMs,
      {
        paused: this.inRoom && this.roomPaused,
        pausedReason: this.pausedReason,
        previewMode: !this.inRoom,
      },
    );
  }

  dispose(): void {
    this.detachCanvas();
    this.network.dispose();
    this.renderer.dispose();
  }
}
