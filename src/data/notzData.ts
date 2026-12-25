import coreCardsJson from "@/data/coreCards.json";
import { ArkhamCard, Difficulty, FactionCode, LocationSymbol } from "@/engine/types";

export const CORE_CARDS: ArkhamCard[] = coreCardsJson as ArkhamCard[];

export const CORE_CARDS_BY_CODE: Record<string, ArkhamCard> = Object.fromEntries(
  CORE_CARDS.map((c) => [c.code, c])
);

export function getCoreCard(code: string): ArkhamCard {
  const c = CORE_CARDS_BY_CODE[code];
  if (!c) {
    throw new Error(`Core card not found: ${code}`);
  }
  return c;
}

export const CHAOS_BAGS: Record<Difficulty, string[]> = {
  easy: [
    "+1", "+1", "0", "0", "0", "-1", "-1", "-1", "-2", "-2",
    "skull", "skull", "cultist", "tablet", "auto_fail", "elder_sign",
  ],
  standard: [
    "+1", "0", "0", "-1", "-1", "-1", "-2", "-2", "-3", "-4",
    "skull", "skull", "cultist", "tablet", "auto_fail", "elder_sign",
  ],
  hard: [
    "0", "0", "0", "-1", "-1", "-2", "-2", "-3", "-3", "-4", "-5",
    "skull", "skull", "cultist", "tablet", "auto_fail", "elder_sign",
  ],
  expert: [
    "0", "-1", "-1", "-2", "-2", "-3", "-3", "-4", "-4", "-5", "-6", "-8",
    "skull", "skull", "cultist", "tablet", "auto_fail", "elder_sign",
  ],
};

export interface LocationTopology {
  id: string;
  symbol: LocationSymbol;
  unrevealedSymbol?: LocationSymbol;
  connections: LocationSymbol[];
  unrevealedConnections?: LocationSymbol[];
  connectedIds?: string[];
  connectedToTrait?: string;
  cannotEnterUnrevealed?: boolean;
  gridRow: number;
  gridCol: number;
}

/**
 * VERIFIED EXACT LOCATION CONNECTION GRAPHS
 * Visually verified against printed ArkhamDB card symbols for Night of the Zealot.
 */
