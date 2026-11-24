export type SpeechStatus = 'idle' | 'loading' | 'playing';

let activeAudio: HTMLAudioElement | null = null;
let activeRequestId = 0;
let currentStatus: SpeechStatus = 'idle';
const audioCache = new Map<string, string>();
const listeners = new Set<(status: SpeechStatus) => void>();

function setStatus(status: SpeechStatus) {
  currentStatus = status;
  listeners.forEach((fn) => fn(status));
}

export function getSpeechStatus(): SpeechStatus {
  return currentStatus;
}

export function subscribeSpeechStatus(fn: (status: SpeechStatus) => void): () => void {
  listeners.add(fn);
  fn(currentStatus);
  return () => {
    listeners.delete(fn);
  };
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && ('Audio' in window || 'speechSynthesis' in window);
}

export function stopSpeaking(): void {
  activeRequestId += 1;
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
    activeAudio = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  setStatus('idle');
}

function speakWithBrowserFallback(
  text: string,
  lang: 'es-CO' | 'en-US',
  rate: number,
  onEnd?: () => void
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    setStatus('idle');
    onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = lang;
  utterance.rate = rate;

  const voices = window.speechSynthesis.getVoices();
  const preferred =
    lang === 'es-CO'
      ? voices.find((v) => /es[-_]CO/i.test(v.lang)) ||
        voices.find((v) => /es[-_](419|MX|US|LA)/i.test(v.lang)) ||
        voices.find((v) => v.lang.startsWith('es'))
      : voices.find((v) => v.lang === 'en-US' && /natural|samantha|daniel|google/i.test(v.name)) ||
        voices.find((v) => v.lang.startsWith('en-US')) ||
        voices.find((v) => v.lang.startsWith('en'));

  if (preferred) {
    utterance.voice = preferred;
  }
  setStatus('playing');
  utterance.onend = () => {
    setStatus('idle');
    onEnd?.();
  };
  utterance.onerror = () => {
    setStatus('idle');
    onEnd?.();
  };
  window.speechSynthesis.speak(utterance);
}

/** Split long text into short sentences (~90-130 chars) so sentence 1 starts fast while sentence 2 prefetches. */
function splitIntoChunks(text: string): string[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) return [text];

  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if (buf && (buf + ' ' + s).length > 135) {
      chunks.push(buf);
      buf = s;
    } else {
      buf = buf ? `${buf} ${s}` : s;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

async function fetchTtsChunk(
  pin: string,
  chunk: string,
  lang: 'es-CO' | 'en-US',
  slow: boolean
): Promise<string> {
  const cacheKey = `${lang}|${slow ? 'slow' : 'norm'}|${chunk}`;
  const cached = audioCache.get(cacheKey);
  if (cached) return cached;

  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, text: chunk, lang, slow }),
  });
  if (!res.ok) throw new Error('TTS unavailable');
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  audioCache.set(cacheKey, blobUrl);
  return blobUrl;
}

function playBlobUrl(blobUrl: string, reqId: number, playbackRate = 1.0): Promise<void> {
  return new Promise((resolve, reject) => {
    if (reqId !== activeRequestId) {
      resolve();
      return;
    }
    const audio = new Audio(blobUrl);
    audio.playbackRate = Math.max(0.6, Math.min(2.0, playbackRate));
    activeAudio = audio;
    setStatus('playing');
    audio.onended = () => {
      if (activeAudio === audio) activeAudio = null;
      resolve();
    };
    audio.onerror = () => {
      if (activeAudio === audio) activeAudio = null;
      reject(new Error('Audio play error'));
    };
    audio.play().catch(reject);
  });
}

export function setActivePlaybackRate(rate: number): void {
  if (activeAudio) {
    activeAudio.playbackRate = Math.max(0.6, Math.min(2.0, rate));
  }
}

async function speakNatural(
  text: string,
  lang: 'es-CO' | 'en-US',
  rate: number,
  onEnd?: () => void,
  forceBrowser = false
): Promise<void> {
  const clean = text.trim();
  if (!clean) {
    onEnd?.();
    return;
  }

  stopSpeaking();
  const reqId = activeRequestId;
  const pin =
    typeof localStorage !== 'undefined' ? (localStorage.getItem('speakflow_pin') || '').trim() : '';
  const slow = lang === 'en-US' && rate < 0.92;

  if (!pin || forceBrowser) {
    speakWithBrowserFallback(clean, lang, rate, onEnd);
    return;
  }

  const chunks = splitIntoChunks(clean);
  setStatus('loading');
  // For English slow mode, Gemini already slows it down so audio plays at 1.0x;
  // For Spanish explanations (or sped-up playback), apply native playbackRate cleanly.
  const audioRate = lang === 'es-CO' ? rate : slow ? 1.0 : rate;

  try {
    // Pipeline: fetch chunk i+1 in parallel while chunk i plays!
    let nextPromise: Promise<string> | null = fetchTtsChunk(pin, chunks[0], lang, slow);

    for (let i = 0; i < chunks.length; i++) {
      if (reqId !== activeRequestId) return;
      const currentUrl = await nextPromise!;
      if (reqId !== activeRequestId) return;

      // Prefetch next chunk immediately while current chunk plays
      nextPromise =
        i + 1 < chunks.length ? fetchTtsChunk(pin, chunks[i + 1], lang, slow) : null;

      await playBlobUrl(currentUrl, reqId, audioRate);
    }

    if (reqId === activeRequestId) {
      setStatus('idle');
      onEnd?.();
    }
  } catch {
    if (reqId !== activeRequestId) return;
    speakWithBrowserFallback(clean, lang, rate, onEnd);
  }
}

export function speakEnglish(text: string, rate = 1.0, onEnd?: () => void): void {
  void speakNatural(text, 'en-US', rate, onEnd, false);
}

export function speakSpanish(
  text: string,
  onEnd?: () => void,
  rate = 1.15,
  forceBrowser = false
): void {
  void speakNatural(text, 'es-CO', rate, onEnd, forceBrowser);
}
