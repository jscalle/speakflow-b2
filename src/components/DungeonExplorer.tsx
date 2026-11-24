import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BookOpen,
  CheckCircle2,
  Cloud,
  CloudOff,
  Compass,
  Flame,
  Heart,
  HelpCircle,
  Key,
  Layers,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Mic,
  MousePointer2,
  RotateCcw,
  Settings,
  ShieldAlert,
  Sparkles,
  Square,
  Timer,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type {
  DungeonSettings,
  GameState,
  RankCard,
  RankDecks,
  RankId,
  SpeakingFeedback,
} from '../types';
import {
  DEFAULT_DUNGEON_SETTINGS,
  loadDungeonSettings,
  saveDungeonSettings,
} from '../lib/storage';
import {
  DUNGEON_GRID,
  FLOORS,
  PLAYER_SPAWN,
  RANK_ORDER,
  type DungeonActor,
  type SpanglishTrap,
} from '../data/dungeonMaps';
import { findNearestActor, renderDungeonFrame } from '../lib/raycaster';
import {
  isSpeechSupported,
  setActivePlaybackRate,
  speakEnglish,
  speakSpanish,
  stopSpeaking,
  subscribeSpeechStatus,
  type SpeechStatus,
} from '../lib/speech';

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

interface TrapRound {
  trap: SpanglishTrap;
  options: string[];
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const ROLE_BADGE: Record<DungeonActor['role'], { icon: string; label: string }> = {
  mentor: { icon: '🦉', label: 'Búho Mentor · Mini-Lección' },
  scene: { icon: '🦊', label: 'Guardián de Escena · ❤️❤️❤️ + Llave' },
  defuser: { icon: '🔥', label: 'Fénix Trampa · Reloj 12s + Llave' },
  boss: { icon: '🐉', label: 'Dragón Jefe · 3 Fases' },
};

const ROLE_HOW_TO_PLAY: Record<DungeonActor['role'], string[]> = {
  mentor: [
    '1. Toca "Oír 0.8x" y luego "1.0x" para escuchar cómo suenan los 4 bloques reales.',
    '2. Repítelos en voz alta imitando el ritmo (sin traducir palabra por palabra).',
    '3. Sin vidas ni presión: al terminar ganas +20 XP y quedas listo para las salas.',
  ],
  scene: [
    '1. Elige dificultad (0.8x Fácil o 1.0x Media) y escucha la frase SIN leer texto.',
    '2. Elige el significado o bloque natural entre 3 opciones (tienes 3 vidas ❤️❤️❤️).',
    '3. Encadena aciertos para Combo x2 XP; al ganar recibes +1 Llave del piso 🗝️.',
  ],
  defuser: [
    '1. Verás una frase con un error típico de traducción literal del español.',
    '2. Tienes 12 segundos por trampa para elegir la versión natural en inglés.',
    '3. Desarma al menos 3 de 4 trampas para ganar +45 XP y +1 Llave del piso 🗝️.',
  ],
  boss: [
    '1. Fase 1 (Oído rápido): escucha al Dragón sin texto y elige qué quiso decir.',
    '2. Fase 2 (Trampa 12s): desarma una trampa de Spanglish antes de que acabe el reloj.',
    '3. Fase 3 (Golpe de Voz): habla con tu micrófono usando 2 bloques del piso (+100 XP y ascenso).',
  ],
};

const ONBOARD_KEY = 'speakflow_dungeon_onboarded_v1';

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
  const clearedSet = useMemo(() => new Set(game.clearedRooms), [game.clearedRooms]);

  const masteredInRank = useMemo(
    () => rankDeck.filter((c) => masteredSet.has(c.id)).length,
    [rankDeck, masteredSet]
  );

  // Keys earned specifically on THIS floor (from Scene NPCs & Defuser — 3 unlocks the Floor Boss)
  const floorKeysEarned = useMemo(
    () =>
      floor.actors.filter(
        (a) => (a.role === 'scene' || a.role === 'defuser') && clearedSet.has(a.id)
      ).length,
    [floor.actors, clearedSet]
  );

