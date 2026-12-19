import { useCallback, useEffect, useRef, useState } from 'react';
import type { PronunciationEvaluation } from '../lib/pronunciation';
import { loadV2AccessPin } from '../lib/storage';

export type SpeechMicStatus =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'unsupported'
  | 'permission-denied'
  | 'error';

export interface SpeechCheckContext {
  linkingSpoken?: string | null;
  linkingExplanation?: string | null;
  esMeaning?: string | null;
}

const FREQ_BAR_COUNT = 24;
const VOICE_RMS_THRESHOLD = 0.032; // Gentle threshold for real voice detection
const SILENCE_AFTER_SPEECH_MS = 1150; // Auto-submit ~1.15s after user finishes speaking
const INITIAL_WAIT_TIMEOUT_MS = 5500; // Wait up to 5.5s for user to begin speaking
const MAX_RECORDING_MS = 7500; // Cap recording length to keep clips small (~15-35 KB)

export function isSpeechRecordingAvailable(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    typeof navigator.mediaDevices?.getUserMedia === 'function' &&
    typeof window.MediaRecorder !== 'undefined'
  );
}

function pickBestMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      const comma = res.indexOf(',');
      resolve(comma >= 0 ? res.slice(comma + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio'));
    reader.readAsDataURL(blob);
  });
}

export function playPassChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.001, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.08 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.24);
    });
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore audio context restrictions
  }
}

