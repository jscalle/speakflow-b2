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

export interface DayProgress {
  listeningDone: boolean;
  shadowingDone: boolean;
  chunksDone: boolean;
  outputDone: boolean;
}

export interface ExerciseLog {
  id: string;
  dayId: string;
  date: string;
  note: string;
  imageDataUrl?: string;
  createdAt: string;
}
