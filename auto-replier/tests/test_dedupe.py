"""
Tests for the SQLite deduplication store.

Run with:
    cd auto-replier
    python -m pytest tests/test_dedupe.py -v
"""
import os
import tempfile
import sys
from pathlib import Path

# Ensure src/ is importable without installing the package
sys.path.insert(0, str(Path(__file__).parent.parent))

import pytest
from src.dedupe import DedupeStore


@pytest.fixture
def store(tmp_path):
    """Provide a fresh DedupeStore backed by a temp DB for each test."""
    db_file = str(tmp_path / "test.db")
    return DedupeStore(db_file)


# ── seen_listings ──────────────────────────────────────────────────────────────

class TestSeenListings:
    def test_new_listing_not_seen(self, store):
        assert store.is_seen("abc123") is False

    def test_mark_seen_then_is_seen(self, store):
        store.mark_seen("abc123", "https://example.com", "Nice room")
        assert store.is_seen("abc123") is True

    def test_different_ids_independent(self, store):
        store.mark_seen("id-1", "https://example.com/1", "Room A")
        assert store.is_seen("id-1") is True
        assert store.is_seen("id-2") is False

    def test_mark_seen_idempotent(self, store):
        """Calling mark_seen twice on the same ID must not raise."""
        store.mark_seen("dup", "https://example.com", "Duplicate")
        store.mark_seen("dup", "https://example.com", "Duplicate again")
        assert store.is_seen("dup") is True

    def test_empty_id_handled(self, store):
        store.mark_seen("", "", "")
        assert store.is_seen("") is True


# ── sent_messages ──────────────────────────────────────────────────────────────

class TestSentMessages:
    def test_not_sent_initially(self, store):
        assert store.has_sent("xyz") is False

    def test_record_sent_marks_sent(self, store):
        store.record_sent("listing-42", "https://wg-gesucht.de/42", "WG Mitte")
        assert store.has_sent("listing-42") is True

    def test_record_sent_dry_run(self, store):
        store.record_sent("dry-1", "https://example.com", "Dry room", dry_run=True)
        assert store.has_sent("dry-1") is True

    def test_sent_and_seen_independent(self, store):
        """Recording a sent message does not automatically mark it as seen."""
        store.record_sent("s1", "https://example.com", "Room")
        # is_seen is only set by mark_seen
        assert store.is_seen("s1") is False

    def test_record_sent_idempotent(self, store):
        """Sending the same listing twice must not raise (INSERT OR IGNORE)."""
        store.record_sent("dupe-send", "https://example.com", "Room")
        store.record_sent("dupe-send", "https://example.com", "Room")
        assert store.has_sent("dupe-send") is True


# ── daily cap ─────────────────────────────────────────────────────────────────

class TestDailyCount:
    def test_zero_at_start(self, store):
        assert store.messages_sent_today() == 0

    def test_increments_on_record_sent(self, store):
        store.record_sent("a", "https://a.com", "A")
        assert store.messages_sent_today() == 1
        store.record_sent("b", "https://b.com", "B")
        assert store.messages_sent_today() == 2

    def test_daily_cap_logic(self, store):
        """Simulate reaching the cap."""
        MAX = 30
        for i in range(MAX):
            store.record_sent(f"listing-{i}", f"https://example.com/{i}", f"Room {i}")
        assert store.messages_sent_today() == MAX

    def test_dry_run_counts_toward_cap(self, store):
        """Dry-run sends still count — important so test day doesn't eat into the live cap."""
        store.record_sent("dry", "https://example.com", "Dry", dry_run=True)
        assert store.messages_sent_today() == 1


# ── persistence ───────────────────────────────────────────────────────────────

class TestPersistence:
    def test_data_survives_reconnect(self, tmp_path):
        """Seen listings must persist after the store object is recreated."""
        db_file = str(tmp_path / "persist.db")

        store1 = DedupeStore(db_file)
        store1.mark_seen("persist-id", "https://example.com", "Persistent room")

        store2 = DedupeStore(db_file)
        assert store2.is_seen("persist-id") is True

    def test_sent_survives_reconnect(self, tmp_path):
        db_file = str(tmp_path / "persist2.db")

        store1 = DedupeStore(db_file)
        store1.record_sent("s-persist", "https://example.com", "Room")

        store2 = DedupeStore(db_file)
        assert store2.has_sent("s-persist") is True
        assert store2.messages_sent_today() == 1
