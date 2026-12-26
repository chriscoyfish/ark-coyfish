import {
  CardInstance,
  EnemyInstance,
  GameState,
  InvestigatorState,
  LocationInstance,
  LocationSymbol,
  SkillTestState,
  SkillType,
} from "./types";
import { ALL_SCENARIO_LOCATIONS } from "@/data/cardRegistry";
import { parseCardFeatures, parseUses } from "./genericCardParser";

export function getInvestigator(state: GameState, id: string): InvestigatorState {
  const inv = state.investigators.find((i) => i.id === id);
  if (!inv) throw new Error(`Investigator not found: ${id}`);
  return inv;
}

export function getActiveInvestigators(state: GameState): InvestigatorState[] {
  return state.investigators.filter((i) => !i.eliminated);
}

export function getLocation(state: GameState, id: string): LocationInstance | undefined {
  return state.locations.find((l) => l.id === id);
}

export function getEnemy(state: GameState, uid: string): EnemyInstance | undefined {
  return state.enemies.find((e) => e.uid === uid);
}

export function getPlayerOrder(state: GameState): string[] {
  const active = getActiveInvestigators(state);
  if (active.length === 0) return [];
  const leadIdx = active.findIndex((i) => i.id === state.leadInvestigatorId);
  if (leadIdx <= 0) return active.map((i) => i.id);
  return [...active.slice(leadIdx), ...active.slice(0, leadIdx)].map((i) => i.id);
}

export function getLocationSymbol(state: GameState, loc: LocationInstance): LocationSymbol {
  const topo = ALL_SCENARIO_LOCATIONS[state.scenario.id]?.[loc.id];
  if (!topo) return "none";
  if (!loc.revealed && topo.unrevealedSymbol !== undefined) return topo.unrevealedSymbol;
  return topo.symbol;
}

/**
 * Strictly directed (one-way aware) outgoing connections from `loc` to other locations in play.
 * A connection from A -> B does NOT imply B -> A unless B also connects to A via its own printed
 * symbols, revealed connection text, or explicit dynamicConnections.
 */
export function getLocationConnections(state: GameState, loc: LocationInstance): string[] {
  // Essex County Express: linear left/right train car adjacency by gridCol
  if (state.scenario.id === "essex_county_express") {
    const sorted = [...state.locations].sort((a, b) => a.gridCol - b.gridCol);
    const idx = sorted.findIndex((l) => l.id === loc.id);
    const adj: string[] = [];
    if (idx > 0) adj.push(sorted[idx - 1].id);
    if (idx >= 0 && idx + 1 < sorted.length) adj.push(sorted[idx + 1].id);
    return adj;
  }

  const topo = ALL_SCENARIO_LOCATIONS[state.scenario.id]?.[loc.id];
  const result: string[] = [];
  for (const dynId of loc.dynamicConnections ?? []) {
    if (dynId !== loc.id && state.locations.some((l) => l.id === dynId)) {
      result.push(dynId);
    }
  }
  const symbols = topo
    ? !loc.revealed && topo.unrevealedConnections !== undefined
      ? topo.unrevealedConnections
      : topo.connections
    : [];

  for (const other of state.locations) {
    if (other.id === loc.id) continue;
    const otherSym = getLocationSymbol(state, other);
    const bySymbol = otherSym !== "none" && symbols.includes(otherSym);
    // Card-text outgoing connections (e.g. Base of the Hill -> Diverging Path, Museum Halls -> Exhibit Hall)
    // appear on the revealed face of `loc`.
    const byId = Boolean(loc.revealed && topo?.connectedIds?.includes(other.id));
    const byTrait = Boolean(
      loc.revealed &&
        topo?.connectedToTrait &&
        (other.card.traits || "").toLowerCase().includes(topo.connectedToTrait.toLowerCase())
    );
    if (bySymbol || byId || byTrait) {
      result.push(other.id);
    }
  }
  return Array.from(new Set(result));
}

export function canMoveInto(state: GameState, targetLoc: LocationInstance, isEnemy = false, enemy?: EnemyInstance, inv?: InvestigatorState): boolean {
  const topo = ALL_SCENARIO_LOCATIONS[state.scenario.id]?.[targetLoc.id];
  if (!isEnemy && targetLoc.locked) {
    return false;
  }
  if (!targetLoc.revealed && topo?.cannotEnterUnrevealed) {
    return false;
  }
  if (!isEnemy && inv) {
    if (inv.cannotMoveThisRound) return false;
    // Grappling Horror (02182): engaged investigator cannot move
    if (state.enemies.some((e) => e.card.canonicalCode === "02182" && !e.mindWipedThisPhase && e.engagedWith === inv.id)) {
      return false;
    }
    // Essex County Express: cannot enter a car unless all clues on location to its left are discovered
    if (state.scenario.id === "essex_county_express") {
      const fromLoc = getLocation(state, inv.locationId);
      if (fromLoc && targetLoc.gridCol > fromLoc.gridCol && fromLoc.clues > 0) {
        return false;
      }
    }
    // Blood on the Altar: Hidden Chamber requires Key to the Chamber attached
    if (targetLoc.id === "02214" && !targetLoc.attachments.some((a) => a.card.canonicalCode === "02215")) {
      return false;
    }
    // Bishop's Brook (02203): cannot enter if another investigator is already there
    if (
      targetLoc.id === "02203" &&
      targetLoc.revealed &&
      state.investigators.some((o) => !o.eliminated && o.id !== inv.id && o.locationId === targetLoc.id)
    ) {
      return false;
    }
    // Lost in Time and Space: Edge of the Universe requires 2 clues
    if (targetLoc.id === "02321" && inv.clues < 2) {
      return false;
    }
    // Where Doom Awaits: Sentinel Peak unrevealed requires group 2*inv clues
    if (targetLoc.id === "02284" && !targetLoc.revealed) {
      const groupClues = getActiveInvestigators(state).reduce((s, i) => s + i.clues, 0);
      if (groupClues < 2 * state.investigators.length) return false;
    }
  }
  if (isEnemy && enemy) {
    const isElite = hasTrait(enemy.card.traits, "Elite");
    const hasBarricade = targetLoc.attachments.some((a) => a.card.canonicalCode === "01038");
    if (hasBarricade && !isElite) {
      return false;
    }
  }
  return true;
}

