from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone
import io
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional

import chess
import chess.pgn
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from auth import (
    change_account_password,
    get_effective_user_id,
    get_optional_user,
    login_account,
    logout_account,
    register_account,
    require_user,
)
from classifier import (
    CLASSIFICATION_META,
    classify_move,
    detect_phase,
    net_material,
    parse_clock_seconds,
    score_to_mover_cp,
    score_to_mover_win_pct,
    summarize_player,
)
from daily_report import default_yesterday_str, generate_daily_report
from dashboard import compute_dashboard
from db import (
    backfill_puzzles_for_user,
    clear_chesscom_games,
    count_new_chesscom_games,
    count_total_chesscom_games,
    create_share_link,
    delete_game,
    delete_setting,
    export_user_data,
    extract_puzzles_from_analysis,
    get_account_settings,
    get_daily_report,
    get_db_info,
    get_game,
    get_puzzle_stats,
    get_shared_game,
    import_user_data,
    init_db,
    link_chesscom_game_analysis,
    list_all_user_ids,
    list_chesscom_games,
    list_daily_reports,
    list_games,
    list_puzzles,
    make_game_id,
    mark_all_chesscom_games_seen,
    mark_chesscom_game_seen,
    record_puzzle_result,
    save_game,
    set_setting,
    upsert_chesscom_games,
)
from engine_service import stockfish
from explainer import explain_move
from importers import (
    extract_clocks_from_pgn,
    fetch_chesscom_games,
    fetch_chesscom_profile,
    fetch_lichess_games,
    fetch_opening_explorer,
    parse_pgn_meta,
    parse_termination,
)
from notifier import send_daily_notifications
from openings import detect_opening, is_book_ply

