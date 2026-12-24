export type FactionCode =
  | "guardian"
  | "seeker"
  | "rogue"
  | "mystic"
  | "survivor"
  | "neutral"
  | "mythos";

export type SkillType = "willpower" | "intellect" | "combat" | "agility";

export type ChaosToken =
  | "+1"
  | "0"
  | "-1"
  | "-2"
  | "-3"
  | "-4"
  | "-5"
  | "-6"
  | "-8"
  | "skull"
  | "cultist"
  | "tablet"
  | "elder_thing"
  | "auto_fail"
  | "elder_sign";

export type Difficulty = "easy" | "standard" | "hard" | "expert";

export type CampaignId = "notz" | "dwl";

export type ScenarioId =
  | "torch"
  | "arkham"
  | "tentacles"
  | "extracurricular_activity"
  | "the_house_always_wins"
  | "the_miskatonic_museum"
  | "essex_county_express"
  | "blood_on_the_altar"
  | "undimensioned_and_unseen"
  | "where_doom_awaits"
  | "lost_in_time_and_space";

export type PhaseId =
  | "setup"
  | "mythos"
  | "investigation"
  | "enemy"
  | "upkeep"
  | "resolution";

export type SlotType =
  | "Hand"
  | "Hand x2"
  | "Arcane"
  | "Arcane x2"
  | "Ally"
  | "Body"
  | "Accessory"
  | "Tarot";

export type LocationSymbol =
  | "study"
  | "square"
  | "triangle"
  | "plus"
  | "diamond"
  | "circle"
  | "crescent"
  | "hourglass"
  | "tee"
  | "slash"
  | "woods_unrevealed";

export interface ArkhamCard {
  code: string;
  canonicalCode: string;
  name: string;
  subname?: string | null;
  faction_code: FactionCode;
  faction2_code?: FactionCode | null;
  type_code: string;
  type_name: string;
  subtype_code?: string | null;
  pack_code?: string;
  encounter_code?: string | null;
  quantity?: number;
  cost?: number | null;
  xp?: number;
  slot?: string | null;
  traits?: string;
  text?: string;
  flavor?: string;
  back_name?: string | null;
  back_text?: string;
  back_flavor?: string;
  health?: number | null;
  health_per_investigator?: boolean;
  sanity?: number | null;
  skill_willpower: number;
  skill_intellect: number;
  skill_combat: number;
  skill_agility: number;
  skill_wild: number;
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
  is_unique?: boolean;
  permanent?: boolean;
  double_sided?: boolean;
  deck_limit?: number | null;
  imagesrc?: string | null;
  backimagesrc?: string | null;
  linked_to_code?: string | null;
  restrictions?: Record<string, unknown> | null;
  deck_requirements?: Record<string, unknown> | null;
  deck_options?: Array<Record<string, unknown>> | null;
}

export interface DeckSlotEntry {
  card: ArkhamCard;
  quantity: number;
  supportTier: "scripted" | "autoParsed" | "manualAssist";
}

export interface LoadedDeck {
  id: string;
  sourceUrl: string;
  name: string;
  version?: string;
  dateUpdate?: string;
  investigator: ArkhamCard;
  investigatorTier: "scripted" | "autoParsed" | "manualAssist";
  entries: DeckSlotEntry[];
  totalDeckCards: number;
  cardsByCode: Record<string, ArkhamCard>;
  cardSupport: {
    scripted: number;
    autoParsed: number;
    manualAssist: number;
    total: number;
  };
  warnings: string[];
}

export interface CardInstance {
  uid: string;
  card: ArkhamCard;
  ownerId: string; // investigator id
  controllerId: string; // investigator id
  exhausted: boolean;
  damage: number;
  horror: number;
  doom: number;
  clues: number;
  resources: number;
  uses: number;
  usesType?: string; // ammo, charge, supply, secret
  attachedTo?: string; // locationId or investigatorId
  attachedByUids: string[];
  extraData?: Record<string, number | string | boolean>;
  inPlayRound?: number;
  usedThisTurn?: boolean;
  usedThisRound?: boolean;
  usedThisPhase?: boolean;
  tomeSlot?: boolean; // held in Daisy's Tote Bag bonus slot
}

