# SpeakFlow

Audio-first everyday English PWA designed for 12–15 minute hands-free listening and connected-speech (*linking*) practice with headphones.

Live demo: [speakflow.jscalle.site](https://speakflow.jscalle.site)

## Key Features

- **Audio-First 6-Stage Loop:** Context intro, full natural conversation, line-by-line breakdown with Spanish explanations, connected-speech/linking drills, echo shadowing, and final natural playback.
- **Multimodal AI Pronunciation Coach:** Records short voice clips via `MediaRecorder` + single-stream `AnalyserNode` (60fps circular harmonic waveform + automatic Voice Activity Detection) and evaluates real connected speech via Gemini Flash multimodal audio (`/api/v2-evaluate`).
- **VisionOS-Inspired Glass UI:** Photographic horizon backdrop with subtle animated grain, dual color-matched glass companions reacting to active speakers, 6-segment Stories progress bar, and an Apple Fitness-style daily 15-minute ring + streak counter.
- **Cross-Device Sync & Offline PWA:** PIN-protected GitHub Gist CRDT sync (`/api/v2-state`) plus Service Worker offline caching with `206 Partial Content` Range support for MP3 audio.
- **Public Demo Mode:** Visitors can browse scenes and play all audio lessons locally without an access PIN; personal cloud sync and Gemini AI evaluation require the owner's PIN.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Lucide Icons, Custom CSS, Service Worker (`public/sw.js`)
- **Backend (Vercel Serverless):**
  - `api/v2-evaluate.ts` — PIN-protected Gemini multimodal audio pronunciation evaluator
  - `api/v2-state.ts` — PIN-protected GitHub Gist CRDT progress & bookmark sync
- **Audio Library Pipeline (`generator/`):** Python (`uv`, `edge-tts`, `ffmpeg`) compiling JSON lesson scripts in `content/v2/lessons/` into MP3 + synchronized cue timelines.

## Local Development

```bash
npm install
npm run dev
```

### Tests & Production Build

```bash
npm run test:v2
npm run build
```

### Regenerating Audio Lessons (Optional)

Requires `uv` and `ffmpeg`:

```bash
npm run generate:v2
```

## Environment Variables (Vercel / Server Only)

Copy `.env.example` to `.env.local` for local serverless testing (never commit real secrets):

| Variable | Description |
|---|---|
| `APP_ACCESS_PIN` | Secret access key (at least 32 random characters; the server rejects shorter values and returns 500) checked via `X-SpeakFlow-Pin` header on `/api/v2-evaluate` and `/api/v2-state`. Generate one with `openssl rand -base64 32` |
| `GEMINI_API_KEY` | Google AI Studio / Gemini API key used server-side by `/api/v2-evaluate` |
| `SYNC_GIST_ID` | Secret GitHub Gist ID storing `speakflow-v2-sync.json` (secret gists are unlisted, not private: anyone with the ID can read them, so keep it out of the repo) |
| `SYNC_GH_TOKEN` | Fine-grained GitHub token with `gist` scope for reading/updating the sync Gist |

## Security

See [SECURITY.md](SECURITY.md) for how to report vulnerabilities privately.

If you deploy your own copy, generate your own access key, never reuse someone else's, and set a budget cap on your Gemini API key in Google Cloud.

## License

Code and lesson content are released under the [MIT License](LICENSE).

The lesson audio in `public/audio/v2/` was synthesized with Microsoft Edge neural voices through [edge-tts](https://github.com/rany2/edge-tts). Rights in those synthetic voices belong to their provider and are not covered by this license; regenerate the audio with your own TTS setup if you need different terms.
