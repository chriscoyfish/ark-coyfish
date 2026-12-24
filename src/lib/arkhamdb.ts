import { ArkhamCard, DeckSlotEntry, FactionCode, LoadedDeck } from "@/engine/types";
import { ALL_BUNDLED_CARDS_BY_CODE } from "@/data/cardRegistry";
import { getCardSupportTier } from "@/engine/genericCardParser";

const REPRINT_CANONICAL_MAP: Record<string, string> = {
  "12020": "01020", // Machete (Ch2 Core reprint)
  "12025": "01025", // Vicious Blow (Ch2 Core reprint)
  "12090": "01089", // Guts (Ch2 Core reprint)
  "01516": "01016",
  "01520": "01020",
  "01521": "01021",
  "01525": "01025",
  "01589": "01089",
};

interface RawArkhamDeck {
  id: number;
  name: string;
  version?: string;
  date_update?: string;
  investigator_code: string;
  slots: Record<string, number>;
  sideSlots?: Record<string, number>;
}

interface RawArkhamCard {
  code: string;
  duplicate_of_code?: string;
  name: string;
  subname?: string;
  faction_code?: string;
  faction2_code?: string;
  type_code?: string;
  type_name?: string;
  subtype_code?: string;
  pack_code?: string;
  encounter_code?: string;
  quantity?: number;
  cost?: number | null;
  xp?: number;
  slot?: string;
  traits?: string;
  text?: string;
  flavor?: string;
  back_name?: string;
  back_text?: string;
  back_flavor?: string;
  health?: number | null;
  health_per_investigator?: boolean;
  sanity?: number | null;
  skill_willpower?: number;
  skill_intellect?: number;
  skill_combat?: number;
  skill_agility?: number;
  skill_wild?: number;
  shroud?: number | null;
  clues?: number | null;
  clues_fixed?: boolean;
  doom?: number | null;
  stage?: number | null;
  enemy_fight?: number | null;
  enemy_evade?: number | null;
  enemy_damage?: number | null;
  enemy_horror?: number | null;
  victory?: number | null;
  imagesrc?: string;
  backimagesrc?: string;
  is_unique?: boolean;
  permanent?: boolean;
  double_sided?: boolean;
  deck_limit?: number;
  linked_to_code?: string;
  restrictions?: Record<string, unknown>;
  deck_requirements?: Record<string, unknown>;
  deck_options?: Array<Record<string, unknown>>;
}

let cachedAllCards: Map<string, ArkhamCard> | null = null;
let cachedAt = 0;
const CACHE_TTL_MS = 60 * 60 * 1000;

function normalizeCard(raw: RawArkhamCard): ArkhamCard {
  const canonicalCode = raw.duplicate_of_code || REPRINT_CANONICAL_MAP[raw.code] || raw.code;
  const bundledMatch = ALL_BUNDLED_CARDS_BY_CODE[canonicalCode] || ALL_BUNDLED_CARDS_BY_CODE[raw.code];
  return {
    code: raw.code,
    canonicalCode,
    name: raw.name,
    subname: raw.subname ?? bundledMatch?.subname ?? null,
    faction_code: (raw.faction_code || "neutral") as FactionCode,
    faction2_code: (raw.faction2_code as FactionCode) || null,
    type_code: raw.type_code || "asset",
    type_name: raw.type_name || "Asset",
    subtype_code: raw.subtype_code ?? null,
    pack_code: raw.pack_code,
    encounter_code: raw.encounter_code ?? null,
    quantity: raw.quantity ?? 1,
    cost: raw.cost ?? null,
    xp: raw.xp ?? 0,
    slot: raw.slot ?? null,
    traits: raw.traits || "",
    text: raw.text || "",
    flavor: raw.flavor || "",
    back_name: raw.back_name ?? null,
    back_text: raw.back_text || "",
    back_flavor: raw.back_flavor || "",
    health: raw.health ?? null,
    health_per_investigator: Boolean(raw.health_per_investigator),
    sanity: raw.sanity ?? null,
    skill_willpower: raw.skill_willpower ?? 0,
    skill_intellect: raw.skill_intellect ?? 0,
    skill_combat: raw.skill_combat ?? 0,
    skill_agility: raw.skill_agility ?? 0,
    skill_wild: raw.skill_wild ?? 0,
    shroud: raw.shroud ?? null,
    clues: raw.clues ?? null,
    clues_fixed: Boolean(raw.clues_fixed),
    doom: raw.doom ?? null,
    stage: raw.stage ?? null,
    enemy_fight: raw.enemy_fight ?? null,
    enemy_evade: raw.enemy_evade ?? null,
    enemy_damage: raw.enemy_damage ?? null,
    enemy_horror: raw.enemy_horror ?? null,
    victory: raw.victory ?? null,
    imagesrc: raw.imagesrc ?? bundledMatch?.imagesrc ?? null,
    backimagesrc: raw.backimagesrc ?? bundledMatch?.backimagesrc ?? null,
    is_unique: Boolean(raw.is_unique),
    permanent: Boolean(raw.permanent),
    double_sided: Boolean(raw.double_sided),
    deck_limit: raw.deck_limit ?? null,
    linked_to_code: raw.linked_to_code ?? null,
    restrictions: raw.restrictions ?? null,
    deck_requirements: raw.deck_requirements ?? null,
    deck_options: raw.deck_options ?? null,
  };
}

