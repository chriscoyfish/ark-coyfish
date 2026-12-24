import {
  CardInstance,
  Continuation,
  GameAction,
  GameState,
  InvestigatorState,
  SkillTestState,
  SkillType,
} from "./types";
import { addLog, allocUid, shuffle } from "./rng";
import {
  canPlayCardNow,
  getActiveInvestigators,
  getCurrentAct,
  getEffectiveSkill,
  getEnemiesAtLocation,
  getEnemy,
  getEnemyEvade,
  getEnemyFight,
  getEnemyMaxHealth,
  getEngagedEnemies,
  getEngagedReadyEnemies,
  getInitialUses,
  getInvestigator,
  getInvestigatorMaxHealth,
  getInvestigatorMaxSanity,
  getLocation,
  getLocationShroud,
  getMoveTargets,
  getPlayCost,
  getSlotConflicts,
  hasTrait,
  isElite,
  isInvestigatorTextBlank,
  isMassive,
  isRetaliate,
} from "./queries";
import {
  advanceAct,
  canAdvanceAct,
  checkInvestigatorDefeat,
  cloneState,
  dealDamageToEnemy,
  defeatEnemy,
  discardAssetFromPlay,
  discardCardFromHand,
  discardEncounterCard,
  discardRandomFromHand,
  discoverClues,
  drawEncounterCard,
  drawPlayerCard,
  eliminateInvestigator,
  enterFailReactionOrResolve,
  enterTokenOrFailReaction,
  handlePostDamageTriggers,
  moveInvestigatorToLocation,
  placeAssetIntoPlay,
  placeDoomOnAgenda,
  queueDamageAssignment,
  recalcSkillTest,
  resolveRandomBasicWeaknessForDeck,
  revealTokensForSkillTest,
  spawnEnemyFromCard,
  spendGroupClues,
  startSkillTest,
} from "./helpers";
import {
  beginEnemyPhase,
  beginMythosPhase,
  executeEnemyAttack,
  finishEnemyPhase,
  resolveEncounterDraw,
  resolveTreacheryRevelation,
  resumeContinuation,
  runDevourerAgenda2Loop,
  runEndOfRoundEffects,
  runEndOfTurnTriggers,
  runEnemyAttacksQueue,
  runMythosDrawNext,
  runUmordhothWrathLoop,
  startInvestigatorTurn,
  endInvestigatorTurn,
} from "./encounter";
import { buildResolutionPrompt, finalizeMulliganForInvestigator, setupScenarioBoard } from "./campaign";
import { drawTokenFromBag, evaluateChaosToken, formatToken, isSymbolToken } from "./chaosBag";
import { parseCardFeatures } from "./genericCardParser";
import { CORE_CARDS_BY_CODE, getCoreCard } from "@/data/notzData";

const AOO_EXEMPT_ACTIONS = new Set([
  "ACTION_FIGHT",
  "ACTION_EVADE",
  "ACTION_PARLEY_ENEMY",
  "ACTION_SACRIFICE_LITA",
  "ACTION_RESIGN",
  "FAST_ACTIVATE_INVESTIGATOR",
  "FAST_ACTIVATE_ASSET",
  "FAST_ACTIVATE_THREAT",
  "FAST_PLAY_EVENT",
]);

