"use client";

import { useEffect, useState } from "react";
import { X, Search, Layers, FileText, ExternalLink, Undo2 } from "lucide-react";
import { ArkhamCard, GameState, InvestigatorState } from "@/engine/types";
import { getScenarioReferenceLines } from "@/engine/chaosBag";
import { ArtDecoCorner, ArtDecoDivider, ChaosTokenBadge, FACTION_THEME, formatArkhamText } from "./ArkhamSymbols";
import { CardThumbnail } from "./CardVisual";
import rulesExtract from "@/data/rulesExtract.json";

const OFFICIAL_FFG_PDF_LINKS = [
  {
    id: "learn-to-play",
    label: "Learn to Play (Rulebook)",
    meta: "FFG Official PDF · Revised Core Set",
    url: "https://cdn.svc.asmodee.net/production-fantasyflightgames/uploads/2026/09/ahc60_learn_to_play_web-1.pdf",
  },
  {
    id: "rules-reference",
    label: "Rules Reference",
    meta: "FFG Official PDF · Full Glossary",
    url: "https://cdn.svc.asmodee.net/production-fantasyflightgames/uploads/2026/09/ahc60_rules_reference_eng-compressed.pdf",
  },
  {
    id: "arkham-grimoire",
    label: "The Arkham Grimoire (v1.1)",
    meta: "FFG Official PDF · Living FAQ & Errata",
    url: "https://cdn.svc.asmodee.net/production-fantasyflightgames/uploads/2026/07/Arkham-Grimoire-v1.1_web-1.pdf",
  },
  {
    id: "notz-campaign",
    label: "Night of the Zealot",
    meta: "FFG Official PDF · Campaign Guide",
    url: "https://cdn.svc.asmodee.net/production-fantasyflightgames/uploads/2026/09/night_of_the_zealot_campaign_guide.pdf",
  },
  {
    id: "dwl-campaign",
    label: "The Dunwich Legacy",
    meta: "FFG Official PDF · Campaign Guide",
    url: "https://cdn.svc.asmodee.net/production-fantasyflightgames/uploads/2026/09/ahc66_campaign_guide_v6-compressed.pdf",
  },
  {
    id: "ffg-support",
    label: "Official FFG Support Page",
    meta: "All Rules & Expansions · FFG Website",
    url: "https://www.fantasyflightgames.com/en/products/arkham-horror-the-card-game/",
  },
];

