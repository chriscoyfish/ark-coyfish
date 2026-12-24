import {
  CardInstance,
  Difficulty,
  EnemyInstance,
  GameState,
  InvestigatorState,
  LoadedDeck,
  LocationInstance,
  ScenarioId,
} from "./types";
import {
  AGENTS_SETS,
  AGENTS_SET_LABELS,
  CHAOS_BAGS,
  getEncounterCardsBySet as getCoreEncounterCardsBySet,
} from "@/data/notzData";
import {
  ALL_BUNDLED_CARDS_BY_CODE,
  ALL_SCENARIO_LOCATIONS,
  ALL_SCENARIO_META,
  getAllBasicWeaknesses,
  getBundledCard,
  getCampaignForScenario,
} from "@/data/cardRegistry";
import { DWL_CHAOS_BAGS } from "@/data/dwlData";
import { buildDwlResolutionPrompt, isDwlScenario, setupDwlScenarioBoard } from "./dwlScenarios";
import { addLog, allocUid, pickRandom, shuffle } from "./rng";
import { getInitialUses } from "./queries";
import { parseCardFeatures } from "./genericCardParser";

function createRngState(seed: number): number {
  return (seed >>> 0) || 123456789;
}

export function buildCardInstancesFromDeck(
  state: GameState,
  invId: string,
  codes: string[],
  cardsByCode: Record<string, InvestigatorState["cardsByCode"][string]>
): { deck: CardInstance[]; permanents: CardInstance[] } {
  const deck: CardInstance[] = [];
  const permanents: CardInstance[] = [];

  for (const code of codes) {
    const card = cardsByCode[code] || ALL_BUNDLED_CARDS_BY_CODE[code];
    if (!card) continue;

    // Replace Random Basic Weakness placeholder (01000) with a random basic weakness
    if (card.canonicalCode === "01000") {
      const pool = getAllBasicWeaknesses();
      const chosen = pickRandom(state, pool);
      deck.push({
        uid: allocUid(state, "pc"),
        card: chosen,
        ownerId: invId,
        controllerId: invId,
        exhausted: false,
        damage: 0,
        horror: 0,
        doom: 0,
        clues: 0,
        resources: 0,
        uses: 0,
        attachedByUids: [],
      });
      continue;
    }

    const isPerm = Boolean(card.permanent) || parseCardFeatures(card).isPermanent;
    const initUses = getInitialUses(card);
    const inst: CardInstance = {
      uid: allocUid(state, "pc"),
      card,
      ownerId: invId,
      controllerId: invId,
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: initUses.uses,
      usesType: initUses.usesType,
      attachedByUids: [],
    };
    if (isPerm) {
      permanents.push(inst);
    } else {
      deck.push(inst);
    }
  }
  return { deck, permanents };
}

function expandDeckCodes(deck: LoadedDeck): string[] {
  const codes: string[] = [];
  for (const e of deck.entries) {
    for (let i = 0; i < e.quantity; i++) {
      codes.push(e.card.code);
    }
  }
  return codes;
}

export function createInvestigatorState(
  id: string,
  loaded: LoadedDeck
): InvestigatorState {
  const codes = expandDeckCodes(loaded);
  return {
    id,
    name: loaded.investigator.name,
    deckId: loaded.id,
    deckName: loaded.name,
    deckSourceUrl: loaded.sourceUrl,
    card: loaded.investigator,
    locationId: "01111",
    damage: 0,
    horror: 0,
    resources: 5,
    clues: 0,
    actionsRemaining: 3,
    bonusTomeActions: loaded.investigator.canonicalCode === "01002" ? 1 : 0,
    hasActedThisRound: false,
    turnStarted: false,
    turnEnded: false,
    eliminated: false,
    physicalTrauma: 0,
    mentalTrauma: 0,
    xp: 0,
    deck: [],
    hand: [],
    discard: [],
    assets: [],
    threatArea: [],
    removedFromGame: [],
    setAsideWeaknesses: [],
    lastingEffects: [],
    rolandUsedThisRound: false,
    skidsUsedThisTurn: false,
    agnesUsedThisPhase: false,
    danielaUsedThisRound: false,
    peteUsedThisRound: false,
    markUsedThisPhase: false,
    frozenInFearUsedThisRound: false,
    hospitalDebtsUsedThisRound: 0,
    yourHouseUsedThisTurn: false,
    quietGladeUsedThisTurn: false,
    hadDrink: false,
    cannotMoveThisRound: false,
    sophieFlipped: false,
    xpEarnedThisScenario: 0,
    deckCardCodes: codes,
    exiledCardCodes: [],
    cardsByCode: { ...ALL_BUNDLED_CARDS_BY_CODE, ...loaded.cardsByCode },
  };
}