export function gameReducer(prevState: GameState, action: GameAction): GameState {
  const state = cloneState(prevState);

  if (action.type === "TOGGLE_STRICT_WINDOWS") {
    state.strictWindows = !state.strictWindows;
    addLog(state, "system", `Player windows set to ${state.strictWindows ? "Strict" : "Smart Auto-Pass"}.`);
    return state;
  }

  // Tier 3 Tabletop Assist actions work anytime
  if (handleAssistAction(state, action)) {
    return state;
  }

  switch (action.type) {
    case "DISMISS_STORY": {
      if (state.pendingPrompt?.type !== "story") return state;
      const cont = state.pendingPrompt.continuation;
      state.pendingPrompt = null;
      if (cont?.type === "mulligan_next") {
        const inv = state.investigators[cont.invIndex];
        if (inv) {
          state.pendingPrompt = { type: "mulligan", investigatorId: inv.id };
        } else {
          beginMythosPhase(state);
        }
        return state;
      }
      if (cont?.type === "agenda_advance_resolve") {
        resumeContinuation(state, cont);
        if (!state.pendingPrompt && state.promptQueue.length > 0) {
          state.pendingPrompt = state.promptQueue.shift()!;
        }
        return state;
      }
      if (cont && cont.type !== "none") {
        resumeContinuation(state, cont);
        if (!state.pendingPrompt && state.promptQueue.length > 0) {
          state.pendingPrompt = state.promptQueue.shift()!;
        }
        return state;
      }
      if (state.promptQueue.length > 0) {
        state.pendingPrompt = state.promptQueue.shift()!;
      }
      return state;
    }

    case "SUBMIT_MULLIGAN": {
      if (state.pendingPrompt?.type !== "mulligan" || state.pendingPrompt.step === "review") return state;
      const inv = getInvestigator(state, action.investigatorId);
      const result = finalizeMulliganForInvestigator(state, inv, action.discardUids);
      if (action.discardUids.length > 0) {
        state.pendingPrompt = {
          type: "mulligan",
          investigatorId: inv.id,
          step: "review",
          drawnUids: result.drawnUids,
          discardedNames: result.discardedNames,
          skippedWeaknesses: result.skippedWeaknesses,
          pastMidnightDiscarded: result.pastMidnightDiscarded,
        };
        return state;
      }
      state.pendingPrompt = null;
      const idx = state.investigators.findIndex((i) => i.id === inv.id);
      if (idx + 1 < state.investigators.length) {
        state.pendingPrompt = {
          type: "mulligan",
          investigatorId: state.investigators[idx + 1].id,
        };
      } else {
        beginMythosPhase(state);
      }
      return state;
    }

    case "CONFIRM_MULLIGAN_REVIEW": {
      if (state.pendingPrompt?.type !== "mulligan" || state.pendingPrompt.step !== "review") return state;
      const inv = getInvestigator(state, action.investigatorId);
      state.pendingPrompt = null;
      const idx = state.investigators.findIndex((i) => i.id === inv.id);
      if (idx + 1 < state.investigators.length) {
        state.pendingPrompt = {
          type: "mulligan",
          investigatorId: state.investigators[idx + 1].id,
        };
      } else {
        beginMythosPhase(state);
      }
      return state;
    }

    case "CHOOSE_ACTIVE_INVESTIGATOR": {
      if (state.pendingPrompt?.type !== "choose_investigator_order") return state;
      state.pendingPrompt = null;
      startInvestigatorTurn(state, action.investigatorId);
      return state;
    }

    case "PASS_PLAYER_WINDOW": {
      if (state.pendingPrompt?.type !== "player_window") return state;
      const cont = state.pendingPrompt.continuation;
      state.pendingPrompt = null;
      resumeContinuation(state, cont);
      return state;
    }

    case "PASS_TURN": {
      if (state.phase !== "investigation" || state.pendingPrompt) return state;
      const inv = getInvestigator(state, action.investigatorId);
      addLog(state, "action", `${inv.name} ends their turn.`, inv.id);
      endInvestigatorTurn(state, inv.id);
      return state;
    }

    case "ACTION_ADVANCE_ACT": {
      if (state.pendingPrompt) return state;
      const check = canAdvanceAct(state);
      if (!check.can) return state;
      const act = getCurrentAct(state);
      if (!act) return state;
      const code = act.canonicalCode || act.code;
      if (code === "01123") {
        // Midnight Masks: Action to spend 2*i clues to draw from Cultist deck
        const inv = getInvestigator(state, action.investigatorId || state.activeInvestigatorId);
        if (state.phase !== "investigation" || inv.actionsRemaining <= 0) return state;
        const needed = 2 * state.investigators.length;
        if (!spendGroupClues(state, needed)) return state;
        inv.actionsRemaining -= 1;
        const cultist = state.scenario.cultistDeck.shift();
        if (cultist) {
          addLog(state, "story", `${inv.name} spends ${needed} clues to uncover a Cultist: ${cultist.card.name}!`, inv.id);
          spawnEnemyFromCard(state, cultist.card, inv, { isCultistDeck: true });
        }
        checkAutoEndTurn(state, inv);
        return state;
      }
      const needed = act.clues_fixed ? (act.clues ?? 0) : (act.clues ?? 0) * state.investigators.length;
      if (spendGroupClues(state, needed)) {
        advanceAct(state);
      }
      return state;
    }

    case "ACTION_INVESTIGATE": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const loc = getLocation(state, inv.locationId);
      if (!loc) return state;
      if (loc.attachments.some((a) => a.card.canonicalCode === "01174")) {
        addLog(state, "system", `${loc.card.name} is locked by Locked Door and cannot be investigated!`);
        return state;
      }
      inv.actionsRemaining -= 1;
      performWithAoO(state, inv, action, () => {
        initiateInvestigate(state, inv, loc.id, { flashlight: false });
      });
      return state;
    }

    case "ACTION_MOVE": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const targets = getMoveTargets(state, inv.locationId);
      if (!targets.some((t) => t.id === action.targetLocationId)) return state;

      // Frozen in Fear (01164): first Move/Fight/Evade each round costs 1 extra action
      const extraCost = getFrozenInFearCost(inv);
      if (inv.actionsRemaining < 1 + extraCost) {
        addLog(state, "system", `${inv.name} needs ${1 + extraCost} actions to move (Frozen in Fear).`, inv.id);
        return state;
      }
      inv.actionsRemaining -= 1 + extraCost;
      if (extraCost > 0) inv.frozenInFearUsedThisRound = true;

      performWithAoO(state, inv, action, () => {
        // Twisting Paths (01151): Forced - When moving out, test Intellect (3). Fail -> cancel move
        if (inv.locationId === "01151") {
          startSkillTest(state, {
            investigatorId: inv.id,
            skill: "intellect",
            difficulty: 3,
            difficultyLabel: "Twisting Paths (Intellect 3)",
            context: {
              kind: "location_leave",
              locationId: "01151",
              targetLocationId: action.targetLocationId,
              sourceName: "Twisting Paths",
            },
          });
          return;
        }
        moveInvestigatorToLocation(state, inv, action.targetLocationId);
      });
      return state;
    }

    case "ACTION_DRAW": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      inv.actionsRemaining -= 1;
      performWithAoO(state, inv, action, () => {
        drawPlayerCard(state, inv, { source: "Draw action" });
      });
      return state;
    }

    case "ACTION_RESOURCE": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      inv.actionsRemaining -= 1;
      performWithAoO(state, inv, action, () => {
        inv.resources += 1;
        addLog(state, "action", `${inv.name} gains 1 resource (${inv.resources}).`, inv.id);
      });
      return state;
    }

    case "ACTION_ENGAGE": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const enemy = getEnemy(state, action.enemyUid);
      if (!enemy || enemy.locationId !== inv.locationId || isMassive(enemy)) return state;
      inv.actionsRemaining -= 1;
      performWithAoO(state, inv, action, () => {
        enemy.engagedWith = inv.id;
        addLog(state, "action", `${inv.name} engages ${enemy.card.name}.`, inv.id);
        if (enemy.card.canonicalCode === "01181") {
          queueDamageAssignment(state, {
            investigatorId: inv.id,
            damage: 0,
            horror: 1,
            directDamage: 0,
            directHorror: 0,
            sourceName: "Young Deep One",
            isEnemyAttack: false,
          });
        }
      });
      return state;
    }

    case "ACTION_FIGHT": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const enemy = getEnemy(state, action.enemyUid);
      if (!enemy || enemy.locationId !== inv.locationId) return state;

      const extraCost = getFrozenInFearCost(inv);
      if (inv.actionsRemaining < 1 + extraCost) {
        addLog(state, "system", `${inv.name} needs ${1 + extraCost} actions to fight (Frozen in Fear).`, inv.id);
        return state;
      }
      inv.actionsRemaining -= 1 + extraCost;
      if (extraCost > 0) inv.frozenInFearUsedThisRound = true;

      initiateFight(state, inv, enemy, action.weaponUid, action.discardKnife);
      return state;
    }

    case "ACTION_EVADE": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const enemy = getEnemy(state, action.enemyUid);
      if (!enemy || enemy.locationId !== inv.locationId) return state;

      const extraCost = getFrozenInFearCost(inv);
      if (inv.actionsRemaining < 1 + extraCost) {
        addLog(state, "system", `${inv.name} needs ${1 + extraCost} actions to evade (Frozen in Fear).`, inv.id);
        return state;
      }
      inv.actionsRemaining -= 1 + extraCost;
      if (extraCost > 0) inv.frozenInFearUsedThisRound = true;

      const diff = getEnemyEvade(state, enemy);
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "agility",
        difficulty: diff,
        difficultyLabel: `Evade ${enemy.card.name} (${diff})`,
        context: { kind: "evade", enemyUid: enemy.uid, sourceName: `Evade ${enemy.card.name}` },
      });
      return state;
    }

    case "ACTION_PARLEY_ENEMY": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const enemy = getEnemy(state, action.enemyUid);
      if (!enemy || enemy.locationId !== inv.locationId) return state;
      const code = enemy.card.canonicalCode || enemy.card.code;
      inv.actionsRemaining -= 1;

      if (code === "01138") {
        // Herman Collins: Discard 4 cards from hand -> add to victory display
        if (inv.hand.length < 4) {
          inv.actionsRemaining += 1;
          addLog(state, "system", "Need 4 cards in hand to parley Herman Collins.");
          return state;
        }
        state.pendingPrompt = {
          type: "choose_cards",
          id: allocUid(state, "pr"),
          investigatorId: inv.id,
          title: "Parley: Herman Collins",
          body: "Choose 4 cards from your hand to discard to interrogate Herman Collins.",
          cards: inv.hand.map((c) => ({ uid: c.uid, card: c.card })),
          minSelect: 4,
          maxSelect: 4,
          purpose: "herman_discard",
          data: { enemyUid: enemy.uid },
        };
      } else if (code === "01139") {
        // Peter Warren: Spend 2 clues -> add to victory display
        if (inv.clues < 2) {
          inv.actionsRemaining += 1;
          return state;
        }
        inv.clues -= 2;
        addLog(state, "story", `${inv.name} spends 2 clues to interrogate Peter Warren!`);
        defeatEnemy(state, enemy.uid, inv.id);
      } else if (code === "01140") {
        // Victoria Devereux: Spend 5 resources -> add to victory display
        if (inv.resources < 5) {
          inv.actionsRemaining += 1;
          return state;
        }
        inv.resources -= 5;
        addLog(state, "story", `${inv.name} pays 5 resources to interrogate Victoria Devereux!`);
        defeatEnemy(state, enemy.uid, inv.id);
      } else if (code === "01101") {
        // Mob Enforcer: Spend 4 resources -> discard
        if (inv.resources < 4) {
          inv.actionsRemaining += 1;
          return state;
        }
        inv.resources -= 4;
        state.enemies = state.enemies.filter((e) => e.uid !== enemy.uid);
        inv.discard.push({
          uid: allocUid(state, "pc"),
          card: enemy.card,
          ownerId: inv.id,
          controllerId: inv.id,
          exhausted: false,
          damage: 0,
          horror: 0,
          doom: 0,
          clues: 0,
          resources: 0,
          uses: 0,
          attachedByUids: [],
        });
        addLog(state, "action", `${inv.name} pays off Mob Enforcer (4 resources).`, inv.id);
      }
      return state;
    }

    case "ACTION_SACRIFICE_LITA": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const hasLita = inv.assets.some((a) => a.card.canonicalCode === "01117");
      const umordhoth = state.enemies.find(
        (e) => e.card.canonicalCode === "01157" && e.locationId === inv.locationId
      );
      if (!hasLita || !umordhoth) return state;
      state.pendingPrompt = buildResolutionPrompt(state, "R3");
      return state;
    }

    case "ACTION_RESIGN": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const canResignHere =
        (state.scenario.id === "torch" && inv.locationId === "01115" && getLocation(state, "01115")?.revealed) ||
        state.scenario.id === "arkham" ||
        (state.scenario.id === "tentacles" && inv.locationId === "01149");
      if (!canResignHere) return state;
      inv.actionsRemaining -= 1;
      eliminateInvestigator(state, inv, "resigned");
      return state;
    }

    case "ACTION_ACTIVATE_LOCATION": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const loc = getLocation(state, action.locationId);
      if (!loc || inv.locationId !== loc.id) return state;

      // Locked Door (01174) action
      const lockedDoor = loc.attachments.find((a) => a.card.canonicalCode === "01174");
      if (lockedDoor && action.locationId === loc.id) {
        inv.actionsRemaining -= 1;
        performWithAoO(state, inv, action, () => {
          startSkillTest(state, {
            investigatorId: inv.id,
            skill: "combat",
            alternateSkills: ["combat", "agility"],
            difficulty: 4,
            difficultyLabel: "Locked Door (4)",
            context: {
              kind: "locked_door",
              locationId: loc.id,
              treacheryUid: lockedDoor.uid,
              sourceCard: lockedDoor.card,
              sourceName: "Locked Door",
            },
          });
        });
        return state;
      }

      // Parlor (01115): Parley Lita Chantler if not yet controlled
      if (loc.id === "01115" && loc.revealed && !isLitaControlled(state)) {
        const litaCard =
          loc.attachments.find((a) => a.card.canonicalCode === "01117")?.card ??
          state.scenario.setAsideCards.find((c) => c.card.canonicalCode === "01117")?.card ??
          getCoreCard("01117");
        inv.actionsRemaining -= 1;
        startSkillTest(state, {
          investigatorId: inv.id,
          skill: "intellect",
          difficulty: 4,
          difficultyLabel: "Parley Lita Chantler (Intellect 4)",
          context: {
            kind: "parley_lita",
            locationId: "01115",
            sourceCard: litaCard,
            sourceCardCode: "01117",
            sourceName: "Parley Lita Chantler",
          },
        });
        return state;
      }

      // Midnight Masks / Devourer Below location [action] abilities
      if (loc.id === "01124" && !inv.yourHouseUsedThisTurn) {
        // Your House: draw 1 card + gain 1 resource (limit once per turn)
        inv.actionsRemaining -= 1;
        inv.yourHouseUsedThisTurn = true;
        performWithAoO(state, inv, action, () => {
          inv.resources += 1;
          drawPlayerCard(state, inv, { source: "Your House" });
        });
        return state;
      }
      if (loc.id === "01126" && !loc.usedThisGame) {
        // Southside (Historical Society): draw 3 cards (limit once per game)
        inv.actionsRemaining -= 1;
        loc.usedThisGame = true;
        performWithAoO(state, inv, action, () => {
          for (let i = 0; i < 3; i++) drawPlayerCard(state, inv, { source: "Historical Society" });
        });
        return state;
      }
      if (loc.id === "01127" && !loc.usedThisGame) {
        // Southside (Ma's Boarding House): search deck for Ally asset & add to hand
        inv.actionsRemaining -= 1;
        loc.usedThisGame = true;
        performWithAoO(state, inv, action, () => {
          const allies = inv.deck.filter((c) => c.card.type_code === "asset" && hasTrait(c.card.traits, "Ally"));
          if (allies.length > 0) {
            state.pendingPrompt = {
              type: "choose_cards",
              id: allocUid(state, "srch"),
              investigatorId: inv.id,
              title: "Ma's Boarding House",
              body: "Search your deck for an Ally asset and add it to your hand.",
              cards: allies.map((c) => ({ uid: c.uid, card: c.card })),
              minSelect: 0,
              maxSelect: 1,
              purpose: "search_pick",
              data: { source: "deck", shuffleAfter: true },
            };
          } else {
            inv.deck = shuffle(state, inv.deck);
            addLog(state, "action", "Ma's Boarding House: no Ally asset in deck.");
          }
        });
        return state;
      }
      if (loc.id === "01128" && !loc.usedThisGame) {
        // St. Mary's Hospital: heal 3 damage (limit once per game)
        inv.actionsRemaining -= 1;
        loc.usedThisGame = true;
        performWithAoO(state, inv, action, () => {
          inv.damage = Math.max(0, inv.damage - 3);
          addLog(state, "action", `${inv.name} heals up to 3 damage at St. Mary's Hospital (${inv.damage}/${getInvestigatorMaxHealth(inv)}).`, inv.id);
        });
        return state;
      }
      if (loc.id === "01129") {
        // Miskatonic University: search top 6 for Tome or Spell
        inv.actionsRemaining -= 1;
        performWithAoO(state, inv, action, () => {
          const top6 = inv.deck.slice(0, 6);
          const matching = top6.filter(
            (c) => hasTrait(c.card.traits, "Tome") || hasTrait(c.card.traits, "Spell")
          );
          if (matching.length > 0) {
            state.pendingPrompt = {
              type: "choose_cards",
              id: allocUid(state, "srch"),
              investigatorId: inv.id,
              title: "Miskatonic University",
              body: "Choose a Tome or Spell from the top 6 cards of your deck.",
              cards: matching.map((c) => ({ uid: c.uid, card: c.card })),
              minSelect: 0,
              maxSelect: 1,
              purpose: "search_pick",
              data: { source: "deck", shuffleAfter: true },
            };
          } else {
            inv.deck = shuffle(state, inv.deck);
            addLog(state, "action", "Miskatonic University: no Tome or Spell in top 6 cards.");
          }
        });
        return state;
      }
      if (loc.id === "01130" && !loc.usedThisGame) {
        // Downtown (First Bank): gain 3 resources
        inv.actionsRemaining -= 1;
        loc.usedThisGame = true;
        performWithAoO(state, inv, action, () => {
          inv.resources += 3;
          addLog(state, "action", `${inv.name} gains 3 resources at First Bank of Arkham (${inv.resources}).`, inv.id);
        });
        return state;
      }
      if (loc.id === "01131" && !loc.usedThisGame) {
        // Downtown (Arkham Asylum): heal 3 horror
        inv.actionsRemaining -= 1;
        loc.usedThisGame = true;
        performWithAoO(state, inv, action, () => {
          inv.horror = Math.max(0, inv.horror - 3);
          addLog(state, "action", `${inv.name} heals up to 3 horror at Arkham Asylum (${inv.horror}/${getInvestigatorMaxSanity(inv)}).`, inv.id);
        });
        return state;
      }
      if (loc.id === "01134" && !state.scenario.northsideUsedThisGame && inv.resources >= 5) {
        // Northside: Spend 5 resources -> gain 2 clues from pool (Group limit once per game)
        inv.actionsRemaining -= 1;
        inv.resources -= 5;
        state.scenario.northsideUsedThisGame = true;
        performWithAoO(state, inv, action, () => {
          inv.clues += 2;
          addLog(state, "action", `${inv.name} spends 5 resources at Northside and gains 2 clues!`, inv.id);
        });
        return state;
      }
      if (loc.id === "01155" && !inv.quietGladeUsedThisTurn) {
        // Quiet Glade: heal 1 dmg or 1 hor (limit once per turn)
        inv.actionsRemaining -= 1;
        inv.quietGladeUsedThisTurn = true;
        performWithAoO(state, inv, action, () => {
          state.pendingPrompt = {
            type: "choose_option",
            id: allocUid(state, "opt"),
            investigatorId: inv.id,
            title: "Quiet Glade",
            body: "Heal 1 damage or 1 horror?",
            options: [
              { id: "dmg", label: "Heal 1 damage" },
              { id: "hor", label: "Heal 1 horror" },
            ],
            purpose: "quiet_glade",
            data: { invId: inv.id },
          };
        });
        return state;
      }
      if (loc.id === "01156" && getCurrentAct(state)?.canonicalCode === "01148" && inv.clues >= 1) {
        // Devourer Below Act 3: Disrupting the Ritual — spend 1 clue, test Willpower (3) or Agility (3)
        inv.actionsRemaining -= 1;
        inv.clues -= 1;
        performWithAoO(state, inv, action, () => {
          startSkillTest(state, {
            investigatorId: inv.id,
            skill: "willpower",
            alternateSkills: ["willpower", "agility"],
            difficulty: 3,
            difficultyLabel: "Disrupting the Ritual (3)",
            context: { kind: "act_disrupt", sourceName: "Disrupting the Ritual" },
          });
        });
        return state;
      }
      return state;
    }

    case "ACTION_ACTIVATE_THREAT": {
      if (!canTakeStandardAction(state, action.investigatorId)) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const tIdx = inv.threatArea.findIndex((t) => t.uid === action.treacheryUid);
      if (tIdx === -1) return state;
      const tr = inv.threatArea[tIdx];
      const code = tr.card.canonicalCode || tr.card.code;

      if (code === "01009") {
        // The Necronomicon: 1 action -> move 1 horror from Necronomicon to Daisy, discard if 0
        inv.actionsRemaining -= 1;
        performWithAoO(state, inv, action, () => {
          tr.horror = Math.max(0, tr.horror - 1);
          inv.horror += 1;
          addLog(state, "mythos", `${inv.name} moves 1 horror from The Necronomicon (${tr.horror} remaining).`, inv.id);
          if (tr.horror <= 0) {
            inv.threatArea.splice(inv.threatArea.indexOf(tr), 1);
            inv.discard.push({
              uid: tr.uid,
              card: tr.card,
              ownerId: inv.id,
              controllerId: inv.id,
              exhausted: false,
              damage: 0,
              horror: 0,
              doom: 0,
              clues: 0,
              resources: 0,
              uses: 0,
              attachedByUids: [],
            });
            addLog(state, "action", "The Necronomicon is discarded!", inv.id);
          }
          checkInvestigatorDefeat(state, inv);
        });
        return state;
      }
      if (code === "01098" || code === "01099" || code === "01100") {
        // Haunted / Psychosis / Hypochondria: [action][action]: Discard
        if (inv.actionsRemaining < 2) {
          addLog(state, "system", `Need 2 actions to discard ${tr.card.name}.`);
          return state;
        }
        inv.actionsRemaining -= 2;
        performWithAoO(state, inv, action, () => {
          const i = inv.threatArea.findIndex((x) => x.uid === tr.uid);
          if (i !== -1) {
            const [removed] = inv.threatArea.splice(i, 1);
            inv.discard.push({
              uid: removed.uid,
              card: removed.card,
              ownerId: inv.id,
              controllerId: inv.id,
              exhausted: false,
              damage: 0,
              horror: 0,
              doom: 0,
              clues: 0,
              resources: 0,
              uses: 0,
              attachedByUids: [],
            });
            addLog(state, "action", `${inv.name} discards ${removed.card.name}.`, inv.id);
          }
        });
        return state;
      }
      if (code === "01182") {
        // Dreams of R'lyeh: [action]: Test Willpower (3). Success -> discard
        inv.actionsRemaining -= 1;
        performWithAoO(state, inv, action, () => {
          startSkillTest(state, {
            investigatorId: inv.id,
            skill: "willpower",
            difficulty: 3,
            difficultyLabel: "Dreams of R'lyeh (Willpower 3)",
            context: { kind: "treachery", treacheryUid: tr.uid, sourceCardCode: "01182", sourceName: "Dreams of R'lyeh" },
          });
        });
        return state;
      }
      return state;
    }

    case "FAST_ACTIVATE_THREAT": {
      const inv = getInvestigator(state, action.investigatorId);
      const tr = inv.threatArea.find((t) => t.uid === action.treacheryUid);
      if (!tr || tr.card.canonicalCode !== "01011") return state; // Hospital Debts
      if (inv.hospitalDebtsUsedThisRound >= 2 || inv.resources < 1) return state;
      inv.resources -= 1;
      tr.resources += 1;
      inv.hospitalDebtsUsedThisRound += 1;
      addLog(state, "action", `${inv.name} pays 1 resource onto Hospital Debts (${tr.resources}/6).`, inv.id);
      return state;
    }

    case "ACTION_PLAY_CARD":
    case "FAST_PLAY_EVENT": {
      const inv = getInvestigator(state, action.investigatorId);
      const isFast = action.type === "FAST_PLAY_EVENT";
      if (!isFast && !canTakeStandardAction(state, inv.id)) return state;
      const sourceArr = action.fromDiscard ? inv.discard : inv.hand;
      const cIdx = sourceArr.findIndex((c) => c.uid === action.cardUid);
      if (cIdx === -1) return state;
      const cardInst = sourceArr[cIdx];
      if (!canPlayCardNow(state, inv, cardInst.card)) return state;

      // Slot conflict check for assets
      if (cardInst.card.type_code === "asset") {
        const conflict = getSlotConflicts(inv, cardInst.card);
        if (conflict) {
          state.pendingPrompt = {
            type: "choose_cards",
            id: allocUid(state, "slot"),
            investigatorId: inv.id,
            title: `Replace ${conflict.slotKey} Slot Asset`,
            body: `Playing ${cardInst.card.name} exceeds your ${conflict.slotKey} slot limit. Choose ${conflict.excess} asset(s) to discard.`,
            cards: conflict.candidates.map((a) => ({ uid: a.uid, card: a.card })),
            minSelect: conflict.excess,
            maxSelect: conflict.excess,
            purpose: "slot_replace",
            data: { cardUid: cardInst.uid, isFast, fromDiscard: Boolean(action.fromDiscard) },
          };
          return state;
        }
      }

      playCardResolved(state, inv, cardInst, isFast, Boolean(action.fromDiscard), action.targetId);
      return state;
    }

    case "ACTION_ACTIVATE_ASSET": {
      const inv = getInvestigator(state, action.investigatorId);
      const asset = inv.assets.find((a) => a.uid === action.assetUid);
      if (!asset) return state;
      const isTome = hasTrait(asset.card.traits, "Tome");
      const canUseDaisyTome = isTome && inv.bonusTomeActions > 0 && state.phase === "investigation" && state.activeInvestigatorId === inv.id && !inv.turnEnded;
      if (!canUseDaisyTome && !canTakeStandardAction(state, inv.id)) return state;

      if (canUseDaisyTome) {
        inv.bonusTomeActions -= 1;
        addLog(state, "action", `${inv.name} uses bonus Tome action on ${asset.card.name}!`, inv.id);
      } else {
        inv.actionsRemaining -= 1;
      }

      activateAssetAction(state, inv, asset, action.abilityIndex ?? 0, action.targetId);
      return state;
    }

    case "FAST_ACTIVATE_INVESTIGATOR": {
      const inv = getInvestigator(state, action.investigatorId);
      if (
        inv.card.canonicalCode === "01003" &&
        !isInvestigatorTextBlank(state, inv) &&
        state.phase === "investigation" &&
        state.activeInvestigatorId === inv.id &&
        !inv.turnEnded &&
        !inv.skidsUsedThisTurn &&
        inv.resources >= 2
      ) {
        inv.resources -= 2;
        inv.actionsRemaining += 1;
        inv.skidsUsedThisTurn = true;
        addLog(state, "action", `"Skids" O'Toole spends 2 resources for +1 action! (${inv.actionsRemaining} left)`, inv.id);
      }
      return state;
    }

    case "FAST_ACTIVATE_ASSET": {
      const inv = getInvestigator(state, action.investigatorId);
      const asset = inv.assets.find((a) => a.uid === action.assetUid);
      if (!asset) return state;
      activateAssetFast(state, inv, asset);
      return state;
    }

    // ==================== SKILL TEST PIPELINE ====================
    case "ST_SELECT_SKILL": {
      if (state.pendingPrompt?.type !== "skill_test") return state;
      const test = state.pendingPrompt.test;
      if (test.stage !== "choose_skill") return state;
      const inv = getInvestigator(state, test.investigatorId);
      test.skill = action.skill;
      test.baseSkillValue = getEffectiveSkill(state, inv, action.skill, {
        investigating: test.context.kind === "investigate",
      });
      if (test.context.sourceCardCode === "01087" || test.context.usesFlashlight) {
        // Flashlight shroud reduction already applied
      }
      test.modifiedSkillValue = test.baseSkillValue;
      test.stage = "commit";
      addLog(state, "test", `${inv.name} chooses to test ${action.skill.toUpperCase()} (base ${test.baseSkillValue}).`, inv.id);
      return state;
    }

    case "ST_TOGGLE_COMMIT": {
      if (state.pendingPrompt?.type !== "skill_test") return state;
      const test = state.pendingPrompt.test;
      if (test.stage !== "commit") return state;
      const owner = getInvestigator(state, action.investigatorId);
      const performing = getInvestigator(state, test.investigatorId);

      // Remove if already committed
      const existingIdx = test.committedCards.findIndex((c) => c.uid === action.cardUid);
      if (existingIdx !== -1) {
        const [removed] = test.committedCards.splice(existingIdx, 1);
        const origOwner = getInvestigator(state, removed.ownerId);
        origOwner.hand.push({
          uid: removed.uid,
          card: removed.card,
          ownerId: origOwner.id,
          controllerId: origOwner.id,
          exhausted: false,
          damage: 0,
          horror: 0,
          doom: 0,
          clues: 0,
          resources: 0,
          uses: 0,
          attachedByUids: [],
        });
        recalcSkillTest(state, test);
        return state;
      }

      // Peril rule: co-located allies CANNOT commit cards to a Peril test!
      if (owner.id !== performing.id) {
        if (test.context.peril) {
          addLog(state, "system", `Peril: ${owner.name} cannot commit cards to ${performing.name}'s test.`);
          return state;
        }
        if (owner.locationId !== performing.locationId) return state;
        // Max 1 card from another investigator
        const allyCommitted = test.committedCards.filter((c) => c.ownerId === owner.id).length;
        if (allyCommitted >= 1) {
          addLog(state, "system", `${owner.name} can commit at most 1 card to another investigator's skill test.`);
          return state;
        }
      }

      const hIdx = owner.hand.findIndex((c) => c.uid === action.cardUid);
      if (hIdx === -1) return state;
      const card = owner.hand[hIdx];
      // Cannot commit weaknesses
      if (card.card.subtype_code === "weakness" || card.card.subtype_code === "basicweakness") return state;
      // Opportunist (01053): commit only to a test you are performing
      if (card.card.canonicalCode === "01053" && owner.id !== performing.id) return state;
      // Max 1 committed per skill test (Guts/Perception/Overpower/Manual Dexterity/Unexpected Courage)
      const isMax1 = ["01089", "01090", "01091", "01092", "01093"].includes(card.card.canonicalCode);
      if (isMax1 && test.committedCards.some((c) => c.card.canonicalCode === card.card.canonicalCode)) {
        addLog(state, "system", `Max 1 ${card.card.name} committed per skill test.`);
        return state;
      }

      owner.hand.splice(hIdx, 1);
      test.committedCards.push({ uid: card.uid, card: card.card, ownerId: owner.id });
      recalcSkillTest(state, test);
      return state;
    }

    case "ST_USE_ASSET": {
      if (state.pendingPrompt?.type !== "skill_test") return state;
      const test = state.pendingPrompt.test;
      if (test.stage !== "commit" || test.investigatorId !== action.investigatorId) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const asset = inv.assets.find((a) => a.uid === action.assetUid);
      if (!asset) return state;
      const code = asset.card.canonicalCode || asset.card.code;

      if (test.context.kind === "investigate") {
        if (code === "01087" && asset.uses > 0 && !test.context.usesFlashlight) {
          asset.uses -= 1;
          test.context.usesFlashlight = true;
          test.context.cardUid = asset.uid;
          test.difficulty = Math.max(0, test.difficulty - 2);
          const loc = test.context.locationId ? getLocation(state, test.context.locationId) : undefined;
          test.difficultyLabel = loc
            ? `Investigate ${loc.card.name} (shroud ${test.difficulty})`
            : test.difficultyLabel.replace(/\(shroud \d+\)/i, `(shroud ${test.difficulty})`);
          recalcSkillTest(state, test);
          addLog(state, "test", `${inv.name} uses Flashlight (-2 shroud → ${test.difficulty}, ${asset.uses} supplies left).`, inv.id);
          return state;
        }
        if (
          code === "02028" &&
          asset.uses > 0 &&
          !test.context.cardUid &&
          !test.context.usesFlashlight &&
          !test.context.burglary &&
          test.context.sourceCardCode !== "02028"
        ) {
          asset.uses -= 1;
          test.context.cardUid = asset.uid;
          test.context.sourceCardCode = "02028";
          test.skill = "willpower";
          test.baseSkillValue = getEffectiveSkill(state, inv, "willpower", { investigating: true });
          recalcSkillTest(state, test);
          addLog(state, "test", `${inv.name} uses Rite of Seeking (uses Willpower ${test.baseSkillValue}, ${asset.uses} charges left).`, inv.id);
          return state;
        }
        if (
          code === "01045" &&
          !asset.exhausted &&
          !test.context.cardUid &&
          !test.context.usesFlashlight &&
          !test.context.burglary
        ) {
          asset.exhausted = true;
          test.context.burglary = true;
          test.context.cardUid = asset.uid;
          addLog(state, "test", `${inv.name} uses Burglary (gain 3 resources instead of clues on success).`, inv.id);
          return state;
        }
      }

      if (test.context.kind === "fight" && !test.context.cardUid && !test.context.sourceCardCode && test.context.enemyUid) {
        const enemy = getEnemy(state, test.context.enemyUid);
        if (!enemy) return state;
        const applied = applyWeaponForFight(state, inv, enemy, asset.uid, code === "01086" && action.abilityIndex === 1);
        if (!applied.ok) return state;
        test.skill = applied.skill;
        test.baseSkillValue = getEffectiveSkill(state, inv, applied.skill) + applied.bonus;
        test.context.cardUid = asset.uid;
        test.context.sourceCardCode = applied.sourceCardCode;
        test.context.baseDamage = applied.baseDamage;
        test.context.extraDamageOnMargin2 = applied.extraDamageOnMargin2;
        test.context.marginDamage = applied.marginDamage;
        test.context.shrivellingRisk = applied.shrivellingRisk;
        test.context.baseballBatRisk = applied.baseballBatRisk;
        recalcSkillTest(state, test);
        addLog(
          state,
          "test",
          `${inv.name} uses ${asset.card.name} (${applied.skill.toUpperCase()} ${test.baseSkillValue}, ${applied.marginDamage ? "margin" : applied.baseDamage} dmg).`,
          inv.id
        );
        return state;
      }

      return state;
    }

    case "ST_FAST_PUMP": {
      if (state.pendingPrompt?.type !== "skill_test") return state;
      const test = state.pendingPrompt.test;
      if (test.stage !== "commit" || action.skill !== test.skill) return state;
      const inv = getInvestigator(state, action.investigatorId);
      const asset = inv.assets.find((a) => a.uid === action.assetUid);
      if (!asset || inv.resources < 1) return state;
      const code = asset.card.canonicalCode || asset.card.code;
      const legal =
        (code === "01017" && (action.skill === "willpower" || action.skill === "combat")) || // Physical Training
        (code === "01034" && (action.skill === "intellect" || action.skill === "agility")) || // Hyperawareness
        (code === "01049" && (action.skill === "combat" || action.skill === "agility")) || // Hard Knocks
        (code === "01062" && (action.skill === "willpower" || action.skill === "intellect")) || // Arcane Studies
        (code === "01077" && (action.skill === "willpower" || action.skill === "agility")) || // Dig Deep
        (code === "02109" && (action.skill === "willpower" || action.skill === "intellect")) || // Higher Education
        (code === "02111" && (action.skill === "intellect" || action.skill === "agility")) || // Streetwise
        parseCardFeatures(asset.card).fastSkillPumps.some((p) => p.skill === action.skill);
      if (!legal) return state;

      // Higher Education (02109) / Streetwise (02111) grant +2 for 1 resource (generic/scripted)
      if (code === "02109" && (action.skill === "willpower" || action.skill === "intellect")) {
        if (inv.hand.length < 5) return state;
        inv.resources -= 1;
        test.fastPumpBonus += 2;
      } else if (code === "02111" && (action.skill === "intellect" || action.skill === "agility")) {
        if (inv.resources < 2) return state;
        inv.resources -= 2;
        test.fastPumpBonus += 3;
      } else {
        inv.resources -= 1;
        test.fastPumpBonus += 1;
      }
      recalcSkillTest(state, test);
      addLog(state, "test", `${inv.name} spends resource on ${asset.card.name} (+${test.fastPumpBonus} total pump).`, inv.id);
      return state;
    }

    case "ST_REVEAL_TOKEN": {
      if (state.pendingPrompt?.type !== "skill_test") return state;
      const test = state.pendingPrompt.test;
      if (test.stage !== "commit") return state;
      revealTokensForSkillTest(state, test);
      return state;
    }

    case "ST_TOKEN_REACTION": {
      if (state.pendingPrompt?.type !== "skill_test") return state;
      const test = state.pendingPrompt.test;
      const inv = getInvestigator(state, test.investigatorId);

      if (action.choice === "grotesque_pick" && test.grotesquePending) {
        const keepIdx = action.keepIndex ?? 0;
        const kept = test.grotesquePending[keepIdx];
        const ignored = test.grotesquePending[keepIdx === 0 ? 1 : 0];
        const statue = inv.assets.find((a) => a.card.canonicalCode === "01071" && a.uses > 0);
        if (statue) {
          statue.uses -= 1;
          if (statue.uses <= 0) discardAssetFromPlay(state, inv, statue.uid);
        }
        test.grotesquePending = undefined;
        test.revealedTokens.push(kept);
        test.ignoredTokens.push(ignored);
        addLog(state, "chaos", `Grotesque Statue keeps [${formatToken(kept)}] (ignores [${formatToken(ignored)}]).`, inv.id);
        enterTokenOrFailReaction(state, test);
        return state;
      }
      if (action.choice === "wendy" && !test.wendyUsed && inv.hand.length > 0) {
        const dUid = action.discardUid || inv.hand[0].uid;
        const disc = discardCardFromHand(inv, dUid);
        if (disc) {
          test.wendyUsed = true;
          const canceled = test.revealedTokens.pop();
          if (canceled) test.ignoredTokens.push(canceled);
          test.autoFail = false;
          const replacement = drawTokenFromBag(state, test.revealedTokens);
          test.revealedTokens.push(replacement);
          addLog(state, "chaos", `Wendy discards ${disc.card.name} to cancel [${canceled ? formatToken(canceled) : "?"}] and draws [${formatToken(replacement)}]!`, inv.id);
          enterTokenOrFailReaction(state, test);
          return state;
        }
      }
      if (action.choice === "sure_gamble") {
        const sgIdx = inv.hand.findIndex((c) => c.card.canonicalCode === "01056");
        if (sgIdx !== -1 && inv.resources >= 2) {
          inv.resources -= 2;
          const [sg] = inv.hand.splice(sgIdx, 1);
          finishEventDiscard(inv, sg);
          test.sureGambleUsed = true;
          recalcSkillTest(state, test);
          addLog(state, "chaos", `${inv.name} plays Sure Gamble! Negative modifier flipped positive!`, inv.id);
          enterFailReactionOrResolve(state, test);
          return state;
        }
      }
      // accept
      if (test.grotesquePending) {
        // Declined Grotesque Statue -> keep first drawn token
        const first = test.grotesquePending[0];
        test.grotesquePending = undefined;
        test.revealedTokens.push(first);
      }
      enterFailReactionOrResolve(state, test);
      return state;
    }

    case "ST_FAIL_REACTION": {
      if (state.pendingPrompt?.type !== "skill_test") return state;
      const test = state.pendingPrompt.test;
      const inv = getInvestigator(state, test.investigatorId);

      if (action.choice === "lucky" || action.choice === "lucky2") {
        const targetCode = action.choice === "lucky2" ? "01084" : "01080";
        const lIdx = inv.hand.findIndex((c) => c.card.canonicalCode === targetCode || c.card.canonicalCode === "01080" || c.card.canonicalCode === "01084");
        if (lIdx !== -1 && inv.resources >= 1 && !test.autoFail) {
          inv.resources -= 1;
          const [lc] = inv.hand.splice(lIdx, 1);
          finishEventDiscard(inv, lc);
          test.luckyUsed = true;
          test.fastPumpBonus += 2;
          if (lc.card.canonicalCode === "01084") {
            drawPlayerCard(state, inv, { source: "Lucky! (2)" });
          }
          recalcSkillTest(state, test);
          test.stage = "resolved";
          addLog(state, "test", `${inv.name} plays ${lc.card.name} (+2)! New result: ${test.modifiedSkillValue} vs ${test.difficulty} (${test.succeeded ? "SUCCESS" : "FAIL"}).`, inv.id);
          return state;
        }
      }
      if (action.choice === "look_what_i_found") {
        const lwIdx = inv.hand.findIndex((c) => c.card.canonicalCode === "01079");
        if (lwIdx !== -1 && inv.resources >= 2 && test.context.locationId) {
          inv.resources -= 2;
          const [lw] = inv.hand.splice(lwIdx, 1);
          finishEventDiscard(inv, lw);
          discoverClues(state, inv, test.context.locationId, 2);
          addLog(state, "action", `${inv.name} plays "Look what I found!" to discover up to 2 clues despite failing!`, inv.id);
          test.stage = "resolved";
          return state;
        }
      }
      test.stage = "resolved";
      addLog(state, "test", `${inv.name} fails (${test.modifiedSkillValue} vs ${test.difficulty}).`, inv.id);
      return state;
    }

    case "ST_CLOSE_RESULT": {
      if (state.pendingPrompt?.type !== "skill_test") return state;
      const test = state.pendingPrompt.test;
      if (test.stage !== "resolved") return state;
      state.pendingPrompt = null;
      finalizeSkillTest(state, test);
      return state;
    }

    // ==================== DAMAGE & HORROR ASSIGNMENT ====================
    case "SUBMIT_DAMAGE_ASSIGNMENT": {
      if (state.pendingPrompt?.type !== "assign_damage_horror") return state;
      const a = state.pendingPrompt.assignment;
      const inv = getInvestigator(state, a.investigatorId);
      state.pendingPrompt = null;

      // Validate sums match required damage & horror (exact soak rules)
      let assignedD = action.invDamage;
      let assignedH = action.invHorror;
      const guardDogUids: string[] = [];
      const damagedAssetUids: string[] = [];

      for (const aa of action.assetAssignments) {
        assignedD += aa.damage;
        assignedH += aa.horror;
        const asset = inv.assets.find((x) => x.uid === aa.uid);
        if (!asset) continue;
        if (aa.damage > 0) {
          asset.damage += aa.damage;
          damagedAssetUids.push(asset.uid);
          if (asset.card.canonicalCode === "01021" && a.isEnemyAttack) {
            guardDogUids.push(asset.uid);
          }
        }
        if (aa.horror > 0) {
          asset.horror += aa.horror;
          damagedAssetUids.push(asset.uid);
        }
      }

      // Apply remaining unassigned damage/horror (including direct!) directly to investigator
      const finalInvDmg = Math.max(a.directDamage, action.invDamage + a.directDamage);
      const finalInvHor = Math.max(a.directHorror, action.invHorror + a.directHorror);
      inv.damage += finalInvDmg;
      inv.horror += finalInvHor;
      addLog(
        state,
        "damage",
        `${inv.name} takes ${finalInvDmg} dmg / ${finalInvHor} hor (assigned ${assignedD - action.invDamage} dmg / ${assignedH - action.invHorror} hor to assets).`,
        inv.id
      );

      // Defeat any assets that reached their health or sanity limit
      const survivingAssets = [];
      for (const asset of inv.assets) {
        const hpDefeated = asset.card.health !== null && asset.card.health !== undefined && asset.damage >= asset.card.health;
        const sanDefeated = asset.card.sanity !== null && asset.card.sanity !== undefined && asset.horror >= asset.card.sanity;
        if (hpDefeated || sanDefeated) {
          addLog(state, "damage", `${asset.card.name} is defeated and discarded.`, inv.id);
          if (asset.ownerId !== "scenario") {
            const owner = getInvestigator(state, asset.ownerId);
            owner.discard.push({ ...asset, damage: 0, horror: 0, doom: 0, exhausted: false });
          }
        } else {
          survivingAssets.push(asset);
        }
      }
      inv.assets = survivingAssets;

      const defeated = checkInvestigatorDefeat(state, inv);
      if (!defeated) {
        handlePostDamageTriggers(state, inv, finalInvDmg, finalInvHor, a.sourceEnemyUid, guardDogUids, damagedAssetUids, a.continuation);
      }
      if (!state.pendingPrompt) {
        resumeContinuation(state, a.continuation);
      }
      return state;
    }

    // ==================== GENERIC PROMPTS ====================
    case "CHOOSE_OPTION": {
      if (state.pendingPrompt?.type !== "choose_option") return state;
      const { purpose, continuation, data } = state.pendingPrompt;
      state.pendingPrompt = null;
      handleOptionChoice(state, purpose, action.optionId, data, continuation);
      if (!state.pendingPrompt) {
        resumeContinuation(state, continuation);
      } else {
        preserveContinuationOnActivePrompt(state, continuation);
      }
      return state;
    }

    case "CHOOSE_CARDS": {
      if (state.pendingPrompt?.type !== "choose_cards") return state;
      const { purpose, investigatorId, data, continuation } = state.pendingPrompt;
      const inv = getInvestigator(state, investigatorId);
      state.pendingPrompt = null;

      if (purpose === "slot_replace") {
        const cardUid = String(data?.cardUid || "");
        const fromDiscard = Boolean(data?.fromDiscard);
        const isFast = Boolean(data?.isFast);
        const src = fromDiscard ? inv.discard : inv.hand;
        const cardInst = src.find((c) => c.uid === cardUid);
        if (cardInst) {
          for (const dUid of action.selectedUids) {
            discardAssetFromPlay(state, inv, dUid);
          }
          playCardResolved(state, inv, cardInst, isFast, fromDiscard);
        }
      } else if (purpose === "discard_hand" || purpose === "upkeep_discard" || purpose === "herman_discard") {
        for (const uid of action.selectedUids) {
          const d = discardCardFromHand(inv, uid);
          if (d) addLog(state, "action", `${inv.name} discards ${d.card.name}.`, inv.id);
        }
        if (purpose === "herman_discard" && data?.enemyUid) {
          addLog(state, "story", `${inv.name} discards 4 cards to interrogate Herman Collins!`);
          defeatEnemy(state, String(data.enemyUid), inv.id);
        }
      } else if (purpose === "discard_asset") {
        for (const uid of action.selectedUids) {
          discardAssetFromPlay(state, inv, uid);
        }
      } else if (purpose === "search_pick") {
        if (action.selectedUids.length > 0) {
          const pickUid = action.selectedUids[0];
          const source = data?.source === "discard" ? inv.discard : inv.deck;
          const idx = source.findIndex((c) => c.uid === pickUid);
          if (idx !== -1) {
            const [picked] = source.splice(idx, 1);
            inv.hand.push(picked);
            addLog(state, "action", `${inv.name} adds ${picked.card.name} to hand.`, inv.id);
          }
        }
        if (data?.shuffleAfter) {
          inv.deck = shuffle(state, inv.deck);
        }
      }
      if (!state.pendingPrompt) resumeContinuation(state, continuation);
      return state;
    }

    case "SUBMIT_REORDER": {
      if (state.pendingPrompt?.type !== "reorder_cards") return state;
      const { target, cards, continuation } = state.pendingPrompt;
      state.pendingPrompt = null;
      const byUid = new Map(cards.map((c) => [c.uid, c]));
      const reordered = action.orderedUids.map((u) => byUid.get(u)!).filter(Boolean);
      if (target === "encounter") {
        const rest = state.scenario.encounterDeck.slice(cards.length);
        state.scenario.encounterDeck = [...reordered, ...rest];
      } else {
        const inv = getInvestigator(state, target);
        const rest = inv.deck.slice(cards.length);
        inv.deck = [...reordered, ...rest];
      }
      addLog(state, "action", `Reordered top ${reordered.length} card(s) of ${target === "encounter" ? "Encounter deck" : "Investigator deck"}.`);
      resumeContinuation(state, continuation);
      return state;
    }

    case "RESOLVE_REACTION": {
      if (state.pendingPrompt?.type !== "reaction_window") return state;
      const { purpose, investigatorId, data, continuation } = state.pendingPrompt;
      const inv = getInvestigator(state, investigatorId);
      state.pendingPrompt = null;

      if (action.optionId !== "skip") {
        handleReactionChoice(state, purpose, inv, action.optionId, data, continuation);
      } else {
        handleReactionSkip(state, purpose, inv, data, continuation);
      }
      if (!state.pendingPrompt) resumeContinuation(state, continuation);
      return state;
    }

    case "PROCEED_RESOLUTION": {
      if (state.pendingPrompt?.type !== "resolution") return state;
      const res = state.pendingPrompt;

      // Award Lita Chantler story asset if selected
      if (res.litaAvailable && action.addLitaToInvId) {
        const recipient = state.investigators.find((i) => i.id === action.addLitaToInvId);
        if (recipient && !recipient.deckCardCodes.includes("01117")) {
          recipient.deckCardCodes.push("01117");
          recipient.cardsByCode["01117"] = getCoreCard("01117");
          state.campaignLog.flags.litaOwnerInvId = recipient.id;
          addLog(state, "story", `${recipient.name} adds Lita Chantler to their deck!`);
        }
      }

      // Apply inter-scenario XP upgrades (enforcing deck_limit & swapping lower-XP copies of the same name)
      if (action.upgrades) {
        for (const upg of action.upgrades) {
          const targetInv = state.investigators.find((i) => i.id === upg.invId);
          const card = CORE_CARDS_BY_CODE[upg.addCode];
          if (!targetInv || !card) continue;
          const deckLimit = card.deck_limit ?? 2;
          const existingCopies = targetInv.deckCardCodes.filter((c) => c === upg.addCode).length;
          if (existingCopies >= deckLimit) continue;
          const cost = card.xp ?? 0;
          if (targetInv.xp < cost) continue;
          targetInv.xp -= cost;
          let replacedName: string | null = null;
          if (upg.removeCode) {
            const rIdx = targetInv.deckCardCodes.indexOf(upg.removeCode);
            if (rIdx !== -1) {
              targetInv.deckCardCodes.splice(rIdx, 1);
              replacedName = targetInv.cardsByCode[upg.removeCode]?.name ?? CORE_CARDS_BY_CODE[upg.removeCode]?.name ?? upg.removeCode;
            }
          } else {
            const lowerIdx = targetInv.deckCardCodes.findIndex((code) => {
              if (code === upg.addCode) return false;
              const existing = targetInv.cardsByCode[code] ?? CORE_CARDS_BY_CODE[code];
              return Boolean(existing && existing.name === card.name && (existing.xp ?? 0) < cost);
            });
            if (lowerIdx !== -1) {
              const [removedCode] = targetInv.deckCardCodes.splice(lowerIdx, 1);
              const existing = targetInv.cardsByCode[removedCode] ?? CORE_CARDS_BY_CODE[removedCode];
              replacedName = `${existing?.name ?? removedCode} (${existing?.xp ?? 0})`;
            }
          }
          targetInv.deckCardCodes.push(upg.addCode);
          targetInv.cardsByCode[upg.addCode] = card;
          addLog(
            state,
            "system",
            `${targetInv.name} spends ${cost} XP to add ${card.name} (${cost})${replacedName ? `, replacing ${replacedName}` : ""}.`
          );
        }
      }

      state.pendingPrompt = null;
      if (res.nextScenarioId && state.mode === "campaign" && !state.gameOver) {
        setupScenarioBoard(state, res.nextScenarioId);
      }
      return state;
    }

    default:
      return state;
  }
}

