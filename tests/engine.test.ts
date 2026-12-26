import { describe, it, expect } from "vitest";
import {
  createInitialCampaignState,
  buildResolutionPrompt,
} from "@/engine/campaign";
import { gameReducer } from "@/engine/reducer";
import {
  CORE_CARDS_BY_CODE,
  getCoreCard,
  CHAOS_BAGS,
} from "@/data/notzData";
import {
  GameState,
  LoadedDeck,
  CardInstance,
} from "@/engine/types";
import {
  getEffectiveSkill,
  getInvestigatorMaxHandSize,
  getLocationConnections,
  getLocationSymbol,
  getLocationDisplayCards,
  getMoveTargets,
  getSlotConflicts,
  getSlotLimits,
  getTotalDoomInPlay,
  getUsableAssetsForSkillTest,
  isUniqueInPlay,
  shortestPathDistance,
} from "@/engine/queries";
import {
  discoverClues,
  drawEncounterCard,
  drawPlayerCard,
  spawnEnemyFromCard,
  dealDamageToEnemy,
  eliminateInvestigator,
  advanceAct,
  advanceAgenda,
  moveInvestigatorToLocation,
  startSkillTest,
  recalcSkillTest,
  enterFailReactionOrResolve,
  onEnemyEngagedInvestigator,
  queueDamageAssignment,
} from "@/engine/helpers";
import { evaluateChaosToken } from "@/engine/chaosBag";
import { beginMythosPhase, beginUpkeepPhase, executeEnemyAttack, recoverStuckSavedState, resolveEncounterDraw, runEndOfRoundEffects, startInvestigatorTurn } from "@/engine/encounter";
import { DWL_CHAOS_BAGS, DWL_SCENARIO_ORDER, getDwlCard } from "@/data/dwlData";
import { ALL_BUNDLED_CARDS_BY_CODE, ALL_SCENARIO_META, getCardXpCost } from "@/data/cardRegistry";
import { buildDwlResolutionPrompt } from "@/engine/dwlScenarios";
import { ArkhamCard, ScenarioId } from "@/engine/types";

function makeTestDeck(invCode: string, cardCodes: string[], id = "1"): LoadedDeck {
  const inv = getCoreCard(invCode);
  const counts: Record<string, number> = {};
  for (const c of cardCodes) counts[c] = (counts[c] ?? 0) + 1;
  const entries = Object.entries(counts).map(([code, quantity]) => ({
    card: getCoreCard(code),
    quantity,
    supportTier: "scripted" as const,
  }));
  return {
    id,
    sourceUrl: `https://arkhamdb.com/decklist/view/${id}`,
    name: `${inv.name} Test Deck`,
    investigator: inv,
    investigatorTier: "scripted",
    entries,
    totalDeckCards: cardCodes.length,
    cardsByCode: { ...CORE_CARDS_BY_CODE },
    cardSupport: { scripted: cardCodes.length, autoParsed: 0, manualAssist: 0, total: cardCodes.length },
    warnings: [],
  };
}

function makeStandardRolandWendy(startScenarioId: "torch" | "arkham" | "tentacles" = "torch", seed = 42): GameState {
  const rolandCards = [
    "01006", "01007", "01016", "01016", "01017", "01018", "01018", "01020", "01020",
    "01021", "01022", "01022", "01023", "01023", "01025", "01025", "01030", "01033",
    "01037", "01039", "01086", "01087", "01087", "01088", "01088", "01089", "01090", "01091", "01093", "01098",
  ];
  const wendyCards = [
    "01014", "01015", "01044", "01045", "01046", "01047", "01050", "01053", "01072",
    "01073", "01074", "01075", "01076", "01079", "01079", "01080", "01080", "01081",
    "01086", "01087", "01088", "01088", "01089", "01090", "01091", "01092", "01093", "01096",
  ];
  return createInitialCampaignState({
    deck1: makeTestDeck("01001", rolandCards, "1"),
    deck2: makeTestDeck("01005", wendyCards, "2"),
    difficulty: "standard",
    leadInvestigatorId: "inv1",
    startScenarioId,
    mode: "campaign",
    seed,
  });
}

function advanceThroughSetup(state: GameState): GameState {
  let s = state;
  s = gameReducer(s, { type: "DISMISS_STORY" });
  expect(s.pendingPrompt?.type).toBe("mulligan");
  s = gameReducer(s, { type: "SUBMIT_MULLIGAN", investigatorId: "inv1", discardUids: [] });
  expect(s.pendingPrompt?.type).toBe("mulligan");
  s = gameReducer(s, { type: "SUBMIT_MULLIGAN", investigatorId: "inv2", discardUids: [] });
  return s;
}