export interface LocationInstance {
  id: string; // canonical card code (e.g., "01112")
  card: ArkhamCard;
  revealed: boolean;
  clues: number;
  doom: number;
  shroudModifier: number;
  gridRow: number;
  gridCol: number;
  attachments: CardInstance[]; // Obscuring Fog, Locked Door, Barricade, Sordid and Silent, Arcane Barrier, etc.
  usedThisGame: boolean;
  usedThisTurn: boolean;
  usedByInvIds: string[];
  underneathCard?: CardInstance; // Blood on the Altar underneath encounter cards
  dynamicConnections?: string[]; // Hidden Chamber, etc.
  locked?: boolean;
}

export interface EnemyInstance {
  uid: string;
  card: ArkhamCard;
  locationId: string;
  engagedWith: string | null; // null if unengaged or Massive
  damage: number;
  doom: number;
  clues?: number; // Brood of Yog-Sothoth
  exhausted: boolean;
  isWeakness: boolean;
  ownerId?: string;
  mindWipedThisPhase?: boolean;
  enteredPlayRound: number;
  attachments?: CardInstance[]; // Shadow-spawned, Altered Beast, Towering Beasts, Smite the Wicked, Bind Monster
  attackedInvIdsThisRound?: string[]; // Daniela's Wrench bonus
}

export interface TreacheryInPlay {
  uid: string;
  card: ArkhamCard;
  locationId?: string;
  investigatorId?: string;
  clues: number;
  resources: number;
  horror: number;
  damage: number;
  doom: number;
  ownerId?: string;
  usedThisRound: number;
}

export interface LastingEffect {
  id: string;
  kind:
    | "mind_over_matter"
    | "on_the_lam"
    | "will_to_survive"
    | "encyclopedia_boost"
    | "skill_bonus"
    | "frozen_used_action"
    | "cannot_play_cards"
    | "extra_action_taken";
  investigatorId: string;
  expires: "turn" | "phase" | "round" | "test";
  skill?: SkillType;
  value?: number;
  sourceName: string;
}

export interface InvestigatorState {
  id: string; // "inv1" | "inv2"
  name: string;
  deckId: string;
  deckName: string;
  deckSourceUrl: string;
  card: ArkhamCard;
  locationId: string;
  damage: number;
  horror: number;
  resources: number;
  clues: number;
  actionsRemaining: number;
  bonusTomeActions: number; // Daisy Walker
  hasActedThisRound: boolean;
  turnStarted: boolean;
  turnEnded: boolean;
  eliminated: boolean;
  eliminatedReason?: "resigned" | "defeated_damage" | "defeated_horror" | "killed";
  physicalTrauma: number;
  mentalTrauma: number;
  xp: number;
  deck: CardInstance[];
  hand: CardInstance[];
  discard: CardInstance[];
  assets: CardInstance[];
  threatArea: TreacheryInPlay[];
  removedFromGame: CardInstance[];
  setAsideWeaknesses: CardInstance[];
  lastingEffects: LastingEffect[];
  // Per-round / per-phase / per-turn flags
  rolandUsedThisRound: boolean;
  skidsUsedThisTurn: boolean;
  agnesUsedThisPhase: boolean;
  danielaUsedThisRound?: boolean;
  peteUsedThisRound?: boolean;
  markUsedThisPhase?: boolean;
  frozenInFearUsedThisRound: boolean;
  hospitalDebtsUsedThisRound: number;
  yourHouseUsedThisTurn: boolean;
  quietGladeUsedThisTurn: boolean;
  hadDrink?: boolean;
  cannotMoveThisRound?: boolean;
  sophieFlipped?: boolean;
  redGlovedSkills?: SkillType[];
  xpEarnedThisScenario: number;
  deckCardCodes: string[]; // persisted across campaign (including upgrades & earned story cards)
  exiledCardCodes?: string[];
  cardsByCode: Record<string, ArkhamCard>;
}

