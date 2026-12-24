from __future__ import annotations

import io
import json
import re
from typing import Any, Dict, List, Optional

import chess
import chess.pgn
import httpx

USER_AGENT = "LocalChessAnalyzer/1.0 (personal local game review tool)"


def _parse_elo(raw: Optional[str]) -> Optional[int]:
    if raw is None:
        return None
    try:
        v = int(str(raw).strip())
        return v if 100 <= v <= 4000 else None
    except ValueError:
        return None


def _extract_opening_from_url(url: str) -> str:
    if not url:
        return ""
    slug = url.rstrip("/").split("/")[-1]
    slug = re.sub(r"\.\.\..*$", "", slug)
    return slug.replace("-", " ").strip()


def extract_clocks_from_pgn(game: chess.pgn.Game) -> List[Optional[str]]:
    """Extract [%clk h:mm:ss] annotations for each mainline ply."""
    clocks: List[Optional[str]] = []
    node = game
    pattern = re.compile(r"\[%clk\s+([0-9:.]+)\]")
    while node.variations:
        node = node.variations[0]
        comment = node.comment or ""
        m = pattern.search(comment)
        clocks.append(m.group(1) if m else None)
    return clocks


def parse_termination(
    raw_termination: str = "",
    result: str = "*",
    white_name: str = "White",
    black_name: str = "Black",
    final_board: Optional[chess.Board] = None,
) -> Dict[str, Any]:
    """Normalize game ending reason from PGN Termination header, Chess.com API, or final board."""
    raw = (raw_termination or "").strip()
    low = raw.lower()
    winner: Optional[str] = "white" if result == "1-0" else "black" if result == "0-1" else None
    winner_name = white_name if winner == "white" else black_name if winner == "black" else None

    reason = "unknown"
    label = "Game Over"

    if final_board is not None and final_board.is_checkmate():
        reason = "checkmate"
        label = "Checkmate"
        if winner is None:
            winner = "black" if final_board.turn == chess.WHITE else "white"
            winner_name = white_name if winner == "white" else black_name
    elif "checkmate" in low or "checkmated" in low:
        reason = "checkmate"
        label = "Checkmate"
    elif "resign" in low:
        reason = "resignation"
        label = "Resignation"
    elif "abandon" in low:
        reason = "abandonment"
        label = "Abandonment"
    elif "timevsinsufficient" in low or ("time" in low and "insufficient" in low):
        reason = "insufficient"
        label = "Timeout vs Insufficient Material"
    elif "on time" in low or "timeout" in low or "time forfeit" in low or "flagged" in low:
        reason = "timeout"
        label = "Timeout"
    elif "stalemate" in low or (final_board is not None and final_board.is_stalemate()):
        reason = "stalemate"
        label = "Stalemate"
    elif "repetition" in low or (final_board is not None and final_board.is_repetition(3)):
        reason = "repetition"
        label = "Threefold Repetition"
    elif "insufficient" in low or (final_board is not None and final_board.is_insufficient_material()):
        reason = "insufficient"
        label = "Insufficient Material"
    elif "50" in low or "fifty" in low or (final_board is not None and final_board.can_claim_fifty_moves()):
        reason = "fifty_move"
        label = "50-Move Rule"
    elif "agree" in low:
        reason = "agreement"
        label = "Agreement"
    elif result == "1/2-1/2":
        reason = "draw"
        label = "Draw"

    if winner_name:
        if reason == "resignation":
            summary = f"{winner_name} won by resignation"
        elif reason == "abandonment":
            summary = f"{winner_name} won — game abandoned"
        elif reason == "timeout":
            summary = f"{winner_name} won on time"
        elif reason == "checkmate":
            summary = f"{winner_name} won by checkmate"
        else:
            summary = raw or f"{winner_name} won"
    elif result == "1/2-1/2":
        if reason in ("stalemate", "repetition", "insufficient", "fifty_move", "agreement"):
            summary = f"Draw by {label.lower()}"
        else:
            summary = raw or "Game drawn"
    else:
        summary = raw or "Game in progress"

    return {
        "reason": reason,
        "label": label,
        "winner": winner,
        "winnerName": winner_name,
        "result": result,
        "summary": summary,
        "raw": raw,
    }


def _chesscom_result_label(w_res: str, b_res: str) -> str:
    combined = {str(w_res).lower(), str(b_res).lower()}
    if "resigned" in combined:
        return "Won by resignation"
    if "abandoned" in combined:
        return "Won - game abandoned"
    if "timeout" in combined:
        return "Won on time"
    if "checkmated" in combined:
        return "Won by checkmate"
    if "stalemate" in combined:
        return "Game drawn by stalemate"
    if "timevsinsufficient" in combined:
        return "Game drawn by timeout vs insufficient material"
    if "insufficient" in combined:
        return "Game drawn by insufficient material"
    if "repetition" in combined:
        return "Game drawn by repetition"
    if "agreed" in combined:
        return "Game drawn by agreement"
    if "50move" in combined:
        return "Game drawn by 50-move rule"
    return ""