describe("Night of the Zealot Core Rules & Edge Cases", () => {
  it("builds exact official chaos bags for all 4 difficulties", () => {
    expect(CHAOS_BAGS.easy.length).toBe(16);
    expect(CHAOS_BAGS.standard.length).toBe(16);
    expect(CHAOS_BAGS.hard.length).toBe(17);
    expect(CHAOS_BAGS.expert.length).toBe(18);
    expect(CHAOS_BAGS.standard.filter((t) => t === "auto_fail")).toHaveLength(1);
    expect(CHAOS_BAGS.standard.filter((t) => t === "elder_sign")).toHaveLength(1);
    expect(CHAOS_BAGS.expert).toContain("-8");
  });

  it("enforces opening hand weakness skip & reshuffle during mulligan", () => {
    const s0 = makeStandardRolandWendy("torch", 123);
    // Ensure inv1 hand has 5 non-weakness cards
    for (const inv of s0.investigators) {
      expect(inv.hand.length).toBe(5);
      for (const c of inv.hand) {
        expect(c.card.subtype_code).not.toBe("weakness");
        expect(c.card.subtype_code).not.toBe("basicweakness");
      }
      expect(inv.resources).toBe(5);
    }
    const s1 = advanceThroughSetup(s0);
    // Set-aside weaknesses shuffled back into deck
    expect(s1.investigators[0].setAsideWeaknesses.length).toBe(0);
    expect(s1.investigators[1].setAsideWeaknesses.length).toBe(0);
    // Round 1 skips Mythos and goes directly to Investigation!
    expect(s1.round).toBe(1);
    expect(s1.phase).toBe("investigation");
    expect(s1.scenario.agendaDoom).toBe(0);
  });

  it("shows post-mulligan review step with newly drawn card UIDs before advancing", () => {
    const s0 = gameReducer(makeStandardRolandWendy("torch", 321), { type: "DISMISS_STORY" });
    expect(s0.pendingPrompt?.type).toBe("mulligan");
    const inv1 = s0.investigators[0];
    const discardUids = [inv1.hand[0].uid, inv1.hand[1].uid];
    const keptUids = inv1.hand.slice(2).map((c) => c.uid);
    const discardedNames = [inv1.hand[0].card.name, inv1.hand[1].card.name];

    const sReview = gameReducer(s0, {
      type: "SUBMIT_MULLIGAN",
      investigatorId: "inv1",
      discardUids,
    });
    expect(sReview.pendingPrompt?.type).toBe("mulligan");
    if (sReview.pendingPrompt?.type === "mulligan") {
      expect(sReview.pendingPrompt.investigatorId).toBe("inv1");
      expect(sReview.pendingPrompt.step).toBe("review");
      expect(sReview.pendingPrompt.discardedNames).toEqual(discardedNames);
      expect(sReview.pendingPrompt.drawnUids?.length).toBe(2);
      const handUids = sReview.investigators[0].hand.map((c) => c.uid);
      for (const k of keptUids) expect(handUids).toContain(k);
      for (const d of sReview.pendingPrompt.drawnUids!) expect(handUids).toContain(d);
    }

    const sNext = gameReducer(sReview, {
      type: "CONFIRM_MULLIGAN_REVIEW",
      investigatorId: "inv1",
    });
    expect(sNext.pendingPrompt?.type).toBe("mulligan");
    if (sNext.pendingPrompt?.type === "mulligan") {
      expect(sNext.pendingPrompt.investigatorId).toBe("inv2");
      expect(sNext.pendingPrompt.step).toBeUndefined();
    }
  });

  it("verifies exact Midnight Masks location connections (Downtown NOT connected to Rivertown!)", () => {
    const s0 = makeStandardRolandWendy("arkham", 99);
    const downtown = s0.locations.find((l) => l.id === "01130" || l.id === "01131")!;
    const rivertown = s0.locations.find((l) => l.id === "01125")!;
    const easttown = s0.locations.find((l) => l.id === "01132")!;
    const northside = s0.locations.find((l) => l.id === "01134")!;

    const dtConns = getLocationConnections(s0, downtown);
    expect(dtConns).toContain(easttown.id);
    expect(dtConns).toContain(northside.id);
    expect(dtConns).not.toContain(rivertown.id); // Critical verified rule!

    const rtConns = getLocationConnections(s0, rivertown);
    expect(rtConns).not.toContain(downtown.id);
    expect(rtConns).toContain(easttown.id);

    // Verify Hunter BFS path from Downtown to Rivertown takes 2 steps (via Easttown or Northside/Miskatonic)
    const dist = shortestPathDistance(s0, downtown.id, rivertown.id);
    expect(dist.distance).toBe(2);
  });

  it("enforces The Gathering unrevealed Parlor movement block until Act 2 advances", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy());
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    // Advance Act 1 (Study -> Hallway/Attic/Cellar/Parlor)
    s.investigators[0].clues = 4;
    s = gameReducer(s, { type: "ACTION_ADVANCE_ACT", investigatorId: "inv1" });
    s = gameReducer(s, { type: "DISMISS_STORY" });
    expect(s.investigators[0].locationId).toBe("01112"); // Hallway
    expect(s.locations.find((l) => l.id === "01111")).toBeUndefined(); // Study removed

    const moveTargets = getMoveTargets(s, "01112").map((l) => l.id);
    expect(moveTargets).toContain("01113"); // Attic
    expect(moveTargets).toContain("01114"); // Cellar
    expect(moveTargets).not.toContain("01115"); // Parlor blocked while unrevealed!

    // Advance Act 2 -> reveals Parlor and spawns Ghoul Priest
    advanceAct(s);
    expect(s.locations.find((l) => l.id === "01115")?.revealed).toBe(true);
    expect(s.enemies.some((e) => e.card.canonicalCode === "01116" && e.locationId === "01112")).toBe(true);
    expect(getMoveTargets(s, "01112").map((l) => l.id)).toContain("01115");
  });

  it("discards enemies whose spawn location is not in play (Flesh-Eater/Icy Ghoul in Study)", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy());
    expect(s.locations.map((l) => l.id)).toEqual(["01111"]); // Only Study in play
    const spawned = spawnEnemyFromCard(s, getCoreCard("01118"), s.investigators[0]); // Flesh-Eater -> Attic
    expect(spawned).toBeNull();
    expect(s.enemies.length).toBe(0);
    expect(s.scenario.encounterDiscard.some((c) => c.card.canonicalCode === "01118")).toBe(true);
  });

  it("counts doom across ALL cards in play and clears ALL doom on Agenda advance", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy());
    s.round = 2;
    s.scenario.agendaDoom = 1;
    // Add Arcane Initiate (1 doom) & Acolyte (1 doom)
    s.investigators[0].assets.push({
      uid: "ai_1",
      card: getCoreCard("01063"),
      ownerId: "inv1",
      controllerId: "inv1",
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 1,
      clues: 0,
      resources: 0,
      uses: 0,
      attachedByUids: [],
    });
    s.enemies.push({
      uid: "ac_1",
      card: getCoreCard("01169"),
      locationId: "01111",
      engagedWith: "inv1",
      damage: 0,
      doom: 1,
      exhausted: false,
      isWeakness: false,
      enteredPlayRound: 2,
    });
    expect(getTotalDoomInPlay(s)).toBe(3); // 1 agenda + 1 Arcane Initiate + 1 Acolyte === threshold 3!
    beginMythosPhase(s); // Places +1 doom -> 4 >= 3 -> Advances!
    expect(s.pendingPrompt?.type).toBe("story");
    expect(getTotalDoomInPlay(s)).toBe(0); // ALL doom cleared from agenda, assets, and enemies!
    expect(s.investigators[0].assets[0].doom).toBe(0);
    expect(s.enemies[0].doom).toBe(0);
  });

  it("enforces Attack of Opportunity matrix (Investigate/Draw provoke, Fight/Evade exempt, no exhaust)", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy());
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    spawnEnemyFromCard(s, getCoreCard("01160"), s.investigators[0]); // Ghoul Minion (1 dmg / 1 hor)
    expect(s.enemies[0].engagedWith).toBe("inv1");

    // Draw provokes AoO (1 dmg, 1 hor) and enemy does NOT exhaust
    s = gameReducer(s, { type: "ACTION_DRAW", investigatorId: "inv1" });
    expect(s.investigators[0].damage).toBe(1);
    expect(s.investigators[0].horror).toBe(1);
    expect(s.enemies[0].exhausted).toBe(false);

    // Fight does NOT provoke AoO
    s = gameReducer(s, { type: "ACTION_FIGHT", investigatorId: "inv1", enemyUid: s.enemies[0].uid });
    expect(s.investigators[0].damage).toBe(1);
    expect(s.investigators[0].horror).toBe(1);
    expect(s.pendingPrompt?.type).toBe("skill_test");
  });

  it("handles Encounter Deck reshuffle when empty", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy());
    const sample = s.scenario.encounterDeck[0];
    s.scenario.encounterDeck = [];
    s.scenario.encounterDiscard = [sample];
    const drawn = drawEncounterCard(s);
    expect(drawn?.card.code).toBe(sample.card.code);
    expect(s.scenario.encounterDiscard.length).toBe(0);
  });

  it("enforces Auto-Fail vs Lucky! (cannot beat Auto-Fail) vs Look what I found! (CAN trigger if shroud <= 2)", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy());
    // Give Wendy Lucky! (01080) and "Look what I found!" (01079)
    const wendy = s.investigators[1];
    wendy.hand = [
      { uid: "lk1", card: getCoreCard("01080"), ownerId: "inv2", controllerId: "inv2", exhausted: false, damage: 0, horror: 0, doom: 0, clues: 0, resources: 0, uses: 0, attachedByUids: [] },
      { uid: "lw1", card: getCoreCard("01079"), ownerId: "inv2", controllerId: "inv2", exhausted: false, damage: 0, horror: 0, doom: 0, clues: 0, resources: 0, uses: 0, attachedByUids: [] },
    ];
    wendy.resources = 5;
    startSkillTest(s, {
      investigatorId: "inv2",
      skill: "intellect",
      difficulty: 2, // Study shroud 2
      difficultyLabel: "Investigate Study (2)",
      context: { kind: "investigate", locationId: "01111" },
    });
    if (s.pendingPrompt?.type !== "skill_test") throw new Error("Expected skill test");
    const test = s.pendingPrompt.test;
    test.revealedTokens = ["auto_fail"];
    recalcSkillTest(s, test);
    expect(test.autoFail).toBe(true);
    expect(test.modifiedSkillValue).toBe(0);
    expect(test.margin).toBe(-2); // abs(-2) <= 2 -> Look what I found legal!
    enterFailReactionOrResolve(s, test);
    expect(test.stage).toBe("fail_reaction");

    // Playing Look what I found! discovers 2 clues even on Auto-Fail!
    const sAfter = gameReducer(s, { type: "ST_FAIL_REACTION", choice: "look_what_i_found" });
    expect(sAfter.investigators[1].clues).toBe(2);
    expect(sAfter.investigators[1].resources).toBe(3);

    // Lucky! cannot rescue Auto-Fail
    const s2 = advanceThroughSetup(makeStandardRolandWendy());
    const w2 = s2.investigators[1];
    w2.hand = [{ uid: "lk2", card: getCoreCard("01080"), ownerId: "inv2", controllerId: "inv2", exhausted: false, damage: 0, horror: 0, doom: 0, clues: 0, resources: 0, uses: 0, attachedByUids: [] }];
    startSkillTest(s2, { investigatorId: "inv2", skill: "intellect", difficulty: 2, difficultyLabel: "Test", context: { kind: "investigate", locationId: "01111" } });
    if (s2.pendingPrompt?.type !== "skill_test") throw new Error();
    s2.pendingPrompt.test.revealedTokens = ["auto_fail"];
    recalcSkillTest(s2, s2.pendingPrompt.test);
    const s2After = gameReducer(s2, { type: "ST_FAIL_REACTION", choice: "lucky" });
    if (s2After.pendingPrompt?.type === "skill_test") {
      expect(s2After.pendingPrompt.test.succeeded).toBe(false); // Still failed!
    }
  });

  it("enforces Necronomicon overriding Elder Sign to Auto-Fail", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy());
    const inv = s.investigators[0];
    inv.threatArea.push({
      uid: "nec1",
      card: getCoreCard("01009"),
      investigatorId: inv.id,
      clues: 0,
      resources: 0,
      horror: 3,
      damage: 0,
      doom: 0,
      usedThisRound: 0,
    });
    const ev = evaluateChaosToken(s, inv, "elder_sign", false, false);
    expect(ev.autoFail).toBe(true);
  });

  it("enforces Daisy's Tote Bag (+2 Tome Hand slots) & Unique cards across 2 investigators", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy());
    const inv = s.investigators[0];
    const mkAsset = (uid: string, code: string): CardInstance => ({
      uid,
      card: getCoreCard(code),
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
    // Without Tote Bag: 2 Hand assets fill Hand slots -> 3rd conflicts
    inv.assets = [mkAsset("a1", "01016"), mkAsset("a2", "01020")];
    expect(getSlotConflicts(inv, getCoreCard("01031"))).not.toBeNull();
    // With Daisy's Tote Bag: Old Book of Lore (Tome) fits in bonus Tome slot!
    inv.assets.push(mkAsset("tb", "01008"));
    expect(getSlotConflicts(inv, getCoreCard("01031"))).toBeNull();

    // Unique check across 2 investigators (Dr. Milan Christopher 01033)
    inv.assets.push(mkAsset("dm", "01033"));
    expect(isUniqueInPlay(s, getCoreCard("01033"))).toBe(true);
  });

  it("handles Cover Up clue interception & end-of-game mental trauma", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy());
    const roland = s.investigators[0];
    roland.threatArea.push({
      uid: "cu1",
      card: getCoreCard("01007"),
      investigatorId: roland.id,
      clues: 3,
      resources: 0,
      horror: 0,
      damage: 0,
      doom: 0,
      usedThisRound: 0,
    });
    // Discovering 2 clues removes from Cover Up instead!
    discoverClues(s, roland, "01111", 2);
    expect(roland.threatArea[0].clues).toBe(1);
    expect(roland.clues).toBe(0);
    // Eliminating Roland with Cover Up still having 1 clue deals 1 mental trauma
    eliminateInvestigator(s, roland, "resigned");
    expect(roland.mentalTrauma).toBe(1);
  });

  it("handles Lita Chantler buff, Massive Umôrdhoth, and Barricade non-Elite block", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy("tentacles"));
    const inv = s.investigators[0];
    const baseCombat = getEffectiveSkill(s, inv, "combat");
    inv.assets.push({
      uid: "lita",
      card: getCoreCard("01117"),
      ownerId: "scenario",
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
    // Lita buffs BOTH investigators at her location!
    expect(getEffectiveSkill(s, s.investigators[0], "combat")).toBe(baseCombat + 1);
    expect(getEffectiveSkill(s, s.investigators[1], "combat")).toBe(s.investigators[1].card.skill_combat + 1);

    // Put Ritual Site in play & spawn Umôrdhoth (Massive, HP = 6 + 4*2 = 14)
    advanceAct(s);
    const rs = s.locations.find((l) => l.id === "01156")!;
    spawnEnemyFromCard(s, getCoreCard("01157"), inv, { overrideLocationId: rs.id });
    const um = s.enemies.find((e) => e.card.canonicalCode === "01157")!;
    expect(um.engagedWith).toBeNull(); // Massive never engages a single investigator
    dealDamageToEnemy(s, um.uid, 14, inv.id); // Defeating Umôrdhoth triggers R2!
    expect(s.pendingPrompt?.type).toBe("resolution");
    if (s.pendingPrompt?.type === "resolution") {
      expect(s.pendingPrompt.resolutionId).toBe("R2");
      expect(s.pendingPrompt.xpAwarded).toBeGreaterThanOrEqual(10);
    }

    // Barricade blocks non-Elite enemies in BFS
    const s2 = advanceThroughSetup(makeStandardRolandWendy("arkham"));
    const rivertown = s2.locations.find((l) => l.id === "01125")!;
    rivertown.attachments.push({
      uid: "bar1",
      card: getCoreCard("01038"),
      ownerId: "inv1",
      controllerId: "inv1",
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 0,
      attachedByUids: [],
    });
    const ghoulMinion = { uid: "gm", card: getCoreCard("01160"), locationId: "01132", engagedWith: null, damage: 0, doom: 0, exhausted: false, isWeakness: false, enteredPlayRound: 1 };
    const ghoulPriest = { uid: "gp", card: getCoreCard("01116"), locationId: "01132", engagedWith: null, damage: 0, doom: 0, exhausted: false, isWeakness: false, enteredPlayRound: 1 };
    expect(shortestPathDistance(s2, "01132", "01125", ghoulMinion).distance).toBe(Infinity);
    expect(shortestPathDistance(s2, "01132", "01125", ghoulPriest).distance).toBe(1); // Elite bypasses Barricade!
  });

  it("executes full 3-scenario campaign carryover (House Burned -> Midnight Masks -> Devourer Below)", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch", 77));
    // Resolve Gathering R1 (House Burned + Lita + 1 Mental Trauma to Lead)
    s.pendingPrompt = buildResolutionPrompt(s, "R1");
    expect(s.campaignLog.flags.houseBurned).toBe(true);
    expect(s.investigators[0].mentalTrauma).toBe(1);
    s = gameReducer(s, { type: "PROCEED_RESOLUTION", addLitaToInvId: "inv1" });

    // Now in Midnight Masks: Your House removed, start at Rivertown, Lita in deck, 1 Acolyte spawned!
    expect(s.scenario.id).toBe("arkham");
    expect(s.locations.find((l) => l.id === "01124")).toBeUndefined();
    expect(s.investigators[0].locationId).toBe("01125");
    expect(s.investigators[0].deckCardCodes).toContain("01117");
    expect(s.investigators[0].horror).toBe(1); // Mental trauma applied!
    expect(s.enemies.some((e) => e.card.canonicalCode === "01169")).toBe(true);

    // Resolve Midnight Masks R2 (Past Midnight, 6 Cultists got away -> +3 doom in Devourer Below!)
    s.pendingPrompt = buildResolutionPrompt(s, "R2");
    expect(s.campaignLog.flags.pastMidnight).toBe(true);
    expect(s.campaignLog.cultistsEscaped.length).toBe(6);
    s = gameReducer(s, { type: "PROCEED_RESOLUTION" });

    // Now in Devourer Below: Agenda 1a starts with 3 doom, Elder Thing added, 2 random cards discarded at mulligan!
    expect(s.scenario.id).toBe("tentacles");
    expect(s.scenario.agendaDoom).toBe(3);
    expect(s.chaosBag).toContain("elder_thing");
    s = gameReducer(s, { type: "DISMISS_STORY" });
    s = gameReducer(s, { type: "SUBMIT_MULLIGAN", investigatorId: "inv1", discardUids: [] });
    expect(s.investigators[0].hand.length).toBe(3); // 5 - 2 Past Midnight discard!
  });

  it("handles Agenda 3a R3 on The Gathering when investigators are at Act 1", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy("torch"));
    s.scenario.agendaIndex = 2; // Agenda 3a
    advanceAgenda(s);
    const sAfter = gameReducer(s, { type: "DISMISS_STORY" });
    expect(sAfter.pendingPrompt?.type).toBe("resolution");
    if (sAfter.pendingPrompt?.type === "resolution") {
      expect(sAfter.pendingPrompt.resolutionId).toBe("R3");
      expect(sAfter.campaignLog.flags.ghoulPriestAlive).toBe(true);
    }
  });

  it("applies Gathering Tablet damage unconditionally even on a successful test", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch"));
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    spawnEnemyFromCard(s, getCoreCard("01160"), s.investigators[0]); // Ghoul Minion
    startSkillTest(s, {
      investigatorId: "inv1",
      skill: "combat",
      difficulty: 1,
      difficultyLabel: "Easy Fight",
      context: { kind: "investigate", locationId: "01111" },
    });
    if (s.pendingPrompt?.type !== "skill_test") throw new Error("Expected skill test");
    s.pendingPrompt.test.revealedTokens = ["tablet"];
    recalcSkillTest(s, s.pendingPrompt.test);
    expect(s.pendingPrompt.test.succeeded).toBe(true); // Combat 4 - 2 = 2 >= 1
    s.pendingPrompt.test.stage = "resolved";
    const sAfter = gameReducer(s, { type: "ST_CLOSE_RESULT" });
    expect(sAfter.investigators[0].damage).toBe(1); // Tablet still deals 1 dmg!
  });

  it("handles Friendly Fire on failed Fight against ally-engaged enemy & Wendy's Amulet recursion", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch"));
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    const ghoul = spawnEnemyFromCard(s, getCoreCard("01160"), s.investigators[1])!;
    ghoul.engagedWith = "inv2"; // Engaged with Wendy, NOT Roland
    startSkillTest(s, {
      investigatorId: "inv1",
      skill: "combat",
      difficulty: 4,
      difficultyLabel: "Fight Ghoul",
      context: { kind: "fight", enemyUid: ghoul.uid, baseDamage: 1 },
    });
    if (s.pendingPrompt?.type !== "skill_test") throw new Error("Expected skill test");
    s.pendingPrompt.test.revealedTokens = ["auto_fail"];
    recalcSkillTest(s, s.pendingPrompt.test);
    s.pendingPrompt.test.stage = "resolved";
    const sAfterFF = gameReducer(s, { type: "ST_CLOSE_RESULT" });
    expect(sAfterFF.investigators[1].damage).toBe(1); // Wendy took friendly fire damage!

    // Wendy's Amulet: plays topmost event from discard & places it on bottom of deck
    const wendy = sAfterFF.investigators[1];
    wendy.assets.push({
      uid: "amulet_1",
      card: getCoreCard("01014"),
      ownerId: "inv2",
      controllerId: "inv2",
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 0,
      attachedByUids: [],
    });
    wendy.discard.push({
      uid: "ec_disc",
      card: getCoreCard("01088"), // Emergency Cache (event, cost 0, +3 res)
      ownerId: "inv2",
      controllerId: "inv2",
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 0,
      attachedByUids: [],
    });
    sAfterFF.activeInvestigatorId = "inv2";
    sAfterFF.investigators[1].actionsRemaining = 3;
    const resBefore = wendy.resources;
    const deckLenBefore = wendy.deck.length;
    const sAfterAmulet = gameReducer(sAfterFF, {
      type: "ACTION_PLAY_CARD",
      investigatorId: "inv2",
      cardUid: "ec_disc",
      fromDiscard: true,
    });
    expect(sAfterAmulet.investigators[1].resources).toBe(resBefore + 3);
    expect(sAfterAmulet.investigators[1].deck.length).toBe(deckLenBefore + 1);
    expect(sAfterAmulet.investigators[1].deck.at(-1)?.uid).toBe("ec_disc"); // Bottom of deck!
  });

  it("records phase transitions, reveals Mythos encounter draws before resolving, and logs mythosDrawnCards", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy("torch", 555));
    expect(s.phaseEvents.map((e) => e.phase)).toEqual(["investigation"]);
    s.round = 2;
    beginMythosPhase(s);
    expect(s.phaseEvents.map((e) => e.phase)).toEqual(["investigation", "mythos"]);
    expect(s.pendingPrompt?.type).toBe("story");
    if (s.pendingPrompt?.type === "story") {
      expect(s.pendingPrompt.kind).toBe("mythos_draw");
      expect(s.pendingPrompt.card).toBeDefined();
      expect(s.scenario.mythosDrawnCards.length).toBe(1);
      expect(s.scenario.mythosDrawnCards[0].card.code).toBe(s.pendingPrompt.card!.code);
    }
  });

  it("attaches Attic location sourceCard onto damage/horror assignment when investigator has sanity soak", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch", 777));
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    s.investigators[0].clues = 4;
    s = gameReducer(s, { type: "ACTION_ADVANCE_ACT", investigatorId: "inv1" });
    s = gameReducer(s, { type: "DISMISS_STORY" });
    // Give Roland a sanity-soaking ally (Beat Cop has health 2, Holy Rosary 01059 has sanity 2)
    s.investigators[0].assets.push({
      uid: "hr_1",
      card: getCoreCard("01059"),
      ownerId: "inv1",
      controllerId: "inv1",
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 0,
      attachedByUids: [],
    });
    moveInvestigatorToLocation(s, s.investigators[0], "01113");
    expect(s.pendingPrompt?.type).toBe("assign_damage_horror");
    if (s.pendingPrompt?.type === "assign_damage_horror") {
      expect(s.pendingPrompt.assignment.sourceCard?.canonicalCode).toBe("01113");
    }
  });

  it("auto-populates sourceCard on encounter skill tests (Rotting Remains)", () => {
    const s = advanceThroughSetup(makeStandardRolandWendy("torch", 808));
    const rotting: CardInstance = {
      uid: "rr_1",
      card: getCoreCard("01163"),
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
    };
    resolveEncounterDraw(s, s.investigators[0], rotting, { type: "none" });
    expect(s.pendingPrompt?.type).toBe("skill_test");
    if (s.pendingPrompt?.type === "skill_test") {
      expect(s.pendingPrompt.test.context.sourceCardCode).toBe("01163");
      expect(s.pendingPrompt.test.context.sourceCard?.canonicalCode).toBe("01163");
      expect(s.pendingPrompt.test.context.sourceCard?.name).toBe("Rotting Remains");
    }
  });

  it("lets an investigator use Flashlight during an Investigate skill test once and spends 1 supply", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch", 809));
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    const inv = s.investigators[0];
    inv.assets.push({
      uid: "fl_1",
      card: getCoreCard("01087"),
      ownerId: inv.id,
      controllerId: inv.id,
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 3,
      usesType: "supply",
      attachedByUids: [],
    });

    s = gameReducer(s, { type: "ACTION_INVESTIGATE", investigatorId: "inv1" });
    expect(s.pendingPrompt?.type).toBe("skill_test");
    if (s.pendingPrompt?.type !== "skill_test") return;

    const beforeDiff = s.pendingPrompt.test.difficulty;
    const optsBefore = getUsableAssetsForSkillTest(s, s.investigators[0], s.pendingPrompt.test);
    expect(optsBefore.some((o) => o.asset.uid === "fl_1" && o.actionKind === "use_asset")).toBe(true);

    s = gameReducer(s, { type: "ST_USE_ASSET", investigatorId: "inv1", assetUid: "fl_1" });
    expect(s.pendingPrompt?.type).toBe("skill_test");
    if (s.pendingPrompt?.type !== "skill_test") return;

    expect(s.pendingPrompt.test.difficulty).toBe(Math.max(0, beforeDiff - 2));
    expect(s.pendingPrompt.test.context.usesFlashlight).toBe(true);
    expect(s.investigators[0].assets.find((a) => a.uid === "fl_1")?.uses).toBe(2);
    expect(getUsableAssetsForSkillTest(s, s.investigators[0], s.pendingPrompt.test).some((o) => o.asset.uid === "fl_1")).toBe(false);

    // Double-use on same test is rejected
    s = gameReducer(s, { type: "ST_USE_ASSET", investigatorId: "inv1", assetUid: "fl_1" });
    expect(s.investigators[0].assets.find((a) => a.uid === "fl_1")?.uses).toBe(2);
  });

  it("lets an investigator apply .45 Automatic during a Fight skill test and spends 1 ammo", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch", 810));
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    const inv = s.investigators[0];
    inv.assets.push({
      uid: "gun_1",
      card: getCoreCard("01016"),
      ownerId: inv.id,
      controllerId: inv.id,
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 4,
      usesType: "ammo",
      attachedByUids: [],
    });
    const ghoul = spawnEnemyFromCard(s, getCoreCard("01160"), inv)!;
    s = gameReducer(s, { type: "ACTION_FIGHT", investigatorId: "inv1", enemyUid: ghoul.uid });
    expect(s.pendingPrompt?.type).toBe("skill_test");
    if (s.pendingPrompt?.type !== "skill_test") return;

    const baseBefore = s.pendingPrompt.test.baseSkillValue;
    const opts = getUsableAssetsForSkillTest(s, s.investigators[0], s.pendingPrompt.test);
    expect(opts.some((o) => o.asset.uid === "gun_1" && o.actionKind === "use_asset")).toBe(true);

    s = gameReducer(s, { type: "ST_USE_ASSET", investigatorId: "inv1", assetUid: "gun_1" });
    expect(s.pendingPrompt?.type).toBe("skill_test");
    if (s.pendingPrompt?.type !== "skill_test") return;

    expect(s.pendingPrompt.test.baseSkillValue).toBe(baseBefore + 1);
    expect(s.pendingPrompt.test.context.baseDamage).toBe(2);
    expect(s.pendingPrompt.test.context.sourceCardCode).toBe("01016");
    expect(s.investigators[0].assets.find((a) => a.uid === "gun_1")?.uses).toBe(3);
    expect(getUsableAssetsForSkillTest(s, s.investigators[0], s.pendingPrompt.test).some((o) => o.asset.uid === "gun_1")).toBe(false);
  });

  it("places Lita Chantler in the Parlor on Act 2 advance, supports legacy fallback, and moves her to assets on Parley", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch", 911));
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    // Advance Act 1 -> Hallway/Attic/Cellar/Parlor in play
    advanceAct(s);
    s = gameReducer(s, { type: "DISMISS_STORY" });
    // Advance Act 2 -> Parlor revealed, Lita placed in Parlor attachments
    advanceAct(s);
    s = gameReducer(s, { type: "DISMISS_STORY" });

    const parlor = s.locations.find((l) => l.id === "01115")!;
    expect(parlor.revealed).toBe(true);
    expect(parlor.attachments.some((a) => a.card.canonicalCode === "01117")).toBe(true);
    expect(s.scenario.setAsideCards.some((c) => c.card.canonicalCode === "01117")).toBe(false);
    expect(getLocationDisplayCards(s, parlor).some((c) => c.card.canonicalCode === "01117")).toBe(true);

    // Move Roland into Parlor and initiate Parley Lita
    s.investigators[0].locationId = "01115";
    s.investigators[0].actionsRemaining = 3;
    s = gameReducer(s, { type: "ACTION_ACTIVATE_LOCATION", investigatorId: "inv1", locationId: "01115" });
    expect(s.pendingPrompt?.type).toBe("skill_test");
    if (s.pendingPrompt?.type === "skill_test") {
      expect(s.pendingPrompt.test.context.kind).toBe("parley_lita");
      expect(s.pendingPrompt.test.context.sourceCard?.canonicalCode).toBe("01117");
      s.pendingPrompt.test.revealedTokens = ["+1"];
      s.pendingPrompt.test.baseSkillValue = 4;
      recalcSkillTest(s, s.pendingPrompt.test);
      s.pendingPrompt.test.stage = "resolved";
      s = gameReducer(s, { type: "ST_CLOSE_RESULT" });
    }
    const parlorAfter = s.locations.find((l) => l.id === "01115")!;
    expect(parlorAfter.attachments.some((a) => a.card.canonicalCode === "01117")).toBe(false);
    expect(s.investigators[0].assets.some((a) => a.card.canonicalCode === "01117")).toBe(true);

    // Legacy fallback: older save where Lita is still in setAsideCards while Parlor is revealed
    const legacy = advanceThroughSetup(makeStandardRolandWendy("torch", 912));
    advanceAct(legacy);
    const legacyParlor = legacy.locations.find((l) => l.id === "01115")!;
    legacyParlor.revealed = true;
    expect(legacyParlor.attachments.length).toBe(0);
    expect(getLocationDisplayCards(legacy, legacyParlor).some((c) => c.card.canonicalCode === "01117")).toBe(true);
  });

  it("preserves end_of_round continuation when Gathering Act 2 advances and spawns Ghoul Priest", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch", 920));
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    // Advance Act 1 -> Hallway, Attic, Cellar, Parlor in play, investigators moved to Hallway
    advanceAct(s);
    s = gameReducer(s, { type: "DISMISS_STORY" });

    // Place investigators in Hallway with 6 total clues during Round 1 Upkeep
    s.round = 1;
    s.phase = "upkeep";
    s.investigators[0].locationId = "01112";
    s.investigators[1].locationId = "01112";
    s.investigators[0].clues = 3;
    s.investigators[1].clues = 3;

    runEndOfRoundEffects(s, 0);
    expect(s.pendingPrompt?.type).toBe("choose_option");
    s = gameReducer(s, { type: "CHOOSE_OPTION", optionId: "advance" });

    // Act 2b story prompt opens with Ghoul Priest spawned & Lita in Parlor
    expect(s.enemies.some((e) => e.card.canonicalCode === "01116")).toBe(true);
    const parlor = s.locations.find((l) => l.id === "01115")!;
    expect(parlor.attachments.some((a) => a.card.canonicalCode === "01117")).toBe(true);
    expect(s.pendingPrompt?.type).toBe("story");
    if (s.pendingPrompt?.type === "story") {
      expect(s.pendingPrompt.continuation).toEqual({ type: "end_of_round_next", step: 1 });
    }

    // Dismissing Act 2b must advance into Round 2 Mythos phase, NOT remain stuck in upkeep!
    s = gameReducer(s, { type: "DISMISS_STORY" });
    expect(s.round).toBe(2);
    expect(s.phase).toBe("mythos");
    expect(s.pendingPrompt).not.toBeNull();
  });

  it("recovers already-saved games stuck in upkeep with null pendingPrompt after Ghoul Priest spawns", () => {
    let stuck = advanceThroughSetup(makeStandardRolandWendy("torch", 921));
    advanceAct(stuck);
    stuck = gameReducer(stuck, { type: "DISMISS_STORY" });
    advanceAct(stuck);
    stuck = gameReducer(stuck, { type: "DISMISS_STORY" });
    // Simulate legacy pre-fix save: stuck in upkeep with pendingPrompt = null and Lita in setAsideCards
    stuck.round = 2;
    stuck.phase = "upkeep";
    stuck.pendingPrompt = null;
    stuck.promptQueue = [];
    const parlor = stuck.locations.find((l) => l.id === "01115")!;
    const litaIdx = parlor.attachments.findIndex((a) => a.card.canonicalCode === "01117");
    if (litaIdx !== -1) {
      const [lita] = parlor.attachments.splice(litaIdx, 1);
      lita.attachedTo = undefined;
      stuck.scenario.setAsideCards.push(lita);
    }

    const recovered = recoverStuckSavedState(stuck);
    expect(recovered.round).toBe(3);
    expect(recovered.phase).toBe("mythos");
    expect(recovered.pendingPrompt).not.toBeNull();
    // Legacy Lita migrated into Parlor attachments too
    expect(recovered.locations.find((l) => l.id === "01115")?.attachments.some((a) => a.card.canonicalCode === "01117")).toBe(true);
    // Healthy mid-turn investigation save is left untouched
    let healthy = advanceThroughSetup(makeStandardRolandWendy("torch", 922));
    healthy = gameReducer(healthy, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    const afterHealthy = recoverStuckSavedState(healthy);
    expect(afterHealthy.phase).toBe("investigation");
    expect(afterHealthy.round).toBe(healthy.round);
    expect(afterHealthy.pendingPrompt).toBeNull();
  });

  it("supports multiple-copy XP upgrades, swaps lower-XP copies, and enforces deck_limit 2", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("torch", 930));
    const daisy = s.investigators[1];
    daisy.card = getCoreCard("01002");
    daisy.name = "Daisy Walker";
    daisy.xp = 4;
    daisy.deckCardCodes = ["01030", "01030", "01031", "01032"];
    daisy.cardsByCode["01030"] = getCoreCard("01030");
    s.pendingPrompt = buildResolutionPrompt(s, "R1");
    // Reset Daisy XP explicitly to 4 after buildResolutionPrompt awards scenario XP
    s.investigators[1].xp = 4;

    s = gameReducer(s, {
      type: "PROCEED_RESOLUTION",
      addLitaToInvId: "inv1",
      upgrades: [
        { invId: "inv2", addCode: "01040" }, // Magnifying Glass (1)
        { invId: "inv2", addCode: "01040" }, // 2nd Magnifying Glass (1)
        { invId: "inv2", addCode: "01040" }, // 3rd should be blocked by deck_limit: 2
      ],
    });
    const daisyAfter = s.investigators[1];
    expect(daisyAfter.xp).toBe(2); // Spent 2 XP, 3rd copy rejected
    expect(daisyAfter.deckCardCodes.filter((c) => c === "01040").length).toBe(2);
    expect(daisyAfter.deckCardCodes.filter((c) => c === "01030").length).toBe(0); // Both Lv0 swapped out!
  });
});

