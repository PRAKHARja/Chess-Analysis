from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

import chess

PIECE_VALUES = {
    chess.PAWN: 1,
    chess.KNIGHT: 3,
    chess.BISHOP: 3,
    chess.ROOK: 5,
    chess.QUEEN: 9,
    chess.KING: 0,
}

CLASSIFICATION_ORDER = [
    "brilliant",
    "great",
    "best",
    "excellent",
    "good",
    "book",
    "forced",
    "inaccuracy",
    "mistake",
    "miss",
    "blunder",
]

CLASSIFICATION_META = {
    "brilliant": {"label": "Brilliant", "symbol": "!!", "color": "#1baca6"},
    "great": {"label": "Great", "symbol": "!", "color": "#5c8bb0"},
    "best": {"label": "Best", "symbol": "★", "color": "#81b64c"},
    "excellent": {"label": "Excellent", "symbol": "✓", "color": "#96bc4b"},
    "good": {"label": "Good", "symbol": "✓", "color": "#96af8b"},
    "book": {"label": "Book", "symbol": "B", "color": "#d5a47d"},
    "forced": {"label": "Forced", "symbol": "→", "color": "#96af8b"},
    "inaccuracy": {"label": "Inaccuracy", "symbol": "?!", "color": "#f7c631"},
    "mistake": {"label": "Mistake", "symbol": "?", "color": "#e58f2a"},
    "miss": {"label": "Miss", "symbol": "×", "color": "#ee6b5b"},
    "blunder": {"label": "Blunder", "symbol": "??", "color": "#ca3431"},
}


def cp_to_win_pct(cp: float) -> float:
    """Convert centipawns (from mover's perspective) to win probability [0, 100]."""
    cp_clamped = max(-1500.0, min(1500.0, float(cp)))
    return 50.0 + 50.0 * (2.0 / (1.0 + math.exp(-0.00368208 * cp_clamped)) - 1.0)


def score_to_mover_win_pct(score: Dict[str, Any], mover_is_white: bool) -> float:
    """Convert normalized White-perspective score dict to mover's win % [0, 100]."""
    if score["type"] == "mate":
        m = score["mate"]
        if m == 0:
            # Side to move is checkmated; if called before move that can't happen.
            # If called after move, the mover just delivered checkmate!
            return 100.0
        white_winning = m > 0
        is_winning = white_winning if mover_is_white else not white_winning
        return 100.0 if is_winning else 0.0
    cp = float(score["cp"]) if mover_is_white else -float(score["cp"])
    return cp_to_win_pct(cp)


def score_to_mover_cp(score: Dict[str, Any], mover_is_white: bool) -> float:
    cp = float(score["cp"]) if mover_is_white else -float(score["cp"])
    return max(-1500.0, min(1500.0, cp))


def move_accuracy_from_loss(win_loss: float) -> float:
    """CAPS2-inspired exponential move accuracy formula."""
    if win_loss <= 0.0:
        return 100.0
    acc = 103.1668 * math.exp(-0.04354 * win_loss) - 3.1669
    return max(0.0, min(100.0, round(acc, 2)))


def material_balance(board: chess.Board, color: chess.Color) -> int:
    total = 0
    for pt, val in PIECE_VALUES.items():
        total += len(board.pieces(pt, color)) * val
    return total


def net_material(board: chess.Board, color: chess.Color) -> int:
    return material_balance(board, color) - material_balance(board, not color)


