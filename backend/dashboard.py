from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from typing import Any, Dict, List, Optional, Tuple

from db import _connect, get_account_settings, init_db

PIECE_NAME_FROM_SAN = {
    "K": "King",
    "Q": "Queen",
    "R": "Rook",
    "B": "Bishop",
    "N": "Knight",
    "O": "Castling",
}


def _san_category(san: str) -> List[str]:
    """Extract high-level move characteristics from a SAN string."""
    cats: List[str] = []
    if not san:
        return cats
    if san.startswith("O-O"):
        cats.append("Castling (O-O / O-O-O)")
        return cats
    if "x" in san:
        cats.append("Captures")
    if "+" in san or "#" in san:
        cats.append("Forcing Checks")
    if "=" in san:
        cats.append("Pawn Promotions")
    first = san[0]
    if first in PIECE_NAME_FROM_SAN:
        cats.append(f"{PIECE_NAME_FROM_SAN[first]} Moves")
    else:
        cats.append("Pawn Breaks / Pushes")
    return cats


def _piece_from_san(san: str) -> str:
    if not san:
        return "Other"
    if san.startswith("O-O"):
        return "King (Castle)"
    return PIECE_NAME_FROM_SAN.get(san[0], "Pawn")


def _extract_game_perspective(
    game_row: Dict[str, Any],
    analysis: Dict[str, Any],
    target_player: Optional[str],
) -> List[str]:
    """Return which side(s) ('white', 'black') belong to the target player for this game."""
    w_name = str(game_row.get("white", "")).strip().lower()
    b_name = str(game_row.get("black", "")).strip().lower()
    if not target_player or target_player == "__all__":
        return ["white", "black"]
    tp = target_player.strip().lower()
    sides: List[str] = []
    if w_name == tp:
        sides.append("white")
    if b_name == tp:
        sides.append("black")
    return sides


def _avg(values: List[float]) -> float:
    return round(sum(values) / len(values), 1) if values else 0.0


def _compute_period_metrics(records: List[Dict[str, Any]]) -> Dict[str, Any]:
    if not records:
        return {
            "games": 0,
            "accuracy": 0.0,
            "acpl": 0.0,
            "estElo": 0,
            "blundersPerGame": 0.0,
            "mistakesPerGame": 0.0,
            "missesPerGame": 0.0,
            "inaccuraciesPerGame": 0.0,
            "brilliantsPerGame": 0.0,
            "winRate": 0.0,
            "phases": {"opening": None, "middlegame": None, "endgame": None},
        }
    n = len(records)
    accs = [r["accuracy"] for r in records if r["accuracy"] is not None]
    acpls = [r["acpl"] for r in records if r["acpl"] is not None]
    elos = [r["estElo"] for r in records if r["estElo"]]
    decisive_pts = sum(1.0 if r["outcome"] == "win" else 0.5 if r["outcome"] == "draw" else 0.0 for r in records)

    phases: Dict[str, Optional[float]] = {}
    for ph in ("opening", "middlegame", "endgame"):
        vals = [r["phases"][ph] for r in records if r["phases"].get(ph) is not None]
        phases[ph] = _avg(vals) if vals else None

    return {
        "games": n,
        "accuracy": _avg(accs),
        "acpl": _avg(acpls),
        "estElo": int(round(sum(elos) / len(elos))) if elos else 0,
        "blundersPerGame": round(sum(r["counts"].get("blunder", 0) for r in records) / n, 2),
        "mistakesPerGame": round(sum(r["counts"].get("mistake", 0) for r in records) / n, 2),
        "missesPerGame": round(sum(r["counts"].get("miss", 0) for r in records) / n, 2),
        "inaccuraciesPerGame": round(sum(r["counts"].get("inaccuracy", 0) for r in records) / n, 2),
        "brilliantsPerGame": round(sum(r["counts"].get("brilliant", 0) for r in records) / n, 2),
        "winRate": round((decisive_pts / n) * 100.0, 1),
        "phases": phases,
    }


