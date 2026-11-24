import crypto from 'node:crypto';

const GIST_FILENAME = 'speakflow-b2-sync.json';

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export default async function handler(req: any, res: any) {
  const expectedPin = process.env.APP_ACCESS_PIN?.trim();
  const gistId = process.env.SYNC_GIST_ID?.trim();
  const ghToken = process.env.SYNC_GH_TOKEN?.trim();

  if (!expectedPin || !gistId || !ghToken) {
    return res.status(500).json({ error: 'Cloud sync is not configured on the server' });
  }

  const providedPin = String(req.headers['x-app-pin'] || '').trim();
  if (!providedPin || !safeEqual(providedPin, expectedPin)) {
    return res.status(401).json({ error: 'PIN incorrecto' });
  }

  const gistUrl = `https://api.github.com/gists/${gistId}`;
  const ghHeaders = {
    Authorization: `Bearer ${ghToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'speakflow-b2-sync',
  };

  try {
    if (req.method === 'GET') {
      const ghRes = await fetch(gistUrl, { headers: ghHeaders });
      if (!ghRes.ok) {
        return res.status(502).json({ error: `GitHub Gist read error (${ghRes.status})` });
      }
      const data = await ghRes.json();
      const content = data?.files?.[GIST_FILENAME]?.content;
      const parsed = content ? JSON.parse(content) : { version: 1, progress: {}, game: null, logs: [] };
      return res.status(200).json(parsed);
    }

    if (req.method === 'PUT') {
      const payload = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const sanitized = {
        version: 1,
        updatedAt: new Date().toISOString(),
        progress: payload.progress || {},
        game: payload.game || null,
        logs: Array.isArray(payload.logs)
          ? payload.logs.slice(0, 40).map((l: any) => ({
              id: l.id,
              dayId: l.dayId,
              date: l.date,
              note: l.note,
              feedback: l.feedback,
              createdAt: l.createdAt,
            }))
          : [],
      };

      const ghRes = await fetch(gistUrl, {
        method: 'PATCH',
        headers: { ...ghHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          files: {
            [GIST_FILENAME]: {
              content: JSON.stringify(sanitized),
            },
          },
        }),
      });

      if (!ghRes.ok) {
        return res.status(502).json({ error: `GitHub Gist write error (${ghRes.status})` });
      }

      return res.status(200).json({ ok: true, updatedAt: sanitized.updatedAt });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Sync error' });
  }
}
