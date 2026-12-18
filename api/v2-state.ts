const GIST_FILENAME = 'speakflow-v2-sync.json';

interface V2CloudPayload {
  version: number;
  updatedAt: string;
  completedIds: string[];
  positionsMs: Record<string, number>;
  dailyMinutes: Record<string, number>;
  playbackRate: number;
  totalMinutesPracticed: number;
  bookmarks: Array<{
    id: string;
    lessonId: string;
    lessonTitleEs: string;
    cueId: number;
    startMs: number;
    en: string;
    es: string | null;
    phoneticHint: string | null;
    savedAt: string;
  }>;
  theme?: 'obsidian' | 'pearl';
}

function emptyPayload(): V2CloudPayload {
  return {
    version: 1,
    updatedAt: new Date(0).toISOString(),
    completedIds: [],
    positionsMs: {},
    dailyMinutes: {},
    playbackRate: 1.0,
    totalMinutesPracticed: 0,
    bookmarks: [],
  };
}

function sanitizePayload(raw: any): V2CloudPayload {
  const base = emptyPayload();
  if (!raw || typeof raw !== 'object') return base;

  const rate = raw.playbackRate;
  const playbackRate = rate === 0.7 || rate === 0.85 || rate === 1.0 || rate === 1.15 ? rate : 1.0;

  const dailyMinutes: Record<string, number> = {};
  if (raw.dailyMinutes && typeof raw.dailyMinutes === 'object') {
    for (const [k, v] of Object.entries(raw.dailyMinutes)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        dailyMinutes[k] = Math.round(v * 100) / 100;
      }
    }
  }

  const positionsMs: Record<string, number> = {};
  if (raw.positionsMs && typeof raw.positionsMs === 'object') {
    for (const [k, v] of Object.entries(raw.positionsMs)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        positionsMs[k] = Math.floor(v);
      }
    }
  }

  return {
    version: 1,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
    completedIds: Array.isArray(raw.completedIds)
      ? Array.from(new Set(raw.completedIds.filter((id: unknown) => typeof id === 'string')))
      : [],
    positionsMs,
    dailyMinutes,
    playbackRate,
    totalMinutesPracticed:
      typeof raw.totalMinutesPracticed === 'number' && Number.isFinite(raw.totalMinutesPracticed)
        ? Math.max(0, Math.round(raw.totalMinutesPracticed))
        : 0,
    bookmarks: Array.isArray(raw.bookmarks) ? raw.bookmarks.slice(0, 120) : [],
    theme: raw.theme === 'obsidian' || raw.theme === 'pearl' ? raw.theme : undefined,
  };
}

function mergePayloads(existing: V2CloudPayload, incoming: V2CloudPayload): V2CloudPayload {
  const completedIds = Array.from(new Set([...existing.completedIds, ...incoming.completedIds]));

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

  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    completedIds,
    positionsMs,
    dailyMinutes,
    playbackRate: incomingIsNewer ? incoming.playbackRate : existing.playbackRate,
    totalMinutesPracticed,
    bookmarks: incomingIsNewer ? incoming.bookmarks : existing.bookmarks,
    theme: incomingIsNewer ? incoming.theme ?? existing.theme : existing.theme ?? incoming.theme,
  };
}

export default async function handler(req: any, res: any) {
  const gistId = process.env.SYNC_GIST_ID?.trim();
  const ghToken = process.env.SYNC_GH_TOKEN?.trim();

  if (!gistId || !ghToken) {
    return res.status(500).json({ error: 'Cloud sync is not configured on the server' });
  }

  const gistUrl = `https://api.github.com/gists/${gistId}`;
  const ghHeaders = {
    Authorization: `Bearer ${ghToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'speakflow-v2-sync',
  };

  res.setHeader('Cache-Control', 'no-store');

  try {
    const ghRead = await fetch(gistUrl, { headers: ghHeaders });
    if (!ghRead.ok) {
      return res.status(502).json({ error: `GitHub Gist read error (${ghRead.status})` });
    }
    const gistData = await ghRead.json();
    const rawContent = gistData?.files?.[GIST_FILENAME]?.content;
    const existing = rawContent ? sanitizePayload(JSON.parse(rawContent)) : emptyPayload();

    if (req.method === 'GET') {
      return res.status(200).json(existing);
    }

    if (req.method === 'PUT') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const incoming = sanitizePayload(body);
      const merged = mergePayloads(existing, incoming);

      const ghWrite = await fetch(gistUrl, {
        method: 'PATCH',
        headers: { ...ghHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: {
            [GIST_FILENAME]: {
              content: JSON.stringify(merged, null, 2),
            },
          },
        }),
      });

      if (!ghWrite.ok) {
        return res.status(502).json({ error: `GitHub Gist write error (${ghWrite.status})` });
      }

      return res.status(200).json(merged);
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Sync error' });
  }
}