export function getMoveTargets(state: GameState, fromLocId: string, inv?: InvestigatorState): LocationInstance[] {
  const from = getLocation(state, fromLocId);
  if (!from) return [];
  const ids = getLocationConnections(state, from);
  return ids
    .map((id) => getLocation(state, id))
    .filter((l): l is LocationInstance => Boolean(l) && canMoveInto(state, l!, false, undefined, inv));
}

export function shortestPathDistance(
  state: GameState,
  fromId: string,
  toId: string,
  forEnemy?: EnemyInstance
): { distance: number; nextStep: string | null } {
  if (fromId === toId) return { distance: 0, nextStep: null };
  const visited = new Set<string>([fromId]);
  const queue: Array<{ id: string; dist: number; firstStep: string }> = [];
  const startLoc = getLocation(state, fromId);
  if (!startLoc) return { distance: Infinity, nextStep: null };

  for (const nId of getLocationConnections(state, startLoc)) {
    const nLoc = getLocation(state, nId);
    if (!nLoc) continue;
    if (forEnemy && !canMoveInto(state, nLoc, true, forEnemy)) continue;
    if (!forEnemy && !canMoveInto(state, nLoc)) continue;
    if (nId === toId) return { distance: 1, nextStep: nId };
    visited.add(nId);
    queue.push({ id: nId, dist: 1, firstStep: nId });
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curLoc = getLocation(state, cur.id);
    if (!curLoc) continue;
    for (const nId of getLocationConnections(state, curLoc)) {
      if (visited.has(nId)) continue;
      const nLoc = getLocation(state, nId);
      if (!nLoc) continue;
      if (forEnemy && !canMoveInto(state, nLoc, true, forEnemy)) continue;
      if (!forEnemy && !canMoveInto(state, nLoc)) continue;
      if (nId === toId) return { distance: cur.dist + 1, nextStep: cur.firstStep };
      visited.add(nId);
      queue.push({ id: nId, dist: cur.dist + 1, firstStep: cur.firstStep });
    }
  }
  return { distance: Infinity, nextStep: null };
}

export function hasTrait(traits: string | undefined | null, trait: string): boolean {
  if (!traits) return false;
  const re = new RegExp(`\\b${trait}\\b`, "i");
  return re.test(traits);
}

export function hasKeyword(enemy: EnemyInstance, keyword: string): boolean {
  if (enemy.mindWipedThisPhase) return false;
  const txt = (enemy.card.text || "").replace(/<[^>]+>/g, " ");
  const re = new RegExp(`\\b${keyword}\\b`, "i");
  return re.test(txt);
}

export function isMassive(enemy: EnemyInstance): boolean {
  if (hasKeyword(enemy, "Massive")) return true;
  // Shadow-spawned (02142) with 3+ resources grants Massive to Hunting Horror
  if (enemy.card.canonicalCode === "02141") {
    const ss = enemy.attachments?.find((a) => a.card.canonicalCode === "02142");
    if (ss && ss.resources >= 3) return true;
  }
  return false;
}

export function isHunter(enemy: EnemyInstance): boolean {
  return hasKeyword(enemy, "Hunter");
}

export function isRetaliate(enemy: EnemyInstance): boolean {
  return hasKeyword(enemy, "Retaliate");
}

export function isAloof(enemy: EnemyInstance, state?: GameState): boolean {
  if (hasKeyword(enemy, "Aloof")) return true;
  // House Always Wins Agenda 1: Criminal enemies gain Aloof unless cheated
  if (
    state &&
    state.scenario.id === "the_house_always_wins" &&
    state.scenario.agendaIndex === 0 &&
    !state.scenario.cheated &&
    hasTrait(enemy.card.traits, "Criminal")
  ) {
    return true;
  }
  return false;
}

export function isElite(enemy: EnemyInstance): boolean {
  return hasTrait(enemy.card.traits, "Elite");
}

export function getEnemyMaxHealth(state: GameState, enemy: EnemyInstance): number {
  const numInv = state.investigators.length; // Per investigator includes eliminated investigators per Rules Reference
  let hp = enemy.card.health ?? 1;
  if (enemy.card.health_per_investigator) {
    hp *= numInv;
  }
  const code = enemy.card.canonicalCode || enemy.card.code;
  if (code === "01121b") hp += 2 * numInv; // The Masked Hunter
  if (code === "01157") hp += 4 * numInv; // Umôrdhoth
  if (code === "02255") hp = 1 + numInv; // Brood of Yog-Sothoth
  if (code === "02323") hp = 4 + 6 * numInv; // Yog-Sothoth
  // Shadow-spawned (02142) resources grant +1 health
  if (code === "02141") {
    const ss = enemy.attachments?.find((a) => a.card.canonicalCode === "02142");
    if (ss) hp += ss.resources;
  }
  // Towering Beasts (02256): +1 health per attachment
  if (enemy.attachments) {
    hp += enemy.attachments.filter((a) => a.card.canonicalCode === "02256").length;
  }
  return hp;
}

export function getEnemyFight(state: GameState, enemy: EnemyInstance): number {
  let val = enemy.card.enemy_fight ?? 0;
  // Agenda 2a "The Ritual Begins" (01144): Each enemy gets +1 fight and +1 evade
  if (state.scenario.id === "tentacles" && state.scenario.agendaDeck[state.scenario.agendaIndex]?.canonicalCode === "01144") {
    val += 1;
  }
  // Undimensioned Agenda 3 (02239): Abominations +1 fight & +1 evade
  if (
    state.scenario.id === "undimensioned_and_unseen" &&
    state.scenario.agendaDeck[state.scenario.agendaIndex]?.canonicalCode === "02239" &&
    hasTrait(enemy.card.traits, "Abomination")
  ) {
    val += 1;
  }
  // Screeching Byakhee (01175): +1 fight & +1 evade while engaged with investigator w/ remaining sanity <= 4
  if (enemy.card.canonicalCode === "01175" && !enemy.mindWipedThisPhase && enemy.engagedWith) {
    const inv = state.investigators.find((i) => i.id === enemy.engagedWith);
    if (inv && getRemainingSanity(inv) <= 4) val += 1;
  }
  // Shadow-spawned / Towering Beasts bonuses
  if (enemy.card.canonicalCode === "02141") {
    const ss = enemy.attachments?.find((a) => a.card.canonicalCode === "02142");
    if (ss) val += ss.resources;
  }
  if (enemy.attachments) {
    val += enemy.attachments.filter((a) => a.card.canonicalCode === "02256").length;
  }
  return Math.max(0, val);
}