function makeLocationInstance(
  state: GameState,
  scenarioId: ScenarioId,
  code: string,
  revealed = false
): LocationInstance {
  const card = getBundledCard(code);
  const topo = ALL_SCENARIO_LOCATIONS[scenarioId]?.[code];
  const baseClues = card.clues ?? 0;
  const numInv = state.investigators.length;
  const clues = card.clues_fixed ? baseClues : baseClues * numInv;
  return {
    id: code,
    card,
    revealed,
    clues,
    doom: 0,
    shroudModifier: 0,
    gridRow: topo?.gridRow ?? 0,
    gridCol: topo?.gridCol ?? 0,
    attachments: [],
    usedThisGame: false,
    usedThisTurn: false,
    usedByInvIds: [],
  };
}

function makeEnemyInstance(
  state: GameState,
  code: string,
  locationId: string
): EnemyInstance {
  const card = getBundledCard(code);
  return {
    uid: allocUid(state, "en"),
    card,
    locationId,
    engagedWith: null,
    damage: 0,
    doom: 0,
    exhausted: false,
    isWeakness: false,
    enteredPlayRound: state.round,
    attachments: [],
    attackedInvIdsThisRound: [],
  };
}

export function createInitialCampaignState(params: {
  deck1: LoadedDeck;
  deck2: LoadedDeck;
  difficulty: Difficulty;
  leadInvestigatorId?: "inv1" | "inv2";
  startScenarioId?: ScenarioId;
  mode?: "campaign" | "standalone";
  seed?: number;
  strictWindows?: boolean;
}): GameState {
  const seed = params.seed ?? (Date.now() & 0xffffffff);
  const scenarioId = params.startScenarioId ?? "torch";
  const campaignId = getCampaignForScenario(scenarioId);
  const meta = ALL_SCENARIO_META[scenarioId];
  const inv1 = createInvestigatorState("inv1", params.deck1);
  const inv2 = createInvestigatorState("inv2", params.deck2);
  const leadId = params.leadInvestigatorId ?? "inv1";
  const bagSource = campaignId === "dwl" ? DWL_CHAOS_BAGS : CHAOS_BAGS;

  const state: GameState = {
    campaignId,
    seed,
    rngState: createRngState(seed),
    mode: params.mode ?? (scenarioId === "torch" || scenarioId === "extracurricular_activity" || scenarioId === "the_house_always_wins" ? "campaign" : "standalone"),
    difficulty: params.difficulty,
    strictWindows: params.strictWindows ?? false,
    round: 1,
    phase: "setup",
    actionsCompletedThisPhase: 0,
    activeInvestigatorId: leadId,
    leadInvestigatorId: leadId,
    investigators: [inv1, inv2],
    locations: [],
    enemies: [],
    chaosBag: [...bagSource[params.difficulty]] as GameState["chaosBag"],
    scenario: {
      id: scenarioId,
      name: meta.name,
      header: meta.header,
      referenceCard: getBundledCard(meta.referenceCardCode),
      agendaDeck: meta.agendaCodes.map(getBundledCard),
      agendaIndex: 0,
      agendaDoom: 0,
      actDeck: meta.actCodes.map(getBundledCard),
      actIndex: 0,
      actClues: 0,
      encounterDeck: [],
      encounterDiscard: [],
      mythosDrawnCards: [],
      cultistDeck: [],
      setAsideCards: [],
      setAsideLocations: [],
      setAsideEnemies: [],
      victoryDisplay: [],
    },
    campaignLog: {
      campaignNotes: [],
      crossedOutNotes: [],
      cultistsInterrogated: [],
      cultistsEscaped: [],
      survivedDunwich: [],
      sacrificedToYog: [],
      flags: campaignId === "notz" && scenarioId !== "torch" && params.mode === "standalone" ? { houseBurned: true } : {},
    },
    completedScenarios: [],
    lastingEffects: [],
    pendingPrompt: null,
    promptQueue: [],
    log: [],
    phaseEvents: [],
    nextPhaseEventId: 1,
    nextUid: 1,
    nextLogId: 1,
    gameOver: false,
  };

  setupScenarioBoard(state, scenarioId);
  return state;
}

