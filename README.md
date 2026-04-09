# Wohnung Bot

Self-hosted apartment hunting bot for German cities. Scrapes 5 major rental platforms every 3 minutes and sends new listings straight to your Telegram — filtered by price, size, and distance from your chosen location.

German rentals get 50+ applicants in the first hour. This bot makes sure you're one of the first.

```
WG-Gesucht ──┐
Kleinanzeigen ─┼──► Watcher (every 3 min) ──► filter ──► Telegram alert
ImmoScout24 ──┤       price · size · radius
Immowelt ─────┤
Immonet ──────┘

WG-Gesucht ───► Auto-replier ──► sends your message ──► Telegram confirmation
```

**Supported cities:** Berlin · Munich · Hamburg · Cologne · Frankfurt · Stuttgart  
**Supported listing types:** Apartments · WG rooms · Sublets (Untermiete) · Temporary (Zwischenmiete)

---

## Requirements

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) — the only thing you need to install
- A Telegram account
- [Node.js v18+](https://nodejs.org) — only needed to run the setup wizard

---

## Quick Start

### 1. Get the code

```bash
git clone https://github.com/YOUR_USERNAME/wohnung-bot.git
cd wohnung-bot
```

> No Git? Download the ZIP from GitHub and extract it.

---

### 2. Create a Telegram bot

1. Open Telegram → search **@BotFather** → send `/newbot`
2. Follow the prompts and copy the **bot token** (looks like `123456:ABCdef...`)
3. Search for your new bot in Telegram and press **Start**
4. Message **@userinfobot** — it replies with your **Chat ID**

---

### 3. Run the setup wizard

```bash
node setup.js
```

The wizard walks you through:

| Prompt | Example |
|---|---|
| Telegram Bot Token | `123456:ABCdef...` |
| Telegram Chat ID | `987654321` |
| City | `1` (Berlin) |
| Search center | press Enter for city's main station |
| Search radius | `3` km |
| Min / max rent | `500` / `1000` €/month |
| Min size | `12` m² |
| Rooms | `1` – `2` |
| Blacklist keywords | press Enter for sensible defaults |

It writes `.env` and `watcher/conf.json` automatically.

---

### 4. Start the bot

**Windows:**
```powershell
docker-compose up -d --build
```

**Mac / Linux:**
```bash
docker compose up -d --build
```

---

### 5. Verify it's working

```bash
docker-compose logs -f watcher
```

On first start you'll see a **silent catchup pass** — all current listings are recorded but no notifications are sent. This prevents a flood of hundreds of old ads on startup. Notifications begin from the second poll (~3 minutes later).

```
[watcher] Poll cycle starting (catchup — no notifications)
[watcher][WG-Gesucht WG-Zimmer] Found 24 listings
...
[watcher] Catchup done — notifications enabled from next cycle
[watcher] Poll cycle starting — 2024-...
[watcher] Notified: 1-Zimmer in Mitte, 650€
```

---

## Manual Setup (no Node.js needed)

### 1. Create `.env` in the project root

```
TELEGRAM_BOT_TOKEN=123456:ABCdef...
TELEGRAM_CHAT_ID=987654321
```

### 2. Edit `watcher/conf.json`

```json
{
  "pollIntervalMinutes": 3,
  "center": { "lat": 52.5251, "lng": 13.3694 },
  "radiusKm": 3,
  "blacklist": ["WBS", "Tauschwohnung", "Gewerbe"],
  "jobs": [
    {
      "name": "WG-Gesucht WG-Zimmer",
      "provider": "wggesucht",
      "url": "https://www.wg-gesucht.de/wg-zimmer-in-Berlin.8.0.1.0.html?noDeact=1&min_rent=500&rent_range=500%3B1000&min_size=12"
    }
  ]
}
```

### 3. Start

```
docker-compose up -d --build
```

---

## Configuration Reference

### `watcher/conf.json`

| Key | Type | Description |
|---|---|---|
| `pollIntervalMinutes` | number | How often to check for new listings (default: `3`) |
| `center.lat` / `center.lng` | number | Your target location coordinates |
| `radiusKm` | number | Max distance from center — listings further away are skipped |
| `blacklist` | string[] | Listings containing any of these words are ignored |
| `jobs` | array | One entry per platform/search URL |

### Job object

| Key | Description |
|---|---|
| `name` | Shown in Telegram messages |
| `provider` | `wggesucht` · `immoscout` · `kleinanzeigen` · `immowelt` · `immonet` |
| `url` | Search URL from the platform — set your filters on the site, copy the URL |

### How to get a custom search URL

1. Go to the platform (e.g. immobilienscout24.de)
2. Set your filters using their search UI (city, price, size, rooms)
3. Copy the URL from the browser address bar
4. Paste it as the `url` value in the job

> After running the wizard, open each URL from `conf.json` in your browser to confirm results appear before starting the bot.

---

## How filtering works

Each listing goes through these checks before a notification is sent:

1. **Already seen?** → skipped (stored in a local SQLite database that survives restarts)
2. **Blacklisted?** → skipped if title or description contains a blacklist keyword
3. **Within radius?** → skipped if the listing's district is known and further than `radiusKm` from `center`
4. **Catchup mode?** → silently skipped on the first poll after startup (prevents flood)

> The radius check works best when the platform returns a specific neighborhood name. If only the city name is returned, the listing passes through — the URL-level price/size filters are the primary guard in that case.

---

## Auto-replier (optional)

The `auto-replier` service automatically sends your message to WG-Gesucht listings using headless Chromium. It runs in **dry-run mode by default** — it logs what it would send without touching any forms.

**Before enabling:**
1. Watch the dry-run logs for 24 hours: `docker-compose logs -f auto-replier`
2. Check the logged listings look correct
3. Edit `.env` → set `DRY_RUN=false` → `docker-compose restart auto-replier`

**Built-in guardrails:**
- Max 30 messages/day
- Min 90 seconds between sends (human-like pacing)
- CAPTCHA detected → Telegram alert + 1-hour pause
- Optional Claude AI personalization of the opening line

**Configure your message:** edit `messages/message_bilingual.txt`

---

## Managing the bot

| Task | Command |
|---|---|
| Start | `docker-compose up -d --build` |
| Stop | `docker-compose down` |
| View live logs | `docker-compose logs -f watcher` |
| Restart after config change | `docker-compose restart watcher` |
| Restart auto-replier | `docker-compose restart auto-replier` |

### Updating search filters

Edit `watcher/conf.json` (or re-run `node setup.js`), then:
```bash
docker-compose restart watcher
```

---

## Project structure

```
wohnung-bot/
├── setup.js                  ← Setup wizard
├── docker-compose.yml
├── .env                      ← Your secrets (created by setup.js)
├── watcher/
│   ├── index.js              ← Polling loop + filtering
│   ├── conf.json             ← Search config (created by setup.js)
│   ├── dedupe.js             ← Seen-listing tracker (SQLite)
│   ├── telegram.js           ← Telegram sender
│   └── scrapers/
│       ├── wggesucht.js
│       ├── immoscout.js
│       ├── kleinanzeigen.js
│       ├── immowelt.js
│       └── immonet.js
├── auto-replier/             ← Auto-apply to WG-Gesucht (optional)
└── messages/
    └── message_bilingual.txt ← Your application message template
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| No Telegram notifications | Check token and chat ID in `.env`; make sure you pressed Start on your bot |
| Got flooded with notifications on startup | Already fixed — catchup mode handles this on restart |
| 0 listings found by a scraper | Open the job URL in your browser to check it returns results; the site may have changed its HTML |
| "Login failed" in auto-replier | Wrong WG-Gesucht credentials or unverified account |
| CAPTCHA alerts from auto-replier | Normal occasionally — bot auto-pauses 1 h |
| Docker build fails | Run `docker-compose version` — needs Compose v2+ |

---

## Cost

Running on a small VPS (e.g. Hetzner CX22, ~€4/month):

| Item | Cost |
|---|---|
| Server | ~€4/month |
| Claude API (auto-replier personalization, optional) | ~€1–2/month |
| **Total** | **~€5–6/month** |

The bot itself is free. You only pay for the server.

---

## Legal note

Web scraping and automated messaging may conflict with the platforms' Terms of Service. The auto-replier uses a dedicated account (not your main one), keeps volume conservative (30 messages/day max), and adds human-like delays. The watcher is read-only and lower risk.

**Use responsibly. Review dry-run output before going live.**