export function getEnemyEvade(state: GameState, enemy: EnemyInstance): number {
  let val = enemy.card.enemy_evade ?? 0;
  if (state.scenario.id === "tentacles" && state.scenario.agendaDeck[state.scenario.agendaIndex]?.canonicalCode === "01144") {
    val += 1;
  }
  if (
    state.scenario.id === "undimensioned_and_unseen" &&
    state.scenario.agendaDeck[state.scenario.agendaIndex]?.canonicalCode === "02239" &&
    hasTrait(enemy.card.traits, "Abomination")
  ) {
    val += 1;
  }
  if (enemy.locationId === "02204") val += 1; // Burned Ruins
  if (enemy.locationId === "02244" || enemy.locationId === "02245") val -= 1; // Cold Spring Glen
  if (enemy.card.canonicalCode === "01175" && !enemy.mindWipedThisPhase && enemy.engagedWith) {
    const inv = state.investigators.find((i) => i.id === enemy.engagedWith);
    if (inv && getRemainingSanity(inv) <= 4) val += 1;
  }
  if (enemy.card.canonicalCode === "02141") {
    const ss = enemy.attachments?.find((a) => a.card.canonicalCode === "02142");
    if (ss) val += ss.resources;
  }
  return Math.max(0, val);
}

export function getLocationShroud(loc: LocationInstance): number {
  let shroud = loc.card.shroud ?? 0;
  shroud += loc.shroudModifier;
  // Obscuring Fog (01168): +2 shroud
  for (const att of loc.attachments) {
    if (att.card.canonicalCode === "01168") shroud += 2;
  }
  return Math.max(0, shroud);
}

export function getInvestigatorMaxHealth(inv: InvestigatorState): number {
  return inv.card.health ?? 6;
}

export function getInvestigatorMaxSanity(inv: InvestigatorState): number {
  let san = inv.card.sanity ?? 6;
  // Dreams of R'lyeh (01182): -1 willpower and -1 sanity
  const dreamsCount = inv.threatArea.filter((t) => t.card.canonicalCode === "01182").length;
  san -= dreamsCount;
  return Math.max(1, san);
}

export function getInvestigatorMaxHandSize(state: GameState, inv: InvestigatorState): number {
  let max = 8;
  // Laboratory Assistant (02020): Your maximum hand size is increased by 2.
  const labCount = inv.assets.filter((a) => a.card.canonicalCode === "02020").length;
  max += labCount * 2;
  // Dead of Night (02043): -3 maximum hand size while checking during upkeep.
  if (state.phase === "upkeep" && getCurrentAgenda(state)?.canonicalCode === "02043") {
    max -= 3;
  }
  return Math.max(0, max);
}

export function getRemainingHealth(inv: InvestigatorState): number {
  return Math.max(0, getInvestigatorMaxHealth(inv) - inv.damage);
}

export function getRemainingSanity(inv: InvestigatorState): number {
  return Math.max(0, getInvestigatorMaxSanity(inv) - inv.horror);
}

export function isInvestigatorTextBlank(state: GameState, inv: InvestigatorState): boolean {
  // Stubborn Detective (01103): while at your location, treat investigator text box as blank
  return state.enemies.some(
    (e) =>
      e.card.canonicalCode === "01103" &&
      !e.mindWipedThisPhase &&
      e.locationId === inv.locationId
  );
}

export function getEffectiveSkill(
  state: GameState,
  inv: InvestigatorState,
  skill: SkillType,
  opts?: { investigating?: boolean }
): number {
  let base =
    skill === "willpower"
      ? inv.card.skill_willpower
      : skill === "intellect"
        ? inv.card.skill_intellect
        : skill === "combat"
          ? inv.card.skill_combat
          : inv.card.skill_agility;

  // Investigator passive boosts from assets
  const alliesBlank = inv.threatArea.some((t) => t.card.canonicalCode === "02088"); // Unhallowed Country
  const loc = getLocation(state, inv.locationId);
  for (const a of inv.assets) {
    const code = a.card.canonicalCode || a.card.code;
    if (alliesBlank && hasTrait(a.card.traits, "Ally")) continue;
    switch (code) {
      case "01018": // Beat Cop Lv0
      case "01028": // Beat Cop Lv2
        if (skill === "combat") base += 1;
        break;
      case "01027": // Police Badge
        if (skill === "willpower") base += 1;
        break;
      case "01030": // Magnifying Glass Lv0
      case "01040": // Magnifying Glass Lv1
        if (skill === "intellect" && opts?.investigating) base += 1;
        break;
      case "01033": // Dr. Milan Christopher
        if (skill === "intellect") base += 1;
        break;
      case "01055": // Cat Burglar
        if (skill === "agility") base += 1;
        break;
      case "01059": // Holy Rosary
        if (skill === "willpower") base += 1;
        break;
      case "02027": // Hired Muscle
        if (skill === "combat") base += 1;
        break;
      case "02033": // Peter Sylvestre Lv0
        if (skill === "agility") base += 1;
        break;
      case "02035": // Peter Sylvestre Lv2
        if (skill === "agility" || skill === "willpower") base += 1;
        break;
      case "02080": // Dr. Francis Morgan
        if (skill === "combat") base += 1;
        break;
      case "02106": // Brother Xavier
        if (skill === "willpower") base += 1;
        break;
      case "02138": // Harold Walsted (+2 Intellect investigating Miskatonic location)
        if (skill === "intellect" && opts?.investigating && loc && hasTrait(loc.card.traits, "Miskatonic")) {
          base += 2;
        }
        break;
      case "02140": // The Necronomicon (Olaus Wormius)
        if (skill === "intellect") base += 1;
        break;
      case "02155": // Newspaper (+2 Intellect investigating if 0 clues)
        if (skill === "intellect" && opts?.investigating && inv.clues === 0) base += 2;
        break;
      case "02217": // Zebulon Whateley
        if (skill === "willpower") base += 1;
        break;
      case "02218": // Earl Sawyer
        if (skill === "agility") base += 1;
        break;
      case "02232": // Alyssa Graham
        if (skill === "intellect") base += 1;
        break;
      case "02234": // Dark Horse (+1 all skills when 0 resources)
        if (inv.resources === 0) base += 1;
        break;
      case "02310": // The Red-Gloved Man (base 6 for 2 chosen skills)
        if (inv.redGlovedSkills?.includes(skill) && base < 6) {
          base = 6;
        }
        break;
      default: {
        // Generic parser for unscripted expansion assets
        const feats = parseCardFeatures(a.card);
        if (feats.passiveSkillBoosts[skill]) {
          base += feats.passiveSkillBoosts[skill]!;
        }
      }
    }
  }

  // Sophie flipped (Mark Harrigan): -1 to all skills
  if (inv.sophieFlipped) base -= 1;

  // Location modifiers (Dunwich)
  if ((inv.locationId === "02250" || inv.locationId === "02251") && skill === "willpower") base -= 1; // Whateley Ruins
  if (inv.locationId === "02132" && skill === "agility") base += 2; // Athabaskan Exhibit

  // Whippoorwill (02090): -1 to all skills while at same location
  const whipCount = state.enemies.filter(
    (e) => e.card.canonicalCode === "02090" && !e.mindWipedThisPhase && e.locationId === inv.locationId
  ).length;
  if (whipCount > 0) base -= whipCount;

  // Lita Chantler (01117): Each investigator at your location gets +1 combat
  if (skill === "combat") {
    for (const other of state.investigators) {
      if (other.eliminated) continue;
      if (
        other.locationId === inv.locationId &&
        other.assets.some((a) => a.card.canonicalCode === "01117")
      ) {
        base += 1;
      }
    }
  }

  // Threat area penalties
  for (const t of inv.threatArea) {
    if (t.card.canonicalCode === "01098") {
      // Haunted: -1 to all skills
      base -= 1;
    }
    if (t.card.canonicalCode === "01182" && skill === "willpower") {
      // Dreams of R'lyeh: -1 willpower
      base -= 1;
    }
    if (t.card.canonicalCode === "02092") {
      // Cursed Luck: -1 to skill value during skill tests
      base -= 1;
    }
  }

  // Lasting effects (Encyclopedia, Higher Education, Streetwise, etc.)
  for (const eff of inv.lastingEffects) {
    if (eff.kind === "encyclopedia_boost" || eff.kind === "skill_bonus") {
      if (eff.skill === skill && eff.value) {
        base += eff.value;
      }
    }
  }

  return Math.max(0, base);
}

