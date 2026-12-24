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
  getLocationConnections,
  getLocationDisplayCards,
  getMoveTargets,
  getSlotConflicts,
  getTotalDoomInPlay,
  getUsableAssetsForSkillTest,
  isUniqueInPlay,
  shortestPathDistance,
} from "@/engine/queries";
import {
  discoverClues,
  drawEncounterCard,
  spawnEnemyFromCard,
  dealDamageToEnemy,
  eliminateInvestigator,
  advanceAct,
  advanceAgenda,
  moveInvestigatorToLocation,
  startSkillTest,
  recalcSkillTest,
  enterFailReactionOrResolve,
} from "@/engine/helpers";
import { evaluateChaosToken } from "@/engine/chaosBag";
import { beginMythosPhase, recoverStuckSavedState, resolveEncounterDraw, runEndOfRoundEffects } from "@/engine/encounter";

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
