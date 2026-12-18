import { useMemo, useState } from 'react';
import {
  Bookmark,
  CheckCircle2,
  Clock,
  Download,
  Headphones,
  Play,
  Trash2,
  WifiOff,
} from 'lucide-react';
import type { V2Catalog, V2CatalogItem, V2ProgressState } from '../types';

interface LibraryViewProps {
  catalog: V2Catalog;
  progress: V2ProgressState;
  offlineIds: Set<string>;
  downloadingId: string | null;
  onSelectLesson: (lesson: V2CatalogItem, startAtMs?: number) => void;
  onToggleOffline: (lesson: V2CatalogItem) => void;
  onRemoveBookmark: (bookmarkId: string) => void;
}

export default function LibraryView({
  catalog,
  progress,
  offlineIds,
  downloadingId,
  onSelectLesson,
  onToggleOffline,
  onRemoveBookmark,
}: LibraryViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [showBookmarks, setShowBookmarks] = useState(false);

  const recommended = useMemo(() => {
    const nextUnfinished = catalog.lessons.find(
      (lesson) => !progress.completedIds.includes(lesson.id)
    );
    return nextUnfinished ?? catalog.lessons[0] ?? null;
  }, [catalog.lessons, progress.completedIds]);

  const filteredLessons = useMemo(() => {
    if (selectedCategory === 'all') return catalog.lessons;
    return catalog.lessons.filter((l) => l.category === selectedCategory);
  }, [catalog.lessons, selectedCategory]);

  const formatMin = (sec: number) => `${Math.max(1, Math.round(sec / 60))} min`;

  return (
    <div className="v2-library">
      {/* Progress Strip */}
      <div className="v2-stats-row">
        <div className="v2-stat-card">
          <span className="v2-stat-val">
            {progress.completedIds.length}/{catalog.lessonCount}
          </span>
          <span className="v2-stat-label">Conversaciones</span>
        </div>
        <div className="v2-stat-card">
          <span className="v2-stat-val">{progress.totalMinutesPracticed} min</span>
          <span className="v2-stat-label">Escucha activa</span>
        </div>
        <button
          type="button"
          className={`v2-stat-card v2-stat-btn ${showBookmarks ? 'active' : ''}`}
          onClick={() => setShowBookmarks((v) => !v)}
        >
          <span className="v2-stat-val">{progress.bookmarks.length}</span>
          <span className="v2-stat-label">Guardadas</span>
        </button>
      </div>

      {/* Bookmarks Drawer */}
      {showBookmarks && (
        <section className="v2-bookmarks-panel">
          <div className="v2-panel-header">
            <h3>
              <Bookmark size={16} /> Frases guardadas para repaso
            </h3>
          </div>
          {progress.bookmarks.length === 0 ? (
            <p className="v2-muted">
              Aún no has guardado frases. Toca &quot;Guardar frase&quot; en el reproductor cuando
              quieras repasar alguna expresión.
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
                      onClick={() => lesson && onSelectLesson(lesson, bm.startMs)}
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
      )}

      {/* 1-Tap Hero Recommended Session */}
      {recommended && (
        <section className="v2-hero-card">
          <div className="v2-hero-eyebrow">
            <Headphones size={15} />
            <span>Siguiente sesión manos libres · {recommended.categoryLabel}</span>
          </div>
          <h2 className="v2-hero-title">{recommended.titleEs}</h2>
          <p className="v2-hero-desc">{recommended.summaryEs}</p>
          <div className="v2-hero-meta">
            <span>
              <Clock size={14} /> {formatMin(recommended.durationSec)}
            </span>
            <span>{recommended.newChunks.slice(0, 3).join(' · ')}</span>
          </div>
          <button
            type="button"
            className="v2-hero-play"
            onClick={() => onSelectLesson(recommended)}
          >
            <Play size={20} />
            <span>
              {(progress.positionsMs[recommended.id] ?? 0) > 5000
                ? 'Continuar sesión'
                : 'Empezar sesión ahora'}
            </span>
          </button>
        </section>
      )}

      {/* Category Filter Chips */}
      <div className="v2-cat-row" role="tablist" aria-label="Categorías cotidianas">
        <button
          type="button"
          className={`v2-cat-chip ${selectedCategory === 'all' ? 'active' : ''}`}
          onClick={() => setSelectedCategory('all')}
        >
          Todas ({catalog.lessonCount})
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

      {/* Lesson Cards */}
      <div className="v2-lesson-list">
        {filteredLessons.map((lesson) => {
          const isDone = progress.completedIds.includes(lesson.id);
          const savedMs = progress.positionsMs[lesson.id] ?? 0;
          const isOffline = offlineIds.has(lesson.id);
          const isDownloading = downloadingId === lesson.id;

          return (
            <article key={lesson.id} className={`v2-lesson-card ${isDone ? 'done' : ''}`}>
              <button
                type="button"
                className="v2-lesson-open"
                onClick={() => onSelectLesson(lesson)}
              >
                <div className="v2-lesson-head">
                  <span className="v2-lesson-num">
                    #{lesson.order} · {lesson.categoryLabel}
                  </span>
                  <span className="v2-lesson-dur">
                    {isDone && <CheckCircle2 size={14} className="v2-done-icon" />}
                    {formatMin(lesson.durationSec)}
                  </span>
                </div>
                <h3 className="v2-lesson-title">{lesson.titleEs}</h3>
                <p className="v2-lesson-summary">{lesson.summaryEs}</p>
                {savedMs > 5000 && !isDone && (
                  <span className="v2-resume-tag">En progreso · continuar</span>
                )}
              </button>

              <div className="v2-lesson-foot">
                <div className="v2-chunk-tags">
                  {lesson.newChunks.slice(0, 3).map((ch) => (
                    <span key={ch} className="v2-chunk-tag">
                      {ch}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  className={`v2-offline-btn ${isOffline ? 'cached' : ''}`}
                  onClick={() => onToggleOffline(lesson)}
                  disabled={isDownloading}
                  title={isOffline ? 'Disponible sin internet' : 'Descargar para escuchar offline'}
                >
                  {isOffline ? <WifiOff size={14} /> : <Download size={14} />}
                  <span>
                    {isDownloading ? 'Bajando...' : isOffline ? 'Offline listo' : 'Offline'}
                  </span>
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
