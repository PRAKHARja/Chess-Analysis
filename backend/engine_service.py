from __future__ import annotations

import os
import shutil
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import chess
import chess.engine

ENGINE_ROOT = Path(__file__).resolve().parent.parent / "engine"
MATE_CP = 10000


def find_stockfish_path() -> Optional[str]:
    env_path = os.environ.get("STOCKFISH_PATH")
    if env_path and Path(env_path).is_file():
        return env_path

    if ENGINE_ROOT.exists():
        exes = sorted(ENGINE_ROOT.rglob("stockfish*.exe"))
        if exes:
            return str(exes[0])
        # Non-Windows fallback
        for p in sorted(ENGINE_ROOT.rglob("stockfish*")):
            if p.is_file() and os.access(str(p), os.X_OK):
                return str(p)

    found = shutil.which("stockfish")
    if found:
        return found

    for common_path in ("/usr/games/stockfish", "/usr/local/bin/stockfish", "/usr/bin/stockfish"):
        if Path(common_path).is_file():
            return common_path

    return None


def score_to_dict(score: chess.engine.PovScore) -> Dict[str, Any]:
    """Always normalize score from White's perspective."""
    ws = score.white()
    if ws.is_mate():
        m = ws.mate()
        assert m is not None
        cp_equiv = MATE_CP if m > 0 else -MATE_CP
        if m > 0:
            cp_equiv = MATE_CP - min(abs(m), 100) * 10
        else:
            cp_equiv = -MATE_CP + min(abs(m), 100) * 10
        return {
            "type": "mate",
            "mate": m,
            "cp": cp_equiv,
            "display": f"M{m}" if m > 0 else f"-M{abs(m)}",
        }
    cp = ws.score(mate_score=MATE_CP)
    if cp is None:
        cp = 0
    return {
        "type": "cp",
        "mate": None,
        "cp": int(cp),
        "display": f"{cp / 100:+.2f}",
    }


def pv_to_san(board: chess.Board, pv_moves: List[chess.Move], max_len: int = 8) -> List[str]:
    b = board.copy(stack=False)
    sans: List[str] = []
    for mv in pv_moves[:max_len]:
        if mv not in b.legal_moves:
            break
        sans.append(b.san(mv))
        b.push(mv)
    return sans