export function getSkillIconsForTest(card: ArkhamCardLike, skill: SkillType): number {
  let count = card.skill_wild || 0;
  if (skill === "willpower") count += card.skill_willpower || 0;
  if (skill === "intellect") count += card.skill_intellect || 0;
  if (skill === "combat") count += card.skill_combat || 0;
  if (skill === "agility") count += card.skill_agility || 0;
  return count;
}

interface ArkhamCardLike {
  skill_willpower: number;
  skill_intellect: number;
  skill_combat: number;
  skill_agility: number;
  skill_wild: number;
}

export function getTotalDoomInPlay(state: GameState): number {
  let total = state.scenario.agendaDoom;
  for (const e of state.enemies) total += e.doom;
  for (const inv of state.investigators) {
    for (const a of inv.assets) total += a.doom;
    for (const t of inv.threatArea) total += t.doom;
  }
  for (const loc of state.locations) total += loc.doom;
  return total;
}

export function getCurrentAgenda(state: GameState) {
  return state.scenario.agendaDeck[state.scenario.agendaIndex] || null;
}

export function getCurrentAct(state: GameState) {
  return state.scenario.actDeck[state.scenario.actIndex] || null;
}

export function getAgendaDoomThreshold(state: GameState): number {
  const ag = getCurrentAgenda(state);
  return ag?.doom ?? 99;
}

export function getActClueThreshold(state: GameState): number | null {
  const act = getCurrentAct(state);
  if (!act || act.clues === null || act.clues === undefined) return null;
  return act.clues_fixed ? act.clues : act.clues * state.investigators.length;
}

export function getSlotLimits(inv: InvestigatorState) {
  const hasToteBag = inv.assets.some((a) => a.card.canonicalCode === "01008");
  const hasBookOfShadows = inv.assets.some((a) => a.card.canonicalCode === "01070");
  const hasCharisma = inv.assets.some((a) => a.card.canonicalCode === "02158");
  const hasRelicHunter = inv.assets.some((a) => a.card.canonicalCode === "02157");
  const hasBandolier = inv.assets.some((a) => a.card.canonicalCode === "02147");
  return {
    Hand: 2,
    WeaponHand: hasBandolier ? 1 : 0,
    TomeHand: hasToteBag ? 2 : 0,
    Arcane: 2 + (hasBookOfShadows ? 1 : 0),
    Ally: 1 + (hasCharisma ? 1 : 0),
    Body: 1,
    Accessory: 1 + (hasRelicHunter ? 1 : 0),
    Tarot: 1,
  };
}

