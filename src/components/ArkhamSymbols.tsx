"use client";

import React from "react";
import { ChaosToken, FactionCode, LocationSymbol, SkillType } from "@/engine/types";
import { ARKHAM_ICON_PATHS } from "@/data/arkhamIconPaths";

type ArkhamIconKey = keyof typeof ARKHAM_ICON_PATHS;

function ArkhamGlyph({ name, className = "h-4 w-4" }: { name: ArkhamIconKey; className?: string }) {
  const icon = ARKHAM_ICON_PATHS[name];
  return (
    <svg
      viewBox={`0 0 ${icon.width} 1024`}
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      {icon.paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

const TOKEN_ART: Record<ChaosToken, string> = {
  "+1": "/tokens/plus1.svg",
  "0": "/tokens/0.svg",
  "-1": "/tokens/minus1.svg",
  "-2": "/tokens/minus2.svg",
  "-3": "/tokens/minus3.svg",
  "-4": "/tokens/minus4.svg",
  "-5": "/tokens/minus5.svg",
  "-6": "/tokens/minus6.svg",
  "-8": "/tokens/minus8.svg",
  skull: "/tokens/skull.svg",
  cultist: "/tokens/cultist.svg",
  tablet: "/tokens/tablet.svg",
  elder_thing: "/tokens/elder_thing.svg",
  auto_fail: "/tokens/auto_fail.svg",
  elder_sign: "/tokens/elder_sign.svg",
};

export const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV"];

export function toRoman(n: number): string {
  return ROMAN[n - 1] || String(n);
}

export const FACTION_THEME: Record<
  FactionCode,
  {
    name: string;
    primary: string;
    border: string;
    glow: string;
    badgeBg: string;
    text: string;
  }
> = {
  guardian: {
    name: "Guardian",
    primary: "#2d6496",
    border: "rgba(96, 165, 225, 0.45)",
    glow: "rgba(45, 100, 150, 0.28)",
    badgeBg: "rgba(27, 63, 98, 0.72)",
    text: "#9cd0ff",
  },
  seeker: {
    name: "Seeker",
    primary: "#c97e24",
    border: "rgba(235, 169, 77, 0.48)",
    glow: "rgba(201, 126, 36, 0.28)",
    badgeBg: "rgba(110, 64, 14, 0.72)",
    text: "#ffd28a",
  },
  rogue: {
    name: "Rogue",
    primary: "#247047",
    border: "rgba(74, 194, 128, 0.45)",
    glow: "rgba(36, 112, 71, 0.28)",
    badgeBg: "rgba(19, 68, 42, 0.75)",
    text: "#8ef0b8",
  },
  mystic: {
    name: "Mystic",
    primary: "#6a3c96",
    border: "rgba(176, 122, 232, 0.45)",
    glow: "rgba(106, 60, 150, 0.30)",
    badgeBg: "rgba(62, 31, 94, 0.75)",
    text: "#dcb8ff",
  },
  survivor: {
    name: "Survivor",
    primary: "#a8332c",
    border: "rgba(229, 106, 98, 0.45)",
    glow: "rgba(168, 51, 44, 0.28)",
    badgeBg: "rgba(96, 26, 23, 0.75)",
    text: "#ffb0aa",
  },
  neutral: {
    name: "Neutral",
    primary: "#8a7f6d",
    border: "rgba(196, 181, 155, 0.38)",
    glow: "rgba(138, 127, 109, 0.22)",
    badgeBg: "rgba(68, 62, 52, 0.72)",
    text: "#e3d9c6",
  },
  mythos: {
    name: "Mythos",
    primary: "#7a1f2b",
    border: "rgba(196, 67, 83, 0.45)",
    glow: "rgba(122, 31, 43, 0.30)",
    badgeBg: "rgba(74, 18, 25, 0.75)",
    text: "#f7a3ad",
  },
};

export const FACTION_COLORS: Record<string, string> = {
  guardian: "#2d6496",
  seeker: "#c97e24",
  rogue: "#247047",
  mystic: "#6a3c96",
  survivor: "#a8332c",
  neutral: "#8a7f6d",
  mythos: "#7a1f2b",
};

export function ElderSignSvg({ className = "h-5 w-5" }: { className?: string }) {
  return <ArkhamGlyph name="elder_sign" className={className} />;
}

export function AutoFailSvg({ className = "h-5 w-5" }: { className?: string }) {
  return <ArkhamGlyph name="auto_fail" className={className} />;
}

export function SkullTokenSvg({ className = "h-5 w-5" }: { className?: string }) {
  return <ArkhamGlyph name="skull" className={className} />;
}

export function CultistTokenSvg({ className = "h-5 w-5" }: { className?: string }) {
  return <ArkhamGlyph name="cultist" className={className} />;
}

export function TabletTokenSvg({ className = "h-5 w-5" }: { className?: string }) {
  return <ArkhamGlyph name="tablet" className={className} />;
}

export function ElderThingTokenSvg({ className = "h-5 w-5" }: { className?: string }) {
  return <ArkhamGlyph name="elder_thing" className={className} />;
}

export function WillpowerGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <ArkhamGlyph name="willpower" className={className} />;
}

export function IntellectGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <ArkhamGlyph name="intellect" className={className} />;
}

export function CombatGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <ArkhamGlyph name="combat" className={className} />;
}

