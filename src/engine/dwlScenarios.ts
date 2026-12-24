import {
  CardInstance,
  Continuation,
  EnemyInstance,
  GameState,
  InvestigatorState,
  LocationInstance,
  ScenarioId,
} from "./types";
import {
  ALL_SCENARIO_LOCATIONS,
  ALL_SCENARIO_META,
  getBundledCard,
  getEncounterCardsBySet,
} from "@/data/cardRegistry";
import { DWL_CHAOS_BAGS } from "@/data/dwlData";
import { addLog, allocUid, pickRandom, shuffle } from "./rng";
import {
  getActiveInvestigators,
  getCurrentAct,
  getCurrentAgenda,
  getInvestigator,
  getLocation,
  hasTrait,
  isAloof,
  isMassive,
  shortestPathDistance,
} from "./queries";

export interface DwlHooks {
  discardEncounterCard: (state: GameState, card: CardInstance) => void;
  drawEncounterCard: (state: GameState) => CardInstance | null;
  spawnEnemyFromCard: (
    state: GameState,
    card: CardInstance["card"],
    inv: InvestigatorState,
    opts?: { overrideLocationId?: string; continuation?: Continuation }
  ) => EnemyInstance | null;
  queueDamageAssignment: (
    state: GameState,
    a: {
      investigatorId: string;
      damage: number;
      horror: number;
      directDamage: number;
      directHorror: number;
      sourceName: string;
      sourceCard?: CardInstance["card"];
      sourceEnemyUid?: string;
      sourceEnemyName?: string;
      isEnemyAttack: boolean;
      continuation?: Continuation;
    }
  ) => void;
  startSkillTest: (
    state: GameState,
    p: {
      investigatorId: string;
      skill: "willpower" | "intellect" | "combat" | "agility";
      alternateSkills?: Array<"willpower" | "intellect" | "combat" | "agility">;
      difficulty: number;
      difficultyLabel: string;
      bonusSkillValue?: number;
      context: Parameters<typeof Object>[0] & Record<string, unknown>;
      continuation?: Continuation;
    }
  ) => void;
  moveInvestigatorToLocation: (state: GameState, inv: InvestigatorState, locId: string) => void;
  placeDoomOnAgenda: (state: GameState, amount: number, canAdvance?: boolean) => void;
  putLocationIntoPlay: (state: GameState, code: string, revealed?: boolean) => LocationInstance | null;
  discardRandomFromHand: (state: GameState, inv: InvestigatorState) => CardInstance | null;
  millPlayerDeck: (state: GameState, inv: InvestigatorState, count: number) => CardInstance[];
  presentEncounterDraw: (state: GameState, inv: InvestigatorState, enc: CardInstance, continuation: Continuation) => void;
  moveEnemyOneStep: (state: GameState, enemy: EnemyInstance, targetLocId: string) => boolean;
  executeEnemyAttack: (state: GameState, enemy: EnemyInstance, inv: InvestigatorState, cont: Continuation, exhaust?: boolean) => void;
  defeatEnemy: (state: GameState, enemyUid: string, byInvId?: string) => void;
  discoverClues: (state: GameState, inv: InvestigatorState, locationId: string, count: number) => number;
  drawPlayerCard: (state: GameState, inv: InvestigatorState, opts?: { source?: string }) => CardInstance | null;
  buildResolutionPrompt: (state: GameState, resolutionId: string) => NonNullable<GameState["pendingPrompt"]>;
}

export function isDwlScenario(scenarioId: ScenarioId): boolean {
  return scenarioId !== "torch" && scenarioId !== "arkham" && scenarioId !== "tentacles";
}

function makeLoc(state: GameState, scenarioId: ScenarioId, code: string, revealed = false): LocationInstance {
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
    dynamicConnections: [],
    locked: false,
  };
}

function makeEnemy(state: GameState, code: string, locationId: string): EnemyInstance {
  const card = getBundledCard(code);
  return {
    uid: allocUid(state, "en"),
    card,
    locationId,
    engagedWith: null,
    damage: 0,
    doom: 0,
    clues: 0,
    exhausted: false,
    isWeakness: false,
    enteredPlayRound: state.round,
    attachments: [],
    attackedInvIdsThisRound: [],
  };
}

function makeCardInst(state: GameState, code: string, ownerId = "scenario"): CardInstance {
  return {
    uid: allocUid(state, ownerId === "encounter" ? "ec" : "sc"),
    card: getBundledCard(code),
    ownerId,
    controllerId: ownerId,
    exhausted: false,
    damage: 0,
    horror: 0,
    doom: 0,
    clues: 0,
    resources: 0,
    uses: 0,
    attachedByUids: [],
  };
}

