import { useCallback, useEffect, useRef, useState } from 'react';
import { type PronunciationEvaluation, evaluatePronunciation } from '../lib/pronunciation';

export type SpeechMicStatus =
  | 'idle'
  | 'listening'
  | 'processing'
  | 'unsupported'
  | 'permission-denied'
  | 'error';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const FREQ_BAR_COUNT = 24;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionAvailable(): boolean {
  return getSpeechRecognitionCtor() !== null;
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
  const supported = isSpeechRecognitionAvailable();
  const [status, setStatus] = useState<SpeechMicStatus>(supported ? 'idle' : 'unsupported');
  const [interimText, setInterimText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [freqBars, setFreqBars] = useState<number[]>(() => new Array(FREQ_BAR_COUNT).fill(0.08));

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const finishNowRef = useRef<(() => void) | null>(null);

  const stopMeter = useCallback(() => {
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
    setFreqBars(new Array(FREQ_BAR_COUNT).fill(0.08));
  }, []);

  const stopListening = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    finishNowRef.current = null;
    const rec = recognitionRef.current;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort();
      } catch {
        // Ignore abort errors
      }
      recognitionRef.current = null;
    }
    stopMeter();
    setStatus(supported ? 'idle' : 'unsupported');
  }, [supported, stopMeter]);

  const startLiveMeter = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);

      const loop = () => {
        analyser.getByteFrequencyData(data);
        const bars: number[] = [];
        // Map lower-mid voice frequencies symmetrically from center outward
        const half = FREQ_BAR_COUNT / 2;
        for (let i = 0; i < FREQ_BAR_COUNT; i++) {
          const dist = Math.abs(i - half + 0.5);
          const binIdx = Math.min(data.length - 1, Math.floor(dist * 1.4) + 1);
          const norm = Math.max(0.08, Math.min(1, data[binIdx] / 190));
          bars.push(norm);
        }
        setFreqBars(bars);
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch {
      // If getUserMedia fails, SpeechRecognition may still run or report permission-denied
    }
  }, []);

  const finishEarly = useCallback(() => {
    if (finishNowRef.current) {
      finishNowRef.current();
    } else {
      stopListening();
    }
  }, [stopListening]);

  const startListening = useCallback(
    (targetText: string, onEvaluated: (result: PronunciationEvaluation) => void) => {
      if (
        typeof window !== 'undefined' &&
        !window.isSecureContext &&
        window.location.hostname !== 'localhost' &&
        window.location.hostname !== '127.0.0.1'
      ) {
        setStatus('error');
        setErrorMsg('El micrófono requiere HTTPS (o localhost). Pruébalo en Vercel o localhost.');
        return false;
      }

      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        setStatus('unsupported');
        setErrorMsg('Tu navegador no soporta reconocimiento de voz.');
        return false;
      }

      stopListening();
      setInterimText('');
      setErrorMsg(null);

      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 3;

      let settled = false;
      let accumulatedFinal = '';
      let latestInterim = '';
      let bestAlternative = '';

      const finalizeNow = () => {
        if (settled) return;
        const candidate = (accumulatedFinal || bestAlternative || latestInterim).trim();
        settled = true;
        if (silenceTimerRef.current !== null) {
          window.clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = null;
        }
        finishNowRef.current = null;
        setStatus('processing');
        try {
          rec.stop();
        } catch {
          // Ignore
        }
        stopMeter();

        if (!candidate) {
          setStatus('idle');
          setErrorMsg('No detecté palabras en inglés. Toca el micrófono y habla claro.');
          return;
        }

        const ev = evaluatePronunciation(targetText, candidate);
        setInterimText(candidate);
        setStatus('idle');
        if (ev.passed) playPassChime();
        onEvaluated(ev);
      };

      finishNowRef.current = finalizeNow;

      const bumpSilenceTimer = (delayMs: number) => {
        if (silenceTimerRef.current !== null) {
          window.clearTimeout(silenceTimerRef.current);
        }
        silenceTimerRef.current = window.setTimeout(() => {
          finalizeNow();
        }, delayMs);
      };

      rec.onstart = () => {
        setStatus('listening');
        void startLiveMeter();
        // Give user up to 7s to start speaking before timing out
        bumpSilenceTimer(7000);
      };

      rec.onresult = (event) => {
        let finalStr = '';
        let interimStr = '';
        let bestAltScore = -1;
        let bestAltText = '';

        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          if (res.isFinal) {
            let bestChunk = res[0]?.transcript ?? '';
            for (let a = 0; a < res.length; a++) {
              const t = res[a]?.transcript ?? '';
              const s = evaluatePronunciation(targetText, t).score;
              if (s > bestAltScore) {
                bestAltScore = s;
                bestChunk = t;
              }
            }
            finalStr += (finalStr ? ' ' : '') + bestChunk.trim();
            bestAltText = finalStr;
          } else {
            interimStr += (interimStr ? ' ' : '') + (res[0]?.transcript ?? '').trim();
          }
        }

        accumulatedFinal = finalStr;
        latestInterim = interimStr;
        if (bestAltText) bestAlternative = bestAltText;

        const display = `${finalStr}${finalStr && interimStr ? ' ' : ''}${interimStr}`.trim();
        if (display) {
          setInterimText(display);
          // Once user speaks, evaluate automatically after 1.35s of silence
          bumpSilenceTimer(1350);
        }
      };

      rec.onerror = (event) => {
        if (settled) return;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          settled = true;
          stopMeter();
          setStatus('permission-denied');
          setErrorMsg('Permite el acceso al micrófono en tu navegador para evaluar tu voz.');
        } else if (event.error === 'no-speech') {
          settled = true;
          stopMeter();
          setStatus('idle');
          setErrorMsg('No escuché voz. Toca el micrófono e intenta de nuevo.');
        } else if (event.error !== 'aborted') {
          settled = true;
          stopMeter();
          setStatus('error');
          setErrorMsg(`Error de micrófono (${event.error}). Toca para reintentar.`);
        }
      };

      rec.onend = () => {
        if (!settled) {
          finalizeNow();
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
        return true;
      } catch {
        stopMeter();
        setStatus('idle');
        setErrorMsg('Toca el botón de micrófono para hablar.');
        return false;
      }
    },
    [stopListening, stopMeter, startLiveMeter]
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
    freqBars,
    startListening,
    stopListening,
    finishEarly,
  };
}