  const playerRef = useRef({ ...PLAYER_SPAWN, bobPhase: 0, pitch: 0 });
  const keyInputRef = useRef({ forward: 0, strafe: 0, turn: 0 });
  const joyInputRef = useRef({ forward: 0, strafe: 0 });
  const joyPointerIdRef = useRef<number | null>(null);
  const joyCenterRef = useRef({ x: 0, y: 0 });
  const lookPointerIdRef = useRef<number | null>(null);
  const lookLastRef = useRef({ x: 0, y: 0 });
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });
  const [pointerLocked, setPointerLocked] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [nearbyActor, setNearbyActor] = useState<DungeonActor | null>(null);

  // Overlays inside viewport (auto-open onboarding guide on first entry)
  const [overlayMode, setOverlayMode] = useState<
    'none' | 'actor' | 'floors' | 'vault' | 'radar' | 'help' | 'settings'
  >(() => (localStorage.getItem(ONBOARD_KEY) ? 'none' : 'help'));
  const [activeActor, setActiveActor] = useState<DungeonActor | null>(null);
  const [stage, setStage] = useState<'briefing' | 'playing' | 'won' | 'failed'>('briefing');
  const [sceneSpeed, setSceneSpeed] = useState<0.8 | 1.0>(0.8);

  // Mentor cards
  const [mentorCards, setMentorCards] = useState<RankCard[]>([]);
  const [mentorIdx, setMentorIdx] = useState(0);

  // Scene NPC quiz (3 hearts + combo)
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [selectedOptId, setSelectedOptId] = useState<string | null>(null);
  const [hearts, setHearts] = useState(3);
  const [combo, setCombo] = useState(0);

  // Spanglish Defuser (12s countdown)
  const [trapRounds, setTrapRounds] = useState<TrapRound[]>([]);
  const [trapIdx, setTrapIdx] = useState(0);
  const [trapTimer, setTrapTimer] = useState(12);
  const [trapPicked, setTrapPicked] = useState<string | null>(null);
  const [trapScore, setTrapScore] = useState(0);

  // Boss 3-Phase Battle (3 HP)
  const [bossHp, setBossHp] = useState(3);
  const [bossPhase, setBossPhase] = useState<1 | 2 | 3>(1);
  const [bossQuiz, setBossQuiz] = useState<QuizQuestion | null>(null);
  const [bossTrap, setBossTrap] = useState<TrapRound | null>(null);
  const [bossVoiceCards, setBossVoiceCards] = useState<RankCard[]>([]);
  const [bossFeedback, setBossFeedback] = useState<SpeakingFeedback | null>(null);
  const [bossError, setBossError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [audioPayload, setAudioPayload] = useState<{ base64: string; mimeType: string } | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);

  // Reward summary
  const [reward, setReward] = useState<{
    xp: number;
    gotKey: boolean;
    newlyMastered: number;
    rankCleared?: boolean;
  } | null>(null);

  const [vaultFilter, setVaultFilter] = useState<'pending' | 'mastered' | 'all'>('pending');
  const [speechStatus, setSpeechStatus] = useState<SpeechStatus>('idle');
  const [settings, setSettings] = useState<DungeonSettings>(() => loadDungeonSettings());
  const isTouchDevice = useMemo(
    () => typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0),
    []
  );

  useEffect(() => subscribeSpeechStatus(setSpeechStatus), []);

  function updateSettings(patch: Partial<DungeonSettings>) {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveDungeonSettings(next);
      if (patch.explanationSpeed !== undefined) {
        setActivePlaybackRate(patch.explanationSpeed);
      }
      return next;
    });
  }

  const EXPLANATION_SPEEDS = [0.85, 1.0, 1.15, 1.3, 1.5];

  function cycleExplanationSpeed() {
    const idx = EXPLANATION_SPEEDS.indexOf(settings.explanationSpeed);
    const next = EXPLANATION_SPEEDS[(idx + 1) % EXPLANATION_SPEEDS.length];
    updateSettings({ explanationSpeed: next });
  }

  // Unlocked floors: A1 is always unlocked; next floor unlocks after defeating previous Boss (or if already visited/mastered)
  const unlockedRanks = useMemo(() => {
    const set = new Set<RankId>(['A1', game.currentRank]);
    for (let i = 0; i < RANK_ORDER.length - 1; i++) {
      const r = RANK_ORDER[i];
      const nextR = RANK_ORDER[i + 1];
      if (clearedSet.has(`${r}-boss`) || game.masteredIds.some((id) => id.startsWith(`${nextR}-`))) {
        set.add(nextR);
      }
    }
    return set;
  }, [clearedSet, game.currentRank, game.masteredIds]);

  function toggleSpeakSpanish(text: string) {
    if (speechStatus !== 'idle') {
      stopSpeaking();
      return;
    }
    speakSpanish(text, undefined, settings.explanationSpeed, settings.voiceEngine === 'browser');
  }

  function renderSpeakIcon() {
    if (speechStatus === 'loading') return <Loader2 size={16} className="spin" color="#fbbf24" />;
    if (speechStatus === 'playing') return <VolumeX size={16} color="#f87171" />;
    return <Volume2 size={16} color="#34d399" />;
  }

  // Refs for 60 FPS loop
  const floorRef = useRef(floor);
  const clearedSetRef = useRef(clearedSet);
  const overlayRef = useRef(overlayMode);
  const settingsRef = useRef(settings);
  floorRef.current = floor;
  clearedSetRef.current = clearedSet;
  overlayRef.current = overlayMode;
  settingsRef.current = settings;

  // 60 FPS Raycaster + Z-Buffered Sprite Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastActorId: string | null = null;

    function syncCanvasResolution() {
      const canvas = canvasRef.current;
      const stageEl = stageRef.current;
      if (!canvas || !stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      const q = settingsRef.current.pixelQuality;
      const cap = q === 'low' ? 480 : q === 'medium' ? 720 : 960;
      const targetW = Math.min(cap, Math.max(320, Math.round(rect.width)));
      const targetH = Math.max(220, Math.round((targetW * rect.height) / Math.max(1, rect.width)));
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
      const k = keyInputRef.current;
      const j = joyInputRef.current;
      const cfg = settingsRef.current;

      if (overlayRef.current === 'none') {
        if (k.turn !== 0) {
          p.angle += k.turn * 2.25 * cfg.mouseSensitivity * dt;
        }
        const fwd = Math.max(-1, Math.min(1, k.forward + j.forward));
        const str = Math.max(-1, Math.min(1, k.strafe + j.strafe));
        if (fwd !== 0 || str !== 0) {
          const speed = 3.4 * cfg.moveSpeed * dt;
          const cosA = Math.cos(p.angle);
          const sinA = Math.sin(p.angle);
          const dx = (cosA * fwd - sinA * str) * speed;
          const dy = (sinA * fwd + cosA * str) * speed;
          const margin = 0.24;
          const nx = p.x + dx;
          const ny = p.y + dy;
          const checkX = nx + (dx >= 0 ? margin : -margin);
          const checkY = ny + (dy >= 0 ? margin : -margin);
          if ((DUNGEON_GRID[Math.floor(p.y)]?.[Math.floor(checkX)] ?? 1) === 0) p.x = nx;
          if ((DUNGEON_GRID[Math.floor(checkY)]?.[Math.floor(p.x)] ?? 1) === 0) p.y = ny;
          p.bobPhase += dt * 11 * Math.min(1, Math.hypot(fwd, str));
        } else {
          p.bobPhase = 0;
        }
      }

      const nearest = findNearestActor(p.x, p.y, p.angle, floorRef.current.actors);
      const nearId = nearest?.id ?? null;
      if (nearId !== lastActorId) {
        lastActorId = nearId;
        setNearbyActor(nearest);
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        renderDungeonFrame(
          ctx,
          canvas.width,
          canvas.height,
          p.x,
          p.y,
          p.angle,
          cfg.headBob ? Math.sin(p.bobPhase) * 3.0 : 0,
          p.pitch,
          floorRef.current,
          clearedSetRef.current,
          now,
          cfg.showMinimap
        );
      }
      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncCanvasResolution);
    };
  }, [settings.pixelQuality]);

  // PC Pointer Lock + Mouse Look
  useEffect(() => {
    function onPointerLockChange() {
      setPointerLocked(document.pointerLockElement === canvasRef.current);
    }
    function onMouseMove(e: MouseEvent) {
      if (document.pointerLockElement !== canvasRef.current || overlayRef.current !== 'none') return;
      const cfg = settingsRef.current;
      const ySign = cfg.invertY ? 1 : -1;
      playerRef.current.angle += e.movementX * 0.0028 * cfg.mouseSensitivity;
      playerRef.current.pitch = Math.max(
        -55,
        Math.min(55, playerRef.current.pitch + e.movementY * 0.25 * cfg.mouseSensitivity * ySign)
      );
    }
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('mousemove', onMouseMove);
    return () => {
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('mousemove', onMouseMove);
      if (document.pointerLockElement === canvasRef.current) {
        document.exitPointerLock?.();
      }
    };
  }, []);

  // Desktop keyboard hold controls: Q/W/E/A/S/D + Arrows + F/Space/Enter to interact
  useEffect(() => {
    const held = new Set<string>();
    function syncKeys() {
      const f =
        (held.has('ArrowUp') || held.has('KeyW') ? 1 : 0) -
        (held.has('ArrowDown') || held.has('KeyS') ? 1 : 0);
      const s = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
      const t =
        (held.has('KeyE') || held.has('ArrowRight') ? 1 : 0) -
        (held.has('KeyQ') || held.has('ArrowLeft') ? 1 : 0);
      keyInputRef.current = { forward: f, strafe: s, turn: t };
    }
    function onKeyDown(e: KeyboardEvent) {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'Escape' && overlayRef.current !== 'none') {
        closeOverlay();
        return;
      }
      if (overlayRef.current !== 'none') return;
      if (
        [
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'KeyW',
          'KeyA',
          'KeyS',
          'KeyD',
          'KeyQ',
          'KeyE',
        ].includes(e.code)
      ) {
        e.preventDefault();
        held.add(e.code);
        syncKeys();
      } else if ((e.code === 'KeyF' || e.code === 'Space' || e.code === 'Enter') && nearbyActor) {
        e.preventDefault();
        openActor(nearbyActor);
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
  }, [nearbyActor]);

  // 12-second live countdown for Spanglish Defuser & Boss Phase 2
  useEffect(() => {
    const isTimedDefuser =
      overlayMode === 'actor' &&
      stage === 'playing' &&
      ((activeActor?.role === 'defuser' && !trapPicked) ||
        (activeActor?.role === 'boss' && bossPhase === 2 && !trapPicked));

    if (!isTimedDefuser) return;
    if (trapTimer <= 0) {
      setTrapPicked('__TIMEOUT__');
      return;
    }
    const id = window.setTimeout(() => setTrapTimer((t) => t - 1), 1000);
    return () => window.clearTimeout(id);
  }, [overlayMode, stage, activeActor?.role, bossPhase, trapPicked, trapTimer]);

  // Left-hand Virtual Analog Joystick handlers (multi-touch safe)
  function handleJoyDown(e: React.PointerEvent<HTMLDivElement>) {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    joyPointerIdRef.current = e.pointerId;
    joyCenterRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    updateJoystick(e.clientX, e.clientY);
  }

  function handleJoyMove(e: React.PointerEvent<HTMLDivElement>) {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    updateJoystick(e.clientX, e.clientY);
  }

  function handleJoyUp(e: React.PointerEvent<HTMLDivElement>) {
    if (joyPointerIdRef.current !== e.pointerId) return;
    e.stopPropagation();
    joyPointerIdRef.current = null;
    joyInputRef.current = { forward: 0, strafe: 0 };
    setJoyKnob({ x: 0, y: 0 });
  }

  function updateJoystick(clientX: number, clientY: number) {
    const maxR = 40;
    const dx = clientX - joyCenterRef.current.x;
    const dy = clientY - joyCenterRef.current.y;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const ang = Math.atan2(dy, dx);
    const kx = Math.cos(ang) * clamped;
    const ky = Math.sin(ang) * clamped;
    setJoyKnob({ x: kx, y: ky });
    joyInputRef.current = {
      forward: -ky / maxR,
      strafe: kx / maxR,
    };
  }

  // Right-hand Touch Camera Look + PC Mouse Drag/PointerLock on Canvas
  function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (overlayRef.current !== 'none') return;
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement !== canvasRef.current) {
        canvasRef.current?.requestPointerLock?.();
      }
    }
    lookPointerIdRef.current = e.pointerId;
    lookLastRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handleCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (overlayRef.current !== 'none') return;
    if (lookPointerIdRef.current !== e.pointerId) return;
    if (document.pointerLockElement === canvasRef.current) return;
    const dx = e.clientX - lookLastRef.current.x;
    const dy = e.clientY - lookLastRef.current.y;
    lookLastRef.current = { x: e.clientX, y: e.clientY };
    const cfg = settingsRef.current;
    const sens =
      e.pointerType === 'touch'
        ? 0.0068 * cfg.touchSensitivity
        : 0.0045 * cfg.mouseSensitivity;
    const ySign = cfg.invertY ? 1 : -1;
    playerRef.current.angle += dx * sens;
    playerRef.current.pitch = Math.max(-55, Math.min(55, playerRef.current.pitch + dy * 0.25 * ySign));
  }

  function handleCanvasPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (lookPointerIdRef.current === e.pointerId) {
      lookPointerIdRef.current = null;
    }
  }

  function releaseInputs() {
    keyInputRef.current = { forward: 0, strafe: 0, turn: 0 };
    joyInputRef.current = { forward: 0, strafe: 0 };
    joyPointerIdRef.current = null;
    lookPointerIdRef.current = null;
    setJoyKnob({ x: 0, y: 0 });
    if (document.pointerLockElement === canvasRef.current) {
      document.exitPointerLock?.();
    }
  }

  function closeOverlay() {
    stopSpeaking();
    releaseInputs();
    if (overlayMode === 'help') {
      localStorage.setItem(ONBOARD_KEY, '1');
    }
    setOverlayMode('none');
    setActiveActor(null);
    setStage('briefing');
  }

  function getActorPreviewCards(actor: DungeonActor, count = 4): RankCard[] {
    const slice = rankDeck.slice(actor.deckStart, actor.deckEnd);
    const ordered = [
      ...slice.filter((c) => !masteredSet.has(c.id)),
      ...slice.filter((c) => masteredSet.has(c.id)),
    ];
    return ordered.slice(0, count);
  }

  function openActor(actor: DungeonActor) {
    stopSpeaking();
    releaseInputs();
    setActiveActor(actor);
    setOverlayMode('actor');
    setStage('briefing');
    setReward(null);
    setBossError(null);
    setBossFeedback(null);
    setAudioPayload(null);
    setSelectedOptId(null);
    setTrapPicked(null);
    setMentorCards(getActorPreviewCards(actor, 4));
  }

  function finishActorVictory(earnedCards: RankCard[], baseXp: number, grantKey: boolean) {
    if (!activeActor) return;
    const nextMastered = new Set(game.masteredIds);
    let newlyMastered = 0;
    for (const c of earnedCards) {
      if (!nextMastered.has(c.id)) {
        nextMastered.add(c.id);
        newlyMastered += 1;
      }
    }
    const alreadyCleared = game.clearedRooms.includes(activeActor.id);
    const nextCleared = alreadyCleared ? game.clearedRooms : [...game.clearedRooms, activeActor.id];
    const gotKey = grantKey && !alreadyCleared;

    onUpdateGame({
      ...game,
      xp: game.xp + baseXp,
      keys: game.keys + (gotKey ? 1 : 0),
      masteredIds: [...nextMastered],
      clearedRooms: nextCleared,
      missionsCompleted: game.missionsCompleted + 1,
    });
    setReward({
      xp: baseXp,
      gotKey,
      newlyMastered,
      rankCleared: activeActor.role === 'boss',
    });
    setStage('won');
  }

  function startActorChallenge() {
    if (!activeActor) return;
    setStage('playing');

    if (activeActor.role === 'mentor') {
      const cards = getActorPreviewCards(activeActor, 4);
      setMentorCards(cards);
      setMentorIdx(0);
      if (cards[0]) speakEnglish(cards[0].exampleEn, 0.85);
      return;
    }

    if (activeActor.role === 'scene') {
      const chosen = shuffle(getActorPreviewCards(activeActor, 4)).slice(0, 3);
      const questions: QuizQuestion[] = chosen.map((card) => ({
        card,
        options: shuffle([card, ...shuffle(rankDeck.filter((c) => c.id !== card.id)).slice(0, 2)]),
      }));
      setQuiz(questions);
      setQIndex(0);
      setHearts(3);
      setCombo(0);
      setSelectedOptId(null);
      if (questions[0]?.card) speakEnglish(questions[0].card.exampleEn, sceneSpeed);
      return;
    }

    if (activeActor.role === 'defuser') {
      const rounds: TrapRound[] = shuffle(floor.traps).map((trap) => ({
        trap,
        options: shuffle([trap.correctNatural, trap.wrongLiteral, trap.distractor]),
      }));
      setTrapRounds(rounds);
      setTrapIdx(0);
      setTrapScore(0);
      setTrapPicked(null);
      setTrapTimer(12);
      return;
    }

    if (activeActor.role === 'boss') {
      const bossPool = getActorPreviewCards(activeActor, 4);
      const qCard = bossPool[0] || rankDeck[0];
      setBossHp(3);
      setBossPhase(1);
      setSelectedOptId(null);
      setTrapPicked(null);
      setBossVoiceCards(bossPool);
      if (qCard) {
        setBossQuiz({
          card: qCard,
          options: shuffle([qCard, ...shuffle(rankDeck.filter((c) => c.id !== qCard.id)).slice(0, 2)]),
        });
        speakEnglish(qCard.exampleEn, 1.0);
      }
      const t = shuffle(floor.traps)[0];
      if (t) {
        setBossTrap({
          trap: t,
          options: shuffle([t.correctNatural, t.wrongLiteral, t.distractor]),
        });
      }
    }
  }

  // Scene NPC answer
  function pickSceneOption(opt: RankCard) {
    if (selectedOptId || !quiz[qIndex]) return;
    setSelectedOptId(opt.id);
    if (opt.id === quiz[qIndex].card.id) {
      setCombo((c) => c + 1);
    } else {
      setCombo(0);
      setHearts((h) => Math.max(0, h - 1));
    }
  }

  function advanceScene() {
    if (hearts <= 0) {
      setStage('failed');
      return;
    }
    const nextIdx = qIndex + 1;
    if (nextIdx >= quiz.length) {
      const baseXp = sceneSpeed === 1.0 ? 35 : 25;
      const bonus = combo >= 2 ? 15 : 0;
      finishActorVictory(
        quiz.map((q) => q.card),
        baseXp + bonus,
        true
      );
      return;
    }
    setQIndex(nextIdx);
    setSelectedOptId(null);
    if (quiz[nextIdx]?.card) speakEnglish(quiz[nextIdx].card.exampleEn, sceneSpeed);
  }

  // Defuser answer
  function pickTrapOption(choice: string) {
    if (trapPicked) return;
    setTrapPicked(choice);
    const cur = trapRounds[trapIdx];
    if (cur && choice === cur.trap.correctNatural) {
      setTrapScore((s) => s + 1);
    }
  }

  function advanceDefuser() {
    const nextIdx = trapIdx + 1;
    if (nextIdx >= trapRounds.length) {
      if (trapScore >= 3) {
        finishActorVictory(getActorPreviewCards(activeActor!, 4), 45, true);
      } else {
        setStage('failed');
      }
      return;
    }
    setTrapIdx(nextIdx);
    setTrapPicked(null);
    setTrapTimer(12);
  }

  // Boss Phase 1 & 2 handlers
  function pickBossPhase1(opt: RankCard) {
    if (selectedOptId || !bossQuiz) return;
    setSelectedOptId(opt.id);
    if (opt.id === bossQuiz.card.id) {
      setBossHp(2);
    }
  }

  function goToBossPhase2() {
    if (selectedOptId !== bossQuiz?.card.id) {
      setStage('failed');
      return;
    }
    setBossPhase(2);
    setTrapPicked(null);
    setTrapTimer(12);
  }

  function pickBossPhase2(choice: string) {
    if (trapPicked || !bossTrap) return;
    setTrapPicked(choice);
    if (choice === bossTrap.trap.correctNatural) {
      setBossHp(1);
    }
  }

  function goToBossPhase3() {
    if (trapPicked !== bossTrap?.trap.correctNatural) {
      setStage('failed');
      return;
    }
    setBossPhase(3);
    speakEnglish(
      `Final challenge! Tell me in your own words using two blocks from ${game.currentRank}.`,
      0.95
    );
  }

  async function toggleBossRecord() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    setBossError(null);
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

  async function evaluateBossFinalStrike() {
    if (!activeActor || !audioPayload) return;
    if (!pin.trim()) {
      setBossError('Conecta tu PIN arriba o usa "Completar en voz alta sin QA".');
      return;
    }
    setEvaluating(true);
    setBossError(null);
    try {
      const res = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: pin.trim(),
          audioBase64: audioPayload.base64,
          mimeType: audioPayload.mimeType,
          promptEn: `Boss Battle with ${activeActor.name} on Floor ${game.currentRank}: speak naturally using two floor blocks.`,
          grammarTargetEs: 'Sujetos obligatorios y pasado consistente sin traducir',
          requiredChunks: bossVoiceCards.slice(0, 3).map((c) => c.text),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Error evaluando voz');
      setBossFeedback(data as SpeakingFeedback);
      setBossHp(0);
      finishActorVictory(bossVoiceCards, 100, false);
    } catch (err: any) {
      setBossError(err?.message || 'No se pudo evaluar el audio');
    } finally {
      setEvaluating(false);
    }
  }

  function switchRank(rank: RankId) {
    playerRef.current = { ...PLAYER_SPAWN, bobPhase: 0, pitch: 0 };
    onUpdateGame({ ...game, currentRank: rank });
    setOverlayMode('none');
  }

  function toggleManualMastered(cardId: string) {
    const next = new Set(game.masteredIds);
    if (next.has(cardId)) next.delete(cardId);
    else next.add(cardId);
    onUpdateGame({ ...game, masteredIds: [...next] });
  }

  const nextRankId = RANK_ORDER[RANK_ORDER.indexOf(game.currentRank) + 1] ?? null;

  const filteredVault = useMemo(() => {
    if (vaultFilter === 'mastered') return rankDeck.filter((c) => masteredSet.has(c.id));
    if (vaultFilter === 'pending') return rankDeck.filter((c) => !masteredSet.has(c.id));
    return rankDeck;
  }, [rankDeck, vaultFilter, masteredSet]);

  return (
    <div className="dungeon-fullscreen">
      {/* Compact Top HUD (~10% screen) */}
      <header className="dungeon-topbar">
        <button type="button" className="hud-pill" onClick={onExitToDaily}>
          <LogOut size={14} />
          <span>Rutina</span>
        </button>

        <button
          type="button"
          className="hud-pill hud-pill-accent"
          onClick={() => setOverlayMode((m) => (m === 'floors' ? 'none' : 'floors'))}
        >
          <Layers size={14} />
          <span>
            {game.currentRank} · {masteredInRank}/100
          </span>
        </button>

        <div className="hud-right">
          <span className="hud-stat" title="XP total">
            <Award size={14} color="#34d399" /> {game.xp}
          </span>
          <span className="hud-stat" title="Llaves del piso actual (3 abren al Jefe)">
            <Key size={14} color="#fbbf24" /> {Math.min(3, floorKeysEarned)}/3
          </span>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Guía y cómo jugar"
            onClick={() => {
              releaseInputs();
              setOverlayMode((m) => (m === 'help' ? 'none' : 'help'));
            }}
          >
            <HelpCircle size={16} color="#fbbf24" />
          </button>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Radar de actores"
            onClick={() => {
              releaseInputs();
              setOverlayMode((m) => (m === 'radar' ? 'none' : 'radar'));
            }}
          >
            <MapPin size={16} />
          </button>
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
            aria-label="Configuración del juego"
            title="Configuración"
            onClick={() => {
              releaseInputs();
              setOverlayMode((m) => (m === 'settings' ? 'none' : 'settings'));
            }}
          >
            <Settings size={16} />
          </button>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Sincronizar nube"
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

      {/* ~90% Live Pixelated DOOM Viewport with Z-Buffered Mythical Sprites */}
      <div ref={stageRef} className="dungeon-viewport">
        <canvas
          ref={canvasRef}
          className="doom-canvas"
          style={{ touchAction: 'none', cursor: pointerLocked ? 'none' : 'grab' }}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
        />

        {/* Top-Right Floor Objective Tag */}
        <div className="hud-floor-tag">
          <Compass size={13} color={floor.accentHex} />
          <span>
            {floor.rank} · {floorKeysEarned >= 3 ? '🐉 Jefe listo' : `🗝️ ${floorKeysEarned}/3 llaves`}
          </span>
        </div>

        {/* Bottom In-Game Controls (Virtual Joystick left + Touch/Mouse Look right) */}
        {overlayMode === 'none' && (
          <div className="hud-bottom-controls">
            {nearbyActor && (
              <button
                type="button"
                className="hud-action-cta"
                onClick={() => openActor(nearbyActor)}
              >
                <span>{ROLE_BADGE[nearbyActor.role].icon}</span>
                Hablar con {nearbyActor.name} [F]
              </button>
            )}

            <div className="hud-controls-row">
              {/* Left-hand Virtual Analog Joystick (configurable in Settings) */}
              {settings.showJoystick === 'always' ||
              (settings.showJoystick === 'auto' && isTouchDevice) ? (
                <div
                  className="joystick-base"
                  role="application"
                  aria-label="Joystick de movimiento"
                  onPointerDown={handleJoyDown}
                  onPointerMove={handleJoyMove}
                  onPointerUp={handleJoyUp}
                  onPointerCancel={handleJoyUp}
                >
                  <div className="joystick-ring" />
                  <div
                    className="joystick-knob"
                    style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
                  />
                </div>
              ) : (
                <div />
              )}

              <div className="hud-right-stack">
                <div className="hud-hint-pill">
                  <MousePointer2 size={12} />
                  <span>
                    {pointerLocked
                      ? 'Mouse libre (Esc libera) · WASD/QE'
                      : 'Desliza derecha: cámara · PC: clic + WASD/QE'}
                  </span>
                </div>
                <div className="btn-row">
                  <button
                    type="button"
                    className="hud-pill"
                    style={{ pointerEvents: 'auto', background: 'rgba(15,23,42,0.82)' }}
                    onClick={() => {
                      releaseInputs();
                      setOverlayMode('floors');
                    }}
                  >
                    <Layers size={15} color="#fbbf24" />
                    <span>Pisos ({unlockedRanks.size}/6)</span>
                  </button>
                  <button
                    type="button"
                    className="hud-pill"
                    style={{ pointerEvents: 'auto', background: 'rgba(15,23,42,0.82)' }}
                    onClick={() => {
                      releaseInputs();
                      setOverlayMode('radar');
                    }}
                  >
                    <MapPin size={15} color={floor.accentHex} />
                    <span>6 Criaturas</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: ACTOR ENCOUNTER (BRIEFING -> CHALLENGE -> REWARD) */}
        {overlayMode === 'actor' && activeActor && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <div>
                  <span className="badge" style={{ marginBottom: 4 }}>
                    {ROLE_BADGE[activeActor.role].icon} {ROLE_BADGE[activeActor.role].label}
                  </span>
                  <h3 style={{ margin: '4px 0 0' }}>{activeActor.name}</h3>
                  <p className="muted">{activeActor.roomName}</p>
                </div>
                <div className="btn-row">
                  {isSpeechSupported() && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Cambiar velocidad de explicación"
                        onClick={cycleExplanationSpeed}
                      >
                        {settings.explanationSpeed}x
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="Escuchar explicación"
                        title="Escuchar explicación"
                        onClick={() =>
                          toggleSpeakSpanish(
                            `Objetivo con ${activeActor.name}: ${activeActor.objectiveEs} Mini lección: ${activeActor.miniLessonEs} Cómo funciona esta prueba: ${ROLE_HOW_TO_PLAY[activeActor.role].join(' ')}`
                          )
                        }
                      >
                        {renderSpeakIcon()}
                      </button>
                    </>
                  )}
                  <button type="button" className="btn btn-sm" aria-label="Cerrar" onClick={closeOverlay}>
                    <X size={16} />
                  </button>
                </div>
              </div>

              {/* ACT 1: CLEAR BRIEFING + MINI-LESSON */}
              {stage === 'briefing' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="anti-translate-banner">
                    <strong>🎯 Objetivo:</strong> {activeActor.objectiveEs}
                  </div>

                  <div className="linking-item" style={{ gap: 6 }}>
                    <strong>💡 Mini-Lección (20 seg):</strong>
                    <span style={{ fontSize: '0.88rem', color: '#e2e8f0' }}>
                      {activeActor.miniLessonEs}
                    </span>
                  </div>

                  <div className="linking-item" style={{ gap: 4, borderLeft: '3px solid #fbbf24' }}>
                    <strong style={{ color: '#fde68a' }}>📋 Cómo funciona esta prueba:</strong>
                    {ROLE_HOW_TO_PLAY[activeActor.role].map((step, i) => (
                      <span key={i} className="muted" style={{ color: '#cbd5e1', fontSize: '0.83rem' }}>
                        {step}
                      </span>
                    ))}
                  </div>

                  {activeActor.role !== 'defuser' && mentorCards.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <span className="section-label">Bloques que vas a usar aquí (tócalos para oír):</span>
                      <div className="rescue-chips">
                        {mentorCards.slice(0, 4).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="rescue-chip"
                            onClick={() => speakEnglish(c.exampleEn, 0.85)}
                          >
                            🔊 {c.text}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {activeActor.role === 'scene' && (
                    <div className="btn-row">
                      <span className="muted">Dificultad de audio:</span>
                      <button
                        type="button"
                        className={`btn btn-sm ${sceneSpeed === 0.8 ? 'btn-primary' : ''}`}
                        onClick={() => setSceneSpeed(0.8)}
                      >
                        Fácil (0.8x · +25 XP)
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${sceneSpeed === 1.0 ? 'btn-primary' : ''}`}
                        onClick={() => setSceneSpeed(1.0)}
                      >
                        Media (1.0x · +35 XP)
                      </button>
                    </div>
                  )}

                  {activeActor.role === 'boss' && floorKeysEarned < 3 ? (
                    <div className="rescue-box">
                      <strong style={{ color: '#fbbf24' }}>
                        <Lock size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                        Jefe bloqueado ({floorKeysEarned}/3 llaves del piso {game.currentRank})
                      </strong>
                      <span className="muted">
                        Vence al menos a 3 actores (Escenas o Cazador de Trampas) en este piso para
                        obtener las 3 llaves y desbloquear la batalla final.
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={startActorChallenge}
                    >
                      ¡Listo, empezar reto!
                    </button>
                  )}
                </div>
              )}

              {/* ACT 2A: MENTOR GUIDED WARM-UP */}
              {stage === 'playing' && activeActor.role === 'mentor' && mentorCards[mentorIdx] && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="hero-top">
                    <span className="badge">
                      Bloque {mentorIdx + 1}/{mentorCards.length} · Sin penalización
                    </span>
                    <span className="muted">Escucha y repite en voz alta</span>
                  </div>
                  <div className="linking-item" style={{ gap: 8 }}>
                    <strong style={{ fontSize: '1.1rem', color: '#34d399' }}>
                      {mentorCards[mentorIdx].text}
                    </strong>
                    <span>{mentorCards[mentorIdx].meaningEs}</span>
                    <span style={{ fontStyle: 'italic', color: '#cbd5e1' }}>
                      “{mentorCards[mentorIdx].exampleEn}”
                    </span>
                  </div>
                  <div className="btn-row">
                    {isSpeechSupported() && (
                      <>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => speakEnglish(mentorCards[mentorIdx].exampleEn, 0.8)}
                        >
                          <Volume2 size={15} /> Oír 0.8x
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => speakEnglish(mentorCards[mentorIdx].exampleEn, 1.0)}
                        >
                          <Volume2 size={15} /> Oír 1.0x
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() =>
                            speakSpanish(
                              `${mentorCards[mentorIdx].text} significa: ${mentorCards[mentorIdx].meaningEs}`
                            )
                          }
                        >
                          <Volume2 size={15} color="#34d399" /> Explicación ES
                        </button>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      if (mentorIdx + 1 >= mentorCards.length) {
                        finishActorVictory(mentorCards, 20, false);
                      } else {
                        const nxt = mentorIdx + 1;
                        setMentorIdx(nxt);
                        speakEnglish(mentorCards[nxt].exampleEn, 0.85);
                      }
                    }}
                  >
                    {mentorIdx + 1 >= mentorCards.length
                      ? 'Terminar calentamiento (+20 XP)'
                      : 'Ya lo repetí · Siguiente →'}
                  </button>
                </div>
              )}

              {/* ACT 2B: SCENE NPC (3 HEARTS + COMBO x2) */}
              {stage === 'playing' && activeActor.role === 'scene' && quiz[qIndex] && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="hero-top">
                    <div className="hearts-row" aria-label={`${hearts} vidas`}>
                      {[0, 1, 2].map((i) => (
                        <Heart
                          key={i}
                          size={18}
                          fill={i < hearts ? '#f43f5e' : 'transparent'}
                          color={i < hearts ? '#f43f5e' : '#475569'}
                        />
                      ))}
                    </div>
                    <span className="badge">
                      Turno {qIndex + 1}/{quiz.length}
                    </span>
                    {combo >= 2 && (
                      <span className="badge badge-warn">
                        <Flame size={13} /> Combo x2
                      </span>
                    )}
                  </div>

                  {isSpeechSupported() && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => speakEnglish(quiz[qIndex].card.exampleEn, sceneSpeed)}
                    >
                      <Volume2 size={18} />
                      Escuchar a {activeActor.name} ({sceneSpeed}x)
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
                          onClick={() => pickSceneOption(opt)}
                        >
                          <strong>{sceneSpeed === 0.8 ? opt.meaningEs : opt.text}</strong>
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
                      <strong>
                        {selectedOptId === quiz[qIndex].card.id
                          ? '✅ ¡Exacto! Repítelo en voz alta:'
                          : '❌ Perdiste 1 vida. La frase real era:'}
                      </strong>
                      <span style={{ color: '#34d399' }}>“{quiz[qIndex].card.exampleEn}”</span>
                      <button type="button" className="btn btn-primary" onClick={advanceScene}>
                        {hearts <= 0
                          ? 'Ver resultado'
                          : qIndex + 1 >= quiz.length
                          ? 'Reclamar Llave 🗝️'
                          : 'Siguiente turno →'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* ACT 2C: SPANGLISH DEFUSER (12s COUNTDOWN) */}
              {stage === 'playing' && activeActor.role === 'defuser' && trapRounds[trapIdx] && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="hero-top">
                    <span className="badge badge-warn">
                      <Zap size={13} /> Trampa {trapIdx + 1}/{trapRounds.length}
                    </span>
                    <span className="hud-stat" style={{ color: trapTimer <= 4 ? '#f87171' : '#fbbf24' }}>
                      <Timer size={15} /> {trapTimer}s
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{
                        width: `${(trapTimer / 12) * 100}%`,
                        background: trapTimer <= 4 ? '#f87171' : '#fbbf24',
                      }}
                    />
                  </div>
                  <div className="rescue-box" style={{ borderColor: '#f87171' }}>
                    <span className="muted">Trampa literal detectada — elige la forma correcta:</span>
                    <strong style={{ color: '#fda4af', fontSize: '0.98rem' }}>
                      “{trapRounds[trapIdx].trap.wrongLiteral}”
                    </strong>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {trapRounds[trapIdx].options.map((opt) => {
                      const isCorrect = opt === trapRounds[trapIdx].trap.correctNatural;
                      const isPicked = trapPicked === opt;
                      let borderColor = 'var(--border)';
                      if (trapPicked) {
                        if (isCorrect) borderColor = '#34d399';
                        else if (isPicked) borderColor = '#f87171';
                      }
                      return (
                        <button
                          key={opt}
                          type="button"
                          className="difficulty-card"
                          style={{ borderColor }}
                          disabled={Boolean(trapPicked)}
                          onClick={() => pickTrapOption(opt)}
                        >
                          <strong>{opt}</strong>
                        </button>
                      );
                    })}
                  </div>

                  {trapPicked && (
                    <div className="linking-item" style={{ gap: 8 }}>
                      <strong>
                        {trapPicked === trapRounds[trapIdx].trap.correctNatural
                          ? '⚡ ¡Trampa desarmada!'
                          : trapPicked === '__TIMEOUT__'
                          ? '⏱️ Se acabó el tiempo.'
                          : '💥 Esa sigue siendo Spanglish.'}
                      </strong>
                      <span className="muted">{trapRounds[trapIdx].trap.whyEs}</span>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => speakSpanish(trapRounds[trapIdx].trap.whyEs)}
                        >
                          <Volume2 size={14} color="#34d399" /> Oír por qué
                        </button>
                        <button type="button" className="btn btn-primary" onClick={advanceDefuser}>
                          {trapIdx + 1 >= trapRounds.length ? 'Finalizar desarme' : 'Siguiente trampa →'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ACT 2D: 3-PHASE FLOOR BOSS WITH HP BAR */}
              {stage === 'playing' && activeActor.role === 'boss' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="hero-top">
                    <strong style={{ color: '#fda4af' }}>
                      <ShieldAlert size={15} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
                      HP del Jefe: {bossHp}/3
                    </strong>
                    <span className="badge badge-warn">Fase {bossPhase}/3</span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${(bossHp / 3) * 100}%`, background: '#f43f5e' }}
                    />
                  </div>

                  {bossPhase === 1 && bossQuiz && (
                    <>
                      <p className="muted">Fase 1 (Oído rápido): escucha al Jefe y elige el significado.</p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => speakEnglish(bossQuiz.card.exampleEn, 1.0)}
                      >
                        <Volume2 size={18} /> Escuchar ataque del Jefe
                      </button>
                      {bossQuiz.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className="difficulty-card"
                          style={{
                            borderColor: selectedOptId
                              ? opt.id === bossQuiz.card.id
                                ? '#34d399'
                                : selectedOptId === opt.id
                                ? '#f87171'
                                : 'var(--border)'
                              : 'var(--border)',
                          }}
                          disabled={Boolean(selectedOptId)}
                          onClick={() => pickBossPhase1(opt)}
                        >
                          <strong>{opt.meaningEs}</strong>
                        </button>
                      ))}
                      {selectedOptId && (
                        <button type="button" className="btn btn-primary" onClick={goToBossPhase2}>
                          {selectedOptId === bossQuiz.card.id
                            ? '💥 ¡Golpe! Ir a Fase 2 →'
                            : 'El Jefe te venció · Reintentar'}
                        </button>
                      )}
                    </>
                  )}

                  {bossPhase === 2 && bossTrap && (
                    <>
                      <div className="hero-top">
                        <span className="muted">Fase 2 (Desarma la trampa en 12s):</span>
                        <span className="hud-stat" style={{ color: '#fbbf24' }}>
                          <Timer size={14} /> {trapTimer}s
                        </span>
                      </div>
                      <strong style={{ color: '#fda4af' }}>“{bossTrap.trap.wrongLiteral}”</strong>
                      {bossTrap.options.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          className="difficulty-card"
                          style={{
                            borderColor: trapPicked
                              ? opt === bossTrap.trap.correctNatural
                                ? '#34d399'
                                : trapPicked === opt
                                ? '#f87171'
                                : 'var(--border)'
                              : 'var(--border)',
                          }}
                          disabled={Boolean(trapPicked)}
                          onClick={() => pickBossPhase2(opt)}
                        >
                          <strong>{opt}</strong>
                        </button>
                      ))}
                      {trapPicked && (
                        <div className="linking-item" style={{ gap: 8 }}>
                          <span className="muted">{bossTrap.trap.whyEs}</span>
                          <button type="button" className="btn btn-primary" onClick={goToBossPhase3}>
                            {trapPicked === bossTrap.trap.correctNatural
                              ? '💥 ¡Crítico! Ir a Fase Final (Voz) →'
                              : 'El Jefe te venció · Reintentar'}
                          </button>
                        </div>
                      )}
                    </>
                  )}

                  {bossPhase === 3 && (
                    <>
                      <div className="anti-translate-banner">
                        <strong>Fase Final (Golpe de Voz):</strong> Habla 15–30s con tu micrófono
                        usando al menos 2 de estos bloques:
                      </div>
                      <div className="rescue-chips">
                        {bossVoiceCards.slice(0, 3).map((c) => (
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
                          {recording ? 'Detener' : 'Grabar golpe final'}
                        </button>
                        {audioPayload && !recording && (
                          <button
                            type="button"
                            className="btn"
                            disabled={evaluating}
                            onClick={evaluateBossFinalStrike}
                          >
                            <Sparkles size={16} color="#34d399" />
                            {evaluating ? 'Evaluando...' : 'Evaluar con QA'}
                          </button>
                        )}
                      </div>
                      {!pin && (
                        <button
                          type="button"
                          className="link-subtle"
                          onClick={() => {
                            setBossHp(0);
                            finishActorVictory(bossVoiceCards, 80, false);
                          }}
                        >
                          Ya lo dije en voz alta (completar sin PIN QA)
                        </button>
                      )}
                      {bossError && <p style={{ margin: 0, color: '#f87171' }}>{bossError}</p>}
                    </>
                  )}
                </div>
              )}

              {/* ACT 3: VICTORY OR RETRY */}
              {stage === 'won' && reward && (
                <div className="feedback-card" style={{ borderColor: '#34d399' }}>
                  <h3 style={{ margin: 0, color: '#34d399' }}>
                    {reward.rankCleared ? '👑 ¡Jefe derrotado!' : '🏆 ¡Misión completada!'}
                  </h3>
                  <p style={{ margin: 0 }}>
                    Ganaste <strong>+{reward.xp} XP</strong>
                    {reward.gotKey ? ' + 1 Llave del piso 🗝️' : ''} y sumaste{' '}
                    <strong>+{reward.newlyMastered} bloques</strong> a {game.currentRank}.
                  </p>
                  {bossFeedback && (
                    <p style={{ margin: 0, fontSize: '0.86rem' }}>
                      <strong>Versión natural ({bossFeedback.levelEstimate}):</strong> “
                      {bossFeedback.naturalVersion}”
                    </p>
                  )}
                  <div className="btn-row">
                    <button type="button" className="btn btn-primary" onClick={closeOverlay}>
                      Seguir explorando
                    </button>
                    {reward.rankCleared && nextRankId && (
                      <button
                        type="button"
                        className="btn"
                        onClick={() => switchRank(nextRankId)}
                      >
                        Subir al Piso {nextRankId} →
                      </button>
                    )}
                  </div>
                </div>
              )}

              {stage === 'failed' && (
                <div className="feedback-card" style={{ borderColor: '#f87171' }}>
                  <h3 style={{ margin: 0, color: '#f87171' }}>Te derribaron esta vez</h3>
                  <p className="muted">
                    Repasa la mini-lección y vuelve a intentarlo; ya conoces el patrón.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setStage('briefing')}
                  >
                    Volver a la Mini-Lección
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: GAME & USABILITY SETTINGS */}
        {overlayMode === 'settings' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>⚙️ Configuración del Juego</h3>
                <button type="button" className="btn btn-sm" aria-label="Cerrar" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>

              <span className="section-label">Controles y Cámara</span>
              <div className="linking-item" style={{ gap: 10 }}>
                <label className="setting-row">
                  <div className="hero-top">
                    <span>Sensibilidad del Mouse (PC)</span>
                    <strong>{settings.mouseSensitivity.toFixed(1)}x</strong>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="2.5"
                    step="0.1"
                    className="range-slider"
                    value={settings.mouseSensitivity}
                    onChange={(e) => updateSettings({ mouseSensitivity: Number(e.target.value) })}
                  />
                </label>

                <label className="setting-row">
                  <div className="hero-top">
                    <span>Sensibilidad Táctil de Cámara (Celular)</span>
                    <strong>{settings.touchSensitivity.toFixed(1)}x</strong>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="2.5"
                    step="0.1"
                    className="range-slider"
                    value={settings.touchSensitivity}
                    onChange={(e) => updateSettings({ touchSensitivity: Number(e.target.value) })}
                  />
                </label>

                <label className="setting-row">
                  <div className="hero-top">
                    <span>Velocidad al caminar</span>
                    <strong>{settings.moveSpeed.toFixed(1)}x</strong>
                  </div>
                  <input
                    type="range"
                    min="0.6"
                    max="1.6"
                    step="0.1"
                    className="range-slider"
                    value={settings.moveSpeed}
                    onChange={(e) => updateSettings({ moveSpeed: Number(e.target.value) })}
                  />
                </label>

                <div className="hero-top">
                  <span>Invertir eje Y (mirar arriba/abajo)</span>
                  <button
                    type="button"
                    className={`btn btn-sm ${settings.invertY ? 'btn-primary' : ''}`}
                    onClick={() => updateSettings({ invertY: !settings.invertY })}
                  >
                    {settings.invertY ? 'Activado' : 'Normal'}
                  </button>
                </div>

                <div className="setting-row">
                  <span>Joystick táctil en pantalla</span>
                  <div className="btn-row">
                    {(['auto', 'always', 'hidden'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`btn btn-sm ${settings.showJoystick === m ? 'btn-primary' : ''}`}
                        onClick={() => updateSettings({ showJoystick: m })}
                      >
                        {m === 'auto' ? 'Auto (Móvil)' : m === 'always' ? 'Siempre' : 'Ocultar'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <span className="section-label">Audio y Explicaciones</span>
              <div className="linking-item" style={{ gap: 10 }}>
                <div className="setting-row">
                  <span>Velocidad de explicaciones en español</span>
                  <div className="btn-row">
                    {EXPLANATION_SPEEDS.map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        className={`btn btn-sm ${settings.explanationSpeed === spd ? 'btn-primary' : ''}`}
                        onClick={() => updateSettings({ explanationSpeed: spd })}
                      >
                        {spd}x
                      </button>
                    ))}
                  </div>
                </div>

                <div className="setting-row">
                  <span>Motor de voz para explicaciones</span>
                  <div className="btn-row">
                    <button
                      type="button"
                      className={`btn btn-sm ${settings.voiceEngine === 'ai' ? 'btn-primary' : ''}`}
                      onClick={() => updateSettings({ voiceEngine: 'ai' })}
                    >
                      IA Colombiana (Natural)
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${settings.voiceEngine === 'browser' ? 'btn-primary' : ''}`}
                      onClick={() => updateSettings({ voiceEngine: 'browser' })}
                    >
                      Navegador (0ms)
                    </button>
                  </div>
                </div>
              </div>

              <span className="section-label">Gráficos y Comodidad</span>
              <div className="linking-item" style={{ gap: 10 }}>
                <div className="setting-row">
                  <span>Calidad de píxeles (Resolución)</span>
                  <div className="btn-row">
                    {(['low', 'medium', 'high'] as const).map((q) => (
                      <button
                        key={q}
                        type="button"
                        className={`btn btn-sm ${settings.pixelQuality === q ? 'btn-primary' : ''}`}
                        onClick={() => updateSettings({ pixelQuality: q })}
                      >
                        {q === 'low' ? 'Fluida' : q === 'medium' ? 'Media' : 'Alta (960px)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="hero-top">
                  <span>Balanceo al caminar (Head-bob)</span>
                  <button
                    type="button"
                    className={`btn btn-sm ${settings.headBob ? 'btn-primary' : ''}`}
                    onClick={() => updateSettings({ headBob: !settings.headBob })}
                  >
                    {settings.headBob ? 'Activado' : 'Sin balanceo'}
                  </button>
                </div>

                <div className="hero-top">
                  <span>Mostrar Mini-Mapa</span>
                  <button
                    type="button"
                    className={`btn btn-sm ${settings.showMinimap ? 'btn-primary' : ''}`}
                    onClick={() => updateSettings({ showMinimap: !settings.showMinimap })}
                  >
                    {settings.showMinimap ? 'Visible' : 'Oculto'}
                  </button>
                </div>
              </div>

              <div className="btn-row" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => updateSettings(DEFAULT_DUNGEON_SETTINGS)}
                >
                  <RotateCcw size={14} /> Restaurar defaults
                </button>
                <button type="button" className="btn btn-primary" onClick={closeOverlay}>
                  Listo
                </button>
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: ONBOARDING & HELP GUIDE */}
        {overlayMode === 'help' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>🧭 Guía del Dungeon SpeakFlow</h3>
                <div className="btn-row">
                  {isSpeechSupported() && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm"
                        title="Cambiar velocidad de explicación"
                        onClick={cycleExplanationSpeed}
                      >
                        {settings.explanationSpeed}x
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="Escuchar guía"
                        title="Escuchar guía"
                        onClick={() =>
                          toggleSpeakSpanish(
                            'Bienvenido al Dungeon de SpeakFlow. Tu objetivo es recorrer cada piso, desde A1 hasta C2, para dominar los cien bloques más usados sin traducir. Empieza con el Búho Mentor. Luego vence a los guardianes de escena y al Fénix Trampa para conseguir tres llaves y retar al Dragón Jefe. Toca el ícono de parlante al lado de la equis en cualquier ventana para escuchar la explicación.'
                          )
                        }
                      >
                        {renderSpeakIcon()}
                      </button>
                    </>
                  )}
                  <button type="button" className="btn btn-sm" aria-label="Cerrar guía" onClick={closeOverlay}>
                    <X size={16} />
                  </button>
                </div>
              </div>

              <div className="anti-translate-banner">
                <strong>Tu objetivo:</strong> Recorre cada piso (<strong>A1 → C2</strong>) para
                dominar los <strong>100 bloques más usados</strong> de ese nivel sin traducir en tu
                cabeza. Consigue <strong>3 llaves 🗝️</strong> en el piso para retar al{' '}
                <strong>🐉 Dragón Jefe</strong> y ascender al siguiente rango.
              </div>

              <div className="linking-item" style={{ gap: 6 }}>
                <strong>Qué hace cada criatura en el piso:</strong>
                <span className="muted" style={{ color: '#e2e8f0' }}>
                  • <strong>🦉 Búho Mentor (Entrada):</strong> empieza aquí. Te enseña 4 bloques sin
                  vidas ni presión (+20 XP).
                </span>
                <span className="muted" style={{ color: '#e2e8f0' }}>
                  • <strong>🦊🐺🗿 Guardianes de Escena:</strong> te hablan sin texto. Supera 3
                  turnos con ❤️❤️❤️ vidas para ganar <strong>+1 Llave 🗝️</strong>.
                </span>
                <span className="muted" style={{ color: '#e2e8f0' }}>
                  • <strong>🔥 Fénix Trampa:</strong> desarma 4 traducciones literales del español
                  en 12 segundos para ganar <strong>+1 Llave 🗝️</strong>.
                </span>
                <span className="muted" style={{ color: '#e2e8f0' }}>
                  • <strong>🐉 Dragón Jefe (Salón Norte):</strong> se abre con 3 llaves. Batalla de
                  3 fases (oído + trampa + voz QA) para conquistar el piso (+100 XP).
                </span>
              </div>

              <div className="linking-item" style={{ gap: 4 }}>
                <strong>Cómo moverte:</strong>
                <span className="muted">
                  • <strong>PC:</strong> haz clic en el pasillo para mirar con el{' '}
                  <strong>Mouse</strong> (`Esc` libera) + <strong>W/S/A/D</strong> para caminar y{' '}
                  <strong>Q/E</strong> para girar. Pulsa <strong>F</strong> o{' '}
                  <strong>Espacio</strong> al acercarte a una criatura.
                </span>
                <span className="muted">
                  • <strong>Celular:</strong> usa el <strong>Joystick izquierdo</strong> para
                  caminar y <strong>desliza con tu mano derecha</strong> para girar la cámara.
                </span>
              </div>

              <p className="muted" style={{ fontSize: '0.78rem' }}>
                Tip: en cualquier ventana verás el icono de <strong>parlante 🔊 al lado de la X</strong>{' '}
                para escuchar la explicación en voz natural. Vuelve a esta guía tocando <strong>?</strong>{' '}
                o muévete entre pisos desbloqueados con el botón <strong>Pisos</strong>.
              </p>

              <button type="button" className="btn btn-primary" onClick={closeOverlay}>
                ¡Entendido, empezar a explorar!
              </button>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: 6-ACTOR RADAR & TELEPORT */}
        {overlayMode === 'radar' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>Actores en {floor.title}</h3>
                <button type="button" className="btn btn-sm" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>
              <p className="muted">
                Camina hasta ellos en el mapa o tócalos aquí para ir directo a su mini-lección:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {floor.actors.map((a) => {
                  const done = clearedSet.has(a.id);
                  const bossLocked = a.role === 'boss' && floorKeysEarned < 3;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      className="difficulty-card"
                      style={{ borderColor: done ? '#34d399' : a.spriteColor }}
                      onClick={() => openActor(a)}
                    >
                      <div className="hero-top">
                        <strong>
                          {ROLE_BADGE[a.role].icon} {a.name}
                        </strong>
                        <span className="badge">
                          {done ? (
                            <CheckCircle2 size={13} color="#34d399" />
                          ) : bossLocked ? (
                            `🔒 ${floorKeysEarned}/3 llaves`
                          ) : (
                            '! Pendiente'
                          )}
                        </span>
                      </div>
                      <span className="muted">
                        {a.roomName} · {a.objectiveEs}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: FLOOR / RANK ELEVATOR */}
        {overlayMode === 'floors' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>Ascensor de Pisos ({unlockedRanks.size}/6)</h3>
                <button type="button" className="btn btn-sm" aria-label="Cerrar" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>
              <p className="muted">
                Muévete libremente entre tus pisos desbloqueados. Vence al Dragón Jefe para abrir el siguiente:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {RANK_ORDER.map((r, idx) => {
                  const fl = FLOORS[r];
                  const count = (decks?.[r] ?? []).filter((c) => masteredSet.has(c.id)).length;
                  const unlocked = unlockedRanks.has(r);
                  const prevRank = idx > 0 ? RANK_ORDER[idx - 1] : null;
                  return (
                    <button
                      key={r}
                      type="button"
                      className="difficulty-card"
                      disabled={!unlocked}
                      style={{
                        opacity: unlocked ? 1 : 0.52,
                        cursor: unlocked ? 'pointer' : 'not-allowed',
                        borderColor: game.currentRank === r ? fl.accentHex : 'var(--border)',
                      }}
                      onClick={() => unlocked && switchRank(r)}
                    >
                      <div className="hero-top">
                        <strong>
                          {!unlocked && <Lock size={14} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />}
                          {fl.title}
                        </strong>
                        <span className="badge" style={{ color: unlocked ? fl.accentHex : '#94a3b8' }}>
                          {unlocked ? `${count}/100` : 'Bloqueado'}
                        </span>
                      </div>
                      <span className="muted">
                        {unlocked
                          ? game.currentRank === r
                            ? 'Estás aquí · ' + fl.subtitle
                            : fl.subtitle
                          : `Derrota al Dragón Jefe de ${prevRank} para desbloquear este piso`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: 100-BLOCK VAULT */}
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
