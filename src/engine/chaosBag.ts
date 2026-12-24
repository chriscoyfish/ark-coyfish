import { ChaosToken, Difficulty, GameState, InvestigatorState } from "./types";
import { randInt } from "./rng";

export function isHardOrExpert(diff: Difficulty): boolean {
  return diff === "hard" || diff === "expert";
}

export function drawTokenFromBag(state: GameState, exclude: ChaosToken[] = []): ChaosToken {
  const available = [...state.chaosBag];
  for (const ex of exclude) {
    const idx = available.indexOf(ex);
    if (idx !== -1) available.splice(idx, 1);
  }
  if (available.length === 0) return "0";
  return available[randInt(state, available.length)];
}

export function isSymbolToken(token: ChaosToken): boolean {
  return (
    token === "skull" ||
    token === "cultist" ||
    token === "tablet" ||
    token === "elder_thing" ||
    token === "auto_fail"
  );
}

export function formatToken(token: ChaosToken): string {
  switch (token) {
    case "skull": return "Skull";
    case "cultist": return "Cultist";
    case "tablet": return "Tablet";
    case "elder_thing": return "Elder Thing";
    case "auto_fail": return "Auto-Fail";
    case "elder_sign": return "Elder Sign";
    default: return token;
  }
}

export function numericTokenValue(token: ChaosToken): number | null {
  if (
    token === "+1" ||
    token === "0" ||
    token === "-1" ||
    token === "-2" ||
    token === "-3" ||
    token === "-4" ||
    token === "-5" ||
    token === "-6" ||
    token === "-8"
  ) {
    return parseInt(token, 10);
  }
  return null;
}

export interface TokenEvaluation {
  modifier: number;
  autoFail: boolean;
  autoSucceed: boolean;
  drawAnother: boolean;
  description: string;
  onFailEffect?: {
    damage?: number;
    horror?: number;
    searchGhoul?: boolean;
    searchMonster?: boolean;
    dropClue?: boolean;
    dropAllClues?: boolean;
    millDeck?: number;
    loseResources?: number;
    spawnHuntingHorror?: boolean;
    discardAsset?: boolean;
    discardHand?: number;
    endTurnLoseActions?: boolean;
    addClueToLoc?: number;
    placeDoomAgenda?: number;
    discardExtradimensional?: boolean;
    wormholeMove?: boolean;
  };
  immediateEffect?: {
    placeDoomNearestCultist?: number;
    placeDoomAllCultists?: number;
    placeDoomNearestEnemy?: number;
    placeDoomAgenda?: number;
    damage?: number;
    horror?: number;
    gainResources?: number;
    loseResources?: number;
    drawCards?: number;
    rexClue?: boolean;
    healHorror?: number;
    healDamage?: number;
    dealDamageHere?: number;
    readyDuke?: boolean;
    broodAttack?: boolean;
    yogAttack?: boolean;
    cancelSkillCards?: boolean;
    wormholeMove?: boolean;
    returnClueToLoc?: boolean;
    huntingHorrorAttack?: boolean;
    removeBroodCluesOrPenalty?: boolean;
  };
}

function countEnemiesAtLocation(state: GameState, locationId: string, trait: string): number {
  const t = trait.toLowerCase();
  return state.enemies.filter(
    (e) =>
      e.locationId === locationId &&
      !e.mindWipedThisPhase &&
      (e.card.traits || "").toLowerCase().includes(t)
  ).length;
}

function countEnemiesInPlay(state: GameState, trait: string): number {
  const t = trait.toLowerCase();
  return state.enemies.filter((e) => (e.card.traits || "").toLowerCase().includes(t)).length;
}

function countTotalDoomInPlay(state: GameState): number {
  let total = state.scenario.agendaDoom;
  for (const e of state.enemies) total += e.doom;
  for (const inv of state.investigators) {
    for (const a of inv.assets) total += a.doom;
    for (const t of inv.threatArea) total += t.doom;
  }
  for (const loc of state.locations) total += loc.doom;
  return total;
}

function maxDoomOnCultist(state: GameState): number {
  let max = 0;
  for (const e of state.enemies) {
    if ((e.card.traits || "").toLowerCase().includes("cultist")) {
      if (e.doom > max) max = e.doom;
    }
  }
  return max;
}

function hasTraitAtLocation(state: GameState, locationId: string, trait: string): boolean {
  return countEnemiesAtLocation(state, locationId, trait) > 0;
}

