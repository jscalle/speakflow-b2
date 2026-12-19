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

const SPOKEN_EQUIVALENTS: [RegExp, string][] = [
  [/\bgonna\b/g, 'going to'],
  [/\bwanna\b/g, 'want to'],
  [/\bgotta\b/g, 'got to'],
  [/\blemme\b/g, 'let me'],
  [/\bgimme\b/g, 'give me'],
  [/\bkinda\b/g, 'kind of'],
  [/\bsorta\b/g, 'sort of'],
  [/\byep\b/g, 'yes'],
  [/\byeah\b/g, 'yes'],
  [/\bhow's\b/g, 'how is'],
  [/\bit's\b/g, 'it is'],
  [/\bi'm\b/g, 'i am'],
  [/\byou're\b/g, 'you are'],
  [/\bwe're\b/g, 'we are'],
  [/\bthey're\b/g, 'they are'],
  [/\bshe's\b/g, 'she is'],
  [/\bhe's\b/g, 'he is'],
  [/\bthat's\b/g, 'that is'],
  [/\bwhat's\b/g, 'what is'],
  [/\bi'll\b/g, 'i will'],
  [/\bwon't\b/g, 'will not'],
  [/\bdon't\b/g, 'do not'],
  [/\bcan't\b/g, 'cannot'],
  [/\blet's\b/g, 'let us'],
  [/\beverything's\b/g, 'everything is'],
];

export function normalizeEnglishForSpeech(text: string): string[] {
  let clean = text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s-]/g, ' ')
    .replace(/-/g, ' ');

  for (const [pattern, replacement] of SPOKEN_EQUIVALENTS) {
    clean = clean.replace(pattern, replacement);
  }

  return clean
    .replace(/'/g, '')
    .split(/\s+/)
    .filter((w) => w.length > 0 && w !== 'haha');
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
 * Gives fair partial credit for near-misses while identifying exact missed words.
 */
export function evaluatePronunciation(
  targetText: string,
  spokenText: string
): PronunciationEvaluation {
  const targetTokens = normalizeEnglishForSpeech(targetText);
  const spokenTokens = normalizeEnglishForSpeech(spokenText);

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
      words: targetTokens.map((w) => ({ word: w, matched: false, similarity: 0 })),
      missedWords: targetTokens,
    };
  }

  const usedSpoken = new Set<number>();
  const results: WordMatchResult[] = [];

  for (const tWord of targetTokens) {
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
      word: tWord,
      matched: bestSim >= 0.72,
      similarity: bestSim,
    });
  }

  const avgSim = results.reduce((acc, r) => acc + r.similarity, 0) / results.length;
  const score = Math.round(Math.max(0, Math.min(100, avgSim * 100)));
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
 * A phrase is flagged as a weakness if the learner had > 3 attempts below 85%
 * (or 3+ attempts below 85% / never reached 80%).
 */
export function isWeakPhrase(record: PhraseAttemptRecord): boolean {
  return record.attemptsBelow85 >= WEAKNESS_MIN_ATTEMPTS || (record.scores.length > 0 && record.bestScore < 80);
}

export function buildSessionRecommendations(records: PhraseAttemptRecord[]): string[] {
  if (records.length === 0) {
    return [
      'Activa el micrófono en tu próxima sesión para recibir puntaje y correcciones en vivo.',
    ];
  }

  const avg = Math.round(
    records.reduce((acc, r) => acc + r.bestScore, 0) / records.length
  );
  const weaknesses = records.filter(isWeakPhrase);
  const recs: string[] = [];

  if (avg >= 88) {
    recs.push('¡Excelente precisión! Ya puedes probar subir la velocidad a 1.15x para entrenar oído rápido.');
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
