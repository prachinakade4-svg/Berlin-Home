"""
WG-Gesucht listing scraper using Playwright (headless Chromium).

Scrapes the search results page and returns a list of listing dicts.
Does NOT send messages — that's messenger.py's job.
"""
import logging
import re
from datetime import datetime, timedelta
from typing import Optional

from playwright.async_api import Page, BrowserContext

log = logging.getLogger(__name__)

BASE_URL = "https://www.wg-gesucht.de"

# ── Login ──────────────────────────────────────────────────────────────────────

async def login(context: BrowserContext, email: str, password: str) -> bool:
    """Log into WG-Gesucht. Returns True on success."""
    page = await context.new_page()
    try:
        await page.goto(f"{BASE_URL}/", wait_until="domcontentloaded", timeout=30_000)

        # Accept cookies if banner appears
        try:
            await page.click("button#cmpbntyestxt, button[data-cmp-ab='1']", timeout=5_000)
        except Exception:
            pass

        # Navigate to login form
        await page.goto(f"{BASE_URL}/einloggen-und-registrieren.html", wait_until="domcontentloaded", timeout=30_000)

        # Fill credentials
        await page.fill("input[name='login_email_username'], #login_email_username", email)
        await page.fill("input[name='login_password'], #login_password", password)
        await page.click("button[type='submit'], input[type='submit'], #login_submit")

        await page.wait_for_load_state("domcontentloaded", timeout=15_000)

        # Check for CAPTCHA
        if await _has_captcha(page):
            log.warning("CAPTCHA detected on login page")
            await page.close()
            return False

        # Verify login success by checking for logout link or user avatar
        logged_in = await page.query_selector("a[href*='ausloggen'], a[href*='logout'], .user-menu") is not None
        if not logged_in:
            log.error("Login failed — no logout link found after submit")
        await page.close()
        return logged_in

    except Exception as e:
        log.error(f"Login error: {e}")
        await page.close()
        return False


async def _has_captcha(page: Page) -> bool:
    return (
        await page.query_selector("iframe[src*='recaptcha'], iframe[src*='captcha'], .g-recaptcha") is not None
    )


# ── Search results scraper ─────────────────────────────────────────────────────

async def scrape_listings(context: BrowserContext, search_url: str) -> list[dict]:
    """
    Scrape a WG-Gesucht search results page.
    Returns list of dicts: {id, url, title, price, size, district, published_at, description}
    """
    page = await context.new_page()
    listings = []
    try:
        await page.goto(search_url, wait_until="domcontentloaded", timeout=30_000)

        if await _has_captcha(page):
            log.warning("CAPTCHA detected on search page")
            await page.close()
            raise CaptchaException("CAPTCHA on search results page")

        # Extract listing cards
        cards = await page.query_selector_all(".wgg_card, .offer_list_item, [id^='liste-'], article.listenansicht")

        for card in cards:
            try:
                listing = await _parse_card(page, card)
                if listing:
                    listings.append(listing)
            except Exception as e:
                log.debug(f"Card parse error: {e}")
                continue

        log.info(f"Scraped {len(listings)} listings from {search_url}")
    except CaptchaException:
        raise
    except Exception as e:
        log.error(f"scrape_listings error: {e}")
    finally:
        await page.close()

    return listings


async def _parse_card(page: Page, card) -> Optional[dict]:
    # Try to get the href to extract listing ID
    link = await card.query_selector("a[href*='.html']")
    if not link:
        return None

    href = await link.get_attribute("href") or ""
    id_match = re.search(r"\.(\d+)\.html", href)
    if not id_match:
        return None

    listing_id = id_match.group(1)
    full_url = href if href.startswith("http") else f"{BASE_URL}{href}"

    # Title
    title_el = await card.query_selector("h3, .headline-list-view, .list-details-panel-title")
    title = (await title_el.inner_text()).strip() if title_el else ""

    # Price
    price_el = await card.query_selector(".detail-size-price-desc, .col-xs-3.text-right, [class*='price']")
    price_text = (await price_el.inner_text()).strip() if price_el else ""
    price = _parse_price(price_text)

    # Size
    size_el = await card.query_selector("[class*='detail-size'], .list-details-size")
    size_text = (await size_el.inner_text()).strip() if size_el else ""
    size = _parse_size(size_text)

    # District / address
    addr_el = await card.query_selector(".list-details-panel-address, .col-xs-11 .text-muted")
    district = (await addr_el.inner_text()).strip() if addr_el else ""

    # Published date
    date_el = await card.query_selector(".noprint.text-muted, .col-xs-1, [class*='date']")
    date_text = (await date_el.inner_text()).strip() if date_el else ""
    published_at = _parse_relative_date(date_text)

    return {
        "id": listing_id,
        "url": full_url,
        "title": title,
        "price": price,
        "size": size,
        "district": district,
        "published_at": published_at,
        "description": "",
    }


# ── Listing detail page ────────────────────────────────────────────────────────

async def scrape_listing_detail(context: BrowserContext, listing_url: str) -> dict:
    """
    Open a listing page and extract: recipient name, description text, contact form selector.
    Returns dict: {recipient_name, description, has_contact_form}
    """
    page = await context.new_page()
    try:
        await page.goto(listing_url, wait_until="domcontentloaded", timeout=30_000)

        if await _has_captcha(page):
            await page.close()
            raise CaptchaException("CAPTCHA on listing detail page")

        # Recipient name
        name_el = await page.query_selector(".rhs_profile_info strong, .profile_owner_name, [class*='contact-name']")
        recipient_name = (await name_el.inner_text()).strip() if name_el else ""

        # Description text
        desc_el = await page.query_selector("#ad_description_text, .freitext, [id*='description']")
        description = (await desc_el.inner_text()).strip() if desc_el else ""

        # Check contact form presence
        has_contact_form = await page.query_selector(
            "textarea[name='message'], #message, .contact_form textarea"
        ) is not None

        return {
            "recipient_name": recipient_name,
            "description": description,
            "has_contact_form": has_contact_form,
        }
    except CaptchaException:
        raise
    except Exception as e:
        log.error(f"scrape_listing_detail error for {listing_url}: {e}")
        return {"recipient_name": "", "description": "", "has_contact_form": False}
    finally:
        await page.close()


# ── Helpers ───────────────────────────────────────────────────────────────────

def _parse_price(text: str) -> Optional[float]:
    m = re.search(r"([\d.,]+)\s*€", text)
    if not m:
        return None
    return float(m.group(1).replace(".", "").replace(",", "."))


def _parse_size(text: str) -> Optional[int]:
    m = re.search(r"(\d+)\s*m²", text)
    return int(m.group(1)) if m else None


def _parse_relative_date(text: str) -> datetime:
    now = datetime.now()
    text_lower = text.lower()

    min_match = re.search(r"vor\s+(\d+)\s+min", text_lower)
    if min_match:
        return now - timedelta(minutes=int(min_match.group(1)))

    hr_match = re.search(r"vor\s+(\d+)\s+std", text_lower)
    if hr_match:
        return now - timedelta(hours=int(hr_match.group(1)))

    if "heute" in text_lower:
        return now.replace(hour=0, minute=0, second=0)

    return now  # Unknown — treat as fresh


class CaptchaException(Exception):
    pass
