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
  };
  immediateEffect?: {
    placeDoomNearestCultist?: number;
    placeDoomAllCultists?: number;
    placeDoomNearestEnemy?: number;
    damage?: number;
    horror?: number;
    gainResources?: number;
    drawCards?: number;
    rexClue?: boolean;
    healHorror?: number;
    healDamage?: number;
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
  sureGambleFlipped: boolean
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

  const applyMod = (raw: number) => {
    let mod = raw;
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
    case "02001": // Zoey Samaras
      return { modifier: 1, autoFail: false, autoSucceed: false, drawAnother: false, description: "Zoey Elder Sign: +1." };
    case "02002": // Rex Murphy: +2. You may instead choose to automatically fail to draw 3 cards.
      return { modifier: 2, autoFail: false, autoSucceed: false, drawAnother: false, description: "Rex Elder Sign: +2." };
    case "02003": // Jenny Barnes: +1 for each resource
      return {
        modifier: Math.min(10, inv.resources),
        autoFail: false,
        autoSucceed: false,
        drawAnother: false,
        description: `Jenny Elder Sign: +${inv.resources} (resources).`,
      };
    case "02004": // Jim Culver
      return { modifier: 1, autoFail: false, autoSucceed: false, drawAnother: false, description: "Jim Elder Sign: +1." };
    case "02005": // "Ashcan" Pete
      return { modifier: 2, autoFail: false, autoSucceed: false, drawAnother: false, description: "Pete Elder Sign: +2." };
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