def is_piece_sacrifice(
    board_before: chess.Board,
    move: chess.Move,
    mover_color: chess.Color,
    after_pv_uci: List[str],
) -> Tuple[bool, Optional[str]]:
    """
    Detect a genuine Chess.com-style sacrifice:
    Either the moved piece (N/B/R/Q) lands on a square where the opponent can win it
    for less material, OR the move intentionally leaves another valuable piece hanging
    and the engine confirms it's sound.
    """
    piece = board_before.piece_at(move.from_square)
    if not piece or piece.color != mover_color:
        return False, None

    if board_before.is_capture(move):
        captured = board_before.piece_at(move.to_square)
        captured_val = PIECE_VALUES.get(captured.piece_type, 0) if captured else 1
    else:
        captured_val = 0

    after = board_before.copy(stack=False)
    after.push(move)

    opp = not mover_color
    moved_val = PIECE_VALUES.get(piece.piece_type, 0)
    # 1) Moved piece itself sacrificed (knight/bishop/rook/queen)
    if moved_val >= 3 and moved_val - captured_val >= 2:
        attackers = after.attackers(opp, move.to_square)
        if attackers:
            cheapest_attacker = min(
                PIECE_VALUES.get(after.piece_at(sq).piece_type, 9)
                for sq in attackers
                if after.piece_at(sq) is not None
            )
            defenders = after.attackers(mover_color, move.to_square)
            if cheapest_attacker < moved_val or not defenders:
                # Verify it wasn't just forced trade where best line doesn't recapture easily
                return True, chess.piece_name(piece.piece_type)

    # 2) Check if the engine's top follow-up actually drops material (quiet sacrifice)
    if len(after_pv_uci) >= 1:
        sim = after.copy(stack=False)
        mat_now = net_material(sim, mover_color)
        for uci in after_pv_uci[:3]:
            try:
                m = chess.Move.from_uci(uci)
                if m in sim.legal_moves:
                    sim.push(m)
            except ValueError:
                break
        mat_later = net_material(sim, mover_color)
        if mat_now - mat_later >= 2:
            return True, "material"

    # 3) Check if another valuable piece (minor/rook/queen) was left en prise intentionally
    for sq in chess.SQUARES:
        if sq == move.to_square:
            continue
        p = after.piece_at(sq)
        if not p or p.color != mover_color:
            continue
        val = PIECE_VALUES.get(p.piece_type, 0)
        if val < 3:
            continue
        # Was it already hanging before?
        was_attacked = bool(board_before.attackers(opp, sq))
        was_defended = bool(board_before.attackers(mover_color, sq))
        now_attackers = after.attackers(opp, sq)
        now_defenders = after.attackers(mover_color, sq)
        if not now_attackers:
            continue
        cheapest_now = min(
            PIECE_VALUES.get(after.piece_at(a).piece_type, 9)
            for a in now_attackers
            if after.piece_at(a) is not None
        )
        newly_en_prise = (not now_defenders and (not was_attacked or was_defended)) or (
            cheapest_now < val and not was_attacked
        )
        if newly_en_prise:
            return True, chess.piece_name(p.piece_type)

    return False, None


def classify_move(
    board_before: chess.Board,
    move: chess.Move,
    best_move_uci: Optional[str],
    win_before: float,
    win_after: float,
    cp_before: float,
    cp_after: float,
    score_before: Dict[str, Any],
    score_after: Dict[str, Any],
    second_best_win: Optional[float],
    after_pv_uci: List[str],
    is_book: bool,
    opp_prev_win_loss: float,
) -> Dict[str, Any]:
    mover_is_white = board_before.turn == chess.WHITE
    legal_count = board_before.legal_moves.count()
    is_best = best_move_uci is not None and move.uci() == best_move_uci

    win_loss = max(0.0, win_before - win_after)
    cp_loss = max(0.0, cp_before - cp_after)
    accuracy = move_accuracy_from_loss(win_loss)

    # Check if move delivers checkmate
    board_after = board_before.copy(stack=False)
    board_after.push(move)
    is_checkmate = board_after.is_checkmate()
    is_forced_move = legal_count == 1

    # Check if mover blundered into checkmate or lost a forced mate
    allowed_mate = (
        score_after["type"] == "mate"
        and score_after["mate"] is not None
        and ((mover_is_white and score_after["mate"] < 0) or (not mover_is_white and score_after["mate"] > 0))
    )
    had_mate = (
        score_before["type"] == "mate"
        and score_before["mate"] is not None
        and ((mover_is_white and score_before["mate"] > 0) or (not mover_is_white and score_before["mate"] < 0))
    )
    was_already_getting_mated = (
        score_before["type"] == "mate"
        and score_before["mate"] is not None
        and ((mover_is_white and score_before["mate"] < 0) or (not mover_is_white and score_before["mate"] > 0))
    )

    sacrificed = False
    sac_piece: Optional[str] = None
    if not is_book and not is_forced_move and not is_checkmate:
        sacrificed, sac_piece = is_piece_sacrifice(
            board_before, move, board_before.turn, after_pv_uci
        )

    # Gap between #1 and #2 move in win%
    gap_over_second = (win_before - second_best_win) if second_best_win is not None else 0.0

    # Classification hierarchy modeled closely on Chess.com Game Review
    if is_book and win_loss <= 12.0:
        classification = "book"
    elif is_forced_move:
        classification = "forced"
    elif is_checkmate:
        classification = "best"
    elif (
        sacrificed
        and win_loss <= 3.5
        and win_before < 93.0
        and win_after >= 46.0
        and (is_best or win_loss <= 2.0)
        and (gap_over_second >= 4.0 or win_after >= 60.0)
    ):
        classification = "brilliant"
    elif (
        (is_best or win_loss <= 1.2)
        and gap_over_second >= 11.0
        and win_before < 94.0
        and win_after >= 38.0
    ):
        classification = "great"
    elif is_best or win_loss <= 0.35:
        classification = "best"
    elif had_mate and not (
        score_after["type"] == "mate"
        and ((mover_is_white and score_after["mate"] > 0) or (not mover_is_white and score_after["mate"] < 0))
    ) and win_after < 88.0:
        classification = "miss"
    elif (
        win_loss >= 14.0
        and opp_prev_win_loss >= 11.5
        and win_before >= 58.0
        and not allowed_mate
    ):
        classification = "miss"
    elif allowed_mate and not was_already_getting_mated:
        classification = "blunder"
    elif win_loss <= 2.2:
        classification = "excellent"
    elif win_loss <= 5.2:
        classification = "good"
    elif win_loss <= 10.5:
        classification = "inaccuracy"
    elif win_loss <= 20.0:
        classification = "mistake"
    else:
        classification = "blunder"

    return {
        "classification": classification,
        "label": CLASSIFICATION_META[classification]["label"],
        "symbol": CLASSIFICATION_META[classification]["symbol"],
        "color": CLASSIFICATION_META[classification]["color"],
        "winBefore": round(win_before, 1),
        "winAfter": round(win_after, 1),
        "winLoss": round(win_loss, 1),
        "cpLoss": round(cp_loss, 0),
        "accuracy": accuracy,
        "gapOverSecond": round(gap_over_second, 1),
        "isSacrifice": sacrificed,
        "sacrificedPiece": sac_piece,
        "isForced": is_forced_move,
    }