function makeStubCard(overrides: Partial<ArkhamCard> & { code: string; name: string }): ArkhamCard {
  return {
    canonicalCode: overrides.code,
    pack_code: "dwl",
    type_code: "asset",
    type_name: "Asset",
    faction_code: "guardian",
    quantity: 1,
    skill_willpower: 0,
    skill_intellect: 0,
    skill_combat: 0,
    skill_agility: 0,
    skill_wild: 0,
    is_unique: false,
    double_sided: false,
    ...overrides,
  };
}

function makeInst(card: ArkhamCard, ownerId: string, uid: string, extra?: Partial<CardInstance>): CardInstance {
  return {
    uid,
    card: { ...card, canonicalCode: card.canonicalCode || card.code },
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
    ...extra,
  };
}

function makeDwlTestDeck(invCard: ArkhamCard, codes: string[], id: string, extraCards: Record<string, ArkhamCard> = {}): LoadedDeck {
  const byCode: Record<string, ArkhamCard> = { ...ALL_BUNDLED_CARDS_BY_CODE, ...extraCards };
  const counts: Record<string, number> = {};
  for (const c of codes) counts[c] = (counts[c] ?? 0) + 1;
  const entries = Object.entries(counts).map(([code, quantity]) => ({
    card: byCode[code],
    quantity,
    supportTier: "scripted" as const,
  }));
  return {
    id,
    sourceUrl: `https://arkhamdb.com/deck/view/${id}`,
    name: `${invCard.name} Unit Deck`,
    investigator: { ...invCard, canonicalCode: invCard.canonicalCode || invCard.code },
    investigatorTier: "scripted",
    entries,
    totalDeckCards: codes.length,
    cardsByCode: byCode,
    cardSupport: { scripted: codes.length, autoParsed: 0, manualAssist: 0, total: codes.length },
    warnings: [],
  };
}

