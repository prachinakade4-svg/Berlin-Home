# Watcher

Node.js 20 service that polls 4 German rental sites every 3 minutes and sends new matches to Telegram.

## Sites monitored

| Site | Provider key |
|---|---|
| WG-Gesucht (WG-Zimmer + 1-Zimmer) | `wggesucht` |
| Kleinanzeigen.de | `kleinanzeigen` |
| ImmoScout24 | `immoscout` |
| Immowelt | `immowelt` |

## Configuration

Edit `conf.json` to update:
- `pollIntervalMinutes` — how often to poll (also overridden by `POLL_INTERVAL_MINUTES` env var)
- `blacklist` — keywords that cause a listing to be silently skipped
- `jobs` — list of search URLs per provider
- `maxListingAgeHours` — listings older than this are skipped (not notified)

## Running standalone

```bash
cd watcher
npm install
TELEGRAM_BOT_TOKEN=xxx TELEGRAM_CHAT_ID=yyy node index.js
```

## Updating filter URLs

To update price, size, districts — edit the `url` fields in `conf.json`.
- WG-Gesucht params: `ruf` (Miete von), `rut` (Miete bis), `sin` (Mindestgröße m²), `dein` (Einzugsdatum)
- Add `&stadtteile[]=<id>` for district filtering once you know the numeric IDs

## Scrapers

Each scraper in `scrapers/` returns an array of:
```js
{ id, url, title, price, size, district, publishedAt, description }
```

If a site changes its HTML, update the corresponding scraper's CSS selectors.
