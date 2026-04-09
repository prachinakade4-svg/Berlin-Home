require("dotenv").config();
const fs = require("fs");
const path = require("path");

const { initDb, isSeen, markSeen } = require("./dedupe");
const { sendTelegram } = require("./telegram");

const scrapers = {
  wggesucht: require("./scrapers/wggesucht"),
  kleinanzeigen: require("./scrapers/kleinanzeigen"),
  immoscout: require("./scrapers/immoscout"),
  immowelt: require("./scrapers/immowelt"),
  immonet: require("./scrapers/immonet"),
};

const conf = JSON.parse(
  fs.readFileSync(path.join(__dirname, "conf.json"), "utf-8")
);

const POLL_MS =
  (parseInt(process.env.POLL_INTERVAL_MINUTES) || conf.pollIntervalMinutes || 3) *
  60_000;
const BLACKLIST = conf.blacklist || [];
const CENTER = conf.center || { lat: 52.5251, lng: 13.3694 }; // Berlin Hauptbahnhof
const RADIUS_KM = conf.radiusKm || 5;

// Approximate center coordinates for Berlin districts/neighborhoods
const DISTRICT_COORDS = {
  "mitte":           [52.5200, 13.4050],
  "moabit":          [52.5370, 13.3400],
  "tiergarten":      [52.5145, 13.3600],
  "hansaviertel":    [52.5200, 13.3400],
  "wedding":         [52.5510, 13.3650],
  "gesundbrunnen":   [52.5490, 13.3880],
  "prenzlauer berg": [52.5380, 13.4140],
  "pankow":          [52.5660, 13.4020],
  "weißensee":       [52.5560, 13.4650],
  "friedrichshain":  [52.5160, 13.4540],
  "kreuzberg":       [52.4990, 13.4030],
  "neukölln":        [52.4810, 13.4320],
  "tempelhof":       [52.4700, 13.3840],
  "schöneberg":      [52.4870, 13.3500],
  "wilmersdorf":     [52.4870, 13.3300],
  "charlottenburg":  [52.5159, 13.3030],
  "spandau":         [52.5350, 13.1990],
  "reinickendorf":   [52.5760, 13.3330],
  "steglitz":        [52.4600, 13.3200],
  "zehlendorf":      [52.4330, 13.2590],
  "lichtenberg":     [52.5130, 13.5020],
  "treptow":         [52.4880, 13.4650],
  "köpenick":        [52.4550, 13.5800],
  "marzahn":         [52.5410, 13.5570],
  "hellersdorf":     [52.5310, 13.6010],
  "rummelsburg":     [52.5050, 13.4970],
};

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isBlacklisted(text) {
  const lower = (text || "").toLowerCase();
  return BLACKLIST.some((kw) => lower.includes(kw.toLowerCase()));
}

function isWithinRadius(listing) {
  const raw = (listing.district || "").toLowerCase().trim();

  // No location at all — allow through (can't filter)
  if (!raw) return true;

  // Generic "berlin" with no neighborhood detail — allow through but log
  if (raw === "berlin") {
    console.log(`[watcher] No district detail for "${listing.title}" — allowing`);
    return true;
  }

  for (const [name, [lat, lng]] of Object.entries(DISTRICT_COORDS)) {
    if (raw.includes(name)) {
      const dist = haversineKm(CENTER.lat, CENTER.lng, lat, lng);
      const ok = dist <= RADIUS_KM;
      if (!ok) console.log(`[watcher] ${name} is ${dist.toFixed(1)}km from Hbf — skipping`);
      return ok;
    }
  }

  // District name not in map (e.g. street address, PLZ) — allow through
  return true;
}

// On first startup, silently mark all existing listings as seen (no notifications).
// This prevents a flood of 100s of "new" listings from historical data.
let isCatchingUp = true;

async function runJob(job) {
  const scraper = scrapers[job.provider];
  if (!scraper) {
    console.error(`[watcher] Unknown provider: ${job.provider}`);
    return;
  }

  let listings;
  try {
    listings = await scraper.scrape(job.url);
  } catch (err) {
    console.error(`[watcher][${job.name}] Scrape error:`, err.message);
    await sendTelegram(
      `⚠️ Watcher scrape error on *${job.name}*:\n${err.message}`
    );
    return;
  }

  console.log(`[watcher][${job.name}] Found ${listings.length} listings`);

  for (const listing of listings) {
    const key = `${job.provider}:${listing.id}`;

    if (isSeen(key)) continue;

    // Always mark seen so we don't revisit
    markSeen(key, listing);

    // During catchup (first poll cycle), silently record without notifying
    if (isCatchingUp) continue;

    if (isBlacklisted(listing.title) || isBlacklisted(listing.description)) {
      console.log(`[watcher] Skipping blacklisted: ${listing.title}`);
      continue;
    }
    if (!isWithinRadius(listing)) {
      console.log(`[watcher] Skipping out-of-radius (${listing.district}): ${listing.title}`);
      continue;
    }

    const msg = formatTelegramMessage(job.name, listing);
    await sendTelegram(msg);
    console.log(`[watcher] Notified: ${listing.title}`);
  }
}

function formatTelegramMessage(jobName, listing) {
  const price = listing.price ? `€${listing.price}` : "Preis unbekannt";
  const size = listing.size ? `${listing.size} m²` : "";
  const district = listing.district || "";

  const header = `🏠 *Neues Inserat* — ${jobName}`;
  const title = listing.title || "Kein Titel";
  const details = [price, size, district].filter(Boolean).join(" · ");

  return `${header}\n<b>${escapeHtml(title)}</b>\n${escapeHtml(details)}\n${listing.url}`;
}

function escapeHtml(text) {
  return (text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function runAllJobs() {
  console.log(`[watcher] Poll cycle starting${isCatchingUp ? " (catchup — no notifications)" : ""} — ${new Date().toISOString()}`);
  for (const job of conf.jobs) {
    await runJob(job);
  }
  if (isCatchingUp) {
    isCatchingUp = false;
    console.log("[watcher] Catchup done — notifications enabled from next cycle");
  }
  console.log(`[watcher] Poll cycle done`);
}

async function main() {
  console.log("[watcher] Starting Berlin Wohnung Watcher");
  initDb();

  const missing = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"].filter(
    (k) => !process.env[k]
  );
  if (missing.length) {
    console.error(`[watcher] Missing env vars: ${missing.join(", ")}`);
    process.exit(1);
  }

  // Run immediately, then on interval
  await runAllJobs();
  setInterval(runAllJobs, POLL_MS);
}

main().catch((err) => {
  console.error("[watcher] Fatal:", err);
  process.exit(1);
});
