import { useId } from "react";

/**
 * Repeatable, parameter-driven Gatsby campaign scene.
 * Deliberately lightweight: rendered by the browser without a WebGL runtime,
 * third-party imagery, or a costly production render.
 * Can be replaced with an approved Blender render using the same campaign palette.
 */
export interface MasqueradeSceneProps {
  format?: "wide" | "square";
  finish?: "gold" | "silver";
  label?: string;
}

const PALETTES = {
  gold: { light: "#fff3ce", mid: "#ddb773", dark: "#795122", line: "#b89458" },
  silver: { light: "#ffffff", mid: "#c0cad3", dark: "#59646f", line: "#a5b4c4" },
} as const;

export default function MasqueradeScene({
  format = "wide",
  finish = "gold",
  label = "The Great Gatsby Masquerade",
}: MasqueradeSceneProps) {
  const id = useId().replace(/:/g, "");
  const palette = PALETTES[finish];
  const wide = format === "wide";
  const rays = Array.from({ length: 13 }, (_, index) => index * 15 - 90);
  const steps = Array.from({ length: 7 }, (_, index) => index);

  return (
    <svg
      viewBox={wide ? "0 0 960 540" : "0 0 640 640"}
      role="img"
      aria-label={label}
      className="block h-auto w-full"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <radialGradient id={`${id}-back`}>
          <stop offset="0" stopColor="#352719" />
          <stop offset="0.62" stopColor="#120f0d" />
          <stop offset="1" stopColor="#050505" />
        </radialGradient>
        <linearGradient id={`${id}-metal`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={palette.dark} />
          <stop offset=".23" stopColor={palette.light} />
          <stop offset=".48" stopColor={palette.mid} />
          <stop offset=".7" stopColor={palette.dark} />
          <stop offset="1" stopColor={palette.light} />
        </linearGradient>
        <radialGradient id={`${id}-glow`}>
          <stop offset="0" stopColor={palette.mid} stopOpacity=".26" />
          <stop offset="1" stopColor={palette.mid} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id}-back)`} />
      <g transform={wide ? "translate(480 260)" : "translate(320 305)"}>
        <circle r="258" fill={`url(#${id}-glow)`} />
        {rays.map(angle => (
          <path key={angle} d="M0 -116 V-255" transform={`rotate(${angle})`}
            stroke={palette.line} strokeOpacity=".3" strokeWidth="1.5" />
        ))}
        {steps.map(index => (
          <path key={index} d={`M ${-270 + index * 10} ${-230 + index * 10} L 0 ${-270 + index * 10} L ${270 - index * 10} ${-230 + index * 10}`}
            fill="none" stroke={palette.line} strokeOpacity=".23" strokeWidth="1" />
        ))}
        <circle r="195" fill="none" stroke={palette.line} strokeOpacity=".35" />
        <circle r="205" fill="none" stroke={palette.line} strokeOpacity=".16" strokeDasharray="3 9" />
        <g>
          <path d="M-167 -38 Q-116 -125 -27 -72 Q0 -54 27 -72 Q116 -125 167 -38 Q148 50 73 60 L23 35 L0 94 L-23 35 L-73 60 Q-148 50 -167 -38Z"
            fill={`url(#${id}-metal)`} stroke={palette.light} strokeWidth="2" />
          <path d="M-132 -31 Q-93 -67 -40 -30 Q-79 17 -126 -4Z M132 -31 Q93 -67 40 -30 Q79 17 126 -4Z"
            fill="#080807" stroke={palette.dark} strokeWidth="4" />
          <path d="M0 -55 V66 M-20 -49 L0 -39 L20 -49 M-142 -38 Q-80 -112 -19 -66 M142 -38 Q80 -112 19 -66"
            fill="none" stroke={palette.light} strokeWidth="2" strokeOpacity=".7" />
          <path d="M-155 -10 L-196 -45 L-168 -20 M155 -10 L196 -45 L168 -20"
            fill="none" stroke={palette.mid} strokeWidth="4" />
          <path d="M-93 37 Q-49 53 -24 22 M93 37 Q49 53 24 22"
            fill="none" stroke={palette.dark} strokeWidth="3" />
          <path d="M0 -78 L-11 -106 L0 -125 L11 -106Z" fill={palette.light} />
        </g>
      </g>
      <rect x="15" y="15" width="calc(100% - 30px)" height="calc(100% - 30px)" fill="none" stroke={palette.line} strokeOpacity=".5" />
    </svg>
  );
}
