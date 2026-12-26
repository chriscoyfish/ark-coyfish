import { CardInstance, Continuation, EnemyInstance, GameState, InvestigatorState } from "./types";
import { addLog, allocUid, pickRandom, shuffle } from "./rng";
import {
  findPreyTarget,
  getActiveInvestigators,
  getCurrentAct,
  getCurrentAgenda,
  getEnemiesAtLocation,
  getEnemy,
  getEnemyMaxHealth,
  getInvestigator,
  getInvestigatorAtLocationWithFewestOrMost,
  getInvestigatorMaxHandSize,
  getLocation,
  getPlayerOrder,
  hasTrait,
  isAloof,
  isMassive,
  shortestPathDistance,
} from "./queries";
import {
  advanceAct,
  applyDamageOrHorrorImmediate,
  checkAgendaThreshold,
  checkInvestigatorDefeat,
  clearExpiredEffects,
  cloneState,
  defeatEnemy,
  discardEncounterCard,
  discardRandomFromHand,
  discoverClues,
  drawEncounterCard,
  drawPlayerCard,
  millPlayerDeck,
  moveEnemyOneStep,
  moveInvestigatorToLocation,
  onEnemyEngagedInvestigator,
  placeDoomOnAgenda,
  putLocationIntoPlay,
  queueDamageAssignment,
  recordPhaseTransition,
  spendGroupClues,
  spawnEnemyFromCard,
  startSkillTest,
} from "./helpers";
import { getBundledCard } from "@/data/cardRegistry";
import { buildResolutionPrompt } from "./campaign";
import {
  DwlHooks,
  handleDwlEndOfRound,
  handleDwlEndOfTurn,
  handleDwlEnemyPhase,
  isDwlScenario,
  resolveDwlAgendaAdvance,
  resolveDwlTreachery,
} from "./dwlScenarios";

function makeDwlHooks(): DwlHooks {
  return {
    discardEncounterCard,
    drawEncounterCard,
    spawnEnemyFromCard,
    queueDamageAssignment,
    startSkillTest: startSkillTest as DwlHooks["startSkillTest"],
    moveInvestigatorToLocation,
    placeDoomOnAgenda,
    putLocationIntoPlay,
    discardRandomFromHand,
    millPlayerDeck,
    presentEncounterDraw,
    moveEnemyOneStep,
    executeEnemyAttack,
    defeatEnemy,
    discoverClues,
    drawPlayerCard,
    buildResolutionPrompt,
  };
}

export function beginMythosPhase(state: GameState): void {
  state.phase = "mythos";
  state.scenario.mythosDrawnCards = [];
  clearExpiredEffects(state, "phase");

  // Rules: Skip Mythos phase during Round 1!
  if (state.round === 1) {
    addLog(state, "phase", "Round 1: Mythos Phase skipped — advancing directly to Investigation Phase.");
    beginInvestigationPhase(state);
    return;
  }

  recordPhaseTransition(state, "mythos", "Mythos Phase", "Place 1 doom on the agenda & draw encounter cards");
  addLog(state, "phase", `=== Round ${state.round}: MYTHOS PHASE ===`);
  // Step 1.1: Place 1 doom on current agenda & check threshold
  placeDoomOnAgenda(state, 1, false);
  if (checkAgendaThreshold(state)) {
    // Agenda advance prompt takes over; its continuation leads to mythos encounter draws
    if (state.pendingPrompt && state.pendingPrompt.type === "story") {
      // Queue mythos draw after agenda resolves
      state.promptQueue.push({
        type: "story",
        id: allocUid(state, "mtq"),
        title: "Proceed to Encounter Draws",
        body: ["Each active investigator now draws 1 card from the encounter deck in player order."],
        buttonLabel: "Draw Encounter Cards",
        kind: "effect",
        continuation: { type: "mythos_draw_next", invOrder: getPlayerOrder(state), index: 0 },
      });
    }
    return;
  }

  // Step 1.2: Each active investigator draws 1 encounter card in player order
  const order = getPlayerOrder(state);
  runMythosDrawNext(state, order, 0);
}

export function runMythosDrawNext(state: GameState, invOrder: string[], index: number): void {
  if (state.gameOver || state.phase === "resolution") return;
  while (index < invOrder.length && getInvestigator(state, invOrder[index]).eliminated) {
    index += 1;
  }
  if (index >= invOrder.length) {
    // End of Mythos phase Forced triggers: Wizard of the Order (01170) places 1 doom on itself
    for (const e of state.enemies) {
      if (e.card.canonicalCode === "01170" && !e.mindWipedThisPhase) {
        e.doom += 1;
        addLog(state, "mythos", `Wizard of the Order places 1 doom on itself (doom: ${e.doom}).`);
      }
    }
    beginInvestigationPhase(state);
    return;
  }

  const inv = getInvestigator(state, invOrder[index]);
  const cont: Continuation = { type: "mythos_draw_next", invOrder, index: index + 1 };
  const enc = drawEncounterCard(state);
  if (!enc) {
    runMythosDrawNext(state, invOrder, index + 1);
    return;
  }
  presentEncounterDraw(state, inv, enc, cont);
}

export function presentEncounterDraw(
  state: GameState,
  inv: InvestigatorState,
  enc: CardInstance,
  continuation: Continuation
): void {
  if (!state.scenario.mythosDrawnCards) state.scenario.mythosDrawnCards = [];
  state.scenario.mythosDrawnCards.push({
    round: state.round,
    investigatorId: inv.id,
    investigatorName: inv.name,
    card: enc.card,
  });
  addLog(state, "mythos", `${inv.name} draws encounter card: ${enc.card.name} (${enc.card.type_name}).`, inv.id);

  const traitsLine = enc.card.traits ? enc.card.traits : enc.card.type_name;
  const cleanText = (enc.card.text || "Resolve this encounter card.").replace(/<[^>]+>/g, "").trim();
  state.pendingPrompt = {
    type: "story",
    id: allocUid(state, "mdr"),
    title: enc.card.name,
    subtitle: `Encounter Card Drawn by ${inv.name} · ${enc.card.type_name}`,
    body: [traitsLine, cleanText || "Resolve this encounter card."],
    buttonLabel: "Resolve Encounter Card",
    kind: "mythos_draw",
    card: enc.card,
    continuation: {
      type: "resolve_encounter_draw",
      invId: inv.id,
      cardInst: enc,
      nextContinuation: continuation,
    },
  };
}

