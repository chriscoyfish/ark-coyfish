import {
  CardInstance,
  Continuation,
  EnemyInstance,
  GameState,
  InvestigatorState,
  LocationInstance,
  PendingPrompt,
  PhaseId,
  SkillTestActionContext,
  SkillTestState,
  SkillType,
} from "./types";
import { addLog, allocUid, pickRandom, shuffle } from "./rng";
import {
  canMoveInto,
  findPreyTarget,
  getActClueThreshold,
  getActiveInvestigators,
  getAgendaDoomThreshold,
  getCurrentAct,
  getCurrentAgenda,
  getEffectiveSkill,
  getEnemiesAtLocation,
  getEnemy,
  getEnemyMaxHealth,
  getInvestigator,
  getInvestigatorMaxHealth,
  getInvestigatorMaxSanity,
  getLocation,
  getLocationShroud,
  getSlotConflicts,
  getTotalDoomInPlay,
  hasTrait,
  isAloof,
  isElite,
  isInvestigatorTextBlank,
  isMassive,
  shortestPathDistance,
} from "./queries";
import { drawTokenFromBag, evaluateChaosToken, formatToken, isSymbolToken } from "./chaosBag";
import { buildResolutionPrompt } from "./campaign";
import { parseCardFeatures } from "./genericCardParser";
import { ALL_BUNDLED_CARDS_BY_CODE, getBundledCard } from "@/data/cardRegistry";
import { advanceDwlAct, canAdvanceDwlAct, handleDwlLocationEnter, isDwlScenario } from "./dwlScenarios";

export function cloneState(state: GameState): GameState {
  return structuredClone(state);
}

export function recordPhaseTransition(
  state: GameState,
  phase: PhaseId,
  title: string,
  subtitle: string
): void {
  if (!state.phaseEvents) state.phaseEvents = [];
  if (!state.nextPhaseEventId) state.nextPhaseEventId = 1;
  state.phaseEvents.push({
    id: state.nextPhaseEventId++,
    round: state.round,
    phase,
    title,
    subtitle,
  });
}

export function millPlayerDeck(
  state: GameState,
  inv: InvestigatorState,
  count: number
): CardInstance[] {
  const milled: CardInstance[] = [];
  for (let i = 0; i < count; i++) {
    if (inv.deck.length === 0) break;
    const c = inv.deck.shift()!;
    inv.discard.push(c);
    milled.push(c);
  }
  if (milled.length > 0) {
    addLog(state, "mythos", `${inv.name} discards top ${milled.length} card(s) of deck (${milled.map((c) => c.card.name).join(", ")}).`, inv.id);
  }
  checkBeyondTheVeil(state, inv);
  return milled;
}

