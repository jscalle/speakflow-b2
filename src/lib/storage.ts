import type {
  CloudSyncPayload,
  DayProgress,
  DungeonSettings,
  ExerciseLog,
  GameState,
} from '../types';

const PROGRESS_KEY = 'speakflow_progress_v1';
const GAME_KEY = 'speakflow_game_v1';
const SETTINGS_KEY = 'speakflow_settings_v1';
const DB_NAME = 'speakflow_db';
const DB_VERSION = 1;
const STORE_LOGS = 'exercise_logs';

export const DEFAULT_DUNGEON_SETTINGS: DungeonSettings = {
  mouseSensitivity: 1.0,
  touchSensitivity: 1.0,
  moveSpeed: 1.0,
  invertY: false,
  headBob: true,
  showMinimap: true,
  showJoystick: 'auto',
  pixelQuality: 'high',
  explanationSpeed: 1.15,
  voiceEngine: 'ai',
};

export function loadDungeonSettings(): DungeonSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_DUNGEON_SETTINGS };
    return { ...DEFAULT_DUNGEON_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_DUNGEON_SETTINGS };
  }
}

export function saveDungeonSettings(settings: DungeonSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

const DEFAULT_PROGRESS: DayProgress = {
  listeningDone: false,
  shadowingDone: false,
  chunksDone: false,
  outputDone: false,
};

export const DEFAULT_GAME_STATE: GameState = {
  currentRank: 'A1',
  xp: 0,
  keys: 0,
  masteredIds: [],
  clearedRooms: [],
  missionsCompleted: 0,
  inventory: [],
  collectedSpots: [],
  brewedRecipes: [],
  storyStep: {},
};

export function loadAllProgress(): Record<string, DayProgress> {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function replaceAllProgress(all: Record<string, DayProgress>): void {
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
}

export function getDayProgress(dayId: string): DayProgress {
  const all = loadAllProgress();
  return all[dayId] ?? { ...DEFAULT_PROGRESS };
}

export function saveDayProgress(dayId: string, progress: DayProgress): void {
  const all = loadAllProgress();
  all[dayId] = progress;
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(all));
}

export function loadGameState(): GameState {
  try {
    const raw = localStorage.getItem(GAME_KEY);
    if (!raw) return { ...DEFAULT_GAME_STATE };
    return { ...DEFAULT_GAME_STATE, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_GAME_STATE };
  }
}

export function saveGameState(state: GameState): void {
  localStorage.setItem(GAME_KEY, JSON.stringify(state));
}

export function calculateStreak(days: { id: string }[]): number {
  const all = loadAllProgress();
  let streak = 0;
  for (const day of days) {
    const p = all[day.id];
    const completed = p && p.listeningDone && p.shadowingDone && p.chunksDone;
    if (completed) {
      streak += 1;
    } else if (streak > 0) {
      break;
    }
  }
  return streak;
}

export function calculateInputOutputBalance(days: { id: string }[]): {
  inputCount: number;
  outputCount: number;
} {
  const all = loadAllProgress();
  let inputCount = 0;
  let outputCount = 0;
  for (const day of days.slice(0, 7)) {
    const p = all[day.id];
    if (!p) continue;
    if (p.listeningDone) inputCount += 1;
    if (p.outputDone) outputCount += 1;
  }
  return { inputCount, outputCount };
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_LOGS)) {
        const store = db.createObjectStore(STORE_LOGS, { keyPath: 'id' });
        store.createIndex('dayId', 'dayId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveExerciseLog(log: ExerciseLog): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LOGS, 'readwrite');
    tx.objectStore(STORE_LOGS).put(log);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getExerciseLogs(): Promise<ExerciseLog[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LOGS, 'readonly');
    const req = tx.objectStore(STORE_LOGS).getAll();
    req.onsuccess = () => {
      const list = (req.result as ExerciseLog[]).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt)
      );
      resolve(list);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteExerciseLog(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_LOGS, 'readwrite');
    tx.objectStore(STORE_LOGS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function pullCloudState(pin: string): Promise<CloudSyncPayload> {
  const res = await fetch('/api/state', {
    method: 'GET',
    headers: { 'x-app-pin': pin.trim() },
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'No se pudo sincronizar desde la nube');
  }
  return data as CloudSyncPayload;
}

export async function pushCloudState(
  pin: string,
  payload: Omit<CloudSyncPayload, 'version' | 'updatedAt'>
): Promise<string> {
  const res = await fetch('/api/state', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      'x-app-pin': pin.trim(),
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'No se pudo guardar en la nube');
  }
  return data.updatedAt as string;
}

/** Compress uploaded image client-side so IndexedDB stays fast and light on mobile. */
export function compressImageFile(file: File, maxWidth = 1080): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.onerror = () => reject(new Error('No se pudo procesar la imagen'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(file);
  });
}
