import { useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Download,
  Play,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type { V2Catalog, V2CatalogItem, V2ProgressState } from '../types';
import type { V2VisualTheme } from '../lib/storage';
import { getSceneTheme } from '../lib/scenes';
import DailyFitnessRing, { type SyncStatus } from './DailyFitnessRing';

interface LibraryViewProps {
  catalog: V2Catalog;
  progress: V2ProgressState;
  todayMinutes: number;
  streakDays: number;
  syncStatus: SyncStatus;
  theme: V2VisualTheme;
  offlineIds: Set<string>;
  downloadingId: string | null;
  onSelectLesson: (lesson: V2CatalogItem, startAtMs?: number) => void;
  onToggleOffline: (lesson: V2CatalogItem) => void;
  onRemoveBookmark: (bookmarkId: string) => void;
}

function SceneArtwork({ accent, secondary }: { accent: string; secondary: string }) {
  return (
    <svg className="v2-scene-art" viewBox="0 0 320 180" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <radialGradient id={`g-${accent.slice(1)}`} cx="24%" cy="22%" r="65%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.48" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`g-${secondary.slice(1)}`} cx="82%" cy="76%" r="62%">
          <stop offset="0%" stopColor={secondary} stopOpacity="0.42" />
          <stop offset="100%" stopColor={secondary} stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="80" cy="48" r="110" fill={`url(#g-${accent.slice(1)})`} />
      <circle cx="255" cy="135" r="105" fill={`url(#g-${secondary.slice(1)})`} />
      <circle
        cx="248"
        cy="48"
        r="34"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.14"
        strokeWidth="1"
      />
      <circle
        cx="248"
        cy="48"
        r="54"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.08"
        strokeWidth="1"
      />
      <path
        d="M0 142 Q 85 114, 165 138 T 320 124 L 320 180 L 0 180 Z"
        fill="currentColor"
        fillOpacity="0.06"
      />
    </svg>
  );
}

