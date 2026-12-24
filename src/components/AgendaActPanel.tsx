"use client";

import { ArrowUpCircle, Flame, History, Layers, Plus, Minus, Sparkles } from "lucide-react";
import { ArkhamCard, GameAction, GameState } from "@/engine/types";
import {
  getActClueThreshold,
  getActiveInvestigators,
  getAgendaDoomThreshold,
  getCurrentAct,
  getCurrentAgenda,
  getTotalDoomInPlay,
} from "@/engine/queries";
import { canAdvanceAct } from "@/engine/helpers";
import { ArtDecoCorner, ClueChit, DoomChit } from "./ArkhamSymbols";
import { CardThumbnail } from "./CardVisual";

export function AgendaActPanel({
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

  return (
    <div className="flex flex-col gap-3">
      {/* Agenda */}
      {agenda && (
        <div className="arkham-panel rounded-xl p-3" style={{ borderColor: "rgba(196, 67, 83, 0.45)" }}>
          <ArtDecoCorner position="tl" />
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-display flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.16em] text-rose-300">
              <Flame className="h-3.5 w-3.5" /> Agenda {agenda.stage}a
            </span>
            <DoomChit value={totalDoom} max={doomThreshold} size="sm" testId="agenda-doom" />
          </div>
          <div className="flex gap-2.5">
            <div className="w-24 shrink-0">
              <CardThumbnail card={agenda} landscape onClick={() => onInspect(agenda)} className="w-full" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-arkham text-sm leading-tight text-[#f6e7c4]">{agenda.name}</div>
              <div className="mt-1 font-mono text-[10px] text-rose-200/80">
                Card: {state.scenario.agendaDoom} · Play: {totalDoom - state.scenario.agendaDoom}
              </div>
              {showAssist && (
                <div className="mt-1.5 flex items-center gap-1 font-mono text-[10px]">
                  <span className="text-amber-300">Doom:</span>
                  <button
                    onClick={() => dispatch({ type: "ASSIST_ADJUST_DOOM", delta: -1 })}
                    className="rounded border border-[#c9a24b]/40 p-0.5 text-amber-200 hover:bg-amber-900/40"
                  >
                    <Minus className="h-2.5 w-2.5" />
                  </button>
                  <button
                    onClick={() => dispatch({ type: "ASSIST_ADJUST_DOOM", delta: 1 })}
                    className="rounded border border-[#c9a24b]/40 p-0.5 text-amber-200 hover:bg-amber-900/40"
                  >
                    <Plus className="h-2.5 w-2.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
          {prevAgendas.length > 0 && (
            <div
              data-testid="prev-agendas-row"
              className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-rose-400/20 pt-2"
            >
              <span className="font-display text-[9px] font-bold uppercase tracking-wider text-rose-300/80">
                Prev:
              </span>
              {prevAgendas.map((ag, i) => {
                const st = ag.stage ?? i + 1;
                return (
                  <button
                    key={ag.code}
                    type="button"
                    data-testid={`prev-agenda-${st}`}
                    title={`View Agenda ${st}b: ${ag.back_name || ag.name}`}
                    onClick={() => onInspect(ag, { defaultBack: true })}
                    className="inline-flex items-center gap-1 rounded border border-rose-400/40 bg-[#2b1015]/80 px-1.5 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-rose-200 transition hover:border-rose-300 hover:bg-[#3f161e]"
                  >
                    <History className="h-2.5 w-2.5" /> Agenda {st}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Act */}
      {act && (
        <div className="arkham-panel rounded-xl p-3" style={{ borderColor: "rgba(92, 214, 159, 0.38)" }}>
          <ArtDecoCorner position="tl" />
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="font-display flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-300">
              <Sparkles className="h-3.5 w-3.5" /> Act {act.stage}a
            </span>
            {act.canonicalCode === "01148" ? (
              <ClueChit value={state.scenario.actClues} max={2 * state.investigators.length} size="sm" />
            ) : clueThreshold !== null ? (
              <ClueChit value={totalClues} max={clueThreshold} size="sm" />
            ) : act.canonicalCode === "01123" ? (
              <ClueChit value={totalClues} max={2 * state.investigators.length} size="sm" />
            ) : (
              <span className="rounded-sm border border-emerald-400/45 bg-emerald-950/60 px-1.5 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-emerald-200">
                Objective
              </span>
            )}
          </div>
          <div className="flex gap-2.5">
            <div className="w-24 shrink-0">
              <CardThumbnail card={act} landscape onClick={() => onInspect(act)} className="w-full" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-arkham text-sm leading-tight text-[#f6e7c4]">{act.name}</div>
              <div className="mt-1 text-[11px] italic text-emerald-200/80">
                {actCheck.can ? "Ready to advance!" : actCheck.reason || "Objective active"}
              </div>
            </div>
          </div>
          {actCheck.can && !state.pendingPrompt && (
            <button
              onClick={() =>
                dispatch({
                  type: "ACTION_ADVANCE_ACT",
                  investigatorId: state.activeInvestigatorId,
                })
              }
              data-testid="advance-act-btn"
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-300/70 bg-gradient-to-b from-[#256b52] to-[#123c2d] py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#e6fff4] shadow hover:brightness-110"
            >
              <ArrowUpCircle className="h-4 w-4" />
              {act.canonicalCode === "01123" ? "Draw Cultist" : "Advance Act!"}
            </button>
          )}
          {prevActs.length > 0 && (
            <div
              data-testid="prev-acts-row"
              className="mt-2.5 flex flex-wrap items-center gap-1 border-t border-emerald-400/20 pt-2"
            >
              <span className="font-display text-[9px] font-bold uppercase tracking-wider text-emerald-300/80">
                Prev:
              </span>
              {prevActs.map((ac, i) => {
                const st = ac.stage ?? i + 1;
                return (
                  <button
                    key={ac.code}
                    type="button"
                    data-testid={`prev-act-${st}`}
                    title={`View Act ${st}b: ${ac.back_name || ac.name}`}
                    onClick={() => onInspect(ac, { defaultBack: true })}
                    className="inline-flex items-center gap-1 rounded border border-emerald-400/40 bg-[#0d2d22]/80 px-1.5 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-emerald-200 transition hover:border-emerald-300 hover:bg-[#154534]"
                  >
                    <History className="h-2.5 w-2.5" /> Act {st}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Scenario Decks */}
      <div className="arkham-panel rounded-xl p-3 text-xs">
        <div className="mb-2 flex items-center gap-1.5 font-display text-[10px] font-bold uppercase tracking-[0.18em] text-[#d6b66f]">
          <Layers className="h-3.5 w-3.5" /> Scenario Decks
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-[#c9a24b]/25 bg-black/50 p-2 text-center">
            <div className="font-display text-[9px] uppercase tracking-wider text-[#a99a7e]">Encounter</div>
            <div className="font-mono text-lg font-bold text-[#f6e7c4]" data-testid="encounter-count">
              {state.scenario.encounterDeck.length}
            </div>
          </div>
          <div className="rounded-lg border border-[#c9a24b]/25 bg-black/50 p-2 text-center">
            <div className="font-display text-[9px] uppercase tracking-wider text-[#a99a7e]">Discard</div>
            <div className="font-mono text-lg font-bold text-[#cfc0a2]">
              {state.scenario.encounterDiscard.length}
            </div>
          </div>
        </div>
        {state.scenario.id === "arkham" && (
          <div className="mt-2 rounded-lg border border-purple-400/40 bg-[#2a153a]/60 p-2 text-center">
            <div className="font-display text-[9px] uppercase tracking-wider text-purple-200">Cultist Deck</div>
            <div className="font-mono text-base font-bold text-purple-100">
              {state.scenario.cultistDeck.length} / 5
            </div>
          </div>
        )}
        {state.scenario.victoryDisplay.length > 0 && (
          <div className="mt-2 rounded-lg border border-[#c9a24b]/40 bg-[#2c2111]/60 p-2">
            <div className="font-display text-[9px] font-bold uppercase tracking-wider text-[#efd084]">
              Victory Display
            </div>
            <div className="mt-1 space-y-0.5 text-[11px] text-[#f3e3be]">
              {state.scenario.victoryDisplay.map((v) => (
                <div key={v.code} className="flex justify-between gap-2">
                  <span className="truncate">{v.name}</span>
                  <span className="font-mono font-bold text-[#efd084]">V{v.victory}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
