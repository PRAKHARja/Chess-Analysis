from __future__ import annotations

import os
from typing import Any, Dict, List

import httpx


def format_report_text(report: Dict[str, Any]) -> str:
    s = report.get("summary") or {}
    rdate = report.get("reportDate", "")
    user = report.get("username") or "Player"
    if s.get("games", 0) == 0:
        return f"Morning Chess Report ({rdate}) — {user}\nNo games played yesterday. Ready for today's session!"

    lines = [
        f"Morning Chess Report ({rdate}) — {user}",
        f"Games: {s['games']} ({s['wins']}W / {s['draws']}D / {s['losses']}L · {s['winRate']}%)",
        f"Accuracy: {s['accuracy']}%  |  Est. Elo: {s.get('estElo') or '—'}",
        f"Blunders: {s['blunders']}  |  Mistakes: {s['mistakes']}  |  Misses: {s['misses']}  |  Brilliants: {s['brilliants']}",
    ]
    imps = report.get("improvements") or []
    if imps:
        lines.append("\nImprovements:")
        for i in imps[:3]:
            lines.append(f"• {i}")
    focus = report.get("todayFocus") or []
    if focus:
        lines.append("\nToday's Focus:")
        for f in focus[:3]:
            lines.append(f"• {f}")
    return "\n".join(lines)


def send_daily_notifications(report: Dict[str, Any]) -> Dict[str, bool]:
    """
    Deliver the daily morning report via any configured notification channel:
      - Telegram: TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
      - Discord:  DISCORD_WEBHOOK_URL
      - Email:    RESEND_API_KEY + REPORT_EMAIL_TO (+ optional REPORT_EMAIL_FROM)
    """
    sent = {"telegram": False, "discord": False, "email": False}
    text = format_report_text(report)

    tg_token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    tg_chat = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if tg_token and tg_chat:
        try:
            r = httpx.post(
                f"https://api.telegram.org/bot{tg_token}/sendMessage",
                json={"chat_id": tg_chat, "text": text},
                timeout=12.0,
            )
            sent["telegram"] = r.status_code == 200
        except Exception:
            pass

    discord_url = os.environ.get("DISCORD_WEBHOOK_URL", "").strip()
    if discord_url:
        try:
            r = httpx.post(discord_url, json={"content": f"```\n{text}\n```"}, timeout=12.0)
            sent["discord"] = r.status_code in (200, 204)
        except Exception:
            pass

    resend_key = os.environ.get("RESEND_API_KEY", "").strip()
    email_to = os.environ.get("REPORT_EMAIL_TO", "").strip()
    email_from = os.environ.get("REPORT_EMAIL_FROM", "ChessReview <onboarding@resend.dev>").strip()
    if resend_key and email_to:
        try:
            html = f"<pre style='font-family:Inter,sans-serif;line-height:1.6'>{text}</pre>"
            r = httpx.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {resend_key}"},
                json={
                    "from": email_from,
                    "to": [email_to],
                    "subject": f"Morning Chess Report — {report.get('reportDate', '')}",
                    "html": html,
                },
                timeout=12.0,
            )
            sent["email"] = r.status_code in (200, 201)
        except Exception:
            pass

    return sent
