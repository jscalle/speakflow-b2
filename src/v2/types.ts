export type V2Stage =
  | 'listen'
  | 'meaning'
  | 'words'
  | 'linking'
  | 'echo'
  | 'replay_review';

export interface V2LinkingInfo {
  chunk: string;
  spokenForm: string | null;
  explanationEs: string | null;
  meaningEs?: string | null;
}

export interface V2Cue {
  id: number;
  stage: V2Stage;
  stageLabel: string;
  label: string;
  startMs: number;
  endMs: number;
  turnIndex: number | null;
  speaker: 'A' | 'B' | 'coach' | null;
  isPause: boolean;
  en: string | null;
  es: string | null;
  words: string[] | null;
  linking: V2LinkingInfo | null;
  phoneticHint: string | null;
}

export interface V2Timeline {
  id: string;
  order: number;
  title: string;
  titleEs: string;
  category: string;
  categoryLabel: string;
  summaryEs: string;
  durationMs: number;
  audioUrl: string;
  recycledChunks: string[];
  newChunks: string[];
  cues: V2Cue[];
}

export interface V2CatalogItem {
  id: string;
  order: number;
  title: string;
  titleEs: string;
  category: string;
  categoryLabel: string;
  summaryEs: string;
  durationSec: number;
  turnCount: number;
  audioUrl: string;
  timelineUrl: string;
  recycledChunks: string[];
  newChunks: string[];
}

export interface V2Catalog {
  version: number;
  voiceCoach: string;
  lessonCount: number;
  categories: { key: string; label: string }[];
  lessons: V2CatalogItem[];
}

export type PlaybackSpeed = 0.7 | 0.85 | 1.0 | 1.15;

export interface V2Bookmark {
  id: string;
  lessonId: string;
  lessonTitleEs: string;
  cueId: number;
  startMs: number;
  en: string;
  es: string | null;
  phoneticHint: string | null;
  savedAt: string;
}

export interface V2ProgressState {
  completedIds: string[];
  positionsMs: Record<string, number>;
  playbackRate: PlaybackSpeed;
  totalMinutesPracticed: number;
  bookmarks: V2Bookmark[];
}