function buildEncounterDeck(state: GameState, sets: string[]): CardInstance[] {
  const enc: CardInstance[] = [];
  for (const s of sets) {
    for (const c of getEncounterCardsBySet(s)) {
      const qty = c.quantity ?? 1;
      for (let i = 0; i < qty; i++) {
        enc.push({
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
  return shuffle(state, enc);
}

export function setupDwlScenarioBoard(
  state: GameState,
  scenarioId: ScenarioId,
  setupNotes: string[]
): void {
  const meta = ALL_SCENARIO_META[scenarioId];
  state.campaignId = "dwl";
  if (state.chaosBag.length === 0) {
    state.chaosBag = [...DWL_CHAOS_BAGS[state.difficulty]] as GameState["chaosBag"];
  }
  state.scenario.exhibitDeck = [];
  state.scenario.voidEnemies = [];
  state.scenario.potentialSacrifices = [];
  state.scenario.sacrificedCards = [];
  state.scenario.broodSetAside = [];
  state.scenario.divergingPathsSetAside = [];
  state.scenario.alteredPathsSetAside = [];
  state.scenario.agendaAttachments = [];
  state.scenario.actAttachments = [];
  state.scenario.cheated = false;
  state.scenario.cheatedThisRound = false;
  state.scenario.terrorFromBeyondCountThisPhase = 0;
  state.scenario.dynamicGridNextCol = 3;

  if (scenarioId === "extracurricular_activity") {
    const houseDone = state.completedScenarios.includes("the_house_always_wins");
    if (!state.campaignLog.flags.firstScenarioPlayed) {
      state.campaignLog.flags.firstScenarioPlayed = "extracurricular_activity";
    }
    state.scenario.header = houseDone ? "Scenario I-B" : "Scenario I-A";
    const facultyCode = houseDone ? "02055" : "02054";

    state.locations = [
      makeLoc(state, scenarioId, "02048", true), // Miskatonic Quad (revealed)
      makeLoc(state, scenarioId, "02050", false), // Orne Library
      makeLoc(state, scenarioId, "02049", false), // Humanities Building
      makeLoc(state, scenarioId, "02051", false), // Student Union
      makeLoc(state, scenarioId, "02056", false), // Science Building
      makeLoc(state, scenarioId, "02053", false), // Administration Building
    ];
    state.scenario.setAsideLocations = [
      makeLoc(state, scenarioId, "02052", false), // Dormitories
      makeLoc(state, scenarioId, "02057", false), // Alchemy Labs
      makeLoc(state, scenarioId, facultyCode, false), // Faculty Offices
    ];
    state.scenario.setAsideEnemies = [makeEnemy(state, "02058", "")]; // The Experiment
    state.scenario.setAsideCards = [
      makeCardInst(state, "02059"), // Alchemical Concoction
      makeCardInst(state, "02060"), // "Jazz" Mulligan
      makeCardInst(state, "02061"), // Professor Warren Rice
    ];
    for (const inv of state.investigators) inv.locationId = "02048";
    state.scenario.encounterDeck = buildEncounterDeck(state, meta.encounterSets);
    setupNotes.push(
      houseDone
        ? "Playing second (after House Always Wins): Agenda 1b skips to 2b, Faculty Offices (The Hour is Late) set aside."
        : "Playing first: Faculty Offices (The Night is Still Young) set aside; save the students or rescue Professor Rice!"
    );
  } else if (scenarioId === "the_house_always_wins") {
    const extraDone = state.completedScenarios.includes("extracurricular_activity");
    if (!state.campaignLog.flags.firstScenarioPlayed) {
      state.campaignLog.flags.firstScenarioPlayed = "the_house_always_wins";
    }
    state.scenario.header = extraDone ? "Scenario I-B" : "Scenario I-A";
    if (extraDone) {
      state.scenario.actDeck[2] = getBundledCard("02069"); // Fold
    }

    state.locations = [
      makeLoc(state, scenarioId, "02070", true), // La Bella Luna
      makeLoc(state, scenarioId, "02071", false), // Clover Club Lounge
      makeLoc(state, scenarioId, "02072", false), // Clover Club Bar
      makeLoc(state, scenarioId, "02073", false), // Clover Club Cardroom
    ];
    state.scenario.setAsideLocations = [
      makeLoc(state, scenarioId, "02074", false), // Darkened Hall
      makeLoc(state, scenarioId, "02075", false), // Art Gallery
      makeLoc(state, scenarioId, "02076", false), // VIP Area
      makeLoc(state, scenarioId, "02077", false), // Back Alley
    ];
    // Clover Club Pit Boss starts in Clover Club Lounge (Aloof until cheated / Agenda 2)
    state.enemies.push(makeEnemy(state, "02078", "02071"));
    state.scenario.setAsideCards = [
      makeCardInst(state, "02079"), // Peter Clover
      makeCardInst(state, "02080"), // Dr. Francis Morgan
    ];
    for (const inv of state.investigators) inv.locationId = "02070";
    state.scenario.encounterDeck = buildEncounterDeck(state, meta.encounterSets);
    setupNotes.push("Clover Club Pit Boss placed at Clover Club Lounge. Hideous Abominations & Striking Fear set aside until Agenda 2b.");
  } else if (scenarioId === "the_miskatonic_museum") {
    const secCode = pickRandom(state, ["02128", "02129"]);
    const admCode = pickRandom(state, ["02130", "02131"]);
    state.locations = [
      makeLoc(state, scenarioId, "02126", true), // Museum Entrance
      makeLoc(state, scenarioId, "02127", false), // Museum Halls (locked!)
      makeLoc(state, scenarioId, secCode, false),
      makeLoc(state, scenarioId, admCode, false),
    ];
    // Exhibit Deck: top 2 random of 5 non-restricted halls, bottom 4 = 3 remaining + Restricted Hall (02137) shuffled
    const otherExhibits = shuffle(state, ["02132", "02133", "02134", "02135", "02136"]);
    const top2 = otherExhibits.slice(0, 2);
    const bottom4 = shuffle(state, [...otherExhibits.slice(2), "02137"]);
    state.scenario.exhibitDeck = [...top2, ...bottom4].map((c, idx) => {
      const l = makeLoc(state, scenarioId, c, false);
      l.gridRow = idx < 3 ? 2 : 3;
      l.gridCol = idx % 3;
      return l;
    });
    state.scenario.setAsideCards = [
      makeCardInst(state, "02138"), // Harold Walsted
      makeCardInst(state, "02139"), // Adam Lynch
      makeCardInst(state, "02140"), // The Necronomicon
      makeCardInst(state, "02142"), // Shadow-spawned
    ];
    for (const inv of state.investigators) inv.locationId = "02126";
    state.scenario.encounterDeck = buildEncounterDeck(state, meta.encounterSets);
    setupNotes.push("Museum Entrance in play; Exhibit Deck built (Restricted Hall shuffled in bottom 4). Hunting Horror is in the encounter deck.");
  } else if (scenarioId === "essex_county_express") {
    const engineCode = pickRandom(state, ["02175", "02176", "02177"]);
    const carPool = shuffle(state, ["02167", "02168", "02169", "02170", "02171", "02172", "02173", "02174"]);
    const chosenCars = carPool.slice(0, 6);
    const ordered = [...chosenCars, engineCode];
    state.locations = ordered.map((code, col) => {
      const l = makeLoc(state, scenarioId, code, col === 0);
      l.gridRow = 0;
      l.gridCol = col;
      return l;
    });
    for (const inv of state.investigators) inv.locationId = chosenCars[0];
    state.scenario.encounterDeck = buildEncounterDeck(state, meta.encounterSets);
    setupNotes.push("7-car Essex County Express assembled! Clear clues to unlock the car ahead; outrun the rift.");
  } else if (scenarioId === "blood_on_the_altar") {
    const village = makeLoc(state, scenarioId, "02201", true); // Village Commons
    const pairs: string[][] = [
      ["02202", "02203"], // Bishop's Brook
      ["02204", "02205"], // Burned Ruins
      ["02206", "02207"], // Osborn's General Store
      ["02208", "02209"], // Congregational Church
      ["02210", "02211"], // House in the Reeds
      ["02212", "02213"], // Schoolhouse
    ];
    const outerLocs = pairs.map((p) => makeLoc(state, scenarioId, pickRandom(state, p), false));
    // Remove 1 random outer location (5 remain in play)
    const droppedIdx = Math.floor(Math.random() * outerLocs.length);
    outerLocs.splice(droppedIdx, 1);

    // Build 5 underneath cards: Key (02215) + Hidden Chamber (02214) + 3 random encounter cards
    const enc = buildEncounterDeck(state, meta.encounterSets);
    const fillers = enc.splice(0, 3);
    const underDeck = shuffle(state, [
      makeCardInst(state, "02215"), // Key to the Chamber
      makeCardInst(state, "02214"), // The Hidden Chamber
      ...fillers,
    ]);
    outerLocs.forEach((loc, i) => {
      loc.underneathCard = underDeck[i];
    });
    state.locations = [village, ...outerLocs];
    state.scenario.setAsideEnemies = [makeEnemy(state, "02216", "")]; // Silas Bishop

    // Potential sacrifices: Zebulon, Earl + surviving allies from Campaign Log
    const potentials: CardInstance[] = [
      makeCardInst(state, "02217"), // Zebulon Whateley
      makeCardInst(state, "02218"), // Earl Sawyer
    ];
    if (state.campaignLog.flags.armitageSurvived) potentials.push(makeCardInst(state, "02040"));
    if (state.campaignLog.flags.riceRescued) potentials.push(makeCardInst(state, "02061"));
    if (state.campaignLog.flags.morganRescued) potentials.push(makeCardInst(state, "02080"));
    state.scenario.potentialSacrifices = potentials;

    if (state.campaignLog.flags.necronomiconKept) {
      setupNotes.push("The Necronomicon (Olaus Wormius Translation) can help banish Silas Bishop in Act 2!");
    }
    for (const inv of state.investigators) inv.locationId = "02201";
    state.scenario.encounterDeck = enc;
    setupNotes.push(`5 Dunwich locations placed with secret cards underneath (${potentials.length} potential sacrifices).`);
  } else if (scenarioId === "undimensioned_and_unseen") {
    const pairs: string[][] = [
      ["02242", "02243"], // Dunwich Village
      ["02244", "02245"], // Cold Spring Glen
      ["02246", "02247"], // Ten-Acre Meadow
      ["02248", "02249"], // Blasted Heath
      ["02250", "02251"], // Whateley Ruins
      ["02252", "02253"], // Devil's Hop Yard
    ];
    state.locations = pairs.map((p) => makeLoc(state, scenarioId, pickRandom(state, p), p[0] === "02242"));
    const village = state.locations.find((l) => l.id === "02242" || l.id === "02243")!;
    const coldSpring = state.locations.find((l) => l.id === "02244" || l.id === "02245")!;
    const meadow = state.locations.find((l) => l.id === "02246" || l.id === "02247")!;

    // Total Brood = 5 - sacrificedCount (min 2, max 5)
    const sacCount = state.campaignLog.sacrificedToYog?.length ?? 0;
    const totalBrood = Math.max(2, Math.min(5, 5 - Math.min(3, sacCount)));
    const allBroods = Array.from({ length: totalBrood }, () => makeEnemy(state, "02255", ""));
    // 2 start in play: Cold Spring Glen & Ten-Acre Meadow
    const b1 = allBroods.shift()!;
    b1.locationId = coldSpring.id;
    state.enemies.push(b1);
    if (allBroods.length > 0 && state.investigators.length >= 2) {
      const b2 = allBroods.shift()!;
      b2.locationId = meadow.id;
      state.enemies.push(b2);
    }
    state.scenario.broodSetAside = allBroods;
    state.scenario.setAsideCards = [
      makeCardInst(state, "02254"), // Esoteric Formula
      makeCardInst(state, "02254"),
      makeCardInst(state, "02254"),
      makeCardInst(state, "02254"),
    ];
    // Powder of Ibn Ghazi goes to lead investigator if anyone survived Dunwich
    const survivedCount = state.campaignLog.survivedDunwich?.length ?? 0;
    if (survivedCount > 0) {
      const powder = makeCardInst(state, "02219", state.leadInvestigatorId);
      powder.clues = survivedCount;
      getInvestigator(state, state.leadInvestigatorId).assets.push(powder);
      setupNotes.push(`Powder of Ibn Ghazi enters play with ${survivedCount} clue(s).`);
    }
    for (const inv of state.investigators) inv.locationId = village.id;
    state.scenario.encounterDeck = buildEncounterDeck(state, meta.encounterSets);
    setupNotes.push(`${state.enemies.length} Brood of Yog-Sothoth spawned, ${allBroods.length} set aside.`);
  } else if (scenarioId === "where_doom_awaits") {
    // Select Act 2 version based on campaign log
    const act2Code =
      state.campaignLog.flags.silasBanished
        ? "02278"
        : state.campaignLog.flags.silasDefeated
        ? "02279"
        : "02280";
    state.scenario.actDeck[1] = getBundledCard(act2Code);

    state.locations = [
      makeLoc(state, scenarioId, "02282", true), // Base of the Hill
      makeLoc(state, scenarioId, "02283", false), // Ascending Path (locked until Act 1b)
      makeLoc(state, scenarioId, "02284", false), // Sentinel Peak
    ];
    state.scenario.divergingPathsSetAside = shuffle(state, ["02285", "02286", "02287", "02288"]).map((c) =>
      makeLoc(state, scenarioId, c, false)
    );
    state.scenario.alteredPathsSetAside = shuffle(state, ["02289", "02290", "02291", "02292"]).map((c) =>
      makeLoc(state, scenarioId, c, false)
    );
    state.scenario.setAsideEnemies = [makeEnemy(state, "02293", "")]; // Seth Bishop
    const escaped = state.campaignLog.flags.broodsEscaped ?? 0;
    if (escaped > 0) {
      state.scenario.agendaDoom = Math.min(3, escaped);
      setupNotes.push(`${escaped} Brood escaped: Agenda 1a begins with ${state.scenario.agendaDoom} doom.`);
    }
    for (const inv of state.investigators) inv.locationId = "02282";
    state.scenario.encounterDeck = buildEncounterDeck(state, meta.encounterSets);
    setupNotes.push("Base of the Hill in play; Diverging & Altered Paths set aside. Investigate Base of the Hill to uncover paths!");
  } else if (scenarioId === "lost_in_time_and_space") {
    state.locations = [makeLoc(state, scenarioId, "02320", true)]; // Another Dimension
    state.scenario.setAsideLocations = [
      makeLoc(state, scenarioId, "02321", false), // The Edge of the Universe
      makeLoc(state, scenarioId, "02322", false), // Tear Through Time
    ];
    state.scenario.setAsideEnemies = [makeEnemy(state, "02323", "")]; // Yog-Sothoth
    for (const inv of state.investigators) inv.locationId = "02320";
    state.scenario.encounterDeck = buildEncounterDeck(state, meta.encounterSets);
    setupNotes.push("You stand in Another Dimension. Use the Act action to discard encounter cards and reveal Extradimensional locations!");
  }
}

export function canAdvanceDwlAct(state: GameState, code: string): { can: boolean; reason?: string } {
  const totalClues = getActiveInvestigators(state).reduce((s, i) => s + i.clues, 0);
  const numInv = state.investigators.length;

  switch (code) {
    case "02045": // Extracurricular Act 1: 3*i clues
      return totalClues >= 3 * numInv ? { can: true } : { can: false, reason: `Need ${3 * numInv} clues` };
    case "02046": // Extracurricular Act 2: control Jazz Mulligan
      return { can: false, reason: "Find & Parley \"Jazz\" Mulligan (Act action mills 5)" };
    case "02047": // Extracurricular Act 3: defeat Experiment / Dormitories / Faculty Offices objectives
      return { can: false, reason: "Use Dormitories / Faculty Offices objective or defeat The Experiment" };
    case "02066": // House Always Wins Act 1: 4*i clues
      return totalClues >= 4 * numInv ? { can: true } : { can: false, reason: `Need ${4 * numInv} clues` };
    case "02067": { // House Always Wins Act 2: 2*i clues in VIP Area
      const vipClues = getActiveInvestigators(state)
        .filter((i) => i.locationId === "02076")
        .reduce((s, i) => s + i.clues, 0);
      return vipClues >= 2 * numInv ? { can: true } : { can: false, reason: `Need ${2 * numInv} clues in VIP Area` };
    }
    case "02068":
    case "02069":
      return { can: false, reason: "Parley ally & resign from La Bella Luna / Back Alley" };
    case "02122": // Museum Act 1: 2 fixed clues
      return totalClues >= 2 ? { can: true } : { can: false, reason: "Need 2 clues (or break door at Museum Entrance)" };
    case "02123":
    case "02124":
      return { can: false, reason: "Enter Exhibit Hall (Restricted Hall)" };
    case "02125": {
      const rh = getLocation(state, "02137");
      return rh && rh.revealed && rh.clues === 0
        ? { can: true }
        : { can: false, reason: "Clear all clues in Restricted Hall" };
    }
    case "02165":
      return { can: false, reason: "Reach the Engine Car" };
    case "02166": {
      const eng = state.locations.find((l) => l.id === "02175" || l.id === "02176" || l.id === "02177");
      return eng && eng.revealed && eng.clues === 0
        ? { can: true }
        : { can: false, reason: "Clear all clues in the Engine Car" };
    }
    case "02199":
      return { can: false, reason: "Find the Key & enter The Hidden Chamber" };
    case "02200": {
      const hc = getLocation(state, "02214");
      return hc && hc.revealed && hc.clues === 0
        ? { can: true }
        : { can: false, reason: "Defeat Silas Bishop OR clear clues from Hidden Chamber" };
    }
    case "02240": {
      const wrClues = getActiveInvestigators(state)
        .filter((i) => i.locationId === "02250" || i.locationId === "02251")
        .reduce((s, i) => s + i.clues, 0);
      return wrClues >= 2 * numInv ? { can: true } : { can: false, reason: `Need ${2 * numInv} clues at Whateley Ruins` };
    }
    case "02241": {
      const rem =
        state.enemies.filter((e) => e.card.canonicalCode === "02255").length +
        (state.scenario.broodSetAside?.length ?? 0);
      return rem === 0 ? { can: true } : { can: false, reason: `${rem} Brood remaining` };
    }
    case "02277":
      return totalClues >= 2 * numInv ? { can: true } : { can: false, reason: `Need ${2 * numInv} clues` };
    case "02278":
    case "02279":
    case "02280":
      return { can: false, reason: "Enter Sentinel Peak" };
    case "02281": {
      const spClues = getActiveInvestigators(state)
        .filter((i) => i.locationId === "02284")
        .reduce((s, i) => s + i.clues, 0);
      return spClues >= 2 * numInv ? { can: true } : { can: false, reason: `Need ${2 * numInv} clues at Sentinel Peak` };
    }
    case "02316":
      return totalClues >= 2 * numInv ? { can: true } : { can: false, reason: `Need ${2 * numInv} clues` };
    case "02317":
      return { can: false, reason: "Enter The Edge of the Universe" };
    case "02318": {
      const edgeClues = getActiveInvestigators(state)
        .filter((i) => i.locationId === "02321")
        .reduce((s, i) => s + i.clues, 0);
      return edgeClues >= 3 * numInv ? { can: true } : { can: false, reason: `Need ${3 * numInv} clues at Edge of the Universe` };
    }
    case "02319":
      return { can: false, reason: "Resign from Tear Through Time (spend 2 clues)" };
    default:
      return { can: false };
  }
}

export function advanceDwlAct(
  state: GameState,
  code: string,
  hooks: DwlHooks,
  continuation?: Continuation
): boolean {
  const act = getCurrentAct(state);
  if (!act) return false;
  const lead = getInvestigator(state, state.leadInvestigatorId);

  switch (code) {
    case "02045": {
      // Extracurricular Act 1 -> shuffle discard + Jazz Mulligan into encounter deck
      const jazzIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "02060");
      const toShuffle = [...state.scenario.encounterDiscard];
      if (jazzIdx !== -1) toShuffle.push(state.scenario.setAsideCards.splice(jazzIdx, 1)[0]);
      state.scenario.encounterDiscard = [];
      state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...toShuffle]);
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 1b — The Head Janitor",
        body: ["\"Jazz\" Mulligan knows where Professor Rice went! Shuffle the encounter discard pile and \"Jazz\" Mulligan into the encounter deck."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02046": {
      // Extracurricular Act 2 -> put Alchemy Labs in play, spawn The Experiment if Agenda 1/2
      hooks.putLocationIntoPlay(state, "02057", false);
      const agStage = getCurrentAgenda(state)?.stage ?? 1;
      if (agStage <= 2) {
        const expIdx = state.scenario.setAsideEnemies.findIndex((e) => e.card.canonicalCode === "02058");
        const expCard = expIdx !== -1 ? state.scenario.setAsideEnemies.splice(expIdx, 1)[0].card : getBundledCard("02058");
        hooks.spawnEnemyFromCard(state, expCard, lead, { overrideLocationId: "02057" });
      }
      if (state.completedScenarios.includes("the_house_always_wins")) {
        const alc = getLocation(state, "02057");
        const cIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "02059");
        if (alc && cIdx !== -1) alc.attachments.push(state.scenario.setAsideCards.splice(cIdx, 1)[0]);
      }
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 2b — The Experiment Is Loose!",
        body: ["Alchemy Labs is put into play! The Experiment breaks free inside the lab."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02047": {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R3");
      return true;
    }
    case "02066": {
      // House Always Wins Act 1 -> Darkened Hall in play, discard until Criminal -> spawn
      hooks.putLocationIntoPlay(state, "02074", false);
      if (state.scenario.agendaIndex === 0) {
        let found: CardInstance | null = null;
        while (state.scenario.encounterDeck.length > 0) {
          const top = state.scenario.encounterDeck.shift()!;
          if (top.card.type_code === "enemy" && hasTrait(top.card.traits, "Criminal")) {
            found = top;
            break;
          }
          state.scenario.encounterDiscard.push(top);
        }
        if (found) hooks.spawnEnemyFromCard(state, found.card, lead, { overrideLocationId: "02074" });
      }
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 1b — High Roller",
        body: ["The back room opens! Darkened Hall is now in play."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02067": {
      const extraDone = state.completedScenarios.includes("extracurricular_activity");
      if (!extraDone) {
        const vip = hooks.putLocationIntoPlay(state, "02076", true);
        const mIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "02080");
        if (vip && mIdx !== -1) vip.attachments.push(state.scenario.setAsideCards.splice(mIdx, 1)[0]);
        state.scenario.actDeck[2] = getBundledCard("02068");
      } else {
        const bar = getLocation(state, "02072");
        const pIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "02079");
        if (bar && pIdx !== -1) bar.attachments.push(state.scenario.setAsideCards.splice(pIdx, 1)[0]);
        state.scenario.actDeck[2] = getBundledCard("02069");
      }
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: extraDone ? "Act 2b — Empty VIP Room" : "Act 2b — Dr. Morgan's Fate",
        body: [
          extraDone
            ? "The VIP room is stained with blood—Dr. Morgan is gone! Peter Clover awaits in the Clover Club Bar."
            : "Dr. Francis Morgan sits entranced in the VIP Area. Parley him to break his daze and resign!",
        ],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02122": {
      // Museum Act 1 -> Reveal Museum Halls + add Adam Lynch (if spent clues)
      const halls = getLocation(state, "02127");
      if (halls) halls.revealed = true;
      const adamIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "02139");
      if (adamIdx !== -1) {
        const adam = state.scenario.setAsideCards.splice(adamIdx, 1)[0];
        adam.controllerId = lead.id;
        lead.assets.push(adam);
      }
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 1b — Gaining Entrance",
        body: ["Adam Lynch lets you inside the Museum Halls! Spend clues at Museum Halls to uncover Exhibit Halls."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02123":
    case "02124": {
      // Entered Restricted Hall -> bring Hunting Horror into Restricted Hall
      spawnOrMoveHuntingHorror(state, hooks, "02137");
      if (code === "02124") {
        const hIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "02138");
        if (hIdx !== -1) {
          const harold = state.scenario.setAsideCards.splice(hIdx, 1)[0];
          harold.controllerId = lead.id;
          lead.assets.push(harold);
        }
      }
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 2b — The Restricted Hall",
        body: ["The Hunting Horror descends upon the Restricted Hall! Clear its clues to claim the Necronomicon."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02125": {
      state.pendingPrompt = {
        type: "choose_option",
        id: allocUid(state, "opt"),
        investigatorId: lead.id,
        title: "Act 3b — The Necronomicon",
        body: "You hold the Olaus Wormius translation of the Necronomicon. What do you do with it?",
        options: [
          { id: "R1", label: "Destroy the tome (→ R1)", description: "Record destroyed • +2 XP bonus" },
          { id: "R2", label: "Keep the tome safe (→ R2)", description: "Add The Necronomicon story asset to Lead's deck • +1 Elder Thing token" },
        ],
        purpose: "museum_necronomicon_choice",
      };
      return true;
    }
    case "02165": {
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "choose_option",
        id: allocUid(state, "opt"),
        investigatorId: lead.id,
        title: "Act 1b — Wings of Steam",
        body: "A winged creature of scalding steam swoops over the Engine Car!",
        options: [
          { id: "agility", label: "Test Agility (3) to dodge", description: "Fail → 1 mental trauma" },
          { id: "combat", label: "Test Combat (3) to endure", description: "Fail → 1 physical trauma" },
        ],
        purpose: "essex_wings_of_steam",
      };
      return true;
    }
    case "02166": {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R1");
      return true;
    }
    case "02199": {
      // Blood on the Altar Act 1 -> Reveal all locations, move all clues to Hidden Chamber, spawn Silas Bishop
      let allClues = 0;
      for (const l of state.locations) {
        l.revealed = true;
        if (l.id !== "02214") {
          allClues += l.clues;
          l.clues = 0;
        }
      }
      for (const i of getActiveInvestigators(state)) {
        allClues += i.clues;
        i.clues = 0;
      }
      const hc = getLocation(state, "02214");
      if (hc) hc.clues = Math.max(2, allClues);
      const sbIdx = state.scenario.setAsideEnemies.findIndex((e) => e.card.canonicalCode === "02216");
      const sbCard = sbIdx !== -1 ? state.scenario.setAsideEnemies.splice(sbIdx, 1)[0].card : getBundledCard("02216");
      hooks.spawnEnemyFromCard(state, sbCard, lead, { overrideLocationId: "02214" });
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 1b — What Was Hidden",
        body: ["Silas Bishop—twisted beyond recognition—lurks inside The Hidden Chamber! Defeat Silas Bishop or clear all clues in the chamber to banish him."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02200": {
      const hasNecro = state.investigators.some((i) => i.assets.some((a) => a.card.canonicalCode === "02140"));
      state.pendingPrompt = hooks.buildResolutionPrompt(state, hasNecro ? "R2" : "R3");
      return true;
    }
    case "02240": {
      // Undimensioned Act 1 -> give each investigator 1 Esoteric Formula
      for (const inv of getActiveInvestigators(state)) {
        const fIdx = (state.scenario.setAsideCards ?? []).findIndex((c) => c.card.canonicalCode === "02254");
        const formula = fIdx !== -1 ? state.scenario.setAsideCards.splice(fIdx, 1)[0] : makeCardInst(state, "02254", inv.id);
        formula.controllerId = inv.id;
        inv.assets.push(formula);
      }
      if (!state.campaignLog.flags.armitageSurvived) {
        hooks.placeDoomOnAgenda(state, 1, false);
      }
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 1b — Obtaining the Formula",
        body: ["Each investigator puts an Esoteric Formula into play! Lure clues onto the Brood of Yog-Sothoth and strike them down with the Formula."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02241": {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R2");
      return true;
    }
    case "02277": {
      for (const l of state.locations) l.clues = 0;
      const asc = getLocation(state, "02283");
      if (asc) asc.revealed = true;
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 1b — A Sacrifice Made",
        body: ["The veil masking the upper hill dissolves. Ascending Path is revealed!"],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02278":
    case "02279":
    case "02280": {
      if (code !== "02278") {
        const sIdx = state.scenario.setAsideEnemies.findIndex((e) => e.card.canonicalCode === "02293");
        const sCard = sIdx !== -1 ? state.scenario.setAsideEnemies.splice(sIdx, 1)[0].card : getBundledCard("02293");
        const seth = hooks.spawnEnemyFromCard(state, sCard, lead, { overrideLocationId: "02284" });
        if (seth && code === "02280") {
          seth.damage = state.investigators.length;
        }
      }
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 2b — The Summit",
        body: [
          code === "02278"
            ? "Your banishing of Silas Bishop keeps Seth Bishop from blocking the summit!"
            : "Seth Bishop awaits atop Sentinel Peak!",
        ],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02281": {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R1");
      return true;
    }
    case "02316": {
      hooks.putLocationIntoPlay(state, "02321", false); // The Edge of the Universe
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 1b — The Nexus of Dimensions",
        body: ["The Edge of the Universe materializes! You need 2 clues to step onto it."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02317": {
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 2b — The World's Edge",
        body: ["Gather clues at The Edge of the Universe to mend the tear between worlds."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02318": {
      // Remove Edge of the Universe, put Tear Through Time into play
      const another = getLocation(state, "02320");
      for (const inv of getActiveInvestigators(state)) {
        if (inv.locationId === "02321" && another) inv.locationId = another.id;
      }
      state.locations = state.locations.filter((l) => l.id !== "02321");
      hooks.putLocationIntoPlay(state, "02322", true); // Tear Through Time
      state.scenario.actIndex += 1;
      state.pendingPrompt = {
        type: "story",
        id: allocUid(state, "act"),
        title: "Act 3b — Mending the Tear",
        body: ["Tear Through Time opens! Spend 2 clues there to resign and escape."],
        buttonLabel: "Continue",
        kind: "act",
        card: act,
        continuation,
      };
      return true;
    }
    case "02319": {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R1");
      return true;
    }
    default:
      return false;
  }
}

export function spawnOrMoveHuntingHorror(state: GameState, hooks: DwlHooks, locationId: string): void {
  const existing = state.enemies.find((e) => e.card.canonicalCode === "02141");
  if (existing) {
    existing.locationId = locationId;
    existing.exhausted = false;
    addLog(state, "mythos", `Hunting Horror moves to ${getLocation(state, locationId)?.card.name || locationId}, ready!`);
    return;
  }
  let hhCard: CardInstance["card"] | undefined;
  const vIdx = (state.scenario.voidEnemies ?? []).findIndex((e) => e.card.canonicalCode === "02141");
  if (vIdx !== -1) {
    const [e] = state.scenario.voidEnemies!.splice(vIdx, 1);
    hhCard = e.card;
    const spawned = hooks.spawnEnemyFromCard(state, hhCard, getInvestigator(state, state.leadInvestigatorId), {
      overrideLocationId: locationId,
    });
    if (spawned) {
      spawned.attachments = e.attachments ? [...e.attachments] : [];
      attachOrPumpShadowSpawned(state, spawned);
    }
    return;
  }
  const dIdx = state.scenario.encounterDeck.findIndex((c) => c.card.canonicalCode === "02141");
  if (dIdx !== -1) {
    hhCard = state.scenario.encounterDeck.splice(dIdx, 1)[0].card;
    state.scenario.encounterDeck = shuffle(state, state.scenario.encounterDeck);
  } else {
    const discIdx = state.scenario.encounterDiscard.findIndex((c) => c.card.canonicalCode === "02141");
    if (discIdx !== -1) {
      hhCard = state.scenario.encounterDiscard.splice(discIdx, 1)[0].card;
    }
  }
  if (!hhCard) hhCard = getBundledCard("02141");
  const spawned = hooks.spawnEnemyFromCard(state, hhCard, getInvestigator(state, state.leadInvestigatorId), {
    overrideLocationId: locationId,
  });
  if (spawned) attachOrPumpShadowSpawned(state, spawned);
}

export function attachOrPumpShadowSpawned(state: GameState, enemy: EnemyInstance): void {
  if (!enemy.attachments) enemy.attachments = [];
  const ss = enemy.attachments.find((a) => a.card.canonicalCode === "02142");
  if (ss) {
    ss.resources += 1;
    addLog(state, "mythos", `Shadow-spawned gains +1 resource (now ${ss.resources}).`);
    return;
  }
  const sIdx = state.scenario.setAsideCards.findIndex((c) => c.card.canonicalCode === "02142");
  if (sIdx !== -1) {
    const card = state.scenario.setAsideCards.splice(sIdx, 1)[0];
    card.resources = 0;
    enemy.attachments.push(card);
    addLog(state, "mythos", "Shadow-spawned attaches to Hunting Horror.");
  }
}

export function putExtradimensionalLocationIntoPlay(
  state: GameState,
  card: CardInstance["card"]
): LocationInstance {
  const existing = state.locations.find((l) => l.id === card.code);
  if (existing) return existing;
  const col = state.scenario.dynamicGridNextCol ?? 3;
  state.scenario.dynamicGridNextCol = col + 1;
  const loc: LocationInstance = {
    id: card.code,
    card,
    revealed: true,
    clues: card.clues_fixed ? (card.clues ?? 0) : (card.clues ?? 0) * state.investigators.length,
    doom: 0,
    shroudModifier: 0,
    gridRow: 2,
    gridCol: col % 4,
    attachments: [],
    usedThisGame: false,
    usedThisTurn: false,
    usedByInvIds: [],
    dynamicConnections: ["02320"],
  };
  state.locations.push(loc);
  const another = getLocation(state, "02320");
  if (another) {
    if (!another.dynamicConnections) another.dynamicConnections = [];
    if (!another.dynamicConnections.includes(loc.id)) another.dynamicConnections.push(loc.id);
  }
  addLog(state, "mythos", `${card.name} materializes, connected to Another Dimension!`);
  return loc;
}

export function resolveDwlAgendaAdvance(
  state: GameState,
  scenarioId: ScenarioId,
  stage: number,
  hooks: DwlHooks
): boolean {
  const lead = getInvestigator(state, state.leadInvestigatorId);

  if (scenarioId === "extracurricular_activity") {
    if (stage === 1) {
      for (const inv of getActiveInvestigators(state)) {
        const h = inv.discard.length >= 10 ? 2 : inv.discard.length >= 5 ? 1 : 0;
        if (h > 0) hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: h, directDamage: 0, directHorror: 0, sourceName: "Something Stirs", isEnemyAttack: false });
      }
      if (state.completedScenarios.includes("the_house_always_wins") && state.scenario.agendaIndex === 1) {
        // Skip to 2b directly
        state.scenario.agendaIndex = Math.min(2, state.scenario.agendaDeck.length - 1);
        resolveDwlAgendaAdvance(state, scenarioId, 2, hooks);
      }
      return true;
    }
    if (stage === 2) {
      hooks.putLocationIntoPlay(state, "02052", false);
      const exp = state.enemies.find((e) => e.card.canonicalCode === "02058");
      if (exp) {
        hooks.moveEnemyOneStep(state, exp, "02052");
      } else {
        const sIdx = state.scenario.setAsideEnemies.findIndex((e) => e.card.canonicalCode === "02058");
        const c = sIdx !== -1 ? state.scenario.setAsideEnemies.splice(sIdx, 1)[0].card : getBundledCard("02058");
        hooks.spawnEnemyFromCard(state, c, lead, { overrideLocationId: "02056" });
      }
      return true;
    }
    if (stage === 3) {
      for (const inv of getActiveInvestigators(state)) {
        hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 3, directDamage: 0, directHorror: 0, sourceName: "Not Fast Enough", isEnemyAttack: false });
      }
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R4");
      return true;
    }
  }

  if (scenarioId === "the_house_always_wins") {
    if (stage === 1) {
      state.scenario.cheated = true;
      if (state.completedScenarios.includes("extracurricular_activity") && state.scenario.agendaIndex === 1) {
        state.scenario.agendaIndex = Math.min(2, state.scenario.agendaDeck.length - 1);
        resolveDwlAgendaAdvance(state, scenarioId, 2, hooks);
      }
      return true;
    }
    if (stage === 2) {
      // Shuffle Hideous Abominations + Striking Fear + discard into encounter deck; spawn 1 Abomination at Lounge
      const extra = buildEncounterDeck(state, ["hideous_abominations", "striking_fear"]);
      const abomIdx = extra.findIndex((c) => c.card.type_code === "enemy" && hasTrait(c.card.traits, "Abomination"));
      if (abomIdx !== -1) {
        const [abom] = extra.splice(abomIdx, 1);
        hooks.spawnEnemyFromCard(state, abom.card, lead, { overrideLocationId: "02071" });
      }
      state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...state.scenario.encounterDiscard, ...extra]);
      state.scenario.encounterDiscard = [];
      for (const inv of getActiveInvestigators(state)) {
        if (inv.locationId === "02070") inv.locationId = "02071";
      }
      state.locations = state.locations.filter((l) => l.id !== "02070");
      addLog(state, "mythos", "Sudden Chaos! Abominations erupt inside Clover Club Lounge. La Bella Luna collapses!");
      return true;
    }
    if (stage === 3) {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R4");
      return true;
    }
  }

  if (scenarioId === "the_miskatonic_museum") {
    if (stage === 1 || stage === 2) {
      const hh = state.enemies.find((e) => e.card.canonicalCode === "02141");
      if (hh) hh.doom += 1;
      else spawnOrMoveHuntingHorror(state, hooks, "02127");
      state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...state.scenario.encounterDiscard]);
      state.scenario.encounterDiscard = [];
      return true;
    }
    if (stage === 3) {
      for (const inv of getActiveInvestigators(state)) inv.physicalTrauma += 1;
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "no_resolution");
      return true;
    }
  }

  if (scenarioId === "essex_county_express") {
    if (stage === 5) {
      for (const inv of getActiveInvestigators(state)) inv.mentalTrauma += 1;
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R2");
      return true;
    }
    const removeCount = stage >= 3 ? 2 : 1;
    const sorted = [...state.locations].sort((a, b) => a.gridCol - b.gridCol);
    const toRemove = sorted.slice(0, removeCount);
    for (const loc of toRemove) {
      if (loc.clues === 0 && (loc.card.victory ?? 0) > 0) {
        state.scenario.victoryDisplay.push({ code: loc.card.code, name: loc.card.name, victory: loc.card.victory!, type_code: "location", card: loc.card });
      }
      for (const inv of getActiveInvestigators(state)) {
        if (inv.locationId === loc.id) {
          inv.eliminated = true;
          inv.eliminatedReason = "defeated_horror";
          addLog(state, "damage", `${inv.name} is sucked into the rift along with ${loc.card.name}!`);
        }
      }
      state.enemies = state.enemies.filter((e) => e.locationId !== loc.id);
      state.locations = state.locations.filter((l) => l.id !== loc.id);
      addLog(state, "mythos", `${loc.card.name} is swallowed by the tear in reality!`);
    }
    for (const inv of getActiveInvestigators(state)) inv.clues = 0;
    if (getActiveInvestigators(state).length === 0) {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R2");
    }
    return true;
  }

  if (scenarioId === "blood_on_the_altar") {
    if (stage === 1 || stage === 2) {
      const pots = state.scenario.potentialSacrifices ?? [];
      const minCount = stage === 1 ? 3 : 2;
      if (pots.length >= minCount) {
        const idx = Math.floor(Math.random() * pots.length);
        const [sac] = pots.splice(idx, 1);
        if (!state.scenario.sacrificedCards) state.scenario.sacrificedCards = [];
        state.scenario.sacrificedCards.push(sac);
        addLog(state, "mythos", `${sac.card.name} vanishes into the night—placed under the agenda deck!`);
      }
      return true;
    }
    if (stage === 3) {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R4");
      return true;
    }
  }

  if (scenarioId === "undimensioned_and_unseen") {
    if (stage === 1 || stage === 2) {
      state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...state.scenario.encounterDiscard]);
      state.scenario.encounterDiscard = [];
      const setAside = state.scenario.broodSetAside ?? [];
      if (setAside.length > 0) {
        const brood = setAside.shift()!;
        const loc = stage === 2 ? getLocation(state, lead.locationId)! : pickRandom(state, state.locations);
        brood.locationId = loc.id;
        state.enemies.push(brood);
        addLog(state, "mythos", `A Brood of Yog-Sothoth spawns at ${loc.card.name}!`);
      }
      return true;
    }
    if (stage === 3) {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R1");
      return true;
    }
  }

  if (scenarioId === "where_doom_awaits") {
    if (stage === 1) {
      state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...state.scenario.encounterDiscard]);
      state.scenario.encounterDiscard = [];
      return true;
    }
    if (stage === 2) {
      state.pendingPrompt = hooks.buildResolutionPrompt(state, "R2");
      return true;
    }
  }

  if (scenarioId === "lost_in_time_and_space") {
    if (stage === 1 || stage === 2) {
      state.scenario.encounterDeck = shuffle(state, [...state.scenario.encounterDeck, ...state.scenario.encounterDiscard]);
      state.scenario.encounterDiscard = [];
      discardUntilLocationAndEnter(state, lead, hooks, false);
      if (stage === 1 && state.campaignLog.flags.studentsFailed) {
        for (const inv of getActiveInvestigators(state)) {
          hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 1, directDamage: 0, directHorror: 0, sourceName: "Familiar Echoes", isEnemyAttack: false });
        }
      }
      return true;
    }
    if (stage === 3) {
      const yIdx = state.scenario.setAsideEnemies.findIndex((e) => e.card.canonicalCode === "02323");
      const yCard = yIdx !== -1 ? state.scenario.setAsideEnemies.splice(yIdx, 1)[0].card : getBundledCard("02323");
      const dest = getLocation(state, "02321") ? "02321" : "02320";
      hooks.spawnEnemyFromCard(state, yCard, lead, { overrideLocationId: dest });
      addLog(state, "mythos", "YOG-SOTHOTH MANIFESTS ACROSS TIME AND SPACE!");
      return true;
    }
    if (stage === 4) {
      // Yog-Sothoth attacks everyone, flip back to 4a!
      state.scenario.agendaIndex = 3;
      const yog = state.enemies.find((e) => e.card.canonicalCode === "02323");
      if (yog) {
        for (const inv of getActiveInvestigators(state)) {
          hooks.executeEnemyAttack(state, yog, inv, { type: "none" }, false);
        }
      }
      return true;
    }
  }

  return false;
}