// ==================== INTERNAL HELPERS ====================

function canTakeStandardAction(state: GameState, invId: string): boolean {
  if (state.phase !== "investigation" || state.pendingPrompt) return false;
  if (state.activeInvestigatorId !== invId) return false;
  const inv = getInvestigator(state, invId);
  return !inv.eliminated && !inv.turnEnded && inv.actionsRemaining > 0;
}

function getFrozenInFearCost(inv: InvestigatorState): number {
  if (inv.frozenInFearUsedThisRound) return 0;
  return inv.threatArea.some((t) => t.card.canonicalCode === "01164") ? 1 : 0;
}

function isLitaControlled(state: GameState): boolean {
  return state.investigators.some((i) => i.assets.some((a) => a.card.canonicalCode === "01117"));
}

function performWithAoO(
  state: GameState,
  inv: InvestigatorState,
  action: GameAction,
  effect: () => void
): void {
  if (!AOO_EXEMPT_ACTIONS.has(action.type)) {
    const readyEngaged = getEngagedReadyEnemies(state, inv.id);
    if (readyEngaged.length > 0) {
      addLog(
        state,
        "combat",
        `Attack of Opportunity! ${readyEngaged.map((e) => e.card.name).join(", ")} strike(s) ${inv.name} (does NOT exhaust)!`,
        inv.id
      );
      for (const e of readyEngaged) {
        executeEnemyAttack(state, e, inv, { type: "none" }, false);
        if (inv.eliminated) return;
      }
    }
  }
  effect();
  if (!state.pendingPrompt && !inv.eliminated) {
    checkAutoEndTurn(state, inv);
  }
}

