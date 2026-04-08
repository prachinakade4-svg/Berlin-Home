"""
Telegram notifications for the auto-replier.
"""
import logging
import os
import requests

log = logging.getLogger(__name__)

TELEGRAM_API = "https://api.telegram.org"


def send(text: str, parse_mode: str = "HTML") -> bool:
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    chat_id = os.environ.get("TELEGRAM_CHAT_ID")

    if not token or not chat_id:
        log.warning("TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set — skipping notification")
        return False

    try:
        resp = requests.post(
            f"{TELEGRAM_API}/bot{token}/sendMessage",
            json={
                "chat_id": chat_id,
                "text": text,
                "parse_mode": parse_mode,
                "disable_web_page_preview": False,
            },
            timeout=10,
        )
        resp.raise_for_status()
        return True
    except Exception as e:
        log.error(f"Telegram send failed: {e}")
        return False


def notify_applied(listing: dict, dry_run: bool = False):
    prefix = "🔍 [DRY-RUN] Would apply to" if dry_run else "✅ Applied to"
    title = listing.get("title", "Unknown listing")
    url = listing.get("url", "")
    send(f"{prefix}: <b>{_esc(title)}</b>\n{url}")


def notify_error(context: str, detail: str):
    send(f"⚠️ Auto-replier error — <b>{_esc(context)}</b>\n<code>{_esc(detail)}</code>")


def notify_captcha(url: str):
    send(f"🔒 CAPTCHA detected — pausing for 1 hour.\nURL: {url}\n\nPlease solve manually if urgent.")


def notify_daily_cap_reached(count: int):
    send(f"🚫 Daily message cap reached ({count} messages). Resuming tomorrow.")


def _esc(text: str) -> str:
    return (text or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
