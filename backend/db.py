from __future__ import annotations

import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

DB_PATH = Path(__file__).resolve().parent / "history.db"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=15)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with _connect() as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS games (
                id TEXT PRIMARY KEY,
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
            "CREATE INDEX IF NOT EXISTS idx_games_created_at ON games(created_at DESC)"
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS chesscom_games (
                game_id TEXT PRIMARY KEY,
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
                synced_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_cc_games_end_time ON chesscom_games(end_time DESC)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_cc_games_username ON chesscom_games(username)"
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS daily_reports (
                report_date TEXT PRIMARY KEY,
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
                created_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


# ---- Settings helpers ----
def get_setting(key: str, default: Any = None) -> Any:
    init_db()
    with _connect() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    if not row:
        return default
    try:
        return json.loads(row["value"])
    except Exception:
        return row["value"]


def set_setting(key: str, value: Any) -> None:
    init_db()
    with _connect() as conn:
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
            (key, json.dumps(value)),
        )
        conn.commit()


def delete_setting(key: str) -> None:
    init_db()
    with _connect() as conn:
        conn.execute("DELETE FROM settings WHERE key = ?", (key,))
        conn.commit()


def get_account_settings() -> Dict[str, Any]:
    return {
        "username": get_setting("chesscom_username", ""),
        "autoSync": bool(get_setting("chesscom_auto_sync", True)),
        "autoAnalyze": bool(get_setting("chesscom_auto_analyze", False)),
        "syncIntervalSec": int(get_setting("chesscom_sync_interval", 60)),
        "defaultDepth": int(get_setting("chesscom_default_depth", 12)),
        "lastSyncedAt": get_setting("chesscom_last_synced_at", None),
        "profile": get_setting("chesscom_profile", None),
        "stats": get_setting("chesscom_stats", None),
    }


# ---- Analyzed games history ----
def make_game_id(pgn: str, depth: int) -> str:
    digest = hashlib.sha256(f"{pgn.strip()}::d={depth}".encode("utf-8")).hexdigest()
    return digest[:16]


def save_game(analysis: Dict[str, Any], source: str = "pgn", source_url: Optional[str] = None) -> str:
    init_db()
    meta = analysis.get("meta", {})
    summary = analysis.get("summary", {})
    white_s = summary.get("white", {})
    black_s = summary.get("black", {})
    opening = analysis.get("opening", {})
    pgn = analysis.get("pgn", "")
    depth = int(meta.get("depth", 14))
    game_id = analysis.get("id") or make_game_id(pgn, depth)
    analysis["id"] = game_id
    created_at = datetime.now(timezone.utc).isoformat()
    url_val = source_url or meta.get("site")

    with _connect() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO games (
                id, white, black, white_elo, black_elo,
                white_est_elo, black_est_elo, result, date,
                time_control, source, source_url, opening_eco, opening_name,
                white_accuracy, black_accuracy, total_moves, depth,
                pgn, analysis_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                game_id,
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
        # Also link back to chesscom_games inbox if this game matches a synced Chess.com URL or exact PGN
        if url_val:
            conn.execute(
                "UPDATE chesscom_games SET analyzed_game_id = ? WHERE url = ?",
                (game_id, url_val),
            )
        conn.execute(
            "UPDATE chesscom_games SET analyzed_game_id = ? WHERE pgn = ? AND (analyzed_game_id IS NULL OR analyzed_game_id = '')",
            (game_id, pgn.strip()),
        )
        conn.commit()
    return game_id


def list_games(limit: int = 50, search: Optional[str] = None) -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        if search:
            q = f"%{search.strip()}%"
            rows = conn.execute(
                """
                SELECT id, white, black, white_elo, black_elo, white_est_elo, black_est_elo,
                       result, date, time_control, source, source_url, opening_eco, opening_name,
                       white_accuracy, black_accuracy, total_moves, depth, created_at
                FROM games
                WHERE white LIKE ? OR black LIKE ? OR opening_name LIKE ? OR opening_eco LIKE ?
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (q, q, q, q, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, white, black, white_elo, black_elo, white_est_elo, black_est_elo,
                       result, date, time_control, source, source_url, opening_eco, opening_name,
                       white_accuracy, black_accuracy, total_moves, depth, created_at
                FROM games
                ORDER BY created_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
    return [dict(r) for r in rows]


def get_game(game_id: str) -> Optional[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT analysis_json FROM games WHERE id = ?", (game_id,)
        ).fetchone()
    if not row:
        return None
    return json.loads(row["analysis_json"])


def delete_game(game_id: str) -> bool:
    init_db()
    with _connect() as conn:
        conn.execute(
            "UPDATE chesscom_games SET analyzed_game_id = NULL WHERE analyzed_game_id = ?",
            (game_id,),
        )
        cur = conn.execute("DELETE FROM games WHERE id = ?", (game_id,))
        conn.commit()
        return cur.rowcount > 0


# ---- Synced Chess.com inbox helpers ----
def upsert_chesscom_games(
    username: str,
    games: List[Dict[str, Any]],
    mark_new: bool = False,
) -> List[Dict[str, Any]]:
    """Insert newly fetched Chess.com games. Returns list of newly inserted game dicts."""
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
                "SELECT 1 FROM chesscom_games WHERE game_id = ?", (gid,)
            ).fetchone()
            if exists:
                continue

            pgn_clean = g["pgn"].strip()
            # Check if already analyzed in history
            matched_row = conn.execute(
                "SELECT id FROM games WHERE source_url = ? OR pgn = ? ORDER BY created_at DESC LIMIT 1",
                (g.get("url", ""), pgn_clean),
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
                    game_id, username, url, white, black, white_elo, black_elo,
                    result, date, end_time, time_class, time_control, opening,
                    user_color, user_outcome, pgn, analyzed_game_id, is_new, synced_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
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
) -> List[Dict[str, Any]]:
    init_db()
    user_key = username.strip().lower()
    clauses = ["c.username = ?"]
    params: List[Any] = [user_key]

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
        clauses.append("(c.white LIKE ? OR c.black LIKE ? OR c.opening LIKE ?)")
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
            LEFT JOIN games g ON c.analyzed_game_id = g.id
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


def count_new_chesscom_games(username: str) -> int:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM chesscom_games WHERE username = ? AND is_new = 1",
            (username.strip().lower(),),
        ).fetchone()
    return int(row["cnt"]) if row else 0


def count_total_chesscom_games(username: str) -> int:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT COUNT(*) AS cnt FROM chesscom_games WHERE username = ?",
            (username.strip().lower(),),
        ).fetchone()
    return int(row["cnt"]) if row else 0


def mark_chesscom_game_seen(game_id: str) -> None:
    init_db()
    with _connect() as conn:
        conn.execute("UPDATE chesscom_games SET is_new = 0 WHERE game_id = ?", (game_id,))
        conn.commit()


def mark_all_chesscom_games_seen(username: str) -> None:
    init_db()
    with _connect() as conn:
        conn.execute(
            "UPDATE chesscom_games SET is_new = 0 WHERE username = ?",
            (username.strip().lower(),),
        )
        conn.commit()


def link_chesscom_game_analysis(game_id: str, analyzed_game_id: str) -> None:
    init_db()
    with _connect() as conn:
        conn.execute(
            "UPDATE chesscom_games SET analyzed_game_id = ? WHERE game_id = ?",
            (analyzed_game_id, game_id),
        )
        conn.commit()


def clear_chesscom_games(username: Optional[str] = None) -> None:
    init_db()
    with _connect() as conn:
        if username:
            conn.execute(
                "DELETE FROM chesscom_games WHERE username = ?",
                (username.strip().lower(),),
            )
        else:
            conn.execute("DELETE FROM chesscom_games")
        conn.commit()


# ---- Daily 8 AM reports helpers ----
def save_daily_report(report: Dict[str, Any]) -> None:
    init_db()
    rdate = report["reportDate"]
    s = report.get("summary") or {}
    now_iso = datetime.now(timezone.utc).isoformat()
    with _connect() as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO daily_reports (
                report_date, username, games_count, wins, draws, losses,
                accuracy, prev_accuracy, blunders, mistakes, misses,
                report_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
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


def list_daily_reports(limit: int = 60) -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT report_date, username, games_count, wins, draws, losses,
                   accuracy, prev_accuracy, blunders, mistakes, misses, created_at
            FROM daily_reports
            ORDER BY report_date DESC
            LIMIT ?
            """,
            (limit,),
        ).fetchall()
    return [dict(r) for r in rows]


def get_daily_report(report_date: str) -> Optional[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        row = conn.execute(
            "SELECT report_json FROM daily_reports WHERE report_date = ?",
            (report_date,),
        ).fetchone()
    if not row:
        return None
    return json.loads(row["report_json"])