export function AgilityGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return <ArkhamGlyph name="agility" className={className} />;
}

export function SkillIcon({ skill, className = "w-4 h-4" }: { skill: SkillType | "wild"; className?: string }) {
  if (skill === "willpower") return <WillpowerGlyph className={className} />;
  if (skill === "intellect") return <IntellectGlyph className={className} />;
  if (skill === "combat") return <CombatGlyph className={className} />;
  if (skill === "agility") return <AgilityGlyph className={className} />;
  return <ArkhamGlyph name="wild" className={className} />;
}

export function HealthChit({
  value,
  max,
  size = "md",
  testId,
}: {
  value: number;
  max?: number;
  size?: "sm" | "md";
  testId?: string;
}) {
  const pad = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";
  return (
    <span
      data-testid={testId}
      className={`arkham-chit arkham-chit-health inline-flex items-center gap-1.5 font-mono font-bold ${pad}`}
      title="Damage / Health"
    >
      <ArkhamGlyph name="health" className="h-3.5 w-3.5 text-rose-300" />
      <span>{max !== undefined ? `${value}/${max}` : value}</span>
    </span>
  );
}

export function SanityChit({
  value,
  max,
  size = "md",
  testId,
}: {
  value: number;
  max?: number;
  size?: "sm" | "md";
  testId?: string;
}) {
  const pad = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";
  return (
    <span
      data-testid={testId}
      className={`arkham-chit arkham-chit-sanity inline-flex items-center gap-1.5 font-mono font-bold ${pad}`}
      title="Horror / Sanity"
    >
      <ArkhamGlyph name="sanity" className="h-3.5 w-3.5 text-sky-300" />
      <span>{max !== undefined ? `${value}/${max}` : value}</span>
    </span>
  );
}

export function ResourceChit({
  value,
  size = "md",
  testId,
}: {
  value: number;
  size?: "sm" | "md";
  testId?: string;
}) {
  const pad = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";
  return (
    <span
      data-testid={testId}
      className={`arkham-chit arkham-chit-resource inline-flex items-center gap-1.5 font-mono font-bold ${pad}`}
      title="Resources"
    >
      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 fill-current text-amber-300" aria-hidden="true">
        <circle cx="10" cy="10" r="8" fillOpacity="0.25" stroke="currentColor" strokeWidth="2" />
        <circle cx="10" cy="10" r="3" />
      </svg>
      <span>{value}</span>
    </span>
  );
}