describe("Daniela Reyes (#6515017), Dunwich Investigators & Mark Harrigan", () => {
  const danielaCard = makeStubCard({
    code: "12001",
    name: "Daniela Reyes",
    type_code: "investigator",
    type_name: "Investigator",
    skill_willpower: 3,
    skill_intellect: 2,
    skill_combat: 5,
    skill_agility: 2,
    health: 9,
    sanity: 5,
  });
  const wrenchCard = makeStubCard({ code: "12002", name: "Daniela's Wrench", slot: "Hand", cost: 2, traits: "Item. Tool. Weapon." });
  const ihwCard = makeStubCard({ code: "12003", name: "In Harm's Way", type_code: "treachery", type_name: "Treachery", subtype_code: "weakness" });
  const enchBladeCard = makeStubCard({ code: "05118", name: "Enchanted Blade", slot: "Hand. Arcane", cost: 3, traits: "Item. Relic. Weapon. Spell." });
  const toeToToeCard = makeStubCard({ code: "08020", name: "Toe to Toe", type_code: "event", type_name: "Event", cost: 0 });
  const takeHeartCard = makeStubCard({ code: "04201", name: "Take Heart", type_code: "skill", type_name: "Skill", faction_code: "survivor" });
  const ttiCard = makeStubCard({ code: "04150", name: "Take the Initiative", type_code: "skill", type_name: "Skill", skill_wild: 3 });
  const daringCard = makeStubCard({ code: "06111", name: "Daring", type_code: "skill", type_name: "Skill", skill_wild: 3 });
  const fleshWardCard = makeStubCard({ code: "60106", name: "Flesh Ward", slot: "Arcane", cost: 3, health: 2 });
  const standTogetherCard = makeStubCard({ code: "60118", name: "Stand Together", type_code: "event", type_name: "Event", cost: 0 });
  const alekseyCard = makeStubCard({ code: "12072", name: "Aleksey Saburov", slot: "Ally", cost: 3, health: 3, sanity: 2, traits: "Ally." });
  const markCard = makeStubCard({
    code: "03001",
    name: "Mark Harrigan",
    type_code: "investigator",
    type_name: "Investigator",
    skill_willpower: 3,
    skill_intellect: 2,
    skill_combat: 5,
    skill_agility: 3,
    health: 9,
    sanity: 5,
  });
  const sophieCard = makeStubCard({ code: "03009", name: "Sophie", text: "In Loving Memory." });

  it("supports Daniela Reyes (#6515017) counter-attack, Elder Sign, Wrench, Enchanted Blade dual slot, Flesh Ward, In Harm's Way, and Aleksey", () => {
    const extras: Record<string, ArkhamCard> = {
      "12002": wrenchCard,
      "12003": ihwCard,
      "05118": enchBladeCard,
      "08020": toeToToeCard,
      "04201": takeHeartCard,
      "04150": ttiCard,
      "06111": daringCard,
      "60106": fleshWardCard,
      "60118": standTogetherCard,
      "12072": alekseyCard,
    };
    const filler = Array(20).fill("01020");
    let s = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(danielaCard, ["12002", "12003", "05118", "08020", "04201", "04150", "06111", "60106", "60118", "12072", ...filler], "6515017", extras),
        deck2: makeDwlTestDeck(getDwlCard("02002"), [...Array(30).fill("02107")], "21596"),
        difficulty: "standard",
        startScenarioId: "torch",
        mode: "campaign",
        seed: 777,
      })
    );
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    const daniela = s.investigators[0];

    // Dual slot: Enchanted Blade fills BOTH 1 Hand and 1 Arcane slot
    const eb = makeInst(enchBladeCard, daniela.id, "eb1", { uses: 3, usesType: "charge" });
    daniela.assets = [makeInst(getCoreCard("01020"), daniela.id, "m1"), makeInst(getCoreCard("01020"), daniela.id, "m2")];
    expect(getSlotConflicts(daniela, enchBladeCard)).not.toBeNull();
    daniela.assets = [eb];
    expect(getSlotConflicts(daniela, makeStubCard({ code: "t1", name: "Hand2", slot: "Hand" }))).toBeNull();
    expect(getSlotConflicts(daniela, makeStubCard({ code: "t2", name: "Arc2", slot: "Arcane" }))).toBeNull();

    // Flesh Ward cancels 1 dmg on enemy attack & Daniela counter-attacks
    const fw = makeInst(fleshWardCard, daniela.id, "fw1", { uses: 4, usesType: "charge" });
    const wrench = makeInst(wrenchCard, daniela.id, "wr1");
    const aleksey = makeInst(alekseyCard, daniela.id, "ak1", { damage: 2 });
    daniela.assets.push(fw, wrench, aleksey);
    const ghoul = spawnEnemyFromCard(s, getCoreCard("01160"), daniela)!; // 1 dmg / 1 hor
    executeEnemyAttack(s, ghoul, daniela, { type: "none" }, false);
    expect(daniela.danielaUsedThisRound).toBe(true);
    expect(fw.uses).toBe(3);
    // Remaining 1 horror can be soaked by Aleksey -> assign_damage_horror first, then Daniela counter-attack skill_test
    expect(s.pendingPrompt?.type).toBe("assign_damage_horror");
    if (s.pendingPrompt?.type === "assign_damage_horror") {
      expect(s.pendingPrompt.assignment.damage).toBe(0); // 1 dmg cancelled by Flesh Ward!
      expect(s.pendingPrompt.assignment.horror).toBe(1);
    }
    s = gameReducer(s, { type: "SUBMIT_DAMAGE_ASSIGNMENT", invDamage: 0, invHorror: 1, assetAssignments: [] });
    expect(s.investigators[0].damage).toBe(0);
    expect(s.pendingPrompt?.type).toBe("skill_test"); // Counter-attack fight test surfaced next!
    s.pendingPrompt = null;

    // Elder Sign gives +1 and immediateEffect deal 1 dmg
    const es = evaluateChaosToken(s, daniela, "elder_sign", false, false);
    expect(es.modifier).toBe(1);
    expect(es.immediateEffect?.dealDamageHere).toBe(1);

    // Aleksey Saburov heals 1 dmg when turn begins
    startInvestigatorTurn(s, daniela.id);
    expect(s.investigators[0].assets.find((a) => a.uid === "ak1")?.damage).toBe(1);

    // Daniela's Wrench fast goad triggers attack
    s.enemies[0].engagedWith = null;
    s = gameReducer(s, { type: "FAST_ACTIVATE_ASSET", investigatorId: "inv1", assetUid: "wr1" });
    expect(s.investigators[0].assets.find((a) => a.uid === "wr1")?.exhausted).toBe(true);
    s.pendingPrompt = null;

    // Stand Together (60118) gives +2 resources to both co-located investigators
    const dResBefore = s.investigators[0].resources;
    const rResBefore = s.investigators[1].resources;
    s.investigators[0].hand.push(makeInst(standTogetherCard, "inv1", "st60118"));
    s = gameReducer(s, { type: "ACTION_PLAY_CARD", investigatorId: "inv1", cardUid: "st60118" });
    expect(s.investigators[0].resources).toBe(dResBefore + 2);
    expect(s.investigators[1].resources).toBe(rResBefore + 2);

    // Toe to Toe (08020) deals 2 dmg to enemy (defeating 2HP ghoul!) & In Harm's Way (12003) triggers 1 dmg
    s.investigators[0].threatArea.push({
      uid: "ihw_t",
      card: ihwCard,
      investigatorId: "inv1",
      clues: 0,
      resources: 0,
      horror: 0,
      damage: 0,
      doom: 0,
      usedThisRound: 0,
    });
    const dDmgBefore = s.investigators[0].damage;
    s.investigators[0].hand.push(makeInst(toeToToeCard, "inv1", "ttt1"));
    s.investigators[0].actionsRemaining = 3;
    s = gameReducer(s, { type: "ACTION_PLAY_CARD", investigatorId: "inv1", cardUid: "ttt1" });
    expect(s.enemies.some((e) => e.uid === ghoul.uid)).toBe(false);
    expect(s.investigators[0].damage).toBeGreaterThan(dDmgBefore);
  });

  it("supports Take Heart (04201), Take the Initiative (04150), and Daring (06111)", () => {
    const extras: Record<string, ArkhamCard> = {
      "04201": takeHeartCard,
      "04150": ttiCard,
      "06111": daringCard,
    };
    let s = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(danielaCard, ["04201", "04150", "06111", ...Array(27).fill("01020")], "6515017", extras),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "torch",
        mode: "campaign",
        seed: 778,
      })
    );
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    const inv = s.investigators[0];
    inv.hand = [
      makeInst(takeHeartCard, inv.id, "th1"),
      makeInst(ttiCard, inv.id, "tti1"),
      makeInst(daringCard, inv.id, "dar1"),
    ];
    s.actionsCompletedThisPhase = 2;
    startSkillTest(s, {
      investigatorId: inv.id,
      skill: "intellect",
      difficulty: 10,
      difficultyLabel: "Hard Test",
      context: { kind: "investigate", locationId: inv.locationId },
    });
    // Commit Take the Initiative (3 - 2 = +1 icon), Take Heart, Daring
    s = gameReducer(s, { type: "ST_TOGGLE_COMMIT", investigatorId: inv.id, cardUid: "tti1" });
    s = gameReducer(s, { type: "ST_TOGGLE_COMMIT", investigatorId: inv.id, cardUid: "th1" });
    s = gameReducer(s, { type: "ST_TOGGLE_COMMIT", investigatorId: inv.id, cardUid: "dar1" });
    if (s.pendingPrompt?.type !== "skill_test") throw new Error("Expected skill_test");
    expect(s.pendingPrompt.test.context.daringActive).toBe(true);
    expect(s.pendingPrompt.test.modifiedSkillValue).toBe(inv.card.skill_intellect + 1 + 3); // TTI +1, Daring +3

    // Force failure and resolve: Take Heart draws 2 + gains 2 res, Daring draws 1
    const resBefore = s.investigators[0].resources;
    const handBefore = s.investigators[0].hand.length;
    s.pendingPrompt.test.revealedTokens = ["auto_fail"];
    recalcSkillTest(s, s.pendingPrompt.test);
    s.pendingPrompt.test.stage = "resolved";
    s = gameReducer(s, { type: "ST_CLOSE_RESULT" });
    expect(s.investigators[0].resources).toBe(resBefore + 2);
    expect(s.investigators[0].hand.length).toBe(handBefore + 3); // +2 Take Heart, +1 Daring
  });

  it("supports Zoey, Rex, Jenny, Jim, Ashcan Pete + Duke, and Mark Harrigan + Sophie", () => {
    // Pete (Duke starts in play, discard-to-ready) & Mark (Sophie starts in play, draw on dmg, flip at 5 dmg)
    const s = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02005"), ["02014", "02015", ...Array(28).fill("02116")], "381"),
        deck2: makeDwlTestDeck(markCard, ["03009", ...Array(29).fill("01020")], "2932", { "03009": sophieCard }),
        difficulty: "standard",
        startScenarioId: "extracurricular_activity",
        mode: "campaign",
        seed: 779,
      })
    );
    const pete = s.investigators[0];
    const mark = s.investigators[1];
    expect(pete.assets.some((a) => a.card.canonicalCode === "02014")).toBe(true);
    expect(mark.assets.some((a) => a.card.canonicalCode === "03009")).toBe(true);

    // Pete discard-to-ready Duke
    const duke = pete.assets.find((a) => a.card.canonicalCode === "02014")!;
    duke.exhausted = true;
    const handBeforePete = pete.hand.length;
    const sPete = gameReducer(s, { type: "FAST_ACTIVATE_INVESTIGATOR", investigatorId: "inv1" });
    expect(sPete.investigators[0].assets.find((a) => a.uid === duke.uid)?.exhausted).toBe(false);
    expect(sPete.investigators[0].hand.length).toBe(handBeforePete - 1);

    // Mark draws on taking damage and flips Sophie at 5 damage
    const markHandBefore = sPete.investigators[1].hand.length;
    queueDamageAssignment(sPete, {
      investigatorId: "inv2",
      damage: 5,
      horror: 0,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Test Hit",
      isEnemyAttack: false,
    });
    const sMark = gameReducer(sPete, { type: "SUBMIT_DAMAGE_ASSIGNMENT", invDamage: 5, invHorror: 0, assetAssignments: [] });
    expect(sMark.investigators[1].hand.length).toBe(markHandBefore + 1);
    expect(sMark.investigators[1].sophieFlipped).toBe(true);

    // Zoey (+1 res on engage), Rex (+1 clue on succeed by 2+), Jenny (+2 Upkeep res), Jim (Skull = 0)
    const sDwl = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), ["02006", "02007", ...Array(28).fill("02105")], "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02004"), ["02012", "02013", ...Array(28).fill("02029")], "22268"),
        difficulty: "standard",
        startScenarioId: "extracurricular_activity",
        mode: "campaign",
        seed: 780,
      })
    );
    const zoey = sDwl.investigators[0];
    const jim = sDwl.investigators[1];
    const zRes = zoey.resources;
    const rat = spawnEnemyFromCard(sDwl, getCoreCard("01159"), zoey)!;
    expect(zoey.resources).toBe(zRes + 1); // Already fired in spawnEnemyFromCard
    onEnemyEngagedInvestigator(sDwl, zoey, rat);
    expect(zoey.resources).toBe(zRes + 2);
    expect(evaluateChaosToken(sDwl, jim, "skull", false, false).modifier).toBe(0);

    // Jenny +2 Upkeep resources
    const sJenny = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02003"), ["02010", "02011", ...Array(28).fill("02116")], "1179"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), ["02008", "02009", ...Array(28).fill("02107")], "21596"),
        difficulty: "standard",
        startScenarioId: "the_house_always_wins",
        mode: "campaign",
        seed: 781,
      })
    );
    const jennyResBefore = sJenny.investigators[0].resources;
    beginUpkeepPhase(sJenny);
    expect(sJenny.investigators[0].resources).toBe(jennyResBefore + 2);

    // Rex +1 clue when succeeding investigation by 2+
    const rex = sJenny.investigators[1];
    const loc = sJenny.locations.find((l) => l.id === rex.locationId)!;
    loc.clues = 4;
    rex.clues = 0;
    startSkillTest(sJenny, {
      investigatorId: rex.id,
      skill: "intellect",
      difficulty: 1,
      difficultyLabel: "Investigate",
      context: { kind: "investigate", locationId: loc.id },
    });
    if (sJenny.pendingPrompt?.type !== "skill_test") throw new Error("Expected skill_test");
    sJenny.pendingPrompt.test.baseSkillValue = 4;
    sJenny.pendingPrompt.test.revealedTokens = ["0"];
    recalcSkillTest(sJenny, sJenny.pendingPrompt.test);
    sJenny.pendingPrompt.test.stage = "resolved";
    const sAfterRex = gameReducer(sJenny, { type: "ST_CLOSE_RESULT" });
    expect(sAfterRex.investigators[1].clues).toBe(2); // 1 normal + 1 Rex reaction
  });
});

