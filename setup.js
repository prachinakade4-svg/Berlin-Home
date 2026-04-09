#!/usr/bin/env node
/**
 * Interactive setup script for Wohnung Bot
 * Run: node setup.js
 */
const readline = require("readline");
const fs = require("fs");
const path = require("path");

const CITIES = {
  "1": {
    name: "Berlin",
    wgSlug: "Berlin", wgId: "8",
    kaSlug: "berlin", kaCode: "l3331",
    isPath: "berlin/berlin",
    iwSlug: "berlin",
    inId: "109764",
    center: { lat: 52.5251, lng: 13.3694 },
    centerName: "Berlin Hauptbahnhof",
  },
  "2": {
    name: "Munich",
    wgSlug: "Muenchen", wgId: "90",
    kaSlug: "muenchen", kaCode: "l6411",
    isPath: "bayern/muenchen",
    iwSlug: "muenchen",
    inId: "109568",
    center: { lat: 48.1402, lng: 11.5582 },
    centerName: "Munich Hauptbahnhof",
  },
  "3": {
    name: "Hamburg",
    wgSlug: "Hamburg", wgId: "55",
    kaSlug: "hamburg", kaCode: "l9409",
    isPath: "hamburg/hamburg",
    iwSlug: "hamburg",
    inId: "109538",
    center: { lat: 53.5530, lng: 10.0062 },
    centerName: "Hamburg Hauptbahnhof",
  },
  "4": {
    name: "Cologne",
    wgSlug: "Koeln", wgId: "73",
    kaSlug: "koeln", kaCode: "l6356",
    isPath: "nordrhein_westfalen/koeln",
    iwSlug: "koeln",
    inId: "109356",
    center: { lat: 50.9433, lng: 6.9586 },
    centerName: "Cologne Hauptbahnhof",
  },
  "5": {
    name: "Frankfurt",
    wgSlug: "Frankfurt-am-Main", wgId: "41",
    kaSlug: "frankfurt-am-main", kaCode: "l3314",
    isPath: "hessen/frankfurt_am_main",
    iwSlug: "frankfurt-am-main",
    inId: "109399",
    center: { lat: 50.1071, lng: 8.6636 },
    centerName: "Frankfurt Hauptbahnhof",
  },
  "6": {
    name: "Stuttgart",
    wgSlug: "Stuttgart", wgId: "124",
    kaSlug: "stuttgart", kaCode: "l9162",
    isPath: "baden-wuerttemberg/stuttgart",
    iwSlug: "stuttgart",
    inId: "110015",
    center: { lat: 48.7841, lng: 9.1824 },
    centerName: "Stuttgart Hauptbahnhof",
  },
};

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

function ask(question, defaultVal) {
  return new Promise((resolve) => {
    const hint = defaultVal !== undefined ? ` [${defaultVal}]` : "";
    rl.question(`${question}${hint}: `, (answer) => {
      resolve(answer.trim() || (defaultVal !== undefined ? String(defaultVal) : ""));
    });
  });
}

