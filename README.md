# Beatzz Web

Live at: https://beatzz-web.onrender.com/

A responsive web version of **Beatzz**, a modern music streaming and discovery web application built with React, TypeScript, Vite, Tailwind CSS, a lightweight server-side API proxy, Web Audio API FX, and IndexedDB/localStorage persistence.

## Features

- **Dark & Light Themes** with responsive sidebar rail (desktop/tablet), bottom navigation (mobile), frosted-glass floating Mini Player, and full-screen Now Playing view.
- **Document Picture-in-Picture** floating mini player popup for cross-tab and cross-app playback controls (Chromium browsers).
- **Multi-Source Music Discovery** via unified `MusicProvider` / `CompositeMusicProvider`:
  - JioSaavn (`saavn.sumit.co`) with shared 60s HTTP 429 circuit breaker
  - Audius with discovery node failover
  - Openverse Audio (Jamendo)
  - Internet Archive Audio
  - Optional read-only Supabase catalog via anonymous auth
  - YouTube Music & MusicBrainz + Cover Art Archive metadata discovery matched to playable streams
  - LRCLIB synced & plain lyrics + Wikipedia artist portraits
- **On-Device Recommendation Engine** blending explicit interests, favorites, playlists, listening history (72h recency decay), and recent searches.
- **Library & Cross-Platform Sharing**:
  - Local audio file import (`MP3`, `M4A`, `FLAC`, `WAV`, `OGG`) and offline track caching in IndexedDB
  - Public Spotify & YouTube Music playlist import
  - Cross-platform **Beatzz Playlist Share Links** (`/playlist#v=1&d=...`, Web ↔ Android compatible) and `.beatzz.json` import/export
- **Web Audio API Equalizer & FX**: 5-band EQ, presets, bass boost, loudness compressor, sleep timer, and Media Session integration.

## Getting Started

```bash
npm install
cp .env.example .env   # optional: configure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY
npm run dev
```

Open `http://localhost:5173/`.

## Scripts

- `npm run dev` — Start Vite dev server with integrated `/api/*` proxy
- `npm run build` — Typecheck and build production bundle to `dist/`
- `npm start` — Run production Node server (`server/prodServer.ts`)
- `npm run typecheck` — Run `tsc --noEmit`
- `npm test` — Run Vitest unit tests