app = FastAPI(title="Chess Analyzer API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---- Live Chess.com auto-sync state ----
_sync_lock = asyncio.Lock()
_sync_task: Optional[asyncio.Task] = None
_auto_analyze_task: Optional[asyncio.Task] = None
_auto_analyze_queue: List[Dict[str, Any]] = []
_sync_state: Dict[str, Any] = {
    "syncing": False,
    "autoAnalyzing": False,
    "currentAutoGame": None,
    "lastError": None,
    "lastNewAdded": 0,
}


async def _run_auto_analyze_worker(user_id: str = "local") -> None:
    while _auto_analyze_queue:
        item = _auto_analyze_queue.pop(0)
        uid = item.get("_userId", user_id)
        settings = get_account_settings(user_id=uid)
        if not settings["autoAnalyze"] or not settings["username"]:
            continue
        depth = max(8, min(16, int(settings.get("defaultDepth", 12))))
        _sync_state["autoAnalyzing"] = True
        _sync_state["currentAutoGame"] = f"{item.get('white', '?')} vs {item.get('black', '?')}"
        try:
            def _do(_item=item, _uid=uid, _depth=depth):
                res = _run_full_game_analysis_sync(
                    _item["pgn"], _depth, 3, "chesscom", _item.get("url"), lambda _: None, user_id=_uid
                )
                if _item.get("gameId"):
                    link_chesscom_game_analysis(_item["gameId"], res["id"], user_id=_uid)
                return res

            await asyncio.get_running_loop().run_in_executor(None, _do)
        except Exception as exc:
            _sync_state["lastError"] = f"Auto-review error: {exc}"
    _sync_state["autoAnalyzing"] = False
    _sync_state["currentAutoGame"] = None


async def perform_chesscom_sync(
    username: Optional[str] = None,
    limit: int = 40,
    mark_new: bool = True,
    refresh_profile: bool = True,
    user_id: str = "local",
) -> Dict[str, Any]:
    global _auto_analyze_task
    async with _sync_lock:
        settings = get_account_settings(user_id=user_id)
        target_user = (username or settings["username"] or "").strip()
        if not target_user:
            return {"ok": False, "added": 0, "message": "No Chess.com account connected."}

        _sync_state["syncing"] = True
        _sync_state["lastError"] = None
        try:
            if refresh_profile:
                info = await fetch_chesscom_profile(target_user)
                set_setting("chesscom_profile", info["profile"], user_id=user_id)
                set_setting("chesscom_stats", info["stats"], user_id=user_id)

            games = await fetch_chesscom_games(target_user, limit=limit)
            added = upsert_chesscom_games(target_user, games, mark_new=mark_new, user_id=user_id)
            now_iso = datetime.now(timezone.utc).isoformat()
            set_setting("chesscom_last_synced_at", now_iso, user_id=user_id)
            _sync_state["lastNewAdded"] = len(added)

            if mark_new and added and settings["autoAnalyze"]:
                for g in added[:3]:
                    if not g.get("analyzedGameId"):
                        g_copy = dict(g)
                        g_copy["_userId"] = user_id
                        _auto_analyze_queue.append(g_copy)
                if _auto_analyze_task is None or _auto_analyze_task.done():
                    _auto_analyze_task = asyncio.create_task(_run_auto_analyze_worker(user_id))

            return {
                "ok": True,
                "username": target_user,
                "added": len(added),
                "totalFetched": len(games),
                "lastSyncedAt": now_iso,
            }
        except Exception as exc:
            _sync_state["lastError"] = str(exc)
            raise
        finally:
            _sync_state["syncing"] = False


async def _background_sync_loop() -> None:
    profile_counter = 0
    await asyncio.sleep(4)
    while True:
        try:
            profile_counter += 1
            min_interval = 60
            user_ids = list_all_user_ids()
            for uid in user_ids:
                settings = get_account_settings(user_id=uid)
                min_interval = min(min_interval, max(30, min(600, int(settings.get("syncIntervalSec", 60)))))
                if settings["username"] and settings["autoSync"]:
                    await perform_chesscom_sync(
                        username=settings["username"],
                        limit=20,
                        mark_new=True,
                        refresh_profile=(profile_counter % 3 == 1),
                        user_id=uid,
                    )
            await asyncio.sleep(min_interval)
        except asyncio.CancelledError:
            break
        except Exception:
            await asyncio.sleep(45)


_daily_task: Optional[asyncio.Task] = None
_daily_running: bool = False


def _is_windows_task_installed() -> bool:
    if os.name != "nt":
        return False
    try:
        res = subprocess.run(
            ["schtasks", "/Query", "/TN", "ChessReview-Daily-8AM"],
            capture_output=True,
            text=True,
            timeout=6,
        )
        return res.returncode == 0
    except Exception:
        return False


async def _daily_8am_loop() -> None:
    """In-app backup trigger: if server is running at/after 8:00 AM and yesterday's report is missing, run it."""
    global _daily_running
    await asyncio.sleep(10)
    while True:
        try:
            now_local = datetime.now().astimezone()
            if now_local.hour >= 8 and not _daily_running:
                y_str = default_yesterday_str()
                for uid in list_all_user_ids():
                    if not get_daily_report(y_str, user_id=uid):
                        settings = get_account_settings(user_id=uid)
                        if settings["username"]:
                            _daily_running = True
                            try:
                                await perform_chesscom_sync(
                                    username=settings["username"],
                                    limit=40,
                                    mark_new=True,
                                    refresh_profile=True,
                                    user_id=uid,
                                )

                                def _do(_uid=uid, _uname=settings["username"], _depth=settings.get("defaultDepth", 12)):
                                    def _analyze_missing(pgn: str, depth: int, url: Optional[str]):
                                        return _run_full_game_analysis_sync(
                                            pgn, depth, 3, "chesscom", url, lambda _: None, user_id=_uid
                                        )
                                    return generate_daily_report(
                                        report_date=y_str,
                                        username=_uname,
                                        analyze_missing_fn=_analyze_missing,
                                        depth=_depth,
                                        user_id=_uid,
                                    )

                                await asyncio.get_running_loop().run_in_executor(None, _do)
                            finally:
                                _daily_running = False
            await asyncio.sleep(120)
        except asyncio.CancelledError:
            break
        except Exception:
            _daily_running = False
            await asyncio.sleep(180)


@app.on_event("startup")
async def on_startup() -> None:
    global _sync_task, _daily_task
    init_db()
    _sync_task = asyncio.create_task(_background_sync_loop())
    _daily_task = asyncio.create_task(_daily_8am_loop())


@app.on_event("shutdown")
async def on_shutdown() -> None:
    if _sync_task and not _sync_task.done():
        _sync_task.cancel()
    if _auto_analyze_task and not _auto_analyze_task.done():
        _auto_analyze_task.cancel()
    if _daily_task and not _daily_task.done():
        _daily_task.cancel()
    stockfish.close()


# ---- Request models ----
class RegisterRequest(BaseModel):
    email: str
    password: str
    displayName: str = ""
    importLocal: bool = True


class LoginRequest(BaseModel):
    email: str
    password: str


class ChangePasswordRequest(BaseModel):
    oldPassword: str
    newPassword: str


class PuzzleAttemptRequest(BaseModel):
    success: bool


class PlayEngineMoveRequest(BaseModel):
    fen: str
    level: str = "medium"


class EnhanceCoachRequest(BaseModel):
    fen: str
    playedSan: str
    bestSan: Optional[str] = None
    classification: str
    evalBefore: str
    evalAfter: str
    whyBest: str
    reasons: List[str] = []


class AnalyzeGameRequest(BaseModel):
    pgn: str
    depth: int = Field(default=13, ge=8, le=22)
    multipv: int = Field(default=3, ge=1, le=5)
    source: str = "pgn"
    sourceUrl: Optional[str] = None
    forceReanalyze: bool = False


class AnalyzePositionRequest(BaseModel):
    fen: str
    depth: int = Field(default=16, ge=8, le=26)
    multipv: int = Field(default=3, ge=1, le=5)
    includeThreat: bool = False


class ConnectAccountRequest(BaseModel):
    username: str
    autoSync: bool = True
    autoAnalyze: bool = False
    syncIntervalSec: int = Field(default=60, ge=30, le=600)
    defaultDepth: int = Field(default=12, ge=8, le=18)


class UpdateAccountSettingsRequest(BaseModel):
    autoSync: Optional[bool] = None
    autoAnalyze: Optional[bool] = None
    syncIntervalSec: Optional[int] = Field(default=None, ge=30, le=600)
    defaultDepth: Optional[int] = Field(default=None, ge=8, le=18)


class RunDailyReportRequest(BaseModel):
    date: Optional[str] = None


class ExplainCustomMoveRequest(BaseModel):
    fen: str
    moveUci: str
    depth: int = Field(default=14, ge=8, le=22)


# ---- Helpers ----
def _sse(event: str, payload: Dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload)}\n\n"