export function discardUntilLocationAndEnter(
  state: GameState,
  inv: InvestigatorState,
  hooks: DwlHooks,
  moveThere = true
): LocationInstance | null {
  while (state.scenario.encounterDeck.length > 0) {
    const top = state.scenario.encounterDeck.shift()!;
    if (top.card.type_code === "location") {
      const loc = putExtradimensionalLocationIntoPlay(state, top.card);
      if (moveThere) hooks.moveInvestigatorToLocation(state, inv, loc.id);
      return loc;
    }
    hooks.discardEncounterCard(state, top);
  }
  return null;
}

export function resolveDwlTreachery(
  state: GameState,
  inv: InvestigatorState,
  enc: CardInstance,
  continuation: Continuation,
  hooks: DwlHooks
): boolean {
  const code = enc.card.canonicalCode || enc.card.code;

  // Lost in Time & Space Extradimensional locations drawn from encounter deck
  if (["02324", "02325", "02326", "02327", "02328"].includes(code)) {
    putExtradimensionalLocationIntoPlay(state, enc.card);
    if (code === "02324") {
      const next = hooks.drawEncounterCard(state);
      if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
    } else if (code === "02325") {
      hooks.discardRandomFromHand(state, inv);
    } else if (code === "02326") {
      inv.resources = Math.max(0, inv.resources - 2);
    }
    return true;
  }

  // Helpless Passenger (02179) drawn from Essex encounter deck
  if (code === "02179") {
    const cur = getLocation(state, inv.locationId);
    const left = cur ? state.locations.find((l) => l.gridCol === cur.gridCol - 1) : undefined;
    const dest = left ?? cur;
    if (dest) dest.attachments.push(enc);
    addLog(state, "mythos", `Helpless Passenger enters play at ${dest?.card.name || "train"}. SURGE!`);
    const next = hooks.drawEncounterCard(state);
    if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
    return true;
  }

  // Shadow-spawned (02142)
  if (code === "02142") {
    const hh = state.enemies.find((e) => e.card.canonicalCode === "02141");
    if (hh) attachOrPumpShadowSpawned(state, hh);
    else hooks.discardEncounterCard(state, enc);
    return true;
  }

  switch (code) {
    case "02081": { // Something in the Drinks (Surge)
      hooks.discardEncounterCard(state, enc);
      for (const i of getActiveInvestigators(state)) {
        if (i.hadDrink) i.actionsRemaining = Math.max(0, i.actionsRemaining - 1);
      }
      const next = hooks.drawEncounterCard(state);
      if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      return true;
    }
    case "02082": { // Arousing Suspicions
      hooks.discardEncounterCard(state, enc);
      let placed = false;
      for (const e of state.enemies) {
        if (e.locationId === inv.locationId && hasTrait(e.card.traits, "Criminal")) {
          e.doom += 1;
          placed = true;
        }
      }
      if (!placed) inv.resources = Math.max(0, inv.resources - 2);
      return true;
    }
    case "02083": { // Visions of Futures Past: Willpower (5), mill 1 per failBy
      hooks.discardEncounterCard(state, enc);
      hooks.startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: 5,
        difficultyLabel: "Visions of Futures Past (Willpower 5)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Visions of Futures Past", failPerPointKind: "mill_deck" },
        continuation,
      });
      return true;
    }
    case "02084": { // Beyond the Veil (Surge)
      if (!inv.threatArea.some((t) => t.card.canonicalCode === "02084")) {
        inv.threatArea.push({ uid: enc.uid, card: enc.card, investigatorId: inv.id, clues: 0, resources: 0, horror: 0, damage: 0, doom: 0, usedThisRound: 0 });
        addLog(state, "mythos", `Beyond the Veil enters ${inv.name}'s threat area! (10 dmg if deck empties)`);
      } else {
        hooks.discardEncounterCard(state, enc);
      }
      const next = hooks.drawEncounterCard(state);
      if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      return true;
    }
    case "02085": { // Light of Aforgomon (Peril): attach to agenda or act
      if (!state.scenario.agendaAttachments) state.scenario.agendaAttachments = [];
      state.scenario.agendaAttachments.push(enc);
      addLog(state, "mythos", "Light of Aforgomon attaches to the Agenda — all damage & horror are direct!");
      return true;
    }
    case "02088": // Unhallowed Country
    case "02092": // Cursed Luck
    case "02221": { // Psychopomp's Song (Surge)
      inv.threatArea.push({ uid: enc.uid, card: enc.card, investigatorId: inv.id, clues: 0, resources: 0, horror: 0, damage: 0, doom: 0, usedThisRound: 0 });
      addLog(state, "mythos", `${enc.card.name} enters ${inv.name}'s threat area.`);
      if (code === "02221") {
        const next = hooks.drawEncounterCard(state);
        if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      }
      return true;
    }
    case "02089": // Sordid and Silent
    case "02102": { // Arcane Barrier
      const loc = getLocation(state, inv.locationId);
      if (loc) loc.attachments.push(enc);
      else hooks.discardEncounterCard(state, enc);
      addLog(state, "mythos", `${enc.card.name} attaches to ${loc?.card.name || "location"}.`);
      return true;
    }
    case "02091": { // Eager for Death
      hooks.discardEncounterCard(state, enc);
      const diff = 2 + inv.damage;
      hooks.startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: diff,
        difficultyLabel: `Eager for Death (Willpower ${diff})`,
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Eager for Death" },
        continuation,
      });
      return true;
    }
    case "02093": { // Twist of Fate
      hooks.discardEncounterCard(state, enc);
      const tok = state.chaosBag[Math.floor(Math.random() * state.chaosBag.length)];
      if (tok === "skull" || tok === "cultist" || tok === "tablet" || tok === "elder_thing" || tok === "auto_fail") {
        hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 2, directDamage: 0, directHorror: 0, sourceName: "Twist of Fate", isEnemyAttack: false, continuation });
      } else if (tok !== "+1" && tok !== "elder_sign") {
        hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 1, horror: 0, directDamage: 0, directHorror: 0, sourceName: "Twist of Fate", isEnemyAttack: false, continuation });
      } else {
        addLog(state, "mythos", `Twist of Fate reveals [${tok}] — nothing happens!`);
      }
      return true;
    }
    case "02096": { // Altered Beast
      const abom = state.enemies.find((e) => hasTrait(e.card.traits, "Abomination"));
      if (!abom) {
        hooks.discardEncounterCard(state, enc);
        const next = hooks.drawEncounterCard(state);
        if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      } else {
        abom.damage = 0;
        if (!abom.attachments) abom.attachments = [];
        abom.attachments.push(enc);
        addLog(state, "mythos", `Altered Beast heals and attaches to ${abom.card.name}!`);
      }
      return true;
    }
    case "02099": { // Hunted Down
      hooks.discardEncounterCard(state, enc);
      const criminals = state.enemies.filter((e) => !e.engagedWith && hasTrait(e.card.traits, "Criminal"));
      if (criminals.length === 0) {
        const next = hooks.drawEncounterCard(state);
        if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      } else {
        for (const c of criminals) {
          hooks.moveEnemyOneStep(state, c, inv.locationId);
          if (c.locationId === inv.locationId && !isAloof(c, state)) {
            c.engagedWith = inv.id;
            hooks.executeEnemyAttack(state, c, inv, { type: "none" }, false);
          }
        }
      }
      return true;
    }
    case "02100": { // Pushed into the Beyond
      hooks.discardEncounterCard(state, enc);
      const nonStory = inv.assets.filter((a) => a.ownerId !== "scenario" && !a.card.permanent);
      if (nonStory.length > 0) {
        const chosen = nonStory[0];
        inv.assets = inv.assets.filter((a) => a.uid !== chosen.uid);
        inv.deck = shuffle(state, [...inv.deck, chosen]);
        const milled = hooks.millPlayerDeck(state, inv, 3);
        if (milled.some((c) => c.card.name === chosen.card.name)) {
          hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 2, directDamage: 0, directHorror: 0, sourceName: "Pushed into the Beyond", isEnemyAttack: false, continuation });
        }
      }
      return true;
    }
    case "02101": { // Terror from Beyond
      hooks.discardEncounterCard(state, enc);
      const count = (state.scenario.terrorFromBeyondCountThisPhase ?? 0) + 1;
      state.scenario.terrorFromBeyondCountThisPhase = count;
      state.pendingPrompt = {
        type: "choose_option",
        id: allocUid(state, "opt"),
        investigatorId: inv.id,
        title: "Terror from Beyond (Peril)",
        body: count > 1 ? "Choose a card type to discard from every hand (2nd copy!):" : "Choose a card type to discard from every investigator's hand:",
        card: enc.card,
        options: [
          { id: "asset", label: "Discard all Assets from hand" },
          { id: "event", label: "Discard all Events from hand" },
          { id: "skill", label: "Discard all Skills from hand" },
        ],
        purpose: "terror_from_beyond",
        continuation,
      };
      return true;
    }
    case "02143": { // Stalked in the Dark
      hooks.discardEncounterCard(state, enc);
      const hh = state.enemies.find((e) => e.card.canonicalCode === "02141");
      if (hh) {
        hh.locationId = inv.locationId;
        hh.exhausted = false;
        hh.engagedWith = inv.id;
        for (const i of getActiveInvestigators(state).filter((x) => x.locationId === inv.locationId)) {
          hooks.executeEnemyAttack(state, hh, i, { type: "none" }, false);
        }
      } else {
        const next = hooks.drawEncounterCard(state);
        if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      }
      return true;
    }
    case "02144": { // Passage into the Veil
      hooks.discardEncounterCard(state, enc);
      const hhHere = state.enemies.some((e) => e.card.canonicalCode === "02141" && e.locationId === inv.locationId);
      hooks.startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: hhHere ? 5 : 3,
        difficultyLabel: `Passage into the Veil (Willpower ${hhHere ? 5 : 3})`,
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Passage into the Veil" },
        continuation,
      });
      return true;
    }
    case "02145": { // Ephemeral Exhibits
      hooks.discardEncounterCard(state, enc);
      hooks.startSkillTest(state, {
        investigatorId: inv.id,
        skill: "intellect",
        difficulty: 3,
        difficultyLabel: "Ephemeral Exhibits (Intellect 3)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Ephemeral Exhibits", failPerPointKind: "lose_action" },
        continuation,
      });
      return true;
    }
    case "02146": { // Slithering Behind You
      hooks.discardEncounterCard(state, enc);
      const hh = state.enemies.find((e) => e.card.canonicalCode === "02141");
      if (hh) hh.doom += 1;
      else spawnOrMoveHuntingHorror(state, hooks, inv.locationId);
      return true;
    }
    case "02178": { // Across Space and Time
      hooks.discardEncounterCard(state, enc);
      hooks.millPlayerDeck(state, inv, 3);
      return true;
    }
    case "02180": { // Claws of Steam
      hooks.discardEncounterCard(state, enc);
      hooks.startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: 3,
        difficultyLabel: "Claws of Steam (Willpower 3)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Claws of Steam" },
        continuation,
      });
      return true;
    }
    case "02181": { // Broken Rails
      hooks.discardEncounterCard(state, enc);
      for (const i of getActiveInvestigators(state).filter((x) => x.locationId === inv.locationId)) {
        i.actionsRemaining = Math.max(0, i.actionsRemaining - 1);
        if (i.damage >= 4 && i.assets.length > 0) {
          i.assets.shift();
          addLog(state, "mythos", `Broken Rails discards an asset from ${i.name}.`);
        }
      }
      return true;
    }
    case "02220": { // Kidnapped!
      hooks.discardEncounterCard(state, enc);
      hooks.startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        alternateSkills: ["willpower", "agility"],
        difficulty: 4,
        difficultyLabel: "Kidnapped! (4)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Kidnapped!" },
        continuation,
      });
      return true;
    }
    case "02222": { // Strange Signs
      hooks.discardEncounterCard(state, enc);
      hooks.startSkillTest(state, {
        investigatorId: inv.id,
        skill: "intellect",
        difficulty: 3,
        difficultyLabel: "Strange Signs (Intellect 3)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Strange Signs" },
        continuation,
      });
      return true;
    }
    case "02223": { // Rotting Remains (DWL copy)
      hooks.discardEncounterCard(state, enc);
      hooks.startSkillTest(state, {
        investigatorId: inv.id,
        skill: "willpower",
        difficulty: 3,
        difficultyLabel: "Rotting Remains (Willpower 3)",
        context: { kind: "treachery", sourceCardCode: code, sourceName: "Rotting Remains", failPerPointKind: "horror" },
        continuation,
      });
      return true;
    }
    case "02256": { // Towering Beasts
      const brood = state.enemies.find((e) => e.card.canonicalCode === "02255");
      if (brood) {
        if (!brood.attachments) brood.attachments = [];
        brood.attachments.push(enc);
        if (brood.locationId === inv.locationId) {
          hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 1, horror: 0, directDamage: 0, directHorror: 0, sourceName: "Towering Beasts", isEnemyAttack: false, continuation });
        }
      } else {
        hooks.discardEncounterCard(state, enc);
      }
      return true;
    }
    case "02257": { // Ruin and Destruction
      hooks.discardEncounterCard(state, enc);
      const broodHere = state.enemies.some((e) => e.card.canonicalCode === "02255" && e.locationId === inv.locationId);
      if (!broodHere) {
        const next = hooks.drawEncounterCard(state);
        if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      } else {
        hooks.startSkillTest(state, {
          investigatorId: inv.id,
          skill: "agility",
          difficulty: 3,
          difficultyLabel: "Ruin and Destruction (Agility 3)",
          context: { kind: "treachery", sourceCardCode: code, sourceName: "Ruin and Destruction", failPerPointKind: "damage" },
          continuation,
        });
      }
      return true;
    }
    case "02258": { // Attracting Attention (Surge)
      hooks.discardEncounterCard(state, enc);
      for (const b of state.enemies.filter((e) => e.card.canonicalCode === "02255")) {
        hooks.moveEnemyOneStep(state, b, inv.locationId);
      }
      const next = hooks.drawEncounterCard(state);
      if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      return true;
    }
    case "02259": { // The Creatures' Tracks
      hooks.discardEncounterCard(state, enc);
      if ((state.scenario.broodSetAside?.length ?? 0) > 0) {
        state.pendingPrompt = {
          type: "choose_option",
          id: allocUid(state, "opt"),
          investigatorId: inv.id,
          title: "The Creatures' Tracks (Peril)",
          body: "Choose one:",
          card: enc.card,
          options: [
            { id: "horror", label: "Take 2 horror" },
            { id: "spawn", label: "Spawn a set-aside Brood of Yog-Sothoth at a random location" },
          ],
          purpose: "creatures_tracks",
          data: { invId: inv.id },
          continuation,
        };
      } else {
        hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 2, directDamage: 0, directHorror: 0, sourceName: "The Creatures' Tracks", isEnemyAttack: false, continuation });
      }
      return true;
    }
    case "02296": { // Rites Howled
      hooks.discardEncounterCard(state, enc);
      for (const i of getActiveInvestigators(state)) {
        hooks.millPlayerDeck(state, i, 3);
      }
      return true;
    }
    case "02297": { // Spaces Between
      hooks.discardEncounterCard(state, enc);
      for (const l of state.locations) {
        if (!hasTrait(l.card.traits, "Sentinel Hill")) {
          l.revealed = false;
          l.clues = 0;
        }
      }
      for (const i of getActiveInvestigators(state)) {
        const loc = getLocation(state, i.locationId);
        if (loc && !hasTrait(loc.card.traits, "Sentinel Hill")) i.locationId = "02282";
      }
      return true;
    }
    case "02298": { // Vortex of Time
      hooks.discardEncounterCard(state, enc);
      const loc = getLocation(state, inv.locationId);
      if (loc && hasTrait(loc.card.traits, "Sentinel Hill")) {
        hooks.startSkillTest(state, {
          investigatorId: inv.id,
          skill: "willpower",
          difficulty: 4,
          difficultyLabel: "Vortex of Time (Willpower 4)",
          context: { kind: "treachery", sourceCardCode: code, sourceName: "Vortex of Time" },
          continuation,
        });
      }
      return true;
    }
    case "02331": { // Collapsing Reality
      hooks.discardEncounterCard(state, enc);
      const loc = getLocation(state, inv.locationId);
      if (loc && hasTrait(loc.card.traits, "Extradimensional")) {
        removeExtradimensionalLocation(state, loc.id);
        hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 1, horror: 0, directDamage: 0, directHorror: 0, sourceName: "Collapsing Reality", isEnemyAttack: false, continuation });
      } else {
        hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 2, horror: 0, directDamage: 0, directHorror: 0, sourceName: "Collapsing Reality", isEnemyAttack: false, continuation });
      }
      return true;
    }
    case "02332": { // Wormhole
      hooks.discardEncounterCard(state, enc);
      discardUntilLocationAndEnter(state, inv, hooks, true);
      return true;
    }
    case "02333": { // Vast Expanse
      hooks.discardEncounterCard(state, enc);
      const count = state.locations.filter((l) => hasTrait(l.card.traits, "Extradimensional")).length;
      if (count === 0) {
        const next = hooks.drawEncounterCard(state);
        if (next) hooks.presentEncounterDraw(state, inv, next, continuation);
      } else {
        const diff = Math.min(5, count);
        hooks.startSkillTest(state, {
          investigatorId: inv.id,
          skill: "willpower",
          difficulty: diff,
          difficultyLabel: `Vast Expanse (Willpower ${diff})`,
          context: { kind: "treachery", sourceCardCode: code, sourceName: "Vast Expanse", failPerPointKind: "horror" },
          continuation,
        });
      }
      return true;
    }
    default:
      return false;
  }
}

