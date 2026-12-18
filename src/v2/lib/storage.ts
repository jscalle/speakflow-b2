import type { PlaybackSpeed, V2Bookmark, V2CatalogItem, V2ProgressState } from '../types';

const STORAGE_KEY = 'speakflow_v2_progress_v1';
export const OFFLINE_AUDIO_CACHE = 'speakflow-audio-offline-v1';

const DEFAULT_PROGRESS: V2ProgressState = {
  completedIds: [],
  positionsMs: {},
  playbackRate: 1.0,
  totalMinutesPracticed: 0,
  bookmarks: [],
};

export function loadV2Progress(): V2ProgressState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROGRESS };
    const parsed = JSON.parse(raw) as Partial<V2ProgressState>;
    return {
      completedIds: Array.isArray(parsed.completedIds) ? parsed.completedIds : [],
      positionsMs: parsed.positionsMs && typeof parsed.positionsMs === 'object' ? parsed.positionsMs : {},
      playbackRate:
        parsed.playbackRate === 0.7 ||
        parsed.playbackRate === 0.85 ||
        parsed.playbackRate === 1.0 ||
        parsed.playbackRate === 1.15
          ? parsed.playbackRate
          : 1.0,
      totalMinutesPracticed:
        typeof parsed.totalMinutesPracticed === 'number' ? parsed.totalMinutesPracticed : 0,
      bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
    };
  } catch {
    return { ...DEFAULT_PROGRESS };
  }
}

export function saveV2Progress(state: V2ProgressState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors
  }
}

export function saveLessonPosition(lessonId: string, timeMs: number): V2ProgressState {
  const state = loadV2Progress();
  state.positionsMs[lessonId] = Math.max(0, Math.floor(timeMs));
  saveV2Progress(state);
  return state;
}

export function markLessonCompleted(lessonId: string, durationSec: number): V2ProgressState {
  const state = loadV2Progress();
  if (!state.completedIds.includes(lessonId)) {
    state.completedIds = [...state.completedIds, lessonId];
    state.totalMinutesPracticed = Math.round(state.totalMinutesPracticed + durationSec / 60);
  }
  state.positionsMs[lessonId] = 0;
  saveV2Progress(state);
  return state;
}

export function savePlaybackSpeed(rate: PlaybackSpeed): V2ProgressState {
  const state = loadV2Progress();
  state.playbackRate = rate;
  saveV2Progress(state);
  return state;
}

export function toggleBookmark(bookmark: V2Bookmark): V2ProgressState {
  const state = loadV2Progress();
  const exists = state.bookmarks.some((b) => b.id === bookmark.id);
  state.bookmarks = exists
    ? state.bookmarks.filter((b) => b.id !== bookmark.id)
    : [bookmark, ...state.bookmarks];
  saveV2Progress(state);
  return state;
}

export function removeBookmark(bookmarkId: string): V2ProgressState {
  const state = loadV2Progress();
  state.bookmarks = state.bookmarks.filter((b) => b.id !== bookmarkId);
  saveV2Progress(state);
  return state;
}

export async function getOfflineCachedLessonIds(lessons: V2CatalogItem[]): Promise<Set<string>> {
  const result = new Set<string>();
  if (typeof caches === 'undefined') return result;
  try {
    const cache = await caches.open(OFFLINE_AUDIO_CACHE);
    for (const lesson of lessons) {
      const match = await cache.match(lesson.audioUrl);
      if (match) result.add(lesson.id);
    }
  } catch {
    // Ignore Cache Storage errors in private mode
  }
  return result;
}

export async function downloadLessonOffline(lesson: V2CatalogItem): Promise<boolean> {
  if (typeof caches === 'undefined') return false;
  const cache = await caches.open(OFFLINE_AUDIO_CACHE);
  const [audioRes, timelineRes] = await Promise.all([
    fetch(lesson.audioUrl),
    fetch(lesson.timelineUrl),
  ]);
  if (!audioRes.ok || !timelineRes.ok) {
    throw new Error('Failed to fetch lesson assets for offline caching');
  }
  await Promise.all([
    cache.put(lesson.audioUrl, audioRes),
    cache.put(lesson.timelineUrl, timelineRes),
  ]);
  return true;
}

export async function removeLessonOffline(lesson: V2CatalogItem): Promise<void> {
  if (typeof caches === 'undefined') return;
  const cache = await caches.open(OFFLINE_AUDIO_CACHE);
  await Promise.all([cache.delete(lesson.audioUrl), cache.delete(lesson.timelineUrl)]);
}
