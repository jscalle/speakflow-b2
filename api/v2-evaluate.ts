import crypto from 'node:crypto';

interface V2EvaluateBody {
  audioBase64?: string;
  mimeType?: string;
  targetText?: string;
  linkingSpoken?: string | null;
  linkingExplanation?: string | null;
  esMeaning?: string | null;
}

interface WordScore {
  word: string;
  matched: boolean;
  similarity: number;
}

function safeEqualPin(provided: string, expected: string): boolean {
  const bufA = Buffer.from(provided, 'utf8');
  const bufB = Buffer.from(expected, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function normalizeMimeType(raw?: string): string {
  const clean = String(raw || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (
    clean === 'audio/webm' ||
    clean === 'audio/mp4' ||
    clean === 'audio/mpeg' ||
    clean === 'audio/ogg' ||
    clean === 'audio/wav' ||
    clean === 'audio/aac'
  ) {
    return clean;
  }
  return 'audio/webm';
}

function cleanPromptField(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/"/g, "'").trim().slice(0, maxLen);
}

const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedPin = process.env.APP_ACCESS_PIN?.trim();
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!expectedPin || !apiKey) {
    return res.status(500).json({ error: 'Server environment is not configured' });
  }

  res.setHeader('Cache-Control', 'no-store');

  const rawHeaderPin = req.headers?.['x-speakflow-pin'];
  const providedPin = Array.isArray(rawHeaderPin)
    ? String(rawHeaderPin[0] || '').trim()
    : String(rawHeaderPin || '').trim();

  if (!providedPin || !safeEqualPin(providedPin, expectedPin)) {
    return res.status(401).json({ error: 'Unauthorized: valid access PIN required' });
  }

  try {
    let body: V2EvaluateBody = {};
    if (typeof req.body === 'string') {
      if (req.body.length > 2_200_000) {
        return res.status(413).json({ error: 'Audio clip too long' });
      }
      try {
        body = JSON.parse(req.body);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON body' });
      }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body;
    }

    const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const targetText = cleanPromptField(body.targetText, 240);
    const mimeType = normalizeMimeType(body.mimeType);

    if (!audioBase64 || !targetText) {
      return res.status(400).json({ error: 'Missing audioBase64 or targetText' });
    }

    if (audioBase64.length > 2_000_000) {
      return res.status(413).json({ error: 'Audio clip too long' });
    }

    if (!BASE64_RE.test(audioBase64)) {
      return res.status(400).json({ error: 'Invalid base64 audio payload' });
    }

    const linkingSpoken = cleanPromptField(body.linkingSpoken, 160);
    const linkingExplanation = cleanPromptField(body.linkingExplanation, 240);
    const esMeaning = cleanPromptField(body.esMeaning, 240);

    const linkingContext = linkingSpoken
      ? `- Expected connected speech / linking sound (in Spanish phonetics): "${linkingSpoken}"${
          linkingExplanation ? ` (${linkingExplanation})` : ''
        }`
      : '';
    const meaningContext = esMeaning ? `- Intended meaning (Spanish): "${esMeaning}"` : '';

    const prompt = `You are a friendly, sharp English Pronunciation & Connected-Speech Coach evaluating a Spanish-speaking learner.
The learner was asked to say this EXACT English phrase/chunk aloud:
- Target phrase: "${targetText}"
${linkingContext}
${meaningContext}

Listen carefully to the attached audio recording and judge how well a native English speaker would understand the target phrase from what they actually pronounced:
- Judge REAL acoustic pronunciation, rhythm, and natural linking — NEVER penalize natural connected speech or homophones (for example, "if you're" sounding like "if your", "catch up" sounding like "ka-chap", "need this" blending the d/th, "in a bit" sounding like "i-na bit", "gonna"/"wanna").
- If the recording is silent, background noise only, or completely unrelated speech, return score 0.
- Scoring guide:
  - 85-100: Clearly intelligible and natural (even with a mild Spanish accent).
  - 70-84: Understandable with minor vowel/consonant or linking roughness (PASS).
  - 40-69: Partially intelligible, missed key word(s) or unclear pronunciation (RETRY).
  - 0-39: Unintelligible, wrong words, or silence.

Return ONLY valid JSON with this exact schema:
{
  "score": 85,
  "heard": "Short transcription of what you actually heard them pronounce",
  "words": [
    { "word": "Each", "matched": true }
  ],
  "tipEs": "One short, concrete, encouraging tip in Spanish (max 18 words) about what sounded great or the exact sound to adjust using Spanish sound cues."
}`;

    const geminiRes = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { inlineData: { mimeType, data: audioBase64 } },
                { text: prompt },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.1,
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      return res.status(502).json({ error: `Upstream evaluation error (${geminiRes.status})` });
    }

    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return res.status(502).json({ error: 'Upstream returned empty evaluation' });
    }

    let parsed: Record<string, unknown>;
    try {
      const candidate = JSON.parse(rawText);
      if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        return res.status(502).json({ error: 'Invalid evaluation response shape' });
      }
      parsed = candidate as Record<string, unknown>;
    } catch {
      return res.status(502).json({ error: 'Malformed evaluation JSON' });
    }

    const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
    const rawWords = Array.isArray(parsed.words) ? parsed.words : [];
    const words: WordScore[] = rawWords
      .filter((w: any) => w && typeof w.word === 'string')
      .slice(0, 40)
      .map((w: any) => ({
        word: String(w.word).slice(0, 60),
        matched: Boolean(w.matched),
        similarity: w.matched ? 1 : 0.35,
      }));

    return res.status(200).json({
      score,
      passed: score >= 70,
      spokenText: typeof parsed.heard === 'string' ? parsed.heard.slice(0, 240) : '',
      targetText,
      words,
      missedWords: words.filter((w) => !w.matched).map((w) => w.word),
      tipEs: typeof parsed.tipEs === 'string' ? parsed.tipEs.slice(0, 240) : '',
    });
  } catch {
    return res.status(500).json({ error: 'Evaluation error' });
  }
}