export function removeExtradimensionalLocation(state: GameState, locId: string): void {
  const loc = getLocation(state, locId);
  if (!loc || !hasTrait(loc.card.traits, "Extradimensional")) return;
  const another = getLocation(state, "02320");
  if (another) {
    for (const inv of getActiveInvestigators(state)) {
      if (inv.locationId === locId) inv.locationId = another.id;
    }
    for (const e of state.enemies) {
      if (e.locationId === locId) e.locationId = another.id;
    }
  }
  state.locations = state.locations.filter((l) => l.id !== locId);
  addLog(state, "mythos", `${loc.card.name} collapses back into the void — occupants moved to Another Dimension!`);
}

export function handleDwlLocationEnter(state: GameState, inv: InvestigatorState, loc: LocationInstance, hooks: DwlHooks): void {
  const code = loc.id;
  if (code === "02051" && !getLocation(state, "02052")) {
    hooks.putLocationIntoPlay(state, "02052", false); // Student Union reveals Dormitories
  } else if (code === "02053") {
    const houseDone = state.completedScenarios.includes("the_house_always_wins");
    hooks.putLocationIntoPlay(state, houseDone ? "02055" : "02054", false);
  } else if (code === "02056" && !getLocation(state, "02057")) {
    hooks.putLocationIntoPlay(state, "02057", false); // Science Building reveals Alchemy Labs
  } else if (code === "02074") {
    hooks.putLocationIntoPlay(state, "02075", false);
    hooks.putLocationIntoPlay(state, "02076", false);
    hooks.putLocationIntoPlay(state, "02077", false);
  } else if (code === "02132") {
    inv.actionsRemaining = 0;
    inv.turnEnded = true;
    addLog(state, "mythos", "Athabaskan Exhibit: lose all remaining actions!");
  } else if (code === "02134") {
    hooks.discardRandomFromHand(state, inv);
    hooks.discardRandomFromHand(state, inv);
  } else if (code === "02137" && (getCurrentAct(state)?.canonicalCode === "02123" || getCurrentAct(state)?.canonicalCode === "02124")) {
    advanceDwlAct(state, getCurrentAct(state)!.canonicalCode, hooks);
  } else if (code === "02175" || code === "02176" || code === "02177") {
    if (getCurrentAct(state)?.canonicalCode === "02165") {
      advanceDwlAct(state, "02165", hooks);
    }
  } else if (code === "02214" && getCurrentAct(state)?.canonicalCode === "02199") {
    advanceDwlAct(state, "02199", hooks);
  } else if (code === "02284" && ["02278", "02279", "02280"].includes(getCurrentAct(state)?.canonicalCode ?? "")) {
    advanceDwlAct(state, getCurrentAct(state)!.canonicalCode, hooks);
  } else if (code === "02285" && inv.actionsRemaining === 0) {
    hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 2, directDamage: 0, directHorror: 0, sourceName: "Slaughtered Woods", isEnemyAttack: false });
  } else if (code === "02286") {
    hooks.millPlayerDeck(state, inv, inv.actionsRemaining * 2);
  } else if (code === "02287" && loc.doom === 0) {
    loc.doom = state.investigators.length;
  } else if (code === "02288") {
    inv.actionsRemaining = 0;
    addLog(state, "mythos", "Frozen Spring: lose remaining actions!");
  } else if (code === "02290" && inv.actionsRemaining === 0) {
    hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 2, horror: 0, directDamage: 0, directHorror: 0, sourceName: "A Tear in the Path", isEnemyAttack: false });
  } else if (code === "02291" && inv.actionsRemaining === 0) {
    hooks.millPlayerDeck(state, inv, 5);
  } else if (code === "02292") {
    hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: inv.actionsRemaining, directDamage: 0, directHorror: 0, sourceName: "Lost Memories", isEnemyAttack: false });
  } else if (code === "02321" && getCurrentAct(state)?.canonicalCode === "02317") {
    advanceDwlAct(state, "02317", hooks);
  }
  // Altered Beast (02096): entering Abomination location deals 1 horror
  const altered = state.enemies.filter((e) => e.locationId === loc.id && e.attachments?.some((a) => a.card.canonicalCode === "02096"));
  if (altered.length > 0) {
    hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: altered.length, directDamage: 0, directHorror: 0, sourceName: "Altered Beast", isEnemyAttack: false });
  }
}

