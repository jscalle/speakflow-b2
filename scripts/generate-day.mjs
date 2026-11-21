import fs from 'node:fs/promises';
import path from 'node:path';

const DATA_PATH = path.resolve(process.cwd(), 'public/data/days.json');

// Verified specific YouTube videos across Tech, Travel, and Everyday English.
const CURATED_VIDEOS = {
  Tech: [
    {
      url: 'https://www.youtube.com/watch?v=ehTIhQpj9ys',
      title: '10 regrets of experienced programmers',
      channel: 'Fireship',
    },
    {
      url: 'https://www.youtube.com/watch?v=1BfCnjr_Vjg',
      title: 'WebSockets in 100 Seconds & Beyond with Socket.io',
      channel: 'Fireship',
    },
    {
      url: 'https://www.youtube.com/watch?v=UMwQjFzTQXw',
      title: 'HTTP 1 Vs HTTP 2 Vs HTTP 3!',
      channel: 'ByteByteGo',
    },
    {
      url: 'https://www.youtube.com/watch?v=yWzKJPw_VzM',
      title: 'What Is GraphQL? REST vs. GraphQL',
      channel: 'TechWorld with Nana',
    },
  ],
  Travel: [
    {
      url: 'https://www.youtube.com/watch?v=DUqdQjkvElo',
      title: 'Airport English - At the Airport - Spoken English Lesson',
      channel: 'English Lesson',
    },
    {
      url: 'https://www.youtube.com/watch?v=jy88ejZrPWw',
      title: 'At the Airport Conversation',
      channel: 'English Conversation Practice',
    },
    {
      url: 'https://www.youtube.com/watch?v=PEvi3np6ncc',
      title: 'Travel English: How to go through customs at the airport',
      channel: 'engVid',
    },
    {
      url: 'https://www.youtube.com/watch?v=43xsHPFMMOU',
      title: "Let's Learn English at the Airport!",
      channel: 'VOA Learning English',
    },
  ],
  Everyday: [
    {
      url: 'https://www.youtube.com/watch?v=ZZTV0Gwyo_Q',
      title: 'The 4 Secrets to Speaking Quickly & Fluently - CONNECTED SPEECH',
      channel: 'English with Lucy',
    },
    {
      url: 'https://www.youtube.com/watch?v=pAhZeLytIk0',
      title: '4 Secrets to Having an American English Accent',
      channel: 'Speak English With Vanessa',
    },
    {
      url: 'https://www.youtube.com/watch?v=6ziKkSig0jM',
      title: 'Linking Consonant to Consonant -- American English Pronunciation',
      channel: "Rachel's English",
    },
    {
      url: 'https://www.youtube.com/watch?v=7tsljuK4f2E',
      title: 'English Pronunciation - Linking: Consonant to Vowel',
      channel: "Rachel's English",
    },
  ],
};

function extractYouTubeId(url) {
  if (!url) return null;
  const match = url.match(/(?:v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/);
  return match ? match[1] : null;
}

async function fetchYouTubeOEmbed(url) {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function discoverVideoWithGemini(apiKey, category, usedUrls) {
  const topicByCategory = {
    Tech: 'software engineering, system design, or developer communication (3 to 10 minutes long)',
    Travel: 'airport, hotel, travel vlog, or restaurant English conversation (3 to 10 minutes long)',
    Everyday: 'natural spoken English, connected speech, or everyday American English conversation (3 to 10 minutes long)',
  };

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tools: [{ google_search: {} }],
        contents: [
          {
            parts: [
              {
                text: `Find 5 real YouTube video URLs (https://www.youtube.com/watch?v=...) in English about ${topicByCategory[category]}. Do NOT include any of these URLs: ${[...usedUrls].join(', ')}. Return ONLY a JSON array of { "url": string, "title": string }.`,
              },
            ],
          },
        ],
      }),
    }
  );

  if (!res.ok) return null;
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join('\n') || '';
  const match = text.match(/\[[\s\S]*\]/);
  if (!match) return null;

  const candidates = JSON.parse(match[0]);
  for (const c of candidates) {
    if (!c?.url || usedUrls.has(c.url)) continue;
    const meta = await fetchYouTubeOEmbed(c.url);
    if (meta) {
      return {
        url: c.url,
        title: meta.title || c.title,
        channel: meta.author_name || 'YouTube',
      };
    }
  }
  return null;
}

