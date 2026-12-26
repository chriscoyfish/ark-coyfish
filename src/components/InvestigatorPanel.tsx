"use client";

import {
  AlertTriangle,
  Coins,
  Eye,
  Search,
  Layers,
  Swords,
  Wind,
  Zap,
  SkipForward,
  Plus,
  Minus,
} from "lucide-react";
import { ArkhamCard, CardInstance, GameAction, GameState, InvestigatorState } from "@/engine/types";
import {
  canPlayCardNow,
  getEffectiveSkill,
  getEnemiesAtLocation,
  getEnemyEvade,
  getEnemyFight,
  getEnemyMaxHealth,
  getEngagedReadyEnemies,
  getInvestigatorMaxHandSize,
  getInvestigatorMaxHealth,
  getInvestigatorMaxSanity,
  getLocation,
  getPlayCost,
  getSlotLimits,
  getSlotUsage,
  hasTrait,
  isCardPlayableFast,
  isMassive,
} from "@/engine/queries";
import {
  AgilityGlyph,
  ArtDecoCorner,
  ArtDecoDivider,
  ClueChit,
  CombatGlyph,
  FACTION_THEME,
  HealthChit,
  IntellectGlyph,
  ResourceChit,
  SanityChit,
  SkullTokenSvg,
  WillpowerGlyph,
} from "./ArkhamSymbols";
import { CardThumbnail } from "./CardVisual";