function slotParts(slotStr: string | null | undefined): string[] {
  if (!slotStr) return [];
  return slotStr
    .split(".")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function getSlotUsage(inv: InvestigatorState) {
  let hand = 0;
  let weaponHand = 0;
  let tomeHand = 0;
  let arcane = 0;
  let ally = 0;
  let body = 0;
  let accessory = 0;
  let tarot = 0;
  const limits = getSlotLimits(inv);

  for (const a of inv.assets) {
    const parts = slotParts(a.card.slot);
    const isTome = hasTrait(a.card.traits, "Tome");
    const isWeapon = hasTrait(a.card.traits, "Weapon");
    for (const part of parts) {
      if (part === "Hand x2") {
        hand += 2;
      } else if (part === "Hand") {
        if (isTome && tomeHand < limits.TomeHand) {
          tomeHand += 1;
        } else if (isWeapon && weaponHand < limits.WeaponHand) {
          weaponHand += 1;
        } else {
          hand += 1;
        }
      } else if (part === "Arcane x2") {
        arcane += 2;
      } else if (part === "Arcane") {
        arcane += 1;
      } else if (part === "Ally") {
        ally += 1;
      } else if (part === "Body") {
        body += 1;
      } else if (part === "Accessory") {
        accessory += 1;
      } else if (part === "Tarot") {
        tarot += 1;
      }
    }
  }
  return { Hand: hand, WeaponHand: weaponHand, TomeHand: tomeHand, Arcane: arcane, Ally: ally, Body: body, Accessory: accessory, Tarot: tarot };
}

export function getSlotConflicts(inv: InvestigatorState, card: CardInstance["card"]): { slotKey: string; candidates: CardInstance[]; excess: number } | null {
  const parts = slotParts(card.slot);
  if (parts.length === 0) return null;
  const limits = getSlotLimits(inv);
  const usage = getSlotUsage(inv);
  const isTome = hasTrait(card.traits, "Tome");
  const isWeapon = hasTrait(card.traits, "Weapon");

  for (const slot of parts) {
    if (slot === "Hand") {
      if (isTome && usage.TomeHand < limits.TomeHand) continue;
      if (isWeapon && usage.WeaponHand < limits.WeaponHand) continue;
      if (usage.Hand + 1 <= limits.Hand) continue;
      const cands = inv.assets.filter((a) => {
        const ps = slotParts(a.card.slot);
        return ps.includes("Hand") || ps.includes("Hand x2");
      });
      return { slotKey: "Hand", candidates: cands, excess: 1 };
    }
    if (slot === "Hand x2") {
      const needed = usage.Hand + 2 - limits.Hand;
      if (needed <= 0) continue;
      const cands = inv.assets.filter((a) => {
        const ps = slotParts(a.card.slot);
        return ps.includes("Hand") || ps.includes("Hand x2");
      });
      return { slotKey: "Hand", candidates: cands, excess: needed };
    }
    if (slot === "Arcane") {
      if (usage.Arcane + 1 <= limits.Arcane) continue;
      return {
        slotKey: "Arcane",
        candidates: inv.assets.filter((a) => {
          const ps = slotParts(a.card.slot);
          return ps.includes("Arcane") || ps.includes("Arcane x2");
        }),
        excess: 1,
      };
    }
    if (slot === "Ally") {
      if (usage.Ally + 1 <= limits.Ally) continue;
      return { slotKey: "Ally", candidates: inv.assets.filter((a) => slotParts(a.card.slot).includes("Ally")), excess: 1 };
    }
    if (slot === "Body") {
      if (usage.Body + 1 <= limits.Body) continue;
      return { slotKey: "Body", candidates: inv.assets.filter((a) => slotParts(a.card.slot).includes("Body")), excess: 1 };
    }
    if (slot === "Accessory") {
      if (usage.Accessory + 1 <= limits.Accessory) continue;
      return { slotKey: "Accessory", candidates: inv.assets.filter((a) => slotParts(a.card.slot).includes("Accessory")), excess: 1 };
    }
    if (slot === "Tarot") {
      if (usage.Tarot + 1 <= limits.Tarot) continue;
      return { slotKey: "Tarot", candidates: inv.assets.filter((a) => slotParts(a.card.slot).includes("Tarot")), excess: 1 };
    }
  }
  return null;
}

export function isUniqueInPlay(state: GameState, card: CardInstance["card"]): boolean {
  if (!card.is_unique) return false;
  for (const inv of state.investigators) {
    if (inv.eliminated) continue;
    if (inv.assets.some((a) => a.card.name === card.name && a.card.is_unique)) return true;
  }
  return false;
}

export function getEngagedReadyEnemies(state: GameState, invId: string): EnemyInstance[] {
  const inv = getInvestigator(state, invId);
  return state.enemies.filter((e) => {
    if (e.exhausted) return false;
    if (isMassive(e)) return e.locationId === inv.locationId;
    return e.engagedWith === invId;
  });
}

export function getEngagedEnemies(state: GameState, invId: string): EnemyInstance[] {
  const inv = getInvestigator(state, invId);
  return state.enemies.filter((e) => {
    if (isMassive(e)) return e.locationId === inv.locationId;
    return e.engagedWith === invId;
  });
}

export function getEnemiesAtLocation(state: GameState, locId: string): EnemyInstance[] {
  return state.enemies.filter((e) => e.locationId === locId);
}

export function isCardPlayableFast(card: CardInstance["card"]): boolean {
  const code = card.canonicalCode || card.code;
  if ([
    "01010", "01022", "01023", "01030", "01036", "01037", "01040", "01043", "01044",
    "01050", "01056", "01065", "01068", "01079", "01080", "01083", "01084", "01085",
    "02017", "02019", "02022", "02025", "02113", "02152", "02153", "02225", "02228",
    "02261", "02266", "02307", "02310", "03022", "03106", "04197",
  ].includes(code)) {
    return true;
  }
  return parseCardFeatures(card).isFast;
}

export function isCardReactiveOnlyFast(card: CardInstance["card"]): boolean {
  const code = card.canonicalCode || card.code;
  return [
    "01022", // Evidence!
    "01023", // Dodge
    "01056", // Sure Gamble
    "01065", // Ward of Protection
    "01079", // Look what I found!
    "01080", // Lucky! Lv0
    "01083", // Close Call
    "01084", // Lucky! Lv2
    "02025", // Think on Your Feet
    "02113", // Oops!
    "02153", // Hypnotic Gaze
    "02225", // "If it bleeds..."
    "02261", // "I've had worse..."
    "02307", // Ward of Protection Lv5
    "03022", // "Let me handle this!"
    "03106", // Heroic Rescue
    "04197", // Live and Learn
  ].includes(code);
}

export function getPlayCost(state: GameState, inv: InvestigatorState, card: CardInstance["card"]): number {
  let cost = card.cost ?? 0;
  // Easttown (01132): reduce the cost of each Ally asset you play by 2
  if (inv.locationId === "01132" && card.type_code === "asset" && hasTrait(card.traits, "Ally")) {
    cost = Math.max(0, cost - 2);
  }
  return cost;
}

export function canPlayCardNow(state: GameState, inv: InvestigatorState, card: CardInstance["card"]): boolean {
  if (inv.eliminated) return false;
  if (card.type_code === "skill" || card.type_code === "treachery" || card.type_code === "enemy") return false;
  if (card.cost === null || card.cost === undefined) return false;
  if (inv.threatArea.some((t) => t.card.canonicalCode === "01165")) return false; // Dissonant Voices
  if (isUniqueInPlay(state, card)) return false;
  if (inv.resources < getPlayCost(state, inv, card)) return false;
  const code = card.canonicalCode || card.code;
  if (isCardReactiveOnlyFast(card)) return false;
  if (code === "01010") return inv.turnStarted && !inv.turnEnded && state.activeInvestigatorId === inv.id; // On the Lam
  if (code === "01036" || code === "01037" || code === "01043" || code === "01050" || code === "01085") {
    return state.phase === "investigation" && state.activeInvestigatorId === inv.id && !inv.turnEnded;
  }
  if (code === "01068") {
    // Mind Wipe: play after a phase begins (allow anytime there is a non-Elite enemy at location)
    return state.enemies.some((e) => e.locationId === inv.locationId && !isElite(e));
  }
  if (code === "01052") {
    // Sneak Attack: exhausted enemy at location
    return state.enemies.some((e) => e.locationId === inv.locationId && e.exhausted);
  }
  if (code === "01026") {
    // Extra Ammunition: Firearm at location
    return state.investigators.some(
      (other) =>
        !other.eliminated &&
        other.locationId === inv.locationId &&
        other.assets.some((a) => hasTrait(a.card.traits, "Firearm"))
    );
  }
  return true;
}

export function getInitialUses(card: CardInstance["card"]): { uses: number; usesType?: string } {
  const code = card.canonicalCode || card.code;
  switch (code) {
    case "01006": return { uses: 4, usesType: "ammo" };
    case "01016": return { uses: 4, usesType: "ammo" };
    case "01019": return { uses: 3, usesType: "supply" };
    case "01029": return { uses: 2, usesType: "ammo" };
    case "01047": return { uses: 3, usesType: "ammo" };
    case "01058": return { uses: 4, usesType: "secret" };
    case "01060": return { uses: 4, usesType: "charge" };
    case "01061": return { uses: 3, usesType: "charge" };
    case "01071": return { uses: 4, usesType: "charge" };
    case "01087": return { uses: 3, usesType: "supply" };
    case "02024": return { uses: 4, usesType: "supply" }; // Liquid Courage
    case "02028": return { uses: 3, usesType: "charge" }; // Rite of Seeking (0)
    case "02030": return { uses: 3, usesType: "charge" }; // Clarity of Mind
    case "02112": return { uses: 5, usesType: "charge" }; // Song of the Dead
    case "02116": return { uses: 3, usesType: "supply" }; // Smoking Pipe
    case "02117": return { uses: 3, usesType: "supply" }; // Painkillers
    case "02154": return { uses: 4, usesType: "charge" }; // Shrivelling (3)
    case "02226": return { uses: 3, usesType: "ammo" }; // Springfield M1903
    case "02233": return { uses: 3, usesType: "charge" }; // Rite of Seeking (4)
    case "02262": return { uses: 4, usesType: "supply" }; // Strange Solution (Restorative)
    case "02263": return { uses: 3, usesType: "supply" }; // Strange Solution (Acidic)
    case "02264": return { uses: 4, usesType: "supply" }; // Strange Solution (Freezing)
    case "02301": return { uses: 3, usesType: "ammo" }; // Lightning Gun
    case "02304": return { uses: 4, usesType: "ammo" }; // Chicago Typewriter
    case "02306": return { uses: 4, usesType: "charge" }; // Shrivelling (5)
    case "05118": return { uses: 3, usesType: "charge" }; // Enchanted Blade
    case "60106": return { uses: 4, usesType: "charge" }; // Flesh Ward
    default: {
      const parsed = parseUses(card.text || "");
      return parsed ? { uses: parsed.count, usesType: parsed.type } : { uses: 0 };
    }
  }
}

export function findPreyTarget(state: GameState, enemy: EnemyInstance, candidates: InvestigatorState[]): InvestigatorState | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  const code = enemy.card.canonicalCode || enemy.card.code;
  if (enemy.mindWipedThisPhase) {
    return candidates.find((c) => c.id === state.leadInvestigatorId) || candidates[0];
  }
  // Weakness enemies: Bearer only
  if (enemy.isWeakness && enemy.ownerId) {
    const owner = candidates.find((c) => c.id === enemy.ownerId);
    if (owner) return owner;
  }
  let scored: Array<{ inv: InvestigatorState; score: number }> = [];
  if (code === "01116") {
    // Ghoul Priest: Highest combat
    scored = candidates.map((inv) => ({ inv, score: -getEffectiveSkill(state, inv, "combat") }));
  } else if (code === "01121b") {
    // The Masked Hunter: Most clues
    scored = candidates.map((inv) => ({ inv, score: -inv.clues }));
  } else if (code === "01161") {
    // Ravenous Ghoul: Lowest remaining health
    scored = candidates.map((inv) => ({ inv, score: getRemainingHealth(inv) }));
  } else if (code === "01175") {
    // Screeching Byakhee: Lowest remaining sanity
    scored = candidates.map((inv) => ({ inv, score: getRemainingSanity(inv) }));
  } else if (code === "01177") {
    // Yithian Observer: Fewest cards in hand
    scored = candidates.map((inv) => ({ inv, score: inv.hand.length }));
  } else if (code === "01179") {
    // Relentless Dark Young: Lowest agility
    scored = candidates.map((inv) => ({ inv, score: getEffectiveSkill(state, inv, "agility") }));
  } else if (code === "01181") {
    // Young Deep One: Lowest combat
    scored = candidates.map((inv) => ({ inv, score: getEffectiveSkill(state, inv, "combat") }));
  } else {
    return candidates.find((c) => c.id === state.leadInvestigatorId) || candidates[0];
  }
  scored.sort((a, b) => a.score - b.score || (a.inv.id === state.leadInvestigatorId ? -1 : 1));
  return scored[0].inv;
}

