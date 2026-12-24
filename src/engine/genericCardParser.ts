import { ArkhamCard, SkillType } from "./types";

export const SCRIPTED_INVESTIGATOR_CODES = new Set([
  "01001", "01002", "01003", "01004", "01005",
  "02001", "02002", "02003", "02004", "02005",
  "03001", "03002", "03003", "03004", "03005", "03006",
  "04004",
  "12001",
  "60101", "60201", "60301", "60401", "60501",
]);

export const SCRIPTED_PLAYER_CARD_CODES = new Set([
  // Signatures & Signature Weaknesses
  "01006", "01007", "01008", "01009", "01010", "01011", "01012", "01013", "01014", "01015",
  // Core Player Cards 01016 - 01095
  "01016", "01017", "01018", "01019", "01020", "01021", "01022", "01023", "01024", "01025",
  "01026", "01027", "01028", "01029", "01030", "01031", "01032", "01033", "01034", "01035",
  "01036", "01037", "01038", "01039", "01040", "01041", "01042", "01043", "01044", "01045",
  "01046", "01047", "01048", "01049", "01050", "01051", "01052", "01053", "01054", "01055",
  "01056", "01057", "01058", "01059", "01060", "01061", "01062", "01063", "01064", "01065",
  "01066", "01067", "01068", "01069", "01070", "01071", "01072", "01073", "01074", "01075",
  "01076", "01077", "01078", "01079", "01080", "01081", "01082", "01083", "01084", "01085",
  "01086", "01087", "01088", "01089", "01090", "01091", "01092", "01093", "01094", "01095",
  // Core Basic Weaknesses
  "01096", "01097", "01098", "01099", "01100", "01101", "01102", "01103",
  // Story Assets (NotZ + DWL)
  "01117", "02040", "02059", "02060", "02061", "02079", "02080", "02138", "02139", "02140",
  "02179", "02215", "02217", "02218", "02219", "02254",
  // Dunwich Signatures & Weaknesses
  "02006", "02007", "02008", "02009", "02010", "02011", "02012", "02013", "02014", "02015",
  // Dunwich Player Cards
  "02016", "02017", "02018", "02019", "02020", "02021", "02022", "02023", "02024", "02025",
  "02026", "02027", "02028", "02029", "02030", "02031", "02032", "02033", "02034", "02035",
  "02036", "02037", "02038", "02039", "02105", "02106", "02107", "02108", "02109", "02110",
  "02111", "02112", "02113", "02114", "02115", "02116", "02117", "02147", "02148", "02149",
  "02150", "02151", "02152", "02153", "02154", "02155", "02156", "02157", "02158", "02184",
  "02185", "02186", "02187", "02188", "02189", "02190", "02191", "02192", "02193", "02194",
  "02225", "02226", "02227", "02228", "02229", "02230", "02231", "02232", "02233", "02234",
  "02235", "02260", "02261", "02262", "02263", "02264", "02265", "02266", "02267", "02268",
  "02269", "02270", "02271", "02272", "02273", "02299", "02300", "02301", "02302", "02303",
  "02304", "02305", "02306", "02307", "02308", "02309", "02310",
  // Daniela Reyes Deck #6515017 & Mark Harrigan #2932 & Reprints
  "03007", "03008", "03009", "03021", "03022",
  "03106", "03114", "04150", "04201", "05118", "06111", "08020", "09028",
  "12002", "12003", "12020", "12023", "12025", "12072", "12090", "60106", "60118",
  // Common Expansion Staples
  "08125", "04029", "03039", "04197", "05028", "06199", "06201", "07114",
  // Placeholder RBW
  "01000",
]);

export interface ParsedUses {
  count: number;
  type: string;
}