export function useSpeechCheck() {
  const supported = isSpeechRecordingAvailable();
  const [status, setStatus] = useState<SpeechMicStatus>(supported ? 'idle' : 'unsupported');
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Ref-based frequency bars: zero React re-renders during 60fps mic visualization
  const freqBarsRef = useRef<number[]>(new Array(FREQ_BAR_COUNT).fill(0.08));

  const recorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const maxDurationTimerRef = useRef<number | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const finishNowRef = useRef<((forceSubmit?: boolean) => void) | null>(null);
  const activeRunIdRef = useRef(0);

  const resetBars = useCallback(() => {
    freqBarsRef.current = new Array(FREQ_BAR_COUNT).fill(0.08);
  }, []);

  const cleanupHardware = useCallback(() => {
    if (maxDurationTimerRef.current !== null) {
      window.clearTimeout(maxDurationTimerRef.current);
      maxDurationTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    resetBars();
  }, [resetBars]);

  const stopListening = useCallback(() => {
    activeRunIdRef.current += 1;
    finishNowRef.current = null;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }

    const rec = recorderRef.current;
    if (rec) {
      recorderRef.current = null;
      try {
        rec.ondataavailable = null;
        rec.onerror = null;
        rec.onstop = null;
        if (rec.state !== 'inactive') rec.stop();
      } catch {
        // Ignore stop errors
      }
    }

    cleanupHardware();
    setStatus(supported ? 'idle' : 'unsupported');
  }, [supported, cleanupHardware]);

  const finishEarly = useCallback(() => {
    if (finishNowRef.current) {
      finishNowRef.current(true);
    } else {
      stopListening();
    }
  }, [stopListening]);

  const startListening = useCallback(
    (
      targetText: string,
      onEvaluated: (result: PronunciationEvaluation) => void,
      context?: SpeechCheckContext
    ) => {
      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        setStatus('error');
        setErrorMsg('El micrófono requiere HTTPS (o localhost).');
        return false;
      }

      if (!isSpeechRecordingAvailable()) {
        setStatus('unsupported');
        setErrorMsg('Tu navegador no soporta grabación de audio.');
        return false;
      }

      stopListening();
      const runId = ++activeRunIdRef.current;
      setInterimText('');
      setErrorMsg(null);
      setStatus('listening');

      void (async () => {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });

          if (runId !== activeRunIdRef.current) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }

          mediaStreamRef.current = stream;

          const mimeType = pickBestMimeType();
          const recorderOptions: MediaRecorderOptions = {
            audioBitsPerSecond: 24000,
          };
          if (mimeType) recorderOptions.mimeType = mimeType;

          const recorder = new MediaRecorder(stream, recorderOptions);
          recorderRef.current = recorder;

          const chunks: Blob[] = [];
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };

          let hasSpoken = false;
          let lastVoiceAt = performance.now();
          const startedAt = performance.now();
          let stopped = false;

          const finalizeRecording = (forceSubmit = false) => {
            if (stopped || runId !== activeRunIdRef.current) return;
            stopped = true;
            finishNowRef.current = null;

            const shouldSend = forceSubmit || hasSpoken;

            recorder.onstop = async () => {
              cleanupHardware();
              if (runId !== activeRunIdRef.current) return;

              if (!shouldSend || chunks.length === 0) {
                setStatus('idle');
                setErrorMsg('No escuché voz. Toca "Hablar ahora" y pronuncia la frase.');
                return;
              }

              const actualMime = recorder.mimeType || mimeType || 'audio/webm';
              const blob = new Blob(chunks, { type: actualMime });

              if (blob.size < 600) {
                setStatus('idle');
                setErrorMsg('El audio fue muy corto. Intenta de nuevo.');
                return;
              }

              setStatus('processing');
              setInterimText('Analizando tu pronunciación con IA...');

              try {
                const audioBase64 = await blobToBase64(blob);
                if (runId !== activeRunIdRef.current) return;

                const ctrl = new AbortController();
                abortControllerRef.current = ctrl;

                const pin = loadV2AccessPin();
                if (!pin) {
                  setStatus('error');
                  setInterimText('');
                  setErrorMsg(
                    'Activa tu PIN (ícono de candado en Inicio) para evaluar tu pronunciación con IA.'
                  );
                  return;
                }

                const res = await fetch('/api/v2-evaluate', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'X-SpeakFlow-Pin': pin,
                  },
                  signal: ctrl.signal,
                  body: JSON.stringify({
                    audioBase64,
                    mimeType: actualMime,
                    targetText,
                    linkingSpoken: context?.linkingSpoken ?? null,
                    linkingExplanation: context?.linkingExplanation ?? null,
                    esMeaning: context?.esMeaning ?? null,
                  }),
                });

                if (runId !== activeRunIdRef.current) return;
                abortControllerRef.current = null;

                if (res.status === 401) {
                  setStatus('error');
                  setInterimText('');
                  setErrorMsg(
                    'PIN incorrecto o vencido. Actualízalo en el candado de Inicio para evaluar con IA.'
                  );
                  return;
                }

                if (!res.ok) {
                  throw new Error(`HTTP ${res.status}`);
                }

                const evalResult = (await res.json()) as PronunciationEvaluation;
                setInterimText(evalResult.spokenText || '');
                setStatus('idle');
                if (evalResult.passed) playPassChime();
                onEvaluated(evalResult);
              } catch (err: unknown) {
                if (runId !== activeRunIdRef.current) return;
                if ((err as { name?: string })?.name === 'AbortError') return;
                setStatus('error');
                setInterimText('');
                setErrorMsg('No pude conectar para evaluar tu voz. Verifica tu conexión o toca Saltar.');
              }
            };

            try {
              if (recorder.state !== 'inactive') {
                recorder.stop();
              } else {
                cleanupHardware();
                setStatus('error');
                setInterimText('');
                setErrorMsg('No se pudo detener la grabación. Toca "Hablar ahora" para reintentar.');
              }
            } catch {
              cleanupHardware();
              setStatus('error');
              setInterimText('');
              setErrorMsg('No se pudo detener la grabación. Toca "Hablar ahora" para reintentar.');
            }
          };

          recorder.onerror = () => {
            if (runId !== activeRunIdRef.current) return;
            stopped = true;
            finishNowRef.current = null;
            cleanupHardware();
            setStatus('error');
            setInterimText('');
            setErrorMsg('Ocurrió un error al grabar tu voz. Intenta de nuevo.');
          };

          finishNowRef.current = finalizeRecording;

          // Hard cap timer outside rAF so recording always finishes even if AudioContext is unavailable or throttled
          maxDurationTimerRef.current = window.setTimeout(() => {
            finalizeRecording(true);
          }, MAX_RECORDING_MS);

          // Single-stream AnalyserNode: powers BOTH 60fps circular harmonic wave AND silence auto-stop!
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            audioCtxRef.current = ctx;
            ctx.resume().catch(() => {});
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            analyser.smoothingTimeConstant = 0.72;
            source.connect(analyser);

            const freqData = new Uint8Array(analyser.frequencyBinCount);
            const timeData = new Uint8Array(analyser.fftSize);
            let lastResumeAttemptAt = performance.now();

            const tick = () => {
              if (stopped || runId !== activeRunIdRef.current) return;
              const now = performance.now();
              const elapsed = now - startedAt;

              if (elapsed > MAX_RECORDING_MS) {
                finalizeRecording(true);
                return;
              }

              // On iOS/iPadOS Safari, AudioContext started outside a direct tap may remain suspended.
              // Retry resume at most once per second (never when closed) and never falsely abort while suspended.
              if (ctx.state === 'closed') return;
              if (ctx.state !== 'running') {
                if (now - lastResumeAttemptAt > 1000) {
                  lastResumeAttemptAt = now;
                  ctx.resume().catch(() => {});
                }
                rafRef.current = requestAnimationFrame(tick);
                return;
              }

              analyser.getByteFrequencyData(freqData);
              analyser.getByteTimeDomainData(timeData);

              // Update 60fps circular wave bars via ref (0 React re-renders)
              const half = FREQ_BAR_COUNT / 2;
              const bars = freqBarsRef.current;
              for (let i = 0; i < FREQ_BAR_COUNT; i++) {
                const dist = Math.abs(i - half + 0.5);
                const binIdx = Math.min(freqData.length - 1, Math.floor(dist * 1.5) + 1);
                bars[i] = Math.max(0.08, Math.min(1, freqData[binIdx] / 165));
              }

              // Compute RMS voice energy for automatic Voice Activity Detection
              let sumSq = 0;
              for (let i = 0; i < timeData.length; i++) {
                const centered = (timeData[i] - 128) / 128;
                sumSq += centered * centered;
              }
              const rms = Math.sqrt(sumSq / timeData.length);

              if (rms > VOICE_RMS_THRESHOLD) {
                hasSpoken = true;
                lastVoiceAt = now;
              }

              if (hasSpoken && now - lastVoiceAt > SILENCE_AFTER_SPEECH_MS && elapsed > 850) {
                finalizeRecording(true);
                return;
              }
              if (!hasSpoken && elapsed > INITIAL_WAIT_TIMEOUT_MS) {
                finalizeRecording(false);
                return;
              }

              rafRef.current = requestAnimationFrame(tick);
            };
            rafRef.current = requestAnimationFrame(tick);
          }

          recorder.start(150);
        } catch (err: unknown) {
          if (runId !== activeRunIdRef.current) return;
          cleanupHardware();
          const errName = (err as { name?: string })?.name;
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            setStatus('permission-denied');
            setErrorMsg('Permite el acceso al micrófono en tu navegador para evaluar tu voz.');
          } else {
            setStatus('error');
            setErrorMsg('No se pudo abrir el micrófono. Toca "Hablar ahora" para reintentar.');
          }
        }
      })();

      return true;
    },
    [stopListening, cleanupHardware]
  );

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  return {
    supported,
    status,
    interimText,
    errorMsg,
    freqBarsRef,
    startListening,
    stopListening,
    finishEarly,
  };
}
