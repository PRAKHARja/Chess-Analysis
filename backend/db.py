from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple

DB_PATH = Path(os.environ.get("DATABASE_PATH") or (Path(__file__).resolve().parent / "history.db"))
SESSION_DAYS = 30

_RAW_DATABASE_URL = (os.environ.get("DATABASE_URL") or "").strip()
IS_POSTGRES = _RAW_DATABASE_URL.startswith(("postgres://", "postgresql://"))


def _normalized_pg_url() -> str:
    url = _RAW_DATABASE_URL
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://"):]
    if "sslmode=" not in url and "localhost" not in url and "127.0.0.1" not in url:
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}sslmode=require"
    return url


class _PgCursorProxy:
    def __init__(self, cur: Any) -> None:
        self._cur = cur

    @property
    def rowcount(self) -> int:
        return self._cur.rowcount

    def fetchone(self) -> Any:
        return self._cur.fetchone()

    def fetchall(self) -> List[Any]:
        return self._cur.fetchall()


class _PgConnProxy:
    """Thin wrapper giving psycopg3 a sqlite3-like .execute(sql, params) interface."""

    def __init__(self, conn: Any) -> None:
        self._conn = conn

    def execute(self, sql: str, params: Optional[Iterable[Any]] = None) -> _PgCursorProxy:
        # Translate SQLite `?` placeholders to psycopg `%s`
        pg_sql = sql.replace("?", "%s")
        cur = self._conn.cursor()
        if params is not None:
            cur.execute(pg_sql, tuple(params))
        else:
            cur.execute(pg_sql)
        return _PgCursorProxy(cur)

    def commit(self) -> None:
        self._conn.commit()

    def rollback(self) -> None:
        self._conn.rollback()

    def __enter__(self) -> "_PgConnProxy":
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        try:
            if exc_type is not None:
                self._conn.rollback()
        finally:
            self._conn.close()


def _connect():
    if IS_POSTGRES:
        import psycopg
        from psycopg.rows import dict_row

        conn = psycopg.connect(
            _normalized_pg_url(),
            row_factory=dict_row,
            connect_timeout=15,
            prepare_threshold=None,  # Safe with Supabase PgBouncer / pooler
        )
        return _PgConnProxy(conn)

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=15)
    conn.row_factory = sqlite3.Row
    return conn


def get_db_info() -> Dict[str, Any]:
    return {
        "engine": "postgresql" if IS_POSTGRES else "sqlite",
        "persistent": IS_POSTGRES or bool(os.environ.get("DATABASE_PATH")),
    }


def _table_columns(conn: sqlite3.Connection, table: str) -> List[str]:
    rows = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return [r["name"] for r in rows]