function checkAutoEndTurn(state: GameState, inv: InvestigatorState): void {
  // Only auto-end if no remaining standard actions, no bonus tome actions, and smartWindows enabled
  if (
    !state.strictWindows &&
    state.phase === "investigation" &&
    state.activeInvestigatorId === inv.id &&
    inv.actionsRemaining <= 0 &&
    inv.bonusTomeActions <= 0 &&
    !state.pendingPrompt
  ) {
    // Let player pass manually if they have fast cards? To feel responsive & never auto-skip desired Fast plays,
    // we leave turn ending to the explicit "End Turn" button (which highlights green at 0 actions).
  }
}

function initiateInvestigate(
  state: GameState,
  inv: InvestigatorState,
  locationId: string,
  opts: { flashlight?: boolean; burglary?: boolean; extraBonus?: number; skillOverride?: SkillType }
): void {
  const loc = getLocation(state, locationId);
  if (!loc) return;
  let shroud = getLocationShroud(loc);
  if (opts.flashlight) shroud = Math.max(0, shroud - 2);

  // Arkham Woods location skill overrides
  let skill: SkillType = opts.skillOverride ?? "intellect";
  if (loc.id === "01152") skill = "willpower"; // Old House
  else if (loc.id === "01153") skill = "agility"; // Cliffside
  else if (loc.id === "01154") skill = "combat"; // Tangled Thicket

  startSkillTest(state, {
    investigatorId: inv.id,
    skill,
    difficulty: shroud,
    difficultyLabel: `Investigate ${loc.card.name} (shroud ${shroud})`,
    bonusSkillValue: opts.extraBonus ?? 0,
    context: {
      kind: "investigate",
      locationId: loc.id,
      usesFlashlight: opts.flashlight,
      burglary: opts.burglary,
      sourceName: `Investigate ${loc.card.name}`,
    },
  });
}

function applyWeaponForFight(
  state: GameState,
  inv: InvestigatorState,
  enemy: NonNullable<ReturnType<typeof getEnemy>>,
  weaponUid: string,
  discardKnife?: boolean
): {
  ok: boolean;
  skill: SkillType;
  bonus: number;
  baseDamage: number;
  extraDamageOnMargin2: boolean;
  marginDamage: boolean;
  shrivellingRisk: boolean;
  baseballBatRisk: boolean;
  sourceCardCode?: string;
} {
  let skill: SkillType = "combat";
  let bonus = 0;
  let baseDamage = 1;
  let extraDamageOnMargin2 = false;
  let marginDamage = false;
  let shrivellingRisk = false;
  let baseballBatRisk = false;

  const asset = inv.assets.find((a) => a.uid === weaponUid);
  if (!asset) {
    return { ok: true, skill, bonus, baseDamage, extraDamageOnMargin2, marginDamage, shrivellingRisk, baseballBatRisk };
  }
  const sourceCardCode = asset.card.canonicalCode || asset.card.code;
  switch (sourceCardCode) {
    case "01006": {
      // Roland's .38 Special
      if (asset.uses <= 0) {
        return { ok: false, skill, bonus, baseDamage, extraDamageOnMargin2, marginDamage, shrivellingRisk, baseballBatRisk };
      }
      asset.uses -= 1;
      const loc = getLocation(state, inv.locationId);
      bonus = loc && loc.clues > 0 ? 3 : 1;
      baseDamage = 2;
      break;
    }
    case "01016": {
      // .45 Automatic
      if (asset.uses <= 0) {
        return { ok: false, skill, bonus, baseDamage, extraDamageOnMargin2, marginDamage, shrivellingRisk, baseballBatRisk };
      }
      asset.uses -= 1;
      bonus = 1;
      baseDamage = 2;
      break;
    }
    case "01020": {
      // Machete: +1 combat; +1 dmg if attacked enemy is ONLY enemy engaged with you
      bonus = 1;
      const engaged = getEngagedEnemies(state, inv.id);
      const onlyThis = engaged.length === 1 && engaged[0].uid === enemy.uid;
      baseDamage = onlyThis ? 2 : 1;
      break;
    }
    case "01029": {
      // Shotgun (Uses 2 ammo): +3 combat, margin damage 1..5
      if (asset.uses <= 0) {
        return { ok: false, skill, bonus, baseDamage, extraDamageOnMargin2, marginDamage, shrivellingRisk, baseballBatRisk };
      }
      asset.uses -= 1;
      bonus = 3;
      marginDamage = true;
      break;
    }
    case "01044": {
      // Switchblade: +1 dmg if succeed by 2+
      extraDamageOnMargin2 = true;
      break;
    }
    case "01047": {
      // .41 Derringer: +2 combat, +1 dmg if succeed by 2+
      if (asset.uses <= 0) {
        return { ok: false, skill, bonus, baseDamage, extraDamageOnMargin2, marginDamage, shrivellingRisk, baseballBatRisk };
      }
      asset.uses -= 1;
      bonus = 2;
      extraDamageOnMargin2 = true;
      break;
    }
    case "01060": {
      // Shrivelling: uses Willpower, +1 dmg, horror on symbol
      if (asset.uses <= 0) {
        return { ok: false, skill, bonus, baseDamage, extraDamageOnMargin2, marginDamage, shrivellingRisk, baseballBatRisk };
      }
      asset.uses -= 1;
      skill = "willpower";
      baseDamage = 2;
      shrivellingRisk = true;
      break;
    }
    case "01074": {
      // Baseball Bat: +2 combat, +1 dmg, discard on skull/auto_fail
      bonus = 2;
      baseDamage = 2;
      baseballBatRisk = true;
      break;
    }
    case "01086": {
      // Knife
      if (discardKnife) {
        discardAssetFromPlay(state, inv, asset.uid);
        bonus = 2;
        baseDamage = 2;
      } else {
        bonus = 1;
        baseDamage = 1;
      }
      break;
    }
    default: {
      // Tier 2 Generic weapon
      const f = parseCardFeatures(asset.card);
      if (f.uses && asset.uses <= 0) {
        return { ok: false, skill, bonus, baseDamage, extraDamageOnMargin2, marginDamage, shrivellingRisk, baseballBatRisk };
      }
      if (f.uses && asset.uses > 0) asset.uses -= 1;
      skill = f.fightSkill || "combat";
      bonus = f.fightBonus ?? 0;
      baseDamage = 1 + (f.fightDamageBonus ?? 0);
    }
  }
  return {
    ok: true,
    skill,
    bonus,
    baseDamage,
    extraDamageOnMargin2,
    marginDamage,
    shrivellingRisk,
    baseballBatRisk,
    sourceCardCode,
  };
}