export function handleDwlEnemyPhase(state: GameState, hooks: DwlHooks): void {
  // Hunting Horror start of enemy phase: reveal random token; if symbol, ready
  if (state.scenario.id === "the_miskatonic_museum") {
    const hh = state.enemies.find((e) => e.card.canonicalCode === "02141");
    if (hh && hh.exhausted) {
      const tok = state.chaosBag[Math.floor(Math.random() * state.chaosBag.length)];
      if (tok === "skull" || tok === "cultist" || tok === "tablet" || tok === "elder_thing" || tok === "auto_fail") {
        hh.exhausted = false;
        addLog(state, "mythos", `Hunting Horror draws [${tok}] and readies!`);
      }
    }
  }
  // House Always Wins Agenda 3: discard Criminals at same location as Abomination
  if (state.scenario.id === "the_house_always_wins" && state.scenario.agendaIndex >= 2) {
    state.enemies = state.enemies.filter((e) => {
      if (hasTrait(e.card.traits, "Criminal")) {
        const abomHere = state.enemies.some((o) => o.locationId === e.locationId && hasTrait(o.card.traits, "Abomination"));
        if (abomHere) {
          addLog(state, "mythos", `${e.card.name} is torn apart by an Abomination!`);
          return false;
        }
      }
      return true;
    });
  }
  // Undimensioned: each Brood moves 1 step toward a random location
  if (state.scenario.id === "undimensioned_and_unseen") {
    for (const b of state.enemies.filter((e) => e.card.canonicalCode === "02255")) {
      const dest = pickRandom(state, state.locations);
      if (dest && dest.id !== b.locationId) hooks.moveEnemyOneStep(state, b, dest.id);
    }
  }
  // Where Doom Awaits: Devotee of the Key moves toward Sentinel Peak
  if (state.scenario.id === "where_doom_awaits") {
    for (const d of [...state.enemies.filter((e) => e.card.canonicalCode === "02294")]) {
      if (d.locationId === "02284") {
        state.enemies = state.enemies.filter((x) => x.uid !== d.uid);
        hooks.placeDoomOnAgenda(state, 2, false);
        addLog(state, "mythos", "Devotee of the Key sacrifices itself at Sentinel Peak (+2 doom)!");
      } else {
        hooks.moveEnemyOneStep(state, d, "02284");
      }
    }
  }
  // Peter Clover uncontrolled takes 1 dmg at enemy phase
  for (const loc of state.locations) {
    const peter = loc.attachments.find((a) => a.card.canonicalCode === "02079");
    if (peter) {
      peter.damage += 1;
      if (peter.damage >= 3) {
        loc.attachments = loc.attachments.filter((a) => a.uid !== peter.uid);
        addLog(state, "mythos", "Peter Clover is defeated!");
      }
    }
  }
}