async function pickVerifiedVideo(apiKey, category, existingDays) {
  const usedIds = new Set(
    existingDays.map((d) => d.listening?.embedId || extractYouTubeId(d.listening?.url)).filter(Boolean)
  );
  const usedUrls = new Set(existingDays.map((d) => d.listening?.url).filter(Boolean));

  for (const candidate of CURATED_VIDEOS[category] || []) {
    const id = extractYouTubeId(candidate.url);
    if (id && !usedIds.has(id)) {
      const meta = await fetchYouTubeOEmbed(candidate.url);
      if (meta) {
        return {
          url: candidate.url,
          embedId: id,
          title: meta.title || candidate.title,
          channel: meta.author_name || candidate.channel,
        };
      }
    }
  }

  const discovered = await discoverVideoWithGemini(apiKey, category, usedUrls);
  if (discovered) {
    return {
      ...discovered,
      embedId: extractYouTubeId(discovered.url),
    };
  }

  // Final safety fallback if everything was already used
  const fallback = CURATED_VIDEOS[category][0];
  return {
    ...fallback,
    embedId: extractYouTubeId(fallback.url),
  };
}

function getTodayDateString() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function loadExistingDays() {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function generateFromVideoWithGemini(apiKey, video, nextDayNumber, dateStr, category) {
  const prompt = `You are an expert English coach applying an **Anti-Translation Listening & Speaking Method** for a Spanish-speaking software developer moving from A2+/B1- to functional B2.
Specific learner gaps to target:
- Root bottleneck: Simultaneous mental translation into Spanish while listening causes cognitive overload and makes fast native speech feel "blended together" (connected speech / linking).
- Weakest listening triggers: Opaque contractions and fast auxiliaries ("won't", "would've", "didn't", "it's") plus consonant-vowel linking ("not okay" -> "na-do-key").
- Speaking/Grammar gaps: Mixing present and past tense in stories, dropping mandatory English subjects ("got started" instead of "I got started"), and literal Spanish-to-English translations ("for resolve" instead of "to resolve", "wait me" instead of "wait for me").

Watch and listen carefully to this exact YouTube video ("${video.title}" by ${video.channel}).
1. Pick ONE clear, engaging 45 to 60 second spoken segment from this video (for example starting around 0:15, or wherever the main explanation begins).
2. Set "clipStartSec" and "clipEndSec" (integers in seconds) to match that exact segment in the video.
3. For "transcriptSnippet", write a concise listening study summary of what the speaker says in that exact 45-60s segment, weaving in 3-4 short exact spoken quotes (including real contractions/auxiliaries used by the speaker; keep total length around 60-85 words).
4. Extract 3 real "linkingPatterns" that occur in the speaker's actual phrasing in that segment — include at least 1 contraction or auxiliary reduction (e.g., "would've", "won't", "isn't", "asked me to").
5. Create 2 "comprehension" questions focused on global meaning/gist (so the learner extracts the core idea without translating word-by-word).
6. Create 3 "shadowing" sentences based directly on the key ideas and phrasing from that exact segment, emphasizing rhythm, contractions, and mandatory subjects.
7. Create 4 high-frequency "chunks" (direct English thought-blocks / reported-past structures like "thought it would", "asked me to", "turned out that") related to the video's topic, explicitly showing what literal Spanish translation trap each replaces. Put the 2 most essential blocks first.
8. Create 1 "outputChallenge" speaking prompt asking the learner to paraphrase or apply the video's idea to their own experience in past tense without translating.

Return ONLY valid JSON matching this exact schema:
{
  "theme": "Concise engaging theme title for Day ${nextDayNumber} based on the video",
  "clipStartSec": 15,
  "clipEndSec": 70,
  "durationLabel": "45-60s focus",
  "transcriptSnippet": "Exact verbatim transcript of the selected 45-60s segment from this video.",
  "linkingPatterns": [
    {
      "written": "exact words from transcriptSnippet",
      "spoken": "phonetic linked pronunciation",
      "tipEs": "Short explanation in Spanish of how those sounds blend."
    }
  ],
  "comprehension": [
    {
      "question": "Question in English about this exact segment",
      "answerHint": "Short answer in English"
    }
  ],
  "shadowing": {
    "goalEs": "1-sentence instruction in Spanish focused on rhythm and linking in this clip.",
    "sentences": [
      {
        "text": "Sentence from or tightly based on this video segment",
        "linkingGuide": "Phonetic rhythm guide with hyphens",
        "focusEs": "What Spanish-speaker habit this fixes"
      }
    ]
  },
  "chunks": [
    {
      "phrase": "High-frequency conversational chunk",
      "meaningEs": "Natural meaning in Spanish",
      "replacesLiteral": "Literal Spanish-to-English trap to avoid",
      "example": "Natural example sentence",
      "alternatives": ["Alternative 1", "Alternative 2"]
    }
  ],
  "outputChallenge": {
    "promptEn": "2-minute speaking prompt in English connected to the video topic",
    "grammarTargetEs": "Specific grammar focus in Spanish (e.g. Mantener pasado simple y sujeto explícito en cada cláusula)",
    "requiredChunks": ["Chunk 1", "Chunk 2"]
  }
}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { fileData: { fileUri: video.url } },
            { text: prompt },
          ],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.4,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    const reason = data?.candidates?.[0]?.finishReason || JSON.stringify(data?.promptFeedback || data);
    throw new Error(`Gemini returned empty content (reason: ${reason})`);
  }

  const g = JSON.parse(rawText);

  return {
    id: `day-${nextDayNumber}-${dateStr}`,
    date: dateStr,
    dayNumber: nextDayNumber,
    category,
    theme: g.theme,
    listening: {
      title: video.title,
      sourceType: 'youtube',
      url: video.url,
      embedId: video.embedId,
      clipStartSec: Number.isFinite(g.clipStartSec) ? g.clipStartSec : 0,
      clipEndSec: Number.isFinite(g.clipEndSec) ? g.clipEndSec : 60,
      channelOrShow: video.channel,
      durationLabel: g.durationLabel || '45-60s focus',
      transcriptSnippet: g.transcriptSnippet,
      linkingPatterns: g.linkingPatterns,
      comprehension: g.comprehension,
    },
    shadowing: g.shadowing,
    chunks: g.chunks,
    outputChallenge: g.outputChallenge,
  };
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY environment variable');
  }

  let existing = await loadExistingDays();
  const todayStr = getTodayDateString();

  if (process.env.RESET_TODAY === 'true') {
    existing = existing.filter((d) => d.date !== todayStr);
  } else if (existing.some((d) => d.date === todayStr)) {
    console.log(`Day for ${todayStr} already exists. Skipping.`);
    return;
  }

  const nextDayNumber =
    existing.length > 0 ? Math.max(...existing.map((d) => d.dayNumber || 0)) + 1 : 1;
  const categories = ['Tech', 'Travel', 'Everyday'];
  const category = categories[(nextDayNumber - 1) % categories.length];

  const video = await pickVerifiedVideo(apiKey, category, existing);
  console.log(`Selected video for Day ${nextDayNumber} (${category}): ${video.title} (${video.url})`);

  const newDay = await generateFromVideoWithGemini(apiKey, video, nextDayNumber, todayStr, category);
  const updated = [...existing, newDay].slice(-30);

  await fs.mkdir(path.dirname(DATA_PATH), { recursive: true });
  await fs.writeFile(DATA_PATH, JSON.stringify(updated, null, 2) + '\n', 'utf8');
  console.log(`Generated Day ${nextDayNumber} (${category} - ${todayStr}) from exact video ${video.embedId}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