function initiateFight(
  state: GameState,
  inv: InvestigatorState,
  enemy: NonNullable<ReturnType<typeof getEnemy>>,
  weaponUid?: string,
  discardKnife?: boolean
): void {
  let skill: SkillType = "combat";
  let bonus = 0;
  let baseDamage = 1;
  let extraDamageOnMargin2 = false;
  let marginDamage = false;
  let shrivellingRisk = false;
  let baseballBatRisk = false;
  let sourceCardCode: string | undefined;

  if (weaponUid) {
    const applied = applyWeaponForFight(state, inv, enemy, weaponUid, discardKnife);
    if (!applied.ok) return;
    skill = applied.skill;
    bonus = applied.bonus;
    baseDamage = applied.baseDamage;
    extraDamageOnMargin2 = applied.extraDamageOnMargin2;
    marginDamage = applied.marginDamage;
    shrivellingRisk = applied.shrivellingRisk;
    baseballBatRisk = applied.baseballBatRisk;
    sourceCardCode = applied.sourceCardCode;
  }

  const diff = getEnemyFight(state, enemy);
  startSkillTest(state, {
    investigatorId: inv.id,
    skill,
    difficulty: diff,
    difficultyLabel: `Fight ${enemy.card.name} (${diff})`,
    bonusSkillValue: bonus,
    context: {
      kind: "fight",
      enemyUid: enemy.uid,
      cardUid: weaponUid,
      sourceCardCode,
      sourceName: `Fight ${enemy.card.name}`,
      baseDamage,
      extraDamageOnMargin2,
      marginDamage,
      shrivellingRisk,
      baseballBatRisk,
    },
  });
}

function finishEventDiscard(inv: InvestigatorState, cardInst: CardInstance): void {
  // Wendy's Amulet (01014): Forced - After you play an event, place on bottom of deck instead of discard!
  if (inv.assets.some((a) => a.card.canonicalCode === "01014")) {
    inv.deck.push(cardInst);
  } else {
    inv.discard.push(cardInst);
  }
}