export function ClueChit({
  value,
  max,
  size = "md",
  testId,
}: {
  value: number;
  max?: number;
  size?: "sm" | "md";
  testId?: string;
}) {
  const pad = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";
  return (
    <span
      data-testid={testId}
      className={`arkham-chit arkham-chit-clue inline-flex items-center gap-1.5 font-mono font-bold ${pad}`}
      title="Clues"
    >
      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 stroke-current text-emerald-300" fill="none" aria-hidden="true">
        <circle cx="8.5" cy="8.5" r="5" strokeWidth="2.2" />
        <path d="M12.5 12.5L17.2 17.2" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
      <span>{max !== undefined ? `${value}/${max}` : value}</span>
    </span>
  );
}

export function DoomChit({
  value,
  max,
  size = "md",
  testId,
}: {
  value: number;
  max?: number;
  size?: "sm" | "md";
  testId?: string;
}) {
  const pad = size === "sm" ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs";
  return (
    <span
      data-testid={testId}
      className={`arkham-chit arkham-chit-doom inline-flex items-center gap-1.5 font-mono font-bold ${pad}`}
      title="Doom"
    >
      <SkullTokenSvg className="h-3.5 w-3.5 text-rose-300" />
      <span>{max !== undefined ? `${value}/${max}` : value}</span>
    </span>
  );
}

export function ArtDecoCorner({ position }: { position: "tl" | "tr" | "bl" | "br" }) {
  const rot =
    position === "tl"
      ? "top-0 left-0"
      : position === "tr"
      ? "top-0 right-0 rotate-90"
      : position === "bl"
      ? "bottom-0 left-0 -rotate-90"
      : "bottom-0 right-0 rotate-180";
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      className={`pointer-events-none absolute h-5 w-5 text-[#c9a24b]/65 z-10 ${rot}`}
      aria-hidden="true"
    >
      <path d="M2 26V6C2 3.8 3.8 2 6 2H26" stroke="currentColor" strokeWidth="1.6" />
      <path d="M6 20V8C6 6.9 6.9 6 8 6H20" stroke="currentColor" strokeWidth="1" strokeOpacity="0.65" />
      <circle cx="6" cy="6" r="1.5" fill="currentColor" />
    </svg>
  );
}

