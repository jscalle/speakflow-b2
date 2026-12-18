import { useEffect, useState } from 'react';

interface AuraCompanionsProps {
  speaker: 'A' | 'B' | 'coach' | null;
  isPlaying: boolean;
  isPause: boolean;
  pauseProgress: number; // 0 to 1 remaining
}

const WAVE_BARS = [
  0.35, 0.62, 0.45, 0.85, 0.55, 0.96, 0.7, 0.48, 0.9, 1.0, 0.88, 0.52, 0.74, 0.94, 0.58, 0.82,
  0.46, 0.64, 0.36,
];

// Iconic melting ghost-skull silhouette (rounded dome + 4 soft wavy drips along the bottom)
const GHOST_SKULL_OUTER =
  'M65 10 C31 10 13 33 13 67 C13 88 18 106 23 119 C26 126 32 126 36 118 C40 110 44 111 49 122 C53 131 61 131 66 121 C71 111 75 111 80 122 C85 131 92 130 96 120 C100 111 104 112 108 119 C112 125 116 122 117 113 C119 98 117 82 117 67 C117 33 99 10 65 10 Z';

// Inset clip path so diffuse inner smoke reaches near the wavy edges without touching the glass rim
const GHOST_SKULL_INNER_CLIP =
  'M65 18 C36 18 21 38 21 67 C21 86 25 101 29 112 C31 116 33 115 36 110 C40 103 46 104 51 113 C55 120 60 120 64 112 C69 104 75 104 80 113 C84 120 89 119 93 111 C97 104 102 105 106 111 C108 114 110 112 110 106 C111 94 110 80 110 67 C110 38 94 18 65 18 Z';

interface GhostSkullOrbProps {
  id: 'a' | 'b';
  label: string;
  isSpeaking: boolean;
  isListeningToOther: boolean;
  isEcho: boolean;
  pointerOffset: { x: number; y: number };
}

function GhostSkullOrb({
  id,
  label,
  isSpeaking,
  isListeningToOther,
  isEcho,
  pointerOffset,
}: GhostSkullOrbProps) {
  const gazeX = isListeningToOther
    ? id === 'a'
      ? 8.5
      : -8.5
    : isEcho
      ? 0
      : pointerOffset.x * 7.5;
  const gazeY = isListeningToOther ? 0 : isEcho ? -1 : pointerOffset.y * 5;
  const tiltDeg = gazeX * 0.45;

  const clipId = `v2-gskull-clip-${id}`;
  const blurId = `v2-gskull-blur-${id}`;
  const shellRimId = `v2-gskull-rim-${id}`;
  const smokeMainId = `v2-gskull-main-${id}`;
  const smokeLightId = `v2-gskull-light-${id}`;
  const smokeDeepId = `v2-gskull-deep-${id}`;

  return (
    <div
      className={`v2-orb-wrap v2-orb-${id} ${isSpeaking ? 'dominant speaking' : ''} ${
        isEcho ? 'encouraging' : ''
      }`}
    >
      <span className="v2-ripple v2-ripple-1" />
      <span className="v2-ripple v2-ripple-2" />

      <div className="v2-bot-body">
        <svg className="v2-bot-svg" viewBox="0 0 130 140" fill="none">
          <defs>
            <clipPath id={clipId}>
              <path d={GHOST_SKULL_INNER_CLIP} />
            </clipPath>

            <filter id={blurId} x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="8" />
            </filter>

            {/* Diffuse inner smoke reaching close to the wavy edges without touching the glass rim */}
            <radialGradient id={smokeDeepId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--orb-deep)" stopOpacity="0.95" />
              <stop offset="68%" stopColor="var(--orb-main)" stopOpacity="0.72" />
              <stop offset="100%" stopColor="var(--orb-deep)" stopOpacity="0" />
            </radialGradient>

            <radialGradient id={smokeMainId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--orb-main)" stopOpacity="0.98" />
              <stop offset="64%" stopColor="var(--orb-main)" stopOpacity="0.76" />
              <stop offset="100%" stopColor="var(--orb-main)" stopOpacity="0" />
            </radialGradient>

            <radialGradient id={smokeLightId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--orb-light)" stopOpacity="0.95" />
              <stop offset="58%" stopColor="var(--orb-main)" stopOpacity="0.58" />
              <stop offset="100%" stopColor="var(--orb-light)" stopOpacity="0" />
            </radialGradient>

            {/* Glossy translucent glass outer shell */}
            <radialGradient id={shellRimId} cx="35%" cy="22%" r="76%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.38" />
              <stop offset="60%" stopColor="#080b14" stopOpacity="0.18" />
              <stop offset="88%" stopColor="#ffffff" stopOpacity="0.26" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.65" />
            </radialGradient>
          </defs>

          {/* Subtle dark translucent interior so diffuse smoke glows vividly */}
          <path d={GHOST_SKULL_OUTER} fill="rgba(8, 10, 18, 0.54)" />

          {/* Swirling Volumetric Smoke Clouds clipped cleanly INSIDE the glass margin */}
          <g clipPath={`url(#${clipId})`} filter={`url(#${blurId})`}>
            <g className="v2-smoke-layer v2-smoke-cw">
              <ellipse cx="52" cy="60" rx="46" ry="44" fill={`url(#${smokeDeepId})`} />
              <ellipse cx="84" cy="58" rx="42" ry="40" fill={`url(#${smokeMainId})`} />
              <ellipse cx="64" cy="100" rx="42" ry="26" fill={`url(#${smokeMainId})`} />
            </g>
            <g className="v2-smoke-layer v2-smoke-ccw">
              <ellipse cx="76" cy="70" rx="44" ry="40" fill={`url(#${smokeMainId})`} />
              <ellipse cx="48" cy="48" rx="38" ry="34" fill={`url(#${smokeLightId})`} />
              <ellipse cx="65" cy="96" rx="36" ry="24" fill={`url(#${smokeLightId})`} opacity="0.76" />
            </g>
            <g className="v2-smoke-layer v2-smoke-pulse">
              <ellipse cx="65" cy="62" rx="40" ry="36" fill={`url(#${smokeLightId})`} opacity="0.74" />
            </g>
          </g>

          {/* Outer clear glass ghost-skull shell */}
          <path
            d={GHOST_SKULL_OUTER}
            fill={`url(#${shellRimId})`}
            stroke="rgba(255,255,255,0.56)"
            strokeWidth="1.5"
          />

          {/* Glossy curved crown & side glass reflections */}
          <path
            d="M72 15 C94 19, 108 35, 110 56 C103 39, 90 27, 70 21 Z"
            fill="#ffffff"
            opacity="0.54"
          />
          <path
            d="M22 54 C21 34, 34 19, 52 15 C39 23, 30 36, 27 54 Z"
            fill="#ffffff"
            opacity="0.26"
          />

          {/* Iconic X / O eyes + 3 vertical mouth cutouts (tracking gaze & animating when speaking) */}
          <g
            className="v2-bot-face"
            style={{
              transform: `translate(${gazeX}px, ${gazeY}px) rotate(${tiltDeg}deg)`,
            }}
          >
            {/* Left Eye: Rounded X */}
            <g className="v2-eye">
              <path
                d="M35 45 L53 67 M53 45 L35 67"
                stroke="#ffffff"
                strokeWidth="7.2"
                strokeLinecap="round"
                className="v2-glow-eye"
              />
            </g>

            {/* Right Eye: Big Vertical Oval O */}
            <g className="v2-eye">
              <ellipse
                cx="82"
                cy="56"
                rx="13.5"
                ry="19"
                fill="#0b1020"
                fillOpacity="0.68"
                stroke="#ffffff"
                strokeWidth="3.2"
                className="v2-glow-eye"
              />
              <ellipse
                cx="82"
                cy="56"
                rx="8.5"
                ry="13"
                fill="#ffffff"
                fillOpacity="0.92"
              />
            </g>

            {/* Three vertical pill mouth vents (pulse like equalizer when speaking) */}
            <g className={isSpeaking ? 'v2-mouth-talk' : ''}>
              <rect
                x="44"
                y="84"
                width="7.5"
                height="19"
                rx="3.75"
                fill="#ffffff"
                fillOpacity={isSpeaking ? '0.98' : '0.82'}
                className="v2-glow-eye"
              />
              <rect
                x="59"
                y="85"
                width="7.5"
                height="20"
                rx="3.75"
                fill="#ffffff"
                fillOpacity={isSpeaking ? '0.98' : '0.82'}
                className="v2-glow-eye"
              />
              <rect
                x="74"
                y="84"
                width="7.5"
                height="19"
                rx="3.75"
                fill="#ffffff"
                fillOpacity={isSpeaking ? '0.98' : '0.82'}
                className="v2-glow-eye"
              />
            </g>
          </g>
        </svg>

        {/* Soft colored floor reflection glow under skull */}
        <span className="v2-bot-floor-glow" />
      </div>

      <span className="v2-orb-tag">{label}</span>
    </div>
  );
}

