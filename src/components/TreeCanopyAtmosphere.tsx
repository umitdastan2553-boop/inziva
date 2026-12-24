import React, { useEffect, useRef } from 'react';
import { readTreeBreezeSnapshot } from '../engine/treeBreezeBus';

interface BranchSpec {
  id: string;
  maskId: string;
  pivotX: number;
  pivotY: number;
  phase: number;
  freqMul: number;
  rotMinDeg: number;
  rotMaxDeg: number;
  skewAmpDeg: number;
}

// 4 organically soft-feathered foliage / hanging branch-tip zones in 1600x900 photo space
// (100% locked to /public/agac-bg.jpg which is 2688x1512 = exact 16:9).
// Every mask stays strictly in y <= 435 and completely avoids the stationary tree trunk,
// stone fountain (y >= 432), seated dervish, tortoise, ground, and distant valley horizon.
const BRANCH_CLUSTERS: ReadonlyArray<BranchSpec> = [
  {
    id: 'upper-left-overhang',
    maskId: 'menzil-tree-branch-mask-0',
    pivotX: 332,
    pivotY: 168,
    phase: 0.15,
    freqMul: 0.94,
    rotMinDeg: -1.32,
    rotMaxDeg: 1.65,
    skewAmpDeg: 1.02,
  },
  {
    id: 'center-hanging-spray',
    maskId: 'menzil-tree-branch-mask-1',
    pivotX: 676,
    pivotY: 178,
    phase: 1.42,
    freqMul: 1.12,
    rotMinDeg: -1.42,
    rotMaxDeg: 1.82,
    skewAmpDeg: 1.18,
  },
  {
    id: 'upper-crown-right',
    maskId: 'menzil-tree-branch-mask-2',
    pivotX: 836,
    pivotY: 92,
    phase: 2.55,
    freqMul: 0.88,
    rotMinDeg: -1.12,
    rotMaxDeg: 1.46,
    skewAmpDeg: 0.92,
  },
  {
    id: 'far-right-sunlit-tips',
    maskId: 'menzil-tree-branch-mask-3',
    pivotX: 1108,
    pivotY: 108,
    phase: 3.72,
    freqMul: 1.06,
    rotMinDeg: -1.38,
    rotMaxDeg: 1.78,
    skewAmpDeg: 1.14,
  },
];

interface TreeCanopyAtmosphereProps {
  /**
   * On Android APK / mobile WebView, bypasses heavy SVG feTurbulence/feDisplacementMap
   * filters, stacked 2688px masked SVG images, and mix-blend-mode layers that cause
   * Skia tile flashing on branches/leaves, substituting calm fixed-size radial-gradient
   * low-frequency opacity breathing.
   */
  isMobileOptimized?: boolean;
}

/**
 * Photorealistic Living Canopy & Komorebi Layer for Ağaç Gölgesi.
 *
 * Mounted strictly inside FireAtmosphere's photo-locked `stageRef` container so
 * portrait phones and landscape desktops maintain 0px coordinate drift.
 */
