"""
Optional Claude API personalization.

Rewrites only the opening greeting line of the message template based on
listing text. Results are cached by listing ID to avoid double API calls.
"""
import logging
import os
from functools import lru_cache

log = logging.getLogger(__name__)

_PROMPT_TEMPLATE = """\
You are personalizing a German rental application message. Given the listing description below, rewrite ONLY the opening greeting line to reference one specific, friendly detail from the listing (a hobby mentioned, the neighborhood, a pet, the vibe of the flat). Keep it under 20 words. Output only the new greeting line in German, nothing else.

Listing:
{listing_text}"""


# In-memory cache: listing_id -> personalized greeting line
_cache: dict[str, str] = {}


def personalize_message(listing_id: str, listing_text: str, full_message: str) -> str:
    """
    Returns the full message with the opening line replaced by a Claude-generated one.
    Falls back to the original message on any error.
    """
    if not os.environ.get("ANTHROPIC_API_KEY"):
        log.debug("No ANTHROPIC_API_KEY — skipping personalization")
        return full_message

    if listing_id in _cache:
        greeting = _cache[listing_id]
        log.debug(f"Using cached greeting for {listing_id}")
        return _replace_greeting(full_message, greeting)

    try:
        import anthropic

        client = anthropic.Anthropic()
        message = client.messages.create(
            model="claude-sonnet-4-6",
            max_tokens=100,
            temperature=0.7,
            messages=[
                {
                    "role": "user",
                    "content": _PROMPT_TEMPLATE.format(
                        listing_text=listing_text[:2000]  # cap input length
                    ),
                }
            ],
        )
        greeting = message.content[0].text.strip()
        _cache[listing_id] = greeting
        log.info(f"Claude personalized greeting for {listing_id}: {greeting!r}")
        return _replace_greeting(full_message, greeting)

    except Exception as e:
        log.warning(f"Claude personalization failed for {listing_id}: {e} — using original message")
        return full_message


def _replace_greeting(message: str, new_greeting: str) -> str:
    """
    Replace the first line of the message (the 'Hallo zusammen,' part)
    with the new Claude-generated greeting.
    """
    lines = message.splitlines()
    if not lines:
        return message
    lines[0] = new_greeting
    return "\n".join(lines)
