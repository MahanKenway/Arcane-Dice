import React, { useId, useRef } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import { cn } from '../utils';
import { L, useAppLanguage } from '../i18n';

interface BG3CartoucheShellProps {
  children: React.ReactNode;
  className?: string;
  accentState?: 'idle' | 'rolling' | 'success' | 'crit_success' | 'failure' | 'crit_failure';
}

export function BG3CartoucheShell({
  children,
  className,
  accentState = 'idle',
}: BG3CartoucheShellProps) {
  const shellRef = useRef<HTMLDivElement>(null);
  const uid = useId().replace(/:/g, '');
  const clipId = `bg3-cartouche-clip-${uid}`;
  const pointerX = useMotionValue(50);
  const pointerY = useMotionValue(26);
  const smoothX = useSpring(pointerX, { stiffness: 180, damping: 24 });
  const smoothY = useSpring(pointerY, { stiffness: 180, damping: 24 });

  const sheenBackground = useTransform(
    [smoothX, smoothY],
    ([x, y]) =>
      `radial-gradient(240px circle at ${x}% ${y}%, rgba(255, 248, 232, 0.11), rgba(255, 255, 255, 0.02) 45%, transparent 72%)`
  );

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = shellRef.current?.getBoundingClientRect();
    if (!rect) return;
    pointerX.set(((e.clientX - rect.left) / rect.width) * 100);
    pointerY.set(((e.clientY - rect.top) / rect.height) * 100);
  };

  const handleMouseLeave = () => {
    pointerX.set(50);
    pointerY.set(26);
  };

  const strokeGrad =
    accentState === 'crit_success'
      ? `url(#bg3-crit-${uid})`
      : accentState === 'success'
      ? `url(#bg3-emerald-${uid})`
      : accentState === 'crit_failure' || accentState === 'failure'
      ? `url(#bg3-crimson-${uid})`
      : `url(#bg3-brass-${uid})`;

  return (
    <div
      ref={shellRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={cn(
        'relative w-[336px] sm:w-[376px] min-h-[404px] sm:min-h-[442px] flex flex-col justify-center select-none',
        className
      )}
    >
      {/* Normalized objectBoundingBox clipPath aligned 1:1 with the 420x510 frame */}
      <svg aria-hidden="true" width="0" height="0" className="absolute pointer-events-none">
        <defs>
          <clipPath id={clipId} clipPathUnits="objectBoundingBox">
            <path
              d="M 0.5 0.02
                 C 0.629 0.02, 0.724 0.082, 0.748 0.153
                 C 0.833 0.161, 0.914 0.204, 0.924 0.290
                 L 0.924 0.710
                 C 0.914 0.796, 0.833 0.839, 0.748 0.847
                 C 0.724 0.918, 0.629 0.980, 0.5 0.980
                 C 0.371 0.980, 0.276 0.918, 0.252 0.847
                 C 0.167 0.839, 0.086 0.796, 0.076 0.710
                 L 0.076 0.290
                 C 0.086 0.204, 0.167 0.161, 0.252 0.153
                 C 0.276 0.082, 0.371 0.02, 0.5 0.02 Z"
            />
          </clipPath>
        </defs>
      </svg>

      {/* Subtle Ambient Aura Strictly Contained Behind Silhouette */}
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-8 rounded-full blur-3xl transition-opacity duration-500',
          accentState === 'crit_success'
            ? 'bg-amber-500/25 opacity-95'
            : accentState === 'success'
            ? 'bg-emerald-500/18 opacity-85'
            : accentState === 'crit_failure' || accentState === 'failure'
            ? 'bg-rose-600/18 opacity-85'
            : 'bg-black/45 opacity-70'
        )}
      />

      {/* Clipped Liquid Glass Interior */}
      <div
        className="relative flex-1 flex flex-col justify-center overflow-hidden liquid-glass-cartouche transition-all duration-300"
        style={{ clipPath: `url(#${clipId})` }}
      >
        {/* Cursor-Tracking Specular Glass Sheen */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0"
          style={{ background: sheenBackground }}
        />

        {/* Delicate Etched Astrolabe Circles Behind Top Dome */}
        <svg
          aria-hidden="true"
          viewBox="0 0 420 220"
          className="pointer-events-none absolute top-3 left-0 w-full h-auto opacity-28 z-0"
        >
          <circle cx="210" cy="112" r="78" fill="none" stroke="rgba(210,185,136,0.22)" strokeWidth="0.7" />
          <circle cx="210" cy="112" r="52" fill="none" stroke="rgba(210,185,136,0.16)" strokeWidth="0.6" strokeDasharray="2.5 3.5" />
          <line x1="210" y1="26" x2="210" y2="198" stroke="rgba(210,185,136,0.14)" strokeWidth="0.7" />
          <line x1="148" y1="50" x2="272" y2="174" stroke="rgba(210,185,136,0.1)" strokeWidth="0.6" />
          <line x1="272" y1="50" x2="148" y2="174" stroke="rgba(210,185,136,0.1)" strokeWidth="0.6" />
        </svg>

        {/* Safe-Inset Content Slot (Strictly Inside Lobed Inner Rails) */}
        <div className="relative z-10 px-10 sm:px-11 py-6">{children}</div>
      </div>

      {/* Unified Lobed Brass Frame + Exact Corner Filigree (Zero Detachment) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 420 510"
        fill="none"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 w-full h-full z-20"
      >
        <defs>
          <linearGradient id={`bg3-brass-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#d9be8b" />
            <stop offset="40%" stopColor="#9c7e47" />
            <stop offset="72%" stopColor="#6e562d" />
            <stop offset="100%" stopColor="#c4a66d" />
          </linearGradient>
          <linearGradient id={`bg3-crit-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
          <linearGradient id={`bg3-emerald-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#a7f3d0" />
            <stop offset="50%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#9c7e47" />
          </linearGradient>
          <linearGradient id={`bg3-crimson-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fecaca" />
            <stop offset="50%" stopColor="#ef4444" />
            <stop offset="100%" stopColor="#7f1d1d" />
          </linearGradient>
        </defs>

        {/* Main Lobed Frame Rail */}
        <path
          d="M 210 10.2
             C 264.2 10.2, 304.1 41.8, 314.2 78
             C 349.9 82.1, 383.9 104, 388.1 147.9
             L 388.1 362.1
             C 383.9 406, 349.9 427.9, 314.2 432
             C 304.1 468.2, 264.2 499.8, 210 499.8
             C 155.8 499.8, 115.9 468.2, 105.8 432
             C 70.1 427.9, 36.1 406, 31.9 362.1
             L 31.9 147.9
             C 36.1 104, 70.1 82.1, 105.8 78
             C 115.9 41.8, 155.8 10.2, 210 10.2 Z"
          stroke={strokeGrad}
          strokeWidth="1.9"
          vectorEffect="non-scaling-stroke"
        />

        {/* Hairline Inner Frame Rail */}
        <path
          d="M 210 17
             C 260 17, 297 46, 307 82
             C 343 87, 376 107, 380 150
             L 380 360
             C 376 403, 343 423, 307 428
             C 297 464, 260 493, 210 493
             C 160 493, 123 464, 113 428
             C 77 423, 44 403, 40 360
             L 40 150
             C 44 107, 77 87, 113 82
             C 123 46, 160 17, 210 17 Z"
          stroke={strokeGrad}
          strokeWidth="0.9"
          opacity="0.45"
          vectorEffect="non-scaling-stroke"
        />

        {/* Integrated Corner Spurs Anchored Exactly to Shoulder Junctions */}
        <path
          d="M 105.8 78 C 72 64, 38 42, 18 18 C 34 46, 34 86, 24 118"
          stroke={strokeGrad}
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.88"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M 52 54 C 74 52, 88 38, 96 24"
          stroke={strokeGrad}
          strokeWidth="1"
          strokeLinecap="round"
          opacity="0.58"
          vectorEffect="non-scaling-stroke"
        />

        <path
          d="M 314.2 78 C 348 64, 382 42, 402 18 C 386 46, 386 86, 396 118"
          stroke={strokeGrad}
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.88"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M 368 54 C 346 52, 332 38, 324 24"
          stroke={strokeGrad}
          strokeWidth="1"
          strokeLinecap="round"
          opacity="0.58"
          vectorEffect="non-scaling-stroke"
        />

        <path
          d="M 105.8 432 C 72 446, 38 468, 18 492 C 34 464, 34 424, 24 392"
          stroke={strokeGrad}
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.88"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M 52 456 C 74 458, 88 472, 96 486"
          stroke={strokeGrad}
          strokeWidth="1"
          strokeLinecap="round"
          opacity="0.58"
          vectorEffect="non-scaling-stroke"
        />

        <path
          d="M 314.2 432 C 348 446, 382 468, 402 492 C 386 464, 386 424, 396 392"
          stroke={strokeGrad}
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.88"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d="M 368 456 C 346 458, 332 472, 324 486"
          stroke={strokeGrad}
          strokeWidth="1"
          strokeLinecap="round"
          opacity="0.58"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}

