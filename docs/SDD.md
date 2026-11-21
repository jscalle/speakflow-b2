# SpeakFlow B2 — Lightweight SDD

## 1. Goal & Anti-Translation Core
Bridge from **A2+ / B1-** to functional **B2** for Tech, Travel, and Everyday conversation by **eliminating live Spanish translation** and removing daily search friction.

Core workflow:
1. **Extraction (Blind Listening):** Capture the global idea first without text or mental translation.
2. **Micro-Desglose:** Unlock transcript with color-coded contractions/auxiliaries, linking radar, and 4-pillar self-diagnosis.
3. **Analytical Shadowing:** Imitate rhythm and linked chunks (`0.85x` → `1.0x`) without translating.
4. **Thought Blocks (2 Focus Chunks):** Internalize 2 high-frequency English structures per day instead of literal Spanish translations.
5. **No-Stop Output + QA Audit:** 2-minute continuous speaking or paraphrasing with live rescue connectors, AI QA clarity/grammar/pronunciation feedback, live follow-up question, and B2 pronunciation polish mode.

## 2. Architecture
- **Frontend**: Mobile-first PWA (Vite + React + TypeScript) deployed on Vercel (HTTPS).
- **Backend**: Vercel Serverless Function (`api/evaluate.ts`, `$0/mo`, PIN-protected) calling Gemini multimodal audio evaluation.
- **Daily Content Pipeline**: GitHub Actions cron (`17 5 * * *` UTC / `00:17` COT) runs `scripts/generate-day.mjs` using `gemini-flash-latest` grounded in verified specific YouTube videos, commits to `main`, and auto-deploys via Vercel.
- **Client Persistence**: Progress & 7d Input/Output balance in `localStorage`; photos & QA feedback logs in **IndexedDB** (`speakflow_db`).
