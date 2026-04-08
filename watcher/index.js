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
};

const conf = JSON.parse(
  fs.readFileSync(path.join(__dirname, "conf.json"), "utf-8")
);

const POLL_MS =
  (parseInt(process.env.POLL_INTERVAL_MINUTES) || conf.pollIntervalMinutes || 3) *
  60_000;
const MAX_AGE_HOURS = conf.maxListingAgeHours || 6;
const BLACKLIST = conf.blacklist || [];

function isBlacklisted(text) {
  const lower = (text || "").toLowerCase();
  return BLACKLIST.some((kw) => lower.includes(kw.toLowerCase()));
}

function isTooOld(listing) {
  if (!listing.publishedAt) return false;
  const ageMs = Date.now() - new Date(listing.publishedAt).getTime();
  return ageMs > MAX_AGE_HOURS * 3_600_000;
}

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
    if (isTooOld(listing)) {
      markSeen(key, listing);
      continue;
    }
    if (isBlacklisted(listing.title) || isBlacklisted(listing.description)) {
      console.log(`[watcher] Skipping blacklisted: ${listing.title}`);
      markSeen(key, listing);
      continue;
    }

    markSeen(key, listing);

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

  return `${header}\n*${escapeMarkdown(title)}*\n${escapeMarkdown(details)}\n${listing.url}`;
}

function escapeMarkdown(text) {
  return (text || "").replace(/[_*[\]()~`>#+=|{}.!-]/g, "\\$&");
}

async function runAllJobs() {
  console.log(`[watcher] Poll cycle starting — ${new Date().toISOString()}`);
  for (const job of conf.jobs) {
    await runJob(job);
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