describe("Dunwich Legacy Keywords, Weaknesses & All 8 Scenarios", () => {
  it("enforces Permanent (Indebted -2 res, Charisma +1 Ally slot), Exceptional (2x XP), and Exile", () => {
    const s = createInitialCampaignState({
      deck1: makeDwlTestDeck(getDwlCard("02001"), ["02037", "02158", "02114", "02271", ...Array(26).fill("02105")], "dwl_kw"),
      deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
      difficulty: "standard",
      startScenarioId: "extracurricular_activity",
      mode: "campaign",
      seed: 800,
    });
    const inv = s.investigators[0];
    expect(inv.resources).toBe(3); // Indebted (02037): starts with 5 - 2 = 3 resources!
    expect(getSlotLimits(inv).Ally).toBe(2); // Charisma (02158): +1 Ally slot!
    // Exceptional cards cost 2x XP
    expect(getCardXpCost(getDwlCard("02230"))).toBe(4); // Lucky Dice (2) -> 4 XP
    expect(getCardXpCost(getDwlCard("02266"))).toBe(6); // Ace in the Hole (3) -> 6 XP
    expect(getCardXpCost(getDwlCard("02305"))).toBe(8); // Gold Pocket Watch (4) -> 8 XP

    // Exile: Fire Extinguisher (02114) abilityIndex 1 removes from deck and logs in exiledCardCodes
    let s2 = advanceThroughSetup(s);
    s2 = gameReducer(s2, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    const fe = makeInst(getDwlCard("02114"), "inv1", "fe_exile");
    s2.investigators[0].assets.push(fe);
    spawnEnemyFromCard(s2, getCoreCard("01159"), s2.investigators[0]);
    s2 = gameReducer(s2, { type: "ACTION_ACTIVATE_ASSET", investigatorId: "inv1", assetUid: "fe_exile", abilityIndex: 1 });
    expect(s2.investigators[0].exiledCardCodes).toContain("02114");
    expect(s2.investigators[0].assets.some((a) => a.uid === "fe_exile")).toBe(false);

    // Exile: Stroke of Luck (02271) auto-succeeds test & records exile
    startSkillTest(s2, {
      investigatorId: "inv1",
      skill: "willpower",
      difficulty: 6,
      difficultyLabel: "Willpower Test",
      context: { kind: "treachery", sourceName: "Test" },
    });
    s2.investigators[0].hand.push(makeInst(getDwlCard("02271"), "inv1", "sol_1"));
    s2 = gameReducer(s2, { type: "ST_TOGGLE_COMMIT", investigatorId: "inv1", cardUid: "sol_1" });
    if (s2.pendingPrompt?.type !== "skill_test") throw new Error();
    s2.pendingPrompt.test.revealedTokens = ["-8"];
    recalcSkillTest(s2, s2.pendingPrompt.test);
    s2.pendingPrompt.test.stage = "token_reaction";
    s2 = gameReducer(s2, { type: "ST_TOKEN_REACTION", choice: "stroke_of_luck" });
    expect(s2.investigators[0].exiledCardCodes).toContain("02271");
    if (s2.pendingPrompt?.type === "skill_test") {
      expect(s2.pendingPrompt.test.succeeded).toBe(true);
    }
  });

  it("handles Beyond the Veil (10 dmg on empty deck), Light of Aforgomon (direct dmg/hor), and 2-action Dunwich threat discards", () => {
    let s = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02005"), ["02014", "02015", "02038", "02039", ...Array(26).fill("02116")], "381"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "extracurricular_activity",
        mode: "campaign",
        seed: 801,
      })
    );
    s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: "inv1" });
    const inv = s.investigators[0];

    // Light of Aforgomon attached to Agenda forces damage/horror to be direct (bypasses soak assets!)
    inv.assets.push(makeInst(makeStubCard({ code: "soak1", name: "Guard Soak", health: 3, sanity: 3 }), inv.id, "soak_a"));
    s.scenario.agendaAttachments = [makeInst(getDwlCard("02085"), "encounter", "loa_1")];
    const dBeforeLoa = inv.damage;
    const hBeforeLoa = inv.horror;
    queueDamageAssignment(s, {
      investigatorId: inv.id,
      damage: 1,
      horror: 1,
      directDamage: 0,
      directHorror: 0,
      sourceName: "Direct Test",
      isEnemyAttack: false,
    });
    expect(s.pendingPrompt).toBeNull();
    expect(inv.damage).toBe(dBeforeLoa + 1);
    expect(inv.horror).toBe(hBeforeLoa + 1);
    s.scenario.agendaAttachments = [];

    // Beyond the Veil deals 10 damage when deck empties
    inv.deck = [];
    inv.discard = [makeInst(getCoreCard("01020"), inv.id, "d1")];
    inv.threatArea.push({
      uid: "btv_1",
      card: getDwlCard("02084"),
      investigatorId: inv.id,
      clues: 0,
      resources: 0,
      horror: 0,
      damage: 0,
      doom: 0,
      usedThisRound: 0,
    });
    drawPlayerCard(s, inv);
    expect(s.pendingPrompt?.type).toBe("assign_damage_horror");
    if (s.pendingPrompt?.type === "assign_damage_horror") {
      expect(s.pendingPrompt.assignment.damage).toBe(10);
    }
    s = gameReducer(s, { type: "SUBMIT_DAMAGE_ASSIGNMENT", invDamage: 10, invHorror: 0, assetAssignments: [] });
    expect(s.investigators[0].damage).toBeGreaterThanOrEqual(10);
    expect(s.investigators[0].eliminated).toBe(true);

    // 2-action discard for Wracked by Nightmares (02015), Internal Injury (02038), Chronophobia (02039)
    const inv2 = s.investigators[1];
    s.activeInvestigatorId = inv2.id;
    inv2.eliminated = false;
    inv2.turnEnded = false;
    for (const wCode of ["02015", "02038", "02039"]) {
      inv2.actionsRemaining = 3;
      inv2.threatArea.push({
        uid: `tr_${wCode}`,
        card: getDwlCard(wCode),
        investigatorId: inv2.id,
        clues: 0,
        resources: 0,
        horror: 0,
        damage: 0,
        doom: 0,
        usedThisRound: 0,
      });
      s = gameReducer(s, { type: "ACTION_ACTIVATE_THREAT", investigatorId: inv2.id, treacheryUid: `tr_${wCode}` });
      expect(s.investigators[1].threatArea.some((t) => t.uid === `tr_${wCode}`)).toBe(false);
      expect(s.investigators[1].actionsRemaining).toBe(1);
    }
  });

  it("initializes all 8 Dunwich Legacy scenarios cleanly with official chaos bag and progresses campaign with Interlude I", () => {
    for (const scId of DWL_SCENARIO_ORDER as readonly ScenarioId[]) {
      const s = createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: scId,
        mode: scId === "extracurricular_activity" || scId === "the_house_always_wins" ? "campaign" : "standalone",
        seed: 900,
      });
      expect(s.campaignId).toBe("dwl");
      expect(s.chaosBag).toEqual(DWL_CHAOS_BAGS.standard);
      expect(s.scenario.name).toBe(ALL_SCENARIO_META[scId].name);
      expect(s.locations.length).toBeGreaterThanOrEqual(1);
      expect(s.scenario.agendaDeck.length).toBeGreaterThanOrEqual(1);
      expect(s.scenario.actDeck.length).toBeGreaterThanOrEqual(1);
      expect(s.scenario.encounterDeck.length).toBeGreaterThan(5);
    }

    // Progression: I-A (rice rescued) -> I-B (morgan rescued) -> Interlude I (Armitage survives & offered!)
    let c = createInitialCampaignState({
      deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
      deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
      difficulty: "standard",
      startScenarioId: "extracurricular_activity",
      mode: "campaign",
      seed: 901,
    });
    c.campaignLog.flags.riceRescued = true;
    c.pendingPrompt = buildDwlResolutionPrompt(c, "R1");
    expect(c.pendingPrompt?.type === "resolution" && c.pendingPrompt.nextScenarioId).toBe("the_house_always_wins");
    c = gameReducer(c, { type: "PROCEED_RESOLUTION" });
    expect(c.scenario.id).toBe("the_house_always_wins");

    c.campaignLog.flags.morganRescued = true;
    c.pendingPrompt = buildDwlResolutionPrompt(c, "R2");
    expect(c.pendingPrompt?.type).toBe("resolution");
    if (c.pendingPrompt?.type === "resolution") {
      expect(c.pendingPrompt.nextScenarioId).toBe("the_miskatonic_museum");
      expect(c.pendingPrompt.interludeNotes?.length).toBeGreaterThan(0);
      expect(c.pendingPrompt.storyAssetOffers?.some((o) => o.code === "02040")).toBe(true);
    }
    c = gameReducer(c, { type: "PROCEED_RESOLUTION", storyAssetAssignments: { "02040": "inv1" } });
    expect(c.scenario.id).toBe("the_miskatonic_museum");
    expect(c.investigators[0].deckCardCodes).toContain("02040");
  });
});

