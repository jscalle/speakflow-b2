import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  BookOpen,
  CheckCircle2,
  DoorOpen,
  Key,
  Mic,
  Sparkles,
  Square,
  Swords,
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
  onUpdateGame: (next: GameState) => void;
}

interface QuizQuestion {
  card: RankCard;
  options: RankCard[];
}

const CANVAS_W = 240;
const CANVAS_H = 150;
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

export default function DungeonExplorer({ game, decks, pin, onUpdateGame }: Props) {
  const floor = FLOORS[game.currentRank];
  const rankDeck = decks?.[game.currentRank] ?? [];
  const masteredSet = useMemo(() => new Set(game.masteredIds), [game.masteredIds]);

  const masteredInRank = useMemo(
    () => rankDeck.filter((c) => masteredSet.has(c.id)).length,
    [rankDeck, masteredSet]
  );

  // Player position inside DUNGEON_GRID
  const playerRef = useRef({ x: 4.5, y: 6.5, angle: -Math.PI / 2 });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [nearbyRoom, setNearbyRoom] = useState<DungeonRoom | null>(null);

  // Mission encounter state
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

  // Vault UI
  const [showVault, setShowVault] = useState(false);
  const [vaultFilter, setVaultFilter] = useState<'all' | 'pending' | 'mastered'>('pending');

  function findNearbyRoom(px: number, py: number, angle: number): DungeonRoom | null {
    const checkPoints = [
      [px + Math.cos(angle) * 0.9, py + Math.sin(angle) * 0.9],
      [px + Math.cos(angle) * 1.4, py + Math.sin(angle) * 1.4],
    ];
    for (const [cx, cy] of checkPoints) {
      const gx = Math.floor(cx);
      const gy = Math.floor(cy);
      const code = DUNGEON_GRID[gy]?.[gx];
      if (code && code >= 2) {
        const room = floor.rooms.find((r) => r.tileCode === code);
        if (room) return room;
      }
    }
    return null;
  }

  function renderFrame() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { x: px, y: py, angle } = playerRef.current;

    // Ceiling & floor
    ctx.fillStyle = floor.ceilingColor;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H / 2);
    ctx.fillStyle = floor.floorColor;
    ctx.fillRect(0, CANVAS_H / 2, CANVAS_W, CANVAS_H / 2);

    // Subtle pixel floor horizon gradient
    for (let y = Math.floor(CANVAS_H / 2); y < CANVAS_H; y += 2) {
      const depth = (y - CANVAS_H / 2) / (CANVAS_H / 2);
      ctx.fillStyle = `rgba(255,255,255,${(depth * 0.05).toFixed(3)})`;
      ctx.fillRect(0, y, CANVAS_W, 1);
    }

    // Raycast columns (DOOM/Wolfenstein DDA)
    for (let col = 0; col < CANVAS_W; col++) {
      const rayAngle = angle - FOV / 2 + (col / CANVAS_W) * FOV;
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
      const wallH = Math.min(CANVAS_H * 2, Math.floor(CANVAS_H / perpDist));
      const startY = Math.floor((CANVAS_H - wallH) / 2);

      // Texture X coordinate (0..1) for pixel brick / door frame details
      let wallX = side === 0 ? py + rawDist * dirY : px + rawDist * dirX;
      wallX -= Math.floor(wallX);

      let [r, g, b] = side === 1 ? floor.wallAlt : floor.wallColor;
      if (hit >= 2) {
        const room = floor.rooms.find((rm) => rm.tileCode === hit);
        const cleared = room && game.clearedRooms.includes(room.id);
        if (cleared) {
          [r, g, b] = [71, 85, 105];
        } else if (hit === 5) {
          // Boss door (golden/crimson glow)
          [r, g, b] = wallX > 0.15 && wallX < 0.85 ? [220, 165, 35] : [120, 35, 45];
        } else {
          // Mission door
          [r, g, b] = wallX > 0.14 && wallX < 0.86 ? [34, 197, 138] : [20, 50, 60];
        }
      }

      // Retro brick vertical seam shading
      const seam = wallX < 0.04 || wallX > 0.96 || (hit === 1 && Math.abs(wallX - 0.5) < 0.025);
      const shade = Math.max(0.22, 1 - perpDist / 10.5) * (seam ? 0.65 : 1);

      ctx.fillStyle = `rgb(${Math.round(r * shade)},${Math.round(g * shade)},${Math.round(b * shade)})`;
      ctx.fillRect(col, startY, 1, wallH);

      // Horizontal pixel brick lines / door panel bars
      if (hit === 1 && wallH > 16) {
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        for (let band = 1; band <= 3; band++) {
          ctx.fillRect(col, startY + Math.floor((wallH * band) / 4), 1, 1);
        }
      } else if (hit >= 2 && wallX > 0.42 && wallX < 0.58) {
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(col, startY + Math.floor(wallH * 0.45), 1, Math.max(2, Math.floor(wallH * 0.12)));
      }
    }

    // Mini-map overlay (top-left)
    const cell = 4;
    const ox = 6;
    const oy = 6;
    ctx.fillStyle = 'rgba(5,10,20,0.78)';
    ctx.fillRect(ox - 2, oy - 2, DUNGEON_GRID[0].length * cell + 4, DUNGEON_GRID.length * cell + 4);

    for (let gy = 0; gy < DUNGEON_GRID.length; gy++) {
      for (let gx = 0; gx < DUNGEON_GRID[gy].length; gx++) {
        const tile = DUNGEON_GRID[gy][gx];
        if (tile === 0) continue;
        if (tile === 1) ctx.fillStyle = '#334155';
        else if (tile === 5) ctx.fillStyle = '#fbbf24';
        else {
          const rm = floor.rooms.find((r) => r.tileCode === tile);
          ctx.fillStyle = rm && game.clearedRooms.includes(rm.id) ? '#64748b' : '#34d399';
        }
        ctx.fillRect(ox + gx * cell, oy + gy * cell, cell - 1, cell - 1);
      }
    }

    // Player dot & facing vector on mini-map
    const mx = ox + px * cell;
    const my = oy + py * cell;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(mx - 1, my - 1, 3, 3);
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mx, my);
    ctx.lineTo(mx + Math.cos(angle) * 6, my + Math.sin(angle) * 6);
    ctx.stroke();

    // Crosshair
    ctx.fillStyle = 'rgba(248,250,252,0.5)';
    ctx.fillRect(CANVAS_W / 2 - 3, CANVAS_H / 2, 6, 1);
    ctx.fillRect(CANVAS_W / 2, CANVAS_H / 2 - 3, 1, 6);
  }

  function movePlayer(forward: number, turn: number) {
    const p = playerRef.current;
    p.angle += turn;
    if (forward !== 0) {
      const nx = p.x + Math.cos(p.angle) * forward;
      const ny = p.y + Math.sin(p.angle) * forward;
      if ((DUNGEON_GRID[Math.floor(p.y)]?.[Math.floor(nx)] ?? 1) === 0) p.x = nx;
      if ((DUNGEON_GRID[Math.floor(ny)]?.[Math.floor(p.x)] ?? 1) === 0) p.y = ny;
    }
    renderFrame();
    setNearbyRoom(findNearbyRoom(p.x, p.y, p.angle));
  }

  useEffect(() => {
    renderFrame();
    setNearbyRoom(findNearbyRoom(playerRef.current.x, playerRef.current.y, playerRef.current.angle));
  }, [game.currentRank, game.clearedRooms]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (activeRoom) return;
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        movePlayer(0.35, 0);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        e.preventDefault();
        movePlayer(-0.35, 0);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        movePlayer(0, -0.25);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        movePlayer(0, 0.25);
      } else if ((e.key === 'e' || e.key === 'E' || e.key === 'Enter') && nearbyRoom) {
        e.preventDefault();
        openRoom(nearbyRoom);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRoom, nearbyRoom, game.currentRank, game.clearedRooms]);

  function openRoom(room: DungeonRoom) {
    stopSpeaking();
    setActiveRoom(room);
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
      const intro = `Hi! I am ${activeRoom.npcName}. Use at least two of these blocks to talk with me about ${activeRoom.name}.`;
      speakEnglish(intro, 0.95);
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

    const first = questions[0]?.card;
    if (first) {
      speakEnglish(first.exampleEn, diff === 'easy' ? 0.8 : 1.0);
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
      const earned = quiz.map((q) => q.card);
      completeMission(earned, difficulty);
      return;
    }
    setQIndex(nextIdx);
    setSelectedOptId(null);
    const nextCard = quiz[nextIdx]?.card;
    if (nextCard) {
      speakEnglish(nextCard.exampleEn, difficulty === 'easy' ? 0.8 : 1.0);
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
      setBossError('Primero conecta tu PIN arriba para usar el Auditor QA.');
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
    playerRef.current = { x: 4.5, y: 6.5, angle: -Math.PI / 2 };
    onUpdateGame({ ...game, currentRank: rank });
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
    <div className="panel-body">
      {/* Rank Selector + RPG Stats */}
      <div className="card" style={{ gap: 10 }}>
        <div className="hero-top">
          <div>
            <h3 style={{ margin: 0 }}>{floor.title}</h3>
            <p className="muted">{floor.subtitle}</p>
          </div>
          <span className="badge" style={{ color: floor.accentHex }}>
            {masteredInRank}/100 bloques
          </span>
        </div>

        <div className="rpg-stats">
          <span className="badge">
            <Award size={14} /> {game.xp} XP
          </span>
          <span className="badge badge-warn">
            <Key size={14} /> {game.keys} {game.keys === 1 ? 'Llave' : 'Llaves'}
          </span>
          <span className="badge">
            <Swords size={14} /> {game.missionsCompleted} misiones
          </span>
        </div>

        <div className="progress-track">
          <div
            className="progress-fill"
            style={{ width: `${Math.min(100, masteredInRank)}%`, background: floor.accentHex }}
          />
        </div>

        <div className="day-bar">
          {RANK_ORDER.map((r) => {
            const count = (decks?.[r] ?? []).filter((c) => masteredSet.has(c.id)).length;
            return (
              <button
                key={r}
                type="button"
                className="day-chip"
                aria-pressed={game.currentRank === r}
                onClick={() => switchRank(r)}
              >
                Piso {r} ({count}/100)
              </button>
            );
          })}
        </div>
      </div>

      {/* 2D Pixelated DOOM-Style First-Person Viewport */}
      <div className="card" style={{ padding: 12, gap: 10 }}>
        <div className="doom-stage">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="doom-canvas"
          />
          {nearbyRoom && !activeRoom && (
            <button
              type="button"
              className="doom-interact-banner"
              onClick={() => openRoom(nearbyRoom)}
            >
              <DoorOpen size={16} />
              Entrar: {nearbyRoom.name} ({nearbyRoom.npcName})
            </button>
          )}
        </div>

        {/* Touch D-Pad + Desktop keyboard hint */}
        <div className="dpad-wrap">
          <div className="dpad-grid">
            <button
              type="button"
              className="btn dpad-btn"
              aria-label="Girar izquierda"
              onClick={() => movePlayer(0, -0.35)}
            >
              <ArrowLeft size={18} />
            </button>
            <button
              type="button"
              className="btn btn-primary dpad-btn"
              aria-label="Avanzar"
              onClick={() => movePlayer(0.45, 0)}
            >
              <ArrowUp size={18} />
            </button>
            <button
              type="button"
              className="btn dpad-btn"
              aria-label="Girar derecha"
              onClick={() => movePlayer(0, 0.35)}
            >
              <ArrowRight size={18} />
            </button>
            <button
              type="button"
              className="btn dpad-btn"
              aria-label="Retroceder"
              onClick={() => movePlayer(-0.4, 0)}
            >
              <ArrowDown size={18} />
            </button>
          </div>
          <p className="muted" style={{ fontSize: '0.78rem', textAlign: 'center' }}>
            Explora hasta las puertas verdes/doradas (o usa WASD / Flechas en PC)
          </p>
        </div>

        {/* Quick Room Access Chips */}
        <div className="room-chips">
          {floor.rooms.map((rm) => {
            const cleared = game.clearedRooms.includes(rm.id);
            return (
              <button
                key={rm.id}
                type="button"
                className={`room-chip ${rm.isBoss ? 'room-chip-boss' : ''}`}
                onClick={() => openRoom(rm)}
              >
                {cleared ? <CheckCircle2 size={14} color="#34d399" /> : <DoorOpen size={14} />}
                <span>{rm.name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Mission Encounter Panel */}
      {activeRoom && (
        <div className="card mission-modal">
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
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Cerrar misión"
              onClick={() => {
                stopSpeaking();
                setActiveRoom(null);
              }}
            >
              <X size={16} />
            </button>
          </div>

          {!difficulty && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p className="muted">Elige la dificultad de esta misión:</p>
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

          {/* Easy / Medium Anti-Translation Listening Encounter */}
          {difficulty && difficulty !== 'hard' && !missionComplete && quiz[qIndex] && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="hero-top">
                <span className="badge">
                  Ronda {qIndex + 1}/{quiz.length} · {DIFFICULTY_META[difficulty].label}
                </span>
                <span className="muted">Aciertos: {score}</span>
              </div>

              <div className="anti-translate-banner">
                <strong>Escucha a {activeRoom.npcName} sin leer primero:</strong>{' '}
                {difficulty === 'easy'
                  ? 'Identifica qué significa el bloque que acaba de usar.'
                  : 'Elige el bloque natural en inglés que acabas de escuchar.'}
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
                  Volver a escuchar ({difficulty === 'easy' ? '0.8x' : '1.0x'})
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
                  <strong>Frase completa (repítela en voz alta):</strong>
                  <span style={{ color: '#34d399' }}>“{quiz[qIndex].card.exampleEn}”</span>
                  <button type="button" className="btn btn-primary" onClick={nextQuestion}>
                    {qIndex + 1 >= quiz.length ? 'Reclamar recompensa' : 'Siguiente ronda →'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Hard (Voice Boss) Encounter */}
          {difficulty === 'hard' && !missionComplete && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="anti-translate-banner">
                <strong>Jefe de Habitación:</strong> Responde a {activeRoom.npcName} con tu voz
                usando al menos <strong>2 de estos bloques</strong> del piso {game.currentRank}:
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
                  {recording ? 'Detener respuesta' : 'Hablar con el NPC'}
                </button>
                {audioPayload && !recording && (
                  <button
                    type="button"
                    className="btn"
                    disabled={evaluating}
                    onClick={evaluateBossVoice}
                  >
                    <Sparkles size={16} color="#34d399" />
                    {evaluating ? 'Evaluando...' : 'Enviar al Auditor QA'}
                  </button>
                )}
              </div>
              {bossError && <p style={{ margin: 0, color: '#f87171' }}>{bossError}</p>}
            </div>
          )}

          {/* Mission Reward Screen */}
          {missionComplete && (
            <div className="feedback-card" style={{ borderColor: '#34d399' }}>
              <h3 style={{ margin: 0, color: '#34d399' }}>¡Misión superada!</h3>
              <p style={{ margin: 0 }}>
                Ganaste <strong>+{missionComplete.xpGained} XP</strong>
                {missionComplete.keyGained ? ' + 1 Llave 🗝️' : ''} y sumaste{' '}
                <strong>+{missionComplete.newlyMastered} bloques</strong> a tu bóveda {game.currentRank}.
              </p>
              {bossFeedback && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span className="badge" style={{ alignSelf: 'flex-start' }}>
                    {bossFeedback.levelEstimate}
                  </span>
                  <p style={{ margin: 0, fontSize: '0.86rem' }}>
                    <strong>Versión natural:</strong> “{bossFeedback.naturalVersion}”
                  </p>
                </div>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setActiveRoom(null)}
              >
                Seguir explorando
              </button>
            </div>
          )}
        </div>
      )}

      {/* 100-Block Mastery Vault for Current Rank */}
      <div className="card">
        <div className="hero-top">
          <h3>
            <BookOpen size={18} /> Bóveda de los 100 Bloques ({game.currentRank})
          </h3>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setShowVault((v) => !v)}
          >
            {showVault ? 'Ocultar' : `Ver (${masteredInRank}/100)`}
          </button>
        </div>

        {showVault && (
          <>
            <div className="btn-row">
              {(['pending', 'mastered', 'all'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  className={`btn btn-sm ${vaultFilter === f ? 'btn-primary' : ''}`}
                  onClick={() => setVaultFilter(f)}
                >
                  {f === 'pending' ? 'Pendientes' : f === 'mastered' ? 'Dominados' : 'Todos (100)'}
                </button>
              ))}
            </div>
            <div className="vault-list">
              {filteredVault.slice(0, 50).map((card) => {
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
                            aria-label={`Oír ${card.text}`}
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
                          {isDone ? '✓' : 'Marcar'}
                        </button>
                      </div>
                    </div>
                    <span className="muted">{card.meaningEs}</span>
                    <span style={{ fontSize: '0.84rem', fontStyle: 'italic', color: '#cbd5e1' }}>
                      “{card.exampleEn}”
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