export function parseArkhamDbInput(input: string): { id: string; kind: "deck" | "decklist" | "auto" } {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("Please enter an ArkhamDB deck or decklist link.");
  }
  const decklistMatch = trimmed.match(/decklist\/view\/(\d+)/i);
  if (decklistMatch) return { id: decklistMatch[1], kind: "decklist" };

  const deckMatch = trimmed.match(/deck\/view\/(\d+)/i);
  if (deckMatch) return { id: deckMatch[1], kind: "deck" };

  const apiDecklist = trimmed.match(/api\/public\/decklist\/(\d+)/i);
  if (apiDecklist) return { id: apiDecklist[1], kind: "decklist" };

  const apiDeck = trimmed.match(/api\/public\/deck\/(\d+)/i);
  if (apiDeck) return { id: apiDeck[1], kind: "deck" };

  const plainDigits = trimmed.match(/^(\d+)$/);
  if (plainDigits) return { id: plainDigits[1], kind: "auto" };

  const anyDigits = trimmed.match(/(\d+)/);
  if (anyDigits) return { id: anyDigits[1], kind: "auto" };

  throw new Error("Could not find a valid ArkhamDB deck ID in that link.");
}

async function getCardMap(): Promise<Map<string, ArkhamCard>> {
  if (cachedAllCards && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedAllCards;
  }
  const res = await fetch("https://arkhamdb.com/api/public/cards/", {
    headers: { "User-Agent": "ArkhamCoyfish/1.0" },
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) {
    throw new Error(`ArkhamDB cards API returned HTTP ${res.status}`);
  }
  const list = (await res.json()) as RawArkhamCard[];
  const map = new Map<string, ArkhamCard>();
  for (const item of list) {
    if (item?.code) {
      map.set(item.code, normalizeCard(item));
    }
  }
  cachedAllCards = map;
  cachedAt = Date.now();
  return map;
}

async function fetchSingleCard(code: string): Promise<ArkhamCard> {
  const bundledFallback = ALL_BUNDLED_CARDS_BY_CODE[code];
  if (bundledFallback) return bundledFallback;
  try {
    const res = await fetch(`https://arkhamdb.com/api/public/card/${code}.json`, {
      headers: { "User-Agent": "ArkhamCoyfish/1.0" },
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch card ${code} (HTTP ${res.status})`);
    }
    return normalizeCard((await res.json()) as RawArkhamCard);
  } catch (err) {
    throw err;
  }
}

async function fetchRawDeck(
  id: string,
  kind: "deck" | "decklist" | "auto"
): Promise<{ deck: RawArkhamDeck; resolvedUrl: string }> {
  const endpoints: Array<{ url: string; viewUrl: string }> =
    kind === "deck"
      ? [
          { url: `https://arkhamdb.com/api/public/deck/${id}.json`, viewUrl: `https://arkhamdb.com/deck/view/${id}` },
          { url: `https://arkhamdb.com/api/public/decklist/${id}.json`, viewUrl: `https://arkhamdb.com/decklist/view/${id}` },
        ]
      : [
          { url: `https://arkhamdb.com/api/public/decklist/${id}.json`, viewUrl: `https://arkhamdb.com/decklist/view/${id}` },
          { url: `https://arkhamdb.com/api/public/deck/${id}.json`, viewUrl: `https://arkhamdb.com/deck/view/${id}` },
        ];

  let lastStatus = 0;
  let lastError = "";
  for (const ep of endpoints) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(ep.url, {
          headers: { "User-Agent": "ArkhamCoyfish/1.0" },
          cache: "no-store",
          signal: AbortSignal.timeout(12000),
        });
        if (res.ok) {
          const text = await res.text();
          if (!text || !text.trim().startsWith("{")) {
            lastError = "Empty or non-JSON response";
            break;
          }
          const json = JSON.parse(text) as RawArkhamDeck;
          if (json && json.investigator_code && json.slots) {
            return { deck: json, resolvedUrl: ep.viewUrl };
          }
        }
        lastStatus = res.status;
        if (res.status >= 400 && res.status < 500) break;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400));
        }
      }
    }
  }
  throw new Error(
    `Could not load deck #${id} from ArkhamDB (${lastStatus ? `HTTP ${lastStatus}` : lastError || "not found"}). Make sure it is a published decklist or a publicly shared deck in ArkhamDB account settings.`
  );
}

