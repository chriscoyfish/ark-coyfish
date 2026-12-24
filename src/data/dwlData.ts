import dunwichCardsJson from "@/data/dunwichCards.json";
import { ArkhamCard, Difficulty, FactionCode } from "@/engine/types";
import type { LocationTopology, ScenarioMeta } from "./notzData";

export const DWL_CARDS: ArkhamCard[] = dunwichCardsJson as ArkhamCard[];

export const DWL_CARDS_BY_CODE: Record<string, ArkhamCard> = Object.fromEntries(
  DWL_CARDS.map((c) => [c.code, c])
);

export function getDwlCard(code: string): ArkhamCard {
  const c = DWL_CARDS_BY_CODE[code];
  if (!c) {
    throw new Error(`Dunwich card not found: ${code}`);
  }
  return c;
}

/**
 * Official Dunwich Legacy Campaign Chaos Bags (no Tablet / Elder Thing at campaign start;
 * added later by scenario effects / interlude choices).
 */
export const DWL_CHAOS_BAGS: Record<Difficulty, string[]> = {
  easy: [
    "+1", "+1", "0", "0", "0", "-1", "-1", "-1", "-2", "-2",
    "skull", "skull", "cultist", "auto_fail", "elder_sign",
  ],
  standard: [
    "+1", "0", "0", "-1", "-1", "-1", "-2", "-2", "-3", "-4",
    "skull", "skull", "cultist", "auto_fail", "elder_sign",
  ],
  hard: [
    "0", "0", "0", "-1", "-1", "-2", "-2", "-3", "-3", "-4", "-5",
    "skull", "skull", "cultist", "auto_fail", "elder_sign",
  ],
  expert: [
    "0", "-1", "-1", "-2", "-2", "-3", "-3", "-4", "-4", "-5", "-6", "-8",
    "skull", "skull", "cultist", "auto_fail", "elder_sign",
  ],
};

