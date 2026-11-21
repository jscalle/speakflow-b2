import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Camera,
  CheckCircle2,
  ExternalLink,
  Flame,
  Headphones,
  KeyRound,
  MessageSquareQuote,
  Mic,
  Pause,
  Play,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { DayPlan, DayProgress, ExerciseLog, SpeakingFeedback } from './types';
import {
  calculateInputOutputBalance,
  calculateStreak,
  compressImageFile,
  deleteExerciseLog,
  getDayProgress,
  getExerciseLogs,
  saveDayProgress,
  saveExerciseLog,
} from './lib/storage';
import { isSpeechSupported, speakEnglish, stopSpeaking } from './lib/speech';

const RESCUE_CONNECTORS = [
  'What I mean is...',
  'The thing is...',
  'How can I put this...',
  'Basically, what happened was...',
];

type TabKey = 'listening' | 'shadowing' | 'chunks' | 'output';

const TABS: { key: TabKey; label: string; icon: typeof Headphones }[] = [
  { key: 'listening', label: 'Listening', icon: Headphones },
  { key: 'shadowing', label: 'Shadowing', icon: Mic },
  { key: 'chunks', label: 'Comodines', icon: MessageSquareQuote },
  { key: 'output', label: 'Bitácora', icon: Camera },
];