class StockfishService:
    """Thread-safe wrapper around a persistent native Stockfish UCI engine."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._engine: Optional[chess.engine.SimpleEngine] = None
        self._engine_path: Optional[str] = None
        self._engine_name: str = "Stockfish"
        self._cache: OrderedDict[Tuple[str, int, int], List[Dict[str, Any]]] = OrderedDict()
        self._cache_max = 600
        is_render = bool(os.environ.get("RENDER") or os.environ.get("RENDER_SERVICE_ID"))
        env_threads = os.environ.get("STOCKFISH_THREADS")
        env_hash = os.environ.get("STOCKFISH_HASH_MB")
        if env_threads:
            self._threads = max(1, min(8, int(env_threads)))
        elif is_render:
            # Render Free has 0.1 shared vCPU: 1 thread avoids massive context-switch thrashing!
            self._threads = 1
        else:
            self._threads = max(1, min(4, (os.cpu_count() or 2) // 2))

        if env_hash:
            self._hash_mb = max(16, min(1024, int(env_hash)))
        elif is_render:
            self._hash_mb = 32
        else:
            self._hash_mb = 128

        self._is_cloud = is_render

    def get_status(self) -> Dict[str, Any]:
        path = find_stockfish_path()
        return {
            "available": path is not None,
            "path": path,
            "running": self._engine is not None,
            "name": self._engine_name,
            "threads": self._threads,
            "hashMb": self._hash_mb,
            "cloudTuned": self._is_cloud,
        }

    def _ensure_engine(self) -> chess.engine.SimpleEngine:
        if self._engine is not None:
            return self._engine
        path = find_stockfish_path()
        if not path:
            raise RuntimeError(
                "Stockfish binary not found. Place stockfish*.exe inside chess-analyzer/engine/stockfish/ "
                "or set STOCKFISH_PATH."
            )
        engine = chess.engine.SimpleEngine.popen_uci(path)
        try:
            engine.configure({"Threads": self._threads, "Hash": self._hash_mb})
        except chess.engine.EngineError:
            pass
        self._engine = engine
        self._engine_path = path
        self._engine_name = engine.id.get("name", "Stockfish")
        return engine

    def restart(self) -> None:
        with self._lock:
            self._close_unlocked()

    def _close_unlocked(self) -> None:
        if self._engine is not None:
            try:
                self._engine.quit()
            except Exception:
                pass
            self._engine = None

    def close(self) -> None:
        with self._lock:
            self._close_unlocked()

    def analyse_position(
        self,
        fen: str,
        depth: int = 14,
        multipv: int = 3,
        time_limit: Optional[float] = None,
        use_cache: bool = True,
    ) -> List[Dict[str, Any]]:
        board = chess.Board(fen)
        if board.is_game_over():
            if board.is_checkmate():
                # Side to move is checkmated
                m = 0
                cp = -MATE_CP if board.turn == chess.WHITE else MATE_CP
                return [
                    {
                        "rank": 1,
                        "score": {"type": "mate", "mate": m, "cp": cp, "display": "#"},
                        "depth": 0,
                        "nodes": 0,
                        "pvUci": [],
                        "pvSan": [],
                        "bestMoveUci": None,
                        "bestMoveSan": None,
                    }
                ]
            return [
                {
                    "rank": 1,
                    "score": {"type": "cp", "mate": None, "cp": 0, "display": "0.00"},
                    "depth": 0,
                    "nodes": 0,
                    "pvUci": [],
                    "pvSan": [],
                    "bestMoveUci": None,
                    "bestMoveSan": None,
                }
            ]

        legal_count = board.legal_moves.count()
        effective_mpv = max(1, min(multipv, legal_count))
        cache_key = (board.fen(), depth, effective_mpv)

        with self._lock:
            if use_cache and cache_key in self._cache:
                self._cache.move_to_end(cache_key)
                return self._cache[cache_key]

            engine = self._ensure_engine()
            limit = (
                chess.engine.Limit(depth=depth, time=time_limit)
                if time_limit
                else chess.engine.Limit(depth=depth)
            )
            try:
                raw_infos = engine.analyse(board, limit, multipv=effective_mpv)
            except chess.engine.EngineTerminatedError:
                self._engine = None
                engine = self._ensure_engine()
                raw_infos = engine.analyse(board, limit, multipv=effective_mpv)

            if isinstance(raw_infos, dict):
                raw_infos = [raw_infos]

            lines: List[Dict[str, Any]] = []
            for idx, info in enumerate(raw_infos, start=1):
                pv_moves = info.get("pv", [])
                pv_san = pv_to_san(board, pv_moves, max_len=10)
                pv_uci = [m.uci() for m in pv_moves[:10]]
                score = info.get("score")
                score_d = (
                    score_to_dict(score)
                    if score is not None
                    else {"type": "cp", "mate": None, "cp": 0, "display": "0.00"}
                )
                lines.append(
                    {
                        "rank": idx,
                        "score": score_d,
                        "depth": int(info.get("depth", depth)),
                        "nodes": int(info.get("nodes", 0)),
                        "nps": int(info.get("nps", 0)),
                        "pvUci": pv_uci,
                        "pvSan": pv_san,
                        "bestMoveUci": pv_uci[0] if pv_uci else None,
                        "bestMoveSan": pv_san[0] if pv_san else None,
                    }
                )

            if use_cache:
                self._cache[cache_key] = lines
                if len(self._cache) > self._cache_max:
                    self._cache.popitem(last=False)

            return lines

    def analyse_threat(self, fen: str, depth: int = 8, time_limit: float = 0.25) -> Optional[Dict[str, Any]]:
        """Null-move threat analysis: what would the opponent do if it were their turn right now?"""
        board = chess.Board(fen)
        if board.is_check() or board.is_game_over():
            return None
        board.push(chess.Move.null())
        if board.is_game_over():
            return None
        lines = self.analyse_position(board.fen(), depth=depth, multipv=1, time_limit=time_limit, use_cache=False)
        if not lines or not lines[0].get("bestMoveUci"):
            return None
        line = lines[0]
        return {
            "moveUci": line["bestMoveUci"],
            "moveSan": line["bestMoveSan"],
            "pvSan": line["pvSan"][:5],
            "score": line["score"],
        }


stockfish = StockfishService()
