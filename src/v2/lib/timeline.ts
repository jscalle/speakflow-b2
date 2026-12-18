import type { V2Cue, V2Stage } from '../types.ts';

export const V2_STAGES: { key: V2Stage; shortLabel: string; label: string }[] = [
  { key: 'listen', shortLabel: '1. Escucha', label: '1. Escucha natural' },
  { key: 'meaning', shortLabel: '2. Sentido', label: '2. Significado' },
  { key: 'words', shortLabel: '3. Palabras', label: '3. Palabra por palabra' },
  { key: 'linking', shortLabel: '4. Linking', label: '4. Contracciones y linking' },
  { key: 'echo', shortLabel: '5. Eco', label: '5. Práctica de eco' },
  { key: 'replay_review', shortLabel: '6. Final', label: '6. Repetición final' },
];

export function findActiveCueIndex(cues: V2Cue[], timeMs: number): number {
  if (cues.length === 0) return -1;
  if (timeMs <= cues[0].startMs) return 0;

  let lo = 0;
  let hi = cues.length - 1;
  let best = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].startMs <= timeMs) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function getPrevCueStartMs(cues: V2Cue[], activeIndex: number, currentTimeMs: number): number {
  if (cues.length === 0) return 0;
  const idx = Math.max(0, Math.min(activeIndex, cues.length - 1));
  const currentCue = cues[idx];
  // If more than 1.5s into the current cue, restart it; otherwise jump to previous cue
  if (currentTimeMs - currentCue.startMs > 1500) {
    return currentCue.startMs;
  }
  const prevIdx = Math.max(0, idx - 1);
  return cues[prevIdx].startMs;
}

export function getNextCueStartMs(cues: V2Cue[], activeIndex: number): number {
  if (cues.length === 0) return 0;
  const nextIdx = Math.min(cues.length - 1, Math.max(0, activeIndex + 1));
  return cues[nextIdx].startMs;
}

export function getStageStartMs(cues: V2Cue[], stage: V2Stage): number | null {
  const match = cues.find((cue) => cue.stage === stage);
  return match ? match.startMs : null;
}

export function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
