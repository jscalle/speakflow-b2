import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Backpack,
  BookOpen,
  CheckCircle2,
  Cloud,
  CloudOff,
  Compass,
  Flame,
  FlaskConical,
  Heart,
  HelpCircle,
  Key,
  Layers,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  Mic,
  RotateCcw,
  ScrollText,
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
  HERO_SPAWN,
  RANK_ORDER,
  REGIONS,
  isTileWalkable,
  type AlchemyRecipe,
  type DungeonActor,
  type HiddenOrb,
  type SpanglishTrap,
} from '../data/worldMaps';
import {
  findNearestInteractable,
  renderTopDownWorld,
  type NearbyTarget,
} from '../lib/topdownRenderer';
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
  scene: { icon: '🦊', label: 'Guardián · ❤️❤️❤️ + Llave' },
  defuser: { icon: '🔥', label: 'Fénix Trampa · Reloj 12s + Llave' },
  boss: { icon: '🐉', label: 'Dragón Jefe · 3 Fases' },
};

const ROLE_HOW_TO_PLAY: Record<DungeonActor['role'], string[]> = {
  mentor: [
    '1. Toca "Oír 0.8x" y luego "1.0x" para escuchar cómo suenan los 4 bloques reales.',
    '2. Repítelos en voz alta imitando el ritmo (sin traducir palabra por palabra).',
    '3. Sin vidas ni presión: ganas +20 XP y desbloqueas tus primeros ingredientes de Alquimia.',
  ],
  scene: [
    '1. Elige dificultad (0.8x Fácil o 1.0x Media) y escucha la frase SIN leer texto.',
    '2. Elige el significado o bloque natural entre 3 opciones (tienes 3 vidas ❤️❤️❤️).',
    '3. Encadena aciertos para Combo x2 XP; al ganar recibes +1 Llave de la región 🗝️.',
  ],
  defuser: [
    '1. Verás una frase con un error típico de traducción literal del español.',
    '2. Tienes 12 segundos por trampa para elegir la versión natural en inglés.',
    '3. Desarma al menos 3 de 4 trampas para ganar +45 XP y +1 Llave de la región 🗝️.',
  ],
  boss: [
    '1. Fase 1 (Oído rápido): escucha al Dragón sin texto y elige qué quiso decir.',
    '2. Fase 2 (Trampa 12s): desarma una trampa de Spanglish antes de que acabe el reloj.',
    '3. Fase 3 (Golpe de Voz): habla con tu micrófono usando 2 bloques de la región (+100 XP y siguiente mundo).',
  ],
};

const ONBOARD_KEY = 'speakflow_world_onboarded_v2';
const EXPLANATION_SPEEDS = [0.85, 1.0, 1.15, 1.3, 1.5];

