"use client";

import React from "react";
import { ChaosToken, FactionCode, LocationSymbol, SkillType } from "@/engine/types";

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
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path
        d="M32 6L38.5 24.5L58 24.5L42.2 35.8L48.2 54.5L32 43L15.8 54.5L21.8 35.8L6 24.5L25.5 24.5L32 6Z"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path d="M32 18V41M26 27H38M28 33H36" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function AutoFailSvg({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <circle cx="32" cy="24" r="10" stroke="currentColor" strokeWidth="3.2" />
      <path
        d="M22 28C14 34 11 45 16 54M26 33C22 42 23 50 28 56M38 33C42 42 41 50 36 56M42 28C50 34 53 45 48 54M32 34V57"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function SkullTokenSvg({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path
        d="M16 30C16 19 23 12 32 12C41 12 48 19 48 30C48 37 44 41 42 44V50H22V44C20 41 16 37 16 30Z"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <circle cx="26" cy="30" r="3.5" fill="currentColor" />
      <circle cx="38" cy="30" r="3.5" fill="currentColor" />
      <path d="M30 39L32 36L34 39M27 50V45M32 50V45M37 50V45" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

export function CultistTokenSvg({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path
        d="M32 10L50 50H14L32 10Z"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path d="M32 22C26 28 25 36 27 42H37C39 36 38 28 32 22Z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2.5" />
    </svg>
  );
}

export function TabletTokenSvg({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path
        d="M17 16C17 12 23 10 32 10C41 10 47 12 47 16V52H17V16Z"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path d="M24 24H40M24 32H38M24 40H35M32 18V44" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

export function ElderThingTokenSvg({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <path
        d="M32 12L42 26L38 48H26L22 26L32 12Z"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path d="M22 26L10 22M42 26L54 22M24 36L12 42M40 36L52 42M32 12V6" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function WillpowerGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M12 3C7.8 3 5 6 5 10C5 13 6.8 15 8 16.5V20H16V16.5C17.2 15 19 13 19 10C19 6 16.2 3 12 3Z" stroke="currentColor" strokeWidth="2" />
      <circle cx="12" cy="9.5" r="2.2" fill="currentColor" />
    </svg>
  );
}

export function IntellectGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M4 6.5C7 5.2 10 5.5 12 7C14 5.5 17 5.2 20 6.5V18.5C17 17.2 14 17.5 12 19C10 17.5 7 17.2 4 18.5V6.5Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <path d="M12 7V19" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

export function CombatGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M7 10V6.5A1.5 1.5 0 0 1 10 6.5V9M10 9V5.5A1.5 1.5 0 0 1 13 5.5V9M13 9V6.5A1.5 1.5 0 0 1 16 6.5V10M16 10V8A1.5 1.5 0 0 1 19 8V14C19 17.5 16.5 20 12.5 20C8.8 20 6 17.5 6 14V11.5A1.5 1.5 0 0 1 7 10Z" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
    </svg>
  );
}

export function AgilityGlyph({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M4 17C8 17 11 14 14 10L18 6M14 6H18V10M6 12C9 12 11 10.5 12.5 8.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SkillIcon({ skill, className = "w-4 h-4" }: { skill: SkillType | "wild"; className?: string }) {
  if (skill === "willpower") return <WillpowerGlyph className={className} />;
  if (skill === "intellect") return <IntellectGlyph className={className} />;
  if (skill === "combat") return <CombatGlyph className={className} />;
  if (skill === "agility") return <AgilityGlyph className={className} />;
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-label="Wild">
      <path d="M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2z" />
    </svg>
  );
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
      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 fill-current text-rose-300" aria-hidden="true">
        <path d="M10 17.5L8.7 16.3C4.2 12.2 1.5 9.7 1.5 6.6C1.5 4.1 3.5 2.2 5.9 2.2C7.3 2.2 8.7 2.9 10 4C11.3 2.9 12.7 2.2 14.1 2.2C16.5 2.2 18.5 4.1 18.5 6.6C18.5 9.7 15.8 12.2 11.3 16.3L10 17.5Z" />
      </svg>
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
      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 fill-current text-sky-300" aria-hidden="true">
        <path d="M10 2.5C6.2 2.5 3.5 5 3.5 8.5C3.5 10.7 4.7 12.4 6 13.5V16.8C6 17.2 6.3 17.5 6.8 17.5H13.2C13.7 17.5 14 17.2 14 16.8V13.5C15.3 12.4 16.5 10.7 16.5 8.5C16.5 5 13.8 2.5 10 2.5ZM8 9.2A1.2 1.2 0 1 1 8 6.8A1.2 1.2 0 0 1 8 9.2ZM12 9.2A1.2 1.2 0 1 1 12 6.8A1.2 1.2 0 0 1 12 9.2Z" />
      </svg>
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
      ? "h-6 w-6 text-[9px]"
      : size === "sm"
      ? "h-8 w-8 text-[11px]"
      : size === "lg"
      ? "h-16 w-16 text-xl"
      : "h-11 w-11 text-sm";

  const iconDims =
    size === "xs"
      ? "h-3.5 w-3.5"
      : size === "sm"
      ? "h-4 w-4"
      : size === "lg"
      ? "h-9 w-9"
      : "h-5 w-5";

  const ringStyle =
    token === "auto_fail"
      ? "border-rose-400 bg-gradient-to-b from-[#69141f] to-[#2c070c] text-rose-100 shadow-rose-950/80"
      : token === "elder_sign"
      ? "border-cyan-300 bg-gradient-to-b from-[#134e63] to-[#082530] text-cyan-100 shadow-cyan-950/80"
      : token === "skull" || token === "cultist" || token === "tablet" || token === "elder_thing"
      ? "border-amber-400/80 bg-gradient-to-b from-[#3b2c1a] to-[#1a130b] text-amber-100 shadow-black/80"
      : "border-[#c9a86b]/70 bg-gradient-to-b from-[#2f281f] to-[#17130e] text-[#f3e5c8] shadow-black/70";

  const label =
    token === "auto_fail"
      ? "Auto-Fail"
      : token === "elder_sign"
      ? "Elder Sign"
      : token === "elder_thing"
      ? "Elder Thing"
      : token;

  return (
    <span
      title={label}
      className={`inline-flex items-center justify-center rounded-full border-2 font-mono font-bold shadow-lg select-none ${dims} ${ringStyle} ${className}`}
    >
      {token === "auto_fail" ? (
        <AutoFailSvg className={iconDims} />
      ) : token === "elder_sign" ? (
        <ElderSignSvg className={iconDims} />
      ) : token === "skull" ? (
        <SkullTokenSvg className={iconDims} />
      ) : token === "cultist" ? (
        <CultistTokenSvg className={iconDims} />
      ) : token === "tablet" ? (
        <TabletTokenSvg className={iconDims} />
      ) : token === "elder_thing" ? (
        <ElderThingTokenSvg className={iconDims} />
      ) : (
        token
      )}
    </span>
  );
}

export function LocationSymbolBadge({
  symbol,
  className = "w-5 h-5",
}: {
  symbol: LocationSymbol;
  className?: string;
}) {
  const colorMap: Record<LocationSymbol, string> = {
    study: "bg-stone-700 text-stone-100 border-stone-400",
    square: "bg-red-900 text-red-100 border-red-400",
    triangle: "bg-blue-900 text-blue-100 border-blue-400",
    plus: "bg-amber-900 text-amber-100 border-amber-400",
    diamond: "bg-emerald-900 text-emerald-100 border-emerald-400",
    circle: "bg-yellow-700 text-yellow-50 border-yellow-300",
    crescent: "bg-pink-900 text-pink-100 border-pink-400",
    hourglass: "bg-rose-900 text-rose-100 border-rose-400",
    tee: "bg-slate-700 text-slate-100 border-slate-300",
    slash: "bg-teal-900 text-teal-100 border-teal-400",
    woods_unrevealed: "bg-green-950 text-green-300 border-green-600",
  };
  const glyphMap: Record<LocationSymbol, string> = {
    study: "◈",
    square: "■",
    triangle: "▲",
    plus: "✚",
    diamond: "◆",
    circle: "●",
    crescent: "☾",
    hourglass: "⧗",
    tee: "⊤",
    slash: "⧄",
    woods_unrevealed: "♣",
  };
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border text-[11px] font-bold leading-none shrink-0 ${colorMap[symbol]} ${className}`}
      title={symbol}
    >
      {glyphMap[symbol]}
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
