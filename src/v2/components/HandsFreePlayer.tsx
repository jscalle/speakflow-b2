import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  Gauge,
  Mic,
  MicOff,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sun,
} from 'lucide-react';
import type { PlaybackSpeed, V2Bookmark, V2Cue, V2Stage, V2Timeline } from '../types';
import type { V2VisualTheme } from '../lib/storage';
import { getSceneTheme } from '../lib/scenes';
import { V2_STAGES, formatClock } from '../lib/timeline';
import {
  type PhraseAttemptRecord,
  type PronunciationEvaluation,
  WEAKNESS_SCORE_THRESHOLD,
} from '../lib/pronunciation';
import { PLAYBACK_SPEEDS, useAudioLessonPlayer } from '../hooks/useAudioLessonPlayer';
import { useSpeechCheck } from '../hooks/useSpeechCheck';
import AuraCompanions from './AuraCompanions';
import CircularVoiceWave from './CircularVoiceWave';

interface HandsFreePlayerProps {
  timeline: V2Timeline;
  initialTimeMs: number;
  initialRate: PlaybackSpeed;
  theme: V2VisualTheme;
  bookmarks: V2Bookmark[];
  onBack: () => void;
  onToggleTheme: () => void;
  onSavePosition: (lessonId: string, timeMs: number) => void;
  onSaveRate: (rate: PlaybackSpeed) => void;
  onCompleted: (lessonId: string, durationSec: number, records: PhraseAttemptRecord[]) => void;
  onOpenSummary: (records: PhraseAttemptRecord[]) => void;
  onListenSeconds: (seconds: number) => void;
  onToggleBookmark: (bookmark: V2Bookmark) => void;
}

