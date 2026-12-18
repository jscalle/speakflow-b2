import { useCallback, useEffect, useState } from 'react';
import { Headphones, Moon, Sun } from 'lucide-react';
import type {
  PlaybackSpeed,
  V2Bookmark,
  V2Catalog,
  V2CatalogItem,
  V2ProgressState,
  V2Timeline,
} from './types';
import {
  type V2VisualTheme,
  addTodaySeconds,
  downloadLessonOffline,
  getOfflineCachedLessonIds,
  loadTodayMinutes,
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
import AmbientBackdrop from './components/AmbientBackdrop';
import './v2.css';

interface AudioFirstAppProps {
  theme: V2VisualTheme;
  onToggleTheme: () => void;
}

export default function AudioFirstApp({ theme, onToggleTheme }: AudioFirstAppProps) {
  const [catalog, setCatalog] = useState<V2Catalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [activeTimeline, setActiveTimeline] = useState<V2Timeline | null>(null);
  const [overrideStartMs, setOverrideStartMs] = useState<number | null>(null);
  const [loadingLesson, setLoadingLesson] = useState(false);

  const [progress, setProgress] = useState<V2ProgressState>(() => loadV2Progress());
  const [todayMinutes, setTodayMinutes] = useState<number>(() => loadTodayMinutes());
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
      setCatalogError('No se pudo abrir esta escena. Verifica tu conexión o descárgala offline.');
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

  const handleListenSeconds = useCallback((seconds: number) => {
    setTodayMinutes(addTodaySeconds(seconds));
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
    <div className="v2-canvas" data-v2-theme={theme}>
      <AmbientBackdrop theme={theme} />
      <main className="app-shell v2-shell">
        {!activeTimeline && (
          <header className="v2-header">
            <div className="v2-header-row">
              <div className="v2-brand">
                <h1>SpeakFlow</h1>
                <span className="v2-brand-badge">
                  <Headphones size={12} /> Audio-First
                </span>
              </div>

              <button
                type="button"
                className="v2-theme-toggle"
                onClick={onToggleTheme}
                aria-label="Cambiar tema visual entre Obsidiana y Perla"
              >
                {theme === 'obsidian' ? (
                  <>
                    <Sun size={14} />
                    <span>Horizonte</span>
                  </>
                ) : (
                  <>
                    <Moon size={14} />
                    <span>Noche</span>
                  </>
                )}
              </button>
            </div>
          </header>
        )}

        {catalogError && <div className="v2-error-banner">{catalogError}</div>}

        {loadingLesson && <p className="v2-loading">Preparando escena de audio...</p>}

        {!loadingLesson && activeTimeline ? (
          <HandsFreePlayer
            timeline={activeTimeline}
            initialTimeMs={
              overrideStartMs !== null
                ? overrideStartMs
                : progress.positionsMs[activeTimeline.id] ?? 0
            }
            initialRate={progress.playbackRate}
            theme={theme}
            bookmarks={progress.bookmarks}
            onBack={() => {
              setActiveTimeline(null);
              setOverrideStartMs(null);
            }}
            onToggleTheme={onToggleTheme}
            onSavePosition={handleSavePosition}
            onSaveRate={handleSaveRate}
            onCompleted={handleCompleted}
            onListenSeconds={handleListenSeconds}
            onToggleBookmark={handleToggleBookmark}
          />
        ) : catalog ? (
          <LibraryView
            catalog={catalog}
            progress={progress}
            todayMinutes={todayMinutes}
            theme={theme}
            offlineIds={offlineIds}
            downloadingId={downloadingId}
            onSelectLesson={handleSelectLesson}
            onToggleOffline={handleToggleOffline}
            onRemoveBookmark={handleRemoveBookmark}
          />
        ) : !catalogError ? (
          <p className="v2-loading">Cargando escenas...</p>
        ) : null}
      </main>
    </div>
  );
}