export function ArtDecoDivider({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 py-1">
      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[#c9a24b]/45 to-[#c9a24b]/70" />
      {label ? (
        <span className="font-display text-[11px] font-semibold uppercase tracking-[0.22em] text-[#d6b66f] whitespace-nowrap">
          {label}
        </span>
      ) : (
        <span className="h-1.5 w-1.5 rotate-45 bg-[#c9a24b]/75" />
      )}
      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[#c9a24b]/45 to-[#c9a24b]/70" />
    </div>
  );
}

export function ChaosTokenBadge({
  token,
  size = "md",
  className = "",
}: {
  token: ChaosToken;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const dims =
    size === "xs"
      ? "h-7 w-7"
      : size === "sm"
      ? "h-9 w-9"
      : size === "lg"
      ? "h-20 w-20"
      : "h-12 w-12";

  const label =
    token === "auto_fail"
      ? "Auto-Fail"
      : token === "elder_sign"
      ? "Elder Sign"
      : token === "elder_thing"
      ? "Elder Thing"
      : token === "skull"
      ? "Skull"
      : token === "cultist"
      ? "Cultist"
      : token === "tablet"
      ? "Tablet"
      : token;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={TOKEN_ART[token]}
      alt={label}
      title={label}
      draggable={false}
      className={`inline-block shrink-0 rounded-full drop-shadow-[0_4px_8px_rgba(0,0,0,0.75)] select-none ${dims} ${className}`}
    />
  );
}

export function LocationSymbolBadge({
  symbol,
  size = "md",
  className = "",
  title,
  testId,
}: {
  symbol: LocationSymbol;
  size?: "sm" | "md";
  className?: string;
  title?: string;
  testId?: string;
}) {
  const sizeClass = size === "sm" ? "w-4 h-4" : "w-5 h-5";
  const label = title ?? (symbol === "none" ? "unrevealed (blank)" : symbol);

  // Authentic official FFG Arkham Horror LCG location symbol badges
  const bgMap: Record<LocationSymbol, string> = {
    circle: "#8f7f24",
    square: "#8e2323",
    triangle: "#2c4e74",
    plus: "#491d1a",
    diamond: "#2d6a36",
    crescent: "#6e2249",
    hourglass: "#4f182c",
    tee: "#1b2942",
    squiggle: "#5c4322",
    slash: "#1f4b2c",
    none: "#d7c69b",
  };

  const fg = "#f2e6c8";
  const bg = bgMap[symbol];

  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center justify-center rounded-full shrink-0 leading-none ${sizeClass} ${className}`}
      title={label}
    >
      <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
        <circle
          cx="12"
          cy="12"
          r="11"
          fill={bg}
          stroke={symbol === "none" ? "#6e5c3a" : "rgba(242,230,200,0.88)"}
          strokeWidth={symbol === "none" ? 1.8 : 1.5}
        />
        {symbol === "circle" && (
          <>
            <circle cx="12" cy="12" r="5.6" fill={fg} />
            <circle cx="12" cy="12" r="2.7" fill={bg} />
          </>
        )}
        {symbol === "square" && (
          <rect x="7.2" y="7.2" width="9.6" height="9.6" rx="0.8" fill={fg} />
        )}
        {symbol === "triangle" && (
          <polygon points="12,5.6 18.4,16.8 5.6,16.8" fill={fg} />
        )}
        {symbol === "plus" && (
          <path
            d="M10,5.8 H14 V10 H18.2 V14 H14 V18.2 H10 V14 H5.8 V10 H10 Z"
            fill={fg}
          />
        )}
        {symbol === "diamond" && (
          <polygon points="12,5.2 18.2,12 12,18.8 5.8,12" fill={fg} />
        )}
        {symbol === "crescent" && (
          <path
            d="M14.8,6.2 A6.3,6.3 0 1,0 14.8,17.8 A4.8,4.8 0 1,1 14.8,6.2 Z"
            fill={fg}
          />
        )}
        {symbol === "hourglass" && (
          <polygon points="7.5,6 16.5,6 13.4,12 16.5,18 7.5,18 10.6,12" fill={fg} />
        )}
        {symbol === "tee" && (
          <path d="M6.2,7 H17.8 V10.4 H13.9 V18 H10.1 V10.4 H6.2 Z" fill={fg} />
        )}
        {symbol === "squiggle" && (
          <path
            d="M6.8,7.4 C10.4,5.8 11.4,10.2 12.2,12 C13,13.8 13.8,18.2 17.4,16.6"
            fill="none"
            stroke={fg}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
        )}
        {symbol === "slash" && (
          <>
            <line x1="8.8" y1="6.4" x2="12.2" y2="17.6" stroke={fg} strokeWidth="2.4" strokeLinecap="round" />
            <line x1="12.8" y1="6.4" x2="16.2" y2="17.6" stroke={fg} strokeWidth="2.4" strokeLinecap="round" />
          </>
        )}
      </svg>
    </span>
  );
}

export function formatArkhamText(text: string | undefined | null): string {
  if (!text) return "";
  return text
    .replace(/\[willpower\]/gi, "Willpower")
    .replace(/\[intellect\]/gi, "Intellect")
    .replace(/\[combat\]/gi, "Combat")
    .replace(/\[agility\]/gi, "Agility")
    .replace(/\[wild\]/gi, "Wild")
    .replace(/\[action\]/gi, "→")
    .replace(/\[fast\]/gi, "⚡")
    .replace(/\[reaction\]/gi, "↺")
    .replace(/\[free\]/gi, "⚡")
    .replace(/\[skull\]/gi, "Skull")
    .replace(/\[cultist\]/gi, "Cultist")
    .replace(/\[tablet\]/gi, "Tablet")
    .replace(/\[elder_thing\]/gi, "Elder Thing")
    .replace(/\[elder_sign\]/gi, "Elder Sign")
    .replace(/\[auto_fail\]/gi, "Auto-Fail")
    .replace(/\[per_investigator\]/gi, "Per Inv.")
    .replace(/\[\[([^\]]+)\]\]/g, "<b><i>$1</i></b>")
    .replace(/\n/g, "<br/>");
}
