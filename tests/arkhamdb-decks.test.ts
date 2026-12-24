import { describe, it, expect } from "vitest";
import { fetchDeckFromArkhamDB } from "@/lib/arkhamdb";
import { createInitialCampaignState } from "@/engine/campaign";
import { gameReducer } from "@/engine/reducer";
import { GameState, ScenarioId } from "@/engine/types";

function driveAutomatedPlay(state: GameState, maxSteps = 400): GameState {
  let s = state;
  let steps = 0;

  while (steps < maxSteps && !s.gameOver && s.phase !== "resolution") {
    steps++;
    const p = s.pendingPrompt;
    if (p) {
      if (p.type === "story") {
        s = gameReducer(s, { type: "DISMISS_STORY" });
      } else if (p.type === "mulligan") {
        s = gameReducer(s, { type: "SUBMIT_MULLIGAN", investigatorId: p.investigatorId, discardUids: [] });
      } else if (p.type === "choose_investigator_order") {
        const nextInv = s.investigators.find((i) => !i.eliminated && !i.hasActedThisRound)!;
        s = gameReducer(s, { type: "CHOOSE_ACTIVE_INVESTIGATOR", investigatorId: nextInv.id });
      } else if (p.type === "skill_test") {
        const t = p.test;
        if (t.stage === "choose_skill" && t.alternateSkills) {
          s = gameReducer(s, { type: "ST_SELECT_SKILL", skill: t.alternateSkills[0] });
        } else if (t.stage === "commit") {
          s = gameReducer(s, { type: "ST_REVEAL_TOKEN" });
        } else if (t.stage === "token_reaction") {
          s = gameReducer(s, { type: "ST_TOKEN_REACTION", choice: "accept" });
        } else if (t.stage === "fail_reaction") {
          s = gameReducer(s, { type: "ST_FAIL_REACTION", choice: "accept" });
        } else if (t.stage === "resolved") {
          s = gameReducer(s, { type: "ST_CLOSE_RESULT" });
        }
      } else if (p.type === "assign_damage_horror") {
        s = gameReducer(s, {
          type: "SUBMIT_DAMAGE_ASSIGNMENT",
          invDamage: p.assignment.damage,
          invHorror: p.assignment.horror,
          assetAssignments: [],
        });
      } else if (p.type === "choose_option") {
        s = gameReducer(s, { type: "CHOOSE_OPTION", optionId: p.options[0].id });
      } else if (p.type === "choose_cards") {
        const picks = p.cards.slice(0, p.minSelect).map((c) => c.uid);
        s = gameReducer(s, { type: "CHOOSE_CARDS", selectedUids: picks });
      } else if (p.type === "reorder_cards") {
        s = gameReducer(s, { type: "SUBMIT_REORDER", orderedUids: p.cards.map((c) => c.uid) });
      } else if (p.type === "reaction_window") {
        s = gameReducer(s, { type: "RESOLVE_REACTION", optionId: "skip" });
      } else if (p.type === "player_window") {
        s = gameReducer(s, { type: "PASS_PLAYER_WINDOW" });
      } else if (p.type === "resolution") {
        break;
      }
      continue;
    }

    if (s.phase === "investigation") {
      const inv = s.investigators.find((i) => i.id === s.activeInvestigatorId)!;
      if (inv.eliminated || inv.turnEnded || inv.actionsRemaining <= 0) {
        s = gameReducer(s, { type: "PASS_TURN", investigatorId: inv.id });
        continue;
      }
      const enemiesHere = s.enemies.filter((e) => e.locationId === inv.locationId);
      if (enemiesHere.length > 0) {
        s = gameReducer(s, { type: "ACTION_FIGHT", investigatorId: inv.id, enemyUid: enemiesHere[0].uid });
      } else {
        const loc = s.locations.find((l) => l.id === inv.locationId);
        if (loc && loc.clues > 0) {
          s = gameReducer(s, { type: "ACTION_INVESTIGATE", investigatorId: inv.id });
        } else {
          const playableAsset = inv.hand.find((c) => c.card.type_code === "asset" && (c.card.cost ?? 99) <= inv.resources);
          if (playableAsset) {
            s = gameReducer(s, { type: "ACTION_PLAY_CARD", investigatorId: inv.id, cardUid: playableAsset.uid });
          } else {
            s = gameReducer(s, { type: "ACTION_RESOURCE", investigatorId: inv.id });
          }
        }
      }
      continue;
    }
    break;
  }
  return s;
}

