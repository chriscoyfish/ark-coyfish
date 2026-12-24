import { ArkhamCard, CampaignId, CampaignLog, FactionCode, ScenarioId } from "@/engine/types";
import { CORE_CARDS, CORE_CARDS_BY_CODE, SCENARIO_LOCATIONS, SCENARIO_META, LocationTopology, ScenarioMeta } from "./notzData";
import { DWL_CARDS, DWL_CARDS_BY_CODE, DWL_SCENARIO_LOCATIONS, DWL_SCENARIO_META } from "./dwlData";

export const ALL_BUNDLED_CARDS: ArkhamCard[] = [...CORE_CARDS, ...DWL_CARDS];

export const ALL_BUNDLED_CARDS_BY_CODE: Record<string, ArkhamCard> = {
  ...CORE_CARDS_BY_CODE,
  ...DWL_CARDS_BY_CODE,
};

export function getBundledCard(code: string): ArkhamCard {
  const c = ALL_BUNDLED_CARDS_BY_CODE[code];
  if (!c) {
    throw new Error(`Bundled card not found: ${code}`);
  }
  return c;
}

export const ALL_SCENARIO_META: Record<ScenarioId, ScenarioMeta> = {
  ...SCENARIO_META,
  ...DWL_SCENARIO_META,
} as Record<ScenarioId, ScenarioMeta>;

export const ALL_SCENARIO_LOCATIONS: Record<ScenarioId, Record<string, LocationTopology>> = {
  ...SCENARIO_LOCATIONS,
  ...DWL_SCENARIO_LOCATIONS,
} as Record<ScenarioId, Record<string, LocationTopology>>;

export function getCampaignForScenario(scenarioId: ScenarioId): CampaignId {
  if (scenarioId === "torch" || scenarioId === "arkham" || scenarioId === "tentacles") {
    return "notz";
  }
  return "dwl";
}

const EXCLUDED_FROM_ENCOUNTER_DECK = new Set([
  // NotZ set-aside / spawned-by-effect
  "01116", // Ghoul Priest
  "01157", // Umôrdhoth
  "01121b", // The Masked Hunter
  // Dunwich Legacy set-aside / story assets / spawned-by-setup
  "02040", // Dr. Henry Armitage
  "02058", // The Experiment
  "02059", // Alchemical Concoction
  "02060", // "Jazz" Mulligan
  "02061", // Professor Warren Rice
  "02078", // Clover Club Pit Boss (spawned during setup)
  "02079", // Peter Clover
  "02080", // Dr. Francis Morgan
  "02138", // Harold Walsted
  "02139", // Adam Lynch
  "02140", // The Necronomicon (Olaus Wormius)
  "02142", // Shadow-spawned (set aside)
  "02215", // Key to the Chamber (underneath location)
  "02216", // Silas Bishop
  "02217", // Zebulon Whateley
  "02218", // Earl Sawyer
  "02219", // Powder of Ibn Ghazi
  "02254", // Esoteric Formula
  "02255", // Brood of Yog-Sothoth
  "02293", // Seth Bishop
  "02323", // Yog-Sothoth
]);

const INCLUDED_SPECIAL_ENCOUNTER_CARDS = new Set([
  "02179", // Helpless Passenger (story asset shuffled into Essex encounter deck)
  "02324", // Tear Through Space (Extradimensional location in Lost in Time encounter deck)
  "02325", // Prismatic Cascade
  "02326", // Endless Bridge
  "02327", // Steps of Y'hagharl
  "02328", // Dimensional Doorway
]);

export function getEncounterCardsBySet(setCode: string): ArkhamCard[] {
  return ALL_BUNDLED_CARDS.filter((c) => {
    if (c.encounter_code !== setCode) return false;
    if (EXCLUDED_FROM_ENCOUNTER_DECK.has(c.code)) return false;
    if (INCLUDED_SPECIAL_ENCOUNTER_CARDS.has(c.code)) return true;
    return c.type_code === "enemy" || c.type_code === "treachery";
  });
}

export function getAllBasicWeaknesses(traitFilter?: string): ArkhamCard[] {
  return ALL_BUNDLED_CARDS.filter((c) => {
    if (c.subtype_code !== "basicweakness") return false;
    if (traitFilter) {
      return (c.traits || "").toLowerCase().includes(traitFilter.toLowerCase());
    }
    return true;
  });
}

export function getCardXpCost(card: ArkhamCard): number {
  const base = card.xp ?? 0;
  const isExceptional = (card.text || "").toLowerCase().includes("exceptional.");
  return isExceptional ? base * 2 : base;
}

export function getAllowedFactionsForInvestigator(inv: ArkhamCard): Partial<Record<FactionCode, number>> {
  const code = inv.canonicalCode || inv.code;
  switch (code) {
    case "01001": return { guardian: 5, seeker: 2, neutral: 5 };
    case "01002": return { seeker: 5, mystic: 2, neutral: 5 };
    case "01003": return { rogue: 5, guardian: 2, neutral: 5 };
    case "01004": return { mystic: 5, survivor: 2, neutral: 5 };
    case "01005": return { survivor: 5, rogue: 2, neutral: 5 };
    case "02001": return { guardian: 5, neutral: 5 };
    case "02002": return { seeker: 5, neutral: 5 };
    case "02003": return { rogue: 5, neutral: 5 };
    case "02004": return { mystic: 5, neutral: 5 };
    case "02005": return { survivor: 5, neutral: 5 };
    case "03001": return { guardian: 5, neutral: 5 };
    case "12001": return { guardian: 5, survivor: 2, neutral: 5 };
    default: {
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

export function getUpgradeOptions(
  investigator: ArkhamCard,
  maxXp: number,
  campaignLog?: CampaignLog
): ArkhamCard[] {
  const allowed = getAllowedFactionsForInvestigator(investigator);
  const identifiedSolution = Boolean(campaignLog?.flags?.identifiedSolution);
  return ALL_BUNDLED_CARDS.filter((c) => {
    if (c.encounter_code) return false;
    if (c.type_code === "investigator") return false;
    if (c.subtype_code === "weakness" || c.subtype_code === "basicweakness") return false;
    if (c.restrictions) return false;
    // Strange Solution upgrades (02262/02263/02264) require Researched log flag
    if ((c.code === "02262" || c.code === "02263" || c.code === "02264") && !identifiedSolution) return false;
    const cost = getCardXpCost(c);
    if (cost <= 0 || cost > maxXp) return false;
    const rule = allowed[c.faction_code];
    return rule !== undefined && (c.xp ?? 0) <= rule;
  }).sort((a, b) => getCardXpCost(a) - getCardXpCost(b) || a.name.localeCompare(b.name));
}

export function getLevel0Replacements(investigator: ArkhamCard): ArkhamCard[] {
  const allowed = getAllowedFactionsForInvestigator(investigator);
  return ALL_BUNDLED_CARDS.filter((c) => {
    if (c.encounter_code) return false;
    if (c.type_code === "investigator") return false;
    if (c.subtype_code === "weakness" || c.subtype_code === "basicweakness") return false;
    if (c.restrictions) return false;
    if ((c.xp ?? 0) !== 0) return false;
    return allowed[c.faction_code] !== undefined;
  }).sort((a, b) => a.name.localeCompare(b.name));
}