export const SCENARIO_LOCATIONS: Record<string, Record<string, LocationTopology>> = {
  // Scenario I: The Gathering (visually verified against printed ArkhamDB card scans)
  torch: {
    "01111": {
      id: "01111", // Study
      symbol: "circle",
      connections: [],
      gridRow: 0,
      gridCol: 1,
    },
    "01112": {
      id: "01112", // Hallway
      symbol: "square",
      connections: ["triangle", "plus", "diamond"],
      gridRow: 1,
      gridCol: 1,
    },
    "01113": {
      id: "01113", // Attic
      symbol: "triangle",
      connections: ["square"],
      gridRow: 0,
      gridCol: 1,
    },
    "01114": {
      id: "01114", // Cellar
      symbol: "plus",
      connections: ["square"],
      gridRow: 2,
      gridCol: 1,
    },
    "01115": {
      id: "01115", // Parlor
      symbol: "diamond",
      connections: ["square"],
      cannotEnterUnrevealed: true,
      gridRow: 1,
      gridCol: 2,
    },
  },
  // Scenario II: The Midnight Masks
  // Verified: Downtown connects ONLY to Easttown and Northside (NOT Rivertown!)
  arkham: {
    "01134": {
      id: "01134", // Northside
      symbol: "tee",
      connections: ["diamond", "triangle"],
      gridRow: 0,
      gridCol: 0,
    },
    "01130": {
      id: "01130", // Downtown (First Bank of Arkham)
      symbol: "triangle",
      connections: ["crescent", "tee"],
      gridRow: 0,
      gridCol: 1,
    },
    "01131": {
      id: "01131", // Downtown (Arkham Asylum)
      symbol: "triangle",
      connections: ["crescent", "tee"],
      gridRow: 0,
      gridCol: 1,
    },
    "01132": {
      id: "01132", // Easttown
      symbol: "crescent",
      connections: ["circle", "triangle"],
      gridRow: 0,
      gridCol: 2,
    },
    "01129": {
      id: "01129", // Miskatonic University
      symbol: "diamond",
      connections: ["tee", "plus", "circle", "square"],
      gridRow: 1,
      gridCol: 0,
    },
    "01125": {
      id: "01125", // Rivertown
      symbol: "circle",
      connections: ["crescent", "diamond", "square", "squiggle", "hourglass"],
      gridRow: 1,
      gridCol: 1,
    },
    "01133": {
      id: "01133", // Graveyard
      symbol: "hourglass",
      connections: ["circle"],
      gridRow: 1,
      gridCol: 2,
    },
    "01128": {
      id: "01128", // St. Mary's Hospital
      symbol: "plus",
      connections: ["diamond", "square"],
      gridRow: 2,
      gridCol: 0,
    },
    "01126": {
      id: "01126", // Southside (Historical Society)
      symbol: "square",
      connections: ["diamond", "plus", "circle"],
      gridRow: 2,
      gridCol: 1,
    },
    "01127": {
      id: "01127", // Southside (Ma's Boarding House)
      symbol: "square",
      connections: ["diamond", "plus", "circle"],
      gridRow: 2,
      gridCol: 1,
    },
    "01124": {
      id: "01124", // Your House
      symbol: "squiggle",
      connections: ["circle"],
      gridRow: 2,
      gridCol: 2,
    },
  },
  // Scenario III: The Devourer Below
  tentacles: {
    "01149": {
      id: "01149", // Main Path
      symbol: "squiggle",
      connections: ["square", "plus"],
      connectedToTrait: "Woods",
      gridRow: 0,
      gridCol: 1,
    },
    "01156": {
      id: "01156", // Ritual Site
      symbol: "plus",
      connections: ["squiggle"],
      gridRow: 2,
      gridCol: 1,
    },
    "01150": {
      id: "01150", // Unhallowed Ground
      symbol: "triangle",
      unrevealedSymbol: "square",
      connections: ["squiggle", "hourglass", "diamond"],
      unrevealedConnections: ["squiggle"],
      gridRow: 1,
      gridCol: 0,
    },
    "01151": {
      id: "01151", // Twisting Paths
      symbol: "tee",
      unrevealedSymbol: "square",
      connections: ["squiggle", "diamond", "slash"],
      unrevealedConnections: ["squiggle"],
      gridRow: 1,
      gridCol: 1,
    },
    "01152": {
      id: "01152", // Old House
      symbol: "diamond",
      unrevealedSymbol: "square",
      connections: ["squiggle", "triangle", "tee"],
      unrevealedConnections: ["squiggle"],
      gridRow: 1,
      gridCol: 2,
    },
    "01153": {
      id: "01153", // Cliffside
      symbol: "hourglass",
      unrevealedSymbol: "square",
      connections: ["squiggle", "crescent", "triangle"],
      unrevealedConnections: ["squiggle"],
      gridRow: 1,
      gridCol: 3,
    },
    "01154": {
      id: "01154", // Tangled Thicket
      symbol: "slash",
      unrevealedSymbol: "square",
      connections: ["squiggle", "tee", "crescent"],
      unrevealedConnections: ["squiggle"],
      gridRow: 1,
      gridCol: 0,
    },
    "01155": {
      id: "01155", // Quiet Glade
      symbol: "crescent",
      unrevealedSymbol: "square",
      connections: ["squiggle", "slash", "hourglass"],
      unrevealedConnections: ["squiggle"],
      gridRow: 1,
      gridCol: 1,
    },
  },
};

export interface ScenarioMeta {
  id: string;
  header: string;
  name: string;
  referenceCardCode: string;
  agendaCodes: string[];
  actCodes: string[];
  introTitle: string;
  introText: string[];
  encounterSets: string[];
}