def _run_full_game_analysis_sync(
    pgn_text: str,
    depth: int,
    multipv: int,
    source: str,
    source_url: Optional[str],
    progress_cb,
    user_id: str = "local",
) -> Dict[str, Any]:
    game = chess.pgn.read_game(io.StringIO(pgn_text.strip()))
    if game is None:
        raise ValueError("Invalid PGN format. Could not read game.")

    meta = parse_pgn_meta(pgn_text)
    clocks = extract_clocks_from_pgn(game)
    moves_list = list(game.mainline_moves())
    if not moves_list:
        raise ValueError("PGN has no moves to analyze.")

    # Pre-compute SANs & FENs
    board = game.board()
    start_fen = board.fen()
    san_moves: List[str] = []
    fens_after: List[str] = []
    for mv in moves_list:
        san_moves.append(board.san(mv))
        board.push(mv)
        fens_after.append(board.fen())

    opening = detect_opening(san_moves)
    # Fallback to PGN opening header if our book only matched generically
    if opening["name"] in ("Uncommon Opening", "Starting Position") and meta.get("opening"):
        opening["name"] = meta["opening"]
    if not opening["eco"] and meta.get("eco"):
        opening["eco"] = meta["eco"]

    total_plies = len(moves_list)
    # Multi-PV=2 during batch review is ~40% faster than Multi-PV=3 while still computing
    # the exact Chess.com-style gap between the #1 and #2 move (for Great `!` detection).
    is_cloud = bool(stockfish.get_status().get("cloudTuned"))
    mpv_eval = 2 if total_plies > 1 else 1

    # Strict per-position time caps prevent Stockfish from stalling 15-25s on a single
    # sharp position on shared cloud CPUs while still reaching full depth on local CPUs.
    if depth <= 8:
        ply_time_cap = 0.30 if is_cloud else 0.50
    elif depth <= 10:
        ply_time_cap = 0.45 if is_cloud else 0.80
    elif depth <= 12:
        ply_time_cap = 0.65 if is_cloud else 1.20
    elif depth <= 14:
        ply_time_cap = 1.10 if is_cloud else 2.00
    else:
        ply_time_cap = 1.80 if is_cloud else 3.20

    # Evaluate every position from start_fen through end (0 .. total_plies)
    pos_evals: List[List[Dict[str, Any]]] = []
    board = chess.Board(start_fen)

    progress_cb({"stage": "evaluating", "current": 0, "total": total_plies, "message": "Initializing Stockfish..."})
    first_is_book = opening["lastBookPly"] >= 1
    first_lines = stockfish.analyse_position(
        board.fen(),
        depth=min(8, depth) if first_is_book else depth,
        multipv=1 if first_is_book else mpv_eval,
        time_limit=0.20 if first_is_book else ply_time_cap,
    )
    pos_evals.append(first_lines)

    for i, mv in enumerate(moves_list):
        ply_after = i + 1
        board.push(mv)
        is_last = i == total_plies - 1
        is_book_pos = ply_after < opening["lastBookPly"] and is_book_ply(san_moves, ply_after)
        if board.is_game_over():
            lines = stockfish.analyse_position(board.fen(), depth=1, multipv=1)
        elif is_book_pos:
            lines = stockfish.analyse_position(
                board.fen(),
                depth=min(8, depth),
                multipv=1,
                time_limit=0.20,
            )
        else:
            lines = stockfish.analyse_position(
                board.fen(),
                depth=depth,
                multipv=1 if is_last else mpv_eval,
                time_limit=ply_time_cap,
            )
        pos_evals.append(lines)
        progress_cb({
            "stage": "evaluating",
            "current": i + 1,
            "total": total_plies,
            "moveSan": san_moves[i],
            "eval": lines[0]["score"]["display"] if lines else "0.00",
        })

    # Classify & explain every move (with time-management tracking & tactical boost)
    analyzed_moves: List[Dict[str, Any]] = []
    board = chess.Board(start_fen)
    opp_prev_win_loss = 0.0
    prev_clk_sec: Dict[str, Optional[float]] = {"white": None, "black": None}
    tc_raw = str(meta.get("timeControl") or "")
    tc_inc = 0.0
    if "+" in tc_raw:
        try:
            tc_inc = float(tc_raw.split("+", 1)[1])
        except ValueError:
            tc_inc = 0.0

    for i, mv in enumerate(moves_list):
        ply = i + 1
        mover_is_white = board.turn == chess.WHITE
        color_str = "white" if mover_is_white else "black"
        move_number = (i // 2) + 1
        san = san_moves[i]

        lines_before = pos_evals[i]
        lines_after = pos_evals[i + 1]

        best_line = lines_before[0] if lines_before else None
        second_line = lines_before[1] if len(lines_before) >= 2 else None
        after_best = lines_after[0] if lines_after else None

        score_before = best_line["score"] if best_line else {"type": "cp", "mate": None, "cp": 0, "display": "0.00"}
        score_after = after_best["score"] if after_best else {"type": "cp", "mate": None, "cp": 0, "display": "0.00"}

        win_before = score_to_mover_win_pct(score_before, mover_is_white)
        win_after = score_to_mover_win_pct(score_after, mover_is_white)
        cp_before = score_to_mover_cp(score_before, mover_is_white)
        cp_after = score_to_mover_cp(score_after, mover_is_white)

        # Tactical mate-detection boost on sharp swings for local/non-cloud CPUs
        if (not is_cloud) and abs(cp_before - cp_after) >= 220 and score_after["type"] != "mate" and not board.is_game_over():
            try:
                boosted = stockfish.analyse_position(
                    board.fen(), depth=min(depth + 2, 16), multipv=2, time_limit=ply_time_cap * 1.4, use_cache=True
                )
                if boosted:
                    lines_before = boosted
                    best_line = boosted[0]
                    second_line = boosted[1] if len(boosted) >= 2 else second_line
                    score_before = best_line["score"]
                    win_before = score_to_mover_win_pct(score_before, mover_is_white)
                    cp_before = score_to_mover_cp(score_before, mover_is_white)
            except Exception:
                pass

        # If the move IS the engine's #1 move, clamp tiny horizon noise so it reads cleanly
        best_move_uci = best_line["bestMoveUci"] if best_line else None
        best_move_san = best_line["bestMoveSan"] if best_line else None
        if best_move_uci and mv.uci() == best_move_uci and win_after < win_before:
            win_after = win_before
            cp_after = cp_before

        second_best_win = (
            score_to_mover_win_pct(second_line["score"], mover_is_white)
            if second_line
            else None
        )

        # Check book status (stop marking book once we leave book lines)
        book_flag = ply <= opening["lastBookPly"] and is_book_ply(san_moves, ply)

        best_pv_uci = best_line["pvUci"] if best_line else []
        after_pv_uci = after_best["pvUci"] if after_best else []

        cls_result = classify_move(
            board_before=board,
            move=mv,
            best_move_uci=best_move_uci,
            win_before=win_before,
            win_after=win_after,
            cp_before=cp_before,
            cp_after=cp_after,
            score_before=score_before,
            score_after=score_after,
            second_best_win=second_best_win,
            after_pv_uci=after_pv_uci,
            is_book=book_flag,
            opp_prev_win_loss=opp_prev_win_loss,
        )

        # Quick threat lookup for blunders/mistakes (skipped on slow cloud CPUs to keep reviews fast)
        threat_san = None
        if not is_cloud and cls_result["classification"] in ("blunder", "mistake") and not board.is_check():
            t = stockfish.analyse_threat(board.fen(), depth=max(6, depth - 5), time_limit=0.20)
            if t:
                threat_san = t.get("moveSan")

        coach = explain_move(
            board_before=board,
            move=mv,
            san=san,
            best_move_uci=best_move_uci,
            best_move_san=best_move_san,
            classification=cls_result["classification"],
            score_before=score_before,
            score_after=score_after,
            best_pv_uci=best_pv_uci,
            after_pv_uci=after_pv_uci,
            win_loss=cls_result["winLoss"],
            is_sacrifice=cls_result["isSacrifice"],
            sacrificed_piece=cls_result["sacrificedPiece"],
            ply=ply,
            opening_name=opening["name"],
            threat_san=threat_san,
            sacrifice_type=cls_result.get("sacrificeType"),
        )

        phase = detect_phase(board, ply)
        is_capture = board.is_capture(mv)
        is_castle = board.is_castling(mv)

        fen_before = board.fen()
        board.push(mv)
        fen_after = board.fen()
        is_check = board.is_check()
        is_checkmate = board.is_checkmate()

        # White-perspective eval for graph
        white_win_pct = score_to_mover_win_pct(score_after, True)

        clk_str = clocks[i] if i < len(clocks) else None
        clk_sec = parse_clock_seconds(clk_str)
        time_spent: Optional[float] = None
        if clk_sec is not None and prev_clk_sec[color_str] is not None:
            raw_diff = (prev_clk_sec[color_str] - clk_sec) + tc_inc
            time_spent = round(max(0.0, raw_diff), 1)
        if clk_sec is not None:
            prev_clk_sec[color_str] = clk_sec

        time_trouble = clk_sec is not None and clk_sec < 30.0
        rushed_move = (
            time_spent is not None
            and clk_sec is not None
            and clk_sec >= 60.0
            and time_spent < 2.5
            and ply > 10
        )

        if cls_result["classification"] in ("blunder", "mistake", "miss"):
            if time_trouble and "Time Trouble" not in coach["tags"]:
                coach["tags"].append("Time Trouble")
                coach["reasons"].append(f"Played under severe time pressure ({int(clk_sec)}s left on clock).")
            elif rushed_move and "Rushed" not in coach["tags"]:
                coach["tags"].append("Rushed")
                coach["reasons"].append(f"Moved quickly in {time_spent}s while still having plenty of time ({int(clk_sec)}s left).")

        analyzed_moves.append(
            {
                "ply": ply,
                "moveNumber": move_number,
                "color": color_str,
                "san": san,
                "uci": mv.uci(),
                "from": chess.square_name(mv.from_square),
                "to": chess.square_name(mv.to_square),
                "promotion": chess.piece_symbol(mv.promotion) if mv.promotion else None,
                "fenBefore": fen_before,
                "fenAfter": fen_after,
                "clock": clk_str,
                "clockSec": round(clk_sec, 1) if clk_sec is not None else None,
                "timeSpentSec": time_spent,
                "timeTrouble": time_trouble,
                "rushedMove": rushed_move,
                "phase": phase,
                "isCapture": is_capture,
                "isCastle": is_castle,
                "isCheck": is_check,
                "isCheckmate": is_checkmate,
                "materialWhite": net_material(board, chess.WHITE),
                "evalBefore": score_before,
                "evalAfter": score_after,
                "whiteWinPct": round(white_win_pct, 1),
                "bestMoveUci": best_move_uci,
                "bestMoveSan": best_move_san,
                "topLinesBefore": lines_before[:multipv],
                "topLinesAfter": lines_after[:multipv],
                "classification": cls_result["classification"],
                "label": cls_result["label"],
                "symbol": cls_result["symbol"],
                "colorHex": cls_result["color"],
                "winBefore": cls_result["winBefore"],
                "winAfter": cls_result["winAfter"],
                "winLoss": cls_result["winLoss"],
                "cpLoss": cls_result["cpLoss"],
                "accuracy": cls_result["accuracy"],
                "gapOverSecond": cls_result["gapOverSecond"],
                "isSacrifice": cls_result["isSacrifice"],
                "coach": coach,
            }
        )

        opp_prev_win_loss = cls_result["winLoss"]

    white_summary = summarize_player(
        analyzed_moves, "white", meta.get("whiteElo"), meta.get("blackElo")
    )
    black_summary = summarize_player(
        analyzed_moves, "black", meta.get("blackElo"), meta.get("whiteElo")
    )

    meta["depth"] = depth
    meta["multipv"] = multipv
    meta["engine"] = stockfish.get_status()["name"]

    final_board = chess.Board(analyzed_moves[-1]["fenAfter"]) if analyzed_moves else chess.Board(start_fen)
    termination = parse_termination(
        raw_termination=meta.get("termination", ""),
        result=meta.get("result", "*"),
        white_name=meta.get("white", "White"),
        black_name=meta.get("black", "Black"),
        final_board=final_board,
    )
    meta["terminationObj"] = termination
    if not meta.get("termination"):
        meta["termination"] = termination["summary"]

    # Game-level phase transition plies for graph dividers
    phase_starts: Dict[str, Optional[int]] = {"opening": 1, "middlegame": None, "endgame": None}
    for m in analyzed_moves:
        ph = m["phase"]
        if ph == "middlegame" and phase_starts["middlegame"] is None:
            phase_starts["middlegame"] = m["ply"]
        if ph == "endgame" and phase_starts["endgame"] is None:
            phase_starts["endgame"] = m["ply"]

    result = {
        "id": make_game_id(pgn_text, depth, user_id=user_id),
        "meta": meta,
        "termination": termination,
        "opening": opening,
        "startFen": start_fen,
        "startEval": pos_evals[0][0]["score"] if pos_evals[0] else {"type": "cp", "mate": None, "cp": 0, "display": "0.00"},
        "startLines": pos_evals[0][:multipv],
        "phaseStarts": phase_starts,
        "pgn": pgn_text.strip(),
        "moves": analyzed_moves,
        "summary": {
            "white": white_summary,
            "black": black_summary,
        },
        "classifications": CLASSIFICATION_META,
    }

    save_game(result, source=source, source_url=source_url or meta.get("site"), user_id=user_id)
    try:
        extract_puzzles_from_analysis(result, user_id=user_id)
    except Exception:
        pass
    return result


# ---- Endpoints ----
@app.get("/api/health")
def health() -> Dict[str, Any]:
    return {"ok": True, "engine": stockfish.get_status(), "database": get_db_info()}


# ---- Authentication & Cross-Device Account Endpoints ----
@app.get("/api/auth/me")
def api_auth_me(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    user = get_optional_user(authorization)
    return {"authenticated": user is not None, "user": user}


@app.post("/api/auth/register")
def api_auth_register(req: RegisterRequest) -> Dict[str, Any]:
    try:
        return register_account(req.email, req.password, req.displayName, import_local=req.importLocal)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/api/auth/login")
def api_auth_login(req: LoginRequest) -> Dict[str, Any]:
    try:
        return login_account(req.email, req.password)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))


