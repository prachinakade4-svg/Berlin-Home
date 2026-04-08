"""
Sends the application message to a WG-Gesucht listing via Playwright.
"""
import logging
import asyncio
import re
from typing import Optional

from playwright.async_api import BrowserContext, TimeoutError as PlaywrightTimeout

log = logging.getLogger(__name__)

BASE_URL = "https://www.wg-gesucht.de"


async def send_message(
    context: BrowserContext,
    listing_url: str,
    message_text: str,
    dry_run: bool = True,
) -> bool:
    """
    Navigate to the listing's contact form and submit the message.

    Returns True on success, False on failure.
    If dry_run=True, fills the form but does NOT click submit.
    """
    page = await context.new_page()
    try:
        await page.goto(listing_url, wait_until="domcontentloaded", timeout=30_000)

        # Check for CAPTCHA
        if await _has_captcha(page):
            log.warning(f"CAPTCHA detected on {listing_url}")
            await page.close()
            raise CaptchaError("CAPTCHA on listing page")

        # Look for the "Nachricht senden" button or direct contact form
        sent = await _try_inline_form(page, message_text, dry_run)
        if not sent:
            sent = await _try_contact_button(page, message_text, dry_run)

        if dry_run:
            log.info(f"[DRY-RUN] Would have sent message to {listing_url}")
            return True

        if sent:
            log.info(f"Message sent to {listing_url}")
        else:
            log.warning(f"Could not find contact form at {listing_url}")

        return sent

    except CaptchaError:
        raise
    except PlaywrightTimeout as e:
        log.error(f"Timeout on {listing_url}: {e}")
        return False
    except Exception as e:
        log.error(f"send_message error on {listing_url}: {e}")
        return False
    finally:
        await page.close()


async def _try_inline_form(page, message_text: str, dry_run: bool) -> bool:
    """Try the inline contact form if it's visible on the page."""
    textarea = await page.query_selector(
        "textarea[name='message'], #message_input, .contact_form textarea, textarea[placeholder*='Nachricht']"
    )
    if not textarea:
        return False

    await textarea.click()
    await textarea.fill(message_text)
    log.debug("Filled inline contact form textarea")

    if dry_run:
        return True

    # Submit button
    submit_btn = await page.query_selector(
        "button[type='submit'][class*='send'], input[type='submit'], .contact_form button[type='submit']"
    )
    if not submit_btn:
        log.warning("Inline form found but no submit button located")
        return False

    await submit_btn.click()
    await page.wait_for_load_state("domcontentloaded", timeout=15_000)

    # Confirm success — look for confirmation text
    success = await page.query_selector(".alert-success, [class*='success'], [class*='confirmation']") is not None
    return success


async def _try_contact_button(page, message_text: str, dry_run: bool) -> bool:
    """Click the 'Nachricht senden' button, then fill the modal/new page."""
    btn = await page.query_selector(
        "a[href*='kontakt'], a[href*='contact'], button[class*='contact'], "
        "a[class*='contact'], a[href*='nachricht'], .btn_contact_landlord"
    )
    if not btn:
        return False

    await btn.click()

    try:
        # Wait for modal or page navigation
        await page.wait_for_selector(
            "textarea[name='message'], #message, .modal textarea",
            timeout=8_000,
        )
    except PlaywrightTimeout:
        return False

    textarea = await page.query_selector("textarea[name='message'], #message, .modal textarea")
    if not textarea:
        return False

    await textarea.fill(message_text)
    log.debug("Filled contact button modal textarea")

    if dry_run:
        return True

    submit_btn = await page.query_selector(
        "button[type='submit'], .modal button[type='submit'], input[type='submit']"
    )
    if not submit_btn:
        return False

    await submit_btn.click()
    await page.wait_for_load_state("domcontentloaded", timeout=15_000)

    success = await page.query_selector(".alert-success, [class*='success'], [class*='confirmation']") is not None
    return success


async def _has_captcha(page) -> bool:
    return (
        await page.query_selector(
            "iframe[src*='recaptcha'], iframe[src*='captcha'], .g-recaptcha"
        ) is not None
    )


class CaptchaError(Exception):
    pass