export const SCENARIO_META: Record<string, ScenarioMeta> = {
  torch: {
    id: "torch",
    header: "Scenario I",
    name: "The Gathering",
    referenceCardCode: "01104",
    agendaCodes: ["01105", "01106", "01107"],
    actCodes: ["01108", "01109", "01110"],
    introTitle: "Scenario I: The Gathering",
    introText: [
      "Friday, September 18, 1925. Arkham, Massachusetts. It is the end of a long and abnormally hot summer. The first hints of autumn beckon, but a heavy heat persists, relentless. A silent, unspoken anger grips the town.",
      "You and your partners have been investigating strange events taking place in your home city of Arkham. Over the past few weeks, several townspeople have mysteriously gone missing. Recently, their corpses turned up in the woods, savaged and half-eaten.",
      "You are gathered together at the lead investigator's home to discuss these bizarre events. Suddenly, the door to the study vanishes, replaced by bare wallpaper. There is no way out—except through what lies beneath.",
    ],
    encounterSets: ["rats", "ghouls", "striking_fear", "ancient_evils", "chilling_cold"],
  },
  arkham: {
    id: "arkham",
    header: "Scenario II",
    name: "The Midnight Masks",
    referenceCardCode: "01120",
    agendaCodes: ["01121a", "01122"],
    actCodes: ["01123"],
    introTitle: "Scenario II: The Midnight Masks",
    introText: [
      "Lita Chantler lays out a tale that strains the limits of your belief: ghouls plague the crypts and tunnels beneath Arkham, served by a dark cult worshipping an ancient master.",
      "Whenever the cult meets, its members don masks shaped like the skulls of animals to hide their identities. Their darkest ritual comes to fruition tonight, shortly after midnight.",
      "We have but a few hours. Unmask and interrogate as many unique Cultists as you can before the clock strikes midnight—every cultist who escapes will haunt the finale.",
    ],
    encounterSets: ["arkham", "chilling_cold", "nightgaunts", "pentagram", "locked_doors"],
  },
  tentacles: {
    id: "tentacles",
    header: "Scenario III",
    name: "The Devourer Below",
    referenceCardCode: "01142",
    agendaCodes: ["01143", "01144", "01145"],
    actCodes: ["01146", "01147", "01148"],
    introTitle: "Scenario III: The Devourer Below",
    introText: [
      "After a frantic nighttime search throughout Arkham, your findings are disturbing: the cult worships a monstrous entity from another realm known as Umôrdhoth. Lita Chantler herself destroyed the ghoul lair that set these events in motion.",
      "A cultist's journal describes a dark ritual to be performed deep within the woods south of Arkham tonight. Its completion will bring Umôrdhoth into this world.",
      "Frightened but determined to stop the ritual, you head into the Arkham Woods.",
    ],
    encounterSets: ["tentacles", "ancient_evils", "striking_fear", "ghouls", "pentagram"],
  },
};

export const AGENTS_SETS = [
  "agents_of_yog",
  "agents_of_shub",
  "agents_of_cthulhu",
  "agents_of_hastur",
] as const;

export const AGENTS_SET_LABELS: Record<string, string> = {
  agents_of_yog: "Agents of Yog-Sothoth",
  agents_of_shub: "Agents of Shub-Niggurath",
  agents_of_cthulhu: "Agents of Cthulhu",
  agents_of_hastur: "Agents of Hastur",
};

export function getEncounterCardsBySet(setCode: string): ArkhamCard[] {
  return CORE_CARDS.filter(
    (c) =>
      c.encounter_code === setCode &&
      (c.type_code === "enemy" || c.type_code === "treachery") &&
      c.code !== "01116" && // Ghoul Priest is set aside or conditionally added
      c.code !== "01157" && // Umôrdhoth is set aside
      c.code !== "01121b" // Masked Hunter is spawned from Agenda 1b
  );
}

export function getBasicWeaknesses(traitFilter?: string): ArkhamCard[] {
  return CORE_CARDS.filter((c) => {
    if (c.subtype_code !== "basicweakness") return false;
    if (traitFilter) {
      return (c.traits || "").toLowerCase().includes(traitFilter.toLowerCase());
    }
    return true;
  });
}

export function getCoreUpgradeOptions(investigator: ArkhamCard, maxXp: number): ArkhamCard[] {
  const allowed = getAllowedFactions(investigator);
  return CORE_CARDS.filter((c) => {
    if (c.encounter_code) return false;
    if (c.type_code === "investigator") return false;
    if (c.subtype_code === "weakness" || c.subtype_code === "basicweakness") return false;
    if (c.restrictions) return false;
    const xp = c.xp ?? 0;
    if (xp <= 0 || xp > maxXp) return false;
    const rule = allowed[c.faction_code];
    return rule !== undefined && xp <= rule;
  }).sort((a, b) => (a.xp ?? 0) - (b.xp ?? 0) || a.name.localeCompare(b.name));
}

