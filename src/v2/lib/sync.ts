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
  theme?: 'obsidian' | 'pearl';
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
  const completedIds = Array.from(new Set([...local.completedIds, ...remote.completedIds]));

  const dailyMinutes: Record<string, number> = { ...local.dailyMinutes };
  for (const [day, mins] of Object.entries(remote.dailyMinutes)) {
    dailyMinutes[day] = Math.max(dailyMinutes[day] ?? 0, mins);
  }

  const remoteIsNewer = remote.updatedAt >= local.updatedAt;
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

  return {
    version: 1,
    updatedAt: remoteIsNewer ? remote.updatedAt : local.updatedAt,
    completedIds,
    positionsMs,
    dailyMinutes,
    playbackRate: remoteIsNewer ? remote.playbackRate : local.playbackRate,
    totalMinutesPracticed,
    bookmarks: remoteIsNewer ? remote.bookmarks : local.bookmarks,
    theme: remoteIsNewer ? remote.theme ?? local.theme : local.theme ?? remote.theme,
  };
}
