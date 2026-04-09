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

        # Navigate to login form directly
        await page.goto(f"{BASE_URL}/einloggen-und-registrieren.html", wait_until="domcontentloaded", timeout=30_000)
        await page.wait_for_timeout(2000)

        # Accept GDPR/cookie consent (consentmanager.net CMP used by WG-Gesucht)
        for selector in [
            "a.cmpboxbtnyes",           # consentmanager "Akzeptieren" button
            "span#cmpbntyestxt",        # consentmanager accept span
            ".cmptxt_btn_yes",          # consentmanager accept link
            "#accept_gdpr_policies_btn",
            "#accept_mandatory_gdpr",
            "button#cmpbntyestxt",
            ".cmp-intro_acceptAll",
            "button[aria-label*='Akzeptieren']",
        ]:
            try:
                await page.click(selector, timeout=3_000)
                log.debug(f"Clicked cookie consent: {selector}")
                await page.wait_for_timeout(1500)
                break
            except Exception:
                continue

        # Fill and submit login form via JavaScript (bypasses visibility/tab restrictions)
        filled = await page.evaluate(f"""
            () => {{
                const emailEl = document.querySelector('#login_email_username');
                const passEl  = document.querySelector('#login_password');
                const submitEl = document.querySelector('#login_submit');
                if (!emailEl || !passEl || !submitEl) return false;
                // Make the form section visible in case it is in a hidden tab
                let el = emailEl;
                while (el && el !== document.body) {{
                    if (el.style.display === 'none') el.style.display = 'block';
                    if (el.style.visibility === 'hidden') el.style.visibility = 'visible';
                    el = el.parentElement;
                }}
                // Set values and trigger React/native events
                const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
                nativeInputValueSetter.call(emailEl, {repr(email)});
                emailEl.dispatchEvent(new Event('input', {{bubbles: true}}));
                nativeInputValueSetter.call(passEl, {repr(password)});
                passEl.dispatchEvent(new Event('input', {{bubbles: true}}));
                submitEl.click();
                return true;
            }}
        """)
        log.debug(f"JS form fill result: {filled}")

        await page.wait_for_load_state("domcontentloaded", timeout=15_000)

        # Check for CAPTCHA
        if await _has_captcha(page):
            log.warning("CAPTCHA detected on login page")
            await page.close()
            return False

        # Wait for AJAX login to complete
        await page.wait_for_timeout(3000)

        # Verify login: WG-Gesucht fires ajax/sessions.php?action=login
        # After success it redirects to 404 (for the login page) — that's actually a success indicator.
        # Check by navigating to the home page and looking for user session.
        await page.goto(f"{BASE_URL}/", wait_until="domcontentloaded", timeout=20_000)
        await page.wait_for_timeout(2000)

        current_url = page.url
        logged_in = (
            await page.query_selector("a[href*='ausloggen'], a[href*='logout'], .user-menu, #user_menu, [class*='user-nav'], [class*='logged-in']") is not None
            or await page.query_selector("[href*='mein-wg-gesucht'], [href*='profil'], .profile-link") is not None
        )
        if not logged_in:
            # Check cookies for session token
            cookies = await context.cookies()
            session_cookies = [c for c in cookies if "sess" in c["name"].lower() or "logged" in c["name"].lower() or "user" in c["name"].lower()]
            logged_in = len(session_cookies) > 0
            if session_cookies:
                log.debug(f"Session cookies found: {[c['name'] for c in session_cookies]}")
        if not logged_in:
            log.error(f"Login failed — no session indicators found. URL: {current_url}")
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

        # Check contact form or message button presence
        has_contact_form = await page.query_selector(
            "textarea[name='message'], #message, .contact_form textarea, "
            "a[href*='nachricht'], a[href*='kontakt'], .btn_contact_landlord, "
            "#send_message_button, [class*='contact'], [class*='nachricht']"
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
