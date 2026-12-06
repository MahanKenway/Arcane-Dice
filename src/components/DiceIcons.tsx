import React, { useId } from 'react';
import { cn } from '../utils';

export type DiceMaterial =
  | 'slate'
  | 'gold'
  | 'ruby'
  | 'emerald'
  | 'amethyst'
  | 'rock'
  | 'sapphire'
  | 'bronze'
  | 'silver'
  | 'obsidian'
  | 'rust'
  | 'wooden'
  | 'gemstone'
  | 'marble'
  | 'metal_bg'
  | 'smooth'
  | 'smooth_pip'
  | 'rolling'
  | 'prismatic'
  | 'holyc'
  | 'zig'
  | 'cobol';

export type DiceType = 'd2' | 'd3' | 'd4' | 'd6' | 'd8' | 'd10' | 'd12' | 'd20' | 'd100' | string;

interface DiceIconProps extends React.SVGProps<SVGSVGElement> {
  value?: number;
  type: DiceType;
  isRolling?: boolean;
  material?: DiceMaterial;
  detailed?: boolean;
  className?: string;
}

interface Palette {
  stop1: string;
  stop2: string;
  stop3: string;
  fill: string;
  mid: string;
  dark: string;
  line: string;
  ink: string;
}

const materials: Record<DiceMaterial, Palette> = {
  slate: { stop1: '#f1f5f9', stop2: '#94a3b8', stop3: '#334155', fill: '#1e293b', mid: '#334155', dark: '#0f172a', line: '#475569', ink: '#f8fafc' },
  gold: { stop1: '#fef3c7', stop2: '#d9a441', stop3: '#7c5313', fill: '#573a0d', mid: '#805717', dark: '#2c1b04', line: '#b07e28', ink: '#fffbeb' },
  ruby: { stop1: '#fee2e2', stop2: '#dc2626', stop3: '#7f1d1d', fill: '#4c0d0d', mid: '#781414', dark: '#280505', line: '#991b1b', ink: '#fef2f2' },
  emerald: { stop1: '#d1fae5', stop2: '#10b981', stop3: '#065f46', fill: '#063d2d', mid: '#095a42', dark: '#022218', line: '#0d7e5c', ink: '#ecfdf5' },
  amethyst: { stop1: '#f3e8ff', stop2: '#9333ea', stop3: '#4c1d95', fill: '#2c1059', mid: '#441a87', dark: '#170733', line: '#6d28d9', ink: '#faf5ff' },
  rock: { stop1: '#e4e4e7', stop2: '#71717a', stop3: '#27272a', fill: '#27272a', mid: '#3f3f46', dark: '#141417', line: '#52525b', ink: '#f4f4f5' },
  sapphire: { stop1: '#dbeafe', stop2: '#2563eb', stop3: '#1e3a8a', fill: '#162b69', mid: '#1f3e96', dark: '#0b173d', line: '#3b82f6', ink: '#eff6ff' },
  bronze: { stop1: '#fde68a', stop2: '#b47828', stop3: '#5c380b', fill: '#3d2407', mid: '#5e3a10', dark: '#1f1103', line: '#94621f', ink: '#fef9c3' },
  silver: { stop1: '#ffffff', stop2: '#cbd5e1', stop3: '#475569', fill: '#475569', mid: '#64748b', dark: '#1e293b', line: '#94a3b8', ink: '#0f172a' },
  obsidian: { stop1: '#d6cfc2', stop2: '#52525b', stop3: '#18181b', fill: '#18181b', mid: '#27272a', dark: '#09090b', line: '#3f3f46', ink: '#efe7d6' },
  rust: { stop1: '#fed7aa', stop2: '#c2410c', stop3: '#431407', fill: '#3b1509', mid: '#59210e', dark: '#1f0903', line: '#9a3412', ink: '#ffedd5' },
  wooden: { stop1: '#fde68a', stop2: '#92400e', stop3: '#451a03', fill: '#3b1a07', mid: '#59290d', dark: '#210d02', line: '#78350f', ink: '#fef3c7' },
  gemstone: { stop1: '#ccfbf1', stop2: '#0d9488', stop3: '#115e59', fill: '#0b4743', mid: '#106660', dark: '#042624', line: '#14b8a6', ink: '#f0fdfa' },
  marble: { stop1: '#fae8ff', stop2: '#a21caf', stop3: '#581c87', fill: '#441054', mid: '#65187d', dark: '#24052e', line: '#c026d3', ink: '#fdf4ff' },
  metal_bg: { stop1: '#cffafe', stop2: '#0891b2', stop3: '#164e63', fill: '#0e3c4c', mid: '#14556b', dark: '#061f29', line: '#06b6d4', ink: '#ecfeff' },
  smooth: { stop1: '#ffe4e6', stop2: '#e11d48', stop3: '#881337', fill: '#570d25', mid: '#7d1335', dark: '#300513', line: '#f43f5e', ink: '#fff1f2' },
  smooth_pip: { stop1: '#d1fae5', stop2: '#059669', stop3: '#064e3b', fill: '#063d2d', mid: '#095941', dark: '#022117', line: '#10b981', ink: '#ecfdf5' },
  rolling: { stop1: '#fff1c9', stop2: '#d4a146', stop3: '#694613', fill: '#472f0e', mid: '#6e4918', dark: '#241605', line: '#c7973e', ink: '#1d1407' },
  prismatic: { stop1: '#ffffff', stop2: '#a5b4fc', stop3: '#4338ca', fill: '#191338', mid: '#2c2061', dark: '#0c0821', line: '#818cf8', ink: '#ffffff' },
  holyc: { stop1: '#fef9c3', stop2: '#eab308', stop3: '#854d0e', fill: '#18142b', mid: '#292247', dark: '#0b0917', line: '#eab308', ink: '#fef08a' },
  zig: { stop1: '#ffedd5', stop2: '#ea580c', stop3: '#7c2d12', fill: '#241b17', mid: '#3b2b24', dark: '#120d0b', line: '#f97316', ink: '#fff7ed' },
  cobol: { stop1: '#dcfce7', stop2: '#16a34a', stop3: '#14532d', fill: '#0b2b18', mid: '#134728', dark: '#04140a', line: '#22c55e', ink: '#dcfce7' },
};