export function getInvestigatorAtLocationWithFewestOrMost(
  state: GameState,
  enemy: EnemyInstance
): InvestigatorState | null {
  const active = getActiveInvestigators(state);
  if (active.length === 0) return null;
  if (enemy.isWeakness && enemy.ownerId) {
    const owner = active.find((i) => i.id === enemy.ownerId);
    if (owner) return owner;
  }
  // Hunter moves toward nearest investigator; break ties by Prey
  let bestDist = Infinity;
  let nearest: InvestigatorState[] = [];
  for (const inv of active) {
    const { distance } = shortestPathDistance(state, enemy.locationId, inv.locationId, enemy);
    if (distance < bestDist) {
      bestDist = distance;
      nearest = [inv];
    } else if (distance === bestDist) {
      nearest.push(inv);
    }
  }
  if (bestDist === Infinity || nearest.length === 0) return null;
  return findPreyTarget(state, enemy, nearest);
}

export function hasLegalFastOrReaction(state: GameState, invId: string): boolean {
  const inv = getInvestigator(state, invId);
  if (inv.eliminated) return false;
  // Skids ability during own turn
  if (
    inv.card.canonicalCode === "01003" &&
    !isInvestigatorTextBlank(state, inv) &&
    state.phase === "investigation" &&
    state.activeInvestigatorId === inv.id &&
    !inv.turnEnded &&
    !inv.skidsUsedThisTurn &&
    inv.resources >= 2
  ) {
    return true;
  }
  // Hospital Debts
  if (inv.threatArea.some((t) => t.card.canonicalCode === "01011") && inv.hospitalDebtsUsedThisRound < 2 && inv.resources >= 1) {
    return true;
  }
  // Fast playable events/assets in hand
  for (const c of inv.hand) {
    if (isCardPlayableFast(c.card) && !isCardReactiveOnlyFast(c.card) && canPlayCardNow(state, inv, c.card)) {
      return true;
    }
  }
  // Fast asset abilities (non-skill-test ones)
  for (const a of inv.assets) {
    const code = a.card.canonicalCode || a.card.code;
    if (code === "01018" || code === "01076") return true; // Beat Cop Lv0, Stray Cat
    if (code === "01028" && !a.exhausted) return true; // Beat Cop Lv2
    if (code === "01027" && state.phase === "investigation") return true; // Police Badge
    if (code === "01040") {
      const loc = getLocation(state, inv.locationId);
      if (loc && loc.clues === 0) return true;
    }
    if (code === "01058" && !a.exhausted && a.uses > 0) return true; // Forbidden Knowledge
    if (code === "01063" && !a.exhausted) return true; // Arcane Initiate
  }
  return false;
}

