import { useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Eye,
  EyeOff,
  Gauge,
  Headphones,
  Mic,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import type { PlaybackSpeed, V2Bookmark, V2Timeline } from '../types';
import { V2_STAGES, formatClock } from '../lib/timeline';
import { PLAYBACK_SPEEDS, useAudioLessonPlayer } from '../hooks/useAudioLessonPlayer';

interface HandsFreePlayerProps {
  timeline: V2Timeline;
  initialTimeMs: number;
  initialRate: PlaybackSpeed;
  bookmarks: V2Bookmark[];
  onBack: () => void;
  onSavePosition: (lessonId: string, timeMs: number) => void;
  onSaveRate: (rate: PlaybackSpeed) => void;
  onCompleted: (lessonId: string, durationSec: number) => void;
  onToggleBookmark: (bookmark: V2Bookmark) => void;
}

export default function HandsFreePlayer({
  timeline,
  initialTimeMs,
  initialRate,
  bookmarks,
  onBack,
  onSavePosition,
  onSaveRate,
  onCompleted,
  onToggleBookmark,
}: HandsFreePlayerProps) {
  // Audio-only by default: hide English spelling so orthography doesn't interfere
  const [peekOpen, setPeekOpen] = useState(false);

  const player = useAudioLessonPlayer({
    timeline,
    initialTimeMs,
    initialRate,
    onSavePosition,
    onSaveRate,
    onCompleted,
  });

  const activeCue = player.activeCue;
  const bookmarkId = activeCue?.en ? `${timeline.id}:${activeCue.id}` : null;
  const isBookmarked = bookmarkId ? bookmarks.some((b) => b.id === bookmarkId) : false;

  const progressPct =
    player.durationMs > 0 ? Math.min(100, (player.currentTimeMs / player.durationMs) * 100) : 0;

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
    <section className="v2-player" aria-label="Reproductor manos libres">
      <audio ref={player.audioRef} preload="metadata" playsInline />

      <div className="v2-player-top">
        <button type="button" className="v2-icon-btn" onClick={onBack}>
          <ArrowLeft size={18} />
          <span>Biblioteca</span>
        </button>
        <span className="v2-pill-cat">
          Sesión {timeline.order} · {timeline.categoryLabel}
        </span>
      </div>

      <div className="v2-player-title-block">
        <h2 className="v2-player-title">{timeline.titleEs}</h2>
        <p className="v2-player-sub">{timeline.summaryEs}</p>
      </div>

      {/* Stage Navigation Pills */}
      <div className="v2-stages" role="tablist" aria-label="Etapas de la sesión">
        {V2_STAGES.map((stage) => {
          const active = player.activeStage === stage.key;
          return (
            <button
              key={stage.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`v2-stage-pill ${active ? 'active' : ''}`}
              onClick={() => player.jumpToStage(stage.key)}
            >
              {stage.shortLabel}
            </button>
          );
        })}
      </div>

      {/* Hands-Free Visual Focus Area */}
      <div className={`v2-focus-card ${activeCue?.isPause ? 'v2-focus-speak' : ''}`}>
        <div className="v2-focus-badge">
          {activeCue?.isPause ? (
            <>
              <Mic size={16} />
              <span>¡Tu turno! Repite en voz alta</span>
            </>
          ) : (
            <>
              <Headphones size={16} />
              <span>{activeCue ? activeCue.stageLabel : 'Listo para empezar'}</span>
            </>
          )}
        </div>

        <p className="v2-focus-cue-label">
          {activeCue ? activeCue.label : 'Toca Play y guarda la pantalla'}
        </p>

        {/* Audio-only hint vs Peek */}
        {!peekOpen ? (
          <p className="v2-audio-only-note">
            Modo solo audio activo · Entrena tu oído sin depender de la escritura.
          </p>
        ) : (
          <div className="v2-peek-box">
            {activeCue?.es && (
              <div className="v2-peek-row">
                <span className="v2-peek-label">Sentido</span>
                <p className="v2-peek-es">{activeCue.es}</p>
              </div>
            )}
            {activeCue?.phoneticHint && (
              <div className="v2-peek-row">
                <span className="v2-peek-label">Cómo suena (guía)</span>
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
                <span className="v2-peek-label">Separación de palabras</span>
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
                <span className="v2-peek-label">Frase en inglés</span>
                <p className="v2-peek-en">{activeCue.en}</p>
              </div>
            )}
          </div>
        )}

        <div className="v2-focus-actions">
          <button
            type="button"
            className="v2-chip-btn"
            onClick={() => setPeekOpen((v) => !v)}
          >
            {peekOpen ? <EyeOff size={15} /> : <Eye size={15} />}
            <span>{peekOpen ? 'Ocultar texto' : 'Ver apoyo / linking'}</span>
          </button>

          {activeCue?.en && (
            <button
              type="button"
              className={`v2-chip-btn ${isBookmarked ? 'active' : ''}`}
              onClick={handleBookmark}
            >
              {isBookmarked ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
              <span>{isBookmarked ? 'Guardada' : 'Guardar frase'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Scrubbing Progress Bar */}
      <div className="v2-scrubber">
        <input
          type="range"
          min={0}
          max={Math.max(1, player.durationMs)}
          value={player.currentTimeMs}
          onChange={(e) => player.seekToMs(Number(e.target.value))}
          aria-label="Progreso de la sesión"
          style={{
            background: `linear-gradient(to right, var(--accent) ${progressPct}%, var(--surface-elevated) ${progressPct}%)`,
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

      {/* Oversized Thumb-Friendly Transport Controls */}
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
          <SkipBack size={24} />
        </button>

        <button
          type="button"
          className="v2-play-btn"
          onClick={player.togglePlay}
          disabled={player.isLoading}
          aria-label={player.isPlaying ? 'Pausar' : 'Reproducir'}
        >
          {player.isPlaying ? <Pause size={32} /> : <Play size={32} />}
        </button>

        <button
          type="button"
          className="v2-ctrl-btn"
          onClick={player.nextCue}
          aria-label="Siguiente frase"
        >
          <SkipForward size={24} />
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

      {/* Secondary Controls: Repeat Cue + Playback Speed */}
      <div className="v2-controls-secondary">
        <button type="button" className="v2-secondary-btn" onClick={player.repeatCue}>
          <RotateCcw size={16} />
          <span>Repetir paso</span>
        </button>

        <div className="v2-speed-group" role="group" aria-label="Velocidad de reproducción">
          <Gauge size={15} className="v2-speed-icon" />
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
