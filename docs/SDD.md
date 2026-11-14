# SpeakFlow B2 — Lightweight SDD

## 1. Goal & Problem
Bridge from **A2+ / B1-** to functional **B2** for Tech, Travel, and Everyday conversation by eliminating daily search friction.

Targeted learner gaps:
- **Listening**: Connected speech / linking at native speed.
- **Grammar**: Past vs. present tense consistency, mandatory subjects, avoiding literal Spanish translations.
- **Fluency**: High-frequency conversational chunks ("comodines") + muscle-memory shadowing.

## 2. Architecture
- **Frontend**: Mobile-first PWA (Vite + React + TypeScript) deployed on Vercel (HTTPS).
- **Daily Content Pipeline**: GitHub Actions cron (`05:00 UTC` / `00:00 COT`) runs `scripts/generate-day.mjs` using Gemini (`gemini-2.5-flash`), validates YouTube links via oEmbed (with curated fallback), appends to `public/data/days.json`, and pushes to `main`, triggering automatic Vercel redeployment.
- **Client Persistence**:
  - Checklist & streak in `localStorage`.
  - Listening exercise photos & daily notes in **IndexedDB** (`speakflow-db`).
- **Offline Support**: `public/sw.js` uses Network-First for `/data/days.json` and Cache-First for app shell assets, plus built-in Web Speech API playback for shadowing sentences anywhere.
