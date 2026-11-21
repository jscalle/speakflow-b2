import crypto from 'node:crypto';

interface EvaluateRequestBody {
  pin?: string;
  audioBase64?: string;
  mimeType?: string;
  promptEn?: string;
  grammarTargetEs?: string;
  requiredChunks?: string[];
  targetText?: string;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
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

  const body: EvaluateRequestBody =
    typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};

  const providedPin = String(body.pin || '').trim();
  if (!providedPin || !safeEqual(providedPin, expectedPin)) {
    return res.status(401).json({ error: 'PIN incorrecto' });
  }

  const audioBase64 = String(body.audioBase64 || '').trim();
  const mimeType = String(body.mimeType || 'audio/webm').split(';')[0].trim();

  if (!audioBase64) {
    return res.status(400).json({ error: 'No se recibió audio para evaluar' });
  }

  if (audioBase64.length > 4_000_000) {
    return res.status(413).json({ error: 'El audio supera el límite permitido (intenta máx 2 min)' });
  }

  const targetText = String(body.targetText || '').trim();
  const prompt = targetText
    ? `You are a direct, caring Senior English Pronunciation Coach.
The learner is reading aloud this exact B2 target text to polish pronunciation and connected speech:
"${targetText}"

Listen carefully to the attached audio recording. Compare their pronunciation, word stress, -ed/-s endings, and linking against the target text.
Return ONLY valid JSON with this exact schema:
{
  "transcript": "What you actually heard them pronounce.",
  "levelEstimate": "Pronunciation clarity rating (e.g. 75% claro / B1+ -> B2)",
  "pronunciationTips": [
    "Specific word-by-word pronunciation or linking tip in Spanish based on what you heard."
  ],
  "grammarFixes": [
    "Any skipped, added, or misread words compared to the target text (in Spanish)."
  ],
  "clarityFeedback": [],
  "followUpQuestion": "",
  "naturalVersion": "${targetText.replace(/"/g, '\\"')}"
}`
    : `You are a direct, caring Senior English Coach & Call-Center QA Auditor evaluating a Spanish-speaking software developer aiming for B2.
Context of the 2-minute speaking challenge:
- Prompt: "${body.promptEn || 'Speak about your day or a technical/travel situation'}"
- Grammar target: "${body.grammarTargetEs || 'Past tense consistency and mandatory subjects (I, It)'}"
- Target chunks to use: ${(body.requiredChunks || []).join(', ') || 'None specified'}

Listen carefully to the attached audio recording of the learner speaking English.
Evaluate honestly and specifically (do NOT flatter if there are errors):
1. Pronunciation & connected speech/linking.
2. Grammar (past tense consistency, mandatory subjects I/It, literal Spanish translations).
3. QA Clarity & Word Economy: catch rambling/redundancy and semantic mismatches (e.g., saying "improve reading" when they meant "have more time to read", or "something" instead of "someone").
4. Ask ONE short, natural conversational follow-up question in English based on what they just said so they can practice thinking on their feet.

Return ONLY valid JSON with this exact schema:
{
  "transcript": "Faithful transcription of what the learner actually said in English.",
  "levelEstimate": "e.g. B1- / B1 sólido / B1+ / B2-",
  "pronunciationTips": [
    "Specific pronunciation or connected-speech/linking tip in Spanish based on what you heard in this audio."
  ],
  "grammarFixes": [
    "Specific grammar/vocabulary fix in Spanish (e.g. Dijiste 'I was work' -> debe ser 'I was working'; recuerda no omitir 'I'/'It' ni traducir literal)."
  ],
  "clarityFeedback": [
    "QA clarity note in Spanish: point out rambling, wordiness, or semantic imprecision and how to say it more concisely."
  ],
  "followUpQuestion": "One short, natural follow-up question in English directly related to what they just said.",
  "naturalVersion": "A concise, polished B2-level version of what they tried to say, keeping their same ideas without rambling."
}`;

  try {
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
            temperature: 0.3,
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
      return res.status(502).json({ error: 'Gemini no devolvió evaluación para el audio' });
    }

    const parsed = JSON.parse(rawText);
    return res.status(200).json(parsed);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Error interno evaluando el audio' });
  }
}
