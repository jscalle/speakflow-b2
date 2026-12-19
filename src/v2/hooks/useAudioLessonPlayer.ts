import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PlaybackSpeed, V2Cue, V2Stage, V2Timeline } from '../types';
import {
  findActiveCueIndex,
  getNextCueStartMs,
  getPrevCueStartMs,
  getStageStartMs,
} from '../lib/timeline';

export const PLAYBACK_SPEEDS: PlaybackSpeed[] = [0.7, 0.85, 1.0, 1.15];

interface UseAudioLessonPlayerOptions {
  timeline: V2Timeline | null;
  initialTimeMs: number;
  initialRate: PlaybackSpeed;
  onSavePosition: (lessonId: string, timeMs: number) => void;
  onSaveRate: (rate: PlaybackSpeed) => void;
  onCompleted: (lessonId: string, durationSec: number) => void;
  onListenSeconds?: (seconds: number) => void;
}

export function useAudioLessonPlayer({
  timeline,
  initialTimeMs,
  initialRate,
  onSavePosition,
  onSaveRate,
  onCompleted,
  onListenSeconds,
}: UseAudioLessonPlayerOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [currentTimeMs, setCurrentTimeMs] = useState(initialTimeMs);
  const [durationMs, setDurationMs] = useState(timeline?.durationMs ?? 0);
  const [playbackRate, setPlaybackRateState] = useState<PlaybackSpeed>(initialRate);
  const [error, setError] = useState<string | null>(null);

  const lastSavedRef = useRef<number>(0);

  const cues: V2Cue[] = timeline?.cues ?? [];
  const activeCueIndex = useMemo(
    () => findActiveCueIndex(cues, currentTimeMs),
    [cues, currentTimeMs]
  );
  const activeCue: V2Cue | null = activeCueIndex >= 0 ? cues[activeCueIndex] : null;
  const activeStage: V2Stage = activeCue?.stage ?? 'listen';

  const seekToMs = useCallback(
    (targetMs: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      const maxMs = durationMs || timeline?.durationMs || 0;
      const clamped = Math.max(0, Math.min(targetMs, maxMs));
      audio.currentTime = clamped / 1000;
      setCurrentTimeMs(clamped);
      if (timeline) {
        onSavePosition(timeline.id, clamped);
      }
    },
    [durationMs, timeline, onSavePosition]
  );

  const pauseAudio = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const playAudio = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    try {
      setError(null);
      await audio.play();
    } catch {
      setError('No se pudo iniciar el audio. Toca Play de nuevo.');
    }
  }, []);

  const togglePlay = useCallback(async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      await playAudio();
    } else {
      audio.pause();
    }
  }, [playAudio]);

  const prevCue = useCallback(() => {
    const target = getPrevCueStartMs(cues, activeCueIndex, currentTimeMs);
    seekToMs(target);
  }, [cues, activeCueIndex, currentTimeMs, seekToMs]);

  const nextCue = useCallback(() => {
    const target = getNextCueStartMs(cues, activeCueIndex);
    seekToMs(target);
  }, [cues, activeCueIndex, seekToMs]);

  const repeatCue = useCallback(() => {
    if (!activeCue) return;
    seekToMs(activeCue.startMs);
    const audio = audioRef.current;
    if (audio && audio.paused) {
      audio.play().catch(() => {});
    }
  }, [activeCue, seekToMs]);

  const seekRelative = useCallback(
    (deltaSec: number) => {
      seekToMs(currentTimeMs + deltaSec * 1000);
    },
    [currentTimeMs, seekToMs]
  );

  const jumpToStage = useCallback(
    (stage: V2Stage) => {
      const target = getStageStartMs(cues, stage);
      if (target !== null) {
        seekToMs(target);
      }
    },
    [cues, seekToMs]
  );

  const setRate = useCallback(
    (rate: PlaybackSpeed) => {
      setPlaybackRateState(rate);
      if (audioRef.current) {
        audioRef.current.playbackRate = rate;
      }
      onSaveRate(rate);
    },
    [onSaveRate]
  );

  const cycleRate = useCallback(() => {
    const idx = PLAYBACK_SPEEDS.indexOf(playbackRate);
    const next = PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.length];
    setRate(next);
  }, [playbackRate, setRate]);

  // Initialize and bind HTMLAudioElement events when timeline changes
  useEffect(() => {
    if (!timeline) return;
    const audio = audioRef.current;
    if (!audio) return;

    setIsLoading(true);
    setError(null);
    setDurationMs(timeline.durationMs);

    audio.src = timeline.audioUrl;
    audio.playbackRate = playbackRate;
    const pitchAudio = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    if ('preservesPitch' in pitchAudio) pitchAudio.preservesPitch = true;
    if ('webkitPreservesPitch' in pitchAudio) pitchAudio.webkitPreservesPitch = true;

    const handleLoadedMetadata = () => {
      setIsLoading(false);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDurationMs(Math.round(audio.duration * 1000));
      }
      if (initialTimeMs > 0 && initialTimeMs < timeline.durationMs - 3000) {
        audio.currentTime = initialTimeMs / 1000;
        setCurrentTimeMs(initialTimeMs);
      } else {
        audio.currentTime = 0;
        setCurrentTimeMs(0);
      }
    };

    const handleTimeUpdate = () => {
      const nowMs = Math.round(audio.currentTime * 1000);
      setCurrentTimeMs(nowMs);
      const wallNow = Date.now();
      if (wallNow - lastSavedRef.current > 5000) {
        const elapsedSec = lastSavedRef.current > 0 ? Math.min(8, (wallNow - lastSavedRef.current) / 1000) : 0;
        lastSavedRef.current = wallNow;
        onSavePosition(timeline.id, nowMs);
        if (!audio.paused && elapsedSec > 0 && onListenSeconds) {
          onListenSeconds(elapsedSec);
        }
      }
    };

    const handlePlay = () => setIsPlaying(true);
    const handlePause = () => {
      setIsPlaying(false);
      onSavePosition(timeline.id, Math.round(audio.currentTime * 1000));
    };
    const handleEnded = () => {
      setIsPlaying(false);
      onCompleted(timeline.id, Math.round((audio.duration || timeline.durationMs / 1000)));
    };
    const handleError = () => {
      setIsLoading(false);
      setIsPlaying(false);
      setError('No se pudo cargar el audio de esta sesión.');
    };

    audio.addEventListener('loadedmetadata', handleLoadedMetadata);
    audio.addEventListener('timeupdate', handleTimeUpdate);
    audio.addEventListener('play', handlePlay);
    audio.addEventListener('pause', handlePause);
    audio.addEventListener('ended', handleEnded);
    audio.addEventListener('error', handleError);

    return () => {
      audio.pause();
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata);
      audio.removeEventListener('timeupdate', handleTimeUpdate);
      audio.removeEventListener('play', handlePlay);
      audio.removeEventListener('pause', handlePause);
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline?.id]);

  // Keep Media Session API synced for iPad/iPhone lock screen & AirPods controls
  useEffect(() => {
    if (!timeline || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const ms = navigator.mediaSession;
    ms.metadata = new MediaMetadata({
      title: timeline.titleEs,
      artist: activeCue ? activeCue.stageLabel : 'SpeakFlow Audio',
      album: `${timeline.categoryLabel} · Sesión ${timeline.order}`,
    });

    ms.playbackState = isPlaying ? 'playing' : 'paused';

    ms.setActionHandler('play', () => {
      audioRef.current?.play().catch(() => {});
    });
    ms.setActionHandler('pause', () => {
      audioRef.current?.pause();
    });
    ms.setActionHandler('previoustrack', prevCue);
    ms.setActionHandler('nexttrack', nextCue);
    ms.setActionHandler('seekbackward', (details) => {
      seekRelative(-(details.seekOffset || 5));
    });
    ms.setActionHandler('seekforward', (details) => {
      seekRelative(details.seekOffset || 5);
    });
    ms.setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        seekToMs(details.seekTime * 1000);
      }
    });
  }, [timeline, activeCue, isPlaying, prevCue, nextCue, seekRelative, seekToMs]);

  return {
    audioRef,
    isPlaying,
    isLoading,
    error,
    currentTimeMs,
    durationMs,
    playbackRate,
    activeCue,
    activeCueIndex,
    activeStage,
    togglePlay,
    playAudio,
    pauseAudio,
    prevCue,
    nextCue,
    repeatCue,
    seekToMs,
    seekRelative,
    jumpToStage,
    setRate,
    cycleRate,
  };
}
