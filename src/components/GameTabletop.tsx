"use client";

import { useEffect, useState } from "react";
import { ArrowUpCircle, Flame, PanelRightOpen, Search, Sparkles, Undo2 } from "lucide-react";
import { ArkhamCard, GameAction, GameState, PhaseId } from "@/engine/types";
import { getActClueThreshold, getActiveInvestigators, getCurrentAct } from "@/engine/queries";
import { canAdvanceAct } from "@/engine/helpers";
import { TopBar } from "./TopBar";
import { ScenarioDecksStrip } from "./AgendaActPanel";
import { LocationMap } from "./LocationMap";
import { InvestigatorPanel } from "./InvestigatorPanel";
import { GameLog } from "./GameLog";
import { PromptOverlay } from "./PromptModals";
import { CardInspectorModal } from "./CardInspectorModal";
import { CardThumbnail, getCardImageUrl, prefetchCardImages } from "./CardVisual";
import {
  CampaignLogModal,
  ChaosBagModal,
  EncounterDiscardModal,
  InvestigatorPileModal,
  RulesModal,
} from "./ReferenceModals";
import { ArtDecoCorner, ClueChit, SkullTokenSvg, toRoman } from "./ArkhamSymbols";

function PhaseEmblem({ phase }: { phase: PhaseId }) {
  if (phase === "mythos") return <Flame className="h-9 w-9 text-rose-300" />;
  if (phase === "investigation") return <Search className="h-9 w-9 text-[#e8c675]" />;
  if (phase === "enemy") return <SkullTokenSvg className="h-9 w-9 text-rose-400" />;
  return <Sparkles className="h-9 w-9 text-emerald-300" />;
}

