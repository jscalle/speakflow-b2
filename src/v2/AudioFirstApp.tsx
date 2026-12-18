import { useCallback, useEffect, useState } from 'react';
import { Headphones } from 'lucide-react';
import type {
  PlaybackSpeed,
  V2Bookmark,
  V2Catalog,
  V2CatalogItem,
  V2ProgressState,
  V2Timeline,
} from './types';
import {
  downloadLessonOffline,
  getOfflineCachedLessonIds,
  loadV2Progress,
  markLessonCompleted,
  removeBookmark,
  removeLessonOffline,
  saveLessonPosition,
  savePlaybackSpeed,
  toggleBookmark,
} from './lib/storage';
import LibraryView from './components/LibraryView';
import HandsFreePlayer from './components/HandsFreePlayer';
import './v2.css';

export default function AudioFirstApp() {
  const [catalog, setCatalog] = useState<V2Catalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [activeTimeline, setActiveTimeline] = useState<V2Timeline | null>(null);
  const [overrideStartMs, setOverrideStartMs] = useState<number | null>(null);
  const [loadingLesson, setLoadingLesson] = useState(false);

  const [progress, setProgress] = useState<V2ProgressState>(() => loadV2Progress());
  const [offlineIds, setOfflineIds] = useState<Set<string>>(new Set());
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/data/v2/catalog.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<V2Catalog>;
      })
      .then(async (data) => {
        if (cancelled) return;
        setCatalog(data);
        const cached = await getOfflineCachedLessonIds(data.lessons);
        if (!cancelled) setOfflineIds(cached);
      })
      .catch(() => {
        if (!cancelled) {
          setCatalogError(
            'No se encontró la biblioteca de audio. Ejecuta `npm run generate:v2` para generar las sesiones.'
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSelectLesson = useCallback(async (lesson: V2CatalogItem, startAtMs?: number) => {
    setLoadingLesson(true);
    try {
      const res = await fetch(lesson.timelineUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const tl = (await res.json()) as V2Timeline;
      setOverrideStartMs(typeof startAtMs === 'number' ? startAtMs : null);
      setActiveTimeline(tl);
    } catch {
      setCatalogError('No se pudo abrir esta conversación. Verifica tu conexión o descárgala offline.');
    } finally {
      setLoadingLesson(false);
    }
  }, []);

  const handleSavePosition = useCallback((lessonId: string, timeMs: number) => {
    setProgress(saveLessonPosition(lessonId, timeMs));
  }, []);

  const handleSaveRate = useCallback((rate: PlaybackSpeed) => {
    setProgress(savePlaybackSpeed(rate));
  }, []);

  const handleCompleted = useCallback((lessonId: string, durationSec: number) => {
    setProgress(markLessonCompleted(lessonId, durationSec));
  }, []);

  const handleToggleBookmark = useCallback((bm: V2Bookmark) => {
    setProgress(toggleBookmark(bm));
  }, []);

  const handleRemoveBookmark = useCallback((bmId: string) => {
    setProgress(removeBookmark(bmId));
  }, []);

  const handleToggleOffline = useCallback(
    async (lesson: V2CatalogItem) => {
      setDownloadingId(lesson.id);
      try {
        if (offlineIds.has(lesson.id)) {
          await removeLessonOffline(lesson);
          setOfflineIds((prev) => {
            const next = new Set(prev);
            next.delete(lesson.id);
            return next;
          });
        } else {
          await downloadLessonOffline(lesson);
          setOfflineIds((prev) => new Set(prev).add(lesson.id));
        }
      } catch {
        setCatalogError('No se pudo guardar el audio offline en este navegador.');
      } finally {
        setDownloadingId(null);
      }
    },
    [offlineIds]
  );

  return (
    <main className="app-shell v2-shell">
      {!activeTimeline && (
        <header className="v2-header">
          <div className="v2-brand">
            <span className="v2-brand-badge">
              <Headphones size={16} /> Audio-First
            </span>
            <h1>SpeakFlow Everyday</h1>
            <p>Escucha y habla cotidiana · 12–15 min con audífonos, sin depender de escritura.</p>
          </div>
        </header>
      )}

      {catalogError && <div className="v2-error-banner">{catalogError}</div>}

      {loadingLesson && <p className="v2-loading">Cargando sesión de audio...</p>}

      {!loadingLesson && activeTimeline ? (
        <HandsFreePlayer
          timeline={activeTimeline}
          initialTimeMs={
            overrideStartMs !== null
              ? overrideStartMs
              : progress.positionsMs[activeTimeline.id] ?? 0
          }
          initialRate={progress.playbackRate}
          bookmarks={progress.bookmarks}
          onBack={() => {
            setActiveTimeline(null);
            setOverrideStartMs(null);
          }}
          onSavePosition={handleSavePosition}
          onSaveRate={handleSaveRate}
          onCompleted={handleCompleted}
          onToggleBookmark={handleToggleBookmark}
        />
      ) : catalog ? (
        <LibraryView
          catalog={catalog}
          progress={progress}
          offlineIds={offlineIds}
          downloadingId={downloadingId}
          onSelectLesson={handleSelectLesson}
          onToggleOffline={handleToggleOffline}
          onRemoveBookmark={handleRemoveBookmark}
        />
      ) : !catalogError ? (
        <p className="v2-loading">Cargando biblioteca de conversaciones...</p>
      ) : null}
    </main>
  );
}
