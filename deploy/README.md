# Deployment Guide — Hetzner CX22

## 1. Create the VPS

1. Log into [hetzner.com/cloud](https://console.hetzner.cloud/)
2. **New server** → Location: Nuremberg or Falkenstein → Image: **Ubuntu 24.04** → Type: **CX22** (~€4/month)
3. Add your SSH public key
4. Create server — note the IP address

## 2. Push your repo to GitHub (first time only)

```bash
cd berlin-wohnung-bot
git init
git add .
git commit -m "Initial commit"
git remote add origin git@github.com:YOU/berlin-wohnung-bot.git
git push -u origin main
```

## 3. SSH in and run setup

```bash
ssh root@<SERVER_IP>

# Set your repo URL, then run the bootstrap script
REPO_URL=https://github.com/YOU/berlin-wohnung-bot.git \
  bash <(curl -fsSL https://raw.githubusercontent.com/YOU/berlin-wohnung-bot/main/deploy/hetzner-setup.sh)
```

The script will:
- Install Docker + Compose
- Create a non-root `wohnung` user
- Enable `ufw` (SSH only) and `fail2ban`
- Clone the repo
- Pause for you to fill in `.env`
- Run `docker compose up -d`

## 4. Fill in `.env`

```bash
nano /home/wohnung/berlin-wohnung-bot/.env
```

Mandatory fields:

| Variable | Where to get it |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Create bot via [@BotFather](https://t.me/BotFather) |
| `TELEGRAM_CHAT_ID` | Message [@userinfobot](https://t.me/userinfobot) |
| `WG_GESUCHT_EMAIL` | Create a **dedicated** WG-Gesucht account |
| `WG_GESUCHT_PASSWORD` | Same account |
| `PHONE_NUMBER` | Your German mobile number (e.g. `151 23456789`) |
| `ANTHROPIC_API_KEY` | [console.anthropic.com](https://console.anthropic.com) |

## 5. Watch dry-run logs for 24 hours

```bash
cd /home/wohnung/berlin-wohnung-bot
docker compose logs -f
```

You should see lines like:
```
[DRY-RUN] Would send to: WG-Zimmer Kreuzberg — https://wg-gesucht.de/...
```

And receive Telegram alerts with 🔍 prefix.

## 6. Go live

Once you're satisfied the bot is finding the right listings:

```bash
# Edit .env
nano /home/wohnung/berlin-wohnung-bot/.env
# Change: DRY_RUN=false

# Restart only the auto-replier (watcher keeps running)
docker compose restart auto-replier
```

## Day-to-day operations

```bash
# View all logs
docker compose logs -f

# View only auto-replier
docker compose logs -f auto-replier

# View only watcher
docker compose logs -f watcher

# Stop everything
docker compose down

# Pull code updates and rebuild
git pull && docker compose up -d --build

# Check how many messages sent today
docker compose exec auto-replier sqlite3 /data/seen.db \
  "SELECT day, count FROM daily_counts ORDER BY day DESC LIMIT 7;"
```

## Updating filter criteria

- **Watcher:** edit `watcher/conf.json` → `url` fields → `docker compose restart watcher`
- **Auto-replier:** edit `auto-replier/config.yaml` → `docker compose restart auto-replier`
- **Message template:** edit `messages/message_bilingual.txt` — picked up on next restart

## Troubleshooting

| Symptom | Fix |
|---|---|
| No Telegram alerts | Check `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` — send a test message manually |
| "Login failed" in logs | Wrong WG-Gesucht credentials, or account flagged — check inbox for verification email |
| CAPTCHA alerts | Normal occasionally — bot pauses 1 h automatically. Too frequent = slow down |
| 0 listings found | Site changed HTML structure — update CSS selectors in `watcher/scrapers/` |
| High Claude API costs | Set `USE_CLAUDE_PERSONALIZATION=false` in `.env` |
