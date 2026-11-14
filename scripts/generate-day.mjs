import fs from 'node:fs/promises';
import path from 'node:path';

const DATA_PATH = path.resolve(process.cwd(), 'public/data/days.json');

// Verified real resources across Tech, Travel, and Everyday English as a safety net
// whenever an LLM-suggested YouTube URL fails oEmbed verification.
const VERIFIED_RESOURCES = {
  Tech: [
    {
      title: 'How Senior Engineers Communicate Effectively',
      sourceType: 'youtube',
      url: 'https://www.youtube.com/watch?v=1X2v6fA2k-E',
      embedId: '1X2v6fA2k-E',
      channelOrShow: 'Tech & Engineering Talks',
      durationLabel: '4-5 min clip',
    },
    {
      title: 'Syntax.fm — Web Development & Daily Engineering Podcast',
      sourceType: 'spotify',
      url: 'https://open.spotify.com/show/4kYCRYJ3yK5DQbP5tbfZby',
      channelOrShow: 'Syntax - Tasty Web Development Treats',
      durationLabel: '5 min segment',
    },
  ],
  Travel: [
    {
      title: 'All Ears English — Real Travel & Everyday Conversations',
      sourceType: 'spotify',
      url: 'https://open.spotify.com/show/09C45hD5uN35h40W2X2b9q',
      channelOrShow: 'All Ears English Podcast',
      durationLabel: '5 min episode',
    },
    {
      title: 'Real English at the Airport & Hotel',
      sourceType: 'youtube',
      url: 'https://www.youtube.com/results?search_query=real+english+airport+conversation+connected+speech',
      channelOrShow: 'YouTube Curated Search',
      durationLabel: '5 min clip',
    },
  ],
  Everyday: [
    {
      title: "Luke's English Podcast — Natural Spoken English",
      sourceType: 'spotify',
      url: 'https://open.spotify.com/show/0198045562291168',
      channelOrShow: "Luke's English Podcast",
      durationLabel: '5 min segment',
    },
    {
      title: 'English Connected Speech & Everyday Chunks',
      sourceType: 'youtube',
      url: 'https://www.youtube.com/results?search_query=english+connected+speech+linking+everyday+conversation',
      channelOrShow: 'YouTube Curated Search',
      durationLabel: '5 min clip',
    },
  ],
};