export function evaluateChaosToken(
  state: GameState,
  inv: InvestigatorState,
  token: ChaosToken,
  isEvadingHuntingNightgaunt: boolean,
  sureGambleFlipped: boolean,
  opts?: { defianceSymbol?: ChaosToken; ritualCandlesCount?: number; skullPaidZero?: boolean }
): TokenEvaluation {
  // Check Necronomicon (01009) Elder Sign override
  const hasNecronomicon = inv.threatArea.some(
    (t) => t.card.canonicalCode === "01009"
  );
  if (token === "elder_sign" && hasNecronomicon) {
    return {
      modifier: 0,
      autoFail: true,
      autoSucceed: false,
      drawAnother: false,
      description: "The Necronomicon turns Elder Sign into Auto-Fail!",
    };
  }

  // Defiance (02190): ignore chosen symbol token's effects and treat as 0
  if (opts?.defianceSymbol && token === opts.defianceSymbol) {
    return {
      modifier: 0,
      autoFail: false,
      autoSucceed: false,
      drawAnother: false,
      description: `Defiance ignores [${formatToken(token)}] effects (0).`,
    };
  }

  if (token === "auto_fail") {
    return {
      modifier: 0,
      autoFail: true,
      autoSucceed: false,
      drawAnother: false,
      description: "Automatic failure!",
    };
  }

  if (token === "elder_sign") {
    return evaluateElderSign(state, inv);
  }

  const num = numericTokenValue(token);
  if (num !== null) {
    let mod = num;
    if (sureGambleFlipped && mod < 0) mod = Math.abs(mod);
    if (isEvadingHuntingNightgaunt && mod < 0) mod = mod * 2;
    return {
      modifier: mod,
      autoFail: false,
      autoSucceed: false,
      drawAnother: false,
      description: mod >= 0 ? `+${mod}` : `${mod}`,
    };
  }

  const hard = isHardOrExpert(state.difficulty);
  const scenario = state.scenario.id;
  const invCode = inv.card.canonicalCode || inv.card.code;
  const isJim = invCode === "02004";
  const candles =
    opts?.ritualCandlesCount ??
    inv.assets.filter((a) => a.card.canonicalCode === "02029").length;

  const applyMod = (raw: number) => {
    let mod = raw;
    if (token === "skull" && (isJim || opts?.skullPaidZero)) mod = 0;
    if (candles > 0 && (token === "skull" || token === "cultist" || token === "tablet" || token === "elder_thing")) {
      mod += candles;
    }
    if (sureGambleFlipped && mod < 0) mod = Math.abs(mod);
    if (isEvadingHuntingNightgaunt && mod < 0) mod = mod * 2;
    return mod;
  };

  // Scenario I: The Gathering (01104)
  if (scenario === "torch") {
    if (token === "skull") {
      if (!hard) {
        const x = countEnemiesAtLocation(state, inv.locationId, "Ghoul");
        return {
          modifier: applyMod(-x),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: `-${x} (${x} Ghoul${x === 1 ? "" : "s"} at your location)`,
        };
      } else {
        return {
          modifier: applyMod(-2),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: "-2. If you fail, search encounter deck/discard for a Ghoul enemy and draw it.",
          onFailEffect: { searchGhoul: true },
        };
      }
    }
    if (token === "cultist") {
      if (!hard) {
        return {
          modifier: applyMod(-1),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: "-1. If you fail, take 1 horror.",
          onFailEffect: { horror: 1 },
        };
      } else {
        return {
          modifier: 0,
          autoFail: false,
          autoSucceed: false,
          drawAnother: true,
          description: "Reveal another token. If you fail, take 2 horror.",
          onFailEffect: { horror: 2 },
        };
      }
    }
    if (token === "tablet") {
      const ghoulHere = hasTraitAtLocation(state, inv.locationId, "Ghoul");
      if (!hard) {
        return {
          modifier: applyMod(-2),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: ghoulHere
            ? "-2. Ghoul at your location: take 1 damage."
            : "-2. (No Ghoul at your location.)",
          immediateEffect: ghoulHere ? { damage: 1 } : undefined,
        };
      } else {
        return {
          modifier: applyMod(-4),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: ghoulHere
            ? "-4. Ghoul at your location: take 1 damage and 1 horror."
            : "-4. (No Ghoul at your location.)",
          immediateEffect: ghoulHere ? { damage: 1, horror: 1 } : undefined,
        };
      }
    }
  }

  // Scenario II: The Midnight Masks (01120)
  if (scenario === "arkham") {
    if (token === "skull") {
      if (!hard) {
        const x = maxDoomOnCultist(state);
        return {
          modifier: applyMod(-x),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: `-${x} (highest doom on a Cultist in play)`,
        };
      } else {
        const x = countTotalDoomInPlay(state);
        return {
          modifier: applyMod(-x),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: `-${x} (total doom in play)`,
        };
      }
    }
    if (token === "cultist") {
      if (!hard) {
        return {
          modifier: applyMod(-2),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: "-2. Place 1 doom on the nearest Cultist enemy.",
          immediateEffect: { placeDoomNearestCultist: 1 },
        };
      } else {
        const anyCultist = countEnemiesInPlay(state, "Cultist") > 0;
        return {
          modifier: applyMod(-2),
          autoFail: false,
          autoSucceed: false,
          drawAnother: !anyCultist,
          description: anyCultist
            ? "-2. Place 1 doom on each Cultist enemy in play."
            : "-2. No Cultist in play: reveal another token.",
          immediateEffect: anyCultist ? { placeDoomAllCultists: 1 } : undefined,
        };
      }
    }
    if (token === "tablet") {
      if (!hard) {
        return {
          modifier: applyMod(-3),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: "-3. If you fail, place 1 of your clues on your location.",
          onFailEffect: { dropClue: true },
        };
      } else {
        return {
          modifier: applyMod(-4),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: "-4. If you fail, place all your clues on your location.",
          onFailEffect: { dropAllClues: true },
        };
      }
    }
  }

  // Scenario III: The Devourer Below (01142)
  if (scenario === "tentacles") {
    if (token === "skull") {
      if (!hard) {
        const x = countEnemiesInPlay(state, "Monster");
        return {
          modifier: applyMod(-x),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: `-${x} (${x} Monster${x === 1 ? "" : "s"} in play)`,
        };
      } else {
        return {
          modifier: applyMod(-3),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: "-3. If you fail, search encounter deck/discard for a Monster enemy and draw it.",
          onFailEffect: { searchMonster: true },
        };
      }
    }
    if (token === "cultist") {
      const d = hard ? 2 : 1;
      return {
        modifier: applyMod(hard ? -4 : -2),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${hard ? -4 : -2}. Place ${d} doom on the nearest enemy.`,
        immediateEffect: { placeDoomNearestEnemy: d },
      };
    }
    if (token === "tablet") {
      const monsterHere = hasTraitAtLocation(state, inv.locationId, "Monster");
      if (!hard) {
        return {
          modifier: applyMod(-3),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: monsterHere ? "-3. Monster at your location: take 1 damage." : "-3.",
          immediateEffect: monsterHere ? { damage: 1 } : undefined,
        };
      } else {
        return {
          modifier: applyMod(-5),
          autoFail: false,
          autoSucceed: false,
          drawAnother: false,
          description: monsterHere ? "-5. Monster at your location: take 1 damage and 1 horror." : "-5.",
          immediateEffect: monsterHere ? { damage: 1, horror: 1 } : undefined,
        };
      }
    }
    if (token === "elder_thing") {
      const aoInPlay = countEnemiesInPlay(state, "Ancient One") > 0;
      return {
        modifier: applyMod(hard ? -7 : -5),
        autoFail: false,
        autoSucceed: false,
        drawAnother: aoInPlay,
        description: aoInPlay
          ? `${hard ? -7 : -5}. Ancient One in play: reveal another token!`
          : `${hard ? -7 : -5}.`,
      };
    }
  }

  // ==================== THE DUNWICH LEGACY ====================

  // I-A: Extracurricular Activity (02041)
  if (scenario === "extracurricular_activity") {
    if (token === "skull") {
      const m = hard ? -2 : -1;
      const mill = hard ? 5 : 3;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}. If you fail, discard the top ${mill} cards of your deck.`,
        onFailEffect: { millDeck: mill },
      };
    }
    if (token === "cultist") {
      const big = inv.discard.length >= 10;
      const m = big ? (hard ? -5 : -3) : -1;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)} (${big ? "10+ cards in discard" : "<10 cards in discard"}).`,
      };
    }
    if (token === "elder_thing") {
      const mill = hard ? 3 : 2;
      const top = inv.deck.slice(0, mill);
      const totalCost = top.reduce((s, c) => s + (c.card.cost ?? 0), 0);
      return {
        modifier: applyMod(-totalCost),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(-totalCost)}. Discard top ${mill} cards of your deck (cost sum ${totalCost}).`,
        onFailEffect: { millDeck: mill },
      };
    }
  }

  // I-B: The House Always Wins (02062)
  if (scenario === "the_house_always_wins") {
    if (token === "skull") {
      const m = hard ? -3 : -2;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}. May spend ${hard ? 3 : 2} resources to treat as 0 instead.`,
      };
    }
    if (token === "cultist") {
      return hard
        ? {
            modifier: applyMod(-3),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-3)}. If you fail, discard 3 resources.`,
            onFailEffect: { loseResources: 3 },
          }
        : {
            modifier: applyMod(-3),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-3)}. If you succeed, gain 3 resources.`,
            immediateEffect: { gainResources: 3 },
          };
    }
    if (token === "tablet") {
      return hard
        ? {
            modifier: applyMod(-2),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-2)}. Discard 3 resources.`,
            immediateEffect: { loseResources: 3 },
          }
        : {
            modifier: applyMod(-2),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-2)}. If you fail, discard 3 resources.`,
            onFailEffect: { loseResources: 3 },
          };
    }
  }

  // II: The Miskatonic Museum (02118)
  if (scenario === "the_miskatonic_museum") {
    const hhHere = state.enemies.some((e) => e.card.canonicalCode === "02141" && e.locationId === inv.locationId);
    if (token === "skull") {
      const m = hard ? (hhHere ? -4 : -2) : (hhHere ? -3 : -1);
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}${hhHere ? " (Hunting Horror at your location)" : ""}.`,
      };
    }
    if (token === "cultist") {
      const m = hard ? -3 : -1;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}. If you fail, search encounter deck/discard/void for Hunting Horror and spawn it at your location.`,
        onFailEffect: { spawnHuntingHorror: true },
      };
    }
    if (token === "tablet") {
      return hard
        ? {
            modifier: applyMod(-4),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: hhHere
              ? `${applyMod(-4)}. Hunting Horror immediately attacks you!`
              : `${applyMod(-4)}.`,
            immediateEffect: hhHere ? { huntingHorrorAttack: true } : undefined,
          }
        : {
            modifier: applyMod(-2),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-2)}. Return 1 of your clues to your location.`,
            immediateEffect: { returnClueToLoc: true },
          };
    }
    if (token === "elder_thing") {
      const m = hard ? -5 : -3;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}. If you fail, discard an asset you control.`,
        onFailEffect: { discardAsset: true },
      };
    }
  }

  // III: The Essex County Express (02159)
  if (scenario === "essex_county_express") {
    const agStage = state.scenario.agendaDeck[state.scenario.agendaIndex]?.stage ?? 1;
    if (token === "skull") {
      const m = -(agStage + (hard ? 1 : 0));
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)} (Agenda ${agStage}${hard ? " + 1" : ""}).`,
      };
    }
    if (token === "cultist") {
      return hard
        ? {
            modifier: 0,
            autoFail: false,
            autoSucceed: false,
            drawAnother: true,
            description: "Reveal another token. If you fail on your turn, lose all actions and end turn.",
            onFailEffect: { endTurnLoseActions: true },
          }
        : {
            modifier: applyMod(-1),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-1)}. If you fail on your turn, lose all actions and end turn.`,
            onFailEffect: { endTurnLoseActions: true },
          };
    }
    if (token === "tablet") {
      return hard
        ? {
            modifier: applyMod(-4),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-4)}. Add 1 doom to each Cultist enemy in play.`,
            immediateEffect: { placeDoomAllCultists: 1 },
          }
        : {
            modifier: applyMod(-2),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-2)}. Add 1 doom to nearest Cultist enemy.`,
            immediateEffect: { placeDoomNearestCultist: 1 },
          };
    }
    if (token === "elder_thing") {
      return {
        modifier: applyMod(-3),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: hard
          ? `${applyMod(-3)}. If you fail, discard 1 card from hand per point failed by.`
          : `${applyMod(-3)}. If you fail, discard 1 card from hand.`,
        onFailEffect: { discardHand: 1 },
      };
    }
  }

  // IV: Blood on the Altar (02195)
  if (scenario === "blood_on_the_altar") {
    const emptyLocs = state.locations.filter((l) => !l.underneathCard && l.id !== "02201" && l.id !== "02214").length;
    if (token === "skull") {
      const m = hard ? -emptyLocs : -Math.min(4, emptyLocs);
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)} (${emptyLocs} locations with no card underneath${hard ? "" : ", max -4"}).`,
      };
    }
    if (token === "cultist") {
      const m = hard ? -4 : -2;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}. If you fail, add 1 clue to your location.`,
        onFailEffect: { addClueToLoc: 1 },
      };
    }
    if (token === "tablet") {
      const inHidden = inv.locationId === "02214";
      return {
        modifier: applyMod(hard ? -3 : -2),
        autoFail: false,
        autoSucceed: false,
        drawAnother: hard || inHidden,
        description: hard
          ? `${applyMod(-3)}. Reveal another token.`
          : `${applyMod(-2)}.${inHidden ? " In Hidden Chamber: reveal another token!" : ""}`,
      };
    }
    if (token === "elder_thing") {
      return hard
        ? {
            modifier: applyMod(-3),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-3)}. Place 1 doom on the current agenda.`,
            immediateEffect: { placeDoomAgenda: 1 },
          }
        : {
            modifier: applyMod(-3),
            autoFail: false,
            autoSucceed: false,
            drawAnother: false,
            description: `${applyMod(-3)}. If you fail, place 1 doom on the current agenda.`,
            onFailEffect: { placeDoomAgenda: 1 },
          };
    }
  }

  // V: Undimensioned and Unseen (02236)
  if (scenario === "undimensioned_and_unseen") {
    const broods = state.enemies.filter((e) => e.card.canonicalCode === "02255").length;
    if (token === "skull") {
      const m = -(broods * (hard ? 2 : 1));
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)} (${broods} Brood of Yog-Sothoth in play).`,
      };
    }
    if (token === "cultist") {
      return {
        modifier: 0,
        autoFail: false,
        autoSucceed: false,
        drawAnother: true,
        description: hard
          ? "Reveal another token. If you fail, take 1 damage and 1 horror."
          : "Reveal another token. If you fail, take 1 horror.",
        onFailEffect: hard ? { damage: 1, horror: 1 } : { horror: 1 },
      };
    }
    if (token === "tablet") {
      const hasBroodClue = state.enemies.some((e) => e.card.canonicalCode === "02255" && (e.clues ?? 0) > 0);
      if (hard && !hasBroodClue) {
        return {
          modifier: 0,
          autoFail: true,
          autoSucceed: false,
          drawAnother: false,
          description: "No clues on Brood to remove — automatically fail!",
        };
      }
      const m = hasBroodClue ? 0 : -4;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: hasBroodClue
          ? "0 (remove clues from a Brood of Yog-Sothoth)."
          : `${applyMod(-4)} (no clues on Brood).`,
        immediateEffect: hasBroodClue ? { removeBroodCluesOrPenalty: true } : undefined,
      };
    }
    if (token === "elder_thing") {
      const m = hard ? -5 : -3;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}. During attack/evade vs Brood, it immediately attacks you.`,
        immediateEffect: { broodAttack: true },
      };
    }
  }

  // VI: Where Doom Awaits (02274)
  if (scenario === "where_doom_awaits") {
    const loc = state.locations.find((l) => l.id === inv.locationId);
    const altered = Boolean(loc && (loc.card.traits || "").toLowerCase().includes("altered"));
    if (token === "skull") {
      const m = hard ? (altered ? -5 : -2) : (altered ? -3 : -1);
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}${altered ? " (Altered location)" : ""}.`,
      };
    }
    if (token === "cultist") {
      return {
        modifier: 0,
        autoFail: false,
        autoSucceed: false,
        drawAnother: true,
        description: "Reveal another token. Cancel effects & icons of committed skill cards.",
        immediateEffect: { cancelSkillCards: true },
      };
    }
    if (token === "tablet") {
      const ag2 = (state.scenario.agendaDeck[state.scenario.agendaIndex]?.stage ?? 1) >= 2;
      if (hard && ag2) {
        return {
          modifier: 0,
          autoFail: true,
          autoSucceed: false,
          drawAnother: false,
          description: "Agenda 2: Automatically fail!",
        };
      }
      const m = hard ? -3 : (ag2 ? -4 : -2);
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}${ag2 ? " (Agenda 2)" : ""}.`,
      };
    }
    if (token === "elder_thing") {
      const mill = hard ? 3 : 2;
      const totalCost = inv.deck.slice(0, mill).reduce((s, c) => s + (c.card.cost ?? 0), 0);
      return {
        modifier: applyMod(-totalCost),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(-totalCost)}. Discard top ${mill} cards of deck (cost sum ${totalCost}).`,
        onFailEffect: { millDeck: mill },
      };
    }
  }

  // VII: Lost in Time and Space (02311)
  if (scenario === "lost_in_time_and_space") {
    const extradim = state.locations.filter((l) => (l.card.traits || "").toLowerCase().includes("extradimensional")).length;
    if (token === "skull") {
      const m = hard ? -extradim : -Math.min(5, extradim);
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)} (${extradim} Extradimensional location(s)${hard ? "" : ", max -5"}).`,
      };
    }
    if (token === "cultist") {
      return {
        modifier: 0,
        autoFail: false,
        autoSucceed: false,
        drawAnother: true,
        description: hard
          ? "Reveal another token. After test, discard encounter cards until a location, put it in play & move there."
          : "Reveal another token. If you fail, discard encounter cards until a location, put it in play & move there.",
        immediateEffect: hard ? { wormholeMove: true } : undefined,
        onFailEffect: !hard ? { wormholeMove: true } : undefined,
      };
    }
    if (token === "tablet") {
      const yog = state.enemies.some((e) => e.card.canonicalCode === "02323");
      const m = hard ? -5 : -3;
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)}${yog ? ". Yog-Sothoth attacks you after this test!" : "."}`,
        immediateEffect: yog ? { yogAttack: true } : undefined,
      };
    }
    if (token === "elder_thing") {
      const loc = state.locations.find((l) => l.id === inv.locationId);
      const shroud = loc?.card.shroud ?? 0;
      const m = -(shroud * (hard ? 2 : 1));
      return {
        modifier: applyMod(m),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `${applyMod(m)} (${hard ? "2× " : ""}location shroud ${shroud}). If you fail & Extradimensional, discard it.`,
        onFailEffect: { discardExtradimensional: true },
      };
    }
  }

  return {
    modifier: 0,
    autoFail: false,
    autoSucceed: false,
    drawAnother: false,
    description: `${formatToken(token)} (0)`,
  };
}

export function evaluateElderSign(state: GameState, inv: InvestigatorState): TokenEvaluation {
  const code = inv.card.canonicalCode || inv.card.code;
  const loc = state.locations.find((l) => l.id === inv.locationId);

  switch (code) {
    case "01001": {
      // Roland Banks: +1 for each clue on your location
      const clues = loc?.clues ?? 0;
      return {
        modifier: clues,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `Roland Elder Sign: +${clues} (clues at location).`,
      };
    }
    case "01002": {
      // Daisy Walker: +0. If you succeed, draw 1 card for each Tome you control.
      const tomes = inv.assets.filter((a) => (a.card.traits || "").toLowerCase().includes("tome")).length;
      return {
        modifier: 0,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `Daisy Elder Sign: +0. On success, draw ${tomes} card(s) (Tomes controlled).`,
        immediateEffect: { drawCards: 0 }, // handled on success in reducer
      };
    }
    case "01003": {
      // "Skids" O'Toole: +2. If you succeed, gain 2 resources.
      return {
        modifier: 2,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: "Skids Elder Sign: +2. On success, gain 2 resources.",
      };
    }
    case "01004": {
      // Agnes Baker: +1 for each horror on Agnes Baker.
      return {
        modifier: inv.horror,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `Agnes Elder Sign: +${inv.horror} (horror on Agnes).`,
      };
    }
    case "01005": {
      // Wendy Adams: +0. If Wendy's Amulet is in play, auto-succeed.
      const hasAmulet = inv.assets.some((a) => a.card.canonicalCode === "01014");
      return {
        modifier: 0,
        autoFail: false,
        autoSucceed: hasAmulet,
        drawAnother: false,
        description: hasAmulet
          ? "Wendy Elder Sign: Wendy's Amulet is in play — automatically succeed!"
          : "Wendy Elder Sign: +0.",
      };
    }
    case "02001": // Zoey Samaras: +1. If successful during an attack, +1 damage.
      return {
        modifier: 1,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: "Zoey Elder Sign: +1. If successful during an attack, deal +1 damage.",
      };
    case "02002": // Rex Murphy: +2. You may instead choose to automatically fail to draw 3 cards.
      return {
        modifier: 2,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: "Rex Elder Sign: +2 (or auto-fail to draw 3 cards).",
      };
    case "02003": // Jenny Barnes: +1 for each resource
      return {
        modifier: Math.min(10, inv.resources),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `Jenny Elder Sign: +${inv.resources} (resources).`,
      };
    case "02004": // Jim Culver: +1 (or treat as Skull)
      return { modifier: 1, autoFail: false, autoSucceed: false, drawAnother: false, description: "Jim Elder Sign: +1 (may treat as Skull)." };
    case "02005": // "Ashcan" Pete: +2. Ready Duke.
      return {
        modifier: 2,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: "Pete Elder Sign: +2. Ready Duke.",
        immediateEffect: { readyDuke: true },
      };
    case "03001": // Mark Harrigan: +1 for each damage on Mark
      return {
        modifier: inv.damage,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `Mark Elder Sign: +${inv.damage} (damage on Mark).`,
      };
    case "12001": // Daniela Reyes: +1. Deal 1 damage to an enemy at your location.
      return {
        modifier: 1,
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: "Daniela Elder Sign: +1. Deal 1 damage to an enemy at your location.",
        immediateEffect: { dealDamageHere: 1 },
      };
    case "04004": // Father Mateo: Automatically succeed, draw 1 card and gain 1 resource, take 1 additional action
      return {
        modifier: 0,
        autoFail: false,
        autoSucceed: true,
        drawAnother: false,
        description: "Father Mateo Elder Sign: Automatically succeed! Draw 1 card & gain 1 resource.",
        immediateEffect: { drawCards: 1, gainResources: 1 },
      };
    default: {
      // Fallback regex parser for arbitrary ArkhamDB investigators
      const text = inv.card.text || "";
      const m = text.match(/\[elder_sign\][^:]*:\s*\+?(\d+)/i);
      const val = m ? parseInt(m[1], 10) : 1;
      const autoSucc = /\[elder_sign\][^\n]*automatically succeed/i.test(text);
      return {
        modifier: val,
        autoFail: false,
        autoSucceed: autoSucc,
        drawAnother: false,
        description: autoSucc
          ? `${inv.name} Elder Sign: Automatically succeed!`
          : `${inv.name} Elder Sign: +${val}.`,
      };
    }
  }
}

export function getScenarioReferenceLines(scenarioId: string, diff: Difficulty): Array<{ token: ChaosToken; text: string }> {
  const hard = isHardOrExpert(diff);
  if (scenarioId === "torch") {
    return hard
      ? [
          { token: "skull", text: "-2. If you fail, search encounter deck & discard for a Ghoul enemy and draw it." },
          { token: "cultist", text: "Reveal another token. If you fail, take 2 horror." },
          { token: "tablet", text: "-4. If there is a Ghoul enemy at your location, take 1 damage and 1 horror." },
        ]
      : [
          { token: "skull", text: "-X. X is the number of Ghoul enemies at your location." },
          { token: "cultist", text: "-1. If you fail, take 1 horror." },
          { token: "tablet", text: "-2. If there is a Ghoul enemy at your location, take 1 damage." },
        ];
  }
  if (scenarioId === "arkham") {
    return hard
      ? [
          { token: "skull", text: "-X. X is the total number of doom in play." },
          { token: "cultist", text: "-2. Place 1 doom on each Cultist enemy in play. If none, reveal another token." },
          { token: "tablet", text: "-4. If you fail, place all your clues on your location." },
        ]
      : [
          { token: "skull", text: "-X. X is the highest number of doom on a Cultist enemy in play." },
          { token: "cultist", text: "-2. Place 1 doom on the nearest Cultist enemy." },
          { token: "tablet", text: "-3. If you fail, place 1 of your clues on your location." },
        ];
  }
  if (scenarioId === "tentacles") {
    return hard
      ? [
          { token: "skull", text: "-3. If you fail, search encounter deck & discard for a Monster enemy and draw it." },
          { token: "cultist", text: "-4. Place 2 doom on the nearest enemy." },
          { token: "tablet", text: "-5. If there is a Monster enemy at your location, take 1 damage and 1 horror." },
          { token: "elder_thing", text: "-7. If there is an Ancient One enemy in play, reveal another token." },
        ]
      : [
          { token: "skull", text: "-X. X is the number of Monster enemies in play." },
          { token: "cultist", text: "-2. Place 1 doom on the nearest enemy." },
          { token: "tablet", text: "-3. If there is a Monster enemy at your location, take 1 damage." },
          { token: "elder_thing", text: "-5. If there is an Ancient One enemy in play, reveal another token." },
        ];
  }
  // Dunwich Legacy scenarios
  if (scenarioId === "extracurricular_activity") {
    return hard
      ? [
          { token: "skull", text: "-2. If you fail, discard the top 5 cards of your deck." },
          { token: "cultist", text: "-1 (-5 instead if 10+ cards in discard)." },
          { token: "elder_thing", text: "-X. Discard top 3 cards; X = total printed cost." },
        ]
      : [
          { token: "skull", text: "-1. If you fail, discard the top 3 cards of your deck." },
          { token: "cultist", text: "-1 (-3 instead if 10+ cards in discard)." },
          { token: "elder_thing", text: "-X. Discard top 2 cards; X = total printed cost." },
        ];
  }
  if (scenarioId === "the_house_always_wins") {
    return hard
      ? [
          { token: "skull", text: "-3. May spend 3 resources to treat as 0." },
          { token: "cultist", text: "-3. If you fail, discard 3 resources." },
          { token: "tablet", text: "-2. Discard 3 resources." },
        ]
      : [
          { token: "skull", text: "-2. May spend 2 resources to treat as 0." },
          { token: "cultist", text: "-3. If you succeed, gain 3 resources." },
          { token: "tablet", text: "-2. If you fail, discard 3 resources." },
        ];
  }
  if (scenarioId === "the_miskatonic_museum") {
    return hard
      ? [
          { token: "skull", text: "-2 (-4 if Hunting Horror is at your location)." },
          { token: "cultist", text: "-3. If you fail, spawn Hunting Horror at your location." },
          { token: "tablet", text: "-4. If Hunting Horror is at your location, it attacks you." },
          { token: "elder_thing", text: "-5. If you fail, discard an asset you control." },
        ]
      : [
          { token: "skull", text: "-1 (-3 if Hunting Horror is at your location)." },
          { token: "cultist", text: "-1. If you fail, spawn Hunting Horror at your location." },
          { token: "tablet", text: "-2. Return 1 of your clues to your location." },
          { token: "elder_thing", text: "-3. If you fail, discard an asset you control." },
        ];
  }
  if (scenarioId === "essex_county_express") {
    return hard
      ? [
          { token: "skull", text: "-X. X is current Agenda # + 1." },
          { token: "cultist", text: "Reveal another token. On fail during your turn, end turn." },
          { token: "tablet", text: "-4. Add 1 doom to each Cultist enemy in play." },
          { token: "elder_thing", text: "-3. On fail, discard 1 card per point failed by." },
        ]
      : [
          { token: "skull", text: "-X. X is current Agenda #." },
          { token: "cultist", text: "-1. On fail during your turn, end turn." },
          { token: "tablet", text: "-2. Add 1 doom to nearest Cultist enemy." },
          { token: "elder_thing", text: "-3. On fail, discard 1 card from hand." },
        ];
  }
  if (scenarioId === "blood_on_the_altar") {
    return hard
      ? [
          { token: "skull", text: "-1 per location with no card underneath." },
          { token: "cultist", text: "-4. On fail, add 1 clue to your location." },
          { token: "tablet", text: "-3. Reveal another token." },
          { token: "elder_thing", text: "-3. Place 1 doom on the agenda." },
        ]
      : [
          { token: "skull", text: "-1 per location with no card underneath (max -4)." },
          { token: "cultist", text: "-2. On fail, add 1 clue to your location." },
          { token: "tablet", text: "-2. If in Hidden Chamber, reveal another token." },
          { token: "elder_thing", text: "-3. On fail, place 1 doom on the agenda." },
        ];
  }
  if (scenarioId === "undimensioned_and_unseen") {
    return hard
      ? [
          { token: "skull", text: "-2 per Brood of Yog-Sothoth in play." },
          { token: "cultist", text: "Reveal another token. On fail, take 1 dmg & 1 hor." },
          { token: "tablet", text: "0. Remove clues from a Brood, or auto-fail." },
          { token: "elder_thing", text: "-5. Attacking/evading Brood triggers immediate attack." },
        ]
      : [
          { token: "skull", text: "-1 per Brood of Yog-Sothoth in play." },
          { token: "cultist", text: "Reveal another token. On fail, take 1 horror." },
          { token: "tablet", text: "0. Remove clues from a Brood, or -4." },
          { token: "elder_thing", text: "-3. Attacking/evading Brood triggers immediate attack." },
        ];
  }
  if (scenarioId === "where_doom_awaits") {
    return hard
      ? [
          { token: "skull", text: "-2 (-5 at an Altered location)." },
          { token: "cultist", text: "Reveal another token. Cancel committed skill cards." },
          { token: "tablet", text: "-3 (auto-fail during Agenda 2)." },
          { token: "elder_thing", text: "-X. Discard top 3 cards; X = total printed cost." },
        ]
      : [
          { token: "skull", text: "-1 (-3 at an Altered location)." },
          { token: "cultist", text: "Reveal another token. Cancel committed skill cards." },
          { token: "tablet", text: "-2 (-4 during Agenda 2)." },
          { token: "elder_thing", text: "-X. Discard top 2 cards; X = total printed cost." },
        ];
  }
  return hard
    ? [
        { token: "skull", text: "-1 per Extradimensional location in play." },
        { token: "cultist", text: "Reveal another token. Discard until location & move there." },
        { token: "tablet", text: "-5. If Yog-Sothoth is in play, it attacks you." },
        { token: "elder_thing", text: "-X (2× shroud). On fail, discard Extradimensional location." },
      ]
    : [
        { token: "skull", text: "-1 per Extradimensional location in play (max -5)." },
        { token: "cultist", text: "Reveal another token. On fail, discard until location & move there." },
        { token: "tablet", text: "-3. If Yog-Sothoth is in play, it attacks you." },
        { token: "elder_thing", text: "-X (shroud). On fail, discard Extradimensional location." },
      ];
}
