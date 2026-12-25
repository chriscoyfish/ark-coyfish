"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Footprints, Search, AlertTriangle, Lock, Eye, Hand } from "lucide-react";
import { ArkhamCard, GameAction, GameState, LocationInstance } from "@/engine/types";
import {
  getEnemyFight,
  getEnemyMaxHealth,
  getInvestigator,
  getLocationConnections,
  getLocationDisplayCards,
  getLocationShroud,
  getLocationSymbol,
  getMoveTargets,
} from "@/engine/queries";
import { ArtDecoDivider, ClueChit, LocationSymbolBadge, SkullTokenSvg } from "./ArkhamSymbols";
import { CardHoverZoomPortal, CardThumbnail, getCardImageUrl } from "./CardVisual";

interface CardRect {
  x: number;
  y: number;
  w: number;
  h: number;
  cx: number;
  cy: number;
}

function rayExitRect(
  rect: CardRect,
  dx: number,
  dy: number,
  pad = 0
): { x: number; y: number } {
  const hw = rect.w / 2 + pad;
  const hh = rect.h / 2 + pad;
  const tx = Math.abs(dx) > 1e-4 ? hw / Math.abs(dx) : Infinity;
  const ty = Math.abs(dy) > 1e-4 ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(tx, ty);
  return { x: rect.cx + dx * t, y: rect.cy + dy * t };
}