export function handleDwlEndOfTurn(state: GameState, inv: InvestigatorState, hooks: DwlHooks): void {
  // Humanities Building (02049)
  if (inv.locationId === "02049" && inv.horror > 0) hooks.millPlayerDeck(state, inv, inv.horror);
  // Administration Building (02053)
  if (inv.locationId === "02053") hooks.millPlayerDeck(state, inv, 1);
  // Blasted Heath (02249)
  if (inv.locationId === "02249") {
    hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 1, horror: 0, directDamage: 0, directHorror: 0, sourceName: "Blasted Heath", isEnemyAttack: false });
  }
  // Dimensional Doorway (02328)
  if (inv.locationId === "02328") {
    if (inv.resources >= 2) {
      inv.resources -= 2;
    } else {
      removeExtradimensionalLocation(state, "02328");
    }
  }
  // Internal Injury (02038) & Chronophobia (02039)
  if (inv.threatArea.some((t) => t.card.canonicalCode === "02038")) {
    hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 0, directDamage: 1, directHorror: 0, sourceName: "Internal Injury", isEnemyAttack: false });
  }
  if (inv.threatArea.some((t) => t.card.canonicalCode === "02039")) {
    hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 0, directDamage: 0, directHorror: 1, sourceName: "Chronophobia", isEnemyAttack: false });
  }
  // Peter Sylvestre (02033 / 02035): heal 1 horror at end of turn
  for (const a of inv.assets) {
    if ((a.card.canonicalCode === "02033" || a.card.canonicalCode === "02035") && a.horror > 0) {
      a.horror -= 1;
    }
  }
  // Unhallowed Country (02088): Willpower (3) at end of turn
  const uh = inv.threatArea.find((t) => t.card.canonicalCode === "02088");
  if (uh) {
    hooks.startSkillTest(state, {
      investigatorId: inv.id,
      skill: "willpower",
      difficulty: 3,
      difficultyLabel: "Unhallowed Country (Willpower 3)",
      context: { kind: "treachery", treacheryUid: uh.uid, sourceCardCode: "02088", sourceName: "Unhallowed Country" },
    });
  }
}

