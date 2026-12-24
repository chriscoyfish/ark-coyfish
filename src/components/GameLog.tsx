"use client";

import { useEffect, useRef, useState } from "react";
import { PanelRightClose } from "lucide-react";
import { GameState } from "@/engine/types";
import { toRoman } from "./ArkhamSymbols";

function journalAccent(category: string): string {
  switch (category) {
    case "phase":
      return "border-l-[#8c6514] bg-[#8c6514]/12";
    case "story":
      return "border-l-[#1f6b4b] bg-[#1f6b4b]/12";
    case "mythos":
      return "border-l-[#5c2a75] bg-[#5c2a75]/10";
    case "combat":
    case "damage":
      return "border-l-[#9b1c26] bg-[#9b1c26]/12";
    case "chaos":
      return "border-l-[#186073] bg-[#186073]/10";
    case "test":
      return "border-l-[#995c16] bg-[#995c16]/10";
    case "assist":
      return "border-l-[#5c2a75] bg-[#5c2a75]/8";
    default:
      return "border-l-[#735c3b]/60 bg-black/[0.04]";
  }
}

export function GameLog({
  state,
  onMinimize,
}: {
  state: GameState;
  onMinimize?: () => void;
}) {
  const [filter, setFilter] = useState<string>("all");
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [state.log.length]);

  const entries = state.log.filter((l) => filter === "all" || l.category === filter);

  return (
    <div
      data-testid="chronicle-log"
      className="arkham-parchment flex h-80 flex-col rounded-xl p-4 xl:h-full xl:max-h-[680px]"
    >
      <div className="mb-3 border-b-2 border-double border-[#78572b]/55 pb-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-arkham text-xl leading-none text-[#24180e]">
            Round {toRoman(state.round)} Chronicle
          </h3>
          <div className="flex items-center gap-1.5">
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="rounded border border-[#78572b]/50 bg-[#efe4ca] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#3a2815] focus:outline-none"
            >
              <option value="all">All ({state.log.length})</option>
              <option value="phase">Phases</option>
              <option value="action">Actions</option>
              <option value="test">Tests</option>
              <option value="chaos">Chaos</option>
              <option value="combat">Combat</option>
              <option value="mythos">Mythos</option>
              <option value="story">Story</option>
            </select>
            {onMinimize && (
              <button
                type="button"
                data-testid="minimize-chronicle-btn"
                onClick={onMinimize}
                title="Minimize Chronicle Log"
                aria-label="Minimize Chronicle Log"
                className="rounded border border-[#78572b]/50 bg-[#efe4ca] p-1 text-[#3a2815] transition hover:bg-[#e5d4af]"
              >
                <PanelRightClose className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
        <p className="mt-0.5 text-xs italic text-[#5c4527]">
          {state.scenario.name} · {state.log.length} entries
        </p>
      </div>

      <div className="flex-1 space-y-1.5 overflow-y-auto pr-1">
        {entries.map((e) => (
          <div
            key={e.id}
            className={`rounded-r-md border-l-[3px] px-2.5 py-1.5 text-[13px] leading-snug text-[#231910] ${journalAccent(e.category)}`}
          >
            <div className="mb-0.5 flex items-center justify-between gap-1">
              <span className="font-display text-[8px] font-bold uppercase tracking-[0.16em] text-[#6d4f27]">
                {e.category}
              </span>
              <span className="font-mono text-[9px] font-semibold text-[#785a32]">
                R{toRoman(e.round)}
              </span>
            </div>
            <div className={e.category === "phase" ? "font-display text-xs font-bold text-[#2b1a0c]" : e.category === "story" ? "italic font-semibold text-[#173f2c]" : ""}>
              {e.message}
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