export function resolveEncounterDraw(
  state: GameState,
  inv: InvestigatorState,
  enc: CardInstance,
  continuation: Continuation
): void {
  if (enc.card.type_code === "enemy") {
    // Check Disc of Itzamna (01041): non-Elite spawns at your location -> discard Disc to discard enemy
    const isElite = hasTrait(enc.card.traits, "Elite");
    const hasDisc = inv.assets.find((a) => a.card.canonicalCode === "01041");
    if (hasDisc && !isElite) {
      state.pendingPrompt = {
        type: "reaction_window",
        id: allocUid(state, "rx"),
        title: "Disc of Itzamna — Reaction",
        body: `${enc.card.name} is about to spawn. Discard Disc of Itzamna to discard ${enc.card.name} instead?`,
        investigatorId: inv.id,
        options: [
          {
            id: hasDisc.uid,
            label: `Discard Disc of Itzamna to cancel ${enc.card.name}`,
            cardUid: hasDisc.uid,
            card: hasDisc.card,
          },
        ],
        purpose: "disc_of_itzamna",
        data: { enemyCard: enc.card, cardInst: enc },
        continuation,
      };
      return;
    }
    spawnEnemyFromCard(state, enc.card, inv, { continuation });
    return;
  }

  // Treachery! Check Ward of Protection (01065 / 02307) in hand
  const wardCard = inv.hand.find(
    (c) =>
      (c.card.canonicalCode === "01065" || c.card.canonicalCode === "02307") &&
      inv.resources >= (c.card.cost ?? 1) &&
      !inv.threatArea.some((t) => t.card.canonicalCode === "01165") // Dissonant Voices
  );
  // Also allow Ward of Protection (2) from co-located ally if not Peril
  const isPeril = (enc.card.text || "").toLowerCase().includes("peril");
  const allyWard = !isPeril
    ? state.investigators.find(
        (other) =>
          !other.eliminated &&
          other.id !== inv.id &&
          other.locationId === inv.locationId &&
          other.resources >= 1 &&
          !other.threatArea.some((t) => t.card.canonicalCode === "01165") &&
          other.hand.some((c) => c.card.canonicalCode === "02307")
      )
    : undefined;

  if (wardCard || allyWard) {
    const options = [];
    if (wardCard) {
      options.push({
        id: `ward_${inv.id}_${wardCard.uid}`,
        label: `${inv.name}: Play ${wardCard.card.name} (1 res, cancel & take 1 horror)`,
        cardUid: wardCard.uid,
        card: wardCard.card,
      });
    }
    if (allyWard) {
      const aw = allyWard.hand.find((c) => c.card.canonicalCode === "02307")!;
      options.push({
        id: `ward_${allyWard.id}_${aw.uid}`,
        label: `${allyWard.name}: Play Ward of Protection (2) (1 res, cancel & take 1 horror)`,
        cardUid: aw.uid,
        card: aw.card,
      });
    }
    state.pendingPrompt = {
      type: "reaction_window",
      id: allocUid(state, "rx"),
      title: `Treachery Drawn: ${enc.card.name}`,
      body: `Cancel ${enc.card.name}'s revelation effect?`,
      investigatorId: inv.id,
      options,
      purpose: "ward_of_protection",
      data: { treacheryInst: enc },
      continuation,
    };
    return;
  }

  resolveTreacheryRevelation(state, inv, enc, continuation);
}

