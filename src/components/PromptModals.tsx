"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Eye, EyeOff, Flame, Minus, Plus, RotateCcw, Shield, Sparkles, Trophy, Undo2 } from "lucide-react";
import { ArkhamCard, GameAction, GameState, PendingPrompt, SkillType } from "@/engine/types";
import { ALL_BUNDLED_CARDS_BY_CODE, getCardXpCost, getUpgradeOptions } from "@/data/cardRegistry";
import {
  getActiveInvestigators,
  getEnemy,
  getInvestigator,
  getInvestigatorMaxHealth,
  getInvestigatorMaxSanity,
  getLocation,
  getSkillIconsForTest,
  getUsableAssetsForSkillTest,
} from "@/engine/queries";
import {
  ArtDecoCorner,
  ArtDecoDivider,
  ChaosTokenBadge,
  HealthChit,
  SanityChit,
  SkillIcon,
  SkullTokenSvg,
  formatArkhamText,
  toRoman,
} from "./ArkhamSymbols";
import { CardThumbnail } from "./CardVisual";

function getPromptKey(prompt: PendingPrompt): string {
  switch (prompt.type) {
    case "choose_investigator_order":
      return `order:${prompt.reason}`;
    case "mulligan":
      return `mulligan:${prompt.investigatorId}:${prompt.step ?? "select"}`;
    case "skill_test":
      return `st:${prompt.test.id}`;
    case "assign_damage_horror":
      return `dmg:${prompt.assignment.investigatorId}:${prompt.assignment.sourceName}`;
    case "resolution":
      return `res:${prompt.resolutionId}`;
    default:
      return `${prompt.type}:${prompt.id}`;
  }
}

function getPromptSummary(state: GameState, prompt: PendingPrompt): { label: string; title: string; card?: ArkhamCard } {
  switch (prompt.type) {
    case "choose_investigator_order":
      return { label: `Investigation Phase · Round ${toRoman(state.round)}`, title: "Choose Next Investigator" };
    case "story":
      return {
        label: prompt.kind === "mythos_draw" ? "Encounter Card Drawn" : prompt.kind === "agenda" ? "Agenda Advances" : prompt.kind === "act" ? "Act Advances" : "Campaign Guide",
        title: prompt.title,
        card: prompt.card,
      };
    case "skill_test": {
      const ctx = prompt.test.context;
      const isEncounterTest =
        ctx.kind === "treachery" || ctx.kind === "locked_door" || ctx.kind === "agenda_willpower";
      const locCard = ctx.locationId ? getLocation(state, ctx.locationId)?.card : undefined;
      const displayCard =
        ctx.sourceCard ??
        (ctx.enemyUid ? getEnemy(state, ctx.enemyUid)?.card : undefined) ??
        locCard;
      return {
        label: isEncounterTest
          ? "Encounter Card Test"
          : ctx.kind === "location_enter" || ctx.kind === "location_leave"
          ? "Location Revelation Event"
          : "Skill Test",
        title: prompt.test.difficultyLabel,
        card: displayCard,
      };
    }
    case "assign_damage_horror":
      return { label: "Assign Damage / Horror", title: prompt.assignment.sourceName, card: prompt.assignment.sourceCard };
    case "choose_option":
      return { label: "Decision Required", title: prompt.title, card: prompt.card };
    case "choose_cards":
      return { label: "Select Cards", title: prompt.title };
    case "reorder_cards":
      return { label: "Reorder Cards", title: prompt.title };
    case "reaction_window":
      return { label: "Reaction Window", title: prompt.title };
    default:
      return { label: "Prompt", title: "Action Required" };
  }
}

function DialogUndoButton({
  canUndo,
  onUndo,
  testId = "dialog-undo-btn",
  className = "",
}: {
  canUndo: boolean;
  onUndo: () => void;
  testId?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={!canUndo}
      onClick={onUndo}
      title="Undo last action"
      className={`inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/55 bg-[#1c160f] px-3.5 py-2 font-display text-[10px] font-bold uppercase tracking-wider text-[#f3e3be] transition hover:border-[#f0cd7e] hover:bg-[#2c2114] disabled:opacity-40 ${className}`}
    >
      <Undo2 className="h-3.5 w-3.5 text-[#e4be6a]" /> Undo
    </button>
  );
}