function DialogHeaderActions({
  canUndo,
  onUndo,
  onClose,
  closeLabel,
  parchment = false,
}: {
  canUndo?: boolean;
  onUndo?: () => void;
  onClose: () => void;
  closeLabel: string;
  parchment?: boolean;
}) {
  return (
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
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider disabled:opacity-40 ${
            parchment
              ? "border-[#78572b]/50 bg-[#e4d4b2] text-[#3a2815] hover:bg-[#d9c59d]"
              : "border-[#c9a24b]/45 bg-black/65 text-[#f3e3be] hover:border-[#e8c675] hover:text-white"
          }`}
        >
          <Undo2 className="h-3 w-3" /> Undo
        </button>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label={closeLabel}
        className={`rounded-full border p-1 ${
          parchment
            ? "border-[#78572b]/50 bg-[#e4d4b2] text-[#3a2815] hover:bg-[#d9c59d]"
            : "border-[#c9a24b]/40 bg-black/60 text-[#e8d4a2] hover:border-[#e8c675]"
        }`}
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function EncounterDiscardModal({
  state,
  canUndo,
  onUndo,
  onInspect,
  onClose,
}: {
  state: GameState;
  canUndo?: boolean;
  onUndo?: () => void;
  onInspect: (card: ArkhamCard) => void;
  onClose: () => void;
}) {
  const discard = [...state.scenario.encounterDiscard].reverse(); // Top of discard pile first

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        data-testid="encounter-discard-modal"
        className="arkham-panel turn-stage-enter relative flex max-h-[84vh] w-full max-w-4xl flex-col rounded-2xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <ArtDecoCorner position="tl" />
        <ArtDecoCorner position="tr" />
        <ArtDecoCorner position="bl" />
        <ArtDecoCorner position="br" />

        <DialogHeaderActions
          canUndo={canUndo}
          onUndo={onUndo}
          onClose={onClose}
          closeLabel="Close encounter discard pile"
        />

        <div className="flex items-center gap-2 font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">
          <Layers className="h-3.5 w-3.5" /> {state.scenario.name} · Encounter Discard Pile
        </div>
        <h3 className="font-arkham mt-1 text-2xl text-[#faf0d7]">
          Encounter Discard ({discard.length} card{discard.length === 1 ? "" : "s"})
        </h3>
        <p className="mt-1 text-xs italic text-[#bcae92]">
          Most recently discarded cards appear first. Click any card to inspect its full details.
        </p>

        {discard.length === 0 ? (
          <div className="mt-6 rounded-xl border border-[#c9a24b]/25 bg-black/45 p-8 text-center text-sm italic text-[#9e9076]">
            The encounter discard pile is currently empty.
          </div>
        ) : (
          <div className="mt-4 grid flex-1 grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {discard.map((entry, idx) => (
              <div
                key={`${entry.uid}_${idx}`}
                className="flex flex-col gap-1.5 rounded-xl border border-[#c9a24b]/30 bg-black/45 p-2 transition hover:border-[#e4be6a]"
              >
                <div className="relative">
                  <CardThumbnail
                    card={entry.card}
                    onClick={() => onInspect(entry.card)}
                    className="w-full"
                  />
                  {idx === 0 && (
                    <span className="pointer-events-none absolute left-1.5 top-1.5 rounded border border-[#e4be6a]/70 bg-black/85 px-1.5 py-0.5 font-display text-[8px] font-bold uppercase tracking-wider text-[#f3e3be]">
                      Top
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onInspect(entry.card)}
                  className="truncate text-left font-arkham text-xs font-semibold text-[#f6e7c4] hover:text-[#e4be6a]"
                >
                  {entry.card.name}
                </button>
                <div className="flex items-center justify-between gap-1 font-mono text-[9px] text-[#bcae92]">
                  <span className="truncate">{entry.card.type_name}</span>
                  {entry.card.traits && (
                    <span className="truncate text-[#8e8068]">{entry.card.traits.split(".")[0]}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function InvestigatorPileModal({
  inv,
  initialPile,
  canUndo,
  onUndo,
  onInspect,
  onClose,
  suppressEscape = false,
}: {
  inv: InvestigatorState;
  initialPile: "deck" | "discard";
  canUndo?: boolean;
  onUndo?: () => void;
  onInspect: (card: ArkhamCard) => void;
  onClose: () => void;
  suppressEscape?: boolean;
}) {
  const [pile, setPile] = useState<"deck" | "discard">(initialPile);

  useEffect(() => {
    if (suppressEscape) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [suppressEscape, onClose]);

  const discard = [...inv.discard].reverse(); // Top of discard pile first

  // Group remaining deck cards by code and sort strictly alphabetically so draw order stays hidden.
  const deckGroupMap = new Map<string, { card: ArkhamCard; count: number }>();
  for (const entry of inv.deck) {
    const existing = deckGroupMap.get(entry.card.code);
    if (existing) {
      existing.count += 1;
    } else {
      deckGroupMap.set(entry.card.code, { card: entry.card, count: 1 });
    }
  }
  const deckGroups = Array.from(deckGroupMap.values()).sort(
    (a, b) => a.card.name.localeCompare(b.card.name) || a.card.code.localeCompare(b.card.code)
  );

  const theme = FACTION_THEME[inv.card.faction_code] || FACTION_THEME.neutral;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        data-testid="investigator-pile-modal"
        className="arkham-panel turn-stage-enter relative flex max-h-[84vh] w-full max-w-4xl flex-col rounded-2xl p-6"
        style={{ borderColor: theme.border }}
        onClick={(e) => e.stopPropagation()}
      >
        <ArtDecoCorner position="tl" />
        <ArtDecoCorner position="tr" />
        <ArtDecoCorner position="bl" />
        <ArtDecoCorner position="br" />

        <DialogHeaderActions
          canUndo={canUndo}
          onUndo={onUndo}
          onClose={onClose}
          closeLabel="Close investigator pile viewer"
        />

        <div className="flex items-center gap-2 font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">
          <Layers className="h-3.5 w-3.5" /> {inv.name} · {theme.name}
        </div>
        <h3 className="font-arkham mt-1 text-2xl text-[#faf0d7]">
          {pile === "deck"
            ? `Remaining Deck (${inv.deck.length} card${inv.deck.length === 1 ? "" : "s"})`
            : `Discard Pile (${inv.discard.length} card${inv.discard.length === 1 ? "" : "s"})`}
        </h3>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="inv-pile-tab-deck"
            onClick={() => setPile("deck")}
            className={`rounded-lg border px-3 py-1.5 font-display text-[10px] font-bold uppercase tracking-wider transition ${
              pile === "deck"
                ? "border-[#e4be6a]/80 bg-gradient-to-b from-[#3d2f18] to-[#21180b] text-[#faf0d7] shadow"
                : "border-[#c9a24b]/30 bg-black/45 text-[#bcae92] hover:border-[#c9a24b]/60 hover:text-[#faf0d7]"
            }`}
          >
            Remaining Deck ({inv.deck.length})
          </button>
          <button
            type="button"
            data-testid="inv-pile-tab-discard"
            onClick={() => setPile("discard")}
            className={`rounded-lg border px-3 py-1.5 font-display text-[10px] font-bold uppercase tracking-wider transition ${
              pile === "discard"
                ? "border-[#e4be6a]/80 bg-gradient-to-b from-[#3d2f18] to-[#21180b] text-[#faf0d7] shadow"
                : "border-[#c9a24b]/30 bg-black/45 text-[#bcae92] hover:border-[#c9a24b]/60 hover:text-[#faf0d7]"
            }`}
          >
            Discard Pile ({inv.discard.length})
          </button>
        </div>

        <p className="mt-2 text-xs italic text-[#bcae92]">
          {pile === "deck"
            ? "Sorted alphabetically — deck draw order remains hidden. Click any card to inspect its full details."
            : "Most recently discarded cards appear first. Click any card to inspect its full details."}
        </p>

        {pile === "deck" ? (
          deckGroups.length === 0 ? (
            <div className="mt-6 rounded-xl border border-[#c9a24b]/25 bg-black/45 p-8 text-center text-sm italic text-[#9e9076]">
              No cards remaining in {inv.name}&apos;s deck.
            </div>
          ) : (
            <div className="mt-4 grid flex-1 grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {deckGroups.map((group) => {
                const isWeakness =
                  group.card.subtype_code === "weakness" ||
                  group.card.subtype_code === "basicweakness";
                return (
                  <div
                    key={group.card.code}
                    data-testid="inv-deck-card"
                    className={`flex flex-col gap-1.5 rounded-xl border bg-black/45 p-2 transition hover:border-[#e4be6a] ${
                      isWeakness ? "border-rose-400/50" : "border-[#c9a24b]/30"
                    }`}
                  >
                    <div className="relative">
                      <CardThumbnail
                        card={group.card}
                        onClick={() => onInspect(group.card)}
                        className="w-full"
                      />
                      {isWeakness && (
                        <span className="pointer-events-none absolute left-1.5 top-1.5 rounded border border-rose-400/70 bg-rose-950/90 px-1.5 py-0.5 font-display text-[8px] font-bold uppercase tracking-wider text-rose-100">
                          Weakness
                        </span>
                      )}
                      {group.count > 1 && (
                        <span
                          data-testid="inv-deck-qty"
                          className="pointer-events-none absolute right-1.5 top-1.5 rounded border border-[#e4be6a]/80 bg-black/85 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#f3e3be]"
                        >
                          ×{group.count}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      data-testid="inv-deck-card-name"
                      onClick={() => onInspect(group.card)}
                      className="truncate text-left font-arkham text-xs font-semibold text-[#f6e7c4] hover:text-[#e4be6a]"
                    >
                      {group.card.name}
                    </button>
                    <div className="flex items-center justify-between gap-1 font-mono text-[9px] text-[#bcae92]">
                      <span className="truncate">{group.card.type_name}</span>
                      {(group.card.xp ?? 0) > 0 ? (
                        <span className="shrink-0 text-[#f0cd7e]">XP {group.card.xp}</span>
                      ) : (
                        group.card.traits && (
                          <span className="truncate text-[#8e8068]">
                            {group.card.traits.split(".")[0]}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : discard.length === 0 ? (
          <div className="mt-6 rounded-xl border border-[#c9a24b]/25 bg-black/45 p-8 text-center text-sm italic text-[#9e9076]">
            {inv.name}&apos;s discard pile is currently empty.
          </div>
        ) : (
          <div className="mt-4 grid flex-1 grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {discard.map((entry, idx) => (
              <div
                key={`${entry.uid}_${idx}`}
                data-testid="inv-discard-card"
                className="flex flex-col gap-1.5 rounded-xl border border-[#c9a24b]/30 bg-black/45 p-2 transition hover:border-[#e4be6a]"
              >
                <div className="relative">
                  <CardThumbnail
                    card={entry.card}
                    onClick={() => onInspect(entry.card)}
                    className="w-full"
                  />
                  {idx === 0 && (
                    <span className="pointer-events-none absolute left-1.5 top-1.5 rounded border border-[#e4be6a]/70 bg-black/85 px-1.5 py-0.5 font-display text-[8px] font-bold uppercase tracking-wider text-[#f3e3be]">
                      Top
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  data-testid="inv-discard-card-name"
                  onClick={() => onInspect(entry.card)}
                  className="truncate text-left font-arkham text-xs font-semibold text-[#f6e7c4] hover:text-[#e4be6a]"
                >
                  {entry.card.name}
                </button>
                <div className="flex items-center justify-between gap-1 font-mono text-[9px] text-[#bcae92]">
                  <span className="truncate">{entry.card.type_name}</span>
                  {entry.card.traits && (
                    <span className="truncate text-[#8e8068]">
                      {entry.card.traits.split(".")[0]}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function ChaosBagModal({
  state,
  canUndo,
  onUndo,
  onClose,
}: {
  state: GameState;
  canUndo?: boolean;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const refLines = getScenarioReferenceLines(state.scenario.id, state.difficulty);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="arkham-panel turn-stage-enter relative w-full max-w-lg rounded-2xl p-6" onClick={(e) => e.stopPropagation()}>
        <ArtDecoCorner position="tl" />
        <ArtDecoCorner position="tr" />
        <ArtDecoCorner position="bl" />
        <ArtDecoCorner position="br" />

        <DialogHeaderActions canUndo={canUndo} onUndo={onUndo} onClose={onClose} closeLabel="Close chaos bag" />
        <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">
          {state.scenario.name} · {state.difficulty.toUpperCase()}
        </div>
        <h3 className="font-arkham mt-1 text-2xl text-[#faf0d7]">Chaos Bag ({state.chaosBag.length} tokens)</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {state.chaosBag.map((tok, i) => (
            <ChaosTokenBadge key={`${tok}_${i}`} token={tok} size="sm" />
          ))}
        </div>
        <div className="mt-5 space-y-2.5 rounded-xl border border-[#c9a24b]/30 bg-black/45 p-3.5">
          <ArtDecoDivider label="Scenario Reference Card" />
          {refLines.map((line) => (
            <div key={line.token} className="flex items-start gap-2.5 text-sm text-[#e6dcc6]">
              <ChaosTokenBadge token={line.token} size="xs" className="mt-0.5 shrink-0" />
              <span>{line.text}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CampaignLogModal({
  state,
  canUndo,
  onUndo,
  onClose,
}: {
  state: GameState;
  canUndo?: boolean;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const cl = state.campaignLog;
  const isDwl = state.campaignId === "dwl";
  const survived = cl.survivedDunwich ?? [];
  const sacrificed = cl.sacrificedToYog ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="arkham-parchment turn-stage-enter relative max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-2xl p-6" onClick={(e) => e.stopPropagation()}>
        <DialogHeaderActions canUndo={canUndo} onUndo={onUndo} onClose={onClose} closeLabel="Close campaign log" parchment />
        <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#78572b]">
          {isDwl ? "The Dunwich Legacy" : "Night of the Zealot"}
        </div>
        <h3 className="font-arkham mt-1 border-b-2 border-double border-[#78572b]/55 pb-2 text-2xl text-[#24180e]">
          Campaign Log
        </h3>

        <div className="mt-4 space-y-3 text-sm">
          <div>
            <div className="mb-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#6d4f27]">
              Campaign Notes
            </div>
            {cl.campaignNotes.length === 0 ? (
              <p className="italic text-[#664b26]">No entries recorded yet.</p>
            ) : (
              <ul className="space-y-1 text-[#211811]">
                {cl.campaignNotes.map((n, i) => (
                  <li key={i} className={cl.crossedOutNotes.includes(n) ? "line-through opacity-55" : ""}>• {n}</li>
                ))}
              </ul>
            )}
          </div>

          {isDwl ? (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-[#1f6b4b]/45 bg-[#1f6b4b]/10 p-3">
                <div className="mb-1 font-display text-[10px] font-bold uppercase text-[#174f37]">
                  Survived ({survived.length})
                </div>
                {survived.length ? survived.map((c) => <div key={c}>• {c}</div>) : <span className="italic text-[#5c4527]">None yet</span>}
              </div>
              <div className="rounded-lg border border-[#9b1c26]/45 bg-[#9b1c26]/10 p-3">
                <div className="mb-1 font-display text-[10px] font-bold uppercase text-[#7a131e]">
                  Sacrificed ({sacrificed.length})
                </div>
                {sacrificed.length ? sacrificed.map((c) => <div key={c}>• {c}</div>) : <span className="italic text-[#5c4527]">None</span>}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-lg border border-[#1f6b4b]/45 bg-[#1f6b4b]/10 p-3">
                <div className="mb-1 font-display text-[10px] font-bold uppercase text-[#174f37]">
                  Interrogated ({cl.cultistsInterrogated.length})
                </div>
                {cl.cultistsInterrogated.length ? cl.cultistsInterrogated.map((c) => <div key={c}>• {c}</div>) : <span className="italic text-[#5c4527]">None</span>}
              </div>
              <div className="rounded-lg border border-[#9b1c26]/45 bg-[#9b1c26]/10 p-3">
                <div className="mb-1 font-display text-[10px] font-bold uppercase text-[#7a131e]">
                  Got Away ({cl.cultistsEscaped.length})
                </div>
                {cl.cultistsEscaped.length ? cl.cultistsEscaped.map((c) => <div key={c}>• {c}</div>) : <span className="italic text-[#5c4527]">None</span>}
              </div>
            </div>
          )}

          <div className="border-t border-[#78572b]/40 pt-3">
            <div className="mb-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#6d4f27]">
              Investigator Trauma &amp; XP
            </div>
            {state.investigators.map((i) => (
              <div key={i.id} className="space-y-0.5 py-0.5">
                <div className="flex justify-between font-mono text-xs text-[#2b1d10]">
                  <span className="font-arkham text-sm font-bold">{i.name}</span>
                  <span>
                    {i.xp} XP · Phys {i.physicalTrauma} · Ment {i.mentalTrauma}
                  </span>
                </div>
                {(i.exiledCardCodes?.length ?? 0) > 0 && (
                  <div className="font-mono text-[10px] text-[#7a131e]">
                    Exiled: {i.exiledCardCodes!.length} card(s)
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RulesModal({
  canUndo,
  onUndo,
  onClose,
}: {
  canUndo?: boolean;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const items = (rulesExtract as Array<{ id: string; title: string; text: string }>).filter(
    (r) =>
      !query.trim() ||
      r.title.toLowerCase().includes(query.toLowerCase()) ||
      r.text.toLowerCase().includes(query.toLowerCase())
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div
        data-testid="rules-dialog"
        className="arkham-panel turn-stage-enter relative flex max-h-[86vh] w-full max-w-3xl flex-col rounded-2xl p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <ArtDecoCorner position="tl" />
        <ArtDecoCorner position="tr" />
        <ArtDecoCorner position="bl" />
        <ArtDecoCorner position="br" />

        <DialogHeaderActions canUndo={canUndo} onUndo={onUndo} onClose={onClose} closeLabel="Close rules reference" />
        <h3 className="font-arkham text-2xl text-[#faf0d7]">Rules Reference</h3>

        <div data-testid="official-ffg-pdfs" className="mt-3 rounded-xl border border-[#c9a24b]/35 bg-black/45 p-3">
          <div className="mb-2 font-display text-[10px] font-bold uppercase tracking-[0.18em] text-[#d9b66b]">
            Official Fantasy Flight Games PDFs
          </div>
          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
            {OFFICIAL_FFG_PDF_LINKS.map((doc) => (
              <a
                key={doc.id}
                href={doc.url}
                target="_blank"
                rel="noopener noreferrer"
                data-testid={`ffg-pdf-${doc.id}`}
                className="group flex items-start gap-2 rounded-lg border border-[#c9a24b]/30 bg-[#18130e] px-2.5 py-2 text-left transition hover:border-[#f0cd7e] hover:bg-[#241b12]"
              >
                <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d9af52]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1 font-arkham text-xs font-semibold leading-tight text-[#f6e7c4] group-hover:text-[#ffe8ab]">
                    <span className="truncate">{doc.label}</span>
                    <ExternalLink className="h-2.5 w-2.5 shrink-0 opacity-70" />
                  </div>
                  <div className="truncate font-mono text-[9px] text-[#a99a7e]">{doc.meta}</div>
                </div>
              </a>
            ))}
          </div>
        </div>

        <div className="relative mt-3">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#b89a5a]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search rules (e.g., Attack of Opportunity, Massive, Doom, Slots)..."
            className="w-full rounded-lg border border-[#c9a24b]/35 bg-[#14100d] py-2 pl-9 pr-3 font-mono text-xs text-[#f5e8cc] focus:border-[#e6c26e] focus:outline-none"
          />
        </div>
        <div className="mt-4 flex-1 space-y-3 overflow-y-auto pr-2">
          {items.map((r) => (
            <div key={r.id} className="arkham-parchment rounded-lg p-3.5">
              <div className="font-arkham text-base font-bold text-[#24180e]">{r.title}</div>
              <div
                className="arkham-inline-text mt-1 text-sm leading-relaxed text-[#2b1f14]"
                dangerouslySetInnerHTML={{ __html: formatArkhamText(r.text) }}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
