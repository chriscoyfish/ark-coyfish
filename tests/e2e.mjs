import { chromium } from "playwright";
import fs from "fs";
import path from "path";

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:3099";
const SHOT_DIR = process.env.SHOT_DIR || path.join(process.cwd(), "test-screenshots");
fs.mkdirSync(SHOT_DIR, { recursive: true });

const execPath = fs.existsSync("/usr/bin/google-chrome")
  ? "/usr/bin/google-chrome"
  : undefined;

async function main() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: execPath,
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 400 && !res.url().includes("favicon")) {
        failedRequests.push(`${res.status()} ${res.url()}`);
      }
    });

    console.log(`[E2E] Visiting ${BASE_URL} ...`);
    await page.goto(BASE_URL, { waitUntil: "networkidle", timeout: 30000 });
    await page.waitForSelector('[data-testid="deck-input-1"]');
    await page.screenshot({ path: path.join(SHOT_DIR, "00-setup-masthead.png") });

    // Verify removed landing page subtitle is gone
    const headerText = await page.locator("header").innerText();
    if (/Night of the Zealot & Dunwich Legacy|2-Handed Solo/i.test(headerText)) {
      throw new Error(`Expected landing page subtitle to be removed, got header: ${headerText}`);
    }

    // Verify app icons, mythos background asset, & immutable card image caching proxy headers
    const iconChecks = await page.evaluate(async () => {
      const paths = ["/icon.svg", "/favicon.ico", "/app-icon.svg", "/mythos-table-bg.webp", "/api/card-image/bundles/cards/01117.png"];
      const out = {};
      for (const p of paths) {
        const res = await fetch(p);
        out[p] = { status: res.status, cc: res.headers.get("cache-control") || "" };
      }
      return out;
    });
    for (const [p, info] of Object.entries(iconChecks)) {
      if (info.status !== 200) throw new Error(`Expected HTTP 200 for ${p}, got ${info.status}`);
    }
    if (!iconChecks["/api/card-image/bundles/cards/01117.png"].cc.includes("immutable")) {
      throw new Error(`Expected immutable Cache-Control on card-image proxy, got: ${JSON.stringify(iconChecks)}`);
    }
    console.log("[E2E] Verified app icons and card-image immutable caching proxy.");

    const waitForImages = async () => {
      await page.evaluate(async () => {
        const imgs = Array.from(document.querySelectorAll("img"));
        await Promise.race([
          Promise.all(
            imgs.map((img) =>
              img.complete
                ? img.decode?.().catch(() => {})
                : new Promise((resolve) => {
                    img.addEventListener("load", () => (img.decode?.().catch(() => {}) ?? Promise.resolve()).then(resolve), { once: true });
                    img.addEventListener("error", resolve, { once: true });
                  })
            )
          ),
          new Promise((resolve) => setTimeout(resolve, 10000)),
        ]);
      });
    };

    // 1. Load live ArkhamDB decks: Roland Banks (#1) & Daisy Walker (#3)
    await page.fill('[data-testid="deck-input-1"]', "https://arkhamdb.com/decklist/view/1");
    await page.fill('[data-testid="deck-input-2"]', "https://arkhamdb.com/decklist/view/3");
    await page.click('[data-testid="deck-load-1"]');
    await page.click('[data-testid="deck-load-2"]');
    await page.waitForSelector('[data-testid="deck-preview-1"]', { timeout: 25000 });
    await page.waitForSelector('[data-testid="deck-preview-2"]', { timeout: 25000 });
    await page.waitForLoadState("networkidle").catch(() => {});
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "01-setup.png"), fullPage: true });
    console.log("[E2E] Loaded Deck 1 & Deck 2 successfully.");

    // 2. Start Night of the Zealot Campaign (The Gathering)
    await page.click('[data-testid="start-campaign-btn"]');
    await page.waitForSelector('[data-testid="story-modal"]');
    await page.waitForSelector('[data-testid="story-modal"] [data-testid="dialog-undo-btn"]');
    await page.click('[data-testid="story-dismiss-btn"]');

    // Mulligan inv1 (select 2 cards -> review new draws -> continue) & inv2 (keep all 5)
    await page.waitForSelector('[data-testid="mulligan-modal"]');
    await page.waitForSelector('[data-testid="mulligan-modal"] [data-testid="dialog-undo-btn"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "01b-mulligan-select.png") });
    const mulliganToggles = page.locator('[data-testid^="mulligan-toggle-"]');
    await mulliganToggles.nth(0).click();
    await mulliganToggles.nth(1).click();
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(SHOT_DIR, "01b2-mulligan-marked.png") });
    await page.click('[data-testid="mulligan-submit-btn"]');
    await page.waitForSelector('[data-testid="mulligan-review-modal"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "01c-mulligan-review.png") });
    await page.click('[data-testid="mulligan-continue-btn"]');
    await page.waitForSelector('[data-testid="mulligan-modal"]');
    await page.click('[data-testid="mulligan-submit-btn"]');

    // Round 1 Investigation Phase transition banner appears & can be dismissed
    await page.waitForSelector('[data-testid="phase-transition-modal"]');
    await page.screenshot({ path: path.join(SHOT_DIR, "01c2-phase-transition.png") });
    await page.click('[data-testid="phase-transition-modal"]');

    // Choose turn order -> peek board -> pick Roland (verify no "modal" wording shown to user)
    await page.waitForSelector('[data-testid="choose-turn-modal"]');
    await page.waitForSelector('[data-testid="choose-turn-modal"] [data-testid="dialog-undo-btn"]');
    const turnOrderText = await page.locator('[data-testid="choose-turn-modal"]').innerText();
    if (/modal/i.test(turnOrderText)) {
      throw new Error(`Expected no "modal" wording in choose-turn-modal, got: ${turnOrderText}`);
    }
    await page.click('[data-testid="toggle-peek-board-btn"]');
    await page.waitForSelector('[data-testid="choose-turn-peek-bar"]');
    const peekBarText = await page.locator('[data-testid="choose-turn-peek-bar"]').innerText();
    if (/modal/i.test(peekBarText)) {
      throw new Error(`Expected no "modal" wording in choose-turn-peek-bar, got: ${peekBarText}`);
    }
    await page.waitForSelector('[data-testid="location-01111"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "01d-choose-turn-peek.png"), fullPage: true });
    await page.click('[data-testid="pick-turn-inv1"]');
    await page.waitForSelector('[data-testid="location-01111"]');
    await waitForImages();

    // Verify empty investigator slot placeholders render (2 Hand, 2 Arcane, 1 Ally, 1 Body, 1 Accessory)
    const emptyHandSlots = await page.locator('[data-testid="inv-panel-inv1"] [data-testid="empty-slot-hand"]').count();
    if (emptyHandSlots !== 2) {
      throw new Error(`Expected 2 empty Hand slot placeholders for Roland, got: ${emptyHandSlots}`);
    }

    // Verify Chronicle Log is minimized by default, then expand & minimize it
    if (await page.locator('[data-testid="chronicle-log"]').isVisible().catch(() => false)) {
      throw new Error("Expected Chronicle Log to be minimized by default.");
    }
    await page.click('[data-testid="expand-chronicle-btn"]');
    await page.waitForSelector('[data-testid="chronicle-log"]');
    await page.click('[data-testid="minimize-chronicle-btn"]');
    await page.waitForSelector('[data-testid="chronicle-log"]', { state: "hidden" });

    await page.screenshot({ path: path.join(SHOT_DIR, "02-gathering-tabletop.png"), fullPage: true });
    console.log("[E2E] Entered The Gathering tabletop (verified Chronicle minimized by default, expand & minimize).");

    // Verify TopBar Agenda text LEFT of Agenda image, and Agenda + Act side-by-side next to Phase
    const topbarLayout = await page.evaluate(() => {
      const header = document.querySelector("header")?.getBoundingClientRect();
      const phase = document.querySelector('[data-testid="phase-indicator"]')?.getBoundingClientRect();
      const agenda = document.querySelector('[data-testid="topbar-agenda"]')?.getBoundingClientRect();
      const agendaText = document.querySelector('[data-testid="topbar-agenda-text"]')?.getBoundingClientRect();
      const agendaArt = document.querySelector('[data-testid="topbar-agenda-art"]')?.getBoundingClientRect();
      const act = document.querySelector('[data-testid="topbar-act"]')?.getBoundingClientRect();
      return {
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        header,
        phase,
        agenda,
        agendaText,
        agendaArt,
        act,
      };
    });
    if (!topbarLayout.agendaText || !topbarLayout.agendaArt || !topbarLayout.agenda || !topbarLayout.act || !topbarLayout.phase) {
      throw new Error(`Missing TopBar Agenda/Act/Phase elements: ${JSON.stringify(topbarLayout)}`);
    }
    if (topbarLayout.agendaText.x + topbarLayout.agendaText.width > topbarLayout.agendaArt.x + 4) {
      throw new Error(`Expected Agenda text LEFT of Agenda image: text=${JSON.stringify(topbarLayout.agendaText)}, art=${JSON.stringify(topbarLayout.agendaArt)}`);
    }
    if (Math.abs(topbarLayout.agenda.y - topbarLayout.act.y) > 30 || topbarLayout.agenda.x + topbarLayout.agenda.width > topbarLayout.act.x + 4) {
      throw new Error(`Expected Agenda and Act side-by-side in TopBar: agenda=${JSON.stringify(topbarLayout.agenda)}, act=${JSON.stringify(topbarLayout.act)}`);
    }
    if (topbarLayout.scrollW > topbarLayout.innerW + 2) {
      throw new Error(`Horizontal overflow detected at 1440px: scrollWidth=${topbarLayout.scrollW}, innerWidth=${topbarLayout.innerW}`);
    }
    console.log("[E2E] Verified TopBar Agenda text LEFT of image, Agenda/Act side-by-side, zero horizontal overflow.");

    // 2b. Verify card hover zoom overlay portal on both landscape (investigator) & portrait (hand card)
    const invPortrait = page.locator('[data-testid="inv-panel-inv1"] .card-frame').first();
    await invPortrait.hover();
    await page.waitForSelector('[data-testid="card-hover-zoom"]', { timeout: 5000 });
    await page.waitForTimeout(220);
    const invZoom = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="card-hover-zoom"]');
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { transform: cs.transform, left: r.left, top: r.top, width: r.width, height: r.height };
    });
    if (!invZoom || invZoom.transform !== "none" || !Number.isInteger(invZoom.left) || !Number.isInteger(invZoom.top) || invZoom.width !== 418) {
      throw new Error(`Expected crisp 418px landscape hover zoom with transform:none, got: ${JSON.stringify(invZoom)}`);
    }
    await page.mouse.move(10, 10);
    await page.waitForTimeout(150);

    const handCard = page.locator('[data-testid="inv-panel-inv1"] .card-frame').last();
    await handCard.scrollIntoViewIfNeeded();
    await handCard.hover();
    await page.waitForSelector('[data-testid="card-hover-zoom"]', { timeout: 5000 });
    await page.waitForTimeout(220);
    const zoomMetrics = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="card-hover-zoom"]');
      if (!el) return null;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return {
        transform: cs.transform,
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
      };
    });
    if (!zoomMetrics || zoomMetrics.transform !== "none") {
      throw new Error(`Expected crisp hover zoom with transform:none, got: ${JSON.stringify(zoomMetrics)}`);
    }
    if (!Number.isInteger(zoomMetrics.left) || !Number.isInteger(zoomMetrics.top)) {
      throw new Error(`Expected integer hover zoom left/top, got: ${JSON.stringify(zoomMetrics)}`);
    }
    if (zoomMetrics.width < 295 || zoomMetrics.width > 305) {
      throw new Error(`Expected crisp 1:1 native portrait hover zoom (~300px), got: ${JSON.stringify(zoomMetrics)}`);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, "02b-hover-zoom.png") });
    await page.mouse.move(10, 10);
    await page.waitForTimeout(150);
    console.log(`[E2E] Verified crisp hover zoom overlay portal (inv=${invZoom.width}x${invZoom.height}, hand=${zoomMetrics.width}x${zoomMetrics.height}, transform=${zoomMetrics.transform}).`);

    // 3. Take an Investigate action & reveal chaos token
    await page.click('button:has-text("Investigate")');
    await page.waitForSelector('[data-testid="skill-test-modal"]');
    await page.screenshot({ path: path.join(SHOT_DIR, "03-skill-test-commit.png") });
    await page.click('[data-testid="reveal-token-btn"]');
    await page.waitForTimeout(400);
    // Handle possible token/fail reaction buttons
    if (await page.locator('button:has-text("Accept Token")').isVisible().catch(() => false)) {
      await page.click('button:has-text("Accept Token")');
    }
    if (await page.locator('button:has-text("Accept Failure")').isVisible().catch(() => false)) {
      await page.click('button:has-text("Accept Failure")');
    }
    await page.waitForSelector('[data-testid="skill-test-close-btn"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "03b-skill-test-result.png") });
    // Verify Undo button is clickable while skill test result is showing
    const stUndo = page.locator('[data-testid="skill-test-undo-btn"]');
    if (!(await stUndo.isEnabled())) {
      throw new Error("Expected skill-test-undo-btn to be enabled on skill test result screen");
    }
    await stUndo.click();
    await page.waitForTimeout(200);
    // Re-advance back to result if undone to commit or reaction stage
    if (await page.locator('[data-testid="reveal-token-btn"]').isVisible().catch(() => false)) {
      await page.click('[data-testid="reveal-token-btn"]');
      await page.waitForTimeout(300);
    }
    if (await page.locator('button:has-text("Accept Token")').isVisible().catch(() => false)) {
      await page.click('button:has-text("Accept Token")');
    }
    if (await page.locator('button:has-text("Accept Failure")').isVisible().catch(() => false)) {
      await page.click('button:has-text("Accept Failure")');
    }
    await page.waitForSelector('[data-testid="skill-test-close-btn"]');
    await page.click('[data-testid="skill-test-close-btn"]');
    console.log("[E2E] Completed Investigate skill test (and verified Undo on result screen).");

    // 4. Verify localStorage persistence across reload!
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector('button:has-text("Resume Campaign")', { timeout: 10000 });
    await page.click('button:has-text("Resume Campaign")');
    await page.waitForSelector('[data-testid="round-badge"]');
    console.log("[E2E] Verified localStorage save & Resume Campaign.");

    // 5. Verify Act Ready dialog via Tabletop Assist (+Clue)
    await page.click('button:has-text("Assist")');
    const cluePlusBtn = page
      .locator('[data-testid="inv-panel-inv1"] span:text-is("Clue")')
      .locator('..')
      .locator('button')
      .nth(1);
    for (let i = 0; i < 4; i++) {
      if (await page.locator('[data-testid="act-ready-modal"]').isVisible().catch(() => false)) break;
      await cluePlusBtn.click();
      await page.waitForTimeout(80);
    }
    await page.waitForSelector('[data-testid="act-ready-modal"]', { timeout: 5000 });
    await page.waitForSelector('[data-testid="act-ready-modal"] [data-testid="dialog-undo-btn"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "02d-act-ready-modal.png") });
    await page.click('[data-testid="act-ready-dismiss-btn"]');
    console.log("[E2E] Verified Act Ready to Advance dialog.");

    // 5b. End turns through Enemy + Upkeep into Round 2 Mythos and capture encounter draw reveal!
    const clearPhase = async () => {
      for (let k = 0; k < 5; k++) {
        if (await page.locator('[data-testid="phase-transition-modal"]').isVisible().catch(() => false)) {
          await page.click('[data-testid="phase-transition-modal"]').catch(() => {});
          await page.waitForTimeout(120);
        } else {
          break;
        }
      }
    };
    for (let i = 0; i < 12; i++) {
      await clearPhase();
      if (await page.locator('[data-testid="story-modal"]').isVisible().catch(() => false)) {
        const heading = await page.locator('[data-testid="story-modal"]').innerText();
        if (heading.includes("Encounter Card Drawn")) {
          await waitForImages();
          await page.screenshot({ path: path.join(SHOT_DIR, "02c-mythos-encounter-draw.png") });
          console.log("[E2E] Verified Round 2 Mythos encounter draw modal.");
          break;
        }
        await page.click('[data-testid="story-dismiss-btn"]');
      } else if (await page.locator('[data-testid="inv1-end-turn"]').isEnabled({ timeout: 500 }).catch(() => false)) {
        await page.click('[data-testid="inv1-end-turn"]');
      } else if (await page.locator('[data-testid="inv2-end-turn"]').isEnabled({ timeout: 500 }).catch(() => false)) {
        await page.click('[data-testid="inv2-end-turn"]');
      } else if (await page.locator('[data-testid="pick-turn-inv2"]').isVisible().catch(() => false)) {
        await page.click('[data-testid="pick-turn-inv2"]');
      } else if (await page.locator('[data-testid="pick-turn-inv1"]').isVisible().catch(() => false)) {
        await page.click('[data-testid="pick-turn-inv1"]');
      } else {
        break;
      }
      await page.waitForTimeout(150);
    }
    console.log("[E2E] Advanced turns into Round 2 / next prompt.");

    // 6. Verify Scenario II (The Midnight Masks) with expansion deck (Agnes #100 + Rex #25041)
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Agnes & Rex")');
    await page.waitForSelector('[data-testid="deck-preview-1"]', { timeout: 25000 });
    await page.waitForSelector('[data-testid="deck-preview-2"]', { timeout: 25000 });
    await page.click('button:has-text("Standalone Jump: II. The Midnight Masks")');
    await page.click('[data-testid="start-campaign-btn"]');
    await page.waitForSelector('[data-testid="story-dismiss-btn"]');
    await page.click('[data-testid="story-dismiss-btn"]');
    await page.click('[data-testid="mulligan-submit-btn"]');
    await page.click('[data-testid="mulligan-submit-btn"]');
    await clearPhase();
    await page.waitForSelector('[data-testid="pick-turn-inv1"]');
    await page.click('[data-testid="pick-turn-inv1"]');
    await page.waitForSelector('[data-testid="location-01125"]'); // Rivertown
    await waitForImages();

    // Verify Rivertown (01125) shows multiple connecting symbols in its top-left corner without overlapping top-right badges
    const rivertownConnCount = await page.locator('[data-testid="location-connections-01125"] [data-testid^="location-conn-01125-"]').count();
    if (rivertownConnCount < 4) {
      throw new Error(`Expected Rivertown (01125) to show multiple connecting symbols (>=4), got: ${rivertownConnCount}`);
    }
    const mmOverlap = await page.evaluate(() => {
      const syms = document.querySelector('[data-testid="location-symbols-01125"]')?.getBoundingClientRect();
      const badges = document.querySelector('[data-testid="location-badges-01125"]')?.getBoundingClientRect();
      if (!syms || !badges) return false;
      return syms.right > badges.left + 1 && syms.bottom > badges.top + 1;
    });
    if (mmOverlap) {
      throw new Error("Expected Rivertown location symbols and top-right badges not to overlap.");
    }

    // Unrevealed Northside must NOT show shroud badge and must default to back side in inspector!
    const northsideText = await page.locator('[data-testid="location-01134"]').innerText();
    if (/\bS\s+\d/.test(northsideText)) {
      throw new Error(`Unrevealed Northside should hide shroud badge, got: ${northsideText}`);
    }
    await page.locator('[data-testid="location-01134"] button').first().click();
    await page.waitForSelector('[data-testid="card-inspector-img"]');
    const imgSrc = await page.locator('[data-testid="card-inspector-img"]').getAttribute("src");
    if (!imgSrc || !imgSrc.includes("01134b.png")) {
      throw new Error(`Expected unrevealed Northside inspector to default to 01134b.png, got: ${imgSrc}`);
    }
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "04b-unrevealed-location-back.png") });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);

    await page.screenshot({ path: path.join(SHOT_DIR, "04-midnight-masks-map.png"), fullPage: true });
    console.log("[E2E] Verified Scenario II: The Midnight Masks map + unrevealed location back default.");

    // 7. Verify Scenario III (The Devourer Below) Main Path + 4 Arkham Woods + Elder Thing
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Roland & Wendy")');
    await page.waitForSelector('[data-testid="deck-preview-1"]', { timeout: 25000 });
    await page.waitForSelector('[data-testid="deck-preview-2"]', { timeout: 25000 });
    await page.click('button:has-text("Standalone Jump: III. The Devourer Below")');
    await page.click('[data-testid="start-campaign-btn"]');
    await page.waitForSelector('[data-testid="story-dismiss-btn"]');
    await page.click('[data-testid="story-dismiss-btn"]');
    await page.click('[data-testid="mulligan-submit-btn"]');
    await page.click('[data-testid="mulligan-submit-btn"]');
    await clearPhase();
    await page.waitForSelector('[data-testid="pick-turn-inv1"]');
    await page.click('[data-testid="pick-turn-inv1"]');
    await page.waitForSelector('[data-testid="location-01149"]'); // Main Path
    const bagText = await page.locator('button:has-text("Bag (")').innerText();
    if (!bagText.includes("17")) {
      throw new Error(`Expected 17 tokens in Devourer Below chaos bag (+1 Elder Thing), got: ${bagText}`);
    }
    const woodsCount = await page.locator('[data-testid^="location-0115"]').count();
    if (woodsCount !== 4) {
      throw new Error(`Expected 4 Arkham Woods locations in Devourer Below, got: ${woodsCount}`);
    }
    // Verify Main Path (01149) shows ×4 unrevealed Arkham Woods count in play at setup (official printed back symbol is red square; Ritual Site is set aside until Act advances)
    const mainPathWoodsCountText = await page.locator('[data-testid="location-conn-count-01149-square"]').innerText();
    if (mainPathWoodsCountText.trim() !== "×4") {
      throw new Error(`Expected Main Path to show ×4 for 4 unrevealed Arkham Woods, got: ${mainPathWoodsCountText}`);
    }
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "05-devourer-below-map.png"), fullPage: true });
    console.log(`[E2E] Verified Scenario III: The Devourer Below (${bagText}, ${woodsCount} Arkham Woods).`);

    // 8. Verify Skill Test asset usage (Daisy + Flashlight) & Encounter card display (Rotting Remains)
    const coreCards = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "src/data/coreCards.json"), "utf8")
    );
    const byCode = Object.fromEntries(coreCards.map((c) => [c.code, c]));
    const daisyCard = byCode["01002"];
    const flashlightCard = byCode["01087"];
    const rottingCard = byCode["01163"];

    const rawSave = await page.evaluate(() => localStorage.getItem("ark_coyfish_save_v1"));
    if (!rawSave) throw new Error("Expected saved game in localStorage under ark_coyfish_save_v1");

    // 8a. Daisy Walker with Flashlight (3 supplies) investigates -> select Flashlight during skill test
    const flashlightSave = JSON.parse(rawSave);
    flashlightSave.phase = "investigation";
    flashlightSave.pendingPrompt = null;
    flashlightSave.promptQueue = [];
    flashlightSave.phaseEvents = [];
    flashlightSave.activeInvestigatorId = "inv1";
    flashlightSave.investigators[0].name = "Daisy Walker";
    flashlightSave.investigators[0].card = daisyCard;
    flashlightSave.investigators[0].actionsRemaining = 3;
    flashlightSave.investigators[0].bonusTomeActions = 1;
    flashlightSave.investigators[0].turnStarted = true;
    flashlightSave.investigators[0].turnEnded = false;
    flashlightSave.investigators[0].hasActedThisRound = false;
    flashlightSave.investigators[0].assets = [
      {
        uid: "e2e_flashlight",
        card: flashlightCard,
        ownerId: "inv1",
        controllerId: "inv1",
        exhausted: false,
        damage: 0,
        horror: 0,
        doom: 0,
        clues: 0,
        resources: 0,
        uses: 3,
        usesType: "supply",
        attachedByUids: [],
      },
    ];
    // Ensure location shroud is >= 2 so -2 shroud drop is clearly visible
    const mainLoc = flashlightSave.locations.find(
      (l) => l.id === flashlightSave.investigators[0].locationId
    );
    if (mainLoc) {
      mainLoc.revealed = true;
      mainLoc.card = { ...mainLoc.card, shroud: 3 };
      mainLoc.clues = Math.max(mainLoc.clues || 0, 2);
    }

    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, flashlightSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.click('[data-testid="inv-panel-inv1"] button:has-text("Investigate")');
    await page.waitForSelector('[data-testid="skill-test-assets"]');
    await waitForImages();
    const flModalText = await page.locator('[data-testid="skill-test-modal"]').innerText();
    if (/modal/i.test(flModalText)) {
      throw new Error(`Unexpected "modal" wording in skill test dialog: ${flModalText}`);
    }
    const flBox = await page.locator('[data-testid="skill-test-modal"]').boundingBox();
    if (!flBox || flBox.height > 940) {
      throw new Error(`Skill test dialog with Flashlight too tall for 960px viewport: ${JSON.stringify(flBox)}`);
    }
    if (!flModalText.includes("Flashlight") || !/vs\s*3/.test(flModalText)) {
      throw new Error(`Expected Flashlight & shroud 3 before use, got: ${flModalText}`);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, "06-skill-test-flashlight.png") });
    await page.click('[data-testid="st-use-asset-01087"]');
    await page.waitForSelector('[data-testid="skill-test-active-asset"]');
    await waitForImages();
    const flUsedText = await page.locator('[data-testid="skill-test-modal"]').innerText();
    if (!/vs\s*1/.test(flUsedText) || !/flashlight/i.test(flUsedText)) {
      throw new Error(`Expected shroud reduced to 1 and active Flashlight badge, got: ${flUsedText}`);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, "06b-skill-test-flashlight-used.png") });
    console.log("[E2E] Verified Daisy Walker selecting Flashlight during Investigate skill test (shroud 3 -> 1).");

    // 8b. Rotting Remains (01163) encounter skill test displays card art + rules text
    const encounterSave = JSON.parse(rawSave);
    encounterSave.phase = "mythos";
    encounterSave.phaseEvents = [];
    encounterSave.promptQueue = [];
    encounterSave.pendingPrompt = {
      type: "skill_test",
      test: {
        id: "st_e2e_rr",
        investigatorId: "inv1",
        skill: "willpower",
        difficulty: 3,
        difficultyLabel: "Rotting Remains (Willpower 3)",
        baseSkillValue: 3,
        committedCards: [],
        fastPumpBonus: 0,
        revealedTokens: [],
        ignoredTokens: [],
        tokenModifier: 0,
        autoFail: false,
        autoSucceed: false,
        modifiedSkillValue: 3,
        succeeded: false,
        margin: 0,
        stage: "commit",
        wendyUsed: false,
        luckyUsed: false,
        sureGambleUsed: false,
        pendingTokenEffects: [],
        extraTokenDraws: 0,
        context: {
          kind: "treachery",
          sourceCardCode: "01163",
          sourceCard: rottingCard,
          sourceName: "Rotting Remains",
          failPerPointKind: "horror",
        },
        continuation: { type: "none" },
      },
    };
    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, encounterSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.waitForSelector('[data-testid="skill-test-source-card"]');
    await waitForImages();
    const rrSrc = await page
      .locator('[data-testid="skill-test-source-card"] img')
      .getAttribute("src");
    if (!rrSrc || !rrSrc.includes("01163.png")) {
      throw new Error(`Expected encounter skill test source card to render 01163.png, got: ${rrSrc}`);
    }
    const rrText = await page.locator('[data-testid="skill-test-encounter-text"]').innerText();
    if (!rrText.includes("horror")) {
      throw new Error(`Expected Rotting Remains rules text in skill test dialog, got: ${rrText}`);
    }
    const rrBox = await page.locator('[data-testid="skill-test-modal"]').boundingBox();
    if (!rrBox || rrBox.height > 940) {
      throw new Error(`Encounter skill test dialog too tall for 960px viewport: ${JSON.stringify(rrBox)}`);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, "07-skill-test-encounter-card.png") });
    console.log("[E2E] Verified Rotting Remains (01163) artwork and rules text on skill test dialog.");

    // 9. Verify Previous Agenda/Acts buttons, Lita Chantler in Parlor, and equal-sized empty asset slots
    const litaCard = byCode["01117"];
    const beatCopCard = byCode["01018"];
    const gatheringAgendaDeck = [byCode["01105"], byCode["01106"], byCode["01107"]];
    const gatheringActDeck = [byCode["01108"], byCode["01109"], byCode["01110"]];
    const gatheringSave = JSON.parse(rawSave);
    gatheringSave.phase = "investigation";
    gatheringSave.phaseEvents = [];
    gatheringSave.promptQueue = [];
    gatheringSave.pendingPrompt = null;
    gatheringSave.activeInvestigatorId = "inv1";
    gatheringSave.scenario.id = "torch";
    gatheringSave.scenario.header = "Part I";
    gatheringSave.scenario.name = "The Gathering";
    gatheringSave.scenario.agendaDeck = gatheringAgendaDeck;
    gatheringSave.scenario.agendaIndex = 1; // Agenda 2a active -> Agenda 1 previous
    gatheringSave.scenario.actDeck = gatheringActDeck;
    gatheringSave.scenario.actIndex = 2; // Act 3a active -> Act 1 & Act 2 previous
    gatheringSave.scenario.setAsideCards = [];
    gatheringSave.enemies = [];
    gatheringSave.locations = [
      { id: "01112", card: byCode["01112"], revealed: true, clues: 0, doom: 0, shroudModifier: 0, gridRow: 1, gridCol: 1, attachments: [], usedThisGame: false, usedThisTurn: false, usedByInvIds: [] },
      { id: "01113", card: byCode["01113"], revealed: false, clues: 2, doom: 0, shroudModifier: 0, gridRow: 0, gridCol: 1, attachments: [], usedThisGame: false, usedThisTurn: false, usedByInvIds: [] },
      { id: "01114", card: byCode["01114"], revealed: false, clues: 2, doom: 0, shroudModifier: 0, gridRow: 2, gridCol: 1, attachments: [], usedThisGame: false, usedThisTurn: false, usedByInvIds: [] },
      {
        id: "01115",
        card: byCode["01115"],
        revealed: true,
        clues: 0,
        doom: 0,
        shroudModifier: 0,
        gridRow: 1,
        gridCol: 2,
        attachments: [
          {
            uid: "e2e_lita",
            card: litaCard,
            ownerId: "scenario",
            controllerId: "scenario",
            attachedTo: "01115",
            exhausted: false,
            damage: 0,
            horror: 0,
            doom: 0,
            clues: 0,
            resources: 0,
            uses: 0,
            attachedByUids: [],
          },
        ],
        usedThisGame: false,
        usedThisTurn: false,
        usedByInvIds: [],
      },
    ];
    gatheringSave.investigators[0].locationId = "01115";
    gatheringSave.investigators[1].locationId = "01112";
    gatheringSave.investigators[0].actionsRemaining = 3;
    gatheringSave.investigators[0].turnStarted = true;
    gatheringSave.investigators[0].turnEnded = false;
    gatheringSave.investigators[0].hasActedThisRound = false;
    gatheringSave.investigators[0].assets = [
      {
        uid: "e2e_beatcop",
        card: beatCopCard,
        ownerId: "inv1",
        controllerId: "inv1",
        exhausted: false,
        damage: 0,
        horror: 0,
        doom: 0,
        clues: 0,
        resources: 0,
        uses: 0,
        attachedByUids: [],
      },
    ];

    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, gatheringSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.waitForSelector('[data-testid="prev-agenda-1"]');
    await page.waitForSelector('[data-testid="prev-act-1"]');
    await page.waitForSelector('[data-testid="prev-act-2"]');
    await page.waitForSelector('[data-testid="location-01115"] [data-testid="location-card-01117"]');
    await waitForImages();

    // Verify Lita card visible in Parlor & inspect
    await page.screenshot({ path: path.join(SHOT_DIR, "09-lita-in-parlor.png"), fullPage: true });
    await page.click('[data-testid="location-01115"] [data-testid="location-card-01117"]');
    await page.waitForSelector('[data-testid="card-inspector-img"]');
    const litaSrc = await page.locator('[data-testid="card-inspector-img"]').getAttribute("src");
    if (!litaSrc || !litaSrc.includes("/api/card-image/bundles/cards/01117.png")) {
      throw new Error(`Expected Lita inspector to use cached proxy URL for 01117.png, got: ${litaSrc}`);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);

    // Verify previous act 2 opens back side (01109b.png) with stage badge
    await page.click('[data-testid="prev-act-2"]');
    await page.waitForSelector('[data-testid="card-inspector-img"]');
    await waitForImages();
    const prevActSrc = await page.locator('[data-testid="card-inspector-img"]').getAttribute("src");
    if (!prevActSrc || !prevActSrc.includes("01109b.png")) {
      throw new Error(`Expected prev-act-2 to default to 01109b.png, got: ${prevActSrc}`);
    }
    const stageBadge = await page.locator('[data-testid="card-inspector-stage-badge"]').innerText();
    if (!stageBadge.includes("Act 2b")) {
      throw new Error(`Expected stage badge Act 2b, got: ${stageBadge}`);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, "08-prev-agenda-act.png") });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);

    // Verify empty asset slot dimensions match equipped asset card dimensions
    const eqBox = await page.locator('[data-testid="equipped-asset-card"]').first().boundingBox();
    const emptyBox = await page.locator('[data-testid="empty-slot-hand"]').first().boundingBox();
    if (!eqBox || !emptyBox) {
      throw new Error(`Missing asset/slot bounding boxes: eq=${JSON.stringify(eqBox)}, empty=${JSON.stringify(emptyBox)}`);
    }
    if (Math.abs(eqBox.width - emptyBox.width) > 2 || Math.abs(eqBox.height - emptyBox.height) > 2) {
      throw new Error(`Empty slot size mismatch! equipped=${eqBox.width}x${eqBox.height}, empty=${emptyBox.width}x${emptyBox.height}`);
    }
    await page.locator('[data-testid="inv-panel-inv1"]').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(SHOT_DIR, "10-equal-asset-slots.png") });
    console.log(`[E2E] Verified prev agenda/act buttons, Lita Chantler in Parlor, and equal asset slots (${Math.round(eqBox.width)}x${Math.round(eqBox.height)}).`);

    // 10. Verify resuming a stuck post-Ghoul-Priest upkeep save auto-recovers into next round Mythos draw
    const stuckSave = JSON.parse(JSON.stringify(gatheringSave));
    stuckSave.round = 2;
    stuckSave.phase = "upkeep";
    stuckSave.pendingPrompt = null;
    stuckSave.promptQueue = [];
    stuckSave.phaseEvents = [];
    stuckSave.scenario.agendaIndex = 1;
    stuckSave.scenario.agendaDoom = 1;
    stuckSave.enemies = [
      {
        uid: "e2e_gp",
        card: byCode["01116"],
        locationId: "01112",
        engagedWith: "inv1",
        damage: 0,
        doom: 0,
        exhausted: false,
        isWeakness: false,
        enteredPlayRound: 2,
      },
    ];
    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, stuckSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.waitForSelector('[data-testid="story-modal"]', { timeout: 10000 });
    const recRound = await page.locator('[data-testid="round-badge"]').innerText();
    if (!/III/.test(recRound)) {
      throw new Error(`Expected stuck Round 2 upkeep save to recover to Round III, got: ${recRound}`);
    }
    const recStory = await page.locator('[data-testid="story-modal"]').innerText();
    if (!recStory.includes("Encounter Card Drawn") && !recStory.includes("Agenda")) {
      throw new Error(`Expected Mythos prompt after recovery, got: ${recStory}`);
    }
    console.log(`[E2E] Verified stuck post-Ghoul-Priest upkeep save auto-recovers into ${recRound} Mythos prompt.`);

    // 11. Verify heavily attached locations resize dynamically with zero pairwise overlap and SVG lines
    const mkAtt = (uid, code, locId) => ({
      uid,
      card: byCode[code],
      ownerId: "encounter",
      controllerId: "encounter",
      attachedTo: locId,
      exhausted: false,
      damage: 0,
      horror: 0,
      doom: 0,
      clues: 0,
      resources: 0,
      uses: 0,
      attachedByUids: [],
    });
    const overlapSave = JSON.parse(JSON.stringify(gatheringSave));
    overlapSave.locations = [
      {
        id: "01112",
        card: byCode["01112"],
        revealed: true,
        clues: 0,
        doom: 0,
        shroudModifier: 0,
        gridRow: 1,
        gridCol: 1,
        attachments: [mkAtt("att_bar", "01038", "01112")],
        usedThisGame: false,
        usedThisTurn: false,
        usedByInvIds: [],
      },
      {
        id: "01113",
        card: byCode["01113"],
        revealed: true,
        clues: 2,
        doom: 0,
        shroudModifier: 0,
        gridRow: 0,
        gridCol: 1,
        attachments: [mkAtt("att_fog_1", "01168", "01113"), mkAtt("att_ld_1", "01174", "01113")],
        usedThisGame: false,
        usedThisTurn: false,
        usedByInvIds: [],
      },
      {
        id: "01114",
        card: byCode["01114"],
        revealed: false,
        clues: 2,
        doom: 0,
        shroudModifier: 0,
        gridRow: 2,
        gridCol: 1,
        attachments: [],
        usedThisGame: false,
        usedThisTurn: false,
        usedByInvIds: [],
      },
      {
        id: "01115",
        card: byCode["01115"],
        revealed: true,
        clues: 0,
        doom: 0,
        shroudModifier: 0,
        gridRow: 1,
        gridCol: 2,
        attachments: [mkAtt("att_lita_2", "01117", "01115"), mkAtt("att_fog_2", "01168", "01115")],
        usedThisGame: false,
        usedThisTurn: false,
        usedByInvIds: [],
      },
    ];
    overlapSave.investigators[0].locationId = "01112";
    overlapSave.investigators[1].locationId = "01112";
    overlapSave.enemies = [
      {
        uid: "e2e_gp_ov",
        card: byCode["01116"],
        locationId: "01112",
        engagedWith: null,
        damage: 0,
        doom: 0,
        exhausted: false,
        isWeakness: false,
        enteredPlayRound: 2,
      },
    ];
    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, overlapSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.waitForSelector('[data-testid="location-01113"] [data-testid="location-card-01174"]');
    await page.waitForSelector('[data-testid="location-01115"] [data-testid="location-card-01117"]');
    await waitForImages();
    await page.waitForTimeout(150);

    const overlapCheck = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll('[data-testid^="location-"]')).filter((el) =>
        /^location-\d+$/.test(el.getAttribute("data-testid") || "")
      );
      const rects = els.map((el) => ({ id: el.getAttribute("data-testid"), r: el.getBoundingClientRect() }));
      const overlaps = [];
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i].r;
          const b = rects[j].r;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 1 && oy > 1) {
            overlaps.push(`${rects[i].id} overlaps ${rects[j].id} by ${ox.toFixed(1)}x${oy.toFixed(1)}`);
          }
        }
      }
      const lineCount = document.querySelectorAll("svg line").length;
      return { count: rects.length, overlaps, lineCount };
    });
    if (overlapCheck.overlaps.length > 0) {
      throw new Error(`Location card overlap detected: ${overlapCheck.overlaps.join("; ")}`);
    }
    if (overlapCheck.lineCount < 2) {
      throw new Error(`Expected SVG connection lines on map, found ${overlapCheck.lineCount}`);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, "11-location-attachments-no-overlap.png"), fullPage: true });
    console.log(`[E2E] Verified ${overlapCheck.count} heavily attached locations have zero overlap and ${overlapCheck.lineCount} SVG lines.`);

    // 12. Verify multi-copy XP upgrades (e.g. 2x Magnifying Glass) in inter-scenario resolution dialog
    const resSave = JSON.parse(JSON.stringify(gatheringSave));
    resSave.mode = "campaign";
    resSave.gameOver = false;
    resSave.phase = "resolution";
    resSave.investigators[1].name = "Daisy Walker";
    resSave.investigators[1].card = daisyCard;
    resSave.investigators[1].xp = 5;
    resSave.investigators[1].deckCardCodes = ["01030", "01030", "01031", "01032"];
    resSave.investigators[1].cardsByCode = {
      ...resSave.investigators[1].cardsByCode,
      "01030": byCode["01030"],
    };
    resSave.pendingPrompt = {
      type: "resolution",
      scenarioId: "torch",
      resolutionId: "R1",
      title: "Resolution 1 — The House Always Burns",
      body: ["You flee the burning house and press onward into Arkham."],
      outcome: "win",
      xpAwarded: 5,
      victoryDisplay: [],
      campaignNotesAdded: ["Your house has burned to the ground."],
      traumaNotes: [],
      litaAvailable: true,
      nextScenarioId: "arkham",
    };
    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, resSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.waitForSelector('[data-testid="upg-plus-inv2-01040"]');
    await page.click('[data-testid="upg-plus-inv2-01040"]');
    await page.click('[data-testid="upg-plus-inv2-01040"]');
    const qtyText = await page.locator('[data-testid="upg-qty-inv2-01040"]').innerText();
    if (qtyText.trim() !== "2") {
      throw new Error(`Expected 2 copies of Magnifying Glass (1) selected, got: ${qtyText}`);
    }
    const plusDisabled = await page.locator('[data-testid="upg-plus-inv2-01040"]').isDisabled();
    if (!plusDisabled) {
      throw new Error("Expected + button for Magnifying Glass (1) to be disabled at deck_limit 2.");
    }
    const resText = await page.locator('[data-testid="resolution-modal"]').innerText();
    if (!resText.includes("3 XP left")) {
      throw new Error(`Expected 3 XP left after selecting 2x 1-XP Magnifying Glass from 5 XP, got: ${resText}`);
    }
    await page.screenshot({ path: path.join(SHOT_DIR, "12-multi-upgrade-resolution.png") });
    await page.click('button:has-text("Proceed to Next Scenario")');
    await clearPhase();
    await page.waitForSelector('[data-testid="choose-turn-modal"], [data-testid="story-modal"], [data-testid="mulligan-modal"]', { timeout: 10000 });
    const nextHeader = await page.locator("header").innerText();
    if (!/Midnight Masks/i.test(nextHeader)) {
      throw new Error(`Expected transition to Midnight Masks after resolution, got header: ${nextHeader}`);
    }
    console.log("[E2E] Verified multi-copy XP upgrades (2x Magnifying Glass) and transition to Midnight Masks.");

    // 13. Verify Encounter Discard Pile viewer (newest-first + card inspection)
    const discardSave = JSON.parse(JSON.stringify(gatheringSave));
    discardSave.pendingPrompt = null;
    discardSave.phase = "investigation";
    discardSave.activeInvestigatorId = "inv1";
    discardSave.investigators[0].turnEnded = false;
    discardSave.investigators[0].actionsRemaining = 3;
    discardSave.scenario.encounterDiscard = [
      mkAtt("ed_1", "01160", ""), // Ghoul Minion (older)
      mkAtt("ed_2", "01168", ""), // Obscuring Fog (newest -> Top!)
    ];
    // Move 2 cards with distinct names from Roland's deck into his discard pile for Step 13b
    const inv1Deck = discardSave.investigators[0].deck;
    const firstDisc = inv1Deck.shift();
    const secondIdx = inv1Deck.findIndex((c) => c.card.name !== firstDisc.card.name);
    const secondDisc = secondIdx >= 0 ? inv1Deck.splice(secondIdx, 1)[0] : inv1Deck.shift();
    discardSave.investigators[0].discard = [firstDisc, secondDisc];
    const olderDiscCardName = firstDisc.card.name;
    const topDiscCardName = secondDisc.card.name;
    const expectedDeckCount = inv1Deck.length;

    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, discardSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.waitForSelector('[data-testid="encounter-discard-btn"]');
    const discCountText = await page.locator('[data-testid="encounter-discard-count"]').innerText();
    if (discCountText.trim() !== "2") {
      throw new Error(`Expected encounter discard count 2, got: ${discCountText}`);
    }
    await page.click('[data-testid="encounter-discard-btn"]');
    await page.waitForSelector('[data-testid="encounter-discard-modal"]');
    await page.waitForSelector('[data-testid="encounter-discard-modal"] [data-testid="dialog-undo-btn"]');
    const discModalText = await page.locator('[data-testid="encounter-discard-modal"]').innerText();
    if (!discModalText.includes("Obscuring Fog") || !discModalText.includes("Ghoul Minion")) {
      throw new Error(`Encounter discard modal missing expected cards: ${discModalText}`);
    }
    if (discModalText.indexOf("Obscuring Fog") > discModalText.indexOf("Ghoul Minion")) {
      throw new Error(`Expected newest card (Obscuring Fog) before older card (Ghoul Minion): ${discModalText}`);
    }
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "13-encounter-discard-viewer.png") });
    await page.locator('[data-testid="encounter-discard-modal"] button:has-text("Obscuring Fog")').click();
    await page.waitForSelector('[data-testid="card-inspector-img"]');
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
    await page.locator('[data-testid="encounter-discard-modal"] button[aria-label="Close encounter discard pile"]').click();
    await page.waitForSelector('[data-testid="encounter-discard-modal"]', { state: "hidden" });
    console.log("[E2E] Verified Encounter Discard Pile viewer (count, newest-first order, card inspect).");

    // 13b. Verify Investigator Remaining Deck & Discard Pile viewer
    const deckBtnText = await page.locator('[data-testid="inv1-deck-btn"]').innerText();
    const invDiscBtnText = await page.locator('[data-testid="inv1-discard-btn"]').innerText();
    if (!deckBtnText.includes(`Deck ${expectedDeckCount}`)) {
      throw new Error(`Expected inv1-deck-btn to show "Deck ${expectedDeckCount}", got: ${deckBtnText}`);
    }
    if (!invDiscBtnText.includes("Discard 2")) {
      throw new Error(`Expected inv1-discard-btn to show "Discard 2", got: ${invDiscBtnText}`);
    }
    await page.click('[data-testid="inv1-deck-btn"]');
    await page.waitForSelector('[data-testid="investigator-pile-modal"]');
    await page.waitForSelector('[data-testid="investigator-pile-modal"] [data-testid="dialog-undo-btn"]');
    const invDeckModalText = await page.locator('[data-testid="investigator-pile-modal"]').innerText();
    if (!invDeckModalText.includes("Sorted alphabetically")) {
      throw new Error(`Expected alphabetical notice in investigator-pile-modal, got: ${invDeckModalText}`);
    }
    if (/modal/i.test(invDeckModalText)) {
      throw new Error(`Expected no "modal" wording in investigator-pile-modal, got: ${invDeckModalText}`);
    }
    const deckEntries = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('[data-testid="inv-deck-card"]')).map((el) => {
        const name = el.querySelector('[data-testid="inv-deck-card-name"]')?.textContent?.trim() || "";
        const qtyRaw = el.querySelector('[data-testid="inv-deck-qty"]')?.textContent?.trim() || "";
        const qty = qtyRaw.startsWith("×") ? Number(qtyRaw.slice(1)) : 1;
        return { name, qty };
      });
    });
    for (let i = 0; i < deckEntries.length - 1; i++) {
      if (deckEntries[i].name.localeCompare(deckEntries[i + 1].name) > 0) {
        throw new Error(`Expected remaining deck cards sorted alphabetically, found "${deckEntries[i].name}" before "${deckEntries[i + 1].name}"`);
      }
    }
    const totalShownDeck = deckEntries.reduce((s, e) => s + e.qty, 0);
    if (totalShownDeck !== expectedDeckCount) {
      throw new Error(`Expected remaining deck total ${expectedDeckCount}, got ${totalShownDeck}`);
    }
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "18-inv-deck-viewer.png") });
    // Inspect first card in deck & verify CardInspectorModal stacks above InvestigatorPileModal
    await page.locator('[data-testid="inv-deck-card-name"]').first().click();
    await page.waitForSelector('[data-testid="card-inspector-img"]');
    const zCheck = await page.evaluate(() => {
      const insp = document.querySelector('[data-testid="card-inspector-modal"]');
      const pileBackdrop = document.querySelector('[data-testid="investigator-pile-modal"]')?.parentElement;
      return {
        inspZ: insp ? Number(getComputedStyle(insp).zIndex) : 0,
        pileZ: pileBackdrop ? Number(getComputedStyle(pileBackdrop).zIndex) : 0,
      };
    });
    if (!(zCheck.inspZ > zCheck.pileZ)) {
      throw new Error(`Expected CardInspectorModal z-index (${zCheck.inspZ}) > InvestigatorPileModal z-index (${zCheck.pileZ})`);
    }
    // Escape closes inspector only, keeping pile dialog open
    await page.keyboard.press("Escape");
    await page.waitForSelector('[data-testid="card-inspector-modal"]', { state: "hidden" });
    await page.waitForSelector('[data-testid="investigator-pile-modal"]');
    // Switch to Discard Pile tab and verify newest-first order + Top badge
    await page.click('[data-testid="inv-pile-tab-discard"]');
    const firstDiscardCardText = await page.locator('[data-testid="inv-discard-card"]').first().innerText();
    if (!/\bTop\b/i.test(firstDiscardCardText) || !firstDiscardCardText.includes(topDiscCardName)) {
      throw new Error(`Expected top discard card "${topDiscCardName}" with Top badge, got: ${firstDiscardCardText}`);
    }
    const invDiscardModalText = await page.locator('[data-testid="investigator-pile-modal"]').innerText();
    if (olderDiscCardName !== topDiscCardName && invDiscardModalText.indexOf(topDiscCardName) > invDiscardModalText.indexOf(olderDiscCardName)) {
      throw new Error(`Expected newest discard "${topDiscCardName}" before older "${olderDiscCardName}"`);
    }
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "19-inv-discard-viewer.png") });
    await page.click('[data-testid="investigator-pile-modal"] button[aria-label="Close investigator pile viewer"]');
    await page.waitForSelector('[data-testid="investigator-pile-modal"]', { state: "hidden" });
    // Direct click on Discard button opens straight onto Discard Pile tab
    await page.click('[data-testid="inv1-discard-btn"]');
    await page.waitForSelector('[data-testid="investigator-pile-modal"]');
    const directDiscText = await page.locator('[data-testid="investigator-pile-modal"]').innerText();
    if (!directDiscText.includes("Discard Pile (2 cards)")) {
      throw new Error(`Expected direct Discard button to open "Discard Pile (2 cards)", got: ${directDiscText}`);
    }
    await page.keyboard.press("Escape");
    await page.waitForSelector('[data-testid="investigator-pile-modal"]', { state: "hidden" });
    console.log(`[E2E] Verified Investigator Remaining Deck (alphabetical, ${totalShownDeck} cards) & Discard Pile (${topDiscCardName} on top) viewers.`);

    // 14. Verify Popular Decks + Requested Deck #6515017 (Daniela Reyes) + Dunwich Legacy (Extracurricular Activity)
    await page.evaluate(() => localStorage.clear());
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="preset-daniela-rex"]');
    await page.waitForSelector('[data-testid="popular-deck-1-daniela-6515017"]');
    await page.click('[data-testid="preset-daniela-rex"]');
    await page.waitForSelector('[data-testid="deck-preview-1"]', { timeout: 30000 });
    await page.waitForSelector('[data-testid="deck-preview-2"]', { timeout: 30000 });
    const d1Preview = await page.locator('[data-testid="deck-preview-1"]').innerText();
    const d2Preview = await page.locator('[data-testid="deck-preview-2"]').innerText();
    if (!/Daniela Reyes/i.test(d1Preview) || !d1Preview.includes("#6515017")) {
      throw new Error(`Expected Daniela Reyes #6515017 in slot 1, got: ${d1Preview}`);
    }
    if (!/Rex Murphy/i.test(d2Preview)) {
      throw new Error(`Expected Rex Murphy in slot 2, got: ${d2Preview}`);
    }
    await page.click('[data-testid="campaign-btn-dwl"]');
    await page.waitForSelector('[data-testid="scenario-btn-extracurricular_activity"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "14-dunwich-daniela-setup.png"), fullPage: true });
    await page.click('[data-testid="start-campaign-btn"]');
    await page.waitForSelector('[data-testid="story-dismiss-btn"]');
    await page.click('[data-testid="story-dismiss-btn"]');
    await page.click('[data-testid="mulligan-submit-btn"]');
    await page.click('[data-testid="mulligan-submit-btn"]');
    await clearPhase();
    await page.waitForSelector('[data-testid="pick-turn-inv1"]');
    await page.click('[data-testid="pick-turn-inv1"]');
    await page.waitForSelector('[data-testid="location-02048"]'); // Miskatonic Quad
    const dwlBagText = await page.locator('button:has-text("Bag (")').innerText();
    if (!dwlBagText.includes("15")) {
      throw new Error(`Expected official Dunwich Standard bag size 15, got: ${dwlBagText}`);
    }
    const dwlOverflow = await page.evaluate(() => ({
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
    }));
    if (dwlOverflow.scrollW > dwlOverflow.innerW + 2) {
      throw new Error(`Horizontal overflow on Dunwich tabletop: ${JSON.stringify(dwlOverflow)}`);
    }
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "15-dunwich-extracurricular.png"), fullPage: true });
    console.log("[E2E] Verified Daniela Reyes #6515017 + Dunwich Legacy Extracurricular Activity tabletop.");

    // 15. Verify Official FFG PDF links in Rules dialog & dialog Undo buttons
    await page.click('button:has-text("Rules")');
    await page.waitForSelector('[data-testid="official-ffg-pdfs"]');
    await page.waitForSelector('[data-testid="rules-dialog"] [data-testid="dialog-undo-btn"]');
    const ffgLinks = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-testid="official-ffg-pdfs"] a')).map((a) => ({
        text: a.textContent?.trim() || "",
        href: a.getAttribute("href") || "",
      }))
    );
    const requiredPdfIds = [
      "ahc60_learn_to_play_web-1.pdf",
      "ahc60_rules_reference_eng-compressed.pdf",
      "Arkham-Grimoire-v1.1_web-1.pdf",
      "night_of_the_zealot_campaign_guide.pdf",
      "ahc66_campaign_guide_v6-compressed.pdf",
      "fantasyflightgames.com/en/products/arkham-horror-the-card-game/",
    ];
    for (const needle of requiredPdfIds) {
      if (!ffgLinks.some((l) => l.href.includes(needle))) {
        throw new Error(`Missing required FFG link containing "${needle}", got: ${JSON.stringify(ffgLinks)}`);
      }
    }
    await page.screenshot({ path: path.join(SHOT_DIR, "16-rules-ffg-pdfs.png") });
    await page.click('[data-testid="rules-dialog"] button[aria-label="Close rules reference"]');
    await page.waitForSelector('[data-testid="rules-dialog"]', { state: "hidden" });
    console.log("[E2E] Verified Official FFG PDF links and Undo button in Rules dialog.");

    // 16. Verify Acolyte (01169) empty-location spawn chooser + Undo button on Choose Option dialog
    const mmSpawnSave = JSON.parse(JSON.stringify(gatheringSave));
    mmSpawnSave.scenario.id = "arkham";
    mmSpawnSave.scenario.name = "The Midnight Masks";
    mmSpawnSave.scenario.header = "Scenario II";
    mmSpawnSave.phase = "mythos";
    mmSpawnSave.enemies = [];
    mmSpawnSave.locations = ["01125", "01132", "01134", "01129"].map((code, idx) => ({
      id: code,
      card: byCode[code],
      revealed: code === "01125",
      clues: code === "01134" ? 2 : 0,
      doom: 0,
      shroudModifier: 0,
      gridRow: idx < 2 ? 0 : 1,
      gridCol: idx % 2,
      attachments: [],
      usedThisGame: false,
      usedThisTurn: false,
      usedByInvIds: [],
    }));
    mmSpawnSave.investigators[0].locationId = "01125";
    mmSpawnSave.investigators[1].locationId = "01132";
    mmSpawnSave.pendingPrompt = {
      type: "choose_option",
      id: "e2e_ac_spawn",
      investigatorId: "inv1",
      title: "Spawn Location — Acolyte",
      body: "Acolyte (Spawn — Any empty location). Choose which location to spawn it at:",
      card: byCode["01169"],
      purpose: "choose_spawn_location",
      data: { card: byCode["01169"], invId: "inv1", isCultistDeck: false },
      continuation: { type: "none" },
      options: [
        { id: "01134", label: "Northside (Unrevealed)", description: "Unrevealed · 1 step away" },
        { id: "01129", label: "Miskatonic University (Unrevealed)", description: "Unrevealed · 1 step away" },
      ],
    };
    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, mmSpawnSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.waitForSelector('[data-testid="choose-option-modal"]');
    await page.waitForSelector('[data-testid="choose-option-modal"] [data-testid="dialog-undo-btn"]');
    await page.waitForSelector('[data-testid="choose-option-01134"]');
    await page.waitForSelector('[data-testid="choose-option-01129"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "17-acolyte-spawn-choice.png") });
    await page.click('[data-testid="choose-option-01134"]');
    await page.waitForSelector('[data-testid="location-01134"]');
    const northTextAfter = await page.locator('[data-testid="location-01134"]').innerText();
    if (!/Acolyte/i.test(northTextAfter) || !northTextAfter.includes("☠1")) {
      throw new Error(`Expected Acolyte with 1 doom at Northside (01134), got: ${northTextAfter}`);
    }
    console.log("[E2E] Verified Acolyte spawn location choice (Northside +1 doom) and Undo button presence.");

    // Verify Undo actually reverts from a non-skill-test dialog (Card Inspector!)
    await page.locator('[data-testid="location-01134"] button').first().click();
    await page.waitForSelector('[data-testid="card-inspector-modal"] [data-testid="dialog-undo-btn"]');
    const inspUndoEnabled = await page
      .locator('[data-testid="card-inspector-modal"] [data-testid="dialog-undo-btn"]')
      .isEnabled();
    if (!inspUndoEnabled) {
      throw new Error("Expected Undo button on Card Inspector to be enabled after choosing spawn location.");
    }
    await page.click('[data-testid="card-inspector-modal"] [data-testid="dialog-undo-btn"]');
    await page.waitForSelector('[data-testid="choose-option-modal"]');
    console.log("[E2E] Verified Undo inside Card Inspector reverted straight back to Acolyte spawn chooser.");

    // 17. Verify directed one-way connections (Lost in Time and Space) — SVG arrowheads + legend + strict Move targets
    const dwlCards = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "src/data/dunwichCards.json"), "utf8")
    );
    const dwlByCode = Object.fromEntries(dwlCards.map((c) => [c.code, c]));
    const ltsSave = JSON.parse(JSON.stringify(gatheringSave));
    ltsSave.scenario.id = "lost_in_time_and_space";
    ltsSave.scenario.name = "Lost in Time and Space";
    ltsSave.scenario.header = "Scenario VII";
    ltsSave.phase = "investigation";
    ltsSave.activeInvestigatorId = "inv1";
    ltsSave.pendingPrompt = null;
    ltsSave.promptQueue = [];
    ltsSave.phaseEvents = [];
    ltsSave.enemies = [];
    ltsSave.investigators[0].turnEnded = false;
    ltsSave.investigators[0].actionsRemaining = 3;
    ltsSave.locations = [
      { code: "02320", row: 1, col: 1 }, // Another Dimension (circle -> sq, di, tri)
      { code: "02324", row: 1, col: 0 }, // Tear Through Space (square -> di, tri)
      { code: "02325", row: 1, col: 2 }, // Prismatic Cascade (diamond -> sq, plus)
      { code: "02322", row: 0, col: 2 }, // Tear Through Time (crescent -> circle)
    ].map(({ code, row, col }) => ({
      id: code,
      card: dwlByCode[code],
      revealed: true,
      clues: 1,
      doom: 0,
      shroudModifier: 0,
      gridRow: row,
      gridCol: col,
      attachments: [],
      usedThisGame: false,
      usedThisTurn: false,
      usedByInvIds: [],
    }));
    // Place inv1 at Tear Through Space (02324): can move to Prismatic Cascade (02325), NOT back to Another Dimension (02320)
    ltsSave.investigators[0].locationId = "02324";
    ltsSave.investigators[1].locationId = "02320";
    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, ltsSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.waitForSelector('[data-testid="oneway-legend"]');
    await page.waitForSelector('[data-testid="edge-oneway-02320-02324"]');
    await page.waitForSelector('[data-testid="edge-oneway-02320-02325"]');
    await page.waitForSelector('[data-testid="edge-oneway-02322-02320"]');
    const anotherMoveFromTear = await page.locator('[data-testid="location-02320"] button:has-text("Move")').count();
    const prismaticMoveFromTear = await page.locator('[data-testid="location-02325"] button:has-text("Move")').count();
    if (anotherMoveFromTear !== 0 || prismaticMoveFromTear !== 1) {
      throw new Error(`Expected one-way Move enforcement from Tear Through Space: anotherMove=${anotherMoveFromTear}, prismaticMove=${prismaticMoveFromTear}`);
    }
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "20-oneway-connections.png"), fullPage: true });
    console.log("[E2E] Verified directed one-way connections (SVG arrowheads, legend, and strict Move targets).");

    // 18. Verify Laboratory Assistant (02020) reaction prompt (Draw 2 Cards / Skip) and +2 max hand size
    const labSave = JSON.parse(JSON.stringify(gatheringSave));
    labSave.phase = "investigation";
    labSave.activeInvestigatorId = "inv1";
    labSave.pendingPrompt = null;
    labSave.promptQueue = [];
    labSave.phaseEvents = [];
    labSave.enemies = [];
    labSave.investigators[0].turnEnded = false;
    labSave.investigators[0].actionsRemaining = 3;
    labSave.investigators[0].resources = 5;
    labSave.investigators[0].assets = [];
    labSave.investigators[0].hand = [
      {
        uid: "e2e_lab_asst",
        card: dwlByCode["02020"],
        ownerId: "inv1",
        controllerId: "inv1",
        exhausted: false,
        damage: 0,
        horror: 0,
        doom: 0,
        clues: 0,
        uses: 0,
        resources: 0,
        attachedByUids: [],
      },
    ];
    await page.evaluate((payload) => {
      localStorage.setItem("ark_coyfish_save_v1", JSON.stringify(payload));
    }, labSave);
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.click('button:has-text("Resume Campaign")');
    await clearPhase();
    await page.locator('[data-testid="inv-panel-inv1"] button:has-text("Play (2)")').click();
    await page.waitForSelector('[data-testid="choose-option-modal"]');
    await page.waitForSelector('[data-testid="choose-option-draw"]');
    await page.waitForSelector('[data-testid="choose-option-skip"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "21-lab-assistant-reaction.png") });
    await page.click('[data-testid="choose-option-draw"]');
    await page.waitForSelector('[data-testid="choose-option-modal"]', { state: "hidden" });
    const inv1TextAfterLab = await page.locator('[data-testid="inv-panel-inv1"]').innerText();
    if (!/2\/10 Cards/i.test(inv1TextAfterLab)) {
      throw new Error(`Expected inv1 hand divider to show "2/10 Cards" after Laboratory Assistant draw, got: ${inv1TextAfterLab.slice(-180)}`);
    }
    console.log("[E2E] Verified Laboratory Assistant reaction prompt (Draw 2 Cards / Skip) and 2/10 max hand size.");

    // Check errors
    console.log(`[E2E] Console errors: ${consoleErrors.length}, Page errors: ${pageErrors.length}, Failed requests: ${failedRequests.length}`);
    if (consoleErrors.length) console.log("Console errors:", consoleErrors);
    if (pageErrors.length) console.log("Page errors:", pageErrors);
    if (failedRequests.length) console.log("Failed requests:", failedRequests);

    if (pageErrors.length > 0) process.exit(1);
    if (consoleErrors.filter((e) => !e.includes("favicon")).length > 0) process.exit(1);
  } catch (err) {
    console.log(`[E2E ERROR STATE] Console errors: ${consoleErrors.length}, Page errors: ${pageErrors.length}, Failed requests: ${failedRequests.length}`);
    if (consoleErrors.length) console.log("Console errors:", consoleErrors);
    if (pageErrors.length) console.log("Page errors:", pageErrors);
    if (failedRequests.length) console.log("Failed requests:", failedRequests);
    throw err;
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error("[E2E FAILED]", err);
  process.exit(1);
});
