import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateStreakDays, mergeV2SyncSnapshots, type V2SyncSnapshot } from './sync.ts';

test('calculateStreakDays counts consecutive days including yesterday grace period', () => {
  assert.equal(calculateStreakDays({}, '2026-12-18'), 0);
  assert.equal(calculateStreakDays({ '2026-12-18': 0.4 }, '2026-12-18'), 0);
  assert.equal(calculateStreakDays({ '2026-12-18': 5 }, '2026-12-18'), 1);
  assert.equal(
    calculateStreakDays(
      { '2026-12-18': 4, '2026-12-17': 15, '2026-12-16': 10, '2026-12-14': 12 },
      '2026-12-18'
    ),
    3
  );
  // Still active if practiced yesterday even before practicing today
  assert.equal(
    calculateStreakDays({ '2026-12-17': 15, '2026-12-16': 12 }, '2026-12-18'),
    2
  );
});

test('mergeV2SyncSnapshots unions completed lessons and takes max minutes per day', () => {
  const local: V2SyncSnapshot = {
    version: 1,
    updatedAt: '2026-12-18T10:00:00.000Z',
    completedIds: ['001-friends-motorcycle-ride'],
    positionsMs: { '002-work-coffee-break': 45000 },
    dailyMinutes: { '2026-12-17': 12, '2026-12-18': 6 },
    playbackRate: 0.85,
    totalMinutesPracticed: 18,
    bookmarks: [],
  };
  const remote: V2SyncSnapshot = {
    version: 1,
    updatedAt: '2026-12-18T12:00:00.000Z',
    completedIds: ['002-work-coffee-break'],
    positionsMs: { '002-work-coffee-break': 90000, '003-supermarket-finding-items': 12000 },
    dailyMinutes: { '2026-12-17': 15, '2026-12-18': 3 },
    playbackRate: 1.0,
    totalMinutesPracticed: 18,
    bookmarks: [],
  };

  const merged = mergeV2SyncSnapshots(local, remote);
  assert.deepEqual(merged.completedIds.sort(), [
    '001-friends-motorcycle-ride',
    '002-work-coffee-break',
  ]);
  assert.equal(merged.dailyMinutes['2026-12-17'], 15);
  assert.equal(merged.dailyMinutes['2026-12-18'], 6);
  assert.equal(merged.positionsMs['002-work-coffee-break'], 90000);
  assert.equal(merged.positionsMs['003-supermarket-finding-items'], 12000);
  assert.equal(merged.totalMinutesPracticed, 21);
});