export const TreeCanopyAtmosphere: React.FC<TreeCanopyAtmosphereProps> = React.memo(
  function TreeCanopyAtmosphere({ isMobileOptimized = false }) {
    const turbRef = useRef<SVGFETurbulenceElement | null>(null);
    const dispRef = useRef<SVGFEDisplacementMapElement | null>(null);
    const branchRefs = useRef<Array<SVGGElement | null>>([null, null, null, null]);
    const tintNightRef = useRef<SVGRectElement | null>(null);
    const tintSunsetRef = useRef<SVGRectElement | null>(null);
    const tintSunriseRef = useRef<SVGRectElement | null>(null);
    const tintRainRef = useRef<SVGRectElement | null>(null);

    const komorebiWrapRef = useRef<HTMLDivElement | null>(null);
    const komorebiSunARef = useRef<HTMLDivElement | null>(null);
    const komorebiSunBRef = useRef<HTMLDivElement | null>(null);
    const komorebiFountainRef = useRef<HTMLDivElement | null>(null);
    const komorebiShadowARef = useRef<HTMLDivElement | null>(null);
    const komorebiShadowBRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      // Mobile / Android APK: purely low-frequency sunnyClearF opacity sync (zero SVG filters or per-frame transforms)
      if (isMobileOptimized) {
        let lastSunny = -1;
        const syncSunny = () => {
          const snap = readTreeBreezeSnapshot(0);
          const next = Math.round(snap.sunnyClearF * 50) / 50;
          if (next !== lastSunny && komorebiWrapRef.current) {
            lastSunny = next;
            komorebiWrapRef.current.style.opacity = next.toFixed(2);
          }
        };
        syncSunny();
        const id = window.setInterval(syncSunny, 400);
        return () => window.clearInterval(id);
      }

      let rafId = 0;
      let lastFilterUpdateMs = 0;
      let reducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const mq =
        typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          ? window.matchMedia('(prefers-reduced-motion: reduce)')
          : null;
      const onMqChange = (e: MediaQueryListEvent) => {
        reducedMotion = e.matches;
      };
      mq?.addEventListener?.('change', onMqChange);

      const tick = (nowMs: number) => {
        const snap = readTreeBreezeSnapshot(0);
        const isReduced = reducedMotion || snap.reducedMotion;
        const t = snap.windClockSec;
        const w = snap.intensity; // 0.28 base -> 1.0 gust peak
        const gust = snap.gustFactor; // 0 -> 1

        // 1. Micro leaf rustle (SVG feTurbulence + feDisplacementMap) — desktop only
        if (nowMs - lastFilterUpdateMs >= 36) {
          lastFilterUpdateMs = nowMs;
          const turbEl = turbRef.current;
          const dispEl = dispRef.current;
          if (turbEl && dispEl) {
            if (isReduced) {
              dispEl.setAttribute('scale', '0.45');
            } else {
              const microBreath =
                0.5 + 0.34 * Math.sin(t * 1.65) + 0.16 * Math.cos(t * 2.95 + 0.7);
              const baseScale = 2.1 + microBreath * 1.3;
              const gustScale = gust * (2.6 + microBreath * 1.8);
              const finalScale = Math.min(8.0, baseScale + gustScale);
              dispEl.setAttribute('scale', finalScale.toFixed(2));

              const bfX = 0.0168 + Math.sin(t * 0.42) * 0.0022 + gust * 0.0014;
              const bfY = 0.0235 + Math.cos(t * 0.36 + 0.8) * 0.0024 + gust * 0.0012;
              turbEl.setAttribute('baseFrequency', `${bfX.toFixed(4)} ${bfY.toFixed(4)}`);
            }
          }
        }

        // 2. Macro out-of-phase hanging branch-tip sway pivoted strictly at each branch root
        for (let i = 0; i < BRANCH_CLUSTERS.length; i++) {
          const gEl = branchRefs.current[i];
          if (!gEl) continue;
          const b = BRANCH_CLUSTERS[i];

          if (isReduced) {
            gEl.style.transform = 'rotate(0deg) skewX(0deg)';
            continue;
          }

          const waveA = Math.sin(t * (0.86 * b.freqMul) + b.phase);
          const waveB = Math.sin(t * (1.72 * b.freqMul) + b.phase * 1.65) * 0.34;
          const waveC = Math.cos(t * (0.48 * b.freqMul) + b.phase * 0.7) * 0.22;
          const localOsc = (waveA + waveB + waveC) / 1.56;

          const amp = 0.30 + w * 0.44 + gust * 0.26;
          const gustLean = gust * (0.42 + 0.28 * Math.sin(t * 1.45 + b.phase));
          const signed = Math.max(-1, Math.min(1, localOsc * amp + gustLean * 0.52));

          const rotDeg = signed >= 0 ? signed * b.rotMaxDeg : signed * Math.abs(b.rotMinDeg);
          const skewDeg =
            (localOsc * 0.65 + gustLean * 0.35) * b.skewAmpDeg * (0.34 + w * 0.66);

          gEl.style.transform = `rotate(${rotDeg.toFixed(3)}deg) skewX(${skewDeg.toFixed(3)}deg)`;
        }

        // 3. Synchronize subtle time-of-day & rain tint on the animated canopy with Canvas grading
        if (tintNightRef.current) {
          tintNightRef.current.style.opacity = (snap.nightF * 0.72).toFixed(3);
        }
        if (tintSunsetRef.current) {
          tintSunsetRef.current.style.opacity = (snap.sunsetF * 0.25).toFixed(3);
        }
        if (tintSunriseRef.current) {
          tintSunriseRef.current.style.opacity = (snap.sunriseF * 0.20).toFixed(3);
        }
        if (tintRainRef.current) {
          tintRainRef.current.style.opacity = (snap.wetColdF * 0.24).toFixed(3);
        }

        // 4. Komorebi — moving dappled leaf shadows & warm sunbeams synced to treeBreezeBus
        if (komorebiWrapRef.current) {
          komorebiWrapRef.current.style.opacity = snap.sunnyClearF.toFixed(3);
        }

        const sway = isReduced ? 0 : snap.canopySway;
        const swaySecondary = isReduced
          ? 0
          : Math.sin(t * 1.18 + 1.1) * (0.32 + w * 0.68);
        const scaleBreath = isReduced ? 1 : 1 + (0.018 + gust * 0.032) * Math.sin(t * 0.92);

        if (komorebiSunARef.current) {
          const dx = sway * 14 + swaySecondary * 5;
          const dy = Math.sin(t * 0.72 + 0.5) * (isReduced ? 0 : 4.5 + gust * 3.5);
          komorebiSunARef.current.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${scaleBreath.toFixed(4)})`;
        }
        if (komorebiSunBRef.current) {
          const dx = sway * 17 - swaySecondary * 6;
          const dy = Math.cos(t * 0.64 + 1.9) * (isReduced ? 0 : 4.0 + gust * 3.2);
          komorebiSunBRef.current.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${(2 - scaleBreath * 0.985).toFixed(4)})`;
        }
        if (komorebiFountainRef.current) {
          const dx = sway * 11 + Math.sin(t * 1.32 + 3.4) * (isReduced ? 0 : 4.2 + gust * 3.8);
          const dy = Math.sin(t * 0.88 + 2.2) * (isReduced ? 0 : 2.8 + gust * 2.2);
          komorebiFountainRef.current.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
        }
        if (komorebiShadowARef.current) {
          const dx = sway * 16 + swaySecondary * 5.5;
          const dy = Math.sin(t * 0.68 + 2.6) * (isReduced ? 0 : 4.8 + gust * 3.8);
          komorebiShadowARef.current.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) scale(${scaleBreath.toFixed(4)})`;
        }
        if (komorebiShadowBRef.current) {
          const dx = sway * 13 - swaySecondary * 4.8;
          const dy = Math.cos(t * 0.82 + 0.8) * (isReduced ? 0 : 3.6 + gust * 2.6);
          komorebiShadowBRef.current.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
        }

        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);

      return () => {
        window.cancelAnimationFrame(rafId);
        mq?.removeEventListener?.('change', onMqChange);
      };
    }, [isMobileOptimized]);

    // Mobile / Android APK flicker-free canopy atmosphere:
    // ZERO SVG feTurbulence filters, ZERO stacked 2688px masked images, ZERO mix-blend-mode, ZERO inner will-change.
    // Canvas `treeShade25DRenderer` already renders crisp 60 FPS leaves, dapples, pollen, fountain & tortoise cleanly.
    if (isMobileOptimized) {
      return (
        <div
          className="absolute inset-0 overflow-hidden pointer-events-none select-none"
          style={{ backfaceVisibility: 'hidden', transform: 'translateZ(0)' }}
        >
          <div
            ref={komorebiWrapRef}
            className="absolute inset-0 overflow-hidden pointer-events-none"
            style={{ opacity: 1, backfaceVisibility: 'hidden', transform: 'translateZ(0)' }}
          >
            {/* Fixed-size soft radial sunlit ground warmth (normal alpha, calm low-frequency opacity breath) */}
            <div
              className="menzil-canopy-mobile-breath absolute pointer-events-none"
              style={{
                left: '14%',
                top: '56%',
                width: '56%',
                height: '40%',
                background:
                  'radial-gradient(ellipse 26% 18% at 30% 52%, rgba(255, 244, 202, 0.10) 0%, rgba(255, 232, 174, 0.03) 55%, rgba(255, 232, 174, 0) 86%), radial-gradient(ellipse 28% 18% at 68% 62%, rgba(255, 242, 196, 0.09) 0%, rgba(255, 228, 168, 0.025) 56%, rgba(255, 228, 168, 0) 86%)',
              }}
            />
            {/* Soft distant sunlit valley air glow (fixed-size radial-gradient, zero mix-blend-mode) */}
            <div
              className="menzil-canopy-mobile-breath absolute pointer-events-none"
              style={{
                left: '48%',
                top: '24%',
                width: '48%',
                height: '38%',
                animationDelay: '-5.5s',
                background:
                  'radial-gradient(ellipse 58% 48% at 54% 48%, rgba(255, 244, 216, 0.09) 0%, rgba(246, 232, 198, 0.04) 48%, rgba(235, 222, 194, 0) 80%)',
              }}
            />
          </div>
        </div>
      );
    }

    return (
      <div
        className="absolute inset-0 overflow-hidden pointer-events-none select-none"
        style={{ backfaceVisibility: 'hidden', transform: 'translateZ(0)' }}
      >
        {/* A. PHOTO-LOCKED REAL CANOPY MOTION (Desktop only: SVG micro-ripple + 4 feathered branch-tip sways) */}
        <svg
          viewBox="0 0 1600 900"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            {/* Real-time subtle leaf-rustle displacement filter */}
            <filter
              id="menzil-tree-leaf-ripple"
              x="-3%"
              y="-3%"
              width="106%"
              height="106%"
              colorInterpolationFilters="sRGB"
            >
              <feTurbulence
                ref={turbRef}
                type="fractalNoise"
                baseFrequency="0.0170 0.0235"
                numOctaves={2}
                seed={7}
                result="leafNoise"
              />
              <feDisplacementMap
                ref={dispRef}
                in="SourceGraphic"
                in2="leafNoise"
                scale={2.6}
                xChannelSelector="R"
                yChannelSelector="G"
              />
            </filter>

            {/* Soft organic radial feather gradients (ZERO rectangular / hard edges) */}
            <radialGradient id="menzil-feather-soft" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="white" stopOpacity="1" />
              <stop offset="48%" stopColor="white" stopOpacity="0.96" />
              <stop offset="76%" stopColor="white" stopOpacity="0.44" />
              <stop offset="92%" stopColor="white" stopOpacity="0.09" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </radialGradient>

            <radialGradient id="menzil-feather-core" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="white" stopOpacity="1" />
              <stop offset="60%" stopColor="white" stopOpacity="1" />
              <stop offset="80%" stopColor="white" stopOpacity="0.52" />
              <stop offset="94%" stopColor="white" stopOpacity="0.10" />
              <stop offset="100%" stopColor="white" stopOpacity="0" />
            </radialGradient>

            <radialGradient id="menzil-trunk-cutout" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="black" stopOpacity="1" />
              <stop offset="56%" stopColor="black" stopOpacity="0.96" />
              <stop offset="80%" stopColor="black" stopOpacity="0.48" />
              <stop offset="100%" stopColor="black" stopOpacity="0" />
            </radialGradient>

            {/* Micro-turbulence mask: covers ONLY upper foliage canopy, carving out trunk & lower half */}
            <mask id="menzil-tree-micro-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="900">
              <rect x="0" y="0" width="1600" height="900" fill="black" />
              <ellipse cx="148" cy="182" rx="232" ry="214" fill="url(#menzil-feather-soft)" />
              <ellipse cx="520" cy="112" rx="335" ry="158" fill="url(#menzil-feather-soft)" />
              <ellipse cx="708" cy="296" rx="166" ry="126" fill="url(#menzil-feather-soft)" />
              <ellipse cx="955" cy="152" rx="295" ry="188" fill="url(#menzil-feather-soft)" />
              <ellipse cx="1310" cy="176" rx="295" ry="198" fill="url(#menzil-feather-soft)" />
              <ellipse cx="386" cy="402" rx="185" ry="205" fill="url(#menzil-trunk-cutout)" />
              <ellipse cx="528" cy="248" rx="108" ry="82" fill="url(#menzil-trunk-cutout)" />
            </mask>

            {/* Branch 0: Upper-left outer overhang (left of trunk, y <= 400) */}
            <mask id="menzil-tree-branch-mask-0" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="900">
              <rect x="0" y="0" width="1600" height="900" fill="black" />
              <ellipse cx="122" cy="192" rx="208" ry="202" fill="url(#menzil-feather-core)" />
              <ellipse cx="382" cy="396" rx="188" ry="210" fill="url(#menzil-trunk-cutout)" />
            </mask>

            {/* Branch 1: Center-lower hanging branch spray */}
            <mask id="menzil-tree-branch-mask-1" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="900">
              <rect x="0" y="0" width="1600" height="900" fill="black" />
              <ellipse cx="716" cy="306" rx="162" ry="122" fill="url(#menzil-feather-core)" />
              <ellipse cx="510" cy="300" rx="132" ry="152" fill="url(#menzil-trunk-cutout)" />
            </mask>

            {/* Branch 2: Upper-center-right crown foliage */}
            <mask id="menzil-tree-branch-mask-2" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="900">
              <rect x="0" y="0" width="1600" height="900" fill="black" />
              <ellipse cx="946" cy="148" rx="268" ry="176" fill="url(#menzil-feather-core)" />
              <ellipse cx="536" cy="252" rx="145" ry="110" fill="url(#menzil-trunk-cutout)" />
            </mask>

            {/* Branch 3: Far-right backlit sunlit overhanging branch tips */}
            <mask id="menzil-tree-branch-mask-3" maskUnits="userSpaceOnUse" x="0" y="0" width="1600" height="900">
              <rect x="0" y="0" width="1600" height="900" fill="black" />
              <ellipse cx="1324" cy="186" rx="284" ry="188" fill="url(#menzil-feather-core)" />
            </mask>
          </defs>

          {/* Layer 1: Subtle real-photo micro leaf rustle strictly over canopy foliage */}
          <g mask="url(#menzil-tree-micro-mask)">
            <image
              href={`${import.meta.env.BASE_URL || './'}agac-bg.jpg`}
              x="0"
              y="0"
              width="1600"
              height="900"
              preserveAspectRatio="none"
              filter="url(#menzil-tree-leaf-ripple)"
            />
          </g>

          {/* Layer 2: 4 out-of-phase macro branch-tip sways anchored at each branch root */}
          {BRANCH_CLUSTERS.map((b, idx) => (
            <g key={b.id} mask={`url(#${b.maskId})`}>
              <g
                ref={(el) => {
                  branchRefs.current[idx] = el;
                }}
                style={{
                  transformOrigin: `${b.pivotX}px ${b.pivotY}px`,
                }}
              >
                <image
                  href={`${import.meta.env.BASE_URL || './'}agac-bg.jpg`}
                  x="0"
                  y="0"
                  width="1600"
                  height="900"
                  preserveAspectRatio="none"
                />
              </g>
            </g>
          ))}

          {/* Synchronized atmospheric time-of-day / weather tint masked strictly to the animated canopy */}
          <g mask="url(#menzil-tree-micro-mask)">
            <rect
              ref={tintSunriseRef}
              x="0"
              y="0"
              width="1600"
              height="470"
              fill="rgb(255, 186, 162)"
              style={{ opacity: 0 }}
            />
            <rect
              ref={tintSunsetRef}
              x="0"
              y="0"
              width="1600"
              height="470"
              fill="rgb(142, 56, 48)"
              style={{ opacity: 0 }}
            />
            <rect
              ref={tintNightRef}
              x="0"
              y="0"
              width="1600"
              height="470"
              fill="rgb(7, 13, 34)"
              style={{ opacity: 0 }}
            />
            <rect
              ref={tintRainRef}
              x="0"
              y="0"
              width="1600"
              height="470"
              fill="rgb(26, 38, 50)"
              style={{ opacity: 0 }}
            />
          </g>
        </svg>

        {/* B. KOMOREBI — MOVING DAPPLED LEAF SHADOWS & SUNLIGHT PATCHES ON GROUND & FOUNTAIN TOP */}
        <div
          ref={komorebiWrapRef}
          className="absolute inset-0 overflow-hidden pointer-events-none"
          style={{ opacity: 1 }}
        >
          <div
            ref={komorebiSunARef}
            className="absolute pointer-events-none"
            style={{
              left: '14%',
              top: '56%',
              width: '56%',
              height: '40%',
              mixBlendMode: 'soft-light',
              opacity: 0.16,
              background:
                'radial-gradient(ellipse 20% 13% at 24% 48%, rgba(255, 246, 206, 0.92) 0%, rgba(255, 236, 178, 0.36) 50%, rgba(255, 236, 178, 0) 84%), radial-gradient(ellipse 24% 14% at 58% 64%, rgba(255, 244, 198, 0.88) 0%, rgba(255, 230, 166, 0.32) 52%, rgba(255, 230, 166, 0) 86%), radial-gradient(ellipse 18% 12% at 82% 44%, rgba(255, 248, 214, 0.82) 0%, rgba(255, 234, 176, 0.24) 52%, rgba(255, 234, 176, 0) 84%)',
            }}
          />

          <div
            ref={komorebiSunBRef}
            className="absolute pointer-events-none"
            style={{
              left: '34%',
              top: '64%',
              width: '48%',
              height: '34%',
              mixBlendMode: 'soft-light',
              opacity: 0.14,
              background:
                'radial-gradient(ellipse 22% 13% at 32% 42%, rgba(255, 244, 200, 0.88) 0%, rgba(255, 228, 168, 0.28) 54%, rgba(255, 228, 168, 0) 86%), radial-gradient(ellipse 26% 15% at 72% 68%, rgba(255, 246, 208, 0.84) 0%, rgba(255, 232, 174, 0.26) 50%, rgba(255, 232, 174, 0) 84%)',
            }}
          />

          <div
            ref={komorebiFountainRef}
            className="absolute pointer-events-none"
            style={{
              left: '77%',
              top: '46%',
              width: '18%',
              height: '13%',
              mixBlendMode: 'soft-light',
              opacity: 0.15,
              background:
                'radial-gradient(ellipse 34% 28% at 38% 48%, rgba(255, 246, 208, 0.92) 0%, rgba(255, 232, 172, 0.34) 52%, rgba(255, 232, 172, 0) 84%), radial-gradient(ellipse 28% 24% at 72% 58%, rgba(255, 242, 198, 0.84) 0%, rgba(255, 226, 162, 0.26) 52%, rgba(255, 226, 162, 0) 86%)',
            }}
          />

          <div
            ref={komorebiShadowARef}
            className="absolute pointer-events-none"
            style={{
              left: '10%',
              top: '60%',
              width: '66%',
              height: '38%',
              mixBlendMode: 'multiply',
              opacity: 0.11,
              background:
                'radial-gradient(ellipse 22% 14% at 28% 58%, rgba(28, 40, 22, 0.86) 0%, rgba(28, 40, 22, 0.34) 54%, rgba(28, 40, 22, 0) 86%), radial-gradient(ellipse 26% 16% at 62% 48%, rgba(24, 36, 20, 0.82) 0%, rgba(24, 36, 20, 0.28) 54%, rgba(24, 36, 20, 0) 86%), radial-gradient(ellipse 18% 12% at 84% 72%, rgba(30, 42, 24, 0.78) 0%, rgba(30, 42, 24, 0.24) 54%, rgba(30, 42, 24, 0) 84%)',
            }}
          />

          <div
            ref={komorebiShadowBRef}
            className="absolute pointer-events-none"
            style={{
              left: '74%',
              top: '48%',
              width: '22%',
              height: '24%',
              mixBlendMode: 'multiply',
              opacity: 0.095,
              background:
                'radial-gradient(ellipse 32% 22% at 46% 32%, rgba(26, 36, 22, 0.84) 0%, rgba(26, 36, 22, 0.30) 54%, rgba(26, 36, 22, 0) 86%), radial-gradient(ellipse 28% 20% at 70% 66%, rgba(28, 38, 22, 0.72) 0%, rgba(28, 38, 22, 0.22) 54%, rgba(28, 38, 22, 0) 86%)',
            }}
          />

          <div
            className="menzil-valley-haze absolute pointer-events-none"
            style={{
              left: '70%',
              top: '43%',
              width: 'calc(var(--fire-h) * 1.38)',
              height: 'calc(var(--fire-h) * 0.56)',
              mixBlendMode: 'screen',
              background:
                'radial-gradient(ellipse 62% 48% at 54% 48%, rgba(255, 244, 216, 0.2) 0%, rgba(246, 232, 198, 0.1) 42%, rgba(235, 222, 194, 0) 78%)',
            }}
          />
        </div>
      </div>
    );
  }
);
