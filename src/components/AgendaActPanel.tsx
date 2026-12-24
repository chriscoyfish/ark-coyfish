"use client";

import { ArrowUpCircle, Eye, Flame, History, Layers, Minus, Plus, Sparkles } from "lucide-react";
import { ArkhamCard, GameAction, GameState } from "@/engine/types";
import {
  getActClueThreshold,
  getActiveInvestigators,
  getAgendaDoomThreshold,
  getCurrentAct,
  getCurrentAgenda,
  getInvestigator,
  getTotalDoomInPlay,
} from "@/engine/queries";
import { canAdvanceAct } from "@/engine/helpers";
import { ClueChit, DoomChit } from "./ArkhamSymbols";
import { CardThumbnail } from "./CardVisual";

export function TopBarAgendaAct({
  state,
  showAssist,
  dispatch,
  onInspect,
}: {
  state: GameState;
  showAssist: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard, opts?: { defaultBack?: boolean }) => void;
}) {
  const agenda = getCurrentAgenda(state);
  const act = getCurrentAct(state);
  const prevAgendas = state.scenario.agendaDeck.slice(0, state.scenario.agendaIndex);
  const prevActs = state.scenario.actDeck.slice(0, state.scenario.actIndex);
  const totalDoom = getTotalDoomInPlay(state);
  const doomThreshold = getAgendaDoomThreshold(state);
  const clueThreshold = getActClueThreshold(state);
  const totalClues = getActiveInvestigators(state).reduce((s, i) => s + i.clues, 0);
  const actCheck = canAdvanceAct(state);
  const activeInv = getInvestigator(state, state.activeInvestigatorId);

  const actCode = act?.canonicalCode || act?.code || "";
  const canExtracurricularActAction =
    actCode === "02046" &&
    state.phase === "investigation" &&
    !state.pendingPrompt &&
    activeInv.actionsRemaining > 0 &&
    activeInv.clues >= 1;
  const canLostInTimeActAction =
    ["02316", "02317", "02318", "02319"].includes(actCode) &&
    state.phase === "investigation" &&
    !state.pendingPrompt &&
    activeInv.actionsRemaining > 0;

  return (
    <div
      data-testid="topbar-agenda-act"
      className="flex flex-wrap items-stretch gap-1.5"
    >
      {/* Agenda: TEXT to the LEFT of the card image */}
      {agenda && (
        <div
          data-testid="topbar-agenda"
          className="flex items-center gap-1.5 rounded-lg border border-rose-400/45 bg-[#1b0c10]/90 px-2 py-1"
        >
          <div
            data-testid="topbar-agenda-text"
            className="flex min-w-[96px] max-w-[140px] flex-col items-end justify-center gap-0.5 text-right"
          >
            <div className="flex w-full items-center justify-end gap-1.5">
              <span className="font-display inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-[0.14em] text-rose-300">
                <Flame className="h-3 w-3" /> A{agenda.stage}a
              </span>
              <DoomChit value={totalDoom} max={doomThreshold} size="sm" testId="agenda-doom" />
            </div>
            <button
              type="button"
              onClick={() => onInspect(agenda)}
              className="max-w-full truncate font-arkham text-xs leading-tight text-[#f6e7c4] hover:text-[#e4be6a]"
              title={`Agenda ${agenda.stage}a: ${agenda.name}`}
            >
              {agenda.name}
            </button>
            <div className="flex flex-wrap items-center justify-end gap-1 font-mono text-[9px] text-rose-200/80">
              <span>C:{state.scenario.agendaDoom} P:{totalDoom - state.scenario.agendaDoom}</span>
              {showAssist && (
                <span className="inline-flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => dispatch({ type: "ASSIST_ADJUST_DOOM", delta: -1 })}
                    className="rounded border border-[#c9a24b]/40 p-0.5 text-amber-200 hover:bg-amber-900/40"
                    title="Remove 1 doom"
                  >
                    <Minus className="h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: "ASSIST_ADJUST_DOOM", delta: 1 })}
                    className="rounded border border-[#c9a24b]/40 p-0.5 text-amber-200 hover:bg-amber-900/40"
                    title="Add 1 doom"
                  >
                    <Plus className="h-2.5 w-2.5" />
                  </button>
                </span>
              )}
            </div>
            {prevAgendas.length > 0 && (
              <div data-testid="prev-agendas-row" className="flex flex-wrap justify-end gap-1">
                {prevAgendas.map((ag, i) => {
                  const st = ag.stage ?? i + 1;
                  return (
                    <button
                      key={ag.code}
                      type="button"
                      data-testid={`prev-agenda-${st}`}
                      title={`View Agenda ${st}b: ${ag.back_name || ag.name}`}
                      onClick={() => onInspect(ag, { defaultBack: true })}
                      className="inline-flex items-center gap-0.5 rounded border border-rose-400/40 bg-[#2b1015]/85 px-1 py-0.5 font-display text-[8px] font-bold uppercase tracking-wider text-rose-200 hover:border-rose-300"
                    >
                      <History className="h-2 w-2" /> A{st}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div data-testid="topbar-agenda-art" className="w-[62px] shrink-0 sm:w-[68px]">
            <CardThumbnail card={agenda} landscape onClick={() => onInspect(agenda)} className="w-full" />
          </div>
        </div>
      )}

      {/* Act: Side-by-side next to Agenda */}
      {act && (
        <div
          data-testid="topbar-act"
          className="flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-[#0b1f18]/90 px-2 py-1"
        >
          <div className="w-[62px] shrink-0 sm:w-[68px]">
            <CardThumbnail card={act} landscape onClick={() => onInspect(act)} className="w-full" />
          </div>
          <div className="flex min-w-[96px] max-w-[140px] flex-col items-start justify-center gap-0.5">
            <div className="flex w-full items-center gap-1.5">
              <span className="font-display inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-[0.14em] text-emerald-300">
                <Sparkles className="h-3 w-3" /> Act {act.stage}a
              </span>
              {actCode === "01148" ? (
                <ClueChit value={state.scenario.actClues} max={2 * state.investigators.length} size="sm" />
              ) : clueThreshold !== null ? (
                <ClueChit value={totalClues} max={clueThreshold} size="sm" />
              ) : actCode === "01123" ? (
                <ClueChit value={totalClues} max={2 * state.investigators.length} size="sm" />
              ) : (
                <span className="rounded-sm border border-emerald-400/45 bg-emerald-950/60 px-1 py-0.5 font-display text-[8px] font-bold uppercase tracking-wider text-emerald-200">
                  Obj
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onInspect(act)}
              className="max-w-full truncate font-arkham text-xs leading-tight text-[#f6e7c4] hover:text-[#e4be6a]"
              title={`Act ${act.stage}a: ${act.name}`}
            >
              {act.name}
            </button>
            <div className="flex flex-wrap items-center gap-1">
              {actCheck.can && !state.pendingPrompt ? (
                <button
                  type="button"
                  onClick={() =>
                    dispatch({
                      type: "ACTION_ADVANCE_ACT",
                      investigatorId: state.activeInvestigatorId,
                    })
                  }
                  data-testid="advance-act-btn"
                  className="inline-flex items-center gap-1 rounded border border-emerald-300/70 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-1.5 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-[#e6fff4] shadow hover:brightness-110"
                >
                  <ArrowUpCircle className="h-3 w-3" />
                  {actCode === "01123" ? "Draw Cultist" : "Advance!"}
                </button>
              ) : (
                <span className="max-w-[165px] truncate text-[10px] italic text-emerald-200/80">
                  {actCheck.reason || "Objective active"}
                </span>
              )}
              {(canExtracurricularActAction || canLostInTimeActAction) && (
                <button
                  type="button"
                  data-testid="act-action-btn"
                  onClick={() =>
                    dispatch({
                      type: "ACTION_ACTIVATE_ACT",
                      investigatorId: activeInv.id,
                    })
                  }
                  className="rounded border border-amber-300/60 bg-amber-950/75 px-1.5 py-0.5 font-display text-[9px] font-bold uppercase text-amber-100 hover:bg-amber-900/70"
                >
                  {canExtracurricularActAction ? "Mill 5 (1 Clue)" : "Mill 3 Loc"}
                </button>
              )}
            </div>
            {prevActs.length > 0 && (
              <div data-testid="prev-acts-row" className="flex flex-wrap gap-1">
                {prevActs.map((ac, i) => {
                  const st = ac.stage ?? i + 1;
                  return (
                    <button
                      key={ac.code}
                      type="button"
                      data-testid={`prev-act-${st}`}
                      title={`View Act ${st}b: ${ac.back_name || ac.name}`}
                      onClick={() => onInspect(ac, { defaultBack: true })}
                      className="inline-flex items-center gap-0.5 rounded border border-emerald-400/40 bg-[#0d2d22]/85 px-1 py-0.5 font-display text-[8px] font-bold uppercase tracking-wider text-emerald-200 hover:border-emerald-300"
                    >
                      <History className="h-2 w-2" /> Act {st}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ScenarioDecksStrip({
  state,
  onOpenEncounterDiscard,
}: {
  state: GameState;
  onOpenEncounterDiscard: () => void;
}) {
  const s = state.scenario;
  return (
    <div
      data-testid="scenario-decks-strip"
      className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-[#c9a24b]/30 bg-black/45 px-3 py-2 pr-28 text-xs"
    >
      <div className="mr-1 inline-flex items-center gap-1.5 font-display text-[10px] font-bold uppercase tracking-[0.16em] text-[#d6b66f]">
        <Layers className="h-3.5 w-3.5" /> Decks
      </div>

      <div className="inline-flex items-center gap-2 rounded-lg border border-[#c9a24b]/25 bg-[#12100d] px-2.5 py-1">
        <span className="font-display text-[9px] uppercase tracking-wider text-[#a99a7e]">Encounter</span>
        <span className="font-mono text-sm font-bold text-[#f6e7c4]" data-testid="encounter-count">
          {s.encounterDeck.length}
        </span>
      </div>

      <button
        type="button"
        data-testid="encounter-discard-btn"
        onClick={onOpenEncounterDiscard}
        title="View cards in the encounter discard pile"
        className="inline-flex items-center gap-2 rounded-lg border border-[#c9a24b]/40 bg-[#1a1510] px-2.5 py-1 transition hover:border-[#e4be6a] hover:bg-[#2a2117]"
      >
        <Eye className="h-3.5 w-3.5 text-[#d9af52]" />
        <span className="font-display text-[9px] uppercase tracking-wider text-[#cfc0a2]">Discard</span>
        <span className="font-mono text-sm font-bold text-[#f6e7c4]" data-testid="encounter-discard-count">
          {s.encounterDiscard.length}
        </span>
      </button>

      {s.id === "arkham" && (
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/40 bg-[#2a153a]/65 px-2.5 py-1">
          <span className="font-display text-[9px] uppercase tracking-wider text-purple-200">Cultists</span>
          <span className="font-mono text-xs font-bold text-purple-100">{s.cultistDeck.length}/5</span>
        </div>
      )}
      {s.id === "the_miskatonic_museum" && (
        <>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-950/60 px-2.5 py-1">
            <span className="font-display text-[9px] uppercase tracking-wider text-sky-200">Exhibits</span>
            <span className="font-mono text-xs font-bold text-sky-100">{s.exhibitDeck?.length ?? 0}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/40 bg-[#2a153a]/65 px-2.5 py-1">
            <span className="font-display text-[9px] uppercase tracking-wider text-purple-200">Void</span>
            <span className="font-mono text-xs font-bold text-purple-100">{s.voidEnemies?.length ?? 0}</span>
          </div>
        </>
      )}
      {s.id === "blood_on_the_altar" && (
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/40 bg-[#2f1018]/70 px-2.5 py-1">
          <span className="font-display text-[9px] uppercase tracking-wider text-rose-200">Sacrifices</span>
          <span className="font-mono text-xs font-bold text-rose-100">
            {s.potentialSacrifices?.length ?? 0} safe / {s.sacrificedCards?.length ?? 0} lost
          </span>
        </div>
      )}
      {s.id === "undimensioned_and_unseen" && (
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-950/60 px-2.5 py-1">
          <span className="font-display text-[9px] uppercase tracking-wider text-amber-200">Brood Set Aside</span>
          <span className="font-mono text-xs font-bold text-amber-100">{s.broodSetAside?.length ?? 0}</span>
        </div>
      )}
      {s.id === "where_doom_awaits" && (
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-950/60 px-2.5 py-1">
          <span className="font-display text-[9px] uppercase tracking-wider text-emerald-200">Paths</span>
          <span className="font-mono text-xs font-bold text-emerald-100">
            D:{s.divergingPathsSetAside?.length ?? 0} / A:{s.alteredPathsSetAside?.length ?? 0}
          </span>
        </div>
      )}
      {(s.agendaAttachments?.length ?? 0) > 0 && (
        <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-400/60 bg-rose-950/75 px-2.5 py-1 text-[10px] font-semibold text-rose-100">
          {s.agendaAttachments!.map((a) => a.card.name).join(", ")}
        </div>
      )}

      {s.victoryDisplay.length > 0 && (
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <span className="font-display text-[9px] font-bold uppercase tracking-wider text-[#efd084]">
            Victory:
          </span>
          {s.victoryDisplay.map((v) => (
            <span
              key={v.code}
              className="rounded border border-[#c9a24b]/45 bg-[#2c2111]/80 px-1.5 py-0.5 font-mono text-[10px] text-[#f3e3be]"
            >
              {v.name} <strong className="text-[#efd084]">V{v.victory}</strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
