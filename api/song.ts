import crypto from 'node:crypto';

interface SongRequestBody {
  pin?: string;
  youtubeUrl?: string;
  manualQuery?: string;
  genre?: string;
  level?: string;
}

interface ParsedLine {
  sec: number;
  text: string;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractYouTubeId(url: string): string | null {
  const m = url.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

function cleanTrackQuery(rawTitle: string, authorName?: string): string {
  const cleaned = rawTitle
    .replace(/\([^)]*(official|video|audio|lyric|lyrics|hd|4k|remaster|live|hq|mv)[^)]*\)/gi, '')
    .replace(/\[[^\]]*(official|video|audio|lyric|lyrics|hd|4k|remaster|live|hq|mv)[^\]]*\]/gi, '')
    .replace(/\b(official music video|official video|official audio|lyrics|hd|4k)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (authorName && !cleaned.toLowerCase().includes(authorName.toLowerCase().replace(/\s*-\s*topic$/i, ''))) {
    const cleanAuthor = authorName.replace(/\s*-\s*topic$/i, '').replace(/VEVO$/i, '').trim();
    return `${cleaned} ${cleanAuthor}`.trim();
  }
  return cleaned;
}

function parseSyncedLyrics(synced: string): ParsedLine[] {
  const lines: ParsedLine[] = [];
  for (const rawLine of synced.split('\n')) {
    const m = rawLine.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/);
    if (!m) continue;
    const sec = Math.floor(Number(m[1]) * 60 + Number(m[2]));
    const text = m[3].trim();
    if (!text || /^[\[(♪♫].*[\])♪♫]$/.test(text)) continue;
    lines.push({ sec, text });
  }
  return lines;
}

function parsePlainLyrics(plain: string): ParsedLine[] {
  return plain
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\[.*\]$/.test(l))
    .map((text, idx) => ({ sec: idx * 5, text }));
}

function groupIntoStanzas(lines: ParsedLine[]): { startSec: number; endSec: number; linesEn: string[] }[] {
  // Keep up to 24 meaningful lines (~4 to 6 stanzas of 4 lines each) so the lesson stays focused & bite-sized
  const sliced = lines.slice(0, 24);
  const stanzas: { startSec: number; endSec: number; linesEn: string[] }[] = [];
  const chunkSize = 4;

  for (let i = 0; i < sliced.length; i += chunkSize) {
    const group = sliced.slice(i, i + chunkSize);
    if (group.length === 0) continue;
    const startSec = group[0].sec;
    const nextStart = sliced[i + chunkSize]?.sec;
    const endSec = nextStart ? Math.max(startSec + 10, nextStart) : group[group.length - 1].sec + 12;
    stanzas.push({
      startSec,
      endSec,
      linesEn: group.map((g) => g.text),
    });
  }
  return stanzas;
}

