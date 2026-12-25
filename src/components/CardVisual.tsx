"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArkhamCard } from "@/engine/types";
import { FACTION_THEME } from "./ArkhamSymbols";

const prefetchedUrls = new Set<string>();
const prefetchQueue: string[] = [];
let activePrefetches = 0;
let prefetchTimer: ReturnType<typeof setTimeout> | null = null;
const MAX_PREFETCH_CONCURRENCY = 2;

function pumpPrefetchQueue() {
  while (activePrefetches < MAX_PREFETCH_CONCURRENCY && prefetchQueue.length > 0) {
    const url = prefetchQueue.shift()!;
    activePrefetches += 1;
    const img = new window.Image();
    img.decoding = "async";
    const done = () => {
      activePrefetches = Math.max(0, activePrefetches - 1);
      pumpPrefetchQueue();
    };
    img.onload = done;
    img.onerror = done;
    img.src = url;
  }
}

export function getCardImageUrl(card: ArkhamCard, useBack = false): string | null {
  const src = useBack ? card.backimagesrc : card.imagesrc;
  if (!src) return null;
  if (src.startsWith("/bundles/cards/")) {
    return `/api/card-image${src}`;
  }
  const arkhamDbMatch = src.match(/^https?:\/\/(?:www\.)?arkhamdb\.com(\/bundles\/cards\/.+)$/i);
  if (arkhamDbMatch) {
    return `/api/card-image${arkhamDbMatch[1]}`;
  }
  if (src.startsWith("http")) return src;
  return `https://arkhamdb.com${src}`;
}

export function prefetchCardImages(urls: Array<string | null | undefined>): void {
  if (typeof window === "undefined") return;
  let added = false;
  for (const u of urls) {
    if (!u || prefetchedUrls.has(u)) continue;
    prefetchedUrls.add(u);
    prefetchQueue.push(u);
    added = true;
  }
  if (!added || prefetchTimer) return;
  prefetchTimer = setTimeout(() => {
    prefetchTimer = null;
    if ("requestIdleCallback" in window) {
      (window as Window & { requestIdleCallback: (cb: () => void) => number }).requestIdleCallback(
        pumpPrefetchQueue
      );
    } else {
      pumpPrefetchQueue();
    }
  }, 500);
}

export function CardHoverZoomPortal({
  card,
  useBack = false,
  landscape,
  naturalSize,
  rect,
}: {
  card: ArkhamCard;
  useBack?: boolean;
  landscape?: boolean;
  naturalSize?: { w: number; h: number } | null;
  rect: DOMRect | null;
}) {
  const [loadedSize, setLoadedSize] = useState<{ url: string; w: number; h: number } | null>(null);
  if (!rect || typeof document === "undefined") return null;

  const url = getCardImageUrl(card, useBack);
  const effectiveNatural =
    loadedSize && loadedSize.url === url
      ? { w: loadedSize.w, h: loadedSize.h }
      : naturalSize && naturalSize.w > 0 && naturalSize.h > 0
      ? naturalSize
      : null;

  const defaultLandscape =
    landscape ??
    (card.type_code === "investigator" ||
      card.type_code === "agenda" ||
      card.type_code === "act");
  const resolvedLandscape = effectiveNatural
    ? effectiveNatural.w > effectiveNatural.h
    : defaultLandscape;
  const theme = FACTION_THEME[card.faction_code] || FACTION_THEME.neutral;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;

  const nativeW = effectiveNatural?.w ?? (resolvedLandscape ? 418 : 300);
  const nativeH = effectiveNatural?.h ?? (resolvedLandscape ? 300 : 419);
  const baseW = resolvedLandscape
    ? nativeW >= 260 && nativeW < 418
      ? nativeW
      : 418
    : nativeW >= 200 && nativeW < 300
    ? nativeW
    : 300;
  let targetW = Math.min(baseW, vw - margin * 2);
  let targetH = Math.round(targetW * (nativeH / nativeW));
  const maxH = vh - margin * 2;
  if (targetH > maxH) {
    targetH = maxH;
    targetW = Math.round(targetH * (nativeW / nativeH));
  }
  targetW = Math.round(targetW);

  const rawCx = rect.left + rect.width / 2;
  const rawCy = rect.top + rect.height / 2;
  const left = Math.round(Math.min(vw - margin - targetW, Math.max(margin, rawCx - targetW / 2)));
  const top = Math.round(Math.min(vh - margin - targetH, Math.max(margin, rawCy - targetH / 2)));

  return createPortal(
    <div
      style={{
        left,
        top,
        width: targetW,
        height: targetH,
      }}
      data-testid="card-hover-zoom"
      className="card-hover-zoom pointer-events-none fixed z-[60] overflow-hidden rounded-xl bg-[#120e0a] ring-2 ring-[#e4be6a]/90 shadow-[0_20px_50px_rgba(0,0,0,0.92)]"
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={card.name}
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const w = e.currentTarget.naturalWidth;
            const h = e.currentTarget.naturalHeight;
            if (w > 0 && h > 0 && (!loadedSize || loadedSize.url !== url || loadedSize.w !== w || loadedSize.h !== h)) {
              setLoadedSize({ url, w, h });
            }
          }}
          className="block h-full w-full"
        />
      ) : (
        <div
          className="flex h-full w-full flex-col justify-between p-4 text-left"
          style={{
            background: `linear-gradient(160deg, ${theme.badgeBg} 0%, #0e0b09 75%)`,
          }}
        >
          <span className="font-display text-xs font-bold uppercase tracking-wider text-[#d6b66f]">
            {card.type_name}
          </span>
          <span className="font-arkham text-xl leading-tight text-[#f4e4c1]">{card.name}</span>
          <span className="text-xs italic text-[#bcae92]">{card.traits}</span>
        </div>
      )}
    </div>,
    document.body
  );
}

