import { useCallback, useEffect, useRef, useState } from 'react';
import { Headphones, Lock, Moon, Sun, Unlock } from 'lucide-react';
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
  clearV2AccessPin,
  downloadLessonOffline,
  getLocalMutationEpoch,
  getOfflineCachedLessonIds,
  loadStreakDays,
  loadTodayMinutes,
  loadV2AccessPin,
  loadV2Progress,
  markLessonCompleted,
  pullV2CloudState,
  pushV2CloudState,
  removeBookmark,
  removeLessonOffline,
  saveLessonPosition,
  savePlaybackSpeed,
  saveV2AccessPin,
  toggleBookmark,
} from './lib/storage';
import type { SyncStatus } from './components/DailyFitnessRing';
import type { PhraseAttemptRecord } from './lib/pronunciation';
import LibraryView from './components/LibraryView';
import HandsFreePlayer from './components/HandsFreePlayer';
import SessionSummary from './components/SessionSummary';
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
  const [summaryData, setSummaryData] = useState<{
    timeline: V2Timeline;
    records: PhraseAttemptRecord[];
  } | null>(null);
  const [overrideStartMs, setOverrideStartMs] = useState<number | null>(null);
  const [loadingLesson, setLoadingLesson] = useState(false);

  const [progress, setProgress] = useState<V2ProgressState>(() => loadV2Progress());
  const [todayMinutes, setTodayMinutes] = useState<number>(() => loadTodayMinutes());
  const [streakDays, setStreakDays] = useState<number>(() => loadStreakDays());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('syncing');
  const [offlineIds, setOfflineIds] = useState<Set<string>>(new Set());
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [hasPin, setHasPin] = useState<boolean>(() => Boolean(loadV2AccessPin()));
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinDraft, setPinDraft] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const isLegacyDomain =
    typeof window !== 'undefined' && window.location.hostname === 'speakflow-b2.vercel.app';

  const pushTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  const inFlightPushRef = useRef(false);
  const pendingPushRef = useRef(false);

  const refreshLocalDerived = useCallback(() => {
    setProgress(loadV2Progress());
    setTodayMinutes(loadTodayMinutes());
    setStreakDays(loadStreakDays());
  }, []);

  const syncPushNow = useCallback(
    async (keepalive = false) => {
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
        pushTimerRef.current = null;
      }
      if (inFlightPushRef.current) {
        pendingPushRef.current = true;
        return;
      }
      inFlightPushRef.current = true;
      setSyncStatus('syncing');
      try {
        do {
          pendingPushRef.current = false;
          const epochBeforePush = getLocalMutationEpoch();
          await pushV2CloudState(keepalive);
          if (getLocalMutationEpoch() === epochBeforePush) {
            dirtyRef.current = false;
          } else {
            dirtyRef.current = true;
            pendingPushRef.current = true;
          }
          refreshLocalDerived();
        } while (pendingPushRef.current && !keepalive);
        setSyncStatus(dirtyRef.current ? 'syncing' : 'synced');
      } catch {
        setSyncStatus('offline');
      } finally {
        inFlightPushRef.current = false;
      }
    },
    [refreshLocalDerived]
  );

  // Throttle periodic playback pushes to once every 45s so we never trip GitHub Gist's
  // secondary mutation rate limit; bookmarks, completions, exit, and tab-hide still flush immediately.
  const scheduleCloudPush = useCallback(() => {
    dirtyRef.current = true;
    if (pushTimerRef.current !== null) return;
    pushTimerRef.current = window.setTimeout(() => {
      pushTimerRef.current = null;
      void syncPushNow(false);
    }, 45_000);
  }, [syncPushNow]);

  const syncPullNow = useCallback(async () => {
    if (!loadV2AccessPin()) {
      setSyncStatus('offline');
      return;
    }
    setSyncStatus('syncing');
    try {
      const { hadLocalChanges } = await pullV2CloudState();
      refreshLocalDerived();
      if (dirtyRef.current || hadLocalChanges) {
        dirtyRef.current = true;
        await syncPushNow(false);
      } else {
        setSyncStatus('synced');
      }
    } catch (err: unknown) {
      if ((err as Error)?.message === 'PIN_INVALID') {
        clearV2AccessPin();
        setHasPin(false);
        setPinError('PIN incorrecto. Verifica e intenta de nuevo.');
      }
      setSyncStatus('offline');
    }
  }, [refreshLocalDerived, syncPushNow]);

  const handleSavePinSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = pinDraft.trim();
      if (!trimmed) return;
      setPinError(null);
      saveV2AccessPin(trimmed);
      setHasPin(true);
      try {
        const { hadLocalChanges } = await pullV2CloudState();
        refreshLocalDerived();
        if (dirtyRef.current || hadLocalChanges) {
          dirtyRef.current = true;
          await syncPushNow(false);
        } else {
          setSyncStatus('synced');
        }
        setPinDraft('');
        setPinModalOpen(false);
      } catch (err: unknown) {
        if ((err as Error)?.message === 'PIN_INVALID') {
          clearV2AccessPin();
          setHasPin(false);
          setPinError('PIN incorrecto.');
          setSyncStatus('offline');
        } else {
          setPinDraft('');
          setPinModalOpen(false);
          setSyncStatus('offline');
        }
      }
    },
    [pinDraft, refreshLocalDerived, syncPushNow]
  );

  // Auto-sync across PC, iPad, and phone on load, tab resume, and reconnect
  useEffect(() => {
    void syncPullNow();

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        if (dirtyRef.current) {
          void syncPushNow(true);
        }
      } else {
        void syncPullNow();
      }
    };

    const handleOnline = () => {
      void syncPullNow();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      if (pushTimerRef.current !== null) {
        window.clearTimeout(pushTimerRef.current);
      }
    };
  }, [syncPullNow, syncPushNow]);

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

  const handleSavePosition = useCallback(
    (lessonId: string, timeMs: number) => {
      setProgress(saveLessonPosition(lessonId, timeMs));
      scheduleCloudPush();
    },
    [scheduleCloudPush]
  );

  const handleSaveRate = useCallback(
    (rate: PlaybackSpeed) => {
      setProgress(savePlaybackSpeed(rate));
      scheduleCloudPush();
    },
    [scheduleCloudPush]
  );

  const handleCompleted = useCallback(
    (lessonId: string, durationSec: number, records: PhraseAttemptRecord[]) => {
      setProgress(markLessonCompleted(lessonId, durationSec));
      setStreakDays(loadStreakDays());
      void syncPushNow(false);
      if (activeTimeline) {
        setSummaryData({ timeline: activeTimeline, records });
        setActiveTimeline(null);
      }
    },
    [syncPushNow, activeTimeline]
  );

  const handleOpenSummary = useCallback(
    (records: PhraseAttemptRecord[]) => {
      if (activeTimeline) {
        setSummaryData({ timeline: activeTimeline, records });
        setActiveTimeline(null);
      }
    },
    [activeTimeline]
  );

  const handleListenSeconds = useCallback(
    (seconds: number) => {
      setTodayMinutes(addTodaySeconds(seconds));
      setStreakDays(loadStreakDays());
      scheduleCloudPush();
    },
    [scheduleCloudPush]
  );

  const handleToggleBookmark = useCallback(
    (bm: V2Bookmark) => {
      setProgress(toggleBookmark(bm));
      void syncPushNow(false);
    },
    [syncPushNow]
  );

  const handleRemoveBookmark = useCallback(
    (bmId: string) => {
      setProgress(removeBookmark(bmId));
      void syncPushNow(false);
    },
    [syncPushNow]
  );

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
        {!activeTimeline && !summaryData && (
          <header className="v2-header">
            <div className="v2-header-row">
              <div className="v2-brand">
                <h1>SpeakFlow</h1>
                <span className="v2-brand-badge">
                  <Headphones size={12} /> Audio-First
                </span>
              </div>

              <div className="v2-header-actions">
                <button
                  type="button"
                  className={`v2-theme-toggle ${hasPin ? 'v2-pin-active' : ''}`}
                  onClick={() => {
                    setPinError(null);
                    setPinModalOpen(true);
                  }}
                  aria-label={hasPin ? 'Acceso personal activado' : 'Activar PIN de sincronización e IA'}
                  title={hasPin ? 'PIN activo (Sync + IA)' : 'Activar PIN (Sync + IA)'}
                >
                  {hasPin ? <Unlock size={14} /> : <Lock size={14} />}
                </button>

                <button
                  type="button"
                  className="v2-theme-toggle"
                  onClick={onToggleTheme}
                  aria-label="Cambiar tema visual entre Horizonte y Noche"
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
            </div>
          </header>
        )}

        {pinModalOpen && (
          <div
            className="v2-sheet-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="PIN de acceso personal"
            onClick={() => setPinModalOpen(false)}
          >
            <form
              className="v2-glass-panel v2-sheet-card v2-pin-card"
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleSavePinSubmit}
            >
              <div className="v2-panel-header">
                <h3>Acceso personal (Sync + IA)</h3>
                <button
                  type="button"
                  className="v2-glass-btn"
                  onClick={() => setPinModalOpen(false)}
                >
                  Cerrar
                </button>
              </div>
              <p className="v2-pin-desc">
                Ingresa tu PIN una sola vez en este dispositivo para activar la sincronización en la
                nube y la evaluación de pronunciación con IA. Sin PIN puedes escuchar todas las
                escenas en modo local.
              </p>
              <input
                type="password"
                className="v2-pin-input"
                placeholder="Tu PIN de acceso"
                value={pinDraft}
                onChange={(e) => setPinDraft(e.target.value)}
                autoComplete="current-password"
                autoFocus
              />
              {pinError && <p className="v2-drill-error">{pinError}</p>}
              <div className="v2-pin-actions">
                {hasPin && (
                  <button
                    type="button"
                    className="v2-glass-btn"
                    onClick={() => {
                      clearV2AccessPin();
                      setHasPin(false);
                      setSyncStatus('offline');
                      setPinModalOpen(false);
                    }}
                  >
                    Desconectar dispositivo
                  </button>
                )}
                <button type="submit" className="v2-glass-btn v2-btn-primary">
                  Activar
                </button>
              </div>
            </form>
          </div>
        )}

        {!activeTimeline && !summaryData && isLegacyDomain && (
          <div className="v2-migration-banner">
            <span className="v2-migration-text">
              {syncStatus === 'synced'
                ? 'Progreso respaldado en la nube. Ya puedes pasarte al nuevo dominio:'
                : 'Migración a speakflow.jscalle.site: sincroniza primero para llevar tu avance.'}
            </span>
            <div className="v2-migration-actions">
              {syncStatus !== 'synced' && (
                <button
                  type="button"
                  className="v2-glass-btn"
                  onClick={() => {
                    if (!hasPin) {
                      setPinModalOpen(true);
                    } else {
                      dirtyRef.current = true;
                      void syncPullNow();
                    }
                  }}
                >
                  {hasPin ? 'Sincronizar ahora' : 'Activar clave'}
                </button>
              )}
              <a
                href="https://speakflow.jscalle.site"
                className="v2-glass-btn v2-btn-primary"
              >
                Ir a speakflow.jscalle.site →
              </a>
            </div>
          </div>
        )}

        {catalogError && <div className="v2-error-banner">{catalogError}</div>}

        {loadingLesson && <p className="v2-loading">Preparando escena de audio...</p>}

        {!loadingLesson && summaryData ? (
          <SessionSummary
            timeline={summaryData.timeline}
            records={summaryData.records}
            onCloseToLibrary={() => {
              setSummaryData(null);
              setOverrideStartMs(null);
            }}
            onReplayLesson={() => {
              const tl = summaryData.timeline;
              setSummaryData(null);
              setOverrideStartMs(0);
              setActiveTimeline(tl);
            }}
          />
        ) : !loadingLesson && activeTimeline ? (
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
              if (dirtyRef.current) {
                void syncPushNow(false);
              }
            }}
            onToggleTheme={onToggleTheme}
            onSavePosition={handleSavePosition}
            onSaveRate={handleSaveRate}
            onCompleted={handleCompleted}
            onOpenSummary={handleOpenSummary}
            onListenSeconds={handleListenSeconds}
            onToggleBookmark={handleToggleBookmark}
          />
        ) : catalog ? (
          <LibraryView
            catalog={catalog}
            progress={progress}
            todayMinutes={todayMinutes}
            streakDays={streakDays}
            syncStatus={syncStatus}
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
