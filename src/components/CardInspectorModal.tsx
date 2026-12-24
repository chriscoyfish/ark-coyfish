"use client";

import { useEffect, useState } from "react";
import { X, RotateCw, ExternalLink, Undo2 } from "lucide-react";
import { ArkhamCard } from "@/engine/types";
import { getCardImageUrl } from "./CardVisual";
import { ArtDecoCorner, FACTION_THEME, formatArkhamText } from "./ArkhamSymbols";

export function CardInspectorModal({
  card,
  defaultBack = false,
  canUndo,
  onUndo,
  onClose,
}: {
  card: ArkhamCard | null;
  defaultBack?: boolean;
  canUndo?: boolean;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const [showBack, setShowBack] = useState(Boolean(defaultBack));

  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, onClose]);

  if (!card) return null;

  const isLocationBack = card.type_code === "location" && showBack;
  const hasBack = Boolean(card.back_text || card.backimagesrc);
  const theme = FACTION_THEME[card.faction_code] || FACTION_THEME.neutral;
  const isLandscape =
    card.type_code === "investigator" ||
    card.type_code === "agenda" ||
    card.type_code === "act" ||
    card.type_code === "scenario";
  const imgSrc = getCardImageUrl(card, showBack);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
      data-testid="card-inspector-modal"
      onClick={onClose}
    >
      <div
        className="arkham-panel turn-stage-enter relative flex max-h-[90vh] w-full max-w-2xl flex-col gap-5 overflow-y-auto rounded-xl p-6 sm:flex-row"
        style={{ borderColor: theme.border }}
        onClick={(e) => e.stopPropagation()}
      >
        <ArtDecoCorner position="tl" />
        <ArtDecoCorner position="tr" />
        <ArtDecoCorner position="bl" />
        <ArtDecoCorner position="br" />

        <div className="absolute right-3.5 top-3.5 z-10 flex items-center gap-1.5">
          {onUndo && (
            <button
              type="button"
              data-testid="dialog-undo-btn"
              disabled={!canUndo}
              onClick={() => {
                onUndo();
                onClose();
              }}
              title="Undo last action"
              className="inline-flex items-center gap-1 rounded-full border border-[#c9a24b]/45 bg-black/70 px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#e8c675] hover:text-white disabled:opacity-40"
            >
              <Undo2 className="h-3 w-3" /> Undo
            </button>
          )}
          <button
            onClick={onClose}
            className="rounded-full border border-[#c9a24b]/40 bg-black/70 p-1.5 text-[#e8d4a2] hover:border-[#e8c675] hover:text-white"
            aria-label="Close card inspector"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className={`flex shrink-0 flex-col items-center gap-2 ${isLandscape ? "w-full sm:w-72" : "mx-auto w-56 sm:w-64"}`}>
          {imgSrc ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imgSrc}
              alt={card.name}
              data-testid="card-inspector-img"
              referrerPolicy="no-referrer"
              className="w-full rounded-lg border border-[#c9a24b]/45 shadow-2xl"
            />
          ) : (
            <div
              className="flex aspect-[300/418] w-full flex-col items-center justify-center rounded-lg border border-[#c9a24b]/45 p-4 text-center"
              style={{ background: `linear-gradient(160deg, ${theme.badgeBg}, #0e0b09)` }}
            >
              <span className="font-arkham text-lg text-[#f4e7c8]">{card.name}</span>
            </div>
          )}
          {hasBack && (
            <button
              onClick={() => setShowBack((b) => !b)}
              data-testid="card-inspector-flip-btn"
              className="flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/40 bg-[#181410] px-3 py-1 font-display text-[11px] font-bold uppercase tracking-wider text-[#e6c882] hover:border-[#e6c26e]"
            >
              <RotateCw className="h-3.5 w-3.5" />
              {card.type_code === "location"
                ? showBack
                  ? "Peek Revealed Front"
                  : "View Unrevealed Back"
                : showBack
                ? "View Front"
                : "View Back"}
            </button>
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-4 pr-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-arkham text-2xl text-[#f4e7c8]">
                {showBack && card.back_name ? card.back_name : card.name}
                {card.is_unique && <span className="ml-1.5 text-[#d9af52]">✷</span>}
              </h3>
              {card.xp ? (
                <span className="rounded border border-[#c9a24b]/60 bg-[#c9a24b]/15 px-2 py-0.5 font-mono text-xs text-[#f0d084]">
                  {card.xp} XP
                </span>
              ) : null}
            </div>
            {!isLocationBack && card.subname && <p className="mt-0.5 text-base italic text-[#cbb894]">{card.subname}</p>}

            <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
              <span
                className="rounded border px-2 py-0.5 font-display text-[11px] uppercase tracking-wider"
                style={{ background: theme.badgeBg, borderColor: theme.border, color: theme.text }}
              >
                {theme.name}
              </span>
              <span className="rounded border border-white/15 bg-black/45 px-2 py-0.5 font-display text-[11px] uppercase tracking-wider text-[#dcd0b8]">
                {card.type_name}
              </span>
              {(card.type_code === "agenda" || card.type_code === "act") && card.stage != null && (
                <span
                  data-testid="card-inspector-stage-badge"
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] font-bold ${
                    card.type_code === "agenda"
                      ? "border-rose-400/50 bg-[#3a1118]/85 text-rose-200"
                      : "border-emerald-400/50 bg-[#0d2d22]/85 text-emerald-200"
                  }`}
                >
                  {card.type_code === "agenda" ? "Agenda" : "Act"} {card.stage}
                  {showBack ? "b" : "a"}
                </span>
              )}
              {card.cost !== null && card.cost !== undefined && (
                <span className="rounded border border-[#c9a24b]/40 bg-[#c9a24b]/15 px-2 py-0.5 font-mono text-[#f0d084]">
                  Cost {card.cost}
                </span>
              )}
              {card.slot && (
                <span className="rounded border border-white/15 bg-black/45 px-2 py-0.5 text-[#c8bda6]">
                  {card.slot}
                </span>
              )}
            </div>

            {card.traits && (
              <p className="mt-3 font-display text-xs font-bold tracking-wider text-[#d9b66b]">
                {card.traits}
              </p>
            )}

            <div className="mt-2 flex flex-wrap gap-1.5 font-mono text-[11px]">
              {card.health !== null && card.health !== undefined && (
                <span className="rounded border border-rose-400/50 bg-[#440c12]/80 px-2 py-0.5 text-rose-100">
                  HP {card.health}{card.health_per_investigator ? "×inv" : ""}
                </span>
              )}
              {card.sanity !== null && card.sanity !== undefined && (
                <span className="rounded border border-sky-400/50 bg-[#0d253f]/80 px-2 py-0.5 text-sky-100">
                  San {card.sanity}
                </span>
              )}
              {!isLocationBack && card.shroud !== null && card.shroud !== undefined && (
                <span className="rounded border border-[#c9a24b]/40 bg-black/50 px-2 py-0.5 text-[#e9dfc9]">
                  Shroud {card.shroud}
                </span>
              )}
              {!isLocationBack && card.clues !== null && card.clues !== undefined && (
                <span className="rounded border border-emerald-400/50 bg-[#0a3022]/80 px-2 py-0.5 text-emerald-100">
                  Clues {card.clues}{card.clues_fixed ? "" : "×inv"}
                </span>
              )}
              {card.doom !== null && card.doom !== undefined && (
                <span className="rounded border border-rose-400/50 bg-[#440c12]/80 px-2 py-0.5 text-rose-100">
                  Doom {card.doom}
                </span>
              )}
              {card.enemy_fight !== null && card.enemy_fight !== undefined && (
                <span className="rounded border border-amber-400/50 bg-[#3b2708]/80 px-2 py-0.5 text-amber-100">
                  F{card.enemy_fight} · E{card.enemy_evade ?? "-"} · {card.enemy_damage ?? 0}D/{card.enemy_horror ?? 0}H
                </span>
              )}
              {!isLocationBack && card.victory ? (
                <span className="rounded border border-[#e4be6a]/60 bg-[#4f3911]/85 px-2 py-0.5 font-bold text-[#ffefc8]">
                  Victory {card.victory}
                </span>
              ) : null}
            </div>

            <div
              className="arkham-parchment arkham-inline-text mt-3 rounded-lg p-3.5 text-[15px] leading-snug"
              dangerouslySetInnerHTML={{
                __html: formatArkhamText(showBack ? card.back_text : card.text) || "<i>No rules text.</i>",
              }}
            />

            {(showBack ? card.back_flavor : card.flavor) && (
              <p className="mt-3 text-sm italic text-[#b5a68a]">
                &ldquo;{showBack ? card.back_flavor : card.flavor}&rdquo;
              </p>
            )}
          </div>

          <div className="flex items-center justify-between border-t border-[#c9a24b]/25 pt-3 text-xs text-[#a99b80]">
            <span className="font-mono">
              Archive #{card.code}{card.canonicalCode !== card.code ? ` (→${card.canonicalCode})` : ""}
            </span>
            <a
              href={`https://arkhamdb.com/card/${card.code}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-display uppercase tracking-wider text-[#e2be71] hover:text-[#f7dc9b] hover:underline"
            >
              ArkhamDB <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