export function resolveTreacheryRevelation(
  state: GameState,
  inv: InvestigatorState,
  enc: CardInstance,
  continuation: Continuation
): void {
  if (isDwlScenario(state.scenario.id)) {
    if (resolveDwlTreachery(state, inv, enc, continuation, makeDwlHooks())) {
      return;
    }
  }
  const code = enc.card.canonicalCode || enc.card.code;
  switch (code) {
    case "01135": {
      // Hunting Shadow (Peril): Spend 1 clue OR take 2 damage
      if (inv.clues > 0 && !state.enemies.some((e) => e.card.canonicalCode === "01121b" && e.engagedWith === inv.id)) {
        state.pendingPrompt = {
          type: "choose_option",
          id: allocUid(state, "opt"),
          investigatorId: inv.id,
          title: "Hunting Shadow (Peril)",
          body: "You must either spend 1 clue or take 2 damage.",
          card: enc.card,
          options: [
            { id: "spend_clue", label: "Spend 1 clue" },
            { id: "take_damage", label: "Take 2 damage" },
          ],
          purpose: "hunting_shadow",
          data: { invId: inv.id },
          continuation,
        };
      } else {
        addLog(state, "mythos", `Hunting Shadow: ${inv.name} takes 2 damage.`, inv.id);
        queueDamageAssignment(state, {
          investigatorId: inv.id,
          damage: 2,
          horror: 0,
          directDamage: 0,
          directHorror: 0,
          sourceName: "Hunting Shadow",
          isEnemyAttack: false,
          continuation,
        });
      }
      discardEncounterCard(state, enc);
      return;
    }
    case "01136": {
      // False Lead: If 0 clues => Surge! Else test Intellect (4), drop 1 clue per point failed by
      discardEncounterCard(state, enc);
      if (inv.clues === 0) {
        addLog(state, "mythos", `False Lead: ${inv.name} has 0 clues — SURGE!`, inv.id);
        const surgeCard = drawEncounterCard(state);
        if (surgeCard) {
          presentEncounterDraw(state, inv, surgeCard, continuation);
        }
        return;
      }
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "intellect",
        difficulty: 4,
        difficultyLabel: "False Lead (Intellect 4)",
        context: {
          kind: "treachery",
          sourceCardCode: code,
          sourceName: "False Lead",
          failPerPointKind: "clue_drop",
        },
        continuation,
      });
      return;
    }
    case "01158": {
      // Umôrdhoth's Wrath: Test Willpower (5). For each point failed by, discard 1 card OR take 1 dmg + 1 hor
      discardEncounterCard(state, enc);
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: 5,
        difficultyLabel: "Umôrdhoth's Wrath (Willpower 5)",
        context: {
          kind: "treachery",
          sourceCardCode: code,
          sourceName: "Umôrdhoth's Wrath",
          failPerPointKind: "umordhoth_wrath",
        },
        continuation,
      });
      return;
    }
    case "01162": {
      // Grasping Hands: Test Agility (3). Take 1 damage per point failed by
      discardEncounterCard(state, enc);
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "agility",
        difficulty: 3,
        difficultyLabel: "Grasping Hands (Agility 3)",
        context: {
          kind: "treachery",
          sourceCardCode: code,
          sourceName: "Grasping Hands",
          failPerPointKind: "damage",
        },
        continuation,
      });
      return;
    }
    case "01163": {
      // Rotting Remains: Test Willpower (3). Take 1 horror per point failed by
      discardEncounterCard(state, enc);
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: 3,
        difficultyLabel: "Rotting Remains (Willpower 3)",
        context: {
          kind: "treachery",
          sourceCardCode: code,
          sourceName: "Rotting Remains",
          failPerPointKind: "horror",
        },
        continuation,
      });
      return;
    }
    case "01164": // Frozen in Fear
    case "01165": // Dissonant Voices
    case "01182": {
      // Dreams of R'lyeh: Put into threat area
      inv.threatArea.push({
        uid: enc.uid,
        card: enc.card,
        investigatorId: inv.id,
        clues: 0,
        resources: 0,
        horror: 0,
        damage: 0,
        doom: 0,
        usedThisRound: 0,
      });
      addLog(state, "mythos", `${enc.card.name} enters ${inv.name}'s threat area.`, inv.id);
      if (code === "01182") checkInvestigatorDefeat(state, inv);
      return;
    }
    case "01166": {
      // Ancient Evils: Place 1 doom on current agenda (can advance!)
      discardEncounterCard(state, enc);
      placeDoomOnAgenda(state, 1, true);
      if (state.pendingPrompt && state.pendingPrompt.type === "story" && continuation.type !== "none") {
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
      return;
    }
    case "01167": {
      // Crypt Chill: Test Willpower (4). Fail -> discard 1 asset (if cannot, take 2 dmg)
      discardEncounterCard(state, enc);
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: 4,
        difficultyLabel: "Crypt Chill (Willpower 4)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Crypt Chill" },
        continuation,
      });
      return;
    }
    case "01168": {
      // Obscuring Fog: Attach to your location (Limit 1 per location). +2 shroud.
      const loc = getLocation(state, inv.locationId);
      if (loc && !loc.attachments.some((a) => a.card.canonicalCode === "01168")) {
        loc.attachments.push(enc);
        addLog(state, "mythos", `Obscuring Fog attaches to ${loc.card.name} (+2 shroud).`);
      } else {
        discardEncounterCard(state, enc);
        addLog(state, "mythos", `Obscuring Fog discarded (limit 1 per location).`);
      }
      return;
    }
    case "01171": {
      // Mysterious Chanting: Place 2 doom on nearest Cultist. If none, search encounter deck/discard for Cultist & draw it
      discardEncounterCard(state, enc);
      const cultists = state.enemies.filter((e) => hasTrait(e.card.traits, "Cultist"));
      if (cultists.length > 0) {
        cultists.sort((a, b) => {
          const da = shortestPathDistance(state, inv.locationId, a.locationId).distance;
          const db = shortestPathDistance(state, inv.locationId, b.locationId).distance;
          return da - db;
        });
        cultists[0].doom += 2;
        addLog(state, "mythos", `Mysterious Chanting places 2 doom on ${cultists[0].card.name} (doom: ${cultists[0].doom}).`);
      } else {
        // Search encounter deck and discard for a Cultist enemy
        const fromDeckIdx = state.scenario.encounterDeck.findIndex(
          (c) => c.card.type_code === "enemy" && hasTrait(c.card.traits, "Cultist")
        );
        if (fromDeckIdx !== -1) {
          const [found] = state.scenario.encounterDeck.splice(fromDeckIdx, 1);
          state.scenario.encounterDeck = shuffle(state, state.scenario.encounterDeck);
          addLog(state, "mythos", `Mysterious Chanting finds ${found.card.name} in encounter deck!`);
          spawnEnemyFromCard(state, found.card, inv, { continuation });
        } else {
          const fromDiscIdx = state.scenario.encounterDiscard.findIndex(
            (c) => c.card.type_code === "enemy" && hasTrait(c.card.traits, "Cultist")
          );
          if (fromDiscIdx !== -1) {
            const [found] = state.scenario.encounterDiscard.splice(fromDiscIdx, 1);
            state.scenario.encounterDeck = shuffle(state, state.scenario.encounterDeck);
            addLog(state, "mythos", `Mysterious Chanting finds ${found.card.name} in discard pile!`);
            spawnEnemyFromCard(state, found.card, inv, { continuation });
          } else {
            addLog(state, "mythos", "Mysterious Chanting: no Cultist enemies found.");
          }
        }
      }
      return;
    }
    case "01173": {
      // On Wings of Darkness: Test Agility (4). Fail -> 1 dmg + 1 hor, disengage non-Nightgaunts, move to Central location
      discardEncounterCard(state, enc);
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "agility",
        difficulty: 4,
        difficultyLabel: "On Wings of Darkness (Agility 4)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "On Wings of Darkness" },
        continuation,
      });
      return;
    }
    case "01174": {
      // Locked Door: Attach to location with most clues without Locked Door
      const eligible = state.locations.filter(
        (l) => !l.attachments.some((a) => a.card.canonicalCode === "01174")
      );
      if (eligible.length > 0) {
        eligible.sort((a, b) => b.clues - a.clues);
        const target = eligible[0];
        target.attachments.push(enc);
        addLog(state, "mythos", `Locked Door attaches to ${target.card.name} (cannot be investigated).`);
      } else {
        discardEncounterCard(state, enc);
      }
      return;
    }
    case "01176": {
      // The Yellow Sign: Test Willpower (4). Fail -> 2 horror + search deck for Madness weakness
      discardEncounterCard(state, enc);
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: 4,
        difficultyLabel: "The Yellow Sign (Willpower 4)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "The Yellow Sign" },
        continuation,
      });
      return;
    }
    case "01178": {
      // Offer of Power (Peril): Draw 2 cards & place 2 doom on agenda OR take 2 horror
      discardEncounterCard(state, enc);
      state.pendingPrompt = {
        type: "choose_option",
        id: allocUid(state, "opt"),
        investigatorId: inv.id,
        title: "Offer of Power (Peril)",
        body: "Choose one:",
        card: enc.card,
        options: [
          { id: "accept", label: "Draw 2 cards and place 2 doom on the current agenda (can advance!)" },
          { id: "refuse", label: "Take 2 horror" },
        ],
        purpose: "offer_of_power",
        data: { invId: inv.id },
        continuation,
      };
      return;
    }
    default: {
      discardEncounterCard(state, enc);
      addLog(state, "mythos", `Resolved ${enc.card.name}.`);
    }
  }
}

export function beginInvestigationPhase(state: GameState): void {
  state.phase = "investigation";
  clearExpiredEffects(state, "phase");
  recordPhaseTransition(state, "investigation", "Investigation Phase", "Investigators take turns (3 actions each)");
  for (const inv of state.investigators) {
    if (inv.eliminated) continue;
    let baseActions = 3;
    if (inv.assets.some((a) => a.card.canonicalCode === "01048" || a.card.canonicalCode === "01054")) {
      baseActions += 1; // Leo De Luca
    }
    inv.actionsRemaining = baseActions;
    inv.bonusTomeActions = inv.card.canonicalCode === "01002" ? 1 : 0; // Daisy Walker
    inv.hasActedThisRound = false;
    inv.turnStarted = false;
    inv.turnEnded = false;
  }
  addLog(state, "phase", `=== Round ${state.round}: INVESTIGATION PHASE ===`);

  const remaining = getActiveInvestigators(state);
  if (remaining.length === 0) return;
  if (remaining.length === 1) {
    startInvestigatorTurn(state, remaining[0].id);
  } else {
    state.pendingPrompt = {
      type: "choose_investigator_order",
      reason: "investigation_turn",
    };
  }
}

