import { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Mic,
  RotateCcw,
  Sparkles,
  Volume2,
  AlertTriangle,
} from 'lucide-react';
import type { V2Timeline } from '../types';
import {
  type PhraseAttemptRecord,
  type PronunciationEvaluation,
  buildSessionRecommendations,
  isWeakPhrase,
} from '../lib/pronunciation';
import { useSpeechCheck } from '../hooks/useSpeechCheck';

interface SessionSummaryProps {
  timeline: V2Timeline;
  records: PhraseAttemptRecord[];
  onCloseToLibrary: () => void;
  onReplayLesson: () => void;
}

export default function SessionSummary({
  timeline,
  records,
  onCloseToLibrary,
  onReplayLesson,
}: SessionSummaryProps) {
  const [drillMode, setDrillMode] = useState(false);
  const [drillIndex, setDrillIndex] = useState(0);
  const [drillEval, setDrillEval] = useState<PronunciationEvaluation | null>(null);
  const [clearedIds, setClearedIds] = useState<Set<number>>(new Set());
  const clipAudioRef = useRef<HTMLAudioElement | null>(null);
  const speech = useSpeechCheck();

  const weaknesses = useMemo(() => records.filter(isWeakPhrase), [records]);
  const recommendations = useMemo(() => buildSessionRecommendations(records), [records]);

  const avgScore = useMemo(() => {
    if (records.length === 0) return null;
    const sum = records.reduce((acc, r) => acc + r.bestScore, 0);
    return Math.round(sum / records.length);
  }, [records]);

  const masteredCount = records.length - weaknesses.length;

  const currentWeak = weaknesses[drillIndex] ?? null;

  const playWeakClip = (rec: PhraseAttemptRecord) => {
    const audio = clipAudioRef.current;
    if (!audio) return;
    // Find the speaking cue right before the pause cue so user hears native audio first
    const cueIdx = timeline.cues.findIndex((c) => c.id === rec.cueId);
    const listenCue = cueIdx > 0 ? timeline.cues[cueIdx - 1] : timeline.cues[cueIdx];
    if (!listenCue) return;

    audio.currentTime = listenCue.startMs / 1000;
    audio.play().catch(() => {});
    const durationMs = Math.max(1200, listenCue.endMs - listenCue.startMs + 200);
    window.setTimeout(() => {
      audio.pause();
    }, durationMs);
  };

  const handleDrillSpeak = () => {
    if (!currentWeak) return;
    setDrillEval(null);
    speech.startListening(
      currentWeak.en,
      (ev) => {
        setDrillEval(ev);
        if (ev.score >= 80) {
          setClearedIds((prev) => new Set(prev).add(currentWeak.cueId));
        }
      },
      {
        linkingSpoken: currentWeak.linkingSpoken ?? currentWeak.phoneticHint,
        linkingExplanation: currentWeak.linkingExplanation,
        esMeaning: currentWeak.es,
      }
    );
  };

  if (drillMode && currentWeak) {
    const isCleared = clearedIds.has(currentWeak.cueId);
    return (
      <section className="v2-summary-screen" aria-label="Repaso de debilidades">
        <audio ref={clipAudioRef} src={timeline.audioUrl} preload="auto" playsInline />

        <div className="v2-player-top">
          <button
            type="button"
            className="v2-glass-btn"
            onClick={() => {
              speech.stopListening();
              setDrillMode(false);
            }}
          >
            <ArrowLeft size={16} />
            <span>Volver al resumen</span>
          </button>
          <span className="v2-pill-cat">
            Debilidad {drillIndex + 1} / {weaknesses.length}
          </span>
        </div>

        <div className="v2-glass-panel v2-drill-card">
          <span className="v2-fitness-eyebrow">
            <AlertTriangle size={13} /> Repaso enfocado (meta ≥ 80%)
          </span>

          <p className="v2-drill-en">{currentWeak.en}</p>
          {currentWeak.es && <p className="v2-drill-es">{currentWeak.es}</p>}

          {(currentWeak.phoneticHint || currentWeak.linkingSpoken) && (
            <div className="v2-phonetic-coach">
              <span className="v2-peek-label">Cómo suena en español</span>
              <p className="v2-peek-phonetic">
                {currentWeak.linkingSpoken || currentWeak.phoneticHint}
              </p>
              {currentWeak.linkingExplanation && (
                <p className="v2-drill-tip">{currentWeak.linkingExplanation}</p>
              )}
            </div>
          )}

          <div className="v2-drill-actions">
            <button
              type="button"
              className="v2-glass-btn"
              onClick={() => playWeakClip(currentWeak)}
            >
              <Volume2 size={16} />
              <span>Escuchar nativo</span>
            </button>

            <button
              type="button"
              className={`v2-mic-action-btn ${speech.status === 'listening' ? 'listening' : ''}`}
              disabled={speech.status === 'processing'}
              onClick={
                speech.status === 'listening' ? speech.finishEarly : handleDrillSpeak
              }
            >
              <Mic size={18} />
              <span>
                {speech.status === 'listening'
                  ? 'Evaluar ahora'
                  : speech.status === 'processing'
                    ? 'Analizando...'
                    : 'Pronunciar'}
              </span>
            </button>
          </div>

          {speech.interimText && speech.status === 'listening' && (
            <p className="v2-interim-text">&quot;{speech.interimText}&quot;</p>
          )}
          {speech.errorMsg && <p className="v2-drill-error">{speech.errorMsg}</p>}

          {drillEval && (
            <div className={`v2-eval-box ${drillEval.score >= 80 ? 'pass' : 'retry'}`}>
              <div className="v2-eval-head">
                <span className="v2-eval-score">{drillEval.score}%</span>
                <span>
                  {drillEval.score >= 80
                    ? '✅ ¡Debilidad superada!'
                    : 'Casi — imita la guía en español e intenta otra vez'}
                </span>
              </div>
              <div className="v2-eval-words">
                {drillEval.words.map((w, i) => (
                  <span
                    key={`${w.word}-${i}`}
                    className={`v2-eval-word ${w.matched ? 'ok' : 'miss'}`}
                  >
                    {w.word}
                  </span>
                ))}
              </div>
              {drillEval.tipEs && <p className="v2-ai-tip">{drillEval.tipEs}</p>}
            </div>
          )}
        </div>

        <div className="v2-drill-nav">
          <button
            type="button"
            className="v2-glass-btn"
            disabled={drillIndex === 0}
            onClick={() => {
              speech.stopListening();
              setDrillEval(null);
              setDrillIndex((i) => Math.max(0, i - 1));
            }}
          >
            Anterior
          </button>

          {drillIndex < weaknesses.length - 1 ? (
            <button
              type="button"
              className="v2-glass-btn v2-btn-primary"
              onClick={() => {
                speech.stopListening();
                setDrillEval(null);
                setDrillIndex((i) => i + 1);
              }}
            >
              {isCleared ? 'Siguiente debilidad →' : 'Saltar →'}
            </button>
          ) : (
            <button
              type="button"
              className="v2-glass-btn v2-btn-primary"
              onClick={() => {
                speech.stopListening();
                setDrillMode(false);
              }}
            >
              Finalizar repaso
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="v2-summary-screen" aria-label="Resumen de sesión">
      <div className="v2-player-top">
        <button type="button" className="v2-glass-btn" onClick={onCloseToLibrary}>
          <ArrowLeft size={16} />
          <span>Escenas</span>
        </button>
        <span className="v2-pill-cat">Sesión completada</span>
      </div>

      <div className="v2-glass-panel v2-summary-hero">
        <span className="v2-fitness-eyebrow">
          <Sparkles size={13} /> Resumen de pronunciación
        </span>
        <h2 className="v2-summary-title">{timeline.titleEs}</h2>

        <div className="v2-summary-stats">
          <div className="v2-summary-metric">
            <span className="v2-summary-big">{avgScore !== null ? `${avgScore}%` : '—'}</span>
            <span className="v2-summary-sub">Puntaje promedio</span>
          </div>
          <div className="v2-summary-metric">
            <span className="v2-summary-big">{masteredCount}</span>
            <span className="v2-summary-sub">Dominadas</span>
          </div>
          <div className="v2-summary-metric">
            <span className="v2-summary-big v2-weak-num">{weaknesses.length}</span>
            <span className="v2-summary-sub">Debilidades</span>
          </div>
        </div>

        <ul className="v2-rec-list">
          {recommendations.map((rec, i) => (
            <li key={i}>{rec}</li>
          ))}
        </ul>
      </div>

      {weaknesses.length > 0 && (
        <div className="v2-glass-panel v2-weak-list-panel">
          <div className="v2-panel-header">
            <h3>
              <AlertTriangle size={15} /> Debilidades detectadas ({weaknesses.length})
            </h3>
            <button
              type="button"
              className="v2-mic-action-btn"
              onClick={() => {
                setDrillIndex(0);
                setDrillEval(null);
                setDrillMode(true);
              }}
            >
              <Mic size={15} />
              <span>Repasar debilidades</span>
            </button>
          </div>
          <div className="v2-weak-items">
            {weaknesses.map((w) => (
              <div key={w.cueId} className="v2-weak-item">
                <div className="v2-weak-item-top">
                  <span className="v2-weak-en">{w.en}</span>
                  <span className="v2-weak-score">
                    Mejor: {w.bestScore}% ({w.scores.length} int.)
                  </span>
                </div>
                {(w.linkingSpoken || w.phoneticHint) && (
                  <span className="v2-bm-ph">→ {w.linkingSpoken || w.phoneticHint}</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {weaknesses.length === 0 && records.length > 0 && (
        <div className="v2-glass-panel v2-all-clear">
          <CheckCircle2 size={20} />
          <span>¡Excelente! Todas las frases practicadas quedaron firmes.</span>
        </div>
      )}

      <div className="v2-summary-footer">
        <button type="button" className="v2-glass-btn" onClick={onReplayLesson}>
          <RotateCcw size={15} />
          <span>Repetir sesión</span>
        </button>
        <button
          type="button"
          className="v2-glass-btn v2-btn-primary"
          onClick={onCloseToLibrary}
        >
          <span>Elegir siguiente escena →</span>
        </button>
      </div>
    </section>
  );
}
