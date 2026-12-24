import http2 from "node:http2";
import fs from "node:fs";
import path from "node:path";

const PACKS = ["dwl", "tmm", "tece", "bota", "uau", "wda", "litas"];
const OUT_PATH = path.resolve(process.cwd(), "src/data/dunwichCards.json");

let session = null;

function getSession() {
  if (!session || session.closed || session.destroyed) {
    session = http2.connect("https://arkhamdb.com");
    session.on("error", () => {
      session = null;
    });
    session.on("close", () => {
      session = null;
    });
  }
  return session;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchPackJson(packCode) {
  let reqPath = `/api/public/cards/${packCode}.json?encounter=1`;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const client = getSession();
      const res = await new Promise((resolve, reject) => {
        const req = client.request({
          ":path": reqPath,
          "user-agent": "ark-coyfish/1.0",
          accept: "application/json",
        });
        let status = 0;
        let location = "";
        const chunks = [];
        req.on("response", (headers) => {
          status = Number(headers[":status"] ?? 0);
          location = String(headers.location ?? "");
        });
        req.on("data", (d) => chunks.push(d));
        req.on("end", () => {
          resolve({ status, location, body: Buffer.concat(chunks).toString("utf8") });
        });
        req.on("error", reject);
        req.setTimeout(25000, () => {
          req.close();
          reject(new Error(`timeout fetching ${packCode}`));
        });
        req.end();
      });

      if (res.status >= 300 && res.status < 400 && res.location) {
        if (res.location.startsWith("http")) {
          const u = new URL(res.location);
          reqPath = `${u.pathname}${u.search}`;
        } else {
          reqPath = res.location;
        }
        continue;
      }

      if (res.status === 200) {
        const parsed = JSON.parse(res.body);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
        throw new Error(`Pack ${packCode} returned empty or non-array JSON`);
      }

      throw new Error(`Pack ${packCode} returned HTTP ${res.status}`);
    } catch (err) {
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
      console.warn(`Attempt ${attempt + 1} failed for ${packCode}: ${err.message}`);
      await sleep(500 * (attempt + 1));
    }
  }
  throw new Error(`Failed to fetch pack ${packCode} after 5 attempts`);
}

function normalizeCard(raw) {
  return {
    code: raw.code,
    canonicalCode: raw.duplicate_of_code || raw.code,
    name: raw.name,
    subname: raw.subname ?? null,
    faction_code: raw.faction_code || "neutral",
    faction2_code: raw.faction2_code || null,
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
    is_unique: Boolean(raw.is_unique),
    permanent: Boolean(raw.permanent),
    double_sided: Boolean(raw.double_sided),
    deck_limit: raw.deck_limit ?? null,
    imagesrc: raw.imagesrc ?? null,
    backimagesrc: raw.backimagesrc ?? null,
    linked_to_code: raw.linked_to_code ?? null,
    restrictions: raw.restrictions ?? null,
    deck_requirements: raw.deck_requirements ?? null,
    deck_options: raw.deck_options ?? null,
  };
}

async function main() {
  const byCode = new Map();
  for (const pack of PACKS) {
    console.log(`Fetching ${pack}...`);
    const rawCards = await fetchPackJson(pack);
    console.log(`  -> ${rawCards.length} cards`);
    for (const raw of rawCards) {
      if (raw?.code) {
        byCode.set(raw.code, normalizeCard(raw));
      }
    }
    await sleep(150);
  }
  if (session) {
    try {
      session.close();
    } catch {
      // ignore
    }
  }
  const all = [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
  const counts = {};
  for (const c of all) counts[c.pack_code] = (counts[c.pack_code] || 0) + 1;
  for (const pack of PACKS) {
    if (!counts[pack]) {
      throw new Error(`Missing cards for pack ${pack}! Aborting.`);
    }
  }
  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(all, null, 2) + "\n", "utf8");
  console.log(`Wrote ${all.length} Dunwich Legacy cards to ${OUT_PATH}`);
  console.log("Pack counts:", counts);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
