"""
Berlin Wohnung Auto-Replier
===========================
Main loop: scrapes WG-Gesucht every POLL_INTERVAL_MINUTES minutes,
sends the application message to new matching listings.

Usage:
    python main.py [--dry-run]

The --dry-run flag (or DRY_RUN=true in .env) scrapes + matches but never
submits the contact form. Run this for 24 hours before going live.
"""
import argparse
import asyncio
import logging
import os
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

import yaml
from dotenv import load_dotenv
from playwright.async_api import async_playwright

# Resolve project root regardless of CWD
ROOT = Path(__file__).parent
sys.path.insert(0, str(ROOT))

from src.dedupe import DedupeStore
from src.scraper import scrape_listings, scrape_listing_detail, login, CaptchaException
from src.messenger import send_message, CaptchaError
from src.claude_personalize import personalize_message
from src import telegram_notify as tg
from src import email_notify as em

load_dotenv()
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger(__name__)


# ── Config helpers ────────────────────────────────────────────────────────────

def load_config() -> dict:
    config_path = ROOT / "config.yaml"
    with open(config_path) as f:
        return yaml.safe_load(f)


def load_message_template(cfg: dict) -> str:
    # Try container path first, then local fallback
    candidates = [
        Path(cfg["message"]["template_path"]),
        ROOT.parent / "messages" / "message_bilingual.txt",
    ]
    for p in candidates:
        if p.exists():
            text = p.read_text(encoding="utf-8")
            phone = os.environ.get("PHONE_NUMBER", "[PHONE_PLACEHOLDER]")
            return text.replace("[PHONE_PLACEHOLDER]", phone)
    raise FileNotFoundError(f"Message template not found; tried: {candidates}")


def resolve_limits(cfg: dict) -> dict:
    return {
        "max_per_day": int(os.environ.get("MAX_MESSAGES_PER_DAY") or cfg["limits"]["max_messages_per_day"]),
        "min_between_s": cfg["limits"]["min_seconds_between_sends"],
        "max_age_hours": cfg["limits"]["max_listing_age_hours"],
        "captcha_pause_s": cfg["limits"]["captcha_pause_minutes"] * 60,
        "error_sleep_s": cfg["limits"]["error_sleep_minutes"] * 60,
    }


def is_dry_run(cfg: dict, args) -> bool:
    if args.dry_run:
        return True
    env_val = os.environ.get("DRY_RUN", "").lower()
    if env_val in ("true", "1", "yes"):
        return True
    return False


def is_blacklisted(text: str, blacklist: list[str]) -> bool:
    lower = (text or "").lower()
    return any(kw.lower() in lower for kw in blacklist)


def is_too_old(listing: dict, max_hours: int) -> bool:
    from datetime import datetime as dt, timedelta as td
    pub = listing.get("published_at")
    if not pub:
        return False
    if isinstance(pub, str):
        try:
            pub = dt.fromisoformat(pub)
        except Exception:
            return False
    age = dt.now() - pub
    return age > td(hours=max_hours)


# ── Core loop ─────────────────────────────────────────────────────────────────