describe("Multi-Candidate Enemy Spawn Location Choice", () => {
  it("prompts the player to choose among empty locations (no investigators & no enemies) for Acolyte and Wizard of the Order", () => {
    let s = advanceThroughSetup(makeStandardRolandWendy("arkham", 510));
    s.enemies = []; // Clear setup Acolyte for deterministic empty-location check
    // Place Roland at Rivertown (01125), Wendy at Easttown (01132), and a rat at Downtown (01130 or 01131)
    s.investigators[0].locationId = "01125";
    s.investigators[1].locationId = "01132";
    const dt = s.locations.find((l) => l.id === "01130" || l.id === "01131")!;
    s.enemies.push({
      uid: "rat_dt",
      card: getCoreCard("01159"),
      locationId: dt.id,
      engagedWith: null,
      damage: 0,
      doom: 0,
      exhausted: false,
      isWeakness: false,
      enteredPlayRound: 1,
    });

    const spawned = spawnEnemyFromCard(s, getCoreCard("01169"), s.investigators[0], {
      continuation: { type: "none" },
    });
    expect(spawned).toBeNull();
    expect(s.pendingPrompt?.type).toBe("choose_option");
    if (s.pendingPrompt?.type !== "choose_option") throw new Error("Expected choose_option");
    expect(s.pendingPrompt.purpose).toBe("choose_spawn_location");
    const optIds = s.pendingPrompt.options.map((o) => o.id);
    expect(optIds).not.toContain("01125"); // Roland here
    expect(optIds).not.toContain("01132"); // Wendy here
    expect(optIds).not.toContain(dt.id); // Rat here (not empty!)
    expect(optIds).toContain("01134"); // Northside is empty!
    expect(optIds.length).toBeGreaterThanOrEqual(2);

    // Choose Northside (01134) -> Acolyte spawns there with 1 doom!
    s = gameReducer(s, { type: "CHOOSE_OPTION", optionId: "01134" });
    const ac = s.enemies.find((e) => e.card.canonicalCode === "01169");
    expect(ac).toBeDefined();
    expect(ac?.locationId).toBe("01134");
    expect(ac?.doom).toBe(1);

    // Wizard of the Order (01170) also prompts with Northside excluded now that Acolyte occupies it
    spawnEnemyFromCard(s, getCoreCard("01170"), s.investigators[0]);
    expect(s.pendingPrompt?.type).toBe("choose_option");
    if (s.pendingPrompt?.type === "choose_option") {
      expect(s.pendingPrompt.options.map((o) => o.id)).not.toContain("01134");
    }
  });

  it("spawns Acolyte immediately when 1 empty location exists, and discards when 0 empty locations exist", () => {
    const s = gameReducer(advanceThroughSetup(makeStandardRolandWendy("torch", 511)), {
      type: "CHOOSE_ACTIVE_INVESTIGATOR",
      investigatorId: "inv1",
    });
    // Only Study (01111) is in play and both investigators are there -> 0 empty locations -> discarded!
    const discBefore = s.scenario.encounterDiscard.length;
    const res0 = spawnEnemyFromCard(s, getCoreCard("01169"), s.investigators[0]);
    expect(res0).toBeNull();
    expect(s.pendingPrompt).toBeNull();
    expect(s.enemies.length).toBe(0);
    expect(s.scenario.encounterDiscard.length).toBe(discBefore + 1);

    // Add 1 empty location (Hallway 01112) -> spawns directly without prompting!
    s.locations.push({
      id: "01112",
      card: getCoreCard("01112"),
      revealed: true,
      clues: 0,
      doom: 0,
      shroudModifier: 0,
      gridRow: 1,
      gridCol: 1,
      attachments: [],
      usedThisGame: false,
      usedThisTurn: false,
      usedByInvIds: [],
    });
    const res1 = spawnEnemyFromCard(s, getCoreCard("01169"), s.investigators[0]);
    expect(res1?.locationId).toBe("01112");
    expect(res1?.doom).toBe(1);
    expect(s.pendingPrompt).toBeNull();
  });

  it("prompts on ties for Dunwich Thrall (02086), Lupine Thrall (02095), and Interstellar Traveler (02329)", () => {
    // 02086 Thrall: tied max clues
    const s1 = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "extracurricular_activity",
        mode: "campaign",
        seed: 512,
      })
    );
    for (const l of s1.locations) l.clues = 0;
    s1.locations[0].clues = 3;
    s1.locations[1].clues = 3;
    spawnEnemyFromCard(s1, getDwlCard("02086"), s1.investigators[0]);
    expect(s1.pendingPrompt?.type).toBe("choose_option");
    if (s1.pendingPrompt?.type === "choose_option") {
      expect(s1.pendingPrompt.options.map((o) => o.id).sort()).toEqual([s1.locations[0].id, s1.locations[1].id].sort());
    }

    // 02095 Lupine Thrall: tied farthest distance from Miskatonic Quad (02048)
    s1.pendingPrompt = null;
    spawnEnemyFromCard(s1, getDwlCard("02095"), s1.investigators[0]);
    const lupinePrompt = s1.pendingPrompt as GameState["pendingPrompt"];
    expect(lupinePrompt?.type).toBe("choose_option");
    if (lupinePrompt?.type === "choose_option") {
      expect(lupinePrompt.options.length).toBeGreaterThanOrEqual(2);
      expect(lupinePrompt.options.map((o) => o.id)).not.toContain("02048");
    }

    // 02329 Interstellar Traveler: 2+ Extradimensional locations
    const s2 = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "lost_in_time_and_space",
        mode: "standalone",
        seed: 513,
      })
    );
    s2.locations.push(
      {
        id: "02324",
        card: getDwlCard("02324"),
        revealed: true,
        clues: 1,
        doom: 0,
        shroudModifier: 0,
        gridRow: 1,
        gridCol: 0,
        attachments: [],
        usedThisGame: false,
        usedThisTurn: false,
        usedByInvIds: [],
      },
      {
        id: "02325",
        card: getDwlCard("02325"),
        revealed: true,
        clues: 1,
        doom: 0,
        shroudModifier: 0,
        gridRow: 1,
        gridCol: 2,
        attachments: [],
        usedThisGame: false,
        usedThisTurn: false,
        usedByInvIds: [],
      }
    );
    spawnEnemyFromCard(s2, getDwlCard("02329"), s2.investigators[0]);
    expect(s2.pendingPrompt?.type).toBe("choose_option");
    if (s2.pendingPrompt?.type === "choose_option") {
      expect(s2.pendingPrompt.options.map((o) => o.id)).toContain("02324");
      expect(s2.pendingPrompt.options.map((o) => o.id)).toContain("02325");
    }
  });

  it("matches official printed location symbols and enforces directed one-way connections", () => {
    // 1. Night of the Zealot official symbols (Study = circle, Your House = squiggle, Main Path = squiggle, unrev Woods = square)
    const g0 = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "torch",
        mode: "standalone",
        seed: 601,
      })
    );
    expect(getLocationSymbol(g0, g0.locations.find((l) => l.id === "01111")!)).toBe("circle");

    const mm = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "arkham",
        mode: "standalone",
        seed: 602,
      })
    );
    const yourHouse = mm.locations.find((l) => l.id === "01124") ?? {
      id: "01124",
      card: getCoreCard("01124"),
      revealed: true,
      clues: 0,
      doom: 0,
      shroudModifier: 0,
      gridRow: 2,
      gridCol: 2,
      attachments: [],
      usedThisGame: false,
      usedThisTurn: false,
      usedByInvIds: [],
    };
    if (!mm.locations.some((l) => l.id === "01124")) mm.locations.push(yourHouse);
    expect(getLocationSymbol(mm, yourHouse)).toBe("squiggle");
    expect(getLocationConnections(mm, mm.locations.find((l) => l.id === "01125")!)).toContain("01124");

    const dev = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "tentacles",
        mode: "standalone",
        seed: 603,
      })
    );
    const mainPath = dev.locations.find((l) => l.id === "01149")!;
    expect(getLocationSymbol(dev, mainPath)).toBe("squiggle");
    const firstWoods = dev.locations.find((l) => l.id !== "01149")!;
    expect(getLocationSymbol(dev, firstWoods)).toBe("square");

    // 2. Dunwich: Extracurricular Activity official symbols & Humanities NOT connected to Student Union
    const ea = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "extracurricular_activity",
        mode: "standalone",
        seed: 604,
      })
    );
    expect(getLocationSymbol(ea, ea.locations.find((l) => l.id === "02048")!)).toBe("plus");
    const hum = ea.locations.find((l) => l.id === "02049")!;
    expect(getLocationConnections(ea, hum)).not.toContain("02051");

    // 3. Dunwich: Blood on the Altar (Village Commons connects ONLY to Bishop's Brook / Church / Schoolhouse)
    const bota = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "blood_on_the_altar",
        mode: "standalone",
        seed: 605,
      })
    );
    const commons = bota.locations.find((l) => l.id === "02201")!;
    expect(getLocationSymbol(bota, commons)).toBe("plus");
    const commonsConns = getLocationConnections(bota, commons);
    expect(commonsConns.every((id) => ["02202", "02203", "02208", "02209", "02212", "02213"].includes(id))).toBe(true);

    // 4. Dunwich: Lost in Time and Space — authentic directed one-way connections
    const lts = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "lost_in_time_and_space",
        mode: "standalone",
        seed: 606,
      })
    );
    const mkExtra = (code: string, row: number, col: number) => ({
      id: code,
      card: getDwlCard(code),
      revealed: true,
      clues: 1,
      doom: 0,
      shroudModifier: 0,
      gridRow: row,
      gridCol: col,
      attachments: [],
      usedThisGame: false,
      usedThisTurn: false,
      usedByInvIds: [],
    });
    lts.locations.push(mkExtra("02324", 1, 0), mkExtra("02325", 1, 2), mkExtra("02322", 0, 2));
    const another = lts.locations.find((l) => l.id === "02320")!;
    const tearSpace = lts.locations.find((l) => l.id === "02324")!;
    const prismatic = lts.locations.find((l) => l.id === "02325")!;
    const tearTime = lts.locations.find((l) => l.id === "02322")!;

    // Another Dimension -> Tear Through Space & Prismatic Cascade (one-way!)
    expect(getLocationConnections(lts, another).sort()).toEqual(["02324", "02325"]);
    expect(getLocationConnections(lts, tearSpace)).toEqual(["02325"]); // NOT back to 02320!
    expect(getLocationConnections(lts, prismatic)).toEqual(["02324"]); // NOT back to 02320!
    // Tear Through Time -> Another Dimension (one-way!)
    expect(getLocationConnections(lts, tearTime)).toEqual(["02320"]);
    expect(getMoveTargets(lts, tearSpace.id, lts.investigators[0]).map((l) => l.id)).toEqual(["02325"]);
    expect(shortestPathDistance(lts, tearSpace.id, another.id).distance).toBe(Infinity);
    expect(shortestPathDistance(lts, another.id, tearSpace.id).distance).toBe(1);

    // 5. Dunwich: Where Doom Awaits — Base of the Hill -> unrevealed Diverging Path is one-way until revealed
    const wda = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        deck2: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        difficulty: "standard",
        startScenarioId: "where_doom_awaits",
        mode: "standalone",
        seed: 607,
      })
    );
    const baseHill = wda.locations.find((l) => l.id === "02282")!;
    const divPath = {
      ...mkExtra("02285", 2, 0),
      revealed: false,
    };
    wda.locations.push(divPath);
    expect(getLocationSymbol(wda, divPath)).toBe("none");
    expect(getLocationConnections(wda, baseHill)).toContain("02285");
    expect(getLocationConnections(wda, divPath)).toEqual([]); // one-way while unrevealed!
    divPath.revealed = true;
    expect(getLocationSymbol(wda, divPath)).toBe("plus");
    expect(getLocationConnections(wda, divPath)).toContain("02282"); // two-way once revealed!
  });

  it("prompts to draw 2 cards when Laboratory Assistant (02020) enters play and increases max hand size by 2", () => {
    let s = advanceThroughSetup(
      createInitialCampaignState({
        deck1: makeDwlTestDeck(getDwlCard("02002"), Array(30).fill("02107"), "21596"),
        deck2: makeDwlTestDeck(getDwlCard("02001"), Array(30).fill("02105"), "21325"),
        difficulty: "standard",
        startScenarioId: "extracurricular_activity",
        mode: "standalone",
        seed: 707,
      })
    );
    s.phase = "investigation";
    s.pendingPrompt = null;
    s.activeInvestigatorId = s.investigators[0].id;
    let inv = s.investigators[0];
    const labCard: CardInstance = {
      uid: "lab_1",
      card: getDwlCard("02020"),
      ownerId: inv.id,
      controllerId: inv.id,
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      uses: 0,
      resources: 0,
      attachedByUids: [],
    };
    inv.hand.push(labCard);
    inv.resources = 5;
    inv.actionsRemaining = 3;
    const handBeforePlay = inv.hand.length;

    // Play Laboratory Assistant: should open optional reaction prompt with draw / skip
    s = gameReducer(s, { type: "ACTION_PLAY_CARD", investigatorId: inv.id, cardUid: "lab_1" });
    inv = s.investigators[0];
    expect(inv.assets.some((a) => a.uid === "lab_1")).toBe(true);
    expect(getInvestigatorMaxHandSize(s, inv)).toBe(10);
    expect(s.pendingPrompt?.type).toBe("choose_option");
    if (s.pendingPrompt?.type === "choose_option") {
      expect(s.pendingPrompt.purpose).toBe("lab_assistant_reaction");
      expect(s.pendingPrompt.options.map((o) => o.id)).toEqual(["draw", "skip"]);
    }

    // Choose Draw 2 Cards
    s = gameReducer(s, { type: "CHOOSE_OPTION", optionId: "draw" });
    inv = s.investigators[0];
    expect(s.pendingPrompt).toBeNull();
    expect(inv.hand.length).toBe(handBeforePlay - 1 + 2);

    // Dead of Night (02043) reduces max hand size by 3 during upkeep (10 -> 7)
    s.phase = "upkeep";
    s.scenario.agendaIndex = 1; // Agenda 2a = Dead of Night (02043)
    expect(getInvestigatorMaxHandSize(s, inv)).toBe(7);

    // Skipping the reaction draws 0 cards while still granting +2 max hand size
    s.phase = "investigation";
    s.pendingPrompt = null;
    let inv2 = s.investigators[1];
    inv2.hand.push({ ...labCard, uid: "lab_2", ownerId: inv2.id, controllerId: inv2.id });
    inv2.resources = 5;
    inv2.actionsRemaining = 3;
    s.activeInvestigatorId = inv2.id;
    const hand2Before = inv2.hand.length;
    s = gameReducer(s, { type: "ACTION_PLAY_CARD", investigatorId: inv2.id, cardUid: "lab_2" });
    expect(s.pendingPrompt?.type).toBe("choose_option");
    s = gameReducer(s, { type: "CHOOSE_OPTION", optionId: "skip" });
    inv2 = s.investigators[1];
    expect(inv2.hand.length).toBe(hand2Before - 1);
    expect(getInvestigatorMaxHandSize(s, inv2)).toBe(10);
  });
});
