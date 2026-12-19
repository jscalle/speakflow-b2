import crypto from 'node:crypto';

const GIST_FILENAME = 'speakflow-v2-sync.json';
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;
const EPOCH_ISO = new Date(0).toISOString();

function safeEqualPin(provided: string, expected: string): boolean {
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

interface V2BookmarkPayload {
  id: string;
  lessonId: string;
  lessonTitleEs: string;
  cueId: number;
  startMs: number;
  en: string;
  es: string | null;
  phoneticHint: string | null;
  savedAt: string;
}

interface V2CloudPayload {
  version: number;
  updatedAt: string;
  completedIds: string[];
  positionsMs: Record<string, number>;
  dailyMinutes: Record<string, number>;
  playbackRate: number;
  totalMinutesPracticed: number;
  bookmarks: V2BookmarkPayload[];
  deletedBookmarkIds: Record<string, string>;
  theme?: 'obsidian' | 'pearl';
}

function normalizeIsoTimestamp(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!ISO_DATE_RE.test(trimmed)) return fallback;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : fallback;
}

function emptyPayload(): V2CloudPayload {
  return {
    version: 1,
    updatedAt: EPOCH_ISO,
    completedIds: [],
    positionsMs: {},
    dailyMinutes: {},
    playbackRate: 1.0,
    totalMinutesPracticed: 0,
    bookmarks: [],
    deletedBookmarkIds: {},
  };
}

