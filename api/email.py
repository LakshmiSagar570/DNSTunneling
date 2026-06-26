"""
api/email.py
────────────
Email sending via Resend REST API.
Requires: pip install httpx
Env vars: RESEND_API_KEY, RESEND_FROM, APP_BASE_URL
"""

import os
import httpx

RESEND_API_KEY = os.environ.get("RESEND_API_KEY", "")
RESEND_FROM    = os.environ.get("RESEND_FROM", "DNS Sentinel <noreply@dnssentinel.io>")
APP_BASE_URL   = os.environ.get("APP_BASE_URL", "http://localhost:5173")

_PURPLE = "#7c6af7"
_CYAN   = "#06b6d4"
_BG     = "#02020e"
_PANEL  = "#090a1b"


# ── HTML template ──────────────────────────────────────────────────────────────

def _base_html(body_content: str) -> str:
    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>DNS Sentinel</title>
</head>
<body style="margin:0;padding:0;background:{_BG};font-family:Inter,system-ui,sans-serif;color:#f8fbff;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:{_BG};min-height:100vh;">
    <tr><td align="center" style="padding:48px 16px;">
      <table width="560" cellpadding="0" cellspacing="0"
             style="background:{_PANEL};border:1px solid rgba(124,106,247,0.25);
                    border-radius:12px;overflow:hidden;max-width:560px;width:100%;">

        <!-- Header -->
        <tr>
          <td style="padding:28px 36px 24px;border-bottom:1px solid rgba(255,255,255,0.06);">
            <span style="font-family:monospace;font-weight:800;font-size:16px;
                         letter-spacing:1px;color:#f8fbff;">
              DNS<span style="color:{_CYAN};">SENTINEL</span>
            </span>
          </td>
        </tr>

        <!-- Body -->
        <tr><td style="padding:36px 36px 28px;">{body_content}</td></tr>

        <!-- Footer -->
        <tr>
          <td style="padding:20px 36px 28px;border-top:1px solid rgba(255,255,255,0.06);">
            <p style="margin:0;font-size:11px;color:rgba(216,225,245,0.28);font-family:monospace;">
              DNS Sentinel — Real-time DNS Exfiltration Detection ·
              This email was sent automatically · Do not reply
            </p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>"""


# ── Public send functions ──────────────────────────────────────────────────────

async def send_verification_email(to_email: str, org_name: str, token: str) -> bool:
    link = f"{APP_BASE_URL}/verify-email?token={token}"
    body = f"""
      <h2 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#f8fbff;">
        Verify your email
      </h2>
      <p style="margin:0 0 24px;color:rgba(216,225,245,0.7);font-size:15px;line-height:1.6;">
        Hi <strong style="color:#f8fbff;">{org_name}</strong>,
        thanks for registering with DNS Sentinel. Click below to verify your
        email address and activate your account.
      </p>
      <a href="{link}"
         style="display:inline-block;padding:14px 30px;
                background:linear-gradient(135deg,{_PURPLE},{_CYAN});
                color:#fff;text-decoration:none;border-radius:8px;
                font-weight:600;font-size:14px;letter-spacing:0.5px;">
        Verify email address →
      </a>
      <p style="margin:28px 0 0;font-size:12px;color:rgba(216,225,245,0.38);font-family:monospace;">
        Link expires in 24 hours. If you did not sign up, ignore this email.
      </p>
      <p style="margin:10px 0 0;font-size:11px;color:rgba(216,225,245,0.22);
                font-family:monospace;word-break:break-all;">
        {link}
      </p>
    """
    return await _send(to_email, "Verify your DNS Sentinel account", _base_html(body))


async def send_password_reset_email(to_email: str, org_name: str, token: str) -> bool:
    link = f"{APP_BASE_URL}/reset-password?token={token}"
    body = f"""
      <h2 style="margin:0 0 12px;font-size:22px;font-weight:700;color:#f8fbff;">
        Reset your password
      </h2>
      <p style="margin:0 0 20px;color:rgba(216,225,245,0.7);font-size:15px;line-height:1.6;">
        Hi <strong style="color:#f8fbff;">{org_name}</strong>,
        we received a request to reset your DNS Sentinel password.
      </p>
      <div style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.28);
                  border-radius:8px;padding:13px 16px;margin-bottom:24px;">
        <p style="margin:0;font-size:13px;color:#fca5a5;font-family:monospace;">
          ⚠ &nbsp;This link expires in <strong>5 minutes</strong>
        </p>
      </div>
      <a href="{link}"
         style="display:inline-block;padding:14px 30px;
                background:linear-gradient(135deg,{_PURPLE},{_CYAN});
                color:#fff;text-decoration:none;border-radius:8px;
                font-weight:600;font-size:14px;letter-spacing:0.5px;">
        Reset password →
      </a>
      <p style="margin:28px 0 0;font-size:12px;color:rgba(216,225,245,0.38);font-family:monospace;">
        If you did not request this, your account is safe — ignore this email.
      </p>
      <p style="margin:10px 0 0;font-size:11px;color:rgba(216,225,245,0.22);
                font-family:monospace;word-break:break-all;">
        {link}
      </p>
    """
    return await _send(to_email, "Reset your DNS Sentinel password", _base_html(body))


# ── Internal sender ────────────────────────────────────────────────────────────

async def _send(to: str, subject: str, html: str) -> bool:
    if not RESEND_API_KEY:
        # Dev fallback — print link to console so you can test without Resend
        print(f"\n[email] RESEND_API_KEY not set — would send to {to}")
        print(f"[email] Subject : {subject}")
        # Extract the link from the html for quick dev access
        import re
        links = re.findall(r'href="(http[^"]+)"', html)
        for lnk in links:
            if "token=" in lnk:
                print(f"[email] Link    : {lnk}\n")
        return False

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            r = await client.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {RESEND_API_KEY}",
                    "Content-Type":  "application/json",
                },
                json={
                    "from":    RESEND_FROM,
                    "to":      [to],
                    "subject": subject,
                    "html":    html,
                },
            )
            if r.status_code not in (200, 201):
                print(f"[email] Resend error {r.status_code}: {r.text}")
                return False
            return True
    except Exception as exc:
        print(f"[email] Send failed: {exc}")
        return False