export interface SkillTestAssetOption {
  asset: CardInstance;
  actionKind: "use_asset" | "fast_pump";
  abilityIndex?: number;
  label: string;
  effectText: string;
  costText: string;
}

export function getUsableAssetsForSkillTest(
  state: GameState,
  inv: InvestigatorState,
  test: SkillTestState
): SkillTestAssetOption[] {
  if (test.stage !== "commit") return [];
  const options: SkillTestAssetOption[] = [];
  const ctx = test.context;
  const noInvestigateToolYet = !ctx.cardUid && !ctx.usesFlashlight && !ctx.burglary && ctx.sourceCardCode !== "02028";
  const noWeaponYet = !ctx.cardUid && !ctx.sourceCardCode;

  for (const asset of inv.assets) {
    const code = asset.card.canonicalCode || asset.card.code;

    if (ctx.kind === "investigate") {
      if (code === "01087" && asset.uses > 0 && !ctx.usesFlashlight) {
        options.push({
          asset,
          actionKind: "use_asset",
          label: asset.card.name,
          effectText: "−2 Shroud",
          costText: `1 supply (${asset.uses} left)`,
        });
      } else if (code === "02028" && asset.uses > 0 && noInvestigateToolYet) {
        options.push({
          asset,
          actionKind: "use_asset",
          label: asset.card.name,
          effectText: "Use Willpower",
          costText: `1 charge (${asset.uses} left)`,
        });
      } else if (code === "01045" && !asset.exhausted && noInvestigateToolYet) {
        options.push({
          asset,
          actionKind: "use_asset",
          label: asset.card.name,
          effectText: "Gain 3 res instead of clues",
          costText: "Exhaust",
        });
      }
    }

    if (ctx.kind === "fight" && noWeaponYet) {
      switch (code) {
        case "01006": {
          if (asset.uses > 0) {
            const loc = getLocation(state, inv.locationId);
            const bonus = loc && loc.clues > 0 ? 3 : 1;
            options.push({
              asset,
              actionKind: "use_asset",
              label: asset.card.name,
              effectText: `+${bonus} Combat, 2 Dmg`,
              costText: `1 ammo (${asset.uses} left)`,
            });
          }
          break;
        }
        case "01016": {
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: asset.card.name,
              effectText: "+1 Combat, 2 Dmg",
              costText: `1 ammo (${asset.uses} left)`,
            });
          }
          break;
        }
        case "01020": {
          const engaged = getEngagedEnemies(state, inv.id);
          const onlyThis = engaged.length === 1 && engaged[0].uid === ctx.enemyUid;
          options.push({
            asset,
            actionKind: "use_asset",
            label: asset.card.name,
            effectText: onlyThis ? "+1 Combat, 2 Dmg" : "+1 Combat, 1 Dmg",
            costText: "Free",
          });
          break;
        }
        case "01029": {
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: asset.card.name,
              effectText: "+3 Combat, 1–5 margin Dmg",
              costText: `1 ammo (${asset.uses} left)`,
            });
          }
          break;
        }
        case "01044": {
          options.push({
            asset,
            actionKind: "use_asset",
            label: asset.card.name,
            effectText: "+1 Dmg if succeed by 2+",
            costText: "Free",
          });
          break;
        }
        case "01047": {
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: asset.card.name,
              effectText: "+2 Combat (+1 Dmg by 2+)",
              costText: `1 ammo (${asset.uses} left)`,
            });
          }
          break;
        }
        case "01060": {
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: asset.card.name,
              effectText: "Use Willpower, 2 Dmg (symbol risk)",
              costText: `1 charge (${asset.uses} left)`,
            });
          }
          break;
        }
        case "01074": {
          options.push({
            asset,
            actionKind: "use_asset",
            label: asset.card.name,
            effectText: "+2 Combat, 2 Dmg (skull risk)",
            costText: "Free",
          });
          break;
        }
        case "01086": {
          options.push({
            asset,
            actionKind: "use_asset",
            abilityIndex: 0,
            label: asset.card.name,
            effectText: "+1 Combat, 1 Dmg",
            costText: "Free",
          });
          options.push({
            asset,
            actionKind: "use_asset",
            abilityIndex: 1,
            label: `${asset.card.name} (Throw)`,
            effectText: "+2 Combat, 2 Dmg",
            costText: "Discard",
          });
          break;
        }
        case "12002": {
          const target = ctx.enemyUid ? getEnemy(state, ctx.enemyUid) : undefined;
          const bonusDmg = target?.attackedInvIdsThisRound?.includes(inv.id);
          options.push({
            asset,
            actionKind: "use_asset",
            label: asset.card.name,
            effectText: bonusDmg ? "+2 Combat, 2 Dmg (retaliation!)" : "+2 Combat, 1 Dmg",
            costText: "Free",
          });
          break;
        }
        case "05118": {
          options.push({
            asset,
            actionKind: "use_asset",
            abilityIndex: 0,
            label: asset.card.name,
            effectText: "+1 Combat, 1 Dmg",
            costText: "Free",
          });
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              abilityIndex: 1,
              label: `${asset.card.name} (Empower)`,
              effectText: "+2 Combat, 2 Dmg",
              costText: `1 charge (${asset.uses} left)`,
            });
          }
          break;
        }
        case "02010": {
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: asset.card.name,
              effectText: "+2 Combat, 2 Dmg",
              costText: `1 ammo (${asset.uses} left)`,
            });
          }
          break;
        }
        case "02014": {
          if (!asset.exhausted) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: "Duke (Fight)",
              effectText: "Base Combat 4, 2 Dmg",
              costText: "Exhaust",
            });
          }
          break;
        }
        case "02032": {
          options.push({
            asset,
            actionKind: "use_asset",
            label: asset.card.name,
            effectText: inv.resources === 0 ? "2 Dmg (0 res!)" : "1 Dmg (can pump +2 Cbt)",
            costText: "Free",
          });
          break;
        }
        case "02152": {
          options.push({
            asset,
            actionKind: "use_asset",
            label: "Switchblade (2)",
            effectText: "+2 Combat (+1 Dmg by 2+)",
            costText: "Free",
          });
          break;
        }
        case "02154":
        case "02306": {
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: asset.card.name,
              effectText: `Willpower +${code === "02306" ? 3 : 2}, ${code === "02306" ? 3 : 2} Dmg`,
              costText: `1 charge (${asset.uses} left)`,
            });
          }
          break;
        }
        case "02254": {
          const target = ctx.enemyUid ? getEnemy(state, ctx.enemyUid) : undefined;
          if (target && hasTrait(target.card.traits, "Abomination")) {
            const c = target.clues ?? 0;
            options.push({
              asset,
              actionKind: "use_asset",
              label: "Esoteric Formula",
              effectText: `Willpower +${2 * c} vs Abomination`,
              costText: "Free",
            });
          }
          break;
        }
        case "02301": {
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: "Lightning Gun",
              effectText: "+5 Combat, 3 Dmg",
              costText: `1 ammo (${asset.uses} left)`,
            });
          }
          break;
        }
        case "02304": {
          if (asset.uses > 0) {
            options.push({
              asset,
              actionKind: "use_asset",
              label: "Chicago Typewriter",
              effectText: "3 Dmg (+2 Cbt per extra action)",
              costText: `1 ammo (${asset.uses} left)`,
            });
          }
          break;
        }
        default: {
          const f = parseCardFeatures(asset.card);
          if (f.hasGenericFight && (!f.uses || asset.uses > 0)) {
            const sk = f.fightSkill || "combat";
            const bonus = f.fightBonus ?? 0;
            const dmg = 1 + (f.fightDamageBonus ?? 0);
            options.push({
              asset,
              actionKind: "use_asset",
              label: asset.card.name,
              effectText: `${bonus ? `+${bonus} ` : ""}${sk[0].toUpperCase()}${sk.slice(1)}, ${dmg} Dmg`,
              costText: f.uses ? `1 ${asset.usesType || "use"} (${asset.uses} left)` : "Free",
            });
          }
        }
      }
    }

    // Fast skill-pump assets matching the current test skill
    if (code === "03009" && !inv.sophieFlipped) {
      options.push({
        asset,
        actionKind: "fast_pump",
        label: "Sophie",
        effectText: `+2 ${test.skill}`,
        costText: "1 direct dmg",
      });
    } else if (code === "02191" && (test.skill === "willpower" || test.skill === "combat")) {
      options.push({
        asset,
        actionKind: "fast_pump",
        label: "Blood Pact",
        effectText: `+3 ${test.skill}`,
        costText: "+1 doom",
      });
    } else if (inv.resources >= 1) {
      if (code === "02032" && ctx.kind === "fight" && ctx.sourceCardCode === "02032" && test.skill === "combat" && (ctx.fireAxePumps ?? 0) < 3) {
        options.push({
          asset,
          actionKind: "fast_pump",
          label: "Fire Axe",
          effectText: "+2 combat",
          costText: "1 res",
        });
      } else if (code === "02187" && (test.skill === "willpower" || test.skill === "intellect") && inv.hand.length >= 5) {
        options.push({
          asset,
          actionKind: "fast_pump",
          label: "Higher Education",
          effectText: `+2 ${test.skill}`,
          costText: "1 res",
        });
      } else if (code === "02189" && (test.skill === "intellect" || test.skill === "agility") && inv.resources >= 2) {
        options.push({
          asset,
          actionKind: "fast_pump",
          label: "Streetwise",
          effectText: `+3 ${test.skill}`,
          costText: "2 res",
        });
      } else if (code === "02185" && (test.skill === "intellect" || test.skill === "combat") && inv.resources >= 2) {
        options.push({
          asset,
          actionKind: "fast_pump",
          label: "Keen Eye",
          effectText: `+1 ${test.skill}`,
          costText: "2 res",
        });
      } else if (code === "02193" && (test.skill === "combat" || test.skill === "agility")) {
        options.push({
          asset,
          actionKind: "fast_pump",
          label: "Scrapper",
          effectText: `+1 ${test.skill}`,
          costText: "1 res",
        });
      } else if (
        (code === "01017" && (test.skill === "willpower" || test.skill === "combat")) ||
        (code === "01034" && (test.skill === "intellect" || test.skill === "agility")) ||
        (code === "01049" && (test.skill === "combat" || test.skill === "agility")) ||
        (code === "01062" && (test.skill === "willpower" || test.skill === "intellect")) ||
        (code === "01077" && (test.skill === "willpower" || test.skill === "agility")) ||
        parseCardFeatures(asset.card).fastSkillPumps.some((p) => p.skill === test.skill)
      ) {
        options.push({
          asset,
          actionKind: "fast_pump",
          label: asset.card.name,
          effectText: `+1 ${test.skill}`,
          costText: "1 res",
        });
      }
    }
  }

  return options;
}

export function getLocationDisplayCards(state: GameState, loc: LocationInstance): CardInstance[] {
  const cards = [...loc.attachments];
  if (
    loc.id === "01115" &&
    loc.revealed &&
    !cards.some((a) => a.card.canonicalCode === "01117") &&
    !state.investigators.some((i) => i.assets.some((a) => a.card.canonicalCode === "01117"))
  ) {
    const setAsideLita = state.scenario.setAsideCards.find((c) => c.card.canonicalCode === "01117");
    if (setAsideLita) cards.push(setAsideLita);
  }
  return cards;
}
