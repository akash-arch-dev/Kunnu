import { useCallback, useEffect, useRef, useState } from 'react';
import { Minimize2 } from 'lucide-react';
import {
  MAIN_ROOM_CODE,
  MAX_FRIENDS_PER_ROOM,
  MAX_PLAYERS_PER_ROOM,
  type LobbyStatus,
  type PlayerRole,
  type RoomSnapshot,
} from '@shared/index.ts';
import {
  GameHeader,
  GameSidebar,
  MobilePlayersDrawer,
  RoomPausedOverlay,
} from './components/GameHud.tsx';
import { JoinScreen } from './components/JoinScreen.tsx';
import { VirtualJoystick } from './components/VirtualJoystick.tsx';
import { GameController } from './game/GameController.ts';
import type { NetworkConnectionState } from './game/NetworkClient.ts';
import { useFullscreen } from './hooks/useFullscreen.ts';

interface ActiveSessionView {
  roomCode: string;
  playerId: string;
  role: PlayerRole;
}

const DEFAULT_LOBBY_STATUS: LobbyStatus = {
  roomCode: MAIN_ROOM_CODE,
  playerCount: 0,
  maxPlayers: MAX_PLAYERS_PER_ROOM,
  hasBirthdayBoy: false,
  friendCount: 0,
  maxFriends: MAX_FRIENDS_PER_ROOM,
  phase: 'active',
};

function detectTouchOrMobile(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const hasTouch =
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches ||
    'ontouchstart' in window;
  return hasTouch || window.innerWidth < 1024;
}

export function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<GameController | null>(null);
  const { isFullscreen, toggleFullscreen } = useFullscreen();

  const [connectionState, setConnectionState] = useState<NetworkConnectionState>('connecting');
  const [lobbyStatus, setLobbyStatus] = useState<LobbyStatus>(DEFAULT_LOBBY_STATUS);
  const [session, setSession] = useState<ActiveSessionView | null>(null);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [externalError, setExternalError] = useState<string | null>(null);
  const [showTouchControls, setShowTouchControls] = useState<boolean>(() => detectTouchOrMobile());
  const [playersDrawerOpen, setPlayersDrawerOpen] = useState(false);

  useEffect(() => {
    const controller = new GameController({
      onConnectionChange: (state) => setConnectionState(state),
      onLobbyStatus: (status) => setLobbyStatus(status),
      onSnapshot: (nextSnapshot) => setSnapshot(nextSnapshot),
      onSessionChange: (nextSession) => {
        setSession(nextSession);
        if (!nextSession) {
          setPlayersDrawerOpen(false);
        }
      },
      onEventNotice: (message) => setNotice(message),
      onSessionExpired: (error) => {
        setNotice(null);
        setExternalError(error.message);
      },
      onRttUpdate: (rtt) => setRttMs(rtt),
    });

    controllerRef.current = controller;
    if (canvasRef.current) {
      controller.attachCanvas(canvasRef.current);
    }

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  // Automatically enable joystick when rotating/resizing into a mobile layout.
  useEffect(() => {
    const onResize = () => {
      if (detectTouchOrMobile()) {
        setShowTouchControls(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleEnterRoom = async (
    playerName: string,
    role: PlayerRole,
  ): Promise<{ ok: true } | { ok: false; message: string }> => {
    const controller = controllerRef.current;
    if (!controller) {
      return { ok: false, message: 'Game client is still initializing.' };
    }
    setNotice(null);
    const result = await controller.enterMainRoom(playerName, role);
    if (result.ok) {
      return { ok: true };
    }
    return { ok: false, message: result.error.message };
  };

  const handleLeaveRoom = async () => {
    setNotice(null);
    setExternalError(null);
    setPlayersDrawerOpen(false);
    await controllerRef.current?.leaveRoom();
  };

  const handleJoystickChange = useCallback((x: number, y: number) => {
    controllerRef.current?.setTouchMovement(x, y);
  }, []);

  const isInGame = session !== null && snapshot !== null;

  return (
    <div
      className={`flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#1b120e] text-[#f7ede2] ${
        isFullscreen ? 'fixed inset-0 z-50' : ''
      }`}
    >
      {isInGame && !isFullscreen && (
        <GameHeader
          snapshot={snapshot}
          connectionState={connectionState}
          rttMs={rttMs}
          isFullscreen={isFullscreen}
          showTouchControls={showTouchControls}
          playersDrawerOpen={playersDrawerOpen}
          onToggleFullscreen={() => void toggleFullscreen()}
          onToggleTouchControls={() => setShowTouchControls((prev) => !prev)}
          onTogglePlayersDrawer={() => setPlayersDrawerOpen((prev) => !prev)}
          onLeaveRoom={() => void handleLeaveRoom()}
        />
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="relative flex min-w-0 flex-1 items-center justify-center overflow-hidden bg-[#1b120e]">
          <canvas
            ref={canvasRef}
            data-testid="game-canvas"
            className="pixel-canvas block h-full w-full"
            aria-label="Birthday Party Room game world"
          />

          {!isInGame && (
            <div className="absolute inset-0">
              <JoinScreen
                connectionState={connectionState}
                lobbyStatus={lobbyStatus}
                externalError={externalError}
                isFullscreen={isFullscreen}
                onToggleFullscreen={() => void toggleFullscreen()}
                onClearExternalError={() => setExternalError(null)}
                onEnterRoom={handleEnterRoom}
              />
            </div>
          )}

          {isInGame && isFullscreen && (
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              data-testid="btn-exit-fullscreen"
              aria-label="Exit fullscreen"
              className="absolute top-3 right-3 z-20 inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#8f6142]/60 bg-[#1f130d]/65 text-[#f2e2ce] backdrop-blur-[2px] transition-colors hover:border-[#e6b355] hover:bg-[#261812]/90 focus-visible:outline-2 focus-visible:outline-[#f2c14e]"
            >
              <Minimize2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          {isInGame && showTouchControls && (
            <div className="pointer-events-none absolute bottom-4 left-4 z-20 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] sm:bottom-6 sm:left-6">
              <VirtualJoystick
                disabled={snapshot.phase !== 'active'}
                onChange={handleJoystickChange}
              />
            </div>
          )}

          {isInGame && snapshot.phase === 'paused_birthday_boy_away' && (
            <RoomPausedOverlay reason={snapshot.pausedReason} />
          )}

          {isInGame && !isFullscreen && playersDrawerOpen && (
            <MobilePlayersDrawer
              snapshot={snapshot}
              localPlayerId={session.playerId}
              notice={notice}
              connectionState={connectionState}
              onClose={() => setPlayersDrawerOpen(false)}
            />
          )}
        </main>

        {isInGame && !isFullscreen && (
          <GameSidebar
            snapshot={snapshot}
            localPlayerId={session.playerId}
            notice={notice}
          />
        )}
      </div>
    </div>
  );
}

export default App;
