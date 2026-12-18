import { Bookmark, Cloud, CloudOff, Flame, Sparkles } from 'lucide-react';
import { DAILY_GOAL_MINUTES } from '../lib/storage';

export type SyncStatus = 'synced' | 'syncing' | 'offline';

interface DailyFitnessRingProps {
  todayMinutes: number;
  streakDays: number;
  syncStatus: SyncStatus;
  completedCount: number;
  totalCount: number;
  bookmarkCount: number;
  showBookmarks: boolean;
  onToggleBookmarks: () => void;
}

export default function DailyFitnessRing({
  todayMinutes,
  streakDays,
  syncStatus,
  completedCount,
  totalCount,
  bookmarkCount,
  showBookmarks,
  onToggleBookmarks,
}: DailyFitnessRingProps) {
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const pct = Math.min(1, todayMinutes / DAILY_GOAL_MINUTES);
  const dashOffset = circumference * (1 - pct);
  const displayMin = Math.floor(todayMinutes);
  const goalReached = todayMinutes >= DAILY_GOAL_MINUTES;

  return (
    <section className="v2-fitness-card" aria-label="Meta diaria y racha">
      <div className="v2-ring-wrap">
        <svg className="v2-ring-svg" viewBox="0 0 84 84" aria-hidden="true">
          <defs>
            <linearGradient id="v2FitnessGrad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="55%" stopColor="#a78bfa" />
              <stop offset="100%" stopColor="#34d399" />
            </linearGradient>
          </defs>
          <circle className="v2-ring-track" cx="42" cy="42" r={radius} />
          <circle
            className="v2-ring-progress"
            cx="42"
            cy="42"
            r={radius}
            stroke="url(#v2FitnessGrad)"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="v2-ring-center">
          <span className="v2-ring-num">{displayMin}</span>
          <span className="v2-ring-unit">/{DAILY_GOAL_MINUTES}m</span>
        </div>
      </div>

      <div className="v2-fitness-info">
        <div className="v2-fitness-top-row">
          <span className="v2-fitness-eyebrow">
            <Sparkles size={12} />
            {goalReached ? 'Anillo diario cerrado' : 'Meta diaria'}
          </span>
          <span
            className={`v2-sync-badge v2-sync-${syncStatus}`}
            title={
              syncStatus === 'synced'
                ? 'Sincronizado en la nube en todos tus dispositivos'
                : syncStatus === 'syncing'
                  ? 'Sincronizando...'
                  : 'Modo offline — sincronizará al volver internet'
            }
          >
            {syncStatus === 'offline' ? <CloudOff size={11} /> : <Cloud size={11} />}
            <span>
              {syncStatus === 'synced'
                ? 'Sync'
                : syncStatus === 'syncing'
                  ? '...'
                  : 'Offline'}
            </span>
          </span>
        </div>

        <p className="v2-fitness-title">
          {goalReached
            ? '¡Excelente ritmo hoy!'
            : `Te faltan ${Math.max(1, DAILY_GOAL_MINUTES - displayMin)} min para cerrar tu anillo`}
        </p>

        <div className="v2-fitness-pills">
          <span className="v2-meta-pill v2-streak-pill">
            <Flame size={12} />
            <span>
              {streakDays} {streakDays === 1 ? 'día' : 'días'}
            </span>
          </span>
          <span className="v2-meta-pill">
            {completedCount}/{totalCount} escenas
          </span>
          <button
            type="button"
            className={`v2-meta-pill v2-meta-pill-btn ${showBookmarks ? 'active' : ''}`}
            onClick={onToggleBookmarks}
          >
            <Bookmark size={12} />
            <span>{bookmarkCount}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
