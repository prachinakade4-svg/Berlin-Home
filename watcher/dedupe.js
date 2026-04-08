const Database = require("better-sqlite3");
const path = require("path");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "data", "watcher.db");

let db;

function initDb() {
  db = new Database(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS seen_listings (
      key        TEXT PRIMARY KEY,
      provider   TEXT,
      listing_id TEXT,
      url        TEXT,
      title      TEXT,
      seen_at    INTEGER DEFAULT (strftime('%s','now'))
    );
  `);
  console.log(`[watcher:dedupe] DB ready at ${DB_PATH}`);
}

function isSeen(key) {
  const row = db.prepare("SELECT 1 FROM seen_listings WHERE key = ?").get(key);
  return !!row;
}

function markSeen(key, listing) {
  const [provider, listingId] = key.split(":");
  db.prepare(`
    INSERT OR IGNORE INTO seen_listings (key, provider, listing_id, url, title)
    VALUES (?, ?, ?, ?, ?)
  `).run(key, provider, listingId, listing.url || "", listing.title || "");
}

module.exports = { initDb, isSeen, markSeen };