export interface SkillTestActionContext {
  kind:
    | "investigate"
    | "fight"
    | "evade"
    | "parley_lita"
    | "parley_story"
    | "locked_door"
    | "treachery"
    | "location_enter"
    | "location_leave"
    | "medical_texts"
    | "act_disrupt"
    | "agenda_willpower"
    | "museum_door"
    | "esoteric_formula"
    | "strange_solution"
    | "searching_izzie"
    | "arcane_barrier"
    | "wings_of_steam"
    | "expose_weakness"
    | "liquid_courage"
    | "brood_move"
    | "custom";
  locationId?: string;
  enemyUid?: string;
  treacheryUid?: string;
  cardUid?: string; // weapon / spell / asset used
  sourceCardCode?: string;
  sourceCard?: ArkhamCard;
  sourceName?: string;
  baseDamage?: number;
  damageBonus?: number;
  extraDamageOnMargin2?: boolean;
  marginDamage?: boolean; // Shotgun
  shrivellingRisk?: boolean;
  shrivellingHorror?: number; // 1 for Lv0/3, 2 for Lv5
  blindingLightRisk?: number; // 1 = Lv0, 2 = Lv2
  baseballBatRisk?: boolean;
  songOfTheDeadBonus?: boolean;
  usesAmmoOrCharge?: boolean;
  usesFlashlight?: boolean;
  burglary?: boolean;
  mindOverMatter?: boolean;
  useWillpower?: boolean;
  baseSkillOverride?: number;
  doubleOrNothing?: boolean;
  exileOnResolve?: boolean;
  enchantedEmpowered?: boolean;
  fireAxePumps?: number;
  chicagoExtraActions?: number;
  daringActive?: boolean;
  defianceSymbol?: ChaosToken;
  skillOverride?: SkillType;
  targetLocationId?: string; // Twisting Paths
  targetInvestigatorId?: string; // Medical Texts
  targetCardCode?: string; // treachery code
  onSuccess?: string;
  onFail?: string;
  failPerPointKind?: "damage" | "horror" | "clue_drop" | "umordhoth_wrath" | "mill_deck" | "lose_action";
  peril?: boolean;
  noChaosToken?: boolean; // Will to Survive / Cunning Distraction
}

export interface SkillTestState {
  id: string;
  investigatorId: string;
  skill: SkillType;
  alternateSkills?: SkillType[];
  difficulty: number;
  difficultyLabel: string;
  baseSkillValue: number;
  committedCards: Array<{
    uid: string;
    card: ArkhamCard;
    ownerId: string;
    fromHandIndex?: number;
  }>;
  fastPumpBonus: number;
  revealedTokens: ChaosToken[];
  ignoredTokens: ChaosToken[];
  tokenModifier: number;
  autoFail: boolean;
  autoSucceed: boolean;
  modifiedSkillValue: number;
  succeeded: boolean;
  margin: number; // modified - difficulty (or -difficulty on autoFail)
  stage:
    | "choose_skill"
    | "commit"
    | "token_reaction"
    | "fail_reaction"
    | "resolved";
  wendyUsed: boolean;
  luckyUsed: boolean;
  sureGambleUsed: boolean;
  grotesquePending?: ChaosToken[];
  pendingTokenEffects: Array<{
    token: ChaosToken;
    description: string;
    resolved: boolean;
  }>;
  extraTokenDraws: number;
  context: SkillTestActionContext;
  effectSummary?: string;
  // Continuation callback tag for chained sequences (e.g., mythos draw, move, end of turn)
  continuation?: Continuation;
}

export interface PendingDamageAssignment {
  investigatorId: string;
  damage: number;
  horror: number;
  directDamage: number;
  directHorror: number;
  sourceName: string;
  sourceCard?: ArkhamCard;
  sourceEnemyUid?: string;
  sourceEnemyName?: string;
  isEnemyAttack: boolean;
  continuation?: Continuation;
}

export interface PhaseTransitionEvent {
  id: number;
  round: number;
  phase: PhaseId;
  title: string;
  subtitle: string;
}

export interface MythosDrawRecord {
  round: number;
  investigatorId: string;
  investigatorName: string;
  card: ArkhamCard;
}

