import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateStreakDays,
  mergeV2SyncSnapshots,
  normalizeIsoTimestamp,
  sanitizeBookmarks,
  type V2SyncSnapshot,
} from './sync.ts';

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

test('mergeV2SyncSnapshots preserves bookmarks across devices despite newer playback tick and respects tombstones', () => {
  const bmA = {
    id: '001:10',
    lessonId: '001-friends-motorcycle-ride',
    lessonTitleEs: 'Moto',
    cueId: 10,
    startMs: 5000,
    en: 'catch up',
    es: 'ponerse al dia',
    phoneticHint: 'ka-chap',
    savedAt: '2026-12-18T10:00:00.000Z',
  };
  const bmB = {
    id: '002:4',
    lessonId: '002-work-coffee-break',
    lessonTitleEs: 'Cafe',
    cueId: 4,
    startMs: 2000,
    en: 'grab a bite',
    es: 'comer algo',
    phoneticHint: 'gra-ba bait',
    savedAt: '2026-12-18T11:00:00.000Z',
  };

  // Stale device played audio later (updatedAt 12:00) without bmB -> bmB must NOT be wiped
  const staleLocal: V2SyncSnapshot = {
    version: 1,
    updatedAt: '2026-12-18T12:00:00.000Z',
    completedIds: [],
    positionsMs: { '001-friends-motorcycle-ride': 15000 },
    dailyMinutes: {},
    playbackRate: 1.0,
    totalMinutesPracticed: 0,
    bookmarks: [bmA],
    deletedBookmarkIds: {},
  };
  const remote: V2SyncSnapshot = {
    version: 1,
    updatedAt: '2026-12-18T11:05:00.000Z',
    completedIds: [],
    positionsMs: {},
    dailyMinutes: {},
    playbackRate: 1.0,
    totalMinutesPracticed: 0,
    bookmarks: [bmA, bmB],
    deletedBookmarkIds: {},
  };

  const merged = mergeV2SyncSnapshots(staleLocal, remote);
  assert.deepEqual(
    merged.bookmarks.map((b) => b.id).sort(),
    ['001:10', '002:4']
  );

  // Deleting bmA on remote with newer tombstone removes it even if staleLocal still holds it
  const remoteDeleted: V2SyncSnapshot = {
    ...remote,
    bookmarks: [bmB],
    deletedBookmarkIds: { '001:10': '2026-12-18T11:30:00.000Z' },
  };
  const mergedAfterDelete = mergeV2SyncSnapshots(staleLocal, remoteDeleted);
  assert.deepEqual(
    mergedAfterDelete.bookmarks.map((b) => b.id),
    ['002:4']
  );
});

test('sanitizeBookmarks and normalizeIsoTimestamp reject malformed entries', () => {
  const cleaned = sanitizeBookmarks([
    null,
    'bad',
    { id: 'x', lessonId: '001', en: 123, cueId: 1, startMs: 0 },
    {
      id: 'valid-1',
      lessonId: '001',
      lessonTitleEs: 'Titulo',
      cueId: 2,
      startMs: 1200,
      en: 'in a bit',
      es: 'en un rato',
      phoneticHint: 'i-na bit',
      savedAt: 'not-a-date',
    },
  ]);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].id, 'valid-1');
  assert.equal(cleaned[0].savedAt, '1970-01-01T00:00:00.000Z');
  assert.equal(normalizeIsoTimestamp('zzzz', '1970-01-01T00:00:00.000Z'), '1970-01-01T00:00:00.000Z');
});
