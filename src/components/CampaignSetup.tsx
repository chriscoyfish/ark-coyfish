"use client";

import { useState } from "react";
import { Loader2, Play, ShieldAlert, CheckCircle2, RotateCcw, Search, ExternalLink, Sparkles } from "lucide-react";
import { CampaignId, Difficulty, LoadedDeck, ScenarioId } from "@/engine/types";
import { CHAOS_BAGS, CURATED_DECK_PRESETS } from "@/data/notzData";
import { DWL_CHAOS_BAGS, DWL_SCENARIO_META, DWL_SCENARIO_ORDER, POPULAR_INDIVIDUAL_DECKS } from "@/data/dwlData";
import {
  AgilityGlyph,
  ArtDecoCorner,
  ArtDecoDivider,
  ChaosTokenBadge,
  CombatGlyph,
  FACTION_THEME,
  HealthChit,
  IntellectGlyph,
  SanityChit,
  WillpowerGlyph,
} from "./ArkhamSymbols";
import { CardThumbnail } from "./CardVisual";

export function CampaignSetup({
  onStart,
  hasSavedGame,
  savedSummary,
  onResume,
  onDiscardSave,
}: {
  onStart: (params: {
    deck1: LoadedDeck;
    deck2: LoadedDeck;
    difficulty: Difficulty;
    leadInvestigatorId: "inv1" | "inv2";
    startScenarioId: ScenarioId;
    mode: "campaign" | "standalone";
  }) => void;
  hasSavedGame: boolean;
  savedSummary?: string;
  onResume: () => void;
  onDiscardSave: () => void;
}) {
  const [url1, setUrl1] = useState("https://arkhamdb.com/deck/view/6515017");
  const [url2, setUrl2] = useState("https://arkhamdb.com/decklist/view/21596");
  const [deck1, setDeck1] = useState<LoadedDeck | null>(null);
  const [deck2, setDeck2] = useState<LoadedDeck | null>(null);
  const [loading1, setLoading1] = useState(false);
  const [loading2, setLoading2] = useState(false);
  const [error1, setError1] = useState<string | null>(null);
  const [error2, setError2] = useState<string | null>(null);
  const [campaignId, setCampaignId] = useState<CampaignId>("notz");
  const [difficulty, setDifficulty] = useState<Difficulty>("standard");
  const [lead, setLead] = useState<"inv1" | "inv2">("inv1");
  const [startScenario, setStartScenario] = useState<ScenarioId>("torch");

  function switchCampaign(next: CampaignId) {
    setCampaignId(next);
    setStartScenario(next === "dwl" ? "extracurricular_activity" : "torch");
  }

  async function fetchDeck(slot: 1 | 2, urlOverride?: string) {
    const targetUrl = (urlOverride ?? (slot === 1 ? url1 : url2)).trim();
    if (!targetUrl) return;
    if (slot === 1) {
      setLoading1(true);
      setError1(null);
    } else {
      setLoading2(true);
      setError2(null);
    }
    try {
      const res = await fetch(`/api/deck?url=${encodeURIComponent(targetUrl)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (slot === 1) setDeck1(data as LoadedDeck);
      else setDeck2(data as LoadedDeck);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load deck";
      if (slot === 1) setError1(msg);
      else setError2(msg);
    } finally {
      if (slot === 1) setLoading1(false);
      else setLoading2(false);
    }
  }

  async function applyPreset(presetUrl1: string, presetUrl2: string) {
    setUrl1(presetUrl1);
    setUrl2(presetUrl2);
    await fetchDeck(1, presetUrl1);
    await fetchDeck(2, presetUrl2);
  }

  const duplicateInvestigator =
    deck1 && deck2 && deck1.investigator.canonicalCode === deck2.investigator.canonicalCode;
  const canStart = Boolean(deck1 && deck2 && !duplicateInvestigator);

  return (
    <div className="min-h-screen pb-14">
      {/* ART DECO MASTHEAD */}
      <header className="relative border-b border-[#c9a24b]/30 bg-[#0b0907]/95">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/app-icon.svg"
              alt="Arkham Online"
              className="h-11 w-11 shrink-0 rounded-xl shadow-[0_0_18px_rgba(16,185,129,0.3)]"
            />
            <div>
              <h1 className="font-arkham text-2xl leading-none text-[#f6e7c4] sm:text-3xl">
                Arkham<span className="text-[#d9af52]">Online</span>
              </h1>
              <p className="mt-0.5 font-display text-[10px] uppercase tracking-[0.2em] text-[#a6967a]">
                The Card Game · Night of the Zealot &amp; Dunwich Legacy · 2-Handed Solo
              </p>
            </div>
          </div>

          <div className="hidden items-center gap-3 text-xs italic text-[#b9aa8e] sm:flex">
            <span className="rounded-sm border border-[#c9a24b]/35 bg-black/45 px-2.5 py-1 font-display text-[10px] not-italic font-bold uppercase tracking-[0.16em] text-[#e8c675]">
              Full Rules Engine
            </span>
            <span>ark.coyfish.tech</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 pt-6 sm:px-6">
        {/* Intro Heading */}
        <div className="text-center">
          <p className="font-story mx-auto max-w-3xl text-lg italic text-[#cfc0a2]">
            {campaignId === "dwl" ? (
              <>
                Investigate Miskatonic University, infiltrate the Clover Club, and pursue the horrors of{" "}
                <span className="text-[#f0cd7e]">The Dunwich Legacy</span> through all eight scenarios.
              </>
            ) : (
              <>
                Open the ArkhamDB archives, assemble two investigator dossiers, and play through{" "}
                <span className="text-[#f0cd7e]">The Gathering</span>,{" "}
                <span className="text-[#f0cd7e]">The Midnight Masks</span>, and{" "}
                <span className="text-[#f0cd7e]">The Devourer Below</span>.
              </>
            )}
          </p>
          <div className="mt-4 inline-flex rounded-xl border border-[#c9a24b]/40 bg-black/55 p-1 shadow-lg">
            <button
              type="button"
              data-testid="campaign-btn-notz"
              onClick={() => switchCampaign("notz")}
              className={`rounded-lg px-4 py-2 font-display text-xs font-bold uppercase tracking-[0.14em] transition ${
                campaignId === "notz"
                  ? "bg-gradient-to-b from-[#e4be6a] to-[#a97b28] text-[#140e07] shadow"
                  : "text-[#cbb995] hover:text-[#faf0d7]"
              }`}
            >
              Night of the Zealot (3)
            </button>
            <button
              type="button"
              data-testid="campaign-btn-dwl"
              onClick={() => switchCampaign("dwl")}
              className={`rounded-lg px-4 py-2 font-display text-xs font-bold uppercase tracking-[0.14em] transition ${
                campaignId === "dwl"
                  ? "bg-gradient-to-b from-[#256b52] to-[#123c2d] text-[#e6fff4] shadow"
                  : "text-[#cbb995] hover:text-[#faf0d7]"
              }`}
            >
              The Dunwich Legacy (8)
            </button>
          </div>
        </div>

        {/* Resume Saved Campaign Banner */}
        {hasSavedGame && (
          <div className="arkham-panel flex flex-col items-center justify-between gap-3 rounded-xl px-5 py-4 sm:flex-row">
            <ArtDecoCorner position="tl" />
            <ArtDecoCorner position="br" />
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full border border-[#c9a24b]/50 bg-[#2b2113] text-[#e8c675]">
                <RotateCcw className="h-4 w-4" />
              </div>
              <div>
                <div className="font-arkham text-base text-[#f6e7c4]">Saved Case File Found</div>
                <div className="font-mono text-xs text-[#b9aa8e]">{savedSummary}</div>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={onResume}
                className="rounded-lg border border-[#d6ae55]/70 bg-gradient-to-b from-[#664b19] to-[#3a280b] px-4 py-2 font-display text-xs font-bold uppercase tracking-widest text-[#fff1cf] shadow hover:from-[#7a5b20]"
              >
                Resume Campaign
              </button>
              <button
                onClick={onDiscardSave}
                className="rounded-lg border border-rose-500/45 bg-rose-950/50 px-3 py-2 font-display text-[11px] font-bold uppercase tracking-wider text-rose-200 hover:bg-rose-900/60"
              >
                Delete Save
              </button>
            </div>
          </div>
        )}

        {/* Curated Deck Presets */}
        <section className="arkham-panel rounded-2xl p-5">
          <ArtDecoCorner position="tl" />
          <ArtDecoCorner position="tr" />
          <ArtDecoDivider label="Curated ArkhamDB Deck Pairs" />
          <div className="mt-3.5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {CURATED_DECK_PRESETS.map((p) => {
              const featured = p.id === "daniela-rex";
              return (
                <button
                  key={p.id}
                  data-testid={`preset-${p.id}`}
                  onClick={() => applyPreset(p.url1, p.url2)}
                  className={`group rounded-xl border p-3.5 text-left transition-all ${
                    featured
                      ? "border-emerald-400/65 bg-gradient-to-br from-[#0e261c]/85 to-black/65 hover:border-[#f0cd7e]"
                      : "border-[#c9a24b]/30 bg-black/45 hover:border-[#e6c26e]/80 hover:bg-[#1a150f]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-arkham text-base leading-snug text-[#f3e3be] group-hover:text-[#ffe8ab]">
                      {p.label}
                    </div>
                    {featured && (
                      <Sparkles className="h-4 w-4 shrink-0 text-emerald-300" />
                    )}
                  </div>
                  <div className="mt-1 text-xs italic text-[#b9aa8e]">{p.description}</div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Dual Investigator Dossiers */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {[
            {
              slot: 1 as const,
              label: "Investigator I",
              url: url1,
              setUrl: setUrl1,
              deck: deck1,
              loading: loading1,
              error: error1,
            },
            {
              slot: 2 as const,
              label: "Investigator II",
              url: url2,
              setUrl: setUrl2,
              deck: deck2,
              loading: loading2,
              error: error2,
            },
          ].map((s) => {
            const theme = s.deck ? FACTION_THEME[s.deck.investigator.faction_code] : null;
            const isLead = (lead === "inv1" && s.slot === 1) || (lead === "inv2" && s.slot === 2);
            return (
              <section
                key={s.slot}
                className="arkham-panel relative flex flex-col gap-4 overflow-hidden rounded-2xl p-5"
                style={theme ? { borderColor: theme.border } : undefined}
              >
                <ArtDecoCorner position="tl" />
                <ArtDecoCorner position="tr" />
                <ArtDecoCorner position="bl" />
                <ArtDecoCorner position="br" />

                {theme && (
                  <div
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background: `radial-gradient(ellipse 65% 80% at 10% 35%, ${theme.glow}, transparent 65%)`,
                    }}
                  />
                )}

                <div className="relative z-10 flex flex-col gap-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-arkham text-xl text-[#f6e7c4]">{s.label}</h2>
                    <button
                      onClick={() => setLead(s.slot === 1 ? "inv1" : "inv2")}
                      className={`rounded-sm border px-3 py-1 font-display text-[10px] font-bold uppercase tracking-[0.16em] transition ${
                        isLead
                          ? "border-[#e4be6a]/80 bg-gradient-to-b from-[#e4be6a] to-[#b28430] text-[#140e07]"
                          : "border-[#c9a24b]/35 bg-black/45 text-[#cbb995] hover:border-[#e6c26e]"
                      }`}
                    >
                      {isLead ? "★ Lead Investigator" : "Set as Lead"}
                    </button>
                  </div>

                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#b89a5a]" />
                      <input
                        type="text"
                        value={s.url}
                        onChange={(e) => s.setUrl(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && fetchDeck(s.slot)}
                        placeholder="https://arkhamdb.com/decklist/view/1"
                        data-testid={`deck-input-${s.slot}`}
                        className="w-full rounded-lg border border-[#c9a24b]/35 bg-[#14100d] py-2 pl-9 pr-3 font-mono text-xs text-[#f5e8cc] placeholder:text-[#7c6f59] focus:border-[#e6c26e] focus:outline-none focus:ring-1 focus:ring-[#e6c26e]/50"
                      />
                    </div>
                    <button
                      onClick={() => fetchDeck(s.slot)}
                      disabled={s.loading}
                      data-testid={`deck-load-${s.slot}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#d6ae55]/70 bg-gradient-to-b from-[#664b19] to-[#3a280b] px-4 py-2 font-display text-xs font-bold uppercase tracking-widest text-[#fff1cf] shadow hover:from-[#7a5b20] disabled:opacity-50"
                    >
                      {s.loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Load"}
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="font-display text-[9px] font-bold uppercase tracking-[0.16em] text-[#a99a7e]">
                      Popular Investigators &amp; Decks
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {POPULAR_INDIVIDUAL_DECKS.map((d) => {
                        const dt = FACTION_THEME[d.faction] || FACTION_THEME.neutral;
                        const active = s.url.trim() === d.url;
                        return (
                          <button
                            key={`${s.slot}_${d.id}`}
                            type="button"
                            data-testid={`popular-deck-${s.slot}-${d.id}`}
                            disabled={s.loading}
                            onClick={() => {
                              s.setUrl(d.url);
                              fetchDeck(s.slot, d.url);
                            }}
                            title={`${d.investigatorName} — ${d.name} (${d.tag})`}
                            className={`rounded-md border px-2 py-1 text-[10px] font-semibold transition disabled:opacity-50 ${
                              active
                                ? "ring-1 ring-[#f0cd7e] brightness-125"
                                : "hover:brightness-115"
                            }`}
                            style={{
                              borderColor: d.featured ? "rgba(52, 211, 153, 0.75)" : dt.border,
                              background: d.featured ? "rgba(14, 46, 34, 0.85)" : dt.badgeBg,
                              color: d.featured ? "#d1fae5" : dt.text,
                            }}
                          >
                            {d.featured ? "★ " : ""}
                            {d.investigatorName.split(" ")[0]} ({d.tag.split("·").pop()?.trim() || d.investigatorCode})
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {s.error && (
                    <div className="flex items-start gap-2 rounded-lg border border-rose-400/50 bg-[#3a0f16]/90 p-3 text-xs text-rose-100">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                      <span>{s.error}</span>
                    </div>
                  )}

                  {s.deck ? (
                    <DeckPreviewCard deck={s.deck} slot={s.slot} />
                  ) : (
                    <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-[#c9a24b]/25 bg-black/30 p-5 text-center text-sm italic text-[#9e9076]">
                      Paste any published ArkhamDB decklist URL (e.g. arkhamdb.com/decklist/view/1) or shared deck URL and click Load.
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        {duplicateInvestigator && (
          <div className="rounded-xl border border-amber-400/55 bg-[#36240c]/85 p-3 text-center text-sm text-amber-100">
            Both decks use the same investigator ({deck1?.investigator.name}). Official rules require two different investigators.
          </div>
        )}

        {/* Scenario Dossier & Campaign Launch Bar */}
        <section className="arkham-panel grid grid-cols-1 gap-6 rounded-2xl p-5 md:grid-cols-3">
          <ArtDecoCorner position="tl" />
          <ArtDecoCorner position="tr" />
          <ArtDecoCorner position="bl" />
          <ArtDecoCorner position="br" />

          {/* Difficulty & Chaos Bag */}
          <div>
            <span className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-[#c9ae74]">
              Chaos Bag Difficulty
            </span>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {(["easy", "standard", "hard", "expert"] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  onClick={() => setDifficulty(d)}
                  className={`rounded-md py-1.5 font-display text-[10px] font-bold uppercase tracking-wider transition ${
                    difficulty === d
                      ? "bg-gradient-to-b from-[#e4be6a] to-[#b28430] text-[#140e07] shadow"
                      : "border border-[#c9a24b]/30 bg-black/50 text-[#cbb995] hover:border-[#c9a24b]/70"
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-1">
              {(campaignId === "dwl" ? DWL_CHAOS_BAGS[difficulty] : CHAOS_BAGS[difficulty]).map((tok, idx) => (
                <ChaosTokenBadge key={`${tok}_${idx}`} token={tok as never} size="xs" />
              ))}
            </div>
          </div>

          {/* Starting Scenario */}
          <div>
            <span className="font-display text-[10px] font-bold uppercase tracking-[0.2em] text-[#c9ae74]">
              Scenario Dossier · {campaignId === "dwl" ? "Dunwich Legacy" : "Night of the Zealot"}
            </span>
            <div className="mt-2 flex max-h-48 flex-col gap-1.5 overflow-y-auto pr-1">
              {campaignId === "notz"
                ? (
                    [
                      { id: "torch", label: "Full Campaign (Starts: I. The Gathering)" },
                      { id: "arkham", label: "Standalone Jump: II. The Midnight Masks" },
                      { id: "tentacles", label: "Standalone Jump: III. The Devourer Below" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      data-testid={`scenario-btn-${opt.id}`}
                      onClick={() => setStartScenario(opt.id)}
                      className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                        startScenario === opt.id
                          ? "border-[#e2be71]/70 bg-gradient-to-r from-[#2e2314] to-[#17120c] text-[#f8e8c1]"
                          : "border-[#c9a24b]/20 bg-black/40 text-[#b4a487] hover:border-[#c9a24b]/50"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))
                : DWL_SCENARIO_ORDER.map((id) => {
                    const meta = DWL_SCENARIO_META[id];
                    const isStart = id === "extracurricular_activity" || id === "the_house_always_wins";
                    return (
                      <button
                        key={id}
                        data-testid={`scenario-btn-${id}`}
                        onClick={() => setStartScenario(id)}
                        className={`rounded-lg border px-3 py-1.5 text-left text-xs font-semibold transition ${
                          startScenario === id
                            ? "border-emerald-300/70 bg-gradient-to-r from-[#12382a] to-[#0c1d16] text-[#e6fff4]"
                            : "border-[#c9a24b]/20 bg-black/40 text-[#b4a487] hover:border-[#c9a24b]/50"
                        }`}
                      >
                        {isStart ? "Campaign Start · " : "Standalone · "}
                        {meta.header}: {meta.name}
                      </button>
                    );
                  })}
            </div>
          </div>

          {/* Start Button */}
          <div className="flex flex-col items-stretch justify-center gap-3">
            <button
              onClick={() =>
                canStart &&
                onStart({
                  deck1: deck1!,
                  deck2: deck2!,
                  difficulty,
                  leadInvestigatorId: lead,
                  startScenarioId: startScenario,
                  mode:
                    startScenario === "torch" ||
                    startScenario === "extracurricular_activity" ||
                    startScenario === "the_house_always_wins"
                      ? "campaign"
                      : "standalone",
                })
              }
              disabled={!canStart}
              data-testid="start-campaign-btn"
              className="font-display flex items-center justify-center gap-2 rounded-xl border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-6 py-4 text-lg font-bold tracking-[0.12em] text-[#140e07] shadow-xl shadow-black/60 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Play className="h-5 w-5 fill-current" />
              {campaignId === "dwl" ? "Enter Dunwich" : "Enter Arkham"}
            </button>
            <p className="text-center font-mono text-[11px] text-[#a99a7e]">
              {canStart
                ? `Ready: ${deck1?.investigator.name} & ${deck2?.investigator.name} (${difficulty})`
                : "Load two different investigator decks to begin."}
            </p>
          </div>
        </section>
      </main>

      <footer className="mx-auto mt-14 max-w-7xl border-t border-[#c9a24b]/20 px-4 pt-6 text-center text-xs italic text-[#8a7c64] sm:px-6">
        ArkhamOnline · Card data &amp; artwork served via the public{" "}
        <a href="https://arkhamdb.com" target="_blank" rel="noreferrer" className="text-[#d6b267] hover:underline">
          ArkhamDB API
        </a>
        . Arkham Horror: The Card Game is © Fantasy Flight Games.
      </footer>
    </div>
  );
}

function DeckPreviewCard({ deck, slot }: { deck: LoadedDeck; slot: 1 | 2 }) {
  const inv = deck.investigator;
  const theme = FACTION_THEME[inv.faction_code] || FACTION_THEME.neutral;
  const coveragePct = deck.cardSupport.total
    ? Math.round(((deck.cardSupport.scripted + deck.cardSupport.autoParsed) / deck.cardSupport.total) * 100)
    : 100;

  return (
    <div className="flex flex-col gap-3" data-testid={`deck-preview-${slot}`}>
      <div className="flex flex-col gap-3.5 sm:flex-row">
        <div className="w-full shrink-0 sm:w-44">
          <CardThumbnail card={inv} landscape className="w-full" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="rounded-sm border px-2 py-0.5 font-display text-[10px] font-bold uppercase tracking-[0.16em]"
                style={{
                  background: theme.badgeBg,
                  borderColor: theme.border,
                  color: theme.text,
                }}
              >
                {theme.name}
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Loaded
              </span>
              <a
                href={deck.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#d9b66b] hover:underline"
              >
                #{deck.id} <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <h3 className="font-arkham mt-1.5 truncate text-2xl text-[#faf0d7]">{inv.name}</h3>
            <p className="truncate text-sm italic text-[#cfc0a2]">{deck.name}</p>
          </div>

          {/* Authentic Arkham Stat Strip */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span title="Willpower" className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/30 bg-black/60 px-2 py-0.5 font-mono text-xs font-bold text-[#e9dfc9]">
              <WillpowerGlyph className="h-4 w-4 text-purple-300" /> {inv.skill_willpower}
            </span>
            <span title="Intellect" className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/30 bg-black/60 px-2 py-0.5 font-mono text-xs font-bold text-[#e9dfc9]">
              <IntellectGlyph className="h-4 w-4 text-amber-300" /> {inv.skill_intellect}
            </span>
            <span title="Combat" className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/30 bg-black/60 px-2 py-0.5 font-mono text-xs font-bold text-[#e9dfc9]">
              <CombatGlyph className="h-4 w-4 text-rose-300" /> {inv.skill_combat}
            </span>
            <span title="Agility" className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/30 bg-black/60 px-2 py-0.5 font-mono text-xs font-bold text-[#e9dfc9]">
              <AgilityGlyph className="h-4 w-4 text-emerald-300" /> {inv.skill_agility}
            </span>
            <HealthChit value={inv.health ?? 6} size="sm" />
            <SanityChit value={inv.sanity ?? 6} size="sm" />
          </div>
        </div>
      </div>

      {/* Automation coverage badge */}
      <div className="flex items-center justify-between rounded-lg border border-[#c9a24b]/25 bg-black/45 px-3 py-1.5 font-mono text-[11px]">
        <span className="text-[#b9aa8e]">
          Rules Support: <b className="text-emerald-300">{deck.cardSupport.scripted} scripted</b>
          {deck.cardSupport.autoParsed > 0 && (
            <>, <b className="text-amber-300">{deck.cardSupport.autoParsed} auto</b></>
          )}
          {deck.cardSupport.manualAssist > 0 && (
            <>, <b className="text-stone-300">{deck.cardSupport.manualAssist} assist</b></>
          )}
        </span>
        <span className="font-bold text-[#efd084]">{coveragePct}% auto</span>
      </div>

      {/* Scrollable compact decklist */}
      <div className="max-h-40 overflow-y-auto rounded-lg border border-[#c9a24b]/20 bg-black/40 p-2.5">
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {deck.entries.map((e) => (
            <div
              key={e.card.code}
              className="flex items-center justify-between rounded px-1.5 py-0.5 text-xs hover:bg-white/5"
            >
              <span className="truncate text-[#ede4d1]">
                <span className="font-mono font-bold text-[#d9af52]">{e.quantity}×</span> {e.card.name}
                {e.card.xp ? <span className="ml-1 font-mono text-[10px] text-amber-300">({e.card.xp})</span> : null}
              </span>
              <span
                title={e.supportTier}
                className={`ml-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                  e.supportTier === "scripted"
                    ? "bg-emerald-400"
                    : e.supportTier === "autoParsed"
                    ? "bg-amber-400"
                    : "bg-stone-500"
                }`}
              />
            </div>
          ))}
        </div>
      </div>

      {deck.warnings.length > 0 && (
        <div className="space-y-0.5 text-[11px] italic text-amber-200/90">
          {deck.warnings.map((w, i) => (
            <div key={i}>• {w}</div>
          ))}
        </div>
      )}
    </div>
  );
}