function formatTimestamp(sec?: number): string {
  if (!sec || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function App() {
  const [days, setDays] = useState<DayPlan[]>([]);
  const [selectedDayId, setSelectedDayId] = useState<string>('');
  const [activeTab, setActiveTab] = useState<TabKey>('listening');
  const [progress, setProgress] = useState<DayProgress>({
    listeningDone: false,
    shadowingDone: false,
    chunksDone: false,
    outputDone: false,
  });
  const [showTranscript, setShowTranscript] = useState(false);
  const [revealedAnswers, setRevealedAnswers] = useState<Record<number, boolean>>({});
  const [shadowRounds, setShadowRounds] = useState<boolean[]>([false, false, false, false]);
  const [speechRate, setSpeechRate] = useState<0.85 | 1.0>(1.0);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const [logs, setLogs] = useState<ExerciseLog[]>([]);
  const [noteText, setNoteText] = useState('');
  const [draftImage, setDraftImage] = useState<string | undefined>(undefined);
  const [savingLog, setSavingLog] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [pin, setPin] = useState<string>(() => localStorage.getItem('speakflow_pin') || '');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioPayload, setAudioPayload] = useState<{ base64: string; mimeType: string } | null>(null);
  const [evaluating, setEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<SpeakingFeedback | null>(null);
  const [practiceTargetText, setPracticeTargetText] = useState<string | null>(null);
  const [followUpPrompt, setFollowUpPrompt] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    fetch('/data/days.json', { cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error('No se pudo cargar el plan diario');
        return res.json();
      })
      .then((data: DayPlan[]) => {
        const sorted = [...data].sort((a, b) => b.dayNumber - a.dayNumber);
        setDays(sorted);
        if (sorted.length > 0) {
          setSelectedDayId(sorted[0].id);
        }
      })
      .catch((err) => setLoadError(err.message));

    getExerciseLogs().then(setLogs).catch(() => {});
    return () => stopSpeaking();
  }, []);

  const currentDay = useMemo(
    () => days.find((d) => d.id === selectedDayId) ?? days[0] ?? null,
    [days, selectedDayId]
  );

  useEffect(() => {
    if (!currentDay) return;
    setProgress(getDayProgress(currentDay.id));
    setShowTranscript(false);
    setRevealedAnswers({});
    setShadowRounds([false, false, false, false]);
    stopSpeaking();
    setSpeakingId(null);
    setFollowUpPrompt(null);
    setPracticeTargetText(null);
  }, [currentDay?.id]);

  const streak = useMemo(() => calculateStreak(days), [days, progress]);
  const ioBalance = useMemo(() => calculateInputOutputBalance(days), [days, progress]);
  const lowOutputWarning =
    ioBalance.inputCount >= 2 && ioBalance.outputCount < Math.ceil(ioBalance.inputCount * 0.5);

  const completedCount = [
    progress.listeningDone,
    progress.shadowingDone,
    progress.chunksDone,
    progress.outputDone,
  ].filter(Boolean).length;

  function toggleProgress(field: keyof DayProgress) {
    if (!currentDay) return;
    const next = { ...progress, [field]: !progress[field] };
    setProgress(next);
    saveDayProgress(currentDay.id, next);
  }

  function handleSpeak(id: string, text: string) {
    if (speakingId === id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(id);
    speakEnglish(text, speechRate, () => setSpeakingId(null));
  }

  async function handleImagePick(file: File | undefined) {
    if (!file) return;
    const compressed = await compressImageFile(file);
    setDraftImage(compressed);
  }

  function handlePinChange(val: string) {
    setPin(val);
    localStorage.setItem('speakflow_pin', val);
  }

  async function startRecording() {
    setEvalError(null);
    setFeedback(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) =>
        MediaRecorder.isTypeSupported(m)
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 32000 })
        : new MediaRecorder(stream);

      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (timerRef.current) window.clearInterval(timerRef.current);
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        setAudioUrl(URL.createObjectURL(blob));
        const reader = new FileReader();
        reader.onloadend = () => {
          const dataUrl = String(reader.result || '');
          const base64 = dataUrl.split(',')[1] || '';
          setAudioPayload({ base64, mimeType: blob.type || 'audio/webm' });
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording(true);
      recorder.start();

      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          if (prev + 1 >= 120) {
            recorder.stop();
            setRecording(false);
            return 120;
          }
          return prev + 1;
        });
      }, 1000);
    } catch {
      setEvalError('No se pudo acceder al micrófono. Revisa los permisos del navegador.');
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    if (timerRef.current) window.clearInterval(timerRef.current);
    setRecording(false);
  }

  async function handleEvaluateAudio() {
    if (!currentDay || !audioPayload) return;
    if (!pin.trim()) {
      setEvalError('Ingresa tu PIN personal antes de evaluar.');
      return;
    }
    setEvaluating(true);
    setEvalError(null);
    try {
      const res = await fetch('/api/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: pin.trim(),
          audioBase64: audioPayload.base64,
          mimeType: audioPayload.mimeType,
          promptEn: followUpPrompt || currentDay.outputChallenge.promptEn,
          grammarTargetEs: currentDay.outputChallenge.grammarTargetEs,
          requiredChunks: currentDay.outputChallenge.requiredChunks,
          ...(practiceTargetText ? { targetText: practiceTargetText } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Error evaluando el audio');
      }
      setFeedback(data as SpeakingFeedback);
      if (!progress.outputDone) {
        toggleProgress('outputDone');
      }
    } catch (err: any) {
      setEvalError(err?.message || 'No se pudo evaluar el audio');
    } finally {
      setEvaluating(false);
    }
  }

  async function handleSaveLog() {
    if (!currentDay || (!noteText.trim() && !draftImage && !feedback)) return;
    setSavingLog(true);
    try {
      const entry: ExerciseLog = {
        id: `${currentDay.id}-${Date.now()}`,
        dayId: currentDay.id,
        date: currentDay.date,
        note: noteText.trim(),
        imageDataUrl: draftImage,
        ...(feedback ? { feedback } : {}),
        createdAt: new Date().toISOString(),
      };
      await saveExerciseLog(entry);
      const updated = await getExerciseLogs();
      setLogs(updated);
      setNoteText('');
      setDraftImage(undefined);
      setFeedback(null);
      setAudioUrl(null);
      setAudioPayload(null);
      if (!progress.outputDone) {
        toggleProgress('outputDone');
      }
    } finally {
      setSavingLog(false);
    }
  }

  async function handleDeleteLog(id: string) {
    await deleteExerciseLog(id);
    setLogs((prev) => prev.filter((l) => l.id !== id));
  }

  if (loadError) {
    return (
      <main className="app-shell">
        <div className="card">
          <h3>Error cargando el plan</h3>
          <p className="muted">{loadError}</p>
        </div>
      </main>
    );
  }

  if (!currentDay) {
    return (
      <main className="app-shell">
        <div className="card">
          <h3>Cargando tu rutina diaria...</h3>
          <p className="muted">Preparando listening, shadowing y comodines.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="header">
        <div className="brand">
          <h1>
            <Sparkles size={20} color="#34d399" /> SpeakFlow B2
          </h1>
          <span>B1- → B2 · Sin fricción, 30 min/día</span>
        </div>
        <div className="streak-pill" title="Días completados seguidos">
          <Flame size={16} />
          <span>{streak} {streak === 1 ? 'día' : 'días'}</span>
        </div>
      </header>

      <nav className="day-bar" aria-label="Días disponibles">
        {days.map((day) => {
          const p = getDayProgress(day.id);
          const done = p.listeningDone && p.shadowingDone && p.chunksDone;
          return (
            <button
              key={day.id}
              type="button"
              className="day-chip"
              aria-pressed={day.id === currentDay.id}
              onClick={() => setSelectedDayId(day.id)}
            >
              {done && <CheckCircle2 size={14} color="#34d399" />}
              Día {day.dayNumber} · {day.category}
            </button>
          );
        })}
      </nav>

      <section className="hero-card" aria-label="Resumen del día">
        <div className="hero-top">
          <span className="badge">{currentDay.category} · {currentDay.date}</span>
          <span className="muted">{completedCount}/4 bloques hoy</span>
        </div>
        <h2>{currentDay.theme}</h2>
        <div className="progress-track" aria-hidden="true">
          <div className="progress-fill" style={{ width: `${(completedCount / 4) * 100}%` }} />
        </div>
        <div className="hero-top" style={{ marginTop: 2 }}>
          <span className="muted">
            Balance 7d: {ioBalance.inputCount} Oído · {ioBalance.outputCount} Voz
          </span>
          {lowOutputWarning && (
            <span className="badge badge-warn">Mucho input, poco output: graba hoy</span>
          )}
        </div>
      </section>

      <div className="tablist" role="tablist" aria-label="Secciones de práctica">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`tab-${key}`}
            className="tab-btn"
            aria-selected={activeTab === key}
            onClick={() => setActiveTab(key)}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </div>

      {/* PANEL 1: LISTENING */}
      <section
        role="tabpanel"
        aria-labelledby="tab-listening"
        hidden={activeTab !== 'listening'}
      >
        <div className="panel-body">
          <div className="card">
            <div className="hero-top">
              <h3><Headphones size={18} /> {currentDay.listening.title}</h3>
              <span className="badge">{currentDay.listening.durationLabel}</span>
            </div>
            <p className="muted">
              {currentDay.listening.channelOrShow}
              {currentDay.listening.clipStartSec !== undefined && currentDay.listening.clipEndSec !== undefined
                ? ` · Segmento exacto: ${formatTimestamp(currentDay.listening.clipStartSec)} – ${formatTimestamp(currentDay.listening.clipEndSec)}`
                : ''}
            </p>

            {currentDay.listening.sourceType === 'youtube' && currentDay.listening.embedId ? (
              <div className="video-wrap">
                <iframe
                  key={`${currentDay.id}-${currentDay.listening.embedId}`}
                  src={`https://www.youtube-nocookie.com/embed/${currentDay.listening.embedId}?start=${currentDay.listening.clipStartSec ?? 0}${
                    currentDay.listening.clipEndSec ? `&end=${currentDay.listening.clipEndSec}` : ''
                  }&rel=0`}
                  title={currentDay.listening.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>
            ) : null}

            <div className="btn-row">
              <a
                className="btn btn-primary"
                href={
                  currentDay.listening.embedId && currentDay.listening.clipStartSec
                    ? `https://youtu.be/${currentDay.listening.embedId}?t=${currentDay.listening.clipStartSec}`
                    : currentDay.listening.url
                }
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={16} />
                Abrir en {currentDay.listening.sourceType === 'spotify' ? 'Spotify' : 'YouTube'}
              </a>
              <button
                type="button"
                className="btn"
                onClick={() => setShowTranscript((v) => !v)}
              >
                <BookOpen size={16} />
                {showTranscript ? 'Ocultar texto' : 'Ver texto (Paso B)'}
              </button>
            </div>

            {showTranscript && (
              <div className="transcript-box">{currentDay.listening.transcriptSnippet}</div>
            )}
          </div>

          <div className="card">
            <h3>Radar de Linking (Palabras "pegadas")</h3>
            <p className="muted">Escucha cómo se reducen estas uniones en el audio real:</p>
            {currentDay.listening.linkingPatterns.map((lp, idx) => (
              <div key={idx} className="linking-item">
                <div className="linking-pair">
                  <span>{lp.written}</span>
                  <span>→</span>
                  <span className="linking-spoken">{lp.spoken}</span>
                </div>
                <span className="muted">{lp.tipEs}</span>
              </div>
            ))}
          </div>

          <div className="card">
            <h3>Chequeo rápido</h3>
            {currentDay.listening.comprehension.map((q, idx) => (
              <div key={idx} className="linking-item">
                <strong>{q.question}</strong>
                {revealedAnswers[idx] ? (
                  <span className="muted" style={{ color: '#34d399' }}>{q.answerHint}</span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ alignSelf: 'flex-start', marginTop: 6 }}
                    onClick={() => setRevealedAnswers((r) => ({ ...r, [idx]: true }))}
                  >
                    Ver respuesta guía
                  </button>
                )}
              </div>
            ))}

            <button
              type="button"
              className={`btn ${progress.listeningDone ? 'btn-done' : 'btn-primary'}`}
              onClick={() => toggleProgress('listeningDone')}
            >
              <CheckCircle2 size={18} />
              {progress.listeningDone ? 'Listening completado ✓' : 'Marcar Listening completado'}
            </button>
          </div>
        </div>
      </section>

      {/* PANEL 2: SHADOWING */}
      <section
        role="tabpanel"
        aria-labelledby="tab-shadowing"
        hidden={activeTab !== 'shadowing'}
      >
        <div className="panel-body">
          <div className="card">
            <div className="hero-top">
              <h3><Mic size={18} /> Rutina de Shadowing</h3>
              <div className="btn-row">
                <button
                  type="button"
                  className={`btn btn-sm ${speechRate === 0.85 ? 'btn-primary' : ''}`}
                  onClick={() => setSpeechRate(0.85)}
                >
                  0.85x
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${speechRate === 1.0 ? 'btn-primary' : ''}`}
                  onClick={() => setSpeechRate(1.0)}
                >
                  1.0x
                </button>
              </div>
            </div>
            <p className="muted">{currentDay.shadowing.goalEs}</p>

            <div className="round-pills">
              {['Ronda 1\nCon texto', 'Ronda 2\nCon texto', 'Ronda 3\nSin texto', 'Ronda 4\nSin texto'].map(
                (label, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="round-pill"
                    data-done={shadowRounds[idx]}
                    onClick={() =>
                      setShadowRounds((prev) => prev.map((v, i) => (i === idx ? !v : v)))
                    }
                  >
                    {label}
                  </button>
                )
              )}
            </div>
          </div>

          {currentDay.shadowing.sentences.map((s, idx) => {
            const id = `shadow-${idx}`;
            const active = speakingId === id;
            return (
              <div key={idx} className="card">
                <p style={{ margin: 0, fontSize: '1.02rem', fontWeight: 600 }}>{s.text}</p>
                <span className="linking-spoken" style={{ fontSize: '0.88rem' }}>
                  Ritmo: {s.linkingGuide}
                </span>
                <p className="muted">{s.focusEs}</p>
                {isSpeechSupported() && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => handleSpeak(id, s.text)}
                  >
                    {active ? <Pause size={15} /> : <Play size={15} />}
                    {active ? 'Detener' : `Escuchar (${speechRate}x)`}
                  </button>
                )}
              </div>
            );
          })}

          <button
            type="button"
            className={`btn ${progress.shadowingDone ? 'btn-done' : 'btn-primary'}`}
            onClick={() => toggleProgress('shadowingDone')}
          >
            <CheckCircle2 size={18} />
            {progress.shadowingDone ? 'Shadowing completado ✓' : 'Marcar Shadowing completado'}
          </button>
        </div>
      </section>

      {/* PANEL 3: COMODINES */}
      <section
        role="tabpanel"
        aria-labelledby="tab-chunks"
        hidden={activeTab !== 'chunks'}
      >
        <div className="panel-body">
          <p className="section-label">Foco obligatorio de hoy (domina estos 2)</p>
          {currentDay.chunks.map((c, idx) => {
            const id = `chunk-${idx}`;
            const active = speakingId === id;
            const isFocus = idx < 2;
            return (
              <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {idx === 2 && (
                  <p className="section-label" style={{ marginTop: 6 }}>
                    Alternativas de referencia (opcional)
                  </p>
                )}
                <article className={`chunk-card ${isFocus ? 'chunk-focus' : ''}`}>
                  <div className="hero-top">
                    <span className="chunk-phrase">{c.phrase}</span>
                    <div className="btn-row">
                      {isFocus && <span className="badge">Foco #{idx + 1}</span>}
                      {isSpeechSupported() && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleSpeak(id, c.example)}
                          aria-label={`Escuchar ejemplo de ${c.phrase}`}
                        >
                          <Volume2 size={15} />
                          {active ? 'Detener' : 'Oír'}
                        </button>
                      )}
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: '0.92rem' }}>{c.meaningEs}</p>
                  <span className="badge badge-warn" style={{ alignSelf: 'flex-start' }}>
                    Evita el literal: {c.replacesLiteral}
                  </span>
                  <p className="muted" style={{ fontStyle: 'italic', color: '#e2e8f0' }}>
                    “{c.example}”
                  </p>
                  <div className="alt-list">
                    <strong style={{ color: '#cbd5e1', fontSize: '0.8rem' }}>Alternativas:</strong>
                    {c.alternatives.map((alt, i) => (
                      <span key={i}>• {alt}</span>
                    ))}
                  </div>
                </article>
              </div>
            );
          })}

          <button
            type="button"
            className={`btn ${progress.chunksDone ? 'btn-done' : 'btn-primary'}`}
            onClick={() => toggleProgress('chunksDone')}
          >
            <CheckCircle2 size={18} />
            {progress.chunksDone ? 'Comodines completados ✓' : 'Marcar Comodines completados'}
          </button>
        </div>
      </section>

      {/* PANEL 4: BITACORA & FOTO */}
      <section
        role="tabpanel"
        aria-labelledby="tab-output"
        hidden={activeTab !== 'output'}
      >
        <div className="panel-body">
          <div className="card">
            <div className="hero-top">
              <h3>Reto hablado de 2 minutos (No-Stop + QA)</h3>
              {followUpPrompt && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setFollowUpPrompt(null)}
                >
                  Volver al reto
                </button>
              )}
            </div>
            <p style={{ margin: 0, fontWeight: 600 }}>
              {followUpPrompt || currentDay.outputChallenge.promptEn}
            </p>
            <span className="badge badge-warn" style={{ alignSelf: 'flex-start' }}>
              Foco gramatical: {currentDay.outputChallenge.grammarTargetEs}
            </span>
            <p className="muted">
              Intenta incluir: {currentDay.outputChallenge.requiredChunks.slice(0, 2).join(' · ')}
            </p>

            <div className="btn-row" style={{ marginTop: 4 }}>
              <KeyRound size={16} color="#94a3b8" />
              <input
                type="password"
                inputMode="numeric"
                className="input-field"
                style={{ flex: 1 }}
                placeholder="PIN personal (solo se pide una vez)"
                value={pin}
                onChange={(e) => handlePinChange(e.target.value)}
              />
            </div>

            {recording && (
              <div className="rescue-box">
                <strong style={{ fontSize: '0.84rem', color: '#fbbf24' }}>
                  Regla No-Stop: prohibido parar o pasar a español. Si te trabas, usa un salvavidas:
                </strong>
                <div className="rescue-chips">
                  {RESCUE_CONNECTORS.map((c) => (
                    <span key={c} className="rescue-chip">
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="btn-row">
              {!recording ? (
                <button type="button" className="btn btn-primary" onClick={startRecording}>
                  <Mic size={16} />
                  {audioPayload ? 'Grabar nueva toma' : 'Grabar reto (máx 2 min)'}
                </button>
              ) : (
                <button type="button" className="btn btn-record" onClick={stopRecording}>
                  <Square size={16} />
                  Detener ({formatTimestamp(recordSeconds)} / 2:00)
                </button>
              )}

              {audioPayload && !recording && (
                <button
                  type="button"
                  className="btn"
                  disabled={evaluating}
                  onClick={handleEvaluateAudio}
                >
                  <Sparkles size={16} color="#34d399" />
                  {evaluating ? 'Evaluando audio...' : 'Evaluar con Auditor QA'}
                </button>
              )}
            </div>

            {audioUrl && (
              <>
                <span className="muted">
                  Tip QA: escúchate primero para cazar rodeos antes de pedir la evaluación.
                </span>
                <audio controls src={audioUrl} className="audio-player" />
              </>
            )}
            {evalError && <p style={{ margin: 0, color: '#f87171', fontSize: '0.86rem' }}>{evalError}</p>}

            {feedback && (
              <div className="feedback-card">
                <div className="hero-top">
                  <strong>Auditoría QA de tu audio</strong>
                  <span className="badge">{feedback.levelEstimate}</span>
                </div>
                <div>
                  <span className="muted">Lo que dijiste:</span>
                  <p style={{ margin: '4px 0 0', fontStyle: 'italic' }}>“{feedback.transcript}”</p>
                </div>
                {feedback.clarityFeedback && feedback.clarityFeedback.length > 0 && (
                  <div>
                    <strong>Claridad y Economía de palabras (QA):</strong>
                    <ul className="feedback-list">
                      {feedback.clarityFeedback.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {feedback.pronunciationTips?.length > 0 && (
                  <div>
                    <strong>Pronunciación y Linking:</strong>
                    <ul className="feedback-list">
                      {feedback.pronunciationTips.map((tip, i) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {feedback.grammarFixes?.length > 0 && (
                  <div>
                    <strong>Pasado y Sujetos:</strong>
                    <ul className="feedback-list">
                      {feedback.grammarFixes.map((fix, i) => (
                        <li key={i}>{fix}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div>
                  <strong>Versión B2 natural (concisa):</strong>
                  <p style={{ margin: '4px 0 0', color: '#34d399' }}>“{feedback.naturalVersion}”</p>
                  <div className="btn-row" style={{ marginTop: 8 }}>
                    {isSpeechSupported() && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handleSpeak('b2-natural', feedback.naturalVersion)}
                      >
                        <Volume2 size={14} />
                        {speakingId === 'b2-natural' ? 'Detener' : 'Oír versión B2'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => {
                        setPracticeTargetText(feedback.naturalVersion);
                        setFollowUpPrompt(null);
                        setAudioUrl(null);
                        setAudioPayload(null);
                        setEvalError(null);
                      }}
                    >
                      <Mic size={14} />
                      Pulir pronunciación leyendo esta B2
                    </button>
                  </div>
                </div>
                {feedback.followUpQuestion && (
                  <div
                    style={{
                      borderTop: '1px solid var(--border)',
                      paddingTop: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                    }}
                  >
                    <strong style={{ color: '#fbbf24' }}>Repregunta en vivo (sin guion):</strong>
                    <p style={{ margin: 0 }}>“{feedback.followUpQuestion}”</p>
                    <div className="btn-row">
                      {isSpeechSupported() && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => handleSpeak('followup-q', feedback.followUpQuestion!)}
                        >
                          <Volume2 size={14} />
                          {speakingId === 'followup-q' ? 'Detener' : 'Oír pregunta'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => {
                          setFollowUpPrompt(feedback.followUpQuestion!);
                          setPracticeTargetText(null);
                          setAudioUrl(null);
                          setAudioPayload(null);
                          setEvalError(null);
                        }}
                      >
                        <Mic size={14} />
                        Responder esta repregunta
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {practiceTargetText && (
              <div className="feedback-card" style={{ borderColor: '#fbbf24' }}>
                <div className="hero-top">
                  <strong style={{ color: '#fbbf24' }}>Modo Pulido de Pronunciación</strong>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setPracticeTargetText(null)}
                  >
                    Salir
                  </button>
                </div>
                <p style={{ margin: 0, fontSize: '0.92rem' }}>
                  Lee esto en voz alta, grábate arriba y vuelve a evaluar:
                </p>
                <p style={{ margin: 0, color: '#34d399', fontWeight: 600 }}>
                  “{practiceTargetText}”
                </p>
              </div>
            )}
          </div>

          <div className="card">
            <h3>Guardar evidencia / foto del Listening</h3>
            <p className="muted">
              Sube una foto de tus apuntes del audio o anota las frases que se te escaparon (se guarda localmente en tu celular).
            </p>
            <textarea
              className="textarea"
              placeholder="Ej: Hoy entendí el 60% sin subtítulos. Me costó 'I would've told you'..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
            />

            <label className="upload-box">
              <Camera size={22} />
              <span>{draftImage ? 'Cambiar foto seleccionada' : 'Tomar o subir foto de tus apuntes'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => handleImagePick(e.target.files?.[0])}
              />
            </label>

            {draftImage && <img src={draftImage} alt="Vista previa de apuntes" className="log-preview" />}

            <button
              type="button"
              className="btn btn-primary"
              disabled={savingLog || (!noteText.trim() && !draftImage && !feedback)}
              onClick={handleSaveLog}
            >
              {savingLog ? 'Guardando...' : 'Guardar en Bitácora'}
            </button>
          </div>

          {logs.length > 0 && (
            <div className="card">
              <h3>Historial reciente ({logs.length})</h3>
              {logs.map((log) => (
                <div key={log.id} className="log-item">
                  <div className="log-head">
                    <span>{log.date}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Eliminar registro"
                      onClick={() => handleDeleteLog(log.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {log.note && <p style={{ margin: 0, fontSize: '0.9rem' }}>{log.note}</p>}
                  {log.feedback && (
                    <div className="feedback-card" style={{ padding: 10 }}>
                      <div className="hero-top">
                        <strong>Feedback IA</strong>
                        <span className="badge">{log.feedback.levelEstimate}</span>
                      </div>
                      <p style={{ margin: 0, color: '#34d399', fontSize: '0.84rem' }}>
                        “{log.feedback.naturalVersion}”
                      </p>
                    </div>
                  )}
                  {log.imageDataUrl && (
                    <img src={log.imageDataUrl} alt="Apuntes de listening" className="log-preview" />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
