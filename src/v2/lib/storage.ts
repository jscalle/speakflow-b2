import type { PlaybackSpeed, V2Bookmark, V2CatalogItem, V2ProgressState } from '../types';
import {
  type V2SyncSnapshot,
  calculateStreakDays,
  mergeV2SyncSnapshots,
} from './sync';

export type V2VisualTheme = 'obsidian' | 'pearl';

const STORAGE_KEY = 'speakflow_v2_progress_v1';
const THEME_STORAGE_KEY = 'speakflow_v2_theme_v1';
const DAILY_MINUTES_KEY = 'speakflow_v2_daily_minutes_v1';
const UPDATED_AT_KEY = 'speakflow_v2_updated_at_v1';
export const OFFLINE_AUDIO_CACHE = 'speakflow-audio-offline-v1';
export const DAILY_GOAL_MINUTES = 15;

const DEFAULT_PROGRESS: V2ProgressState = {
  completedIds: [],
  positionsMs: {},
  playbackRate: 1.0,
  totalMinutesPracticed: 0,
  bookmarks: [],
};

function touchUpdatedAt(): string {
  const now = new Date().toISOString();
  try {
    localStorage.setItem(UPDATED_AT_KEY, now);
  } catch {
    // Ignore storage errors
  }
  return now;
}

function getLocalUpdatedAt(): string {
  try {
    return localStorage.getItem(UPDATED_AT_KEY) || new Date(0).toISOString();
  } catch {
    return new Date(0).toISOString();
  }
}

export function getTodayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadV2Theme(): V2VisualTheme {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'pearl' || raw === 'obsidian') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'pearl';
}

export function saveV2Theme(theme: V2VisualTheme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage errors
  }
  touchUpdatedAt();
}

export function loadDailyMinutesMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(DAILY_MINUTES_KEY);
    if (!raw) return {};
    const map = JSON.parse(raw) as Record<string, number>;
    return map && typeof map === 'object' ? map : {};
  } catch {
    return {};
  }
}

export function loadTodayMinutes(): number {
  const map = loadDailyMinutesMap();
  return Math.round((map[getTodayKey()] ?? 0) * 10) / 10;
}

export function loadStreakDays(): number {
  return calculateStreakDays(loadDailyMinutesMap(), getTodayKey());
}

export function addTodaySeconds(seconds: number): number {
  if (seconds <= 0) return loadTodayMinutes();
  try {
    const map = loadDailyMinutesMap();
    const key = getTodayKey();
    map[key] = Math.round(((map[key] ?? 0) + seconds / 60) * 100) / 100;
    localStorage.setItem(DAILY_MINUTES_KEY, JSON.stringify(map));
    touchUpdatedAt();
    return Math.round(map[key] * 10) / 10;
  } catch {
    return 0;
  }
}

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
  touchUpdatedAt();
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

export function exportLocalV2Snapshot(): V2SyncSnapshot {
  const progress = loadV2Progress();
  return {
    version: 1,
    updatedAt: getLocalUpdatedAt(),
    completedIds: progress.completedIds,
    positionsMs: progress.positionsMs,
    dailyMinutes: loadDailyMinutesMap(),
    playbackRate: progress.playbackRate,
    totalMinutesPracticed: progress.totalMinutesPracticed,
    bookmarks: progress.bookmarks,
    theme: loadV2Theme(),
  };
}

export function applyV2SyncSnapshot(snapshot: V2SyncSnapshot): V2ProgressState {
  const nextProgress: V2ProgressState = {
    completedIds: snapshot.completedIds,
    positionsMs: snapshot.positionsMs,
    playbackRate: snapshot.playbackRate,
    totalMinutesPracticed: snapshot.totalMinutesPracticed,
    bookmarks: snapshot.bookmarks,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextProgress));
    localStorage.setItem(DAILY_MINUTES_KEY, JSON.stringify(snapshot.dailyMinutes));
    localStorage.setItem(UPDATED_AT_KEY, snapshot.updatedAt);
  } catch {
    // Ignore storage errors
  }
  return nextProgress;
}

export async function pullV2CloudState(): Promise<V2SyncSnapshot> {
  const res = await fetch('/api/v2-state', { method: 'GET', cache: 'no-store' });
  if (!res.ok) throw new Error(`Cloud pull failed (${res.status})`);
  const remote = (await res.json()) as V2SyncSnapshot;
  const local = exportLocalV2Snapshot();
  const merged = mergeV2SyncSnapshots(local, remote);
  applyV2SyncSnapshot(merged);
  return merged;
}

export async function pushV2CloudState(keepalive = false): Promise<V2SyncSnapshot> {
  const snapshot = exportLocalV2Snapshot();
  const res = await fetch('/api/v2-state', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
    keepalive,
  });
  if (!res.ok) throw new Error(`Cloud push failed (${res.status})`);
  const merged = (await res.json()) as V2SyncSnapshot;
  applyV2SyncSnapshot(merged);
  return merged;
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