def parse_pgn_meta(pgn_text: str) -> Dict[str, Any]:
    game = chess.pgn.read_game(io.StringIO(pgn_text.strip()))
    if game is None:
        raise ValueError("Could not parse PGN. Make sure it contains valid chess moves.")
    h = game.headers
    moves = list(game.mainline_moves())
    if not moves:
        raise ValueError("PGN does not contain any moves.")
    return {
        "white": h.get("White", "White") or "White",
        "black": h.get("Black", "Black") or "Black",
        "whiteElo": _parse_elo(h.get("WhiteElo")),
        "blackElo": _parse_elo(h.get("BlackElo")),
        "result": h.get("Result", "*"),
        "date": h.get("UTCDate") or h.get("Date", ""),
        "event": h.get("Event", ""),
        "site": h.get("Site", ""),
        "timeControl": h.get("TimeControl", ""),
        "eco": h.get("ECO", ""),
        "opening": h.get("Opening") or _extract_opening_from_url(h.get("ECOUrl", "")),
        "termination": h.get("Termination", ""),
        "moveCount": (len(moves) + 1) // 2,
        "plyCount": len(moves),
    }


async def fetch_chesscom_games(username: str, limit: int = 25) -> List[Dict[str, Any]]:
    user = username.strip().lower()
    if not user:
        raise ValueError("Username cannot be empty.")

    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=20.0, headers=headers, follow_redirects=True) as client:
        arch_resp = await client.get(f"https://api.chess.com/pub/player/{user}/games/archives")
        if arch_resp.status_code == 404:
            raise ValueError(f"Chess.com player '{username}' was not found.")
        arch_resp.raise_for_status()
        archives = arch_resp.json().get("archives", [])
        if not archives:
            return []

        collected: List[Dict[str, Any]] = []
        # Walk archives from newest to oldest until we have `limit` games
        for arch_url in reversed(archives[-4:]):
            g_resp = await client.get(arch_url)
            if g_resp.status_code != 200:
                continue
            games = g_resp.json().get("games", [])
            for g in reversed(games):
                pgn = g.get("pgn")
                if not pgn or g.get("rules", "chess") != "chess":
                    continue
                white = g.get("white", {})
                black = g.get("black", {})
                w_res = white.get("result", "")
                b_res = black.get("result", "")
                if w_res == "win":
                    result = "1-0"
                elif b_res == "win":
                    result = "0-1"
                else:
                    result = "1/2-1/2"
                date_str = ""
                end_time = g.get("end_time")
                if end_time:
                    from datetime import datetime, timezone

                    date_str = datetime.fromtimestamp(end_time, tz=timezone.utc).strftime("%Y.%m.%d")

                eco_url = g.get("eco", "")
                collected.append(
                    {
                        "id": str(g.get("uuid") or g.get("url", "")),
                        "source": "chesscom",
                        "url": g.get("url", ""),
                        "white": white.get("username", "White"),
                        "black": black.get("username", "Black"),
                        "whiteElo": white.get("rating"),
                        "blackElo": black.get("rating"),
                        "result": result,
                        "date": date_str,
                        "endTime": int(end_time or 0),
                        "timeClass": g.get("time_class", ""),
                        "timeControl": g.get("time_control", ""),
                        "opening": _extract_opening_from_url(eco_url),
                        "termination": _chesscom_result_label(w_res, b_res),
                        "userColor": "white" if white.get("username", "").lower() == user else "black",
                        "pgn": pgn,
                    }
                )
                if len(collected) >= limit:
                    return collected
        return collected


async def fetch_chesscom_profile(username: str) -> Dict[str, Any]:
    """Fetch public Chess.com player profile and live ratings."""
    user = username.strip().lower()
    if not user:
        raise ValueError("Username cannot be empty.")

    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=15.0, headers=headers, follow_redirects=True) as client:
        prof_resp = await client.get(f"https://api.chess.com/pub/player/{user}")
        if prof_resp.status_code == 404:
            raise ValueError(f"Chess.com player '{username}' was not found.")
        prof_resp.raise_for_status()
        p = prof_resp.json()

        stats_data: Dict[str, Any] = {}
        stats_resp = await client.get(f"https://api.chess.com/pub/player/{user}/stats")
        if stats_resp.status_code == 200:
            raw_stats = stats_resp.json()
            for key, label in [
                ("chess_rapid", "rapid"),
                ("chess_blitz", "blitz"),
                ("chess_bullet", "bullet"),
                ("chess_daily", "daily"),
            ]:
                sec = raw_stats.get(key) or {}
                last = sec.get("last") or {}
                best = sec.get("best") or {}
                rec = sec.get("record") or {}
                if last.get("rating"):
                    stats_data[label] = {
                        "rating": last.get("rating"),
                        "best": best.get("rating"),
                        "win": rec.get("win", 0),
                        "loss": rec.get("loss", 0),
                        "draw": rec.get("draw", 0),
                    }

        return {
            "profile": {
                "username": p.get("username", user),
                "name": p.get("name") or p.get("username", user),
                "avatar": p.get("avatar"),
                "title": p.get("title"),
                "country": (p.get("country") or "").rstrip("/").split("/")[-1],
                "url": p.get("url", f"https://www.chess.com/member/{user}"),
            },
            "stats": stats_data,
        }