const DEFAULT_FACE_NUMBER: Record<string, string> = {
  d2: '2',
  d3: '3',
  d4: '4',
  d6: '6',
  d8: '8',
  d10: '10',
  d12: '12',
  d20: '20',
  d100: '00',
};

export function DiceIcon({
  className,
  value,
  type,
  isRolling,
  material = 'slate',
  detailed = false,
  ...props
}: DiceIconProps) {
  const mat = materials[material] || materials.slate;
  const uid = useId().replace(/:/g, '');
  const gradEdge = `dice-edge-${uid}`;
  const gradFaceHi = `dice-hi-${uid}`;
  const gradFaceMid = `dice-mid-${uid}`;
  const gradFaceDark = `dice-dark-${uid}`;

  const displayStr =
    value !== undefined
      ? String(value)
      : detailed
      ? DEFAULT_FACE_NUMBER[type] || '20'
      : type;

  // Centerpiece rich 3D faceted d20 matching Baldur's Gate 3 aesthetic
  if (detailed && (type === 'd20' || !['d2', 'd3', 'd4', 'd6', 'd8', 'd10', 'd12', 'd100'].includes(type))) {
    const centerVal = value !== undefined ? String(value) : '20';
    return (
      <svg
        viewBox="0 0 120 120"
        className={cn('w-full h-full select-none transition-transform duration-300', className)}
        {...props}
      >
        <defs>
          <linearGradient id={gradEdge} x1="15%" y1="5%" x2="85%" y2="95%">
            <stop offset="0%" stopColor={mat.stop1} />
            <stop offset="48%" stopColor={mat.stop2} />
            <stop offset="100%" stopColor={mat.stop3} />
          </linearGradient>
          <linearGradient id={gradFaceHi} x1="20%" y1="0%" x2="80%" y2="100%">
            <stop offset="0%" stopColor={mat.stop1} stopOpacity="0.96" />
            <stop offset="55%" stopColor={mat.stop2} stopOpacity="0.92" />
            <stop offset="100%" stopColor={mat.mid} stopOpacity="0.96" />
          </linearGradient>
          <linearGradient id={gradFaceMid} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={mat.mid} />
            <stop offset="100%" stopColor={mat.fill} />
          </linearGradient>
          <linearGradient id={gradFaceDark} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={mat.fill} />
            <stop offset="100%" stopColor={mat.dark} />
          </linearGradient>
        </defs>

        {/* Outer Icosahedron Silhouette */}
        {/* Top crown facets */}
        <polygon points="60,8 34,36 86,36" fill={`url(#${gradFaceHi})`} stroke={`url(#${gradEdge})`} strokeWidth="1.4" strokeLinejoin="round" />
        <polygon points="60,8 14,34 34,36" fill={`url(#${gradFaceHi})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" opacity="0.88" />
        <polygon points="60,8 106,34 86,36" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />

        {/* Upper-side facets */}
        <polygon points="14,34 34,36 28,74" fill={`url(#${gradFaceHi})`} stroke={`url(#${gradEdge})`} strokeWidth="1.3" strokeLinejoin="round" opacity="0.92" />
        <polygon points="14,34 28,74 14,86" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />
        <polygon points="106,34 86,36 92,74" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="1.3" strokeLinejoin="round" />
        <polygon points="106,34 92,74 106,86" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />

        {/* Inner surrounding triangles around center 20 */}
        <polygon points="34,36 28,74 60,90" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="1.3" strokeLinejoin="round" />
        <polygon points="86,36 92,74 60,90" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="1.3" strokeLinejoin="round" opacity="0.95" />

        {/* Central Focal Face */}
        <polygon points="34,36 86,36 60,90" fill={`url(#${gradFaceHi})`} stroke={`url(#${gradEdge})`} strokeWidth="1.7" strokeLinejoin="round" />
        {/* Subtle inner bevel on central face */}
        <polygon points="39,40 81,40 60,83" fill="none" stroke={mat.stop1} strokeOpacity="0.32" strokeWidth="0.8" />

        {/* Lower facets */}
        <polygon points="14,86 28,74 60,90 60,112" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />
        <polygon points="106,86 92,74 60,90 60,112" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />
        <polygon points="28,74 60,90 60,112" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" opacity="0.82" />
        <polygon points="92,74 60,90 60,112" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />

        {/* Engraved Side Numbers */}
        <text x="60" y="29" textAnchor="middle" fill={mat.ink} fillOpacity="0.65" fontSize="9.5" className="font-serif font-semibold">
          18
        </text>
        <text x="26" y="57" textAnchor="middle" fill={mat.ink} fillOpacity="0.68" fontSize="11" transform="rotate(-24 26 57)" className="font-serif font-semibold">
          2
        </text>
        <text x="94" y="57" textAnchor="middle" fill={mat.ink} fillOpacity="0.72" fontSize="10.5" transform="rotate(24 94 57)" className="font-serif font-semibold">
          14
        </text>
        <text x="41" y="96" textAnchor="middle" fill={mat.ink} fillOpacity="0.62" fontSize="10" transform="rotate(14 41 96)" className="font-serif font-semibold">
          8
        </text>
        <text x="79" y="96" textAnchor="middle" fill={mat.ink} fillOpacity="0.62" fontSize="9.5" transform="rotate(-14 79 96)" className="font-serif font-semibold">
          16
        </text>

        {/* Central Hero Face Number */}
        <text
          x="60"
          y="63"
          textAnchor="middle"
          fill={mat.ink}
          fontSize={centerVal.length > 2 ? '17' : '22'}
          stroke={mat.dark}
          strokeOpacity="0.45"
          strokeWidth="0.9"
          paintOrder="stroke fill"
          className={cn(
            'font-serif font-bold tabular-nums',
            isRolling && 'opacity-80'
          )}
        >
          {centerVal}
        </text>
      </svg>
    );
  }

  // Faceted shapes for all polyhedrals (clean silhouette in dock, rich shaded in centerpiece)
  const renderShape = () => {
    switch (type) {
      case 'd2':
        return (
          <>
            <circle cx="50" cy="50" r="38" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="2.8" />
            <circle cx="50" cy="50" r="30" fill="none" stroke={`url(#${gradEdge})`} strokeWidth="1" strokeDasharray="3 2.5" opacity="0.6" />
          </>
        );
      case 'd3':
      case 'd4':
        return (
          <>
            <polygon points="50,12 90,84 10,84" fill={`url(#${gradFaceHi})`} stroke={`url(#${gradEdge})`} strokeWidth="2.6" strokeLinejoin="round" />
            <polygon points="50,12 50,84 10,84" fill={`url(#${gradFaceDark})`} fillOpacity="0.45" stroke={`url(#${gradEdge})`} strokeWidth="1.2" />
          </>
        );
      case 'd6':
        return (
          <>
            <rect x="18" y="18" width="64" height="64" rx="10" fill={`url(#${gradFaceHi})`} stroke={`url(#${gradEdge})`} strokeWidth="2.6" />
            <rect x="25" y="25" width="50" height="50" rx="6" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="1" opacity="0.65" />
          </>
        );
      case 'd8':
        return (
          <>
            <polygon points="50,8 90,50 50,92 10,50" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="2.6" strokeLinejoin="round" />
            <polygon points="50,8 90,50 10,50" fill={`url(#${gradFaceHi})`} fillOpacity="0.65" stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />
            <line x1="50" y1="8" x2="50" y2="92" stroke={`url(#${gradEdge})`} strokeWidth="1.1" opacity="0.7" />
          </>
        );
      case 'd10':
      case 'd100':
        return (
          <>
            <polygon points="50,8 88,46 50,92 12,46" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="2.6" strokeLinejoin="round" />
            <polygon points="50,8 88,46 50,62 12,46" fill={`url(#${gradFaceHi})`} fillOpacity="0.82" stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />
            <polygon points="50,24 72,46 50,70 28,46" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="1.3" strokeLinejoin="round" />
          </>
        );
      case 'd12':
        return (
          <>
            <polygon points="50,9 88,37 74,84 26,84 12,37" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="2.5" strokeLinejoin="round" />
            <polygon points="50,26 73,43 64,69 36,69 27,43" fill={`url(#${gradFaceHi})`} stroke={`url(#${gradEdge})`} strokeWidth="1.4" strokeLinejoin="round" />
            <line x1="50" y1="9" x2="50" y2="26" stroke={`url(#${gradEdge})`} strokeWidth="1.2" />
            <line x1="88" y1="37" x2="73" y2="43" stroke={`url(#${gradEdge})`} strokeWidth="1.2" />
            <line x1="74" y1="84" x2="64" y2="69" stroke={`url(#${gradEdge})`} strokeWidth="1.2" />
            <line x1="26" y1="84" x2="36" y2="69" stroke={`url(#${gradEdge})`} strokeWidth="1.2" />
            <line x1="12" y1="37" x2="27" y2="43" stroke={`url(#${gradEdge})`} strokeWidth="1.2" />
          </>
        );
      case 'd20':
      default:
        return (
          <>
            <polygon points="50,7 91,28 91,72 50,93 9,72 9,28" fill={`url(#${gradFaceDark})`} stroke={`url(#${gradEdge})`} strokeWidth="2.4" strokeLinejoin="round" />
            <polygon points="50,7 27,42 73,42" fill={`url(#${gradFaceHi})`} stroke={`url(#${gradEdge})`} strokeWidth="1.2" strokeLinejoin="round" />
            <polygon points="27,42 73,42 50,82" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="1.3" strokeLinejoin="round" />
            <polygon points="50,7 9,28 27,42" fill={`url(#${gradFaceHi})`} fillOpacity="0.65" stroke={`url(#${gradEdge})`} strokeWidth="1.1" strokeLinejoin="round" />
            <polygon points="50,7 91,28 73,42" fill={`url(#${gradFaceMid})`} stroke={`url(#${gradEdge})`} strokeWidth="1.1" strokeLinejoin="round" />
            <line x1="9" y1="28" x2="27" y2="42" stroke={`url(#${gradEdge})`} strokeWidth="1.1" />
            <line x1="9" y1="72" x2="27" y2="42" stroke={`url(#${gradEdge})`} strokeWidth="1.1" />
            <line x1="9" y1="72" x2="50" y2="82" stroke={`url(#${gradEdge})`} strokeWidth="1.1" />
            <line x1="91" y1="72" x2="73" y2="42" stroke={`url(#${gradEdge})`} strokeWidth="1.1" />
            <line x1="91" y1="72" x2="50" y2="82" stroke={`url(#${gradEdge})`} strokeWidth="1.1" />
            <line x1="50" y1="82" x2="50" y2="93" stroke={`url(#${gradEdge})`} strokeWidth="1.1" />
          </>
        );
    }
  };

  let textY = 58;
  let fontSize = detailed ? 24 : 20;
  if (type === 'd20') {
    textY = 63;
    fontSize = detailed ? 22 : 19;
  } else if (type === 'd12') {
    textY = 57;
    fontSize = detailed ? 22 : 18;
  } else if (type === 'd10') {
    textY = 55;
    fontSize = detailed ? 19 : 16;
  } else if (type === 'd100') {
    textY = 54;
    fontSize = detailed ? 16 : 13.5;
  } else if (type === 'd8') {
    textY = 56;
    fontSize = detailed ? 22 : 18;
  } else if (type === 'd6') {
    textY = 58;
    fontSize = detailed ? 26 : 21;
  } else if (type === 'd4' || type === 'd3') {
    textY = 69;
    fontSize = detailed ? 22 : 17;
  }

  return (
    <svg
      viewBox="0 0 100 100"
      className={cn('w-full h-full select-none transition-all duration-300', className)}
      {...props}
    >
      <defs>
        {material === 'prismatic' ? (
          <linearGradient id={gradEdge} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#ff4d79" />
            <stop offset="33%" stopColor="#fbbf24" />
            <stop offset="66%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#818cf8" />
          </linearGradient>
        ) : (
          <linearGradient id={gradEdge} x1="10%" y1="0%" x2="90%" y2="100%">
            <stop offset="0%" stopColor={mat.stop1} />
            <stop offset="50%" stopColor={mat.stop2} />
            <stop offset="100%" stopColor={mat.stop3} />
          </linearGradient>
        )}
        <linearGradient id={gradFaceHi} x1="15%" y1="0%" x2="85%" y2="100%">
          <stop offset="0%" stopColor={detailed ? mat.stop1 : mat.mid} stopOpacity={detailed ? 0.92 : 0.95} />
          <stop offset="100%" stopColor={detailed ? mat.stop2 : mat.fill} />
        </linearGradient>
        <linearGradient id={gradFaceMid} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={mat.mid} />
          <stop offset="100%" stopColor={mat.fill} />
        </linearGradient>
        <linearGradient id={gradFaceDark} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={mat.fill} />
          <stop offset="100%" stopColor={mat.dark} />
        </linearGradient>
      </defs>

      {renderShape()}

      <text
        x="50"
        y={textY}
        textAnchor="middle"
        fill={detailed ? mat.ink : mat.stop1}
        fontSize={fontSize}
        stroke={mat.dark}
        strokeOpacity="0.6"
        strokeWidth="1.1"
        paintOrder="stroke fill"
        className={cn(
          'font-serif font-bold select-none tabular-nums',
          isRolling && 'opacity-80'
        )}
      >
        {displayStr}
      </text>
    </svg>
  );
}
