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
from db import get_account_settings, init_db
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
    settings = get_account_settings()
    uname = (settings.get("username") or "").strip()
    date_str = target_date or default_yesterday_str()

    # Sync latest Chess.com games first if account is connected
    if uname:
        try:
            await main.perform_chesscom_sync(
                username=uname,
                limit=50,
                mark_new=True,
                refresh_profile=True,
            )
        except Exception as exc:
            print(f"[DailyReport] Chess.com sync warning: {exc}")

    def _analyze_missing(pgn: str, depth: int, source_url: str | None):
        return main._run_full_game_analysis_sync(
            pgn, depth, 3, "chesscom", source_url, lambda _: None
        )

    try:
        report = generate_daily_report(
            report_date=date_str,
            username=uname,
            analyze_missing_fn=_analyze_missing,
            depth=settings.get("defaultDepth", 12),
        )
    finally:
        stockfish.close()

    s = report["summary"]
    print(f"[DailyReport] Saved report for {report['reportDate']}: {s['games']} games, acc={s['accuracy']}%, blunders={s['blunders']}")
    print(f"[DailyReport] Markdown saved to: {report.get('markdownPath')}")

    if notify:
        if s["games"] > 0:
            msg = (
                f"{s['games']} game(s) · {s['wins']}W/{s['draws']}D/{s['losses']}L · "
                f"{s['accuracy']}% accuracy · {s['blunders']} blunder(s)"
            )
        else:
            msg = f"No games played on {report['reportDate']}. Ready for today's session!"
        _send_windows_toast(f"Morning Chess Report ({report['reportDate']})", msg)

    return report


if __name__ == "__main__":
    arg_date = sys.argv[1] if len(sys.argv) > 1 else None
    no_notify = "--no-notify" in sys.argv
    asyncio.run(run_job(target_date=None if arg_date == "--no-notify" else arg_date, notify=not no_notify))