def compute_dashboard(
    player: Optional[str] = None,
    limit: Optional[int] = None,
    user_id: str = "local",
) -> Dict[str, Any]:
    init_db()
    settings = get_account_settings(user_id=user_id)
    connected_user = (settings.get("username") or "").strip()

    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT id, white, black, white_elo, black_elo, white_est_elo, black_est_elo,
                   result, date, time_control, source, opening_eco, opening_name,
                   white_accuracy, black_accuracy, total_moves, depth, analysis_json, created_at
            FROM games
            WHERE user_id = ?
            ORDER BY COALESCE(NULLIF(date, ''), created_at) ASC, created_at ASC
            """,
            (user_id,),
        ).fetchall()

    all_players_counter: Counter = Counter()
    raw_rows = [dict(r) for r in rows]
    for r in raw_rows:
        if r.get("white"):
            all_players_counter[r["white"]] += 1
        if r.get("black"):
            all_players_counter[r["black"]] += 1

    # Determine default player perspective
    effective_player = player
    if effective_player is None or effective_player == "auto":
        if connected_user and any(
            r["white"].lower() == connected_user.lower() or r["black"].lower() == connected_user.lower()
            for r in raw_rows
        ):
            effective_player = connected_user
        else:
            effective_player = "__all__"

    # Collect per-game-side records matching player filter
    records: List[Dict[str, Any]] = []
    class_totals: Counter = Counter()
    color_records: Dict[str, List[Dict[str, Any]]] = {"white": [], "black": []}
    opening_buckets: Dict[str, List[Dict[str, Any]]] = defaultdict(list)

    # Missed moves & blunder pattern aggregators
    missed_san_counter: Counter = Counter()
    missed_san_examples: Dict[str, Dict[str, Any]] = {}
    missed_san_loss: Dict[str, List[float]] = defaultdict(list)

    missed_category_counter: Counter = Counter()
    missed_category_loss: Dict[str, List[float]] = defaultdict(list)

    missed_piece_counter: Counter = Counter()
    missed_motif_counter: Counter = Counter()
    blunder_tag_counter: Counter = Counter()
    hanging_piece_counter: Counter = Counter()

    missed_move_examples: List[Dict[str, Any]] = []
    phase_blunders: Counter = Counter()
    phase_mistakes: Counter = Counter()

    for row in raw_rows:
        sides = _extract_game_perspective(row, {}, effective_player)
        if not sides:
            continue
        try:
            analysis = json.loads(row["analysis_json"])
        except Exception:
            continue

        summary = analysis.get("summary", {})
        opening_name = row.get("opening_name") or (analysis.get("opening") or {}).get("name") or "Unknown Opening"
        opening_eco = row.get("opening_eco") or (analysis.get("opening") or {}).get("eco") or ""
        result = row.get("result", "*")

        for side in sides:
            s_data = summary.get(side, {})
            counts = s_data.get("counts", {})
            phases_raw = s_data.get("phases", {})
            if result == "1/2-1/2":
                outcome = "draw"
            elif (side == "white" and result == "1-0") or (side == "black" and result == "0-1"):
                outcome = "win"
            elif result in ("1-0", "0-1"):
                outcome = "loss"
            else:
                outcome = "draw"

            rec = {
                "gameId": row["id"],
                "date": row.get("date") or (row.get("created_at") or "")[:10],
                "createdAt": row.get("created_at"),
                "opponent": row["black"] if side == "white" else row["white"],
                "player": row[side],
                "color": side,
                "result": result,
                "outcome": outcome,
                "opening": opening_name,
                "eco": opening_eco,
                "accuracy": s_data.get("accuracy"),
                "acpl": s_data.get("avgCpLoss"),
                "estElo": s_data.get("estimatedElo"),
                "counts": counts,
                "phases": {
                    ph: (phases_raw.get(ph) or {}).get("accuracy")
                    for ph in ("opening", "middlegame", "endgame")
                },
                "phaseBlunders": {
                    ph: (phases_raw.get(ph) or {}).get("blunders", 0)
                    for ph in ("opening", "middlegame", "endgame")
                },
                "phaseMistakes": {
                    ph: (phases_raw.get(ph) or {}).get("mistakes", 0)
                    for ph in ("opening", "middlegame", "endgame")
                },
                "moves": analysis.get("moves", []),
            }
            records.append(rec)

    # Apply recent window limit AFTER chronological sorting
    if limit and limit > 0 and len(records) > limit:
        records = records[-limit:]

    # Aggregate everything from filtered `records`
    wins = draws = losses = 0
    best_acc = 0.0
    best_acc_game: Optional[Dict[str, Any]] = None
    total_moves_played = 0

    for rec in records:
        if rec["outcome"] == "win":
            wins += 1
        elif rec["outcome"] == "loss":
            losses += 1
        else:
            draws += 1

        acc = rec["accuracy"]
        if acc is not None and acc > best_acc:
            best_acc = acc
            best_acc_game = {
                "gameId": rec["gameId"],
                "opponent": rec["opponent"],
                "accuracy": acc,
                "date": rec["date"],
            }

        for k, v in rec["counts"].items():
            class_totals[k] += int(v or 0)
            total_moves_played += int(v or 0)

        color_records[rec["color"]].append(rec)
        op_key = f"{rec['eco']} · {rec['opening']}" if rec["eco"] else rec["opening"]
        opening_buckets[op_key].append(rec)

        for ph in ("opening", "middlegame", "endgame"):
            phase_blunders[ph] += rec["phaseBlunders"][ph]
            phase_mistakes[ph] += rec["phaseMistakes"][ph]

        # Inspect every move for THIS player
        for mv in rec["moves"]:
            if mv.get("color") != rec["color"]:
                continue
            cls = mv.get("classification")
            coach = mv.get("coach") or {}
            tags = coach.get("tags") or []
            best_san = mv.get("bestMoveSan")
            played_san = mv.get("san")
            win_loss = float(mv.get("winLoss") or 0.0)

            if cls in ("miss", "mistake", "blunder"):
                for t in tags:
                    blunder_tag_counter[t] += 1
                    m_hang = re.match(r"^Hangs\s+(.+)$", t)
                    if m_hang:
                        hanging_piece_counter[m_hang.group(1)] += 1

                if best_san and best_san != played_san:
                    # Exact missed best move
                    clean_best = best_san
                    missed_san_counter[clean_best] += 1
                    missed_san_loss[clean_best].append(win_loss)
                    if clean_best not in missed_san_examples or win_loss > missed_san_examples[clean_best]["winLoss"]:
                        missed_san_examples[clean_best] = {
                            "gameId": rec["gameId"],
                            "ply": mv.get("ply"),
                            "moveNumber": mv.get("moveNumber"),
                            "color": mv.get("color"),
                            "opponent": rec["opponent"],
                            "playedSan": played_san,
                            "bestSan": clean_best,
                            "classification": cls,
                            "winLoss": round(win_loss, 1),
                            "whyBest": coach.get("whyBest", ""),
                            "tags": tags[:3],
                            "date": rec["date"],
                        }

                    # High-level categories of missed best moves
                    for cat in _san_category(clean_best):
                        missed_category_counter[cat] += 1
                        missed_category_loss[cat].append(win_loss)

                    missed_piece_counter[_piece_from_san(clean_best)] += 1

                    # Tactical motifs missed (filter out negative/self-blunder tags)
                    for t in tags:
                        if t in (
                            "Fork",
                            "Pin",
                            "Skewer",
                            "Discovered Attack",
                            "Missed Mate",
                            "Checkmate",
                            "Wins Material",
                            "Saves Piece",
                            "Check",
                            "Tactic",
                            "King Safety",
                            "Center Control",
                            "Development",
                            "Open File",
                            "Passed Pawn",
                        ):
                            missed_motif_counter[t] += 1

                    # Collect worst specific misses to jump straight to & retry!
                    missed_move_examples.append(
                        {
                            "gameId": rec["gameId"],
                            "ply": mv.get("ply"),
                            "moveNumber": mv.get("moveNumber"),
                            "color": mv.get("color"),
                            "opponent": rec["opponent"],
                            "playedSan": played_san,
                            "bestSan": clean_best,
                            "classification": cls,
                            "winLoss": round(win_loss, 1),
                            "phase": mv.get("phase"),
                            "whyBest": coach.get("whyBest", ""),
                            "tags": tags[:3],
                            "date": rec["date"],
                        }
                    )

    overall = _compute_period_metrics(records)
    overall["wins"] = wins
    overall["draws"] = draws
    overall["losses"] = losses
    overall["bestAccuracy"] = round(best_acc, 1) if best_acc_game else 0.0
    overall["bestAccuracyGame"] = best_acc_game
    overall["totalMoves"] = total_moves_played
    overall["totalBlunders"] = class_totals["blunder"]
    overall["totalMistakes"] = class_totals["mistake"]
    overall["totalMisses"] = class_totals["miss"]
    overall["totalInaccuracies"] = class_totals["inaccuracy"]
    overall["totalBrilliants"] = class_totals["brilliant"]
    overall["totalGreats"] = class_totals["great"]

    # Trend series (for interactive SVG chart)
    trend = [
        {
            "gameId": r["gameId"],
            "index": i + 1,
            "date": r["date"],
            "opponent": r["opponent"],
            "color": r["color"],
            "outcome": r["outcome"],
            "accuracy": r["accuracy"],
            "estElo": r["estElo"],
            "blunders": r["counts"].get("blunder", 0),
            "opening": r["opening"],
        }
        for i, r in enumerate(records[-30:])
    ]

    # ---- Improvement Comparison: Older half vs Recent half ----
    improvements: Dict[str, Any] = {"available": False, "winsList": [], "regressions": []}
    if len(records) >= 2:
        split = len(records) // 2
        older = _compute_period_metrics(records[:split])
        recent = _compute_period_metrics(records[split:])

        acc_delta = round(recent["accuracy"] - older["accuracy"], 1)
        elo_delta = recent["estElo"] - older["estElo"]
        acpl_delta = round(recent["acpl"] - older["acpl"], 1)
        blunder_delta = round(recent["blundersPerGame"] - older["blundersPerGame"], 2)
        mistake_delta = round(recent["mistakesPerGame"] - older["mistakesPerGame"], 2)
        miss_delta = round(recent["missesPerGame"] - older["missesPerGame"], 2)
        wr_delta = round(recent["winRate"] - older["winRate"], 1)

        phase_deltas: Dict[str, Optional[float]] = {}
        for ph in ("opening", "middlegame", "endgame"):
            if older["phases"][ph] is not None and recent["phases"][ph] is not None:
                phase_deltas[ph] = round(recent["phases"][ph] - older["phases"][ph], 1)
            else:
                phase_deltas[ph] = None

        wins_list: List[str] = []
        regressions: List[str] = []

        if acc_delta >= 1.5:
            wins_list.append(f"Overall accuracy climbed from {older['accuracy']}% to {recent['accuracy']}% (+{acc_delta}%).")
        elif acc_delta <= -1.5:
            regressions.append(f"Overall accuracy dipped from {older['accuracy']}% to {recent['accuracy']}% ({acc_delta}%).")

        if blunder_delta <= -0.25:
            wins_list.append(f"Blunders dropped from {older['blundersPerGame']} to {recent['blundersPerGame']} per game.")
        elif blunder_delta >= 0.25:
            regressions.append(f"Blunders crept up from {older['blundersPerGame']} to {recent['blundersPerGame']} per game.")

        if acpl_delta <= -5:
            wins_list.append(f"Average centipawn loss improved by {abs(acpl_delta)} cp ({older['acpl']} → {recent['acpl']}).")
        elif acpl_delta >= 5:
            regressions.append(f"Average centipawn loss rose by {acpl_delta} cp ({older['acpl']} → {recent['acpl']}).")

        if elo_delta >= 50:
            wins_list.append(f"Estimated game Elo jumped from {older['estElo']} to {recent['estElo']} (+{elo_delta}).")

        for ph, label in (("opening", "Opening"), ("middlegame", "Middlegame"), ("endgame", "Endgame")):
            d = phase_deltas.get(ph)
            if d is not None:
                if d >= 2.5:
                    wins_list.append(f"{label} accuracy jumped from {older['phases'][ph]}% to {recent['phases'][ph]}% (+{d}%).")
                elif d <= -2.5:
                    regressions.append(f"{label} accuracy dropped from {older['phases'][ph]}% to {recent['phases'][ph]}% ({d}%).")

        improvements = {
            "available": True,
            "olderGames": older["games"],
            "recentGames": recent["games"],
            "older": older,
            "recent": recent,
            "deltas": {
                "accuracy": acc_delta,
                "estElo": elo_delta,
                "acpl": acpl_delta,
                "blundersPerGame": blunder_delta,
                "mistakesPerGame": mistake_delta,
                "missesPerGame": miss_delta,
                "winRate": wr_delta,
                "phases": phase_deltas,
            },
            "winsList": wins_list[:4],
            "regressions": regressions[:3],
        }

    # ---- Color Breakdown ----
    by_color: Dict[str, Any] = {}
    for c in ("white", "black"):
        m = _compute_period_metrics(color_records[c])
        by_color[c] = m

    # ---- Openings Performance ----
    openings_stats: List[Dict[str, Any]] = []
    for op_name, bucket in opening_buckets.items():
        if op_name in ("Unknown Opening", "Starting Position"):
            continue
        m = _compute_period_metrics(bucket)
        openings_stats.append(
            {
                "name": op_name,
                "games": m["games"],
                "accuracy": m["accuracy"],
                "winRate": m["winRate"],
                "blundersPerGame": m["blundersPerGame"],
                "sampleGameId": bucket[-1]["gameId"],
            }
        )
    openings_stats.sort(key=lambda x: (-x["games"], -x["accuracy"]))
    best_openings = sorted(
        [o for o in openings_stats if o["games"] >= 1],
        key=lambda x: (-x["accuracy"], -x["winRate"]),
    )[:5]
    worst_openings = sorted(
        [o for o in openings_stats if o["games"] >= 1],
        key=lambda x: (x["accuracy"], x["winRate"]),
    )[:5]

    # ---- Usually Missed Moves & Patterns ----
    top_missed_moves: List[Dict[str, Any]] = []
    for san, cnt in missed_san_counter.most_common(10):
        ex = missed_san_examples[san]
        top_missed_moves.append(
            {
                "san": san,
                "piece": _piece_from_san(san),
                "count": cnt,
                "avgWinLoss": _avg(missed_san_loss[san]),
                "example": ex,
            }
        )

    missed_categories: List[Dict[str, Any]] = [
        {
            "category": cat,
            "count": cnt,
            "avgWinLoss": _avg(missed_category_loss[cat]),
        }
        for cat, cnt in missed_category_counter.most_common(8)
    ]

    missed_motifs: List[Dict[str, Any]] = [
        {"motif": m, "count": cnt}
        for m, cnt in missed_motif_counter.most_common(8)
    ]

    hanging_pieces: List[Dict[str, Any]] = [
        {"piece": p, "count": cnt}
        for p, cnt in hanging_piece_counter.most_common(6)
    ]

    # Sort worst individual misses by win% lost
    missed_move_examples.sort(key=lambda x: (-x["winLoss"], x["classification"] != "miss"))

    # ---- Personalized Actionable Suggestions ("Where You Should Improve") ----
    suggestions: List[Dict[str, Any]] = []
    if records:
        # 1) Weakest game phase
        phase_vals = [
            (ph, overall["phases"][ph])
            for ph in ("opening", "middlegame", "endgame")
            if overall["phases"][ph] is not None
        ]
        if phase_vals:
            phase_vals.sort(key=lambda x: x[1])
            weak_ph, weak_acc = phase_vals[0]
            ph_tips = {
                "opening": "Focus on controlling the center, developing minor pieces quickly, and castling early instead of pushing random side pawns.",
                "middlegame": "Run a 5-second blunder check before every move: Checks, Captures, and Threats for BOTH you and your opponent.",
                "endgame": "Activate your king, create passed pawns early, and practice basic rook + pawn endgame conversion techniques.",
            }
            suggestions.append(
                {
                    "priority": "high" if weak_acc < 75 else "medium",
                    "area": f"{weak_ph.title()} Play",
                    "metric": f"{weak_acc}% accuracy · {phase_blunders[weak_ph]} blunders",
                    "title": f"Strengthen your {weak_ph}",
                    "advice": ph_tips[weak_ph],
                    "actionType": "retry_worst" if missed_move_examples else None,
                }
            )

        # 2) Hanging pieces habit
        if hanging_pieces:
            hp = hanging_pieces[0]
            suggestions.append(
                {
                    "priority": "high" if hp["count"] >= 2 else "medium",
                    "area": "Piece Safety",
                    "metric": f"Left hanging {hp['count']}×",
                    "title": f"Stop hanging your {hp['piece'].lower()}",
                    "advice": f"Your {hp['piece'].lower()} is your most frequently left-undefended piece. Before releasing a piece, verify every opponent attack on your {hp['piece'].lower()}s.",
                }
            )

        # 3) Most missed tactical motif
        if missed_motifs:
            top_m = missed_motifs[0]
            motif_tips = {
                "Fork": "Train knight & queen fork puzzles — look for undefended pieces on the same color or aligned with the enemy king.",
                "Pin": "Scan diagonals and files for enemy pieces lined up in front of their Queen or King.",
                "Skewer": "Look for checks and attacks that force a high-value piece to move off a line exposing a target behind it.",
                "Discovered Attack": "Whenever one of your pieces sits behind another on a line toward the enemy King or Queen, check candidate moves with the front piece.",
                "Missed Mate": "Always calculate ALL forcing checks first when the enemy king is exposed.",
                "Wins Material": "Pause before quiet moves and ask if a capture wins a free pawn or piece.",
                "Saves Piece": "Check if your opponent's last move newly attacked one of your pieces before launching your own idea.",
                "Check": "Checks limit your opponent's replies — look for tempo-gaining checks in sharp positions.",
            }
            suggestions.append(
                {
                    "priority": "high" if top_m["count"] >= 3 else "medium",
                    "area": "Tactical Blind Spot",
                    "metric": f"Missed {top_m['count']}×",
                    "title": f"Sharpen your {top_m['motif']} vision",
                    "advice": motif_tips.get(
                        top_m["motif"],
                        f"You frequently miss {top_m['motif']} opportunities — review the highlighted positions below.",
                    ),
                }
            )

        # 4) Most missed move type (Checks / Captures / Castling / etc.)
        if missed_categories:
            mc = missed_categories[0]
            suggestions.append(
                {
                    "priority": "medium",
                    "area": "Candidate Moves",
                    "metric": f"{mc['count']} missed ({mc['avgWinLoss']}% avg loss)",
                    "title": f"Check more {mc['category']}",
                    "advice": f"When you miss the best move, it's most often {mc['category'].lower()}. Explicitly scan those first during your turn.",
                }
            )

        # 5) Color imbalance
        if by_color["white"]["games"] >= 2 and by_color["black"]["games"] >= 2:
            gap = round(by_color["white"]["accuracy"] - by_color["black"]["accuracy"], 1)
            if abs(gap) >= 3.5:
                weaker = "Black" if gap > 0 else "White"
                suggestions.append(
                    {
                        "priority": "medium",
                        "area": f"Playing as {weaker}",
                        "metric": f"{abs(gap)}% lower accuracy than {'White' if weaker == 'Black' else 'Black'}",
                        "title": f"Level up your {weaker} repertoire",
                        "advice": f"You score {abs(gap)}% lower accuracy as {weaker}. Stick to 1–2 reliable defenses/openings you know well.",
                    }
                )

        # 6) Weakest opening
        if worst_openings and worst_openings[0]["accuracy"] < 78:
            wo = worst_openings[0]
            suggestions.append(
                {
                    "priority": "medium",
                    "area": "Opening Prep",
                    "metric": f"{wo['accuracy']}% avg acc · {wo['games']} game{'s' if wo['games'] > 1 else ''}",
                    "title": f"Review the {wo['name'].split('·')[-1].strip()}",
                    "advice": "You're losing accuracy early in this opening. Replay the first 8–10 moves and compare your deviations against the engine's book choices.",
                    "sampleGameId": wo["sampleGameId"],
                }
            )

        # 7) Allows mate alert
        if blunder_tag_counter.get("Allows Mate", 0) >= 1:
            cnt = blunder_tag_counter["Allows Mate"]
            suggestions.append(
                {
                    "priority": "high",
                    "area": "King Safety",
                    "metric": f"Allowed mate {cnt}×",
                    "title": "Watch out for mating threats",
                    "advice": "Keep your king sheltered, give it luft (an escape square) in the middlegame, and double-check opponent checks before moving.",
                }
            )

    # Top available player names for switcher
    available_players = [name for name, _ in all_players_counter.most_common(12)]

    return {
        "player": effective_player,
        "connectedUsername": connected_user,
        "availablePlayers": available_players,
        "totalReviewedGamesInDb": len(raw_rows),
        "gamesAnalyzed": len(records),
        "overall": overall,
        "classifications": dict(class_totals),
        "byColor": by_color,
        "trend": trend,
        "improvements": improvements,
        "suggestions": suggestions[:6],
        "openings": {
            "all": openings_stats[:12],
            "best": best_openings,
            "worst": worst_openings,
        },
        "missedPatterns": {
            "topMoves": top_missed_moves,
            "categories": missed_categories,
            "motifs": missed_motifs,
            "hangingPieces": hanging_pieces,
            "worstExamples": missed_move_examples[:8],
        },
    }
