import fs from 'node:fs/promises';
import path from 'node:path';

const DATA_PATH = path.resolve(process.cwd(), 'public/data/days.json');

// Verified A1+ / A2 simple, high-frequency everyday dialogues & graded stories (10-year-old vocabulary level).
const CURATED_VIDEOS = {
  Tech: [
    {
      url: 'https://www.youtube.com/watch?v=bq6GBbh3uhU',
      title: 'How to talk about your daily routine: Easy English Conversations',
      channel: 'BBC Learning English',
    },
    {
      url: 'https://www.youtube.com/watch?v=aO3Det4ir8U',
      title: 'Writing an email – English at Work',
      channel: 'BBC Learning English',
    },
    {
      url: 'https://www.youtube.com/watch?v=QWBwCoecvkM',
      title: 'Make polite requests – English at Work',
      channel: 'BBC Learning English',
    },
    {
      url: 'https://www.youtube.com/watch?v=sv8SZ0MZUMY',
      title: 'Learn English Through Daily Routine | Simple English Story (A1–A2)',
      channel: 'Smart English',
    },
  ],
  Travel: [
    {
      url: 'https://www.youtube.com/watch?v=jiBHZ_rqHB8',
      title: 'At the Airport – Easy English Conversation',
      channel: 'Easy English',
    },
    {
      url: 'https://www.youtube.com/watch?v=Y7c3c-4S-g4',
      title: 'Ordering Food at a Restaurant | Conversation for Beginners (A1-A2)',
      channel: 'Practispeak',
    },
    {
      url: 'https://www.youtube.com/watch?v=SHXPpsIJTb0',
      title: 'Asking for and giving directions: Easy English Conversations',
      channel: 'BBC Learning English',
    },
    {
      url: 'https://www.youtube.com/watch?v=KL46A4928Kk',
      title: 'Hotel Check-in Conversation for Beginners | Slow English (A1–A2)',
      channel: 'Simple English Scenes',
    },
  ],
  Everyday: [
    {
      url: 'https://www.youtube.com/watch?v=3lGzwnV3z90',
      title: 'My Daily Routine | Easy Daily English For A1-A2 Beginners',
      channel: 'English Daily',
    },
    {
      url: 'https://www.youtube.com/watch?v=s5gR_vTbLgM',
      title: 'Ordering Fast Food | Easy English Listening & Speaking Practice',
      channel: 'Fluent English Practice',
    },
    {
      url: 'https://www.youtube.com/watch?v=iYKPoxq4F9g',
      title: 'One Way Ticket | Oxford Bookworms Stage 1 (A1/A2 Story)',
      channel: 'Learning English with Fox',
    },
    {
      url: 'https://www.youtube.com/watch?v=Dt7DQLtpvlY',
      title: 'Aladdin and the Enchanted Lamp | Oxford Bookworms Stage 1 (A1/A2 Story)',
      channel: 'Learning English with Fox',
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
    Tech: 'BBC Learning English at Work or simple A1-A2 daily routine and office conversation (very simple everyday vocabulary, 3 to 8 minutes long)',
    Travel: 'Easy English or Practispeak A1-A2 simple restaurant, hotel, directions, or airport conversation (very simple everyday vocabulary, 3 to 8 minutes long)',
    Everyday: 'Oxford Bookworms Stage 1 A1-A2 story or simple daily routine English conversation (10-year-old vocabulary level, 3 to 8 minutes long)',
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
  const prompt = `You are an expert English coach applying an **Anti-Translation Listening & Speaking Method** for a Spanish-speaking learner who wants **very simple, everyday A1+ / A2 conversations and stories** (like talking to a 10-year-old: concrete, common words, short sentences, ZERO technical jargon or abstract topics).
Keep ALL language **simple and high-frequency (A1+ / A2)** so the learner understands 75-85% effortlessly and builds the habit of NOT translating in their head!
Specific learner gaps to target:
- Root bottleneck: Simultaneous mental translation into Spanish while listening causes cognitive overload.
- Weakest listening triggers: Common contractions and basic auxiliaries ("won't", "didn't", "was", "would", "it's") plus simple consonant-vowel linking ("not okay" -> "na-do-key").
- Speaking/Grammar gaps: Mixing present and past tense in stories, dropping mandatory English subjects ("got started" instead of "I got started"), and literal Spanish-to-English translations ("for resolve" instead of "to resolve", "wait me" instead of "wait for me").

Watch and listen carefully to this exact YouTube video ("${video.title}" by ${video.channel}).
1. Pick ONE super clear, slow-to-medium 40 to 55 second spoken segment from this video (preferring the clearest dialogue or main story, e.g., starting around 0:15-0:45).
2. Set "clipStartSec" and "clipEndSec" (integers in seconds) to match that exact segment in the video.
3. For "transcriptSnippet", write a clear, simple A2+/B1 listening summary of what the speaker says in that exact 40-55s segment, weaving in 3-4 short exact spoken quotes (using simple words and common contractions; keep total length around 55-75 words).
4. Extract 3 simple, high-frequency "linkingPatterns" that occur in that segment (e.g., "want to", "didn't", "it's a", "at the").
5. Create 2 easy-to-medium "comprehension" questions focused on global meaning/gist.
6. Create 3 SHORT, clear A2+/B1 "shadowing" sentences (max 10-12 words each!) based on that exact segment, reinforcing mandatory subjects and past tense.
7. Create 4 practical A2+/B1 "chunks" (simple everyday/work/travel blocks like "asked me to", "I'd like to", "I didn't know that") related to the video's topic, showing what literal Spanish mistake each replaces. Put the 2 easiest, most useful blocks first.
8. Create 1 simple, encouraging A2+/B1 "outputChallenge" speaking prompt (short, clear question in past or daily routine) asking the learner to answer in simple English without translating.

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
