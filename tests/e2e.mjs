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
    await page.click('[data-testid="story-dismiss-btn"]');

    // Mulligan inv1 (select 2 cards -> review new draws -> continue) & inv2 (keep all 5)
    await page.waitForSelector('[data-testid="mulligan-modal"]');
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

    // Choose turn order -> peek board behind modal -> pick Roland
    await page.waitForSelector('[data-testid="choose-turn-modal"]');
    await page.click('[data-testid="toggle-peek-board-btn"]');
    await page.waitForSelector('[data-testid="choose-turn-peek-bar"]');
    await page.waitForSelector('[data-testid="location-01111"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "01d-choose-turn-peek.png"), fullPage: true });
    await page.click('[data-testid="pick-turn-inv1"]');
    await page.waitForSelector('[data-testid="location-01111"]');
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "02-gathering-tabletop.png"), fullPage: true });
    console.log("[E2E] Entered The Gathering tabletop.");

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
    await page.click('[data-testid="skill-test-close-btn"]');
    console.log("[E2E] Completed Investigate skill test.");

    // 4. Verify localStorage persistence across reload!
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector('button:has-text("Resume Campaign")', { timeout: 10000 });
    await page.click('button:has-text("Resume Campaign")');
    await page.waitForSelector('[data-testid="round-badge"]');
    console.log("[E2E] Verified localStorage save & Resume Campaign.");

    // 5. End turns through Enemy + Upkeep into Round 2 Mythos!
    for (let i = 0; i < 6; i++) {
      if (await page.locator('[data-testid="inv1-end-turn"]').isEnabled({ timeout: 500 }).catch(() => false)) {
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
    await page.click('[data-testid="pick-turn-inv1"]');
    await page.waitForSelector('[data-testid="location-01125"]'); // Rivertown
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "04-midnight-masks-map.png"), fullPage: true });
    console.log("[E2E] Verified Scenario II: The Midnight Masks map with Agnes & Rex.");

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
    await waitForImages();
    await page.screenshot({ path: path.join(SHOT_DIR, "05-devourer-below-map.png"), fullPage: true });
    console.log(`[E2E] Verified Scenario III: The Devourer Below (${bagText}, ${woodsCount} Arkham Woods).`);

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