@app.post("/api/auth/logout")
def api_auth_logout(authorization: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    logout_account(authorization)
    return {"ok": True}


@app.post("/api/auth/change-password")
def api_auth_change_password(req: ChangePasswordRequest, user: Dict[str, Any] = Depends(require_user)) -> Dict[str, Any]:
    try:
        change_account_password(user["id"], user["email"], req.oldPassword, req.newPassword)
        return {"ok": True}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/api/explorer")
async def api_opening_explorer(fen: str, source: str = Query(default="masters")) -> Dict[str, Any]:
    try:
        chess.Board(fen)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"Invalid FEN: {e}")
    return await fetch_opening_explorer(fen, source=source)


@app.get("/api/puzzles")
def api_list_puzzles(dueOnly: bool = False, limit: int = Query(default=40, ge=1, le=200), user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    stats = get_puzzle_stats(user_id=user_id)
    if stats["total"] == 0:
        backfill_puzzles_for_user(user_id=user_id)
        stats = get_puzzle_stats(user_id=user_id)
    return {
        "puzzles": list_puzzles(user_id=user_id, due_only=dueOnly, limit=limit),
        "stats": stats,
    }


@app.post("/api/puzzles/backfill")
def api_backfill_puzzles(user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    added = backfill_puzzles_for_user(user_id=user_id)
    return {"added": added, "stats": get_puzzle_stats(user_id=user_id)}


@app.post("/api/puzzles/{puzzle_id}/attempt")
def api_puzzle_attempt(puzzle_id: str, req: PuzzleAttemptRequest, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    res = record_puzzle_result(puzzle_id, req.success, user_id=user_id)
    if not res:
        raise HTTPException(status_code=404, detail="Puzzle not found.")
    return {**res, "stats": get_puzzle_stats(user_id=user_id)}


@app.post("/api/share/{game_id}")
def api_create_share(game_id: str, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    share_id = create_share_link(game_id, user_id=user_id)
    if not share_id:
        raise HTTPException(status_code=404, detail="Game not found.")
    return {"shareId": share_id}


@app.get("/api/share/{share_id}")
def api_get_share(share_id: str) -> Dict[str, Any]:
    data = get_shared_game(share_id)
    if not data:
        raise HTTPException(status_code=404, detail="Shared game not found.")
    return data


@app.post("/api/engine/play-move")
async def api_engine_play_move(req: PlayEngineMoveRequest) -> Dict[str, Any]:
    """Let the user play vs Stockfish from any board position / endgame."""
    try:
        board = chess.Board(req.fen)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"Invalid FEN: {e}")
    if board.is_game_over():
        return {"gameOver": True, "moveUci": None, "moveSan": None, "fenAfter": board.fen()}

    level_cfg = {
        "easy": (3, 3, 0.15),
        "medium": (7, 2, 0.30),
        "hard": (11, 1, 0.55),
        "max": (14, 1, 1.00),
    }.get(req.level.lower(), (7, 2, 0.30))
    depth, mpv, tlim = level_cfg

    def _run():
        lines = stockfish.analyse_position(board.fen(), depth=depth, multipv=mpv, time_limit=tlim, use_cache=False)
        if not lines or not lines[0].get("bestMoveUci"):
            return {"gameOver": True, "moveUci": None, "moveSan": None, "fenAfter": board.fen()}
        pick_idx = 0
        if req.level.lower() == "easy" and len(lines) >= 2:
            pick_idx = len(lines) - 1
        chosen = lines[pick_idx]
        mv = chess.Move.from_uci(chosen["bestMoveUci"])
        san = board.san(mv)
        board.push(mv)
        return {
            "gameOver": board.is_game_over(),
            "moveUci": mv.uci(),
            "moveSan": san,
            "fenAfter": board.fen(),
            "score": chosen["score"],
        }

    return await asyncio.get_running_loop().run_in_executor(None, _run)


@app.post("/api/coach/enhance")
async def api_enhance_coach(req: EnhanceCoachRequest) -> Dict[str, Any]:
    """Optional LLM natural coach explanation (activates when GEMINI_API_KEY or OPENAI_API_KEY is set)."""
    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    openai_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not gemini_key and not openai_key:
        return {"enhanced": False, "text": None, "provider": None}

    prompt = (
        f"You are a friendly grandmaster chess coach. In 2-3 clear, natural sentences explain why "
        f"{req.playedSan} ({req.classification}, eval {req.evalBefore} -> {req.evalAfter}) happened "
        f"and why {req.bestSan or req.playedSan} is best/better. "
        f"Engine notes: {req.whyBest}. Additional facts: {'; '.join(req.reasons)}."
    )
    import httpx
    async with httpx.AsyncClient(timeout=15.0) as client:
        if gemini_key:
            try:
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={gemini_key}",
                    json={"contents": [{"parts": [{"text": prompt}]}]},
                )
                if resp.status_code == 200:
                    txt = resp.json()["candidates"][0]["content"]["parts"][0]["text"].strip()
                    return {"enhanced": True, "text": txt, "provider": "gemini"}
            except Exception:
                pass
        if openai_key:
            try:
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={"Authorization": f"Bearer {openai_key}"},
                    json={
                        "model": "gpt-4o-mini",
                        "messages": [{"role": "user", "content": prompt}],
                        "max_tokens": 160,
                    },
                )
                if resp.status_code == 200:
                    txt = resp.json()["choices"][0]["message"]["content"].strip()
                    return {"enhanced": True, "text": txt, "provider": "openai"}
            except Exception:
                pass
    return {"enhanced": False, "text": None, "provider": None}


@app.post("/api/daily-reports/trigger-cloud")
async def api_trigger_cloud_daily(x_cron_secret: Optional[str] = Header(default=None)) -> Dict[str, Any]:
    """Triggered daily at 08:00 IST by GitHub Actions cron (even when your PC is off)."""
    expected = os.environ.get("DAILY_CRON_SECRET", "").strip()
    if expected and x_cron_secret != expected:
        raise HTTPException(status_code=403, detail="Invalid cron secret.")

    y_str = default_yesterday_str()
    user_ids = list_all_user_ids()
    processed = []
    for uid in user_ids:
        settings = get_account_settings(user_id=uid)
        uname = (settings.get("username") or "").strip()
        if not uname:
            continue
        try:
            await perform_chesscom_sync(username=uname, limit=40, mark_new=True, refresh_profile=True, user_id=uid)
        except Exception:
            pass

        def _do(_uid=uid, _uname=uname, _depth=min(10, int(settings.get("defaultDepth", 10)))):
            def _analyze_missing(pgn: str, depth: int, url: Optional[str]):
                return _run_full_game_analysis_sync(pgn, depth, 2, "chesscom", url, lambda _: None, user_id=_uid)
            return generate_daily_report(
                report_date=y_str,
                username=_uname,
                analyze_missing_fn=_analyze_missing,
                depth=_depth,
                user_id=_uid,
            )

        rep = await asyncio.get_running_loop().run_in_executor(None, _do)
        notified = send_daily_notifications(rep)
        processed.append({"userId": uid, "games": rep["summary"]["games"], "notified": notified})
    return {"ok": True, "date": y_str, "processed": processed}


@app.get("/api/auth/export")
def api_auth_export(user: Dict[str, Any] = Depends(require_user)) -> Dict[str, Any]:
    return export_user_data(user["id"])


@app.post("/api/auth/import")
def api_auth_import(bundle: Dict[str, Any], user: Dict[str, Any] = Depends(require_user)) -> Dict[str, Any]:
    counts = import_user_data(user["id"], bundle)
    return {"ok": True, "imported": counts}


@app.post("/api/analyze/stream")
async def analyze_game_stream(req: AnalyzeGameRequest, user_id: str = Depends(get_effective_user_id)):
    game_id = make_game_id(req.pgn, req.depth, user_id=user_id)
    if not req.forceReanalyze:
        cached = get_game(game_id, user_id=user_id)
        if cached:
            async def cached_gen():
                yield _sse("progress", {"stage": "cached", "current": len(cached["moves"]), "total": len(cached["moves"]), "message": "Loaded from history"})
                yield _sse("complete", cached)

            return StreamingResponse(cached_gen(), media_type="text/event-stream")

    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()

    def progress_cb(data: Dict[str, Any]) -> None:
        loop.call_soon_threadsafe(queue.put_nowait, ("progress", data))

    def worker() -> None:
        try:
            result = _run_full_game_analysis_sync(
                req.pgn, req.depth, req.multipv, req.source, req.sourceUrl, progress_cb, user_id=user_id
            )
            loop.call_soon_threadsafe(queue.put_nowait, ("complete", result))
        except Exception as exc:
            loop.call_soon_threadsafe(queue.put_nowait, ("error", {"message": str(exc)}))

    loop.run_in_executor(None, worker)

    async def event_gen():
        while True:
            kind, payload = await queue.get()
            yield _sse(kind, payload)
            if kind in ("complete", "error"):
                break

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/analyze/position")
async def analyze_position(req: AnalyzePositionRequest) -> Dict[str, Any]:
    try:
        chess.Board(req.fen)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=f"Invalid FEN: {e}")

    def _run():
        lines = stockfish.analyse_position(req.fen, depth=req.depth, multipv=req.multipv, time_limit=2.5)
        threat = stockfish.analyse_threat(req.fen, depth=max(8, req.depth - 5)) if req.includeThreat else None
        return {"fen": req.fen, "lines": lines, "threat": threat}

    try:
        return await asyncio.get_running_loop().run_in_executor(None, _run)
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/explain-move")
async def explain_custom_move(req: ExplainCustomMoveRequest) -> Dict[str, Any]:
    def _run():
        board = chess.Board(req.fen)
        mv = chess.Move.from_uci(req.moveUci)
        if mv not in board.legal_moves:
            raise ValueError("Illegal move for this position.")
        san = board.san(mv)
        lines_before = stockfish.analyse_position(board.fen(), depth=req.depth, multipv=2, time_limit=1.5)
        b_after = board.copy(stack=False)
        b_after.push(mv)
        lines_after = stockfish.analyse_position(b_after.fen(), depth=req.depth, multipv=1, time_limit=1.5)

        best = lines_before[0]
        second = lines_before[1] if len(lines_before) > 1 else None
        after_best = lines_after[0]
        mover_is_white = board.turn == chess.WHITE

        wb = score_to_mover_win_pct(best["score"], mover_is_white)
        wa = score_to_mover_win_pct(after_best["score"], mover_is_white)
        cpb = score_to_mover_cp(best["score"], mover_is_white)
        cpa = score_to_mover_cp(after_best["score"], mover_is_white)
        if best["bestMoveUci"] == mv.uci() and wa < wb:
            wa, cpa = wb, cpb
        sw = score_to_mover_win_pct(second["score"], mover_is_white) if second else None

        cls_res = classify_move(
            board, mv, best["bestMoveUci"], wb, wa, cpb, cpa,
            best["score"], after_best["score"], sw, after_best["pvUci"], False, 0.0
        )
        coach = explain_move(
            board, mv, san, best["bestMoveUci"], best["bestMoveSan"],
            cls_res["classification"], best["score"], after_best["score"],
            best["pvUci"], after_best["pvUci"], cls_res["winLoss"],
            cls_res["isSacrifice"], cls_res["sacrificedPiece"],
            board.ply() + 1, "", None, cls_res.get("sacrificeType")
        )
        return {
            "san": san,
            "moveUci": mv.uci(),
            "bestMoveUci": best["bestMoveUci"],
            "bestMoveSan": best["bestMoveSan"],
            "classification": cls_res,
            "evalAfter": after_best["score"],
            "coach": coach,
        }

    try:
        return await asyncio.get_running_loop().run_in_executor(None, _run)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