export function checkBeyondTheVeil(state: GameState, inv: InvestigatorState): void {
  if (inv.deck.length > 0 || inv.eliminated) return;
  const btvIdx = inv.threatArea.findIndex((t) => t.card.canonicalCode === "02084");
  if (btvIdx !== -1) {
    const [btv] = inv.threatArea.splice(btvIdx, 1);
    discardEncounterCard(state, {
      uid: btv.uid,
      card: btv.card,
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
    addLog(state, "mythos", `BEYOND THE VEIL triggers! ${inv.name}'s deck is empty — takes 10 damage!`, inv.id);
    queueDamageAssignment(state, {
      investigatorId: inv.id,
      damage: 10,
      horror: 0,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Beyond the Veil",
      isEnemyAttack: false,
    });
  }
}

export function exileCard(state: GameState, inv: InvestigatorState, cardCode: string, cardName: string): void {
  if (!inv.exiledCardCodes) inv.exiledCardCodes = [];
  inv.exiledCardCodes.push(cardCode);
  const idx = inv.deckCardCodes.indexOf(cardCode);
  if (idx !== -1) inv.deckCardCodes.splice(idx, 1);
  addLog(state, "action", `${inv.name} EXILES ${cardName} (removed from deck for the campaign)!`, inv.id);
}

export function drawPlayerCard(
  state: GameState,
  inv: InvestigatorState,
  opts?: { skipRevelation?: boolean; source?: string }
): CardInstance | null {
  if (inv.eliminated) return null;
  if (inv.deck.length === 0) {
    if (inv.threatArea.some((t) => t.card.canonicalCode === "02084")) {
      checkBeyondTheVeil(state, inv);
      if (inv.eliminated) return null;
    }
    if (inv.discard.length === 0) {
      addLog(state, "system", `${inv.name}'s deck and discard are empty.`, inv.id);
      return null;
    }
    inv.deck = shuffle(state, inv.discard);
    inv.discard = [];
    addLog(state, "mythos", `${inv.name}'s deck ran out! Shuffled discard pile into deck and takes 1 horror.`, inv.id);
    applyDamageOrHorrorImmediate(state, inv, 0, 1, "Empty deck reshuffle");
    if (inv.eliminated) return null;
  }
  const drawn = inv.deck.shift()!;
  addLog(state, "action", `${inv.name} draws ${drawn.card.name}${opts?.source ? ` (${opts.source})` : ""}.`, inv.id);
  checkBeyondTheVeil(state, inv);

  // Weaknesses trigger Revelation immediately (unless Dark Memory which stays in hand!)
  const isWeakness =
    drawn.card.subtype_code === "weakness" || drawn.card.subtype_code === "basicweakness";
  if (isWeakness && !opts?.skipRevelation && drawn.card.canonicalCode !== "01013") {
    resolvePlayerWeakness(state, inv, drawn);
    return drawn;
  }
  inv.hand.push(drawn);
  return drawn;
}

export function resolvePlayerWeakness(
  state: GameState,
  inv: InvestigatorState,
  cardInst: CardInstance
): void {
  const code = cardInst.card.canonicalCode || cardInst.card.code;
  addLog(state, "mythos", `${inv.name} reveals weakness: ${cardInst.card.name}!`, inv.id);

  switch (code) {
    case "01007": {
      // Cover Up: put in threat area with 3 clues
      inv.threatArea.push({
        uid: cardInst.uid,
        card: cardInst.card,
        investigatorId: inv.id,
        clues: 3,
        resources: 0,
        horror: 0,
        damage: 0,
        doom: 0,
        ownerId: inv.id,
        usedThisRound: 0,
      });
      return;
    }
    case "01009": {
      // The Necronomicon: put in threat area with 3 horror
      inv.threatArea.push({
        uid: cardInst.uid,
        card: cardInst.card,
        investigatorId: inv.id,
        clues: 0,
        resources: 0,
        horror: 3,
        damage: 0,
        doom: 0,
        ownerId: inv.id,
        usedThisRound: 0,
      });
      return;
    }
    case "01011": {
      // Hospital Debts: put in threat area
      inv.threatArea.push({
        uid: cardInst.uid,
        card: cardInst.card,
        investigatorId: inv.id,
        clues: 0,
        resources: 0,
        horror: 0,
        damage: 0,
        doom: 0,
        ownerId: inv.id,
        usedThisRound: 0,
      });
      return;
    }
    case "01015": {
      // Abandoned and Alone: 2 direct horror + remove all cards in discard pile from game
      const removedCount = inv.discard.length;
      inv.removedFromGame.push(...inv.discard);
      inv.discard = [];
      inv.discard.push(cardInst);
      addLog(state, "mythos", `Abandoned and Alone: removed ${removedCount} card(s) from discard and deals 2 direct horror!`, inv.id);
      queueDamageAssignment(state, {
        investigatorId: inv.id,
        damage: 0,
        horror: 0,
        directDamage: 0,
        directHorror: 2,
        sourceName: "Abandoned and Alone",
        isEnemyAttack: false,
      });
      return;
    }
    case "01096": {
      // Amnesia: Choose and discard all but 1 card from hand
      inv.discard.push(cardInst);
      if (inv.hand.length > 1) {
        const keepCount = 1;
        state.pendingPrompt = {
          type: "choose_cards",
          id: allocUid(state, "pr"),
          investigatorId: inv.id,
          title: "Amnesia",
          body: `Choose ${inv.hand.length - keepCount} card(s) from your hand to discard (keep 1).`,
          cards: inv.hand.map((c) => ({ uid: c.uid, card: c.card })),
          minSelect: inv.hand.length - keepCount,
          maxSelect: inv.hand.length - keepCount,
          purpose: "discard_hand",
        };
      } else {
        addLog(state, "mythos", `Amnesia: ${inv.name} has ${inv.hand.length} card(s) in hand — nothing discarded.`, inv.id);
      }
      return;
    }
    case "01097": {
      // Paranoia: Discard all your resources
      addLog(state, "mythos", `Paranoia: ${inv.name} loses all ${inv.resources} resource(s).`, inv.id);
      inv.resources = 0;
      inv.discard.push(cardInst);
      return;
    }
    case "01098": // Haunted
    case "01099": // Psychosis
    case "01100": // Hypochondria
      inv.threatArea.push({
        uid: cardInst.uid,
        card: cardInst.card,
        investigatorId: inv.id,
        clues: 0,
        resources: 0,
        horror: 0,
        damage: 0,
        doom: 0,
        ownerId: inv.id,
        usedThisRound: 0,
      });
      return;
    case "01101": // Mob Enforcer
    case "01102": // Silver Twilight Acolyte
    case "01103": {
      // Stubborn Detective: spawn engaged with bearer
      const enemy: EnemyInstance = {
        uid: allocUid(state, "en"),
        card: cardInst.card,
        locationId: inv.locationId,
        engagedWith: inv.id,
        damage: 0,
        doom: 0,
        exhausted: false,
        isWeakness: true,
        ownerId: inv.id,
        enteredPlayRound: state.round,
      };
      state.enemies.push(enemy);
      addLog(state, "mythos", `${cardInst.card.name} spawns engaged with ${inv.name}!`, inv.id);
      return;
    }
    case "12003": { // In Harm's Way (Daniela Reyes weakness)
      inv.threatArea.push({
        uid: cardInst.uid,
        card: cardInst.card,
        investigatorId: inv.id,
        clues: 0,
        resources: 0,
        horror: 0,
        damage: 0,
        doom: 0,
        ownerId: inv.id,
        usedThisRound: 0,
      });
      return;
    }
    case "02007": { // Smite the Wicked (Zoey)
      let found: CardInstance | null = null;
      while (state.scenario.encounterDeck.length > 0) {
        const top = state.scenario.encounterDeck.shift()!;
        if (top.card.type_code === "enemy") {
          found = top;
          break;
        }
        discardEncounterCard(state, top);
      }
      if (found) {
        const farLoc = [...state.locations].sort(
          (a, b) =>
            shortestPathDistance(state, inv.locationId, b.id).distance -
            shortestPathDistance(state, inv.locationId, a.id).distance
        )[0];
        const e = spawnEnemyFromCard(state, found.card, inv, { overrideLocationId: farLoc?.id ?? inv.locationId });
        if (e) {
          if (!e.attachments) e.attachments = [];
          e.attachments.push(cardInst);
          addLog(state, "mythos", `Smite the Wicked attaches to ${e.card.name} at ${farLoc?.card.name || "far location"}!`, inv.id);
        }
      } else {
        inv.discard.push(cardInst);
      }
      return;
    }
    case "02009": // Rex's Curse
    case "02038": // Internal Injury
    case "02039": { // Chronophobia
      inv.threatArea.push({
        uid: cardInst.uid,
        card: cardInst.card,
        investigatorId: inv.id,
        clues: 0,
        resources: 0,
        horror: 0,
        damage: 0,
        doom: 0,
        ownerId: inv.id,
        usedThisRound: 0,
      });
      return;
    }
    case "02011": { // Searching for Izzie (Jenny)
      const farLoc = [...state.locations].sort(
        (a, b) =>
          shortestPathDistance(state, inv.locationId, b.id).distance -
          shortestPathDistance(state, inv.locationId, a.id).distance
      )[0];
      if (farLoc) {
        farLoc.attachments.push(cardInst);
        addLog(state, "mythos", `Searching for Izzie attaches to ${farLoc.card.name}!`, inv.id);
      } else {
        inv.discard.push(cardInst);
      }
      return;
    }
    case "02013": { // Final Rhapsody (Jim Culver)
      let hits = 0;
      const drawn: string[] = [];
      for (let i = 0; i < 5; i++) {
        const tok = drawTokenFromBag(state);
        drawn.push(formatToken(tok));
        if (tok === "skull" || tok === "auto_fail") hits += 1;
      }
      inv.discard.push(cardInst);
      addLog(state, "mythos", `Final Rhapsody reveals [${drawn.join(", ")}] — ${hits} hit(s)!`, inv.id);
      if (hits > 0) {
        queueDamageAssignment(state, {
          investigatorId: inv.id,
          damage: hits,
          horror: hits,
          directDamage: 0,
          directHorror: 0,
          sourceName: "Final Rhapsody",
          isEnemyAttack: false,
        });
      }
      return;
    }
    case "02015": { // Wracked by Nightmares ("Ashcan" Pete)
      for (const a of inv.assets) a.exhausted = true;
      inv.threatArea.push({
        uid: cardInst.uid,
        card: cardInst.card,
        investigatorId: inv.id,
        clues: 0,
        resources: 0,
        horror: 0,
        damage: 0,
        doom: 0,
        ownerId: inv.id,
        usedThisRound: 0,
      });
      addLog(state, "mythos", `Wracked by Nightmares exhausts all of ${inv.name}'s assets!`, inv.id);
      return;
    }
    default: {
      // Tier 2 Generic weakness handler
      const f = parseCardFeatures(cardInst.card);
      if (cardInst.card.type_code === "enemy") {
        state.enemies.push({
          uid: allocUid(state, "en"),
          card: cardInst.card,
          locationId: inv.locationId,
          engagedWith: inv.id,
          damage: 0,
          doom: 0,
          exhausted: false,
          isWeakness: true,
          ownerId: inv.id,
          enteredPlayRound: state.round,
        });
        addLog(state, "mythos", `Weakness enemy ${cardInst.card.name} spawns engaged with ${inv.name}.`, inv.id);
      } else if (f.weaknessAddThreat) {
        inv.threatArea.push({
          uid: cardInst.uid,
          card: cardInst.card,
          investigatorId: inv.id,
          clues: 0,
          resources: 0,
          horror: 0,
          damage: 0,
          doom: 0,
          ownerId: inv.id,
          usedThisRound: 0,
        });
      } else {
        if (f.weaknessLoseResources) inv.resources = 0;
        if (f.weaknessDamage || f.weaknessHorror) {
          queueDamageAssignment(state, {
            investigatorId: inv.id,
            damage: f.weaknessDamage ?? 0,
            horror: f.weaknessHorror ?? 0,
            directDamage: 0,
            directHorror: 0,
            sourceName: cardInst.card.name,
            isEnemyAttack: false,
          });
        }
        inv.discard.push(cardInst);
      }
    }
  }
}

export function discardCardFromHand(inv: InvestigatorState, cardUid: string): CardInstance | null {
  const idx = inv.hand.findIndex((c) => c.uid === cardUid);
  if (idx === -1) return null;
  const [card] = inv.hand.splice(idx, 1);
  inv.discard.push(card);
  return card;
}

export function discardAssetFromPlay(state: GameState, inv: InvestigatorState, assetUid: string): CardInstance | null {
  const idx = inv.assets.findIndex((a) => a.uid === assetUid);
  if (idx === -1) return null;
  const [asset] = inv.assets.splice(idx, 1);
  // Lita Chantler goes to scenario discard/set-aside if not owned by player
  if (asset.ownerId !== "scenario") {
    const owner = state.investigators.find((i) => i.id === asset.ownerId) || inv;
    owner.discard.push({ ...asset, damage: 0, horror: 0, doom: 0, exhausted: false });
  }
  addLog(state, "action", `${inv.name} discards asset ${asset.card.name}.`, inv.id);
  return asset;
}

export function discardRandomFromHand(state: GameState, inv: InvestigatorState): CardInstance | null {
  if (inv.hand.length === 0) return null;
  const idx = Math.floor(((state.rngState = (Math.imul(state.rngState ^ (state.rngState >>> 15), state.rngState | 1) + 0x6d2b79f5) >>> 0) / 4294967296) * inv.hand.length);
  const [card] = inv.hand.splice(Math.min(idx, inv.hand.length - 1), 1);
  inv.discard.push(card);
  addLog(state, "mythos", `${inv.name} randomly discards ${card.card.name}.`, inv.id);
  return card;
}

export function placeDoomOnAgenda(state: GameState, amount: number, canAdvance = true): void {
  state.scenario.agendaDoom += amount;
  if (amount > 0) {
    addLog(state, "mythos", `Placed ${amount} doom on agenda (Total doom in play: ${getTotalDoomInPlay(state)}/${getAgendaDoomThreshold(state)}).`);
  }
  if (canAdvance) {
    checkAgendaThreshold(state);
  }
}

export function checkAgendaThreshold(state: GameState): boolean {
  const total = getTotalDoomInPlay(state);
  const threshold = getAgendaDoomThreshold(state);
  if (total >= threshold) {
    addLog(state, "mythos", `Doom threshold reached (${total}/${threshold})! Advancing the Agenda!`);
    advanceAgenda(state);
    return true;
  }
  return false;
}

export function clearAllDoomInPlay(state: GameState): void {
  state.scenario.agendaDoom = 0;
  for (const e of state.enemies) e.doom = 0;
  for (const inv of state.investigators) {
    for (const a of inv.assets) a.doom = 0;
    for (const t of inv.threatArea) t.doom = 0;
  }
  for (const loc of state.locations) loc.doom = 0;
}

export function advanceAgenda(state: GameState): void {
  const agenda = getCurrentAgenda(state);
  if (!agenda) return;
  const stage = agenda.stage ?? 1;
  clearAllDoomInPlay(state);

  const backTitle = agenda.back_name || `${agenda.name} (Back)`;
  const backBody = (agenda.back_text || "").replace(/<[^>]+>/g, "").trim();

  // Advance index immediately unless ending scenario
  const scenarioId = state.scenario.id;
  if (state.scenario.agendaIndex + 1 < state.scenario.agendaDeck.length) {
    state.scenario.agendaIndex += 1;
  }

  state.pendingPrompt = {
    type: "story",
    id: allocUid(state, "ag"),
    title: `Agenda ${stage} Advances: ${backTitle}`,
    body: backBody ? [backBody] : ["The agenda advances."],
    buttonLabel: "Resolve Agenda Effect",
    kind: "agenda",
    card: agenda,
    continuation: { type: "agenda_advance_resolve", scenarioId, stage },
  };
}

export function drawEncounterCard(state: GameState): CardInstance | null {
  if (state.scenario.encounterDeck.length === 0) {
    if (state.scenario.encounterDiscard.length === 0) return null;
    state.scenario.encounterDeck = shuffle(state, state.scenario.encounterDiscard);
    state.scenario.encounterDiscard = [];
    addLog(state, "mythos", "Encounter deck empty — shuffled encounter discard pile into deck.");
  }
  return state.scenario.encounterDeck.shift()!;
}

export function discardEncounterCard(state: GameState, card: CardInstance): void {
  state.scenario.encounterDiscard.push({ ...card, exhausted: false, doom: 0, damage: 0, horror: 0 });
}

export function putLocationIntoPlay(state: GameState, code: string, revealed = false): LocationInstance | null {
  const existing = getLocation(state, code);
  if (existing) {
    if (revealed && !existing.revealed) existing.revealed = true;
    return existing;
  }
  const idx = state.scenario.setAsideLocations.findIndex((l) => l.id === code);
  if (idx === -1) return null;
  const [loc] = state.scenario.setAsideLocations.splice(idx, 1);
  loc.revealed = revealed;
  state.locations.push(loc);
  return loc;
}

function promptChooseSpawnLocation(
  state: GameState,
  card: CardInstance["card"],
  inv: InvestigatorState,
  candidates: LocationInstance[],
  spawnRuleLabel: string,
  opts?: { isCultistDeck?: boolean; continuation?: Continuation }
): void {
  const isTentacles = state.scenario.id === "tentacles";
  state.pendingPrompt = {
    type: "choose_option",
    id: allocUid(state, "spwn"),
    investigatorId: inv.id,
    title: `Spawn Location — ${card.name}`,
    body: `${card.name} (${spawnRuleLabel}). Choose which location to spawn it at:`,
    card,
    purpose: "choose_spawn_location",
    data: { card, invId: inv.id, isCultistDeck: Boolean(opts?.isCultistDeck) },
    continuation: opts?.continuation,
    options: candidates.map((loc) => {
      const displayName = loc.revealed
        ? loc.card.name
        : isTentacles
        ? "Arkham Woods (Unrevealed)"
        : `${loc.card.name} (Unrevealed)`;
      const dist = shortestPathDistance(state, inv.locationId, loc.id).distance;
      const distText = Number.isFinite(dist) ? (dist === 0 ? "Your location" : `${dist} step${dist === 1 ? "" : "s"} away`) : "Unreachable";
      const statsText = loc.revealed
        ? `Shroud ${getLocationShroud(loc)} · ${loc.clues} clue${loc.clues === 1 ? "" : "s"}`
        : "Unrevealed";
      const doomText = loc.doom > 0 ? ` · ${loc.doom} doom` : "";
      return {
        id: loc.id,
        label: displayName,
        description: `${statsText}${doomText} · ${distText}`,
      };
    }),
  };
}

export function spawnEnemyFromCard(
  state: GameState,
  card: CardInstance["card"],
  inv: InvestigatorState,
  opts?: { overrideLocationId?: string; isCultistDeck?: boolean; continuation?: Continuation }
): EnemyInstance | null {
  const code = card.canonicalCode || card.code;

  // Determine spawn location
  let spawnLocId: string | null = opts?.overrideLocationId ?? inv.locationId;
  let engagedWith: string | null = null;

  // Your House (01124): Forced - When Ghoul Priest spawns, spawn it here instead!
  if (code === "01116" && getLocation(state, "01124")) {
    spawnLocId = "01124";
  } else if (!opts?.overrideLocationId) {
    if (code === "01118") spawnLocId = getLocation(state, "01113") ? "01113" : null; // Flesh-Eater -> Attic
    else if (code === "01119") spawnLocId = getLocation(state, "01114") ? "01114" : null; // Icy Ghoul -> Cellar
    else if (code === "01137") spawnLocId = state.locations.find((l) => l.id === "01130" || l.id === "01131")?.id ?? null; // Wolf-Man Drew -> Downtown
    else if (code === "01138") spawnLocId = getLocation(state, "01133") ? "01133" : null; // Herman -> Graveyard
    else if (code === "01139") spawnLocId = getLocation(state, "01129") ? "01129" : null; // Peter -> Miskatonic
    else if (code === "01140") spawnLocId = getLocation(state, "01134") ? "01134" : null; // Victoria -> Northside
    else if (code === "01141") spawnLocId = getLocation(state, "01128") ? "01128" : null; // Ruth -> St. Mary's
    else if (code === "02294") spawnLocId = getLocation(state, "02282") ? "02282" : null; // Devotee of the Key -> Base of the Hill
    else if (code === "02330") spawnLocId = getLocation(state, "02320") ? "02320" : null; // Yithian Starseeker -> Another Dimension
    else if (code === "02183") {
      // Emergent Monstrosity: location to your right (gridCol + 1), else your location
      const curLoc = getLocation(state, inv.locationId);
      const rightLoc = curLoc
        ? state.locations.find((l) => l.gridRow === curLoc.gridRow && l.gridCol === curLoc.gridCol + 1)
        : undefined;
      spawnLocId = rightLoc?.id ?? inv.locationId;
    } else if (code === "01169" || code === "01170" || code === "02224") {
      // Acolyte / Wizard of the Order / Servant of Many Mouths: Any empty location (no investigators AND no enemies)
      const emptyLocs = state.locations.filter(
        (l) =>
          !state.investigators.some((i) => !i.eliminated && i.locationId === l.id) &&
          !state.enemies.some((e) => e.locationId === l.id) &&
          canMoveInto(state, l)
      );
      if (emptyLocs.length === 0) {
        spawnLocId = null;
      } else if (emptyLocs.length === 1) {
        spawnLocId = emptyLocs[0].id;
      } else {
        promptChooseSpawnLocation(state, card, inv, emptyLocs, "Spawn — Any empty location", opts);
        return null;
      }
    } else if (code === "02086") {
      // Thrall: Location with the most clues
      const maxClues = Math.max(0, ...state.locations.map((l) => l.clues));
      const candidates = state.locations.filter((l) => l.clues === maxClues);
      if (candidates.length === 0) {
        spawnLocId = null;
      } else if (candidates.length === 1) {
        spawnLocId = candidates[0].id;
      } else {
        promptChooseSpawnLocation(state, card, inv, candidates, "Spawn — Location with the most clues", opts);
        return null;
      }
    } else if (code === "02095") {
      // Lupine Thrall: Farthest location from you
      const withDist = state.locations.map((l) => ({
        loc: l,
        dist: shortestPathDistance(state, inv.locationId, l.id).distance,
      }));
      const reachable = withDist.filter((x) => Number.isFinite(x.dist));
      const pool = reachable.length > 0 ? reachable : withDist;
      const maxDist = Math.max(...pool.map((x) => (Number.isFinite(x.dist) ? x.dist : 0)));
      const candidates = pool
        .filter((x) => (Number.isFinite(x.dist) ? x.dist : 0) === maxDist)
        .map((x) => x.loc);
      if (candidates.length === 0) {
        spawnLocId = null;
      } else if (candidates.length === 1) {
        spawnLocId = candidates[0].id;
      } else {
        promptChooseSpawnLocation(state, card, inv, candidates, "Spawn — Farthest location from you", opts);
        return null;
      }
    } else if (code === "02295") {
      // Crazed Shoggoth: Nearest [[Altered]] location
      const altered = state.locations.filter((l) => hasTrait(l.card.traits, "Altered"));
      if (altered.length === 0) {
        spawnLocId = null;
      } else {
        const withDist = altered.map((l) => ({
          loc: l,
          dist: shortestPathDistance(state, inv.locationId, l.id).distance,
        }));
        const finite = withDist.filter((x) => Number.isFinite(x.dist));
        const pool = finite.length > 0 ? finite : withDist;
        const minDist = Math.min(...pool.map((x) => (Number.isFinite(x.dist) ? x.dist : 0)));
        const candidates = pool
          .filter((x) => (Number.isFinite(x.dist) ? x.dist : 0) === minDist)
          .map((x) => x.loc);
        if (candidates.length === 1) {
          spawnLocId = candidates[0].id;
        } else {
          promptChooseSpawnLocation(state, card, inv, candidates, "Spawn — Nearest Altered location", opts);
          return null;
        }
      }
    } else if (code === "02329") {
      // Interstellar Traveler: Any [[Extradimensional]] location
      const extraLocs = state.locations.filter((l) => hasTrait(l.card.traits, "Extradimensional"));
      if (extraLocs.length === 0) {
        spawnLocId = null;
      } else if (extraLocs.length === 1) {
        spawnLocId = extraLocs[0].id;
      } else {
        promptChooseSpawnLocation(state, card, inv, extraLocs, "Spawn — Any Extradimensional location", opts);
        return null;
      }
    } else if (code === "01121b") {
      // The Masked Hunter: Spawn engaged with Prey (Most clues)
      const prey = findPreyTarget(state, { uid: "", card, locationId: "", engagedWith: null, damage: 0, doom: 0, exhausted: false, isWeakness: false, enteredPlayRound: state.round }, getActiveInvestigators(state));
      if (prey) {
        spawnLocId = prey.locationId;
        engagedWith = prey.id;
      }
    }
  }

  // Pitfall Rule: Spawn-location-not-in-play -> discard enemy without spawning!
  if (!spawnLocId || !getLocation(state, spawnLocId)) {
    addLog(state, "mythos", `${card.name}'s spawn location is not in play — discarded.`);
    if (!opts?.isCultistDeck) {
      state.scenario.encounterDiscard.push({
        uid: allocUid(state, "ec"),
        card,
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
    }
    return null;
  }

  const enemy: EnemyInstance = {
    uid: allocUid(state, "en"),
    card,
    locationId: spawnLocId,
    engagedWith: null,
    damage: 0,
    doom: code === "01169" ? 1 : 0, // Acolyte enters play with 1 doom
    exhausted: false,
    isWeakness: false,
    enteredPlayRound: state.round,
  };

  if (engagedWith && !isMassive(enemy)) {
    enemy.engagedWith = engagedWith;
  } else if (!isMassive(enemy) && !isAloof(enemy)) {
    // Engage investigator at spawn location (Prey if multiple)
    const invsHere = getActiveInvestigators(state).filter((i) => i.locationId === spawnLocId);
    if (invsHere.length > 0) {
      const target = findPreyTarget(state, enemy, invsHere);
      if (target) enemy.engagedWith = target.id;
    }
  }

  state.enemies.push(enemy);
  const locName = getLocation(state, spawnLocId)?.card.name || spawnLocId;
  addLog(
    state,
    "mythos",
    `${card.name} spawns at ${locName}${enemy.doom ? ` (+${enemy.doom} doom)` : ""}${enemy.engagedWith ? ` and engages ${getInvestigator(state, enemy.engagedWith).name}` : ""}.`
  );

  // Forced: After Young Deep One (01181) engages you: Take 1 horror
  if (enemy.engagedWith && code === "01181") {
    const target = getInvestigator(state, enemy.engagedWith);
    addLog(state, "mythos", `Young Deep One engages ${target.name} — deals 1 horror!`);
    queueDamageAssignment(state, {
      investigatorId: target.id,
      damage: 0,
      horror: 1,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Young Deep One",
      isEnemyAttack: false,
      continuation: opts?.continuation,
    });
  }
  if (enemy.engagedWith) {
    onEnemyEngagedInvestigator(state, getInvestigator(state, enemy.engagedWith), enemy);
  }

  return enemy;
}

export function discoverClues(
  state: GameState,
  inv: InvestigatorState,
  locationId: string,
  count: number
): number {
  const loc = getLocation(state, locationId);
  if (!loc || loc.clues <= 0 || count <= 0) return 0;

  // The Masked Hunter (01121b): while engaged with him, cannot discover or spend clues
  if (
    state.enemies.some(
      (e) =>
        e.card.canonicalCode === "01121b" &&
        !e.mindWipedThisPhase &&
        e.engagedWith === inv.id
    )
  ) {
    addLog(state, "system", `${inv.name} cannot discover clues while engaged with The Masked Hunter.`, inv.id);
    return 0;
  }

  const available = Math.min(loc.clues, count);
  // Check Cover Up (01007): discard clues from Cover Up instead!
  const coverUp = inv.threatArea.find((t) => t.card.canonicalCode === "01007" && t.clues > 0);
  if (coverUp) {
    const discarded = Math.min(coverUp.clues, available);
    coverUp.clues -= discarded;
    addLog(state, "action", `Cover Up: ${inv.name} discards ${discarded} clue(s) from Cover Up instead (${coverUp.clues} remaining).`, inv.id);
    const leftover = available - discarded;
    if (leftover > 0) {
      loc.clues -= leftover;
      inv.clues += leftover;
      addLog(state, "action", `${inv.name} discovers ${leftover} clue(s) at ${loc.card.name}.`, inv.id);
    }
    checkLocationVictory(state, loc);
    return available;
  }

  loc.clues -= available;
  inv.clues += available;
  addLog(state, "action", `${inv.name} discovers ${available} clue(s) at ${loc.card.name} (${loc.clues} remaining).`, inv.id);
  checkLocationVictory(state, loc);
  return available;
}

export function checkLocationVictory(state: GameState, loc: LocationInstance): void {
  if (loc.revealed && loc.clues === 0 && (loc.card.victory ?? 0) > 0) {
    addLog(state, "system", `${loc.card.name} is cleared of clues (Victory ${loc.card.victory} at scenario end).`);
  }
}

export function defeatEnemy(state: GameState, enemyUid: string, defeatedByInvId?: string): void {
  const idx = state.enemies.findIndex((e) => e.uid === enemyUid);
  if (idx === -1) return;
  const [enemy] = state.enemies.splice(idx, 1);
  const code = enemy.card.canonicalCode || enemy.card.code;
  addLog(state, "combat", `${enemy.card.name} is defeated!`, defeatedByInvId);

  // Forced: Goat Spawn (01180) — When defeated, each investigator at this location takes 1 horror
  if (code === "01180" && !enemy.mindWipedThisPhase) {
    const invsHere = getActiveInvestigators(state).filter((i) => i.locationId === enemy.locationId);
    for (const i of invsHere) {
      addLog(state, "mythos", `Goat Spawn defeated — ${i.name} takes 1 horror!`);
      applyDamageOrHorrorImmediate(state, i, 0, 1, "Goat Spawn");
    }
  }

  // Forced: Hunting Horror (02141) enters the Void when leaving play
  if (code === "02141") {
    if (!state.scenario.voidEnemies) state.scenario.voidEnemies = [];
    enemy.damage = 0;
    enemy.doom = 0;
    enemy.exhausted = false;
    enemy.engagedWith = null;
    state.scenario.voidEnemies.push(enemy);
    addLog(state, "mythos", "Hunting Horror slips back into the Void!");
    return;
  }

  // Victory display vs discard
  if ((enemy.card.victory ?? 0) > 0) {
    state.scenario.victoryDisplay.push({
      code: enemy.card.code,
      name: enemy.card.name,
      victory: enemy.card.victory!,
      type_code: "enemy",
      card: enemy.card,
    });
    addLog(state, "system", `${enemy.card.name} added to the Victory Display (Victory ${enemy.card.victory}).`);
  } else if (enemy.isWeakness && enemy.ownerId) {
    const owner = state.investigators.find((i) => i.id === enemy.ownerId);
    if (owner) {
      owner.discard.push({
        uid: allocUid(state, "pc"),
        card: enemy.card,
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
  } else {
    state.scenario.encounterDiscard.push({
      uid: allocUid(state, "ec"),
      card: enemy.card,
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
  }

  // Scenario objectives on enemy defeat
  if (state.scenario.id === "torch" && code === "01116" && getCurrentAct(state)?.canonicalCode === "01110") {
    advanceAct(state);
    return;
  }
  if (state.scenario.id === "tentacles" && code === "01157") {
    state.pendingPrompt = buildResolutionPrompt(state, "R2");
    return;
  }
  if (state.scenario.id === "arkham") {
    checkMidnightMasksActObjective(state);
  }
  if (state.scenario.id === "extracurricular_activity" && code === "02058") {
    state.pendingPrompt = buildResolutionPrompt(state, "R3");
    return;
  }
  if (state.scenario.id === "blood_on_the_altar" && code === "02216") {
    state.pendingPrompt = buildResolutionPrompt(state, "R1");
    return;
  }
  if (state.scenario.id === "lost_in_time_and_space" && code === "02323") {
    state.pendingPrompt = buildResolutionPrompt(state, "R3");
    return;
  }
  if (state.scenario.id === "undimensioned_and_unseen" && code === "02255") {
    const rem = state.enemies.filter((e) => e.card.canonicalCode === "02255").length + (state.scenario.broodSetAside?.length ?? 0);
    if (rem === 0) state.pendingPrompt = buildResolutionPrompt(state, "R2");
  }
}

export function dealDamageToEnemy(
  state: GameState,
  enemyUid: string,
  amount: number,
  sourceInvId?: string
): boolean {
  const enemy = getEnemy(state, enemyUid);
  if (!enemy || amount <= 0) return false;
  enemy.damage += amount;
  const maxHp = getEnemyMaxHealth(state, enemy);
  addLog(state, "combat", `${enemy.card.name} takes ${amount} damage (${enemy.damage}/${maxHp}).`, sourceInvId);
  if (sourceInvId) {
    const srcInv = state.investigators.find((i) => i.id === sourceInvId);
    if (srcInv) {
      const ihwIdx = srcInv.threatArea.findIndex((t) => t.card.canonicalCode === "12003");
      if (ihwIdx !== -1) {
        const ihw = srcInv.threatArea[ihwIdx];
        ihw.damage += 1;
        srcInv.damage += 1;
        addLog(state, "mythos", `In Harm's Way triggers: ${srcInv.name} takes 1 damage (${ihw.damage}/3 on card).`, srcInv.id);
        if (ihw.damage >= 3) {
          srcInv.threatArea.splice(ihwIdx, 1);
          srcInv.discard.push({
            uid: ihw.uid,
            card: ihw.card,
            ownerId: srcInv.id,
            controllerId: srcInv.id,
            exhausted: false,
            damage: 0,
            horror: 0,
            doom: 0,
            clues: 0,
            resources: 0,
            uses: 0,
            attachedByUids: [],
          });
          addLog(state, "action", "In Harm's Way is discarded!", srcInv.id);
        }
        checkInvestigatorDefeat(state, srcInv);
      }
    }
  }
  if (enemy.damage >= maxHp) {
    defeatEnemy(state, enemy.uid, sourceInvId);
    return true;
  }
  return false;
}

export function applyDamageOrHorrorImmediate(
  state: GameState,
  inv: InvestigatorState,
  damage: number,
  horror: number,
  sourceName: string
): void {
  if (damage > 0) inv.damage += damage;
  if (horror > 0) inv.horror += horror;
  addLog(state, "damage", `${inv.name} takes ${damage ? `${damage} dmg ` : ""}${horror ? `${horror} hor` : ""} (${sourceName}).`, inv.id);
  checkInvestigatorDefeat(state, inv);
}

export function queueDamageAssignment(
  state: GameState,
  assignment: {
    investigatorId: string;
    damage: number;
    horror: number;
    directDamage: number;
    directHorror: number;
    sourceName: string;
    sourceCard?: GameState["locations"][number]["card"];
    sourceEnemyUid?: string;
    sourceEnemyName?: string;
    isEnemyAttack: boolean;
    continuation?: Continuation;
  }
): void {
  const inv = getInvestigator(state, assignment.investigatorId);
  if (inv.eliminated) {
    return;
  }
  const aforgomon = Boolean(state.scenario.agendaAttachments?.some((c) => c.card.canonicalCode === "02085"));
  if (aforgomon) {
    assignment = {
      ...assignment,
      directDamage: assignment.directDamage + assignment.damage,
      directHorror: assignment.directHorror + assignment.horror,
      damage: 0,
      horror: 0,
    };
  }
  if (assignment.damage + assignment.directDamage > 0) {
    const psIdx = inv.threatArea.findIndex((t) => t.card.canonicalCode === "02221");
    if (psIdx !== -1) {
      const [ps] = inv.threatArea.splice(psIdx, 1);
      discardEncounterCard(state, {
        uid: ps.uid, card: ps.card, ownerId: "encounter", controllerId: "encounter",
        exhausted: false, damage: 0, horror: 0, doom: 0, clues: 0, resources: 0, uses: 0, attachedByUids: [],
      });
      assignment = { ...assignment, damage: assignment.damage + 2 };
      addLog(state, "mythos", `Psychopomp's Song adds +2 damage to ${inv.name} and discards!`, inv.id);
    }
  }
  // If only direct damage/horror and no eligible soakable damage/horror, apply immediately
  const hasSoakableAsset = inv.assets.some(
    (a) =>
      (assignment.damage > 0 && (a.card.health ?? 0) > a.damage) ||
      (assignment.horror > 0 && (a.card.sanity ?? 0) > a.horror)
  );
  if (!hasSoakableAsset) {
    const totalD = assignment.damage + assignment.directDamage;
    const totalH = assignment.horror + assignment.directHorror;
    inv.damage += totalD;
    inv.horror += totalH;
    addLog(
      state,
      "damage",
      `${inv.name} takes ${totalD} damage and ${totalH} horror from ${assignment.sourceName}.`,
      inv.id
    );
    const defeated = checkInvestigatorDefeat(state, inv);
    if (!defeated) {
      handlePostDamageTriggers(state, inv, totalD, totalH, assignment.sourceEnemyUid, [], [], assignment.continuation);
    }
    return;
  }

  state.pendingPrompt = {
    type: "assign_damage_horror",
    assignment,
  };
}

export function handlePostDamageTriggers(
  state: GameState,
  inv: InvestigatorState,
  damageApplied: number,
  horrorApplied: number,
  enemyUid: string | undefined,
  guardDogUids: string[],
  _assetDamagedUids: string[],
  continuation?: Continuation
): void {
  // Check Guard Dog (01021) reaction: deal 1 damage to attacking enemy
  if (enemyUid && guardDogUids.length > 0 && getEnemy(state, enemyUid)) {
    for (let i = 0; i < guardDogUids.length; i++) {
      addLog(state, "combat", `Guard Dog retaliates for 1 damage!`);
      dealDamageToEnemy(state, enemyUid, 1, inv.id);
    }
  }
  // Psychosis (01099): After you take 1 or more horror -> take 1 direct damage
  if (horrorApplied > 0 && !inv.eliminated && inv.threatArea.some((t) => t.card.canonicalCode === "01099")) {
    addLog(state, "mythos", `Psychosis triggers: ${inv.name} takes 1 direct damage!`, inv.id);
    inv.damage += 1;
    checkInvestigatorDefeat(state, inv);
  }
  // Hypochondria (01100): After you take 1 or more damage -> take 1 direct horror
  if (damageApplied > 0 && !inv.eliminated && inv.threatArea.some((t) => t.card.canonicalCode === "01100")) {
    addLog(state, "mythos", `Hypochondria triggers: ${inv.name} takes 1 direct horror!`, inv.id);
    inv.horror += 1;
    checkInvestigatorDefeat(state, inv);
  }
  // Mark Harrigan (03001): After damage placed on a card you control -> draw 1 card (once/phase)
  if (
    (damageApplied > 0 || _assetDamagedUids.length > 0) &&
    !inv.eliminated &&
    inv.card.canonicalCode === "03001" &&
    !inv.markUsedThisPhase
  ) {
    inv.markUsedThisPhase = true;
    drawPlayerCard(state, inv, { source: "Mark Harrigan" });
    if (inv.damage >= 5 && !inv.sophieFlipped) {
      inv.sophieFlipped = true;
      addLog(state, "mythos", "Mark has 5+ damage — Sophie flips to 'It Was All My Fault' (-1 to all skills)!", inv.id);
    }
  }
  // Agnes Baker (01004): After 1 or more horror is placed on Agnes -> deal 1 dmg to enemy at location (once/phase)
  if (
    horrorApplied > 0 &&
    !inv.eliminated &&
    inv.card.canonicalCode === "01004" &&
    !isInvestigatorTextBlank(state, inv) &&
    !inv.agnesUsedThisPhase
  ) {
    const enemiesHere = getEnemiesAtLocation(state, inv.locationId);
    if (enemiesHere.length > 0) {
      state.pendingPrompt = {
        type: "reaction_window",
        id: allocUid(state, "rx"),
        title: "Agnes Baker — Reaction",
        body: "Horror was placed on Agnes Baker. Deal 1 damage to an enemy at your location? (Once per phase)",
        investigatorId: inv.id,
        options: enemiesHere.map((e) => ({
          id: e.uid,
          label: `Deal 1 dmg to ${e.card.name}`,
          description: `HP ${e.damage}/${getEnemyMaxHealth(state, e)}`,
        })),
        purpose: "agnes_ability",
        continuation,
      };
      return;
    }
  }
}

export function checkInvestigatorDefeat(state: GameState, inv: InvestigatorState): boolean {
  if (inv.eliminated) return true;
  if (inv.damage >= getInvestigatorMaxHealth(inv)) {
    eliminateInvestigator(state, inv, "defeated_damage");
    return true;
  }
  if (inv.horror >= getInvestigatorMaxSanity(inv)) {
    eliminateInvestigator(state, inv, "defeated_horror");
    return true;
  }
  return false;
}

export function eliminateInvestigator(
  state: GameState,
  inv: InvestigatorState,
  reason: NonNullable<InvestigatorState["eliminatedReason"]>
): void {
  if (inv.eliminated) return;
  inv.eliminated = true;
  inv.eliminatedReason = reason;
  addLog(
    state,
    "damage",
    `${inv.name} is eliminated (${reason.replace("_", " ")})!`,
    inv.id
  );

  // 1. Trigger "when the game ends" weaknesses
  for (const t of inv.threatArea) {
    if (t.card.canonicalCode === "01007" && t.clues > 0) {
      inv.mentalTrauma += 1;
      addLog(state, "mythos", `Cover Up triggers: ${inv.name} suffers 1 mental trauma.`, inv.id);
    }
    if (t.card.canonicalCode === "01011" && t.resources < 6) {
      addLog(state, "mythos", `Hospital Debts triggers: ${inv.name} will earn 2 fewer XP.`, inv.id);
    }
  }

  // 2. Drop clues at location & return resources
  const loc = getLocation(state, inv.locationId);
  if (loc && inv.clues > 0) {
    loc.clues += inv.clues;
    addLog(state, "system", `${inv.name}'s ${inv.clues} clue(s) drop at ${loc.card.name}.`);
  }
  inv.clues = 0;
  inv.resources = 0;

  // 3. Disengage all enemies engaged with this investigator
  for (const e of state.enemies) {
    if (e.engagedWith === inv.id) {
      e.engagedWith = null;
    }
  }

  // 4. Clear non-weakness threat area cards to encounter discard
  for (const t of inv.threatArea) {
    if (t.card.subtype_code !== "weakness" && t.card.subtype_code !== "basicweakness") {
      state.scenario.encounterDiscard.push({
        uid: allocUid(state, "ec"),
        card: t.card,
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
    }
  }
  inv.threatArea = [];

  // 5. Transfer Lead Investigator if needed
  const remaining = getActiveInvestigators(state);
  if (remaining.length > 0 && state.leadInvestigatorId === inv.id) {
    state.leadInvestigatorId = remaining[0].id;
    addLog(state, "system", `${remaining[0].name} becomes the new Lead Investigator.`);
  }

  // 6. If no investigators remain -> "no resolution was reached"
  if (remaining.length === 0) {
    state.pendingPrompt = buildResolutionPrompt(state, "no_resolution");
  }
}

export function checkMidnightMasksActObjective(state: GameState): void {
  const uniqueCultists = ["01137", "01138", "01139", "01140", "01141", "01121b"];
  const count = state.scenario.victoryDisplay.filter((v) => uniqueCultists.includes(v.code)).length;
  if (count >= 6) {
    addLog(state, "story", "All 6 unique Cultists are in the Victory Display! Advancing Act 1!");
    state.pendingPrompt = buildResolutionPrompt(state, "R1");
  }
}

export function canAdvanceAct(state: GameState): { can: boolean; reason?: string } {
  const act = getCurrentAct(state);
  if (!act) return { can: false };
  const code = act.canonicalCode || act.code;

  if (isDwlScenario(state.scenario.id)) {
    return canAdvanceDwlAct(state, code);
  }
  if (code === "01108") {
    // Gathering Act 1: Trapped — 2*i clues
    const needed = getActClueThreshold(state) ?? 99;
    const total = getActiveInvestigators(state).reduce((s, i) => s + i.clues, 0);
    return total >= needed ? { can: true } : { can: false, reason: `Need ${needed} clues (have ${total})` };
  }
  if (code === "01109") {
    // Gathering Act 2: The Barrier — Objective: When round ends, investigators in Hallway spend 3*i clues
    return { can: false, reason: "Triggers at end of round while in Hallway" };
  }
  if (code === "01110") {
    return { can: false, reason: "Defeat the Ghoul Priest" };
  }
  if (code === "01123") {
    // Midnight Masks Act 1: Action to spend 2*i clues to draw from Cultist deck
    const needed = 2 * state.investigators.length;
    const total = getActiveInvestigators(state).reduce((s, i) => s + i.clues, 0);
    const hasCultists = state.scenario.cultistDeck.length > 0;
    if (!hasCultists) return { can: false, reason: "Cultist deck is empty" };
    return total >= needed
      ? { can: true }
      : { can: false, reason: `Need ${needed} clues to draw a Cultist (have ${total})` };
  }
  if (code === "01146") {
    // Devourer Below Act 1: Investigating the Trail — 3*i clues
    const needed = getActClueThreshold(state) ?? 99;
    const total = getActiveInvestigators(state).reduce((s, i) => s + i.clues, 0);
    return total >= needed ? { can: true } : { can: false, reason: `Need ${needed} clues (have ${total})` };
  }
  if (code === "01147") {
    // Into the Darkness: enters Ritual Site (auto)
    return { can: false, reason: "Enter the Ritual Site" };
  }
  if (code === "01148") {
    // Disrupting the Ritual: Action on Ritual Site / Act to spend 1 clue & test
    return { can: false, reason: "Use the Act action (spend 1 clue, test Willpower/Agility 3)" };
  }
  return { can: false };
}

export function spendGroupClues(state: GameState, amount: number, fromLocId?: string): boolean {
  const pool = getActiveInvestigators(state).filter((i) => !fromLocId || i.locationId === fromLocId);
  const total = pool.reduce((s, i) => s + i.clues, 0);
  if (total < amount) return false;
  let rem = amount;
  for (const inv of pool) {
    // Masked Hunter check
    if (state.enemies.some((e) => e.card.canonicalCode === "01121b" && !e.mindWipedThisPhase && e.engagedWith === inv.id)) {
      continue;
    }
    const take = Math.min(inv.clues, rem);
    inv.clues -= take;
    rem -= take;
    if (rem === 0) break;
  }
  return rem === 0;
}

export function advanceAct(state: GameState, continuation?: Continuation): void {
  const act = getCurrentAct(state);
  if (!act) return;
  const code = act.canonicalCode || act.code;
  addLog(state, "story", `Act ${act.stage} advances: ${act.back_name || act.name}!`);

  if (isDwlScenario(state.scenario.id)) {
    if (advanceDwlAct(state, code, {
      discardEncounterCard,
      drawEncounterCard,
      spawnEnemyFromCard,
      queueDamageAssignment,
      startSkillTest: startSkillTest as never,
      moveInvestigatorToLocation,
      placeDoomOnAgenda,
      putLocationIntoPlay,
      discardRandomFromHand,
      millPlayerDeck,
      presentEncounterDraw: () => {},
      moveEnemyOneStep,
      executeEnemyAttack: () => {},
      defeatEnemy,
      discoverClues,
      drawPlayerCard,
      buildResolutionPrompt,
    }, continuation)) {
      return;
    }
  }

  if (code === "01108") {
    // Gathering Act 1 -> Put Hallway, Attic, Cellar, Parlor into play. Discard enemies in Study. Move invs to Hallway. Remove Study.
    putLocationIntoPlay(state, "01112", true); // Hallway revealed
    putLocationIntoPlay(state, "01113", false); // Attic unrevealed
    putLocationIntoPlay(state, "01114", false); // Cellar unrevealed
    putLocationIntoPlay(state, "01115", false); // Parlor unrevealed (barrier blocks!)
    // Discard enemies in Study
    state.enemies = state.enemies.filter((e) => {
      if (e.locationId === "01111") {
        addLog(state, "system", `${e.card.name} in the Study is discarded.`);
        return false;
      }
      return true;
    });
    for (const inv of getActiveInvestigators(state)) {
      inv.locationId = "01112";
    }
    state.locations = state.locations.filter((l) => l.id !== "01111");
    state.scenario.actIndex += 1;
    state.pendingPrompt = {
      type: "story",
      id: allocUid(state, "act"),
      title: "Act 1b — The Door on the Floor",
      body: [
        "The hallway outside your study is unrecognizable—splattered with mud and dirt. Put Hallway, Attic, Cellar, and Parlor into play. Each investigator moves to the Hallway, and the Study is removed from the game.",
        "A darkly glowing barrier blocks entry into the Parlor.",
      ],
      buttonLabel: "Continue",
      kind: "act",
      card: act,
      continuation,
    };
    return;
  }

  if (code === "01109") {
    // Gathering Act 2 -> Reveal Parlor, put Lita Chantler in Parlor, spawn Ghoul Priest in Hallway
    const parlor = getLocation(state, "01115");
    if (parlor) {
      parlor.revealed = true;
      if (!parlor.attachments.some((a) => a.card.canonicalCode === "01117")) {
        const litaIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "01117");
        const lita: CardInstance =
          litaIdx !== -1
            ? state.scenario.setAsideCards.splice(litaIdx, 1)[0]
            : {
                uid: allocUid(state, "sc"),
                card: getBundledCard("01117"),
                ownerId: "scenario",
                controllerId: "scenario",
                exhausted: false,
                damage: 0,
                horror: 0,
                doom: 0,
                clues: 0,
                resources: 0,
                uses: 0,
                attachedByUids: [],
              };
        lita.attachedTo = "01115";
        parlor.attachments.push(lita);
      }
    }
    // Remove Ghoul Priest from set-aside and spawn in Hallway
    const gpIdx = state.scenario.setAsideEnemies.findIndex((e) => e.card.canonicalCode === "01116");
    const gpCard = gpIdx !== -1 ? state.scenario.setAsideEnemies.splice(gpIdx, 1)[0].card : getBundledCard("01116");
    spawnEnemyFromCard(state, gpCard, getInvestigator(state, state.leadInvestigatorId), {
      overrideLocationId: "01112",
    });
    state.scenario.actIndex += 1;
    state.pendingPrompt = {
      type: "story",
      id: allocUid(state, "act"),
      title: "Act 2b — Breaking the Barrier",
      body: [
        "The barrier blocking passage into the Parlor vanishes! Lita Chantler is inside the Parlor, waiting for you.",
        "A towering, robed Ghoul Priest bursts through the floor of the Hallway!",
      ],
      buttonLabel: "Continue",
      kind: "act",
      card: act,
      continuation,
    };
    return;
  }

  if (code === "01110") {
    // Gathering Act 3 -> Choose R1 (Burn it down) or R2 (Don't burn)
    state.pendingPrompt = {
      type: "choose_option",
      id: allocUid(state, "act"),
      investigatorId: state.leadInvestigatorId,
      title: "Act 3b — Defending the Home",
      body: "The Ghoul Priest is defeated! Lita insists you burn your house to the ground to seal the tunnels forever. The lead investigator must decide:",
      options: [
        {
          id: "R1",
          label: "It was never much of a home. Burn it down! (→ R1)",
          description: "House burns down • Earn Lita Chantler • Lead suffers 1 mental trauma",
        },
        {
          id: "R2",
          label: "This hell-pit is my home! Refuse to burn it! (→ R2)",
          description: "House remains standing • Lead earns 1 bonus XP",
        },
      ],
      purpose: "gathering_act3_choice",
    };
    return;
  }

  if (code === "01146") {
    // Devourer Below Act 1 -> Put Ritual Site into play, spawn escaped cultists at Main Path
    putLocationIntoPlay(state, "01156", false);
    const escapedNames = state.campaignLog.cultistsEscaped;
    const cultistCodes = ["01137", "01138", "01139", "01140", "01141", "01121b"];
    let spawned = 0;
    for (const c of cultistCodes) {
      const card = getBundledCard(c);
      if (escapedNames.includes(card.name)) {
        spawnEnemyFromCard(state, card, getInvestigator(state, state.leadInvestigatorId), {
          overrideLocationId: "01149",
        });
        spawned += 1;
      }
    }
    state.scenario.actIndex += 1;
    state.pendingPrompt = {
      type: "story",
      id: allocUid(state, "act"),
      title: "Act 1b — Unveiling the Plan",
      body: [
        "The Ritual Site is now in play, connected to the Main Path!",
        spawned > 0
          ? `${spawned} escaped Cultist(s) from The Midnight Masks arrive at the Main Path!`
          : "No cultists escaped from The Midnight Masks.",
      ],
      buttonLabel: "Continue",
      kind: "act",
      card: act,
      continuation,
    };
    return;
  }

  if (code === "01147") {
    // Devourer Below Act 2 -> Discard from encounter deck until 1 enemy discarded (2p), spawn at Ritual Site
    state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...state.scenario.encounterDiscard]);
    state.scenario.encounterDiscard = [];
    let found: CardInstance | null = null;
    while (state.scenario.encounterDeck.length > 0) {
      const top = state.scenario.encounterDeck.shift()!;
      if (top.card.type_code === "enemy") {
        found = top;
        break;
      }
      state.scenario.encounterDiscard.push(top);
    }
    if (found) {
      spawnEnemyFromCard(state, found.card, getInvestigator(state, state.leadInvestigatorId), {
        overrideLocationId: "01156",
      });
    }
    state.scenario.actIndex += 1;
    state.pendingPrompt = {
      type: "story",
      id: allocUid(state, "act"),
      title: "Act 2b — Last Rites",
      body: [
        "You arrive at the Ritual Site as chanting echoes through the cavern.",
        found ? `${found.card.name} emerges to guard the Ritual Site!` : "No enemies remained in the encounter deck.",
      ],
      buttonLabel: "Continue",
      kind: "act",
      card: act,
      continuation,
    };
    return;
  }

  if (code === "01148") {
    // Devourer Below Act 3 -> R1!
    state.pendingPrompt = buildResolutionPrompt(state, "R1");
  }
}

export function startSkillTest(
  state: GameState,
  params: {
    investigatorId: string;
    skill: SkillType;
    alternateSkills?: SkillType[];
    difficulty: number;
    difficultyLabel: string;
    bonusSkillValue?: number;
    context: SkillTestActionContext;
    continuation?: Continuation;
  }
): void {
  const inv = getInvestigator(state, params.investigatorId);
  const hasMindOverMatter = inv.lastingEffects.some((e) => e.kind === "mind_over_matter");
  const hasWillToSurvive = inv.lastingEffects.some((e) => e.kind === "will_to_survive");

  const skillToUse = params.skill;
  const alternates = params.alternateSkills ? [...params.alternateSkills] : [];
  if (hasMindOverMatter && (skillToUse === "combat" || skillToUse === "agility")) {
    if (!alternates.includes("intellect")) alternates.push("intellect");
    if (!alternates.includes(skillToUse)) alternates.unshift(skillToUse);
  }

  const baseSkillValue =
    getEffectiveSkill(state, inv, skillToUse, {
      investigating: params.context.kind === "investigate",
    }) + (params.bonusSkillValue ?? 0);

  const resolvedSourceCard =
    params.context.sourceCard ??
    (params.context.sourceCardCode ? ALL_BUNDLED_CARDS_BY_CODE[params.context.sourceCardCode] : undefined) ??
    (params.context.treacheryUid
      ? inv.threatArea.find((t) => t.uid === params.context.treacheryUid)?.card ??
        (params.context.locationId
          ? getLocation(state, params.context.locationId)?.attachments.find((a) => a.uid === params.context.treacheryUid)?.card
          : undefined)
      : undefined) ??
    (params.context.kind === "agenda_willpower" ? getCurrentAgenda(state) ?? undefined : undefined) ??
    (params.context.kind === "act_disrupt" ? getCurrentAct(state) ?? undefined : undefined) ??
    (params.context.enemyUid ? getEnemy(state, params.context.enemyUid)?.card : undefined);

  const test: SkillTestState = {
    id: allocUid(state, "st"),
    investigatorId: inv.id,
    skill: skillToUse,
    alternateSkills: alternates.length > 1 ? alternates : undefined,
    difficulty: Math.max(0, params.difficulty),
    difficultyLabel: params.difficultyLabel,
    baseSkillValue,
    committedCards: [],
    fastPumpBonus: 0,
    revealedTokens: [],
    ignoredTokens: [],
    tokenModifier: 0,
    autoFail: false,
    autoSucceed: false,
    modifiedSkillValue: baseSkillValue,
    succeeded: false,
    margin: 0,
    stage: alternates.length > 1 ? "choose_skill" : "commit",
    wendyUsed: false,
    luckyUsed: false,
    sureGambleUsed: false,
    pendingTokenEffects: [],
    extraTokenDraws: 0,
    context: {
      ...params.context,
      sourceCard: resolvedSourceCard,
      noChaosToken: params.context.noChaosToken || hasWillToSurvive,
    },
    continuation: params.continuation,
  };

  addLog(
    state,
    "test",
    `${inv.name} begins ${params.skill.toUpperCase()} test (${params.difficultyLabel}, diff ${test.difficulty}, base ${baseSkillValue}).`,
    inv.id
  );
  state.pendingPrompt = { type: "skill_test", test };
}

export function recalcSkillTest(state: GameState, test: SkillTestState): void {
  const inv = getInvestigator(state, test.investigatorId);
  let committedIcons = 0;
  for (const c of test.committedCards) {
    if (c.card.canonicalCode === "04150") {
      // Take the Initiative: loses [wild] for each action completed this phase
      committedIcons += Math.max(0, 3 - (state.actionsCompletedThisPhase ?? 0));
    } else {
      committedIcons += getIcons(c.card, test.skill);
    }
  }
  const totalBase = test.baseSkillValue + committedIcons + test.fastPumpBonus;
  const isEvadingNightgaunt =
    test.context.kind === "evade" &&
    Boolean(test.context.enemyUid) &&
    getEnemy(state, test.context.enemyUid!)?.card.canonicalCode === "01172";

  if (test.autoFail) {
    test.modifiedSkillValue = 0;
    test.succeeded = false;
    test.margin = -test.difficulty;
    return;
  }

  let mod = 0;
  let hasAutoSucceed = false;
  for (const tok of test.revealedTokens) {
    const ev = evaluateChaosToken(
      state,
      inv,
      tok,
      isEvadingNightgaunt,
      test.sureGambleUsed
    );
    if (ev.autoFail) {
      test.autoFail = true;
      test.modifiedSkillValue = 0;
      test.succeeded = false;
      test.margin = -test.difficulty;
      return;
    }
    if (ev.autoSucceed) hasAutoSucceed = true;
    mod += ev.modifier;
  }
  test.tokenModifier = mod;
  test.autoSucceed = hasAutoSucceed;
  test.modifiedSkillValue = Math.max(0, totalBase + mod);
  test.succeeded = hasAutoSucceed || test.modifiedSkillValue >= test.difficulty;
  test.margin = test.modifiedSkillValue - test.difficulty;
}

function getIcons(card: CardInstance["card"], skill: SkillType): number {
  let n = card.skill_wild || 0;
  if (skill === "willpower") n += card.skill_willpower || 0;
  if (skill === "intellect") n += card.skill_intellect || 0;
  if (skill === "combat") n += card.skill_combat || 0;
  if (skill === "agility") n += card.skill_agility || 0;
  return n;
}

export function revealTokensForSkillTest(state: GameState, test: SkillTestState): void {
  const inv = getInvestigator(state, test.investigatorId);
  if (test.context.noChaosToken) {
    test.revealedTokens = [];
    recalcSkillTest(state, test);
    test.stage = "resolved";
    addLog(state, "chaos", `${inv.name} skips revealing a chaos token (${test.succeeded ? "SUCCESS" : "FAIL"}).`, inv.id);
    return;
  }

  // Check Grotesque Statue (01071) reaction if investigator has it with charges > 0
  const statue = inv.assets.find((a) => a.card.canonicalCode === "01071" && a.uses > 0);
  if (statue && !test.grotesquePending && test.revealedTokens.length === 0) {
    const t1 = drawTokenFromBag(state);
    const t2 = drawTokenFromBag(state, [t1]);
    test.grotesquePending = [t1, t2];
    test.stage = "token_reaction";
    addLog(state, "chaos", `Grotesque Statue option: ${formatToken(t1)} or ${formatToken(t2)}.`, inv.id);
    return;
  }

  const tok = drawTokenFromBag(state, test.revealedTokens);
  test.revealedTokens.push(tok);
  addLog(state, "chaos", `${inv.name} reveals [${formatToken(tok)}].`, inv.id);

  // Check if symbol requires extra draw
  const isEvadingNightgaunt =
    test.context.kind === "evade" &&
    Boolean(test.context.enemyUid) &&
    getEnemy(state, test.context.enemyUid!)?.card.canonicalCode === "01172";
  const ev = evaluateChaosToken(state, inv, tok, isEvadingNightgaunt, false);
  if (ev.drawAnother) {
    const extra = drawTokenFromBag(state, test.revealedTokens);
    test.revealedTokens.push(extra);
    addLog(state, "chaos", `Symbol draws another token: [${formatToken(extra)}].`, inv.id);
  }

  enterTokenOrFailReaction(state, test);
}

export function enterTokenOrFailReaction(state: GameState, test: SkillTestState): void {
  const inv = getInvestigator(state, test.investigatorId);
  recalcSkillTest(state, test);

  // Check Wendy Adams cancel reaction (hand >= 1, not used, not blank)
  const canWendy =
    !test.wendyUsed &&
    inv.card.canonicalCode === "01005" &&
    !isInvestigatorTextBlank(state, inv) &&
    inv.hand.length > 0 &&
    test.revealedTokens.length > 0;

  // Check Sure Gamble (01056) in hand & >=2 resources & negative modifier
  const hasSureGamble =
    !test.sureGambleUsed &&
    !test.autoFail &&
    test.tokenModifier < 0 &&
    inv.resources >= 2 &&
    inv.hand.some((c) => c.card.canonicalCode === "01056");

  if (canWendy || hasSureGamble) {
    test.stage = "token_reaction";
    return;
  }

  enterFailReactionOrResolve(state, test);
}

export function enterFailReactionOrResolve(state: GameState, test: SkillTestState): void {
  const inv = getInvestigator(state, test.investigatorId);
  recalcSkillTest(state, test);

  if (!test.succeeded) {
    // Lucky! (01080 / 01084): only offer if NOT Auto-Fail (Lucky! cannot beat Auto-Fail)
    const canLucky =
      !test.luckyUsed &&
      !test.autoFail &&
      inv.resources >= 1 &&
      inv.hand.some((c) => c.card.canonicalCode === "01080" || c.card.canonicalCode === "01084");

    // "Look what I found!" (01079): CAN trigger on Auto-Fail if location shroud <= 2!
    const loc = test.context.locationId ? getLocation(state, test.context.locationId) : undefined;
    const canLookWhatIFound =
      test.context.kind === "investigate" &&
      Math.abs(test.margin) <= 2 &&
      loc &&
      loc.clues > 0 &&
      inv.resources >= 2 &&
      inv.hand.some((c) => c.card.canonicalCode === "01079");

    if (canLucky || canLookWhatIFound) {
      test.stage = "fail_reaction";
      return;
    }
  }

  test.stage = "resolved";
  addLog(
    state,
    "test",
    `${inv.name} ${test.succeeded ? "SUCCEEDS" : "FAILS"} (${test.modifiedSkillValue} vs ${test.difficulty}${test.autoFail ? " — Auto-Fail" : ""}).`,
    inv.id
  );
}

export function hasSymbolRevealed(test: SkillTestState, onlySkullOrAutoFail = false): boolean {
  return test.revealedTokens.some((t) =>
    onlySkullOrAutoFail ? t === "skull" || t === "auto_fail" : isSymbolToken(t)
  );
}

export function getShroudForInvestigate(state: GameState, locationId: string, flashlight: boolean): number {
  const loc = getLocation(state, locationId);
  if (!loc) return 0;
  let shroud = getLocationShroud(loc);
  if (flashlight) shroud = Math.max(0, shroud - 2);
  return shroud;
}

export function placeAssetIntoPlay(
  state: GameState,
  inv: InvestigatorState,
  cardInst: CardInstance,
  discardSlotUids: string[] = []
): boolean {
  // Discard chosen conflicting assets first
  for (const dUid of discardSlotUids) {
    discardAssetFromPlay(state, inv, dUid);
  }
  const conflict = getSlotConflicts(inv, cardInst.card);
  if (conflict) {
    // caller should have prompted
    return false;
  }
  // Set initial uses if any
  const code = cardInst.card.canonicalCode || cardInst.card.code;
  if (code === "01063") {
    cardInst.doom = 1; // Arcane Initiate Forced: place 1 doom on it
  }
  cardInst.inPlayRound = state.round;
  inv.assets.push(cardInst);
  addLog(state, "action", `${inv.name} puts ${cardInst.card.name} into play.`, inv.id);

  // Research Librarian (01032): search deck for a Tome asset and add to hand
  if (code === "01032") {
    const tomes = inv.deck.filter((c) => hasTrait(c.card.traits, "Tome"));
    if (tomes.length > 0) {
      state.pendingPrompt = {
        type: "choose_cards",
        id: allocUid(state, "srch"),
        investigatorId: inv.id,
        title: "Research Librarian",
        body: "Search your deck for a Tome asset and add it to your hand.",
        cards: tomes.map((c) => ({ uid: c.uid, card: c.card })),
        minSelect: 0,
        maxSelect: 1,
        purpose: "search_pick",
        data: { source: "deck", shuffleAfter: true },
      };
    } else {
      inv.deck = shuffle(state, inv.deck);
      addLog(state, "action", "Research Librarian: no Tome found in deck.", inv.id);
    }
  }

  // Laboratory Assistant (02020): [reaction] After Laboratory Assistant enters play: Draw 2 cards.
  if (code === "02020") {
    const labPrompt: PendingPrompt = {
      type: "choose_option",
      id: allocUid(state, "lab"),
      investigatorId: inv.id,
      title: "Laboratory Assistant — Reaction",
      body: "After Laboratory Assistant enters play, you may draw 2 cards. Your maximum hand size is also increased by 2 while she is in play.",
      card: cardInst.card,
      purpose: "lab_assistant_reaction",
      data: { invId: inv.id },
      options: [
        {
          id: "draw",
          label: "Draw 2 Cards",
          description: `${inv.name} draws 2 cards from the top of their deck.`,
        },
        {
          id: "skip",
          label: "Skip",
          description: "Do not trigger this reaction.",
        },
      ],
    };
    if (state.pendingPrompt) state.promptQueue.push(labPrompt);
    else state.pendingPrompt = labPrompt;
  }
  return true;
}

export function resolveRandomBasicWeaknessForDeck(state: GameState, trait?: string) {
  const pool = ["01096", "01097", "01098", "01099", "01100", "01101", "01102", "01103"]
    .map(getBundledCard)
    .filter((c) => !trait || hasTrait(c.traits, trait));
  return pickRandom(state, pool);
}

export function moveEnemyOneStep(state: GameState, enemy: EnemyInstance, targetLocId: string): boolean {
  const { nextStep } = shortestPathDistance(state, enemy.locationId, targetLocId, enemy);
  if (!nextStep) return false;
  const nextLoc = getLocation(state, nextStep);
  if (!nextLoc || !canMoveInto(state, nextLoc, true, enemy)) return false;
  enemy.locationId = nextStep;
  addLog(state, "mythos", `${enemy.card.name} moves to ${nextLoc.card.name}.`);
  return true;
}

export function moveInvestigatorToLocation(
  state: GameState,
  inv: InvestigatorState,
  targetLocationId: string
): void {
  const oldLoc = getLocation(state, inv.locationId);
  const targetLoc = getLocation(state, targetLocationId);
  if (!targetLoc) return;

  // Barricade (01038): Forced - When an investigator leaves attached location, discard Barricade
  if (oldLoc) {
    const barrIdx = oldLoc.attachments.findIndex((a) => a.card.canonicalCode === "01038");
    if (barrIdx !== -1) {
      const [barr] = oldLoc.attachments.splice(barrIdx, 1);
      const owner = state.investigators.find((i) => i.id === barr.ownerId) || inv;
      owner.discard.push(barr);
      addLog(state, "system", `Barricade at ${oldLoc.card.name} is discarded as ${inv.name} leaves.`);
    }
  }

  inv.locationId = targetLocationId;
  // Engaged non-Massive enemies move WITH the investigator
  for (const e of state.enemies) {
    if (e.engagedWith === inv.id && !isMassive(e)) {
      e.locationId = targetLocationId;
    }
  }
  if (!targetLoc.revealed) {
    targetLoc.revealed = true;
    addLog(state, "action", `${inv.name} moves to and reveals ${targetLoc.card.name}!`, inv.id);
  } else {
    addLog(state, "action", `${inv.name} moves to ${targetLoc.card.name}.`, inv.id);
  }

  // Engage any ready unengaged non-Aloof non-Massive enemies at new location
  for (const e of state.enemies) {
    if (e.locationId === targetLocationId && !e.engagedWith && !e.exhausted && !isMassive(e) && !isAloof(e)) {
      e.engagedWith = inv.id;
      addLog(state, "mythos", `${e.card.name} engages ${inv.name}!`);
      onEnemyEngagedInvestigator(state, inv, e);
      if (e.card.canonicalCode === "01181") {
        queueDamageAssignment(state, {
          investigatorId: inv.id,
          damage: 0,
          horror: 1,
          directDamage: 0,
          directHorror: 0,
          sourceName: "Young Deep One",
          sourceCard: e.card,
          isEnemyAttack: false,
        });
      }
    }
  }

  // Location entry Forced abilities
  const code = targetLoc.id;
  if (code === "01113") {
    // Attic: take 1 horror
    addLog(state, "mythos", `Attic (Forced): ${inv.name} takes 1 horror.`);
    queueDamageAssignment(state, {
      investigatorId: inv.id,
      damage: 0,
      horror: 1,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Attic",
      sourceCard: targetLoc.card,
      isEnemyAttack: false,
    });
  } else if (code === "01114") {
    // Cellar: take 1 damage
    addLog(state, "mythos", `Cellar (Forced): ${inv.name} takes 1 damage.`);
    queueDamageAssignment(state, {
      investigatorId: inv.id,
      damage: 1,
      horror: 0,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Cellar",
      sourceCard: targetLoc.card,
      isEnemyAttack: false,
    });
  } else if (code === "01133") {
    // Graveyard: Test Willpower (3). If fail, take 2 horror OR move to Rivertown
    startSkillTest(state, {
      investigatorId: inv.id,
      skill: "willpower",
      difficulty: 3,
      difficultyLabel: "Graveyard (Willpower 3)",
      context: { kind: "location_enter", locationId: code, sourceName: "Graveyard" },
    });
  } else if (code === "01150") {
    // Arkham Woods - Unhallowed Ground: Test Willpower (4). Fail => 1 dmg + 1 hor
    startSkillTest(state, {
      investigatorId: inv.id,
      skill: "willpower",
      difficulty: 4,
      difficultyLabel: "Unhallowed Ground (Willpower 4)",
      context: { kind: "location_enter", locationId: code, sourceName: "Unhallowed Ground" },
    });
  } else if (code === "01156" && getCurrentAct(state)?.canonicalCode === "01147") {
    // Ritual Site while on Act 2 "Into the Darkness": advance Act!
    advanceAct(state);
  } else if (isDwlScenario(state.scenario.id)) {
    handleDwlLocationEnter(state, inv, targetLoc, {
      discardEncounterCard,
      drawEncounterCard,
      spawnEnemyFromCard,
      queueDamageAssignment,
      startSkillTest: startSkillTest as never,
      moveInvestigatorToLocation,
      placeDoomOnAgenda,
      putLocationIntoPlay,
      discardRandomFromHand,
      millPlayerDeck,
      presentEncounterDraw: () => {},
      moveEnemyOneStep,
      executeEnemyAttack: () => {},
      defeatEnemy,
      discoverClues,
      drawPlayerCard,
      buildResolutionPrompt,
    });
  }
}

export function onEnemyEngagedInvestigator(state: GameState, inv: InvestigatorState, enemy: EnemyInstance): void {
  if (inv.eliminated) return;
  if (inv.card.canonicalCode === "02001" && !isInvestigatorTextBlank(state, inv)) {
    inv.resources += 1;
    addLog(state, "action", `Zoey Samaras reaction: gains 1 resource (${inv.resources}) on engaging ${enemy.card.name}!`, inv.id);
    const cross = inv.assets.find((a) => a.card.canonicalCode === "02006" && !a.exhausted);
    if (cross && inv.resources >= 1) {
      cross.exhausted = true;
      inv.resources -= 1;
      addLog(state, "combat", `Zoey's Cross strikes ${enemy.card.name} for 1 damage!`, inv.id);
      dealDamageToEnemy(state, enemy.uid, 1, inv.id);
    }
  }
}

export function clearExpiredEffects(
  state: GameState,
  scope: "turn" | "phase" | "round",
  invId?: string
): void {
  if (scope === "phase") {
    state.actionsCompletedThisPhase = 0;
  }
  for (const inv of state.investigators) {
    if (scope === "turn" && invId && inv.id !== invId) continue;
    inv.lastingEffects = inv.lastingEffects.filter((e) => {
      if (scope === "turn" && e.expires === "turn") return false;
      if (scope === "phase" && (e.expires === "phase" || e.expires === "turn")) return false;
      if (scope === "round") return false;
      return true;
    });
    if (scope === "phase") {
      inv.agnesUsedThisPhase = false;
      inv.markUsedThisPhase = false;
    }
    if (scope === "turn") {
      inv.skidsUsedThisTurn = false;
      inv.yourHouseUsedThisTurn = false;
      inv.quietGladeUsedThisTurn = false;
    }
    if (scope === "round") {
      inv.rolandUsedThisRound = false;
      inv.danielaUsedThisRound = false;
      inv.peteUsedThisRound = false;
      inv.frozenInFearUsedThisRound = false;
      inv.hospitalDebtsUsedThisRound = 0;
      inv.cannotMoveThisRound = false;
    }
  }
  if (scope === "phase") {
    for (const e of state.enemies) e.mindWipedThisPhase = false;
  }
}

export function hasEliteCheckForCard(cardCode: string): boolean {
  return cardCode === "01116" || cardCode === "01121b" || cardCode === "01157";
}
export { isElite };