function sanitizeBookmarks(raw: unknown): V2BookmarkPayload[] {
  if (!Array.isArray(raw)) return [];
  const out: V2BookmarkPayload[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim().slice(0, 160) : '';
    const lessonId = typeof obj.lessonId === 'string' ? obj.lessonId.trim().slice(0, 120) : '';
    const lessonTitleEs =
      typeof obj.lessonTitleEs === 'string' ? obj.lessonTitleEs.trim().slice(0, 200) : '';
    const en = typeof obj.en === 'string' ? obj.en.trim().slice(0, 400) : '';
    const cueId =
      typeof obj.cueId === 'number' && Number.isFinite(obj.cueId)
        ? Math.max(0, Math.floor(obj.cueId))
        : -1;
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

function sanitizeDeletedBookmarkIds(raw: unknown): Record<string, string> {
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

function sanitizePayload(raw: any, fallbackUpdatedAt = EPOCH_ISO): V2CloudPayload {
  const base = emptyPayload();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const rate = raw.playbackRate;
  const playbackRate = rate === 0.7 || rate === 0.85 || rate === 1.0 || rate === 1.15 ? rate : 1.0;

  const dailyMinutes: Record<string, number> = {};
  if (raw.dailyMinutes && typeof raw.dailyMinutes === 'object' && !Array.isArray(raw.dailyMinutes)) {
    const dayEntries = Object.entries(raw.dailyMinutes)
      .filter(
        ([k, v]) =>
          /^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0
      )
      .sort(([a], [b]) => (b > a ? 1 : b < a ? -1 : 0))
      .slice(0, 400);
    for (const [k, v] of dayEntries) {
      dailyMinutes[k] = Math.min(1440, Math.round((v as number) * 100) / 100);
    }
  }

  const positionsMs: Record<string, number> = {};
  if (raw.positionsMs && typeof raw.positionsMs === 'object' && !Array.isArray(raw.positionsMs)) {
    let count = 0;
    for (const [k, v] of Object.entries(raw.positionsMs)) {
      const key = k.trim().slice(0, 120);
      if (key && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        positionsMs[key] = Math.floor(v);
        count += 1;
        if (count >= 200) break;
      }
    }
  }

  const completedSet = new Set<string>();
  if (Array.isArray(raw.completedIds)) {
    for (const id of raw.completedIds) {
      if (typeof id === 'string') {
        const clean = id.trim().slice(0, 120);
        if (clean) completedSet.add(clean);
        if (completedSet.size >= 200) break;
      }
    }
  }

  return {
    version: 1,
    updatedAt: normalizeIsoTimestamp(raw.updatedAt, fallbackUpdatedAt),
    completedIds: Array.from(completedSet),
    positionsMs,
    dailyMinutes,
    playbackRate,
    totalMinutesPracticed:
      typeof raw.totalMinutesPracticed === 'number' && Number.isFinite(raw.totalMinutesPracticed)
        ? Math.max(0, Math.round(raw.totalMinutesPracticed))
        : 0,
    bookmarks: sanitizeBookmarks(raw.bookmarks),
    deletedBookmarkIds: sanitizeDeletedBookmarkIds(raw.deletedBookmarkIds),
    theme: raw.theme === 'obsidian' || raw.theme === 'pearl' ? raw.theme : undefined,
  };
}

function mergeBookmarksCRDT(
  existing: V2CloudPayload,
  incoming: V2CloudPayload
): { bookmarks: V2BookmarkPayload[]; deletedBookmarkIds: Record<string, string> } {
  const deletedMap: Record<string, string> = { ...existing.deletedBookmarkIds };
  for (const [id, ts] of Object.entries(incoming.deletedBookmarkIds)) {
    if (!deletedMap[id] || ts > deletedMap[id]) {
      deletedMap[id] = ts;
    }
  }

  const byId = new Map<string, V2BookmarkPayload>();
  for (const bm of [...existing.bookmarks, ...incoming.bookmarks]) {
    const prev = byId.get(bm.id);
    if (!prev || bm.savedAt >= prev.savedAt) {
      byId.set(bm.id, bm);
    }
  }

  const bookmarks: V2BookmarkPayload[] = [];
  for (const bm of byId.values()) {
    const delTs = deletedMap[bm.id];
    if (!delTs || bm.savedAt > delTs) {
      bookmarks.push(bm);
    }
  }
  bookmarks.sort((x, y) => (y.savedAt > x.savedAt ? 1 : y.savedAt < x.savedAt ? -1 : 0));

  return {
    bookmarks: bookmarks.slice(0, 120),
    deletedBookmarkIds: sanitizeDeletedBookmarkIds(deletedMap),
  };
}

function mergePayloads(existing: V2CloudPayload, incoming: V2CloudPayload): V2CloudPayload {
  const completedIds = Array.from(new Set([...existing.completedIds, ...incoming.completedIds])).slice(
    0,
    200
  );

  const dailyMinutes: Record<string, number> = { ...existing.dailyMinutes };
  for (const [day, mins] of Object.entries(incoming.dailyMinutes)) {
    dailyMinutes[day] = Math.max(dailyMinutes[day] ?? 0, mins);
  }

  const incomingIsNewer = incoming.updatedAt >= existing.updatedAt;
  const positionsMs: Record<string, number> = incomingIsNewer
    ? { ...existing.positionsMs, ...incoming.positionsMs }
    : { ...incoming.positionsMs, ...existing.positionsMs };

  const totalFromDaily = Math.round(
    Object.values(dailyMinutes).reduce((acc, m) => acc + m, 0)
  );
  const totalMinutesPracticed = Math.max(
    existing.totalMinutesPracticed,
    incoming.totalMinutesPracticed,
    totalFromDaily
  );

  const { bookmarks, deletedBookmarkIds } = mergeBookmarksCRDT(existing, incoming);
  const mergedUpdatedAt = incomingIsNewer ? incoming.updatedAt : existing.updatedAt;

  return {
    version: 1,
    updatedAt: mergedUpdatedAt,
    completedIds,
    positionsMs,
    dailyMinutes,
    playbackRate: incomingIsNewer ? incoming.playbackRate : existing.playbackRate,
    totalMinutesPracticed,
    bookmarks,
    deletedBookmarkIds,
    theme: incomingIsNewer ? incoming.theme ?? existing.theme : existing.theme ?? incoming.theme,
  };
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET' && req.method !== 'PUT') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedPin = process.env.APP_ACCESS_PIN?.trim();
  const gistId = process.env.SYNC_GIST_ID?.trim();
  const ghToken = process.env.SYNC_GH_TOKEN?.trim();

  if (!expectedPin || !gistId || !ghToken) {
    return res.status(500).json({ error: 'Cloud sync is not configured on the server' });
  }

  res.setHeader('Cache-Control', 'no-store');

  const rawHeaderPin = req.headers?.['x-speakflow-pin'];
  const providedPin = Array.isArray(rawHeaderPin)
    ? String(rawHeaderPin[0] || '').trim()
    : String(rawHeaderPin || '').trim();

  if (!providedPin || !safeEqualPin(providedPin, expectedPin)) {
    return res.status(401).json({ error: 'Unauthorized: valid access PIN required' });
  }

  const gistUrl = `https://api.github.com/gists/${gistId}`;
  const ghHeaders = {
    Authorization: `Bearer ${ghToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'speakflow-v2-sync',
  };

  try {
    let incoming: V2CloudPayload | null = null;
    if (req.method === 'PUT') {
      let body: unknown = {};
      if (typeof req.body === 'string') {
        if (req.body.length > 512_000) {
          return res.status(413).json({ error: 'Sync payload too large' });
        }
        try {
          body = JSON.parse(req.body);
        } catch {
          return res.status(400).json({ error: 'Invalid JSON body' });
        }
      } else if (req.body && typeof req.body === 'object') {
        body = req.body;
      }
      incoming = sanitizePayload(body, EPOCH_ISO);
    }

    const parseGistPayload = (gistData: any): { ok: true; payload: V2CloudPayload } | { ok: false; error: string } => {
      const gistFile = gistData?.files?.[GIST_FILENAME];
      if (gistFile?.truncated) {
        return { ok: false, error: 'GitHub Gist file truncated' };
      }
      if (typeof gistFile?.content !== 'string' || !gistFile.content.trim()) {
        return { ok: true, payload: emptyPayload() };
      }
      try {
        return { ok: true, payload: sanitizePayload(JSON.parse(gistFile.content), EPOCH_ISO) };
      } catch {
        return { ok: false, error: 'GitHub Gist JSON is corrupted' };
      }
    };

    const readGistSnapshot = async (version?: string) => {
      const url = version ? `${gistUrl}/${encodeURIComponent(version)}` : gistUrl;
      const ghRead = await fetch(url, {
        headers: ghHeaders,
        signal: AbortSignal.timeout(8000),
      });
      if (!ghRead.ok) {
        return { ok: false as const, status: 502, error: `GitHub Gist read error (${ghRead.status})` };
      }
      const gistData = await ghRead.json();
      const parsed = parseGistPayload(gistData);
      if (!parsed.ok) {
        return { ok: false as const, status: 502, error: parsed.error };
      }
      const headVersion: string | null =
        typeof gistData?.history?.[0]?.version === 'string' ? gistData.history[0].version : null;
      const etag = ghRead.headers.get('etag');
      return { ok: true as const, payload: parsed.payload, headVersion, etag };
    };

    const initial = await readGistSnapshot();
    if (!initial.ok) {
      return res.status(initial.status).json({ error: initial.error });
    }

    if (req.method === 'GET') {
      return res.status(200).json(initial.payload);
    }

    // Optimistic concurrency control with post-PATCH parent-version verification and bounded retry
    let currentExisting = initial.payload;
    let baseVersion = initial.headVersion;
    let baseEtag = initial.etag;
    const MAX_ATTEMPTS = 3;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      const merged = mergePayloads(currentExisting, incoming!);
      const mergedJson = JSON.stringify(merged, null, 2);
      const existingJson = JSON.stringify(currentExisting, null, 2);

      // Avoid no-op PATCHes when cloud state already contains all incoming updates
      if (mergedJson === existingJson) {
        return res.status(200).json(merged);
      }

      const patchHeaders: Record<string, string> = {
        ...ghHeaders,
        'Content-Type': 'application/json',
      };
      if (baseEtag) {
        patchHeaders['If-Match'] = baseEtag;
      }

      const ghWrite = await fetch(gistUrl, {
        method: 'PATCH',
        headers: patchHeaders,
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          files: {
            [GIST_FILENAME]: {
              content: mergedJson,
            },
          },
        }),
      });

      if (ghWrite.status === 412 || ghWrite.status === 409) {
        if (attempt === MAX_ATTEMPTS - 1) {
          return res.status(409).json({ error: 'Concurrent sync conflict; please retry' });
        }
        const refreshed = await readGistSnapshot();
        if (!refreshed.ok) {
          return res.status(refreshed.status).json({ error: refreshed.error });
        }
        currentExisting = refreshed.payload;
        baseVersion = refreshed.headVersion;
        baseEtag = refreshed.etag;
        continue;
      }

      if (!ghWrite.ok) {
        return res.status(502).json({ error: `GitHub Gist write error (${ghWrite.status})` });
      }

      const writtenData = await ghWrite.json();
      const newHeadVersion: string | null =
        typeof writtenData?.history?.[0]?.version === 'string'
          ? writtenData.history[0].version
          : null;
      const parentVersion: string | null =
        typeof writtenData?.history?.[1]?.version === 'string'
          ? writtenData.history[1].version
          : null;

      // If GitHub did not create a new revision (identical content), we are already up to date
      if (newHeadVersion && baseVersion && newHeadVersion === baseVersion) {
        return res.status(200).json(merged);
      }

      // If another device wrote between our GET and PATCH, parentVersion !== baseVersion.
      // Fetch that concurrent revision, merge it with our merged payload, and retry.
      if (baseVersion && parentVersion && parentVersion !== baseVersion) {
        const concurrentRev = await readGistSnapshot(parentVersion);
        if (!concurrentRev.ok) {
          return res.status(concurrentRev.status).json({ error: concurrentRev.error });
        }
        currentExisting = mergePayloads(concurrentRev.payload, merged);
        baseVersion = newHeadVersion;
        baseEtag = ghWrite.headers.get('etag');
        if (attempt === MAX_ATTEMPTS - 1) {
          return res.status(409).json({ error: 'Concurrent sync conflict; please retry' });
        }
        continue;
      }

      return res.status(200).json(merged);
    }

    return res.status(409).json({ error: 'Concurrent sync conflict; please retry' });
  } catch {
    return res.status(500).json({ error: 'Sync error' });
  }
}
