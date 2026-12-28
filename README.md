# Birthday Party Room — v1.0

A private, 4-player top-down 2D pixel-art multiplayer birthday party game built with HTML5 Canvas 2D, React, TypeScript, Express, Socket.IO 4.8.4, and Zod.

## Features

- **Single shared party room (`PARTY1`)** with up to 4 players: **1 Birthday Boy** and up to **3 Friends**. Server generates player IDs and session tokens, pauses gameplay if the Birthday Boy disconnects, and restores exact state within the 30-second reconnect window.
- **Five decorated pixel-art zones** (1600×960 world with zoomed top-down follow camera):
  1. **DJ Corner** (upper-left) — Animated DJ booth & speakers with synchronized playback controls.
  2. **Balloon Area** (upper-right) — 12 floating balloons hiding one server-chosen golden key.
  3. **Central Cake Area** — Locked two-tier birthday cake unlocked by the golden key, cut once into 4 slices.
  4. **Social Area** — Banquet table, chairs, and open room for emotes and cake-ball fun.
  5. **Gift Corner** (lower-right) — Friends wrap private plain-text birthday messages (up to 300 characters); unopened messages stay hidden until the Birthday Boy opens them.
- **Synchronized DJ Audio** (`AudioEngine.ts`) — First-interaction audio unlock, independent Music/SFX volume sliders, mute toggle, 3 original synthesized Web Audio loops (*Sunset Groove*, *Pixel Confetti*, *Candlelight Jam*), and the uploaded special track (*Birthday Party Anthem*, `/assets/aistudio/muc_c97cecc3.mp3`). Audio buffers are never transmitted over Socket.IO.
- **Party Gameplay & Finale** — Balloon popping, automatic golden-key delivery (even if the Birthday Boy joins later or reconnects), cake unlocking & slicing, atomic slice pickup, feeding slices to other players, Friend → Birthday Boy frosting smear, server-authoritative cake-ball throwing (`30 Hz` physics), 6 quick emotes, and Birthday Finale confetti shower.
- **Android & Mobile Optimization** — `100dvh` fullscreen-ready layout with safe-area insets, portrait & landscape support, background-tab delta clamping, optional `navigator.vibrate()` haptics, and `MobileControls.tsx` using **independent Pointer Events (`pointerId`)** with an analog joystick and separate dedicated action buttons (`CAKE`, `POP`, `DJ`, `GIFT`, `UNLOCK`, `CUT`, `TAKE`, `FEED`, `SMEAR`, `EMOTE`).

## Special Birthday Boy Invite Link

Open **`/kunu`** on your deployed URL (e.g. `https://your-app.onrender.com/kunu`) to automatically join as the **Birthday Boy** named **Kunnu**, complete with a confetti celebration and welcome banner.

## Controls

### Desktop
- **Move**: `WASD` or `Arrow Keys`
- **Aim & Throw Cake Ball**: Drag on the game canvas to aim with the dotted trajectory line and release to fire (or press `Space` / `F` to throw forward)
- **Context Interact**: `E` (unlock/cut/take cake, feed, smear, pop balloon, open DJ or Gift modal)
- **Quick Emotes**: `1`–`6`
- **Fullscreen**: Top header button (hides header/sidebar in fullscreen for a clean view)

### Mobile (Android Chrome, Firefox, Brave)
- **Bottom-left Joystick**: Analog 8-direction movement with dead zone.
- **Bottom-right `CAKE` Aim Joystick**: Drag to aim with the animated dotted trajectory line and release to fire (quick tap throws forward).
- **Dedicated Buttons**: Contextual `POP`, `DJ`, `GIFT`, `UNLOCK`, `CUT`, `TAKE`, `FEED`, `SMEAR`, and `EMOTE`. Each control tracks its own `pointerId` so moving and aiming work simultaneously.

## Project Structure

```
/shared/src/      In-code APP_CONFIG, types, constants, world layout, interaction helpers, Zod schemas
/server/src/      Express + Socket.IO server, RoomManager, and 6 gameplay systems:
                  InteractionSystem, DjSystem, BalloonSystem, CakeSystem,
                  ProjectileSystem, GiftSystem
/client/src/      React UI, Canvas 2D engine, AudioEngine, MobileControls, PartyModals
/public/assets/   Uploaded audio asset (/assets/aistudio/muc_c97cecc3.mp3)
/tests/           Vitest unit & multi-client Socket.IO integration tests
```

## Scripts

- `npm run dev` — Start development server (Express + Vite middleware on port `3000`)
- `npm run build` — Build production client bundle (`/dist`) and server bundle (`/dist-server`)
- `npm run start` — Start production Node.js server (`node dist-server/server.js --prod`)
- `npm run test` — Run Vitest unit and integration tests
- `npm run typecheck` — Strict TypeScript check across workspaces
- `npm run lint` — Run lint/type validation

## Deployment on Render (Zero Environment Variables)

All settings live in `shared/src/config.ts` — no environment variables or `.env` files are required:

1. Create a new **Web Service** on Render connected to your repository.
2. **Build Command**: `npm install && npm run build`
3. **Start Command**: `npm start`
4. The server binds to `0.0.0.0:3000` (Render auto-detects the listening port).
5. Health check endpoint: `GET /api/health`.
6. Share the root URL with friends and send **`/kunu`** to the Birthday Boy!

## Testing & Verification Notes

- Unit and real multi-client Socket.IO integration tests run via `npm test` (Vitest).
- Interactive Playwright/Chromium browser automation and physical Android device testing are not available in this container environment and should be verified on target devices (Chrome, Firefox, Brave Android) before release.
