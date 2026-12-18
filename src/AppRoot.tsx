import { useState } from 'react';
import AudioFirstApp from './v2/AudioFirstApp';
import { type V2VisualTheme, loadV2Theme, saveV2Theme } from './v2/lib/storage';
import './v2/v2.css';

export default function AppRoot() {
  const [v2Theme, setV2Theme] = useState<V2VisualTheme>(loadV2Theme);

  const handleToggleTheme = () => {
    setV2Theme((prev) => {
      const next: V2VisualTheme = prev === 'obsidian' ? 'pearl' : 'obsidian';
      saveV2Theme(next);
      return next;
    });
  };

  return <AudioFirstApp theme={v2Theme} onToggleTheme={handleToggleTheme} />;
}