def detect_phase(board: chess.Board, ply: int) -> str:
    """Classify position as opening, middlegame, or endgame."""
    non_pawn_material = 0
    queens = 0
    for color in (chess.WHITE, chess.BLACK):
        for pt in (chess.KNIGHT, chess.BISHOP, chess.ROOK, chess.QUEEN):
            cnt = len(board.pieces(pt, color))
            non_pawn_material += cnt * PIECE_VALUES[pt]
            if pt == chess.QUEEN:
                queens += cnt

    if non_pawn_material <= 24 or (queens == 0 and non_pawn_material <= 32):
        return "endgame"
    if ply <= 20 and non_pawn_material >= 46:
        return "opening"
    # Check if both sides have developed and castled or moved queens
    return "middlegame"


def compute_player_accuracy(move_entries: List[Dict[str, Any]]) -> float:
    """
    Chess.com-style CAPS2 blend: combines volatility-weighted mean and
    arithmetic/harmonic mean so consistent play scores high and big blunders sting.
    """
    if not move_entries:
        return 0.0
    scored = [m for m in move_entries if m["classification"] not in ("book", "forced")]
    if not scored:
        return 100.0

    # Volatility weights based on position swing around each move
    accs: List[float] = []
    weights: List[float] = []
    for i, m in enumerate(scored):
        accs.append(float(m["accuracy"]))
        window = scored[max(0, i - 2): min(len(scored), i + 3)]
        wins = [w["winBefore"] for w in window]
        if len(wins) >= 2:
            mean_w = sum(wins) / len(wins)
            std = math.sqrt(sum((x - mean_w) ** 2 for x in wins) / len(wins))
        else:
            std = 2.0
        w = max(0.5, min(12.0, std))
        weights.append(w)

    weighted_mean = sum(a * w for a, w in zip(accs, weights)) / sum(weights)
    # Harmonic mean (guard against 0)
    safe_accs = [max(1.0, a) for a in accs]
    harmonic_mean = len(safe_accs) / sum(1.0 / a for a in safe_accs)

    blended = (weighted_mean + harmonic_mean) / 2.0
    return round(max(0.0, min(100.0, blended)), 1)