function getAllowedFactions(inv: ArkhamCard): Partial<Record<FactionCode, number>> {
  const code = inv.canonicalCode || inv.code;
  switch (code) {
    case "01001": return { guardian: 5, seeker: 2, neutral: 5 };
    case "01002": return { seeker: 5, mystic: 2, neutral: 5 };
    case "01003": return { rogue: 5, guardian: 2, neutral: 5 };
    case "01004": return { mystic: 5, survivor: 2, neutral: 5 };
    case "01005": return { survivor: 5, rogue: 2, neutral: 5 };
    default: {
      // Parse deck_options when available
      const res: Partial<Record<FactionCode, number>> = { neutral: 5 };
      const opts = inv.deck_options as Array<{ faction?: string[]; level?: { max?: number } }> | undefined;
      if (Array.isArray(opts)) {
        for (const o of opts) {
          if (o.faction && o.level?.max !== undefined) {
            for (const f of o.faction) {
              const fk = f as FactionCode;
              res[fk] = Math.max(res[fk] ?? 0, o.level.max);
            }
          }
        }
      } else {
        res[inv.faction_code] = 5;
      }
      return res;
    }
  }
}

export const CURATED_DECK_PRESETS = [
  {
    id: "daniela-rex",
    label: "Daniela Reyes & Rex Murphy (Featured)",
    description: "Requested Coy TSK Daniela Reyes (#6515017) paired with Dunwich clue-hoover Rex Murphy (#21596)",
    url1: "https://arkhamdb.com/deck/view/6515017",
    url2: "https://arkhamdb.com/decklist/view/21596",
  },
  {
    id: "zoey-rex",
    label: "Zoey & Rex (Dunwich Duo)",
    description: "Classic Dunwich Legacy pair: Structure Deck Zoey (#21325) & Rex (#21596)",
    url1: "https://arkhamdb.com/decklist/view/21325",
    url2: "https://arkhamdb.com/decklist/view/21596",
  },
  {
    id: "jenny-pete",
    label: "Jenny & \"Ashcan\" Pete (Dunwich Wildcards)",
    description: "Campaign-Breaker Jenny (#1179) & Broke-ass Pete with Duke (#381)",
    url1: "https://arkhamdb.com/decklist/view/1179",
    url2: "https://arkhamdb.com/decklist/view/381",
  },
  {
    id: "mark-agnes",
    label: "Mark Harrigan & Agnes Baker (Popular)",
    description: "Sophie Harrigan's Soldier (#2932) & Black Magic Woman Agnes (#100)",
    url1: "https://arkhamdb.com/decklist/view/2932",
    url2: "https://arkhamdb.com/decklist/view/100",
  },
  {
    id: "roland-daisy",
    label: "Roland & Daisy (Better Starters)",
    description: "Upgraded Core builds: Combat + Tome clue-finding (#33937 & #101)",
    url1: "https://arkhamdb.com/decklist/view/33937",
    url2: "https://arkhamdb.com/decklist/view/101",
  },
  {
    id: "roland-wendy",
    label: "Roland & Wendy (Core Starters)",
    description: "Classic Guardian/Survivor duo from ArkhamDB starter decklists #1 & #2",
    url1: "https://arkhamdb.com/decklist/view/1",
    url2: "https://arkhamdb.com/decklist/view/2",
  },
  {
    id: "agnes-rex",
    label: "Agnes & Rex (Expansion Duo)",
    description: "Mystic + Dunwich Seeker test decklists (#100 & #25041)",
    url1: "https://arkhamdb.com/decklist/view/100",
    url2: "https://arkhamdb.com/decklist/view/25041",
  },
];

export const SIGNATURE_CODES_BY_INV: Record<string, string[]> = {
  "01001": ["01006", "01007"],
  "01002": ["01008", "01009"],
  "01003": ["01010", "01011"],
  "01004": ["01012", "01013"],
  "01005": ["01014", "01015"],
};
