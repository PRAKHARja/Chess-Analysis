from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from db import (
    _connect,
    get_account_settings,
    init_db,
    link_chesscom_game_analysis,
    save_daily_report,
)

REPORTS_DIR = Path(__file__).resolve().parent.parent / "reports"


def _local_day_bounds(target_date_str: str) -> Tuple[int, int, str]:
    """Return (start_unix_ts, end_unix_ts, normalized YYYY-MM-DD) in local system timezone."""
    dt = datetime.strptime(target_date_str, "%Y-%m-%d")
    local_tz = datetime.now().astimezone().tzinfo
    start_dt = dt.replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=local_tz)
    end_dt = start_dt + timedelta(days=1) - timedelta(seconds=1)
    return int(start_dt.timestamp()), int(end_dt.timestamp()), dt.strftime("%Y-%m-%d")


def default_yesterday_str() -> str:
    return (datetime.now().astimezone() - timedelta(days=1)).strftime("%Y-%m-%d")


def _avg(values: List[float]) -> float:
    return round(sum(values) / len(values), 1) if values else 0.0


def _compute_records_metrics(records: List[Dict[str, Any]]) -> Dict[str, Any]:
    if not records:
        return {
            "games": 0,
            "wins": 0,
            "draws": 0,
            "losses": 0,
            "winRate": 0.0,
            "accuracy": None,
            "acpl": None,
            "estElo": None,
            "blunders": 0,
            "mistakes": 0,
            "misses": 0,
            "inaccuracies": 0,
            "brilliants": 0,
            "greats": 0,
            "blundersPerGame": 0.0,
            "mistakesPerGame": 0.0,
            "phases": {"opening": None, "middlegame": None, "endgame": None},
        }
    n = len(records)
    wins = sum(1 for r in records if r["outcome"] == "win")
    draws = sum(1 for r in records if r["outcome"] == "draw")
    losses = sum(1 for r in records if r["outcome"] == "loss")
    accs = [r["accuracy"] for r in records if r["accuracy"] is not None]
    acpls = [r["acpl"] for r in records if r["acpl"] is not None]
    elos = [r["estElo"] for r in records if r["estElo"]]
    blunders = sum(r["counts"].get("blunder", 0) for r in records)
    mistakes = sum(r["counts"].get("mistake", 0) for r in records)
    misses = sum(r["counts"].get("miss", 0) for r in records)
    inacc = sum(r["counts"].get("inaccuracy", 0) for r in records)
    brill = sum(r["counts"].get("brilliant", 0) for r in records)
    greats = sum(r["counts"].get("great", 0) for r in records)

    phases: Dict[str, Optional[float]] = {}
    for ph in ("opening", "middlegame", "endgame"):
        vals = [r["phases"][ph] for r in records if r["phases"].get(ph) is not None]
        phases[ph] = _avg(vals) if vals else None

    return {
        "games": n,
        "wins": wins,
        "draws": draws,
        "losses": losses,
        "winRate": round(((wins + 0.5 * draws) / n) * 100.0, 1),
        "accuracy": _avg(accs) if accs else None,
        "acpl": _avg(acpls) if acpls else None,
        "estElo": int(round(sum(elos) / len(elos))) if elos else None,
        "blunders": blunders,
        "mistakes": mistakes,
        "misses": misses,
        "inaccuracies": inacc,
        "brilliants": brill,
        "greats": greats,
        "blundersPerGame": round(blunders / n, 2),
        "mistakesPerGame": round((mistakes + misses) / n, 2),
        "phases": phases,
    }