export const DWL_SCENARIO_LOCATIONS: Record<string, Record<string, LocationTopology>> = {
  // Scenario I-A: Extracurricular Activity
  extracurricular_activity: {
    "02048": {
      id: "02048", // Miskatonic Quad
      symbol: "circle",
      connections: [],
      connectedIds: ["02049", "02050", "02051", "02053", "02056"],
      gridRow: 1,
      gridCol: 1,
    },
    "02050": {
      id: "02050", // Orne Library
      symbol: "diamond",
      connections: [],
      connectedIds: ["02048", "02049"],
      gridRow: 0,
      gridCol: 0,
    },
    "02049": {
      id: "02049", // Humanities Building
      symbol: "square",
      connections: [],
      connectedIds: ["02048", "02050", "02051"],
      gridRow: 0,
      gridCol: 1,
    },
    "02051": {
      id: "02051", // Student Union
      symbol: "triangle",
      connections: [],
      connectedIds: ["02048", "02049", "02052"],
      gridRow: 0,
      gridCol: 2,
    },
    "02052": {
      id: "02052", // Dormitories
      symbol: "plus",
      connections: [],
      connectedIds: ["02051"],
      cannotEnterUnrevealed: true,
      gridRow: 0,
      gridCol: 3,
    },
    "02056": {
      id: "02056", // Science Building
      symbol: "tee",
      connections: [],
      connectedIds: ["02048", "02057"],
      gridRow: 2,
      gridCol: 0,
    },
    "02057": {
      id: "02057", // Alchemy Labs
      symbol: "slash",
      connections: [],
      connectedIds: ["02056"],
      cannotEnterUnrevealed: true,
      gridRow: 2,
      gridCol: 1,
    },
    "02053": {
      id: "02053", // Administration Building
      symbol: "crescent",
      connections: [],
      connectedIds: ["02048", "02054", "02055"],
      gridRow: 2,
      gridCol: 2,
    },
    "02054": {
      id: "02054", // Faculty Offices (The Night is Still Young)
      symbol: "hourglass",
      connections: [],
      connectedIds: ["02053"],
      cannotEnterUnrevealed: true,
      gridRow: 2,
      gridCol: 3,
    },
    "02055": {
      id: "02055", // Faculty Offices (The Hour is Late)
      symbol: "hourglass",
      connections: [],
      connectedIds: ["02053"],
      cannotEnterUnrevealed: true,
      gridRow: 2,
      gridCol: 3,
    },
  },

  // Scenario I-B: The House Always Wins
  the_house_always_wins: {
    "02070": {
      id: "02070", // La Bella Luna
      symbol: "circle",
      connections: [],
      connectedIds: ["02071"],
      gridRow: 1,
      gridCol: 0,
    },
    "02071": {
      id: "02071", // Clover Club Lounge
      symbol: "square",
      connections: [],
      connectedIds: ["02070", "02072", "02073", "02074"],
      gridRow: 1,
      gridCol: 1,
    },
    "02072": {
      id: "02072", // Clover Club Bar
      symbol: "triangle",
      connections: [],
      connectedIds: ["02071", "02073"],
      gridRow: 0,
      gridCol: 1,
    },
    "02073": {
      id: "02073", // Clover Club Cardroom
      symbol: "diamond",
      connections: [],
      connectedIds: ["02071", "02072"],
      gridRow: 2,
      gridCol: 1,
    },
    "02074": {
      id: "02074", // Darkened Hall
      symbol: "plus",
      connections: [],
      connectedIds: ["02071", "02075", "02076", "02077"],
      gridRow: 1,
      gridCol: 2,
    },
    "02075": {
      id: "02075", // Art Gallery
      symbol: "crescent",
      connections: [],
      connectedIds: ["02074"],
      gridRow: 0,
      gridCol: 3,
    },
    "02076": {
      id: "02076", // VIP Area
      symbol: "hourglass",
      connections: [],
      connectedIds: ["02074"],
      gridRow: 1,
      gridCol: 3,
    },
    "02077": {
      id: "02077", // Back Alley
      symbol: "tee",
      connections: [],
      connectedIds: ["02074"],
      gridRow: 2,
      gridCol: 3,
    },
  },

  // Scenario II: The Miskatonic Museum
  the_miskatonic_museum: {
    "02126": {
      id: "02126", // Museum Entrance
      symbol: "circle",
      connections: [],
      connectedIds: ["02127"],
      gridRow: 0,
      gridCol: 1,
    },
    "02127": {
      id: "02127", // Museum Halls
      symbol: "square",
      connections: [],
      connectedIds: ["02126", "02128", "02129", "02130", "02131"],
      connectedToTrait: "Exhibit",
      cannotEnterUnrevealed: true,
      gridRow: 1,
      gridCol: 1,
    },
    "02128": {
      id: "02128", // Security Office (A)
      symbol: "triangle",
      connections: [],
      connectedIds: ["02127"],
      gridRow: 1,
      gridCol: 0,
    },
    "02129": {
      id: "02129", // Security Office (B)
      symbol: "triangle",
      connections: [],
      connectedIds: ["02127"],
      gridRow: 1,
      gridCol: 0,
    },
    "02130": {
      id: "02130", // Administration Office (A)
      symbol: "diamond",
      connections: [],
      connectedIds: ["02127"],
      gridRow: 1,
      gridCol: 2,
    },
    "02131": {
      id: "02131", // Administration Office (B)
      symbol: "diamond",
      connections: [],
      connectedIds: ["02127"],
      gridRow: 1,
      gridCol: 2,
    },
    "02132": { id: "02132", symbol: "plus", connections: [], connectedIds: ["02127"], gridRow: 2, gridCol: 0 },
    "02133": { id: "02133", symbol: "crescent", connections: [], connectedIds: ["02127"], gridRow: 2, gridCol: 1 },
    "02134": { id: "02134", symbol: "hourglass", connections: [], connectedIds: ["02127"], gridRow: 2, gridCol: 2 },
    "02135": { id: "02135", symbol: "tee", connections: [], connectedIds: ["02127"], gridRow: 3, gridCol: 0 },
    "02136": { id: "02136", symbol: "slash", connections: [], connectedIds: ["02127"], gridRow: 3, gridCol: 1 },
    "02137": { id: "02137", symbol: "square", connections: [], connectedIds: ["02127"], gridRow: 3, gridCol: 2 },
  },

  // Scenario III: The Essex County Express (linear left-to-right adjacency computed in queries.ts)
  essex_county_express: {
    "02167": { id: "02167", symbol: "square", connections: [], gridRow: 0, gridCol: 0 },
    "02168": { id: "02168", symbol: "square", connections: [], gridRow: 0, gridCol: 1 },
    "02169": { id: "02169", symbol: "square", connections: [], gridRow: 0, gridCol: 2 },
    "02170": { id: "02170", symbol: "square", connections: [], gridRow: 0, gridCol: 3 },
    "02171": { id: "02171", symbol: "square", connections: [], gridRow: 0, gridCol: 4 },
    "02172": { id: "02172", symbol: "square", connections: [], gridRow: 0, gridCol: 5 },
    "02173": { id: "02173", symbol: "square", connections: [], gridRow: 0, gridCol: 5 },
    "02174": { id: "02174", symbol: "square", connections: [], gridRow: 0, gridCol: 5 },
    "02175": { id: "02175", symbol: "circle", connections: [], gridRow: 0, gridCol: 6 },
    "02176": { id: "02176", symbol: "circle", connections: [], gridRow: 0, gridCol: 6 },
    "02177": { id: "02177", symbol: "circle", connections: [], gridRow: 0, gridCol: 6 },
  },

  // Scenario IV: Blood on the Altar
  blood_on_the_altar: {
    "02201": {
      id: "02201", // Village Commons
      symbol: "circle",
      connections: [],
      connectedIds: [
        "02202", "02203", "02204", "02205", "02206", "02207",
        "02208", "02209", "02210", "02211", "02212", "02213",
      ],
      gridRow: 1,
      gridCol: 1,
    },
    "02202": { id: "02202", symbol: "square", connections: [], connectedIds: ["02201", "02204", "02205", "02206", "02207"], gridRow: 0, gridCol: 0 },
    "02203": { id: "02203", symbol: "square", connections: [], connectedIds: ["02201", "02204", "02205", "02206", "02207"], gridRow: 0, gridCol: 0 },
    "02204": { id: "02204", symbol: "triangle", connections: [], connectedIds: ["02201", "02202", "02203", "02208", "02209"], gridRow: 0, gridCol: 1 },
    "02205": { id: "02205", symbol: "triangle", connections: [], connectedIds: ["02201", "02202", "02203", "02208", "02209"], gridRow: 0, gridCol: 1 },
    "02206": { id: "02206", symbol: "diamond", connections: [], connectedIds: ["02201", "02202", "02203", "02210", "02211"], gridRow: 1, gridCol: 0 },
    "02207": { id: "02207", symbol: "diamond", connections: [], connectedIds: ["02201", "02202", "02203", "02210", "02211"], gridRow: 1, gridCol: 0 },
    "02208": { id: "02208", symbol: "plus", connections: [], connectedIds: ["02201", "02204", "02205", "02212", "02213"], gridRow: 1, gridCol: 2 },
    "02209": { id: "02209", symbol: "plus", connections: [], connectedIds: ["02201", "02204", "02205", "02212", "02213"], gridRow: 1, gridCol: 2 },
    "02210": { id: "02210", symbol: "crescent", connections: [], connectedIds: ["02201", "02206", "02207", "02212", "02213"], gridRow: 2, gridCol: 0 },
    "02211": { id: "02211", symbol: "crescent", connections: [], connectedIds: ["02201", "02206", "02207", "02212", "02213"], gridRow: 2, gridCol: 0 },
    "02212": { id: "02212", symbol: "hourglass", connections: [], connectedIds: ["02201", "02208", "02209", "02210", "02211"], gridRow: 2, gridCol: 2 },
    "02213": { id: "02213", symbol: "hourglass", connections: [], connectedIds: ["02201", "02208", "02209", "02210", "02211"], gridRow: 2, gridCol: 2 },
    "02214": { id: "02214", symbol: "slash", connections: [], connectedIds: [], gridRow: 2, gridCol: 3 },
  },

  // Scenario V: Undimensioned and Unseen
  undimensioned_and_unseen: {
    "02242": { id: "02242", symbol: "circle", connections: [], connectedIds: ["02244", "02245", "02248", "02249"], gridRow: 0, gridCol: 1 },
    "02243": { id: "02243", symbol: "circle", connections: [], connectedIds: ["02244", "02245", "02248", "02249"], gridRow: 0, gridCol: 1 },
    "02244": { id: "02244", symbol: "square", connections: [], connectedIds: ["02242", "02243", "02246", "02247"], gridRow: 0, gridCol: 0 },
    "02245": { id: "02245", symbol: "square", connections: [], connectedIds: ["02242", "02243", "02246", "02247"], gridRow: 0, gridCol: 0 },
    "02246": { id: "02246", symbol: "triangle", connections: [], connectedIds: ["02244", "02245", "02248", "02249", "02250", "02251"], gridRow: 1, gridCol: 0 },
    "02247": { id: "02247", symbol: "triangle", connections: [], connectedIds: ["02244", "02245", "02248", "02249", "02250", "02251"], gridRow: 1, gridCol: 0 },
    "02248": { id: "02248", symbol: "diamond", connections: [], connectedIds: ["02242", "02243", "02246", "02247", "02250", "02251", "02252", "02253"], gridRow: 1, gridCol: 1 },
    "02249": { id: "02249", symbol: "diamond", connections: [], connectedIds: ["02242", "02243", "02246", "02247", "02250", "02251", "02252", "02253"], gridRow: 1, gridCol: 1 },
    "02252": { id: "02252", symbol: "plus", connections: [], connectedIds: ["02248", "02249", "02250", "02251"], gridRow: 1, gridCol: 2 },
    "02253": { id: "02253", symbol: "plus", connections: [], connectedIds: ["02248", "02249", "02250", "02251"], gridRow: 1, gridCol: 2 },
    "02250": { id: "02250", symbol: "crescent", connections: [], connectedIds: ["02246", "02247", "02248", "02249", "02252", "02253"], gridRow: 2, gridCol: 1 },
    "02251": { id: "02251", symbol: "crescent", connections: [], connectedIds: ["02246", "02247", "02248", "02249", "02252", "02253"], gridRow: 2, gridCol: 1 },
  },

  // Scenario VI: Where Doom Awaits
  where_doom_awaits: {
    "02282": {
      id: "02282", // Base of the Hill
      symbol: "circle",
      connections: [],
      connectedIds: ["02283", "02285", "02286", "02287", "02288"],
      gridRow: 2,
      gridCol: 1,
    },
    "02283": {
      id: "02283", // Ascending Path
      symbol: "square",
      connections: [],
      connectedIds: ["02282", "02284", "02289", "02290", "02291", "02292"],
      connectedToTrait: "Altered",
      cannotEnterUnrevealed: true,
      gridRow: 1,
      gridCol: 1,
    },
    "02284": {
      id: "02284", // Sentinel Peak
      symbol: "triangle",
      connections: [],
      connectedIds: ["02283"],
      gridRow: 0,
      gridCol: 1,
    },
    "02285": { id: "02285", symbol: "diamond", connections: [], connectedIds: ["02282"], gridRow: 2, gridCol: 0 },
    "02286": { id: "02286", symbol: "plus", connections: [], connectedIds: ["02282"], gridRow: 2, gridCol: 2 },
    "02287": { id: "02287", symbol: "crescent", connections: [], connectedIds: ["02282"], gridRow: 2, gridCol: 3 },
    "02288": { id: "02288", symbol: "hourglass", connections: [], connectedIds: ["02282"], gridRow: 2, gridCol: 3 },
    "02289": { id: "02289", symbol: "tee", connections: [], connectedIds: ["02283"], gridRow: 1, gridCol: 0 },
    "02290": { id: "02290", symbol: "slash", connections: [], connectedIds: ["02283"], gridRow: 1, gridCol: 2 },
    "02291": { id: "02291", symbol: "diamond", connections: [], connectedIds: ["02283"], gridRow: 1, gridCol: 3 },
    "02292": { id: "02292", symbol: "plus", connections: [], connectedIds: ["02283"], gridRow: 1, gridCol: 3 },
  },

  // Scenario VII: Lost in Time and Space
  lost_in_time_and_space: {
    "02320": {
      id: "02320", // Another Dimension
      symbol: "circle",
      connections: [],
      connectedIds: ["02321", "02322"],
      connectedToTrait: "Extradimensional",
      gridRow: 1,
      gridCol: 1,
    },
    "02321": {
      id: "02321", // The Edge of the Universe
      symbol: "square",
      connections: [],
      connectedIds: ["02320"],
      gridRow: 0,
      gridCol: 1,
    },
    "02322": {
      id: "02322", // Tear Through Time
      symbol: "triangle",
      connections: [],
      connectedIds: ["02320"],
      gridRow: 0,
      gridCol: 2,
    },
    "02324": { id: "02324", symbol: "diamond", connections: [], connectedIds: ["02320"], gridRow: 1, gridCol: 0 },
    "02325": { id: "02325", symbol: "plus", connections: [], connectedIds: ["02320"], gridRow: 1, gridCol: 2 },
    "02326": { id: "02326", symbol: "crescent", connections: [], connectedIds: ["02320"], gridRow: 2, gridCol: 0 },
    "02327": { id: "02327", symbol: "hourglass", connections: [], connectedIds: ["02320"], gridRow: 2, gridCol: 1 },
    "02328": { id: "02328", symbol: "tee", connections: [], connectedIds: ["02320"], gridRow: 2, gridCol: 2 },
  },
};