def estimate_game_elo(
    accuracy: float,
    avg_cp_loss: float,
    player_elo: Optional[int] = None,
    opp_elo: Optional[int] = None,
) -> int:
    """
    Estimate game performance rating calibrated similarly to Chess.com Game Review.
    Anchored cleanly to accuracy & ACPL, gently informed by game rating context if present.
    """
    # Accuracy curve: 50% -> ~650, 70% -> ~1150, 80% -> ~1500, 88% -> ~1900, 93% -> ~2350, 97% -> ~2750
    base_from_acc = 200.0 + 2600.0 * math.pow(max(0.0, min(100.0, accuracy)) / 100.0, 2.35)
    # ACPL curve: 10 -> ~2750, 25 -> ~2150, 50 -> ~1550, 100 -> ~950, 180 -> ~500
    clamped_acpl = max(5.0, min(300.0, avg_cp_loss))
    base_from_acpl = 3100.0 * math.exp(-0.0135 * clamped_acpl) + 250.0
    raw = 0.62 * base_from_acc + 0.38 * base_from_acpl

    # Mild anchor if the players' real ratings are in the PGN (just like Chess.com)
    if player_elo and opp_elo:
        avg_elo = (player_elo + opp_elo) / 2.0
        raw = 0.72 * raw + 0.28 * (avg_elo + (raw - avg_elo) * 0.65)
    elif player_elo:
        raw = 0.78 * raw + 0.22 * player_elo

    rounded = int(round(raw / 50.0) * 50)
    return max(100, min(3200, rounded))


def summarize_player(
    moves: List[Dict[str, Any]],
    color: str,
    player_elo: Optional[int],
    opp_elo: Optional[int],
) -> Dict[str, Any]:
    p_moves = [m for m in moves if m["color"] == color]
    counts = {k: 0 for k in CLASSIFICATION_ORDER}
    for m in p_moves:
        c = m["classification"]
        if c in counts:
            counts[c] += 1

    accuracy = compute_player_accuracy(p_moves)
    non_book = [m for m in p_moves if m["classification"] not in ("book", "forced")]
    acpl = (
        sum(float(m["cpLoss"]) for m in non_book) / len(non_book)
        if non_book
        else 0.0
    )
    est_elo = estimate_game_elo(accuracy, acpl, player_elo, opp_elo)

    phases: Dict[str, Dict[str, Any]] = {}
    for ph in ("opening", "middlegame", "endgame"):
        ph_moves = [m for m in p_moves if m.get("phase") == ph]
        ph_non_book = [m for m in ph_moves if m["classification"] not in ("book", "forced")]
        phases[ph] = {
            "moves": len(ph_moves),
            "accuracy": compute_player_accuracy(ph_moves) if ph_non_book else (100.0 if ph_moves else None),
            "blunders": sum(1 for m in ph_moves if m["classification"] == "blunder"),
            "mistakes": sum(1 for m in ph_moves if m["classification"] in ("mistake", "miss")),
            "inaccuracies": sum(1 for m in ph_moves if m["classification"] == "inaccuracy"),
        }

    return {
        "accuracy": accuracy,
        "avgCpLoss": round(acpl, 1),
        "estimatedElo": est_elo,
        "counts": counts,
        "phases": phases,
        "totalMoves": len(p_moves),
        "timeStats": compute_time_stats(p_moves),
    }


def parse_clock_seconds(clk: Optional[str]) -> Optional[float]:
    if not clk:
        return None
    parts = str(clk).strip().split(":")
    try:
        if len(parts) == 3:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + float(parts[2])
        if len(parts) == 2:
            return int(parts[0]) * 60 + float(parts[1])
        return float(parts[0])
    except ValueError:
        return None


def compute_time_stats(p_moves: List[Dict[str, Any]]) -> Dict[str, Any]:
    spent_vals = [float(m["timeSpentSec"]) for m in p_moves if m.get("timeSpentSec") is not None and m["timeSpentSec"] >= 0]
    time_trouble_blunders = sum(
        1 for m in p_moves
        if m.get("timeTrouble") and m.get("classification") in ("blunder", "mistake", "miss")
    )
    rushed_blunders = sum(
        1 for m in p_moves
        if m.get("rushedMove") and m.get("classification") in ("blunder", "mistake", "miss")
    )
    if not spent_vals:
        return {
            "hasClock": False,
            "avgTimeSec": None,
            "maxTimeSec": None,
            "timeTroubleBlunders": 0,
            "rushedBlunders": 0,
        }
    return {
        "hasClock": True,
        "avgTimeSec": round(sum(spent_vals) / len(spent_vals), 1),
        "maxTimeSec": round(max(spent_vals), 1),
        "timeTroubleBlunders": time_trouble_blunders,
        "rushedBlunders": rushed_blunders,
    }