def _find_chesscom_games_for_day(username: str, start_ts: int, end_ts: int, user_id: str = "local") -> List[Dict[str, Any]]:
    init_db()
    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT * FROM chesscom_games
            WHERE user_id = ? AND username = ? AND end_time >= ? AND end_time <= ?
            ORDER BY end_time ASC
            """,
            (user_id, username.strip().lower(), start_ts, end_ts),
        ).fetchall()
    return [dict(r) for r in rows]


def _extract_day_records_and_baseline(
    report_date: str,
    username: str,
    day_game_ids: List[str],
    user_id: str = "local",
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Collect analyzed game records for the target day AND all prior reviewed games
    for baseline comparison.
    """
    dot_date = report_date.replace("-", ".")
    uname_low = username.strip().lower()
    day_id_set = set(day_game_ids)

    with _connect() as conn:
        rows = conn.execute(
            """
            SELECT id, white, black, result, date, source_url, opening_eco, opening_name,
                   analysis_json, created_at
            FROM games
            WHERE user_id = ?
            ORDER BY COALESCE(NULLIF(date, ''), created_at) ASC, created_at ASC
            """,
            (user_id,),
        ).fetchall()

    day_records: List[Dict[str, Any]] = []
    prior_records: List[Dict[str, Any]] = []

    for row in rows:
        r = dict(row)
        try:
            analysis = json.loads(r["analysis_json"])
        except Exception:
            continue

        w_low = (r.get("white") or "").strip().lower()
        b_low = (r.get("black") or "").strip().lower()
        if uname_low:
            if w_low == uname_low:
                sides = ["white"]
            elif b_low == uname_low:
                sides = ["black"]
            else:
                continue
        else:
            sides = ["white", "black"]

        r_date = (r.get("date") or "").replace("/", ".")
        is_target_day = (r["id"] in day_id_set) or (r_date == dot_date)
        is_prior = (not is_target_day) and ((r_date and r_date < dot_date) or (not day_id_set and r["id"] not in day_id_set))

        summary = analysis.get("summary", {})
        result = r.get("result", "*")
        opening_name = r.get("opening_name") or (analysis.get("opening") or {}).get("name") or "Unknown Opening"

        for side in sides:
            sd = summary.get(side, {})
            phases_raw = sd.get("phases", {})
            if result == "1/2-1/2":
                outcome = "draw"
            elif (side == "white" and result == "1-0") or (side == "black" and result == "0-1"):
                outcome = "win"
            elif result in ("1-0", "0-1"):
                outcome = "loss"
            else:
                outcome = "draw"

            rec = {
                "gameId": r["id"],
                "date": r.get("date") or report_date,
                "white": r["white"],
                "black": r["black"],
                "opponent": r["black"] if side == "white" else r["white"],
                "color": side,
                "result": result,
                "outcome": outcome,
                "opening": opening_name,
                "accuracy": sd.get("accuracy"),
                "acpl": sd.get("avgCpLoss"),
                "estElo": sd.get("estimatedElo"),
                "counts": sd.get("counts", {}),
                "phases": {
                    ph: (phases_raw.get(ph) or {}).get("accuracy")
                    for ph in ("opening", "middlegame", "endgame")
                },
                "moves": analysis.get("moves", []),
            }
            if is_target_day:
                day_records.append(rec)
            elif is_prior:
                prior_records.append(rec)

    return day_records, prior_records


def _write_markdown_report(report: Dict[str, Any]) -> str:
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    rdate = report["reportDate"]
    out_path = REPORTS_DIR / f"daily-{rdate}.md"
    s = report["summary"]
    base = report.get("baseline") or {}
    lines: List[str] = [
        f"# Morning Chess Report — {rdate}",
        f"**Account:** {report.get('username') or 'All Players'}  ",
        f"**Generated:** {report.get('generatedAt', '')}",
        "",
    ]

    if s["games"] == 0:
        lines.append("_No games were played on this day. Enjoy your rest day or try a quick puzzle session!_")
    else:
        lines += [
            "## Summary",
            f"- **Games:** {s['games']} ({s['wins']}W / {s['draws']}D / {s['losses']}L · {s['winRate']}% score)",
            f"- **Average Accuracy:** {s['accuracy']}%" + (f" (prior avg: {base.get('accuracy')}%)" if base.get("accuracy") is not None else ""),
            f"- **Estimated Elo:** {s['estElo'] or '—'}",
            f"- **Blunders:** {s['blunders']} ({s['blundersPerGame']}/game) · **Mistakes:** {s['mistakes']} · **Misses:** {s['misses']} · **Brilliants:** {s['brilliants']}",
            "",
        ]
        if report.get("improvements"):
            lines.append("## Improvements vs Earlier Games")
            for imp in report["improvements"]:
                lines.append(f"- {imp}")
            lines.append("")
        if report.get("watchOuts"):
            lines.append("## Watch Outs")
            for w in report["watchOuts"]:
                lines.append(f"- {w}")
            lines.append("")
        if report.get("mistakesList"):
            lines.append("## Key Mistakes & Missed Moves")
            for m in report["mistakesList"][:12]:
                dot = "." if m["color"] == "white" else "..."
                lines.append(
                    f"- **[{m['classification'].upper()}]** vs {m['opponent']} — "
                    f"`{m['moveNumber']}{dot} {m['playedSan']}` → best **`{m['bestSan']}`** (-{m['winLoss']}% win chance): {m['whyBest']}"
                )
            lines.append("")
        if report.get("todayFocus"):
            lines.append("## Focus Plan for Today")
            for tip in report["todayFocus"]:
                lines.append(f"- {tip}")
            lines.append("")

    out_path.write_text("\n".join(lines), encoding="utf-8")
    return str(out_path)