export default function HandsFreePlayer({
  timeline,
  initialTimeMs,
  initialRate,
  theme,
  bookmarks,
  onBack,
  onToggleTheme,
  onSavePosition,
  onSaveRate,
  onCompleted,
  onOpenSummary,
  onListenSeconds,
  onToggleBookmark,
}: HandsFreePlayerProps) {
  const [peekOpen, setPeekOpen] = useState(false);
  const speech = useSpeechCheck();
  const { startListening, stopListening } = speech;
  const [voiceCheckEnabled, setVoiceCheckEnabled] = useState<boolean>(speech.supported);

  // Active voice gate state (pauses lesson and waits for spoken check)
  const [waitingCue, setWaitingCue] = useState<V2Cue | null>(null);
  const [lastEval, setLastEval] = useState<PronunciationEvaluation | null>(null);
  const [revealTextForCue, setRevealTextForCue] = useState(false);
  const [attemptsByCue, setAttemptsByCue] = useState<Record<number, PhraseAttemptRecord>>({});
  const handledPausesRef = useRef<Set<number>>(new Set());
  const autoResumeTimerRef = useRef<number | null>(null);
  const attemptsRef = useRef<Record<number, PhraseAttemptRecord>>({});

  useEffect(() => {
    attemptsRef.current = attemptsByCue;
  }, [attemptsByCue]);

  const handleLessonEnd = useCallback(
    (lessonId: string, durationSec: number) => {
      onCompleted(lessonId, durationSec, Object.values(attemptsRef.current));
    },
    [onCompleted]
  );

  const player = useAudioLessonPlayer({
    timeline,
    initialTimeMs,
    initialRate,
    onSavePosition,
    onSaveRate,
    onCompleted: handleLessonEnd,
    onListenSeconds,
  });

  const activeCue = player.activeCue;
  const bookmarkId = activeCue?.en ? `${timeline.id}:${activeCue.id}` : null;
  const isBookmarked = bookmarkId ? bookmarks.some((b) => b.id === bookmarkId) : false;

  const clearAutoResume = useCallback(() => {
    if (autoResumeTimerRef.current !== null) {
      window.clearTimeout(autoResumeTimerRef.current);
      autoResumeTimerRef.current = null;
    }
  }, []);

  const resumeAfterCue = useCallback(
    (cue: V2Cue) => {
      clearAutoResume();
      stopListening();
      handledPausesRef.current.add(cue.id);
      setWaitingCue(null);
      setLastEval(null);
      setRevealTextForCue(false);
      player.seekToMs(cue.endMs + 40);
      void player.playAudio();
    },
    [clearAutoResume, stopListening, player]
  );

  const recordEvaluation = useCallback(
    (cue: V2Cue, ev: PronunciationEvaluation) => {
      // Also look at the previous cue in case linking metadata lives on the cue right before the pause
      const cueIdx = timeline.cues.findIndex((c) => c.id === cue.id);
      const prevCue = cueIdx > 0 ? timeline.cues[cueIdx - 1] : null;
      const linking = cue.linking ?? prevCue?.linking ?? null;

      setAttemptsByCue((prev) => {
        const existing = prev[cue.id];
        const nextScores = existing ? [...existing.scores, ev.score] : [ev.score];
        const nextRecord: PhraseAttemptRecord = {
          cueId: cue.id,
          startMs: cue.startMs,
          en: cue.en || '',
          es: cue.es ?? prevCue?.es ?? null,
          phoneticHint: cue.phoneticHint ?? prevCue?.phoneticHint ?? null,
          linkingSpoken: linking?.spokenForm ?? null,
          linkingExplanation: linking?.explanationEs ?? null,
          scores: nextScores,
          bestScore: Math.max(existing?.bestScore ?? 0, ev.score),
          attemptsBelow85:
            (existing?.attemptsBelow85 ?? 0) + (ev.score < WEAKNESS_SCORE_THRESHOLD ? 1 : 0),
        };
        return { ...prev, [cue.id]: nextRecord };
      });
    },
    [timeline.cues]
  );

  const triggerMicForCue = useCallback(
    (cue: V2Cue) => {
      if (!cue.en) return;
      clearAutoResume();
      setLastEval(null);
      const cueIdx = timeline.cues.findIndex((c) => c.id === cue.id);
      const prevCue = cueIdx > 0 ? timeline.cues[cueIdx - 1] : null;
      const linking = cue.linking ?? prevCue?.linking ?? null;

      startListening(
        cue.en,
        (ev) => {
          setLastEval(ev);
          recordEvaluation(cue, ev);
          if (ev.passed) {
            autoResumeTimerRef.current = window.setTimeout(() => {
              resumeAfterCue(cue);
            }, 1350);
          }
        },
        {
          linkingSpoken: linking?.spokenForm ?? cue.phoneticHint ?? prevCue?.phoneticHint ?? null,
          linkingExplanation: linking?.explanationEs ?? null,
          esMeaning: cue.es ?? prevCue?.es ?? null,
        }
      );
    },
    [clearAutoResume, startListening, recordEvaluation, resumeAfterCue, timeline.cues]
  );

  // Intercept every speaking pause when Active Voice Check is ON and activate mic immediately
  const pauseAudioRef = useRef(player.pauseAudio);
  pauseAudioRef.current = player.pauseAudio;
  const triggerMicRef = useRef(triggerMicForCue);
  triggerMicRef.current = triggerMicForCue;

  useEffect(() => {
    if (!voiceCheckEnabled || !player.isPlaying || waitingCue) return;
    if (!activeCue?.isPause || !activeCue.en) return;
    if (handledPausesRef.current.has(activeCue.id)) return;

    pauseAudioRef.current();
    setWaitingCue(activeCue);
    triggerMicRef.current(activeCue);
  }, [voiceCheckEnabled, player.isPlaying, waitingCue, activeCue]);

  // Cleanup timers & mic ONLY on unmount (never on render!)
  useEffect(() => {
    return () => {
      clearAutoResume();
      stopListening();
    };
  }, [clearAutoResume, stopListening]);

  // Compute start/end bounds for each of the 6 Stories segments
  const stageBounds = useMemo(() => {
    const map = new Map<V2Stage, { startMs: number; endMs: number }>();
    for (const cue of timeline.cues) {
      const existing = map.get(cue.stage);
      if (!existing) {
        map.set(cue.stage, { startMs: cue.startMs, endMs: cue.endMs });
      } else {
        existing.endMs = Math.max(existing.endMs, cue.endMs);
      }
    }
    return map;
  }, [timeline.cues]);

  const pauseProgress = useMemo(() => {
    if (!activeCue?.isPause) return 0;
    const span = Math.max(1, activeCue.endMs - activeCue.startMs);
    const remaining = Math.max(0, activeCue.endMs - player.currentTimeMs);
    return remaining / span;
  }, [activeCue, player.currentTimeMs]);

  const progressPct =
    player.durationMs > 0 ? Math.min(100, (player.currentTimeMs / player.durationMs) * 100) : 0;

  const scene = getSceneTheme(timeline.category);
  const auraMode =
    waitingCue || activeCue?.isPause
      ? 'echo'
      : activeCue?.speaker === 'A'
        ? 'a'
        : activeCue?.speaker === 'B'
          ? 'b'
          : 'coach';

  const playerStyle = {
    '--v2-orb-a': scene.accentHex,
    '--v2-orb-b': scene.secondaryHex,
    '--v2-orb-a-soft': `color-mix(in srgb, ${scene.accentHex} 38%, transparent)`,
    '--v2-orb-b-soft': `color-mix(in srgb, ${scene.secondaryHex} 38%, transparent)`,
    '--v2-play-bg': scene.buttonBg,
    '--v2-play-ink': scene.buttonInk,
  } as React.CSSProperties;

  const handleBookmark = () => {
    if (!activeCue?.en || !bookmarkId) return;
    onToggleBookmark({
      id: bookmarkId,
      lessonId: timeline.id,
      lessonTitleEs: timeline.titleEs,
      cueId: activeCue.id,
      startMs: activeCue.startMs,
      en: activeCue.en,
      es: activeCue.es,
      phoneticHint: activeCue.phoneticHint,
      savedAt: new Date().toISOString(),
    });
  };

  const practiceCount = Object.keys(attemptsByCue).length;
  const waitingPrevCue = useMemo(() => {
    if (!waitingCue) return null;
    const idx = timeline.cues.findIndex((c) => c.id === waitingCue.id);
    return idx > 0 ? timeline.cues[idx - 1] : null;
  }, [waitingCue, timeline.cues]);

  return (
    <section
      className={`v2-player v2-player-aura-${auraMode}`}
      style={playerStyle}
      aria-label="Reproductor manos libres"
    >
      <audio ref={player.audioRef} preload="metadata" playsInline />

      {/* 6-Segment Instagram Stories Progress Bar */}
      <div className="v2-stories-bar" role="tablist" aria-label="Progreso por etapas">
        {V2_STAGES.map((stage) => {
          const bounds = stageBounds.get(stage.key);
          let fillPct = 0;
          if (bounds) {
            if (player.currentTimeMs >= bounds.endMs) fillPct = 100;
            else if (player.currentTimeMs > bounds.startMs) {
              fillPct =
                ((player.currentTimeMs - bounds.startMs) /
                  Math.max(1, bounds.endMs - bounds.startMs)) *
                100;
            }
          }
          const isCurrent = player.activeStage === stage.key;
          return (
            <button
              key={stage.key}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              title={stage.label}
              className={`v2-story-seg ${isCurrent ? 'current' : ''}`}
              onClick={() => {
                setWaitingCue(null);
                speech.stopListening();
                player.jumpToStage(stage.key);
              }}
            >
              <span className="v2-story-track">
                <span className="v2-story-fill" style={{ width: `${fillPct}%` }} />
              </span>
              <span className="v2-story-label">{stage.shortLabel.replace(/^\d+\.\s*/, '')}</span>
            </button>
          );
        })}
      </div>

      {/* Top Navigation, Active Voice Toggle & Theme Toggle */}
      <div className="v2-player-top">
        <button
          type="button"
          className="v2-glass-btn"
          onClick={() => {
            clearAutoResume();
            speech.stopListening();
            onBack();
          }}
        >
          <ArrowLeft size={16} />
          <span>Escenas</span>
        </button>

        <div className="v2-player-top-meta">
          {speech.supported && (
            <button
              type="button"
              className={`v2-glass-btn v2-voice-toggle ${voiceCheckEnabled ? 'active' : ''}`}
              onClick={() => {
                const next = !voiceCheckEnabled;
                setVoiceCheckEnabled(next);
                if (!next && waitingCue) {
                  resumeAfterCue(waitingCue);
                }
              }}
              title={
                voiceCheckEnabled
                  ? 'Pausa activa con evaluación de voz encendida'
                  : 'Modo solo escucha (sin pausar para micrófono)'
              }
            >
              {voiceCheckEnabled ? <Mic size={14} /> : <MicOff size={14} />}
              <span>{voiceCheckEnabled ? 'Voz ON' : 'Voz OFF'}</span>
            </button>
          )}

          <button
            type="button"
            className="v2-theme-icon-btn"
            onClick={onToggleTheme}
            aria-label="Cambiar entre Horizonte y Noche"
          >
            {theme === 'obsidian' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </div>

      {/* Title */}
      <div className="v2-player-title-block">
        <h2 className="v2-player-title">{timeline.titleEs}</h2>
        <span className={`v2-stage-status ${waitingCue || activeCue?.isPause ? 'speak' : ''}`}>
          {waitingCue ? (
            <>
              <Mic size={14} /> Te espero · Pronuncia en voz alta
            </>
          ) : activeCue?.isPause ? (
            <>
              <Mic size={14} /> ¡Tu turno! Repite en voz alta
            </>
          ) : (
            activeCue?.stageLabel ?? 'Listo para comenzar'
          )}
        </span>
      </div>

      {/* Dual Glass Ghost-Skull Companions + Waveform */}
      <AuraCompanions
        speaker={activeCue?.speaker ?? null}
        isPlaying={player.isPlaying || speech.status === 'listening'}
        isPause={Boolean(waitingCue || activeCue?.isPause)}
        pauseProgress={waitingCue ? 1 : pauseProgress}
      />

      {/* Compact Active Cue Strip */}
      <div className="v2-cue-glass">
        <p className="v2-focus-cue-label">
          {activeCue ? activeCue.label : 'Toca Play y disfruta sin mirar la pantalla'}
        </p>

        {activeCue?.stage === 'linking' && activeCue.linking?.meaningEs && (
          <p className="v2-linking-meaning-pill">
            Significa: <strong>{activeCue.linking.meaningEs}</strong>
          </p>
        )}

        <div className="v2-focus-actions">
          <button
            type="button"
            className={`v2-chip-btn ${peekOpen ? 'active' : ''}`}
            onClick={() => setPeekOpen((v) => !v)}
          >
            {peekOpen ? <EyeOff size={14} /> : <Eye size={14} />}
            <span>{peekOpen ? 'Cerrar apoyo' : 'Ver apoyo / linking'}</span>
          </button>

          {activeCue?.en && (
            <button
              type="button"
              className={`v2-chip-btn ${isBookmarked ? 'active' : ''}`}
              onClick={handleBookmark}
            >
              {isBookmarked ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
              <span>{isBookmarked ? 'Guardada' : 'Guardar'}</span>
            </button>
          )}

          {practiceCount > 0 && (
            <button
              type="button"
              className="v2-chip-btn"
              onClick={() => {
                player.pauseAudio();
                speech.stopListening();
                setWaitingCue(null);
                onOpenSummary(Object.values(attemptsRef.current));
              }}
            >
              <ClipboardList size={14} />
              <span>Resumen ({practiceCount})</span>
            </button>
          )}
        </div>
      </div>

      {/* Centered Full-Screen Blurred Voice Frequency Overlay */}
      {waitingCue && (() => {
        const cueRecord = attemptsByCue[waitingCue.id];
        const failedAttempts = cueRecord
          ? cueRecord.scores.filter((s) => s < 70).length
          : 0;
        const autoRevealText = failedAttempts >= 3;
        const showEnglishSupport = Boolean(waitingCue.en && (autoRevealText || revealTextForCue));
        const linkingMeaningEs =
          waitingCue.stage === 'linking'
            ? waitingCue.linking?.meaningEs ?? waitingPrevCue?.linking?.meaningEs ?? null
            : null;

        return (
          <div
            className="v2-voice-overlay"
            role="dialog"
            aria-modal="true"
            aria-label="Evaluación de pronunciación"
          >
            {/* Desktop top-right Skip button (>=1024px) */}
            <div className="v2-voice-skip-desktop">
              <button
                type="button"
                className="v2-glass-btn v2-voice-skip-btn"
                onClick={() => resumeAfterCue(waitingCue)}
              >
                <span>Saltar →</span>
              </button>
            </div>

            <div className="v2-voice-center">
              <span className="v2-voice-eyebrow">
                {speech.status === 'listening'
                  ? 'Escuchando tu voz...'
                  : speech.status === 'processing'
                    ? 'Procesando pronunciación...'
                    : lastEval
                      ? lastEval.passed
                        ? '¡Pronunciación aprobada!'
                        : 'Intenta de nuevo'
                      : 'Tu turno · Habla en inglés'}
              </span>

              {linkingMeaningEs ? (
                <>
                  <p className="v2-voice-prompt-es">&laquo;{linkingMeaningEs}&raquo;</p>
                  {waitingCue.es && (
                    <p className="v2-voice-context-es">En la frase: {waitingCue.es}</p>
                  )}
                </>
              ) : (
                waitingCue.es && <p className="v2-voice-prompt-es">{waitingCue.es}</p>
              )}

              {/* Progressive English text support: optional after 1st miss, auto-shown from 3rd miss */}
              {waitingCue.en && failedAttempts >= 1 && !lastEval?.passed && (
                <div className="v2-voice-support-wrap">
                  {showEnglishSupport ? (
                    <div className="v2-voice-target-box">
                      <span className="v2-voice-target-label">
                        {autoRevealText
                          ? `Apoyo en inglés (intento ${failedAttempts + 1})`
                          : 'Texto en inglés'}
                      </span>
                      <p className="v2-voice-target-en">{waitingCue.en}</p>
                    </div>
                  ) : null}
                  {!autoRevealText && (
                    <button
                      type="button"
                      className="v2-voice-peek-toggle"
                      onClick={() => setRevealTextForCue((prev) => !prev)}
                    >
                      {revealTextForCue ? <EyeOff size={14} /> : <Eye size={14} />}
                      <span>{revealTextForCue ? 'Ocultar texto' : 'Ver texto en inglés'}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Real-time Circular Harmonic Frequency Visualizer in the Center */}
              <CircularVoiceWave
                freqBarsRef={speech.freqBarsRef}
                isListening={speech.status === 'listening'}
                primaryColor={scene.accentHex}
                secondaryColor={scene.secondaryHex}
                statusColor={
                  lastEval ? (lastEval.passed ? '#10b981' : '#f59e0b') : undefined
                }
              >
                {lastEval ? (
                  <div className="v2-score-center">
                    {lastEval.passed && <CheckCircle2 size={24} className="v2-pass-icon" />}
                    <span className="v2-score-giant">{lastEval.score}%</span>
                    <span className="v2-score-caption">
                      {lastEval.passed ? '¡Bien!' : 'Meta 70%'}
                    </span>
                  </div>
                ) : (
                  <div className="v2-score-center">
                    <Mic
                      size={28}
                      className={`v2-core-mic ${speech.status === 'listening' ? 'active' : ''}`}
                    />
                    <span className="v2-score-caption">
                      {speech.status === 'listening' ? 'Habla' : 'Listo'}
                    </span>
                  </div>
                )}
              </CircularVoiceWave>

              {/* Live transcript while speaking */}
              {speech.interimText && !lastEval && (
                <p className="v2-voice-live-text">&quot;{speech.interimText}&quot;</p>
              )}

              {speech.errorMsg && <p className="v2-voice-error">{speech.errorMsg}</p>}

              {/* Detailed word breakdown + Gemini acoustic tip & Spanish-sound hint */}
              {lastEval && (
                <div className="v2-voice-feedback-card">
                  {lastEval.spokenText && (
                    <p className="v2-heard-line">
                      Escuché: <strong>&quot;{lastEval.spokenText}&quot;</strong>
                    </p>
                  )}

                  {lastEval.words.length > 0 && (
                    <div className="v2-eval-words">
                      {lastEval.words.map((w, i) => (
                        <span
                          key={`${w.word}-${i}`}
                          className={`v2-eval-word ${w.matched ? 'ok' : 'miss'}`}
                        >
                          {w.word}
                        </span>
                      ))}
                    </div>
                  )}

                  {lastEval.tipEs && <p className="v2-ai-tip">{lastEval.tipEs}</p>}

                  {!lastEval.passed && (
                    <div className="v2-phonetic-coach">
                      <span className="v2-peek-label">Cómo suena en español</span>
                      <p className="v2-peek-phonetic">
                        {waitingCue.linking?.spokenForm ||
                          waitingPrevCue?.linking?.spokenForm ||
                          waitingCue.phoneticHint ||
                          waitingPrevCue?.phoneticHint ||
                          waitingCue.en}
                      </p>
                      {(waitingCue.linking?.explanationEs ||
                        waitingPrevCue?.linking?.explanationEs) && (
                        <p className="v2-drill-tip">
                          {waitingCue.linking?.explanationEs ||
                            waitingPrevCue?.linking?.explanationEs}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* In-flow Action Row: Primary Mic/Retry + Mobile/Tablet Skip (zero overlap!) */}
              <div className="v2-voice-action-row">
                {!lastEval?.passed && speech.status !== 'processing' && (
                  <button
                    type="button"
                    className={`v2-mic-action-btn v2-mic-center-btn ${
                      speech.status === 'listening' ? 'listening' : ''
                    }`}
                    onClick={() =>
                      speech.status === 'listening'
                        ? speech.finishEarly()
                        : triggerMicForCue(waitingCue)
                    }
                  >
                    <Mic size={18} />
                    <span>
                      {speech.status === 'listening'
                        ? 'Evaluar ahora'
                        : lastEval
                          ? 'Intentar de nuevo'
                          : 'Hablar ahora'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  className="v2-glass-btn v2-voice-skip-btn v2-voice-skip-inline"
                  onClick={() => resumeAfterCue(waitingCue)}
                >
                  <span>Saltar →</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Peek Overlay Sheet */}
      {peekOpen && (
        <div
          className="v2-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Apoyo de significado y linking"
          onClick={() => setPeekOpen(false)}
        >
          <div className="v2-glass-panel v2-sheet-card" onClick={(e) => e.stopPropagation()}>
            <div className="v2-panel-header">
              <h3>Apoyo · {activeCue?.label ?? ''}</h3>
              <button
                type="button"
                className="v2-chip-btn"
                onClick={() => setPeekOpen(false)}
              >
                Cerrar
              </button>
            </div>
            <div className="v2-peek-box">
              {activeCue?.es && (
                <div className="v2-peek-row">
                  <span className="v2-peek-label">Sentido natural</span>
                  <p className="v2-peek-es">{activeCue.es}</p>
                </div>
              )}
              {activeCue?.phoneticHint && (
                <div className="v2-peek-row">
                  <span className="v2-peek-label">Cómo suena</span>
                  <p className="v2-peek-phonetic">{activeCue.phoneticHint}</p>
                </div>
              )}
              {activeCue?.linking && (
                <div className="v2-peek-row">
                  <span className="v2-peek-label">Linking · {activeCue.linking.chunk}</span>
                  {activeCue.linking.spokenForm && (
                    <p className="v2-peek-phonetic">→ {activeCue.linking.spokenForm}</p>
                  )}
                  {activeCue.linking.explanationEs && (
                    <p className="v2-peek-es">{activeCue.linking.explanationEs}</p>
                  )}
                </div>
              )}
              {activeCue?.words && (
                <div className="v2-peek-row">
                  <span className="v2-peek-label">Palabras separadas</span>
                  <div className="v2-word-chips">
                    {activeCue.words.map((w, i) => (
                      <span key={`${w}-${i}`} className="v2-word-chip">
                        {w}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {activeCue?.en && (
                <div className="v2-peek-row">
                  <span className="v2-peek-label">Inglés</span>
                  <p className="v2-peek-en">{activeCue.en}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Scrubbing Timeline */}
      <div className="v2-scrubber">
        <input
          type="range"
          min={0}
          max={Math.max(1, player.durationMs)}
          value={player.currentTimeMs}
          onChange={(e) => player.seekToMs(Number(e.target.value))}
          aria-label="Progreso de la sesión"
          style={{
            background: `linear-gradient(to right, var(--v2-accent) ${progressPct}%, var(--v2-track) ${progressPct}%)`,
          }}
        />
        <div className="v2-time-row">
          <span>{formatClock(player.currentTimeMs)}</span>
          <span>
            {player.activeCueIndex >= 0
              ? `Paso ${player.activeCueIndex + 1} / ${timeline.cues.length}`
              : ''}
          </span>
          <span>{formatClock(player.durationMs)}</span>
        </div>
      </div>

      {player.error && <p className="v2-error">{player.error}</p>}

      {/* VisionOS Frosted Glass Transport Controls */}
      <div className="v2-controls-main">
        <button
          type="button"
          className="v2-ctrl-btn"
          onClick={() => player.seekRelative(-5)}
          aria-label="Retroceder 5 segundos"
        >
          <span className="v2-ctrl-text">-5s</span>
        </button>

        <button
          type="button"
          className="v2-ctrl-btn"
          onClick={player.prevCue}
          aria-label="Frase anterior"
        >
          <SkipBack size={22} />
        </button>

        <button
          type="button"
          className="v2-play-btn"
          onClick={player.togglePlay}
          disabled={player.isLoading}
          aria-label={player.isPlaying ? 'Pausar' : 'Reproducir'}
        >
          {player.isPlaying ? <Pause size={30} /> : <Play size={30} />}
        </button>

        <button
          type="button"
          className="v2-ctrl-btn"
          onClick={player.nextCue}
          aria-label="Siguiente frase"
        >
          <SkipForward size={22} />
        </button>

        <button
          type="button"
          className="v2-ctrl-btn"
          onClick={() => player.seekRelative(5)}
          aria-label="Avanzar 5 segundos"
        >
          <span className="v2-ctrl-text">+5s</span>
        </button>
      </div>

      {/* Repeat Step + Speed Selector */}
      <div className="v2-controls-secondary">
        <button type="button" className="v2-glass-btn" onClick={player.repeatCue}>
          <RotateCcw size={15} />
          <span>Repetir</span>
        </button>

        <div className="v2-speed-group" role="group" aria-label="Velocidad de reproducción">
          <Gauge size={14} className="v2-speed-icon" />
          {PLAYBACK_SPEEDS.map((spd) => (
            <button
              key={spd}
              type="button"
              className={`v2-speed-btn ${player.playbackRate === spd ? 'active' : ''}`}
              onClick={() => player.setRate(spd)}
            >
              {spd}x
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
