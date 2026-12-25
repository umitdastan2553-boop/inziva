import { memo, useState } from 'react';

interface InzivaLogoProps {
  className?: string;
  alt?: string;
  /** Decorative mode hides the logo from screen readers when paired with visible title text */
  decorative?: boolean;
  /** Show the antique-gold "İnziva" text inside the SVG fallback (matches inziva-logo.png) */
  showWordmarkInFallback?: boolean;
}

/**
 * Reusable İnziva emblem displaying the transparent `public/inziva-logo.png`
 * with original aspect ratio (`object-contain`, zero extra boxes or heavy shadows).
 * Automatically falls back to a crisp inline SVG of the medrese stone arch and
 * dark-to-light infinite corridor if the PNG cannot load.
 */
export const InzivaLogo = memo(function InzivaLogo({
  className = 'h-10 w-10',
  alt = 'İnziva',
  decorative = false,
  showWordmarkInFallback = true,
}: InzivaLogoProps) {
  const [imageFailed, setImageFailed] = useState(false);

  if (imageFailed) {
    return (
      <svg
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : alt}
        aria-hidden={decorative ? true : undefined}
        className={`object-contain select-none shrink-0 ${className}`}
      >
        <defs>
          <linearGradient id="inziva-fallback-light" x1="60" y1="86" x2="60" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1B150E" />
            <stop offset="48%" stopColor="#8A6E43" />
            <stop offset="82%" stopColor="#DFC07D" />
            <stop offset="100%" stopColor="#FAF1DC" />
          </linearGradient>
        </defs>

        {/* Outer medrese stone pointed arch (#8B8175) */}
        <path
          d="M24 88V52C24 34 38 20 60 12C82 20 96 34 96 52V88H83V53C83 40 73 30 60 24C47 30 37 40 37 53V88H24Z"
          fill="#8B8175"
        />

        {/* Nested dark-to-light infinite corridor */}
        <path
          d="M37 88V53C37 40 47 30 60 24C73 30 83 40 83 53V88H37Z"
          fill="#1B150E"
        />
        <path
          d="M42 84V55C42 44 50 36 60 31C70 36 78 44 78 55V84H42Z"
          fill="#2F261C"
        />
        <path
          d="M47 80V57C47 48 53 41 60 37C67 41 73 48 73 57V80H47Z"
          fill="#554635"
        />
        <path
          d="M51.5 76V59C51.5 52 55.5 47 60 44C64.5 47 68.5 52 68.5 59V76H51.5Z"
          fill="#9E8255"
        />
        <path
          d="M55 72V61C55 56 57.5 52.5 60 50.5C62.5 52.5 65 56 65 61V72H55Z"
          fill="url(#inziva-fallback-light)"
        />
        <path
          d="M57.5 68.5V62C57.5 59 58.6 56.8 60 55.6C61.4 56.8 62.5 59 62.5 62V68.5H57.5Z"
          fill="#FAF1DC"
        />

        {showWordmarkInFallback && (
          <text
            x="60"
            y="108"
            textAnchor="middle"
            fill="#C9A45C"
            fontFamily="Cormorant Garamond, Georgia, serif"
            fontSize="20"
            letterSpacing="0.06em"
          >
            İnziva
          </text>
        )}
      </svg>
    );
  }

  return (
    <img
      src={`${import.meta.env.BASE_URL}inziva-logo.png`}
      alt={decorative ? '' : alt}
      aria-hidden={decorative ? true : undefined}
      decoding="async"
      draggable={false}
      onError={() => setImageFailed(true)}
      className={`object-contain select-none shrink-0 ${className}`}
    />
  );
});
