"use client";

import { Undo2, BookOpen, ScrollText, Wrench, RotateCcw, Sparkles, PanelRightClose, PanelRightOpen } from "lucide-react";
import { GameState, PhaseId } from "@/engine/types";
import { toRoman } from "./ArkhamSymbols";

const PHASES: Array<{ id: PhaseId; label: string }> = [
  { id: "mythos", label: "Mythos" },
  { id: "investigation", label: "Investigation" },
  { id: "enemy", label: "Enemy" },
  { id: "upkeep", label: "Upkeep" },
];

export function TopBar({
  state,
  canUndo,
  showAssist,
  showChronicle,
  onUndo,
  onToggleAssist,
  onToggleChronicle,
  onOpenBag,
  onOpenCampaignLog,
  onOpenRules,
  onReset,
}: {
  state: GameState;
  canUndo: boolean;
  showAssist: boolean;
  showChronicle: boolean;
  onUndo: () => void;
  onToggleAssist: () => void;
  onToggleChronicle: () => void;
  onOpenBag: () => void;
  onOpenCampaignLog: () => void;
  onOpenRules: () => void;
  onReset: () => void;
}) {
  const vp = state.scenario.victoryDisplay.reduce((s, v) => s + v.victory, 0);

  return (
    <header className="arkham-panel relative z-30 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-2.5">
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/app-icon.svg"
          alt="Arkham Online"
          className="h-10 w-10 shrink-0 rounded-xl shadow-[0_0_16px_rgba(16,185,129,0.28)]"
        />
        <div>
          <div className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-[#c9ae74]">
            {state.scenario.header} · {state.difficulty.toUpperCase()}
          </div>
          <div className="font-arkham text-lg leading-tight text-[#f6e7c4]">
            {state.scenario.name}
          </div>
        </div>
        <span
          className="rounded-md border border-[#c9a24b]/45 bg-black/55 px-2.5 py-1 font-display text-xs font-bold tracking-wider text-[#efd084]"
          data-testid="round-badge"
        >
          Round {toRoman(state.round)}
        </span>
      </div>

      {/* Brass 4-Phase Stepper */}
      <div
        className="flex items-center gap-1 rounded-lg border border-[#c9a24b]/30 bg-black/55 p-1"
        data-testid="phase-indicator"
      >
        {PHASES.map((p) => {
          const active = state.phase === p.id;
          return (
            <span
              key={p.id}
              className={`rounded px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider transition ${
                active
                  ? p.id === "mythos"
                    ? "bg-gradient-to-b from-[#7f1d27] to-[#440c12] text-rose-100 shadow"
                    : p.id === "enemy"
                    ? "bg-gradient-to-b from-[#8f2d1e] to-[#4a140d] text-amber-100 shadow"
                    : p.id === "upkeep"
                    ? "bg-gradient-to-b from-[#1b4a78] to-[#0d253f] text-sky-100 shadow"
                    : "bg-gradient-to-b from-[#e4be6a] to-[#b28430] text-[#140e07] shadow"
                  : "text-[#8e8068]"
              }`}
            >
              {p.label}
            </span>
          );
        })}
      </div>

      {/* Brass Utility Controls */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          onClick={onOpenBag}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/40 bg-[#181410] px-2.5 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#e6c882] hover:border-[#e6c26e] hover:text-white"
          title="Chaos Bag & Scenario Reference"
        >
          <Sparkles className="h-3.5 w-3.5 text-[#d9af52]" /> Bag ({state.chaosBag.length})
        </button>
        <button
          onClick={onOpenCampaignLog}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/40 bg-[#181410] px-2.5 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#e6c882] hover:border-[#e6c26e] hover:text-white"
          title="Campaign Log & Victory Display"
        >
          <ScrollText className="h-3.5 w-3.5 text-emerald-400" /> VP {vp}
        </button>
        <button
          onClick={onOpenRules}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/40 bg-[#181410] px-2.5 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#e6c882] hover:border-[#e6c26e] hover:text-white"
          title="Rules Reference"
        >
          <BookOpen className="h-3.5 w-3.5 text-sky-300" /> Rules
        </button>
        <button
          type="button"
          data-testid="toggle-chronicle-btn"
          onClick={onToggleChronicle}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider transition ${
            showChronicle
              ? "border-[#e4be6a] bg-gradient-to-b from-[#664b19] to-[#3a280b] text-[#fff1cf]"
              : "border-[#c9a24b]/35 bg-[#181410] text-[#bcae92] hover:border-[#e6c26e]"
          }`}
          title={showChronicle ? "Minimize Chronicle Log" : "Show Chronicle Log"}
        >
          {showChronicle ? (
            <PanelRightClose className="h-3.5 w-3.5" />
          ) : (
            <PanelRightOpen className="h-3.5 w-3.5 text-[#d9af52]" />
          )}{" "}
          Chronicle ({state.log.length})
        </button>
        <button
          onClick={onToggleAssist}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider transition ${
            showAssist
              ? "border-[#e4be6a] bg-gradient-to-b from-[#664b19] to-[#3a280b] text-[#fff1cf]"
              : "border-[#c9a24b]/35 bg-[#181410] text-[#bcae92] hover:border-[#e6c26e]"
          }`}
          title="Toggle Tabletop Assist manual counters"
        >
          <Wrench className="h-3.5 w-3.5" /> Assist
        </button>
        <button
          onClick={onUndo}
          disabled={!canUndo}
          className="inline-flex items-center rounded-lg border border-[#c9a24b]/35 bg-[#181410] p-1.5 text-[#e6c882] hover:border-[#e6c26e] disabled:opacity-30"
          title="Undo last action"
        >
          <Undo2 className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={onReset}
          className="inline-flex items-center rounded-lg border border-rose-500/40 bg-[#2a1013] p-1.5 text-rose-200 hover:bg-rose-900/60"
          title="Return to Setup"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
}