export function LocationMap({
  state,
  expandedMap = true,
  dispatch,
  onInspect,
}: {
  state: GameState;
  expandedMap?: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard, opts?: { defaultBack?: boolean }) => void;
}) {
  const [hoveredLoc, setHoveredLoc] = useState<{
    card: ArkhamCard;
    useBack: boolean;
    rect: DOMRect;
    naturalSize: { w: number; h: number } | null;
  } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [layout, setLayout] = useState<{
    w: number;
    h: number;
    rects: Record<string, CardRect>;
  }>({ w: 0, h: 0, rects: {} });

  useEffect(() => {
    if (!hoveredLoc) return;
    const clear = () => setHoveredLoc(null);
    window.addEventListener("scroll", clear, true);
    return () => window.removeEventListener("scroll", clear, true);
  }, [hoveredLoc]);
  const activeInv = getInvestigator(state, state.activeInvestigatorId);
  const canAct =
    state.phase === "investigation" &&
    !state.pendingPrompt &&
    !activeInv.eliminated &&
    !activeInv.turnEnded &&
    activeInv.actionsRemaining > 0;
  const moveTargetIds = new Set(canAct ? getMoveTargets(state, activeInv.locationId, activeInv).map((l) => l.id) : []);

  const maxCol = Math.max(0, ...state.locations.map((l) => l.gridCol));
  const cols = Math.max(3, maxCol + 1);
  const minColW = expandedMap ? (cols >= 4 ? 190 : 205) : cols >= 4 ? 164 : 190;
  const maxColW = expandedMap ? (cols >= 4 ? 248 : 264) : cols >= 4 ? 186 : 236;
  const gapPx = 20;
  const maxGridW = cols * maxColW + (cols - 1) * gapPx + 20;

  const layoutSig = `${expandedMap ? 1 : 0}|${state.locations
    .map((l) => `${l.id}:${l.gridRow},${l.gridCol}:${l.revealed ? 1 : 0}:${l.attachments.length}:${l.underneathCard ? 1 : 0}:${l.locked ? 1 : 0}`)
    .join(";")}|${state.enemies.map((e) => `${e.uid}@${e.locationId}:${e.engagedWith ?? ""}:${e.clues ?? 0}`).join(";")}|${state.investigators
    .map((i) => `${i.id}@${i.locationId}`)
    .join(";")}`;

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return;

    const measure = () => {
      const w = grid.offsetWidth;
      const h = grid.offsetHeight;
      const nextRects: Record<string, CardRect> = {};
      cardRefs.current.forEach((el, id) => {
        nextRects[id] = {
          x: el.offsetLeft,
          y: el.offsetTop,
          w: el.offsetWidth,
          h: el.offsetHeight,
          cx: el.offsetLeft + el.offsetWidth / 2,
          cy: el.offsetTop + el.offsetHeight / 2,
        };
      });
      setLayout((prev) => {
        if (prev.w === w && prev.h === h) {
          const prevKeys = Object.keys(prev.rects);
          const nextKeys = Object.keys(nextRects);
          if (prevKeys.length === nextKeys.length) {
            let same = true;
            for (const k of nextKeys) {
              const a = prev.rects[k];
              const b = nextRects[k];
              if (
                !a ||
                Math.abs(a.x - b.x) > 0.5 ||
                Math.abs(a.y - b.y) > 0.5 ||
                Math.abs(a.w - b.w) > 0.5 ||
                Math.abs(a.h - b.h) > 0.5
              ) {
                same = false;
                break;
              }
            }
            if (same) return prev;
          }
        }
        return { w, h, rects: nextRects };
      });
    };

    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    cardRefs.current.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  }, [layoutSig]);

  const outgoingById = new Map<string, Set<string>>();
  for (const loc of state.locations) {
    outgoingById.set(loc.id, new Set(getLocationConnections(state, loc)));
  }

  const edges: Array<{
    a: LocationInstance;
    b: LocationInstance;
    key: string;
    aToB: boolean;
    bToA: boolean;
  }> = [];
  for (let i = 0; i < state.locations.length; i++) {
    const a = state.locations[i];
    const aOut = outgoingById.get(a.id);
    for (let j = i + 1; j < state.locations.length; j++) {
      const b = state.locations[j];
      const bOut = outgoingById.get(b.id);
      const aToB = Boolean(aOut?.has(b.id));
      const bToA = Boolean(bOut?.has(a.id));
      if (aToB || bToA) {
        const key = [a.id, b.id].sort().join("-");
        edges.push({ a, b, key, aToB, bToA });
      }
    }
  }
  const hasOneWayEdge = edges.some((e) => e.aToB !== e.bToA);
  const showSymbolBar = state.scenario.id !== "essex_county_express";

  return (
    <div className="relative overflow-x-auto">
      <div className="relative">
        <ArtDecoDivider label={`The Mythos · ${state.scenario.name}`} />
        {hasOneWayEdge && (
          <div
            data-testid="oneway-legend"
            className="pointer-events-none flex justify-end px-3"
          >
            <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/45 bg-[#071924]/90 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-sky-200 shadow">
              <span aria-hidden="true">→</span> One-way path
            </span>
          </div>
        )}
      </div>

      <div
        ref={gridRef}
        className="relative mx-auto mt-2 grid items-start gap-5 px-2.5 py-3"
        style={{
          gridTemplateColumns: `repeat(${cols}, minmax(${minColW}px, ${maxColW}px))`,
          maxWidth: maxGridW,
        }}
      >
        {/* SVG Brass Two-Way & Sky-Blue One-Way Connection Lines */}
        {layout.w > 0 && layout.h > 0 && (
          <svg
            width={layout.w}
            height={layout.h}
            className="pointer-events-none absolute inset-0 z-0"
            aria-hidden="true"
          >
            {edges.map(({ a, b, key, aToB, bToA }) => {
              const rA = layout.rects[a.id];
              const rB = layout.rects[b.id];
              if (!rA || !rB) return null;

              if (aToB && bToA) {
                const highlighted =
                  (a.id === activeInv.locationId && moveTargetIds.has(b.id)) ||
                  (b.id === activeInv.locationId && moveTargetIds.has(a.id));
                return (
                  <line
                    key={key}
                    data-testid={`edge-twoway-${key}`}
                    x1={rA.cx}
                    y1={rA.cy}
                    x2={rB.cx}
                    y2={rB.cy}
                    stroke={highlighted ? "#e4be6a" : "rgba(201, 162, 75, 0.34)"}
                    strokeWidth={highlighted ? 3.5 : 2}
                    strokeDasharray={highlighted ? undefined : "6 5"}
                  />
                );
              }

              // Directed one-way edge: from -> to with arrowhead outside target edge
              const from = aToB ? a : b;
              const to = aToB ? b : a;
              const rFrom = aToB ? rA : rB;
              const rTo = aToB ? rB : rA;
              const rawDx = rTo.cx - rFrom.cx;
              const rawDy = rTo.cy - rFrom.cy;
              const dist = Math.hypot(rawDx, rawDy) || 1;
              const ux = rawDx / dist;
              const uy = rawDy / dist;
              const px = -uy;
              const py = ux;
              const start = rayExitRect(rFrom, ux, uy, 2);
              const tip = rayExitRect(rTo, -ux, -uy, 3);
              const segLen = Math.hypot(tip.x - start.x, tip.y - start.y);
              const highlighted =
                from.id === activeInv.locationId && moveTargetIds.has(to.id);
              const stroke = highlighted ? "#38bdf8" : "rgba(125, 211, 252, 0.72)";
              const headLen = Math.min(10, Math.max(6, segLen * 0.38));
              const headHalf = headLen * 0.56;
              const lineEndX = tip.x - ux * (headLen * 0.7);
              const lineEndY = tip.y - uy * (headLen * 0.7);
              const arrowPts = `${tip.x},${tip.y} ${tip.x - ux * headLen + px * headHalf},${tip.y - uy * headLen + py * headHalf} ${tip.x - ux * headLen - px * headHalf},${tip.y - uy * headLen - py * headHalf}`;
              const midX = (start.x + lineEndX) / 2;
              const midY = (start.y + lineEndY) / 2;
              const chevPts = `${midX - ux * 4 + px * 5},${midY - uy * 4 + py * 5} ${midX + ux * 4},${midY + uy * 4} ${midX - ux * 4 - px * 5},${midY - uy * 4 - py * 5}`;

              return (
                <g key={key} data-testid={`edge-oneway-${from.id}-${to.id}`}>
                  <line
                    x1={start.x}
                    y1={start.y}
                    x2={lineEndX}
                    y2={lineEndY}
                    stroke={stroke}
                    strokeWidth={highlighted ? 3.5 : 2.25}
                    strokeDasharray={highlighted ? undefined : "6 4"}
                  />
                  {segLen > 55 && (
                    <polyline
                      points={chevPts}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={highlighted ? 2.4 : 1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                  <polygon points={arrowPts} fill={stroke} />
                </g>
              );
            })}
          </svg>
        )}

        {/* Location Cards */}
        {state.locations.map((loc) => {
          const isHere = activeInv.locationId === loc.id;
          const isReachable = moveTargetIds.has(loc.id);
          const sym = getLocationSymbol(state, loc);
          const connectedMap = new Map<
            string,
            {
              symbol: ReturnType<typeof getLocationSymbol>;
              names: string[];
              count: number;
              oneWay: boolean;
            }
          >();
          for (const targetId of outgoingById.get(loc.id) ?? []) {
            const target = state.locations.find((l) => l.id === targetId);
            if (!target) continue;
            const targetSym = getLocationSymbol(state, target);
            const oneWay = !outgoingById.get(target.id)?.has(loc.id);
            const targetName =
              target.revealed
                ? target.card.name
                : state.scenario.id === "tentacles"
                ? "Arkham Woods"
                : target.card.name;
            const groupKey = `${targetSym}|${oneWay ? 1 : 0}`;
            const existing = connectedMap.get(groupKey);
            if (existing) {
              existing.names.push(targetName);
              existing.count += 1;
            } else {
              connectedMap.set(groupKey, {
                symbol: targetSym,
                names: [targetName],
                count: 1,
                oneWay,
              });
            }
          }
          const connectedSymbols = Array.from(connectedMap.values());
          const showOwnBadge = showSymbolBar && (sym !== "none" || !loc.revealed);
          const shroud = getLocationShroud(loc);
          const invsHere = state.investigators.filter((i) => !i.eliminated && i.locationId === loc.id);
          const unengagedHere = state.enemies.filter((e) => e.locationId === loc.id && !e.engagedWith);
          const hasLockedDoor = loc.attachments.some((a) => a.card.canonicalCode === "01174");
          const hasFog = loc.attachments.some((a) => a.card.canonicalCode === "01168");
          const hasBarricade = loc.attachments.some((a) => a.card.canonicalCode === "01038");
          const locCards = getLocationDisplayCards(state, loc);
          const specialAction = getLocationSpecialActionLabel(state, loc, activeInv);
          const fastAction = getLocationFastActionLabel(state, loc, activeInv);
          const artUrl = getCardImageUrl(loc.card, !loc.revealed && Boolean(loc.card.backimagesrc));

          return (
            <div
              key={loc.id}
              ref={(el) => {
                if (el) cardRefs.current.set(loc.id, el);
                else cardRefs.current.delete(loc.id);
              }}
              data-testid={`location-${loc.id}`}
              style={{ gridColumn: loc.gridCol + 1, gridRow: loc.gridRow + 1 }}
              className={`group relative z-10 flex min-h-[196px] w-full flex-col overflow-hidden rounded-xl border bg-[#0d1210] shadow-xl shadow-black/75 transition ${
                isHere
                  ? "border-[#e4be6a] ring-2 ring-[#e4be6a]/50"
                  : isReachable
                  ? "border-emerald-400/70 hover:border-[#e4be6a]"
                  : "border-[#c9a24b]/35"
              }`}
            >
              {/* Prominent Full-Bleed Artwork Window */}
              <button
                type="button"
                onClick={() => {
                  setHoveredLoc(null);
                  onInspect(loc.card, { defaultBack: !loc.revealed });
                }}
                onMouseEnter={(e) => {
                  if (typeof window !== "undefined" && window.matchMedia && !window.matchMedia("(hover: hover)").matches) return;
                  const img = e.currentTarget.querySelector("img");
                  const naturalSize =
                    img && img.naturalWidth > 0 && img.naturalHeight > 0
                      ? { w: img.naturalWidth, h: img.naturalHeight }
                      : null;
                  setHoveredLoc({
                    card: loc.card,
                    useBack: !loc.revealed && Boolean(loc.card.backimagesrc),
                    rect: e.currentTarget.getBoundingClientRect(),
                    naturalSize,
                  });
                }}
                onMouseLeave={() => setHoveredLoc(null)}
                title={`Inspect ${loc.card.name}`}
                className="relative block h-[92px] w-full shrink-0 overflow-hidden bg-[#161b18] text-left focus:outline-none sm:h-[98px]"
              >
                {artUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={artUrl}
                    alt={loc.card.name}
                    referrerPolicy="no-referrer"
                    decoding="async"
                    className="h-full w-full scale-[1.12] object-cover object-[center_26%] transition-transform duration-300 group-hover:scale-[1.18]"
                  />
                ) : (
                  <div className="h-full w-full bg-gradient-to-br from-[#1d2b24] to-[#0c110e]" />
                )}
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0d1210] via-transparent to-black/45" />

                {/* Top Corners: Own Symbol + Connecting Symbols (left) & Status Badges (right) */}
                <div className="absolute inset-x-1.5 top-1.5 z-10 flex items-start justify-between gap-1.5">
                  <div
                    data-testid={`location-symbols-${loc.id}`}
                    className="flex min-w-0 flex-wrap items-center gap-1"
                  >
                    {showOwnBadge && (
                      <LocationSymbolBadge
                        symbol={sym}
                        size="md"
                        testId={`location-own-symbol-${loc.id}`}
                        className="ring-1 ring-white/30 shadow-md shadow-black/70"
                        title={`Location symbol: ${sym === "none" ? "unrevealed (blank)" : sym}`}
                      />
                    )}
                    {showSymbolBar && connectedSymbols.length > 0 && (
                      <div
                        data-testid={`location-connections-${loc.id}`}
                        className="flex min-w-0 flex-wrap items-center gap-0.5 rounded-full border border-[#c9a24b]/40 bg-black/75 px-1 py-0.5 shadow-md shadow-black/70 backdrop-blur-[2px]"
                        title={`Connects to: ${connectedSymbols
                          .map((entry) =>
                            entry.oneWay
                              ? `${entry.names.join(", ")} (one-way)`
                              : entry.names.join(", ")
                          )
                          .join(", ")}`}
                      >
                        <span
                          aria-hidden="true"
                          className="mr-0.5 select-none font-mono text-[8px] font-bold leading-none text-[#d9b66b]"
                        >
                          →
                        </span>
                        {connectedSymbols.map((entry) => (
                          <span
                            key={`${entry.symbol}-${entry.oneWay ? "1w" : "2w"}`}
                            data-testid={`location-conn-${loc.id}-${entry.symbol}`}
                            data-oneway={entry.oneWay ? "true" : "false"}
                            className="relative inline-flex items-center"
                          >
                            <LocationSymbolBadge
                              symbol={entry.symbol}
                              size="sm"
                              className={entry.oneWay ? "ring-1 ring-sky-400/95" : ""}
                              title={
                                entry.oneWay
                                  ? `One-way connection to: ${entry.names.join(", ")} (${entry.symbol === "none" ? "unrevealed" : entry.symbol})`
                                  : `Connects to: ${entry.names.join(", ")} (${entry.symbol === "none" ? "unrevealed" : entry.symbol})`
                              }
                            />
                            {entry.count > 1 && (
                              <span
                                data-testid={`location-conn-count-${loc.id}-${entry.symbol}`}
                                className="ml-0.5 font-mono text-[8px] font-bold leading-none text-[#f3e3be]"
                              >
                                ×{entry.count}
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Top-right Status Badges */}
                  <div
                    data-testid={`location-badges-${loc.id}`}
                    className="flex shrink-0 flex-wrap items-center justify-end gap-1"
                  >
                    {loc.revealed && loc.card.victory ? (
                      <span className="rounded-sm border border-[#e4be6a]/70 bg-[#4f3911]/95 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#ffefc8] shadow">
                        V{loc.card.victory}
                      </span>
                    ) : null}
                    {hasLockedDoor && (
                      <span title="Locked Door" className="rounded-sm bg-black/75 p-0.5">
                        <Lock className="h-3.5 w-3.5 text-rose-400" />
                      </span>
                    )}
                    {loc.locked && !hasLockedDoor && (
                      <span title="Locked Location" className="rounded-sm border border-rose-400/50 bg-black/80 px-1 py-0.5 font-display text-[8px] uppercase text-rose-200">
                        Locked
                      </span>
                    )}
                    {loc.underneathCard && (
                      <span title="Face-down card underneath" className="rounded-sm border border-amber-400/60 bg-amber-950/90 px-1 py-0.5 font-display text-[8px] uppercase text-amber-200">
                        Hidden Card
                      </span>
                    )}
                    {hasBarricade && (
                      <span className="rounded-sm border border-sky-400/60 bg-sky-950/90 px-1 font-display text-[8px] uppercase text-sky-200">
                        Barricade
                      </span>
                    )}
                    {!loc.revealed && (
                      <span className="rounded-sm border border-white/25 bg-black/80 px-1.5 py-0.5 font-display text-[8px] uppercase tracking-wider text-[#efe2c4]">
                        Unrev
                      </span>
                    )}
                  </div>
                </div>

                {/* Bottom Shroud & Clue Badges (revealed locations only) */}
                {loc.revealed && (
                  <div className="absolute inset-x-1.5 bottom-1.5 z-10 flex items-center justify-between gap-1">
                    <span
                      className="rounded-full border border-[#c9a24b]/60 bg-black/85 px-2 py-0.5 font-mono text-[10px] font-bold text-[#f4ead2] shadow"
                      title="Shroud"
                    >
                      S {shroud}{hasFog ? " (+2)" : ""}
                    </span>
                    <ClueChit value={loc.clues} size="sm" />
                  </div>
                )}
              </button>

              {/* Clean Dark Info & Actions Strip */}
              <div className="flex flex-1 flex-col justify-between gap-1.5 bg-[#0d1210] px-2.5 py-2">
                <div>
                  <button
                    type="button"
                    onClick={() => onInspect(loc.card, { defaultBack: !loc.revealed })}
                    className="block max-w-full truncate text-left font-arkham text-xs font-semibold text-[#f6e7c4] hover:text-[#e4be6a]"
                  >
                    {loc.revealed ? loc.card.name : state.scenario.id === "tentacles" ? "Arkham Woods" : loc.card.name}
                  </button>
                  {loc.revealed && loc.card.subname && (
                    <div className="truncate font-story text-[10px] italic text-[#cbb995]">
                      {loc.card.subname}
                    </div>
                  )}
                </div>

                {/* Investigator Meeples & Unengaged Enemies */}
                {(invsHere.length > 0 || unengagedHere.length > 0) && (
                  <div className="space-y-1">
                    {invsHere.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {invsHere.map((i) => (
                          <span
                            key={i.id}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider shadow ${
                              i.id === state.activeInvestigatorId
                                ? "bg-gradient-to-b from-[#e4be6a] to-[#b28430] text-[#140e07]"
                                : "border border-[#c9a24b]/45 bg-black/70 text-[#ede4d1]"
                            }`}
                          >
                            ● {i.name.split(" ")[0]}
                          </span>
                        ))}
                      </div>
                    )}

                    {unengagedHere.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {unengagedHere.map((e) => (
                          <button
                            key={e.uid}
                            onClick={() => onInspect(e.card)}
                            className="inline-flex items-center gap-1 rounded-sm border border-rose-400/60 bg-[#5c121b]/90 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-100 hover:bg-[#7c1520]"
                          >
                            <SkullTokenSvg className="h-2.5 w-2.5" />
                            <span className="truncate max-w-[90px]">{e.card.name}</span>
                            <span>({e.damage}/{getEnemyMaxHealth(state, e)})</span>
                            {(e.clues ?? 0) > 0 && <span className="text-emerald-300">⚲{e.clues}</span>}
                            {e.doom > 0 && <span className="text-rose-200">☠{e.doom}</span>}
                            {e.exhausted && <span className="text-[#cbb995]">[Exh]</span>}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Story Assets & Attached Cards Here */}
                {locCards.length > 0 && (
                  <div className="space-y-1" data-testid={`location-cards-${loc.id}`}>
                    {locCards.map((att) => {
                      const code = att.card.canonicalCode || att.card.code;
                      const isStory = ["01117", "02040", "02060", "02061", "02079", "02080", "02138", "02139", "02179", "02217", "02218"].includes(code);
                      const isBarricade = code === "01038";
                      const roleLabel = isStory
                        ? code === "02179"
                          ? "Story Ally · Rescue"
                          : ["01117", "02060", "02079", "02080"].includes(code)
                          ? "Story Ally · Parley"
                          : "Story Asset"
                        : code === "01174"
                        ? "Locked · Action"
                        : code === "01168"
                        ? "+2 Shroud"
                        : code === "02011"
                        ? "Searching · 2 Act"
                        : code === "02102"
                        ? "Arcane Barrier"
                        : code === "02142"
                        ? "Shadow-spawned"
                        : code === "02215"
                        ? "Key"
                        : isBarricade
                        ? "Blocks Non-Elite"
                        : att.card.type_name;
                      const toneCls = isStory
                        ? "border-emerald-400/55 bg-[#0e261c]/90 text-emerald-100 hover:border-[#e4be6a]"
                        : isBarricade
                        ? "border-sky-400/55 bg-[#0b2338]/90 text-sky-100 hover:border-sky-300"
                        : "border-rose-400/55 bg-[#351117]/90 text-rose-100 hover:border-rose-300";
                      return (
                        <button
                          key={att.uid}
                          type="button"
                          data-testid={`location-card-${code}`}
                          onClick={() => onInspect(att.card)}
                          title={`Inspect ${att.card.name}`}
                          className={`flex w-full items-center gap-1.5 rounded-md border p-1 text-left transition ${toneCls}`}
                        >
                          <CardThumbnail card={att.card} className="w-7 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-arkham text-[10px] font-semibold leading-tight text-[#faf0d7]">
                              {att.card.name}
                            </div>
                            <div className="truncate font-mono text-[8px] opacity-85">
                              {roleLabel}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-1">
                  {isReachable && (
                    <button
                      onClick={() => dispatch({ type: "ACTION_MOVE", investigatorId: activeInv.id, targetLocationId: loc.id })}
                      className="inline-flex items-center gap-1 rounded-md border border-emerald-300/60 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-[#e6fff4] hover:brightness-110"
                    >
                      <Footprints className="h-2.5 w-2.5" /> Move
                    </button>
                  )}
                  {isHere && canAct && loc.revealed && !hasLockedDoor && loc.clues > 0 && (
                    <button
                      onClick={() => dispatch({ type: "ACTION_INVESTIGATE", investigatorId: activeInv.id })}
                      className="inline-flex items-center gap-1 rounded-md border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#b28430] px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-[#140e07] hover:brightness-110"
                    >
                      <Search className="h-2.5 w-2.5" /> Investigate
                    </button>
                  )}
                  {isHere && canAct && specialAction && (
                    <button
                      onClick={() => dispatch({ type: "ACTION_ACTIVATE_LOCATION", investigatorId: activeInv.id, locationId: loc.id })}
                      className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/50 bg-[#231b11] px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#e6c26e]"
                    >
                      <Hand className="h-2.5 w-2.5" /> {specialAction}
                    </button>
                  )}
                  {isHere && !state.pendingPrompt && !activeInv.eliminated && fastAction && (
                    <button
                      onClick={() => dispatch({ type: "FAST_ACTIVATE_LOCATION", investigatorId: activeInv.id, locationId: loc.id })}
                      className="inline-flex items-center gap-1 rounded-md border border-cyan-400/60 bg-[#0d2d35] px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-cyan-100 hover:border-cyan-300"
                    >
                      ⚡ {fastAction}
                    </button>
                  )}
                  {isHere && canAct && canResignAt(state, loc, activeInv) && (
                    <button
                      onClick={() => dispatch({ type: "ACTION_RESIGN", investigatorId: activeInv.id })}
                      className="inline-flex items-center gap-1 rounded-md border border-amber-400/50 bg-[#4a3210]/85 px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-amber-100 hover:bg-[#664516]"
                    >
                      <AlertTriangle className="h-2.5 w-2.5" /> Resign
                    </button>
                  )}
                  {!isHere && !isReachable && (
                    <button
                      onClick={() => onInspect(loc.card, { defaultBack: !loc.revealed })}
                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-display text-[9px] uppercase tracking-wider text-[#bcae92] hover:bg-white/10"
                    >
                      <Eye className="h-2.5 w-2.5" /> Inspect
                    </button>
                  )}
                  {isHere && canAct && unengagedHere.map((e) => (
                    <span key={`u_${e.uid}`} className="inline-flex gap-1">
                      <button
                        onClick={() => dispatch({ type: "ACTION_FIGHT", investigatorId: activeInv.id, enemyUid: e.uid })}
                        className="rounded-md border border-rose-400/60 bg-gradient-to-b from-[#7f1d27] to-[#440c12] px-1.5 py-0.5 font-display text-[9px] font-bold uppercase text-rose-100 hover:brightness-110"
                      >
                        Fight {e.card.name.split(" ")[0]} ({getEnemyFight(state, e)})
                      </button>
                      {!(e.card.text || "").toLowerCase().includes("massive") && (
                        <button
                          onClick={() => dispatch({ type: "ACTION_ENGAGE", investigatorId: activeInv.id, enemyUid: e.uid })}
                          className="rounded-md border border-[#d6ae55]/60 bg-gradient-to-b from-[#664b19] to-[#3a280b] px-1.5 py-0.5 font-display text-[9px] font-bold uppercase text-[#fff1cf]"
                        >
                          Engage
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {hoveredLoc && (
        <CardHoverZoomPortal
          card={hoveredLoc.card}
          useBack={hoveredLoc.useBack}
          landscape={false}
          naturalSize={hoveredLoc.naturalSize}
          rect={hoveredLoc.rect}
        />
      )}
    </div>
  );
}

function getLocationSpecialActionLabel(
  state: GameState,
  loc: LocationInstance,
  inv: GameState["investigators"][number]
): string | null {
  if (!loc.revealed) return null;
  if (loc.attachments.some((a) => a.card.canonicalCode === "01174")) return "Break Door";
  if (loc.id === "01115" && !state.investigators.some((i) => i.assets.some((a) => a.card.canonicalCode === "01117"))) {
    return "Parley Lita";
  }
  if (loc.id === "01124" && !inv.yourHouseUsedThisTurn) return "+Card/+Res";
  if (loc.id === "01126" && !loc.usedThisGame) return "Draw 3";
  if (loc.id === "01127" && !loc.usedThisGame) return "Find Ally";
  if (loc.id === "01128" && !loc.usedThisGame) return "Heal 3 Dmg";
  if (loc.id === "01129") return "Tome/Spell";
  if (loc.id === "01130" && !loc.usedThisGame) return "+3 Res";
  if (loc.id === "01131" && !loc.usedThisGame) return "Heal 3 Hor";
  if (loc.id === "01134" && !state.scenario.northsideUsedThisGame && inv.resources >= 5) return "Buy 2 Clues";
  if (loc.id === "01155" && !inv.quietGladeUsedThisTurn) return "Heal 1";
  if (loc.id === "01156" && state.scenario.actDeck[state.scenario.actIndex]?.canonicalCode === "01148" && inv.clues >= 1) {
    return "Disrupt Ritual";
  }
  // Searching for Izzie (02011)
  if (loc.attachments.some((a) => a.card.canonicalCode === "02011") && inv.actionsRemaining >= 2) {
    return "Find Izzie";
  }
  // Dunwich story allies attached to locations
  const storyAtLoc = loc.attachments.find((a) => ["02060", "02079", "02080", "02179"].includes(a.card.canonicalCode));
  if (storyAtLoc) {
    const sCode = storyAtLoc.card.canonicalCode;
    if (sCode === "02179") return "Rescue Passenger";
    if (sCode === "02060") return "Parley Jazz";
    if (sCode === "02079") return "Parley Peter";
    return "Parley Morgan";
  }
  const groupClues = state.investigators.filter((i) => !i.eliminated && i.locationId === loc.id).reduce((s, i) => s + i.clues, 0);
  if (loc.id === "02051" && inv.actionsRemaining >= 2) return "Heal 1D/1H";
  if (loc.id === "02052" && groupClues >= 3 * state.investigators.length) return "Rescue Rice";
  if (loc.id === "02054" && groupClues >= 2 * state.investigators.length) return "Finish (R1)";
  if (loc.id === "02071" && !loc.usedThisGame && inv.hand.some((c) => (c.card.traits || "").toLowerCase().includes("ally"))) return "Disc Ally→2C";
  if (loc.id === "02072" && !loc.usedThisGame && inv.resources >= 2) return "Drink (2R)";
  if (loc.id === "02073" && !loc.usedThisGame && inv.resources >= 2) return "Gamble (2R)";
  if (loc.id === "02126" && state.scenario.actIndex === 0) return "Break Door";
  if (loc.id === "02127" && (state.scenario.exhibitDeck?.length ?? 0) > 0 && groupClues >= state.investigators.length) return "Open Exhibit";
  if (loc.id === "02172" && !state.campaignLog.flags.stoleLuggage) return "Steal (+3R)";
  if (loc.id === "02174" && inv.resources >= 3 && loc.clues > 0) return "Buy Clue (3R)";
  if (loc.id === "02207" && inv.resources >= 1) return "Find Item";
  if (loc.id === "02209" && inv.hand.length > 0) return "Disc→+2R";
  if (loc.id === "02282" && (state.scenario.divergingPathsSetAside?.length ?? 0) > 0) return "New Path";
  if (loc.id === "02283" && (state.scenario.alteredPathsSetAside?.length ?? 0) > 0) return "Altered Path";
  if (loc.id === "02287" && loc.doom > 0) return "Remove Doom";
  return null;
}

function getLocationFastActionLabel(
  state: GameState,
  loc: LocationInstance,
  inv: GameState["investigators"][number]
): string | null {
  if (loc.underneathCard && loc.clues === 0 && !loc.usedThisGame) return "Draw Hidden";
  const hasKey = inv.assets.some((a) => a.card.canonicalCode === "02215");
  const hc = state.locations.find((l) => l.id === "02214");
  if (hasKey && hc && (loc.dynamicConnections?.includes("02214") || hc.dynamicConnections?.includes(loc.id))) {
    return "Unlock Chamber";
  }
  const hasBrood = state.enemies.some((e) => e.card.canonicalCode === "02255" && (loc.id === "02242" || e.locationId === loc.id));
  if (hasBrood && inv.clues >= 1 && !loc.usedThisGame && ["02242", "02244", "02246", "02247", "02248", "02250", "02252", "02253"].includes(loc.id)) {
    return "Lure Brood";
  }
  return null;
}

function canResignAt(
  state: GameState,
  loc: LocationInstance,
  inv: GameState["investigators"][number]
): boolean {
  if (state.scenario.id === "torch") return loc.id === "01115" && loc.revealed;
  if (state.scenario.id === "arkham") return true;
  if (state.scenario.id === "tentacles") return loc.id === "01149";
  if (["02048", "02070", "02077", "02126", "02201", "02242", "02243", "02282"].includes(loc.id)) return true;
  if (loc.id === "02322" && inv.clues >= 2) return true;
  return false;
}