def _init_postgres() -> None:
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS games (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT 'local',
                white TEXT NOT NULL,
                black TEXT NOT NULL,
                white_elo INTEGER,
                black_elo INTEGER,
                white_est_elo INTEGER,
                black_est_elo INTEGER,
                result TEXT,
                date TEXT,
                time_control TEXT,
                source TEXT,
                source_url TEXT,
                opening_eco TEXT,
                opening_name TEXT,
                white_accuracy DOUBLE PRECISION,
                black_accuracy DOUBLE PRECISION,
                total_moves INTEGER,
                depth INTEGER,
                pgn TEXT NOT NULL,
                analysis_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS settings (
                user_id TEXT NOT NULL DEFAULT 'local',
                key TEXT NOT NULL,
                value TEXT NOT NULL,
                PRIMARY KEY (user_id, key)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS chesscom_games (
                id SERIAL PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT 'local',
                game_id TEXT NOT NULL,
                username TEXT NOT NULL,
                url TEXT,
                white TEXT NOT NULL,
                black TEXT NOT NULL,
                white_elo INTEGER,
                black_elo INTEGER,
                result TEXT,
                date TEXT,
                end_time BIGINT DEFAULT 0,
                time_class TEXT,
                time_control TEXT,
                opening TEXT,
                user_color TEXT,
                user_outcome TEXT,
                pgn TEXT NOT NULL,
                analyzed_game_id TEXT,
                is_new INTEGER DEFAULT 0,
                synced_at TEXT NOT NULL,
                UNIQUE(user_id, game_id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS daily_reports (
                user_id TEXT NOT NULL DEFAULT 'local',
                report_date TEXT NOT NULL,
                username TEXT,
                games_count INTEGER DEFAULT 0,
                wins INTEGER DEFAULT 0,
                draws INTEGER DEFAULT 0,
                losses INTEGER DEFAULT 0,
                accuracy DOUBLE PRECISION,
                prev_accuracy DOUBLE PRECISION,
                blunders INTEGER DEFAULT 0,
                mistakes INTEGER DEFAULT 0,
                misses INTEGER DEFAULT 0,
                report_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (user_id, report_date)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS puzzles (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT 'local',
                game_id TEXT NOT NULL,
                ply INTEGER NOT NULL,
                move_number INTEGER,
                color TEXT,
                opponent TEXT,
                opening TEXT,
                fen TEXT NOT NULL,
                played_san TEXT,
                best_uci TEXT NOT NULL,
                best_san TEXT NOT NULL,
                classification TEXT,
                win_loss DOUBLE PRECISION DEFAULT 0,
                why_best TEXT,
                tags_json TEXT,
                interval_days INTEGER DEFAULT 0,
                reps INTEGER DEFAULT 0,
                attempts INTEGER DEFAULT 0,
                solved INTEGER DEFAULT 0,
                due_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS shared_games (
                share_id TEXT PRIMARY KEY,
                game_id TEXT NOT NULL,
                analysis_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_games_user_created ON games(user_id, created_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_cc_games_user_time ON chesscom_games(user_id, end_time DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_puzzles_user_due ON puzzles(user_id, due_at ASC)")
        conn.commit()


def _init_sqlite() -> None:
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT UNIQUE NOT NULL,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS games (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT 'local',
                white TEXT NOT NULL,
                black TEXT NOT NULL,
                white_elo INTEGER,
                black_elo INTEGER,
                white_est_elo INTEGER,
                black_est_elo INTEGER,
                result TEXT,
                date TEXT,
                time_control TEXT,
                source TEXT,
                source_url TEXT,
                opening_eco TEXT,
                opening_name TEXT,
                white_accuracy REAL,
                black_accuracy REAL,
                total_moves INTEGER,
                depth INTEGER,
                pgn TEXT NOT NULL,
                analysis_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS settings (
                user_id TEXT NOT NULL DEFAULT 'local',
                key TEXT NOT NULL,
                value TEXT NOT NULL,
                PRIMARY KEY (user_id, key)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS chesscom_games (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL DEFAULT 'local',
                game_id TEXT NOT NULL,
                username TEXT NOT NULL,
                url TEXT,
                white TEXT NOT NULL,
                black TEXT NOT NULL,
                white_elo INTEGER,
                black_elo INTEGER,
                result TEXT,
                date TEXT,
                end_time INTEGER DEFAULT 0,
                time_class TEXT,
                time_control TEXT,
                opening TEXT,
                user_color TEXT,
                user_outcome TEXT,
                pgn TEXT NOT NULL,
                analyzed_game_id TEXT,
                is_new INTEGER DEFAULT 0,
                synced_at TEXT NOT NULL,
                UNIQUE(user_id, game_id)
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS daily_reports (
                user_id TEXT NOT NULL DEFAULT 'local',
                report_date TEXT NOT NULL,
                username TEXT,
                games_count INTEGER DEFAULT 0,
                wins INTEGER DEFAULT 0,
                draws INTEGER DEFAULT 0,
                losses INTEGER DEFAULT 0,
                accuracy REAL,
                prev_accuracy REAL,
                blunders INTEGER DEFAULT 0,
                mistakes INTEGER DEFAULT 0,
                misses INTEGER DEFAULT 0,
                report_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (user_id, report_date)
            )
            """
        )

        # Safe schema migrations from older single-user SQLite DBs
        if "user_id" not in _table_columns(conn, "games"):
            conn.execute("ALTER TABLE games ADD COLUMN user_id TEXT NOT NULL DEFAULT 'local'")

        if "user_id" not in _table_columns(conn, "settings"):
            conn.execute(
                """
                CREATE TABLE settings_v2 (
                    user_id TEXT NOT NULL DEFAULT 'local',
                    key TEXT NOT NULL,
                    value TEXT NOT NULL,
                    PRIMARY KEY (user_id, key)
                )
                """
            )
            conn.execute("INSERT OR IGNORE INTO settings_v2 (user_id, key, value) SELECT 'local', key, value FROM settings")
            conn.execute("DROP TABLE settings")
            conn.execute("ALTER TABLE settings_v2 RENAME TO settings")

        if "user_id" not in _table_columns(conn, "chesscom_games"):
            conn.execute(
                """
                CREATE TABLE chesscom_games_v2 (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL DEFAULT 'local',
                    game_id TEXT NOT NULL,
                    username TEXT NOT NULL,
                    url TEXT,
                    white TEXT NOT NULL,
                    black TEXT NOT NULL,
                    white_elo INTEGER,
                    black_elo INTEGER,
                    result TEXT,
                    date TEXT,
                    end_time INTEGER DEFAULT 0,
                    time_class TEXT,
                    time_control TEXT,
                    opening TEXT,
                    user_color TEXT,
                    user_outcome TEXT,
                    pgn TEXT NOT NULL,
                    analyzed_game_id TEXT,
                    is_new INTEGER DEFAULT 0,
                    synced_at TEXT NOT NULL,
                    UNIQUE(user_id, game_id)
                )
                """
            )
            conn.execute(
                """
                INSERT OR IGNORE INTO chesscom_games_v2 (
                    user_id, game_id, username, url, white, black, white_elo, black_elo,
                    result, date, end_time, time_class, time_control, opening,
                    user_color, user_outcome, pgn, analyzed_game_id, is_new, synced_at
                )
                SELECT 'local', game_id, username, url, white, black, white_elo, black_elo,
                       result, date, end_time, time_class, time_control, opening,
                       user_color, user_outcome, pgn, analyzed_game_id, is_new, synced_at
                FROM chesscom_games
                """
            )
            conn.execute("DROP TABLE chesscom_games")
            conn.execute("ALTER TABLE chesscom_games_v2 RENAME TO chesscom_games")

        if "user_id" not in _table_columns(conn, "daily_reports"):
            conn.execute(
                """
                CREATE TABLE daily_reports_v2 (
                    user_id TEXT NOT NULL DEFAULT 'local',
                    report_date TEXT NOT NULL,
                    username TEXT,
                    games_count INTEGER DEFAULT 0,
                    wins INTEGER DEFAULT 0,
                    draws INTEGER DEFAULT 0,
                    losses INTEGER DEFAULT 0,
                    accuracy REAL,
                    prev_accuracy REAL,
                    blunders INTEGER DEFAULT 0,
                    mistakes INTEGER DEFAULT 0,
                    misses INTEGER DEFAULT 0,
                    report_json TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, report_date)
                )
                """
            )
            conn.execute(
                """
                INSERT OR IGNORE INTO daily_reports_v2 (
                    user_id, report_date, username, games_count, wins, draws, losses,
                    accuracy, prev_accuracy, blunders, mistakes, misses, report_json, created_at
                )
                SELECT 'local', report_date, username, games_count, wins, draws, losses,
                       accuracy, prev_accuracy, blunders, mistakes, misses, report_json, created_at
                FROM daily_reports
                """
            )
            conn.execute("DROP TABLE daily_reports")
            conn.execute("ALTER TABLE daily_reports_v2 RENAME TO daily_reports")

        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS puzzles (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT 'local',
                game_id TEXT NOT NULL,
                ply INTEGER NOT NULL,
                move_number INTEGER,
                color TEXT,
                opponent TEXT,
                opening TEXT,
                fen TEXT NOT NULL,
                played_san TEXT,
                best_uci TEXT NOT NULL,
                best_san TEXT NOT NULL,
                classification TEXT,
                win_loss REAL DEFAULT 0,
                why_best TEXT,
                tags_json TEXT,
                interval_days INTEGER DEFAULT 0,
                reps INTEGER DEFAULT 0,
                attempts INTEGER DEFAULT 0,
                solved INTEGER DEFAULT 0,
                due_at TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS shared_games (
                share_id TEXT PRIMARY KEY,
                game_id TEXT NOT NULL,
                analysis_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_games_user_created ON games(user_id, created_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_cc_games_user_time ON chesscom_games(user_id, end_time DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_puzzles_user_due ON puzzles(user_id, due_at ASC)")
        conn.commit()


_DB_INITIALIZED = False


def init_db() -> None:
    global _DB_INITIALIZED
    if _DB_INITIALIZED and IS_POSTGRES:
        return
    if IS_POSTGRES:
        _init_postgres()
    else:
        _init_sqlite()
    _DB_INITIALIZED = True


# ---- Cross-DB Upsert helpers ----
def _upsert_session(conn: Any, token_hash: str, user_id: str, expires_at: str, created_at: str) -> None:
    conn.execute(
        """
        INSERT INTO sessions (token_hash, user_id, expires_at, created_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT (token_hash) DO UPDATE SET
            user_id = EXCLUDED.user_id,
            expires_at = EXCLUDED.expires_at,
            created_at = EXCLUDED.created_at
        """,
        (token_hash, user_id, expires_at, created_at),
    )


def _upsert_setting(conn: Any, user_id: str, key: str, value_json: str) -> None:
    conn.execute(
        """
        INSERT INTO settings (user_id, key, value)
        VALUES (?, ?, ?)
        ON CONFLICT (user_id, key) DO UPDATE SET
            value = EXCLUDED.value
        """,
        (user_id, key, value_json),
    )


def _upsert_game_row(conn: Any, vals: Tuple[Any, ...]) -> None:
    conn.execute(
        """
        INSERT INTO games (
            id, user_id, white, black, white_elo, black_elo,
            white_est_elo, black_est_elo, result, date,
            time_control, source, source_url, opening_eco, opening_name,
            white_accuracy, black_accuracy, total_moves, depth,
            pgn, analysis_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET
            user_id = EXCLUDED.user_id,
            white = EXCLUDED.white,
            black = EXCLUDED.black,
            white_elo = EXCLUDED.white_elo,
            black_elo = EXCLUDED.black_elo,
            white_est_elo = EXCLUDED.white_est_elo,
            black_est_elo = EXCLUDED.black_est_elo,
            result = EXCLUDED.result,
            date = EXCLUDED.date,
            time_control = EXCLUDED.time_control,
            source = EXCLUDED.source,
            source_url = EXCLUDED.source_url,
            opening_eco = EXCLUDED.opening_eco,
            opening_name = EXCLUDED.opening_name,
            white_accuracy = EXCLUDED.white_accuracy,
            black_accuracy = EXCLUDED.black_accuracy,
            total_moves = EXCLUDED.total_moves,
            depth = EXCLUDED.depth,
            pgn = EXCLUDED.pgn,
            analysis_json = EXCLUDED.analysis_json,
            created_at = EXCLUDED.created_at
        """,
        vals,
    )


def _upsert_daily_report_row(conn: Any, vals: Tuple[Any, ...]) -> None:
    conn.execute(
        """
        INSERT INTO daily_reports (
            user_id, report_date, username, games_count, wins, draws, losses,
            accuracy, prev_accuracy, blunders, mistakes, misses,
            report_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (user_id, report_date) DO UPDATE SET
            username = EXCLUDED.username,
            games_count = EXCLUDED.games_count,
            wins = EXCLUDED.wins,
            draws = EXCLUDED.draws,
            losses = EXCLUDED.losses,
            accuracy = EXCLUDED.accuracy,
            prev_accuracy = EXCLUDED.prev_accuracy,
            blunders = EXCLUDED.blunders,
            mistakes = EXCLUDED.mistakes,
            misses = EXCLUDED.misses,
            report_json = EXCLUDED.report_json,
            created_at = EXCLUDED.created_at
        """,
        vals,
    )


# ---- User & Session helpers ----
def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def create_user(email: str, display_name: str, password_hash: str) -> Dict[str, Any]:
    init_db()
    uid = uuid.uuid4().hex[:16]
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        conn.execute(
            "INSERT INTO users (id, email, display_name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)",
            (uid, email.strip().lower(), display_name.strip(), password_hash, now_iso),
        )
        conn.commit()
    return {"id": uid, "email": email.strip().lower(), "displayName": display_name.strip(), "createdAt": now_iso}


def get_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE email = ?", (email.strip().lower(),)
        ).fetchone()
    return dict(row) if row else None


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT id, email, display_name, created_at FROM users WHERE id = ?", (user_id,)
        ).fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "email": row["email"],
        "displayName": row["display_name"],
        "createdAt": row["created_at"],
    }


def list_all_user_ids() -> List[str]:
    init_db()
    with _connect() as conn:
        rows = conn.execute("SELECT DISTINCT user_id FROM settings WHERE key = 'chesscom_username'").fetchall()
    return [r["user_id"] for r in rows]


def create_session(user_id: str, token: str) -> None:
    init_db()
    now = datetime.now(timezone.utc)
    exp = now + timedelta(days=SESSION_DAYS)
    with _connect() as conn:
        _upsert_session(conn, _hash_token(token), user_id, exp.isoformat(), now.isoformat())
        conn.commit()


def get_user_by_session_token(token: str) -> Optional[Dict[str, Any]]:
    init_db()
    th = _hash_token(token)
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        row = conn.execute(
            """
            SELECT u.id, u.email, u.display_name, u.created_at, s.expires_at
            FROM sessions s
            JOIN users u ON s.user_id = u.id
            WHERE s.token_hash = ?
            """,
            (th,),
        ).fetchone()
        if not row:
            return None
        if row["expires_at"] < now_iso:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (th,))
            conn.commit()
            return None
    return {
        "id": row["id"],
        "email": row["email"],
        "displayName": row["display_name"],
        "createdAt": row["created_at"],
    }


def delete_session(token: str) -> None:
    init_db()
    with _connect() as conn:
        conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_hash_token(token),))
        conn.commit()


def update_user_password(user_id: str, new_password_hash: str) -> None:
    init_db()
    with _connect() as conn:
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?", (new_password_hash, user_id))
        conn.commit()


def migrate_local_data_to_user(user_id: str) -> None:
    """Only migrate guest ('local') records into the very first registered account."""
    init_db()
    with _connect() as conn:
        row = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()
        if (row["c"] if row else 0) != 1:
            return
        conn.execute("UPDATE games SET user_id = ? WHERE user_id = 'local'", (user_id,))

        for s in conn.execute("SELECT key, value FROM settings WHERE user_id = 'local'").fetchall():
            conn.execute(
                "INSERT INTO settings (user_id, key, value) VALUES (?, ?, ?) ON CONFLICT (user_id, key) DO NOTHING",
                (user_id, s["key"], s["value"]),
            )
        conn.execute("DELETE FROM settings WHERE user_id = 'local'")

        for c in conn.execute("SELECT * FROM chesscom_games WHERE user_id = 'local'").fetchall():
            conn.execute(
                """
                INSERT INTO chesscom_games (
                    user_id, game_id, username, url, white, black, white_elo, black_elo,
                    result, date, end_time, time_class, time_control, opening,
                    user_color, user_outcome, pgn, analyzed_game_id, is_new, synced_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (user_id, game_id) DO NOTHING
                """,
                (
                    user_id, c["game_id"], c["username"], c["url"], c["white"], c["black"],
                    c["white_elo"], c["black_elo"], c["result"], c["date"], c["end_time"],
                    c["time_class"], c["time_control"], c["opening"], c["user_color"],
                    c["user_outcome"], c["pgn"], c["analyzed_game_id"], c["is_new"], c["synced_at"],
                ),
            )
        conn.execute("DELETE FROM chesscom_games WHERE user_id = 'local'")

        for r in conn.execute("SELECT * FROM daily_reports WHERE user_id = 'local'").fetchall():
            conn.execute(
                """
                INSERT INTO daily_reports (
                    user_id, report_date, username, games_count, wins, draws, losses,
                    accuracy, prev_accuracy, blunders, mistakes, misses,
                    report_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (user_id, report_date) DO NOTHING
                """,
                (
                    user_id, r["report_date"], r["username"], r["games_count"], r["wins"],
                    r["draws"], r["losses"], r["accuracy"], r["prev_accuracy"],
                    r["blunders"], r["mistakes"], r["misses"], r["report_json"], r["created_at"],
                ),
            )
        conn.execute("DELETE FROM daily_reports WHERE user_id = 'local'")
        conn.commit()


# ---- Settings helpers ----
def get_setting(key: str, default: Any = None, user_id: str = "local") -> Any:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT value FROM settings WHERE user_id = ? AND key = ?", (user_id, key)
        ).fetchone()
    if not row:
        return default
    try:
        return json.loads(row["value"])
    except Exception:
        return row["value"]


def set_setting(key: str, value: Any, user_id: str = "local") -> None:
    init_db()
    with _connect() as conn:
        _upsert_setting(conn, user_id, key, json.dumps(value))
        conn.commit()


def delete_setting(key: str, user_id: str = "local") -> None:
    init_db()
    with _connect() as conn:
        conn.execute("DELETE FROM settings WHERE user_id = ? AND key = ?", (user_id, key))
        conn.commit()


def get_account_settings(user_id: str = "local") -> Dict[str, Any]:
    return {
        "username": get_setting("chesscom_username", "", user_id=user_id),
        "autoSync": bool(get_setting("chesscom_auto_sync", True, user_id=user_id)),
        "autoAnalyze": bool(get_setting("chesscom_auto_analyze", False, user_id=user_id)),
        "syncIntervalSec": int(get_setting("chesscom_sync_interval", 60, user_id=user_id)),
        "defaultDepth": int(get_setting("chesscom_default_depth", 12, user_id=user_id)),
        "lastSyncedAt": get_setting("chesscom_last_synced_at", None, user_id=user_id),
        "profile": get_setting("chesscom_profile", None, user_id=user_id),
        "stats": get_setting("chesscom_stats", None, user_id=user_id),
    }


# ---- Analyzed games history ----
def make_game_id(pgn: str, depth: int, user_id: str = "local") -> str:
    prefix = "" if user_id == "local" else f"{user_id}::"
    digest = hashlib.sha256(f"{prefix}{pgn.strip()}::d={depth}".encode("utf-8")).hexdigest()
    return digest[:16]


def save_game(
    analysis: Dict[str, Any],
    source: str = "pgn",
    source_url: Optional[str] = None,
    user_id: str = "local",
) -> str:
    init_db()
    meta = analysis.get("meta", {})
    summary = analysis.get("summary", {})
    white_s = summary.get("white", {})
    black_s = summary.get("black", {})
    opening = analysis.get("opening", {})
    pgn = analysis.get("pgn", "")
    depth = int(meta.get("depth", 14))
    game_id = analysis.get("id") or make_game_id(pgn, depth, user_id=user_id)
    analysis["id"] = game_id
    created_at = datetime.now(timezone.utc).isoformat()
    url_val = source_url or meta.get("site")

    with _connect() as conn:
        _upsert_game_row(
            conn,
            (
                game_id,
                user_id,
                str(meta.get("white", "White")),
                str(meta.get("black", "Black")),
                meta.get("whiteElo"),
                meta.get("blackElo"),
                white_s.get("estimatedElo"),
                black_s.get("estimatedElo"),
                str(meta.get("result", "*")),
                str(meta.get("date", "")),
                str(meta.get("timeControl", "")),
                source,
                url_val,
                opening.get("eco", ""),
                opening.get("name", ""),
                white_s.get("accuracy"),
                black_s.get("accuracy"),
                len(analysis.get("moves", [])),
                depth,
                pgn,
                json.dumps(analysis),
                created_at,
            ),
        )
        if url_val:
            conn.execute(
                "UPDATE chesscom_games SET analyzed_game_id = ? WHERE user_id = ? AND url = ?",
                (game_id, user_id, url_val),
            )
        conn.execute(
            "UPDATE chesscom_games SET analyzed_game_id = ? WHERE user_id = ? AND pgn = ? AND (analyzed_game_id IS NULL OR analyzed_game_id = '')",
            (game_id, user_id, pgn.strip()),
        )
        conn.commit()
    return game_id


def list_games(limit: int = 50, search: Optional[str] = None, user_id: str = "local") -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        if search:
            q = f"%{search.strip()}%"
            like_op = "ILIKE" if IS_POSTGRES else "LIKE"
            rows = conn.execute(
                f"""
                SELECT id, white, black, white_elo, black_elo, white_est_elo, black_est_elo,
                       result, date, time_control, source, source_url, opening_eco, opening_name,
                       white_accuracy, black_accuracy, total_moves, depth, created_at
                FROM games
                WHERE user_id = ? AND (white {like_op} ? OR black {like_op} ? OR opening_name {like_op} ? OR opening_eco {like_op} ?)
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (user_id, q, q, q, q, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, white, black, white_elo, black_elo, white_est_elo, black_est_elo,
                       result, date, time_control, source, source_url, opening_eco, opening_name,
                       white_accuracy, black_accuracy, total_moves, depth, created_at
                FROM games
                WHERE user_id = ?
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
    return [dict(r) for r in rows]


def get_game(game_id: str, user_id: str = "local") -> Optional[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT analysis_json FROM games WHERE id = ? AND user_id = ?", (game_id, user_id)
        ).fetchone()
    if not row:
        return None
    return json.loads(row["analysis_json"])


def delete_game(game_id: str, user_id: str = "local") -> bool:
    init_db()
    with _connect() as conn:
        conn.execute(
            "UPDATE chesscom_games SET analyzed_game_id = NULL WHERE user_id = ? AND analyzed_game_id = ?",
            (user_id, game_id),
        )
        cur = conn.execute("DELETE FROM games WHERE id = ? AND user_id = ?", (game_id, user_id))
        conn.commit()
        return cur.rowcount > 0


# ---- Synced Chess.com inbox helpers ----
def upsert_chesscom_games(
    username: str,
    games: List[Dict[str, Any]],
    mark_new: bool = False,
    user_id: str = "local",
) -> List[Dict[str, Any]]:
    init_db()
    user_key = username.strip().lower()
    now_iso = datetime.now(timezone.utc).isoformat()
    inserted: List[Dict[str, Any]] = []

    with _connect() as conn:
        for g in games:
            gid = str(g.get("id") or g.get("url") or "")
            if not gid or not g.get("pgn"):
                continue
            exists = conn.execute(
                "SELECT 1 FROM chesscom_games WHERE user_id = ? AND game_id = ?", (user_id, gid)
            ).fetchone()
            if exists:
                continue

            pgn_clean = g["pgn"].strip()
            matched_row = conn.execute(
                "SELECT id FROM games WHERE user_id = ? AND (source_url = ? OR pgn = ?) ORDER BY created_at DESC LIMIT 1",
                (user_id, g.get("url", ""), pgn_clean),
            ).fetchone()
            analyzed_id = matched_row["id"] if matched_row else None

            user_color = g.get("userColor", "white")
            res = g.get("result", "1/2-1/2")
            if res == "1/2-1/2":
                outcome = "draw"
            elif (user_color == "white" and res == "1-0") or (user_color == "black" and res == "0-1"):
                outcome = "win"
            else:
                outcome = "loss"

            conn.execute(
                """
                INSERT INTO chesscom_games (
                    user_id, game_id, username, url, white, black, white_elo, black_elo,
                    result, date, end_time, time_class, time_control, opening,
                    user_color, user_outcome, pgn, analyzed_game_id, is_new, synced_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (user_id, game_id) DO NOTHING
                """,
                (
                    user_id,
                    gid,
                    user_key,
                    g.get("url", ""),
                    g.get("white", "White"),
                    g.get("black", "Black"),
                    g.get("whiteElo"),
                    g.get("blackElo"),
                    res,
                    g.get("date", ""),
                    int(g.get("endTime", 0) or 0),
                    g.get("timeClass", ""),
                    g.get("timeControl", ""),
                    g.get("opening", ""),
                    user_color,
                    outcome,
                    pgn_clean,
                    analyzed_id,
                    1 if (mark_new and not analyzed_id) else 0,
                    now_iso,
                ),
            )
            item = dict(g)
            item["gameId"] = gid
            item["userOutcome"] = outcome
            item["analyzedGameId"] = analyzed_id
            inserted.append(item)
        conn.commit()
    return inserted


def list_chesscom_games(
    username: str,
    limit: int = 60,
    time_class: Optional[str] = None,
    outcome: Optional[str] = None,
    analyzed_only: bool = False,
    search: Optional[str] = None,
    user_id: str = "local",
) -> List[Dict[str, Any]]:
    init_db()
    user_key = username.strip().lower()
    clauses = ["c.user_id = ?", "c.username = ?"]
    params: List[Any] = [user_id, user_key]
    like_op = "ILIKE" if IS_POSTGRES else "LIKE"

    if time_class and time_class != "all":
        clauses.append("LOWER(c.time_class) = ?")
        params.append(time_class.lower())
    if outcome and outcome != "all":
        clauses.append("c.user_outcome = ?")
        params.append(outcome.lower())
    if analyzed_only:
        clauses.append("c.analyzed_game_id IS NOT NULL")
    if search:
        q = f"%{search.strip()}%"
        clauses.append(f"(c.white {like_op} ? OR c.black {like_op} ? OR c.opening {like_op} ?)")
        params.extend([q, q, q])

    where_sql = " AND ".join(clauses)
    params.append(limit)

    with _connect() as conn:
        rows = conn.execute(
            f"""
            SELECT c.game_id, c.username, c.url, c.white, c.black, c.white_elo, c.black_elo,
                   c.result, c.date, c.end_time, c.time_class, c.time_control, c.opening,
                   c.user_color, c.user_outcome, c.pgn, c.analyzed_game_id, c.is_new, c.synced_at,
                   g.white_accuracy, g.black_accuracy, g.white_est_elo, g.black_est_elo, g.depth AS analyzed_depth,
                   g.opening_name AS analyzed_opening, g.opening_eco AS analyzed_eco
            FROM chesscom_games c
            LEFT JOIN games g ON c.analyzed_game_id = g.id AND g.user_id = c.user_id
            WHERE {where_sql}
            ORDER BY c.end_time DESC, c.synced_at DESC
            LIMIT ?
            """,
            tuple(params),
        ).fetchall()

    results: List[Dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        user_is_white = d.get("user_color") == "white"
        d["userAccuracy"] = d["white_accuracy"] if user_is_white else d["black_accuracy"]
        d["oppAccuracy"] = d["black_accuracy"] if user_is_white else d["white_accuracy"]
        d["userEstElo"] = d["white_est_elo"] if user_is_white else d["black_est_elo"]
        results.append(d)
    return results


def count_new_chesscom_games(username: str, user_id: str = "local") -> int:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM chesscom_games WHERE user_id = ? AND username = ? AND is_new = 1",
            (user_id, username.strip().lower()),
        ).fetchone()
    return int(row["cnt"]) if row else 0


def count_total_chesscom_games(username: str, user_id: str = "local") -> int:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM chesscom_games WHERE user_id = ? AND username = ?",
            (user_id, username.strip().lower()),
        ).fetchone()
    return int(row["cnt"]) if row else 0


def mark_chesscom_game_seen(game_id: str, user_id: str = "local") -> None:
    init_db()
    with _connect() as conn:
        conn.execute("UPDATE chesscom_games SET is_new = 0 WHERE user_id = ? AND game_id = ?", (user_id, game_id))
        conn.commit()


def mark_all_chesscom_games_seen(username: str, user_id: str = "local") -> None:
    init_db()
    with _connect() as conn:
        conn.execute(
            "UPDATE chesscom_games SET is_new = 0 WHERE user_id = ? AND username = ?",
            (user_id, username.strip().lower()),
        )
        conn.commit()


def link_chesscom_game_analysis(game_id: str, analyzed_game_id: str, user_id: str = "local") -> None:
    init_db()
    with _connect() as conn:
        conn.execute(
            "UPDATE chesscom_games SET analyzed_game_id = ? WHERE user_id = ? AND game_id = ?",
            (analyzed_game_id, user_id, game_id),
        )
        conn.commit()


def clear_chesscom_games(username: Optional[str] = None, user_id: str = "local") -> None:
    init_db()
    with _connect() as conn:
        if username:
            conn.execute(
                "DELETE FROM chesscom_games WHERE user_id = ? AND username = ?",
                (user_id, username.strip().lower()),
            )
        else:
            conn.execute("DELETE FROM chesscom_games WHERE user_id = ?", (user_id,))
        conn.commit()


# ---- Daily 8 AM reports helpers ----
def save_daily_report(report: Dict[str, Any], user_id: str = "local") -> None:
    init_db()
    rdate = report["reportDate"]
    s = report.get("summary") or {}
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        _upsert_daily_report_row(
            conn,
            (
                user_id,
                rdate,
                report.get("username", ""),
                int(s.get("games", 0)),
                int(s.get("wins", 0)),
                int(s.get("draws", 0)),
                int(s.get("losses", 0)),
                s.get("accuracy"),
                (report.get("baseline") or {}).get("accuracy"),
                int(s.get("blunders", 0)),
                int(s.get("mistakes", 0)),
                int(s.get("misses", 0)),
                json.dumps(report),
                now_iso,
            ),
        )
        conn.commit()


def list_daily_reports(limit: int = 60, user_id: str = "local") -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT report_date, username, games_count, wins, draws, losses,
                   accuracy, prev_accuracy, blunders, mistakes, misses, created_at
            FROM daily_reports
            WHERE user_id = ?
            ORDER BY report_date DESC
            LIMIT ?
            """,
            (user_id, limit),
        ).fetchall()
    return [dict(r) for r in rows]


def get_daily_report(report_date: str, user_id: str = "local") -> Optional[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT report_json FROM daily_reports WHERE user_id = ? AND report_date = ?",
            (user_id, report_date),
        ).fetchone()
    if not row:
        return None
    return json.loads(row["report_json"])


# ---- Full Account Export / Import Backup ----
def export_user_data(user_id: str) -> Dict[str, Any]:
    init_db()
    with _connect() as conn:
        games = [dict(r) for r in conn.execute("SELECT * FROM games WHERE user_id = ?", (user_id,)).fetchall()]
        settings = [dict(r) for r in conn.execute("SELECT key, value FROM settings WHERE user_id = ?", (user_id,)).fetchall()]
        cc_games = [dict(r) for r in conn.execute("SELECT * FROM chesscom_games WHERE user_id = ?", (user_id,)).fetchall()]
        reports = [dict(r) for r in conn.execute("SELECT * FROM daily_reports WHERE user_id = ?", (user_id,)).fetchall()]
    return {
        "exportedAt": datetime.now(timezone.utc).isoformat(),
        "games": games,
        "settings": settings,
        "chesscom_games": cc_games,
        "daily_reports": reports,
    }


def import_user_data(user_id: str, bundle: Dict[str, Any]) -> Dict[str, int]:
    init_db()
    counts = {"games": 0, "settings": 0, "daily_reports": 0}
    with _connect() as conn:
        for s in bundle.get("settings") or []:
            _upsert_setting(conn, user_id, s["key"], s["value"])
            counts["settings"] += 1
        for g in bundle.get("games") or []:
            new_id = g["id"] if g.get("user_id") == user_id else make_game_id(g["pgn"], int(g.get("depth") or 12), user_id=user_id)
            _upsert_game_row(
                conn,
                (
                    new_id, user_id, g["white"], g["black"], g.get("white_elo"), g.get("black_elo"),
                    g.get("white_est_elo"), g.get("black_est_elo"), g.get("result"), g.get("date"),
                    g.get("time_control"), g.get("source"), g.get("source_url"), g.get("opening_eco"), g.get("opening_name"),
                    g.get("white_accuracy"), g.get("black_accuracy"), g.get("total_moves"), g.get("depth"),
                    g["pgn"], g["analysis_json"], g.get("created_at") or datetime.now(timezone.utc).isoformat(),
                ),
            )
            counts["games"] += 1
        for r in bundle.get("daily_reports") or []:
            _upsert_daily_report_row(
                conn,
                (
                    user_id, r["report_date"], r.get("username", ""),
                    r.get("games_count", 0), r.get("wins", 0), r.get("draws", 0), r.get("losses", 0),
                    r.get("accuracy"), r.get("prev_accuracy"), r.get("blunders", 0),
                    r.get("mistakes", 0), r.get("misses", 0), r["report_json"],
                    r.get("created_at") or datetime.now(timezone.utc).isoformat(),
                ),
            )
            counts["daily_reports"] += 1
        conn.commit()
    return counts


# ---- Spaced-Repetition Personal Puzzles ----
def extract_puzzles_from_analysis(analysis: Dict[str, Any], user_id: str = "local") -> int:
    init_db()
    game_id = analysis.get("id")
    if not game_id:
        return 0
    meta = analysis.get("meta") or {}
    opening_name = (analysis.get("opening") or {}).get("name") or ""
    settings = get_account_settings(user_id=user_id)
    uname = (settings.get("username") or "").strip().lower()
    now_iso = datetime.now(timezone.utc).isoformat()

    w_low = str(meta.get("white", "")).strip().lower()
    b_low = str(meta.get("black", "")).strip().lower()
    target_color: Optional[str] = None
    if uname:
        if w_low == uname:
            target_color = "white"
        elif b_low == uname:
            target_color = "black"

    created = 0
    with _connect() as conn:
        for mv in analysis.get("moves") or []:
            cls = mv.get("classification")
            if cls not in ("blunder", "mistake", "miss"):
                continue
            if target_color and mv.get("color") != target_color:
                continue
            best_uci = mv.get("bestMoveUci")
            best_san = mv.get("bestMoveSan")
            fen_before = mv.get("fenBefore")
            if not best_uci or not best_san or not fen_before:
                continue
            win_loss = float(mv.get("winLoss") or 0.0)
            if win_loss < 10.0 and cls != "miss":
                continue

            pid = hashlib.sha256(f"{user_id}:{game_id}:{mv.get('ply')}".encode("utf-8")).hexdigest()[:16]
            exists = conn.execute("SELECT 1 FROM puzzles WHERE id = ?", (pid,)).fetchone()
            if exists:
                continue
            coach = mv.get("coach") or {}
            opp = meta.get("black", "Black") if mv.get("color") == "white" else meta.get("white", "White")
            conn.execute(
                """
                INSERT INTO puzzles (
                    id, user_id, game_id, ply, move_number, color, opponent, opening,
                    fen, played_san, best_uci, best_san, classification, win_loss,
                    why_best, tags_json, interval_days, reps, attempts, solved, due_at, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)
                ON CONFLICT (id) DO NOTHING
                """,
                (
                    pid,
                    user_id,
                    game_id,
                    int(mv.get("ply") or 1),
                    int(mv.get("moveNumber") or 1),
                    mv.get("color", "white"),
                    str(opp),
                    opening_name,
                    fen_before,
                    mv.get("san", ""),
                    best_uci,
                    best_san,
                    cls,
                    win_loss,
                    coach.get("whyBest", ""),
                    json.dumps(coach.get("tags") or []),
                    now_iso,
                    now_iso,
                ),
            )
            created += 1
        conn.commit()
    return created


def list_puzzles(user_id: str = "local", due_only: bool = False, limit: int = 40) -> List[Dict[str, Any]]:
    init_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        if due_only:
            rows = conn.execute(
                """
                SELECT * FROM puzzles
                WHERE user_id = ? AND due_at <= ?
                ORDER BY due_at ASC, win_loss DESC
                LIMIT ?
                """,
                (user_id, now_iso, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT * FROM puzzles
                WHERE user_id = ?
                ORDER BY due_at ASC, win_loss DESC
                LIMIT ?
                """,
                (user_id, limit),
            ).fetchall()
    out: List[Dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        try:
            d["tags"] = json.loads(d.get("tags_json") or "[]")
        except Exception:
            d["tags"] = []
        d["isDue"] = d.get("due_at", "") <= now_iso
        out.append(d)
    return out


def get_puzzle_stats(user_id: str = "local") -> Dict[str, Any]:
    init_db()
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        total = conn.execute("SELECT COUNT(*) AS c FROM puzzles WHERE user_id = ?", (user_id,)).fetchone()["c"]
        due = conn.execute(
            "SELECT COUNT(*) AS c FROM puzzles WHERE user_id = ? AND due_at <= ?", (user_id, now_iso)
        ).fetchone()["c"]
        solved_sum = conn.execute(
            "SELECT COALESCE(SUM(solved), 0) AS s, COALESCE(SUM(attempts), 0) AS a FROM puzzles WHERE user_id = ?",
            (user_id,),
        ).fetchone()
    attempts = int(solved_sum["a"] or 0)
    solved = int(solved_sum["s"] or 0)
    return {
        "total": int(total),
        "due": int(due),
        "solved": solved,
        "attempts": attempts,
        "accuracy": round((solved / attempts) * 100.0, 1) if attempts > 0 else 0.0,
    }


def record_puzzle_result(puzzle_id: str, success: bool, user_id: str = "local") -> Optional[Dict[str, Any]]:
    init_db()
    intervals = [1, 3, 7, 14, 30]
    with _connect() as conn:
        row = conn.execute(
            "SELECT * FROM puzzles WHERE id = ? AND user_id = ?", (puzzle_id, user_id)
        ).fetchone()
        if not row:
            return None
        reps = int(row["reps"] or 0)
        attempts = int(row["attempts"] or 0) + 1
        solved = int(row["solved"] or 0) + (1 if success else 0)
        if success:
            new_reps = reps + 1
            new_interval = intervals[min(new_reps - 1, len(intervals) - 1)]
        else:
            new_reps = 0
            new_interval = 0
        next_due = (datetime.now(timezone.utc) + timedelta(days=new_interval)).isoformat()
        conn.execute(
            """
            UPDATE puzzles
            SET reps = ?, interval_days = ?, attempts = ?, solved = ?, due_at = ?
            WHERE id = ? AND user_id = ?
            """,
            (new_reps, new_interval, attempts, solved, next_due, puzzle_id, user_id),
        )
        conn.commit()
    return {
        "id": puzzle_id,
        "success": success,
        "nextIntervalDays": new_interval,
        "dueAt": next_due,
        "reps": new_reps,
    }


def backfill_puzzles_for_user(user_id: str = "local") -> int:
    init_db()
    total = 0
    with _connect() as conn:
        rows = conn.execute("SELECT analysis_json FROM games WHERE user_id = ?", (user_id,)).fetchall()
    for r in rows:
        try:
            a = json.loads(r["analysis_json"])
            total += extract_puzzles_from_analysis(a, user_id=user_id)
        except Exception:
            continue
    return total


# ---- Shareable Read-Only Game Links ----
def create_share_link(game_id: str, user_id: str = "local") -> Optional[str]:
    init_db()
    data = get_game(game_id, user_id=user_id)
    if not data:
        return None
    share_id = hashlib.sha256(f"share:{game_id}".encode("utf-8")).hexdigest()[:12]
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        conn.execute(
            """
            INSERT INTO shared_games (share_id, game_id, analysis_json, created_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT (share_id) DO UPDATE SET analysis_json = EXCLUDED.analysis_json
            """,
            (share_id, game_id, json.dumps(data), now_iso),
        )
        conn.commit()
    return share_id


def get_shared_game(share_id: str) -> Optional[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT analysis_json FROM shared_games WHERE share_id = ?", (share_id,)
        ).fetchone()
    if not row:
        return None
    return json.loads(row["analysis_json"])