async def process_listings(
    context,
    search_urls: list[dict],
    store: DedupeStore,
    message_template: str,
    cfg: dict,
    limits: dict,
    dry_run: bool,
    use_claude: bool,
) -> None:
    blacklist = cfg["filters"]["blacklist_keywords"]
    last_sent_time: float = 0.0

    for search in search_urls:
        log.info(f"Scraping: {search['name']}")
        try:
            listings = await scrape_listings(context, search["url"])
        except CaptchaException as e:
            tg.notify_captcha(search["url"])
            log.warning(f"CAPTCHA on {search['name']} — sleeping {limits['captcha_pause_s']}s")
            await asyncio.sleep(limits["captcha_pause_s"])
            continue
        except Exception as e:
            tg.notify_error(search["name"], str(e))
            log.error(f"Scrape error on {search['name']}: {e}")
            await asyncio.sleep(limits["error_sleep_s"])
            continue

        for listing in listings:
            listing_id = listing["id"]

            # Skip already seen
            if store.is_seen(listing_id):
                continue

            title_display = listing["title"] or f"Listing #{listing_id}"
            log.info(f"New listing: {title_display} — {listing['url']}")
            store.mark_seen(listing_id, listing["url"], title_display)

            # Age filter
            if is_too_old(listing, limits["max_age_hours"]):
                log.info(f"Skipping old listing (too old): {listing_id}")
                continue

            # Blacklist on title
            if is_blacklisted(listing["title"], blacklist):
                log.info(f"Blacklisted (title): {listing['title']}")
                continue

            # Daily cap check
            sent_today = store.messages_sent_today()
            if sent_today >= limits["max_per_day"]:
                tg.notify_daily_cap_reached(sent_today)
                log.warning(f"Daily cap reached ({sent_today}). Stopping.")
                return

            # Human delay
            since_last = time.time() - last_sent_time
            if last_sent_time and since_last < limits["min_between_s"]:
                sleep_s = limits["min_between_s"] - since_last
                log.info(f"Waiting {sleep_s:.0f}s between sends")
                await asyncio.sleep(sleep_s)

            # Fetch listing detail (optional — hard 40s timeout, never block on failure)
            detail = {"recipient_name": "", "description": "", "has_contact_form": True}
            try:
                detail = await asyncio.wait_for(
                    scrape_listing_detail(context, listing["url"]),
                    timeout=40,
                )
            except asyncio.TimeoutError:
                log.warning(f"Detail fetch timed out for {listing_id} — proceeding without")
            except CaptchaException:
                log.warning(f"CAPTCHA on detail page {listing_id} — proceeding without description")
                tg.notify_captcha(listing["url"])
            except Exception as e:
                log.warning(f"Could not fetch detail for {listing_id}: {e}")

            # Blacklist on description
            if is_blacklisted(detail["description"], blacklist):
                log.info(f"Blacklisted (description): {listing['title']}")
                continue

            # Personalize message
            message = message_template
            if use_claude and detail["description"]:
                message = personalize_message(listing_id, detail["description"], message_template)

            # Send (or dry-run log)
            if dry_run:
                log.info(f"[DRY-RUN] Would send to: {listing['title']} — {listing['url']}")
                tg.notify_applied(listing, dry_run=True)
                store.record_sent(listing_id, listing["url"], listing["title"], dry_run=True)
                last_sent_time = time.time()
                continue

            try:
                success = await asyncio.wait_for(
                    send_message(context, listing["url"], message, dry_run=False),
                    timeout=90,
                )
            except asyncio.TimeoutError:
                log.error(f"send_message timed out for {listing_id} — skipping")
                continue
            except CaptchaError:
                tg.notify_captcha(listing["url"])
                await asyncio.sleep(limits["captcha_pause_s"])
                continue
            except Exception as e:
                tg.notify_error("send_message", str(e))
                log.error(f"send_message exception: {e}")
                continue

            if success:
                store.record_sent(listing_id, listing["url"], listing["title"])
                tg.notify_applied(listing)
                em.notify_applied(listing, message)
                last_sent_time = time.time()
                log.info(f"✓ Applied: {listing['title']}")
            else:
                log.warning(f"Send failed for {listing_id}")


async def run(args):
    cfg = load_config()
    message_template = load_message_template(cfg)
    limits = resolve_limits(cfg)
    dry_run = is_dry_run(cfg, args)
    use_claude = (os.environ.get("USE_CLAUDE_PERSONALIZATION", "true").lower() not in ("false", "0", "no")
                  and cfg["message"].get("use_claude_personalization", True))

    db_path = os.environ.get("DB_PATH") or cfg.get("db_path") or "/data/seen.db"
    store = DedupeStore(db_path)

    poll_seconds = int(os.environ.get("POLL_INTERVAL_MINUTES") or cfg.get("limits", {}).get("poll_interval_minutes", 3)) * 60

    email = os.environ.get("WG_GESUCHT_EMAIL")
    password = os.environ.get("WG_GESUCHT_PASSWORD")
    if not email or not password:
        log.error("WG_GESUCHT_EMAIL / WG_GESUCHT_PASSWORD not set in .env")
        sys.exit(1)

    search_urls = cfg["wg_gesucht"]["search_urls"]

    mode_label = "DRY-RUN" if dry_run else "LIVE"
    log.info(f"=== Berlin Wohnung Auto-Replier starting [{mode_label}] ===")
    if dry_run:
        log.info("Dry-run mode: will NOT submit any messages. Check logs + Telegram alerts.")
    log.info(f"Daily cap: {limits['max_per_day']} | Poll: {poll_seconds // 60} min | Claude: {use_claude}")
    tg.send(f"🤖 Auto-replier started [{mode_label}] — polling every {poll_seconds // 60} min")

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True, args=["--no-sandbox"])
        context = await browser.new_context(
            user_agent="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
            locale="de-DE",
        )

        # Login
        log.info("Logging in to WG-Gesucht...")
        logged_in = await login(context, email, password)
        if not logged_in:
            tg.notify_error("Login", "Failed to log in to WG-Gesucht — check credentials")
            log.error("Login failed. Exiting.")
            await browser.close()
            sys.exit(1)
        log.info("Logged in successfully")

        # Main loop
        while True:
            try:
                await process_listings(
                    context,
                    search_urls,
                    store,
                    message_template,
                    cfg,
                    limits,
                    dry_run,
                    use_claude,
                )
            except Exception as e:
                tg.notify_error("Main loop", str(e))
                log.exception(f"Unexpected error in main loop: {e}")
                await asyncio.sleep(limits["error_sleep_s"])

            log.info(f"Sleeping {poll_seconds // 60} min until next poll...")
            await asyncio.sleep(poll_seconds)


def main():
    parser = argparse.ArgumentParser(description="Berlin Wohnung Auto-Replier")
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Scrape and match but do NOT send messages (overrides DRY_RUN env var)",
    )
    args = parser.parse_args()
    asyncio.run(run(args))


if __name__ == "__main__":
    main()