export function CardThumbnail({
  card,
  useBack = false,
  landscape,
  exhausted = false,
  dimmed = false,
  enableHoverPreview = true,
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
  enableHoverPreview?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onClick?: () => void;
  showBadge?: React.ReactNode;
  topLeftBadge?: React.ReactNode;
  topRightBadge?: React.ReactNode;
  bottomOverlay?: React.ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  const [hoverState, setHoverState] = useState<{
    rect: DOMRect;
    naturalSize: { w: number; h: number } | null;
  } | null>(null);
  const url = getCardImageUrl(card, useBack);
  const isLandscape =
    landscape ??
    (card.type_code === "investigator" ||
      card.type_code === "agenda" ||
      card.type_code === "act");
  const theme = FACTION_THEME[card.faction_code] || FACTION_THEME.neutral;

  useEffect(() => {
    if (!hoverState) return;
    const clear = () => setHoverState(null);
    window.addEventListener("scroll", clear, true);
    return () => window.removeEventListener("scroll", clear, true);
  }, [hoverState]);

  const handleEnter = (e: React.MouseEvent<HTMLElement>) => {
    if (!enableHoverPreview) return;
    if (typeof window !== "undefined" && window.matchMedia && !window.matchMedia("(hover: hover)").matches) {
      return;
    }
    const img = e.currentTarget.querySelector("img");
    const naturalSize =
      img && img.naturalWidth > 0 && img.naturalHeight > 0
        ? { w: img.naturalWidth, h: img.naturalHeight }
        : null;
    setHoverState({ rect: e.currentTarget.getBoundingClientRect(), naturalSize });
  };

  const handleLeave = () => {
    if (hoverState) setHoverState(null);
  };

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

  const preview = enableHoverPreview && hoverState ? (
    <CardHoverZoomPortal
      card={card}
      useBack={useBack}
      landscape={isLandscape}
      naturalSize={hoverState.naturalSize}
      rect={hoverState.rect}
    />
  ) : null;

  if (onClick) {
    return (
      <>
        <button
          type="button"
          onClick={() => {
            setHoverState(null);
            onClick();
          }}
          onMouseEnter={handleEnter}
          onMouseLeave={handleLeave}
          style={style}
          title={`Inspect ${card.name}`}
          className={sharedCls}
        >
          {inner}
        </button>
        {preview}
      </>
    );
  }
  return (
    <>
      <div
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        style={style}
        className={sharedCls}
      >
        {inner}
      </div>
      {preview}
    </>
  );
}