function playCardResolved(
  state: GameState,
  inv: InvestigatorState,
  cardInst: CardInstance,
  isFast: boolean,
  fromDiscard: boolean,
  targetId?: string
): void {
  const code = cardInst.card.canonicalCode || cardInst.card.code;
  const cost = getPlayCost(state, inv, cardInst.card);
  inv.resources -= cost;
  const srcArr = fromDiscard ? inv.discard : inv.hand;
  const idx = srcArr.findIndex((c) => c.uid === cardInst.uid);
  if (idx !== -1) srcArr.splice(idx, 1);

  if (!isFast) {
    inv.actionsRemaining -= 1;
    // Provokes AoO unless Fast!
    const readyEngaged = getEngagedReadyEnemies(state, inv.id);
    if (readyEngaged.length > 0 && cardInst.card.type_code === "asset") {
      for (const e of readyEngaged) {
        executeEnemyAttack(state, e, inv, { type: "none" }, false);
        if (inv.eliminated) return;
      }
    }
  }

  // Agnes Baker's Heirloom of Hyperborea (01012): After you play a Spell card, draw 1 card!
  if (hasTrait(cardInst.card.traits, "Spell") && inv.assets.some((a) => a.card.canonicalCode === "01012")) {
    addLog(state, "action", `Heirloom of Hyperborea triggers — ${inv.name} draws 1 card!`, inv.id);
    drawPlayerCard(state, inv, { source: "Heirloom of Hyperborea" });
  }

  if (cardInst.card.type_code === "asset") {
    const uses = getInitialUses(cardInst.card);
    cardInst.uses = uses.uses;
    cardInst.usesType = uses.usesType;
    placeAssetIntoPlay(state, inv, cardInst);
    return;
  }

  // Events!
  addLog(state, "action", `${inv.name} plays ${cardInst.card.name} (cost ${cost}).`, inv.id);
  switch (code) {
    case "01010": // On the Lam
      inv.lastingEffects.push({ id: allocUid(state, "ef"), kind: "on_the_lam", investigatorId: inv.id, expires: "round", sourceName: "On the Lam" });
      finishEventDiscard(inv, cardInst);
      break;
    case "01013": // Dark Memory (played from hand: place 1 doom on agenda!)
      placeDoomOnAgenda(state, 1, true);
      finishEventDiscard(inv, cardInst);
      break;
    case "01024": {
      // Dynamite Blast: 3 dmg to each enemy & each investigator at chosen/current location
      const locId = targetId || inv.locationId;
      const loc = getLocation(state, locId);
      addLog(state, "combat", `Dynamite Blast explodes at ${loc?.card.name || locId}!`);
      for (const e of [...state.enemies]) {
        if (e.locationId === locId) dealDamageToEnemy(state, e.uid, 3, inv.id);
      }
      for (const i of getActiveInvestigators(state)) {
        if (i.locationId === locId) {
          queueDamageAssignment(state, {
            investigatorId: i.id,
            damage: 3,
            horror: 0,
            directDamage: 0,
            directHorror: 0,
            sourceName: "Dynamite Blast",
            isEnemyAttack: false,
          });
        }
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01026": {
      // Extra Ammunition: +3 ammo to a Firearm at your location
      const firearm = state.investigators
        .filter((o) => !o.eliminated && o.locationId === inv.locationId)
        .flatMap((o) => o.assets)
        .find((a) => (targetId ? a.uid === targetId : hasTrait(a.card.traits, "Firearm")));
      if (firearm) {
        firearm.uses += 3;
        addLog(state, "action", `Extra Ammunition adds 3 ammo to ${firearm.card.name} (${firearm.uses} ammo).`, inv.id);
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01036": // Mind over Matter
      inv.lastingEffects.push({ id: allocUid(state, "ef"), kind: "mind_over_matter", investigatorId: inv.id, expires: "round", sourceName: "Mind over Matter" });
      finishEventDiscard(inv, cardInst);
      break;
    case "01037": // Working a Hunch: discover 1 clue at location
      discoverClues(state, inv, inv.locationId, 1);
      finishEventDiscard(inv, cardInst);
      break;
    case "01038": {
      // Barricade: attach to location
      const loc = getLocation(state, inv.locationId);
      if (loc) loc.attachments.push(cardInst);
      addLog(state, "action", `Barricade attached to ${loc?.card.name}. Non-Elite enemies cannot enter.`, inv.id);
      break;
    }
    case "01043": {
      // Cryptic Research: choose inv at location -> draw 3 cards
      const target = targetId ? getInvestigator(state, targetId) : inv;
      for (let i = 0; i < 3; i++) drawPlayerCard(state, target, { source: "Cryptic Research" });
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01050": {
      // Elusive: disengage all & move to revealed location with no enemies
      for (const e of state.enemies) if (e.engagedWith === inv.id) e.engagedWith = null;
      const safe = state.locations.filter(
        (l) => l.revealed && l.id !== inv.locationId && !state.enemies.some((e) => e.locationId === l.id)
      );
      if (safe.length > 0) {
        const dest = safe.find((l) => l.id === targetId) || safe[0];
        moveInvestigatorToLocation(state, inv, dest.id);
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01051": {
      // Backstab: Fight using Agility, +2 dmg
      const enemy = targetId ? getEnemy(state, targetId) : getEnemiesAtLocation(state, inv.locationId)[0];
      if (enemy) {
        startSkillTest(state, {
          investigatorId: inv.id,
          skill: "agility",
          difficulty: getEnemyFight(state, enemy),
          difficultyLabel: `Backstab ${enemy.card.name}`,
          context: { kind: "fight", enemyUid: enemy.uid, baseDamage: 3, sourceName: "Backstab" },
        });
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01052": {
      // Sneak Attack: 2 dmg to exhausted enemy at location
      const exhaustedEnemy =
        (targetId && getEnemy(state, targetId)) ||
        getEnemiesAtLocation(state, inv.locationId).find((e) => e.exhausted);
      if (exhaustedEnemy) {
        dealDamageToEnemy(state, exhaustedEnemy.uid, 2, inv.id);
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01057": // Hot Streak: gain 10 resources
      inv.resources += 10;
      addLog(state, "action", `${inv.name} gains 10 resources (${inv.resources})!`, inv.id);
      finishEventDiscard(inv, cardInst);
      break;
    case "01064": {
      // Drawn to the Flame: draw encounter card, then discover 2 clues
      finishEventDiscard(inv, cardInst);
      const enc = drawEncounterCard(state);
      discoverClues(state, inv, inv.locationId, 2);
      if (enc) resolveEncounterDraw(state, inv, enc, { type: "none" });
      break;
    }
    case "01066":
    case "01069": {
      // Blinding Light (Lv0 / Lv2): Evade using Willpower; dmg on success; lose action on symbol
      const enemy = targetId ? getEnemy(state, targetId) : getEnemiesAtLocation(state, inv.locationId)[0];
      if (enemy) {
        startSkillTest(state, {
          investigatorId: inv.id,
          skill: "willpower",
          difficulty: getEnemyEvade(state, enemy),
          difficultyLabel: `Blinding Light vs ${enemy.card.name}`,
          context: {
            kind: "evade",
            enemyUid: enemy.uid,
            sourceCardCode: code,
            sourceName: "Blinding Light",
            baseDamage: code === "01069" ? 2 : 1,
            blindingLightRisk: code === "01069" ? 2 : 1,
          },
        });
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01068": {
      // Mind Wipe: blank non-Elite enemy until end of phase
      const target =
        (targetId && getEnemy(state, targetId)) ||
        getEnemiesAtLocation(state, inv.locationId).find((e) => !isElite(e));
      if (target && !isElite(target)) {
        target.mindWipedThisPhase = true;
        addLog(state, "action", `Mind Wipe blanks ${target.card.name}'s text box until end of phase.`, inv.id);
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01078": {
      // Cunning Distraction: automatically evade all enemies at location
      for (const e of getEnemiesAtLocation(state, inv.locationId)) {
        e.exhausted = true;
        e.engagedWith = null;
        if (e.card.canonicalCode === "01141") defeatEnemy(state, e.uid, inv.id); // Ruth Turner
      }
      addLog(state, "action", `${inv.name} automatically evades all enemies at their location!`, inv.id);
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "01085": // Will to Survive
      inv.lastingEffects.push({ id: allocUid(state, "ef"), kind: "will_to_survive", investigatorId: inv.id, expires: "turn", sourceName: "Will to Survive" });
      finishEventDiscard(inv, cardInst);
      break;
    case "01088": // Emergency Cache: gain 3 resources
      inv.resources += 3;
      addLog(state, "action", `${inv.name} gains 3 resources (${inv.resources}).`, inv.id);
      finishEventDiscard(inv, cardInst);
      break;
    case "02022": {
      // Shortcut: move to connecting location (Fast)
      const targets = getMoveTargets(state, inv.locationId);
      if (targets.length > 0) {
        const dest = targets.find((t) => t.id === targetId) || targets[0];
        moveInvestigatorToLocation(state, inv, dest.id);
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "02020": {
      // Prepared for the Worst: search top 9 for Weapon
      const w = inv.deck.slice(0, 9).filter((c) => hasTrait(c.card.traits, "Weapon"));
      if (w.length > 0) {
        state.pendingPrompt = {
          type: "choose_cards",
          id: allocUid(state, "srch"),
          investigatorId: inv.id,
          title: "Prepared for the Worst",
          body: "Choose a Weapon from the top 9 cards of your deck.",
          cards: w.map((c) => ({ uid: c.uid, card: c.card })),
          minSelect: 0,
          maxSelect: 1,
          purpose: "search_pick",
          data: { source: "deck", shuffleAfter: true },
        };
      } else {
        inv.deck = shuffle(state, inv.deck);
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "02037": // Stand Together Lv0
    case "02148": {
      // Stand Together Lv3: gain 2 resources (and draw 2 cards if Lv3)
      inv.resources += 2;
      const ally = state.investigators.find((o) => o.id !== inv.id && !o.eliminated && o.locationId === inv.locationId);
      if (ally) ally.resources += 2;
      if (code === "02148") {
        drawPlayerCard(state, inv, { source: "Stand Together (3)" });
        drawPlayerCard(state, inv, { source: "Stand Together (3)" });
      }
      finishEventDiscard(inv, cardInst);
      break;
    }
    case "07114": // Faustian Bargain
      inv.resources += 5;
      addLog(state, "action", `${inv.name} plays Faustian Bargain (+5 resources).`, inv.id);
      finishEventDiscard(inv, cardInst);
      break;
    default: {
      // Tier 2 Generic Event effects
      const f = parseCardFeatures(cardInst.card);
      if (f.gainResources) inv.resources += f.gainResources;
      if (f.drawCards) {
        for (let i = 0; i < f.drawCards; i++) drawPlayerCard(state, inv, { source: cardInst.card.name });
      }
      if (f.discoverClues) discoverClues(state, inv, inv.locationId, f.discoverClues);
      if (f.healDamage) inv.damage = Math.max(0, inv.damage - f.healDamage);
      if (f.healHorror) inv.horror = Math.max(0, inv.horror - f.healHorror);
      if (f.hasGenericFight) {
        const enemy = (targetId && getEnemy(state, targetId)) || getEnemiesAtLocation(state, inv.locationId)[0];
        if (enemy) {
          startSkillTest(state, {
            investigatorId: inv.id,
            skill: f.fightSkill || "combat",
            difficulty: getEnemyFight(state, enemy),
            difficultyLabel: `${cardInst.card.name} vs ${enemy.card.name}`,
            bonusSkillValue: f.fightBonus ?? 0,
            context: { kind: "fight", enemyUid: enemy.uid, baseDamage: 1 + (f.fightDamageBonus ?? 0), sourceName: cardInst.card.name },
          });
        }
      } else if (f.hasGenericInvestigate) {
        initiateInvestigate(state, inv, inv.locationId, {
          skillOverride: f.investigateSkill,
          extraBonus: f.investigateBonus,
        });
      }
      finishEventDiscard(inv, cardInst);
    }
  }
}

function activateAssetAction(
  state: GameState,
  inv: InvestigatorState,
  asset: CardInstance,
  abilityIndex: number,
  targetId?: string
): void {
  const code = asset.card.canonicalCode || asset.card.code;
  switch (code) {
    case "01006": // Roland's .38
    case "01016": // .45 Auto
    case "01020": // Machete
    case "01029": // Shotgun
    case "01044": // Switchblade
    case "01047": // .41 Derringer
    case "01060": // Shrivelling
    case "01074": // Baseball Bat
    case "01086": {
      // Knife (abilityIndex 1 => discard for +2/+1)
      const target = (targetId && getEnemy(state, targetId)) || getEnemiesAtLocation(state, inv.locationId)[0];
      if (!target) {
        inv.actionsRemaining += 1;
        return;
      }
      initiateFight(state, inv, target, asset.uid, code === "01086" && abilityIndex === 1);
      return;
    }
    case "01019": {
      // First Aid (Uses 3 supplies): heal 1 dmg or hor from inv at location
      if (asset.uses <= 0) return;
      asset.uses -= 1;
      const target = targetId ? getInvestigator(state, targetId) : inv;
      state.pendingPrompt = {
        type: "choose_option",
        id: allocUid(state, "opt"),
        investigatorId: inv.id,
        title: "First Aid",
        body: `Heal 1 damage or 1 horror from ${target.name}?`,
        options: [
          { id: "dmg", label: "Heal 1 damage" },
          { id: "hor", label: "Heal 1 horror" },
        ],
        purpose: "first_aid",
        data: { targetId: target.id, assetUid: asset.uid },
      };
      if (asset.uses <= 0) discardAssetFromPlay(state, inv, asset.uid);
      return;
    }
    case "01031": {
      // Old Book of Lore: Exhaust, choose inv at location -> look at top 3, draw 1, shuffle rest
      if (asset.exhausted) return;
      asset.exhausted = true;
      const target = targetId ? getInvestigator(state, targetId) : inv;
      const top3 = target.deck.slice(0, 3);
      if (top3.length > 0) {
        state.pendingPrompt = {
          type: "choose_cards",
          id: allocUid(state, "srch"),
          investigatorId: target.id,
          title: `Old Book of Lore (${target.name})`,
          body: "Choose 1 card from the top 3 cards to draw. The remaining cards are shuffled back.",
          cards: top3.map((c) => ({ uid: c.uid, card: c.card })),
          minSelect: 1,
          maxSelect: 1,
          purpose: "search_pick",
          data: { source: "deck", shuffleAfter: true },
        };
      }
      return;
    }
    case "01035": {
      // Medical Texts: Test Intellect (2), heal 1 dmg or fail -> deal 1 dmg
      const target = targetId ? getInvestigator(state, targetId) : inv;
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "intellect",
        difficulty: 2,
        difficultyLabel: `Medical Texts on ${target.name} (2)`,
        context: { kind: "medical_texts", targetInvestigatorId: target.id, sourceName: "Medical Texts" },
      });
      return;
    }
    case "01042": {
      // Encyclopedia: Exhaust -> choose inv at location, +2 to a skill until end of phase
      if (asset.exhausted) return;
      asset.exhausted = true;
      const target = targetId ? getInvestigator(state, targetId) : inv;
      state.pendingPrompt = {
        type: "choose_option",
        id: allocUid(state, "opt"),
        investigatorId: inv.id,
        title: `Encyclopedia (${target.name})`,
        body: "Choose a skill to gain +2 until the end of the phase:",
        options: [
          { id: "willpower", label: "+2 Willpower" },
          { id: "intellect", label: "+2 Intellect" },
          { id: "combat", label: "+2 Combat" },
          { id: "agility", label: "+2 Agility" },
        ],
        purpose: "encyclopedia",
        data: { targetId: target.id },
      };
      return;
    }
    case "01045": {
      // Burglary: Exhaust -> Investigate; on success gain 3 resources instead of clues
      if (asset.exhausted) return;
      asset.exhausted = true;
      initiateInvestigate(state, inv, inv.locationId, { burglary: true });
      return;
    }
    case "01055": {
      // Cat Burglar: Exhaust -> disengage all & move without provoking AoO!
      if (asset.exhausted) return;
      asset.exhausted = true;
      for (const e of state.enemies) if (e.engagedWith === inv.id) e.engagedWith = null;
      const targets = getMoveTargets(state, inv.locationId);
      if (targets.length > 0) {
        const dest = targets.find((t) => t.id === targetId) || targets[0];
        moveInvestigatorToLocation(state, inv, dest.id);
      }
      return;
    }
    case "01061": {
      // Scrying: Exhaust + spend 1 charge -> look at top 3 of encounter deck or inv deck & reorder
      if (asset.exhausted || asset.uses <= 0) return;
      asset.exhausted = true;
      asset.uses -= 1;
      const top3 = state.scenario.encounterDeck.slice(0, 3);
      if (top3.length > 0) {
        state.pendingPrompt = {
          type: "reorder_cards",
          id: allocUid(state, "reo"),
          investigatorId: inv.id,
          title: "Scrying — Reorder Encounter Deck",
          body: "Drag or use arrows to reorder the top 3 cards of the Encounter Deck (top card will be drawn first).",
          target: "encounter",
          cards: top3,
        };
      }
      return;
    }
    case "01070": {
      // Book of Shadows: Exhaust -> add 1 charge to a Spell asset
      if (asset.exhausted) return;
      asset.exhausted = true;
      const spell = inv.assets.find((a) => hasTrait(a.card.traits, "Spell") && a.usesType === "charge");
      if (spell) {
        spell.uses += 1;
        addLog(state, "action", `Book of Shadows adds 1 charge to ${spell.card.name} (${spell.uses}).`, inv.id);
      }
      return;
    }
    case "01087": {
      // Flashlight: Spend 1 supply -> Investigate with -2 shroud
      if (asset.uses <= 0) return;
      asset.uses -= 1;
      initiateInvestigate(state, inv, inv.locationId, { flashlight: true });
      return;
    }
    case "02028": {
      // Rite of Seeking: Spend 1 charge -> Investigate using Willpower
      if (asset.uses <= 0) return;
      asset.uses -= 1;
      initiateInvestigate(state, inv, inv.locationId, { skillOverride: "willpower" });
      return;
    }
    default: {
      const f = parseCardFeatures(asset.card);
      if (f.uses && asset.uses > 0) asset.uses -= 1;
      if (f.hasGenericFight) {
        const target = (targetId && getEnemy(state, targetId)) || getEnemiesAtLocation(state, inv.locationId)[0];
        if (target) initiateFight(state, inv, target, asset.uid);
      } else if (f.hasGenericInvestigate) {
        initiateInvestigate(state, inv, inv.locationId, {
          skillOverride: f.investigateSkill,
          extraBonus: f.investigateBonus,
        });
      }
    }
  }
}

function activateAssetFast(
  state: GameState,
  inv: InvestigatorState,
  asset: CardInstance
): void {
  const code = asset.card.canonicalCode || asset.card.code;
  if (code === "01018") {
    // Beat Cop (0): discard -> deal 1 dmg to enemy at location
    const enemies = getEnemiesAtLocation(state, inv.locationId);
    if (enemies.length === 0) return;
    discardAssetFromPlay(state, inv, asset.uid);
    dealDamageToEnemy(state, enemies[0].uid, 1, inv.id);
  } else if (code === "01028") {
    // Beat Cop (2): exhaust + deal 1 dmg to Beat Cop -> deal 1 dmg to enemy at location
    const enemies = getEnemiesAtLocation(state, inv.locationId);
    if (asset.exhausted || enemies.length === 0) return;
    asset.exhausted = true;
    asset.damage += 1;
    if (asset.damage >= (asset.card.health ?? 3)) discardAssetFromPlay(state, inv, asset.uid);
    dealDamageToEnemy(state, enemies[0].uid, 1, inv.id);
  } else if (code === "01027") {
    // Police Badge: discard -> active inv gets +2 actions
    const active = getInvestigator(state, state.activeInvestigatorId);
    if (active.locationId !== inv.locationId) return;
    discardAssetFromPlay(state, inv, asset.uid);
    active.actionsRemaining += 2;
    addLog(state, "action", `${inv.name} discards Police Badge — ${active.name} gains 2 actions!`, inv.id);
  } else if (code === "01040") {
    // Magnifying Glass (1): return to hand if 0 clues at location
    const loc = getLocation(state, inv.locationId);
    if (loc && loc.clues === 0) {
      const idx = inv.assets.findIndex((a) => a.uid === asset.uid);
      if (idx !== -1) {
        const [a] = inv.assets.splice(idx, 1);
        inv.hand.push(a);
        addLog(state, "action", `${inv.name} returns Magnifying Glass (1) to hand.`, inv.id);
      }
    }
  } else if (code === "01058") {
    // Forbidden Knowledge: exhaust + take 1 horror -> move 1 secret to resources
    if (asset.exhausted || asset.uses <= 0) return;
    asset.exhausted = true;
    asset.uses -= 1;
    inv.resources += 1;
    if (asset.uses <= 0) discardAssetFromPlay(state, inv, asset.uid);
    queueDamageAssignment(state, {
      investigatorId: inv.id,
      damage: 0,
      horror: 1,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Forbidden Knowledge",
      isEnemyAttack: false,
    });
  } else if (code === "01063") {
    // Arcane Initiate: exhaust -> search top 3 for Spell
    if (asset.exhausted) return;
    asset.exhausted = true;
    const spells = inv.deck.slice(0, 3).filter((c) => hasTrait(c.card.traits, "Spell"));
    if (spells.length > 0) {
      state.pendingPrompt = {
        type: "choose_cards",
        id: allocUid(state, "srch"),
        investigatorId: inv.id,
        title: "Arcane Initiate",
        body: "Choose a Spell card from the top 3 cards of your deck.",
        cards: spells.map((c) => ({ uid: c.uid, card: c.card })),
        minSelect: 0,
        maxSelect: 1,
        purpose: "search_pick",
        data: { source: "deck", shuffleAfter: true },
      };
    } else {
      inv.deck = shuffle(state, inv.deck);
      addLog(state, "action", "Arcane Initiate: no Spell in top 3 cards.", inv.id);
    }
  } else if (code === "01076") {
    // Stray Cat: discard -> automatically evade non-Elite enemy at location
    const target = getEnemiesAtLocation(state, inv.locationId).find((e) => !isElite(e));
    if (!target) return;
    discardAssetFromPlay(state, inv, asset.uid);
    target.exhausted = true;
    target.engagedWith = null;
    addLog(state, "action", `${inv.name} discards Stray Cat to automatically evade ${target.card.name}!`, inv.id);
    if (target.card.canonicalCode === "01141") defeatEnemy(state, target.uid, inv.id);
  }
}

function finalizeSkillTest(state: GameState, test: SkillTestState): void {
  const inv = getInvestigator(state, test.investigatorId);
  const ctx = test.context;

  // Discard committed cards (handle Opportunist 01053 return on succeed by 3+)
  for (const cc of test.committedCards) {
    const owner = getInvestigator(state, cc.ownerId);
    const cCode = cc.card.canonicalCode || cc.card.code;
    if (cCode === "01053" && test.succeeded && test.margin >= 3) {
      owner.hand.push({
        uid: cc.uid,
        card: cc.card,
        ownerId: owner.id,
        controllerId: owner.id,
        exhausted: false,
        damage: 0,
        horror: 0,
        doom: 0,
        clues: 0,
        resources: 0,
        uses: 0,
        attachedByUids: [],
      });
      addLog(state, "test", `Opportunist returns to ${owner.name}'s hand!`, owner.id);
      continue;
    }
    // Committed card effects on success
    if (test.succeeded) {
      if (["01089", "01090", "01091", "01092"].includes(cCode)) {
        drawPlayerCard(state, owner, { source: cc.card.name });
      }
      if (cCode === "01067") {
        // Fearless: heal 1 horror
        owner.horror = Math.max(0, owner.horror - 1);
        addLog(state, "test", `Fearless heals 1 horror on ${owner.name}.`, owner.id);
      }
    }
    owner.discard.push({
      uid: cc.uid,
      card: cc.card,
      ownerId: owner.id,
      controllerId: owner.id,
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 0,
      attachedByUids: [],
    });
  }

  // Evaluate scenario symbol token consequences & Elder Sign bonus effects
  const isEvadingNightgaunt =
    ctx.kind === "evade" && Boolean(ctx.enemyUid) && getEnemy(state, ctx.enemyUid!)?.card.canonicalCode === "01172";
  for (const tok of test.revealedTokens) {
    const ev = evaluateChaosToken(state, inv, tok, isEvadingNightgaunt, test.sureGambleUsed);
    if (tok === "elder_sign" && test.succeeded) {
      const invCode = inv.card.canonicalCode || inv.card.code;
      if (invCode === "01002") {
        const tomes = inv.assets.filter((a) => hasTrait(a.card.traits, "Tome")).length;
        for (let i = 0; i < tomes; i++) drawPlayerCard(state, inv, { source: "Daisy Elder Sign" });
      } else if (invCode === "01003") {
        inv.resources += 2;
        addLog(state, "action", "Skids Elder Sign: +2 resources!", inv.id);
      } else if (ev.immediateEffect?.drawCards) {
        for (let i = 0; i < ev.immediateEffect.drawCards; i++) drawPlayerCard(state, inv, { source: "Elder Sign" });
      }
      if (ev.immediateEffect?.gainResources) inv.resources += ev.immediateEffect.gainResources;
    }
    if (ev.immediateEffect?.placeDoomNearestCultist) {
      const c = state.enemies.find((e) => hasTrait(e.card.traits, "Cultist"));
      if (c) c.doom += ev.immediateEffect.placeDoomNearestCultist;
    }
    if (ev.immediateEffect?.placeDoomAllCultists) {
      for (const e of state.enemies) if (hasTrait(e.card.traits, "Cultist")) e.doom += 1;
    }
    if (ev.immediateEffect?.placeDoomNearestEnemy) {
      if (state.enemies[0]) state.enemies[0].doom += ev.immediateEffect.placeDoomNearestEnemy;
    }
    if (ev.immediateEffect?.damage || ev.immediateEffect?.horror) {
      queueDamageAssignment(state, {
        investigatorId: inv.id,
        damage: ev.immediateEffect.damage ?? 0,
        horror: ev.immediateEffect.horror ?? 0,
        directDamage: 0,
        directHorror: 0,
        sourceName: `Chaos token [${formatToken(tok)}]`,
        isEnemyAttack: false,
      });
    }
    if (!test.succeeded && ev.onFailEffect) {
      if (ev.onFailEffect.damage || ev.onFailEffect.horror) {
        queueDamageAssignment(state, {
          investigatorId: inv.id,
          damage: ev.onFailEffect.damage ?? 0,
          horror: ev.onFailEffect.horror ?? 0,
          directDamage: 0,
          directHorror: 0,
          sourceName: `Chaos token [${formatToken(tok)}]`,
          isEnemyAttack: false,
        });
      }
      if (ev.onFailEffect.searchGhoul || ev.onFailEffect.searchMonster) {
        const trait = ev.onFailEffect.searchGhoul ? "Ghoul" : "Monster";
        const fromDeckIdx = state.scenario.encounterDeck.findIndex(
          (c) => c.card.type_code === "enemy" && hasTrait(c.card.traits, trait)
        );
        if (fromDeckIdx !== -1) {
          const [found] = state.scenario.encounterDeck.splice(fromDeckIdx, 1);
          state.scenario.encounterDeck = shuffle(state, state.scenario.encounterDeck);
          addLog(state, "chaos", `Chaos token [${formatToken(tok)}] searches encounter deck and spawns ${found.card.name}!`, inv.id);
          spawnEnemyFromCard(state, found.card, inv);
        } else {
          const fromDiscIdx = state.scenario.encounterDiscard.findIndex(
            (c) => c.card.type_code === "enemy" && hasTrait(c.card.traits, trait)
          );
          if (fromDiscIdx !== -1) {
            const [found] = state.scenario.encounterDiscard.splice(fromDiscIdx, 1);
            state.scenario.encounterDeck = shuffle(state, state.scenario.encounterDeck);
            addLog(state, "chaos", `Chaos token [${formatToken(tok)}] searches encounter discard and spawns ${found.card.name}!`, inv.id);
            spawnEnemyFromCard(state, found.card, inv);
          } else {
            addLog(state, "chaos", `Chaos token [${formatToken(tok)}]: no ${trait} enemy found in encounter deck/discard.`, inv.id);
          }
        }
      }
      if (ev.onFailEffect.dropClue && inv.clues > 0) {
        inv.clues -= 1;
        const loc = getLocation(state, inv.locationId);
        if (loc) loc.clues += 1;
        addLog(state, "chaos", `${inv.name} drops 1 clue on ${loc?.card.name}.`, inv.id);
      }
      if (ev.onFailEffect.dropAllClues && inv.clues > 0) {
        const loc = getLocation(state, inv.locationId);
        if (loc) loc.clues += inv.clues;
        inv.clues = 0;
        addLog(state, "chaos", `${inv.name} drops all clues on ${loc?.card.name}.`, inv.id);
      }
    }
  }

  // Weapon / Spell symbol side-effects (Shrivelling, Baseball Bat, Blinding Light)
  if (ctx.shrivellingRisk && test.revealedTokens.some((t) => isSymbolToken(t))) {
    addLog(state, "mythos", `Shrivelling backlash: ${inv.name} takes 1 horror!`);
    queueDamageAssignment(state, {
      investigatorId: inv.id,
      damage: 0,
      horror: 1,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Shrivelling",
      isEnemyAttack: false,
    });
  }
  if (ctx.baseballBatRisk && test.revealedTokens.some((t) => t === "skull" || t === "auto_fail")) {
    if (ctx.cardUid) {
      discardAssetFromPlay(state, inv, ctx.cardUid);
      addLog(state, "action", "Baseball Bat breaks and is discarded!");
    }
  }
  if (ctx.blindingLightRisk && test.revealedTokens.some((t) => isSymbolToken(t))) {
    inv.actionsRemaining = Math.max(0, inv.actionsRemaining - 1);
    if (ctx.blindingLightRisk === 2) {
      queueDamageAssignment(state, {
        investigatorId: inv.id,
        damage: 0,
        horror: 1,
        directDamage: 0,
        directHorror: 0,
        sourceName: "Blinding Light (2)",
        isEnemyAttack: false,
      });
    }
  }

  // Committed skill bonuses
  const committedDeduction = test.committedCards.filter((c) => c.card.canonicalCode === "01039").length;
  const committedDeduction2 = test.committedCards.filter((c) => c.card.canonicalCode === "02150").length;
  const committedViciousBlow = test.committedCards.filter((c) => c.card.canonicalCode === "01025").length;
  const committedSurvivalInstinct = test.committedCards.some((c) => c.card.canonicalCode === "01081");

  // Rabbit's Foot (01075) on failure
  if (!test.succeeded) {
    const rf = inv.assets.find((a) => a.card.canonicalCode === "01075" && !a.exhausted);
    if (rf) {
      rf.exhausted = true;
      addLog(state, "action", `Rabbit's Foot exhausts — ${inv.name} draws 1 card!`, inv.id);
      drawPlayerCard(state, inv, { source: "Rabbit's Foot" });
    }
  }

  // Context resolution
  const failBy = Math.max(0, test.difficulty - test.modifiedSkillValue);
  if (ctx.kind === "investigate" && ctx.locationId) {
    const loc = getLocation(state, ctx.locationId);
    if (test.succeeded && loc) {
      // Obscuring Fog (01168): Forced - After attached location is successfully investigated, discard
      const fogIdx = loc.attachments.findIndex((a) => a.card.canonicalCode === "01168");
      if (fogIdx !== -1) {
        const [fog] = loc.attachments.splice(fogIdx, 1);
        discardEncounterCard(state, fog);
        addLog(state, "system", `Obscuring Fog at ${loc.card.name} is discarded!`);
      }
      if (ctx.burglary) {
        inv.resources += 3;
        addLog(state, "action", `Burglary succeeds! ${inv.name} gains 3 resources.`, inv.id);
      } else {
        let cluesCount = 1 + committedDeduction;
        if (committedDeduction2 > 0) cluesCount += test.margin >= 2 ? 2 * committedDeduction2 : committedDeduction2;
        discoverClues(state, inv, loc.id, cluesCount);
      }
      // Dr. Milan Christopher (01033): +1 resource on successful investigate
      if (inv.assets.some((a) => a.card.canonicalCode === "01033")) {
        inv.resources += 1;
        addLog(state, "action", `Dr. Milan Christopher: ${inv.name} gains 1 resource.`, inv.id);
      }
      // Scavenging (01073): succeed by 2+ -> return Item from discard
      const scav = inv.assets.find((a) => a.card.canonicalCode === "01073" && !a.exhausted);
      if (scav && test.margin >= 2) {
        const items = inv.discard.filter((c) => hasTrait(c.card.traits, "Item"));
        if (items.length > 0) {
          scav.exhausted = true;
          state.pendingPrompt = {
            type: "choose_cards",
            id: allocUid(state, "srch"),
            investigatorId: inv.id,
            title: "Scavenging",
            body: "Choose an Item card from your discard pile to return to your hand.",
            cards: items.map((c) => ({ uid: c.uid, card: c.card })),
            minSelect: 1,
            maxSelect: 1,
            purpose: "search_pick",
            data: { source: "discard", shuffleAfter: false },
            continuation: test.continuation,
          };
          return;
        }
      }
    }
  } else if (ctx.kind === "fight" && ctx.enemyUid) {
    const enemy = getEnemy(state, ctx.enemyUid);
    if (enemy) {
      if (test.succeeded) {
        let dmg = ctx.baseDamage ?? 1;
        if (ctx.marginDamage) dmg = Math.min(5, Math.max(1, test.margin));
        if (ctx.extraDamageOnMargin2 && test.margin >= 2) dmg += 1;
        dmg += committedViciousBlow;
        // Lita Chantler (01117): +1 damage vs Monster enemies for investigators at her location
        const litaPresent = state.investigators.some(
          (o) => !o.eliminated && o.locationId === inv.locationId && o.assets.some((a) => a.card.canonicalCode === "01117")
        );
        if (litaPresent && hasTrait(enemy.card.traits, "Monster")) {
          dmg += 1;
        }
        const defeated = dealDamageToEnemy(state, enemy.uid, dmg, inv.id);
        if (defeated) {
          // Roland Banks (01001): After defeating an enemy, discover 1 clue at location (once/round)
          if (inv.card.canonicalCode === "01001" && !isInvestigatorTextBlank(state, inv) && !inv.rolandUsedThisRound) {
            inv.rolandUsedThisRound = true;
            discoverClues(state, inv, inv.locationId, 1);
            addLog(state, "action", "Roland Banks reaction: discovers 1 clue!", inv.id);
          }
          // Evidence! (01022): fast play after defeating enemy
          const evIdx = inv.hand.findIndex((c) => c.card.canonicalCode === "01022");
          const loc = getLocation(state, inv.locationId);
          if (evIdx !== -1 && inv.resources >= 1 && loc && loc.clues > 0) {
            state.pendingPrompt = {
              type: "reaction_window",
              id: allocUid(state, "rx"),
              title: "Evidence! — Reaction",
              body: `You defeated ${enemy.card.name}. Play Evidence! (1 res) to discover 1 clue at ${loc.card.name}?`,
              investigatorId: inv.id,
              options: [
                { id: inv.hand[evIdx].uid, label: "Play Evidence! (1 res, +1 clue)", cardUid: inv.hand[evIdx].uid, card: inv.hand[evIdx].card },
              ],
              purpose: "evidence",
              continuation: test.continuation,
            };
            return;
          }
        }
      } else {
        // Failed Fight: Friendly fire if enemy is engaged with another investigator!
        if (enemy.engagedWith && enemy.engagedWith !== inv.id) {
          const ally = getInvestigator(state, enemy.engagedWith);
          const ffDmg = ctx.marginDamage ? Math.min(5, Math.max(1, failBy)) : ctx.baseDamage ?? 1;
          addLog(state, "combat", `Friendly fire! Missed attack hits ${ally.name} for ${ffDmg} damage!`, inv.id);
          queueDamageAssignment(state, {
            investigatorId: ally.id,
            damage: ffDmg,
            horror: 0,
            directDamage: 0,
            directHorror: 0,
            sourceName: `${inv.name}'s missed attack`,
            isEnemyAttack: false,
          });
        }
        // Retaliate: if enemy is ready, it immediately attacks the attacker!
        if (isRetaliate(enemy) && !enemy.exhausted && !inv.eliminated) {
          addLog(state, "combat", `${enemy.card.name} triggers RETALIATE against ${inv.name}!`, inv.id);
          executeEnemyAttack(state, enemy, inv, { type: "none" }, false);
        }
      }
    }
  } else if (ctx.kind === "evade" && ctx.enemyUid) {
    const enemy = getEnemy(state, ctx.enemyUid);
    if (enemy && test.succeeded) {
      enemy.exhausted = true;
      enemy.engagedWith = null;
      addLog(state, "action", `${inv.name} evades ${enemy.card.name}!`, inv.id);
      if (ctx.baseDamage && ctx.baseDamage > 0) {
        dealDamageToEnemy(state, enemy.uid, ctx.baseDamage, inv.id);
      }
      // Pickpocketing (01046): exhaust to draw 1 card
      const pick = inv.assets.find((a) => a.card.canonicalCode === "01046" && !a.exhausted);
      if (pick) {
        pick.exhausted = true;
        drawPlayerCard(state, inv, { source: "Pickpocketing" });
      }
      // Ruth Turner (01141): Forced - After evaded, add to victory display
      if (enemy.card.canonicalCode === "01141" && getEnemy(state, enemy.uid)) {
        addLog(state, "story", "Ruth Turner is evaded and interrogated (added to Victory Display)!");
        defeatEnemy(state, enemy.uid, inv.id);
      }
      // Survival Instinct (01081): disengage all others & optionally move
      if (committedSurvivalInstinct) {
        for (const e of state.enemies) if (e.engagedWith === inv.id) e.engagedWith = null;
        addLog(state, "action", `Survival Instinct: ${inv.name} disengages all other engaged enemies!`, inv.id);
      }
    }
  } else if (ctx.kind === "parley_lita" && test.succeeded) {
    const parlor = getLocation(state, "01115");
    let lita: CardInstance | undefined;
    if (parlor) {
      const pIdx = parlor.attachments.findIndex((a) => a.card.canonicalCode === "01117");
      if (pIdx !== -1) {
        [lita] = parlor.attachments.splice(pIdx, 1);
        lita.attachedTo = undefined;
      }
    }
    if (!lita) {
      const scIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "01117");
      if (scIdx !== -1) {
        [lita] = state.scenario.setAsideCards.splice(scIdx, 1);
      }
    }
    if (lita) {
      lita.controllerId = inv.id;
      inv.assets.push(lita);
      addLog(state, "story", `${inv.name} convinces Lita Chantler to join! (+1 Combat, +1 dmg vs Monsters)`, inv.id);
    }
  } else if (ctx.kind === "locked_door" && test.succeeded && ctx.locationId) {
    const loc = getLocation(state, ctx.locationId);
    if (loc) {
      const ldIdx = loc.attachments.findIndex((a) => a.card.canonicalCode === "01174");
      if (ldIdx !== -1) {
        const [ld] = loc.attachments.splice(ldIdx, 1);
        discardEncounterCard(state, ld);
        addLog(state, "action", `${inv.name} forces open the Locked Door at ${loc.card.name}!`, inv.id);
      }
    }
  } else if (ctx.kind === "medical_texts" && ctx.targetInvestigatorId) {
    const target = getInvestigator(state, ctx.targetInvestigatorId);
    if (test.succeeded) {
      target.damage = Math.max(0, target.damage - 1);
      addLog(state, "action", `Medical Texts heals 1 damage from ${target.name}.`, inv.id);
    } else {
      queueDamageAssignment(state, {
        investigatorId: target.id,
        damage: 1,
        horror: 0,
        directDamage: 0,
        directHorror: 0,
        sourceName: "Medical Texts",
        isEnemyAttack: false,
      });
    }
  } else if (ctx.kind === "act_disrupt" && test.succeeded) {
    state.scenario.actClues += 1;
    const target = 2 * state.investigators.length;
    addLog(state, "story", `Placed 1 clue on Disrupting the Ritual (${state.scenario.actClues}/${target}).`);
    if (state.scenario.actClues >= target) {
      advanceAct(state);
      return;
    }
  } else if (ctx.kind === "location_enter" && !test.succeeded) {
    if (ctx.locationId === "01133") {
      // Graveyard: take 2 horror OR move to Rivertown
      state.pendingPrompt = {
        type: "choose_option",
        id: allocUid(state, "opt"),
        investigatorId: inv.id,
        title: "Graveyard — Failed Willpower (3)",
        body: "Choose one:",
        card: getLocation(state, "01133")?.card,
        options: [
          { id: "horror", label: "Take 2 horror" },
          { id: "move", label: "Move back to Rivertown" },
        ],
        purpose: "graveyard_fail",
        data: { invId: inv.id },
      };
      return;
    }
    if (ctx.locationId === "01150") {
      queueDamageAssignment(state, {
        investigatorId: inv.id,
        damage: 1,
        horror: 1,
        directDamage: 0,
        directHorror: 0,
        sourceName: "Unhallowed Ground",
        isEnemyAttack: false,
      });
    }
  } else if (ctx.kind === "location_leave" && ctx.targetLocationId) {
    if (test.succeeded) {
      moveInvestigatorToLocation(state, inv, ctx.targetLocationId);
    } else {
      addLog(state, "mythos", `Twisting Paths cancels ${inv.name}'s move!`);
    }
  } else if (ctx.kind === "agenda_willpower" && !test.succeeded) {
    const madness = resolveRandomBasicWeaknessForDeck(state, "Madness");
    inv.hand.push({
      uid: allocUid(state, "pc"),
      card: madness,
      ownerId: inv.id,
      controllerId: inv.id,
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 0,
      attachedByUids: [],
    });
    addLog(state, "mythos", `${inv.name} fails Will of Umôrdhoth — adds ${madness.name} (Madness) to hand!`);
  } else if (ctx.kind === "treachery") {
    const code = ctx.sourceCardCode;
    if (code === "01164" && test.succeeded && ctx.treacheryUid) {
      // Frozen in Fear discarded
      const i = inv.threatArea.findIndex((t) => t.uid === ctx.treacheryUid);
      if (i !== -1) {
        const [f] = inv.threatArea.splice(i, 1);
        discardEncounterCard(state, {
          uid: f.uid,
          card: f.card,
          ownerId: "encounter",
          controllerId: "encounter",
          exhausted: false,
          damage: 0,
          horror: 0,
          doom: 0,
          clues: 0,
          resources: 0,
          uses: 0,
          attachedByUids: [],
        });
        addLog(state, "action", `${inv.name} discards Frozen in Fear!`, inv.id);
      }
    } else if (code === "01182" && test.succeeded && ctx.treacheryUid) {
      const i = inv.threatArea.findIndex((t) => t.uid === ctx.treacheryUid);
      if (i !== -1) inv.threatArea.splice(i, 1);
      addLog(state, "action", `${inv.name} discards Dreams of R'lyeh!`, inv.id);
    } else if (!test.succeeded) {
      if (code === "01162" && failBy > 0) {
        queueDamageAssignment(state, { investigatorId: inv.id, damage: failBy, horror: 0, directDamage: 0, directHorror: 0, sourceName: "Grasping Hands", isEnemyAttack: false, continuation: test.continuation });
        if (state.pendingPrompt) return;
      } else if (code === "01163" && failBy > 0) {
        queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: failBy, directDamage: 0, directHorror: 0, sourceName: "Rotting Remains", isEnemyAttack: false, continuation: test.continuation });
        if (state.pendingPrompt) return;
      } else if (code === "01136" && failBy > 0) {
        const drop = Math.min(inv.clues, failBy);
        inv.clues -= drop;
        const loc = getLocation(state, inv.locationId);
        if (loc) loc.clues += drop;
        addLog(state, "mythos", `False Lead: ${inv.name} places ${drop} clue(s) on ${loc?.card.name}.`, inv.id);
      } else if (code === "01167") {
        // Crypt Chill: discard 1 asset you control or take 2 damage
        if (inv.assets.length > 0) {
          state.pendingPrompt = {
            type: "choose_cards",
            id: allocUid(state, "cc"),
            investigatorId: inv.id,
            title: "Crypt Chill",
            body: "Choose 1 asset you control to discard.",
            cards: inv.assets.map((a) => ({ uid: a.uid, card: a.card })),
            minSelect: 1,
            maxSelect: 1,
            purpose: "discard_asset",
            continuation: test.continuation,
          };
          return;
        } else {
          queueDamageAssignment(state, { investigatorId: inv.id, damage: 2, horror: 0, directDamage: 0, directHorror: 0, sourceName: "Crypt Chill", isEnemyAttack: false, continuation: test.continuation });
          if (state.pendingPrompt) return;
        }
      } else if (code === "01173") {
        // On Wings of Darkness: 1 dmg + 1 hor, disengage non-Nightgaunts, move to Central location
        for (const e of state.enemies) {
          if (e.engagedWith === inv.id && !hasTrait(e.card.traits, "Nightgaunt")) e.engagedWith = null;
        }
        const central = state.locations.find((l) => hasTrait(l.card.traits, "Central"));
        if (central) moveInvestigatorToLocation(state, inv, central.id);
        queueDamageAssignment(state, { investigatorId: inv.id, damage: 1, horror: 1, directDamage: 0, directHorror: 0, sourceName: "On Wings of Darkness", isEnemyAttack: false, continuation: test.continuation });
        if (state.pendingPrompt) return;
      } else if (code === "01176") {
        // The Yellow Sign: 2 horror + search for Madness weakness
        const madness = resolveRandomBasicWeaknessForDeck(state, "Madness");
        inv.hand.push({
          uid: allocUid(state, "pc"),
          card: madness,
          ownerId: inv.id,
          controllerId: inv.id,
          exhausted: false,
          damage: 0,
          horror: 0,
          doom: 0,
          clues: 0,
          resources: 0,
          uses: 0,
          attachedByUids: [],
        });
        queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 2, directDamage: 0, directHorror: 0, sourceName: "The Yellow Sign", isEnemyAttack: false, continuation: test.continuation });
        if (state.pendingPrompt) return;
      } else if (code === "01158" && failBy > 0) {
        runUmordhothWrathLoop(state, inv.id, failBy);
        if (state.pendingPrompt) return;
      }
    }
  }

  resumeContinuation(state, test.continuation);
}

function preserveContinuationOnActivePrompt(
  state: GameState,
  continuation?: Continuation
): void {
  if (!continuation || continuation.type === "none") return;
  if (state.gameOver || state.phase === "resolution") return;
  const prompt = state.pendingPrompt;
  if (!prompt || prompt.type === "resolution") return;

  if (
    prompt.type === "story" ||
    prompt.type === "choose_option" ||
    prompt.type === "choose_cards" ||
    prompt.type === "reaction_window" ||
    prompt.type === "player_window"
  ) {
    if (!prompt.continuation || prompt.continuation.type === "none") {
      prompt.continuation = continuation;
      return;
    }
  } else if (prompt.type === "assign_damage_horror") {
    if (!prompt.assignment.continuation || prompt.assignment.continuation.type === "none") {
      prompt.assignment.continuation = continuation;
      return;
    }
  } else if (prompt.type === "skill_test") {
    if (!prompt.test.continuation || prompt.test.continuation.type === "none") {
      prompt.test.continuation = continuation;
      return;
    }
  }

  const alreadyQueued = state.promptQueue.some(
    (p) => p.type === "story" && JSON.stringify(p.continuation) === JSON.stringify(continuation)
  );
  if (!alreadyQueued) {
    state.promptQueue.push({
      type: "story",
      id: allocUid(state, "cont"),
      title: "Continue Phase",
      body: ["Proceed to the next step."],
      buttonLabel: "Continue",
      kind: "effect",
      continuation,
    });
  }
}

function handleOptionChoice(
  state: GameState,
  purpose: string,
  optionId: string,
  data: Record<string, unknown> | undefined,
  continuation?: Continuation
): void {
  if (purpose === "hunting_shadow") {
    const inv = getInvestigator(state, String(data?.invId));
    if (optionId === "spend_clue" && inv.clues > 0) {
      inv.clues -= 1;
      addLog(state, "mythos", `${inv.name} spends 1 clue for Hunting Shadow.`, inv.id);
    } else {
      queueDamageAssignment(state, { investigatorId: inv.id, damage: 2, horror: 0, directDamage: 0, directHorror: 0, sourceName: "Hunting Shadow", isEnemyAttack: false, continuation });
    }
  } else if (purpose === "offer_of_power") {
    const inv = getInvestigator(state, String(data?.invId));
    if (optionId === "accept") {
      drawPlayerCard(state, inv, { source: "Offer of Power" });
      drawPlayerCard(state, inv, { source: "Offer of Power" });
      placeDoomOnAgenda(state, 2, true);
    } else {
      queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 2, directDamage: 0, directHorror: 0, sourceName: "Offer of Power", isEnemyAttack: false, continuation });
    }
  } else if (purpose === "gathering_agenda1_choice") {
    if (optionId === "discard") {
      for (const inv of getActiveInvestigators(state)) discardRandomFromHand(state, inv);
    } else {
      const lead = getInvestigator(state, state.leadInvestigatorId);
      queueDamageAssignment(state, { investigatorId: lead.id, damage: 0, horror: 2, directDamage: 0, directHorror: 0, sourceName: "A Lapse in Time", isEnemyAttack: false });
    }
  } else if (purpose === "gathering_act2_objective") {
    if (optionId === "advance") {
      const needed = Number(data?.needed ?? 6);
      spendGroupClues(state, needed, "01112");
      advanceAct(state, continuation);
    }
  } else if (purpose === "gathering_act3_choice") {
    state.pendingPrompt = buildResolutionPrompt(state, optionId === "R1" ? "R1" : "R2");
  } else if (purpose === "graveyard_fail") {
    const inv = getInvestigator(state, String(data?.invId));
    if (optionId === "horror") {
      queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 2, directDamage: 0, directHorror: 0, sourceName: "Graveyard", isEnemyAttack: false });
    } else {
      moveInvestigatorToLocation(state, inv, "01125");
    }
  } else if (purpose === "quiet_glade" || purpose === "first_aid") {
    const inv = getInvestigator(state, String(data?.invId || data?.targetId));
    if (optionId === "dmg") {
      inv.damage = Math.max(0, inv.damage - 1);
      addLog(state, "action", `${inv.name} heals 1 damage.`, inv.id);
    } else {
      inv.horror = Math.max(0, inv.horror - 1);
      addLog(state, "action", `${inv.name} heals 1 horror.`, inv.id);
    }
  } else if (purpose === "encyclopedia") {
    const target = getInvestigator(state, String(data?.targetId));
    target.lastingEffects.push({
      id: allocUid(state, "ef"),
      kind: "encyclopedia_boost",
      investigatorId: target.id,
      expires: "phase",
      skill: optionId as SkillType,
      value: 2,
      sourceName: "Encyclopedia",
    });
    addLog(state, "action", `Encyclopedia grants ${target.name} +2 ${optionId.toUpperCase()} until end of phase.`);
  } else if (purpose === "umordhoth_wrath_choice") {
    const inv = getInvestigator(state, String(data?.invId));
    const rem = Number(data?.remaining ?? 1);
    if (optionId === "discard" && inv.hand.length > 0) {
      discardRandomFromHand(state, inv);
      if (rem > 1) runUmordhothWrathLoop(state, inv.id, rem - 1);
    } else {
      queueDamageAssignment(state, {
        investigatorId: inv.id,
        damage: 1,
        horror: 1,
        directDamage: 0,
        directHorror: 0,
        sourceName: "Umôrdhoth's Wrath",
        isEnemyAttack: false,
        continuation: rem > 1 ? { type: "umordhoth_wrath_loop", invId: inv.id, remaining: rem - 1 } : undefined,
      });
    }
  }
}

function handleReactionChoice(
  state: GameState,
  purpose: string,
  inv: InvestigatorState,
  optionId: string,
  data: Record<string, unknown> | undefined,
  continuation?: Continuation
): void {
  if (purpose === "ward_of_protection") {
    // optionId format: ward_<invId>_<cardUid>
    const [, wardInvId, wardCardUid] = optionId.split("_");
    const wardInv = getInvestigator(state, wardInvId);
    const idx = wardInv.hand.findIndex((c) => c.uid === wardCardUid);
    if (idx !== -1) {
      wardInv.resources -= 1;
      const [wc] = wardInv.hand.splice(idx, 1);
      finishEventDiscard(wardInv, wc);
      const treach = data?.treacheryInst as CardInstance | undefined;
      if (treach) discardEncounterCard(state, treach);
      addLog(state, "action", `${wardInv.name} plays ${wc.card.name} to cancel ${treach?.card.name || "treachery"}!`, wardInv.id);
      queueDamageAssignment(state, {
        investigatorId: wardInv.id,
        damage: 0,
        horror: 1,
        directDamage: 0,
        directHorror: 0,
        sourceName: wc.card.name,
        isEnemyAttack: false,
        continuation,
      });
    }
  } else if (purpose === "dodge") {
    if (optionId.startsWith("dodge_")) {
      const [, dInvId, dCardUid] = optionId.split("_");
      const dInv = getInvestigator(state, dInvId);
      const idx = dInv.hand.findIndex((c) => c.uid === dCardUid);
      if (idx !== -1) {
        dInv.resources -= 1;
        const [dc] = dInv.hand.splice(idx, 1);
        finishEventDiscard(dInv, dc);
        const enemy = getEnemy(state, String(data?.enemyUid));
        if (enemy && data?.exhaustAfter) enemy.exhausted = true;
        addLog(state, "combat", `${dInv.name} plays Dodge to cancel ${enemy?.card.name || "enemy"}'s attack!`, dInv.id);
      }
    } else if (optionId.startsWith("aquinnah_")) {
      const [, aqUid, targetEnemyUid] = optionId.split("_");
      const aq = inv.assets.find((a) => a.uid === aqUid);
      const attacker = getEnemy(state, String(data?.enemyUid));
      if (aq && attacker) {
        aq.exhausted = true;
        aq.horror += 1;
        if (aq.horror >= (aq.card.sanity ?? 4)) discardAssetFromPlay(state, inv, aq.uid);
        addLog(state, "combat", `Aquinnah redirects ${attacker.card.enemy_damage} dmg to another enemy!`);
        dealDamageToEnemy(state, targetEnemyUid, attacker.card.enemy_damage ?? 0, inv.id);
        if (data?.exhaustAfter) attacker.exhausted = true;
        if ((attacker.card.enemy_horror ?? 0) > 0) {
          queueDamageAssignment(state, {
            investigatorId: inv.id,
            damage: 0,
            horror: attacker.card.enemy_horror ?? 0,
            directDamage: 0,
            directHorror: 0,
            sourceName: attacker.card.name,
            isEnemyAttack: true,
            continuation,
          });
        }
      }
    }
  } else if (purpose === "disc_of_itzamna") {
    const discUid = optionId;
    discardAssetFromPlay(state, inv, discUid);
    const cardInst = data?.cardInst as CardInstance | undefined;
    if (cardInst) {
      discardEncounterCard(state, cardInst);
      addLog(state, "action", `${inv.name} discards Disc of Itzamna to cancel and discard ${cardInst.card.name}!`, inv.id);
    }
  } else if (purpose === "evidence") {
    const idx = inv.hand.findIndex((c) => c.uid === optionId);
    if (idx !== -1 && inv.resources >= 1) {
      inv.resources -= 1;
      const [ev] = inv.hand.splice(idx, 1);
      finishEventDiscard(inv, ev);
      discoverClues(state, inv, inv.locationId, 1);
    }
  } else if (purpose === "agnes_ability") {
    inv.agnesUsedThisPhase = true;
    dealDamageToEnemy(state, optionId, 1, inv.id);
  }
}

function handleReactionSkip(
  state: GameState,
  purpose: string,
  inv: InvestigatorState,
  data: Record<string, unknown> | undefined,
  continuation?: Continuation
): void {
  if (purpose === "ward_of_protection") {
    const treach = data?.treacheryInst as CardInstance | undefined;
    if (treach) resolveTreacheryRevelation(state, inv, treach, continuation ?? { type: "none" });
  } else if (purpose === "dodge") {
    const enemy = getEnemy(state, String(data?.enemyUid));
    if (enemy) {
      executeEnemyAttack(state, enemy, inv, continuation ?? { type: "none" }, Boolean(data?.exhaustAfter));
    }
  } else if (purpose === "disc_of_itzamna") {
    const enemyCard = data?.enemyCard as CardInstance["card"] | undefined;
    if (enemyCard) spawnEnemyFromCard(state, enemyCard, inv, { continuation });
  }
}

function handleAssistAction(state: GameState, action: GameAction): boolean {
  switch (action.type) {
    case "ASSIST_ADJUST_RESOURCE": {
      const inv = getInvestigator(state, action.investigatorId);
      inv.resources = Math.max(0, inv.resources + action.delta);
      addLog(state, "assist", `[Assist] ${inv.name} resources ${action.delta >= 0 ? "+" : ""}${action.delta} → ${inv.resources}.`, inv.id);
      return true;
    }
    case "ASSIST_ADJUST_CLUE": {
      const inv = getInvestigator(state, action.investigatorId);
      inv.clues = Math.max(0, inv.clues + action.delta);
      addLog(state, "assist", `[Assist] ${inv.name} clues ${action.delta >= 0 ? "+" : ""}${action.delta} → ${inv.clues}.`, inv.id);
      return true;
    }
    case "ASSIST_ADJUST_DAMAGE": {
      const inv = getInvestigator(state, action.investigatorId);
      inv.damage = Math.max(0, inv.damage + action.delta);
      addLog(state, "assist", `[Assist] ${inv.name} damage ${action.delta >= 0 ? "+" : ""}${action.delta} → ${inv.damage}.`, inv.id);
      checkInvestigatorDefeat(state, inv);
      return true;
    }
    case "ASSIST_ADJUST_HORROR": {
      const inv = getInvestigator(state, action.investigatorId);
      inv.horror = Math.max(0, inv.horror + action.delta);
      addLog(state, "assist", `[Assist] ${inv.name} horror ${action.delta >= 0 ? "+" : ""}${action.delta} → ${inv.horror}.`, inv.id);
      checkInvestigatorDefeat(state, inv);
      return true;
    }
    case "ASSIST_ADJUST_DOOM": {
      state.scenario.agendaDoom = Math.max(0, state.scenario.agendaDoom + action.delta);
      addLog(state, "assist", `[Assist] Agenda doom ${action.delta >= 0 ? "+" : ""}${action.delta} → ${state.scenario.agendaDoom}.`);
      return true;
    }
    case "ASSIST_ADJUST_USES": {
      const inv = getInvestigator(state, action.investigatorId);
      const a = inv.assets.find((x) => x.uid === action.assetUid);
      if (a) {
        a.uses = Math.max(0, a.uses + action.delta);
        addLog(state, "assist", `[Assist] ${a.card.name} uses ${action.delta >= 0 ? "+" : ""}${action.delta} → ${a.uses}.`, inv.id);
      }
      return true;
    }
    case "ASSIST_ADJUST_ENEMY_DAMAGE": {
      const e = getEnemy(state, action.enemyUid);
      if (e) {
        e.damage = Math.max(0, e.damage + action.delta);
        addLog(state, "assist", `[Assist] ${e.card.name} damage ${action.delta >= 0 ? "+" : ""}${action.delta} → ${e.damage}.`);
        if (e.damage >= getEnemyMaxHealth(state, e)) defeatEnemy(state, e.uid);
      }
      return true;
    }
    case "ASSIST_DRAW_CARD": {
      const inv = getInvestigator(state, action.investigatorId);
      drawPlayerCard(state, inv, { source: "Assist" });
      return true;
    }
    case "ASSIST_DISCARD_CARD": {
      const inv = getInvestigator(state, action.investigatorId);
      const d = discardCardFromHand(inv, action.cardUid);
      if (d) addLog(state, "assist", `[Assist] ${inv.name} discarded ${d.card.name}.`, inv.id);
      return true;
    }
    case "ASSIST_ADD_ACTION": {
      const inv = getInvestigator(state, action.investigatorId);
      inv.actionsRemaining = Math.max(0, inv.actionsRemaining + action.delta);
      addLog(state, "assist", `[Assist] ${inv.name} actions ${action.delta >= 0 ? "+" : ""}${action.delta} → ${inv.actionsRemaining}.`, inv.id);
      return true;
    }
    default:
      return false;
  }
}

export const _unusedExports = {
  runMythosDrawNext,
  runEnemyAttacksQueue,
  finishEnemyPhase,
  runEndOfTurnTriggers,
  runEndOfRoundEffects,
  runDevourerAgenda2Loop,
  beginEnemyPhase,
};