export const DWL_SCENARIO_META: Record<string, ScenarioMeta> = {
  extracurricular_activity: {
    id: "extracurricular_activity",
    header: "Scenario I-A",
    name: "Extracurricular Activity",
    referenceCardCode: "02041",
    agendaCodes: ["02042", "02043", "02044"],
    actCodes: ["02045", "02046", "02047"],
    introTitle: "Scenario I-A: Extracurricular Activity",
    introText: [
      "Dr. Henry Armitage's frantic plea brings you to Miskatonic University after dark. Professor Warren Rice—one of the men who helped stop the Dunwich horror—has vanished from his office.",
      "The campus lies eerily silent beneath a pale moon. Somewhere in these halls, Rice is waiting… and something monstrous stirs beneath the Science Building.",
    ],
    encounterSets: [
      "extracurricular_activity",
      "sorcery",
      "the_beyond",
      "bishops_thralls",
      "whippoorwills",
      "ancient_evils",
      "locked_doors",
      "agents_of_yog",
    ],
  },
  the_house_always_wins: {
    id: "the_house_always_wins",
    header: "Scenario I-B",
    name: "The House Always Wins",
    referenceCardCode: "02062",
    agendaCodes: ["02063", "02064", "02065"],
    actCodes: ["02066", "02067", "02068"], // Act 3 swaps to 02069 if Extracurricular completed
    introTitle: "Scenario I-B: The House Always Wins",
    introText: [
      "Dr. Francis Morgan was last seen frequenting the Clover Club—a speakeasy hidden behind the glamour of La Bella Luna.",
      "Keep your heads down and blend in with the gamblers. The O'Bannion gang doesn't take kindly to troublemakers, and they aren't the only predators stalking these rooms tonight.",
    ],
    encounterSets: ["the_house_always_wins", "bad_luck", "naomis_crew", "rats"],
  },
  the_miskatonic_museum: {
    id: "the_miskatonic_museum",
    header: "Scenario II",
    name: "The Miskatonic Museum",
    referenceCardCode: "02118",
    agendaCodes: ["02119", "02120", "02121"],
    actCodes: ["02122", "02123", "02125"], // Act 2 swaps to 02124 if door broken
    introTitle: "Scenario II: The Miskatonic Museum",
    introText: [
      "Armitage believes the missing professors were targeted because of their connection to the Olaus Wormius translation of the Necronomicon—locked inside the Miskatonic Museum.",
      "Break in or convince the night watchman to let you inside, search the Exhibit Halls for the Restricted Hall, and claim the tome before the Hunting Horror claims you.",
    ],
    encounterSets: [
      "the_miskatonic_museum",
      "bad_luck",
      "sorcery",
      "the_beyond",
      "chilling_cold",
      "locked_doors",
    ],
  },
  essex_county_express: {
    id: "essex_county_express",
    header: "Scenario III",
    name: "The Essex County Express",
    referenceCardCode: "02159",
    agendaCodes: ["02160", "02161", "02162", "02163", "02164"],
    actCodes: ["02165", "02166"],
    introTitle: "Scenario III: The Essex County Express",
    introText: [
      "You board the afternoon train bound for Dunwich. Minutes out of Arkham, the screech of tearing metal erupts as a howling vortex opens behind the caboose.",
      "The train cars are being swallowed backward into nothingness! Fight your way forward to the Engine Car and clear its clues before the maw overtakes you.",
    ],
    encounterSets: [
      "essex_county_express",
      "the_beyond",
      "pentagram",
      "striking_fear",
      "ancient_evils",
    ],
  },
  blood_on_the_altar: {
    id: "blood_on_the_altar",
    header: "Scenario IV",
    name: "Blood on the Altar",
    referenceCardCode: "02195",
    agendaCodes: ["02196", "02197", "02198"],
    actCodes: ["02199", "02200"],
    introTitle: "Scenario IV: Blood on the Altar",
    introText: [
      "Dunwich is a hollow shell of weathered farmsteads and suspicious glares. Townspeople have been disappearing in the dead of night, dragged beneath the town toward something hungry.",
      "Clear clues from Dunwich's landmarks to uncover what lies hidden beneath them—find the Key and the Hidden Chamber before the sacrifices are claimed.",
    ],
    encounterSets: [
      "blood_on_the_altar",
      "dunwich",
      "whippoorwills",
      "nightgaunts",
      "ancient_evils",
    ],
  },
  undimensioned_and_unseen: {
    id: "undimensioned_and_unseen",
    header: "Scenario V",
    name: "Undimensioned and Unseen",
    referenceCardCode: "02236",
    agendaCodes: ["02237", "02238", "02239"],
    actCodes: ["02240", "02241"],
    introTitle: "Scenario V: Undimensioned and Unseen",
    introText: [
      "Massive, invisible entities tear through the pastures around Dunwich, leaving crushed barns and unnatural footprints behind.",
      "Normal weapons cannot harm the Brood of Yog-Sothoth. Gather clues at Whateley Ruins to synthesize the Esoteric Formula, lure clues onto the beasts, and banish them.",
    ],
    encounterSets: [
      "undimensioned_and_unseen",
      "whippoorwills",
      "beast_thralls",
      "dunwich",
      "striking_fear",
    ],
  },
  where_doom_awaits: {
    id: "where_doom_awaits",
    header: "Scenario VI",
    name: "Where Doom Awaits",
    referenceCardCode: "02274",
    agendaCodes: ["02275", "02276"],
    actCodes: ["02277", "02279", "02281"], // Act 2 swaps to 02278 or 02280 based on log
    introTitle: "Scenario VI: Where Doom Awaits",
    introText: [
      "A pillar of blue light erupts atop Sentinel Hill. Sorcerers gather around the summit stones as the very woods twist and fracture into alien geometries.",
      "Ascend the hill through the Diverging and Altered Paths, breach Sentinel Peak, and halt the summoning ritual before the sky splits open.",
    ],
    encounterSets: [
      "where_doom_awaits",
      "beast_thralls",
      "sorcery",
      "bishops_thralls",
      "striking_fear",
      "ancient_evils",
      "chilling_cold",
    ],
  },
  lost_in_time_and_space: {
    id: "lost_in_time_and_space",
    header: "Scenario VII",
    name: "Lost in Time and Space",
    referenceCardCode: "02311",
    agendaCodes: ["02312", "02313", "02314", "02315"],
    actCodes: ["02316", "02317", "02318", "02319"],
    introTitle: "Scenario VII: Lost in Time and Space",
    introText: [
      "The tear on Sentinel Hill pulls you through into a shimmering realm of impossible angles and floating islands of void. Reality dissolves behind every footstep.",
      "Chart paths through Extradimensional space by discarding from the encounter deck, reach The Edge of the Universe, close the rift—and survive Yog-Sothoth itself.",
    ],
    encounterSets: [
      "lost_in_time_and_space",
      "sorcery",
      "the_beyond",
      "hideous_abominations",
      "agents_of_yog",
    ],
  },
};