export function InvestigatorPanel({
  state,
  inv,
  showAssist,
  dispatch,
  onInspect,
  onOpenPile,
}: {
  state: GameState;
  inv: InvestigatorState;
  showAssist: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onOpenPile: (invId: string, pile: "deck" | "discard") => void;
}) {
  const isActive = state.phase === "investigation" && state.activeInvestigatorId === inv.id && !inv.eliminated;
  const canAct = isActive && !state.pendingPrompt && !inv.turnEnded && inv.actionsRemaining > 0;
  const loc = getLocation(state, inv.locationId);
  const readyEngaged = getEngagedReadyEnemies(state, inv.id);
  const hasAoO = readyEngaged.length > 0;
  const engagedEnemies = state.enemies.filter((e) => e.engagedWith === inv.id || (isMassive(e) && e.locationId === inv.locationId));
  const enemiesHere = getEnemiesAtLocation(state, inv.locationId);
  const otherEnemiesHere = enemiesHere.filter((e) => !engagedEnemies.some((ee) => ee.uid === e.uid));
  const hasWendysAmulet = inv.assets.some((a) => a.card.canonicalCode === "01014");
  const topDiscardEvent = hasWendysAmulet
    ? [...inv.discard].reverse().find((c) => c.card.type_code === "event")
    : undefined;
  const theme = FACTION_THEME[inv.card.faction_code] || FACTION_THEME.neutral;
  const maxHp = getInvestigatorMaxHealth(inv);
  const maxSan = getInvestigatorMaxSanity(inv);
  const limits = getSlotLimits(inv);
  const usage = getSlotUsage(inv);
  const isLead = state.leadInvestigatorId === inv.id;

  const canSkidsFast =
    inv.card.canonicalCode === "01003" &&
    isActive &&
    !inv.skidsUsedThisTurn &&
    inv.resources >= 2 &&
    !state.pendingPrompt;
  const canPeteFast =
    inv.card.canonicalCode === "02005" &&
    !inv.eliminated &&
    !inv.peteUsedThisRound &&
    inv.hand.length > 0 &&
    inv.assets.some((a) => a.exhausted) &&
    !state.pendingPrompt;

  return (
    <section
      data-testid={`inv-panel-${inv.id}`}
      className={`arkham-panel relative flex flex-col gap-3.5 overflow-hidden rounded-2xl p-4 transition ${
        inv.eliminated
          ? "opacity-50 grayscale"
          : isActive
          ? "ring-2 ring-[#e2bd6b]/85 shadow-2xl shadow-black/80"
          : ""
      }`}
      style={{
        borderColor: isActive ? "#e2bd6b" : theme.border,
      }}
    >
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      {/* Faction Ambient Glow */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(ellipse 65% 80% at 8% 18%, ${theme.glow}, transparent 65%)`,
        }}
      />

      <div className="relative z-10 flex flex-col gap-3.5">
        {/* Header Row */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="w-36 shrink-0 sm:w-40">
            <CardThumbnail card={inv.card} landscape onClick={() => onInspect(inv.card)} className="w-full" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="h-2 w-2 rotate-45"
                style={{ background: theme.primary, boxShadow: `0 0 8px ${theme.primary}` }}
              />
              <span
                className="rounded-sm border px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-[0.16em]"
                style={{
                  background: theme.badgeBg,
                  borderColor: theme.border,
                  color: theme.text,
                }}
              >
                {theme.name}
              </span>
              {isLead && (
                <span className="rounded-sm border border-[#e4be6a]/70 bg-gradient-to-b from-[#e4be6a] to-[#b28430] px-1.5 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-[#140e07]">
                  ★ Lead
                </span>
              )}
              {isActive && (
                <span className="rounded-sm border border-emerald-300/60 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-1.5 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-emerald-100">
                  Active
                </span>
              )}
              {inv.eliminated && (
                <span className="rounded-sm border border-rose-400/60 bg-[#7a131e] px-1.5 py-0.5 font-display text-[9px] font-bold uppercase text-rose-100">
                  {inv.eliminatedReason?.toUpperCase()}
                </span>
              )}
            </div>

            <h3 className="font-arkham mt-1 truncate text-xl text-[#faf0d7]">{inv.name}</h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[#bcae92]">
              <span>📍 {loc?.card.name || "?"}</span>
              <button
                type="button"
                data-testid={`${inv.id}-deck-btn`}
                onClick={() => onOpenPile(inv.id, "deck")}
                title="View remaining cards in deck (sorted alphabetically)"
                className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/35 bg-black/50 px-1.5 py-0.5 text-[10px] font-medium text-[#e9dfc9] transition hover:border-[#e4be6a] hover:bg-[#2a2010] hover:text-white"
              >
                <Layers className="h-3 w-3 text-[#d9af52]" />
                <span>Deck {inv.deck.length}</span>
              </button>
              <button
                type="button"
                data-testid={`${inv.id}-discard-btn`}
                onClick={() => onOpenPile(inv.id, "discard")}
                title="View discard pile"
                className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/35 bg-black/50 px-1.5 py-0.5 text-[10px] font-medium text-[#e9dfc9] transition hover:border-[#e4be6a] hover:bg-[#2a2010] hover:text-white"
              >
                <Eye className="h-3 w-3 text-[#d9af52]" />
                <span>Discard {inv.discard.length}</span>
              </button>
              {inv.xp > 0 && <span className="font-bold text-[#f0cd7e]">· {inv.xp} XP</span>}
            </div>

            {/* Physical Cardboard Token Chits */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <HealthChit value={inv.damage} max={maxHp} size="sm" testId={`${inv.id}-hp`} />
              <SanityChit value={inv.horror} max={maxSan} size="sm" testId={`${inv.id}-sanity`} />
              <ResourceChit value={inv.resources} size="sm" testId={`${inv.id}-resources`} />
              <ClueChit value={inv.clues} size="sm" testId={`${inv.id}-clues`} />
            </div>

            {/* Authentic Modified Skill Glyphs */}
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span title="Willpower" className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/25 bg-black/55 px-2 py-0.5 font-mono text-[11px] font-bold text-[#e9dfc9]">
                <WillpowerGlyph className="h-4 w-4 text-purple-300" /> {getEffectiveSkill(state, inv, "willpower")}
              </span>
              <span title="Intellect" className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/25 bg-black/55 px-2 py-0.5 font-mono text-[11px] font-bold text-[#e9dfc9]">
                <IntellectGlyph className="h-4 w-4 text-amber-300" /> {getEffectiveSkill(state, inv, "intellect")}
              </span>
              <span title="Combat" className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/25 bg-black/55 px-2 py-0.5 font-mono text-[11px] font-bold text-[#e9dfc9]">
                <CombatGlyph className="h-4 w-4 text-rose-300" /> {getEffectiveSkill(state, inv, "combat")}
              </span>
              <span title="Agility" className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/25 bg-black/55 px-2 py-0.5 font-mono text-[11px] font-bold text-[#e9dfc9]">
                <AgilityGlyph className="h-4 w-4 text-emerald-300" /> {getEffectiveSkill(state, inv, "agility")}
              </span>
            </div>
          </div>
        </div>

        {/* Actions Tracker & Basic Action Toolbar */}
        {isActive && (
          <div className="rounded-xl border border-[#c9a24b]/35 bg-black/50 p-2.5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-display text-[10px] font-bold uppercase tracking-[0.18em] text-[#d9b66b]">
                  Actions
                </span>
                <span className="flex gap-1.5" data-testid={`${inv.id}-actions`}>
                  {Array.from({ length: Math.max(0, inv.actionsRemaining) }).map((_, i) => (
                    <span
                      key={i}
                      className="h-3 w-3 rotate-45 rounded-[2px] border border-[#ffefbf] bg-gradient-to-b from-[#e4be6a] to-[#a97b28] shadow-[0_0_8px_rgba(228,190,106,0.65)]"
                    />
                  ))}
                  {inv.actionsRemaining === 0 && (
                    <span className="font-mono text-xs italic text-[#9e9076]">None left</span>
                  )}
                </span>
                {inv.bonusTomeActions > 0 && (
                  <span className="rounded-sm border border-amber-400/50 bg-amber-950/70 px-1.5 py-0.5 font-display text-[9px] font-bold uppercase text-amber-200">
                    +1 Tome
                  </span>
                )}
              </div>
              {hasAoO && (
                <span className="inline-flex items-center gap-1 rounded-sm border border-rose-400/60 bg-[#5c121b]/85 px-2 py-0.5 font-display text-[9px] font-bold uppercase tracking-wider text-rose-100">
                  <AlertTriangle className="h-3 w-3" /> AoO Active ({readyEngaged.length})
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                disabled={!canAct || !loc || loc.attachments.some((a) => a.card.canonicalCode === "01174")}
                onClick={() => dispatch({ type: "ACTION_INVESTIGATE", investigatorId: inv.id })}
                className="inline-flex items-center gap-1 rounded-lg border border-[#c9a24b]/40 bg-[#1a150f] px-2.5 py-1 font-display text-[11px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#e6c26e] disabled:opacity-35"
                title={hasAoO ? "Provokes Attack of Opportunity!" : "Investigate your location"}
              >
                <Search className="h-3.5 w-3.5 text-emerald-400" /> Investigate {hasAoO && "⚠"}
              </button>
              <button
                disabled={!canAct}
                onClick={() => dispatch({ type: "ACTION_DRAW", investigatorId: inv.id })}
                className="inline-flex items-center gap-1 rounded-lg border border-[#c9a24b]/40 bg-[#1a150f] px-2.5 py-1 font-display text-[11px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#e6c26e] disabled:opacity-35"
                title={hasAoO ? "Provokes Attack of Opportunity!" : "Draw 1 card"}
              >
                <Layers className="h-3.5 w-3.5 text-sky-300" /> Draw {hasAoO && "⚠"}
              </button>
              <button
                disabled={!canAct}
                onClick={() => dispatch({ type: "ACTION_RESOURCE", investigatorId: inv.id })}
                className="inline-flex items-center gap-1 rounded-lg border border-[#c9a24b]/40 bg-[#1a150f] px-2.5 py-1 font-display text-[11px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#e6c26e] disabled:opacity-35"
                title={hasAoO ? "Provokes Attack of Opportunity!" : "Gain 1 resource"}
              >
                <Coins className="h-3.5 w-3.5 text-amber-300" /> +1 Res {hasAoO && "⚠"}
              </button>
              {canSkidsFast && (
                <button
                  onClick={() => dispatch({ type: "FAST_ACTIVATE_INVESTIGATOR", investigatorId: inv.id })}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300/60 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-emerald-100"
                >
                  <Zap className="h-3.5 w-3.5" /> Skids: 2 Res → +1 Act
                </button>
              )}
              {canPeteFast && (
                <button
                  data-testid={`${inv.id}-pete-fast`}
                  onClick={() => dispatch({ type: "FAST_ACTIVATE_INVESTIGATOR", investigatorId: inv.id })}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-300/60 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-emerald-100"
                >
                  <Zap className="h-3.5 w-3.5" /> Pete: Disc → Ready Asset
                </button>
              )}
              <button
                disabled={Boolean(state.pendingPrompt)}
                onClick={() => dispatch({ type: "PASS_TURN", investigatorId: inv.id })}
                data-testid={`${inv.id}-end-turn`}
                className={`ml-auto inline-flex items-center gap-1 rounded-lg px-3 py-1 font-display text-[11px] font-bold uppercase tracking-wider transition ${
                  inv.actionsRemaining <= 0
                    ? "border border-emerald-300/70 bg-gradient-to-b from-[#256b52] to-[#123c2d] text-[#e6fff4] shadow-[0_0_12px_rgba(45,212,191,0.35)]"
                    : "border border-[#c9a24b]/40 bg-[#181410] text-[#dfd1b2] hover:border-[#e6c26e]"
                }`}
              >
                <SkipForward className="h-3.5 w-3.5" /> End Turn
              </button>
            </div>
          </div>
        )}

        {/* Tier 3 Tabletop Assist */}
        {showAssist && !inv.eliminated && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-dashed border-[#c9a24b]/45 bg-[#2a1f10]/40 px-2.5 py-1.5 font-mono text-[10px]">
            <span className="mr-1 font-display font-bold uppercase text-[#efd084]">Assist:</span>
            <MiniAdjust label="HP" onMinus={() => dispatch({ type: "ASSIST_ADJUST_DAMAGE", investigatorId: inv.id, delta: -1 })} onPlus={() => dispatch({ type: "ASSIST_ADJUST_DAMAGE", investigatorId: inv.id, delta: 1 })} />
            <MiniAdjust label="Hor" onMinus={() => dispatch({ type: "ASSIST_ADJUST_HORROR", investigatorId: inv.id, delta: -1 })} onPlus={() => dispatch({ type: "ASSIST_ADJUST_HORROR", investigatorId: inv.id, delta: 1 })} />
            <MiniAdjust label="Res" onMinus={() => dispatch({ type: "ASSIST_ADJUST_RESOURCE", investigatorId: inv.id, delta: -1 })} onPlus={() => dispatch({ type: "ASSIST_ADJUST_RESOURCE", investigatorId: inv.id, delta: 1 })} />
            <MiniAdjust label="Clue" onMinus={() => dispatch({ type: "ASSIST_ADJUST_CLUE", investigatorId: inv.id, delta: -1 })} onPlus={() => dispatch({ type: "ASSIST_ADJUST_CLUE", investigatorId: inv.id, delta: 1 })} />
            <MiniAdjust label="Act" onMinus={() => dispatch({ type: "ASSIST_ADD_ACTION", investigatorId: inv.id, delta: -1 })} onPlus={() => dispatch({ type: "ASSIST_ADD_ACTION", investigatorId: inv.id, delta: 1 })} />
            <button
              onClick={() => dispatch({ type: "ASSIST_DRAW_CARD", investigatorId: inv.id })}
              className="rounded border border-[#c9a24b]/45 px-1.5 py-0.5 text-[#f3e3be] hover:bg-[#3f2f18]"
            >
              +Draw
            </button>
          </div>
        )}

        {/* Threat Area (Engaged Enemies + Treacheries/Weaknesses) */}
        {(engagedEnemies.length > 0 || inv.threatArea.length > 0) && (
          <div className="rounded-xl border border-rose-400/45 bg-[#2e0c12]/45 p-2.5">
            <div className="mb-1.5 font-display text-[10px] font-bold uppercase tracking-[0.18em] text-rose-200">
              Threat Area
            </div>
            <div className="flex flex-col gap-1.5">
              {engagedEnemies.map((e) => {
                const code = e.card.canonicalCode || e.card.code;
                const canParley =
                  (code === "01138" && inv.hand.length >= 4) ||
                  (code === "01139" && inv.clues >= 2) ||
                  (code === "01140" && inv.resources >= 5) ||
                  (code === "01101" && inv.resources >= 4);
                const canSacLita = code === "01157" && inv.assets.some((a) => a.card.canonicalCode === "01117");
                return (
                  <div
                    key={e.uid}
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-rose-400/45 bg-[#1b0a0d] px-2.5 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CardThumbnail
                        card={e.card}
                        exhausted={e.exhausted}
                        onClick={() => onInspect(e.card)}
                        className="w-14 shrink-0 sm:w-16"
                      />
                      <button
                        onClick={() => onInspect(e.card)}
                        className="flex min-w-0 flex-col items-start gap-0.5 text-left text-xs font-bold text-rose-100 hover:text-[#e4be6a]"
                      >
                        <span className="flex items-center gap-1.5">
                          <SkullTokenSvg className="h-3.5 w-3.5 shrink-0 text-rose-300" />
                          <span className="font-arkham text-sm">{e.card.name}</span>
                        </span>
                        <span className="font-mono text-[10px] font-normal text-rose-200/85">
                          F:{getEnemyFight(state, e)} · E:{getEnemyEvade(state, e)} · HP:{e.damage}/{getEnemyMaxHealth(state, e)}
                        </span>
                        <span className="flex gap-1">
                          {e.doom > 0 && <span className="rounded bg-rose-900 px-1 font-mono text-[10px]">☠{e.doom}</span>}
                          {e.exhausted && <span className="rounded bg-stone-700 px-1 font-mono text-[10px]">Exh</span>}
                        </span>
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {canAct && (
                        <>
                          <button
                            onClick={() => dispatch({ type: "ACTION_FIGHT", investigatorId: inv.id, enemyUid: e.uid })}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-400/60 bg-gradient-to-b from-[#7f1d27] to-[#440c12] px-2 py-0.5 font-display text-[10px] font-bold uppercase text-rose-100"
                          >
                            <Swords className="h-3 w-3" /> Fight
                          </button>
                          <button
                            onClick={() => dispatch({ type: "ACTION_EVADE", investigatorId: inv.id, enemyUid: e.uid })}
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-300/60 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-2 py-0.5 font-display text-[10px] font-bold uppercase text-emerald-100"
                          >
                            <Wind className="h-3 w-3" /> Evade
                          </button>
                          {canParley && (
                            <button
                              onClick={() => dispatch({ type: "ACTION_PARLEY_ENEMY", investigatorId: inv.id, enemyUid: e.uid })}
                              className="rounded-md border border-[#d6ae55]/70 bg-gradient-to-b from-[#664b19] to-[#3a280b] px-2 py-0.5 font-display text-[10px] font-bold uppercase text-[#fff1cf]"
                            >
                              Parley
                            </button>
                          )}
                          {canSacLita && (
                            <button
                              onClick={() => dispatch({ type: "ACTION_SACRIFICE_LITA", investigatorId: inv.id, enemyUid: e.uid })}
                              className="rounded-md border border-purple-400/60 bg-[#3c194f] px-2 py-0.5 font-display text-[10px] font-bold uppercase text-purple-100"
                            >
                              Sacrifice Lita
                            </button>
                          )}
                        </>
                      )}
                      {showAssist && (
                        <MiniAdjust
                          label="Dmg"
                          onMinus={() => dispatch({ type: "ASSIST_ADJUST_ENEMY_DAMAGE", enemyUid: e.uid, delta: -1 })}
                          onPlus={() => dispatch({ type: "ASSIST_ADJUST_ENEMY_DAMAGE", enemyUid: e.uid, delta: 1 })}
                        />
                      )}
                    </div>
                  </div>
                );
              })}

              {inv.threatArea.map((tr) => {
                const code = tr.card.canonicalCode || tr.card.code;
                const is2ActDiscard =
                  code === "01098" ||
                  code === "01099" ||
                  code === "01100" ||
                  code === "02015" ||
                  code === "02038" ||
                  code === "02039";
                const isHospital = code === "01011";
                const isNecro = code === "01009";
                const isDreams = code === "01182";
                return (
                  <div
                    key={tr.uid}
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-purple-400/45 bg-[#20102a] px-2.5 py-2 text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CardThumbnail
                        card={tr.card}
                        onClick={() => onInspect(tr.card)}
                        className="w-14 shrink-0 sm:w-16"
                      />
                      <button
                        onClick={() => onInspect(tr.card)}
                        className="flex min-w-0 flex-col items-start gap-0.5 text-left font-arkham text-sm text-purple-100 hover:text-[#e4be6a]"
                      >
                        <span>{tr.card.name}</span>
                        <span className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                          {tr.clues > 0 && <span className="text-emerald-300">Clues: {tr.clues}</span>}
                          {tr.resources > 0 && <span className="text-amber-300">Res: {tr.resources}/6</span>}
                          {tr.horror > 0 && <span className="text-sky-300">Hor: {tr.horror}</span>}
                        </span>
                      </button>
                    </div>
                    <div className="flex gap-1">
                      {isHospital && !inv.eliminated && inv.resources >= 1 && inv.hospitalDebtsUsedThisRound < 2 && (
                        <button
                          onClick={() => dispatch({ type: "FAST_ACTIVATE_THREAT", investigatorId: inv.id, treacheryUid: tr.uid })}
                          className="rounded-md border border-[#d6ae55]/70 bg-gradient-to-b from-[#664b19] to-[#3a280b] px-2 py-0.5 font-display text-[9px] font-bold uppercase text-[#fff1cf]"
                        >
                          ⚡ Pay 1 Res
                        </button>
                      )}
                      {canAct && isNecro && (
                        <button
                          onClick={() => dispatch({ type: "ACTION_ACTIVATE_THREAT", investigatorId: inv.id, treacheryUid: tr.uid })}
                          className="rounded-md border border-sky-400/60 bg-[#1b4a78] px-2 py-0.5 font-display text-[9px] font-bold uppercase text-sky-100"
                        >
                          → Move 1 Hor
                        </button>
                      )}
                      {canAct && is2ActDiscard && inv.actionsRemaining >= 2 && (
                        <button
                          onClick={() => dispatch({ type: "ACTION_ACTIVATE_THREAT", investigatorId: inv.id, treacheryUid: tr.uid })}
                          className="rounded-md border border-purple-400/60 bg-[#4b2163] px-2 py-0.5 font-display text-[9px] font-bold uppercase text-purple-100"
                        >
                          →→ Discard
                        </button>
                      )}
                      {canAct && isDreams && (
                        <button
                          onClick={() => dispatch({ type: "ACTION_ACTIVATE_THREAT", investigatorId: inv.id, treacheryUid: tr.uid })}
                          className="rounded-md border border-purple-400/60 bg-[#4b2163] px-2 py-0.5 font-display text-[9px] font-bold uppercase text-purple-100"
                        >
                          → Test Will(3)
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Other Enemies at Your Location (Cross-Investigator Fight / Engage / Parley) */}
        {isActive && otherEnemiesHere.length > 0 && (
          <div className="rounded-xl border border-[#c9a24b]/45 bg-[#2a1d0d]/45 p-2.5">
            <div className="mb-1.5 font-display text-[10px] font-bold uppercase tracking-[0.18em] text-[#efd084]">
              Other Enemies at Your Location
            </div>
            <div className="flex flex-col gap-1.5">
              {otherEnemiesHere.map((e) => {
                const code = e.card.canonicalCode || e.card.code;
                const engagedAlly = e.engagedWith ? state.investigators.find((o) => o.id === e.engagedWith) : undefined;
                const canParley =
                  (code === "01138" && inv.hand.length >= 4) ||
                  (code === "01139" && inv.clues >= 2) ||
                  (code === "01140" && inv.resources >= 5) ||
                  (code === "01101" && inv.resources >= 4);
                return (
                  <div
                    key={`oth_${e.uid}`}
                    className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[#c9a24b]/35 bg-[#181209] px-2.5 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CardThumbnail
                        card={e.card}
                        exhausted={e.exhausted}
                        onClick={() => onInspect(e.card)}
                        className="w-14 shrink-0 sm:w-16"
                      />
                      <button
                        onClick={() => onInspect(e.card)}
                        className="flex min-w-0 flex-col items-start gap-0.5 text-left text-xs font-bold text-[#f6e7c4] hover:text-[#e4be6a]"
                      >
                        <span className="flex items-center gap-1.5">
                          <SkullTokenSvg className="h-3.5 w-3.5 shrink-0 text-[#d9af52]" />
                          <span className="font-arkham text-sm">{e.card.name}</span>
                        </span>
                        <span className="font-mono text-[10px] font-normal text-[#cbb995]">
                          F:{getEnemyFight(state, e)} · HP:{e.damage}/{getEnemyMaxHealth(state, e)}
                          {engagedAlly ? ` · w/ ${engagedAlly.name.split(" ")[0]}` : " · Unengaged"}
                        </span>
                      </button>
                    </div>
                    {canAct && (
                      <div className="flex flex-wrap gap-1">
                        <button
                          onClick={() => dispatch({ type: "ACTION_FIGHT", investigatorId: inv.id, enemyUid: e.uid })}
                          title={engagedAlly ? `Missing risks friendly fire on ${engagedAlly.name}!` : "Fight enemy"}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-400/60 bg-gradient-to-b from-[#7f1d27] to-[#440c12] px-2 py-0.5 font-display text-[10px] font-bold uppercase text-rose-100"
                        >
                          <Swords className="h-3 w-3" /> Fight {engagedAlly && "⚠"}
                        </button>
                        {!isMassive(e) && (
                          <button
                            onClick={() => dispatch({ type: "ACTION_ENGAGE", investigatorId: inv.id, enemyUid: e.uid })}
                            className="rounded-md border border-[#d6ae55]/70 bg-gradient-to-b from-[#664b19] to-[#3a280b] px-2 py-0.5 font-display text-[10px] font-bold uppercase text-[#fff1cf]"
                          >
                            Engage
                          </button>
                        )}
                        {canParley && (
                          <button
                            onClick={() => dispatch({ type: "ACTION_PARLEY_ENEMY", investigatorId: inv.id, enemyUid: e.uid })}
                            className="rounded-md border border-emerald-300/60 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-2 py-0.5 font-display text-[10px] font-bold uppercase text-emerald-100"
                          >
                            Parley
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Wendy's Amulet Discard Play */}
        {topDiscardEvent && !state.pendingPrompt && (() => {
          const isFast = isCardPlayableFast(topDiscardEvent.card);
          const canPlay = canPlayCardNow(state, inv, topDiscardEvent.card) && (isFast || canAct);
          if (!canPlay) return null;
          return (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-cyan-400/45 bg-[#0d2a33]/75 px-3 py-1.5 text-xs">
              <span className="text-cyan-100">
                <span className="font-display text-[10px] uppercase tracking-wider text-cyan-300">Wendy&apos;s Amulet:</span>{" "}
                <b>{topDiscardEvent.card.name}</b>
              </span>
              <button
                onClick={() =>
                  dispatch({
                    type: isFast ? "FAST_PLAY_EVENT" : "ACTION_PLAY_CARD",
                    investigatorId: inv.id,
                    cardUid: topDiscardEvent.uid,
                    fromDiscard: true,
                  })
                }
                className="rounded-md border border-cyan-300/60 bg-cyan-900/70 px-2.5 py-0.5 font-display text-[10px] font-bold uppercase text-cyan-50 hover:bg-cyan-800"
              >
                {isFast ? "⚡ Fast Play" : `→ Play (${getPlayCost(state, inv, topDiscardEvent.card)})`}
              </button>
            </div>
          );
        })()}

        {/* Play Area: Physical Card Frames + Slot Bar */}
        <div
          className="rounded-xl border p-3"
          style={{
            borderColor: theme.border,
            background: "rgba(8, 10, 9, 0.45)",
          }}
        >
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <span className="font-display text-[10px] font-bold uppercase tracking-[0.18em] text-[#d6b66f]">
              Equipped Assets ({inv.assets.length})
            </span>
            <div className="flex flex-wrap gap-2 font-mono text-[10px] text-[#b4a487]">
              <span>Hand {usage.Hand}/{limits.Hand}{limits.TomeHand > 0 ? `+${usage.TomeHand}/${limits.TomeHand}T` : ""}</span>
              <span>Arc {usage.Arcane}/{limits.Arcane}</span>
              <span>Ally {usage.Ally}/{limits.Ally}</span>
              <span>Body {usage.Body}/{limits.Body}</span>
              <span>Acc {usage.Accessory}/{limits.Accessory}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-start gap-2">
            {inv.assets.map((a) => (
              <AssetCardChip
                key={a.uid}
                state={state}
                inv={inv}
                asset={a}
                canAct={canAct}
                enemiesHere={enemiesHere}
                dispatch={dispatch}
                onInspect={onInspect}
              />
            ))}
            {[
              { key: "hand", label: "Hand", icon: "/slots/hand.svg", count: Math.max(0, limits.Hand - usage.Hand) },
              { key: "tome", label: "Tome", icon: "/slots/hand.svg", count: Math.max(0, limits.TomeHand - usage.TomeHand) },
              { key: "arcane", label: "Arcane", icon: "/slots/arcane.svg", count: Math.max(0, limits.Arcane - usage.Arcane) },
              { key: "ally", label: "Ally", icon: "/slots/ally.svg", count: Math.max(0, limits.Ally - usage.Ally) },
              { key: "body", label: "Body", icon: "/slots/body.svg", count: Math.max(0, limits.Body - usage.Body) },
              { key: "accessory", label: "Accessory", icon: "/slots/accessory.svg", count: Math.max(0, limits.Accessory - usage.Accessory) },
            ].flatMap((s) =>
              Array.from({ length: s.count }).map((_, i) => (
                <div
                  key={`empty_${s.key}_${i}`}
                  data-testid={`empty-slot-${s.key}`}
                  title={`Empty ${s.label} slot`}
                  className="flex aspect-[300/418] w-24 shrink-0 flex-col items-center justify-center gap-1.5 rounded-[9px] border border-dashed border-[#c9a24b]/30 bg-black/30 select-none sm:w-28"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={s.icon}
                    alt={`${s.label} slot`}
                    draggable={false}
                    className="h-11 w-11 opacity-45 sm:h-12 sm:w-12"
                  />
                  <span className="font-display text-[9px] font-semibold uppercase tracking-[0.12em] text-[#a6936c]/80">
                    {s.label}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Dynamic Fanned Investigator Hand */}
        <div className="pt-1">
          <ArtDecoDivider label={`Investigator Hand · ${inv.hand.length}/${getInvestigatorMaxHandSize(state, inv)} Cards`} />

          {inv.hand.length === 0 ? (
            <div className="mt-2 rounded-lg border border-dashed border-[#c9a24b]/25 py-5 text-center text-xs italic text-[#a89c84]">
              Empty hand — will draw 1 during Upkeep.
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-end justify-center gap-y-3 pb-2 pt-3 sm:gap-x-1">
              {inv.hand.map((c, idx) => {
                const isFast = isCardPlayableFast(c.card);
                const playable = canPlayCardNow(state, inv, c.card) && (isFast || canAct) && !state.pendingPrompt;
                const cost = getPlayCost(state, inv, c.card);
                const crowded = inv.hand.length >= 7;
                const mid = (inv.hand.length - 1) / 2;
                const offset = idx - mid;
                const deg = Math.max(-6, Math.min(6, offset * (crowded ? 1.5 : 1.8)));
                const drop = Math.abs(offset) * 2.5;
                return (
                  <div
                    key={c.uid}
                    className={`relative flex shrink-0 flex-col items-center gap-1.5 transition-all hover:z-40 hover:!rotate-0 hover:-translate-y-2 ${
                      crowded ? "w-[88px] sm:-mx-1 sm:w-[92px]" : "w-[96px] sm:mx-0.5 sm:w-[104px]"
                    }`}
                    style={{
                      transform: `rotate(${deg}deg) translateY(${drop}px)`,
                      zIndex: idx + 1,
                    }}
                  >
                    <CardThumbnail
                      card={c.card}
                      onClick={() => onInspect(c.card)}
                      className={`w-full ${playable && isFast ? "ring-1 ring-emerald-400/75" : playable ? "ring-1 ring-[#e2bd6b]/60" : ""}`}
                      topLeftBadge={
                        c.card.cost !== null && c.card.cost !== undefined ? (
                          <span className="rounded-full border border-[#e0ba66]/70 bg-[#1a130b]/95 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#f7dca0]">
                            {cost}
                          </span>
                        ) : undefined
                      }
                    />
                    {playable ? (
                      <button
                        onClick={() =>
                          dispatch({
                            type: isFast ? "FAST_PLAY_EVENT" : "ACTION_PLAY_CARD",
                            investigatorId: inv.id,
                            cardUid: c.uid,
                          })
                        }
                        className={`w-full rounded-md py-0.5 font-display text-[9px] font-bold uppercase tracking-wider shadow transition ${
                          isFast
                            ? "border border-emerald-300/70 bg-gradient-to-b from-[#256b52] to-[#123c2d] text-emerald-100 hover:brightness-110"
                            : "border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#b28430] text-[#140e07] hover:brightness-110"
                        }`}
                      >
                        {isFast ? "⚡ Fast" : `→ Play (${cost})`}
                      </button>
                    ) : (
                      <span className="max-w-full truncate font-display text-[8px] font-semibold uppercase tracking-wide text-[#a99a7e]">
                        {c.card.name}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function AssetCardChip({
  state,
  inv,
  asset,
  canAct,
  enemiesHere,
  dispatch,
  onInspect,
}: {
  state: GameState;
  inv: InvestigatorState;
  asset: CardInstance;
  canAct: boolean;
  enemiesHere: GameState["enemies"];
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
}) {
  const enemiesHereCount = enemiesHere.length;
  const firstEnemyUid = enemiesHere[0]?.uid;
  const code = asset.card.canonicalCode || asset.card.code;
  const isTome = hasTrait(asset.card.traits, "Tome");
  const canUseDaisy = isTome && inv.bonusTomeActions > 0 && state.phase === "investigation" && state.activeInvestigatorId === inv.id && !state.pendingPrompt;
  const canTriggerAction = canAct || canUseDaisy;

  const isWeapon = [
    "01006", "01016", "01020", "01029", "01044", "01047", "01060", "01074", "01086",
    "12002", "05118", "02010", "02032", "02152", "02154", "02301", "02304", "02306",
  ].includes(code);
  const ammoGatedWeapons = ["01006", "01016", "01029", "01047", "01060", "02010", "02154", "02301", "02304", "02306"];
  const canFire = isWeapon && enemiesHereCount > 0 && (!ammoGatedWeapons.includes(code) || asset.uses > 0);
  const canFlashlight = code === "01087" && asset.uses > 0;
  const canFirstAid = code === "01019" && asset.uses > 0;
  const canBook = code === "01031" && !asset.exhausted;
  const canMedTexts = code === "01035";
  const canEncyclopedia = code === "01042" && !asset.exhausted;
  const canBurglary = code === "01045" && !asset.exhausted;
  const canCatBurglar = code === "01055" && !asset.exhausted;
  const canScrying = code === "01061" && !asset.exhausted && asset.uses > 0;
  const canBookShadows = code === "01070" && !asset.exhausted;
  const canRiteSeeking = code === "02028" && asset.uses > 0;
  const canDuke = code === "02014" && !asset.exhausted;
  const abomEnemy = enemiesHere.find((e) => hasTrait(e.card.traits, "Abomination"));
  const canEsoteric = code === "02254" && Boolean(abomEnemy);
  const canStrangeSolution = code === "02021";
  const canClarity = code === "02030" && asset.uses > 0;
  const canNecroOlaus = code === "02140";
  const canFireExtinguisher = code === "02114" && enemiesHereCount > 0;

  const canFastBeatCop0 = code === "01018" && enemiesHereCount > 0;
  const canFastBeatCop2 = code === "01028" && !asset.exhausted && enemiesHereCount > 0;
  const canFastForbidden = code === "01058" && !asset.exhausted && asset.uses > 0;
  const canFastArcaneInit = code === "01063" && !asset.exhausted;
  const canFastStrayCat = code === "01076" && enemiesHereCount > 0;
  const canFastPoliceBadge = code === "01027" && state.phase === "investigation";
  const canFastDanielaWrench = code === "12002" && !asset.exhausted && enemiesHereCount > 0;
  const hasEngagedEnemy = state.enemies.some((e) => e.engagedWith === inv.id);
  const canFastPathfinder = code === "02108" && !asset.exhausted && !hasEngagedEnemy;
  const canFastSmokingPipe = code === "02116" && !asset.exhausted && asset.uses > 0;
  const canFastPainkillers = code === "02117" && !asset.exhausted && asset.uses > 0;
  const canFastPowder = code === "02219" && asset.clues > 0 && enemiesHere.some((e) => e.card.canonicalCode === "02255" && e.exhausted);

  return (
    <div className="flex w-24 shrink-0 flex-col gap-1 sm:w-28">
      <div data-testid="equipped-asset-card" className="w-full">
        <CardThumbnail
          card={asset.card}
          exhausted={asset.exhausted}
          onClick={() => onInspect(asset.card)}
          className="w-full"
          topLeftBadge={
            asset.card.slot ? (
              <span className="rounded-sm border border-[#e0ba66]/60 bg-[#4f3911]/95 px-1.5 py-0.5 font-display text-[7px] font-bold uppercase tracking-wider text-[#ffefc8]">
                {asset.card.slot}
              </span>
            ) : undefined
          }
          topRightBadge={
            asset.uses > 0 ? (
              <span className="rounded-full border border-cyan-300/60 bg-[#0d3340]/95 px-1.5 py-0.5 font-mono text-[9px] font-bold text-cyan-100">
                {asset.uses}
              </span>
            ) : asset.doom > 0 ? (
              <span className="rounded-full border border-rose-400/60 bg-[#5c121b]/95 px-1.5 py-0.5 font-mono text-[9px] font-bold text-rose-100">
                ☠{asset.doom}
              </span>
            ) : asset.exhausted ? (
              <span className="rounded-sm bg-[#d9a640] px-1 py-0.5 font-display text-[7px] font-bold uppercase text-[#140d05]">
                Exh
              </span>
            ) : undefined
          }
          bottomOverlay={
            <div className="flex items-center justify-between gap-1 font-mono text-[9px] font-bold">
              <span className="truncate text-[#f4e2b8]">{asset.card.name}</span>
              {(asset.card.health ?? 0) > 0 || (asset.card.sanity ?? 0) > 0 ? (
                <span className="shrink-0">
                  {(asset.card.health ?? 0) > 0 && <span className="text-rose-300">♥{asset.damage}/{asset.card.health}</span>}{" "}
                  {(asset.card.sanity ?? 0) > 0 && <span className="text-sky-300">✦{asset.horror}/{asset.card.sanity}</span>}
                </span>
              ) : null}
            </div>
          }
        />
      </div>

      <div className="flex flex-col gap-0.5">
        {canTriggerAction && canFire && firstEnemyUid && (
          <>
            {enemiesHere.length > 1 ? (
              enemiesHere.map((en) => (
                <button
                  key={`wf_${en.uid}`}
                  onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, abilityIndex: 0, targetId: en.uid })}
                  className="rounded border border-rose-400/60 bg-gradient-to-b from-[#7f1d27] to-[#440c12] px-1 py-0.5 font-display text-[9px] font-bold uppercase text-rose-100"
                >
                  → {en.card.name.split(" ")[0]}
                </button>
              ))
            ) : (
              <button
                onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, abilityIndex: 0, targetId: firstEnemyUid })}
                className="rounded border border-rose-400/60 bg-gradient-to-b from-[#7f1d27] to-[#440c12] px-1 py-0.5 font-display text-[9px] font-bold uppercase text-rose-100"
              >
                → Fight
              </button>
            )}
            {code === "01086" && (
              <button
                onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, abilityIndex: 1, targetId: firstEnemyUid })}
                className="rounded border border-rose-400/50 bg-[#5e121b] px-1 py-0.5 font-display text-[8px] font-bold uppercase text-rose-100"
              >
                → Disc +2/+1
              </button>
            )}
            {code === "05118" && asset.uses > 0 && (
              <button
                onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, abilityIndex: 1, targetId: firstEnemyUid })}
                className="rounded border border-purple-400/60 bg-[#4b2163] px-1 py-0.5 font-display text-[8px] font-bold uppercase text-purple-100"
              >
                → Chg +1/+1
              </button>
            )}
          </>
        )}
        {canTriggerAction && canDuke && (
          <>
            <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, abilityIndex: 0 })} className="rounded border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#b28430] py-0.5 font-display text-[9px] font-bold uppercase text-[#140e07]">
              → Duke Inv
            </button>
            {enemiesHereCount > 0 && (
              <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, abilityIndex: 1, targetId: firstEnemyUid })} className="rounded border border-rose-400/60 bg-gradient-to-b from-[#7f1d27] to-[#440c12] py-0.5 font-display text-[9px] font-bold uppercase text-rose-100">
                → Duke Fight
              </button>
            )}
          </>
        )}
        {canTriggerAction && canEsoteric && abomEnemy && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, targetId: abomEnemy.uid })} className="rounded border border-purple-400/60 bg-[#4b2163] py-0.5 font-display text-[9px] font-bold uppercase text-purple-100">
            → Blast Abom
          </button>
        )}
        {canTriggerAction && canStrangeSolution && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-[#d6ae55]/70 bg-[#5c4215] py-0.5 font-display text-[9px] font-bold uppercase text-[#fff1cf]">
            → Identify (I4)
          </button>
        )}
        {canTriggerAction && canClarity && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-sky-400/60 bg-[#1b4a78] py-0.5 font-display text-[9px] font-bold uppercase text-sky-100">
            → Heal 1 Hor
          </button>
        )}
        {canTriggerAction && canNecroOlaus && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-[#d6ae55]/70 bg-[#5c4215] py-0.5 font-display text-[9px] font-bold uppercase text-[#fff1cf]">
            → +2 Res
          </button>
        )}
        {canTriggerAction && canFireExtinguisher && (
          <>
            <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, abilityIndex: 0, targetId: firstEnemyUid })} className="rounded border border-rose-400/60 bg-gradient-to-b from-[#7f1d27] to-[#440c12] py-0.5 font-display text-[9px] font-bold uppercase text-rose-100">
              → Fight
            </button>
            <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid, abilityIndex: 1 })} className="rounded border border-amber-400/60 bg-[#5c3d12] py-0.5 font-display text-[9px] font-bold uppercase text-amber-100">
              → Exile Evade
            </button>
          </>
        )}
        {canTriggerAction && canFlashlight && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#b28430] py-0.5 font-display text-[9px] font-bold uppercase text-[#140e07]">
            → -2 Shroud
          </button>
        )}
        {canTriggerAction && canFirstAid && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-emerald-300/60 bg-[#175c43] py-0.5 font-display text-[9px] font-bold uppercase text-emerald-100">
            → Heal
          </button>
        )}
        {canTriggerAction && canBook && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-[#d6ae55]/70 bg-[#5c4215] py-0.5 font-display text-[9px] font-bold uppercase text-[#fff1cf]">
            → Search 3
          </button>
        )}
        {canTriggerAction && canMedTexts && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-[#d6ae55]/70 bg-[#5c4215] py-0.5 font-display text-[9px] font-bold uppercase text-[#fff1cf]">
            → Heal Test
          </button>
        )}
        {canTriggerAction && canEncyclopedia && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-[#d6ae55]/70 bg-[#5c4215] py-0.5 font-display text-[9px] font-bold uppercase text-[#fff1cf]">
            → +2 Skill
          </button>
        )}
        {canTriggerAction && canBurglary && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-emerald-300/60 bg-[#175c43] py-0.5 font-display text-[9px] font-bold uppercase text-emerald-100">
            → Steal 3
          </button>
        )}
        {canTriggerAction && canCatBurglar && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-emerald-300/60 bg-[#175c43] py-0.5 font-display text-[9px] font-bold uppercase text-emerald-100">
            → Escape
          </button>
        )}
        {canTriggerAction && canScrying && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-purple-400/60 bg-[#4b2163] py-0.5 font-display text-[9px] font-bold uppercase text-purple-100">
            → Scry 3
          </button>
        )}
        {canTriggerAction && canBookShadows && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-purple-400/60 bg-[#4b2163] py-0.5 font-display text-[9px] font-bold uppercase text-purple-100">
            → +1 Charge
          </button>
        )}
        {canTriggerAction && canRiteSeeking && (
          <button onClick={() => dispatch({ type: "ACTION_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-purple-400/60 bg-[#4b2163] py-0.5 font-display text-[9px] font-bold uppercase text-purple-100">
            → Will Inv
          </button>
        )}
        {!state.pendingPrompt && canFastBeatCop0 && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-rose-400/50 bg-[#5c121b] py-0.5 font-display text-[9px] font-bold uppercase text-rose-100">
            ⚡ Disc→1 Dmg
          </button>
        )}
        {!state.pendingPrompt && canFastBeatCop2 && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-rose-400/50 bg-[#5c121b] py-0.5 font-display text-[9px] font-bold uppercase text-rose-100">
            ⚡ Exh→1 Dmg
          </button>
        )}
        {!state.pendingPrompt && canFastForbidden && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-purple-400/50 bg-[#4b2163] py-0.5 font-display text-[9px] font-bold uppercase text-purple-100">
            ⚡ 1 Hor→Res
          </button>
        )}
        {!state.pendingPrompt && canFastArcaneInit && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-purple-400/50 bg-[#4b2163] py-0.5 font-display text-[9px] font-bold uppercase text-purple-100">
            ⚡ Find Spell
          </button>
        )}
        {!state.pendingPrompt && canFastStrayCat && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-emerald-400/50 bg-[#175c43] py-0.5 font-display text-[9px] font-bold uppercase text-emerald-100">
            ⚡ Auto Evade
          </button>
        )}
        {!state.pendingPrompt && canFastPoliceBadge && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-sky-400/50 bg-[#1b4a78] py-0.5 font-display text-[9px] font-bold uppercase text-sky-100">
            ⚡ +2 Actions
          </button>
        )}
        {!state.pendingPrompt && canFastDanielaWrench && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-rose-400/55 bg-[#5c121b] py-0.5 font-display text-[9px] font-bold uppercase text-rose-100">
            ⚡ Goad Attack
          </button>
        )}
        {!state.pendingPrompt && canFastPathfinder && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-emerald-400/50 bg-[#175c43] py-0.5 font-display text-[9px] font-bold uppercase text-emerald-100">
            ⚡ Move
          </button>
        )}
        {!state.pendingPrompt && canFastSmokingPipe && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-amber-400/50 bg-[#5c3d12] py-0.5 font-display text-[9px] font-bold uppercase text-amber-100">
            ⚡ +1D / −1H
          </button>
        )}
        {!state.pendingPrompt && canFastPainkillers && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-sky-400/50 bg-[#1b4a78] py-0.5 font-display text-[9px] font-bold uppercase text-sky-100">
            ⚡ +1H / −1D
          </button>
        )}
        {!state.pendingPrompt && canFastPowder && (
          <button onClick={() => dispatch({ type: "FAST_ACTIVATE_ASSET", investigatorId: inv.id, assetUid: asset.uid })} className="rounded border border-cyan-400/55 bg-[#0d3340] py-0.5 font-display text-[9px] font-bold uppercase text-cyan-100">
            ⚡ Lure Brood
          </button>
        )}
      </div>
    </div>
  );
}

function MiniAdjust({ label, onMinus, onPlus }: { label: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <span className="inline-flex items-center gap-0.5 rounded border border-[#c9a24b]/35 bg-black/50 px-1 py-0.5 text-[#f3e3be]">
      <span>{label}</span>
      <button onClick={onMinus} className="hover:text-white"><Minus className="h-2.5 w-2.5" /></button>
      <button onClick={onPlus} className="hover:text-white"><Plus className="h-2.5 w-2.5" /></button>
    </span>
  );
}