function buildJobs(city, minPrice, maxPrice, minSize, minRooms, maxRooms) {
  const { wgSlug, wgId, kaSlug, kaCode, isPath, iwSlug, inId } = city;
  const wgBase = "https://www.wg-gesucht.de";
  const wgParams = `noDeact=1&min_rent=${minPrice}&rent_range=${minPrice}%3B${maxPrice}&min_size=${minSize}`;

  return [
    {
      name: "WG-Gesucht WG-Zimmer",
      provider: "wggesucht",
      url: `${wgBase}/wg-zimmer-in-${wgSlug}.${wgId}.0.1.0.html?${wgParams}`,
    },
    {
      name: "WG-Gesucht 1-Zimmer",
      provider: "wggesucht",
      url: `${wgBase}/1-zimmer-wohnungen-in-${wgSlug}.${wgId}.1.1.0.html?${wgParams}`,
    },
    {
      name: "WG-Gesucht Zwischenmiete",
      provider: "wggesucht",
      url: `${wgBase}/wg-zimmer-in-${wgSlug}.${wgId}.0.1.0.html?${wgParams}&filter_short_term=1`,
    },
    {
      name: "WG-Gesucht Untermiete",
      provider: "wggesucht",
      url: `${wgBase}/untermiete-in-${wgSlug}.${wgId}.2.1.0.html?${wgParams}`,
    },
    {
      name: "ImmoScout24",
      provider: "immoscout",
      url: `https://www.immobilienscout24.de/Suche/de/${isPath}/wohnung-mieten?priceto=${maxPrice}.0&pricefrom=${minPrice}.0&numberofrooms=${minRooms}.0-${maxRooms}.0&livingspace=${minSize}.0-&pagenumber=1`,
    },
    {
      name: "ImmoScout24 Zwischenmiete",
      provider: "immoscout",
      url: `https://www.immobilienscout24.de/Suche/de/${isPath}/wohnung-mieten?priceto=${maxPrice}.0&pricefrom=${minPrice}.0&numberofrooms=${minRooms}.0-${maxRooms}.0&livingspace=${minSize}.0-&entgegenEntgeltlicheUeberlassung=TEMPORARY&pagenumber=1`,
    },
    {
      name: "Kleinanzeigen",
      provider: "kleinanzeigen",
      url: `https://www.kleinanzeigen.de/s-wohnung-mieten/${kaSlug}/anzeige:angebote/preis:${minPrice}:${maxPrice}/k0${kaCode}r25`,
    },
    {
      name: "Kleinanzeigen Untermiete",
      provider: "kleinanzeigen",
      url: `https://www.kleinanzeigen.de/s-untermiete-wg/${kaSlug}/anzeige:angebote/preis:${minPrice}:${maxPrice}/k0${kaCode}`,
    },
    {
      name: "Immowelt",
      provider: "immowelt",
      url: `https://www.immowelt.de/suche/${iwSlug}/wohnungen/mieten?rooms=${minRooms}-${maxRooms}&pricefrom=${minPrice}&priceto=${maxPrice}&livingspace=${minSize}-`,
    },
    {
      name: "Immonet",
      provider: "immonet",
      url: `https://www.immonet.de/immobiliensuche/list.html?objecttype=1&listsize=27&topflags=0&pageoffset=1&sortby=19&city=${inId}&district=0&zipcode=&RadiusKm=0&equipments=0&priceto=${maxPrice}&pricefrom=${minPrice}&livingspacefrom=${minSize}&roomsfrom=${minRooms}&roomsto=${maxRooms}`,
    },
  ];
}