export function startInvestigatorTurn(state: GameState, invId: string): void {
  const inv = getInvestigator(state, invId);
  state.activeInvestigatorId = invId;
  inv.turnStarted = true;
  inv.turnEnded = false;
  // Lone Wolf (02188): When your turn begins, if no other invs at location -> gain 1 resource
  if (inv.assets.some((a) => a.card.canonicalCode === "02188")) {
    const alone = !state.investigators.some((o) => !o.eliminated && o.id !== inv.id && o.locationId === inv.locationId);
    if (alone) {
      inv.resources += 1;
      addLog(state, "action", `Lone Wolf: ${inv.name} gains 1 resource (${inv.resources}).`, inv.id);
    }
  }
  // Aleksey Saburov (12072): When your turn begins, heal 1 damage or 1 horror from Aleksey
  for (const a of inv.assets) {
    if (a.card.canonicalCode === "12072") {
      if (a.damage > 0) {
        a.damage -= 1;
        addLog(state, "action", `Aleksey Saburov heals 1 damage from himself.`, inv.id);
      } else if (a.horror > 0) {
        a.horror -= 1;
        addLog(state, "action", `Aleksey Saburov heals 1 horror from himself.`, inv.id);
      }
    }
  }
  addLog(state, "action", `--- ${inv.name}'s turn (${inv.actionsRemaining} actions${inv.bonusTomeActions ? " + 1 Tome action" : ""}) ---`, inv.id);
}

export function endInvestigatorTurn(state: GameState, invId: string): void {
  const inv = getInvestigator(state, invId);
  inv.hasActedThisRound = true;
  inv.turnEnded = true;
  clearExpiredEffects(state, "turn", invId);
  runEndOfTurnTriggers(state, invId, 0);
}

export function runEndOfTurnTriggers(state: GameState, invId: string, step: number): void {
  const inv = getInvestigator(state, invId);
  if (inv.eliminated) {
    advanceToNextInvestigatorOrEnemyPhase(state);
    return;
  }

  // Step 0: Frozen in Fear (01164): Test Willpower (3). Success -> discard
  if (step === 0) {
    const fif = inv.threatArea.find((t) => t.card.canonicalCode === "01164");
    if (fif) {
      addLog(state, "mythos", `Frozen in Fear (End of Turn): ${inv.name} tests Willpower (3).`, inv.id);
      startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: 3,
        difficultyLabel: "Frozen in Fear (Willpower 3)",
        context: { kind: "treachery", treacheryUid: fif.uid, sourceCardCode: "01164", sourceName: "Frozen in Fear" },
        continuation: { type: "end_of_turn_next", invId, step: 1 },
      });
      return;
    }
    step = 1;
  }

  // Step 1: Dark Memory (01013) in hand at end of turn -> reveal & take 2 horror
  if (step === 1) {
    const hasDarkMemory = inv.hand.some((c) => c.card.canonicalCode === "01013");
    if (hasDarkMemory) {
      addLog(state, "mythos", `Dark Memory is in ${inv.name}'s hand at end of turn — takes 2 horror!`, inv.id);
      queueDamageAssignment(state, {
        investigatorId: inv.id,
        damage: 0,
        horror: 2,
        directDamage: 0,
        directHorror: 0,
        sourceName: "Dark Memory",
        isEnemyAttack: false,
        continuation: { type: "end_of_turn_next", invId, step: 2 },
      });
      if (state.pendingPrompt) return;
    }
    step = 2;
  }

  // Step 2: Umôrdhoth (01157): Forced - At the end of each investigator's turn, ready Umôrdhoth
  if (step === 2) {
    for (const e of state.enemies) {
      if (e.card.canonicalCode === "01157" && e.exhausted) {
        e.exhausted = false;
        addLog(state, "mythos", "Umôrdhoth readies at the end of turn!");
      }
    }
    handleDwlEndOfTurn(state, inv, makeDwlHooks());
    if (state.pendingPrompt) return;
  }

  advanceToNextInvestigatorOrEnemyPhase(state);
}

function advanceToNextInvestigatorOrEnemyPhase(state: GameState): void {
  if (state.gameOver || state.phase === "resolution") return;
  const unacted = getActiveInvestigators(state).filter((i) => !i.hasActedThisRound);
  if (unacted.length === 0) {
    beginEnemyPhase(state);
  } else if (unacted.length === 1) {
    startInvestigatorTurn(state, unacted[0].id);
  } else {
    state.pendingPrompt = {
      type: "choose_investigator_order",
      reason: "investigation_turn",
    };
  }
}

export function beginEnemyPhase(state: GameState): void {
  state.phase = "enemy";
  clearExpiredEffects(state, "phase");
  recordPhaseTransition(state, "enemy", "Enemy Phase", "Hunters move & engaged enemies attack");
  addLog(state, "phase", `=== Round ${state.round}: ENEMY PHASE ===`);
  handleDwlEnemyPhase(state, makeDwlHooks());

  // Step 3.1: Hunter enemies move 1 step toward nearest investigator (Prey tie-break)
  for (const e of state.enemies) {
    if (e.exhausted || e.engagedWith || e.mindWipedThisPhase) continue;
    const isHunter = (e.card.text || "").toLowerCase().includes("hunter");
    if (!isHunter) continue;
    // Check if already at an investigator's location (Massive hunters don't move if sharing location)
    const invHere = getActiveInvestigators(state).some((i) => i.locationId === e.locationId);
    if (invHere) continue;
    const target = getInvestigatorAtLocationWithFewestOrMost(state, e);
    if (target) {
      const moved = moveEnemyOneStep(state, e, target.locationId);
      if (moved && !isMassive(e) && !isAloof(e)) {
        const invsNow = getActiveInvestigators(state).filter((i) => i.locationId === e.locationId);
        if (invsNow.length > 0) {
          const prey = findPreyTarget(state, e, invsNow);
          if (prey) {
            e.engagedWith = prey.id;
            addLog(state, "mythos", `${e.card.name} engages ${prey.name}!`);
            if (e.card.canonicalCode === "01181") {
              applyDamageOrHorrorImmediate(state, prey, 0, 1, "Young Deep One engage");
            }
          }
        }
      }
    }
  }

  // Step 3.2: Remaining unengaged ready non-Aloof non-Massive enemies at an investigator's location engage
  for (const e of state.enemies) {
    if (e.exhausted || e.engagedWith || isMassive(e) || isAloof(e)) continue;
    const invsHere = getActiveInvestigators(state).filter((i) => i.locationId === e.locationId);
    if (invsHere.length > 0) {
      const prey = findPreyTarget(state, e, invsHere);
      if (prey) {
        e.engagedWith = prey.id;
        addLog(state, "mythos", `${e.card.name} engages ${prey.name}!`);
        if (e.card.canonicalCode === "01181") {
          applyDamageOrHorrorImmediate(state, prey, 0, 1, "Young Deep One engage");
        }
      }
    }
  }

  // Step 3.3: Enemy Attacks (engaged enemies + Massive enemies at investigator's location) in player order
  const queue: Array<{ enemyUid: string; invId: string }> = [];
  for (const invId of getPlayerOrder(state)) {
    const inv = getInvestigator(state, invId);
    if (inv.eliminated) continue;
    for (const e of state.enemies) {
      if (e.exhausted) continue;
      if (isMassive(e)) {
        if (e.locationId === inv.locationId) {
          queue.push({ enemyUid: e.uid, invId });
        }
      } else if (e.engagedWith === invId) {
        queue.push({ enemyUid: e.uid, invId });
      }
    }
  }

  runEnemyAttacksQueue(state, queue);
}

