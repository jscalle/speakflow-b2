import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Eye,
  EyeOff,
  Gauge,
  Mic,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sun,
} from 'lucide-react';
import type { PlaybackSpeed, V2Bookmark, V2Stage, V2Timeline } from '../types';
import type { V2VisualTheme } from '../lib/storage';
import { getSceneTheme } from '../lib/scenes';
import { V2_STAGES, formatClock } from '../lib/timeline';
import { PLAYBACK_SPEEDS, useAudioLessonPlayer } from '../hooks/useAudioLessonPlayer';
import AuraCompanions from './AuraCompanions';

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
  onCompleted: (lessonId: string, durationSec: number) => void;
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
  onListenSeconds,
  onToggleBookmark,
}: HandsFreePlayerProps) {
  const [peekOpen, setPeekOpen] = useState(false);

  const player = useAudioLessonPlayer({
    timeline,
    initialTimeMs,
    initialRate,
    onSavePosition,
    onSaveRate,
    onCompleted,
    onListenSeconds,
  });

  const activeCue = player.activeCue;
  const bookmarkId = activeCue?.en ? `${timeline.id}:${activeCue.id}` : null;
  const isBookmarked = bookmarkId ? bookmarks.some((b) => b.id === bookmarkId) : false;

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
  const auraMode = activeCue?.isPause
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
              onClick={() => player.jumpToStage(stage.key)}
            >
              <span className="v2-story-track">
                <span className="v2-story-fill" style={{ width: `${fillPct}%` }} />
              </span>
              <span className="v2-story-label">{stage.shortLabel.replace(/^\d+\.\s*/, '')}</span>
            </button>
          );
        })}
      </div>

      {/* Top Navigation & Theme Toggle */}
      <div className="v2-player-top">
        <button type="button" className="v2-glass-btn" onClick={onBack}>
          <ArrowLeft size={16} />
          <span>Escenas</span>
        </button>

        <div className="v2-player-top-meta">
          <span className="v2-pill-cat">
            #{timeline.order} · {timeline.categoryLabel}
          </span>
          <button
            type="button"
            className="v2-theme-icon-btn"
            onClick={onToggleTheme}
            aria-label="Cambiar entre Obsidiana y Perla"
            title={theme === 'obsidian' ? 'Cambiar a Perla claro' : 'Cambiar a Obsidiana oscuro'}
          >
            {theme === 'obsidian' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </div>

      {/* Title */}
      <div className="v2-player-title-block">
        <h2 className="v2-player-title">{timeline.titleEs}</h2>
        <span className={`v2-stage-status ${activeCue?.isPause ? 'speak' : ''}`}>
          {activeCue?.isPause ? (
            <>
              <Mic size={14} /> ¡Tu turno! Repite en voz alta
            </>
          ) : (
            activeCue?.stageLabel ?? 'Listo para comenzar'
          )}
        </span>
      </div>

      {/* VisionOS Dual Liquid-Aura Voice Orbs + Waveform */}
      <AuraCompanions
        speaker={activeCue?.speaker ?? null}
        isPlaying={player.isPlaying}
        isPause={Boolean(activeCue?.isPause)}
        pauseProgress={pauseProgress}
      />

      {/* Compact Active Cue Strip */}
      <div className="v2-cue-glass">
        <p className="v2-focus-cue-label">
          {activeCue ? activeCue.label : 'Toca Play y disfruta sin mirar la pantalla'}
        </p>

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
        </div>
      </div>

      {/* Peek Overlay Sheet (keeps player strictly 100dvh without scrolling) */}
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
