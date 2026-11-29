import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Headphones,
  Link2,
  Loader2,
  Music,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { SongLesson, SongStanza } from '../types';
import { isSpeechSupported, speakEnglish, speakSpanish, stopSpeaking } from '../lib/speech';

interface Props {
  pin: string;
  onSongCompleted?: (songId: string) => void;
}

type SongStep = 'lyrics' | 'shadowing' | 'fill' | 'free';

const CUSTOM_SONGS_KEY = 'speakflow_custom_songs_v1';
const COMPLETED_SONGS_KEY = 'speakflow_completed_songs_v1';

function formatSec(sec: number): string {
  const m = Math.floor(Math.max(0, sec) / 60);
  const s = Math.floor(Math.max(0, sec) % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function loadCustomSongs(): SongLesson[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SONGS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function loadCompletedSongIds(): string[] {
  try {
    const raw = localStorage.getItem(COMPLETED_SONGS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export default function SongsTab({ pin, onSongCompleted }: Props) {
  const [poolSongs, setPoolSongs] = useState<SongLesson[]>([]);
  const [customSongs, setCustomSongs] = useState<SongLesson[]>(() => loadCustomSongs());
  const [completedIds, setCompletedIds] = useState<string[]>(() => loadCompletedSongIds());
  const [selectedSongId, setSelectedSongId] = useState<string>('');

  // Custom YouTube import form
  const [ytInput, setYtInput] = useState('');
  const [manualQuery, setManualQuery] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Active song learning state
  const [step, setStep] = useState<SongStep>('lyrics');
  const [stanzaIdx, setStanzaIdx] = useState(0);
  const [playerStartSec, setPlayerStartSec] = useState(0);
  const [playerReloadKey, setPlayerReloadKey] = useState(0);
  const [shadowRounds, setShadowRounds] = useState<boolean[]>([false, false, false]);
  const [showEsInFree, setShowEsInFree] = useState(false);

  // Fill-in-the-blank state (key = blankIndex within stanza -> picked word)
  const [filledWords, setFilledWords] = useState<Record<number, string>>({});
  const [activeBlankSlot, setActiveBlankSlot] = useState<number>(0);

  useEffect(() => {
    fetch('/data/songs-pool.json')
      .then((r) => (r.ok ? r.json() : []))
      .then((data: SongLesson[]) => {
        setPoolSongs(data);
        if (data.length > 0) {
          setSelectedSongId((prev) => prev || data[0].id);
        }
      })
      .catch(() => {});
  }, []);

  const allSongs = useMemo(() => [...customSongs, ...poolSongs], [customSongs, poolSongs]);

  const activeSong = useMemo(
    () => allSongs.find((s) => s.id === selectedSongId) ?? allSongs[0] ?? null,
    [allSongs, selectedSongId]
  );

  const activeStanza: SongStanza | null = activeSong?.stanzas[stanzaIdx] ?? null;

  useEffect(() => {
    stopSpeaking();
    setStanzaIdx(0);
    setStep('lyrics');
    setShadowRounds([false, false, false]);
    setFilledWords({});
    setActiveBlankSlot(0);
    setShowEsInFree(false);
    if (activeSong?.stanzas[0]) {
      setPlayerStartSec(activeSong.stanzas[0].startSec);
      setPlayerReloadKey((k) => k + 1);
    }
  }, [activeSong?.id]);

  useEffect(() => {
    setShadowRounds([false, false, false]);
    setFilledWords({});
    setActiveBlankSlot(0);
  }, [stanzaIdx, step]);

  // Shuffled word pool for the active stanza's Fill-in-the-Blank step
  const blankPool = useMemo(() => {
    if (!activeStanza) return [];
    const words = new Set<string>();
    for (const b of activeStanza.blanks) {
      words.add(b.word);
      for (const d of b.distractors) words.add(d);
    }
    return shuffle([...words]);
  }, [activeSong?.id, stanzaIdx]);

  function jumpPlayerToStanza(idx: number) {
    if (!activeSong) return;
    const st = activeSong.stanzas[idx];
    if (!st) return;
    setStanzaIdx(idx);
    setPlayerStartSec(st.startSec);
    setPlayerReloadKey((k) => k + 1);
  }

  async function handleImportYouTube() {
    if (!ytInput.trim()) return;
    if (!pin.trim()) {
      setImportError('Primero conecta tu PIN arriba para analizar canciones de YouTube.');
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      const res = await fetch('/api/song', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: pin.trim(),
          youtubeUrl: ytInput.trim(),
          manualQuery: manualQuery.trim() || undefined,
          genre: 'Mi Canción',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'No se pudo analizar la canción');
      }
      const song = data as SongLesson;
      const nextCustom = [song, ...customSongs.filter((s) => s.id !== song.id)].slice(0, 15);
      setCustomSongs(nextCustom);
      localStorage.setItem(CUSTOM_SONGS_KEY, JSON.stringify(nextCustom));
      setSelectedSongId(song.id);
      setYtInput('');
      setManualQuery('');
    } catch (err: any) {
      setImportError(err?.message || 'Error importando canción');
    } finally {
      setImporting(false);
    }
  }

  function removeCustomSong(id: string) {
    const next = customSongs.filter((s) => s.id !== id);
    setCustomSongs(next);
    localStorage.setItem(CUSTOM_SONGS_KEY, JSON.stringify(next));
    if (selectedSongId === id && poolSongs[0]) {
      setSelectedSongId(poolSongs[0].id);
    }
  }

  function handlePickBlankWord(word: string) {
    if (!activeStanza || activeStanza.blanks.length === 0) return;
    const slot = activeBlankSlot < activeStanza.blanks.length ? activeBlankSlot : 0;
    const next = { ...filledWords, [slot]: word };
    setFilledWords(next);
    // Auto-advance to next unfilled slot
    const nextUnfilled = activeStanza.blanks.findIndex((_, i) => !next[i]);
    if (nextUnfilled !== -1) setActiveBlankSlot(nextUnfilled);
  }

  function markSongCompleted() {
    if (!activeSong) return;
    if (!completedIds.includes(activeSong.id)) {
      const next = [...completedIds, activeSong.id];
      setCompletedIds(next);
      localStorage.setItem(COMPLETED_SONGS_KEY, JSON.stringify(next));
      onSongCompleted?.(activeSong.id);
    }
  }

  const allBlanksCorrect = useMemo(() => {
    if (!activeStanza || activeStanza.blanks.length === 0) return false;
    return activeStanza.blanks.every(
      (b, idx) => filledWords[idx]?.toLowerCase() === b.word.toLowerCase()
    );
  }, [activeStanza, filledWords]);

  function renderLineWithBlanks(lineText: string, lineIndex: number) {
    if (!activeStanza) return lineText;
    const blankIdx = activeStanza.blanks.findIndex((b) => b.lineIndex === lineIndex);
    if (blankIdx === -1) return lineText;

    const blank = activeStanza.blanks[blankIdx];
    const escaped = blank.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = lineText.split(new RegExp(`(\\b${escaped}\\b)`, 'i'));
    const picked = filledWords[blankIdx];
    const isCorrect = picked && picked.toLowerCase() === blank.word.toLowerCase();
    const isActive = activeBlankSlot === blankIdx;

    let replaced = false;
    return parts.map((part, i) => {
      if (!replaced && part.toLowerCase() === blank.word.toLowerCase()) {
        replaced = true;
        return (
          <button
            key={i}
            type="button"
            className="blank-slot"
            data-state={picked ? (isCorrect ? 'ok' : 'wrong') : isActive ? 'active' : 'empty'}
            onClick={() => setActiveBlankSlot(blankIdx)}
          >
            {picked || '______'}
          </button>
        );
      }
      return <span key={i}>{part}</span>;
    });
  }

  return (
    <div className="panel-body">
      {/* 1. Curated Reggae A2 Pool + Custom YouTube Song Loader */}
      <div className="card">
        <div className="hero-top">
          <h3>
            <Music size={18} color="#34d399" /> Pool Musical (Reggae A2 + Tus Canciones)
          </h3>
          <span className="badge">{completedIds.length} dominadas</span>
        </div>

        <div className="day-bar">
          {allSongs.map((s) => {
            const done = completedIds.includes(s.id);
            const isCustom = customSongs.some((c) => c.id === s.id);
            return (
              <button
                key={s.id}
                type="button"
                className="day-chip"
                aria-pressed={activeSong?.id === s.id}
                onClick={() => setSelectedSongId(s.id)}
              >
                {done && <CheckCircle2 size={14} color="#34d399" />}
                {isCustom ? '⭐ ' : '🎵 '}
                {s.title} ({s.level})
              </button>
            );
          })}
        </div>

        {/* Paste ANY YouTube Song URL */}
        <div className="linking-item" style={{ gap: 8 }}>
          <strong style={{ fontSize: '0.88rem' }}>
            <Link2 size={14} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} />
            Practicar cualquier canción desde YouTube
          </strong>
          <input
            type="url"
            className="input-field"
            placeholder="Pega el link de YouTube (ej. https://www.youtube.com/watch?v=...)"
            value={ytInput}
            onChange={(e) => setYtInput(e.target.value)}
          />
          <div className="btn-row">
            <input
              type="text"
              className="input-field"
              style={{ flex: 1 }}
              placeholder="Opcional: Canción - Artista (si el título del video es raro)"
              value={manualQuery}
              onChange={(e) => setManualQuery(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              disabled={importing || !ytInput.trim()}
              onClick={handleImportYouTube}
            >
              {importing ? <Loader2 size={16} className="spin" /> : <Sparkles size={16} />}
              {importing ? 'Preparando...' : 'Cargar'}
            </button>
          </div>
          {importError && <p style={{ margin: 0, color: '#f87171', fontSize: '0.84rem' }}>{importError}</p>}
        </div>
      </div>

      {/* 2. Active Song Player & Stanza Selector */}
      {activeSong && activeStanza && (
        <>
          <div className="card">
            <div className="hero-top">
              <div>
                <h3 style={{ margin: 0 }}>{activeSong.title}</h3>
                <p className="muted">
                  {activeSong.artist} · {activeSong.genre} ({activeSong.level})
                </p>
              </div>
              <div className="btn-row">
                {customSongs.some((c) => c.id === activeSong.id) && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Eliminar canción guardada"
                    onClick={() => removeCustomSong(activeSong.id)}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                <a
                  className="btn btn-sm"
                  href={`https://youtu.be/${activeSong.embedId}?t=${activeStanza.startSec}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <ExternalLink size={14} /> YouTube
                </a>
              </div>
            </div>

            <div className="video-wrap">
              <iframe
                key={`${activeSong.embedId}-${playerReloadKey}`}
                src={`https://www.youtube-nocookie.com/embed/${activeSong.embedId}?start=${playerStartSec}&rel=0`}
                title={activeSong.title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>

            {/* Stanza selector */}
            <div className="day-bar">
              {activeSong.stanzas.map((st, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="day-chip"
                  aria-pressed={stanzaIdx === idx}
                  onClick={() => jumpPlayerToStanza(idx)}
                >
                  Estrofa {idx + 1} ({formatSec(st.startSec)})
                </button>
              ))}
            </div>

            {/* 4-Step Song Method Switcher */}
            <div className="song-steps" role="tablist" aria-label="Fases de la canción">
              {(
                [
                  ['lyrics', '1. EN + ES'],
                  ['shadowing', '2. Shadowing'],
                  ['fill', '3. Completa'],
                  ['free', '4. Sin apoyo'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={step === key}
                  className="round-pill"
                  data-done={step === key}
                  onClick={() => setStep(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* STEP 1: LYRICS EN + ES + REUSABLE CHUNKS */}
          {step === 'lyrics' && (
            <div className="card">
              <div className="hero-top">
                <h3>Estrofa {stanzaIdx + 1} · Entender el sentido</h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => jumpPlayerToStanza(stanzaIdx)}
                >
                  <Play size={14} /> Saltar a {formatSec(activeStanza.startSec)}
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {activeStanza.linesEn.map((en, i) => (
                  <div key={i} className="linking-item" style={{ gap: 4 }}>
                    <div className="hero-top">
                      <strong style={{ color: '#f8fafc' }}>{en}</strong>
                      {isSpeechSupported() && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label="Oír línea lento"
                          onClick={() => speakEnglish(en, 0.8)}
                        >
                          <Volume2 size={14} />
                        </button>
                      )}
                    </div>
                    <span className="muted" style={{ color: '#a7f3d0' }}>
                      {activeStanza.linesEs[i]}
                    </span>
                  </div>
                ))}
              </div>

              {activeSong.reusableChunks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
                  <span className="section-label">Conjuntos útiles para hablar en tu día a día:</span>
                  {activeSong.reusableChunks.map((ch, idx) => (
                    <div key={idx} className="linking-item" style={{ gap: 4 }}>
                      <div className="hero-top">
                        <strong style={{ color: '#34d399' }}>{ch.phrase}</strong>
                        {isSpeechSupported() && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => speakEnglish(ch.exampleEn, 0.9)}
                          >
                            <Volume2 size={14} /> Oír
                          </button>
                        )}
                      </div>
                      <span className="muted">{ch.meaningEs}</span>
                      <span style={{ fontSize: '0.84rem', fontStyle: 'italic', color: '#cbd5e1' }}>
                        “{ch.exampleEn}”
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <button type="button" className="btn btn-primary" onClick={() => setStep('shadowing')}>
                Pasar a Shadowing de esta estrofa →
              </button>
            </div>
          )}

          {/* STEP 2: STANZA-BY-STANZA SHADOWING */}
          {step === 'shadowing' && (
            <div className="card">
              <div className="hero-top">
                <h3>
                  <Headphones size={18} /> Shadowing · Estrofa {stanzaIdx + 1}
                </h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => jumpPlayerToStanza(stanzaIdx)}
                >
                  <Play size={14} /> Video {formatSec(activeStanza.startSec)}
                </button>
              </div>

              <div className="anti-translate-banner">
                <div className="hero-top">
                  <strong>Guía de pronunciación y linking:</strong>
                  {isSpeechSupported() && (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => speakSpanish(activeStanza.linkingTipEs)}
                    >
                      <Volume2 size={14} color="#34d399" />
                    </button>
                  )}
                </div>
                <span>{activeStanza.linkingTipEs}</span>
              </div>

              <div className="transcript-box">
                {activeStanza.linesEn.join('\n')}
              </div>

              <div className="btn-row">
                {isSpeechSupported() && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => speakEnglish(activeStanza.linesEn.join('. '), 0.78)}
                    >
                      <Volume2 size={15} /> Voz lenta (0.78x)
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => speakEnglish(activeStanza.linesEn.join('. '), 1.0)}
                    >
                      <Volume2 size={15} /> Voz normal (1.0x)
                    </button>
                  </>
                )}
              </div>

              <div className="round-pills" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                {['Ronda 1\nLento 0.8x', 'Ronda 2\nCon música', 'Ronda 3\nCantando'].map(
                  (label, i) => (
                    <button
                      key={i}
                      type="button"
                      className="round-pill"
                      data-done={shadowRounds[i]}
                      onClick={() =>
                        setShadowRounds((prev) => prev.map((v, idx) => (idx === i ? !v : v)))
                      }
                    >
                      {label}
                    </button>
                  )
                )}
              </div>

              <button type="button" className="btn btn-primary" onClick={() => setStep('fill')}>
                Probar memoria: Completa las palabras →
              </button>
            </div>
          )}

          {/* STEP 3: FILL-IN-THE-BLANK WITH WORD POOL */}
          {step === 'fill' && (
            <div className="card">
              <div className="hero-top">
                <h3>Completa la Estrofa {stanzaIdx + 1}</h3>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    setFilledWords({});
                    setActiveBlankSlot(0);
                  }}
                >
                  <RotateCcw size={14} /> Reiniciar
                </button>
              </div>
              <p className="muted">
                Escucha la estrofa y toca la palabra correcta del pool para llenar cada espacio:
              </p>

              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => jumpPlayerToStanza(stanzaIdx)}
                >
                  <Play size={14} /> Oír en YouTube ({formatSec(activeStanza.startSec)})
                </button>
                {isSpeechSupported() && (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => speakEnglish(activeStanza.linesEn.join('. '), 0.85)}
                  >
                    <Volume2 size={14} /> Oír estrofa (0.85x)
                  </button>
                )}
              </div>

              <div className="transcript-box" style={{ lineHeight: 2.1 }}>
                {activeStanza.linesEn.map((line, i) => (
                  <div key={i}>{renderLineWithBlanks(line, i)}</div>
                ))}
              </div>

              {activeStanza.blanks.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span className="section-label">
                    Pool de palabras (elige para el espacio #{activeBlankSlot + 1}):
                  </span>
                  <div className="rescue-chips">
                    {blankPool.map((w) => (
                      <button
                        key={w}
                        type="button"
                        className="btn btn-sm"
                        onClick={() => handlePickBlankWord(w)}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {allBlanksCorrect && (
                <div className="feedback-card" style={{ borderColor: '#34d399' }}>
                  <strong style={{ color: '#34d399' }}>
                    ✅ ¡Perfecto! Ya interiorizaste esta estrofa sin traducir.
                  </strong>
                  <div className="btn-row">
                    {stanzaIdx + 1 < activeSong.stanzas.length ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          jumpPlayerToStanza(stanzaIdx + 1);
                          setStep('lyrics');
                        }}
                      >
                        Ir a Estrofa {stanzaIdx + 2} →
                      </button>
                    ) : (
                      <button type="button" className="btn btn-primary" onClick={() => setStep('free')}>
                        Ir al reto final (Sin apoyo) →
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 4: FREE SING-ALONG / NO-TRANSLATION RECALL */}
          {step === 'free' && (
            <div className="card">
              <h3>Paso Final · Escucha y canta sin traducir</h3>
              <p className="muted">
                Pon la canción desde el inicio e intenta seguirla entendiendo la idea en inglés directo:
              </p>
              <div className="btn-row">
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => jumpPlayerToStanza(0)}
                >
                  <Play size={14} /> Reproducir desde el inicio
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowEsInFree((v) => !v)}
                >
                  {showEsInFree ? 'Ocultar letra de apoyo' : 'Ver letra solo EN'}
                </button>
              </div>

              {showEsInFree && (
                <div className="transcript-box">
                  {activeSong.stanzas.map((st, idx) => (
                    <div key={idx} style={{ marginBottom: 12 }}>
                      <strong style={{ color: '#34d399', fontSize: '0.8rem' }}>
                        Estrofa {idx + 1} ({formatSec(st.startSec)})
                      </strong>
                      <div>{st.linesEn.join('\n')}</div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                className={`btn ${
                  completedIds.includes(activeSong.id) ? 'btn-done' : 'btn-primary'
                }`}
                onClick={markSongCompleted}
              >
                <CheckCircle2 size={18} />
                {completedIds.includes(activeSong.id)
                  ? 'Canción dominada ✓ (+50 XP)'
                  : 'Marcar canción dominada (+50 XP)'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