export function runEnemyAttacksQueue(
  state: GameState,
  queue: Array<{ enemyUid: string; invId: string }>
): void {
  if (state.gameOver || state.phase === "resolution") return;
  while (queue.length > 0) {
    const item = queue.shift()!;
    const enemy = getEnemy(state, item.enemyUid);
    const inv = getInvestigator(state, item.invId);
    if (!enemy || enemy.exhausted || inv.eliminated) continue;

    // On the Lam (01010): non-Elite enemies cannot attack
    const hasOnTheLam = inv.lastingEffects.some((ef) => ef.kind === "on_the_lam");
    if (hasOnTheLam && !hasTrait(enemy.card.traits, "Elite")) {
      addLog(state, "combat", `On the Lam prevents ${enemy.card.name} from attacking ${inv.name}.`, inv.id);
      continue;
    }

    const cont: Continuation = { type: "enemy_attacks_next", queue };
    // Check Dodge (01023) / Aquinnah (01082) reaction opportunities!
    const dodgeInvs = getActiveInvestigators(state).filter(
      (o) =>
        o.locationId === inv.locationId &&
        o.resources >= 1 &&
        !o.threatArea.some((t) => t.card.canonicalCode === "01165") &&
        o.hand.some((c) => c.card.canonicalCode === "01023")
    );
    const aquinnah = inv.assets.find((a) => a.card.canonicalCode === "01082" && !a.exhausted);
    const otherEnemies = getEnemiesAtLocation(state, inv.locationId).filter((oe) => oe.uid !== enemy.uid);
    const canAquinnah = Boolean(aquinnah && otherEnemies.length > 0 && (enemy.card.enemy_damage ?? 0) > 0);

    if (dodgeInvs.length > 0 || canAquinnah) {
      const options = [];
      for (const di of dodgeInvs) {
        const dc = di.hand.find((c) => c.card.canonicalCode === "01023")!;
        options.push({
          id: `dodge_${di.id}_${dc.uid}`,
          label: `${di.name}: Play Dodge (1 res, cancel attack)`,
          cardUid: dc.uid,
          card: dc.card,
        });
      }
      if (canAquinnah && aquinnah) {
        for (const oe of otherEnemies) {
          options.push({
            id: `aquinnah_${aquinnah.uid}_${oe.uid}`,
            label: `Aquinnah: Redirect ${enemy.card.enemy_damage} dmg to ${oe.card.name} (exhaust + 1 horror to Aquinnah)`,
            cardUid: aquinnah.uid,
            card: aquinnah.card,
          });
        }
      }
      state.pendingPrompt = {
        type: "reaction_window",
        id: allocUid(state, "rx"),
        title: `${enemy.card.name} Attacks ${inv.name}!`,
        body: `Incoming: ${enemy.card.enemy_damage ?? 0} damage, ${enemy.card.enemy_horror ?? 0} horror. Trigger a reaction?`,
        investigatorId: inv.id,
        options,
        purpose: "dodge",
        data: { enemyUid: enemy.uid, invId: inv.id, exhaustAfter: !isMassive(enemy) || !queue.some((q) => q.enemyUid === enemy.uid) },
        continuation: cont,
      };
      return;
    }

    executeEnemyAttack(state, enemy, inv, cont, !isMassive(enemy) || !queue.some((q) => q.enemyUid === enemy.uid));
    if (state.pendingPrompt) return;
  }

  finishEnemyPhase(state);
}

export function executeEnemyAttack(
  state: GameState,
  enemy: EnemyInstance,
  inv: InvestigatorState,
  continuation: Continuation,
  exhaustAfter = true
): void {
  const code = enemy.card.canonicalCode || enemy.card.code;
  let dmg = enemy.card.enemy_damage ?? 0;
  let hor = enemy.card.enemy_horror ?? 0;

  // "Wolf-Man" Drew (01137): When attacks, heal 1 damage from him
  if (code === "01137" && enemy.damage > 0 && !enemy.mindWipedThisPhase) {
    enemy.damage = Math.max(0, enemy.damage - 1);
    addLog(state, "combat", `"Wolf-Man" Drew heals 1 damage (${enemy.damage}/${getEnemyMaxHealth(state, enemy)}).`);
  }

  // Yithian Observer (01177): When attacks, discard 1 random card from hand; if cannot, +1 dmg +1 hor
  if (code === "01177" && !enemy.mindWipedThisPhase) {
    if (inv.hand.length > 0) {
      discardRandomFromHand(state, inv);
    } else {
      dmg += 1;
      hor += 1;
      addLog(state, "combat", `Yithian Observer: ${inv.name} has no cards to discard — +1 damage, +1 horror!`);
    }
  }

  // Silver Twilight Acolyte (01102): Forced - After attacks, place 1 doom on current agenda
  if (code === "01102" && !enemy.mindWipedThisPhase) {
    placeDoomOnAgenda(state, 1, false);
  }

  if (exhaustAfter) enemy.exhausted = true;
  if (!enemy.attackedInvIdsThisRound) enemy.attackedInvIdsThisRound = [];
  if (!enemy.attackedInvIdsThisRound.includes(inv.id)) enemy.attackedInvIdsThisRound.push(inv.id);
  addLog(state, "combat", `${enemy.card.name} attacks ${inv.name} for ${dmg} dmg / ${hor} hor.`, inv.id);

  // Flesh Ward (60106): cancel 1 dmg or 1 horror from enemy attack
  const fw = inv.assets.find((a) => a.card.canonicalCode === "60106" && !a.exhausted && a.uses > 0);
  if (fw && (dmg > 0 || hor > 0)) {
    fw.exhausted = true;
    fw.uses -= 1;
    if (dmg > 0) dmg -= 1;
    else if (hor > 0) hor -= 1;
    addLog(state, "combat", `Flesh Ward cancels 1 damage/horror from ${enemy.card.name} (${fw.uses} charges left).`, inv.id);
  }

  if (dmg > 0 || hor > 0) {
    queueDamageAssignment(state, {
      investigatorId: inv.id,
      damage: dmg,
      horror: hor,
      directDamage: 0,
      directHorror: 0,
      sourceName: enemy.card.name,
      sourceEnemyUid: enemy.uid,
      sourceEnemyName: enemy.card.name,
      isEnemyAttack: true,
      continuation,
    });
  }

  // Daniela Reyes (12001): After an enemy attacks an investigator at your location, Fight that enemy (once/round)
  const daniela = state.investigators.find(
    (o) => !o.eliminated && o.card.canonicalCode === "12001" && !o.danielaUsedThisRound && o.locationId === inv.locationId
  );
  if (daniela && getEnemy(state, enemy.uid)) {
    daniela.danielaUsedThisRound = true;
    addLog(state, "combat", `Daniela Reyes counter-attacks ${enemy.card.name} (reaction)!`, daniela.id);
    const wrench = daniela.assets.find((a) => a.card.canonicalCode === "12002");
    if (wrench) {
      const prevPrompt = state.pendingPrompt;
      state.pendingPrompt = null;
      startSkillTest(state, {
        investigatorId: daniela.id,
        skill: "combat",
        difficulty: enemy.card.enemy_fight ?? 0,
        difficultyLabel: `Daniela Counter-Attack (Wrench vs ${enemy.card.name})`,
        bonusSkillValue: 2,
        context: {
          kind: "fight",
          enemyUid: enemy.uid,
          cardUid: wrench.uid,
          sourceCardCode: "12002",
          sourceName: "Daniela's Wrench",
          baseDamage: 2,
        },
      });
      if (prevPrompt && state.pendingPrompt) {
        state.promptQueue.push(state.pendingPrompt);
        state.pendingPrompt = prevPrompt;
      }
    }
  }
}

