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

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured on the server' });
  }

  res.setHeader('Cache-Control', 'no-store');

  try {
    const body: V2EvaluateBody =
      typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

    const audioBase64 = String(body.audioBase64 || '').trim();
    const targetText = String(body.targetText || '').trim();
    const mimeType = normalizeMimeType(body.mimeType);

    if (!audioBase64 || !targetText) {
      return res.status(400).json({ error: 'Missing audioBase64 or targetText' });
    }

    // Short 2-6s clips should be well under 1.5 MB base64
    if (audioBase64.length > 2_000_000) {
      return res.status(413).json({ error: 'Audio clip too long' });
    }

    const linkingContext = body.linkingSpoken
      ? `- Expected connected speech / linking sound (in Spanish phonetics): "${body.linkingSpoken}"${
          body.linkingExplanation ? ` (${body.linkingExplanation})` : ''
        }`
      : '';
    const meaningContext = body.esMeaning ? `- Intended meaning (Spanish): "${body.esMeaning}"` : '';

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
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
      const errText = await geminiRes.text();
      return res.status(502).json({ error: `Gemini error (${geminiRes.status}): ${errText}` });
    }

    const data = await geminiRes.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return res.status(502).json({ error: 'Gemini returned empty evaluation' });
    }

    const parsed = JSON.parse(rawText);
    const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
    const rawWords = Array.isArray(parsed.words) ? parsed.words : [];
    const words: WordScore[] = rawWords
      .filter((w: any) => w && typeof w.word === 'string')
      .map((w: any) => ({
        word: w.word,
        matched: Boolean(w.matched),
        similarity: w.matched ? 1 : 0.35,
      }));

    return res.status(200).json({
      score,
      passed: score >= 70,
      spokenText: typeof parsed.heard === 'string' ? parsed.heard : '',
      targetText,
      words,
      missedWords: words.filter((w) => !w.matched).map((w) => w.word),
      tipEs: typeof parsed.tipEs === 'string' ? parsed.tipEs : '',
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Evaluation error' });
  }
}