export interface ParsedCardFeatures {
  uses: ParsedUses | null;
  isFast: boolean;
  isPermanent: boolean;
  passiveSkillBoosts: Partial<Record<SkillType, number>>;
  fastSkillPumps: Array<{ skill: SkillType; cost: number; bonus: number }>;
  hasGenericFight: boolean;
  fightSkill?: SkillType;
  fightBonus?: number;
  fightDamageBonus?: number;
  hasGenericInvestigate: boolean;
  investigateSkill?: SkillType;
  investigateBonus?: number;
  shroudMod?: number;
  hasGenericEvade: boolean;
  evadeSkill?: SkillType;
  evadeBonus?: number;
  gainResources?: number;
  drawCards?: number;
  discoverClues?: number;
  healDamage?: number;
  healHorror?: number;
  weaknessDamage?: number;
  weaknessHorror?: number;
  weaknessDiscardHand?: number;
  weaknessAddThreat?: boolean;
  weaknessLoseResources?: boolean;
}

function stripTags(s: string): string {
  return (s || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
}

export function parseUses(text: string): ParsedUses | null {
  const m = stripTags(text).match(/Uses\s*\((\d+)\s+([a-zA-Z]+)\)/i);
  if (!m) return null;
  return { count: parseInt(m[1], 10), type: m[2].toLowerCase() };
}

export function parseFast(card: ArkhamCard): boolean {
  const txt = stripTags(card.text || "");
  return /(^|\.\s*|;\s*)Fast\./i.test(txt);
}

export function parseCardFeatures(card: ArkhamCard): ParsedCardFeatures {
  const txt = stripTags(card.text || "");
  const uses = parseUses(txt);
  const isFast = parseFast(card);
  const isPermanent = Boolean(card.permanent) || /(^|\.\s*)Permanent\./i.test(txt);

  const passiveSkillBoosts: Partial<Record<SkillType, number>> = {};
  const skills: SkillType[] = ["willpower", "intellect", "combat", "agility"];

  for (const sk of skills) {
    // Match "You get +1 [combat]" (ignoring "for this attack" / "while investigating" / "[fast] Spend")
    const re = new RegExp(`(?<!Spend \\d+ resource[s]?: )You get \\+(\\d+) \\[${sk}\\](?!\\s*(for this|while|during))`, "gi");
    let match: RegExpExecArray | null;
    while ((match = re.exec(txt)) !== null) {
      passiveSkillBoosts[sk] = (passiveSkillBoosts[sk] ?? 0) + parseInt(match[1], 10);
    }
  }

  const fastSkillPumps: Array<{ skill: SkillType; cost: number; bonus: number }> = [];
  for (const sk of skills) {
    const re = new RegExp(`\\[fast\\]\\s*Spend\\s+(\\d+)\\s+resource[s]?:\\s*You get \\+(\\d+) \\[${sk}\\]`, "gi");
    let match: RegExpExecArray | null;
    while ((match = re.exec(txt)) !== null) {
      fastSkillPumps.push({
        skill: sk,
        cost: parseInt(match[1], 10),
        bonus: parseInt(match[2], 10),
      });
    }
  }

  const hasGenericFight = /\bFight\./i.test(txt) && !card.encounter_code;
  const fightSkillMatch = txt.match(/Fight\.[^.]*uses\s*\[(willpower|intellect|combat|agility)\]/i);
  const fightBonusMatch = txt.match(/Fight\.[^.]*\+(\d+)\s*\[(combat|willpower|intellect|agility)\]/i);
  const fightDmgMatch = txt.match(/Fight\.[^.]*deals\s*\+(\d+)\s*damage/i);

  const hasGenericInvestigate = /\bInvestigate\./i.test(txt) && !card.encounter_code;
  const invSkillMatch = txt.match(/Investigate\.[^.]*uses\s*\[(willpower|intellect|combat|agility)\]/i);
  const invBonusMatch = txt.match(/Investigate\.[^.]*\+(\d+)\s*\[(intellect|willpower|combat|agility)\]/i);
  const shroudModMatch = txt.match(/Investigate\.[^.]*-(\d+)\s*shroud/i);

  const hasGenericEvade = /\bEvade\./i.test(txt) && !card.encounter_code;
  const evadeSkillMatch = txt.match(/Evade\.[^.]*uses\s*\[(willpower|intellect|combat|agility)\]/i);
  const evadeBonusMatch = txt.match(/Evade\.[^.]*\+(\d+)\s*\[(agility|willpower|intellect|combat)\]/i);

  const gainResMatch = txt.match(/(?:^|\.\s*|\:\s*)Gain\s+(\d+)\s+resource/i);
  const drawMatch = txt.match(/(?:^|\.\s*|\:\s*)Draw\s+(\d+)\s+card/i);
  const clueMatch = txt.match(/(?:^|\.\s*|\:\s*)Discover\s+(\d+)\s+clue/i);
  const healDmgMatch = txt.match(/Heal\s+(\d+)\s+damage/i);
  const healHorMatch = txt.match(/Heal\s+(\d+)\s+horror/i);

  const isWeakness = card.subtype_code === "weakness" || card.subtype_code === "basicweakness";
  const wDmg = isWeakness ? txt.match(/take\s+(\d+)\s+(?:direct\s+)?damage/i) : null;
  const wHor = isWeakness ? txt.match(/take\s+(\d+)\s+(?:direct\s+)?horror/i) : null;
  const wDisc = isWeakness ? txt.match(/discard\s+(\d+)\s+card/i) : null;

  return {
    uses,
    isFast,
    isPermanent,
    passiveSkillBoosts,
    fastSkillPumps,
    hasGenericFight,
    fightSkill: (fightSkillMatch?.[1]?.toLowerCase() as SkillType) || "combat",
    fightBonus: fightBonusMatch ? parseInt(fightBonusMatch[1], 10) : 0,
    fightDamageBonus: fightDmgMatch ? parseInt(fightDmgMatch[1], 10) : 0,
    hasGenericInvestigate,
    investigateSkill: (invSkillMatch?.[1]?.toLowerCase() as SkillType) || "intellect",
    investigateBonus: invBonusMatch ? parseInt(invBonusMatch[1], 10) : 0,
    shroudMod: shroudModMatch ? -parseInt(shroudModMatch[1], 10) : 0,
    hasGenericEvade,
    evadeSkill: (evadeSkillMatch?.[1]?.toLowerCase() as SkillType) || "agility",
    evadeBonus: evadeBonusMatch ? parseInt(evadeBonusMatch[1], 10) : 0,
    gainResources: gainResMatch ? parseInt(gainResMatch[1], 10) : undefined,
    drawCards: drawMatch ? parseInt(drawMatch[1], 10) : undefined,
    discoverClues: clueMatch ? parseInt(clueMatch[1], 10) : undefined,
    healDamage: healDmgMatch ? parseInt(healDmgMatch[1], 10) : undefined,
    healHorror: healHorMatch ? parseInt(healHorMatch[1], 10) : undefined,
    weaknessDamage: wDmg ? parseInt(wDmg[1], 10) : undefined,
    weaknessHorror: wHor ? parseInt(wHor[1], 10) : undefined,
    weaknessDiscardHand: wDisc ? parseInt(wDisc[1], 10) : undefined,
    weaknessAddThreat: isWeakness && /threat area/i.test(txt),
    weaknessLoseResources: isWeakness && /discard all your resources/i.test(txt),
  };
}

export function getCardSupportTier(card: ArkhamCard): "scripted" | "autoParsed" | "manualAssist" {
  const code = card.canonicalCode || card.code;
  if (card.type_code === "investigator") {
    if (SCRIPTED_INVESTIGATOR_CODES.has(code)) return "scripted";
    return "autoParsed";
  }
  if (SCRIPTED_PLAYER_CARD_CODES.has(code)) return "scripted";
  if (card.type_code === "skill") return "autoParsed"; // Skill icons + basic commit always work
  const f = parseCardFeatures(card);
  if (
    f.uses ||
    f.isFast ||
    f.isPermanent ||
    Object.keys(f.passiveSkillBoosts).length > 0 ||
    f.fastSkillPumps.length > 0 ||
    f.hasGenericFight ||
    f.hasGenericInvestigate ||
    f.hasGenericEvade ||
    f.gainResources ||
    f.drawCards ||
    f.discoverClues ||
    f.healDamage ||
    f.healHorror ||
    (card.health && card.health > 0) ||
    (card.sanity && card.sanity > 0) ||
    f.weaknessDamage ||
    f.weaknessHorror ||
    f.weaknessAddThreat
  ) {
    return "autoParsed";
  }
  return "manualAssist";
}