export function finishEnemyPhase(state: GameState): void {
  if (state.gameOver || state.phase === "resolution") return;
  // Agenda 3a "They're Getting Out!" (01107): Each unengaged Ghoul moves 1 location toward Parlor
  if (
    state.scenario.id === "torch" &&
    getCurrentAgenda(state)?.canonicalCode === "01107"
  ) {
    for (const e of state.enemies) {
      if (!e.engagedWith && hasTrait(e.card.traits, "Ghoul") && e.locationId !== "01115") {
        moveEnemyOneStep(state, e, "01115");
      }
    }
  }
  beginUpkeepPhase(state);
}

export function beginUpkeepPhase(state: GameState): void {
  state.phase = "upkeep";
  clearExpiredEffects(state, "phase");
  recordPhaseTransition(state, "upkeep", "Upkeep Phase", "Ready cards, draw 1 card & gain 1 resource");
  addLog(state, "phase", `=== Round ${state.round}: UPKEEP PHASE ===`);

  // Step 4.1: Ready all exhausted cards (unless Wracked by Nightmares 02015!)
  for (const inv of getActiveInvestigators(state)) {
    if (!inv.threatArea.some((t) => t.card.canonicalCode === "02015")) {
      for (const a of inv.assets) a.exhausted = false;
    }
  }
  for (const e of state.enemies) {
    e.exhausted = false;
  }
  // Immediately re-engage ready unengaged non-Aloof non-Massive enemies at investigators' locations
  for (const e of state.enemies) {
    if (e.engagedWith || isMassive(e) || isAloof(e, state)) continue;
    const invsHere = getActiveInvestigators(state).filter((i) => i.locationId === e.locationId);
    if (invsHere.length > 0) {
      const prey = findPreyTarget(state, e, invsHere);
      if (prey) {
        e.engagedWith = prey.id;
        onEnemyEngagedInvestigator(state, prey, e);
      }
    }
  }

  // Step 4.2: Each active investigator draws 1 card and gains 1 resource (+1 for Jenny Barnes; VIP Area/Edge block)
  const order = getPlayerOrder(state);
  for (const invId of order) {
    const inv = getInvestigator(state, invId);
    if (inv.eliminated) continue;
    const inVipArea = inv.locationId === "02076";
    const inEdge = inv.locationId === "02321";
    const hasDarkHorse = inv.assets.some((a) => a.card.canonicalCode === "02234");
    if (!inVipArea && !hasDarkHorse) {
      inv.resources += inv.card.canonicalCode === "02003" ? 2 : 1; // Jenny Barnes collects +1 extra resource!
    }
    if (!inVipArea && !inEdge) {
      drawPlayerCard(state, inv, { source: "Upkeep" });
    }
    if (state.pendingPrompt) {
      // Weakness modal opened — queue upkeep discard check afterwards
      state.promptQueue.push({
        type: "story",
        id: allocUid(state, "upk"),
        title: "Continue Upkeep",
        body: ["Check hand size limits and end-of-round effects."],
        buttonLabel: "Continue",
        kind: "effect",
        continuation: { type: "after_upkeep_discard", invOrder: order, index: 0 },
      });
      return;
    }
  }

  checkUpkeepHandSize(state, order, 0);
}

export function checkUpkeepHandSize(state: GameState, invOrder: string[], index: number): void {
  if (state.gameOver || state.phase === "resolution") return;
  while (index < invOrder.length) {
    const inv = getInvestigator(state, invOrder[index]);
    const maxHand = getInvestigatorMaxHandSize(state, inv);
    if (!inv.eliminated && inv.hand.length > maxHand) {
      const excess = inv.hand.length - maxHand;
      state.pendingPrompt = {
        type: "choose_cards",
        id: allocUid(state, "disc"),
        investigatorId: inv.id,
        title: `Upkeep Hand Size Limit (${inv.name})`,
        body: `Your hand has ${inv.hand.length} cards (max ${maxHand}). Choose ${excess} card(s) to discard.`,
        cards: inv.hand.map((c) => ({ uid: c.uid, card: c.card })),
        minSelect: excess,
        maxSelect: excess,
        purpose: "upkeep_discard",
        continuation: { type: "after_upkeep_discard", invOrder, index: index + 1 },
      };
      return;
    }
    index += 1;
  }

  runEndOfRoundEffects(state, 0);
}