# ---- Connected Chess.com Account & Auto-Sync Endpoints ----
def _build_account_payload(user_id: str = "local") -> Dict[str, Any]:
    s = get_account_settings(user_id=user_id)
    uname = s["username"]
    return {
        "connected": bool(uname),
        "username": uname,
        "profile": s["profile"],
        "stats": s["stats"],
        "settings": {
            "autoSync": s["autoSync"],
            "autoAnalyze": s["autoAnalyze"],
            "syncIntervalSec": s["syncIntervalSec"],
            "defaultDepth": s["defaultDepth"],
        },
        "lastSyncedAt": s["lastSyncedAt"],
        "syncing": _sync_state["syncing"],
        "autoAnalyzing": _sync_state["autoAnalyzing"],
        "currentAutoGame": _sync_state["currentAutoGame"],
        "autoQueueCount": len(_auto_analyze_queue),
        "lastError": _sync_state["lastError"],
        "newCount": count_new_chesscom_games(uname, user_id=user_id) if uname else 0,
        "totalCount": count_total_chesscom_games(uname, user_id=user_id) if uname else 0,
    }


@app.get("/api/account")
def api_get_account(user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    return _build_account_payload(user_id=user_id)


@app.post("/api/account/connect")
async def api_connect_account(req: ConnectAccountRequest, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    clean = req.username.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Please enter your Chess.com username.")
    try:
        info = await fetch_chesscom_profile(clean)
        canonical_user = info["profile"]["username"]
        prev_user = (get_account_settings(user_id=user_id)["username"] or "").lower()
        if prev_user and prev_user != canonical_user.lower():
            clear_chesscom_games(prev_user, user_id=user_id)
            _auto_analyze_queue.clear()

        set_setting("chesscom_username", canonical_user, user_id=user_id)
        set_setting("chesscom_profile", info["profile"], user_id=user_id)
        set_setting("chesscom_stats", info["stats"], user_id=user_id)
        set_setting("chesscom_auto_sync", req.autoSync, user_id=user_id)
        set_setting("chesscom_auto_analyze", req.autoAnalyze, user_id=user_id)
        set_setting("chesscom_sync_interval", req.syncIntervalSec, user_id=user_id)
        set_setting("chesscom_default_depth", req.defaultDepth, user_id=user_id)

        sync_res = await perform_chesscom_sync(
            username=canonical_user,
            limit=40,
            mark_new=False,
            refresh_profile=False,
            user_id=user_id,
        )
        payload = _build_account_payload(user_id=user_id)
        payload["syncResult"] = sync_res
        return payload
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to connect to Chess.com: {e}")


@app.patch("/api/account/settings")
def api_update_account_settings(req: UpdateAccountSettingsRequest, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    if req.autoSync is not None:
        set_setting("chesscom_auto_sync", req.autoSync, user_id=user_id)
    if req.autoAnalyze is not None:
        set_setting("chesscom_auto_analyze", req.autoAnalyze, user_id=user_id)
    if req.syncIntervalSec is not None:
        set_setting("chesscom_sync_interval", req.syncIntervalSec, user_id=user_id)
    if req.defaultDepth is not None:
        set_setting("chesscom_default_depth", req.defaultDepth, user_id=user_id)
    return _build_account_payload(user_id=user_id)


@app.post("/api/account/disconnect")
def api_disconnect_account(clearGames: bool = Query(default=False), user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    uname = get_account_settings(user_id=user_id)["username"]
    if clearGames and uname:
        clear_chesscom_games(uname, user_id=user_id)
    _auto_analyze_queue.clear()
    for key in (
        "chesscom_username",
        "chesscom_profile",
        "chesscom_stats",
        "chesscom_last_synced_at",
    ):
        delete_setting(key, user_id=user_id)
    _sync_state["lastError"] = None
    _sync_state["lastNewAdded"] = 0
    return _build_account_payload(user_id=user_id)


@app.post("/api/account/sync")
async def api_manual_sync(user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    settings = get_account_settings(user_id=user_id)
    if not settings["username"]:
        raise HTTPException(status_code=400, detail="No Chess.com account connected.")
    try:
        res = await perform_chesscom_sync(
            username=settings["username"],
            limit=30,
            mark_new=True,
            refresh_profile=True,
            user_id=user_id,
        )
        return {**res, "account": _build_account_payload(user_id=user_id)}
    except Exception as e:
        raise HTTPException(status_code=502, detail=str(e))


@app.get("/api/account/games")
def api_get_account_games(
    limit: int = Query(default=60, ge=1, le=200),
    timeClass: Optional[str] = None,
    outcome: Optional[str] = None,
    analyzedOnly: bool = False,
    search: Optional[str] = None,
    user_id: str = Depends(get_effective_user_id),
) -> Dict[str, Any]:
    s = get_account_settings(user_id=user_id)
    uname = s["username"]
    if not uname:
        return {"connected": False, "games": [], "newCount": 0}
    games = list_chesscom_games(
        username=uname,
        limit=limit,
        time_class=timeClass,
        outcome=outcome,
        analyzed_only=analyzedOnly,
        search=search,
        user_id=user_id,
    )
    return {
        "connected": True,
        "username": uname,
        "games": games,
        "newCount": count_new_chesscom_games(uname, user_id=user_id),
    }


@app.post("/api/account/games/{game_id}/mark-seen")
def api_mark_game_seen(game_id: str, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    mark_chesscom_game_seen(game_id, user_id=user_id)
    return {"ok": True}


@app.post("/api/account/games/mark-all-seen")
def api_mark_all_seen(user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    s = get_account_settings(user_id=user_id)
    if s["username"]:
        mark_all_chesscom_games_seen(s["username"], user_id=user_id)
    return {"ok": True}


@app.get("/api/import/chesscom/{username}")
async def import_chesscom(username: str, limit: int = Query(default=25, ge=1, le=50)) -> Dict[str, Any]:
    try:
        games = await fetch_chesscom_games(username, limit=limit)
        return {"source": "chesscom", "username": username, "games": games}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to fetch Chess.com games: {e}")


@app.get("/api/import/lichess/{username}")
async def import_lichess(username: str, limit: int = Query(default=25, ge=1, le=50)) -> Dict[str, Any]:
    try:
        games = await fetch_lichess_games(username, limit=limit)
        return {"source": "lichess", "username": username, "games": games}
    except ValueError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Failed to fetch Lichess games: {e}")


@app.get("/api/daily-reports")
def api_list_daily_reports(user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    return {
        "reports": list_daily_reports(limit=60, user_id=user_id),
        "yesterday": default_yesterday_str(),
        "running": _daily_running,
        "scheduleInstalled": _is_windows_task_installed(),
        "scheduleTime": "08:00",
    }


@app.get("/api/daily-reports/{report_date}")
def api_get_daily_report(report_date: str, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    data = get_daily_report(report_date, user_id=user_id)
    if not data:
        raise HTTPException(status_code=404, detail="Daily report not found.")
    return data


@app.post("/api/daily-reports/run")
async def api_run_daily_report(req: RunDailyReportRequest, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    global _daily_running
    if _daily_running:
        raise HTTPException(status_code=409, detail="A daily report is already running.")

    target_date = req.date or default_yesterday_str()
    try:
        datetime.strptime(target_date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Date must be YYYY-MM-DD.")

    _daily_running = True
    try:
        settings = get_account_settings(user_id=user_id)
        uname = (settings.get("username") or "").strip()
        if uname:
            try:
                await perform_chesscom_sync(
                    username=uname,
                    limit=50,
                    mark_new=True,
                    refresh_profile=True,
                    user_id=user_id,
                )
            except Exception:
                pass

        def _do():
            def _analyze_missing(pgn: str, depth: int, url: Optional[str]):
                return _run_full_game_analysis_sync(
                    pgn, depth, 3, "chesscom", url, lambda _: None, user_id=user_id
                )
            return generate_daily_report(
                report_date=target_date,
                username=uname,
                analyze_missing_fn=_analyze_missing,
                depth=settings.get("defaultDepth", 12),
                user_id=user_id,
            )

        report = await asyncio.get_running_loop().run_in_executor(None, _do)
        return report
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        _daily_running = False


@app.post("/api/daily-reports/install-schedule")
def api_install_daily_schedule() -> Dict[str, Any]:
    if os.name != "nt":
        raise HTTPException(status_code=400, detail="Windows Task Scheduler is only available on Windows.")
    script_path = Path(__file__).resolve().parent / "run_daily_report.py"
    python_exe = sys.executable
    cmd = [
        "schtasks", "/Create",
        "/TN", "ChessReview-Daily-8AM",
        "/SC", "DAILY",
        "/ST", "08:00",
        "/TR", f'"{python_exe}" "{script_path}"',
        "/F",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
    if res.returncode != 0:
        raise HTTPException(
            status_code=500,
            detail=res.stderr.strip() or res.stdout.strip() or "Failed to register scheduled task.",
        )
    return {"installed": True, "scheduleTime": "08:00", "taskName": "ChessReview-Daily-8AM"}


@app.get("/api/dashboard")
def api_dashboard(
    player: Optional[str] = Query(default="auto"),
    limit: Optional[int] = Query(default=None, ge=1, le=500),
    user_id: str = Depends(get_effective_user_id),
) -> Dict[str, Any]:
    return compute_dashboard(player=player, limit=limit, user_id=user_id)


@app.get("/api/history")
def api_history(
    limit: int = Query(default=50, ge=1, le=200),
    search: Optional[str] = None,
    user_id: str = Depends(get_effective_user_id),
) -> Dict[str, Any]:
    return {"games": list_games(limit=limit, search=search, user_id=user_id)}


@app.get("/api/history/{game_id}")
def api_history_get(game_id: str, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    data = get_game(game_id, user_id=user_id)
    if not data:
        raise HTTPException(status_code=404, detail="Saved analysis not found.")
    return data


@app.delete("/api/history/{game_id}")
def api_history_delete(game_id: str, user_id: str = Depends(get_effective_user_id)) -> Dict[str, Any]:
    deleted = delete_game(game_id, user_id=user_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Saved analysis not found.")
    return {"deleted": True, "id": game_id}


# Serve built frontend in production (when frontend/dist exists)
DIST_DIR = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if DIST_DIR.exists():
    app.mount("/assets", StaticFiles(directory=str(DIST_DIR / "assets")), name="assets")
    if (DIST_DIR / "pieces").exists():
        app.mount("/pieces", StaticFiles(directory=str(DIST_DIR / "pieces")), name="pieces")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = DIST_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(DIST_DIR / "index.html"))
