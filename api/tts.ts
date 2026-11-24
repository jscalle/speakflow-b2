import crypto from 'node:crypto';

interface TtsBody {
  pin?: string;
  text?: string;
  lang?: 'es-CO' | 'en-US';
  slow?: boolean;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/** Wrap 16-bit mono 24kHz PCM bytes in a standard 44-byte RIFF/WAVE header for universal browser/iOS playback. */
function pcmToWav(pcmBuffer: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const expectedPin = process.env.APP_ACCESS_PIN?.trim();
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!expectedPin || !apiKey) {
    return res.status(500).json({ error: 'TTS server environment not configured' });
  }

  const body: TtsBody = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
  const providedPin = String(body.pin || '').trim();
  if (!providedPin || !safeEqual(providedPin, expectedPin)) {
    return res.status(401).json({ error: 'PIN incorrecto' });
  }

  const text = String(body.text || '').trim().slice(0, 900);
  if (!text) {
    return res.status(400).json({ error: 'Texto vacío' });
  }

  const lang = body.lang === 'es-CO' ? 'es-CO' : 'en-US';
  const slow = Boolean(body.slow);

  const instruction =
    lang === 'es-CO'
      ? `Read the following text aloud in a warm, natural, friendly Colombian Spanish accent (neutral Medellín/Bogotá pronunciation). Read ONLY the text provided, without adding greetings or extra commentary:\n\n${text}`
      : `Read the following English text aloud clearly in a natural American English accent${
          slow ? ' at a calm, slightly slower pace for an English learner' : ''
        }. Read ONLY the text provided, without adding extra words:\n\n${text}`;

  const voiceName = lang === 'es-CO' ? 'Aoede' : 'Puck';

  try {
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: instruction }] }],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return res.status(502).json({ error: `Gemini TTS error (${geminiRes.status}): ${errText}` });
    }

    const data = await geminiRes.json();
    const inline = data?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
    if (!inline?.data) {
      return res.status(502).json({ error: 'Gemini TTS no devolvió audio' });
    }

    const pcm = Buffer.from(inline.data, 'base64');
    const rateMatch = String(inline.mimeType || '').match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    const wav = pcmToWav(pcm, sampleRate);

    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.status(200).send(wav);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'TTS internal error' });
  }
}