async function searchLrclib(query: string) {
  const res = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, {
    headers: { 'User-Agent': 'SpeakFlowB2/1.0' },
    signal: AbortSignal.timeout(7000),
  });
  if (!res.ok) return null;
  const list = (await res.json()) as any[];
  if (!Array.isArray(list) || list.length === 0) return null;
  return list.find((x) => x.syncedLyrics && x.syncedLyrics.length > 80) || list.find((x) => x.plainLyrics) || null;
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedPin = process.env.APP_ACCESS_PIN?.trim();
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!expectedPin || !apiKey) {
    return res.status(500).json({ error: 'Server environment is not configured' });
  }

  const body: SongRequestBody =
    typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  const providedPin = String(body.pin || '').trim();
  if (!providedPin || !safeEqual(providedPin, expectedPin)) {
    return res.status(401).json({ error: 'PIN incorrecto (conecta tu PIN arriba primero)' });
  }

  const youtubeUrl = String(body.youtubeUrl || '').trim();
  const embedId = extractYouTubeId(youtubeUrl);
  if (!embedId) {
    return res.status(400).json({ error: 'Pega un link válido de YouTube (ej. youtube.com/watch?v=...)' });
  }

  try {
    // 1. Fetch real YouTube metadata via oEmbed
    const canonicalUrl = `https://www.youtube.com/watch?v=${embedId}`;
    const oembedRes = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
      { signal: AbortSignal.timeout(6000) }
    );
    const meta = oembedRes.ok ? ((await oembedRes.json()) as any) : null;
    const rawTitle = meta?.title || body.manualQuery || 'Song';
    const rawAuthor = meta?.author_name || '';

    // 2. Fetch synced lyrics from LRCLIB
    const primaryQuery = body.manualQuery?.trim() || cleanTrackQuery(rawTitle, rawAuthor);
    let lrc = await searchLrclib(primaryQuery);
    if (!lrc && body.manualQuery?.trim()) {
      lrc = await searchLrclib(cleanTrackQuery(rawTitle));
    }
    if (!lrc && rawTitle.includes('-')) {
      lrc = await searchLrclib(rawTitle.split('-').slice(0, 2).join(' ').trim());
    }
    if (!lrc) {
      return res.status(404).json({
        error:
          'No encontramos la letra sincronizada automáticamente para ese video. Intenta escribir "Canción - Artista" en el campo opcional.',
      });
    }

    const parsedLines = lrc.syncedLyrics
      ? parseSyncedLyrics(lrc.syncedLyrics)
      : parsePlainLyrics(lrc.plainLyrics);
    const rawStanzas = groupIntoStanzas(parsedLines);
    if (rawStanzas.length === 0) {
      return res.status(404).json({ error: 'La letra encontrada no tiene estrofas utilizables.' });
    }

    // 3. Ask Gemini to enrich these exact stanzas (Spanish meaning, linking tips, fill-in-the-blank words, chunks)
    const prompt = `You are an expert English coach building a song-learning lesson for a Spanish-speaking A2/B1 learner.
Song: "${lrc.trackName || rawTitle}" by "${lrc.artistName || rawAuthor}".

Here are the exact stanzas (with 0-based line indices inside each stanza):
${JSON.stringify(
  rawStanzas.map((s, idx) => ({ stanzaIndex: idx, linesEn: s.linesEn })),
  null,
  2
)}

Return ONLY valid JSON matching this exact schema:
{
  "level": "Estimated CEFR level (e.g. A2, A2+, B1)",
  "stanzas": [
    {
      "stanzaIndex": 0,
      "linesEs": ["Natural Spanish meaning for line 0", "...same exact length as linesEn"],
      "linkingTipEs": "1-2 short sentences in Spanish pointing out how words link/reduce in this stanza (e.g. gonna, don't worry about -> don-wuh-ree-uh-bou).",
      "blanks": [
        {
          "lineIndex": 0,
          "word": "EXACT single word that appears verbatim in linesEn[lineIndex] (choose useful verbs, prepositions, or key nouns, min 3 letters)",
          "distractors": ["plausible wrong word 1", "plausible wrong word 2"]
        }
      ]
    }
  ],
  "reusableChunks": [
    {
      "phrase": "Useful everyday English phrase/chunk from this song",
      "meaningEs": "Natural meaning in Spanish",
      "exampleEn": "Everyday non-song example sentence using that chunk"
    }
  ]
}
Provide 2 blanks per stanza (or 1 if stanza has <3 lines) and 3 reusableChunks.`;

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return res.status(502).json({ error: `Gemini error (${geminiRes.status}): ${errText}` });
    }

    const gData = await geminiRes.json();
    const rawJson = gData?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawJson) {
      return res.status(502).json({ error: 'Gemini no devolvió la lección musical.' });
    }

    const enriched = JSON.parse(rawJson);

    const stanzas = rawStanzas.map((rs, idx) => {
      const enr = (enriched.stanzas || [])[idx] || {};
      const linesEs: string[] = Array.isArray(enr.linesEs) ? enr.linesEs : rs.linesEn.map(() => '');
      // Validate each blank word actually exists in its line (fallback to longest content word if needed)
      const validBlanks = (Array.isArray(enr.blanks) ? enr.blanks : [])
        .filter((b: any) => {
          const line = rs.linesEn[b?.lineIndex];
          if (!line || !b?.word) return false;
          return new RegExp(`\\b${String(b.word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(
            line
          );
        })
        .slice(0, 2);

      return {
        index: idx,
        startSec: rs.startSec,
        endSec: rs.endSec,
        linesEn: rs.linesEn,
        linesEs,
        linkingTipEs: String(enr.linkingTipEs || 'Escucha el ritmo y repite sin pausar entre palabras.'),
        blanks: validBlanks,
      };
    });

    return res.status(200).json({
      id: `song-${embedId}`,
      title: lrc.trackName || rawTitle,
      artist: lrc.artistName || rawAuthor || 'YouTube',
      genre: body.genre || 'Custom',
      level: enriched.level || body.level || 'A2/B1',
      embedId,
      youtubeUrl: canonicalUrl,
      stanzas,
      reusableChunks: Array.isArray(enriched.reusableChunks) ? enriched.reusableChunks : [],
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Error procesando la canción' });
  }
}