export function handleDwlEndOfRound(state: GameState, hooks: DwlHooks): void {
  // Sordid and Silent (02089): 1 horror to each inv at attached location
  for (const loc of state.locations) {
    if (loc.attachments.some((a) => a.card.canonicalCode === "02089")) {
      for (const inv of getActiveInvestigators(state).filter((i) => i.locationId === loc.id)) {
        hooks.queueDamageAssignment(state, { investigatorId: inv.id, damage: 0, horror: 1, directDamage: 0, directHorror: 0, sourceName: "Sordid and Silent", isEnemyAttack: false });
      }
    }
    // Tear Through Space (02324) at end of round: discard
    if (loc.id === "02324") {
      removeExtradimensionalLocation(state, loc.id);
    }
  }
  // Hired Muscle (02027): pay 1 res or discard
  for (const inv of getActiveInvestigators(state)) {
    for (const a of [...inv.assets]) {
      if (a.card.canonicalCode === "02027") {
        if (inv.resources >= 1) inv.resources -= 1;
        else inv.assets = inv.assets.filter((x) => x.uid !== a.uid);
      }
    }
    inv.cannotMoveThisRound = false;
  }
  // Clear round trackers
  state.scenario.terrorFromBeyondCountThisPhase = 0;
  for (const e of state.enemies) e.attackedInvIdsThisRound = [];
}

