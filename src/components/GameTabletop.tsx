"use client";

import { useState } from "react";
import { ArkhamCard, GameAction, GameState } from "@/engine/types";
import { TopBar } from "./TopBar";
import { AgendaActPanel } from "./AgendaActPanel";
import { LocationMap } from "./LocationMap";
import { InvestigatorPanel } from "./InvestigatorPanel";
import { GameLog } from "./GameLog";
import { PromptOverlay } from "./PromptModals";
import { CardInspectorModal } from "./CardInspectorModal";
import { CampaignLogModal, ChaosBagModal, RulesModal } from "./ReferenceModals";
import { ArtDecoCorner } from "./ArkhamSymbols";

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
  const [inspectCard, setInspectCard] = useState<ArkhamCard | null>(null);
  const [showAssist, setShowAssist] = useState(false);
  const [openModal, setOpenModal] = useState<"bag" | "log" | "rules" | null>(null);

  return (
    <div className="mx-auto flex min-h-screen max-w-[1560px] flex-col gap-4 p-3 sm:p-4">
      <TopBar
        state={state}
        canUndo={canUndo}
        showAssist={showAssist}
        onUndo={onUndo}
        onToggleAssist={() => setShowAssist((s) => !s)}
        onOpenBag={() => setOpenModal("bag")}
        onOpenCampaignLog={() => setOpenModal("log")}
        onOpenRules={() => setOpenModal("rules")}
        onReset={onReset}
      />

      {/* Main Tabletop Row: Victorian Baize Table + Weathered Parchment Chronicle */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="arkham-table relative rounded-2xl p-4 xl:col-span-9">
          <ArtDecoCorner position="tl" />
          <ArtDecoCorner position="tr" />
          <ArtDecoCorner position="bl" />
          <ArtDecoCorner position="br" />

          <div className="relative z-10 grid grid-cols-1 gap-4 lg:grid-cols-[232px_minmax(0,1fr)]">
            <AgendaActPanel
              state={state}
              showAssist={showAssist}
              dispatch={dispatch}
              onInspect={setInspectCard}
            />
            <LocationMap
              state={state}
              dispatch={dispatch}
              onInspect={setInspectCard}
            />
          </div>
        </div>

        <div className="xl:col-span-3">
          <GameLog state={state} />
        </div>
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
            onInspect={setInspectCard}
          />
        ))}
      </div>

      {/* Active Prompt Modals */}
      <PromptOverlay state={state} dispatch={dispatch} onInspect={setInspectCard} />

      {/* Reference / Inspector Modals */}
      <CardInspectorModal card={inspectCard} onClose={() => setInspectCard(null)} />
      {openModal === "bag" && <ChaosBagModal state={state} onClose={() => setOpenModal(null)} />}
      {openModal === "log" && <CampaignLogModal state={state} onClose={() => setOpenModal(null)} />}
      {openModal === "rules" && <RulesModal onClose={() => setOpenModal(null)} />}
    </div>
  );
}