export type Continuation =
  | { type: "none" }
  | { type: "mythos_draw_next"; invOrder: string[]; index: number }
  | { type: "resolve_encounter_draw"; invId: string; cardInst: CardInstance; nextContinuation: Continuation }
  | { type: "mythos_after_draws" }
  | { type: "enemy_attacks_next"; queue: Array<{ enemyUid: string; invId: string }> }
  | { type: "enemy_phase_end" }
  | { type: "action_after_aoo"; action: GameAction; invId: string; aooQueue: Array<{ enemyUid: string; invId: string }> }
  | { type: "end_of_turn_next"; invId: string; step: number }
  | { type: "end_of_round_next"; step: number }
  | { type: "after_drawn_to_flame"; invId: string }
  | { type: "after_move"; invId: string; targetLocationId: string; provokeAoO: boolean }
  | { type: "after_skill_test_cleanup" }
  | { type: "agenda_advance_resolve"; scenarioId: ScenarioId; stage: number }
  | { type: "advance_agenda_check_act" }
  | { type: "mulligan_next"; invIndex: number }
  | { type: "check_act_objectives" }
  | { type: "umordhoth_wrath_loop"; invId: string; remaining: number }
  | { type: "agenda_2_devourer_loop"; invOrder: string[]; index: number }
  | { type: "finish_scenario"; resolutionId: string }
  | { type: "after_disc_of_itzamna"; enemyUid: string; invId: string }
  | { type: "after_enemy_spawn_check"; enemyUid: string; invId: string }
  | { type: "after_crypt_chill_or_discard"; invId: string }
  | { type: "after_parley_herman"; enemyUid: string; invId: string }
  | { type: "after_yithian_discard"; enemyUid: string; invId: string }
  | { type: "after_evidence_window"; invId: string }
  | { type: "after_upkeep_discard"; invOrder: string[]; index: number }
  | { type: "after_investigate_success"; invId: string; locationId: string; cluesDiscovered: number; margin: number; burglary?: boolean }
  | { type: "after_attack_success"; invId: string; enemyUid: string; damage: number; margin: number; cardCode?: string }
  | { type: "after_evade_success"; invId: string; enemyUid: string; extraDamage?: number; survivalInstinct?: boolean }
  | { type: "after_damage_taken"; invId: string; damageApplied: number; horrorApplied: number; enemyUid?: string; assetDamagedUids: string[]; guardDogUids: string[] };

