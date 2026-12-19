export interface WordMatchResult {
  word: string;
  matched: boolean;
  similarity: number;
}

export interface PronunciationEvaluation {
  score: number; // 0..100
  passed: boolean; // >= 70
  spokenText: string;
  targetText: string;
  words: WordMatchResult[];
  missedWords: string[];
  tipEs?: string;
}

export interface PhraseAttemptRecord {
  cueId: number;
  startMs: number;
  en: string;
  es: string | null;
  phoneticHint: string | null;
  linkingSpoken: string | null;
  linkingExplanation: string | null;
  scores: number[];
  bestScore: number;
  attemptsBelow85: number;
}

export const PASS_THRESHOLD = 70;
export const WEAKNESS_SCORE_THRESHOLD = 85;
export const WEAKNESS_MIN_ATTEMPTS = 3;

/**
 * Collapse multi-word spoken forms and contractions into single phonetic-canonical tokens
 * so natural linking & homophones (e.g., "if you're" == "if your" == "if you are") score 100%.
 */
const MULTIWORD_CANONICAL: [RegExp, string][] = [
  [/\bgoing to\b/g, 'gonna'],
  [/\bwant to\b/g, 'wanna'],
  [/\bgot to\b/g, 'gotta'],
  [/\bhave got to\b/g, 'gotta'],
  [/\blet me\b/g, 'lemme'],
  [/\bgive me\b/g, 'gimme'],
  [/\bkind of\b/g, 'kinda'],
  [/\bsort of\b/g, 'sorta'],
  [/\bout of\b/g, 'outta'],
  [/\byou are\b/g, 'youre'],
  [/\bthey are\b/g, 'theyre'],
  [/\bwe are\b/g, 'were'],
  [/\bit is\b/g, 'its'],
  [/\bi am\b/g, 'im'],
  [/\bhow is\b/g, 'hows'],
  [/\bthat is\b/g, 'thats'],
  [/\bwhat is\b/g, 'whats'],
  [/\bshe is\b/g, 'shes'],
  [/\bhe is\b/g, 'hes'],
  [/\bi will\b/g, 'ill'],
  [/\bwill not\b/g, 'wont'],
  [/\bdo not\b/g, 'dont'],
  [/\bcan not\b/g, 'cant'],
  [/\bcannot\b/g, 'cant'],
  [/\blet us\b/g, 'lets'],
  [/\beverything is\b/g, 'everythings'],
];

/** Single-word homophones & casual speech equivalents that sound identical in English */
const HOMOPHONE_MAP: Record<string, string> = {
  your: 'youre',
  youre: 'youre',
  ur: 'youre',
  their: 'theyre',
  there: 'theyre',
  theyre: 'theyre',
  its: 'its',
  were: 'were',
  two: 'to',
  too: 'to',
  to: 'to',
  four: 'for',
  for: 'for',
  hear: 'here',
  here: 'here',
  no: 'know',
  know: 'know',
  write: 'right',
  right: 'right',
  won: 'one',
  one: 'one',
  weight: 'wait',
  wait: 'wait',
  buy: 'by',
  bye: 'by',
  by: 'by',
  hour: 'our',
  our: 'our',
  high: 'hi',
  hi: 'hi',
  sea: 'see',
  see: 'see',
  yep: 'yes',
  yeah: 'yes',
  ya: 'yes',
  yes: 'yes',
  goin: 'going',
  going: 'going',
  doin: 'doing',
  doing: 'doing',
  runnin: 'running',
  running: 'running',
  lookin: 'looking',
  looking: 'looking',
  askin: 'asking',
  asking: 'asking',
  actin: 'acting',
  acting: 'acting',
  cuttin: 'cutting',
  cutting: 'cutting',
  workin: 'working',
  working: 'working',
  feelin: 'feeling',
  feeling: 'feeling',
  keepin: 'keeping',
  keeping: 'keeping',
  havin: 'having',
  having: 'having',
  men: 'man',
  man: 'man',
};

