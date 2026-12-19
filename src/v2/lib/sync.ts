import type { PlaybackSpeed, V2Bookmark } from '../types.ts';

export interface V2SyncSnapshot {
  version: number;
  updatedAt: string;
  completedIds: string[];
  positionsMs: Record<string, number>;
  dailyMinutes: Record<string, number>;
  playbackRate: PlaybackSpeed;
  totalMinutesPracticed: number;
  bookmarks: V2Bookmark[];
  deletedBookmarkIds?: Record<string, string>;
  theme?: 'obsidian' | 'pearl';
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const EPOCH_ISO = new Date(0).toISOString();

export function normalizeIsoTimestamp(raw: unknown, fallback = EPOCH_ISO): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) return fallback;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

export function sanitizeBookmarks(raw: unknown): V2Bookmark[] {
  if (!Array.isArray(raw)) return [];
  const out: V2Bookmark[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 160) : '';
    const lessonId = typeof obj.lessonId === 'string' ? obj.lessonId.trim().slice(0, 120) : '';
    const lessonTitleEs =
      typeof obj.lessonTitleEs === 'string' ? obj.lessonTitleEs.trim().slice(0, 200) : '';
    const en = typeof obj.en === 'string' ? obj.en.trim().slice(0, 400) : '';
    const cueId = typeof obj.cueId === 'number' && Number.isFinite(obj.cueId) ? Math.max(0, Math.floor(obj.cueId)) : -1;
    const startMs =
      typeof obj.startMs === 'number' && Number.isFinite(obj.startMs) && obj.startMs >= 0
        ? Math.floor(obj.startMs)
        : -1;
    if (!id || !lessonId || !en || cueId < 0 || startMs < 0 || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      lessonId,
      lessonTitleEs,
      cueId,
      startMs,
      en,
      es: typeof obj.es === 'string' ? obj.es.trim().slice(0, 400) : null,
      phoneticHint:
        typeof obj.phoneticHint === 'string' ? obj.phoneticHint.trim().slice(0, 300) : null,
      savedAt: normalizeIsoTimestamp(obj.savedAt, EPOCH_ISO),
    });
    if (out.length >= 120) break;
  }
  return out;
}

export function sanitizeDeletedBookmarkIds(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const id = k.trim().slice(0, 160);
    if (!id) continue;
    const ts = normalizeIsoTimestamp(v, '');
    if (!ts) continue;
    entries.push([id, ts]);
  }
  entries.sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
  const out: Record<string, string> = {};
  for (const [id, ts] of entries.slice(0, 200)) {
    out[id] = ts;
  }
  return out;
}

export function mergeBookmarksCRDT(
  aBookmarks: V2Bookmark[],
  bBookmarks: V2Bookmark[],
  aDeleted: Record<string, string> = {},
  bDeleted: Record<string, string> = {}
): { bookmarks: V2Bookmark[]; deletedBookmarkIds: Record<string, string> } {
  const deletedMap: Record<string, string> = { ...sanitizeDeletedBookmarkIds(aDeleted) };
  for (const [id, ts] of Object.entries(sanitizeDeletedBookmarkIds(bDeleted))) {
    if (!deletedMap[id] || ts > deletedMap[id]) {
      deletedMap[id] = ts;
    }
  }

  const byId = new Map<string, V2Bookmark>();
  for (const bm of [...sanitizeBookmarks(aBookmarks), ...sanitizeBookmarks(bBookmarks)]) {
    const prev = byId.get(bm.id);
    if (!prev || bm.savedAt >= prev.savedAt) {
      byId.set(bm.id, bm);
    }
  }

  const bookmarks: V2Bookmark[] = [];
  for (const bm of byId.values()) {
    const delTs = deletedMap[bm.id];
    if (!delTs || bm.savedAt > delTs) {
      bookmarks.push(bm);
    }
  }
  bookmarks.sort((x, y) => (y.savedAt > x.savedAt ? 1 : y.savedAt < x.savedAt ? -1 : 0));

  const trimmedDeleted = sanitizeDeletedBookmarkIds(deletedMap);
  return {
    bookmarks: bookmarks.slice(0, 120),
    deletedBookmarkIds: trimmedDeleted,
  };
}

function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Compute consecutive active days (>= 1 min listened) ending today or yesterday.
 * Keeps streak identical across PC, iPad, and phone.
 */
export function calculateStreakDays(
  dailyMinutes: Record<string, number>,
  todayKey: string,
  minMinutesPerDay = 1
): number {
  const hasToday = (dailyMinutes[todayKey] ?? 0) >= minMinutesPerDay;
  const yesterdayKey = shiftDateKey(todayKey, -1);
  const hasYesterday = (dailyMinutes[yesterdayKey] ?? 0) >= minMinutesPerDay;

  if (!hasToday && !hasYesterday) return 0;

  let cursor = hasToday ? todayKey : yesterdayKey;
  let streak = 0;

  while ((dailyMinutes[cursor] ?? 0) >= minMinutesPerDay) {
    streak += 1;
    cursor = shiftDateKey(cursor, -1);
    if (streak > 3650) break;
  }

  return streak;
}

/**
 * Conflict-free merge between local device state and cloud state.
 */
export function mergeV2SyncSnapshots(
  local: V2SyncSnapshot,
  remote: V2SyncSnapshot
): V2SyncSnapshot {
  const completedIds = Array.from(new Set([...local.completedIds, ...remote.completedIds])).slice(
    0,
    200
  );

  const dailyMinutes: Record<string, number> = { ...local.dailyMinutes };
  for (const [day, mins] of Object.entries(remote.dailyMinutes)) {
    dailyMinutes[day] = Math.max(dailyMinutes[day] ?? 0, mins);
  }

  const localUpdatedAt = normalizeIsoTimestamp(local.updatedAt, EPOCH_ISO);
  const remoteUpdatedAt = normalizeIsoTimestamp(remote.updatedAt, EPOCH_ISO);
  const remoteIsNewer = remoteUpdatedAt >= localUpdatedAt;

  const positionsMs: Record<string, number> = remoteIsNewer
    ? { ...local.positionsMs, ...remote.positionsMs }
    : { ...remote.positionsMs, ...local.positionsMs };

  const totalFromDaily = Math.round(
    Object.values(dailyMinutes).reduce((acc, m) => acc + m, 0)
  );
  const totalMinutesPracticed = Math.max(
    local.totalMinutesPracticed,
    remote.totalMinutesPracticed,
    totalFromDaily
  );

  const { bookmarks, deletedBookmarkIds } = mergeBookmarksCRDT(
    local.bookmarks,
    remote.bookmarks,
    local.deletedBookmarkIds,
    remote.deletedBookmarkIds
  );

  return {
    version: 1,
    updatedAt: remoteIsNewer ? remoteUpdatedAt : localUpdatedAt,
    completedIds,
    positionsMs,
    dailyMinutes,
    playbackRate: remoteIsNewer ? remote.playbackRate : local.playbackRate,
    totalMinutesPracticed,
    bookmarks,
    deletedBookmarkIds,
    theme: remoteIsNewer ? remote.theme ?? local.theme : local.theme ?? remote.theme,
  };
}