async def fetch_lichess_games(username: str, limit: int = 25) -> List[Dict[str, Any]]:
    user = username.strip()
    if not user:
        raise ValueError("Username cannot be empty.")

    headers = {"User-Agent": USER_AGENT, "Accept": "application/x-ndjson"}
    params = {
        "max": str(min(max(limit, 1), 50)),
        "opening": "true",
        "pgnInJson": "true",
        "clocks": "true",
        "perfType": "ultraBullet,bullet,blitz,rapid,classical,correspondence",
    }
    async with httpx.AsyncClient(timeout=25.0, headers=headers, follow_redirects=True) as client:
        resp = await client.get(f"https://lichess.org/api/games/user/{user}", params=params)
        if resp.status_code == 404:
            raise ValueError(f"Lichess player '{username}' was not found.")
        resp.raise_for_status()

        results: List[Dict[str, Any]] = []
        for line in resp.text.splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                g = json.loads(line)
            except json.JSONDecodeError:
                continue
            pgn = g.get("pgn")
            if not pgn:
                continue
            players = g.get("players", {})
            w = players.get("white", {})
            b = players.get("black", {})
            w_name = (w.get("user") or {}).get("name", "Anonymous")
            b_name = (b.get("user") or {}).get("name", "Anonymous")
            winner = g.get("winner")
            result = "1-0" if winner == "white" else "0-1" if winner == "black" else "1/2-1/2"
            date_str = ""
            created_at = g.get("createdAt")
            if created_at:
                from datetime import datetime, timezone

                date_str = datetime.fromtimestamp(created_at / 1000.0, tz=timezone.utc).strftime("%Y.%m.%d")
            clock = g.get("clock") or {}
            tc = f"{clock.get('initial', '')}+{clock.get('increment', '')}" if clock else ""
            opening = (g.get("opening") or {}).get("name", "")
            results.append(
                {
                    "id": g.get("id", ""),
                    "source": "lichess",
                    "url": f"https://lichess.org/{g.get('id', '')}",
                    "white": w_name,
                    "black": b_name,
                    "whiteElo": w.get("rating"),
                    "blackElo": b.get("rating"),
                    "result": result,
                    "date": date_str,
                    "timeClass": g.get("speed", ""),
                    "timeControl": tc,
                    "opening": opening,
                    "userColor": "white" if w_name.lower() == user.lower() else "black",
                    "pgn": pgn,
                }
            )
        return results


_EXPLORER_CACHE: Dict[str, Dict[str, Any]] = {}


async def fetch_opening_explorer(fen: str, source: str = "masters") -> Dict[str, Any]:
    """Fetch top opening replies with W/D/B statistics from Lichess public Explorer API."""
    key = f"{source}:{fen.strip()}"
    if key in _EXPLORER_CACHE:
        return _EXPLORER_CACHE[key]

    base = "https://explorer.lichess.ovh/masters" if source == "masters" else "https://explorer.lichess.ovh/lichess"
    params: Dict[str, str] = {"fen": fen.strip(), "moves": "8", "topGames": "0", "recentGames": "0"}
    if source != "masters":
        params["ratings"] = "1600,1800,2000,2200,2500"
        params["speeds"] = "blitz,rapid,classical"

    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=10.0, headers=headers) as client:
        resp = await client.get(base, params=params)
        if resp.status_code != 200:
            return {"source": source, "opening": None, "total": 0, "moves": []}
        data = resp.json()

    w_tot = int(data.get("white", 0))
    d_tot = int(data.get("draws", 0))
    b_tot = int(data.get("black", 0))
    total = w_tot + d_tot + b_tot
    moves = []
    for m in (data.get("moves") or [])[:8]:
        mw = int(m.get("white", 0))
        md = int(m.get("draws", 0))
        mb = int(m.get("black", 0))
        mt = mw + md + mb
        if mt == 0:
            continue
        moves.append(
            {
                "san": m.get("san"),
                "uci": m.get("uci"),
                "games": mt,
                "whitePct": round((mw / mt) * 100.0, 1),
                "drawPct": round((md / mt) * 100.0, 1),
                "blackPct": round((mb / mt) * 100.0, 1),
                "avgRating": m.get("averageRating"),
            }
        )

    result = {
        "source": source,
        "opening": data.get("opening"),
        "total": total,
        "whitePct": round((w_tot / total) * 100.0, 1) if total else 0,
        "drawPct": round((d_tot / total) * 100.0, 1) if total else 0,
        "blackPct": round((b_tot / total) * 100.0, 1) if total else 0,
        "moves": moves,
    }
    if len(_EXPLORER_CACHE) > 400:
        _EXPLORER_CACHE.clear()
    _EXPLORER_CACHE[key] = result
    return result