function canonicalizeToken(token: string): string {
  const cleaned = token.replace(/'/g, '');
  return HOMOPHONE_MAP[cleaned] ?? cleaned;
}

export function normalizeEnglishForSpeech(text: string): string[] {
  let clean = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ');

  for (const [pattern, replacement] of MULTIWORD_CANONICAL) {
    clean = clean.replace(pattern, replacement);
  }

  return clean
    .split(/\s+/)
    .map(canonicalizeToken)
    .filter((w) => w.length > 0 && w !== 'haha');
}

function displayTokens(text: string): string[] {
  return text
    .replace(/[’‘]/g, "'")
    .replace(/[^a-zA-Z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0 && w.toLowerCase() !== 'haha');
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function wordSimilarity(target: string, spoken: string): number {
  if (target === spoken) return 1;
  const maxLen = Math.max(target.length, spoken.length);
  if (maxLen === 0) return 1;
  return Math.max(0, 1 - levenshtein(target, spoken) / maxLen);
}

/**
 * Evaluate spoken transcript against target English phrase.
 * Respects natural connected speech / linking & homophones ("if you're" === "if your").
 */
export function evaluatePronunciation(
  targetText: string,
  spokenText: string
): PronunciationEvaluation {
  const targetTokens = normalizeEnglishForSpeech(targetText);
  const spokenTokens = normalizeEnglishForSpeech(spokenText);
  const labels = displayTokens(targetText);

  if (targetTokens.length === 0) {
    return {
      score: 100,
      passed: true,
      spokenText,
      targetText,
      words: [],
      missedWords: [],
    };
  }

  if (spokenTokens.length === 0) {
    return {
      score: 0,
      passed: false,
      spokenText,
      targetText,
      words: targetTokens.map((w, idx) => ({
        word: labels[idx] ?? w,
        matched: false,
        similarity: 0,
      })),
      missedWords: targetTokens,
    };
  }

  const usedSpoken = new Set<number>();
  const results: WordMatchResult[] = [];

  for (let i = 0; i < targetTokens.length; i++) {
    const tWord = targetTokens[i];
    let bestSim = 0;
    let bestIdx = -1;
    for (let j = 0; j < spokenTokens.length; j++) {
      if (usedSpoken.has(j)) continue;
      const sim = wordSimilarity(tWord, spokenTokens[j]);
      if (sim > bestSim) {
        bestSim = sim;
        bestIdx = j;
      }
    }
    if (bestIdx !== -1 && bestSim >= 0.55) {
      usedSpoken.add(bestIdx);
    }
    results.push({
      word: labels.length === targetTokens.length ? labels[i] : tWord,
      matched: bestSim >= 0.72,
      similarity: bestSim,
    });
  }

  const avgWordSim = results.reduce((acc, r) => acc + r.similarity, 0) / results.length;

  // Also compare joined phonetic strings so linked phrases glued by ASR ("grababite", "ifyour") get fair credit
  const joinedTarget = targetTokens.join('');
  const joinedSpoken = spokenTokens.join('');
  const joinedSim = wordSimilarity(joinedTarget, joinedSpoken);

  const combinedSim = Math.max(avgWordSim, joinedSim * 0.96);
  const score = Math.round(Math.max(0, Math.min(100, combinedSim * 100)));
  const missedWords = results.filter((r) => !r.matched).map((r) => r.word);

  return {
    score,
    passed: score >= PASS_THRESHOLD,
    spokenText,
    targetText,
    words: results,
    missedWords,
  };
}

/**
 * A phrase is flagged as a weakness if the learner had 3+ attempts below 85%
 * or never reached 80%.
 */
export function isWeakPhrase(record: PhraseAttemptRecord): boolean {
  return (
    record.attemptsBelow85 >= WEAKNESS_MIN_ATTEMPTS ||
    (record.scores.length > 0 && record.bestScore < 80)
  );
}

export function buildSessionRecommendations(records: PhraseAttemptRecord[]): string[] {
  if (records.length === 0) {
    return [
      'Activa el micrófono en tu próxima sesión para recibir puntaje y correcciones en vivo.',
    ];
  }

  const avg = Math.round(records.reduce((acc, r) => acc + r.bestScore, 0) / records.length);
  const weaknesses = records.filter(isWeakPhrase);
  const recs: string[] = [];

  if (avg >= 88) {
    recs.push(
      '¡Excelente precisión! Ya puedes probar subir la velocidad a 1.15x para entrenar oído rápido.'
    );
  } else if (avg >= 75) {
    recs.push('Buen ritmo general. Enfócate en conectar las palabras sin pausar entre sí (linking).');
  } else {
    recs.push('Prueba bajar la velocidad a 0.85x en la etapa de Eco para imitar con más calma el ritmo.');
  }

  if (weaknesses.length > 0) {
    recs.push(
      `Detectamos ${weaknesses.length} ${weaknesses.length === 1 ? 'frase' : 'frases'} con debilidad (3+ intentos bajo 85% o mejor puntaje menor a 80%). Usa "Repasar debilidades" ahora.`
    );
  } else {
    recs.push('No dejaste debilidades críticas en esta sesión. Estás listo para avanzar a una escena nueva.');
  }

  return recs;
}