export default function LibraryView({
  catalog,
  progress,
  todayMinutes,
  streakDays,
  syncStatus,
  theme,
  offlineIds,
  downloadingId,
  onSelectLesson,
  onToggleOffline,
  onRemoveBookmark,
}: LibraryViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [showBookmarks, setShowBookmarks] = useState(false);

  const orderedFeed = useMemo(() => {
    const base =
      selectedCategory === 'all'
        ? catalog.lessons
        : catalog.lessons.filter((l) => l.category === selectedCategory);
    // Surface uncompleted lessons first so the swipeable feed always starts fresh
    const uncompleted = base.filter((l) => !progress.completedIds.includes(l.id));
    const completed = base.filter((l) => progress.completedIds.includes(l.id));
    return [...uncompleted, ...completed];
  }, [catalog.lessons, selectedCategory, progress.completedIds]);

  const formatMin = (sec: number) => `${Math.max(1, Math.round(sec / 60))} min`;

  return (
    <div className="v2-library">
      {/* Apple Fitness-style Daily Ring + Unified Streak */}
      <DailyFitnessRing
        todayMinutes={todayMinutes}
        streakDays={streakDays}
        syncStatus={syncStatus}
        completedCount={progress.completedIds.length}
        totalCount={catalog.lessonCount}
        bookmarkCount={progress.bookmarks.length}
        showBookmarks={showBookmarks}
        onToggleBookmarks={() => setShowBookmarks((v) => !v)}
      />

      {/* Bookmarks Overlay Sheet (no vertical page scroll) */}
      {showBookmarks && (
        <div
          className="v2-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Frases guardadas"
          onClick={() => setShowBookmarks(false)}
        >
          <section
            className="v2-glass-panel v2-sheet-card"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="v2-panel-header">
              <h3>
                <Bookmark size={15} /> Frases guardadas
              </h3>
              <button
                type="button"
                className="v2-chip-btn"
                onClick={() => setShowBookmarks(false)}
              >
                Cerrar
              </button>
            </div>
            {progress.bookmarks.length === 0 ? (
              <p className="v2-muted">
                Aún no has guardado frases. Toca &quot;Guardar&quot; dentro del reproductor para
                crear tu lista personal.
              </p>
            ) : (
              <div className="v2-bookmark-list">
                {progress.bookmarks.map((bm) => {
                  const lesson = catalog.lessons.find((l) => l.id === bm.lessonId);
                  return (
                    <div key={bm.id} className="v2-bookmark-item">
                      <button
                        type="button"
                        className="v2-bookmark-main"
                        onClick={() => {
                          setShowBookmarks(false);
                          if (lesson) onSelectLesson(lesson, bm.startMs);
                        }}
                      >
                        <span className="v2-bm-en">{bm.en}</span>
                        {bm.phoneticHint && <span className="v2-bm-ph">{bm.phoneticHint}</span>}
                        {bm.es && <span className="v2-bm-es">{bm.es}</span>}
                      </button>
                      <button
                        type="button"
                        className="v2-trash-btn"
                        onClick={() => onRemoveBookmark(bm.id)}
                        aria-label="Eliminar frase guardada"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Category Filter Chips */}
      <div className="v2-cat-row" role="tablist" aria-label="Escenarios cotidianos">
        <button
          type="button"
          className={`v2-cat-chip ${selectedCategory === 'all' ? 'active' : ''}`}
          onClick={() => setSelectedCategory('all')}
        >
          Todas
        </button>
        {catalog.categories.map((cat) => (
          <button
            key={cat.key}
            type="button"
            className={`v2-cat-chip ${selectedCategory === cat.key ? 'active' : ''}`}
            onClick={() => setSelectedCategory(cat.key)}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Swipeable Visual Scene Cards (Clean TikTok / Apple VisionOS Feed) */}
      <div className="v2-feed-header">
        <span className="v2-feed-label">Desliza para elegir escena</span>
        <span className="v2-feed-count">{orderedFeed.length} disponibles</span>
      </div>

      <div className="v2-scene-carousel" role="region" aria-label="Escenas visuales recomendadas">
        {orderedFeed.map((lesson) => {
          const scene = getSceneTheme(lesson.category);
          const isDone = progress.completedIds.includes(lesson.id);
          const savedMs = progress.positionsMs[lesson.id] ?? 0;
          const isOffline = offlineIds.has(lesson.id);
          const isDownloading = downloadingId === lesson.id;
          const bg = theme === 'pearl' ? scene.gradientPearl : scene.gradientObsidian;

          return (
            <article
              key={lesson.id}
              className="v2-scene-card"
              style={{ background: bg }}
            >
              <SceneArtwork accent={scene.accentHex} secondary={scene.secondaryHex} />

              <div className="v2-scene-top">
                <span className="v2-scene-badge">
                  {lesson.categoryLabel} · {scene.taglineEs}
                </span>
                <button
                  type="button"
                  className={`v2-scene-offline ${isOffline ? 'cached' : ''}`}
                  onClick={() => onToggleOffline(lesson)}
                  disabled={isDownloading}
                  aria-label={isOffline ? 'Guardado offline' : 'Descargar offline'}
                >
                  {isOffline ? <WifiOff size={14} /> : <Download size={14} />}
                </button>
              </div>

              <div className="v2-scene-orbs-preview" aria-hidden="true">
                {[
                  { key: 'a', color: scene.accentHex, cls: 'v2-mini-companion-a' },
                  { key: 'b', color: scene.secondaryHex, cls: 'v2-mini-companion-b' },
                ].map((mini) => (
                  <div
                    key={mini.key}
                    className={`v2-mini-companion ${mini.cls}`}
                    style={{ '--orb-c': mini.color } as React.CSSProperties}
                  >
                    <svg viewBox="0 0 130 140" fill="none">
                      <defs>
                        <clipPath id={`mc-${mini.key}-${lesson.id}`}>
                          <path d="M65 18 C36 18 21 38 21 67 C21 86 25 101 29 112 C31 116 33 115 36 110 C40 103 46 104 51 113 C55 120 60 120 64 112 C69 104 75 104 80 113 C84 120 89 119 93 111 C97 104 102 105 106 111 C108 114 110 112 110 106 C111 94 110 80 110 67 C110 38 94 18 65 18 Z" />
                        </clipPath>
                        <radialGradient id={`ms-${mini.key}-${lesson.id}`} cx="50%" cy="50%" r="50%">
                          <stop offset="0%" stopColor="var(--orb-c)" stopOpacity="0.96" />
                          <stop offset="65%" stopColor="var(--orb-c)" stopOpacity="0.68" />
                          <stop offset="100%" stopColor="var(--orb-c)" stopOpacity="0" />
                        </radialGradient>
                      </defs>
                      <path
                        d="M65 10 C31 10 13 33 13 67 C13 88 18 106 23 119 C26 126 32 126 36 118 C40 110 44 111 49 122 C53 131 61 131 66 121 C71 111 75 111 80 122 C85 131 92 130 96 120 C100 111 104 112 108 119 C112 125 116 122 117 113 C119 98 117 82 117 67 C117 33 99 10 65 10 Z"
                        fill="rgba(8,10,18,0.52)"
                      />
                      <g clipPath={`url(#mc-${mini.key}-${lesson.id})`}>
                        <ellipse cx="56" cy="64" rx="46" ry="44" fill={`url(#ms-${mini.key}-${lesson.id})`} />
                        <ellipse cx="78" cy="64" rx="40" ry="38" fill={`url(#ms-${mini.key}-${lesson.id})`} opacity="0.82" />
                        <ellipse cx="65" cy="100" rx="38" ry="26" fill={`url(#ms-${mini.key}-${lesson.id})`} opacity="0.78" />
                      </g>
                      <path
                        d="M65 10 C31 10 13 33 13 67 C13 88 18 106 23 119 C26 126 32 126 36 118 C40 110 44 111 49 122 C53 131 61 131 66 121 C71 111 75 111 80 122 C85 131 92 130 96 120 C100 111 104 112 108 119 C112 125 116 122 117 113 C119 98 117 82 117 67 C117 33 99 10 65 10 Z"
                        fill="rgba(255,255,255,0.14)"
                        stroke="rgba(255,255,255,0.58)"
                        strokeWidth="1.6"
                      />
                      <path
                        d="M72 15 C94 19, 108 35, 110 56 C103 39, 90 27, 70 21 Z"
                        fill="#ffffff"
                        opacity="0.5"
                      />
                      <path
                        className="v2-mini-eye"
                        d="M35 45 L53 67 M53 45 L35 67"
                        stroke="#ffffff"
                        strokeWidth="7.5"
                        strokeLinecap="round"
                      />
                      <ellipse
                        className="v2-mini-eye"
                        cx="82"
                        cy="56"
                        rx="12.5"
                        ry="18"
                        fill="#ffffff"
                        fillOpacity="0.9"
                      />
                      <rect x="44" y="85" width="7" height="18" rx="3.5" fill="#ffffff" fillOpacity="0.82" />
                      <rect x="59" y="86" width="7" height="19" rx="3.5" fill="#ffffff" fillOpacity="0.82" />
                      <rect x="74" y="85" width="7" height="18" rx="3.5" fill="#ffffff" fillOpacity="0.82" />
                    </svg>
                  </div>
                ))}
              </div>

              <div className="v2-scene-bottom">
                <div className="v2-scene-meta">
                  <span>
                    <Clock size={12} /> {formatMin(lesson.durationSec)}
                  </span>
                  {isDone && (
                    <span className="v2-scene-done">
                      <CheckCircle2 size={12} /> Completada
                    </span>
                  )}
                  {!isDone && savedMs > 5000 && (
                    <span className="v2-scene-resume">En progreso</span>
                  )}
                </div>

                <h2 className="v2-scene-title">{lesson.titleEs}</h2>
                <p className="v2-scene-desc">{lesson.summaryEs}</p>

                <div className="v2-scene-chunks">
                  {lesson.newChunks.slice(0, 3).map((ch) => (
                    <span key={ch} className="v2-scene-chunk">
                      {ch}
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  className="v2-scene-play-btn"
                  style={
                    {
                      background: scene.buttonBg,
                      color: scene.buttonInk,
                      boxShadow: `0 10px 22px ${scene.buttonGlow}`,
                    } as React.CSSProperties
                  }
                  onClick={() => onSelectLesson(lesson)}
                >
                  <Play size={18} />
                  <span>{savedMs > 5000 && !isDone ? 'Continuar escena' : 'Escuchar ahora'}</span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
