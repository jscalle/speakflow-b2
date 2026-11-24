let activeAudio: HTMLAudioElement | null = null;
let activeRequestId = 0;
const audioCache = new Map<string, string>();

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
}

function speakWithBrowserFallback(
  text: string,
  lang: 'es-CO' | 'en-US',
  rate: number,
  onEnd?: () => void
): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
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
  if (onEnd) {
    utterance.onend = onEnd;
    utterance.onerror = onEnd;
  }
  window.speechSynthesis.speak(utterance);
}

async function speakNatural(
  text: string,
  lang: 'es-CO' | 'en-US',
  rate: number,
  onEnd?: () => void
): Promise<void> {
  const clean = text.trim();
  if (!clean) {
    onEnd?.();
    return;
  }

  stopSpeaking();
  const reqId = activeRequestId;
  const pin = typeof localStorage !== 'undefined' ? (localStorage.getItem('speakflow_pin') || '').trim() : '';
  const slow = rate < 0.92;

  if (!pin) {
    speakWithBrowserFallback(clean, lang, rate, onEnd);
    return;
  }

  const cacheKey = `${lang}|${slow ? 'slow' : 'norm'}|${clean}`;
  let blobUrl = audioCache.get(cacheKey);

  try {
    if (!blobUrl) {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin, text: clean, lang, slow }),
      });
      if (!res.ok) {
        throw new Error('TTS unavailable');
      }
      const blob = await res.blob();
      blobUrl = URL.createObjectURL(blob);
      audioCache.set(cacheKey, blobUrl);
    }

    if (reqId !== activeRequestId) return;

    const audio = new Audio(blobUrl);
    activeAudio = audio;
    audio.onended = () => {
      if (activeAudio === audio) activeAudio = null;
      onEnd?.();
    };
    audio.onerror = () => {
      if (activeAudio === audio) activeAudio = null;
      speakWithBrowserFallback(clean, lang, rate, onEnd);
    };
    await audio.play();
  } catch {
    if (reqId !== activeRequestId) return;
    speakWithBrowserFallback(clean, lang, rate, onEnd);
  }
}

export function speakEnglish(text: string, rate = 1.0, onEnd?: () => void): void {
  void speakNatural(text, 'en-US', rate, onEnd);
}

export function speakSpanish(text: string, onEnd?: () => void): void {
  void speakNatural(text, 'es-CO', 1.0, onEnd);
}
