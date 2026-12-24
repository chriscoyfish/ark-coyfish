"use client";

import React, { useState } from "react";
import { ArkhamCard } from "@/engine/types";
import { FACTION_THEME } from "./ArkhamSymbols";

export function getCardImageUrl(card: ArkhamCard, useBack = false): string | null {
  const src = useBack ? card.backimagesrc : card.imagesrc;
  if (!src) return null;
  if (src.startsWith("http")) return src;
  return `https://arkhamdb.com${src}`;
}

export function CardThumbnail({
  card,
  useBack = false,
  landscape,
  exhausted = false,
  dimmed = false,
  className = "",
  style,
  onClick,
  showBadge,
  topLeftBadge,
  topRightBadge,
  bottomOverlay,
}: {
  card: ArkhamCard;
  useBack?: boolean;
  landscape?: boolean;
  exhausted?: boolean;
  dimmed?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
  showBadge?: React.ReactNode;
  topLeftBadge?: React.ReactNode;
  topRightBadge?: React.ReactNode;
  bottomOverlay?: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const url = getCardImageUrl(card, useBack);
  const isLandscape =
    landscape ??
    (card.type_code === "investigator" ||
      card.type_code === "agenda" ||
      card.type_code === "act" ||
      card.type_code === "scenario");
  const theme = FACTION_THEME[card.faction_code] || FACTION_THEME.neutral;

  const inner = (
    <>
      {url && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={card.name}
          referrerPolicy="no-referrer"
          decoding="async"
          onError={() => setFailed(true)}
          className={`h-full w-full object-cover transition-transform duration-300 ${
            exhausted ? "rotate-[8deg] scale-[1.06] brightness-85 saturate-75" : ""
          }`}
        />
      ) : (
        <div
          className="flex h-full w-full flex-col justify-between p-2 text-left"
          style={{
            background: `linear-gradient(160deg, ${theme.badgeBg} 0%, #0e0b09 75%)`,
          }}
        >
          <span className="font-display text-[9px] font-bold uppercase tracking-wider text-[#d6b66f]">
            {card.type_name}
          </span>
          <span className="font-arkham text-xs leading-tight text-[#f4e4c1]">{card.name}</span>
          <span className="truncate text-[9px] italic text-[#bcae92]">{card.traits}</span>
        </div>
      )}

      {/* Subtle warm antique inner vignette */}
      <div className="pointer-events-none absolute inset-0 rounded-[9px] ring-1 ring-inset ring-white/10" />

      {showBadge}
      {topLeftBadge && <div className="absolute left-1.5 top-1.5 z-10">{topLeftBadge}</div>}
      {topRightBadge && <div className="absolute right-1.5 top-1.5 z-10">{topRightBadge}</div>}
      {bottomOverlay && (
        <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-1.5 pb-1.5 pt-5">
          {bottomOverlay}
        </div>
      )}
    </>
  );

  const aspectCls = isLandscape ? "aspect-[418/300]" : "aspect-[300/418]";
  const sharedCls = `card-frame group relative block overflow-hidden rounded-[9px] bg-[#13100d] text-left focus:outline-none focus:ring-2 focus:ring-[#e0ba66] ${aspectCls} ${
    exhausted ? "ring-1 ring-[#e0ba66]/70" : ""
  } ${dimmed ? "opacity-55 grayscale-[45%]" : ""} ${className}`;

  if (onClick) {
    return (
      <button type="button" onClick={onClick} style={style} title={`Inspect ${card.name}`} className={sharedCls}>
        {inner}
      </button>
    );
  }
  return (
    <div style={style} className={sharedCls}>
      {inner}
    </div>
  );
}
