# Berlin Wohnung Bot

Automated Berlin apartment hunting: watches 4 German rental sites 24/7, sends Telegram alerts for new matches, and auto-applies to WG-Gesucht listings within ~60 seconds of them going live.

Berlin rentals get 50+ applicants in the first hour — this bot makes sure you're one of the first.

```
[WG-Gesucht]  ──┐
[Kleinanzeigen] ─┼──► Watcher (3 min) ───► Telegram alert
[ImmoScout24]  ──┤
[Immowelt]     ──┘

[WG-Gesucht]  ───► Auto-replier (3 min) ──► Sends message ───► Telegram confirmation
                                          └──► SQLite dedupe
```

---

## Quickstart

```bash
git clone https://github.com/YOU/berlin-wohnung-bot.git
cd berlin-wohnung-bot
cp .env.example .env
nano .env          # fill in your secrets — see .env.example for docs
docker compose up -d
docker compose logs -f
```

Within 5 minutes you'll see Telegram alerts for real Berlin listings. The auto-replier starts in **dry-run mode** — it logs what it *would* send without touching any forms.

---

## Architecture

### Watcher (`watcher/` — Node.js 20)

Polls 4 sites every 3 minutes using `axios` + `cheerio`. For each new listing:
- Checks against SQLite dedupe store
- Filters by blacklist keywords
- Skips listings older than 6 hours
- Pushes a Telegram alert with title, price, size, district, and URL

**Sites:** WG-Gesucht (WG-Zimmer + 1-Zimmer), Kleinanzeigen, ImmoScout24, Immowelt

### Auto-replier (`auto-replier/` — Python 3.11 + Playwright)

Polls WG-Gesucht search results every 3 minutes using headless Chromium:
1. Logs in with your WG-Gesucht credentials
2. Scrapes new listings → deduplicates via SQLite
3. Opens each listing, checks blacklist keywords in description
4. Optionally personalizes the opening line with Claude (`claude-sonnet-4-6`)
5. Submits the contact form with your bilingual message
6. Sends a Telegram confirmation

**Guardrails baked in:**
- Hard cap: 30 messages/day
- Min 90 seconds between sends (looks human)
- Listings older than 6 hours are skipped
- CAPTCHA → Telegram alert + 1-hour pause
- Playwright error → alert + 10-minute retry

---

## Configuration

### Filter criteria (`watcher/conf.json` + `auto-replier/config.yaml`)

| Field | Current value |
|---|---|
| City | Berlin |
| Move-in | 1 June 2026 (±1 week) |
| Rent (warm) | €400–€800 |
| Min size | 12 m² |
| Type | WG-Zimmer, 1-Zimmer, Zwischenmiete |
| Districts | Mitte, Kreuzberg, Friedrichshain, Prenzlauer Berg, Neukölln, Wedding, Moabit |
| Blacklist | WBS, Studenten only, nur Frauen 25, Tauschwohnung, Nachmieter gesucht ab sofort |

To update filter URLs, edit the `url` fields in `watcher/conf.json` and `auto-replier/config.yaml`, then `docker compose restart`.

### Message template (`messages/message_bilingual.txt`)

The bot sends this verbatim. `[PHONE_PLACEHOLDER]` is replaced at runtime with `PHONE_NUMBER` from `.env`.

If `USE_CLAUDE_PERSONALIZATION=true`, Claude rewrites only the **opening greeting line** to reference one specific detail from the listing. The rest of the message is unchanged.

---

## How to update

**Filter criteria:**
```bash
nano watcher/conf.json            # update search URLs
nano auto-replier/config.yaml     # update filters and blacklist
docker compose restart
```

**Message:**
```bash
nano messages/message_bilingual.txt
docker compose restart auto-replier
```

**View logs:**
```bash
docker compose logs -f              # both services
docker compose logs -f auto-replier # just auto-replier
docker compose logs -f watcher      # just watcher
```

**Stop / restart:**
```bash
docker compose down         # stop
docker compose up -d        # start
docker compose restart      # restart all
docker compose restart auto-replier   # restart just auto-replier
```

---

## Manual test plan (before going live)

1. **Run `DRY_RUN=true` for 24 hours** — default in `.env.example`
2. Verify Telegram alerts arrive from the watcher (🏠 messages)
3. Verify auto-replier logs `[DRY-RUN] Would send to:` lines
4. Inspect 5 of those logged messages by hand — check title, URL, district
5. If Claude personalization is on, verify the opening line sounds natural
6. Flip to live: edit `.env` → `DRY_RUN=false` → `docker compose restart auto-replier`

**Tests:**
```bash
cd auto-replier
pip install pytest
python -m pytest tests/test_dedupe.py -v
```

---

## Deployment

See [deploy/README.md](deploy/README.md) for full step-by-step instructions.

**TL;DR:**
1. Create Hetzner CX22 VPS (~€4/month, Ubuntu 24.04)
2. SSH in: `REPO_URL=... bash <(curl -fsSL .../deploy/hetzner-setup.sh)`
3. Fill `.env`, watch logs for 24 h, flip `DRY_RUN=false`

---

## Cost

| Item | Cost |
|---|---|
| Hetzner CX22 VPS | ~€4/month |
| Claude API (personalization) | ~€1–2/month at 30 msg/day |
| **Total** | **~€5–6/month** |

---

## ⚠️ Legal note

WG-Gesucht's Terms of Service prohibit automated messaging. This bot uses a **dedicated account** (not your main one), keeps message volume conservative (30/day max), and adds human-like delays (90s+ between sends). You accept the risk of account suspension. The watcher (read-only scraping) is lower risk but technically still against ToS on some sites.

**Use at your own risk. Don't be a spammer. Review the dry-run output before going live.**

---

## Troubleshooting

| Problem | Fix |
|---|---|
| No Telegram alerts | Verify `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`; make sure you've started a conversation with the bot |
| "Login failed" | Wrong WG-Gesucht credentials or account not verified — check email inbox |
| CAPTCHA alerts | Normal occasionally — bot auto-pauses 1 h. If constant, slow poll interval |
| 0 listings found | Site changed HTML structure — update CSS selectors in `watcher/scrapers/` |
| `ModuleNotFoundError` | Run `pip install -r requirements.txt` and `playwright install chromium` |
| Docker build fails | Check Docker version: `docker compose version` — needs Compose v2 |
