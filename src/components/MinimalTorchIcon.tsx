import { memo, useId } from 'react';

interface MinimalTorchIconProps {
  lit: boolean;
  size?: 'xs' | 'sm' | 'md';
  staggerIndex?: number;
  className?: string;
}

const SIZE_MAP = {
  xs: { w: 14, h: 20 },
  sm: { w: 17, h: 24 },
  md: { w: 20, h: 28 },
};

/**
 * Memoized minimalist custom SVG torch with fine dark-wood / antique-bronze handle.
 * - Unlit: quiet, matte low-opacity silhouette with no flame.
 * - Lit: warm amber-gold SVG flame with fixed-size radial halo and calm low-frequency
 *   opacity breathing (zero mix-blend-mode, zero CSS filter, zero inner will-change).
 */
export const MinimalTorchIcon = memo(function MinimalTorchIcon({
  lit,
  size = 'md',
  staggerIndex = 0,
  className = '',
}: MinimalTorchIconProps) {
  const uid = useId().replace(/:/g, '');
  const { w, h } = SIZE_MAP[size];

  // Organic phase offset so multiple lit torches breathe calmly out of phase
  const delaySec = -((staggerIndex * 0.95) % 4.8);
  const outerStyle = { animationDelay: `${delaySec.toFixed(2)}s` };
  const coreStyle = { animationDelay: `${(delaySec - 0.6).toFixed(2)}s` };
  const glowStyle = { animationDelay: `${(delaySec - 1.1).toFixed(2)}s` };

  const glowId = `torch-glow-${uid}`;
  const outerFlameId = `torch-outer-${uid}`;
  const midFlameId = `torch-mid-${uid}`;
  const shaftId = `torch-shaft-${uid}`;
  const cupId = `torch-cup-${uid}`;

  return (
    <svg
      width={w}
      height={h}
      viewBox="0 0 24 34"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ backfaceVisibility: 'hidden', transform: 'translateZ(0)' }}
      className={`shrink-0 overflow-visible transition-opacity duration-300 ${
        lit ? 'opacity-100' : 'opacity-45 group-hover/torch:opacity-75'
      } ${className}`}
    >
      <defs>
        {/* Warm radial halo behind lit flame */}
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffdfa0" stopOpacity="0.88" />
          <stop offset="42%" stopColor="#f2a241" stopOpacity="0.42" />
          <stop offset="76%" stopColor="#c8651e" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#9c4212" stopOpacity="0" />
        </radialGradient>

        {/* Outer amber-bronze flame layer */}
        <linearGradient id={outerFlameId} x1="12" y1="2.2" x2="12" y2="14.2" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffda7b" />
          <stop offset="48%" stopColor="#f29b38" />
          <stop offset="100%" stopColor="#c95d1e" />
        </linearGradient>

        {/* Mid warm golden flame layer */}
        <linearGradient id={midFlameId} x1="12" y1="5.2" x2="12" y2="13.8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff7d6" />
          <stop offset="55%" stopColor="#ffd777" />
          <stop offset="100%" stopColor="#ee9b34" />
        </linearGradient>

        {/* Tapered dark walnut / aged bronze shaft */}
        <linearGradient id={shaftId} x1="10" y1="16" x2="14" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={lit ? '#9d7648' : '#7b6854'} />
          <stop offset="52%" stopColor={lit ? '#6e4e31' : '#574a3d'} />
          <stop offset="100%" stopColor={lit ? '#4b3320' : '#3d342b'} />
        </linearGradient>

        {/* Hammered antique bronze sconce cup */}
        <linearGradient id={cupId} x1="7.5" y1="13" x2="16.5" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={lit ? '#d9ab67' : '#8d7a64'} />
          <stop offset="55%" stopColor={lit ? '#996d3b' : '#655748'} />
          <stop offset="100%" stopColor={lit ? '#5e4023' : '#433930'} />
        </linearGradient>
      </defs>

      {/* Soft ambient warm glow halo (lit only) */}
      {lit && (
        <circle
          cx="12"
          cy="8.6"
          r="9.8"
          fill={`url(#${glowId})`}
          className="menzil-torch-glow"
          style={glowStyle}
        />
      )}

      {/* Multi-layered 3-tier organic SVG flame (lit only) */}
      {lit && (
        <g className="menzil-torch-outer" style={outerStyle}>
          {/* Outer amber-orange breathing halo silhouette */}
          <path
            d="M12 2.1C10.55 4.75 8.15 7.25 8.15 10.15C8.15 12.45 9.85 14.1 12 14.1C14.15 14.1 15.85 12.45 15.85 10.15C15.85 7.35 13.55 4.95 12 2.1Z"
            fill={`url(#${outerFlameId})`}
          />
          {/* Mid golden inner flame */}
          <path
            d="M12 5.1C11.05 7.05 9.55 8.75 9.55 10.7C9.55 12.25 10.62 13.45 12 13.45C13.38 13.45 14.45 12.25 14.45 10.7C14.45 8.82 13.02 7.12 12 5.1Z"
            fill={`url(#${midFlameId})`}
            className="menzil-torch-core"
            style={coreStyle}
          />
          {/* Incandescent white-yellow core */}
          <path
            d="M12 7.9C11.42 9.15 10.82 10.15 10.82 11.25C10.82 12.1 11.35 12.7 12 12.7C12.65 12.7 13.18 12.1 13.18 11.25C13.18 10.15 12.58 9.15 12 7.9Z"
            fill="#fffbe8"
            fillOpacity="0.95"
          />
          {/* Delicate translucent blue oxygen base right above the wick */}
          <ellipse cx="12" cy="12.95" rx="1.65" ry="0.72" fill="#7ab0ff" fillOpacity="0.46" />
          {/* Tiny curved charred wick & glowing ember tip */}
          <path
            d="M12 13.75Q11.82 13.15 12.14 12.55"
            stroke="#2a1a10"
            strokeWidth="0.9"
            strokeLinecap="round"
          />
          <circle cx="12.14" cy="12.55" r="0.58" fill="#ff842a" />
        </g>
      )}

      {/* Unlit curved wick nub inside the bronze cup */}
      {!lit && (
        <path
          d="M12 13.4Q11.78 12.35 12.22 11.3"
          stroke="#9c8a75"
          strokeWidth="1.15"
          strokeLinecap="round"
          strokeOpacity="0.6"
        />
      )}

      {/* Flared antique bronze torch brazier cup */}
      <path
        d="M7.6 13.6H16.4L14.55 17.6C14.28 18.18 13.7 18.55 13.06 18.55H10.94C10.3 18.55 9.72 18.18 9.45 17.6L7.6 13.6Z"
        fill={`url(#${cupId})`}
        stroke={lit ? '#f2cf8c' : '#a89680'}
        strokeOpacity={lit ? 0.72 : 0.42}
        strokeWidth="1.05"
        strokeLinejoin="round"
      />

      {/* Rim catch-light along cup lip */}
      <path
        d="M8.1 13.6H15.9"
        stroke={lit ? '#ffebc0' : '#bfb09c'}
        strokeOpacity={lit ? 0.85 : 0.35}
        strokeWidth="1.15"
        strokeLinecap="round"
      />

      {/* Decorative bronze collar ring below the cup */}
      <path
        d="M10.1 19.6H13.9"
        stroke={lit ? '#dfb26d' : '#94826d'}
        strokeOpacity={lit ? 0.78 : 0.48}
        strokeWidth="1.25"
        strokeLinecap="round"
      />

      {/* Slender tapered dark-wood handle */}
      <path
        d="M10.7 18.6H13.3L12.75 30.8C12.72 31.38 12.4 31.8 12 31.8C11.6 31.8 11.28 31.38 11.25 30.8L10.7 18.6Z"
        fill={`url(#${shaftId})`}
        stroke={lit ? '#cfa163' : '#968470'}
        strokeOpacity={lit ? 0.56 : 0.36}
        strokeWidth="0.95"
        strokeLinejoin="round"
      />

      {/* Subtle bronze pommel tip */}
      <circle
        cx="12"
        cy="31.5"
        r="1.05"
        fill={lit ? '#c49354' : '#7b6b59'}
        fillOpacity={lit ? 0.9 : 0.6}
      />
    </svg>
  );
});
