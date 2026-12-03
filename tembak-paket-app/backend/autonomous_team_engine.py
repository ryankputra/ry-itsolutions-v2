#!/usr/bin/env python3
import time
import json
import os
import subprocess
import urllib.request

# Configuration
GROUP_ID = "-1003970927785"
STB_HOST = "root@192.168.0.203"
STB_DIR = "/www/wwwroot/ry-itsolutions/tembak-paket-app"
LOCAL_DIR = "/Users/ryankptr/tembak-paket-app/tembak-paket-app"

BOTS = {
"budi": os.environ.get("TELEGRAM_TOKEN_BUDI", ""),
"dhani": os.environ.get("TELEGRAM_TOKEN_DHANI", ""),
"eko": os.environ.get("TELEGRAM_TOKEN_EKO", ""),
"rina": os.environ.get("TELEGRAM_TOKEN_RINA", ""),
"riko": os.environ.get("TELEGRAM_TOKEN_RIKO", ""),
"siti": os.environ.get("TELEGRAM_TOKEN_SITI", ""),
"irfan": os.environ.get("TELEGRAM_TOKEN_IRFAN", ""),
"doni": os.environ.get("TELEGRAM_TOKEN_DONI", ""),
"fikri": os.environ.get("TELEGRAM_TOKEN_FIKRI", "")
}

_MISSING_TOKENS = sorted(k for k, v in BOTS.items() if not v)
if _MISSING_TOKENS:
    raise SystemExit(
        "Token Telegram belum diset: " + ", ".join(_MISSING_TOKENS)
        + " (env TELEGRAM_TOKEN_<NAMA>, mis. TELEGRAM_TOKEN_BUDI)"
    )

def send_telegram(role, text):
    token = BOTS.get(role.lower())
    if not token:
        return
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = json.dumps({"chat_id": GROUP_ID, "text": text, "parse_mode": "HTML"}).encode('utf-8')
    try:
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=10) as res:
            pass
    except Exception as e:
        print(f"[SEND ERROR {role}]: {e}")

print("Autonomous Team Engine initialized.")