function extractYouTubeId(url) {
  if (!url) return null;
  const match = url.match(/(?:v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/);
  return match ? match[1] : null;
}

async function verifyYouTubeOEmbed(url) {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(url)}&format=json`,
      { signal: AbortSignal.timeout(5000) }
    );
    return res.ok;
  } catch {
    return false;
  }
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

async function generateWithGemini(apiKey, nextDayNumber, dateStr, category, recentThemes) {
  const prompt = `You are an expert English coach helping a Spanish-speaking software developer move from A2+/B1- to functional B2.
Specific learner profile & gaps to target:
- Weakest skill: Listening at native speed because words blend together (connected speech / linking).
- Speaking/Grammar gaps: Mixing present and past tense in stories, dropping mandatory English subjects ("got started" instead of "I got started"), and literal Spanish-to-English translations ("for resolve" instead of "to resolve", "wait me" instead of "wait for me", "destiny" instead of "destination").

Generate Day ${nextDayNumber} (${dateStr}) focused on category "${category}".
Avoid repeating these recent themes: ${recentThemes.join(', ') || 'None'}.

Return ONLY valid JSON matching this exact schema:
{
  "theme": "Concise engaging theme title in Spanish/English (e.g. 'Daily Standup: Explaining Blockers')",
  "listening": {
    "title": "Realistic title for a 4-5 min clip/podcast",
    "sourceType": "youtube" or "spotify",
    "url": "If youtube, use a real well-known educational/tech YouTube video URL if certain, or a https://www.youtube.com/results?search_query=... URL. If spotify, use a real podcast show URL.",
    "channelOrShow": "Channel or podcast name",
    "durationLabel": "4-5 min",
    "transcriptSnippet": "A realistic 65-90 word natural spoken English excerpt (B1+/B2 level) with natural contractions and linking.",
    "linkingPatterns": [
      {
        "written": "want to / going to / let you know",
        "spoken": "wanna / gonna / lecha know",
        "tipEs": "Short explanation in Spanish of how the sounds blend."
      }
    ],
    "comprehension": [
      {
        "question": "Short comprehension question in English about the snippet",
        "answerHint": "Short clear answer in English"
      }
    ]
  },
  "shadowing": {
    "goalEs": "1-sentence instruction in Spanish focused on rhythm and linking.",
    "sentences": [
      {
        "text": "Natural B2 sentence from or related to the snippet",
        "linkingGuide": "Phonetic rhythm guide showing linked words with hyphens (e.g. I-ran-into-an-issue)",
        "focusEs": "What Spanish-speaker habit this sentence fixes (e.g. mandatory subject + past tense)"
      }
    ]
  },
  "chunks": [
    {
      "phrase": "High-frequency conversational chunk / comodín",
      "meaningEs": "Natural meaning in Spanish",
      "replacesLiteral": "Literal Spanish-to-English mistake to avoid",
      "example": "Natural example sentence in context",
      "alternatives": ["Alternative 1", "Alternative 2"]
    }
  ],
  "outputChallenge": {
    "promptEn": "2-minute speaking prompt in English requiring past tense + 2 chunks",
    "grammarTargetEs": "Specific grammar focus in Spanish (e.g. Mantener todo en pasado simple y usar sujeto explícito en cada cláusula)",
    "requiredChunks": ["Chunk 1", "Chunk 2"]
  }
}

Provide exactly 3 linkingPatterns, 2 comprehension questions, 3 shadowing sentences, and 4 chunks.`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0.7,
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
    throw new Error('Gemini returned empty content');
  }

  return JSON.parse(rawText);
}

async function main() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('Missing GEMINI_API_KEY environment variable');
  }

  const existing = await loadExistingDays();
  const todayStr = getTodayDateString();

  if (existing.some((d) => d.date === todayStr) && process.env.FORCE_GENERATE !== 'true') {
    console.log(`Day for ${todayStr} already exists. Skipping.`);
    return;
  }

  const nextDayNumber =
    existing.length > 0 ? Math.max(...existing.map((d) => d.dayNumber || 0)) + 1 : 1;
  const categories = ['Tech', 'Travel', 'Everyday'];
  const category = categories[(nextDayNumber - 1) % categories.length];
  const recentThemes = existing.slice(-5).map((d) => d.theme);

  const generated = await generateWithGemini(
    apiKey,
    nextDayNumber,
    todayStr,
    category,
    recentThemes
  );

  // Verify YouTube embed URL if present; otherwise keep search URL or safe fallback
  let embedId;
  if (generated.listening?.sourceType === 'youtube') {
    const candidateId = extractYouTubeId(generated.listening.url);
    if (candidateId) {
      const ok = await verifyYouTubeOEmbed(generated.listening.url);
      if (ok) {
        embedId = candidateId;
      } else {
        const fallback = VERIFIED_RESOURCES[category][0];
        generated.listening.url =
          fallback.sourceType === 'youtube'
            ? fallback.url
            : `https://www.youtube.com/results?search_query=${encodeURIComponent(
                generated.listening.title + ' english'
              )}`;
        embedId = extractYouTubeId(generated.listening.url) ?? undefined;
      }
    }
  }

  const newDay = {
    id: `day-${nextDayNumber}-${todayStr}`,
    date: todayStr,
    dayNumber: nextDayNumber,
    category,
    theme: generated.theme,
    listening: {
      ...generated.listening,
      ...(embedId ? { embedId } : {}),
    },
    shadowing: generated.shadowing,
    chunks: generated.chunks,
    outputChallenge: generated.outputChallenge,
  };

  const updated = [...existing, newDay].slice(-30);
  await fs.mkdir(path.dirname(DATA_PATH), { recursive: true });
  await fs.writeFile(DATA_PATH, JSON.stringify(updated, null, 2) + '\n', 'utf8');
  console.log(`Generated Day ${nextDayNumber} (${category} - ${todayStr})`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
