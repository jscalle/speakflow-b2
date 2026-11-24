import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  BookOpen,
  CheckCircle2,
  Cloud,
  CloudOff,
  Compass,
  DoorOpen,
  Key,
  Layers,
  LogOut,
  Mic,
  Sparkles,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type {
  GameState,
  MissionDifficulty,
  RankCard,
  RankDecks,
  RankId,
  SpeakingFeedback,
} from '../types';
import { DUNGEON_GRID, FLOORS, RANK_ORDER, type DungeonRoom } from '../data/dungeonMaps';
import { isSpeechSupported, speakEnglish, stopSpeaking } from '../lib/speech';

interface Props {
  game: GameState;
  decks: RankDecks | null;
  pin: string;
  syncStatus: 'idle' | 'syncing' | 'synced' | 'error';
  onUpdateGame: (next: GameState) => void;
  onExitToDaily: () => void;
  onOpenSync: () => void;
}

interface QuizQuestion {
  card: RankCard;
  options: RankCard[];
}

const FOV = Math.PI / 3;

const DIFFICULTY_META: Record<
  MissionDifficulty,
  { label: string; xp: number; cardsCount: number; desc: string; badge: string }
> = {
  easy: {
    label: 'Fácil',
    xp: 15,
    cardsCount: 3,
    desc: 'Audio lento (0.8x) sin texto · Identifica el significado',
    badge: '+15 XP',
  },
  medium: {
    label: 'Media',
    xp: 30,
    cardsCount: 4,
    desc: 'Audio normal (1.0x) · Elige el bloque natural en inglés',
    badge: '+30 XP',
  },
  hard: {
    label: 'Difícil (Jefe)',
    xp: 60,
    cardsCount: 6,
    desc: 'Habla con el NPC por micrófono · Auditor QA en vivo',
    badge: '+60 XP · 🗝️ Llave',
  },
};

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export default function DungeonExplorer({
  game,
  decks,
  pin,
  syncStatus,
  onUpdateGame,
  onExitToDaily,
  onOpenSync,
}: Props) {
  const floor = FLOORS[game.currentRank];
  const rankDeck = decks?.[game.currentRank] ?? [];
  const masteredSet = useMemo(() => new Set(game.masteredIds), [game.masteredIds]);
  const masteredInRank = useMemo(
    () => rankDeck.filter((c) => masteredSet.has(c.id)).length,
    [rankDeck, masteredSet]
  );

  const playerRef = useRef({ x: 4.5, y: 6.5, angle: -Math.PI / 2, bobPhase: 0 });
  const inputRef = useRef({ forward: 0, turn: 0 });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [nearbyRoom, setNearbyRoom] = useState<DungeonRoom | null>(null);

  // In-game overlays (ALL inside the viewport)
  const [overlayMode, setOverlayMode] = useState<'none' | 'mission' | 'floors' | 'vault'>('none');
  const [activeRoom, setActiveRoom] = useState<DungeonRoom | null>(null);
  const [difficulty, setDifficulty] = useState<MissionDifficulty | null>(null);
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [selectedOptId, setSelectedOptId] = useState<string | null>(null);
  const [score, setScore] = useState(0);
  const [missionComplete, setMissionComplete] = useState<{
    xpGained: number;
    keyGained: boolean;
    newlyMastered: number;
  } | null>(null);

  // Hard (Voice Boss) state
  const [bossCards, setBossCards] = useState<RankCard[]>([]);
  const [recording, setRecording] = useState(false);
  const [audioPayload, setAudioPayload] = useState<{ base64: string; mimeType: string } | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [bossFeedback, setBossFeedback] = useState<SpeakingFeedback | null>(null);
  const [bossError, setBossError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const [vaultFilter, setVaultFilter] = useState<'pending' | 'mastered' | 'all'>('pending');

  // Keep latest floor & cleared rooms accessible in RAF loop
  const floorRef = useRef(floor);
  const clearedRef = useRef(game.clearedRooms);
  const overlayRef = useRef(overlayMode);
  floorRef.current = floor;
  clearedRef.current = game.clearedRooms;
  overlayRef.current = overlayMode;

  function findNearbyRoom(px: number, py: number, angle: number): DungeonRoom | null {
    const checkPoints = [
      [px + Math.cos(angle) * 0.85, py + Math.sin(angle) * 0.85],
      [px + Math.cos(angle) * 1.45, py + Math.sin(angle) * 1.45],
    ];
    for (const [cx, cy] of checkPoints) {
      const gx = Math.floor(cx);
      const gy = Math.floor(cy);
      const code = DUNGEON_GRID[gy]?.[gx];
      if (code && code >= 2) {
        const room = floorRef.current.rooms.find((r) => r.tileCode === code);
        if (room) return room;
      }
    }
    return null;
  }

  // Smooth 60 FPS raycaster loop with dynamic aspect ratio & head-bobbing
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastRoomId: string | null = null;

    function syncCanvasResolution() {
      const canvas = canvasRef.current;
      const stage = stageRef.current;
      if (!canvas || !stage) return;
      const rect = stage.getBoundingClientRect();
      // Keep crisp retro pixel density (~220px wide on mobile, ~320px wide on desktop)
      const targetW = Math.min(340, Math.max(180, Math.round(rect.width / 2.6)));
      const targetH = Math.max(140, Math.round((targetW * rect.height) / Math.max(1, rect.width)));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    }

    syncCanvasResolution();
    window.addEventListener('resize', syncCanvasResolution);

    function tick(now: number) {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const p = playerRef.current;
      const inp = inputRef.current;

      if (overlayRef.current === 'none') {
        if (inp.turn !== 0) {
          p.angle += inp.turn * 2.2 * dt;
        }
        if (inp.forward !== 0) {
          const step = inp.forward * 3.1 * dt;
          const nx = p.x + Math.cos(p.angle) * step;
          const ny = p.y + Math.sin(p.angle) * step;
          const margin = 0.22;
          const checkX = nx + (step * Math.cos(p.angle) > 0 ? margin : -margin);
          const checkY = ny + (step * Math.sin(p.angle) > 0 ? margin : -margin);
          if ((DUNGEON_GRID[Math.floor(p.y)]?.[Math.floor(checkX)] ?? 1) === 0) p.x = nx;
          if ((DUNGEON_GRID[Math.floor(checkY)]?.[Math.floor(p.x)] ?? 1) === 0) p.y = ny;
          p.bobPhase += dt * 11;
        } else {
          p.bobPhase = 0;
        }
      }

      const found = findNearbyRoom(p.x, p.y, p.angle);
      const foundId = found?.id ?? null;
      if (foundId !== lastRoomId) {
        lastRoomId = foundId;
        setNearbyRoom(found);
      }

      drawScene(p.x, p.y, p.angle, Math.sin(p.bobPhase) * 2.5);
      rafId = requestAnimationFrame(tick);
    }

    function drawScene(px: number, py: number, angle: number, bobY: number) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      const horizon = Math.floor(H / 2 + bobY);
      const curFloor = floorRef.current;
      const cleared = clearedRef.current;

      // Ceiling & floor
      ctx.fillStyle = curFloor.ceilingColor;
      ctx.fillRect(0, 0, W, Math.max(0, horizon));
      ctx.fillStyle = curFloor.floorColor;
      ctx.fillRect(0, Math.max(0, horizon), W, H - Math.max(0, horizon));

      // Subtle floor grid depth bands
      for (let y = Math.max(0, horizon); y < H; y += 3) {
        const depth = (y - horizon) / Math.max(1, H - horizon);
        ctx.fillStyle = `rgba(255,255,255,${(depth * 0.055).toFixed(3)})`;
        ctx.fillRect(0, y, W, 1);
      }

      // Raycast walls & doors
      for (let col = 0; col < W; col++) {
        const rayAngle = angle - FOV / 2 + (col / W) * FOV;
        const dirX = Math.cos(rayAngle);
        const dirY = Math.sin(rayAngle);

        let mapX = Math.floor(px);
        let mapY = Math.floor(py);

        const deltaX = Math.abs(1 / (dirX || 1e-6));
        const deltaY = Math.abs(1 / (dirY || 1e-6));

        let stepX: number;
        let stepY: number;
        let sideDistX: number;
        let sideDistY: number;

        if (dirX < 0) {
          stepX = -1;
          sideDistX = (px - mapX) * deltaX;
        } else {
          stepX = 1;
          sideDistX = (mapX + 1.0 - px) * deltaX;
        }
        if (dirY < 0) {
          stepY = -1;
          sideDistY = (py - mapY) * deltaY;
        } else {
          stepY = 1;
          sideDistY = (mapY + 1.0 - py) * deltaY;
        }

        let hit = 0;
        let side = 0;
        for (let i = 0; i < 24; i++) {
          if (sideDistX < sideDistY) {
            sideDistX += deltaX;
            mapX += stepX;
            side = 0;
          } else {
            sideDistY += deltaY;
            mapY += stepY;
            side = 1;
          }
          const tile = DUNGEON_GRID[mapY]?.[mapX] ?? 1;
          if (tile > 0) {
            hit = tile;
            break;
          }
        }

        const rawDist =
          side === 0
            ? (mapX - px + (1 - stepX) / 2) / (dirX || 1e-6)
            : (mapY - py + (1 - stepY) / 2) / (dirY || 1e-6);
        const perpDist = Math.max(0.15, rawDist * Math.cos(rayAngle - angle));
        const wallH = Math.min(H * 2.2, Math.floor((H * 0.92) / perpDist));
        const startY = Math.floor(horizon - wallH / 2);

        let wallX = side === 0 ? py + rawDist * dirY : px + rawDist * dirX;
        wallX -= Math.floor(wallX);

        let [r, g, b] = side === 1 ? curFloor.wallAlt : curFloor.wallColor;
        if (hit >= 2) {
          const room = curFloor.rooms.find((rm) => rm.tileCode === hit);
          const isCleared = room && cleared.includes(room.id);
          if (isCleared) {
            [r, g, b] = [71, 85, 105];
          } else if (hit === 5) {
            [r, g, b] = wallX > 0.14 && wallX < 0.86 ? [234, 179, 8] : [136, 19, 55];
          } else {
            [r, g, b] = wallX > 0.14 && wallX < 0.86 ? [34, 197, 138] : [15, 55, 62];
          }
        }

        const seam = wallX < 0.04 || wallX > 0.96 || (hit === 1 && Math.abs(wallX - 0.5) < 0.025);
        const shade = Math.max(0.2, 1 - perpDist / 10.5) * (seam ? 0.65 : 1);

        ctx.fillStyle = `rgb(${Math.round(r * shade)},${Math.round(g * shade)},${Math.round(b * shade)})`;
        ctx.fillRect(col, startY, 1, wallH);

        if (hit === 1 && wallH > 18) {
          ctx.fillStyle = 'rgba(0,0,0,0.28)';
          for (let band = 1; band <= 3; band++) {
            ctx.fillRect(col, startY + Math.floor((wallH * band) / 4), 1, 1);
          }
        } else if (hit >= 2 && wallX > 0.42 && wallX < 0.58) {
          ctx.fillStyle = 'rgba(255,255,255,0.32)';
          ctx.fillRect(col, startY + Math.floor(wallH * 0.44), 1, Math.max(2, Math.floor(wallH * 0.12)));
        }
      }

      // Crisp retro Mini-Map (top-left inside canvas)
      const cell = Math.max(4, Math.floor(W / 54));
      const ox = 8;
      const oy = 8;
      ctx.fillStyle = 'rgba(5,10,20,0.78)';
      ctx.fillRect(ox - 3, oy - 3, DUNGEON_GRID[0].length * cell + 6, DUNGEON_GRID.length * cell + 6);

      for (let gy = 0; gy < DUNGEON_GRID.length; gy++) {
        for (let gx = 0; gx < DUNGEON_GRID[gy].length; gx++) {
          const tile = DUNGEON_GRID[gy][gx];
          if (tile === 0) continue;
          if (tile === 1) ctx.fillStyle = '#334155';
          else if (tile === 5) ctx.fillStyle = '#fbbf24';
          else {
            const rm = curFloor.rooms.find((r) => r.tileCode === tile);
            ctx.fillStyle = rm && cleared.includes(rm.id) ? '#64748b' : '#34d399';
          }
          ctx.fillRect(ox + gx * cell, oy + gy * cell, cell - 1, cell - 1);
        }
      }

      const mx = ox + px * cell;
      const my = oy + py * cell;
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(mx - 1, my - 1, 3, 3);
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx + Math.cos(angle) * 7, my + Math.sin(angle) * 7);
      ctx.stroke();

      // Center crosshair
      ctx.fillStyle = 'rgba(248,250,252,0.5)';
      ctx.fillRect(Math.floor(W / 2) - 4, Math.floor(H / 2), 9, 1);
      ctx.fillRect(Math.floor(W / 2), Math.floor(H / 2) - 4, 1, 9);
    }

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncCanvasResolution);
    };
  }, []);

  // Keyboard controls (continuous hold on PC)
  useEffect(() => {
    const held = new Set<string>();
    function syncKeys() {
      const f =
        (held.has('ArrowUp') || held.has('KeyW') ? 1 : 0) -
        (held.has('ArrowDown') || held.has('KeyS') ? 1 : 0);
      const t =
        (held.has('ArrowRight') || held.has('KeyD') ? 1 : 0) -
        (held.has('ArrowLeft') || held.has('KeyA') ? 1 : 0);
      inputRef.current = { forward: f, turn: t };
    }
    function onKeyDown(e: KeyboardEvent) {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'Escape' && overlayRef.current !== 'none') {
        closeOverlay();
        return;
      }
      if (overlayRef.current !== 'none') return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
        e.preventDefault();
        held.add(e.code);
        syncKeys();
      } else if ((e.code === 'KeyE' || e.code === 'Space' || e.code === 'Enter') && nearbyRoom) {
        e.preventDefault();
        openRoom(nearbyRoom);
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      held.delete(e.code);
      syncKeys();
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [nearbyRoom]);

  function bindTouchHold(forward: number, turn: number) {
    return {
      onPointerDown: (e: React.PointerEvent) => {
        e.preventDefault();
        inputRef.current = { forward, turn };
      },
      onPointerUp: () => {
        inputRef.current = { forward: 0, turn: 0 };
      },
      onPointerLeave: () => {
        inputRef.current = { forward: 0, turn: 0 };
      },
      onPointerCancel: () => {
        inputRef.current = { forward: 0, turn: 0 };
      },
    };
  }

  function closeOverlay() {
    stopSpeaking();
    inputRef.current = { forward: 0, turn: 0 };
    setOverlayMode('none');
    setActiveRoom(null);
  }

  function openRoom(room: DungeonRoom) {
    stopSpeaking();
    inputRef.current = { forward: 0, turn: 0 };
    setActiveRoom(room);
    setOverlayMode('mission');
    setDifficulty(null);
    setQuiz([]);
    setQIndex(0);
    setSelectedOptId(null);
    setScore(0);
    setMissionComplete(null);
    setBossCards([]);
    setBossFeedback(null);
    setBossError(null);
    setAudioPayload(null);
  }

  function startDifficulty(diff: MissionDifficulty) {
    if (!activeRoom || rankDeck.length === 0) return;
    setDifficulty(diff);
    setMissionComplete(null);

    const slice = rankDeck.slice(activeRoom.deckStart, activeRoom.deckEnd);
    const pendingFirst = [
      ...shuffle(slice.filter((c) => !masteredSet.has(c.id))),
      ...shuffle(slice.filter((c) => masteredSet.has(c.id))),
    ];

    const count = DIFFICULTY_META[diff].cardsCount;
    const chosen = pendingFirst.slice(0, count);

    if (diff === 'hard') {
      setBossCards(chosen);
      speakEnglish(
        `Hi! I am ${activeRoom.npcName}. Use at least two of these blocks to talk with me about ${activeRoom.name}.`,
        0.95
      );
      return;
    }

    const questions: QuizQuestion[] = chosen.map((card) => {
      const distractors = shuffle(rankDeck.filter((c) => c.id !== card.id)).slice(0, 2);
      return { card, options: shuffle([card, ...distractors]) };
    });

    setQuiz(questions);
    setQIndex(0);
    setScore(0);
    setSelectedOptId(null);
    if (questions[0]?.card) {
      speakEnglish(questions[0].card.exampleEn, diff === 'easy' ? 0.8 : 1.0);
    }
  }

  function handleOptionSelect(opt: RankCard) {
    if (selectedOptId || !quiz[qIndex]) return;
    setSelectedOptId(opt.id);
    if (opt.id === quiz[qIndex].card.id) {
      setScore((s) => s + 1);
    }
  }

  function completeMission(earnedCards: RankCard[], diff: MissionDifficulty) {
    if (!activeRoom) return;
    const meta = DIFFICULTY_META[diff];
    const nextMastered = new Set(game.masteredIds);
    let newlyMastered = 0;
    for (const c of earnedCards) {
      if (!nextMastered.has(c.id)) {
        nextMastered.add(c.id);
        newlyMastered += 1;
      }
    }
    const nextCleared = game.clearedRooms.includes(activeRoom.id)
      ? game.clearedRooms
      : [...game.clearedRooms, activeRoom.id];
    const keyGained = diff === 'hard';

    onUpdateGame({
      ...game,
      xp: game.xp + meta.xp,
      keys: game.keys + (keyGained ? 1 : 0),
      masteredIds: [...nextMastered],
      clearedRooms: nextCleared,
      missionsCompleted: game.missionsCompleted + 1,
    });
    setMissionComplete({ xpGained: meta.xp, keyGained, newlyMastered });
  }

  function nextQuestion() {
    if (!difficulty) return;
    const nextIdx = qIndex + 1;
    if (nextIdx >= quiz.length) {
      completeMission(
        quiz.map((q) => q.card),
        difficulty
      );
      return;
    }
    setQIndex(nextIdx);
    setSelectedOptId(null);
    if (quiz[nextIdx]?.card) {
      speakEnglish(quiz[nextIdx].card.exampleEn, difficulty === 'easy' ? 0.8 : 1.0);
    }
  }

  async function toggleBossRecord() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setBossError(null);
    setBossFeedback(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) =>
        MediaRecorder.isTypeSupported(m)
      );
      const rec = mime
        ? new MediaRecorder(stream, { mimeType: mime, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = () => {
          const base64 = String(reader.result || '').split(',')[1] || '';
          setAudioPayload({ base64, mimeType: blob.type || 'audio/webm' });
        };
        reader.readAsDataURL(blob);
      };
      recorderRef.current = rec;
      setRecording(true);
      rec.start();
    } catch {
      setBossError('No se pudo acceder al micrófono.');
    }
  }

  async function evaluateBossVoice() {
    if (!activeRoom || !audioPayload) return;
    if (!pin.trim()) {
      setBossError('Conecta tu PIN (ícono de nube arriba) para usar el Auditor QA.');
      return;
    }
    setEvaluating(true);
    setBossError(null);
    try {
      const targetPhrases = bossCards.slice(0, 3).map((c) => c.text);
      const res = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: pin.trim(),
          audioBase64: audioPayload.base64,
          mimeType: audioPayload.mimeType,
          promptEn: `Roleplay with ${activeRoom.npcName} in "${activeRoom.name}" (${activeRoom.roleEs}) at rank ${game.currentRank}.`,
          grammarTargetEs: 'Responder sin traducir usando los bloques del rango y sujeto explícito',
          requiredChunks: targetPhrases,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Error evaluando misión');
      setBossFeedback(data as SpeakingFeedback);
      completeMission(bossCards, 'hard');
    } catch (err: any) {
      setBossError(err?.message || 'No se pudo evaluar la misión');
    } finally {
      setEvaluating(false);
    }
  }

  function switchRank(rank: RankId) {
    playerRef.current = { x: 4.5, y: 6.5, angle: -Math.PI / 2, bobPhase: 0 };
    onUpdateGame({ ...game, currentRank: rank });
    setOverlayMode('none');
  }

  function toggleManualMastered(cardId: string) {
    const next = new Set(game.masteredIds);
    if (next.has(cardId)) next.delete(cardId);
    else next.add(cardId);
    onUpdateGame({ ...game, masteredIds: [...next] });
  }

  const filteredVault = useMemo(() => {
    if (vaultFilter === 'mastered') return rankDeck.filter((c) => masteredSet.has(c.id));
    if (vaultFilter === 'pending') return rankDeck.filter((c) => !masteredSet.has(c.id));
    return rankDeck;
  }, [rankDeck, vaultFilter, masteredSet]);

  return (
    <div className="dungeon-fullscreen">
      {/* Minimal ~10% Top Nav/HUD Bar */}
      <header className="dungeon-topbar">
        <button type="button" className="hud-pill" onClick={onExitToDaily}>
          <LogOut size={15} />
          <span>Rutina</span>
        </button>

        <button
          type="button"
          className="hud-pill hud-pill-accent"
          onClick={() => setOverlayMode((m) => (m === 'floors' ? 'none' : 'floors'))}
        >
          <Layers size={15} />
          <span>
            {game.currentRank} · {masteredInRank}/100
          </span>
        </button>

        <div className="hud-right">
          <span className="hud-stat">
            <Award size={14} color="#34d399" /> {game.xp}
          </span>
          <span className="hud-stat">
            <Key size={14} color="#fbbf24" /> {game.keys}
          </span>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Bóveda 100 bloques"
            onClick={() => setOverlayMode((m) => (m === 'vault' ? 'none' : 'vault'))}
          >
            <BookOpen size={16} />
          </button>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Sincronización nube"
            onClick={onOpenSync}
          >
            {syncStatus === 'synced' ? (
              <Cloud size={16} color="#34d399" />
            ) : (
              <CloudOff size={16} color={syncStatus === 'error' ? '#f87171' : '#94a3b8'} />
            )}
          </button>
        </div>
      </header>

      {/* ~90% Live Full-Bleed DOOM Raycaster Viewport */}
      <div ref={stageRef} className="dungeon-viewport">
        <canvas ref={canvasRef} className="doom-canvas" />

        {/* Top-Right Floor Title Tag inside game */}
        <div className="hud-floor-tag">
          <Compass size={13} color={floor.accentHex} />
          <span>{floor.title}</span>
        </div>

        {/* In-Game Proximity Prompt + Touch Controls Overlay (only when no modal open) */}
        {overlayMode === 'none' && (
          <div className="hud-bottom-controls">
            {nearbyRoom && (
              <button
                type="button"
                className="hud-action-cta"
                onClick={() => openRoom(nearbyRoom)}
              >
                <DoorOpen size={18} />
                Entrar: {nearbyRoom.name} ({nearbyRoom.npcName})
              </button>
            )}

            <div className="hud-controls-row">
              {/* Translucent In-Game Cross D-Pad */}
              <div className="hud-dpad" aria-label="Controles de movimiento">
                <button
                  type="button"
                  className="hud-pad-btn hud-pad-up"
                  aria-label="Avanzar"
                  {...bindTouchHold(1, 0)}
                >
                  <ArrowUp size={20} />
                </button>
                <button
                  type="button"
                  className="hud-pad-btn hud-pad-left"
                  aria-label="Girar izquierda"
                  {...bindTouchHold(0, -1)}
                >
                  <ArrowLeft size={20} />
                </button>
                <button
                  type="button"
                  className="hud-pad-btn hud-pad-right"
                  aria-label="Girar derecha"
                  {...bindTouchHold(0, 1)}
                >
                  <ArrowRight size={20} />
                </button>
                <button
                  type="button"
                  className="hud-pad-btn hud-pad-down"
                  aria-label="Retroceder"
                  {...bindTouchHold(-1, 0)}
                >
                  <ArrowDown size={20} />
                </button>
              </div>

              {/* Right-side Quick Room Teleport / Action Buttons inside game */}
              <div className="hud-quick-rooms">
                {floor.rooms.map((rm) => {
                  const cleared = game.clearedRooms.includes(rm.id);
                  return (
                    <button
                      key={rm.id}
                      type="button"
                      className={`hud-room-btn ${rm.isBoss ? 'hud-room-boss' : ''}`}
                      onClick={() => openRoom(rm)}
                    >
                      {cleared ? <CheckCircle2 size={13} color="#34d399" /> : <DoorOpen size={13} />}
                      <span>{rm.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY 1: MISSION ENCOUNTER */}
        {overlayMode === 'mission' && activeRoom && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <div>
                  <h3 style={{ margin: 0 }}>
                    {activeRoom.isBoss ? '👑 ' : '🚪 '}
                    {activeRoom.name}
                  </h3>
                  <p className="muted">
                    NPC: {activeRoom.npcName} · {activeRoom.roleEs}
                  </p>
                </div>
                <button type="button" className="btn btn-sm" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>

              {!difficulty && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <p className="muted">Elige dificultad para enfrentar a {activeRoom.npcName}:</p>
                  {(['easy', 'medium', 'hard'] as MissionDifficulty[]).map((d) => {
                    const m = DIFFICULTY_META[d];
                    return (
                      <button
                        key={d}
                        type="button"
                        className="difficulty-card"
                        onClick={() => startDifficulty(d)}
                      >
                        <div className="hero-top">
                          <strong>{m.label}</strong>
                          <span className={`badge ${d === 'hard' ? 'badge-warn' : ''}`}>{m.badge}</span>
                        </div>
                        <span className="muted">{m.desc}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {difficulty && difficulty !== 'hard' && !missionComplete && quiz[qIndex] && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="hero-top">
                    <span className="badge">
                      Ronda {qIndex + 1}/{quiz.length} · {DIFFICULTY_META[difficulty].label}
                    </span>
                    <span className="muted">Aciertos: {score}</span>
                  </div>

                  <div className="anti-translate-banner">
                    <strong>{activeRoom.npcName} te habla (sin texto):</strong>{' '}
                    {difficulty === 'easy'
                      ? 'Escucha lento y elige qué significa.'
                      : 'Escucha a ritmo real y elige el bloque en inglés.'}
                  </div>

                  {isSpeechSupported() && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        speakEnglish(quiz[qIndex].card.exampleEn, difficulty === 'easy' ? 0.8 : 1.0)
                      }
                    >
                      <Volume2 size={18} />
                      Escuchar al NPC ({difficulty === 'easy' ? '0.8x' : '1.0x'})
                    </button>
                  )}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {quiz[qIndex].options.map((opt) => {
                      const isCorrect = opt.id === quiz[qIndex].card.id;
                      const isPicked = selectedOptId === opt.id;
                      let borderColor = 'var(--border)';
                      if (selectedOptId) {
                        if (isCorrect) borderColor = '#34d399';
                        else if (isPicked) borderColor = '#f87171';
                      }
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className="difficulty-card"
                          style={{ borderColor }}
                          disabled={Boolean(selectedOptId)}
                          onClick={() => handleOptionSelect(opt)}
                        >
                          <strong>{difficulty === 'easy' ? opt.meaningEs : opt.text}</strong>
                          {selectedOptId && (
                            <span className="muted">
                              {opt.text} — {opt.meaningEs}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {selectedOptId && (
                    <div className="linking-item" style={{ gap: 8 }}>
                      <strong>Repítelo en voz alta (Shadowing):</strong>
                      <span style={{ color: '#34d399' }}>“{quiz[qIndex].card.exampleEn}”</span>
                      <button type="button" className="btn btn-primary" onClick={nextQuestion}>
                        {qIndex + 1 >= quiz.length ? 'Reclamar recompensa' : 'Siguiente ronda →'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {difficulty === 'hard' && !missionComplete && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="anti-translate-banner">
                    <strong>Jefe de Habitación:</strong> Responde a {activeRoom.npcName} con tu voz
                    usando al menos <strong>2 de estos bloques</strong> ({game.currentRank}):
                  </div>
                  <div className="rescue-chips">
                    {bossCards.slice(0, 4).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className="rescue-chip"
                        onClick={() => speakEnglish(c.exampleEn, 0.9)}
                      >
                        🔊 {c.text}
                      </button>
                    ))}
                  </div>
                  <div className="btn-row">
                    <button
                      type="button"
                      className={`btn ${recording ? 'btn-record' : 'btn-primary'}`}
                      onClick={toggleBossRecord}
                    >
                      {recording ? <Square size={16} /> : <Mic size={16} />}
                      {recording ? 'Detener' : 'Hablar con el NPC'}
                    </button>
                    {audioPayload && !recording && (
                      <button
                        type="button"
                        className="btn"
                        disabled={evaluating}
                        onClick={evaluateBossVoice}
                      >
                        <Sparkles size={16} color="#34d399" />
                        {evaluating ? 'Evaluando...' : 'Auditor QA'}
                      </button>
                    )}
                  </div>
                  {bossError && <p style={{ margin: 0, color: '#f87171' }}>{bossError}</p>}
                </div>
              )}

              {missionComplete && (
                <div className="feedback-card" style={{ borderColor: '#34d399' }}>
                  <h3 style={{ margin: 0, color: '#34d399' }}>¡Misión superada!</h3>
                  <p style={{ margin: 0 }}>
                    Ganaste <strong>+{missionComplete.xpGained} XP</strong>
                    {missionComplete.keyGained ? ' + 1 Llave 🗝️' : ''} y{' '}
                    <strong>+{missionComplete.newlyMastered} bloques</strong> para {game.currentRank}.
                  </p>
                  {bossFeedback && (
                    <p style={{ margin: 0, fontSize: '0.86rem' }}>
                      <strong>Versión natural:</strong> “{bossFeedback.naturalVersion}”
                    </p>
                  )}
                  <button type="button" className="btn btn-primary" onClick={closeOverlay}>
                    Volver al pasillo
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY 2: FLOOR / RANK ELEVATOR */}
        {overlayMode === 'floors' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>Ascensor de Rangos (A1 → C2)</h3>
                <button type="button" className="btn btn-sm" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {RANK_ORDER.map((r) => {
                  const fl = FLOORS[r];
                  const count = (decks?.[r] ?? []).filter((c) => masteredSet.has(c.id)).length;
                  return (
                    <button
                      key={r}
                      type="button"
                      className="difficulty-card"
                      style={{
                        borderColor: game.currentRank === r ? fl.accentHex : 'var(--border)',
                      }}
                      onClick={() => switchRank(r)}
                    >
                      <div className="hero-top">
                        <strong>{fl.title}</strong>
                        <span className="badge" style={{ color: fl.accentHex }}>
                          {count}/100
                        </span>
                      </div>
                      <span className="muted">{fl.subtitle}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY 3: 100-BLOCK VAULT */}
        {overlayMode === 'vault' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>
                  Bóveda {game.currentRank} ({masteredInRank}/100)
                </h3>
                <button type="button" className="btn btn-sm" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>
              <div className="btn-row">
                {(['pending', 'mastered', 'all'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`btn btn-sm ${vaultFilter === f ? 'btn-primary' : ''}`}
                    onClick={() => setVaultFilter(f)}
                  >
                    {f === 'pending' ? 'Pendientes' : f === 'mastered' ? 'Dominados' : 'Todos'}
                  </button>
                ))}
              </div>
              <div className="vault-list" style={{ maxHeight: '55dvh' }}>
                {filteredVault.map((card) => {
                  const isDone = masteredSet.has(card.id);
                  return (
                    <div key={card.id} className="linking-item">
                      <div className="hero-top">
                        <strong>
                          {card.text}{' '}
                          <span className="muted" style={{ fontWeight: 400 }}>
                            ({card.kind})
                          </span>
                        </strong>
                        <div className="btn-row">
                          {isSpeechSupported() && (
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => speakEnglish(card.exampleEn, 0.9)}
                            >
                              <Volume2 size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            className={`btn btn-sm ${isDone ? 'btn-done' : ''}`}
                            onClick={() => toggleManualMastered(card.id)}
                          >
                            {isDone ? '✓' : 'Ok'}
                          </button>
                        </div>
                      </div>
                      <span className="muted">{card.meaningEs}</span>
                      <span style={{ fontSize: '0.82rem', fontStyle: 'italic', color: '#cbd5e1' }}>
                        “{card.exampleEn}”
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
