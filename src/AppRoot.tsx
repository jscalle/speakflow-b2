import { useEffect, useState } from 'react';
import App from './App';
import AudioFirstApp from './v2/AudioFirstApp';
import { stopSpeaking } from './lib/speech';
import './v2/v2.css';

type AppVersion = 'new' | 'old';

const VERSION_STORAGE_KEY = 'speakflow_app_version';

function loadInitialVersion(): AppVersion {
  try {
    const saved = localStorage.getItem(VERSION_STORAGE_KEY);
    if (saved === 'old' || saved === 'new') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'new';
}

export default function AppRoot() {
  const [version, setVersion] = useState<AppVersion>(loadInitialVersion);

  useEffect(() => {
    try {
      localStorage.setItem(VERSION_STORAGE_KEY, version);
    } catch {
      // Ignore storage errors
    }
  }, [version]);

  const handleSwitch = (next: AppVersion) => {
    if (next === version) return;
    stopSpeaking();
    setVersion(next);
  };

  return (
    <>
      <nav className="version-bar" aria-label="Selector de versión de SpeakFlow">
        <div className="version-bar-inner">
          <span className="version-bar-label">SpeakFlow</span>
          <div className="version-switch" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={version === 'new'}
              className={`version-switch-btn ${version === 'new' ? 'active' : ''}`}
              onClick={() => handleSwitch('new')}
            >
              New · Audio
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={version === 'old'}
              className={`version-switch-btn ${version === 'old' ? 'active' : ''}`}
              onClick={() => handleSwitch('old')}
            >
              Old · Classic
            </button>
          </div>
        </div>
      </nav>

      {version === 'new' ? <AudioFirstApp /> : <App />}
    </>
  );
}