export interface PromptOption {
  id: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export type PendingPrompt =
  | {
      type: "story";
      id: string;
      title: string;
      subtitle?: string;
      body: string[];
      buttonLabel: string;
      kind: "intro" | "agenda" | "act" | "setup" | "effect" | "mythos_draw";
      card?: ArkhamCard;
      continuation?: Continuation;
    }
  | {
      type: "mulligan";
      investigatorId: string;
      step?: "select" | "review";
      drawnUids?: string[];
      discardedNames?: string[];
      skippedWeaknesses?: string[];
      pastMidnightDiscarded?: string[];
    }
  | {
      type: "choose_investigator_order";
      reason: "investigation_turn" | "mythos";
    }
  | {
      type: "skill_test";
      test: SkillTestState;
    }
  | {
      type: "assign_damage_horror";
      assignment: PendingDamageAssignment;
    }
  | {
      type: "choose_option";
      id: string;
      investigatorId?: string;
      title: string;
      body: string;
      card?: ArkhamCard;
      options: PromptOption[];
      purpose: string;
      data?: Record<string, unknown>;
      continuation?: Continuation;
    }
  | {
      type: "choose_cards";
      id: string;
      investigatorId: string;
      title: string;
      body: string;
      cards: Array<{ uid: string; card: ArkhamCard; label?: string }>;
      minSelect: number;
      maxSelect: number;
      purpose:
        | "discard_hand"
        | "discard_asset"
        | "slot_replace"
        | "search_pick"
        | "upkeep_discard"
        | "herman_discard"
        | "wendy_discard"
        | "pete_ready_discard"
        | "clover_lounge_ally"
        | "train_car_discard"
        | "sac_ally_pick";
      data?: Record<string, unknown>;
      continuation?: Continuation;
    }
  | {
      type: "reorder_cards";
      id: string;
      investigatorId: string;
      title: string;
      body: string;
      target: "encounter" | "inv1" | "inv2";
      cards: CardInstance[];
      continuation?: Continuation;
    }
  | {
      type: "reaction_window";
      id: string;
      title: string;
      body: string;
      investigatorId: string;
      options: Array<{
        id: string;
        label: string;
        cardUid?: string;
        card?: ArkhamCard;
        description?: string;
        costText?: string;
      }>;
      purpose:
        | "ward_of_protection"
        | "dodge"
        | "aquinnah"
        | "disc_of_itzamna"
        | "evidence"
        | "scavenging"
        | "rabbits_foot"
        | "pickpocketing"
        | "close_call"
        | "roland_ability"
        | "agnes_ability"
        | "guard_dog"
        | "look_what_i_found"
        | "lita_damage"
        | "fast_window"
        | "daniela_counter"
        | "heroic_rescue"
        | "flesh_ward"
        | "zoey_cross"
        | "let_me_handle_this"
        | "think_on_your_feet"
        | "hypnotic_gaze"
        | "ive_had_worse"
        | "maleson_cancel"
        | "if_it_bleeds"
        | "oops"
        | "try_and_try_again"
        | "armitage_discard"
        | "jewel_of_aureolus"
        | "yog_sothoth_mill"
        | "motivational_speech_ally";
      data?: Record<string, unknown>;
      continuation?: Continuation;
    }
  | {
      type: "player_window";
      id: string;
      label: string;
      investigatorId: string;
      continuation: Continuation;
    }
  | {
      type: "resolution";
      resolutionId: string;
      title: string;
      body: string[];
      outcome: "win" | "survived" | "lose" | "continue";
      xpAwarded: number;
      victoryDisplay: Array<{ name: string; victory: number; code: string }>;
      campaignNotesAdded: string[];
      traumaNotes: string[];
      litaAvailable?: boolean;
      storyAssetOffers?: Array<{ code: string; name: string }>;
      interludeNotes?: string[];
      nextScenarioId?: ScenarioId;
    };

export interface CampaignLog {
  campaignNotes: string[];
  crossedOutNotes: string[];
  cultistsInterrogated: string[];
  cultistsEscaped: string[];
  survivedDunwich?: string[];
  sacrificedToYog?: string[];
  flags: {
    houseBurned?: boolean;
    houseStanding?: boolean;
    ghoulPriestAlive?: boolean;
    litaFindsOthers?: boolean;
    pastMidnight?: boolean;
    arkhamSuccumbed?: boolean;
    ritualBroken?: boolean;
    umordhothRepelled?: boolean;
    litaSacrificed?: boolean;
    litaOwnerInvId?: string;
    // Dunwich Legacy flags
    firstScenarioPlayed?: "extracurricular_activity" | "the_house_always_wins";
    riceRescued?: boolean;
    riceKidnapped?: boolean;
    studentsSaved?: boolean;
    studentsFailed?: boolean;
    morganRescued?: boolean;
    morganKidnapped?: boolean;
    cheatedAtCloverClub?: boolean;
    naomiHasBacks?: boolean;
    armitageSurvived?: boolean;
    armitageKidnapped?: boolean;
    necronomiconDestroyed?: boolean;
    necronomiconKept?: boolean;
    silasDefeated?: boolean;
    silasBanished?: boolean;
    identifiedSolution?: boolean;
    broodsEscaped?: number;
    broodRemainingWhenEnded?: number;
    survivedDunwich?: boolean;
    sacrificedToYog?: boolean;
    interlude1Done?: boolean;
    interlude2Done?: boolean;
    stoleLuggage?: boolean;
    yogDefeated?: boolean;
    closedRift?: boolean;
  };
}

export interface LogEntry {
  id: number;
  round: number;
  phase: PhaseId;
  category: "phase" | "action" | "test" | "chaos" | "combat" | "mythos" | "damage" | "story" | "assist" | "system";
  message: string;
  investigatorId?: string;
}

export interface ScenarioDeckState {
  id: ScenarioId;
  name: string;
  header: string;
  referenceCard: ArkhamCard;
  agendaDeck: ArkhamCard[];
  agendaIndex: number;
  agendaDoom: number;
  actDeck: ArkhamCard[];
  actIndex: number;
  actClues: number;
  encounterDeck: CardInstance[];
  encounterDiscard: CardInstance[];
  mythosDrawnCards: MythosDrawRecord[];
  cultistDeck: EnemyInstance[];
  setAsideCards: CardInstance[];
  setAsideLocations: LocationInstance[];
  setAsideEnemies: EnemyInstance[];
  chosenAgentsSet?: string;
  victoryDisplay: Array<{ code: string; name: string; victory: number; type_code: string; card: ArkhamCard }>;
  resolutionReached?: string;
  northsideUsedThisGame?: boolean;
  // Dunwich Legacy scenario-specific state
  exhibitDeck?: LocationInstance[];
  voidEnemies?: EnemyInstance[];
  potentialSacrifices?: CardInstance[];
  sacrificedCards?: CardInstance[];
  broodSetAside?: EnemyInstance[];
  divergingPathsSetAside?: LocationInstance[];
  alteredPathsSetAside?: LocationInstance[];
  agendaAttachments?: CardInstance[];
  actAttachments?: CardInstance[];
  cheated?: boolean;
  cheatedThisRound?: boolean;
  terrorFromBeyondCountThisPhase?: number;
  dynamicGridNextCol?: number;
}

export interface GameState {
  campaignId?: CampaignId;
  seed: number;
  rngState: number;
  mode: "campaign" | "standalone";
  difficulty: Difficulty;
  strictWindows: boolean;
  round: number;
  phase: PhaseId;
  actionsCompletedThisPhase?: number;
  activeInvestigatorId: string;
  leadInvestigatorId: string;
  investigators: [InvestigatorState, InvestigatorState];
  locations: LocationInstance[];
  enemies: EnemyInstance[];
  chaosBag: ChaosToken[];
  scenario: ScenarioDeckState;
  campaignLog: CampaignLog;
  completedScenarios: ScenarioId[];
  lastingEffects: LastingEffect[];
  pendingPrompt: PendingPrompt | null;
  promptQueue: PendingPrompt[];
  log: LogEntry[];
  phaseEvents: PhaseTransitionEvent[];
  nextPhaseEventId: number;
  nextUid: number;
  nextLogId: number;
  gameOver: boolean;
  campaignResult?: "win" | "survived" | "lose";
  // Snapshot tracking for single-step undo stack (UI handles serializing previous states)
}

export type GameAction =
  | { type: "DISMISS_STORY" }
  | { type: "SUBMIT_MULLIGAN"; investigatorId: string; discardUids: string[] }
  | { type: "CONFIRM_MULLIGAN_REVIEW"; investigatorId: string }
  | { type: "CHOOSE_ACTIVE_INVESTIGATOR"; investigatorId: string }
  | { type: "PASS_PLAYER_WINDOW" }
  | { type: "PASS_TURN"; investigatorId: string }
  | { type: "ACTION_INVESTIGATE"; investigatorId: string }
  | { type: "ACTION_MOVE"; investigatorId: string; targetLocationId: string }
  | { type: "ACTION_DRAW"; investigatorId: string }
  | { type: "ACTION_RESOURCE"; investigatorId: string }
  | { type: "ACTION_ENGAGE"; investigatorId: string; enemyUid: string }
  | { type: "ACTION_FIGHT"; investigatorId: string; enemyUid: string; weaponUid?: string; discardKnife?: boolean }
  | { type: "ACTION_EVADE"; investigatorId: string; enemyUid: string }
  | { type: "ACTION_PLAY_CARD"; investigatorId: string; cardUid: string; targetId?: string; fromDiscard?: boolean }
  | { type: "ACTION_ACTIVATE_ASSET"; investigatorId: string; assetUid: string; abilityIndex?: number; targetId?: string }
  | { type: "ACTION_ACTIVATE_LOCATION"; investigatorId: string; locationId: string; targetId?: string }
  | { type: "FAST_ACTIVATE_LOCATION"; investigatorId: string; locationId: string; targetId?: string }
  | { type: "ACTION_ACTIVATE_ACT"; investigatorId: string }
  | { type: "ACTION_ACTIVATE_THREAT"; investigatorId: string; treacheryUid: string; option?: string }
  | { type: "ACTION_PARLEY_ENEMY"; investigatorId: string; enemyUid: string }
  | { type: "ACTION_SACRIFICE_LITA"; investigatorId: string; enemyUid: string }
  | { type: "ACTION_RESIGN"; investigatorId: string }
  | { type: "ACTION_ADVANCE_ACT"; investigatorId?: string }
  | { type: "FAST_ACTIVATE_INVESTIGATOR"; investigatorId: string; assetUid?: string }
  | { type: "FAST_ACTIVATE_ASSET"; investigatorId: string; assetUid: string; abilityIndex?: number; skill?: SkillType; targetId?: string }
  | { type: "FAST_ACTIVATE_THREAT"; investigatorId: string; treacheryUid: string }
  | { type: "FAST_PLAY_EVENT"; investigatorId: string; cardUid: string; targetId?: string; fromDiscard?: boolean }
  // Skill Test Actions
  | { type: "ST_SELECT_SKILL"; skill: SkillType }
  | { type: "ST_TOGGLE_COMMIT"; investigatorId: string; cardUid: string }
  | { type: "ST_USE_ASSET"; investigatorId: string; assetUid: string; abilityIndex?: number }
  | { type: "ST_FAST_PUMP"; investigatorId: string; assetUid: string; skill: SkillType }
  | { type: "ST_REVEAL_TOKEN" }
  | { type: "ST_TOKEN_REACTION"; choice: "accept" | "wendy" | "sure_gamble" | "grotesque_pick" | "stroke_of_luck" | "rex_elder_fail" | "lucky_dice" | "cheat_act1" | "jim_trumpet" | "skull_pay_zero"; discardUid?: string; keepIndex?: number; targetToken?: ChaosToken }
  | { type: "ST_FAIL_REACTION"; choice: "accept" | "lucky" | "lucky2" | "look_what_i_found" | "oops"; cardUid?: string }
  | { type: "ST_CLOSE_RESULT" }
  // Damage & Prompts
  | {
      type: "SUBMIT_DAMAGE_ASSIGNMENT";
      invDamage: number;
      invHorror: number;
      assetAssignments: Array<{ uid: string; damage: number; horror: number }>;
    }
  | { type: "CHOOSE_OPTION"; optionId: string }
  | { type: "CHOOSE_CARDS"; selectedUids: string[] }
  | { type: "SUBMIT_REORDER"; orderedUids: string[] }
  | { type: "RESOLVE_REACTION"; optionId: string }
  | {
      type: "PROCEED_RESOLUTION";
      addLitaToInvId?: string;
      storyAssetAssignments?: Record<string, string>;
      upgrades?: Array<{ invId: string; addCode: string; removeCode?: string }>;
      exileReplacements?: Array<{ invId: string; addCode: string }>;
    }
  // Tier 3 Tabletop Assist
  | { type: "ASSIST_ADJUST_RESOURCE"; investigatorId: string; delta: number }
  | { type: "ASSIST_ADJUST_CLUE"; investigatorId: string; delta: number }
  | { type: "ASSIST_ADJUST_DAMAGE"; investigatorId: string; delta: number }
  | { type: "ASSIST_ADJUST_HORROR"; investigatorId: string; delta: number }
  | { type: "ASSIST_ADJUST_DOOM"; delta: number }
  | { type: "ASSIST_ADJUST_USES"; investigatorId: string; assetUid: string; delta: number }
  | { type: "ASSIST_ADJUST_ENEMY_DAMAGE"; enemyUid: string; delta: number }
  | { type: "ASSIST_DRAW_CARD"; investigatorId: string }
  | { type: "ASSIST_DISCARD_CARD"; investigatorId: string; cardUid: string }
  | { type: "ASSIST_ADD_ACTION"; investigatorId: string; delta: number }
  | { type: "TOGGLE_STRICT_WINDOWS" };