export default function AuraCompanions({
  speaker,
  isPlaying,
  isPause,
  pauseProgress,
}: AuraCompanionsProps) {
  const [pointerOffset, setPointerOffset] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      setPointerOffset({
        x: Math.max(-1, Math.min(1, nx)),
        y: Math.max(-1, Math.min(1, ny)),
      });
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, []);

  const mode = isPause ? 'echo' : speaker === 'A' ? 'a' : speaker === 'B' ? 'b' : 'coach';
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(1, pauseProgress));
  const dashOffset = circumference * (1 - clamped);

  return (
    <div
      className={`v2-aura-stage v2-aura-${mode} ${isPlaying ? 'playing' : 'paused'}`}
      aria-hidden="true"
    >
      <div className="v2-aura-ambient" />

      <div className="v2-orbs-field">
        <GhostSkullOrb
          id="a"
          label="Voz A"
          isSpeaking={mode === 'a' && isPlaying}
          isListeningToOther={mode === 'b' && isPlaying}
          isEcho={mode === 'echo'}
          pointerOffset={pointerOffset}
        />

        {/* Center Echo Countdown Halo */}
        <div className={`v2-echo-ring-wrap ${mode === 'echo' ? 'visible' : ''}`}>
          <svg className="v2-echo-ring-svg" viewBox="0 0 132 132">
            <circle className="v2-echo-track" cx="66" cy="66" r={radius} />
            <circle
              className="v2-echo-arc"
              cx="66"
              cy="66"
              r={radius}
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
        </div>

        <GhostSkullOrb
          id="b"
          label="Voz B"
          isSpeaking={mode === 'b' && isPlaying}
          isListeningToOther={mode === 'a' && isPlaying}
          isEcho={mode === 'echo'}
          pointerOffset={pointerOffset}
        />
      </div>

      <div className="v2-wave-ribbon">
        {WAVE_BARS.map((amp, i) => (
          <span
            key={i}
            className="v2-wave-bar"
            style={
              {
                '--amp': amp,
                '--delay': `${(i % 7) * 0.11}s`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
}
