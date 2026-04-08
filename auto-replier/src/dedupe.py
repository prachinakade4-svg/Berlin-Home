"""
SQLite-backed deduplication store.

Tables:
  seen_listings   — every listing we have ever noticed (prevents re-processing)
  sent_messages   — listings we actually sent a message to (for daily cap tracking)
"""
import sqlite3
import os
from datetime import datetime, date


class DedupeStore:
    def __init__(self, db_path: str):
        self.db_path = db_path
        os.makedirs(os.path.dirname(db_path), exist_ok=True)
        self._init_db()

    def _connect(self):
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self):
        with self._connect() as conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS seen_listings (
                    listing_id  TEXT PRIMARY KEY,
                    url         TEXT,
                    title       TEXT,
                    seen_at     TEXT DEFAULT (datetime('now'))
                );

                CREATE TABLE IF NOT EXISTS sent_messages (
                    listing_id  TEXT PRIMARY KEY,
                    url         TEXT,
                    title       TEXT,
                    sent_at     TEXT DEFAULT (datetime('now')),
                    dry_run     INTEGER DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS daily_counts (
                    day         TEXT PRIMARY KEY,
                    count       INTEGER DEFAULT 0
                );
            """)

    # ── Seen listings ──────────────────────────────────────────────────────────

    def is_seen(self, listing_id: str) -> bool:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM seen_listings WHERE listing_id = ?", (listing_id,)
            ).fetchone()
            return row is not None

    def mark_seen(self, listing_id: str, url: str = "", title: str = ""):
        with self._connect() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO seen_listings (listing_id, url, title) VALUES (?, ?, ?)",
                (listing_id, url, title),
            )

    # ── Sent messages ──────────────────────────────────────────────────────────

    def has_sent(self, listing_id: str) -> bool:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM sent_messages WHERE listing_id = ?", (listing_id,)
            ).fetchone()
            return row is not None

    def record_sent(self, listing_id: str, url: str = "", title: str = "", dry_run: bool = False):
        today = date.today().isoformat()
        with self._connect() as conn:
            conn.execute(
                "INSERT OR IGNORE INTO sent_messages (listing_id, url, title, dry_run) VALUES (?, ?, ?, ?)",
                (listing_id, url, title, int(dry_run)),
            )
            conn.execute(
                """INSERT INTO daily_counts (day, count) VALUES (?, 1)
                   ON CONFLICT(day) DO UPDATE SET count = count + 1""",
                (today,),
            )

    # ── Daily cap ──────────────────────────────────────────────────────────────

    def messages_sent_today(self) -> int:
        today = date.today().isoformat()
        with self._connect() as conn:
            row = conn.execute(
                "SELECT count FROM daily_counts WHERE day = ?", (today,)
            ).fetchone()
            return row["count"] if row else 0

    # ── Convenience ───────────────────────────────────────────────────────────

    def get_all_sent(self) -> list:
        with self._connect() as conn:
            return conn.execute(
                "SELECT * FROM sent_messages ORDER BY sent_at DESC"
            ).fetchall()