export function runEndOfRoundEffects(state: GameState, step: number): void {
  if (state.gameOver || state.phase === "resolution") return;

  // Step 0: Gathering Act 2 "The Barrier" (01109) — Objective: when round ends, invs in Hallway may spend 3*i clues to advance
  if (step === 0) {
    if (state.scenario.id === "torch" && getCurrentAct(state)?.canonicalCode === "01109") {
      const inHallway = getActiveInvestigators(state).filter((i) => i.locationId === "01112");
      const cluesInHallway = inHallway.reduce((s, i) => s + i.clues, 0);
      const needed = 3 * state.investigators.length;
      if (cluesInHallway >= needed) {
        state.pendingPrompt = {
          type: "choose_option",
          id: allocUid(state, "opt"),
          investigatorId: state.leadInvestigatorId,
          title: "Act 2 — The Barrier (End of Round Objective)",
          body: `Investigators in the Hallway have ${cluesInHallway}/${needed} clues. Spend ${needed} clues to break the barrier and advance Act 2?`,
          options: [
            { id: "advance", label: `Spend ${needed} clues & Advance Act 2!` },
            { id: "wait", label: "Do not advance yet" },
          ],
          purpose: "gathering_act2_objective",
          data: { needed },
          continuation: { type: "end_of_round_next", step: 1 },
        };
        return;
      }
    }
    step = 1;
  }

  // Step 1: Gathering Agenda 3a "They're Getting Out!" — Place 1 doom per Ghoul in Hallway or Parlor
  if (step === 1) {
    if (state.scenario.id === "torch" && getCurrentAgenda(state)?.canonicalCode === "01107") {
      const ghouls = state.enemies.filter(
        (e) =>
          hasTrait(e.card.traits, "Ghoul") &&
          (e.locationId === "01112" || e.locationId === "01115")
      ).length;
      if (ghouls > 0) {
        placeDoomOnAgenda(state, ghouls, true);
        if (state.pendingPrompt) {
          if (state.pendingPrompt.type === "story" && !state.gameOver) {
            state.promptQueue.push({
              type: "story",
              id: allocUid(state, "cont"),
              title: "Continue Phase",
              body: ["Proceed to the next step."],
              buttonLabel: "Continue",
              kind: "effect",
              continuation: { type: "end_of_round_next", step: 2 },
            });
          }
          return;
        }
      }
    }
    step = 2;
  }

  // Step 2: Dissonant Voices (01165) discard, Ritual Site (01156) clue refill, Relentless Dark Young (01179) heal 2
  for (const inv of state.investigators) {
    const dvIdx = inv.threatArea.findIndex((t) => t.card.canonicalCode === "01165");
    if (dvIdx !== -1) {
      const [dv] = inv.threatArea.splice(dvIdx, 1);
      state.scenario.encounterDiscard.push({
        uid: dv.uid,
        card: dv.card,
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
      addLog(state, "mythos", `Dissonant Voices discarded from ${inv.name}'s threat area.`);
    }
  }

  const ritualSite = getLocation(state, "01156");
  if (ritualSite) {
    const targetClues = 2 * state.investigators.length;
    if (ritualSite.clues < targetClues) {
      ritualSite.clues = targetClues;
      addLog(state, "mythos", `Ritual Site replenishes clues to ${targetClues}.`);
    }
  }

  for (const e of state.enemies) {
    if (e.card.canonicalCode === "01179" && e.damage > 0 && !e.mindWipedThisPhase) {
      e.damage = Math.max(0, e.damage - 2);
      addLog(state, "mythos", `Relentless Dark Young heals 2 damage (${e.damage}/${getEnemyMaxHealth(state, e)}).`);
    }
  }

  clearExpiredEffects(state, "round");
  handleDwlEndOfRound(state, makeDwlHooks());
  state.round += 1;
  beginMythosPhase(state);
}

export function resumeContinuation(state: GameState, cont?: Continuation): void {
  if (state.gameOver || state.phase === "resolution") return;
  if (state.pendingPrompt) return;

  // Drain any queued prompt first
  if (state.promptQueue.length > 0 && (!cont || cont.type === "none")) {
    state.pendingPrompt = state.promptQueue.shift()!;
    return;
  }

  if (!cont || cont.type === "none") {
    if (state.promptQueue.length > 0) {
      state.pendingPrompt = state.promptQueue.shift()!;
    }
    return;
  }

  switch (cont.type) {
    case "mythos_draw_next":
      runMythosDrawNext(state, cont.invOrder, cont.index);
      break;
    case "resolve_encounter_draw": {
      const targetInv = getInvestigator(state, cont.invId);
      resolveEncounterDraw(state, targetInv, cont.cardInst, cont.nextContinuation);
      if (!state.pendingPrompt && !state.gameOver && state.phase === "mythos") {
        resumeContinuation(state, cont.nextContinuation);
      }
      break;
    }
    case "enemy_attacks_next":
      runEnemyAttacksQueue(state, cont.queue);
      break;
    case "enemy_phase_end":
      finishEnemyPhase(state);
      break;
    case "end_of_turn_next":
      runEndOfTurnTriggers(state, cont.invId, cont.step);
      break;
    case "end_of_round_next":
      runEndOfRoundEffects(state, cont.step);
      break;
    case "after_upkeep_discard":
      checkUpkeepHandSize(state, cont.invOrder, cont.index);
      break;
    case "agenda_advance_resolve":
      resolveAgendaAdvanceEffect(state, cont.scenarioId, cont.stage);
      break;
    case "umordhoth_wrath_loop":
      runUmordhothWrathLoop(state, cont.invId, cont.remaining);
      break;
    case "agenda_2_devourer_loop":
      runDevourerAgenda2Loop(state, cont.invOrder, cont.index);
      break;
    default:
      break;
  }

  // Always drain queued prompts if the continuation left no active prompt!
  if (!state.pendingPrompt && state.promptQueue.length > 0 && !state.gameOver) {
    state.pendingPrompt = state.promptQueue.shift()!;
  }
}

export function resolveAgendaAdvanceEffect(state: GameState, scenarioId: string, stage: number): void {
  const lead = getInvestigator(state, state.leadInvestigatorId);

  if (isDwlScenario(scenarioId as GameState["scenario"]["id"])) {
    resolveDwlAgendaAdvance(state, scenarioId as GameState["scenario"]["id"], stage, makeDwlHooks());
    return;
  }

  if (scenarioId === "torch") {
    if (stage === 1) {
      // What's Going On?! -> Lead chooses: each discards 1 random card OR lead takes 2 horror
      state.pendingPrompt = {
        type: "choose_option",
        id: allocUid(state, "opt"),
        investigatorId: lead.id,
        title: "Agenda 1b — A Lapse in Time",
        body: "The lead investigator must choose:",
        options: [
          { id: "discard", label: "Each investigator discards 1 card at random from hand" },
          { id: "horror", label: `${lead.name} takes 2 horror` },
        ],
        purpose: "gathering_agenda1_choice",
      };
      return;
    }
    if (stage === 2) {
      // Rise of the Ghouls -> Shuffle discard into deck, discard until Ghoul discarded, lead draws it
      state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...state.scenario.encounterDiscard]);
      state.scenario.encounterDiscard = [];
      let found: CardInstance | null = null;
      while (state.scenario.encounterDeck.length > 0) {
        const top = state.scenario.encounterDeck.shift()!;
        if (top.card.type_code === "enemy" && hasTrait(top.card.traits, "Ghoul")) {
          found = top;
          break;
        }
        state.scenario.encounterDiscard.push(top);
      }
      if (found) {
        addLog(state, "mythos", `Rise of the Ghouls: ${found.card.name} emerges and is drawn by ${lead.name}!`);
        spawnEnemyFromCard(state, found.card, lead);
      } else {
        addLog(state, "mythos", "Rise of the Ghouls: No Ghoul found in encounter deck.");
      }
      return;
    }
    if (stage === 3) {
      // They're Getting Out! -> If Act 1 or 2 -> R3; if Act 3 -> non-resigned defeated + 1 physical trauma
      const actStage = getCurrentAct(state)?.stage ?? 1;
      if (actStage < 3) {
        state.pendingPrompt = buildResolutionInline(state, "R3");
      } else {
        for (const inv of getActiveInvestigators(state)) {
          inv.physicalTrauma += 1;
          inv.eliminated = true;
          inv.eliminatedReason = "defeated_damage";
        }
        state.pendingPrompt = buildResolutionInline(state, "no_resolution");
      }
      return;
    }
  }

  if (scenarioId === "arkham") {
    if (stage === 1) {
      // Predator or Prey? -> Spawn The Masked Hunter (01121b) engaged with Prey (Most clues)
      const maskedHunter = getBundledCard("01121b");
      spawnEnemyFromCard(state, maskedHunter, lead);
      addLog(state, "mythos", "The Masked Hunter steps out of the shadows!");
      return;
    }
    if (stage === 2) {
      // Time Is Running Short -> R2!
      state.pendingPrompt = buildResolutionInline(state, "R2");
      return;
    }
  }

  if (scenarioId === "tentacles") {
    if (stage === 1) {
      // The Arkham Woods -> Shuffle discard into deck, discard until Monster discarded, spawn at Main Path + 1 doom
      state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...state.scenario.encounterDiscard]);
      state.scenario.encounterDiscard = [];
      let found: CardInstance | null = null;
      while (state.scenario.encounterDeck.length > 0) {
        const top = state.scenario.encounterDeck.shift()!;
        if (top.card.type_code === "enemy" && hasTrait(top.card.traits, "Monster")) {
          found = top;
          break;
        }
        state.scenario.encounterDiscard.push(top);
      }
      if (found) {
        const e = spawnEnemyFromCard(state, found.card, lead, { overrideLocationId: "01149" });
        if (e) {
          e.doom += 1;
          addLog(state, "mythos", `${e.card.name} arrives at Main Path with 1 doom!`);
        }
      }
      return;
    }
    if (stage === 2) {
      // The Ritual Begins -> Each investigator tests Willpower (6). Fail -> random basic Madness weakness added to hand
      runDevourerAgenda2Loop(state, getPlayerOrder(state), 0);
      return;
    }
    if (stage === 3) {
      // Vengeance Awaits -> Put Ritual Site into play (discard enemies there if Act 2/3), spawn Umôrdhoth there!
      const actStage = getCurrentAct(state)?.stage ?? 1;
      const rs = getLocation(state, "01156");
      if (!rs) {
        const setIdx = state.scenario.setAsideLocations.findIndex((l) => l.id === "01156");
        if (setIdx !== -1) {
          const [loc] = state.scenario.setAsideLocations.splice(setIdx, 1);
          state.locations.push(loc);
        }
      }
      if (actStage >= 2) {
        state.enemies = state.enemies.filter((e) => e.locationId !== "01156");
      }
      const umIdx = state.scenario.setAsideEnemies.findIndex((e) => e.card.canonicalCode === "01157");
      const umCard = umIdx !== -1 ? state.scenario.setAsideEnemies.splice(umIdx, 1)[0].card : getBundledCard("01157");
      spawnEnemyFromCard(state, umCard, lead, { overrideLocationId: "01156" });
      addLog(state, "mythos", "UMÔRDHOTH, THE DEVOURER BELOW, MANIFESTS AT THE RITUAL SITE!");
    }
  }
}