export function setupScenarioBoard(state: GameState, scenarioId: ScenarioId): void {
  const meta = ALL_SCENARIO_META[scenarioId];
  state.campaignId = getCampaignForScenario(scenarioId);
  state.round = 1;
  state.phase = "setup";
  state.actionsCompletedThisPhase = 0;
  state.enemies = [];
  state.locations = [];
  state.lastingEffects = [];
  state.promptQueue = [];

  state.scenario = {
    id: scenarioId,
    name: meta.name,
    header: meta.header,
    referenceCard: getBundledCard(meta.referenceCardCode),
    agendaDeck: meta.agendaCodes.map(getBundledCard),
    agendaIndex: 0,
    agendaDoom: 0,
    actDeck: meta.actCodes.map(getBundledCard),
    actIndex: 0,
    actClues: 0,
    encounterDeck: [],
    encounterDiscard: [],
    mythosDrawnCards: [],
    cultistDeck: [],
    setAsideCards: [],
    setAsideLocations: [],
    setAsideEnemies: [],
    victoryDisplay: [],
    northsideUsedThisGame: false,
  };

  // Reset investigator per-scenario state & apply campaign trauma
  for (const inv of state.investigators) {
    inv.eliminated = false;
    inv.eliminatedReason = undefined;
    inv.damage = inv.physicalTrauma;
    inv.horror = inv.mentalTrauma;
    inv.resources = 5;
    inv.clues = 0;
    inv.actionsRemaining = 3;
    inv.bonusTomeActions = inv.card.canonicalCode === "01002" ? 1 : 0;
    inv.hasActedThisRound = false;
    inv.turnStarted = false;
    inv.turnEnded = false;
    inv.hand = [];
    inv.discard = [];
    inv.assets = [];
    inv.threatArea = [];
    inv.removedFromGame = [];
    inv.setAsideWeaknesses = [];
    inv.lastingEffects = [];
    inv.rolandUsedThisRound = false;
    inv.skidsUsedThisTurn = false;
    inv.agnesUsedThisPhase = false;
    inv.danielaUsedThisRound = false;
    inv.peteUsedThisRound = false;
    inv.markUsedThisPhase = false;
    inv.frozenInFearUsedThisRound = false;
    inv.hospitalDebtsUsedThisRound = 0;
    inv.yourHouseUsedThisTurn = false;
    inv.quietGladeUsedThisTurn = false;
    inv.hadDrink = false;
    inv.cannotMoveThisRound = false;
    inv.sophieFlipped = false;
    inv.xpEarnedThisScenario = 0;

    // Build & shuffle deck from persisted deckCardCodes
    const { deck, permanents } = buildCardInstancesFromDeck(
      state,
      inv.id,
      inv.deckCardCodes,
      inv.cardsByCode
    );
    const startInPlayCodes = new Set(["02014", "03009"]); // Duke & Sophie start in play
    const remainingDeck: CardInstance[] = [];
    for (const c of deck) {
      if (startInPlayCodes.has(c.card.canonicalCode)) {
        permanents.push(c);
      } else {
        remainingDeck.push(c);
      }
    }
    inv.deck = shuffle(state, remainingDeck);
    inv.assets = permanents;

    // Permanent Indebted (02037): start each game with 2 fewer resources
    const indebtedCount = inv.assets.filter((a) => a.card.canonicalCode === "02037").length;
    if (indebtedCount > 0) {
      inv.resources = Math.max(0, inv.resources - 2 * indebtedCount);
    }

    // Apply opening hand (5 cards; weaknesses set aside without resolving and replaced)
    drawOpeningHand(state, inv);
  }

  // Scenario-specific setup
  const setupNotes: string[] = [];

  if (isDwlScenario(scenarioId)) {
    setupDwlScenarioBoard(state, scenarioId, setupNotes);
  } else if (scenarioId === "torch") {
    const study = makeLocationInstance(state, "torch", "01111", true);
    state.locations = [study];
    state.scenario.setAsideLocations = [
      makeLocationInstance(state, "torch", "01112", false),
      makeLocationInstance(state, "torch", "01113", false),
      makeLocationInstance(state, "torch", "01114", false),
      makeLocationInstance(state, "torch", "01115", false),
    ];
    state.scenario.setAsideEnemies = [makeEnemyInstance(state, "01116", "")]; // Ghoul Priest
    state.scenario.setAsideCards = [
      {
        uid: allocUid(state, "sc"),
        card: getBundledCard("01117"), // Lita Chantler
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
      },
    ];
    for (const inv of state.investigators) inv.locationId = "01111";

    // Build encounter deck from torch + rats + ghouls + striking_fear + ancient_evils + chilling_cold
    const encCards: CardInstance[] = [];
    for (const setCode of ["torch", ...meta.encounterSets]) {
      for (const c of getCoreEncounterCardsBySet(setCode)) {
        const qty = c.quantity ?? 1;
        for (let i = 0; i < qty; i++) {
          encCards.push({
            uid: allocUid(state, "ec"),
            card: c,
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
    }
    state.scenario.encounterDeck = shuffle(state, encCards);
    setupNotes.push("Study placed in play; Hallway, Attic, Cellar, Parlor, Ghoul Priest, and Lita Chantler set aside.");
  } else if (scenarioId === "arkham") {
    // Choose 1 Downtown and 1 Southside at random
    const downtownCode = pickRandom(state, ["01130", "01131"]);
    const southsideCode = pickRandom(state, ["01126", "01127"]);
    const houseBurned = Boolean(state.campaignLog.flags.houseBurned);

    const locCodes = [
      "01134", // Northside
      downtownCode,
      "01132", // Easttown
      "01129", // Miskatonic University
      "01125", // Rivertown
      "01133", // Graveyard
      "01128", // St. Mary's Hospital
      southsideCode,
    ];
    if (!houseBurned) locCodes.push("01124"); // Your House

    state.locations = locCodes.map((code) => makeLocationInstance(state, "arkham", code, false));
    const startLocId = houseBurned ? "01125" : "01124";
    const startLoc = state.locations.find((l) => l.id === startLocId);
    if (startLoc) startLoc.revealed = true;
    for (const inv of state.investigators) inv.locationId = startLocId;

    // Cultist deck (5 unique Cultists from 'cultists' set)
    const cultistCodes = ["01137", "01138", "01139", "01140", "01141"];
    state.scenario.cultistDeck = shuffle(
      state,
      cultistCodes.map((c) => makeEnemyInstance(state, c, ""))
    );

    // Build encounter deck; spawn 1 Acolyte per player count rule (2p => 1 at Southside!)
    const encCards: CardInstance[] = [];
    for (const setCode of meta.encounterSets) {
      for (const c of getCoreEncounterCardsBySet(setCode)) {
        const qty = c.quantity ?? 1;
        for (let i = 0; i < qty; i++) {
          encCards.push({
            uid: allocUid(state, "ec"),
            card: c,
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
    }

    // 2 players => pull 1 Acolyte (01169) and spawn it at Southside with 1 doom
    const acIdx = encCards.findIndex((c) => c.card.canonicalCode === "01169");
    if (acIdx !== -1) {
      const [acCard] = encCards.splice(acIdx, 1);
      state.enemies.push({
        uid: allocUid(state, "en"),
        card: acCard.card,
        locationId: southsideCode,
        engagedWith: null,
        damage: 0,
        doom: 1, // Forced: After Acolyte enters play, place 1 doom on it
        exhausted: false,
        isWeakness: false,
        enteredPlayRound: 1,
      });
      setupNotes.push("2 Investigators: 1 Acolyte spawned at Southside with 1 doom.");
    }

    // If Ghoul Priest is still alive, shuffle into encounter deck
    if (state.campaignLog.flags.ghoulPriestAlive) {
      encCards.push({
        uid: allocUid(state, "ec"),
        card: getBundledCard("01116"),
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
      setupNotes.push("Because the Ghoul Priest is still alive, he is shuffled into the encounter deck!");
    }

    state.scenario.encounterDeck = shuffle(state, encCards);
    setupNotes.push(
      houseBurned
        ? "Your house burned down — Your House removed; investigators begin at Rivertown."
        : "Your house is still standing — investigators begin at Your House."
    );
  } else if (scenarioId === "tentacles") {
    // Main Path in play (revealed) + 4 random of 6 Arkham Woods (unrevealed)
    const mainPath = makeLocationInstance(state, "tentacles", "01149", true);
    const allWoods = ["01150", "01151", "01152", "01153", "01154", "01155"];
    const chosenWoods = shuffle(state, allWoods).slice(0, 4);
    const woodLocs = chosenWoods.map((code, idx) => {
      const l = makeLocationInstance(state, "tentacles", code, false);
      l.gridRow = 1;
      l.gridCol = idx;
      return l;
    });
    state.locations = [mainPath, ...woodLocs];
    state.scenario.setAsideLocations = [makeLocationInstance(state, "tentacles", "01156", false)]; // Ritual Site
    state.scenario.setAsideEnemies = [makeEnemyInstance(state, "01157", "")]; // Umôrdhoth
    for (const inv of state.investigators) inv.locationId = "01149";

    // Randomly choose 1 Agents of... set
    const chosenAgents = pickRandom(state, [...AGENTS_SETS]);
    state.scenario.chosenAgentsSet = chosenAgents;
    setupNotes.push(`Encounter set chosen: ${AGENTS_SET_LABELS[chosenAgents]}.`);

    const encCards: CardInstance[] = [];
    for (const setCode of [...meta.encounterSets, chosenAgents]) {
      for (const c of getCoreEncounterCardsBySet(setCode)) {
        const qty = c.quantity ?? 1;
        for (let i = 0; i < qty; i++) {
          encCards.push({
            uid: allocUid(state, "ec"),
            card: c,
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
    }

    // Add 1 Elder Thing to chaos bag (if not already added)
    if (!state.chaosBag.includes("elder_thing")) {
      state.chaosBag.push("elder_thing");
      setupNotes.push("Added 1 Elder Thing token to the chaos bag.");
    }

    // Check Cultists Who Got Away -> starting doom on Agenda 1a
    const escaped = state.campaignLog.cultistsEscaped.length;
    if (escaped >= 1 && escaped <= 2) state.scenario.agendaDoom = 1;
    else if (escaped >= 3 && escaped <= 4) state.scenario.agendaDoom = 2;
    else if (escaped >= 5) state.scenario.agendaDoom = 3;
    if (state.scenario.agendaDoom > 0) {
      setupNotes.push(`${escaped} cultist(s) got away: Agenda 1a starts with ${state.scenario.agendaDoom} doom.`);
    }

    // Check Ghoul Priest alive
    if (state.campaignLog.flags.ghoulPriestAlive) {
      encCards.push({
        uid: allocUid(state, "ec"),
        card: getBundledCard("01116"),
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
      setupNotes.push("Because the Ghoul Priest is still alive, he is shuffled into the encounter deck!");
    }

    // Check Past Midnight -> each player discards 2 random cards from starting hand after mulligan
    if (state.campaignLog.flags.pastMidnight) {
      setupNotes.push("It is past midnight: each investigator will discard 2 random cards after mulligan.");
    }

    state.scenario.encounterDeck = shuffle(state, encCards);
  }

  addLog(state, "story", `=== ${meta.header}: ${meta.name} ===`);
  for (const n of setupNotes) addLog(state, "system", n);

  state.pendingPrompt = {
    type: "story",
    id: `intro_${scenarioId}`,
    title: meta.introTitle,
    subtitle: `${state.difficulty.toUpperCase()} Difficulty • ${state.investigators.map((i) => i.name).join(" & ")}`,
    body: [...meta.introText, ...setupNotes.map((s) => `Setup: ${s}`)],
    buttonLabel: "Begin Opening Hand & Mulligan",
    kind: "intro",
    continuation: { type: "mulligan_next", invIndex: 0 },
  };
}

export function drawOpeningHand(state: GameState, inv: InvestigatorState): void {
  const weaknesses: CardInstance[] = [];
  while (inv.hand.length < 5 && inv.deck.length > 0) {
    const card = inv.deck.shift()!;
    if (card.card.subtype_code === "weakness" || card.card.subtype_code === "basicweakness") {
      weaknesses.push(card);
    } else {
      inv.hand.push(card);
    }
  }
  inv.setAsideWeaknesses.push(...weaknesses);
}

export interface MulliganResult {
  drawnUids: string[];
  discardedNames: string[];
  skippedWeaknesses: string[];
  pastMidnightDiscarded: string[];
}

export function finalizeMulliganForInvestigator(
  state: GameState,
  inv: InvestigatorState,
  discardUids: string[]
): MulliganResult {
  const discarded: CardInstance[] = [];
  if (discardUids.length > 0) {
    const kept: CardInstance[] = [];
    for (const c of inv.hand) {
      if (discardUids.includes(c.uid)) discarded.push(c);
      else kept.push(c);
    }
    inv.hand = kept;
    addLog(state, "action", `${inv.name} mulligans ${discarded.length} card(s).`, inv.id);
  } else {
    addLog(state, "action", `${inv.name} keeps opening hand.`, inv.id);
  }

  // Draw replacement cards (ignoring weaknesses)
  const extraWeaknesses: CardInstance[] = [];
  const drawnUids: string[] = [];
  while (inv.hand.length < 5 && inv.deck.length > 0) {
    const c = inv.deck.shift()!;
    if (c.card.subtype_code === "weakness" || c.card.subtype_code === "basicweakness") {
      extraWeaknesses.push(c);
    } else {
      inv.hand.push(c);
      drawnUids.push(c.uid);
    }
  }

  const skippedWeaknesses = [...inv.setAsideWeaknesses, ...extraWeaknesses].map((w) => w.card.name);

  // Shuffle back discarded cards + all set-aside weaknesses
  inv.deck = shuffle(state, [
    ...inv.deck,
    ...discarded,
    ...inv.setAsideWeaknesses,
    ...extraWeaknesses,
  ]);
  inv.setAsideWeaknesses = [];

  // Devourer Below: Past Midnight -> discard 2 random cards from starting hand
  const pastMidnightDiscarded: string[] = [];
  if (state.scenario.id === "tentacles" && state.campaignLog.flags.pastMidnight) {
    for (let i = 0; i < 2 && inv.hand.length > 0; i++) {
      const idx = Math.floor((state.rngState % 1000) / 1000 * inv.hand.length);
      const [removed] = inv.hand.splice(Math.min(idx, inv.hand.length - 1), 1);
      inv.discard.push(removed);
      pastMidnightDiscarded.push(removed.card.name);
      addLog(state, "mythos", `Past Midnight: ${inv.name} randomly discards ${removed.card.name}.`, inv.id);
    }
  }

  return {
    drawnUids,
    discardedNames: discarded.map((c) => c.card.name),
    skippedWeaknesses,
    pastMidnightDiscarded,
  };
}

export function buildResolutionPrompt(state: GameState, resolutionId: string): NonNullable<GameState["pendingPrompt"]> {
  if (isDwlScenario(state.scenario.id)) {
    return buildDwlResolutionPrompt(state, resolutionId);
  }
  const scenario = state.scenario;

  // First add any revealed Victory locations with 0 clues to the Victory Display
  for (const loc of state.locations) {
    if (loc.revealed && loc.clues === 0 && (loc.card.victory ?? 0) > 0) {
      if (!scenario.victoryDisplay.some((v) => v.code === loc.card.code)) {
        scenario.victoryDisplay.push({
          code: loc.card.code,
          name: loc.card.name,
          victory: loc.card.victory!,
          type_code: "location",
          card: loc.card,
        });
      }
    }
  }

  // Check "when the game ends" weaknesses for non-eliminated investigators
  const traumaNotes: string[] = [];
  let hospitalPenalty = 0;
  for (const inv of state.investigators) {
    if (inv.eliminated) continue;
    for (const t of inv.threatArea) {
      if (t.card.canonicalCode === "01007" && t.clues > 0) {
        inv.mentalTrauma += 1;
        traumaNotes.push(`${inv.name} suffers 1 mental trauma (Cover Up still had ${t.clues} clue(s)).`);
      }
      if (t.card.canonicalCode === "01011" && t.resources < 6) {
        hospitalPenalty = 2;
        traumaNotes.push(`${inv.name} earns 2 fewer XP (Hospital Debts had ${t.resources}/6 resources).`);
      }
    }
    // Check trauma from scenario defeat
    if (inv.eliminatedReason === "defeated_damage") {
      inv.physicalTrauma += 1;
      traumaNotes.push(`${inv.name} suffers 1 physical trauma from damage defeat.`);
    } else if (inv.eliminatedReason === "defeated_horror") {
      inv.mentalTrauma += 1;
      traumaNotes.push(`${inv.name} suffers 1 mental trauma from horror defeat.`);
    }
  }

  const vpSum = scenario.victoryDisplay.reduce((s, v) => s + v.victory, 0);
  const campaignNotesAdded: string[] = [];
  let title = "";
  let body: string[] = [];
  let outcome: "win" | "survived" | "lose" | "continue" = "continue";
  let bonusXp = 0;
  let litaAvailable = false;
  let nextScenarioId: ScenarioId | undefined;

  if (scenario.id === "torch") {
    nextScenarioId = "arkham";
    bonusXp = 2;
    if (resolutionId === "R1") {
      title = "Resolution 1 — Burn It Down!";
      body = [
        "You nod and allow the red-haired woman to set the walls and floor of your house ablaze. From the sidewalk, you watch as everything you own is consumed by the flames.",
        "\"Come with me,\" the woman says. \"You must be told of the threat that lurks below. Alone, we are surely doomed… but together, we can stop it.\"",
      ];
      state.campaignLog.flags.houseBurned = true;
      campaignNotesAdded.push("Your house has burned to the ground.");
      const lead = state.investigators.find((i) => i.id === state.leadInvestigatorId)!;
      lead.mentalTrauma += 1;
      traumaNotes.push(`${lead.name} (Lead) suffers 1 mental trauma.`);
      litaAvailable = true;
    } else if (resolutionId === "R2") {
      title = "Resolution 2 — Standing Ground";
      body = [
        "You refuse to follow the overzealous woman's order and kick her out of your home for fear she will set it ablaze without your permission.",
        "Still shaken by the night's events, you decide to hear the woman out. Perhaps she can shed some light on these bizarre events.",
      ];
      state.campaignLog.flags.houseStanding = true;
      campaignNotesAdded.push("Your house is still standing.");
      const lead = state.investigators.find((i) => i.id === state.leadInvestigatorId)!;
      lead.xp += 1;
      traumaNotes.push(`${lead.name} (Lead) earns 1 bonus experience.`);
    } else if (resolutionId === "R3") {
      title = "Resolution 3 — The Ghouls Break Free";
      body = [
        "You run to the hallway to try to find a way to escape the house, but the burning-hot barrier still blocks your path. Trapped, the horde of feral creatures closes in, and you have nowhere to run.",
      ];
      state.campaignLog.flags.litaFindsOthers = true;
      state.campaignLog.flags.houseStanding = true;
      state.campaignLog.flags.ghoulPriestAlive = true;
      campaignNotesAdded.push("Lita was forced to find others to help her cause.", "Your house is still standing.", "The Ghoul Priest is still alive.");
      bonusXp = 0;
      litaAvailable = true;
      for (const inv of state.investigators) {
        if (inv.eliminatedReason !== "resigned") {
          inv.eliminatedReason = "killed";
          traumaNotes.push(`${inv.name} was killed.`);
        }
      }
    } else {
      title = "No Resolution Reached";
      body = [
        "You barely manage to escape your house with your lives. Lita Chantler follows you out the front door, slamming it behind her.",
        "\"We must get out of here. Come with me, and I will tell you what I know.\"",
      ];
      state.campaignLog.flags.houseStanding = true;
      state.campaignLog.flags.ghoulPriestAlive = true;
      campaignNotesAdded.push("Your house is still standing.", "The Ghoul Priest is still alive.");
      litaAvailable = true;
    }
  } else if (scenario.id === "arkham") {
    nextScenarioId = "tentacles";
    const uniqueCultistCodes = ["01137", "01138", "01139", "01140", "01141", "01121b"];
    const interrogated: string[] = [];
    const escaped: string[] = [];
    for (const c of uniqueCultistCodes) {
      const card = getBundledCard(c);
      const inVictory = scenario.victoryDisplay.some((v) => v.code === c);
      if (inVictory) {
        interrogated.push(card.name);
      } else {
        // Note: R1 at Agenda 1 explicitly records The Masked Hunter under Got Away
        escaped.push(card.name);
      }
    }
    state.campaignLog.cultistsInterrogated = interrogated;
    state.campaignLog.cultistsEscaped = escaped;
    campaignNotesAdded.push(
      `Cultists Interrogated (${interrogated.length}): ${interrogated.length ? interrogated.join(", ") : "None"}`,
      `Cultists Who Got Away (${escaped.length}): ${escaped.length ? escaped.join(", ") : "None"}`
    );

    if (state.campaignLog.flags.ghoulPriestAlive && scenario.victoryDisplay.some((v) => v.code === "01116")) {
      state.campaignLog.flags.ghoulPriestAlive = false;
      state.campaignLog.crossedOutNotes.push("The Ghoul Priest is still alive.");
      campaignNotesAdded.push("The Ghoul Priest was defeated and crossed out!");
    }

    if (resolutionId === "R2") {
      title = "Resolution 2 — The Clock Strikes Midnight";
      body = [
        "Twelve bells ring out, signaling midnight. You're out of time; the cult's ritual will begin shortly.",
        "You've managed to obtain some useful information about the cult and its plans. You can only hope it's enough.",
      ];
      state.campaignLog.flags.pastMidnight = true;
      campaignNotesAdded.push("It is past midnight.");
    } else {
      title = "Resolution 1 — Secrets Unveiled";
      body = [
        "You've managed to obtain some useful information about the cult and its plans. You can only hope it's enough.",
      ];
    }
  } else {
    // Scenario III: The Devourer Below
    if (resolutionId === "R1") {
      title = "Resolution 1 — The Ritual Is Broken";
      outcome = "win";
      bonusXp = 5;
      body = [
        "You have managed to prevent the cult from summoning its master. At least for the time being—Arkham is safe.",
        "You capture as many cultists as you can find, but very few townspeople believe your tale. Perhaps it was all in your head, after all.",
      ];
      state.campaignLog.flags.ritualBroken = true;
      campaignNotesAdded.push("The ritual to summon Umôrdhoth was broken.");
      for (const inv of state.investigators) inv.mentalTrauma += 2;
      traumaNotes.push("Each investigator suffers 2 mental trauma.");
    } else if (resolutionId === "R2") {
      title = "Resolution 2 — Umôrdhoth Repelled!";
      outcome = "win";
      bonusXp = 10;
      body = [
        "Through force of arms and strength of will, you are somehow able to harm Umôrdhoth enough to send it reeling back to the dimension from which it emerged.",
        "Warmth and light return to the woods as the void-like mass vanishes in an instant. You have stopped an evil plot, but the fight has taken its toll.",
      ];
      state.campaignLog.flags.umordhothRepelled = true;
      campaignNotesAdded.push("The investigators repelled Umôrdhoth.");
      for (const inv of state.investigators) {
        inv.physicalTrauma += 2;
        inv.mentalTrauma += 2;
      }
      traumaNotes.push("Each investigator suffers 2 physical and 2 mental trauma.");
    } else if (resolutionId === "R3") {
      title = "Resolution 3 — Lita Sacrificed";
      outcome = "survived";
      body = [
        "In the face of this horror, you turn on Lita and throw her at the terrible monstrosity, watching in dread as its swirling void-like mass consumes her.",
        "\"Umôrdhoth is a just god who claims only the guilty and the dead. Go, and you shall be spared.\" Lita's last moments are forever etched upon your memory.",
      ];
      state.campaignLog.flags.litaSacrificed = true;
      campaignNotesAdded.push("The investigators sacrificed Lita Chantler to Umôrdhoth.");
      for (const inv of state.investigators) {
        inv.physicalTrauma += 2;
        inv.mentalTrauma += 2;
        inv.deckCardCodes = inv.deckCardCodes.filter((c) => c !== "01117");
      }
      traumaNotes.push("Each investigator suffers 2 physical & 2 mental trauma and gains a Madness weakness.");
    } else {
      title = "No Resolution Reached — Arkham Succumbs";
      outcome = "lose";
      body = [
        "Too frightened to face her fate, Lita flees into the night. Umôrdhoth's tendrils spread throughout the city of Arkham, searching for her.",
        "It lurks in the darkness of every corner, tugging at the seams of reality, searching… killing.",
      ];
      state.campaignLog.flags.arkhamSuccumbed = true;
      campaignNotesAdded.push("Arkham succumbed to Umôrdhoth's terrible vengeance.");
      for (const inv of state.investigators) inv.eliminatedReason = "killed";
      traumaNotes.push("Each surviving investigator is killed.");
    }
    state.gameOver = true;
    state.campaignResult = outcome;
  }

  for (const n of campaignNotesAdded) {
    if (!state.campaignLog.campaignNotes.includes(n)) {
      state.campaignLog.campaignNotes.push(n);
    }
  }

  const totalXp = Math.max(0, vpSum + bonusXp);
  for (const inv of state.investigators) {
    const deduct = inv.threatArea.some((t) => t.card.canonicalCode === "01011" && t.resources < 6) ? hospitalPenalty : 0;
    const earned = Math.max(0, totalXp - deduct);
    inv.xp += earned;
    inv.xpEarnedThisScenario = earned;
  }

  state.phase = "resolution";
  state.scenario.resolutionReached = resolutionId;
  if (!state.completedScenarios.includes(scenario.id)) {
    state.completedScenarios.push(scenario.id);
  }
  addLog(state, "story", `Scenario complete: ${title} (+${totalXp} XP).`);

  return {
    type: "resolution",
    resolutionId,
    title,
    body,
    outcome,
    xpAwarded: totalXp,
    victoryDisplay: scenario.victoryDisplay.map((v) => ({
      name: v.name,
      victory: v.victory,
      code: v.code,
    })),
    campaignNotesAdded,
    traumaNotes,
    litaAvailable,
    nextScenarioId: state.mode === "campaign" ? nextScenarioId : undefined,
  };
}