export function buildDwlResolutionPrompt(state: GameState, resolutionId: string): NonNullable<GameState["pendingPrompt"]> {
  const sId = state.scenario.id;
  const vpSum = state.scenario.victoryDisplay.reduce((s, v) => s + v.victory, 0);
  const campaignNotesAdded: string[] = [];
  const traumaNotes: string[] = [];
  const storyAssetOffers: Array<{ code: string; name: string }> = [];
  const interludeNotes: string[] = [];
  let title = "Scenario Resolution";
  let body: string[] = [];
  let outcome: "win" | "survived" | "lose" | "continue" = "continue";
  let bonusXp = 0;
  let nextScenarioId: ScenarioId | undefined;

  if (!state.completedScenarios.includes(sId)) state.completedScenarios.push(sId);

  if (sId === "extracurricular_activity") {
    const houseDone = state.completedScenarios.includes("the_house_always_wins");
    nextScenarioId = houseDone ? "the_miskatonic_museum" : "the_house_always_wins";
    if (resolutionId === "R1") {
      title = "Resolution 1 — Professor Rice Rescued";
      body = ["You barricade the Faculty Offices and escort Professor Warren Rice to safety."];
      state.campaignLog.flags.riceRescued = true;
      state.campaignLog.flags.studentsFailed = true;
      campaignNotesAdded.push("Professor Warren Rice was rescued.", "The students were not saved.");
      storyAssetOffers.push({ code: "02061", name: "Professor Warren Rice" });
      bonusXp = 1;
    } else if (resolutionId === "R2") {
      title = "Resolution 2 — The Students Saved";
      body = ["You evacuate the terrified students from the Dormitories just as the beast roars outside."];
      state.campaignLog.flags.studentsSaved = true;
      state.campaignLog.flags.riceKidnapped = true;
      campaignNotesAdded.push("The students were rescued.", "Professor Warren Rice was kidnapped.");
      bonusXp = 1;
    } else if (resolutionId === "R3") {
      title = "Resolution 3 — The Experiment Defeated";
      body = ["With the beast vanquished, the campus falls silent—though Professor Rice is nowhere to be found."];
      state.campaignLog.flags.riceKidnapped = true;
      campaignNotesAdded.push("The Experiment was defeated.", "Professor Warren Rice was kidnapped.");
      bonusXp = 2;
    } else {
      title = "Resolution 4 — Overrun";
      body = ["The terror consumes the campus as you flee into the night."];
      state.campaignLog.flags.riceKidnapped = true;
      state.campaignLog.flags.studentsFailed = true;
      campaignNotesAdded.push("Professor Warren Rice was kidnapped.", "The students were not saved.");
    }
    if (houseDone) {
      applyInterlude1(state, storyAssetOffers, interludeNotes, campaignNotesAdded);
    }
  } else if (sId === "the_house_always_wins") {
    const extraDone = state.completedScenarios.includes("extracurricular_activity");
    nextScenarioId = extraDone ? "the_miskatonic_museum" : "extracurricular_activity";
    if (resolutionId === "R2") {
      title = "Resolution 2 — Dr. Morgan Rescued";
      body = ["You pull Dr. Francis Morgan free from the chaos of the Clover Club."];
      state.campaignLog.flags.morganRescued = true;
      campaignNotesAdded.push("Dr. Francis Morgan was rescued.");
      storyAssetOffers.push({ code: "02080", name: "Dr. Francis Morgan" });
    } else if (resolutionId === "R3") {
      title = "Resolution 3 — Naomi's Gratitude";
      body = ["Peter Clover owes you his life—and Naomi O'Bannion remembers her friends."];
      state.campaignLog.flags.morganKidnapped = true;
      state.campaignLog.flags.naomiHasBacks = true;
      campaignNotesAdded.push("Dr. Francis Morgan was kidnapped.", "Naomi has the investigators' backs.");
    } else {
      title = "Resolution 1 — Escaped the Clover Club";
      body = ["You barely slip out of the burning speakeasy alive."];
      state.campaignLog.flags.morganKidnapped = true;
      campaignNotesAdded.push("Dr. Francis Morgan was kidnapped.");
    }
    if (state.campaignLog.flags.cheatedAtCloverClub) {
      state.chaosBag.push("elder_thing");
      campaignNotesAdded.push("Added 1 Elder Thing token (cheated at Clover Club).");
    }
    if (extraDone) {
      applyInterlude1(state, storyAssetOffers, interludeNotes, campaignNotesAdded);
    }
  } else if (sId === "the_miskatonic_museum") {
    nextScenarioId = "essex_county_express";
    if (resolutionId === "R1") {
      title = "Resolution 1 — Tome Destroyed";
      body = ["Flames devour the Olaus Wormius translation. Whatever horror guarded it shrieks into silence."];
      state.campaignLog.flags.necronomiconDestroyed = true;
      campaignNotesAdded.push("The investigators destroyed the Necronomicon.");
      bonusXp = 2;
    } else if (resolutionId === "R2") {
      title = "Resolution 2 — Tome Kept";
      body = ["You wrap the forbidden volume tightly and hurry away from the museum."];
      state.campaignLog.flags.necronomiconKept = true;
      campaignNotesAdded.push("The investigators took custody of the Necronomicon.");
      storyAssetOffers.push({ code: "02140", name: "The Necronomicon" });
      state.chaosBag.push("elder_thing");
      traumaNotes.push("Added 1 Elder Thing token to the chaos bag.");
    } else {
      title = "No Resolution Reached — Driven Out";
      body = ["The Hunting Horror forces you from the museum empty-handed."];
    }
  } else if (sId === "essex_county_express") {
    nextScenarioId = "blood_on_the_altar";
    if (resolutionId === "R1") {
      title = "Resolution 1 — Forward Motion";
      body = ["With a deafening hiss of steam, the Engine Car tears free from the vortex and barrels onward toward Dunwich."];
      campaignNotesAdded.push("Escaped the Essex County Express.");
      bonusXp = 1;
    } else {
      title = "Resolution 2 — Sucked In";
      body = ["Darkness swallows the rails. Somehow you awaken battered beside the tracks outside Dunwich."];
      campaignNotesAdded.push("Defeated aboard the Essex County Express.");
    }
  } else if (sId === "blood_on_the_altar") {
    nextScenarioId = "undimensioned_and_unseen";
    const survivors = (state.scenario.potentialSacrifices ?? []).map((c) => c.card.name);
    const sacrificed = (state.scenario.sacrificedCards ?? []).map((c) => c.card.name);
    state.campaignLog.survivedDunwich = survivors;
    state.campaignLog.sacrificedToYog = sacrificed;
    if (resolutionId === "R1") {
      title = "Resolution 1 — Silas Bishop Defeated";
      state.campaignLog.flags.silasDefeated = true;
      campaignNotesAdded.push("The investigators put Silas Bishop out of his misery.");
      bonusXp = 2;
    } else if (resolutionId === "R2") {
      title = "Resolution 2 — Banished with the Necronomicon";
      state.campaignLog.flags.silasBanished = true;
      campaignNotesAdded.push("The investigators banished Silas Bishop.");
      bonusXp = 2;
    } else {
      title = "Resolution 3 — Chamber Sealed";
      campaignNotesAdded.push("Silas Bishop was restored / contained.");
    }
    interludeNotes.push("Interlude II — The Survivors: Zebulon Whateley & Earl Sawyer share what they know about the invisible Brood terrorizing Dunwich.");
    if (survivors.length > 0) campaignNotesAdded.push(`Survived the Dunwich Legacy: ${survivors.join(", ")}`);
    if (sacrificed.length > 0) campaignNotesAdded.push(`Sacrificed to Yog-Sothoth: ${sacrificed.join(", ")}`);
    for (const i of state.investigators) i.xp += 1;
    traumaNotes.push("Interlude II grants each investigator +1 XP.");
  } else if (sId === "undimensioned_and_unseen") {
    nextScenarioId = "where_doom_awaits";
    const left = state.enemies.filter((e) => e.card.canonicalCode === "02255").length + (state.scenario.broodSetAside?.length ?? 0);
    state.campaignLog.flags.broodsEscaped = left;
    title = resolutionId === "R2" ? "Resolution 2 — The Brood Is Ended!" : "Resolution 1 — Into the Hills";
    body = [left === 0 ? "Every last Brood of Yog-Sothoth has been banished!" : `${left} Brood of Yog-Sothoth escaped into the hills.`];
    campaignNotesAdded.push(`${left} Brood escaped into the wild.`);
    bonusXp = left === 0 ? 2 : 0;
  } else if (sId === "where_doom_awaits") {
    if (resolutionId === "R1") {
      nextScenarioId = "lost_in_time_and_space";
      title = "Resolution 1 — Peer Into the Abyss";
      body = ["You step through the blazing gate atop Sentinel Hill into the spaces between worlds."];
      campaignNotesAdded.push("The investigators entered the gate.");
    } else {
      title = "Resolution 2 — The Gate Opens";
      body = ["Reality fractures forever as Yog-Sothoth claims Dunwich."];
      outcome = "lose";
      state.gameOver = true;
      state.campaignResult = "lose";
    }
  } else if (sId === "lost_in_time_and_space") {
    if (resolutionId === "R1" || resolutionId === "R3") {
      outcome = "win";
      title = resolutionId === "R3" ? "Resolution 3 — Yog-Sothoth Repelled!" : "Resolution 1 — The Rift Is Closed";
      body = ["You tumble back out beneath the cold stars above Dunwich. The tear seals shut—for now."];
      campaignNotesAdded.push(resolutionId === "R3" ? "Yog-Sothoth was driven back!" : "The investigators closed the tear in reality.");
      bonusXp = resolutionId === "R3" ? 5 : 3;
      for (const inv of state.investigators) {
        inv.physicalTrauma += 2;
        inv.mentalTrauma += 2;
      }
      traumaNotes.push("Each investigator suffers 2 physical and 2 mental trauma.");
    } else {
      outcome = "lose";
      title = "Lost Forever";
      body = ["Your minds dissolve across infinite horizons of time and space."];
    }
    state.gameOver = true;
    state.campaignResult = outcome;
  }

  for (const n of campaignNotesAdded) {
    if (!state.campaignLog.campaignNotes.includes(n)) state.campaignLog.campaignNotes.push(n);
  }
  const totalXp = Math.max(0, vpSum + bonusXp);
  for (const inv of state.investigators) {
    inv.xp += totalXp;
    inv.xpEarnedThisScenario = totalXp;
  }
  state.phase = "resolution";
  state.scenario.resolutionReached = resolutionId;

  return {
    type: "resolution",
    resolutionId,
    title,
    body,
    outcome,
    xpAwarded: totalXp,
    victoryDisplay: state.scenario.victoryDisplay.map((v) => ({ name: v.name, victory: v.victory, code: v.code })),
    campaignNotesAdded,
    traumaNotes,
    storyAssetOffers: storyAssetOffers.length > 0 ? storyAssetOffers : undefined,
    interludeNotes: interludeNotes.length > 0 ? interludeNotes : undefined,
    nextScenarioId,
  };
}

function applyInterlude1(
  state: GameState,
  storyAssetOffers: Array<{ code: string; name: string }>,
  interludeNotes: string[],
  campaignNotesAdded: string[]
): void {
  if (state.campaignLog.flags.interlude1Done) return;
  state.campaignLog.flags.interlude1Done = true;
  if (state.campaignLog.flags.riceRescued && state.campaignLog.flags.morganRescued) {
    state.campaignLog.flags.armitageSurvived = true;
    storyAssetOffers.push({ code: "02040", name: "Dr. Henry Armitage" });
    campaignNotesAdded.push("Dr. Henry Armitage survived the Dunwich Legacy.");
    interludeNotes.push("Interlude I — Armitage's Fate: Dr. Armitage survives and joins your party!");
  } else {
    state.campaignLog.flags.armitageKidnapped = true;
    campaignNotesAdded.push("Dr. Henry Armitage was kidnapped.");
    interludeNotes.push("Interlude I — Armitage's Fate: Dr. Armitage has been taken! You press onward to the Miskatonic Museum.");
    for (const i of state.investigators) i.xp += 2;
  }
}

export function getUnusedDwlExports() {
  return { shortestPathDistance, isMassive, isAloof };
}