export function BG3KnotworkDivider({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  return (
    <div className={cn('relative w-full mx-auto flex items-center justify-center', className)}>
      <svg
        aria-hidden="true"
        viewBox="0 0 320 16"
        fill="none"
        className="w-full h-3.5"
      >
        <defs>
          <linearGradient id={`bg3-rail-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#6b542b" stopOpacity="0.35" />
            <stop offset="18%" stopColor="#b99557" />
            <stop offset="50%" stopColor="#e5cb94" />
            <stop offset="82%" stopColor="#b99557" />
            <stop offset="100%" stopColor="#6b542b" stopOpacity="0.35" />
          </linearGradient>
        </defs>
        <path d="M 4 2.5 L 11 2.5 L 11 13.5 L 4 13.5" stroke="#9e7f48" strokeWidth="1.1" />
        <path d="M 316 2.5 L 309 2.5 L 309 13.5 L 316 13.5" stroke="#9e7f48" strokeWidth="1.1" />
        <line x1="11" y1="4.5" x2="309" y2="4.5" stroke={`url(#bg3-rail-${uid})`} strokeWidth="1" />
        <line x1="11" y1="11.5" x2="309" y2="11.5" stroke={`url(#bg3-rail-${uid})`} strokeWidth="1" />
        {Array.from({ length: 14 }).map((_, idx) => {
          const x = 18 + idx * 20;
          return (
            <g key={idx} opacity="0.8">
              <path
                d={`M ${x} 4.5 C ${x + 5} 4.5, ${x + 5} 11.5, ${x + 10} 11.5 C ${x + 15} 11.5, ${x + 15} 4.5, ${x + 20} 4.5`}
                stroke="#c7a362"
                strokeWidth="0.85"
              />
              <path
                d={`M ${x} 11.5 C ${x + 5} 11.5, ${x + 5} 4.5, ${x + 10} 4.5 C ${x + 15} 4.5, ${x + 15} 11.5, ${x + 20} 11.5`}
                stroke="#7d6130"
                strokeWidth="0.85"
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* Compact Bespoke Medallions for Quick Controls */
export function SigilModifier({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className}>
      <polygon points="20,5 33,28 7,28" stroke="#c8a464" strokeWidth="1.6" fill="rgba(200,164,100,0.12)" strokeLinejoin="round" />
      <circle cx="20" cy="20" r="5" stroke="#f0d9ab" strokeWidth="1.3" />
    </svg>
  );
}

export function SigilFate({
  mode,
  className = 'w-5 h-5',
}: {
  mode: 'advantage' | 'disadvantage' | 'none';
  className?: string;
}) {
  const stroke =
    mode === 'advantage' ? '#6ee7b7' : mode === 'disadvantage' ? '#fda4af' : '#c8a464';
  const fill =
    mode === 'advantage'
      ? 'rgba(52,211,153,0.18)'
      : mode === 'disadvantage'
      ? 'rgba(244,63,94,0.18)'
      : 'rgba(200,164,100,0.08)';
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className}>
      <polygon points="20,4 34,20 20,36 6,20" stroke={stroke} strokeWidth="1.6" fill={fill} strokeLinejoin="round" />
      {mode === 'advantage' && <path d="M 15 22 L 20 15 L 25 22" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
      {mode === 'disadvantage' && <path d="M 15 18 L 20 25 L 25 18" stroke={stroke} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

export function SigilGuidance({
  active,
  className = 'w-5 h-5',
}: {
  active: boolean;
  className?: string;
}) {
  const color = active ? '#fbbf24' : '#b8a072';
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className}>
      <path
        d="M 20 5 C 21.5 14.5, 25.5 18.5, 35 20 C 25.5 21.5, 21.5 25.5, 20 35 C 18.5 25.5, 14.5 21.5, 5 20 C 14.5 18.5, 18.5 14.5, 20 5 Z"
        stroke={color}
        strokeWidth="1.6"
        fill={active ? 'rgba(251,191,36,0.22)' : 'rgba(200,164,100,0.07)'}
        strokeLinejoin="round"
      />
      <circle cx="20" cy="20" r="3" fill={color} opacity={active ? 0.95 : 0.45} />
    </svg>
  );
}

export function SigilPool({
  active,
  className = 'w-5 h-5',
}: {
  active: boolean;
  className?: string;
}) {
  const color = active ? '#a5b4fc' : '#b8a072';
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className}>
      <polygon points="14,8 22,13 22,22 14,27 6,22 6,13" stroke={color} strokeWidth="1.5" fill={active ? 'rgba(129,140,248,0.18)' : 'rgba(200,164,100,0.08)'} />
      <polygon points="26,14 34,19 34,28 26,33 18,28 18,19" stroke={color} strokeWidth="1.5" fill={active ? 'rgba(129,140,248,0.2)' : 'rgba(200,164,100,0.1)'} />
    </svg>
  );
}

export function BG3FateDiamond({ mode }: { mode: 'advantage' | 'disadvantage' | 'none' }) {
  const { lang } = useAppLanguage();
  if (mode === 'none') return null;
  const isAdv = mode === 'advantage';
  return (
    <motion.div
      initial={{ opacity: 0, y: -4, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, scale: 0.92 }}
      transition={{ duration: 0.18 }}
      className="flex flex-col items-center gap-1 pointer-events-none mt-1.5"
    >
      <div
        className={cn(
          'w-5 h-5 rotate-45 flex items-center justify-center border shadow-md backdrop-blur-md',
          isAdv
            ? 'bg-emerald-950/90 border-emerald-400/75 shadow-emerald-500/25'
            : 'bg-rose-950/90 border-rose-400/75 shadow-rose-500/25'
        )}
      >
        <span
          className={cn(
            '-rotate-45 text-[9px] font-bold leading-none',
            isAdv ? 'text-emerald-300' : 'text-rose-300'
          )}
        >
          {isAdv ? '▲' : '▼'}
        </span>
      </div>
      <span
        dir={lang === 'fa' ? 'rtl' : 'ltr'}
        className={cn(
          'font-serif text-sm font-medium tracking-wide drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]',
          isAdv ? 'text-emerald-300' : 'text-rose-300'
        )}
      >
        {isAdv ? L(lang, 'Advantage', 'تاس برتری') : L(lang, 'Disadvantage', 'تاس ضعف')}
      </span>
    </motion.div>
  );
}
