"""
Sends the application message to a WG-Gesucht listing via Playwright.

WG-Gesucht flow:
  1. Click "Nachricht senden" link on the listing page
  2. This opens a conversation page / modal with a textarea
  3. Fill textarea and submit
"""
import logging
from playwright.async_api import BrowserContext, TimeoutError as PlaywrightTimeout

log = logging.getLogger(__name__)

BASE_URL = "https://www.wg-gesucht.de"


async def send_message(
    context: BrowserContext,
    listing_url: str,
    message_text: str,
    dry_run: bool = True,
) -> bool:
    page = await context.new_page()
    try:
        log.info(f"[send] Loading listing page: {listing_url}")
        await page.goto(listing_url, wait_until="domcontentloaded", timeout=25_000)
        log.info(f"[send] Page loaded. URL: {page.url}")

        # Dismiss CMP if it appears
        for sel in ["a.cmpboxbtnyes", ".cmptxt_btn_yes"]:
            try:
                await page.click(sel, timeout=2_000)
                await page.wait_for_timeout(500)
                break
            except Exception:
                pass

        if await _has_captcha(page):
            await page.close()
            raise CaptchaError("CAPTCHA on listing page")

        # Find the "Nachricht senden" contact link
        contact_href = await _find_contact_href(page)
        log.info(f"[send] Contact href: {contact_href!r}")

        if not contact_href:
            log.warning(f"[send] No contact link found on {listing_url}")
            await page.close()
            return False

        if dry_run:
            log.info(f"[DRY-RUN] Would navigate to contact: {contact_href}")
            await page.close()
            return True

        # Navigate to the conversation/contact page
        if contact_href.startswith("http"):
            full_url = contact_href
        else:
            full_url = f"{BASE_URL}{contact_href}"

        log.info(f"[send] Navigating to: {full_url}")
        await page.goto(full_url, wait_until="domcontentloaded", timeout=25_000)
        await page.wait_for_timeout(2000)
        log.info(f"[send] Conversation page loaded. URL: {page.url}")

        # Dismiss CMP again
        for sel in ["a.cmpboxbtnyes", ".cmptxt_btn_yes"]:
            try:
                await page.click(sel, timeout=2_000)
                await page.wait_for_timeout(500)
                break
            except Exception:
                pass

        # Find textarea
        textarea = await _find_textarea(page)
        if not textarea:
            log.warning(f"[send] No textarea found on {page.url}")
            await page.close()
            return False

        log.info("[send] Textarea found. Filling message...")
        await textarea.click()
        await textarea.fill(message_text)

        # Find send button
        send_btn = await _find_send_button(page)
        if not send_btn:
            log.warning(f"[send] No send button found on {page.url}")
            await page.close()
            return False

        log.info("[send] Clicking send button...")
        await send_btn.click()
        await page.wait_for_timeout(3000)

        log.info(f"[send] Message submitted to {listing_url}")
        await page.close()
        return True

    except CaptchaError:
        raise
    except PlaywrightTimeout as e:
        log.error(f"[send] Timeout: {e}")
        try:
            await page.close()
        except Exception:
            pass
        return False
    except Exception as e:
        log.error(f"[send] Error on {listing_url}: {e}")
        try:
            await page.close()
        except Exception:
            pass
        return False


async def _find_contact_href(page) -> str:
    """Find the href of the 'Nachricht senden' contact link. Returns '' if not found."""
    # Try specific selectors first
    for sel in [
        "a.btn-contact-landlord",
        "#send_message_button",
        "a[class*='btn'][href*='senden']",
        "a[href*='kontaktanfrage']",
        "a[href*='nachrichten'][href*='anzeige']",
    ]:
        el = await page.query_selector(sel)
        if el:
            href = await el.get_attribute("href") or ""
            if href and href != "/nachrichten.html":
                return href

    # Fallback: find any 'a' with nachricht + not the inbox link
    links = await page.query_selector_all("a[href*='nachricht'], a[href*='kontakt']")
    for link in links:
        href = (await link.get_attribute("href") or "").strip()
        text = (await link.inner_text() or "").strip().lower()
        # Skip the general inbox link
        if href in ("/nachrichten.html", f"{BASE_URL}/nachrichten.html"):
            continue
        if "senden" in text or "nachricht" in text or "kontakt" in text:
            return href

    return ""


async def _find_textarea(page) -> object:
    """Find the message textarea. Returns element or None."""
    for sel in [
        "textarea#message_input",
        "textarea[name='message_input']",
        "textarea[name='message']",
        "textarea[placeholder*='Nachricht']",
        "textarea[placeholder*='nachricht']",
        ".conversation-compose textarea",
        "#compose_message textarea",
        "textarea",
    ]:
        try:
            await page.wait_for_selector(sel, state="visible", timeout=4_000)
            el = await page.query_selector(sel)
            if el:
                return el
        except Exception:
            pass
    return None


async def _find_send_button(page) -> object:
    """Find the send button. Returns element or None."""
    for sel in [
        "button:has-text('Senden')",
        "button:has-text('senden')",
        "button[type='submit']",
        "input[type='submit']",
        "#send_message_btn",
        "button[class*='send']",
    ]:
        try:
            el = await page.query_selector(sel)
            if el and await el.is_visible():
                return el
        except Exception:
            pass
    return None


async def _has_captcha(page) -> bool:
    return await page.query_selector(
        "iframe[src*='recaptcha'], iframe[src*='captcha'], .g-recaptcha"
    ) is not None


class CaptchaError(Exception):
    pass
