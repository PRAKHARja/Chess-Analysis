from __future__ import annotations

import asyncio
import os
import subprocess
import sys
from pathlib import Path

# Ensure backend directory is importable regardless of Task Scheduler working directory
BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

from daily_report import default_yesterday_str, generate_daily_report
from db import get_account_settings, init_db, list_all_user_ids
from engine_service import stockfish
import main


def _send_windows_toast(title: str, message: str) -> None:
    """Show a lightweight native Windows notification if running on Windows."""
    if os.name != "nt":
        return
    safe_title = title.replace("'", "''")
    safe_msg = message.replace("'", "''")
    ps_script = (
        "[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null; "
        "$tpl = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02); "
        "$txt = $tpl.GetElementsByTagName('text'); "
        f"$txt.Item(0).AppendChild($tpl.CreateTextNode('{safe_title}')) > $null; "
        f"$txt.Item(1).AppendChild($tpl.CreateTextNode('{safe_msg}')) > $null; "
        "$toast = [Windows.UI.Notifications.ToastNotification]::new($tpl); "
        "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('ChessReview').Show($toast)"
    )
    try:
        subprocess.run(
            ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_script],
            timeout=10,
            capture_output=True,
        )
    except Exception:
        pass


async def run_job(target_date: str | None = None, notify: bool = True) -> dict:
    init_db()
    date_str = target_date or default_yesterday_str()
    user_ids = list_all_user_ids() or ["local"]
    last_report = None

    try:
        for uid in user_ids:
            settings = get_account_settings(user_id=uid)
            uname = (settings.get("username") or "").strip()

            if uname:
                try:
                    await main.perform_chesscom_sync(
                        username=uname,
                        limit=50,
                        mark_new=True,
                        refresh_profile=True,
                        user_id=uid,
                    )
                except Exception as exc:
                    print(f"[DailyReport] Chess.com sync warning for {uid}: {exc}")

            def _analyze_missing(pgn: str, depth: int, source_url: str | None, _uid=uid):
                return main._run_full_game_analysis_sync(
                    pgn, depth, 3, "chesscom", source_url, lambda _: None, user_id=_uid
                )

            report = generate_daily_report(
                report_date=date_str,
                username=uname,
                analyze_missing_fn=_analyze_missing,
                depth=settings.get("defaultDepth", 12),
                user_id=uid,
            )
            last_report = report
            s = report["summary"]
            print(f"[DailyReport] ({uid}) Saved report for {report['reportDate']}: {s['games']} games, acc={s['accuracy']}%, blunders={s['blunders']}")
            print(f"[DailyReport] Markdown saved to: {report.get('markdownPath')}")
    finally:
        stockfish.close()

    if notify and last_report:
        s = last_report["summary"]
        if s["games"] > 0:
            msg = (
                f"{s['games']} game(s) · {s['wins']}W/{s['draws']}D/{s['losses']}L · "
                f"{s['accuracy']}% accuracy · {s['blunders']} blunder(s)"
            )
        else:
            msg = f"No games played on {last_report['reportDate']}. Ready for today's session!"
        _send_windows_toast(f"Morning Chess Report ({last_report['reportDate']})", msg)

    return last_report or {}


if __name__ == "__main__":
    arg_date = sys.argv[1] if len(sys.argv) > 1 else None
    no_notify = "--no-notify" in sys.argv
    asyncio.run(run_job(target_date=None if arg_date == "--no-notify" else arg_date, notify=not no_notify))