function buildResolutionInline(state: GameState, resolutionId: string) {
  return buildResolutionPrompt(state, resolutionId);
}

export function runUmordhothWrathLoop(state: GameState, invId: string, remaining: number): void {
  const inv = getInvestigator(state, invId);
  if (remaining <= 0 || inv.eliminated) return;
  if (inv.hand.length === 0) {
    addLog(state, "mythos", `Umôrdhoth's Wrath: ${inv.name} has no cards — takes 1 damage & 1 horror.`);
    queueDamageAssignment(state, {
      investigatorId: inv.id,
      damage: 1,
      horror: 1,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Umôrdhoth's Wrath",
      isEnemyAttack: false,
      continuation: { type: "umordhoth_wrath_loop", invId, remaining: remaining - 1 },
    });
    return;
  }
  state.pendingPrompt = {
    type: "choose_option",
    id: allocUid(state, "opt"),
    investigatorId: inv.id,
    title: `Umôrdhoth's Wrath (${remaining} remaining)`,
    body: "Choose one for this point of failure:",
    options: [
      { id: "discard", label: "Choose and discard 1 card from your hand" },
      { id: "damage", label: "Take 1 damage and 1 horror" },
    ],
    purpose: "umordhoth_wrath_choice",
    data: { invId, remaining },
  };
}

export function runDevourerAgenda2Loop(state: GameState, invOrder: string[], index: number): void {
  while (index < invOrder.length && getInvestigator(state, invOrder[index]).eliminated) index += 1;
  if (index >= invOrder.length) return;
  const inv = getInvestigator(state, invOrder[index]);
  startSkillTest(state, {
    investigatorId: inv.id,
    skill: "willpower",
    difficulty: 6,
    difficultyLabel: "The Will of Umôrdhoth (Willpower 6)",
    context: { kind: "agenda_willpower", sourceName: "The Will of Umôrdhoth" },
    continuation: { type: "agenda_2_devourer_loop", invOrder, index: index + 1 },
  });
}

export function checkEnemySpawnAndContinue(state: GameState, inv: InvestigatorState, continuation: Continuation): void {
  if (!state.pendingPrompt) {
    resumeContinuation(state, continuation);
  }
}

export function recoverStuckSavedState(state: GameState): GameState {
  const cloned = cloneState(state);
  if (!cloned.campaignId) {
    cloned.campaignId = isDwlScenario(cloned.scenario.id) ? "dwl" : "notz";
  }

  // Migrate legacy revealed Parlor (01115) saves where Lita (01117) remained in setAsideCards
  if (cloned.scenario.id === "torch") {
    const parlor = getLocation(cloned, "01115");
    if (
      parlor &&
      parlor.revealed &&
      !parlor.attachments.some((a) => a.card.canonicalCode === "01117") &&
      !cloned.investigators.some((i) => i.assets.some((a) => a.card.canonicalCode === "01117"))
    ) {
      const scIdx = cloned.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "01117");
      if (scIdx !== -1) {
        const [lita] = cloned.scenario.setAsideCards.splice(scIdx, 1);
        lita.attachedTo = "01115";
        parlor.attachments.push(lita);
      }
    }
  }

  if (cloned.gameOver || cloned.phase === "resolution" || cloned.pendingPrompt) {
    return cloned;
  }

  if (cloned.promptQueue.length > 0) {
    cloned.pendingPrompt = cloned.promptQueue.shift()!;
    return cloned;
  }

  if (cloned.phase === "upkeep") {
    addLog(cloned, "system", "Recovered end-of-round transition — starting next round.");
    runEndOfRoundEffects(cloned, 1);
  } else if (cloned.phase === "enemy") {
    addLog(cloned, "system", "Recovered enemy phase transition.");
    finishEnemyPhase(cloned);
  } else if (cloned.phase === "mythos") {
    addLog(cloned, "system", "Recovered mythos phase transition.");
    beginInvestigationPhase(cloned);
  } else if (cloned.phase === "setup") {
    beginMythosPhase(cloned);
  } else if (cloned.phase === "investigation") {
    const active = cloned.investigators.find((i) => i.id === cloned.activeInvestigatorId);
    if (!active || active.eliminated || active.turnEnded) {
      advanceToNextInvestigatorOrEnemyPhase(cloned);
    }
  }

  return cloned;
}

export function getUnusedUnusedExportsNote() {
  return { getEnemy, pickRandom, spendGroupClues, advanceAct };
}