describe("Live ArkhamDB Deck Integration & Multi-Round Simulation", () => {
  const pairs: Array<{ name: string; url1: string; url2: string; scenario: ScenarioId }> = [
    {
      name: "Pair 1: Roland Banks (#1) + Wendy Adams (#2) — The Gathering",
      url1: "https://arkhamdb.com/decklist/view/1",
      url2: "https://arkhamdb.com/decklist/view/2",
      scenario: "torch",
    },
    {
      name: "Pair 2: Better Starter Roland (#33937) + Daisy Walker (#3) — The Midnight Masks",
      url1: "https://arkhamdb.com/decklist/view/33937",
      url2: "https://arkhamdb.com/decklist/view/3",
      scenario: "arkham",
    },
    {
      name: "Pair 3: Agnes Baker (#100) + Rex Murphy (#25041) — The Devourer Below",
      url1: "https://arkhamdb.com/decklist/view/100",
      url2: "https://arkhamdb.com/decklist/view/25041",
      scenario: "tentacles",
    },
    {
      name: "Pair 4: Father Mateo (#25040) + Roland Banks (#4) — The Gathering",
      url1: "https://arkhamdb.com/decklist/view/25040",
      url2: "https://arkhamdb.com/decklist/view/4",
      scenario: "torch",
    },
    {
      name: "Pair 5: Daniela Reyes (#6515017) + Rex Murphy (#21596) — Extracurricular Activity",
      url1: "https://arkhamdb.com/deck/view/6515017",
      url2: "https://arkhamdb.com/decklist/view/21596",
      scenario: "extracurricular_activity",
    },
  ];

  for (const pair of pairs) {
    it(`loads and simulates ${pair.name}`, async () => {
      const d1 = await fetchDeckFromArkhamDB(pair.url1);
      const d2 = await fetchDeckFromArkhamDB(pair.url2);
      expect(d1.investigator.code).toBeTruthy();
      expect(d2.investigator.code).toBeTruthy();
      expect(d1.entries.length).toBeGreaterThan(10);
      expect(d2.entries.length).toBeGreaterThan(10);

      const initial = createInitialCampaignState({
        deck1: d1,
        deck2: d2,
        difficulty: "standard",
        startScenarioId: pair.scenario,
        mode:
          pair.scenario === "torch" ||
          pair.scenario === "extracurricular_activity" ||
          pair.scenario === "the_house_always_wins"
            ? "campaign"
            : "standalone",
        seed: 2026,
      });

      const after = driveAutomatedPlay(initial, 300);
      expect(after.log.length).toBeGreaterThan(10);
      // Confirm NO softlock in non-investigation phase with null prompt!
      if (!after.gameOver && after.phase !== "resolution") {
        expect(after.pendingPrompt !== null || after.phase === "investigation").toBe(true);
      }
      expect(after.round >= 2 || after.phase === "resolution").toBe(true);
      console.log(
        `[OK] ${pair.name}: rounds=${after.round}, phase=${after.phase}, res=${after.scenario.resolutionReached || "in-progress"}, logs=${after.log.length}, d1Auto=${d1.cardSupport.scripted}/${d1.cardSupport.total}, d2Auto=${d2.cardSupport.scripted}/${d2.cardSupport.total}`
      );
    });
  }
});