export function PromptOverlay({
  state,
  canUndo,
  dispatch,
  onInspect,
  onUndo,
}: {
  state: GameState;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onUndo: () => void;
}) {
  const [peekedPromptKey, setPeekedPromptKey] = useState<string | null>(null);
  const prompt = state.pendingPrompt;
  if (!prompt) return null;

  const promptKey = getPromptKey(prompt);
  const isTurnOrder = prompt.type === "choose_investigator_order";
  const canPeek = prompt.type !== "mulligan" && prompt.type !== "resolution" && prompt.type !== "player_window";
  const isPeeking = canPeek && peekedPromptKey === promptKey;
  const handleUndo = () => {
    setPeekedPromptKey(null);
    onUndo();
  };

  if (isPeeking) {
    const unacted = getActiveInvestigators(state).filter((i) => !i.hasActedThisRound);
    const summary = getPromptSummary(state, prompt);
    return (
      <div
        className="arkham-panel fixed left-1/2 top-3 z-40 flex max-w-[96vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2.5 rounded-xl px-4 py-2.5 shadow-2xl"
        data-testid="choose-turn-peek-bar"
      >
        <div className="text-left">
          <div className="font-display text-[9px] font-bold uppercase tracking-[0.2em] text-[#d9b66b]">
            {summary.label}
          </div>
          <div className="font-arkham text-sm text-[#faf0d7]">{summary.title}</div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isTurnOrder &&
            unacted.map((inv) => (
              <button
                key={inv.id}
                data-testid={`pick-turn-${inv.id}`}
                onClick={() => {
                  setPeekedPromptKey(null);
                  dispatch({ type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: inv.id });
                }}
                className="rounded-lg border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-3 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#140e07] hover:brightness-110"
              >
                {inv.name}
              </button>
            ))}
          {!isTurnOrder && summary.card && (
            <button
              type="button"
              onClick={() => onInspect(summary.card!)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/55 bg-[#1c160f] px-3 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#e6c26e]"
            >
              <Eye className="h-3.5 w-3.5 text-[#e4be6a]" /> Inspect {summary.card.name}
            </button>
          )}
          <DialogUndoButton
            canUndo={canUndo}
            onUndo={handleUndo}
            testId={prompt.type === "skill_test" ? "skill-test-undo-btn" : "dialog-undo-btn"}
            className="px-3 py-1.5 text-[11px]"
          />
          <button
            type="button"
            data-testid="toggle-peek-board-btn"
            onClick={() => setPeekedPromptKey(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/55 bg-[#1a150f] px-3 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#e6c26e]"
          >
            <EyeOff className="h-3.5 w-3.5" /> {isTurnOrder ? "Back to Turn Order" : "Return"}
          </button>
        </div>
      </div>
    );
  }

  const maxWidthCls =
    prompt.type === "mulligan"
      ? "max-w-6xl"
      : prompt.type === "resolution" || (isTurnOrder && (state.scenario.mythosDrawnCards?.length ?? 0) > 0)
      ? "max-w-3xl"
      : "max-w-2xl";
  const backdropCls = isTurnOrder ? "bg-black/45" : "bg-black/80 backdrop-blur-sm";

  const onPeekBoard = () => setPeekedPromptKey(promptKey);

  return (
    <div className={`fixed inset-0 z-40 flex items-center justify-center overflow-y-auto p-3 ${backdropCls}`}>
      <div className={`my-auto w-full ${maxWidthCls}`}>
        {prompt.type === "story" && (
          <StoryModal
            prompt={prompt}
            canUndo={canUndo}
            dispatch={dispatch}
            onInspect={onInspect}
            onPeekBoard={onPeekBoard}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "mulligan" && (
          <MulliganModal
            key={`${prompt.investigatorId}-${prompt.step ?? "select"}`}
            state={state}
            prompt={prompt}
            canUndo={canUndo}
            dispatch={dispatch}
            onInspect={onInspect}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "choose_investigator_order" && (
          <ChooseTurnOrderModal
            state={state}
            canUndo={canUndo}
            dispatch={(action) => {
              setPeekedPromptKey(null);
              dispatch(action);
            }}
            onPeekBoard={onPeekBoard}
            onInspect={onInspect}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "skill_test" && (
          <SkillTestModal
            state={state}
            test={prompt.test}
            canUndo={canUndo}
            dispatch={dispatch}
            onInspect={onInspect}
            onPeekBoard={onPeekBoard}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "assign_damage_horror" && (
          <DamageAssignModal
            state={state}
            assignment={prompt.assignment}
            canUndo={canUndo}
            dispatch={dispatch}
            onInspect={onInspect}
            onPeekBoard={onPeekBoard}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "choose_option" && (
          <ChooseOptionModal
            prompt={prompt}
            canUndo={canUndo}
            dispatch={dispatch}
            onInspect={onInspect}
            onPeekBoard={onPeekBoard}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "choose_cards" && (
          <ChooseCardsModal
            prompt={prompt}
            canUndo={canUndo}
            dispatch={dispatch}
            onInspect={onInspect}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "reorder_cards" && (
          <ReorderCardsModal
            prompt={prompt}
            canUndo={canUndo}
            dispatch={dispatch}
            onInspect={onInspect}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "reaction_window" && (
          <ReactionModal prompt={prompt} canUndo={canUndo} dispatch={dispatch} onUndo={handleUndo} />
        )}
        {prompt.type === "resolution" && (
          <ResolutionModal
            state={state}
            prompt={prompt}
            canUndo={canUndo}
            dispatch={dispatch}
            onInspect={onInspect}
            onUndo={handleUndo}
          />
        )}
        {prompt.type === "player_window" && (
          <div className="arkham-panel relative rounded-2xl p-6 text-center">
            <ArtDecoCorner position="tl" />
            <ArtDecoCorner position="br" />
            <h3 className="font-arkham text-xl text-[#f6e7c4]">{prompt.label}</h3>
            <p className="mt-2 text-sm italic text-[#b9aa8e]">Player window open for fast cards or reactions.</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <DialogUndoButton canUndo={canUndo} onUndo={handleUndo} />
              <button
                onClick={() => dispatch({ type: "PASS_PLAYER_WINDOW" })}
                className="rounded-lg border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#b28430] px-5 py-2 font-display text-xs font-bold uppercase tracking-wider text-[#140e07]"
              >
                Continue
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function StoryModal({
  prompt,
  canUndo,
  dispatch,
  onInspect,
  onPeekBoard,
  onUndo,
}: {
  prompt: Extract<PendingPrompt, { type: "story" }>;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onPeekBoard: () => void;
  onUndo: () => void;
}) {
  const isMythosDraw = prompt.kind === "mythos_draw";
  return (
    <div className="arkham-panel turn-stage-enter relative rounded-2xl p-6 shadow-2xl" data-testid="story-modal">
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      {isMythosDraw && prompt.card ? (
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="mx-auto w-44 shrink-0 sm:mx-0 sm:w-48">
            <CardThumbnail card={prompt.card} onClick={() => onInspect(prompt.card!)} className="w-full" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-rose-300">
              Mythos Phase · Encounter Card Drawn
            </div>
            <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">{prompt.title}</h2>
            {prompt.subtitle && <p className="mt-0.5 font-mono text-xs text-[#bcae92]">{prompt.subtitle}</p>}
            <div className="arkham-parchment mt-4 space-y-2 rounded-xl p-4 text-sm leading-relaxed">
              {prompt.body.map((p, idx) => (
                <div
                  key={idx}
                  className={idx === 0 ? "font-display text-[11px] font-bold uppercase tracking-wider text-[#6d4f27]" : "arkham-inline-text"}
                  dangerouslySetInnerHTML={{ __html: formatArkhamText(p) }}
                />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">
                {prompt.kind === "agenda" ? "Agenda Advances" : prompt.kind === "act" ? "Act Advances" : "Campaign Guide"}
              </div>
              <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">{prompt.title}</h2>
              {prompt.subtitle && <p className="mt-0.5 font-mono text-xs text-[#bcae92]">{prompt.subtitle}</p>}
            </div>
            {prompt.card && (
              <div className="w-28 shrink-0">
                <CardThumbnail card={prompt.card} landscape onClick={() => onInspect(prompt.card!)} className="w-full" />
              </div>
            )}
          </div>

          <div className="arkham-parchment mt-4 space-y-2.5 rounded-xl p-4 text-base leading-relaxed">
            {prompt.body.map((p, idx) => (
              <p key={idx}>{p}</p>
            ))}
          </div>
        </>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="toggle-peek-board-btn"
            onClick={onPeekBoard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/55 bg-[#1c160f] px-4 py-2 font-display text-[11px] font-bold uppercase tracking-wider text-[#f3e3be] transition hover:border-[#f0cd7e] hover:bg-[#2c2114]"
          >
            <Eye className="h-3.5 w-3.5 text-[#e4be6a]" /> View Board
          </button>
          <DialogUndoButton canUndo={canUndo} onUndo={onUndo} />
        </div>
        <button
          onClick={() => dispatch({ type: "DISMISS_STORY" })}
          data-testid="story-dismiss-btn"
          className="font-display rounded-xl border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-[#140e07] hover:brightness-110"
        >
          {prompt.buttonLabel}
        </button>
      </div>
    </div>
  );
}

function MulliganModal({
  state,
  prompt,
  canUndo,
  dispatch,
  onInspect,
  onUndo,
}: {
  state: GameState;
  prompt: Extract<PendingPrompt, { type: "mulligan" }>;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onUndo: () => void;
}) {
  const { investigatorId } = prompt;
  const inv = getInvestigator(state, investigatorId);
  const [selected, setSelected] = useState<string[]>([]);
  const isReview = prompt.step === "review";

  const toggle = (uid: string) =>
    setSelected((prev) => (prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid]));

  const invIndex = state.investigators.findIndex((i) => i.id === inv.id);
  const nextInv = invIndex + 1 < state.investigators.length ? state.investigators[invIndex + 1] : null;

  if (isReview) {
    const drawnSet = new Set(prompt.drawnUids ?? []);
    return (
      <div className="arkham-panel turn-stage-enter relative rounded-2xl p-6 shadow-2xl" data-testid="mulligan-review-modal">
        <ArtDecoCorner position="tl" />
        <ArtDecoCorner position="tr" />
        <ArtDecoCorner position="bl" />
        <ArtDecoCorner position="br" />

        <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">
          Opening Hand · New Cards Drawn
        </div>
        <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">{inv.name}&apos;s Opening Hand</h2>
        <p className="mt-1 text-sm italic text-[#bcae92]">
          Review your newly drawn cards below before continuing.
        </p>

        {(prompt.discardedNames?.length ?? 0) > 0 && (
          <div className="mt-2.5 rounded-lg border border-[#c9a24b]/35 bg-black/45 px-3 py-1.5 text-xs text-[#dfd4bc]">
            <span className="font-display text-[10px] font-bold uppercase tracking-wider text-[#d9b66b]">Replaced:</span>{" "}
            {prompt.discardedNames!.join(", ")}
          </div>
        )}
        {(prompt.skippedWeaknesses?.length ?? 0) > 0 && (
          <div className="mt-2 rounded-lg border border-purple-400/45 bg-[#2a153a]/70 px-3 py-1.5 text-xs text-purple-100">
            Weakness(es) skipped during draw and shuffled back into deck: {prompt.skippedWeaknesses!.join(", ")}
          </div>
        )}
        {(prompt.pastMidnightDiscarded?.length ?? 0) > 0 && (
          <div className="mt-2 rounded-lg border border-rose-400/50 bg-[#3a0f16]/85 px-3 py-1.5 text-xs text-rose-100">
            Past Midnight randomly discarded: {prompt.pastMidnightDiscarded!.join(", ")}
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          {inv.hand.map((c) => {
            const isNew = drawnSet.has(c.uid);
            return (
              <div
                key={c.uid}
                className={`flex flex-col gap-2 rounded-xl border p-2.5 transition ${
                  isNew
                    ? "border-emerald-300/85 bg-[#0e2920]/75 ring-2 ring-emerald-400/45"
                    : "border-[#c9a24b]/30 bg-black/45"
                }`}
              >
                <div className="flex h-4 items-center justify-center">
                  {isNew ? (
                    <span className="rounded-sm border border-emerald-200/80 bg-emerald-700/95 px-2 py-0.5 font-display text-[8px] font-bold uppercase tracking-[0.18em] text-white shadow">
                      ★ New Draw
                    </span>
                  ) : (
                    <span className="font-display text-[8px] uppercase tracking-[0.18em] text-[#8f816a]">
                      Kept
                    </span>
                  )}
                </div>
                <CardThumbnail
                  card={c.card}
                  onClick={() => onInspect(c.card)}
                  className="w-full"
                />
                <div className="truncate text-center font-arkham text-sm text-[#f6e7c4]">{c.card.name}</div>
                <div
                  className={`rounded-md py-1 text-center font-display text-[10px] font-bold uppercase tracking-wider ${
                    isNew
                      ? "border border-emerald-300/60 bg-[#175c43] text-emerald-50"
                      : "border border-white/15 bg-black/50 text-[#cfc0a2]"
                  }`}
                >
                  {isNew ? "★ New Draw" : "Kept"}
                </div>
                <button
                  type="button"
                  data-testid={`mulligan-inspect-${c.uid}`}
                  onClick={() => onInspect(c.card)}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#c9a24b]/60 bg-[#1c160f] py-1.5 font-display text-[10px] font-bold uppercase tracking-wider text-[#f3e3be] transition hover:border-[#f0cd7e] hover:bg-[#2c2114]"
                >
                  <Eye className="h-3.5 w-3.5 text-[#e4be6a]" /> Inspect Card
                </button>
              </div>
            );
          })}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#c9a24b]/25 pt-4">
          <div className="flex flex-wrap items-center gap-3 text-xs italic text-[#bcae92]">
            <DialogUndoButton canUndo={canUndo} onUndo={onUndo} className="not-italic" />
            <span>
              Showing {inv.hand.length} card{inv.hand.length === 1 ? "" : "s"} in opening hand ({drawnSet.size} newly drawn).
            </span>
          </div>
          <button
            type="button"
            data-testid="mulligan-continue-btn"
            onClick={() => dispatch({ type: "CONFIRM_MULLIGAN_REVIEW", investigatorId })}
            className="font-display rounded-xl border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-[#140e07] shadow hover:brightness-110"
          >
            {nextInv ? `Continue to ${nextInv.name}'s Mulligan →` : "Continue & Start Scenario →"}
          </button>
        </div>
      </div>
    );
  }

  const keptCount = inv.hand.length - selected.length;

  return (
    <div className="arkham-panel turn-stage-enter relative rounded-2xl p-6 shadow-2xl" data-testid="mulligan-modal">
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">
        Opening Hand · Mulligan
      </div>
      <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">{inv.name}</h2>
      <p className="mt-1 text-sm italic text-[#bcae92]">
        Click any card or its status button to toggle between <b className="not-italic text-emerald-300">Keep</b> and{" "}
        <b className="not-italic text-rose-300">Mulligan</b>. Replaced cards are reshuffled after drawing new ones.
      </p>
      {inv.setAsideWeaknesses.length > 0 && (
        <div className="mt-2 rounded-lg border border-purple-400/45 bg-[#2a153a]/70 px-3 py-1.5 text-xs text-purple-100">
          Set-aside weakness(es) skipped during draw: {inv.setAsideWeaknesses.map((w) => w.card.name).join(", ")}
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {inv.hand.map((c) => {
          const isDisc = selected.includes(c.uid);
          return (
            <div
              key={c.uid}
              className={`flex flex-col gap-2 rounded-xl border p-2.5 transition ${
                isDisc
                  ? "border-rose-400 bg-[#3d1118]/75 ring-2 ring-rose-500/45"
                  : "border-emerald-400/35 bg-black/45 hover:border-[#e6c26e]"
              }`}
            >
              <button
                type="button"
                onClick={() => toggle(c.uid)}
                className="group relative block w-full overflow-hidden rounded-[9px] text-left focus:outline-none focus:ring-2 focus:ring-[#e0ba66]"
                title={isDisc ? "Click to keep this card" : "Click to mark for Mulligan"}
              >
                <CardThumbnail card={c.card} dimmed={isDisc} className="w-full" />
                {isDisc && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-rose-950/45">
                    <span className="rounded border-2 border-rose-300/90 bg-[#7f1d27]/95 px-3 py-1 font-display text-xs font-bold uppercase tracking-[0.2em] text-rose-50 shadow-xl">
                      Mulligan
                    </span>
                  </div>
                )}
              </button>

              <div className="truncate text-center font-arkham text-sm text-[#f6e7c4]">{c.card.name}</div>

              <button
                type="button"
                data-testid={`mulligan-toggle-${c.uid}`}
                onClick={() => toggle(c.uid)}
                title={isDisc ? "Will be replaced — click to Keep" : "Click to mark for Mulligan"}
                className={`inline-flex w-full items-center justify-center gap-1.5 rounded-md border py-1.5 font-display text-[11px] font-bold uppercase tracking-wider transition ${
                  isDisc
                    ? "border-rose-300/80 bg-gradient-to-b from-[#9b2230] to-[#5e1018] text-rose-50 hover:brightness-110"
                    : "border-emerald-400/60 bg-gradient-to-b from-[#1e6a4f] to-[#0f3c2c] text-emerald-50 hover:brightness-110"
                }`}
              >
                {isDisc ? (
                  <>
                    <RotateCcw className="h-3.5 w-3.5" /> Mulligan
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" /> Keep
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid={`mulligan-inspect-${c.uid}`}
                onClick={() => onInspect(c.card)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-[#c9a24b]/60 bg-[#1c160f] py-1.5 font-display text-[10px] font-bold uppercase tracking-wider text-[#f3e3be] transition hover:border-[#f0cd7e] hover:bg-[#2c2114]"
              >
                <Eye className="h-3.5 w-3.5 text-[#e4be6a]" /> Inspect Card
              </button>
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#c9a24b]/25 pt-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <DialogUndoButton canUndo={canUndo} onUndo={onUndo} />
          <span className="text-[#dfd4bc]">
            {selected.length === 0
              ? `Keeping all ${inv.hand.length} cards — click any card to mark it for mulligan.`
              : `Replacing ${selected.length} of ${inv.hand.length} cards (keeping ${keptCount}).`}
          </span>
          <div className="flex gap-2">
            {selected.length < inv.hand.length && (
              <button
                type="button"
                onClick={() => setSelected(inv.hand.map((c) => c.uid))}
                className="font-mono text-[11px] text-[#d9b66b] underline-offset-2 hover:underline"
              >
                Select All 5
              </button>
            )}
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => setSelected([])}
                className="font-mono text-[11px] text-[#bcae92] underline-offset-2 hover:underline"
              >
                Clear Marks
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            const discards = selected;
            setSelected([]);
            dispatch({ type: "SUBMIT_MULLIGAN", investigatorId, discardUids: discards });
          }}
          data-testid="mulligan-submit-btn"
          className="font-display rounded-xl border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-[#140e07] shadow hover:brightness-110"
        >
          {selected.length > 0
            ? `Mulligan ${selected.length} Card${selected.length === 1 ? "" : "s"} & Draw ${selected.length}`
            : `Keep All ${inv.hand.length} Cards`}
        </button>
      </div>
    </div>
  );
}

function ChooseTurnOrderModal({
  state,
  canUndo,
  dispatch,
  onPeekBoard,
  onInspect,
  onUndo,
}: {
  state: GameState;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onPeekBoard: () => void;
  onInspect: (card: ArkhamCard) => void;
  onUndo: () => void;
}) {
  const unacted = getActiveInvestigators(state).filter((i) => !i.hasActedThisRound);
  const drawn = state.scenario.mythosDrawnCards ?? [];
  return (
    <div className="arkham-panel turn-stage-enter relative rounded-2xl p-6 text-center shadow-2xl" data-testid="choose-turn-modal">
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">
        Investigation Phase · Round {toRoman(state.round)}
      </div>
      <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">Choose Next Investigator</h2>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        <button
          type="button"
          data-testid="toggle-peek-board-btn"
          onClick={onPeekBoard}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/60 bg-[#1c160f] px-4 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[#f3e3be] transition hover:border-[#f0cd7e] hover:bg-[#2c2114]"
        >
          <Eye className="h-3.5 w-3.5 text-[#e4be6a]" /> View Board
        </button>
        <DialogUndoButton canUndo={canUndo} onUndo={onUndo} className="py-1.5 text-[11px]" />
      </div>

      {drawn.length > 0 && (
        <div className="mt-4 rounded-xl border border-rose-400/35 bg-black/45 p-3" data-testid="mythos-drawn-summary">
          <div className="mb-2 font-display text-[10px] font-bold uppercase tracking-[0.18em] text-rose-300">
            Drawn This Mythos Phase
          </div>
          <div className="flex flex-wrap items-start justify-center gap-4">
            {drawn.map((rec, i) => (
              <div key={`${rec.card.code}_${i}`} className="flex flex-col items-center gap-1">
                <CardThumbnail
                  card={rec.card}
                  onClick={() => onInspect(rec.card)}
                  className="w-20 sm:w-24"
                />
                <span className="max-w-[100px] truncate font-arkham text-xs text-[#f6e7c4]">
                  {rec.card.name}
                </span>
                <span className="rounded-sm border border-[#c9a24b]/35 bg-[#1c160f] px-1.5 py-0.5 font-mono text-[9px] text-[#cbb995]">
                  {rec.investigatorName.split(" ")[0]}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {unacted.map((inv) => (
          <button
            key={inv.id}
            data-testid={`pick-turn-${inv.id}`}
            onClick={() => dispatch({ type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: inv.id })}
            className="flex flex-col items-center gap-2.5 rounded-xl border border-[#c9a24b]/40 bg-black/45 p-4 transition hover:border-[#e6c26e] hover:bg-[#1e1811]"
          >
            <div className="w-44">
              <CardThumbnail card={inv.card} landscape className="w-full" />
            </div>
            <div className="font-arkham text-xl text-[#faf0d7]">{inv.name}</div>
            <div className="font-mono text-xs text-[#bcae92]">
              {inv.actionsRemaining} actions · {inv.resources} res · {inv.clues} clues
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function SkillTestModal({
  state,
  test,
  canUndo,
  dispatch,
  onInspect,
  onPeekBoard,
  onUndo,
}: {
  state: GameState;
  test: Extract<PendingPrompt, { type: "skill_test" }>["test"];
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onPeekBoard: () => void;
  onUndo: () => void;
}) {
  const inv = getInvestigator(state, test.investigatorId);
  const committedIcons = test.committedCards.reduce((s, c) => s + getSkillIconsForTest(c.card, test.skill), 0);
  const totalBeforeToken = test.baseSkillValue + committedIcons + test.fastPumpBonus;
  const ctx = test.context;
  const locCard = ctx.locationId ? getLocation(state, ctx.locationId)?.card : undefined;
  const displayCard =
    ctx.sourceCard ??
    (ctx.enemyUid ? getEnemy(state, ctx.enemyUid)?.card : undefined) ??
    locCard;
  const isEncounterTest =
    ctx.kind === "treachery" || ctx.kind === "locked_door" || ctx.kind === "agenda_willpower";
  const isLocationEvent = ctx.kind === "location_enter" || ctx.kind === "location_leave";
  const displayIsLandscape = Boolean(
    displayCard &&
      (displayCard.type_code === "agenda" ||
        displayCard.type_code === "act" ||
        displayCard.type_code === "investigator" ||
        displayCard.type_code === "scenario")
  );
  const encounterText = isEncounterTest
    ? displayCard?.type_code === "agenda"
      ? displayCard.back_text || displayCard.text
      : displayCard?.text
    : undefined;

  const ally = !ctx.peril
    ? state.investigators.find((o) => o.id !== inv.id && !o.eliminated && o.locationId === inv.locationId)
    : undefined;

  const assetOptions = getUsableAssetsForSkillTest(state, inv, test);
  const activeAssetBadge = (() => {
    if (ctx.usesFlashlight) return "Flashlight (−2 Shroud)";
    if (ctx.burglary) return "Burglary (3 res on success)";
    if (ctx.sourceCardCode === "02028") return "Rite of Seeking (Willpower)";
    if (ctx.kind === "fight" && ctx.cardUid) {
      const matched = inv.assets.find((a) => a.uid === ctx.cardUid);
      if (matched) return `${matched.card.name} (${ctx.marginDamage ? "margin" : ctx.baseDamage ?? 1} Dmg)`;
    }
    return null;
  })();

  const canWendy = !test.wendyUsed && inv.card.canonicalCode === "01005" && inv.hand.length > 0 && test.revealedTokens.length > 0;
  const canSureGamble = !test.sureGambleUsed && !test.autoFail && test.tokenModifier < 0 && inv.resources >= 2 && inv.hand.some((c) => c.card.canonicalCode === "01056");
  const canStrokeOfLuck = test.committedCards.some((c) => c.card.canonicalCode === "02271");
  const canRexElderFail = inv.card.canonicalCode === "02002" && test.revealedTokens.includes("elder_sign");
  const canCheatAct1 = state.scenario.id === "the_house_always_wins" && !state.scenario.cheatedThisRound && test.revealedTokens.length > 0;
  const canJimTrumpet = test.revealedTokens.includes("skull") && inv.assets.some((a) => a.card.canonicalCode === "02012" && !a.exhausted);
  const canLucky = !test.luckyUsed && !test.autoFail && inv.resources >= 1 && inv.hand.some((c) => c.card.canonicalCode === "01080" || c.card.canonicalCode === "01084");
  const canLookWhatIFound = test.context.kind === "investigate" && Math.abs(test.margin) <= 2 && inv.resources >= 2 && inv.hand.some((c) => c.card.canonicalCode === "01079");

  return (
    <div className="arkham-panel turn-stage-enter relative rounded-2xl p-5 shadow-2xl" data-testid="skill-test-modal">
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          {displayCard && (
            <div
              data-testid="skill-test-source-card"
              className={`${
                isEncounterTest || isLocationEvent
                  ? displayIsLandscape
                    ? "w-32 sm:w-36"
                    : "w-24 sm:w-28"
                  : displayIsLandscape
                  ? "w-20 sm:w-24"
                  : "w-14 sm:w-16"
              } shrink-0`}
            >
              <CardThumbnail
                card={displayCard}
                useBack={displayCard.type_code === "agenda" && Boolean(displayCard.backimagesrc)}
                landscape={displayIsLandscape}
                onClick={() => onInspect(displayCard)}
                className="w-full"
              />
            </div>
          )}
          <div className="min-w-0">
            <div
              className={`font-display text-[10px] font-bold uppercase tracking-[0.22em] ${
                isEncounterTest ? "text-rose-300" : "text-[#d9b66b]"
              }`}
            >
              {isEncounterTest
                ? "Encounter Card Test"
                : isLocationEvent
                ? "Location Revelation Event"
                : "Skill Test"}{" "}
              · {inv.name} {ctx.peril ? "· PERIL" : ""}
            </div>
            <h2 className="font-arkham text-2xl leading-tight text-[#faf0d7]">{test.difficultyLabel}</h2>
            {encounterText && (
              <div
                data-testid="skill-test-encounter-text"
                className="arkham-inline-text mt-1.5 line-clamp-4 rounded-lg border border-rose-400/25 bg-black/45 px-2.5 py-1.5 text-xs leading-snug text-[#e6dac1]"
                dangerouslySetInnerHTML={{ __html: formatArkhamText(encounterText) }}
              />
            )}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="toggle-peek-board-btn"
                onClick={onPeekBoard}
                className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/50 bg-[#1c160f] px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#f0cd7e]"
              >
                <Eye className="h-3 w-3 text-[#e4be6a]" /> View Board
              </button>
              <button
                type="button"
                data-testid="skill-test-undo-btn"
                disabled={!canUndo}
                onClick={onUndo}
                title="Undo last action"
                className="inline-flex items-center gap-1 rounded-md border border-[#c9a24b]/50 bg-[#1c160f] px-2.5 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-[#f3e3be] hover:border-[#f0cd7e] disabled:opacity-40"
              >
                <Undo2 className="h-3 w-3 text-[#e4be6a]" /> Undo
              </button>
              {activeAssetBadge && (
                <span
                  data-testid="skill-test-active-asset"
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-400/60 bg-[#0d2d22]/85 px-2 py-1 font-display text-[10px] font-bold uppercase tracking-wider text-emerald-200"
                >
                  <Check className="h-3 w-3" /> Active: {activeAssetBadge}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="shrink-0 rounded-xl border border-[#c9a24b]/45 bg-black/55 px-4 py-2 text-center">
          <div className="flex items-center justify-center gap-1.5 font-display text-[9px] uppercase tracking-widest text-[#bcae92]">
            <SkillIcon skill={test.skill} className="h-4 w-4 text-[#e4be6a]" />
            <span>{test.skill} vs Diff</span>
          </div>
          <div className="font-mono text-2xl font-bold text-[#faf0d7]">
            <span
              className={
                test.stage !== "commit" && test.stage !== "choose_skill"
                  ? test.succeeded
                    ? "text-emerald-300"
                    : "text-rose-300"
                  : "text-[#f0cd7e]"
              }
            >
              {test.stage === "commit" || test.stage === "choose_skill" ? totalBeforeToken : test.modifiedSkillValue}
            </span>
            <span className="mx-1.5 text-base text-[#8e8068]">vs</span>
            <span>{test.difficulty}</span>
          </div>
        </div>
      </div>

      {test.stage === "choose_skill" && test.alternateSkills && (
        <div className="mt-4">
          <p className="mb-2 text-sm italic text-[#cfc0a2]">Choose which skill to use for this test:</p>
          <div className="flex gap-2">
            {test.alternateSkills.map((sk: SkillType) => (
              <button
                key={sk}
                onClick={() => dispatch({ type: "ST_SELECT_SKILL", skill: sk })}
                className="flex-1 rounded-lg border border-[#d6ae55]/70 bg-gradient-to-b from-[#664b19] to-[#3a280b] py-3 font-display text-sm font-bold uppercase tracking-wider text-[#fff1cf] hover:from-[#7a5b20]"
              >
                {sk}
              </button>
            ))}
          </div>
        </div>
      )}

      {test.stage === "commit" && (
        <div className="mt-4 space-y-3">
          {test.committedCards.length > 0 && (
            <div className="rounded-lg border border-emerald-400/45 bg-[#0d2d22]/65 p-2.5">
              <div className="mb-1.5 font-display text-[10px] font-bold uppercase tracking-wider text-emerald-200">
                Committed (+{committedIcons} icons) — click to uncommit
              </div>
              <div className="flex flex-wrap gap-1.5">
                {test.committedCards.map((c) => (
                  <button
                    key={c.uid}
                    onClick={() => dispatch({ type: "ST_TOGGLE_COMMIT", investigatorId: c.ownerId, cardUid: c.uid })}
                    className="rounded-md border border-emerald-300/50 bg-black/50 px-2.5 py-1 text-xs text-emerald-100 hover:border-rose-400"
                  >
                    {c.card.name} (+{getSkillIconsForTest(c.card, test.skill)})
                  </button>
                ))}
              </div>
            </div>
          )}

          {assetOptions.length > 0 && (
            <div
              data-testid="skill-test-assets"
              className="rounded-lg border border-[#c9a24b]/35 bg-black/45 p-2.5"
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 font-display text-[10px] font-bold uppercase tracking-wider text-[#d9b66b]">
                <span>Usable Equipped Assets</span>
                <span className="font-mono text-[10px] font-normal normal-case text-[#bcae92]">
                  {inv.resources} res available
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {assetOptions.map((opt) => {
                  const code = opt.asset.card.canonicalCode || opt.asset.card.code;
                  const testId = `st-use-asset-${code}${opt.abilityIndex ? `-${opt.abilityIndex}` : ""}`;
                  return (
                    <button
                      key={`${opt.asset.uid}-${opt.actionKind}-${opt.abilityIndex ?? 0}`}
                      type="button"
                      data-testid={testId}
                      onClick={() =>
                        opt.actionKind === "use_asset"
                          ? dispatch({
                              type: "ST_USE_ASSET",
                              investigatorId: inv.id,
                              assetUid: opt.asset.uid,
                              abilityIndex: opt.abilityIndex,
                            })
                          : dispatch({
                              type: "ST_FAST_PUMP",
                              investigatorId: inv.id,
                              assetUid: opt.asset.uid,
                              skill: test.skill,
                            })
                      }
                      className="flex items-center gap-2.5 rounded-lg border border-[#d6ae55]/55 bg-[#23190c] p-1.5 text-left transition hover:border-[#f8dc8c] hover:bg-[#332410]"
                    >
                      <CardThumbnail card={opt.asset.card} className="w-10 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-arkham text-sm leading-tight text-[#fff1cf]">
                          {opt.label}
                        </div>
                        <div className="truncate font-mono text-[10px] font-semibold text-emerald-300">
                          {opt.effectText}
                        </div>
                        <div className="truncate font-mono text-[10px] text-[#bcae92]">
                          Cost: {opt.costText}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <div className="mb-1.5 font-display text-[10px] font-bold uppercase tracking-wider text-[#c9ae74]">
              {inv.name}&apos;s Hand — Commit matching icons
            </div>
            <div className="flex flex-wrap gap-1.5">
              {inv.hand.map((c) => {
                const icons = getSkillIconsForTest(c.card, test.skill);
                const isWeak = c.card.subtype_code === "weakness" || c.card.subtype_code === "basicweakness";
                return (
                  <button
                    key={c.uid}
                    disabled={isWeak}
                    onClick={() => dispatch({ type: "ST_TOGGLE_COMMIT", investigatorId: inv.id, cardUid: c.uid })}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-xs transition disabled:opacity-30 ${
                      icons > 0
                        ? "border-[#e2bd6b]/65 bg-[#261e12] text-[#faf0d7] hover:border-[#f8dc8c]"
                        : "border-white/15 bg-black/45 text-[#9e9076] hover:border-white/30"
                    }`}
                  >
                    <div className="font-semibold">{c.card.name}</div>
                    <div className="font-mono text-[10px] text-[#e2be71]">+{icons} icon{icons === 1 ? "" : "s"}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {ally && ally.hand.length > 0 && (
            <div>
              <div className="mb-1.5 font-display text-[10px] font-bold uppercase tracking-wider text-sky-300">
                {ally.name} (Co-located — Max 1 card)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {ally.hand.map((c) => {
                  const icons = getSkillIconsForTest(c.card, test.skill);
                  const isWeak = c.card.subtype_code === "weakness" || c.card.subtype_code === "basicweakness";
                  if (c.card.canonicalCode === "01053") return null;
                  return (
                    <button
                      key={c.uid}
                      disabled={isWeak || icons === 0}
                      onClick={() => dispatch({ type: "ST_TOGGLE_COMMIT", investigatorId: ally.id, cardUid: c.uid })}
                      className="rounded-lg border border-sky-400/45 bg-[#0d253f]/65 px-2.5 py-1 text-xs text-sky-100 hover:bg-[#173b63] disabled:opacity-30"
                    >
                      {c.card.name} (+{icons})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              onClick={() => dispatch({ type: "ST_REVEAL_TOKEN" })}
              data-testid="reveal-token-btn"
              className="font-display flex items-center gap-2 rounded-xl border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-[#140e07] hover:brightness-110"
            >
              <Sparkles className="h-4 w-4" />
              {test.context.noChaosToken ? "Resolve (No Chaos Token)" : "Reveal Chaos Token"}
            </button>
          </div>
        </div>
      )}

      {(test.stage === "token_reaction" || test.stage === "fail_reaction" || test.stage === "resolved") && (
        <div className="mt-5 flex flex-col items-center gap-4">
          {test.grotesquePending ? (
            <div className="text-center">
              <p className="mb-3 text-sm font-semibold text-purple-200">
                Grotesque Statue: Choose 1 chaos token to resolve (ignore the other):
              </p>
              <div className="flex justify-center gap-4">
                {test.grotesquePending.map((tok, i) => (
                  <button
                    key={i}
                    onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "grotesque_pick", keepIndex: i })}
                    className="flex flex-col items-center gap-2 rounded-xl border border-purple-400/50 bg-[#2a153a]/65 p-4 hover:bg-[#3f1f58]"
                  >
                    <ChaosTokenBadge token={tok} size="lg" className="chaos-token-pop" />
                    <span className="font-display text-xs font-bold uppercase text-purple-100">Keep Token {i + 1}</span>
                  </button>
                ))}
              </div>
              <button
                onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "accept" })}
                className="mt-3 text-xs italic text-[#a99a7e] hover:underline"
              >
                Skip Statue (use first token only)
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-center gap-3">
                {test.revealedTokens.map((tok, idx) => (
                  <ChaosTokenBadge key={`${tok}_${idx}`} token={tok} size="lg" className="chaos-token-pop" />
                ))}
                {test.revealedTokens.length === 0 && (
                  <div className="rounded-lg border border-emerald-400/45 bg-[#0d2d22]/65 px-4 py-2 text-xs text-emerald-100">
                    Will to Survive: No chaos token revealed!
                  </div>
                )}
              </div>

              <div
                className={`font-arkham text-2xl tracking-wide ${
                  test.succeeded ? "text-emerald-300" : "text-rose-300"
                }`}
                data-testid="skill-test-verdict"
              >
                {test.autoFail
                  ? "AUTO-FAIL!"
                  : test.succeeded
                  ? `SUCCESS (+${Math.max(0, test.margin)})`
                  : `FAILURE (by ${Math.abs(test.margin)})`}
              </div>

              {test.stage === "token_reaction" && (
                <div className="flex flex-wrap justify-center gap-2">
                  {canSureGamble && (
                    <button
                      onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "sure_gamble" })}
                      className="rounded-lg border border-emerald-300/60 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-4 py-2 font-display text-xs font-bold uppercase text-emerald-100"
                    >
                      Sure Gamble (2 res: flip − to +)
                    </button>
                  )}
                  {canStrokeOfLuck && (
                    <button
                      onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "stroke_of_luck" })}
                      className="rounded-lg border border-amber-300/70 bg-gradient-to-b from-[#6e4c14] to-[#3f2a08] px-4 py-2 font-display text-xs font-bold uppercase text-amber-100"
                    >
                      Exile Stroke of Luck (Auto-Succeed)
                    </button>
                  )}
                  {canRexElderFail && (
                    <button
                      onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "rex_elder_fail" })}
                      className="rounded-lg border border-sky-400/60 bg-[#1b4a78] px-4 py-2 font-display text-xs font-bold uppercase text-sky-100"
                    >
                      Rex: Fail &amp; Draw 3 Cards
                    </button>
                  )}
                  {canCheatAct1 && (
                    <button
                      onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "cheat_act1" })}
                      className="rounded-lg border border-purple-400/60 bg-[#4b2163] px-4 py-2 font-display text-xs font-bold uppercase text-purple-100"
                    >
                      Cheat (Treat Token as +1)
                    </button>
                  )}
                  {canJimTrumpet && (
                    <button
                      onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "jim_trumpet" })}
                      className="rounded-lg border border-purple-300/60 bg-[#3a1f52] px-4 py-2 font-display text-xs font-bold uppercase text-purple-100"
                    >
                      Jim&apos;s Trumpet: Heal 1 Horror
                    </button>
                  )}
                  {canWendy && (
                    <button
                      onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "wendy", discardUid: inv.hand[0].uid })}
                      className="rounded-lg border border-rose-400/60 bg-gradient-to-b from-[#7f1d27] to-[#440c12] px-4 py-2 font-display text-xs font-bold uppercase text-rose-100"
                    >
                      Wendy: Discard {inv.hand[0].card.name} &amp; Redraw
                    </button>
                  )}
                  <button
                    onClick={() => dispatch({ type: "ST_TOKEN_REACTION", choice: "accept" })}
                    className="rounded-lg border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#b28430] px-5 py-2 font-display text-xs font-bold uppercase text-[#140e07]"
                  >
                    Accept Token
                  </button>
                </div>
              )}

              {test.stage === "fail_reaction" && (
                <div className="flex flex-wrap justify-center gap-2">
                  {canLucky && (
                    <button
                      onClick={() => dispatch({ type: "ST_FAIL_REACTION", choice: "lucky" })}
                      className="rounded-lg border border-emerald-300/60 bg-gradient-to-b from-[#256b52] to-[#123c2d] px-4 py-2 font-display text-xs font-bold uppercase text-emerald-100"
                    >
                      Lucky! (1 res: +2 skill)
                    </button>
                  )}
                  {canLookWhatIFound && (
                    <button
                      onClick={() => dispatch({ type: "ST_FAIL_REACTION", choice: "look_what_i_found" })}
                      className="rounded-lg border border-sky-400/60 bg-[#1b4a78] px-4 py-2 font-display text-xs font-bold uppercase text-sky-100"
                    >
                      &quot;Look what I found!&quot; (2 res: +2 clues)
                    </button>
                  )}
                  <button
                    onClick={() => dispatch({ type: "ST_FAIL_REACTION", choice: "accept" })}
                    className="rounded-lg border border-white/20 bg-black/55 px-5 py-2 font-display text-xs font-bold uppercase text-[#ede4d1]"
                  >
                    Accept Failure
                  </button>
                </div>
              )}

              {test.stage === "resolved" && (
                <button
                  onClick={() => dispatch({ type: "ST_CLOSE_RESULT" })}
                  data-testid="skill-test-close-btn"
                  className="font-display rounded-xl border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-[#140e07] hover:brightness-110"
                >
                  Apply Result &amp; Continue
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function DamageAssignModal({
  state,
  assignment,
  canUndo,
  dispatch,
  onInspect,
  onPeekBoard,
  onUndo,
}: {
  state: GameState;
  assignment: Extract<PendingPrompt, { type: "assign_damage_horror" }>["assignment"];
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onPeekBoard: () => void;
  onUndo: () => void;
}) {
  const inv = getInvestigator(state, assignment.investigatorId);
  const eligible = inv.assets.filter(
    (a) =>
      (assignment.damage > 0 && (a.card.health ?? 0) > a.damage) ||
      (assignment.horror > 0 && (a.card.sanity ?? 0) > a.horror)
  );

  const [alloc, setAlloc] = useState<Record<string, { d: number; h: number }>>({});

  const totalAssetD = Object.values(alloc).reduce((s, v) => s + v.d, 0);
  const totalAssetH = Object.values(alloc).reduce((s, v) => s + v.h, 0);
  const invD = assignment.damage - totalAssetD;
  const invH = assignment.horror - totalAssetH;

  const adjust = (uid: string, kind: "d" | "h", delta: number, maxCap: number) => {
    setAlloc((prev) => {
      const cur = prev[uid] || { d: 0, h: 0 };
      const remPool = kind === "d" ? assignment.damage - totalAssetD : assignment.horror - totalAssetH;
      const nextVal = Math.max(0, Math.min(maxCap, cur[kind] + delta));
      if (delta > 0 && remPool <= 0) return prev;
      return { ...prev, [uid]: { ...cur, [kind]: nextVal } };
    });
  };

  return (
    <div
      className="arkham-panel turn-stage-enter relative rounded-2xl p-6"
      style={{ borderColor: "rgba(235, 110, 110, 0.55)" }}
      data-testid="damage-assign-modal"
    >
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 font-display text-[10px] font-bold uppercase tracking-[0.2em] text-rose-300">
            <SkullTokenSvg className="h-4 w-4" /> Assign Damage / Horror · {inv.name}
          </div>
          <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">Source: {assignment.sourceName}</h2>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <HealthChit value={assignment.damage + assignment.directDamage} />
            <SanityChit value={assignment.horror + assignment.directHorror} />
            {(assignment.directDamage > 0 || assignment.directHorror > 0) && (
              <span className="self-center font-mono text-[11px] text-rose-200">
                (includes {assignment.directDamage}D / {assignment.directHorror}H direct)
              </span>
            )}
          </div>
        </div>
        {assignment.sourceCard && (
          <div className="w-24 shrink-0 sm:w-28">
            <CardThumbnail card={assignment.sourceCard} onClick={() => onInspect(assignment.sourceCard!)} className="w-full" />
          </div>
        )}
      </div>

      <div className="mt-4 space-y-2">
        <div className="flex items-center justify-between rounded-lg border border-[#c9a24b]/40 bg-black/50 p-3 text-xs">
          <div>
            <div className="font-arkham text-base text-[#f6e7c4]">{inv.name} (Investigator)</div>
            <div className="font-mono text-[11px] text-[#bcae92]">
              HP {inv.damage}/{getInvestigatorMaxHealth(inv)} · Hor {inv.horror}/{getInvestigatorMaxSanity(inv)}
            </div>
          </div>
          <div className="flex gap-3 font-mono font-bold">
            <span className="text-rose-300">+{invD + assignment.directDamage} Dmg</span>
            <span className="text-sky-300">+{invH + assignment.directHorror} Hor</span>
          </div>
        </div>

        {eligible.map((a) => {
          const capD = Math.max(0, (a.card.health ?? 0) - a.damage);
          const capH = Math.max(0, (a.card.sanity ?? 0) - a.horror);
          const cur = alloc[a.uid] || { d: 0, h: 0 };
          return (
            <div key={a.uid} className="flex items-center justify-between rounded-lg border border-white/15 bg-black/40 p-2.5 text-xs">
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-[#f3e3be]">
                  <Shield className="h-3.5 w-3.5 text-[#d9af52]" /> {a.card.name}
                </div>
                <div className="font-mono text-[10px] text-[#a99a7e]">
                  {a.card.health ? `HP left: ${capD}` : ""} {a.card.sanity ? `San left: ${capH}` : ""}
                </div>
              </div>
              <div className="flex gap-3">
                {assignment.damage > 0 && capD > 0 && (
                  <div className="flex items-center gap-1">
                    <button onClick={() => adjust(a.uid, "d", -1, capD)} className="rounded border border-rose-400/50 bg-[#440c12] px-1.5 py-0.5 text-rose-100">-</button>
                    <span className="w-7 text-center font-mono font-bold text-rose-200">{cur.d}D</span>
                    <button onClick={() => adjust(a.uid, "d", 1, capD)} className="rounded border border-rose-400/50 bg-[#7f1d27] px-1.5 py-0.5 text-white">+</button>
                  </div>
                )}
                {assignment.horror > 0 && capH > 0 && (
                  <div className="flex items-center gap-1">
                    <button onClick={() => adjust(a.uid, "h", -1, capH)} className="rounded border border-sky-400/50 bg-[#0d253f] px-1.5 py-0.5 text-sky-100">-</button>
                    <span className="w-7 text-center font-mono font-bold text-sky-200">{cur.h}H</span>
                    <button onClick={() => adjust(a.uid, "h", 1, capH)} className="rounded border border-sky-400/50 bg-[#1b4a78] px-1.5 py-0.5 text-white">+</button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="toggle-peek-board-btn"
            onClick={onPeekBoard}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/55 bg-[#1c160f] px-4 py-2 font-display text-[11px] font-bold uppercase tracking-wider text-[#f3e3be] transition hover:border-[#f0cd7e] hover:bg-[#2c2114]"
          >
            <Eye className="h-3.5 w-3.5 text-[#e4be6a]" /> View Board
          </button>
          <DialogUndoButton canUndo={canUndo} onUndo={onUndo} />
        </div>
        <button
          onClick={() =>
            dispatch({
              type: "SUBMIT_DAMAGE_ASSIGNMENT",
              invDamage: invD,
              invHorror: invH,
              assetAssignments: Object.entries(alloc).map(([uid, v]) => ({
                uid,
                damage: v.d,
                horror: v.h,
              })),
            })
          }
          className="font-display rounded-xl border border-rose-400/70 bg-gradient-to-b from-[#7f1d27] to-[#440c12] px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-rose-50 hover:brightness-110"
        >
          Apply Damage &amp; Horror
        </button>
      </div>
    </div>
  );
}

function ChooseOptionModal({
  prompt,
  canUndo,
  dispatch,
  onInspect,
  onPeekBoard,
  onUndo,
}: {
  prompt: Extract<PendingPrompt, { type: "choose_option" }>;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onPeekBoard: () => void;
  onUndo: () => void;
}) {
  return (
    <div data-testid="choose-option-modal" className="arkham-panel turn-stage-enter relative rounded-2xl p-6">
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">Decision Required</div>
          <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">{prompt.title}</h2>
          <p className="mt-2 font-story text-base text-[#dfd4bc]">{prompt.body}</p>
        </div>
        {prompt.card && (
          <div className="w-24 shrink-0 sm:w-28">
            <CardThumbnail card={prompt.card} onClick={() => onInspect(prompt.card!)} className="w-full" />
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-col gap-2">
        {prompt.options.map((opt) => (
          <button
            key={opt.id}
            data-testid={`choose-option-${opt.id}`}
            disabled={opt.disabled}
            onClick={() => dispatch({ type: "CHOOSE_OPTION", optionId: opt.id })}
            className="rounded-xl border border-[#c9a24b]/40 bg-black/45 px-4 py-3 text-left transition hover:border-[#e6c26e] hover:bg-[#1e1811] disabled:opacity-40"
          >
            <div className="font-semibold text-[#f7eed9]">{opt.label}</div>
            {opt.description && <div className="mt-0.5 text-xs italic text-[#bcae92]">{opt.description}</div>}
          </button>
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-start gap-2">
        <button
          type="button"
          data-testid="toggle-peek-board-btn"
          onClick={onPeekBoard}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#c9a24b]/55 bg-[#1c160f] px-4 py-1.5 font-display text-[10px] font-bold uppercase tracking-wider text-[#f3e3be] transition hover:border-[#f0cd7e] hover:bg-[#2c2114]"
        >
          <Eye className="h-3.5 w-3.5 text-[#e4be6a]" /> View Board
        </button>
        <DialogUndoButton canUndo={canUndo} onUndo={onUndo} className="py-1.5" />
      </div>
    </div>
  );
}

function ChooseCardsModal({
  prompt,
  canUndo,
  dispatch,
  onInspect,
  onUndo,
}: {
  prompt: Extract<PendingPrompt, { type: "choose_cards" }>;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onUndo: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const toggle = (uid: string) => {
    setSelected((prev) => {
      if (prev.includes(uid)) return prev.filter((x) => x !== uid);
      if (prev.length >= prompt.maxSelect) {
        return prompt.maxSelect === 1 ? [uid] : prev;
      }
      return [...prev, uid];
    });
  };
  const valid = selected.length >= prompt.minSelect && selected.length <= prompt.maxSelect;

  return (
    <div className="arkham-panel turn-stage-enter relative rounded-2xl p-6">
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      <div className="font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#d9b66b]">Select Cards</div>
      <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">{prompt.title}</h2>
      <p className="mt-1 text-sm italic text-[#bcae92]">{prompt.body}</p>
      <div className="mt-4 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
        {prompt.cards.map((c) => {
          const isSel = selected.includes(c.uid);
          return (
            <button
              key={c.uid}
              onClick={() => toggle(c.uid)}
              className={`flex flex-col gap-1 rounded-lg border p-1.5 transition ${
                isSel ? "border-[#e4be6a] bg-[#2a2114] ring-2 ring-[#e4be6a]/55" : "border-white/15 bg-black/45"
              }`}
            >
              <CardThumbnail card={c.card} className="w-full" />
              <span className="truncate font-display text-[9px] font-bold text-[#f3e3be]">{c.card.name}</span>
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  onInspect(c.card);
                }}
                className="font-mono text-[9px] text-[#d9b66b] hover:underline"
              >
                Inspect
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <DialogUndoButton canUndo={canUndo} onUndo={onUndo} />
          <span className="font-mono text-xs text-[#bcae92]">
            Selected: {selected.length} (need {prompt.minSelect}–{prompt.maxSelect})
          </span>
        </div>
        <button
          disabled={!valid}
          onClick={() => dispatch({ type: "CHOOSE_CARDS", selectedUids: selected })}
          className="font-display rounded-lg border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-5 py-2 text-xs font-bold uppercase text-[#140e07] disabled:opacity-40"
        >
          Confirm Selection
        </button>
      </div>
    </div>
  );
}

function ReorderCardsModal({
  prompt,
  canUndo,
  dispatch,
  onInspect,
  onUndo,
}: {
  prompt: Extract<PendingPrompt, { type: "reorder_cards" }>;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onUndo: () => void;
}) {
  const [order, setOrder] = useState(prompt.cards);
  const move = (idx: number, dir: -1 | 1) => {
    const next = idx + dir;
    if (next < 0 || next >= order.length) return;
    const copy = [...order];
    [copy[idx], copy[next]] = [copy[next], copy[idx]];
    setOrder(copy);
  };
  return (
    <div className="arkham-panel turn-stage-enter relative rounded-2xl p-6">
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="br" />
      <h2 className="font-arkham text-2xl text-[#faf0d7]">{prompt.title}</h2>
      <p className="mt-1 text-sm italic text-[#bcae92]">{prompt.body}</p>
      <div className="mt-4 space-y-2">
        {order.map((c, idx) => (
          <div key={c.uid} className="flex items-center justify-between rounded-lg border border-[#c9a24b]/35 bg-black/45 p-2.5">
            <div className="flex items-center gap-3">
              <span className="rounded bg-gradient-to-b from-[#e4be6a] to-[#b28430] px-2 py-0.5 font-mono text-xs font-bold text-[#140e07]">
                #{idx + 1}
              </span>
              <button onClick={() => onInspect(c.card)} className="font-arkham text-base text-[#f7eed9] hover:underline">
                {c.card.name}
              </button>
            </div>
            <div className="flex gap-1">
              <button onClick={() => move(idx, -1)} disabled={idx === 0} className="rounded border border-[#c9a24b]/35 bg-black/50 p-1 text-[#e6c882] disabled:opacity-30">
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button onClick={() => move(idx, 1)} disabled={idx === order.length - 1} className="rounded border border-[#c9a24b]/35 bg-black/50 p-1 text-[#e6c882] disabled:opacity-30">
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <DialogUndoButton canUndo={canUndo} onUndo={onUndo} />
        <button
          onClick={() => dispatch({ type: "SUBMIT_REORDER", orderedUids: order.map((c) => c.uid) })}
          className="font-display rounded-lg border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-5 py-2 text-xs font-bold uppercase text-[#140e07]"
        >
          Confirm Order
        </button>
      </div>
    </div>
  );
}

function ReactionModal({
  prompt,
  canUndo,
  dispatch,
  onUndo,
}: {
  prompt: Extract<PendingPrompt, { type: "reaction_window" }>;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onUndo: () => void;
}) {
  return (
    <div className="arkham-panel turn-stage-enter relative rounded-2xl p-6" style={{ borderColor: "rgba(92, 214, 159, 0.48)" }}>
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="br" />
      <div className="flex items-center gap-1.5 font-display text-[10px] font-bold uppercase tracking-[0.22em] text-emerald-300">
        <Flame className="h-3.5 w-3.5" /> Reaction Window
      </div>
      <h2 className="font-arkham mt-1 text-2xl text-[#faf0d7]">{prompt.title}</h2>
      <p className="mt-2 font-story text-base text-[#dfd4bc]">{prompt.body}</p>
      <div className="mt-4 flex flex-col gap-2">
        {prompt.options.map((opt) => (
          <button
            key={opt.id}
            onClick={() => dispatch({ type: "RESOLVE_REACTION", optionId: opt.id })}
            className="rounded-xl border border-emerald-400/50 bg-[#0d2d22]/75 px-4 py-2.5 text-left text-sm font-semibold text-emerald-100 hover:bg-[#144736]"
          >
            {opt.label}
          </button>
        ))}
        <button
          onClick={() => dispatch({ type: "RESOLVE_REACTION", optionId: "skip" })}
          className="rounded-xl border border-white/15 bg-black/45 px-4 py-2 text-center font-display text-xs font-bold uppercase tracking-wider text-[#bcae92] hover:border-[#c9a24b]/50"
        >
          Skip Reaction
        </button>
      </div>
      <div className="mt-4 flex justify-start">
        <DialogUndoButton canUndo={canUndo} onUndo={onUndo} />
      </div>
    </div>
  );
}

function ResolutionModal({
  state,
  prompt,
  canUndo,
  dispatch,
  onInspect,
  onUndo,
}: {
  state: GameState;
  prompt: Extract<PendingPrompt, { type: "resolution" }>;
  canUndo: boolean;
  dispatch: (action: GameAction) => void;
  onInspect: (card: ArkhamCard) => void;
  onUndo: () => void;
}) {
  const [litaTarget, setLitaTarget] = useState<string>(state.leadInvestigatorId);
  const [storyAssetAssignments, setStoryAssetAssignments] = useState<Record<string, string>>(() =>
    Object.fromEntries((prompt.storyAssetOffers ?? []).map((o) => [o.code, state.leadInvestigatorId]))
  );
  const [upgrades, setUpgrades] = useState<Array<{ invId: string; addCode: string }>>([]);

  const adjustUpgrade = (invId: string, card: ArkhamCard, delta: 1 | -1) => {
    const inv = state.investigators.find((i) => i.id === invId)!;
    const cost = getCardXpCost(card);
    const deckLimit = card.deck_limit ?? 2;
    const alreadyInDeck = inv.deckCardCodes.filter((c) => c === card.code).length;
    const maxAddable = Math.max(0, deckLimit - alreadyInDeck);

    setUpgrades((prev) => {
      const currentCount = prev.filter((u) => u.invId === invId && u.addCode === card.code).length;
      if (delta === -1) {
        if (currentCount <= 0) return prev;
        const idx = prev.findIndex((u) => u.invId === invId && u.addCode === card.code);
        return idx === -1 ? prev : [...prev.slice(0, idx), ...prev.slice(idx + 1)];
      }
      const spent = prev
        .filter((u) => u.invId === invId)
        .reduce((s, u) => {
          const uc = inv.cardsByCode[u.addCode] ?? ALL_BUNDLED_CARDS_BY_CODE[u.addCode];
          return s + (uc ? getCardXpCost(uc) : 0);
        }, 0);
      if (currentCount >= maxAddable || spent + cost > inv.xp) return prev;
      return [...prev, { invId, addCode: card.code }];
    });
  };

  return (
    <div className="arkham-panel turn-stage-enter relative rounded-2xl p-6" data-testid="resolution-modal">
      <ArtDecoCorner position="tl" />
      <ArtDecoCorner position="tr" />
      <ArtDecoCorner position="bl" />
      <ArtDecoCorner position="br" />

      <div className="flex items-center gap-2 font-display text-[10px] font-bold uppercase tracking-[0.22em] text-[#e2be71]">
        <Trophy className="h-4 w-4" />
        {prompt.outcome === "win"
          ? "Campaign Victory!"
          : prompt.outcome === "lose"
          ? "Campaign Defeat"
          : prompt.outcome === "survived"
          ? "Campaign Survived"
          : "Scenario Resolution"}
      </div>
      <h2 className="font-arkham mt-1 text-3xl text-[#faf0d7]">{prompt.title}</h2>

      <div className="arkham-parchment mt-4 space-y-2 rounded-xl p-4 text-base leading-relaxed">
        {prompt.body.map((b, i) => (
          <p key={i}>{b}</p>
        ))}
      </div>

      <div className="mt-4">
        <ArtDecoDivider label="Case File Record" />
      </div>

      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-[#c9a24b]/40 bg-[#2c2111]/60 p-3 text-xs">
          <div className="font-display text-[10px] font-bold uppercase tracking-wider text-[#efd084]">
            Experience &amp; Victory Display
          </div>
          <div className="mt-1 font-mono text-xl font-bold text-[#ffefc8]">+{prompt.xpAwarded} XP</div>
          {prompt.victoryDisplay.map((v) => (
            <div key={v.code} className="flex justify-between text-[#e8dcc2]">
              <span>{v.name}</span>
              <span className="font-mono font-bold text-[#efd084]">V{v.victory}</span>
            </div>
          ))}
        </div>
        <div className="rounded-lg border border-[#c9a24b]/30 bg-black/45 p-3 text-xs">
          <div className="font-display text-[10px] font-bold uppercase tracking-wider text-[#d9b66b]">
            Campaign Log Updates
          </div>
          <ul className="mt-1 space-y-1 text-[#dfd4bc]">
            {prompt.campaignNotesAdded.map((n, i) => <li key={i}>• {n}</li>)}
            {prompt.traumaNotes.map((t, i) => <li key={`t_${i}`} className="text-rose-300">• {t}</li>)}
          </ul>
        </div>
      </div>

      {prompt.litaAvailable && prompt.nextScenarioId && (
        <div className="mt-4 rounded-lg border border-emerald-400/45 bg-[#0d2d22]/65 p-3 text-xs">
          <div className="font-display font-bold uppercase tracking-wider text-emerald-200">
            Add Lita Chantler (Story Asset) to deck:
          </div>
          <div className="mt-2 flex gap-2">
            {state.investigators.map((i) => (
              <button
                key={i.id}
                onClick={() => setLitaTarget(i.id)}
                className={`rounded-lg px-3 py-1.5 font-display text-xs font-bold uppercase ${
                  litaTarget === i.id
                    ? "border border-emerald-300/70 bg-gradient-to-b from-[#256b52] to-[#123c2d] text-white"
                    : "border border-white/15 bg-black/45 text-emerald-200"
                }`}
              >
                {i.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {prompt.interludeNotes && prompt.interludeNotes.length > 0 && (
        <div className="mt-4 rounded-lg border border-amber-400/45 bg-[#2a1f0e]/75 p-3 text-xs">
          <div className="font-display font-bold uppercase tracking-wider text-amber-200">
            Campaign Interlude
          </div>
          <ul className="mt-1 space-y-1 text-[#f3e3be]">
            {prompt.interludeNotes.map((n, i) => (
              <li key={i}>• {n}</li>
            ))}
          </ul>
        </div>
      )}

      {prompt.storyAssetOffers && prompt.storyAssetOffers.length > 0 && prompt.nextScenarioId && (
        <div className="mt-4 space-y-2 rounded-lg border border-emerald-400/45 bg-[#0d2d22]/65 p-3 text-xs">
          <div className="font-display font-bold uppercase tracking-wider text-emerald-200">
            Assign Earned Story Assets:
          </div>
          {prompt.storyAssetOffers.map((offer) => (
            <div key={offer.code} className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-[#faf0d7]">{offer.name}</span>
              <div className="flex gap-1.5">
                {state.investigators.map((i) => (
                  <button
                    key={`${offer.code}_${i.id}`}
                    type="button"
                    onClick={() => setStoryAssetAssignments((prev) => ({ ...prev, [offer.code]: i.id }))}
                    className={`rounded-md px-2.5 py-1 font-display text-[10px] font-bold uppercase ${
                      (storyAssetAssignments[offer.code] ?? state.leadInvestigatorId) === i.id
                        ? "border border-emerald-300/70 bg-gradient-to-b from-[#256b52] to-[#123c2d] text-white"
                        : "border border-white/15 bg-black/45 text-emerald-200"
                    }`}
                  >
                    {i.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {prompt.nextScenarioId && (
        <div className="mt-4 rounded-lg border border-[#c9a24b]/30 bg-black/45 p-3">
          <div className="mb-2 font-display text-[10px] font-bold uppercase tracking-wider text-[#d9b66b]">
            Spend XP on Deck Upgrades (Optional · Core &amp; Dunwich)
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {state.investigators.map((inv) => {
              const opts = getUpgradeOptions(inv.card, inv.xp, state.campaignLog);
              const invUpgrades = upgrades.filter((u) => u.invId === inv.id);
              const spent = invUpgrades.reduce((s, u) => {
                const uc = inv.cardsByCode[u.addCode] ?? ALL_BUNDLED_CARDS_BY_CODE[u.addCode];
                return s + (uc ? getCardXpCost(uc) : 0);
              }, 0);
              const remainingXp = inv.xp - spent;
              const totalSelected = invUpgrades.length;
              return (
                <div key={inv.id} className="text-xs">
                  <div className="mb-1.5 font-arkham text-sm text-[#f6e7c4]">
                    {inv.name}{" "}
                    <span className="font-mono text-xs text-[#efd084]">
                      ({remainingXp} XP left{totalSelected > 0 ? ` · ${totalSelected} selected` : ""})
                    </span>
                  </div>
                  <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
                    {opts.map((card) => {
                      const cost = getCardXpCost(card);
                      const deckLimit = card.deck_limit ?? 2;
                      const alreadyInDeck = inv.deckCardCodes.filter((c) => c === card.code).length;
                      const maxAddable = Math.max(0, deckLimit - alreadyInDeck);
                      const qty = invUpgrades.filter((u) => u.addCode === card.code).length;
                      const lowerCopies = inv.deckCardCodes.filter((c) => {
                        if (c === card.code) return false;
                        const existing = inv.cardsByCode[c] ?? ALL_BUNDLED_CARDS_BY_CODE[c];
                        return Boolean(existing && existing.name === card.name && (existing.xp ?? 0) < (card.xp ?? 0));
                      }).length;
                      const canAdd = qty < maxAddable && cost <= remainingXp;
                      return (
                        <div
                          key={card.code}
                          className={`flex items-center justify-between gap-2 rounded border px-2 py-1 text-[11px] ${
                            qty > 0
                              ? "border-emerald-300/60 bg-[#0d2d22]/75 text-emerald-100"
                              : "border-white/10 bg-[#14100d] text-[#d5c8ae]"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onInspect(card)}
                            title={`Inspect ${card.name}`}
                            className="flex min-w-0 flex-1 items-center gap-1.5 text-left hover:text-[#fff1cf]"
                          >
                            <span className="truncate font-semibold">{card.name}</span>
                            {lowerCopies > 0 && (
                              <span className="shrink-0 rounded border border-amber-400/40 bg-amber-950/60 px-1 font-mono text-[9px] text-amber-200">
                                Replaces Lv0
                              </span>
                            )}
                          </button>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="font-mono font-bold text-[#efd084]">{cost} XP</span>
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                data-testid={`upg-minus-${inv.id}-${card.code}`}
                                disabled={qty <= 0}
                                onClick={() => adjustUpgrade(inv.id, card, -1)}
                                aria-label={`Remove one ${card.name}`}
                                className="rounded border border-[#c9a24b]/40 bg-black/50 p-0.5 text-[#f3e3be] hover:border-[#f0cd7e] disabled:opacity-30"
                              >
                                <Minus className="h-3 w-3" />
                              </button>
                              <span
                                data-testid={`upg-qty-${inv.id}-${card.code}`}
                                className="w-4 text-center font-mono text-[11px] font-bold"
                              >
                                {qty}
                              </span>
                              <button
                                type="button"
                                data-testid={`upg-plus-${inv.id}-${card.code}`}
                                disabled={!canAdd}
                                onClick={() => adjustUpgrade(inv.id, card, 1)}
                                aria-label={`Add one ${card.name}`}
                                className="rounded border border-[#c9a24b]/40 bg-black/50 p-0.5 text-[#f3e3be] hover:border-[#f0cd7e] disabled:opacity-30"
                              >
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {opts.length === 0 && <div className="text-[11px] italic text-[#8a7c64]">No affordable upgrades</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <DialogUndoButton canUndo={canUndo} onUndo={onUndo} />
        <button
          onClick={() =>
            dispatch({
              type: "PROCEED_RESOLUTION",
              addLitaToInvId: prompt.litaAvailable ? litaTarget : undefined,
              storyAssetAssignments: prompt.storyAssetOffers?.length ? storyAssetAssignments : undefined,
              upgrades,
            })
          }
          className="font-display rounded-xl border border-[#f2d080]/70 bg-gradient-to-b from-[#e4be6a] to-[#a97b28] px-6 py-2.5 text-xs font-bold uppercase tracking-widest text-[#140e07] hover:brightness-110"
        >
          {prompt.nextScenarioId ? "Proceed to Next Scenario →" : "Close Campaign"}
        </button>
      </div>
      <span className="hidden" dangerouslySetInnerHTML={{ __html: formatArkhamText("") }} />
    </div>
  );
}