export const DWL_SIGNATURE_CODES_BY_INV: Record<string, string[]> = {
  "02001": ["02006", "02007"],
  "02002": ["02008", "02009"],
  "02003": ["02010", "02011"],
  "02004": ["02012", "02013"],
  "02005": ["02014", "02015"],
  "03001": ["03007", "03008", "03009"],
  "12001": ["12002", "12003"],
};

export interface PopularDeckOption {
  id: string;
  name: string;
  investigatorCode: string;
  investigatorName: string;
  faction: FactionCode;
  url: string;
  tag: string;
  featured?: boolean;
}

export const POPULAR_INDIVIDUAL_DECKS: PopularDeckOption[] = [
  {
    id: "daniela-6515017",
    name: "Coy TSK Daniela Reyes",
    investigatorCode: "12001",
    investigatorName: "Daniela Reyes",
    faction: "guardian",
    url: "https://arkhamdb.com/deck/view/6515017",
    tag: "Featured · #6515017",
    featured: true,
  },
  {
    id: "zoey-21325",
    name: "Structure Deck Series — Zoey",
    investigatorCode: "02001",
    investigatorName: "Zoey Samaras",
    faction: "guardian",
    url: "https://arkhamdb.com/decklist/view/21325",
    tag: "Popular · Dunwich",
  },
  {
    id: "zoey-294",
    name: "The Stabbing Chef",
    investigatorCode: "02001",
    investigatorName: "Zoey Samaras",
    faction: "guardian",
    url: "https://arkhamdb.com/decklist/view/294",
    tag: "Classic · #294",
  },
  {
    id: "roland-33937",
    name: "Better Starter — Roland",
    investigatorCode: "01001",
    investigatorName: "Roland Banks",
    faction: "guardian",
    url: "https://arkhamdb.com/decklist/view/33937",
    tag: "Starter · #33937",
  },
  {
    id: "mark-2932",
    name: "Sophie Harrigan's Soldier",
    investigatorCode: "03001",
    investigatorName: "Mark Harrigan",
    faction: "guardian",
    url: "https://arkhamdb.com/decklist/view/2932",
    tag: "Popular · Carcosa",
  },
  {
    id: "rex-21596",
    name: "Structure Deck Series — Rex",
    investigatorCode: "02002",
    investigatorName: "Rex Murphy",
    faction: "seeker",
    url: "https://arkhamdb.com/decklist/view/21596",
    tag: "Popular · Dunwich",
  },
  {
    id: "daisy-101",
    name: "Knowledge Overwhelming",
    investigatorCode: "01002",
    investigatorName: "Daisy Walker",
    faction: "seeker",
    url: "https://arkhamdb.com/decklist/view/101",
    tag: "Popular · Core",
  },
  {
    id: "jenny-1179",
    name: "Jenny \"Campaign-Breaker\" Barnes",
    investigatorCode: "02003",
    investigatorName: "Jenny Barnes",
    faction: "rogue",
    url: "https://arkhamdb.com/decklist/view/1179",
    tag: "Popular · Dunwich",
  },
  {
    id: "skids-20471",
    name: "Structure Deck Series — Skids",
    investigatorCode: "01003",
    investigatorName: "\"Skids\" O'Toole",
    faction: "rogue",
    url: "https://arkhamdb.com/decklist/view/20471",
    tag: "Starter · Core",
  },
  {
    id: "jim-22268",
    name: "Structure Deck Series — Jim",
    investigatorCode: "02004",
    investigatorName: "Jim Culver",
    faction: "mystic",
    url: "https://arkhamdb.com/decklist/view/22268",
    tag: "Popular · Dunwich",
  },
  {
    id: "agnes-100",
    name: "Black Magic Woman",
    investigatorCode: "01004",
    investigatorName: "Agnes Baker",
    faction: "mystic",
    url: "https://arkhamdb.com/decklist/view/100",
    tag: "Popular · Core",
  },
  {
    id: "pete-381",
    name: "Broke-ass Pete's Adventure",
    investigatorCode: "02005",
    investigatorName: "\"Ashcan\" Pete",
    faction: "survivor",
    url: "https://arkhamdb.com/decklist/view/381",
    tag: "Popular · Dunwich",
  },
  {
    id: "wendy-2",
    name: "Core Starter — Wendy",
    investigatorCode: "01005",
    investigatorName: "Wendy Adams",
    faction: "survivor",
    url: "https://arkhamdb.com/decklist/view/2",
    tag: "Starter · Core",
  },
];

export const DWL_SCENARIO_ORDER = [
  "extracurricular_activity",
  "the_house_always_wins",
  "the_miskatonic_museum",
  "essex_county_express",
  "blood_on_the_altar",
  "undimensioned_and_unseen",
  "where_doom_awaits",
  "lost_in_time_and_space",
] as const;

export const DWL_POTENTIAL_SACRIFICE_CARDS = ["02040", "02061", "02080", "02217", "02218"] as const;