export default function DungeonExplorer({
  game,
  decks,
  pin,
  syncStatus,
  onUpdateGame,
  onExitToDaily,
  onOpenSync,
}: Props) {
  const region = REGIONS[game.currentRank];
  const rankDeck = decks?.[game.currentRank] ?? [];
  const masteredSet = useMemo(() => new Set(game.masteredIds), [game.masteredIds]);
  const clearedSet = useMemo(() => new Set(game.clearedRooms), [game.clearedRooms]);
  const inventorySet = useMemo(() => new Set(game.inventory || []), [game.inventory]);
  const collectedSet = useMemo(() => new Set(game.collectedSpots || []), [game.collectedSpots]);
  const brewedSet = useMemo(() => new Set(game.brewedRecipes || []), [game.brewedRecipes]);

  const masteredInRank = useMemo(
    () => rankDeck.filter((c) => masteredSet.has(c.id)).length,
    [rankDeck, masteredSet]
  );

  const brewedInRegion = useMemo(
    () => region.recipes.filter((r) => brewedSet.has(r.id)).length,
    [region.recipes, brewedSet]
  );

  // Keys earned on THIS region: from Scene NPCs, Defuser, OR brewing 2 Alchemy potions!
  const regionKeysEarned = useMemo(() => {
    const actorKeys = region.actors.filter(
      (a) => (a.role === 'scene' || a.role === 'defuser') && clearedSet.has(a.id)
    ).length;
    const alchemyKey = brewedInRegion >= 2 ? 1 : 0;
    return actorKeys + alchemyKey;
  }, [region.actors, clearedSet, brewedInRegion]);

  // Dynamic Story Quest Tracker
  const storyObjective = useMemo(() => {
    const mentorDone = clearedSet.has(`${region.rank}-mentor`);
    const hasQuestItem = inventorySet.has(region.questItemId);
    const deliveryDone = clearedSet.has(region.deliveryActorId);
    const bossDone = clearedSet.has(`${region.rank}-boss`);
    if (bossDone) return `🏆 ${region.regionName} conquistada · Sube de región`;
    if (!mentorDone) return `📜 Paso 1: Habla con ${region.actors[0].name} en la Plaza`;
    if (!hasQuestItem && !deliveryDone)
      return `📜 Paso 2: Busca "${region.questItemName}" (orbe dorado al sureste)`;
    if (hasQuestItem && !deliveryDone)
      return `📜 Paso 2: Lleva "${region.questItemName}" a ${region.actors[1].name} (oeste)`;
    if (brewedInRegion < 2)
      return `⚗️ Paso 3: Recoge orbes y forja ${brewedInRegion}/2 pociones en el Caldero`;
    if (regionKeysEarned < 3)
      return `🗝️ Paso 4: Reúne ${regionKeysEarned}/3 llaves con los guardianes`;
    return `🐉 ¡Puente abierto! Cruza al norte y reta a ${region.actors[5].name}`;
  }, [region, clearedSet, inventorySet, brewedInRegion, regionKeysEarned]);

  // Hero 2D position & movement refs
  const heroRef = useRef({ x: HERO_SPAWN.x, y: HERO_SPAWN.y, walking: false });
  const keyInputRef = useRef({ dx: 0, dy: 0 });
  const joyInputRef = useRef({ dx: 0, dy: 0 });
  const joyPointerIdRef = useRef<number | null>(null);
  const joyCenterRef = useRef({ x: 0, y: 0 });
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [nearby, setNearby] = useState<NearbyTarget | null>(null);

  // Overlays inside viewport
  const [overlayMode, setOverlayMode] = useState<
    'none' | 'actor' | 'cauldron' | 'bag' | 'floors' | 'vault' | 'radar' | 'help' | 'settings'
  >(() => (localStorage.getItem(ONBOARD_KEY) ? 'none' : 'help'));

  // Bottom Pokémon-style RPG dialogue popup (for Signs & Found Orbs!)
  const [dialogueBox, setDialogueBox] = useState<{
    title: string;
    bodyEs: string;
    exampleEn?: string;
    badge?: string;
  } | null>(null);

  // Actor encounter states
  const [activeActor, setActiveActor] = useState<DungeonActor | null>(null);
  const [stage, setStage] = useState<'briefing' | 'playing' | 'won' | 'failed'>('briefing');
  const [sceneSpeed, setSceneSpeed] = useState<0.8 | 1.0>(0.8);
  const [mentorCards, setMentorCards] = useState<RankCard[]>([]);
  const [mentorIdx, setMentorIdx] = useState(0);

  // Scene NPC quiz
  const [quiz, setQuiz] = useState<QuizQuestion[]>([]);
  const [qIndex, setQIndex] = useState(0);
  const [selectedOptId, setSelectedOptId] = useState<string | null>(null);
  const [hearts, setHearts] = useState(3);
  const [combo, setCombo] = useState(0);

  // Defuser
  const [trapRounds, setTrapRounds] = useState<TrapRound[]>([]);
  const [trapIdx, setTrapIdx] = useState(0);
  const [trapTimer, setTrapTimer] = useState(12);
  const [trapPicked, setTrapPicked] = useState<string | null>(null);
  const [trapScore, setTrapScore] = useState(0);

  // Boss 3-Phase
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

  // Alchemy workbench state
  const [selectedPartA, setSelectedPartA] = useState<string>('');
  const [selectedPartB, setSelectedPartB] = useState<string>('');
  const [alchemyResult, setAlchemyResult] = useState<{
    ok: boolean;
    msg: string;
    recipe?: AlchemyRecipe;
  } | null>(null);

  // Reward & Vault & Settings
  const [reward, setReward] = useState<{
    xp: number;
    gotKey: boolean;
    newlyMastered: number;
    rankCleared?: boolean;
    extraNote?: string;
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

  function cycleExplanationSpeed() {
    const idx = EXPLANATION_SPEEDS.indexOf(settings.explanationSpeed);
    const next = EXPLANATION_SPEEDS[(idx + 1) % EXPLANATION_SPEEDS.length];
    updateSettings({ explanationSpeed: next });
  }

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
  const regionRef = useRef(region);
  const clearedSetRef = useRef(clearedSet);
  const collectedSetRef = useRef(collectedSet);
  const overlayRef = useRef(overlayMode);
  const dialogueRef = useRef(dialogueBox);
  const settingsRef = useRef(settings);
  regionRef.current = region;
  clearedSetRef.current = clearedSet;
  collectedSetRef.current = collectedSet;
  overlayRef.current = overlayMode;
  dialogueRef.current = dialogueBox;
  settingsRef.current = settings;

  // 60 FPS Top-Down Pokémon-style Overworld Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let lastKey = '';

    function syncResolution() {
      const canvas = canvasRef.current;
      const stageEl = stageRef.current;
      if (!canvas || !stageEl) return;
      const rect = stageEl.getBoundingClientRect();
      // Zoom factor: GBA/DS crisp pixel scale (smaller logical viewport = larger lush tiles!)
      const q = settingsRef.current.pixelQuality;
      const zoom = q === 'low' ? 1.85 : q === 'medium' ? 1.55 : 1.3;
      const targetW = Math.max(300, Math.round(rect.width / zoom));
      const targetH = Math.max(240, Math.round(rect.height / zoom));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    }

    syncResolution();
    window.addEventListener('resize', syncResolution);

    function tick(now: number) {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const h = heroRef.current;
      const k = keyInputRef.current;
      const j = joyInputRef.current;
      const cfg = settingsRef.current;

      const locked = overlayRef.current !== 'none' || Boolean(dialogueRef.current);
      if (!locked) {
        const vx = Math.max(-1, Math.min(1, k.dx + j.dx));
        const vy = Math.max(-1, Math.min(1, k.dy + j.dy));
        const mag = Math.hypot(vx, vy);
        if (mag > 0.05) {
          const normX = mag > 1 ? vx / mag : vx;
          const normY = mag > 1 ? vy / mag : vy;
          const speed = 4.6 * cfg.moveSpeed * dt;
          const nx = h.x + normX * speed;
          const ny = h.y + normY * speed;

          // Smooth tile collision check with hero hitbox center
          const canX =
            isTileWalkable(Math.floor(nx + 0.25), Math.floor(h.y + 0.5)) &&
            isTileWalkable(Math.floor(nx + 0.75), Math.floor(h.y + 0.5)) &&
            isTileWalkable(Math.floor(nx + 0.25), Math.floor(h.y + 0.85)) &&
            isTileWalkable(Math.floor(nx + 0.75), Math.floor(h.y + 0.85));
          if (canX) h.x = nx;

          const canY =
            isTileWalkable(Math.floor(h.x + 0.25), Math.floor(ny + 0.5)) &&
            isTileWalkable(Math.floor(h.x + 0.75), Math.floor(ny + 0.5)) &&
            isTileWalkable(Math.floor(h.x + 0.25), Math.floor(ny + 0.85)) &&
            isTileWalkable(Math.floor(h.x + 0.75), Math.floor(ny + 0.85));
          if (canY) h.y = ny;

          h.walking = true;
        } else {
          h.walking = false;
        }
      } else {
        h.walking = false;
      }

      const target = findNearestInteractable(h.x, h.y, regionRef.current, collectedSetRef.current);
      const tKey = target
        ? target.kind === 'actor'
          ? `a:${target.actor.id}`
          : target.kind === 'orb'
          ? `o:${target.orb.id}`
          : target.kind === 'sign'
          ? `s:${target.sign.id}`
          : 'c'
        : '';

      if (tKey !== lastKey) {
        lastKey = tKey;
        setNearby(target);
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (canvas && ctx) {
        renderTopDownWorld({
          ctx,
          W: canvas.width,
          H: canvas.height,
          heroX: h.x,
          heroY: h.y,
          heroWalking: h.walking,
          region: regionRef.current,
          clearedActorIds: clearedSetRef.current,
          collectedOrbIds: collectedSetRef.current,
          showMinimap: cfg.showMinimap,
          highlightPos: target ? { x: target.x, y: target.y } : null,
          nowMs: now,
        });
      }

      rafId = requestAnimationFrame(tick);
    }

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncResolution);
    };
  }, [settings.pixelQuality]);

  // Keyboard controls (WASD / Arrows + Space/E/F/Enter to interact)
  useEffect(() => {
    const held = new Set<string>();
    function syncKeys() {
      const dx =
        (held.has('ArrowRight') || held.has('KeyD') ? 1 : 0) -
        (held.has('ArrowLeft') || held.has('KeyA') ? 1 : 0);
      const dy =
        (held.has('ArrowDown') || held.has('KeyS') ? 1 : 0) -
        (held.has('ArrowUp') || held.has('KeyW') ? 1 : 0);
      keyInputRef.current = { dx, dy };
    }
    function onKeyDown(e: KeyboardEvent) {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.key === 'Escape') {
        if (dialogueRef.current) {
          stopSpeaking();
          setDialogueBox(null);
        } else if (overlayRef.current !== 'none') {
          closeOverlay();
        }
        return;
      }
      if (dialogueRef.current) {
        if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE' || e.code === 'KeyF') {
          e.preventDefault();
          stopSpeaking();
          setDialogueBox(null);
        }
        return;
      }
      if (overlayRef.current !== 'none') return;

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) {
        e.preventDefault();
        held.add(e.code);
        syncKeys();
      } else if ((e.code === 'KeyE' || e.code === 'KeyF' || e.code === 'Space' || e.code === 'Enter') && nearby) {
        e.preventDefault();
        triggerInteract(nearby);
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
  }, [nearby]);

  // 12-second live countdown for Spanglish Defuser & Boss Phase 2
  useEffect(() => {
    const isTimed =
      overlayMode === 'actor' &&
      stage === 'playing' &&
      ((activeActor?.role === 'defuser' && !trapPicked) ||
        (activeActor?.role === 'boss' && bossPhase === 2 && !trapPicked));
    if (!isTimed) return;
    if (trapTimer <= 0) {
      setTrapPicked('__TIMEOUT__');
      return;
    }
    const id = window.setTimeout(() => setTrapTimer((t) => t - 1), 1000);
    return () => window.clearTimeout(id);
  }, [overlayMode, stage, activeActor?.role, bossPhase, trapPicked, trapTimer]);

  // Joystick handlers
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
    joyInputRef.current = { dx: 0, dy: 0 };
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
    joyInputRef.current = { dx: kx / maxR, dy: ky / maxR };
  }

  function releaseInputs() {
    keyInputRef.current = { dx: 0, dy: 0 };
    joyInputRef.current = { dx: 0, dy: 0 };
    joyPointerIdRef.current = null;
    setJoyKnob({ x: 0, y: 0 });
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
    setAlchemyResult(null);
  }

  function collectOrb(orb: HiddenOrb) {
    const nextCollected = [...new Set([...(game.collectedSpots || []), orb.id])];
    const addedInv = orb.isQuestItem
      ? [region.questItemId]
      : (orb.givesIngredients || []).map((ing) => `${region.rank}:${ing}`);
    const nextInv = [...new Set([...(game.inventory || []), ...addedInv])];

    onUpdateGame({
      ...game,
      xp: game.xp + 10,
      collectedSpots: nextCollected,
      inventory: nextInv,
    });

    setDialogueBox({
      title: orb.isQuestItem ? `🌟 ¡Encontraste ${orb.label}!` : `🎒 ¡Tesoro Oculto! (+10 XP)`,
      badge: orb.label,
      bodyEs: orb.secretTipEs,
      exampleEn: orb.exampleEn,
    });
  }

  function triggerInteract(target: NearbyTarget) {
    releaseInputs();
    if (target.kind === 'orb') {
      collectOrb(target.orb);
      return;
    }
    if (target.kind === 'sign') {
      setDialogueBox({
        title: `🪧 ${target.sign.title}`,
        bodyEs: target.sign.bodyEs,
        exampleEn: target.sign.exampleEn,
      });
      return;
    }
    if (target.kind === 'cauldron') {
      setAlchemyResult(null);
      setSelectedPartA('');
      setSelectedPartB('');
      setOverlayMode('cauldron');
      return;
    }
    if (target.kind === 'actor') {
      openActor(target.actor);
    }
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
    setDialogueBox(null);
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

    // Bonus: Mentor gifts starter alchemy ingredients; Delivery NPC awards +30 XP if holding Quest Item!
    const nextInv = new Set(game.inventory || []);
    let extraXp = 0;
    let extraNote = '';
    if (activeActor.role === 'mentor') {
      const r0 = region.recipes[0];
      nextInv.add(`${region.rank}:${r0.partA}`);
      nextInv.add(`${region.rank}:${r0.partB}`);
      extraNote = `Recibiste ingredientes iniciales de Alquimia: ${r0.partA} + ${r0.partB} ⚗️`;
    } else if (activeActor.id === region.deliveryActorId && nextInv.has(region.questItemId)) {
      extraXp = 30;
      extraNote = `¡Entregaste "${region.questItemName}"! Bono de historia +30 XP.`;
    }

    onUpdateGame({
      ...game,
      xp: game.xp + baseXp + extraXp,
      keys: game.keys + (gotKey ? 1 : 0),
      masteredIds: [...nextMastered],
      clearedRooms: nextCleared,
      inventory: [...nextInv],
      missionsCompleted: game.missionsCompleted + 1,
    });
    setReward({
      xp: baseXp + extraXp,
      gotKey,
      newlyMastered,
      rankCleared: activeActor.role === 'boss',
      extraNote,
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
      const rounds: TrapRound[] = shuffle(region.traps).map((trap) => ({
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
      const t = shuffle(region.traps)[0];
      if (t) {
        setBossTrap({
          trap: t,
          options: shuffle([t.correctNatural, t.wrongLiteral, t.distractor]),
        });
      }
    }
  }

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

  function pickBossPhase1(opt: RankCard) {
    if (selectedOptId || !bossQuiz) return;
    setSelectedOptId(opt.id);
    if (opt.id === bossQuiz.card.id) setBossHp(2);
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
    if (choice === bossTrap.trap.correctNatural) setBossHp(1);
  }

  function goToBossPhase3() {
    if (trapPicked !== bossTrap?.trap.correctNatural) {
      setStage('failed');
      return;
    }
    setBossPhase(3);
    speakEnglish(`Final strike! Speak using two blocks from ${region.rank}.`, 0.95);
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
          promptEn: `Boss Battle with ${activeActor.name} in ${region.title}: speak naturally using two region blocks.`,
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

  // Alchemy Brew handler (Phrasal Verbs!)
  const availableVerbs = useMemo(() => {
    const all = [...new Set(region.recipes.map((r) => r.partA))];
    return all;
  }, [region.recipes]);

  const availableParticles = useMemo(() => {
    const all = [...new Set(region.recipes.map((r) => r.partB))];
    return all;
  }, [region.recipes]);

  function handleBrewPotion() {
    if (!selectedPartA || !selectedPartB) return;
    const matched = region.recipes.find(
      (r) => r.partA === selectedPartA && r.partB === selectedPartB
    );
    if (!matched) {
      setAlchemyResult({
        ok: false,
        msg: `"${selectedPartA} + ${selectedPartB}" no forma una receta de esta región. Revisa las pistas abajo e intenta otra combinación.`,
      });
      return;
    }
    const alreadyBrewed = brewedSet.has(matched.id);
    const nextBrewed = alreadyBrewed ? game.brewedRecipes || [] : [...(game.brewedRecipes || []), matched.id];
    const newCount = region.recipes.filter((r) => nextBrewed.includes(r.id)).length;
    const earnedAlchemyKey = !alreadyBrewed && newCount === 2;

    if (!alreadyBrewed) {
      onUpdateGame({
        ...game,
        xp: game.xp + 35,
        keys: game.keys + (earnedAlchemyKey ? 1 : 0),
        brewedRecipes: nextBrewed,
      });
    }

    speakEnglish(matched.exampleEn, 0.9);
    setAlchemyResult({
      ok: true,
      recipe: matched,
      msg: alreadyBrewed
        ? `¡Ya dominabas "${matched.result}"! Repítelo en voz alta.`
        : `✨ ¡Poción forjada: "${matched.result}" (+35 XP${earnedAlchemyKey ? ' + 🗝️ 1 Llave de Alquimia!' : ''})`,
    });
  }

  function switchRank(rank: RankId) {
    heroRef.current = { x: HERO_SPAWN.x, y: HERO_SPAWN.y, walking: false };
    onUpdateGame({ ...game, currentRank: rank });
    setOverlayMode('none');
    setDialogueBox(null);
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

  const interactLabel = nearby
    ? nearby.kind === 'actor'
      ? `${ROLE_BADGE[nearby.actor.role].icon} Hablar con ${nearby.actor.name}`
      : nearby.kind === 'orb'
      ? `🌟 Recoger ${nearby.orb.label}`
      : nearby.kind === 'cauldron'
      ? '⚗️ Abrir Caldero de Alquimia'
      : `🪧 Leer ${nearby.sign.title}`
    : null;

  return (
    <div className="dungeon-fullscreen">
      {/* Minimal Top HUD (~10% screen) */}
      <header className="dungeon-topbar">
        <button type="button" className="hud-pill" onClick={onExitToDaily}>
          <LogOut size={14} />
          <span>Rutina</span>
        </button>

        <button
          type="button"
          className="hud-pill hud-pill-accent"
          onClick={() => {
            releaseInputs();
            setOverlayMode((m) => (m === 'floors' ? 'none' : 'floors'));
          }}
        >
          <Layers size={14} />
          <span>
            {region.rank} · {masteredInRank}/100
          </span>
        </button>

        <div className="hud-right">
          <span className="hud-stat" title="XP total">
            <Award size={14} color="#34d399" /> {game.xp}
          </span>
          <span className="hud-stat" title="Llaves de la región (3 abren al Dragón)">
            <Key size={14} color="#fbbf24" /> {Math.min(3, regionKeysEarned)}/3
          </span>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Mochila e Historia"
            title="Mochila e Historia"
            onClick={() => {
              releaseInputs();
              setOverlayMode((m) => (m === 'bag' ? 'none' : 'bag'));
            }}
          >
            <Backpack size={16} color="#a78bfa" />
          </button>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Guía y cómo jugar"
            title="Guía"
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
            aria-label="Bóveda 100 bloques"
            title="Bóveda 100 bloques"
            onClick={() => {
              releaseInputs();
              setOverlayMode((m) => (m === 'vault' ? 'none' : 'vault'));
            }}
          >
            <BookOpen size={16} />
          </button>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Configuración"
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
            title="Sincronizar PC ↔ Celular"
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

      {/* ~90% Live Pokémon GBA/DS-Style 2D Top-Down Overworld */}
      <div ref={stageRef} className="dungeon-viewport">
        <canvas ref={canvasRef} className="doom-canvas" style={{ touchAction: 'none' }} />

        {/* Top-Right Dynamic Story Quest Tracker */}
        <button
          type="button"
          className="hud-quest-pill"
          onClick={() => {
            releaseInputs();
            setOverlayMode('bag');
          }}
        >
          <ScrollText size={13} color="#fde047" />
          <span>{storyObjective}</span>
        </button>

        {/* Bottom Pokémon-Style Dialogue Box (for Signposts & Hidden Orbs) */}
        {dialogueBox && overlayMode === 'none' && (
          <div className="rpg-dialogue-box">
            <div className="hero-top">
              <strong style={{ color: '#fde047' }}>{dialogueBox.title}</strong>
              <div className="btn-row">
                {isSpeechSupported() && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={cycleExplanationSpeed}
                      title="Velocidad de explicación"
                    >
                      {settings.explanationSpeed}x
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label="Escuchar"
                      onClick={() => toggleSpeakSpanish(dialogueBox.bodyEs)}
                    >
                      {renderSpeakIcon()}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="btn btn-sm"
                  aria-label="Cerrar diálogo"
                  onClick={() => {
                    stopSpeaking();
                    setDialogueBox(null);
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            {dialogueBox.badge && (
              <span className="badge badge-warn" style={{ alignSelf: 'flex-start' }}>
                {dialogueBox.badge}
              </span>
            )}
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#f8fafc' }}>{dialogueBox.bodyEs}</p>
            {dialogueBox.exampleEn && (
              <div className="btn-row">
                <span style={{ fontSize: '0.84rem', fontStyle: 'italic', color: '#34d399' }}>
                  “{dialogueBox.exampleEn}”
                </span>
                {isSpeechSupported() && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => speakEnglish(dialogueBox.exampleEn!, 0.9)}
                  >
                    <Volume2 size={14} /> Oír EN
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Bottom In-Game Exploration Controls */}
        {overlayMode === 'none' && !dialogueBox && (
          <div className="hud-bottom-controls">
            {nearby && interactLabel && (
              <button
                type="button"
                className="hud-action-cta"
                onClick={() => triggerInteract(nearby)}
              >
                {interactLabel} [E]
              </button>
            )}

            <div className="hud-controls-row">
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
                <div className="hud-hint-pill">
                  <Compass size={12} />
                  <span>WASD / Flechas: caminar · E / Espacio: interactuar</span>
                </div>
              )}

              <div className="hud-right-stack">
                <div className="btn-row">
                  <button
                    type="button"
                    className="hud-pill"
                    style={{ pointerEvents: 'auto', background: 'rgba(15,23,42,0.84)' }}
                    onClick={() => {
                      releaseInputs();
                      setAlchemyResult(null);
                      setOverlayMode('cauldron');
                    }}
                  >
                    <FlaskConical size={15} color="#34d399" />
                    <span>Alquimia ({brewedInRegion}/4)</span>
                  </button>
                  <button
                    type="button"
                    className="hud-pill"
                    style={{ pointerEvents: 'auto', background: 'rgba(15,23,42,0.84)' }}
                    onClick={() => {
                      releaseInputs();
                      setOverlayMode('floors');
                    }}
                  >
                    <Layers size={15} color="#fbbf24" />
                    <span>Regiones ({unlockedRanks.size}/6)</span>
                  </button>
                  <button
                    type="button"
                    className="hud-pill"
                    style={{ pointerEvents: 'auto', background: 'rgba(15,23,42,0.84)' }}
                    onClick={() => {
                      releaseInputs();
                      setOverlayMode('radar');
                    }}
                  >
                    <MapPin size={15} color={region.palette.accentHex} />
                    <span>Mapa</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: ALCHEMY CAULDRON (PHRASAL VERBS WORKBENCH) */}
        {overlayMode === 'cauldron' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>⚗️ Caldero de Alquimia ({region.rank})</h3>
                <div className="btn-row">
                  {isSpeechSupported() && (
                    <>
                      <button type="button" className="btn btn-sm" onClick={cycleExplanationSpeed}>
                        {settings.explanationSpeed}x
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="Oír explicación de Alquimia"
                        onClick={() =>
                          toggleSpeakSpanish(
                            'Bienvenido al Caldero de Alquimia. Aquí combinas un verbo base más una partícula para forjar Phrasal Verbs reales que se usan todo el día en inglés. Lee las pistas en español, elige el verbo y la partícula correctos y pulsa Mezclar Poción. Al forjar dos pociones recibes una llave de la región.'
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

              <div className="anti-translate-banner">
                <strong>Forja Phrasal Verbs ({brewedInRegion}/4):</strong> Combina{' '}
                <strong>Verbo + Partícula</strong> según las pistas. Al crear <strong>2 pociones</strong>{' '}
                ganas <strong>+1 Llave 🗝️</strong>.
              </div>

              <div className="linking-item" style={{ gap: 8 }}>
                <span className="section-label">1. Elige Verbo Base:</span>
                <div className="rescue-chips">
                  {availableVerbs.map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`btn btn-sm ${selectedPartA === v ? 'btn-primary' : ''}`}
                      onClick={() => setSelectedPartA(v)}
                    >
                      {v}
                    </button>
                  ))}
                </div>

                <span className="section-label">2. Elige Partícula:</span>
                <div className="rescue-chips">
                  {availableParticles.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`btn btn-sm ${selectedPartB === p ? 'btn-primary' : ''}`}
                      onClick={() => setSelectedPartB(p)}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!selectedPartA || !selectedPartB}
                  onClick={handleBrewPotion}
                >
                  <FlaskConical size={16} />
                  Mezclar: {selectedPartA || '___'} + {selectedPartB || '___'}
                </button>
              </div>

              {alchemyResult && (
                <div
                  className="feedback-card"
                  style={{ borderColor: alchemyResult.ok ? '#34d399' : '#f87171' }}
                >
                  <strong style={{ color: alchemyResult.ok ? '#34d399' : '#f87171' }}>
                    {alchemyResult.msg}
                  </strong>
                  {alchemyResult.recipe && (
                    <>
                      <span className="muted">
                        Significado: <strong>{alchemyResult.recipe.meaningEs}</strong>
                      </span>
                      <span style={{ fontStyle: 'italic', color: '#e2e8f0' }}>
                        “{alchemyResult.recipe.exampleEn}”
                      </span>
                    </>
                  )}
                </div>
              )}

              <span className="section-label">Recetario de {region.regionName}:</span>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {region.recipes.map((r) => {
                  const done = brewedSet.has(r.id);
                  return (
                    <div key={r.id} className="linking-item" style={{ gap: 4 }}>
                      <div className="hero-top">
                        <strong>
                          {done ? `🧪 ${r.result} — ${r.meaningEs}` : `❓ Poción pendiente`}
                        </strong>
                        {done && isSpeechSupported() && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => speakEnglish(r.exampleEn, 0.9)}
                          >
                            <Volume2 size={14} />
                          </button>
                        )}
                      </div>
                      <span className="muted">Pista: {r.clueEs}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: BACKPACK & STORY */}
        {overlayMode === 'bag' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>🎒 Mochila e Historia ({region.title})</h3>
                <div className="btn-row">
                  {isSpeechSupported() && (
                    <>
                      <button type="button" className="btn btn-sm" onClick={cycleExplanationSpeed}>
                        {settings.explanationSpeed}x
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="Escuchar historia"
                        onClick={() => toggleSpeakSpanish(region.storyIntroEs)}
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

              <div className="anti-translate-banner">
                <strong>📖 Historia del capítulo:</strong> {region.storyIntroEs}
              </div>

              <div className="linking-item" style={{ gap: 6 }}>
                <strong>🌟 Objeto de Misión:</strong>
                <span className="muted" style={{ color: inventorySet.has(region.questItemId) ? '#34d399' : '#fbbf24' }}>
                  {inventorySet.has(region.questItemId)
                    ? `✓ Tienes "${region.questItemName}" (llévaselo a ${region.actors[1].name})`
                    : `Pendiente: busca el orbe dorado escondido en el sureste del mapa`}
                </span>
              </div>

              <div className="linking-item" style={{ gap: 6 }}>
                <strong>🧪 Pociones de Phrasal Verbs forjadas ({brewedInRegion}/4):</strong>
                {brewedInRegion === 0 ? (
                  <span className="muted">Aún no has forjado pociones en esta región. Ve al Caldero ⚗️.</span>
                ) : (
                  region.recipes
                    .filter((r) => brewedSet.has(r.id))
                    .map((r) => (
                      <div key={r.id} className="hero-top">
                        <span>
                          <strong>{r.result}</strong> — {r.meaningEs}
                        </span>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => speakEnglish(r.exampleEn, 0.9)}
                        >
                          <Volume2 size={14} />
                        </button>
                      </div>
                    ))
                )}
              </div>

              <div className="linking-item" style={{ gap: 4 }}>
                <strong>🔍 Orbes ocultos encontrados:</strong>
                <span className="muted">
                  {region.orbs.filter((o) => collectedSet.has(o.id)).length} / {region.orbs.length} descubiertos en {region.regionName}
                </span>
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

              {/* ACT 1: BRIEFING + MINI-LESSON + RULES */}
              {stage === 'briefing' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {activeActor.id === region.deliveryActorId &&
                    inventorySet.has(region.questItemId) &&
                    !clearedSet.has(activeActor.id) && (
                      <div className="rescue-box">
                        <strong style={{ color: '#fde047' }}>
                          🌟 ¡Traes "{region.questItemName}"! Supera este diálogo para entregarlo y ganar +30 XP extra.
                        </strong>
                      </div>
                    )}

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

                  {activeActor.role === 'boss' && regionKeysEarned < 3 ? (
                    <div className="rescue-box">
                      <strong style={{ color: '#fbbf24' }}>
                        <Lock size={15} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
                        Dragón bloqueado ({regionKeysEarned}/3 llaves en {region.regionName})
                      </strong>
                      <span className="muted">
                        Consigue 3 llaves venciendo guardianes, desarmando trampas o forjando 2 pociones en el Caldero.
                      </span>
                    </div>
                  ) : (
                    <button type="button" className="btn btn-primary" onClick={startActorChallenge}>
                      ¡Listo, empezar reto!
                    </button>
                  )}
                </div>
              )}

              {/* ACT 2A: MENTOR */}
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
                            toggleSpeakSpanish(
                              `${mentorCards[mentorIdx].text} significa: ${mentorCards[mentorIdx].meaningEs}`
                            )
                          }
                        >
                          {renderSpeakIcon()} ES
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

              {/* ACT 2B: SCENE NPC */}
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

              {/* ACT 2C: DEFUSER (12s COUNTDOWN) */}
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
                    <span className="muted">Trampa literal detectada — elige la forma natural:</span>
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
                          onClick={() => toggleSpeakSpanish(trapRounds[trapIdx].trap.whyEs)}
                        >
                          {renderSpeakIcon()}
                        </button>
                        <button type="button" className="btn btn-primary" onClick={advanceDefuser}>
                          {trapIdx + 1 >= trapRounds.length ? 'Finalizar desarme' : 'Siguiente trampa →'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ACT 2D: BOSS 3 PHASES */}
              {stage === 'playing' && activeActor.role === 'boss' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div className="hero-top">
                    <strong style={{ color: '#fda4af' }}>
                      <ShieldAlert size={15} style={{ verticalAlign: 'text-bottom', marginRight: 5 }} />
                      HP del Dragón: {bossHp}/3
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
                      <p className="muted">Fase 1 (Oído rápido): escucha al Dragón y elige el significado.</p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => speakEnglish(bossQuiz.card.exampleEn, 1.0)}
                      >
                        <Volume2 size={18} /> Escuchar ataque del Dragón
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
                            : 'El Dragón te venció · Reintentar'}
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
                              : 'El Dragón te venció · Reintentar'}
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
                    {reward.rankCleared ? '🐉 ¡Dragón derrotado!' : '🏆 ¡Misión completada!'}
                  </h3>
                  <p style={{ margin: 0 }}>
                    Ganaste <strong>+{reward.xp} XP</strong>
                    {reward.gotKey ? ' + 1 Llave de región 🗝️' : ''} y sumaste{' '}
                    <strong>+{reward.newlyMastered} bloques</strong> a {region.rank}.
                  </p>
                  {reward.extraNote && (
                    <p style={{ margin: 0, color: '#fde047', fontSize: '0.86rem' }}>{reward.extraNote}</p>
                  )}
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
                      <button type="button" className="btn" onClick={() => switchRank(nextRankId)}>
                        Viajar a {REGIONS[nextRankId].title} →
                      </button>
                    )}
                  </div>
                </div>
              )}

              {stage === 'failed' && (
                <div className="feedback-card" style={{ borderColor: '#f87171' }}>
                  <h3 style={{ margin: 0, color: '#f87171' }}>Te derribaron esta vez</h3>
                  <p className="muted">Repasa la mini-lección y vuelve a intentarlo.</p>
                  <button type="button" className="btn btn-primary" onClick={() => setStage('briefing')}>
                    Volver a la Mini-Lección
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: SETTINGS */}
        {overlayMode === 'settings' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>⚙️ Configuración del Mundo</h3>
                <button type="button" className="btn btn-sm" aria-label="Cerrar" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>

              <span className="section-label">Movimiento y Controles</span>
              <div className="linking-item" style={{ gap: 10 }}>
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

              <span className="section-label">Cámara y Mapa</span>
              <div className="linking-item" style={{ gap: 10 }}>
                <div className="setting-row">
                  <span>Zoom del mapa pixel-art</span>
                  <div className="btn-row">
                    {(['low', 'medium', 'high'] as const).map((q) => (
                      <button
                        key={q}
                        type="button"
                        className={`btn btn-sm ${settings.pixelQuality === q ? 'btn-primary' : ''}`}
                        onClick={() => updateSettings({ pixelQuality: q })}
                      >
                        {q === 'low' ? 'Cerca (Retro)' : q === 'medium' ? 'Medio' : 'Amplio'}
                      </button>
                    ))}
                  </div>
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
                  <RotateCcw size={14} /> Restaurar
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
                <h3 style={{ margin: 0 }}>🧭 Guía del Mundo SpeakFlow</h3>
                <div className="btn-row">
                  {isSpeechSupported() && (
                    <>
                      <button type="button" className="btn btn-sm" onClick={cycleExplanationSpeed}>
                        {settings.explanationSpeed}x
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label="Escuchar guía"
                        onClick={() =>
                          toggleSpeakSpanish(
                            'Bienvenido al Mundo SpeakFlow. Explora cada región desde A1 hasta C2 para dominar sus cien bloques clave sin traducir. Sigue la historia arriba a la derecha: habla primero con el Búho Mentor, busca el orbe dorado escondido para entregarlo, recoge orbes rojos y forja Phrasal Verbs en el Caldero de Alquimia. Cuando juntes tres llaves, cruza el puente norte para vencer al Dragón Jefe. Toca el ícono de parlante al lado de la equis en cualquier ventana para escuchar la explicación.'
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
                <strong>Tu aventura (A1 → C2):</strong> Explora cada región, descubre{' '}
                <strong>orbes ocultos</strong>, lee <strong>letreros</strong>, forja{' '}
                <strong>Phrasal Verbs en el Caldero ⚗️</strong> y consigue{' '}
                <strong>3 llaves 🗝️</strong> para vencer al <strong>🐉 Dragón Jefe</strong>.
              </div>

              <div className="linking-item" style={{ gap: 6 }}>
                <strong>Qué encontrarás en cada mapa:</strong>
                <span className="muted" style={{ color: '#e2e8f0' }}>
                  • <strong>🦉 Búho Mentor:</strong> te da la mini-lección inicial + ingredientes de Alquimia.
                </span>
                <span className="muted" style={{ color: '#e2e8f0' }}>
                  • <strong>🌟 Orbes ocultos (dorados y rojos):</strong> escondidos tras árboles y ríos con objetos de misión y esencias de Phrasal Verbs.
                </span>
                <span className="muted" style={{ color: '#e2e8f0' }}>
                  • <strong>⚗️ Caldero de Alquimia:</strong> combina Verbo + Partícula (ej. <em>RUN + INTO</em>) para forjar pociones y ganar +1 Llave.
                </span>
                <span className="muted" style={{ color: '#e2e8f0' }}>
                  • <strong>🦊🐺🗿 Guardianes y 🔥 Fénix Trampa:</strong> retos de oído (❤️❤️❤️) y trampas de 12s para conseguir llaves.
                </span>
              </div>

              <div className="linking-item" style={{ gap: 4 }}>
                <strong>Controles:</strong>
                <span className="muted">
                  • <strong>PC:</strong> <strong>WASD</strong> o Flechas para caminar · <strong>E / Espacio</strong> para interactuar.
                </span>
                <span className="muted">
                  • <strong>Celular:</strong> <strong>Joystick izquierdo</strong> para caminar + botón verde flotante para hablar, recoger o usar el Caldero.
                </span>
              </div>

              <p className="muted" style={{ fontSize: '0.78rem' }}>
                Tip: en cualquier ventana verás el icono <strong>🔊 al lado de la X</strong> (y su velocidad) para escuchar las explicaciones.
              </p>

              <button type="button" className="btn btn-primary" onClick={closeOverlay}>
                ¡Entendido, a explorar {region.regionName}!
              </button>
            </div>
          </div>
        )}

        {/* IN-GAME OVERLAY: MAP / 6 CREATURES RADAR */}
        {overlayMode === 'radar' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>🗺️ Mapa de {region.title}</h3>
                <button type="button" className="btn btn-sm" aria-label="Cerrar" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>
              <p className="muted">
                Explora a pie o toca cualquier criatura / Caldero para ir directo a su prueba:
              </p>
              <button
                type="button"
                className="difficulty-card"
                style={{ borderColor: '#34d399' }}
                onClick={() => {
                  setAlchemyResult(null);
                  setOverlayMode('cauldron');
                }}
              >
                <div className="hero-top">
                  <strong>⚗️ Caldero de Alquimia (Plaza Central)</strong>
                  <span className="badge">{brewedInRegion}/4 pociones</span>
                </div>
                <span className="muted">Combina Verbo + Partícula para forjar Phrasal Verbs (+1 Llave al crear 2)</span>
              </button>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {region.actors.map((a) => {
                  const done = clearedSet.has(a.id);
                  const bossLocked = a.role === 'boss' && regionKeysEarned < 3;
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
                            `🔒 ${regionKeysEarned}/3 llaves`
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

        {/* IN-GAME OVERLAY: UNLOCKED REGIONS MAP */}
        {overlayMode === 'floors' && (
          <div className="hud-overlay-backdrop">
            <div className="hud-overlay-panel">
              <div className="hero-top">
                <h3 style={{ margin: 0 }}>🌍 Regiones del Mundo ({unlockedRanks.size}/6)</h3>
                <button type="button" className="btn btn-sm" aria-label="Cerrar" onClick={closeOverlay}>
                  <X size={16} />
                </button>
              </div>
              <p className="muted">
                Muévete libremente entre tus regiones desbloqueadas. Vence al Dragón Jefe para abrir la siguiente:
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {RANK_ORDER.map((r, idx) => {
                  const rg = REGIONS[r];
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
                        borderColor: game.currentRank === r ? rg.palette.accentHex : 'var(--border)',
                      }}
                      onClick={() => unlocked && switchRank(r)}
                    >
                      <div className="hero-top">
                        <strong>
                          {!unlocked && <Lock size={14} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />}
                          {rg.title}
                        </strong>
                        <span className="badge" style={{ color: unlocked ? rg.palette.accentHex : '#94a3b8' }}>
                          {unlocked ? `${count}/100` : 'Bloqueada'}
                        </span>
                      </div>
                      <span className="muted">
                        {unlocked
                          ? game.currentRank === r
                            ? 'Estás aquí · ' + rg.subtitle
                            : rg.subtitle
                          : `Derrota al Dragón Jefe de ${prevRank} para desbloquear esta región`}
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
                  Bóveda {region.rank} ({masteredInRank}/100)
                </h3>
                <button type="button" className="btn btn-sm" aria-label="Cerrar" onClick={closeOverlay}>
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
