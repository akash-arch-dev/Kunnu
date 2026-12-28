# Birthday Party Room (v0.1)

Foundation for a private 4-player top-down 2D pixel-art multiplayer birthday party game built with React, HTML5 Canvas 2D, Express, Socket.IO 4.8.4, Zod, and TypeScript.

This version implements only the core multiplayer architecture, room lifecycle, pixel-art room environment, 4-direction animated characters, server-authoritative movement, collision, prediction/reconciliation, interpolation, and reconnection handling. Future gameplay mechanics (balloons, gifts, DJ, cake, etc.) are intentionally deferred.

## Architecture

- **Authoritative Server (`/server`)**: Node.js + Express + Socket.IO 4.8.4 running a 30 Hz fixed-timestep simulation loop and broadcasting dirty room snapshots at 20 Hz. Player IDs and cryptographically random session tokens are generated strictly on the server and verified via constant-time SHA-256 hash comparison.
- **Shared Core (`/shared`)**: Single source of truth for world dimensions (`1216 × 704`, logical viewport `1200 × 700`, `32 × 32` tiles), furniture colliders, spawn points, deterministic movement/collision math, TypeScript interfaces, Socket.IO typed event contracts, and Zod v4 validation schemas.
- **Client Engine & UI (`/client`)**:
  - React renders only menus, forms, and HUD overlays (`JoinScreen`, `GameHeader`, `GameSidebar`, `RoomPausedOverlay`).
  - A decoupled Canvas 2D engine (`GameController`, `GameLoop`, `Renderer`, `Camera`, `World`, `EntityManager`, `SpriteAnimator`, `InputManager`, `CollisionSystem`, `AssetLoader`, `SpriteSheetFactory`, `NetworkClient`) renders the Y-sorted pixel-art room at the display refresh rate with nearest-neighbor scaling and capped DPR backing buffers.
  - Local players use immediate client-side prediction with server reconciliation; remote players use snapshot interpolation (~95 ms buffer).
- **Reconnection & Pause Rules**:
  - Disconnected players have their slot and state reserved for 30 seconds.
  - If the **Birthday Boy** disconnects, their role remains reserved (never silently transferred) and room movement pauses until they reconnect or the 30-second window expires.
  - Empty rooms are automatically cleaned up.

## Project Structure

```text
/
├── client/                  # React UI and HTML5 Canvas 2D game engine
│   └── src/
│       ├── components/      # JoinScreen, GameHud (header, sidebar, pause overlay)
│       ├── game/            # GameLoop, Renderer, Camera, World, EntityManager, etc.
│       ├── App.tsx
│       ├── index.css
│       └── main.tsx
├── server/                  # Authoritative multiplayer server
│   └── src/
│       ├── httpServer.ts    # Express + HTTP + Socket.IO attachment + /api/health
│       ├── rateLimiter.ts   # Per-socket sliding-window packet rate limiting
│       ├── roomManager.ts   # Room lifecycle, roles, tokens, 30s reconnect, sim tick
│       ├── socketServer.ts  # Typed Socket.IO handlers, Zod validation, 30Hz/20Hz loops
│       └── index.ts
├── shared/                  # Shared types, constants, world layout, collision, Zod schemas
│   └── src/
│       ├── collision.ts
│       ├── constants.ts
│       ├── schemas.ts
│       ├── types.ts
│       ├── world.ts
│       └── index.ts
├── tests/                   # Vitest unit/integration tests and Playwright E2E tests
│   ├── e2e/multiplayer.spec.ts
│   ├── multiplayer.integration.test.ts
│   ├── roomManager.test.ts
│   └── shared.test.ts
├── index.html               # Root HTML entry point
├── server.ts                # Dev/prod server entry point (port 3000)
├── vite.config.ts
├── vitest.config.ts
└── playwright.config.ts
```

## Installation

```bash
npm install
```

## Environment Variables

Copy `.env.example` to `.env` if you want to customize runtime settings:

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP and Socket.IO server port. |
| `CLIENT_ORIGIN` | _(empty / same-origin)_ | Optional comma-separated allowed CORS origins for Socket.IO. |
| `NODE_ENV` | `development` | Set to `production` when running the compiled build. |

## Development

Starts Express, Socket.IO, and Vite middleware together on port `3000`:

```bash
npm run dev
```

## Build & Production Run

Builds the client bundle to `dist/` and bundles the server to `dist-server/server.js`:

```bash
npm run build
NODE_ENV=production npm start
```

## Checks & Tests

```bash
# Type check all workspaces (shared, server, client)
npm run typecheck

# Root lint / strict TypeScript check
npm run lint

# Run Vitest unit and Socket.IO integration tests
npm test

# Run Playwright E2E tests (requires Chromium installed for Playwright)
npm run test:e2e
```

## Manual Multiplayer Testing

1. Run `npm run dev` and open `http://localhost:3000` in **4 separate browser windows or tabs**.
2. In Tab 1, enter a name (max 16 chars), select **Birthday Boy**, and click **Create Room**. Copy the 6-character room code.
3. In Tab 2, switch to **Join Room**, enter a name and room code, try selecting **Birthday Boy** to verify duplicate role rejection, then select **Friend** and join.
4. In Tabs 3 and 4, join the same room code as **Friend**. Verify the room shows `4/4 players` and all four characters appear with distinct colors, name tags, and the Birthday Boy crown.
5. Move each player with **WASD** or **Arrow keys** and verify smooth 8-direction movement, wall/furniture collision, player separation, and synchronized updates across all tabs.
6. Close or drop Tab 1's network connection briefly to verify the room pauses with the Birthday Boy role reserved; reconnect within 30 seconds (keeping the same tab session) to verify the room resumes smoothly. Note: session tokens are intentionally held in memory rather than `localStorage`/`sessionStorage`, so transient socket drops auto-reconnect while a full browser reload requires rejoining.