async function main() {
  console.log("\n╔══════════════════════════════════╗");
  console.log("║     Wohnung Bot — Setup Wizard   ║");
  console.log("╚══════════════════════════════════╝\n");

  // ── Step 1: Telegram ────────────────────────────────────────────────────────
  console.log("Step 1 — Telegram credentials");
  console.log("  › Open Telegram and message @BotFather → /newbot → copy the token");
  console.log("  › Then message @userinfobot to get your Chat ID\n");
  const botToken = await ask("  Telegram Bot Token");
  if (!botToken.includes(":")) {
    console.warn("  ⚠ That doesn't look like a valid token (expected format: 123456:ABC...)");
  }
  const chatId = await ask("  Telegram Chat ID");
  console.log();

  // ── Step 2: City ────────────────────────────────────────────────────────────
  console.log("Step 2 — City");
  Object.entries(CITIES).forEach(([k, c]) => console.log(`  ${k}. ${c.name}`));
  const cityChoice = await ask("  Choose city", "1");
  const city = CITIES[cityChoice] || CITIES["1"];
  console.log(`  → ${city.name} selected\n`);

  // ── Step 3: Search center ───────────────────────────────────────────────────
  console.log(`Step 3 — Search center (default: ${city.centerName})`);
  console.log("  To use a custom point: open Google Maps, right-click any location,");
  console.log("  and the coordinates appear at the top of the menu.\n");
  const useCustom = (await ask("  Use a custom center point? (y/n)", "n")).toLowerCase() === "y";
  let center = city.center;
  if (useCustom) {
    const lat = parseFloat(await ask("  Latitude  (e.g. 52.5200)"));
    const lng = parseFloat(await ask("  Longitude (e.g. 13.4050)"));
    center = { lat, lng };
  }

  // ── Step 4: Radius ──────────────────────────────────────────────────────────
  console.log();
  const radiusKm = parseFloat(await ask("Step 4 — Search radius in km", 3));

  // ── Step 5: Price ───────────────────────────────────────────────────────────
  console.log();
  console.log("Step 5 — Price range (€/month)");
  const minPrice = parseInt(await ask("  Minimum rent", 500));
  const maxPrice = parseInt(await ask("  Maximum rent", 1000));

  // ── Step 6: Apartment requirements ─────────────────────────────────────────
  console.log();
  console.log("Step 6 — Apartment requirements");
  const minSize  = parseInt(await ask("  Minimum size (m²)", 12));
  const minRooms = parseFloat(await ask("  Minimum rooms", 1));
  const maxRooms = parseFloat(await ask("  Maximum rooms", 2));

  // ── Step 7: Blacklist ───────────────────────────────────────────────────────
  console.log();
  console.log("Step 7 — Blacklist keywords (listings containing these are ignored)");
  console.log('  Press Enter to use defaults, or type comma-separated keywords.');
  const defaultBlacklist = [
    "WBS", "Wohnberechtigungsschein", "Tauschwohnung",
    "Gewerbe", "Büro", "Laden", "Lager",
  ];
  console.log(`  Defaults: ${defaultBlacklist.join(", ")}`);
  const blInput = await ask("  Keywords", "");
  const blacklist = blInput
    ? blInput.split(",").map((s) => s.trim()).filter(Boolean)
    : defaultBlacklist;

  // ── Summary ─────────────────────────────────────────────────────────────────
  console.log("\n┌─────────────── Summary ───────────────┐");
  console.log(`  City:      ${city.name}`);
  console.log(`  Center:    ${center.lat}, ${center.lng}`);
  console.log(`  Radius:    ${radiusKm} km`);
  console.log(`  Price:     €${minPrice} – €${maxPrice} / month`);
  console.log(`  Size:      ≥ ${minSize} m²`);
  console.log(`  Rooms:     ${minRooms} – ${maxRooms}`);
  console.log(`  Blacklist: ${blacklist.join(", ")}`);
  console.log("└───────────────────────────────────────┘");

  const confirm = (await ask("\nWrite config files and continue? (y/n)", "y")).toLowerCase();
  if (confirm !== "y") {
    console.log("Aborted — no files written.");
    rl.close();
    return;
  }

  // ── Write .env ──────────────────────────────────────────────────────────────
  const envPath = path.join(__dirname, ".env");
  // Preserve any extra vars already in .env
  let existing = {};
  if (fs.existsSync(envPath)) {
    fs.readFileSync(envPath, "utf-8").split("\n").forEach((line) => {
      const [k, ...v] = line.split("=");
      if (k && v.length) existing[k.trim()] = v.join("=").trim();
    });
  }
  existing["TELEGRAM_BOT_TOKEN"] = botToken;
  existing["TELEGRAM_CHAT_ID"] = chatId;
  const envContent = Object.entries(existing).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  fs.writeFileSync(envPath, envContent);
  console.log("\n✓ .env written");

  // ── Write watcher/conf.json ─────────────────────────────────────────────────
  const conf = {
    pollIntervalMinutes: 3,
    center,
    radiusKm,
    blacklist,
    jobs: buildJobs(city, minPrice, maxPrice, minSize, minRooms, maxRooms),
  };
  fs.writeFileSync(
    path.join(__dirname, "watcher", "conf.json"),
    JSON.stringify(conf, null, 2)
  );
  console.log("✓ watcher/conf.json written");

  console.log("\n════════════════════════════════════════");
  console.log("  Setup complete! Here's what to do next:");
  console.log("════════════════════════════════════════");
  console.log("\n  1. Make sure Docker Desktop is running");
  console.log("\n  2. Start the bot:");
  console.log("       docker-compose up -d --build");
  console.log("\n  3. Check logs to confirm it's working:");
  console.log("       docker-compose logs -f watcher");
  console.log("\n  4. The first poll is silent (catchup mode).");
  console.log("     Real notifications start from the second cycle (~3 min).");
  console.log("\n  Tip: To verify the search URLs are returning results,");
  console.log("  open each URL from watcher/conf.json in your browser.\n");

  rl.close();
}

main().catch((err) => {
  console.error("\nSetup error:", err.message);
  rl.close();
  process.exit(1);
});
