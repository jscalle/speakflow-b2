import type { V2VisualTheme } from '../lib/storage';

interface AmbientBackdropProps {
  theme: V2VisualTheme;
}

export default function AmbientBackdrop({ theme }: AmbientBackdropProps) {
  return (
    <div className={`v2-ambient-backdrop v2-ambient-${theme}`} aria-hidden="true">
      {/* Deep sky gradient */}
      <div className="v2-horizon-sky" />

      {/* Diagonal soft cloud / mist veil */}
      <div className="v2-horizon-mist" />

      {/* Radiant soft sun bloom on the right-center */}
      <div className="v2-horizon-sun" />

      {/* Out-of-focus warm terracotta / sunset bokeh horizon along the bottom */}
      <div className="v2-horizon-warmth" />

      {/* Living animated analog TV / film grain */}
      <div className="v2-horizon-grain">
        <svg className="v2-horizon-grain-svg" xmlns="http://www.w3.org/2000/svg">
          <filter id="v2FilmGrain">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.27"
              numOctaves="2"
              stitchTiles="stitch"
            />
            <feColorMatrix type="saturate" values="0" />
            <feComponentTransfer>
              <feFuncR type="linear" slope="1.5" intercept="-0.25" />
              <feFuncG type="linear" slope="1.5" intercept="-0.25" />
              <feFuncB type="linear" slope="1.5" intercept="-0.25" />
            </feComponentTransfer>
          </filter>
          <rect width="100%" height="100%" filter="url(#v2FilmGrain)" />
        </svg>
      </div>
    </div>
  );
}