export async function fetchDeckFromArkhamDB(input: string): Promise<LoadedDeck> {
  const parsed = parseArkhamDbInput(input);
  const [{ deck, resolvedUrl }, cardMap] = await Promise.all([
    fetchRawDeck(parsed.id, parsed.kind),
    getCardMap().catch(() => new Map<string, ArkhamCard>(Object.entries(ALL_BUNDLED_CARDS_BY_CODE))),
  ]);

  const neededCodes = new Set<string>([deck.investigator_code, ...Object.keys(deck.slots)]);
  const cardsByCode: Record<string, ArkhamCard> = {};

  const missing: string[] = [];
  for (const code of neededCodes) {
    const found = cardMap.get(code) || ALL_BUNDLED_CARDS_BY_CODE[code];
    if (found) {
      cardsByCode[code] = found;
    } else {
      missing.push(code);
    }
  }
  if (missing.length > 0) {
    const fetched = await Promise.all(missing.map((c) => fetchSingleCard(c)));
    for (const c of fetched) {
      cardsByCode[c.code] = c;
    }
  }

  const investigator = cardsByCode[deck.investigator_code];
  if (!investigator) {
    throw new Error(`Investigator card ${deck.investigator_code} not found.`);
  }

  const warnings: string[] = [];
  const entries: DeckSlotEntry[] = [];
  let scripted = 0;
  let autoParsed = 0;
  let manualAssist = 0;

  for (const [code, quantity] of Object.entries(deck.slots)) {
    if (quantity <= 0) continue;
    const card = cardsByCode[code];
    if (!card) {
      warnings.push(`Missing card metadata for code ${code}`);
      continue;
    }
    const tier = getCardSupportTier(card);
    if (tier === "scripted") scripted += quantity;
    else if (tier === "autoParsed") autoParsed += quantity;
    else manualAssist += quantity;
    entries.push({ card, quantity, supportTier: tier });
  }

  entries.sort((a, b) => {
    const order: Record<string, number> = { asset: 0, event: 1, skill: 2, treachery: 3, enemy: 4 };
    const oa = order[a.card.type_code] ?? 9;
    const ob = order[b.card.type_code] ?? 9;
    if (oa !== ob) return oa - ob;
    return a.card.name.localeCompare(b.card.name);
  });

  if (deck.sideSlots && Object.keys(deck.sideSlots).length > 0) {
    warnings.push("Sideboard (sideSlots) ignored; only main deck slots were loaded.");
  }

  const rbwCount = entries
    .filter((e) => e.card.canonicalCode === "01000")
    .reduce((acc, e) => acc + e.quantity, 0);
  if (rbwCount > 0) {
    warnings.push(`${rbwCount} Random Basic Weakness placeholder(s) will be replaced with Core Set basic weakness(es) at campaign start.`);
  }

  let totalDeckCards = 0;
  for (const e of entries) {
    const isRequiredSpecial =
      e.card.canonicalCode === "01000" ||
      e.card.subtype_code === "weakness" ||
      e.card.subtype_code === "basicweakness" ||
      (e.card.text || "").toLowerCase().includes("deck only") ||
      e.card.permanent;
    if (!isRequiredSpecial) {
      totalDeckCards += e.quantity;
    }
  }

  return {
    id: String(deck.id),
    sourceUrl: resolvedUrl,
    name: deck.name || `${investigator.name} Deck`,
    version: deck.version,
    dateUpdate: deck.date_update,
    investigator,
    investigatorTier: getCardSupportTier(investigator),
    entries,
    totalDeckCards,
    cardsByCode,
    cardSupport: {
      scripted,
      autoParsed,
      manualAssist,
      total: scripted + autoParsed + manualAssist,
    },
    warnings,
  };
}
