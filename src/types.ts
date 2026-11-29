export interface LinkingPattern {
  written: string;
  spoken: string;
  tipEs: string;
}

export interface ComprehensionQuestion {
  question: string;
  answerHint: string;
}

export interface ChunkItem {
  phrase: string;
  meaningEs: string;
  replacesLiteral: string;
  example: string;
  alternatives: string[];
}

export interface ShadowingSentence {
  text: string;
  linkingGuide: string;
  focusEs: string;
}

export interface DayPlan {
  id: string;
  date: string;
  dayNumber: number;
  category: 'Tech' | 'Travel' | 'Everyday';
  theme: string;
  listening: {
    title: string;
    sourceType: 'youtube' | 'spotify';
    url: string;
    embedId?: string;
    clipStartSec?: number;
    clipEndSec?: number;
    channelOrShow: string;
    durationLabel: string;
    transcriptSnippet: string;
    linkingPatterns: LinkingPattern[];
    comprehension: ComprehensionQuestion[];
  };
  shadowing: {
    goalEs: string;
    sentences: ShadowingSentence[];
  };
  chunks: ChunkItem[];
  outputChallenge: {
    promptEn: string;
    grammarTargetEs: string;
    requiredChunks: string[];
  };
}

export type ListeningPillar = 'linking' | 'contractions' | 'structure' | 'vocabulary';

export interface DayProgress {
  listeningDone: boolean;
  shadowingDone: boolean;
  chunksDone: boolean;
  outputDone: boolean;
  extractionNote?: string;
  extractionUnlocked?: boolean;
  listeningPillar?: ListeningPillar;
}

export interface SpeakingFeedback {
  transcript: string;
  levelEstimate: string;
  pronunciationTips: string[];
  grammarFixes: string[];
  clarityFeedback?: string[];
  followUpQuestion?: string;
  naturalVersion: string;
}

export interface ExerciseLog {
  id: string;
  dayId: string;
  date: string;
  note: string;
  imageDataUrl?: string;
  feedback?: SpeakingFeedback;
  createdAt: string;
}

export type RankId = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type MissionDifficulty = 'easy' | 'medium' | 'hard';

export interface RankCard {
  id: string;
  text: string;
  meaningEs: string;
  exampleEn: string;
  kind: 'phrase' | 'phrasal' | 'comodin' | 'word';
}

export type RankDecks = Record<RankId, RankCard[]>;

export interface GameState {
  currentRank: RankId;
  xp: number;
  keys: number;
  masteredIds: string[];
  clearedRooms: string[];
  missionsCompleted: number;
  inventory?: string[];
  collectedSpots?: string[];
  brewedRecipes?: string[];
  storyStep?: Record<string, number>;
}

export interface CloudSyncPayload {
  version: number;
  updatedAt: string | null;
  progress: Record<string, DayProgress>;
  game: GameState | null;
  logs: ExerciseLog[];
}

export interface DungeonSettings {
  mouseSensitivity: number;
  touchSensitivity: number;
  moveSpeed: number;
  invertY: boolean;
  headBob: boolean;
  showMinimap: boolean;
  showJoystick: 'auto' | 'always' | 'hidden';
  pixelQuality: 'low' | 'medium' | 'high';
  explanationSpeed: number;
  voiceEngine: 'ai' | 'browser';
}

export interface SongBlank {
  lineIndex: number;
  word: string;
  distractors: string[];
}

export interface SongStanza {
  index: number;
  startSec: number;
  endSec: number;
  linesEn: string[];
  linesEs: string[];
  linkingTipEs: string;
  blanks: SongBlank[];
}

export interface SongChunk {
  phrase: string;
  meaningEs: string;
  exampleEn: string;
}

export interface SongLesson {
  id: string;
  title: string;
  artist: string;
  genre: string;
  level: string;
  embedId: string;
  youtubeUrl: string;
  stanzas: SongStanza[];
  reusableChunks: SongChunk[];
}