export function GameTabletop({
  state,
  canUndo,
  dispatch,
  onUndo,
  onReset,
}: {
  state: GameState;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onUndo: () => void;
  onReset: () => void;
}) {
  const [inspectState, setInspectState] = useState<{ card: ArkhamCard; defaultBack: boolean } | null>(null);
  const [showAssist, setShowAssist] = useState(false);
  const [showChronicle, setShowChronicle] = useState(false);
  const [openModal, setOpenModal] = useState<"bag" | "log" | "rules" | "encounterDiscard" | null>(null);
  const [openInvPile, setOpenInvPile] = useState<{ invId: string; pile: "deck" | "discard" } | null>(null);
  const [dismissedPhaseEventId, setDismissedPhaseEventId] = useState<number>(
    () => state.phaseEvents?.[state.phaseEvents.length - 1]?.id ?? 0
  );
  const [dismissedActKey, setDismissedActKey] = useState<string | null>(null);

  const handleInspect = (card: ArkhamCard, opts?: { defaultBack?: boolean }) => {
    setInspectState({ card, defaultBack: Boolean(opts?.defaultBack) });
  };

  const activePhaseBanner =
    (state.phaseEvents ?? []).find((ev) => ev.id > dismissedPhaseEventId) ?? null;

  useEffect(() => {
    if (!activePhaseBanner) return;
    const timer = setTimeout(() => {
      setDismissedPhaseEventId(activePhaseBanner.id);
    }, 2400);
    return () => clearTimeout(timer);
  }, [activePhaseBanner]);

  useEffect(() => {
    const urls: Array<string | null> = [];
    for (const loc of state.locations) {
      urls.push(getCardImageUrl(loc.card, loc.revealed));
    }
    for (const ag of state.scenario.agendaDeck.slice(0, state.scenario.agendaIndex + 1)) {
      urls.push(getCardImageUrl(ag, true));
    }
    for (const ac of state.scenario.actDeck.slice(0, state.scenario.actIndex + 1)) {
      urls.push(getCardImageUrl(ac, true));
    }
    urls.push(getCardImageUrl(state.scenario.referenceCard, false));
    for (const sc of state.scenario.setAsideCards) {
      urls.push(getCardImageUrl(sc.card, false));
    }
    prefetchCardImages(urls);
  }, [state.locations, state.scenario.agendaDeck, state.scenario.agendaIndex, state.scenario.actDeck, state.scenario.actIndex, state.scenario.referenceCard, state.scenario.setAsideCards]);

  const currentAct = getCurrentAct(state);
  const openPileInv = openInvPile
    ? state.investigators.find((i) => i.id === openInvPile.invId) ?? null
    : null;
  const actCheck = canAdvanceAct(state);
  const clueThreshold = getActClueThreshold(state);
  const totalClues = getActiveInvestigators(state).reduce((s, i) => s + i.clues, 0);
  const actReadyKey =
    actCheck.can && currentAct
      ? currentAct.canonicalCode === "01123"
        ? `${state.scenario.id}:01123:${state.scenario.cultistDeck.length}`
        : `${state.scenario.id}:${currentAct.code}:ready`
      : null;
  const showActReadyModal = Boolean(
    actReadyKey &&
      actReadyKey !== dismissedActKey &&
      !state.pendingPrompt &&
      !activePhaseBanner &&
      !state.gameOver
  );

  return (
    <div className="mx-auto flex min-h-screen max-w-[1560px] flex-col gap-4 p-3 sm:p-4">
      <TopBar
        state={state}
        canUndo={canUndo}
        showAssist={showAssist}
        showChronicle={showChronicle}
        dispatch={dispatch}
        onInspect={handleInspect}
        onUndo={onUndo}
        onToggleAssist={() => setShowAssist((s) => !s)}
        onToggleChronicle={() => setShowChronicle((v) => !v)}
        onOpenBag={() => setOpenModal("bag")}
        onOpenCampaignLog={() => setOpenModal("log")}
        onOpenRules={() => setOpenModal("rules")}
        onReset={onReset}
      />

      {/* Main Tabletop Row: Victorian Baize Table + Collapsible Weathered Parchment Chronicle */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className={`arkham-table relative overflow-hidden rounded-2xl p-4 ${showChronicle ? "xl:col-span-9" : "xl:col-span-12"}`}>
          <ArtDecoCorner position="tl" />
          <ArtDecoCorner position="tr" />
          <ArtDecoCorner position="bl" />
          <ArtDecoCorner position="br" />

          {!showChronicle && (
            <button
              type="button"
              data-testid="expand-chronicle-btn"
              onClick={() => setShowChronicle(true)}
              className="absolute right-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/50 bg-[#181410]/95 px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#e6c882] shadow-lg transition hover:border-[#e6c26e] hover:text-white"
              title="Expand Round Chronicle Log"
            >
              <PanelRightOpen className="h-3.5 w-3.5 text-[#d9af52]" />
              Chronicle ({state.log.length})
            </button>
          )}

          <div className="relative z-10">
            <ScenarioDecksStrip
              state={state}
              onOpenEncounterDiscard={() => setOpenModal("encounterDiscard")}
            />
            <LocationMap
              state={state}
              expandedMap={!showChronicle}
              dispatch={dispatch}
              onInspect={handleInspect}
            />
          </div>
        </div>

        {showChronicle && (
          <div className="xl:col-span-3">
            <GameLog state={state} onMinimize={() => setShowChronicle(false)} />
          </div>
        )}
      </div>

      {/* Bottom: Side-by-Side 2-Handed Faction-Themed Investigator Desks */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {state.investigators.map((inv) => (
          <InvestigatorPanel
            key={inv.id}
            state={state}
            inv={inv}
            showAssist={showAssist}
            dispatch={dispatch}
            onInspect={handleInspect}
            onOpenPile={(invId, pile) => setOpenInvPile({ invId, pile })}
          />
        ))}
      </div>

      {/* Active Prompt Modals */}
      <PromptOverlay
        state={state}
        canUndo={canUndo}
        dispatch={dispatch}
        onInspect={handleInspect}
        onUndo={onUndo}
      />

      {/* Act Ready to Advance Dialog */}
      {showActReadyModal && currentAct && (
        <div className="fixed inset-0 z-[45] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div
            data-testid="act-ready-modal"
            className="arkham-panel turn-stage-enter relative w-full max-w-lg rounded-2xl p-6 shadow-2xl"
            style={{ borderColor: "rgba(92, 214, 159, 0.55)" }}
          >
            <ArtDecoCorner position="tl" />
            <ArtDecoCorner position="tr" />
            <ArtDecoCorner position="bl" />
            <ArtDecoCorner position="br" />

            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="font-display flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.22em] text-emerald-300">
                  <Sparkles className="h-3.5 w-3.5" /> Act {currentAct.stage}a Ready
                </div>
                <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">{currentAct.name}</h2>
                <div className="mt-2">
                  <ClueChit
                    value={totalClues}
                    max={currentAct.canonicalCode === "01123" ? 2 * state.investigators.length : clueThreshold ?? undefined}
                    size="sm"
                  />
                </div>
              </div>
              <div className="w-32 shrink-0">
                <CardThumbnail card={currentAct} landscape onClick={() => handleInspect(currentAct)} className="w-full" />
              </div>
            </div>

            <p className="mt-4 font-story text-base text-[#dfd4bc]">
              {currentAct.canonicalCode === "01123"
                ? `Your investigators have enough clues (${totalClues}) to spend ${2 * state.investigators.length} clues and draw a Cultist from the Cultist deck!`
                : `Your investigators have collected enough clues (${totalClues}/${clueThreshold}) to advance Act ${currentAct.stage}a. Advance now?`}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="dialog-undo-btn"
                disabled={!canUndo}
                onClick={() => {
                  setDismissedActKey(actReadyKey);
                  onUndo();
                }}
                title="Undo last action"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/50 bg-[#1c160f] px-3.5 py-2 font-display text-xs font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#f0cd7e] disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5 text-[#e4be6a]" /> Undo
              </button>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  data-testid="act-ready-dismiss-btn"
                  onClick={() => setDismissedActKey(actReadyKey)}
                  className="rounded-lg border border-[#c9a24b]/45 bg-[#1a150f] px-4 py-2 font-display text-xs font-bold uppercase tracking-wider text-[#dfd1b2] hover:border-[#e6c26e]"
                >
                  Not Yet
                </button>
                <button
                  type="button"
                  data-testid="act-ready-advance-btn"
                  onClick={() => {
                    setDismissedActKey(actReadyKey);
                    dispatch({
                      type: "ACTION_ADVANCE_ACT",
                      investigatorId: state.activeInvestigatorId,
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/75 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-5 py-2 font-display text-xs font-bold uppercase tracking-widest text-[#e6fff4] shadow hover:brightness-110"
                >
                  <ArrowUpCircle className="h-4 w-4" />
                  {currentAct.canonicalCode === "01123" ? "Draw Cultist Now!" : "Advance Act Now!"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2.4-Second Phase Transition Modal */}
      {activePhaseBanner && (
        <div
          key={activePhaseBanner.id}
          data-testid="phase-transition-modal"
          onClick={() => setDismissedPhaseEventId(activePhaseBanner.id)}
          className="fixed inset-0 z-[55] flex cursor-pointer items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
        >
          <div className="arkham-panel turn-stage-enter relative w-full max-w-md overflow-hidden rounded-2xl p-8 text-center shadow-2xl">
            <ArtDecoCorner position="tl" />
            <ArtDecoCorner position="tr" />
            <ArtDecoCorner position="bl" />
            <ArtDecoCorner position="br" />

            <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full border-2 border-[#c9a24b]/65 bg-gradient-to-b from-[#2b2113] to-[#110d08] shadow-xl">
              <PhaseEmblem phase={activePhaseBanner.phase} />
            </div>
            <div className="font-display text-[11px] font-bold uppercase tracking-[0.26em] text-[#d9b66b]">
              Round {toRoman(activePhaseBanner.round)}
            </div>
            <h2 className="font-arkham mt-1.5 text-3xl uppercase tracking-wider text-[#faf0d7]">
              {activePhaseBanner.title}
            </h2>
            <p className="mt-2 font-story text-base italic text-[#cfc0a2]">
              {activePhaseBanner.subtitle}
            </p>
            <div className="mt-5 h-1.5 w-full overflow-hidden rounded-full bg-black/60">
              <div className="phase-progress-bar h-full w-full bg-gradient-to-r from-[#a97b28] via-[#f0cd7e] to-[#e4be6a]" />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                data-testid="dialog-undo-btn"
                disabled={!canUndo}
                onClick={(e) => {
                  e.stopPropagation();
                  setDismissedPhaseEventId(activePhaseBanner.id);
                  onUndo();
                }}
                title="Undo last action"
                className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/45 bg-[#1c160f] px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#f0cd7e] disabled:opacity-40"
              >
                <Undo2 className="h-3 w-3 text-[#e4be6a]" /> Undo
              </button>
              <span className="font-mono text-[10px] uppercase tracking-widest text-[#9e9076]">
                Click anywhere to continue
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Reference / Inspector Modals */}
      {openModal === "bag" && (
        <ChaosBagModal state={state} canUndo={canUndo} onUndo={onUndo} onClose={() => setOpenModal(null)} />
      )}
      {openModal === "log" && (
        <CampaignLogModal state={state} canUndo={canUndo} onUndo={onUndo} onClose={() => setOpenModal(null)} />
      )}
      {openModal === "rules" && (
        <RulesModal canUndo={canUndo} onUndo={onUndo} onClose={() => setOpenModal(null)} />
      )}
      {openModal === "encounterDiscard" && (
        <EncounterDiscardModal
          state={state}
          canUndo={canUndo}
          onUndo={onUndo}
          onInspect={handleInspect}
          onClose={() => setOpenModal(null)}
        />
      )}
      {openInvPile && openPileInv && (
        <InvestigatorPileModal
          key={`${openInvPile.invId}-${openInvPile.pile}`}
          inv={openPileInv}
          initialPile={openInvPile.pile}
          canUndo={canUndo}
          onUndo={onUndo}
          onInspect={handleInspect}
          suppressEscape={Boolean(inspectState)}
          onClose={() => setOpenInvPile(null)}
        />
      )}
      <CardInspectorModal
        key={inspectState ? `${inspectState.card.code}-${inspectState.defaultBack ? "b" : "f"}` : "closed"}
        card={inspectState?.card ?? null}
        defaultBack={inspectState?.defaultBack ?? false}
        canUndo={canUndo}
        onUndo={onUndo}
        onClose={() => setInspectState(null)}
      />
    </div>
  );
}
