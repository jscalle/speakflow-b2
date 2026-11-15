import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Camera,
  CheckCircle2,
  ExternalLink,
  Flame,
  Headphones,
  MessageSquareQuote,
  Mic,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { DayPlan, DayProgress, ExerciseLog } from './types';
import {
  calculateStreak,
  compressImageFile,
  deleteExerciseLog,
  getDayProgress,
  getExerciseLogs,
  saveDayProgress,
  saveExerciseLog,
} from './lib/storage';
import { isSpeechSupported, speakEnglish, stopSpeaking } from './lib/speech';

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
  }, [currentDay?.id]);

  const streak = useMemo(() => calculateStreak(days), [days, progress]);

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

  async function handleSaveLog() {
    if (!currentDay || (!noteText.trim() && !draftImage)) return;
    setSavingLog(true);
    try {
      const entry: ExerciseLog = {
        id: `${currentDay.id}-${Date.now()}`,
        dayId: currentDay.id,
        date: currentDay.date,
        note: noteText.trim(),
        imageDataUrl: draftImage,
        createdAt: new Date().toISOString(),
      };
      await saveExerciseLog(entry);
      const updated = await getExerciseLogs();
      setLogs(updated);
      setNoteText('');
      setDraftImage(undefined);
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
          {currentDay.chunks.map((c, idx) => {
            const id = `chunk-${idx}`;
            const active = speakingId === id;
            return (
              <article key={idx} className="chunk-card">
                <div className="hero-top">
                  <span className="chunk-phrase">{c.phrase}</span>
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
            <h3>Reto hablado de 2 minutos</h3>
            <p style={{ margin: 0, fontWeight: 600 }}>{currentDay.outputChallenge.promptEn}</p>
            <span className="badge badge-warn" style={{ alignSelf: 'flex-start' }}>
              Foco gramatical: {currentDay.outputChallenge.grammarTargetEs}
            </span>
            <p className="muted">
              Intenta incluir: {currentDay.outputChallenge.requiredChunks.join(' · ')}
            </p>
          </div>

          <div className="card">
            <h3>Guardar evidencia / foto del Listening</h3>
            <p className="muted">
              Sube una foto de tus apuntes del audio de 5 min o anota las frases que se te escaparon (se guarda localmente en tu celular).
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
              disabled={savingLog || (!noteText.trim() && !draftImage)}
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