def generate_daily_report(
    report_date: Optional[str] = None,
    username: Optional[str] = None,
    analyze_missing_fn=None,
    depth: Optional[int] = None,
    user_id: str = "local",
) -> Dict[str, Any]:
    """
    Generate (and save to SQLite + Markdown) the morning coaching report for `report_date`.
    If `analyze_missing_fn(pgn, depth, source_url)` is supplied, any unanalyzed Chess.com
    games from that day are automatically analyzed with Stockfish 19 first!
    """
    init_db()
    settings = get_account_settings(user_id=user_id)
    target_date = report_date or default_yesterday_str()
    start_ts, end_ts, norm_date = _local_day_bounds(target_date)
    uname = (username if username is not None else settings.get("username") or "").strip()
    used_depth = int(depth or settings.get("defaultDepth") or 12)

    day_game_ids: List[str] = []
    newly_analyzed_count = 0

    if uname:
        cc_games = _find_chesscom_games_for_day(uname, start_ts, end_ts, user_id=user_id)
        for cg in cc_games:
            aid = cg.get("analyzed_game_id")
            if not aid and analyze_missing_fn is not None:
                res = analyze_missing_fn(cg["pgn"], used_depth, cg.get("url"))
                aid = res["id"]
                link_chesscom_game_analysis(cg["game_id"], aid, user_id=user_id)
                newly_analyzed_count += 1
            if aid:
                day_game_ids.append(aid)

    day_records, prior_records = _extract_day_records_and_baseline(norm_date, uname, day_game_ids, user_id=user_id)
    summary = _compute_records_metrics(day_records)
    baseline = _compute_records_metrics(prior_records)

    # ---- Compare vs prior baseline ----
    improvements: List[str] = []
    watch_outs: List[str] = []
    deltas: Dict[str, Any] = {}

    if summary["games"] > 0 and baseline["games"] > 0:
        if summary["accuracy"] is not None and baseline["accuracy"] is not None:
            d = round(summary["accuracy"] - baseline["accuracy"], 1)
            deltas["accuracy"] = d
            if d >= 1.5:
                improvements.append(f"Accuracy jumped from {baseline['accuracy']}% to {summary['accuracy']}% (+{d}%)!")
            elif d <= -1.5:
                watch_outs.append(f"Accuracy dipped from {baseline['accuracy']}% to {summary['accuracy']}% ({d}%).")

        bd = round(summary["blundersPerGame"] - baseline["blundersPerGame"], 2)
        deltas["blundersPerGame"] = bd
        if bd <= -0.25:
            improvements.append(f"Cut blunders down from {baseline['blundersPerGame']} to {summary['blundersPerGame']} per game.")
        elif bd >= 0.25:
            watch_outs.append(f"Blunders rose from {baseline['blundersPerGame']} to {summary['blundersPerGame']} per game.")

        if summary["estElo"] and baseline["estElo"]:
            ed = summary["estElo"] - baseline["estElo"]
            deltas["estElo"] = ed
            if ed >= 40:
                improvements.append(f"Estimated performance Elo climbed from {baseline['estElo']} to {summary['estElo']} (+{ed}).")

        if summary["acpl"] is not None and baseline["acpl"] is not None:
            cd = round(summary["acpl"] - baseline["acpl"], 1)
            deltas["acpl"] = cd
            if cd <= -5:
                improvements.append(f"Average centipawn loss improved by {abs(cd)} cp ({baseline['acpl']} → {summary['acpl']}).")

        deltas["phases"] = {}
        for ph, label in (("opening", "Opening"), ("middlegame", "Middlegame"), ("endgame", "Endgame")):
            sv = summary["phases"].get(ph)
            bv = baseline["phases"].get(ph)
            if sv is not None and bv is not None:
                pd = round(sv - bv, 1)
                deltas["phases"][ph] = pd
                if pd >= 2.5:
                    improvements.append(f"{label} play jumped from {bv}% to {sv}% (+{pd}%).")
                elif pd <= -2.5:
                    watch_outs.append(f"{label} accuracy dropped from {bv}% to {sv}% ({pd}%).")

    if summary["brilliants"] > 0:
        improvements.append(f"You found {summary['brilliants']} Brilliant move{'s' if summary['brilliants'] > 1 else ''}!!")
    if summary["greats"] > 0:
        improvements.append(f"You spotted {summary['greats']} Great move{'s' if summary['greats'] > 1 else ''}!")

    # ---- Gather all mistakes / misses / blunders from yesterday ----
    mistakes_list: List[Dict[str, Any]] = []
    motif_counter: Counter = Counter()
    hanging_counter: Counter = Counter()
    missed_move_counter: Counter = Counter()

    for rec in day_records:
        for mv in rec["moves"]:
            if mv.get("color") != rec["color"]:
                continue
            cls = mv.get("classification")
            if cls not in ("blunder", "mistake", "miss"):
                continue
            coach = mv.get("coach") or {}
            tags = coach.get("tags") or []
            for t in tags:
                motif_counter[t] += 1
                m_hang = re.match(r"^Hangs\s+(.+)$", t)
                if m_hang:
                    hanging_counter[m_hang.group(1)] += 1
            best_san = mv.get("bestMoveSan")
            if best_san:
                missed_move_counter[best_san] += 1

            mistakes_list.append(
                {
                    "gameId": rec["gameId"],
                    "ply": mv.get("ply"),
                    "moveNumber": mv.get("moveNumber"),
                    "color": mv.get("color"),
                    "opponent": rec["opponent"],
                    "playedSan": mv.get("san"),
                    "bestSan": best_san,
                    "classification": cls,
                    "winLoss": round(float(mv.get("winLoss") or 0.0), 1),
                    "phase": mv.get("phase"),
                    "headline": coach.get("headline", ""),
                    "whyBest": coach.get("whyBest", ""),
                    "tags": tags[:3],
                }
            )

    mistakes_list.sort(key=lambda x: (-x["winLoss"], x["classification"] != "blunder"))

    # ---- Today's Focus Plan ----
    today_focus: List[str] = []
    if summary["games"] > 0:
        if hanging_counter:
            top_p, top_cnt = hanging_counter.most_common(1)[0]
            today_focus.append(
                f"Do a 5-second piece-safety check on your {top_p.lower()}s — you left them hanging {top_cnt}× yesterday."
            )
        phase_items = [
            (ph, val) for ph, val in summary["phases"].items() if val is not None
        ]
        if phase_items:
            phase_items.sort(key=lambda x: x[1])
            wph, wval = phase_items[0]
            today_focus.append(
                f"Focus on your {wph} today (yesterday's weakest phase at {wval}% accuracy)."
            )
        if summary["misses"] > 0:
            today_focus.append(
                f"Retry the {summary['misses']} missed winning chance{'s' if summary['misses'] > 1 else ''} below before starting new games."
            )
        elif mistakes_list:
            today_focus.append(
                f"Use Retry Mode on your top {min(3, len(mistakes_list))} mistakes from yesterday to lock in the winning ideas."
            )
        if not today_focus:
            today_focus.append("Super clean day! Keep up the sharp calculation and review any inaccuracies.")

    games_brief = [
        {
            "gameId": r["gameId"],
            "opponent": r["opponent"],
            "color": r["color"],
            "outcome": r["outcome"],
            "result": r["result"],
            "opening": r["opening"],
            "accuracy": r["accuracy"],
            "estElo": r["estElo"],
            "blunders": r["counts"].get("blunder", 0),
            "mistakes": r["counts"].get("mistake", 0) + r["counts"].get("miss", 0),
        }
        for r in day_records
    ]

    report: Dict[str, Any] = {
        "reportDate": norm_date,
        "username": uname,
        "generatedAt": datetime.now().astimezone().strftime("%Y-%m-%d %H:%M"),
        "newlyAnalyzed": newly_analyzed_count,
        "summary": summary,
        "baseline": baseline if baseline["games"] > 0 else None,
        "deltas": deltas,
        "improvements": improvements,
        "watchOuts": watch_outs,
        "mistakesList": mistakes_list[:20],
        "topHangingPieces": [{"piece": p, "count": c} for p, c in hanging_counter.most_common(4)],
        "topMissedMoves": [{"san": s, "count": c} for s, c in missed_move_counter.most_common(6)],
        "todayFocus": today_focus[:4],
        "games": games_brief,
    }

    md_path = _write_markdown_report(report)
    report["markdownPath"] = md_path
    save_daily_report(report, user_id=user_id)
    return report
