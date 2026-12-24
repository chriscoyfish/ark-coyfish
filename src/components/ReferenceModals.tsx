"use client";

import { useState } from "react";
import { X, Search } from "lucide-react";
import { GameState } from "@/engine/types";
import { getScenarioReferenceLines } from "@/engine/chaosBag";
import { ArtDecoCorner, ArtDecoDivider, ChaosTokenBadge, formatArkhamText } from "./ArkhamSymbols";
import rulesExtract from "@/data/rulesExtract.json";

export function ChaosBagModal({ state, onClose }: { state: GameState; onClose: () => void }) {
  const refLines = getScenarioReferenceLines(state.scenario.id, state.difficulty);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="arkham-panel turn-stage-enter relative w-full max-w-lg rounded-2xl p-6" onClick={(e) => e.stopPropagation()}>
        <ArtDecoCorner position="tl" />
        <ArtDecoCorner position="tr" />
        <ArtDecoCorner position="bl" />
        <ArtDecoCorner position="br" />

        <button onClick={onClose} className="absolute right-3.5 top-3.5 rounded-full border border-[#c9a24b]/40 bg-black/60 p-1 text-[#e8d4a2] hover:border-[#e8c675]">
          <X className="h-4 w-4" />
        </button>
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

export function CampaignLogModal({ state, onClose }: { state: GameState; onClose: () => void }) {
  const cl = state.campaignLog;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="arkham-parchment turn-stage-enter relative w-full max-w-lg rounded-2xl p-6" onClick={(e) => e.stopPropagation()}>
        <button onClick={onClose} className="absolute right-3.5 top-3.5 rounded-full border border-[#78572b]/50 bg-[#e4d4b2] p-1 text-[#3a2815] hover:bg-[#d9c59d]">
          <X className="h-4 w-4" />
        </button>
        <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#78572b]">
          Night of the Zealot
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

          <div className="border-t border-[#78572b]/40 pt-3">
            <div className="mb-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#6d4f27]">
              Investigator Trauma &amp; XP
            </div>
            {state.investigators.map((i) => (
              <div key={i.id} className="flex justify-between py-0.5 font-mono text-xs text-[#2b1d10]">
                <span className="font-arkham text-sm font-bold">{i.name}</span>
                <span>
                  {i.xp} XP · Phys {i.physicalTrauma} · Ment {i.mentalTrauma}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RulesModal({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const items = (rulesExtract as Array<{ id: string; title: string; text: string }>).filter(
    (r) =>
      !query.trim() ||
      r.title.toLowerCase().includes(query.toLowerCase()) ||
      r.text.toLowerCase().includes(query.toLowerCase())
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="arkham-panel turn-stage-enter relative flex max-h-[82vh] w-full max-w-2xl flex-col rounded-2xl p-6" onClick={(e) => e.stopPropagation()}>
        <ArtDecoCorner position="tl" />
        <ArtDecoCorner position="tr" />
        <ArtDecoCorner position="bl" />
        <ArtDecoCorner position="br" />

        <button onClick={onClose} className="absolute right-3.5 top-3.5 rounded-full border border-[#c9a24b]/40 bg-black/60 p-1 text-[#e8d4a2] hover:border-[#e8c675]">
          <X className="h-4 w-4" />
        </button>
        <h3 className="font-arkham text-2xl text-[#faf0d7]">Rules Reference</h3>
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
